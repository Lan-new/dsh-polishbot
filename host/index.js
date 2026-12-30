/**
 * DSH host plugin for the AI collaboration workbench.
 *
 * Wires DSH services (sessions, agents, tools, workspaces, connection) into
 * the domain engine: steward/collab-box sessions, scoped agent tools, the
 * authenticated UI RPC route, patrol timer and restart recovery.
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { Workbench, BOX_IDENTITY_LIMITS } from './engine.js'
import { createGitOps } from './git.js'
import {
  AttachmentParseCache,
  parseAttachment,
  readAttachmentContent,
  classifyAttachment,
  ATTACHMENT_LIMITS,
  ATTACHMENT_PARSER_VERSION,
} from './attachment-content.js'
import { AttachmentParseError, ATTACHMENT_ERROR_CODES as E, isAttachmentParseError } from './attachment-errors.js'
import { createMineruAdapter, createOfficeKitAdapter } from './attachment-adapters.js'

export const inject = ['tools', 'agents', 'sessions', 'sessionController', 'workspaceRegistry', 'connection', 'systemPrompt']

const RPC_PATH = '/api/collab-workbench/rpc'
const STEWARD_PRESET = 'collab-steward'

function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
}

function samePath(a, b) {
  if (!a || !b) return false
  const norm = p => {
    let v = path.resolve(p)
    try { v = fs.realpathSync(v) } catch { /* keep resolved */ }
    return process.platform === 'win32' ? v.toLowerCase() : v
  }
  return norm(a) === norm(b)
}

function json(status, value) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function warn(message, error) {
  console.warn(`[collab-workbench] ${message}${error ? `：${error instanceof Error ? error.message : String(error)}` : ''}`)
}

export function apply(ctx, config = {}) {
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const stateFile = config.stateFile || path.join(dshHome, 'collab-workbench', 'state.json')
  // T-21/T-22: parsed attachment models are cached (memory + disk) per content-addressed
  // attachmentId so later turns / refresh / reopen reuse them without re-upload or re-parse.
  const attachmentCache = new AttachmentParseCache({
    dir: config.attachmentCacheDir || path.join(dshHome, 'collab-workbench', 'attachment-cache'),
    version: ATTACHMENT_PARSER_VERSION,
  })
  const projectDataDir = config.projectDataDir || path.join(dshHome, 'collab-workbench', 'project-data')
  const worktreesRoot = projectId => path.join(dshHome, 'worktrees', projectId)

  const git = createGitOps({ worktreesRoot })

  // ---------------------------------------------------------------- transcript cache
  let transcriptCache = null
  async function readTranscript(sessionId) {
    if (transcriptCache && transcriptCache.sessionId === sessionId && Date.now() - transcriptCache.at < 1000) return transcriptCache.value
    let events = null
    const session = ctx.sessions.get(sessionId)
    if (session && typeof session.snapshotEvents === 'function') {
      try { events = session.snapshotEvents() } catch { events = null }
    }
    if (!events) {
      const persistence = ctx.get('sessionPersistence')
      if (persistence) {
        let handle = null
        try {
          handle = await persistence.open(sessionId, 'read')
          const res = await handle.read()
          events = res.events
        } catch { events = null } finally { try { await handle?.close?.() } catch { /* ignore */ } }
      }
    }
    const out = []
    for (const ev of events || []) {
      try {
        if (ev.type === 'user/message' && ev.data?.source?.kind === 'user') {
          const text = textOf(ev.data.content)
          if (text) out.push({ role: 'user', text, at: ev.time, seq: ev.seq })
        } else if (ev.type === 'assistant/message') {
          const text = textOf(ev.data?.message?.content)
          if (text) out.push({ role: 'assistant', text, at: ev.time, seq: ev.seq })
        }
      } catch { /* skip malformed */ }
    }
    const value = out.slice(-300)
    transcriptCache = { sessionId, at: Date.now(), value }
    return value
  }

  // ---------------------------------------------------------------- DSH ports

  async function sessionExists(sessionId) {
    if (!sessionId) return false
    if (ctx.agents.get(sessionId) || ctx.sessions.get(sessionId)) return true
    const persistence = ctx.get('sessionPersistence')
    if (!persistence || typeof persistence.stat !== 'function') return false
    try {
      const stat = await persistence.stat(sessionId)
      return Boolean(stat)
    } catch { return false }
  }

  async function sessionInfo(sessionId) {
    const agent = ctx.agents.get(sessionId)
    const session = agent?.session || ctx.sessions.get(sessionId)
    if (session) {
      let agentPreset = ''
      try { agentPreset = ctx.get('agentPresets')?.presetForSession(session) || session.header?.agentPreset || '' } catch { /* ignore */ }
      return { exists: true, cwd: session.header?.cwd || '', agentPreset }
    }
    const persistence = ctx.get('sessionPersistence')
    if (persistence && typeof persistence.stat === 'function') {
      try {
        const stat = await persistence.stat(sessionId)
        if (stat) return { exists: true, cwd: stat.header?.cwd || '', agentPreset: stat.header?.agentPreset || '' }
      } catch { /* ignore */ }
    }
    return { exists: false, cwd: '', agentPreset: '' }
  }

  function agentStatus(sessionId) {
    const agent = ctx.agents.get(sessionId)
    if (!agent) return 'missing'
    return agent.status === 'running' ? 'running' : 'idle'
  }

  async function createStewardSession({ name, workspaceDir, workspaceId }) {
    let wsId = workspaceId || null
    if (!wsId) {
      const existing = ctx.workspaceRegistry.list().find(w => samePath(w.path, workspaceDir))
      if (existing) wsId = existing.id
      else {
        const ws = await ctx.workspaceRegistry.create(workspaceDir, name)
        wsId = ws.id
      }
    }
    const presets = ctx.get('agentPresets')
    let presetId = STEWARD_PRESET
    if (presets) {
      try {
        const list = await presets.list()
        if (Array.isArray(list) && list.length && !list.some(p => p.id === STEWARD_PRESET)) presetId = ''
      } catch { /* keep */ }
    }
    const request = { ...(wsId ? { workspaceId: wsId } : { cwd: workspaceDir }), ...(presetId ? { agentPreset: presetId } : {}) }
    const created = await ctx.sessionController.create(request)
    try { await ctx.sessionController.rename({ sessionId: created.sessionId, title: `管家 · ${name}` }) } catch { /* optional */ }
    return { sessionId: created.sessionId, workspaceId: wsId, agentPreset: created.agentPreset || presetId || '' }
  }

  async function dispatch({ projectId, sessionId, prompt, attachments = [] }) {
    const project = engine.getProject(projectId)
    const box = project.boxes.find(b => b.sessionId === sessionId && !b.unboundAt)
    if (box) await ensureBoxExpert(project, box)
    const requestId = crypto.randomUUID()
    // Native ordering: uploaded attachments first (receipts resolve to files or images at
    // prompt admission), then the text part. Receipts stay one-shot and are never persisted.
    const content = []
    for (const item of Array.isArray(attachments) ? attachments : []) {
      const receiptId = typeof item === 'string' ? item : (item && typeof item.receiptId === 'string' ? item.receiptId : '')
      if (receiptId) content.push({ type: 'file', receiptId })
    }
    content.push({ type: 'text', text: prompt })
    await ctx.sessionController.prompt({
      sessionId,
      requestId,
      mode: 'queue',
      content,
    }, AbortSignal.timeout(120000))
    let expertName = ''
    try {
      expertName = await currentExpertName(project, sessionId)
    } catch { /* ignore */ }
    return { ok: true, expertName }
  }

  async function cancelAgent(sessionId) {
    const agent = ctx.agents.get(sessionId)
    if (!agent) return
    try { agent.cancel({ kind: 'user' }) } catch (error) { warn('取消协作框执行失败', error) }
  }

  // ---------------------------------------------------------------- attachments (T-22)

  function trimText(value, max = 500) {
    return typeof value === 'string' ? value.trim().slice(0, max) : ''
  }

  function attachmentSizeText(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return ''
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`
    if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`
    return `${bytes}B`
  }

  function attachmentByteLimit(classification) {
    if (classification.format === 'text') return ATTACHMENT_LIMITS.textBytes
    if (classification.format === 'image') return ATTACHMENT_LIMITS.imageBytes
    if (classification.format === 'pdf') return ATTACHMENT_LIMITS.pdfBytes
    if (['docx', 'xlsx', 'pptx', 'legacy'].includes(classification.format)) return ATTACHMENT_LIMITS.officeBytes
    return 0
  }

  function oversizedError(name, bytes, limit) {
    return new AttachmentParseError(
      E.TOO_LARGE,
      `附件「${name}」过大（${attachmentSizeText(bytes) || `${bytes} 字节`}），超过解析上限 ${attachmentSizeText(limit) || `${limit} 字节`}；请拆分、压缩或另存为更小的支持格式后重新发送。`,
    )
  }

  function mapAttachmentServiceError(error, label) {
    const code = error && typeof error.code === 'string' ? error.code : ''
    if (['ATTACHMENT_NOT_FOUND', 'ATTACHMENT_CORRUPT', 'ATTACHMENT_READ_FAILED', 'ATTACHMENT_FILES_UNSUPPORTED', 'INVALID_ATTACHMENT_REF'].includes(code)) {
      return new AttachmentParseError('ATTACHMENT_MISSING', `附件文件已不存在、已清理或损坏，无法读取；请重新发送该${label}。`, { cause: error })
    }
    const detail = error instanceof Error ? error.message : String(error)
    return new AttachmentParseError('ATTACHMENT_READ_FAILED', `读取${label}失败：${detail}；请稍后重试或重新发送。`, { cause: error })
  }

  /**
   * Read stored bytes for one resolved attachment. Images are read through the
   * normalized image store (attachments.readImage); files stream through
   * attachments.readFileStream, bounded by the format's parse limit.
   */
  async function readAttachmentBytes(attachment, { signal } = {}) {
    const isImage = attachment.kind === 'image'
    const classification = classifyAttachment(attachment.name || '', isImage ? (attachment.mediaType || attachment.imageRef?.mediaType || 'image/png') : '')
    const limit = attachmentByteLimit(classification)
    if (limit && Number(attachment.bytes) > limit) throw oversizedError(attachment.name || '附件', Number(attachment.bytes), limit)
    const service = ctx.get('attachments')
    if (isImage) {
      const ref = attachment.imageRef
      if (!ref || typeof ref.attachmentId !== 'string' || !ref.attachmentId) {
        throw new AttachmentParseError('REF_MISSING', '图片附件缺少可读取引用，请重新发送该图片后再读取。')
      }
      if (!service || typeof service.readImage !== 'function') {
        throw new AttachmentParseError('ATTACHMENT_UNAVAILABLE', '当前宿主未提供附件读取服务（attachments.readImage），无法读取图片；请检查 DSH 附件服务。')
      }
      try {
        const stored = await service.readImage(ref)
        const data = stored?.data
        if (!data) throw new AttachmentParseError('ATTACHMENT_MISSING', '附件文件已不存在、已清理或损坏，无法读取；请重新发送该图片。')
        const bytes = Buffer.from(data)
        if (limit && bytes.length > limit) throw oversizedError(attachment.name || '图片', bytes.length, limit)
        return { bytes, name: ref.name || attachment.name || 'image', mediaType: stored.ref?.mediaType || ref.mediaType || attachment.mediaType || '' }
      } catch (error) {
        if (isAttachmentParseError(error)) throw error
        throw mapAttachmentServiceError(error, '图片')
      }
    }
    const ref = attachment.fileRef
    if (!ref || typeof ref.attachmentId !== 'string' || !ref.attachmentId) {
      throw new AttachmentParseError('REF_MISSING', '该历史附件缺少可读取引用，请重新发送该附件后再读取。')
    }
    if (!service || typeof service.readFileStream !== 'function') {
      throw new AttachmentParseError('ATTACHMENT_UNAVAILABLE', '当前宿主未提供附件文件读取服务（attachments.readFileStream），无法读取附件；请检查 DSH 附件服务。')
    }
    try {
      const chunks = []
      let total = 0
      for await (const chunk of service.readFileStream(ref, signal)) {
        const part = Buffer.from(chunk)
        total += part.length
        if (limit && total > limit) throw oversizedError(attachment.name || '附件', total, limit)
        chunks.push(part)
      }
      return { bytes: Buffer.concat(chunks, total), name: ref.name || attachment.name || 'file', mediaType: '' }
    } catch (error) {
      if (isAttachmentParseError(error)) throw error
      throw mapAttachmentServiceError(error, '附件')
    }
  }

  let mineruAdapter = null
  function getMineruAdapter() {
    if (!mineruAdapter) mineruAdapter = createMineruAdapter({ timeoutMs: ATTACHMENT_LIMITS.timeoutMs })
    return mineruAdapter
  }

  function makeAttachmentAdapters(owner) {
    if (typeof config.attachmentAdaptersFactory === 'function') {
      const custom = config.attachmentAdaptersFactory({ owner, dshHome })
      if (custom && typeof custom === 'object') return custom
    }
    const mineru = getMineruAdapter()
    const officeKit = ctx.get('officeKit')
    return {
      parsePdf: args => mineru.parsePdf(args),
      ocrImage: args => mineru.ocrImage(args),
      officeKit: officeKit && typeof officeKit.convertTo === 'function'
        ? createOfficeKitAdapter(officeKit, { owner })
        : null,
    }
  }

  async function parseAttachmentWithCache(attachment, bytesInfo, { mode = 'auto', owner, cacheKeySuffix = '' } = {}) {
    const id = attachment.attachmentId || attachment.fileRef?.attachmentId || attachment.imageRef?.attachmentId || ''
    const cacheKey = cacheKeySuffix ? `${id}#${cacheKeySuffix}` : id
    if (id) {
      const cached = attachmentCache.get(cacheKey)
      if (cached) return { model: cached, cacheHit: true }
    }
    const model = await parseAttachment({
      attachmentId: id || null,
      name: bytesInfo.name || attachment.name || 'attachment.bin',
      bytes: bytesInfo.bytes,
      mediaType: bytesInfo.mediaType || attachment.mediaType || '',
    }, { mode, adapters: makeAttachmentAdapters(owner) })
    if (id) {
      try { attachmentCache.set(cacheKey, model) } catch { /* cache is best-effort */ }
    }
    return { model, cacheHit: false }
  }

  /**
   * Inline only small text attachments (≤8k chars each, ≤16k total) into the
   * steward prompt. Larger text, PDF, Office and images stay list + tool only.
   */
  async function attachmentPromptContext({ projectId, attachments }) {
    const list = Array.isArray(attachments) ? attachments : []
    if (!list.length) return ''
    const blocks = []
    let used = 0
    for (let i = 0; i < list.length; i += 1) {
      const att = list[i]
      if (!att || att.kind !== 'file') continue
      const classification = classifyAttachment(att.name || '', '')
      if (classification.format !== 'text') continue
      if (Number(att.bytes) > ATTACHMENT_LIMITS.textBytes) continue
      if (!att.fileRef || typeof att.fileRef.attachmentId !== 'string' || !att.fileRef.attachmentId) continue
      try {
        const bytesInfo = await readAttachmentBytes({ kind: 'file', name: att.name, bytes: att.bytes, fileRef: att.fileRef })
        const resolved = { attachmentId: att.fileRef.attachmentId, name: att.name || att.fileRef.name, kind: 'file', bytes: att.bytes, fileRef: att.fileRef }
        const { model } = await parseAttachmentWithCache(resolved, bytesInfo, { mode: 'auto', owner: projectId })
        if (model.kind !== 'text') continue
        const text = model.units?.[0]?.text
        if (typeof text !== 'string' || !text) continue
        if (text.length > ATTACHMENT_LIMITS.inlinePerAttachmentChars) continue
        if (used + text.length > ATTACHMENT_LIMITS.inlineTotalChars) continue
        blocks.push(`【附件 A${i + 1} 正文：${att.name}（${text.length} 字符；已自动内联）】\n${text}\n【附件 A${i + 1} 正文结束】`)
        used += text.length
      } catch { /* prompt list + read tool handle failures with a user-visible error */ }
    }
    if (!blocks.length) return ''
    return `【小文本附件正文（自动内联；其余附件请用 collab_read_attachment 按需读取）】\n${blocks.join('\n\n')}`
  }

  async function isImageInputCapable(exec) {
    try {
      const agent = exec?.agent
      const routed = agent?.session?.requestHeader?.()?.config
      const provider = routed?.provider ?? agent?.options?.provider
      const model = routed?.model ?? agent?.options?.model
      const llm = ctx.get('llm')
      if (!provider || !model || !llm || typeof llm.resolveModelInfo !== 'function') return false
      const info = await llm.resolveModelInfo(provider, model, exec?.signal)
      return Array.isArray(info?.inputModalities) && info.inputModalities.includes('image')
    } catch { return false }
  }

  function validImageRef(ref) {
    if (!ref || typeof ref !== 'object') return null
    const attachmentId = trimText(ref.attachmentId, 200)
    const mediaType = trimText(ref.mediaType, 100)
    const bytes = Number(ref.bytes)
    const width = Number(ref.width)
    const height = Number(ref.height)
    if (!attachmentId || !/^image\//i.test(mediaType) || !Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return null
    return {
      attachmentId,
      mediaType,
      bytes: Math.floor(bytes),
      width: Math.floor(width),
      height: Math.floor(height),
      ...(typeof ref.name === 'string' && ref.name ? { name: ref.name } : {}),
    }
  }

  function integerArg(value, label, { min = 0 } = {}) {
    if (value === undefined || value === null || value === '') return undefined
    const n = Number(value)
    if (!Number.isFinite(n) || Math.floor(n) !== n || n < min) {
      throw new AttachmentParseError(E.BAD_REQUEST, `${label} 必须是大于等于 ${min} 的整数。`)
    }
    return n
  }

  function readAttachmentOptions(args) {
    const options = {}
    const page = integerArg(args?.page, 'page', { min: 1 })
    if (page !== undefined) options.page = page
    const startLine = integerArg(args?.startLine, 'startLine', { min: 1 })
    if (startLine !== undefined) options.startLine = startLine
    const startChar = integerArg(args?.startChar, 'startChar', { min: 0 })
    if (startChar !== undefined) options.startChar = startChar
    if (typeof args?.sheet === 'string' && args.sheet.trim()) options.sheet = args.sheet.trim().slice(0, 200)
    if (typeof args?.range === 'string' && args.range.trim()) options.range = args.range.trim().slice(0, 100)
    const maxChars = integerArg(args?.maxChars, 'maxChars', { min: 1 })
    options.maxChars = maxChars === undefined ? ATTACHMENT_LIMITS.defaultMaxChars : Math.min(ATTACHMENT_LIMITS.maxChars, Math.max(500, maxChars))
    return options
  }

  function sanitizeNext(next) {
    if (!next || typeof next !== 'object') return undefined
    const out = {}
    for (const key of ['page', 'sheet', 'range', 'startLine', 'startChar']) {
      if (next[key] === undefined || next[key] === null || next[key] === '') continue
      out[key] = next[key]
    }
    return Object.keys(out).length ? out : undefined
  }

  function buildAttachmentValue(attachment, model, slice, extra = {}) {
    const value = {
      ok: true,
      attachmentId: attachment.attachmentId,
      name: attachment.name || model.name || '',
      kind: model.kind,
      format: model.format || model.sourceExtension || '',
      locator: slice.locator || '',
      content: slice.content || '',
      truncated: Boolean(slice.truncated),
    }
    const next = sanitizeNext(slice.next)
    if (next) value.next = next
    if (extra.note) value.note = extra.note
    if (extra.image) value.image = extra.image
    return value
  }

  async function executeAttachmentRead(args, exec) {
    const sessionId = exec?.agent?.id
    const binding = sessionId ? engine.findBindingBySession(sessionId) : null
    if (!binding || binding.role !== 'steward') {
      return { ok: false, errorCode: 'ATTACHMENT_NOT_FOUND_OR_FORBIDDEN', errorMessage: '只有本工程的管家会话可以读取随消息发送的附件。' }
    }
    const resolved = engine.findStewardAttachment({
      sessionId,
      attachmentId: trimText(args?.attachmentId, 200),
      name: trimText(args?.name, 500),
    })
    if (!resolved.ok) return { ok: false, errorCode: resolved.code, errorMessage: resolved.message }
    const attachment = resolved.attachment
    const owner = sessionId
    const fail = async (error, fallbackCode = 'ATTACHMENT_READ_FAILED') => {
      const code = isAttachmentParseError(error) ? (error.code || fallbackCode) : fallbackCode
      const message = isAttachmentParseError(error) ? (error.userMessage || error.message) : (error instanceof Error ? error.message : String(error))
      if (!isAttachmentParseError(error)) warn('管家读取附件异常', error)
      try { await engine.recordAttachmentIssue({ sessionId, attachmentId: attachment.attachmentId, code, message }) } catch { /* alert is best-effort */ }
      return { ok: false, attachmentId: attachment.attachmentId, name: attachment.name, errorCode: code, errorMessage: message }
    }
    try {
      const modeRaw = (typeof args?.mode === 'string' ? args.mode.trim().toLowerCase() : '') || 'auto'
      if (!['auto', 'text', 'ocr'].includes(modeRaw)) throw new AttachmentParseError(E.BAD_REQUEST, 'mode 只能是 auto、text 或 ocr。')
      const isImage = attachment.kind === 'image'
      if (isImage) {
        if (modeRaw !== 'ocr' && await isImageInputCapable(exec)) {
          const image = validImageRef(attachment.imageRef)
          if (!image) throw new AttachmentParseError('REF_MISSING', '图片附件缺少完整的多模态引用，请重新发送该图片或使用 mode="ocr"。')
          const classification = classifyAttachment(attachment.name || '', attachment.mediaType || image.mediaType || 'image/png')
          return {
            ok: true,
            attachmentId: attachment.attachmentId,
            name: attachment.name || image.name || '图片',
            kind: 'image',
            format: classification.subtype || 'image',
            locator: '图片',
            content: '图片已随消息作为多模态输入提供，可直接查看；如需图片中的文字，可调用本工具并传 mode="ocr"。',
            truncated: false,
            image,
          }
        }
        const bytesInfo = await readAttachmentBytes(attachment, { signal: exec?.signal })
        const { model } = await parseAttachmentWithCache(attachment, bytesInfo, { mode: 'ocr', owner, cacheKeySuffix: 'ocr' })
        const options = readAttachmentOptions(args)
        const slice = readAttachmentContent(model, { ...options, mode: 'ocr' })
        return buildAttachmentValue(attachment, model, slice, {
          note: modeRaw === 'ocr' ? '' : '当前模型未声明图片输入能力，已改用 OCR 提取图片文字。',
        })
      }
      const bytesInfo = await readAttachmentBytes(attachment, { signal: exec?.signal })
      const parseMode = modeRaw === 'ocr' ? 'ocr' : 'auto'
      const { model } = await parseAttachmentWithCache(attachment, bytesInfo, { mode: parseMode, owner, cacheKeySuffix: parseMode === 'ocr' ? 'ocr' : '' })
      const options = readAttachmentOptions(args)
      const slice = readAttachmentContent(model, options)
      return buildAttachmentValue(attachment, model, slice)
    } catch (error) {
      return fail(error)
    }
  }

  const deps = {
    now: () => Date.now(),
    sessionExists,
    sessionInfo,
    agentStatus,
    createStewardSession,
    dispatch,
    cancelAgent,
    readTranscript,
    git,
    attachmentPromptContext,
  }

  const engine = new Workbench({ deps, stateFile, projectDataDir })

  // ---------------------------------------------------------------- agent tool definitions

  const outputText = value => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
  const stringOutput = description => ({
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => outputText(value?.note || value?.message || JSON.stringify(value)),
  })

  const toolProposePlan = {
    name: 'collab_propose_plan',
    description: '向用户提交分工/编排工作包清单（等待用户在任务板确认；确认前不会创建任务或派发）。你负责在多个协作框之间分工、排先后与交接：每个协作框原则上只给一个完整工作包（同一框两件独立大事可拆两个包）；工作包写清目标、范围、必要约束、结果层验收口径、touches 与依赖，不写实现子步骤，内部实现由协作框自行规划。提交前必须先调用 collab_board_overview（toolBoardOverview）查看任务板，并调用 collab_read_ledger 查看相关协作框账本；不能猜测其他协作框已做过什么。涉及已有代码/文件必须在任务描述或 touches 中引用具体任务号或账本（协作框/文件）；遇到重叠校验或「可能重复，先看账本」提示时先看账本再决定。待确认方案的 overlapSummary 是紧凑摘要；向用户汇报影响范围重叠时只用其中一句摘要，并指向方案卡「影响范围校验」查看明细，不把文件清单或账本长明细贴进对话。必填：title/description/acceptanceCriteria（至少 1 条结果导向）/boxId；可选：dependencies（前置工作包在本次清单中的序号，从 1 开始，默认 []）、touches（影响文件/模块/接口，默认 []）、priority（默认 P1）、tags、deadline、milestone（非必要字段可省略）。',
    parameters: {
      type: 'object',
      properties: {
        requirementId: { type: 'string', description: '需求编号（如 R-1），来自派发你的新需求消息。' },
        summary: { type: 'string', description: '一句话拆解摘要。' },
        tasks: {
          type: 'array',
          description: '任务清单，至少 1 条。',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: '工作包标题。' },
              description: { type: 'string', description: '工作包目标、范围与必要约束；不写实现子步骤。' },
              acceptanceCriteria: { type: 'array', items: { type: 'string' }, description: '至少 1 条结果层验收口径（结果导向、可验证）。' },
              boxId: { type: 'string', description: '承接工作包的协作框编号，如 BX-1。' },
              dependencies: { type: 'array', items: { type: 'integer' }, description: '可选：前置工作包在本次清单中的序号（从 1 开始），默认 []。' },
              priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'], description: '可选，默认 P1。' },
              tags: { type: 'array', items: { type: 'string' }, description: '可选，可省略。' },
              deadline: { type: 'string', description: '可选，截止日期 YYYY-MM-DD，可空。' },
              milestone: { type: 'string', description: '可选，里程碑名称，可空。' },
              touches: { type: 'array', items: { type: 'string' }, description: '可选：影响文件/模块/接口（字符串数组，默认 []）；确认时用于重叠校验与后续派发上下文。' },
            },
            required: ['title', 'description', 'acceptanceCriteria', 'boxId'],
            additionalProperties: false,
          },
        },
      },
      required: ['requirementId', 'tasks'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: { planId: { type: 'string' }, taskCount: { type: 'integer' }, summary: { type: 'string' }, note: { type: 'string' } },
        required: ['planId', 'taskCount', 'summary', 'note'],
        additionalProperties: false,
      },
      render: (_args, value) => outputText(value.note),
    },
    async execute(args, exec) {
      return engine.proposePlan({ sessionId: exec.agent.id, requirementId: args.requirementId, summary: args.summary || '', tasks: args.tasks })
    },
  }

  const toolBoardOverview = {
    name: 'collab_board_overview',
    description: '读取本工程任务板、协作框、待确认方案、待回答问题与未处理提醒，用于多协作框分工/编排与进度协调。拆解前必须先调用本工具查看任务板，并调用 collab_read_ledger 查看相关协作框账本；不能猜测其他协作框已做过什么。默认精简返回：任务含 reportSummary、reportCounts（changedFiles/artifacts/decisions 数量）与 hasReport；待确认方案仅含摘要、任务标题/框/依赖/touches、重叠计数、overlapSummary（紧凑摘要：内部/历史/账本计数、涉及文件数、按对方任务/账本分组的文件截断条目与一句 text）与 alignmentSummary。需要完整任务回报（lastReport 的 summary/changedFiles/artifacts/decisions 与 touches）传 taskId；需要完整看板（任务完整 lastReport + 方案 tasks/overlapCheck/alignment）传 full=true；账本详情用 collab_read_ledger。向用户汇报影响范围重叠时只用 overlapSummary 的一句摘要，并指向方案卡「影响范围校验」查看明细，不把文件清单或账本长明细贴进对话。只读，不修改任何状态。',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '只取该任务并返回完整回报（含 lastReport 的 summary/changedFiles/artifacts/decisions 与 touches）；不传则返回默认精简看板。' },
        full: { type: 'boolean', description: 'true 返回完整看板（任务完整 lastReport、待确认方案 tasks/overlapCheck/alignment，等同旧版全量）；默认 false 精简。' },
      },
      additionalProperties: false,
    },
    output: stringOutput(),
    async execute(args, exec) {
      return engine.toolBoardOverview({ sessionId: exec.agent.id, taskId: args.taskId || '', full: Boolean(args.full) })
    },
  }

  const toolAskUser = {
    name: 'collab_ask_user',
    description: '向用户提问（显示在任务板管家对话框，不阻塞其他无依赖任务）。需求信息不足、没有已授权且分工匹配的协作框、或需要用户拍板时使用。不能在正文里假定用户答案。',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '向用户提出的问题。' },
        options: { type: 'array', items: { type: 'string' }, description: '可选：给用户的候选回答。' },
      },
      required: ['question'],
      additionalProperties: false,
    },
    output: stringOutput(),
    async execute(args, exec) {
      return engine.toolAskUser({ sessionId: exec.agent.id, question: args.question, options: args.options || [] })
    },
  }

  const toolRequestAuthorization = {
    name: 'collab_request_authorization',
    description: '请求用户在界面为某个协作框勾选「允许管家操控」或调整分工。你只能发出请求，不能自行修改授权或分工。',
    parameters: {
      type: 'object',
      properties: {
        boxId: { type: 'string', description: '需要授权/调整分工的协作框编号，如 BX-2；不填表示笼统请求。' },
        reason: { type: 'string', description: '为什么需要该协作框。' },
      },
      required: ['reason'],
      additionalProperties: false,
    },
    output: stringOutput(),
    async execute(args, exec) {
      return engine.toolRequestAuthorization({ sessionId: exec.agent.id, boxId: args.boxId || '', reason: args.reason || '' })
    },
  }

  const toolWriteProjectFile = {
    name: 'collab_write_project_file',
    description: '直接写入工程目录内的文件。仅当用户在工程设置中显式开启「管家可直接写工程文件」时可用；每次写入都会记录审计事件。默认不可用。',
    parameters: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: '相对工程根目录的文件路径。' },
        content: { type: 'string' },
        mode: { type: 'string', enum: ['overwrite', 'append'], description: '默认 overwrite。' },
      },
      required: ['filePath', 'content'],
      additionalProperties: false,
    },
    output: stringOutput(),
    async execute(args, exec) {
      return engine.toolWriteProjectFile({ sessionId: exec.agent.id, filePath: args.filePath, content: args.content, mode: args.mode || 'overwrite' })
    },
  }

  const toolReadAttachment = {
    name: 'collab_read_attachment',
    description: '读取当前管家会话随消息发送的附件内容（文本/代码、PDF、Word .docx、Excel .xlsx、PPT .pptx、图片 OCR 或图片本身）。只能读取当前会话消息中出现过的附件，不接受文件路径。文本类用 startLine/startChar/maxChars 分段续读；PDF/PPT 用 page 定位页/幻灯片；Excel 用 sheet/range 定位工作表与单元格；图片已随消息多模态提供，如需文字传 mode="ocr"。返回内容可能被截断，请按 next 继续读取，不要要求用户手工粘贴。',
    parameters: {
      type: 'object',
      properties: {
        attachmentId: { type: 'string', description: '附件清单中的 attachmentId（优先使用）。' },
        name: { type: 'string', description: '当前会话内附件文件名；重名时请改用 attachmentId。' },
        page: { type: 'integer', description: 'PDF 页码或 PPT 幻灯片序号（1 开始）。' },
        sheet: { type: 'string', description: 'Excel 工作表名。' },
        range: { type: 'string', description: 'Excel 单元格区域，如 A1:B2。' },
        startLine: { type: 'integer', description: '文本/已提取文本起始行（1 开始）。' },
        startChar: { type: 'integer', description: '可选：起始行内字符偏移（配合 next.startChar）。' },
        maxChars: { type: 'integer', description: '本次最多返回字符数，默认 12000，范围 500–24000。' },
        mode: { type: 'string', enum: ['auto', 'text', 'ocr'], description: '解析模式：auto 自动；text 文本提取；ocr 对图片或扫描 PDF 做 OCR。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          attachmentId: { type: 'string' },
          name: { type: 'string' },
          kind: { type: 'string' },
          format: { type: 'string' },
          locator: { type: 'string' },
          content: { type: 'string' },
          note: { type: 'string' },
          truncated: { type: 'boolean' },
          next: {
            type: 'object',
            properties: {
              page: { type: 'integer' },
              sheet: { type: 'string' },
              range: { type: 'string' },
              startLine: { type: 'integer' },
              startChar: { type: 'integer' },
            },
            additionalProperties: false,
          },
          image: {
            type: 'object',
            properties: {
              attachmentId: { type: 'string' },
              mediaType: { type: 'string' },
              bytes: { type: 'integer' },
              width: { type: 'integer' },
              height: { type: 'integer' },
              name: { type: 'string' },
            },
            required: ['attachmentId', 'mediaType', 'bytes', 'width', 'height'],
            additionalProperties: false,
          },
          errorCode: { type: 'string' },
          errorMessage: { type: 'string' },
        },
        required: ['ok'],
        additionalProperties: false,
      },
      render: (_args, value) => {
        if (!value || value.ok === false) {
          return outputText(`附件读取失败（${value?.errorCode || 'ATTACHMENT_READ_FAILED'}）：${value?.errorMessage || '未知错误'}`)
        }
        const lines = []
        lines.push(`附件：${value.name || '（未命名）'}${value.format ? `（${value.format}）` : ''}${value.kind ? `｜${value.kind}` : ''}`)
        if (value.locator) lines.push(`定位：${value.locator}`)
        if (value.content) lines.push('', value.content)
        if (value.note) lines.push('', `说明：${value.note}`)
        if (value.truncated) {
          lines.push('', `（内容未结束${value.next ? `；继续读取请用 next：${JSON.stringify(value.next)}` : ''}）`)
        }
        const blocks = outputText(lines.join('\n'))
        if (value.image) blocks.push({ type: 'image', attachment: value.image })
        return blocks
      },
    },
    async execute(args, exec) {
      return executeAttachmentRead(args || {}, exec)
    },
  }

  const toolReadLedger = {
    name: 'collab_read_ledger',
    description: '读取本工程协作框的交接账本（可指定 boxId，或省略读取全部协作框）。管家拆解前必须调用本工具查看协作框账本（可配合 collab_board_overview/toolBoardOverview 查看任务板）；不能猜测其他协作框已做过什么；涉及已有代码/文件须引用具体任务号或账本与文件；遇到重叠校验或「可能重复，先看账本」提示时先看账本再决定。向用户汇报影响范围重叠时只用 overlapSummary 的一句摘要，并指向方案卡「影响范围校验」查看明细，不把账本长明细贴进对话。返回结构化账本：长期职责、已完成任务（任务号/标题/结论/改动文件/接口变更/决策/产物/来源/时间）、关键决策、约定/接口契约、未决问题、已知风险、相关文件/模块归属、与其他框的交接点、更新时间与来源。只读，不读取协作框会话记录。',
    parameters: {
      type: 'object',
      properties: {
        boxId: { type: 'string', description: '可选：协作框编号，如 BX-1；不填返回全部协作框的账本。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => outputText(value && value.ok === false
        ? `读取协作框账本失败：${value.error || value.message || '未知错误'}`
        : JSON.stringify(value, null, 2)),
    },
    async execute(args, exec) {
      try {
        return await engine.toolReadLedgers({ sessionId: exec.agent.id, boxId: args?.boxId || '' })
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
  }

  const toolUpdateBoxLedger = {
    name: 'collab_update_ledger',
    description: '更新本协作框（当前会话绑定的协作框）的交接账本，并同步 .collab/context/BX-<n>.md；只能更新自己的账本。每次任务回报会自动同步结论/改动文件/接口变更/决策，也可用本工具主动补充长期职责、关键决策、约定/契约、未决问题、已知风险、文件/模块归属或与其他框的交接点。completedTasks 按 taskId 更新；列表默认追加去重；replaceFields 可替换指定数组字段。',
    parameters: {
      type: 'object',
      properties: {
        responsibilities: { type: 'string', description: '长期职责（整体替换，可选）。' },
        completedTasks: {
          type: 'array',
          description: '已完成任务条目；按 taskId 更新或追加。',
          items: {
            type: 'object',
            properties: {
              taskId: { type: 'string' },
              title: { type: 'string' },
              summary: { type: 'string' },
              changedFiles: { type: 'array', items: { type: 'string' } },
              interfaceChanges: { type: 'array', items: { type: 'string' } },
              decisions: { type: 'array', items: { type: 'string' } },
              artifacts: { type: 'array', items: { type: 'string' } },
            },
            required: ['taskId'],
            additionalProperties: false,
          },
        },
        decisions: { type: 'array', items: { type: 'string' }, description: '关键决策（可追加）。' },
        contracts: { type: 'array', items: { type: 'string' }, description: '约定/接口契约（可追加）。' },
        openQuestions: { type: 'array', items: { type: 'string' }, description: '未决问题（可追加）。' },
        knownRisks: { type: 'array', items: { type: 'string' }, description: '已知风险（可追加）。' },
        fileOwnership: {
          type: 'array',
          description: '相关文件/模块归属。',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string' },
              module: { type: 'string' },
              taskId: { type: 'string' },
              note: { type: 'string' },
            },
            additionalProperties: false,
          },
        },
        handoffPoints: {
          type: 'array',
          description: '与其他协作框的交接点。',
          items: {
            type: 'object',
            properties: {
              otherBoxId: { type: 'string' },
              files: { type: 'array', items: { type: 'string' } },
              note: { type: 'string' },
              taskId: { type: 'string' },
            },
            additionalProperties: false,
          },
        },
        replaceFields: {
          type: 'array',
          items: { type: 'string', enum: ['completedTasks', 'decisions', 'contracts', 'openQuestions', 'knownRisks', 'fileOwnership', 'handoffPoints'] },
          description: '可选：将列出的数组字段用本次传入值替换（未传则清空），而不是追加/去重。',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          boxId: { type: 'string' },
          updatedAt: { type: 'string' },
          source: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['ok', 'note'],
        additionalProperties: false,
      },
      render: (_args, value) => outputText(value.note || (value.ok ? '已更新本协作框账本。' : '更新本协作框账本失败。')),
    },
    async execute(args, exec) {
      const fields = ['responsibilities', 'completedTasks', 'decisions', 'contracts', 'openQuestions', 'knownRisks', 'fileOwnership', 'handoffPoints']
      const patch = {}
      for (const field of fields) if (args && args[field] !== undefined) patch[field] = args[field]
      try {
        return await engine.toolUpdateBoxLedger({
          sessionId: exec.agent.id,
          patch,
          replaceFields: Array.isArray(args?.replaceFields) ? args.replaceFields : [],
        })
      } catch (error) {
        return {
          ok: false, boxId: '', updatedAt: '', source: '',
          note: `更新协作框账本失败：${error instanceof Error ? error.message : String(error)}`,
        }
      }
    },
  }

  const toolReportTask = {
    name: 'collab_report_task',
    description: '协作框完成工作包后的结构化回报工具。每个工作包完成后一次回报（不要只在对话里说完成；遇阻塞/需确认除外）；保留 summary/changedFiles/artifacts/decisions 供账本写回与验收。outcome 为 done / failed / blocked / needs_input；attempt 填派发消息里的派发序号以识别重复或迟到回报。',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '任务编号，如 T-2。' },
        attempt: { type: 'integer', description: '派发消息中的「本次派发序号（attempt）」，原样回填。' },
        outcome: { type: 'string', enum: ['done', 'failed', 'blocked', 'needs_input'] },
        summary: { type: 'string', description: '完成摘要或失败原因。' },
        artifacts: {
          type: 'array',
          description: '产物列表（文件路径或链接）。',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              path: { type: 'string' },
              url: { type: 'string' },
              kind: { type: 'string' },
            },
            required: ['title'],
            additionalProperties: false,
          },
        },
        changedFiles: { type: 'array', items: { type: 'string' }, description: '变更文件列表。' },
        decisions: { type: 'array', items: { type: 'string' }, description: '可选：关键决策/接口设计决策（回报时同步到协作框账本的关键决策）。' },
        interfaceChanges: { type: 'array', items: { type: 'string' }, description: '可选：接口/契约变更（回报时同步到协作框账本的接口变更）。' },
        tests: { type: 'array', items: { type: 'string' }, description: '测试命令与结果摘要。' },
        question: { type: 'string', description: 'outcome 为 blocked / needs_input 时必填：需要用户拍板或补充的信息。' },
      },
      required: ['taskId', 'outcome', 'summary'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          accepted: { type: 'boolean' },
          duplicate: { type: 'boolean' },
          taskId: { type: 'string' },
          status: { type: 'string' },
          note: { type: 'string' },
          // T-13/T-14: done reports accepted by auto-approval also carry whether
          // this report was auto-accepted. Must be declared here: DSH validates
          // tool output strictly (additionalProperties: false), otherwise every
          // outcome=done report fails with "value.autoAccepted is not a declared property".
          autoAccepted: { type: 'boolean', description: '本次回报是否被工程自动审批自动验收通过（仅 outcome=done 且进入自动验收路径时返回）。' },
        },
        required: ['accepted', 'duplicate', 'taskId', 'status', 'note'],
        additionalProperties: false,
      },
      render: (_args, value) => outputText(value.note),
    },
    async execute(args, exec) {
      return engine.report({
        sessionId: exec.agent.id,
        taskId: args.taskId,
        attempt: args.attempt ?? null,
        outcome: args.outcome,
        summary: args.summary,
        artifacts: args.artifacts || [],
        changedFiles: args.changedFiles || [],
        decisions: args.decisions || [],
        interfaceChanges: args.interfaceChanges || [],
        tests: args.tests || [],
        question: args.question || '',
      })
    },
  }

  const toolGithubSubmission = {
    name: 'collab_github_submission',
    description: 'GitHub 发布单执行工具：仅工程配置的发布执行者协作框（默认 BX-3）可用。action=list 查看分配给你的发布单；get 读取冻结清单（含拟推送新分支、commit SHA、提交信息、文件清单与风险）；claim 领取待执行发布单（pending→executing）；report 回报执行证据：status 为 executing/pushed/pr_created/failed，已推送/PR 必须提供 branch、commitSha，PR 已创建必须提供与目标仓库一致的 https://github.com/<owner>/<repo>/pull/<n>，失败必须提供 error 与可脱敏日志 logs。只允许推送到发布单指定的新分支；不得 force push、不得删除分支、不得直推受保护主线。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'get', 'claim', 'report'], description: '操作类型。' },
        submissionId: { type: 'string', description: '发布单编号（SUB-n）；get/claim/report 必填。' },
        status: { type: 'string', enum: ['executing', 'pushed', 'pr_created', 'failed'], description: 'report 时的状态。' },
        branch: { type: 'string', description: 'report pushed/pr_created 时的已推送新分支名（必须等于发布单 branchName）。' },
        commitSha: { type: 'string', description: 'report pushed/pr_created 时的完整（或 7–64 位）commit SHA。' },
        prUrl: { type: 'string', description: 'report pr_created 时的 PR 链接。' },
        error: { type: 'string', description: 'report failed 时的可读失败原因。' },
        prError: { type: 'string', description: '可选：已推送但未能创建 PR 时的原因（report pushed 时可带；保留已推送分支/提交）。' },
        logs: { type: 'array', items: { type: 'string' }, description: 'report 时的执行日志（host 会脱敏并截断）。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          submissionId: { type: 'string' },
          status: { type: 'string' },
          note: { type: 'string' },
          detail: { type: 'string' },
        },
        required: ['ok', 'note', 'detail'],
        additionalProperties: false,
      },
      render: (_args, value) => outputText(value.note || (value.ok ? 'GitHub 发布单操作完成。' : 'GitHub 发布单操作失败。')),
    },
    async execute(args, exec) {
      try {
        const result = await engine.toolGithubSubmission({
          sessionId: exec.agent.id,
          action: args?.action || '',
          submissionId: args?.submissionId || '',
          status: args?.status || '',
          branch: args?.branch || '',
          commitSha: args?.commitSha || '',
          prUrl: args?.prUrl || '',
          error: args?.error || '',
          prError: args?.prError || '',
          logs: Array.isArray(args?.logs) ? args.logs : [],
        })
        return { ...result, detail: result.detail || '' }
      } catch (error) {
        return {
          ok: false,
          submissionId: args?.submissionId || '',
          status: '',
          note: `GitHub 发布单操作失败：${error instanceof Error ? error.message : String(error)}`,
          detail: '',
        }
      }
    },
  }

  // ---------------------------------------------------------------- agent scoping

  const agentScopes = new Map()

  function disposeScope(scope) {
    for (const dispose of [...(scope.disposers || []), scope.sectionDisposer, scope.writeDisposer]) {
      try { dispose?.() } catch { /* already disposed */ }
    }
    scope.disposers = []
  }

  function setupAgent(agent) {
    if (!engine.loaded) return
    const sessionId = agent.id
    if (agentScopes.has(sessionId)) return
    const binding = engine.findBindingBySession(sessionId)
    if (!binding) return
    const scope = { agent, projectId: binding.project.id, role: binding.role, boxId: binding.box?.id || null, disposers: [], sectionDisposer: null, writeDisposer: null }
    try {
      if (binding.role === 'steward') {
        scope.disposers.push(agent.ctx.tools.register(toolProposePlan))
        scope.disposers.push(agent.ctx.tools.register(toolBoardOverview))
        scope.disposers.push(agent.ctx.tools.register(toolAskUser))
        scope.disposers.push(agent.ctx.tools.register(toolRequestAuthorization))
        scope.disposers.push(agent.ctx.tools.register(toolReadAttachment))
        scope.disposers.push(agent.ctx.tools.register(toolReadLedger))
        if (binding.project.config.steward.canWriteProjectFiles) {
          scope.writeDisposer = agent.ctx.tools.register(toolWriteProjectFile)
        }
        scope.sectionDisposer = agent.ctx.systemPrompt.section({
          name: 'collab-workbench:steward-persona',
          order: 2500,
          interpolate: false,
          text: () => engine.stewardPersonaText(binding.project.id),
        })
        try {
          const preset = binding.project.config.steward.permissionPreset
          if (preset) ctx.get('permissionPresets')?.set(agent.session, preset)
        } catch (error) { warn('应用管家权限预设失败', error) }
        try {
          const { provider, model } = binding.project.config.steward
          if (provider && model) agent.model.select({ provider, model })
        } catch (error) { warn('应用管家模型失败', error) }
      } else {
        scope.disposers.push(agent.ctx.tools.register(toolReportTask))
        scope.disposers.push(agent.ctx.tools.register(toolUpdateBoxLedger))
        scope.disposers.push(agent.ctx.tools.register(toolGithubSubmission))
        try {
          const presetId = ctx.get('agentPresets')?.presetForSession(agent.session)
          if (presetId) binding.box.sessionExpert = presetId
        } catch { /* ignore */ }
      }
    } catch (error) {
      warn('注册协作会话作用域失败', error)
    }
    agentScopes.set(sessionId, scope)
  }

  function ensureStewardScope(projectId) {
    try {
      const project = engine.getProject(projectId)
      const agent = ctx.agents.get(project.stewardSessionId)
      if (agent) setupAgent(agent)
    } catch (error) { warn('初始化管家作用域失败', error) }
  }

  function syncStewardScope(projectId) {
    let project
    try { project = engine.getProject(projectId) } catch { return }
    const agent = ctx.agents.get(project.stewardSessionId)
    if (!agent) return
    if (!agentScopes.has(project.stewardSessionId)) { setupAgent(agent); return }
    const scope = agentScopes.get(project.stewardSessionId)
    if (!scope) return
    try {
      const wantWrite = Boolean(project.config.steward.canWriteProjectFiles)
      if (wantWrite && !scope.writeDisposer) scope.writeDisposer = agent.ctx.tools.register(toolWriteProjectFile)
      if (!wantWrite && scope.writeDisposer) {
        try { scope.writeDisposer() } catch { /* ignore */ }
        scope.writeDisposer = null
      }
      const preset = project.config.steward.permissionPreset
      if (preset) ctx.get('permissionPresets')?.set(agent.session, preset)
      const { provider, model } = project.config.steward
      if (provider && model) agent.model.select({ provider, model })
    } catch (error) { warn('同步管家作用域失败', error) }
  }

  ctx.on('agent/created', ({ agent }) => {
    try { setupAgent(agent) } catch (error) { warn('agent/created setup failed', error) }
  })
  ctx.on('agent/disposed', ({ agent }) => {
    const scope = agentScopes.get(agent.id)
    if (!scope) return
    disposeScope(scope)
    agentScopes.delete(agent.id)
  })
  ctx.effect(() => () => {
    for (const [id, scope] of agentScopes) {
      disposeScope(scope)
      agentScopes.delete(id)
    }
  }, 'collab-workbench: agent scopes')

  // ---------------------------------------------------------------- snapshot extras

  let modelCache = null
  async function listModels() {
    if (modelCache && Date.now() - modelCache.at < 30000) return modelCache.value
    const out = []
    try {
      const catalog = await ctx.sessionController.modelCatalog()
      for (const group of catalog?.groups || []) {
        for (const model of group.models || []) {
          out.push({ provider: group.id, providerName: group.name || group.id, model: model.id, name: model.name || model.id })
        }
      }
    } catch (error) { warn('读取模型目录失败', error) }
    modelCache = { at: Date.now(), value: out }
    return out
  }

  async function listPresets() {
    try {
      const list = await ctx.get('agentPresets')?.list?.() || []
      return (Array.isArray(list) ? list : []).map(p => ({ id: p.id, name: p.name || p.id, description: p.description || '' }))
    } catch { return [] }
  }

  function listWorkspaces() {
    try {
      return ctx.workspaceRegistry.list().map(w => ({ id: w.id, title: w.title, path: w.path }))
    } catch { return [] }
  }

  async function listWorkspaceSessions(project) {
    if (!project) return []
    let workspace = null
    try {
      workspace = project.workspaceId ? ctx.workspaceRegistry.get(project.workspaceId) : null
      if (!workspace) workspace = ctx.workspaceRegistry.list().find(w => samePath(w.path, project.workspaceDir)) || null
    } catch { /* ignore */ }
    let rows = []
    try {
      const result = await ctx.sessionController.list({}, AbortSignal.timeout(8000))
      rows = result?.items || []
    } catch (error) { warn('读取会话列表失败', error); return [] }
    const memberIds = workspace ? new Set(workspace.sessionIds) : null
    const boundElsewhere = new Set()
    for (const p of engine.state.projects) {
      for (const box of p.boxes) if (!box.unboundAt) boundElsewhere.add(box.sessionId)
      boundElsewhere.add(p.stewardSessionId)
    }
    return rows
      .filter(row => {
        if (!row || row.origin === 'subagent' || row.parentSessionId) return false
        if (memberIds && memberIds.has(row.sessionId)) return true
        return samePath(row.cwd || '', project.workspaceDir)
      })
      .map(row => {
        const values = row.projections?.values || {}
        return {
          sessionId: row.sessionId,
          title: typeof values.title === 'string' && values.title ? values.title : `会话 ${String(row.sessionId).replace(/^session-/, '').slice(0, 8)}`,
          cwd: row.cwd || '',
          running: Boolean(row.running),
          agentAvailable: Boolean(row.agentAvailable),
          blank: Boolean(row.blank),
          updatedAt: row.updatedAt || 0,
          bound: boundElsewhere.has(row.sessionId),
          isSteward: row.sessionId === project.stewardSessionId,
        }
      })
  }

  // ---------------------------------------------------------------- WorkBuddy experts / image limits

  async function listExperts() {
    try {
      const svc = ctx.get('experts')
      if (!svc || typeof svc.list !== 'function') return { available: false, items: [] }
      const result = await svc.list()
      const items = (result?.experts || []).map(e => ({
        id: e.id,
        displayName: e.displayName || e.name || e.id,
        description: e.description || '',
        avatarUrl: e.avatarUrl || '',
        broken: e.broken || '',
      }))
      return { available: true, items }
    } catch (error) {
      warn('读取专家列表失败', error)
      return { available: false, items: [] }
    }
  }

  async function expertDisplayName(expertId, fallback = '') {
    if (!expertId) return fallback
    try {
      const list = await ctx.get('experts')?.list?.()
      const card = (list?.experts || []).find(e => e.id === expertId)
      if (card) return card.displayName || card.name || expertId
    } catch { /* ignore */ }
    return fallback || expertId
  }

  /** Display the expert a session currently uses: live WorkBuddy expert > box selection > agent preset. */
  async function currentExpertName(project, sessionId) {
    const experts = ctx.get('experts')
    const live = experts?.stateOf?.(sessionId)?.id
    const box = project?.boxes?.find(b => b.sessionId === sessionId && !b.unboundAt)
    const id = live || box?.expertId || ''
    if (id) return expertDisplayName(id, box?.expertName || live || id)
    if (box?.expertName) return box.expertName
    try {
      const agent = ctx.agents.get(sessionId)
      const session = agent?.session || ctx.sessions.get(sessionId)
      const presets = ctx.get('agentPresets')
      let presetId = null
      if (session) presetId = presets?.presetForSession?.(session) || session.header?.agentPreset || null
      if (!presetId) presetId = (await sessionInfo(sessionId)).agentPreset || null
      if (presetId) {
        const list = (await presets?.list?.()) || []
        const entry = Array.isArray(list) ? list.find(p => p.id === presetId) : null
        return entry?.name || presetId
      }
    } catch { /* ignore */ }
    return box?.sessionExpert || ''
  }

  /** Make sure the WorkBuddy expert saved on a box is composed before its next turn. */
  async function ensureBoxExpert(project, box) {
    const experts = ctx.get('experts')
    if (!experts || typeof experts.switch !== 'function' || !box?.expertId) return
    try {
      let agent = ctx.agents.get(box.sessionId)
      if (!agent && typeof ctx.sessionController.resolveAgent === 'function') {
        const resolved = await ctx.sessionController.resolveAgent(box.sessionId)
        agent = resolved?.agent || null
      }
      if (!agent) return
      const state = experts.stateOf?.(box.sessionId)
      if (state?.id === box.expertId) return
      if (agent.status === 'running') return
      const result = await experts.switch(agent, box.expertId)
      if (result?.kind === 'error') warn('协作框专家生效失败', result.text)
    } catch (error) { warn('协作框专家生效失败', error) }
  }

  /**
   * Validate the WorkBuddy expert, apply it to the box session (live agent,
   * resumed cold agent, or queued after the running turn) and persist the selection.
   */
  async function applyBoxExpert(projectId, boxId, expertId, fallbackName = '') {
    const project = engine.getProject(projectId)
    const box = project.boxes.find(b => b.id === boxId)
    if (!box) throw new Error(`协作框不存在：${boxId}`)
    if (box.unboundAt) throw new Error('协作框已解绑，不能切换专家')
    const experts = ctx.get('experts')
    const id = typeof expertId === 'string' ? expertId.trim() : ''
    let name = ''
    if (id) {
      if (!experts || typeof experts.switch !== 'function') throw new Error('本机未安装 WorkBuddy 专家插件（dsh-workbuddy-expert），无法切换专家')
      if (typeof experts.list === 'function') {
        const listed = await experts.list()
        const card = (listed?.experts || []).find(e => e.id === id)
        if (!card) throw new Error(`专家不存在：${id}`)
        if (card.broken) throw new Error(`专家 ${id} 不可用：${card.broken}`)
        name = card.displayName || card.name || card.id || id
      } else name = fallbackName || id
    }
    let agent = ctx.agents.get(box.sessionId) || null
    if (!agent && typeof ctx.sessionController.resolveAgent === 'function') {
      try {
        const resolved = await ctx.sessionController.resolveAgent(box.sessionId)
        agent = resolved?.agent || null
      } catch (error) { warn('激活协作框会话失败', error) }
    }
    let note = ''
    let pending = false
    if (experts && agent) {
      const live = experts.stateOf?.(box.sessionId)
      const same = id ? live?.id === id : !live
      if (!same) {
        if (agent.status === 'running') {
          pending = true
          void (async () => {
            try {
              if (id) await experts.switch(agent, id)
              else if (typeof experts.clear === 'function') await experts.clear(agent)
            } catch (error) { warn('协作框专家切换失败', error) }
          })()
          note = '协作框正在执行任务，专家将在当前轮结束后生效'
        } else {
          const result = id ? await experts.switch(agent, id) : await experts.clear?.(agent)
          if (result && result.kind === 'error') throw new Error(result.text || '切换专家失败')
          note = result?.text || ''
        }
      }
    } else if (experts && !agent) {
      note = '协作框会话当前未激活，专家会在下次激活/派发前生效'
    }
    const saved = await engine.setBoxExpert({ projectId, boxId, expertId: id, expertName: name })
    return { ...saved, note, pending }
  }

  // ---------------------------------------------------------------- pending confirmations

  const PENDING_EVENT_KIND = { 'approval/request': 'approval', 'user-questions/request': 'question' }

  /** Live-agent liveness for a box session (ended/failed/closed sessions have no live agent). */
  function sessionAgentInfo(sessionId) {
    try {
      const agents = ctx.agents
      if (agents && typeof agents.get === 'function') return { known: true, agent: agents.get(sessionId) || null }
    } catch { /* registry unavailable → treat liveness as unknown */ }
    return { known: false, agent: null }
  }

  /** Sessions that may currently own a workbench prompt (active project, not unbound, not paused). */
  function activePromptBoxes() {
    const map = new Map()
    for (const project of engine.state.projects || []) {
      if (!project || project.archivedAt) continue
      for (const box of project.boxes || []) {
        if (!box || !box.sessionId || box.unboundAt || box.paused) continue
        if (!map.has(box.sessionId)) map.set(box.sessionId, { project, box })
      }
    }
    return map
  }

  function collectBoxDirectory() {
    const entries = []
    for (const project of engine.state.projects) {
      for (const box of project.boxes || []) {
        if (!box || !box.sessionId) continue
        const agentInfo = sessionAgentInfo(box.sessionId)
        const entry = {
          projectId: project.id,
          projectName: project.name,
          archived: Boolean(project.archivedAt),
          boxId: box.id,
          boxName: box.name || box.id,
          sessionId: box.sessionId,
          unbound: Boolean(box.unboundAt),
          paused: Boolean(box.paused),
        }
        if (agentInfo.known) entry.live = Boolean(agentInfo.agent)
        entries.push(entry)
      }
    }
    return entries
  }

  /**
   * Unsettled forwarded Remote events (approval/question waterfalls) are the
   * host-side pending-confirmation truth. `getPendingRemoteEvents()` returns
   * `{ event, agentId }` (agentId === root session id) and is cheap, so one
   * call serves every box. Falls back to sessionController.state().pendingInput
   * if the gateway service is not reachable.
   *
   * Only live, answerable box sessions are reported: paused/unbound/archived
   * boxes, sessions whose agent is gone (ended/failed/closed), and non-box
   * sessions are filtered out so a stale event can never become a permanent
   * prompt. Paused boxes are re-evaluated on every read (resuming restores).
   */
  async function collectPendingInputs() {
    const bySession = {}
    const eligible = activePromptBoxes()
    const accept = sessionId => {
      if (!eligible.has(sessionId)) return false
      const info = sessionAgentInfo(sessionId)
      return info.known ? Boolean(info.agent) : true
    }
    try {
      const gateway = typeof ctx.get === 'function' ? ctx.get('typertGateway') : null
      if (gateway && typeof gateway.getPendingRemoteEvents === 'function') {
        for (const entry of gateway.getPendingRemoteEvents() || []) {
          const sessionId = entry && entry.agentId
          const event = entry && entry.event
          if (!sessionId || typeof event !== 'string' || !accept(sessionId)) continue
          const kind = PENDING_EVENT_KIND[event] || 'other'
          const list = bySession[sessionId] || (bySession[sessionId] = [])
          if (!list.includes(kind)) list.push(kind)
        }
        return bySession
      }
    } catch (error) { warn('读取待确认请求失败', error) }
    const controller = ctx.sessionController
    if (!controller || typeof controller.state !== 'function') return bySession
    const sessionIds = [...eligible.keys()].filter(accept)
    const timeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(1500) : undefined
    await Promise.all(sessionIds.map(async sessionId => {
      try {
        const state = await controller.state({ sessionId }, timeout)
        if (state && state.active === false) return // cold/closed/failed session: unanswerable pending input
        const kinds = Array.isArray(state?.pendingInput) ? [...new Set(state.pendingInput)] : []
        if (kinds.length) bySession[sessionId] = kinds
      } catch { /* session may be unavailable or closed */ }
    }))
    return bySession
  }

  async function buildState(projectId) {
    const snap = await engine.snapshot({ projectId: projectId || null })
    try { snap.models = await listModels() } catch { snap.models = [] }
    try { snap.presets = await listPresets() } catch { snap.presets = [] }
    snap.workspaces = listWorkspaces()
    try { snap.permissionPresets = ctx.get('permissionPresets')?.catalog?.()?.options || [] } catch { snap.permissionPresets = [] }
    try { snap.experts = await listExperts() } catch { snap.experts = { available: false, items: [] } }
    try {
      const att = ctx.get('attachments')
      if (att?.imageLimits) snap.attachmentLimits = { ...att.imageLimits }
    } catch { /* optional */ }
    if (snap.project) {
      snap.workspaceSessions = await listWorkspaceSessions(engine.getProject(snap.project.id))
      const expertsSvc = ctx.get('experts')
      if (snap.experts?.available && expertsSvc?.stateOf) {
        for (const box of snap.project.boxes || []) {
          try {
            const state = expertsSvc.stateOf(box.sessionId)
            if (state?.id) {
              box.liveExpertId = state.id
              box.liveExpertName = (snap.experts.items.find(e => e.id === state.id) || {}).displayName || state.id
            }
          } catch { /* ignore */ }
        }
      }
    } else {
      snap.workspaceSessions = []
    }
    try {
      const pendingInputs = await collectPendingInputs()
      snap.pendingInputs = pendingInputs
      snap.boxDirectory = collectBoxDirectory()
      if (snap.project) {
        for (const box of snap.project.boxes || []) {
          box.pendingInput = Array.isArray(pendingInputs[box.sessionId]) ? pendingInputs[box.sessionId] : []
          const agentInfo = sessionAgentInfo(box.sessionId)
          if (agentInfo.known) box.live = Boolean(agentInfo.agent)
        }
      }
    } catch (error) {
      warn('附加待确认状态失败', error)
      if (!snap.pendingInputs) snap.pendingInputs = {}
      if (!Array.isArray(snap.boxDirectory)) snap.boxDirectory = collectBoxDirectory()
    }
    return snap
  }

  // ---------------------------------------------------------------- UI RPC

  const actions = {
    createProject: async a => {
      const result = await engine.createProject({ name: a.name, workspaceDir: a.workspaceDir, workspaceId: a.workspaceId || null })
      ensureStewardScope(result.projectId)
      return result
    },
    updateProject: async a => {
      const result = await engine.updateProject({ projectId: a.projectId, patch: { name: a.name, config: a.config } })
      syncStewardScope(a.projectId)
      return result
    },
    archiveProject: a => engine.updateProject({ projectId: a.projectId, patch: { archived: Boolean(a.archived) } }),
    deleteProject: a => engine.deleteProject({ projectId: a.projectId, confirm: Boolean(a.confirm) }),
    rebindSteward: async a => {
      const result = await engine.rebindSteward({ projectId: a.projectId, sessionId: a.sessionId || null })
      ensureStewardScope(a.projectId)
      syncStewardScope(a.projectId)
      return result
    },
    bindBox: async a => {
      const result = await engine.bindBox({ projectId: a.projectId, sessionId: a.sessionId, name: a.name, responsibilities: a.responsibilities, scopePaths: a.scopePaths, expertId: a.expertId || '', identity: a.identity ?? null })
      // A bound session may already have a live agent (opened in the native UI): attach the report tool now.
      try {
        const agent = ctx.agents.get(a.sessionId)
        if (agent) setupAgent(agent)
      } catch (error) { warn('初始化协作框作用域失败', error) }
      if (a.expertId) {
        try {
          const expertResult = await applyBoxExpert(a.projectId, result.boxId, a.expertId)
          return { ...result, ...expertResult }
        } catch (error) {
          warn('绑定后切换专家失败', error)
          return { ...result, expertWarning: error instanceof Error ? error.message : String(error) }
        }
      }
      return result
    },
    updateBox: a => engine.updateBox({ projectId: a.projectId, boxId: a.boxId, patch: a.patch || {} }),
    setBoxExpert: a => applyBoxExpert(a.projectId, a.boxId, a.expertId || ''),
    unbindBox: a => engine.unbindBox({ projectId: a.projectId, boxId: a.boxId }),
    addManualTask: a => engine.addManualTask(a),
    editTask: a => engine.editTask({ projectId: a.projectId, taskId: a.taskId, patch: a.patch || {} }),
    deleteTask: a => engine.deleteTask({ projectId: a.projectId, taskId: a.taskId }),
    cleanupWorktree: a => engine.cleanupWorktree({ projectId: a.projectId, taskId: a.taskId, confirm: Boolean(a.confirm) }),
    updatePlan: a => engine.updatePlan({ projectId: a.projectId, planId: a.planId, summary: a.summary, tasks: a.tasks }),
    checkPlanOverlap: a => engine.checkPlanOverlap({ projectId: a.projectId, planId: a.planId, tasks: a.tasks }),
    checkTaskOverlap: a => engine.checkTaskOverlap({ projectId: a.projectId, taskId: a.taskId, touches: a.touches }),
    confirmPlan: a => engine.confirmPlan({ projectId: a.projectId, planId: a.planId, tasks: a.tasks, allowOverlap: Boolean(a.allowOverlap), allowDuplicate: Boolean(a.allowDuplicate) }),
    discardPlan: a => engine.discardPlan({ projectId: a.projectId, planId: a.planId }),
    submitRequirement: a => engine.submitRequirement({ projectId: a.projectId, text: a.text, attachments: a.attachments }),
    answerQuestion: a => engine.answerQuestion({ projectId: a.projectId, questionId: a.questionId, answer: a.answer }),
    askStewardProgress: a => engine.askStewardProgress({ projectId: a.projectId }),
    confirmGate2: a => engine.confirmGate2({ projectId: a.projectId, taskId: a.taskId, allowOverlap: Boolean(a.allowOverlap), allowDuplicate: Boolean(a.allowDuplicate) }),
    acceptTask: a => engine.acceptTask({ projectId: a.projectId, taskId: a.taskId, comment: a.comment || '' }),
    rejectTask: a => engine.rejectTask({ projectId: a.projectId, taskId: a.taskId, feedback: a.feedback }),
    cancelTask: a => engine.cancelTask({ projectId: a.projectId, taskId: a.taskId, reason: a.reason || '' }),
    unblockTask: a => engine.unblockTask({ projectId: a.projectId, taskId: a.taskId, resolution: a.resolution || 'redispatch', note: a.note || '' }),
    retryTask: a => engine.retryTask({ projectId: a.projectId, taskId: a.taskId }),
    resolveBlockedQuestion: a => engine.resolveBlockedQuestion({ projectId: a.projectId, taskId: a.taskId, answer: a.answer }),
    ackAlert: a => engine.ackAlert({ projectId: a.projectId, alertId: a.alertId }),
    saveMilestone: a => engine.saveMilestone({
      projectId: a.projectId, id: a.id || '', name: a.name, description: a.description || '', dueDate: a.dueDate || null,
      ...(a && Object.prototype.hasOwnProperty.call(a, 'startAt') ? { startAt: a.startAt } : {}),
      ...(a && Object.prototype.hasOwnProperty.call(a, 'offPeak') ? { offPeak: a.offPeak } : {}),
    }),
    stopMilestoneAutonomy: a => engine.stopMilestoneAutonomy({ projectId: a.projectId, milestoneId: a.milestoneId }),
    deleteMilestone: a => engine.deleteMilestone({ projectId: a.projectId, milestoneId: a.milestoneId }),
    githubConnection: a => engine.githubConnection({ projectId: a.projectId }),
    githubPreview: a => engine.previewGithubSubmission({
      projectId: a.projectId, taskIds: a.taskIds, sourceRef: a.sourceRef || '', baseRef: a.baseRef || '',
      commitMessage: a.commitMessage || '', branchName: a.branchName || '',
    }),
    githubCreateSubmission: a => engine.createGithubSubmission({
      projectId: a.projectId, previewHash: a.previewHash || '', taskIds: a.taskIds, sourceRef: a.sourceRef || '', baseRef: a.baseRef || '',
      commitMessage: a.commitMessage || '', branchName: a.branchName || '',
    }),
    githubRetrySubmission: a => engine.retryGithubSubmission({ projectId: a.projectId, submissionId: a.submissionId }),
    githubCancelSubmission: a => engine.cancelGithubSubmission({ projectId: a.projectId, submissionId: a.submissionId, reason: a.reason || '' }),
    githubSubmission: a => engine.getGithubSubmission({ projectId: a.projectId, submissionId: a.submissionId }),
    githubSubmissions: a => engine.listGithubSubmissions({ projectId: a.projectId }),
  }

  async function handleRpc(body) {
    const action = body?.action
    if (typeof action !== 'string') throw new Error('缺少 action')
    if (action === 'state') return buildState(body.projectId || null)
    if (action === 'taskDetail') return engine.taskDetail({ projectId: body.projectId, taskId: body.taskId })
    if (action === 'readArtifact') return engine.readArtifact({ projectId: body.projectId, taskId: body.taskId, artifactId: body.artifactId })
    if (action === 'exportProject') return engine.exportProject({ projectId: body.projectId, format: body.format || 'md' })
    if (action === 'pendingAlerts') {
      const alerts = []
      for (const project of engine.state.projects) {
        if (project.archivedAt) continue
        for (const alert of project.alerts) {
          if (alert.ack || alert.resolvedAt) continue
          alerts.push({ projectId: project.id, projectName: project.name, ...alert })
        }
      }
      alerts.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      let pendingInputs = {}
      try { pendingInputs = await collectPendingInputs() } catch (error) { warn('读取待确认请求失败', error) }
      return { alerts: alerts.slice(0, 20), boxDirectory: collectBoxDirectory(), pendingInputs }
    }
    const handler = actions[action]
    if (!handler) throw new Error(`未知操作：${action}`)
    return handler(body)
  }

  ctx.effect(() => ctx.connection.fetch.register({
    path: RPC_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let body
      try { body = await request.json() } catch { return json(400, { ok: false, error: '请求体不是有效 JSON' }) }
      try {
        await ready
        const value = await handleRpc(body)
        return json(200, { ok: true, value })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return json(200, { ok: false, error: message })
      }
    },
  }), 'collab-workbench: rpc route')

  // Durable preview of images attached to steward messages; only images already
  // referenced by this project's stored user messages are served.
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/collab-workbench/image',
    methods: ['GET', 'HEAD'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const url = new URL(request.url, 'http://internal.invalid')
        const projectId = url.searchParams.get('projectId') || ''
        const attachmentId = url.searchParams.get('id') || ''
        if (!projectId || !attachmentId) return new Response('not found', { status: 404 })
        let ref = null
        const project = engine.state.projects.find(p => p.id === projectId)
        for (const message of project?.userMessages || []) {
          for (const att of message.attachments || []) {
            if (att.kind === 'image' && att.imageRef && att.imageRef.attachmentId === attachmentId) ref = att.imageRef
          }
        }
        if (!ref) return new Response('not found', { status: 404 })
        const attachments = ctx.get('attachments')
        if (!attachments || typeof attachments.readImage !== 'function') return new Response('unavailable', { status: 503 })
        const stored = await attachments.readImage(ref)
        const headers = {
          'content-type': stored.ref?.mediaType || ref.mediaType || 'application/octet-stream',
          'cache-control': 'private, max-age=3600',
          'content-length': String(stored.data.byteLength),
          'x-content-type-options': 'nosniff',
        }
        if (request.method === 'HEAD') return new Response(null, { headers })
        return new Response(stored.data, { headers })
      } catch {
        return new Response('not found', { status: 404 })
      }
    },
  }), 'collab-workbench: image route')

  // T-45: box avatar upload (POST raw image bytes) and read-only serving.
  const avatarErrorStatus = message => {
    if (/超过 2MB/.test(message)) return 413
    if (/仅支持 PNG\/JPG\/WebP/.test(message)) return 415
    if (/工程不存在|头像图片不存在/.test(message)) return 404
    return 400
  }
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/collab-workbench/box-avatar/upload',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const url = new URL(request.url, 'http://internal.invalid')
        const projectId = (url.searchParams.get('projectId') || '').trim()
        if (!projectId) return json(400, { ok: false, code: 'BAD_REQUEST', error: '缺少 projectId 参数' })
        const declared = (request.headers.get('content-type') || '').split(';')[0].trim()
        const declaredBytes = Number(request.headers.get('content-length') || 0)
        if (Number.isFinite(declaredBytes) && declaredBytes > BOX_IDENTITY_LIMITS.avatarMaxBytes) {
          return json(413, { ok: false, code: 'AVATAR_TOO_LARGE', error: '头像图片不能超过 2MB' })
        }
        let buffer
        try { buffer = Buffer.from(await request.arrayBuffer()) } catch { return json(400, { ok: false, code: 'BAD_REQUEST', error: '无法读取头像上传内容' }) }
        if (buffer.length > BOX_IDENTITY_LIMITS.avatarMaxBytes) return json(413, { ok: false, code: 'AVATAR_TOO_LARGE', error: '头像图片不能超过 2MB' })
        const stored = await engine.storeBoxAvatar({ projectId, data: buffer, mediaType: declared })
        const imageRef = stored.imageRef
        return json(200, {
          ok: true,
          imageRef,
          avatarUrl: `/api/collab-workbench/box-avatar?projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(imageRef.id)}`,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const status = avatarErrorStatus(message)
        const code = /超过 2MB/.test(message) ? 'AVATAR_TOO_LARGE'
          : /仅支持 PNG\/JPG\/WebP/.test(message) ? 'AVATAR_UNSUPPORTED_TYPE'
            : /类型不一致/.test(message) ? 'AVATAR_TYPE_MISMATCH'
              : /已损坏/.test(message) ? 'AVATAR_CORRUPT'
                : /为空/.test(message) ? 'AVATAR_EMPTY'
                  : /工程不存在|头像图片不存在/.test(message) ? 'PROJECT_NOT_FOUND'
                    : 'AVATAR_INVALID'
        warn('上传协作框头像失败', error)
        return json(status, { ok: false, code, error: message })
      }
    },
  }), 'collab-workbench: box avatar upload route')

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/collab-workbench/box-avatar',
    methods: ['GET', 'HEAD'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const url = new URL(request.url, 'http://internal.invalid')
        const projectId = url.searchParams.get('projectId') || ''
        const id = url.searchParams.get('id') || ''
        if (!projectId || !id) return new Response('not found', { status: 404 })
        const avatar = await engine.readBoxAvatar({ projectId, id })
        const headers = {
          'content-type': avatar.mediaType,
          'cache-control': 'private, max-age=3600',
          'content-length': String(avatar.data.byteLength),
          'x-content-type-options': 'nosniff',
        }
        if (request.method === 'HEAD') return new Response(null, { headers })
        return new Response(avatar.data, { headers })
      } catch {
        return new Response('not found', { status: 404 })
      }
    },
  }), 'collab-workbench: box avatar image route')

  // ---------------------------------------------------------------- init, recovery, timer

  let disposed = false
  let timer = null
  const ready = engine.init().catch(error => { warn('初始化失败', error) })
  try {
    for (const agent of ctx.agents.list()) setupAgent(agent)
  } catch (error) { warn('初始化已有会话作用域失败', error) }

  // T-50: auto-allow box session command/tool approvals ONLY for a running task
  // under a reached, non-stopped autonomous milestone. Registered prepend so it
  // answers before the interactive approval UI; all other requests call next()
  // and keep the normal approval flow. Uses DSH's documented approval/request
  // waterfall event — no DSH core/host or cross-plugin change is required.
  if (typeof ctx.on === 'function') {
    const approvalHandler = async (request, next) => {
      try {
        await ready
        const sessionId = request?.agent?.session?.id || request?.agent?.id || ''
        if (sessionId) {
          const decision = await engine.approvalAutonomyDecision({
            sessionId,
            toolName: request?.toolName || '',
            callId: request?.callId || '',
            reason: request?.reason || '',
          })
          if (decision?.allow === true) return 'allowed-once'
        }
      } catch (error) {
        warn('自主审批放行失败', error)
      }
      return next()
    }
    const disposeApproval = ctx.on('approval/request', approvalHandler, { prepend: true })
    if (typeof disposeApproval === 'function' && typeof ctx.effect === 'function') {
      ctx.effect(() => disposeApproval, 'collab-workbench: autonomy approval')
    }
  }

  ctx.effect(() => {
    ready.then(() => {
      if (disposed) return
      timer = setInterval(() => {
        engine.patrol().catch(error => warn('巡检失败', error))
      }, 5000)
      if (typeof timer.unref === 'function') timer.unref()
    })
    return () => {
      disposed = true
      if (timer) clearInterval(timer)
      timer = null
    }
  }, 'collab-workbench: patrol timer')
}
