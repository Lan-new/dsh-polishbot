/**
 * Domain engine of the AI collaboration workbench.
 *
 * Pure host-side logic with no DSH imports: task state machine, gates,
 * dependency scheduling, retries/rework/blocking, authorization checks,
 * worktree/merge/PR orchestration (through an injected git port), alerts,
 * questions, plans, requirements, audit events and persistence.
 *
 * The DSH host plugin (host/index.js) wires real services into `deps`;
 * tests wire deterministic fakes.
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { classifyAttachment, ATTACHMENT_LIMITS } from './attachment-content.js'
import {
  applyBoxLedgerPatch,
  boxLedgerMarkdown,
  boxLedgerRelativePath,
  emptyBoxLedger,
  normalizeBoxLedger,
  normalizeLedgerPath,
} from './ledger.js'
import {
  GITHUB_CONFIG_DEFAULTS,
  GITHUB_SUBMISSION_STATUSES,
  GITHUB_STATUS_LABELS,
  createGithubOps,
  normalizeGithubConfigPatch,
  redactSecrets,
  sanitizeGithubLogs,
  validateGithubBranchName,
  validateGithubCommitSha,
  validateGithubPrUrl,
} from './github.js'

export const STATE_VERSION = 1
export const STATUSES = ['draft', 'todo', 'ready', 'running', 'paused', 'review', 'done', 'failed', 'blocked', 'cancelled']
export const PRIORITIES = ['P0', 'P1', 'P2', 'P3']
const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2, P3: 3 }
export const BOARD_COLUMNS = ['draft', 'todo', 'running', 'review', 'done', 'blocked']
const TERMINAL = new Set(['done', 'cancelled'])

/** Legal status transitions enforced by the single state-machine implementation. */
export const ALLOWED_TRANSITIONS = {
  draft: ['todo', 'cancelled'],
  todo: ['ready', 'cancelled'],
  ready: ['running', 'cancelled', 'todo'],
  running: ['paused', 'review', 'failed', 'blocked', 'cancelled'],
  paused: ['running', 'blocked', 'cancelled'],
  review: ['done', 'ready', 'blocked', 'cancelled'],
  failed: ['running', 'blocked', 'ready', 'cancelled'],
  blocked: ['ready', 'running', 'cancelled', 'done'],
  done: ['ready'],
  cancelled: [],
}

export const DEFAULT_PERSONA = `你是本工程的管家：负责在多个协作框之间分工、排先后与交接，不做单个协作框的内部实现规划、不替协作框写内部步骤。你只决定由哪些协作框负责什么、谁先谁后与交接；每个协作框原则上只给一个完整工作包（同一框两件独立大事可拆两个包）。工作包写清目标、范围、必要约束、结果层验收口径、touches 与依赖，不写实现子步骤；标签/里程碑/截止日/优先级等非必要字段可按需省略；内部实现由协作框自行规划；每个工作包完成后一次回报（遇阻塞/需确认除外）。用户确认拆解与验收，你不得代替用户验收，不得修改协作框授权与分工。拆解前必须先调用 collab_board_overview（引擎 toolBoardOverview）查看任务板，并调用 collab_read_ledger 查看相关协作框账本；不能猜测其他协作框已做过什么。看板默认精简：需要任务完整回报时传 taskId，需要完整方案对齐/重叠详情或完整看板时传 full=true。涉及已有代码或文件时，必须引用具体任务号或账本（协作框/文件）作为依据；遇到重叠校验或「可能重复，先看账本」提示时，先查看对应任务号与账本再决定是否允许重叠或调整方案，不得无视提示直接确认。向用户汇报影响范围重叠时只用 overlapSummary 的一句摘要，并指向方案卡「影响范围校验」查看明细，不把文件清单或账本长明细贴进对话。用户随消息发送附件时，按需调用 collab_read_attachment 读取内容后再回答；读取失败时如实说明原因，不要要求用户手工粘贴，也不要编造未读到的内容。`

export function defaultProjectConfig() {
  return {
    integrationBranch: 'steward/integration',
    steward: { provider: '', model: '', persona: '', permissionPreset: '', canWriteProjectFiles: false },
    gates: { startConfirmMode: 'batch' },
    acceptance: { autoApprove: false },
    retry: { max: 3 },
    patrol: { intervalSec: 60 },
    stall: { timeoutMin: 30 },
    parallel: { max: 0 },
    offPeak: { custom: '' },
    github: { ...GITHUB_CONFIG_DEFAULTS },
    vcs: {
      enabled: true,
      prStrategy: 'perRequirement',
      prTarget: '',
      verifyCommand: '',
      worktreeCleanup: 'keep',
      worktreeBaseDir: '',
    },
    board: { hiddenColumns: [], sortBy: 'priority' },
  }
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

function iso(ms) {
  return new Date(ms).toISOString()
}

function errText(error) {
  return error instanceof Error ? error.message : String(error)
}

function compareGithubTaskIds(a, b) {
  const ax = String(a ?? '').match(/(\d+)|(\D+)/g) || []
  const bx = String(b ?? '').match(/(\d+)|(\D+)/g) || []
  const len = Math.max(ax.length, bx.length)
  for (let i = 0; i < len; i += 1) {
    const x = ax[i] || ''
    const y = bx[i] || ''
    if (x === y) continue
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
      const diff = Number(x) - Number(y)
      if (diff !== 0) return diff
      return x.length - y.length
    }
    return x < y ? -1 : 1
  }
  return 0
}

export function slugify(text) {
  const slug = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return slug || 'task'
}

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function cleanStringArray(value) {
  if (!Array.isArray(value)) return []
  return value.map(item => cleanString(typeof item === 'string' ? item : item?.toString?.() ?? '')).filter(Boolean)
}

function shortBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / 1024 / 1024)}MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`
  return `${bytes}B`
}

/**
 * Split browser attachments into display metadata (persisted with the user
 * message) and one-shot upload receipts (handed to the dispatch port only).
 * Receipts never reach state.json.
 */
function parseAttachments(value) {
  const display = []
  const receipts = []
  const list = Array.isArray(value) ? value.slice(0, 100) : []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const receiptId = cleanString(raw.receiptId).slice(0, 200)
    if (!receiptId) continue
    const imageRefRaw = raw.imageRef && typeof raw.imageRef === 'object' ? raw.imageRef : null
    const fileRefRaw = raw.fileRef && typeof raw.fileRef === 'object' ? raw.fileRef : null
    const isImage = raw.kind === 'image' && imageRefRaw && typeof imageRefRaw.attachmentId === 'string' && imageRefRaw.attachmentId
    const bytes = Number.isFinite(Number(raw.bytes)) ? Math.max(0, Math.floor(Number(raw.bytes))) : 0
    const item = { kind: isImage ? 'image' : 'file', name: cleanString(raw.name) || (isImage ? '图片' : '文件'), bytes }
    if (isImage) {
      item.mediaType = typeof imageRefRaw.mediaType === 'string' ? imageRefRaw.mediaType : ''
      item.width = Number(imageRefRaw.width) || 0
      item.height = Number(imageRefRaw.height) || 0
      const orig = imageRefRaw.originalDimensions
      item.imageRef = {
        attachmentId: imageRefRaw.attachmentId,
        mediaType: item.mediaType,
        bytes: Number(imageRefRaw.bytes) || bytes,
        width: item.width,
        height: item.height,
        ...(typeof imageRefRaw.name === 'string' && imageRefRaw.name ? { name: imageRefRaw.name } : {}),
        ...(orig && Number.isFinite(Number(orig.width)) && Number.isFinite(Number(orig.height))
          ? { originalDimensions: { width: Number(orig.width), height: Number(orig.height) } }
          : {}),
      }
    } else {
      // T-22: persist the DSH file attachmentId so the steward's read tool can
      // later resolve the bytes (previously only images kept a durable ref).
      const fileId = cleanString(fileRefRaw?.attachmentId).slice(0, 200)
      if (fileId) {
        item.fileRef = {
          attachmentId: fileId,
          name: cleanString(fileRefRaw.name) || item.name,
          bytes: Number.isFinite(Number(fileRefRaw.bytes)) ? Math.max(0, Math.floor(Number(fileRefRaw.bytes))) : bytes,
        }
      }
    }
    display.push(item)
    receipts.push({ receiptId, kind: item.kind })
  }
  return { display, receipts }
}

function attachmentIdOf(attachment) {
  if (!attachment || typeof attachment !== 'object') return ''
  if (attachment.kind === 'image') return cleanString(attachment.imageRef?.attachmentId)
  return cleanString(attachment.fileRef?.attachmentId)
}

function attachmentSizeLimit(classification) {
  if (classification.format === 'text') return ATTACHMENT_LIMITS.textBytes
  if (classification.format === 'image') return ATTACHMENT_LIMITS.imageBytes
  if (classification.format === 'pdf') return ATTACHMENT_LIMITS.pdfBytes
  if (['docx', 'xlsx', 'pptx'].includes(classification.format)) return ATTACHMENT_LIMITS.officeBytes
  if (classification.format === 'legacy') return ATTACHMENT_LIMITS.officeBytes
  return 0
}

function attachmentReadableHint(attachment) {
  const isImage = attachment.kind === 'image'
  const cls = classifyAttachment(attachment.name || '', isImage ? (attachment.mediaType || 'image/png') : '')
  if (isImage) return '图片｜已作为多模态输入随消息提供；如需图片文字可调用工具并传 mode="ocr"'
  if (cls.format === 'text') return `文本(${cls.subtype})｜可读取（小文本自动内联；较大文件用 startLine/maxChars 分段读取）`
  if (cls.format === 'pdf') {
    if (attachment.bytes > ATTACHMENT_LIMITS.pdfBytes) return `超过 PDF 解析上限（${Math.round(ATTACHMENT_LIMITS.pdfBytes / 1024 / 1024)}MB）｜可提示用户拆分或只发送关键页`
    return 'PDF｜可读取（用 page 按页定位；扫描件需 OCR 适配器）'
  }
  if (cls.format === 'docx') return 'Word(.docx)｜可读取（按标题/段落定位；用 startLine/maxChars 分段）'
  if (cls.format === 'xlsx') return 'Excel(.xlsx)｜可读取（用 sheet/range 定位工作表/单元格）'
  if (cls.format === 'pptx') return 'PPT(.pptx)｜可读取（用 page 按幻灯片定位）'
  if (cls.format === 'legacy') return `旧格式(.${cls.extension})｜需本机办公转换器转换后尽力读取`
  return '暂不支持自动读取｜请提示用户转换为支持格式或粘贴关键内容'
}

/**
 * T-29: normalize a task's `touches` (affected files / modules / interfaces).
 * Tokens are trimmed, path-like separators normalized, and deduplicated
 * case-insensitively while preserving display text. Arrays are the canonical
 * input; a single string is split by lines for tolerance.
 */
export function normalizeTouches(value) {
  const list = Array.isArray(value)
    ? value
    : (typeof value === 'string' ? value.split(/\r?\n/) : [])
  const out = []
  const seen = new Set()
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const text = normalizeLedgerPath(raw)
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text)
    if (out.length >= 200) break
  }
  return out
}

function touchKey(value) {
  return normalizeLedgerPath(typeof value === 'string' ? value : '')
}

function describeAttachments(attachments) {
  return attachments
    .map((a, index) => {
      const id = attachmentIdOf(a)
      const size = shortBytes(a.bytes)
      const refText = id ? `attachmentId=${id}` : 'attachmentId=未记录（历史附件；请重新发送后再读取）'
      return `[A${index + 1}] ${a.name}｜${a.kind === 'image' ? '图片' : '文件'}${size ? `｜${size}` : ''}｜${attachmentReadableHint(a)}｜${refText}`
    })
    .join('\n')
}

function attachmentRuleText() {
  return '- 附件读取：需要附件内容时调用 collab_read_attachment（优先传 attachmentId；也可传当前会话内唯一文件名 name）。文本/代码可用 startLine/maxChars 分段；PDF/PPT 用 page；Excel 用 sheet/range；图片已随消息作为多模态输入提供，如需图片文字可传 mode="ocr"。大文件请按页/分段读取后再回答，不要要求用户手工粘贴；读取失败时把工具返回的原因与建议如实告诉用户，不要编造未读到的内容，也不要读取当前会话之外的附件。'
}

function normalizeDateValue(value) {
  if (value === null || value === undefined || value === '') return null
  const ms = typeof value === 'number' ? value : Date.parse(String(value))
  if (!Number.isFinite(ms)) throw new Error(`无效的日期：${String(value)}`)
  return iso(ms)
}

// ---------------------------------------------------------------- T-50 milestone start time & full autonomy

export const AUTONOMY_LIMITS = Object.freeze({
  maxNeedsInputAutoAnswers: 2,
  maxStewardQuestionAutoAnswers: 3,
  auditMax: 300,
})

export const AUTONOMY_ANSWERS = Object.freeze({
  box: '自主模式自动裁决：请依据当前已授权分工、任务验收口径与现有方案自行决定并继续；如无法确定，请在回报中说明无法自动解决的具体阻塞点。',
  steward: '自主模式自动裁决：由管家依据当前授权、分工与方案自行决定并继续，无需等待用户；无法自动解决时请说明阻塞点并停止。',
})

/**
 * Milestone start time is a LOCAL wall-clock datetime (no timezone): accepts
 * YYYY-MM-DDTHH:mm (or space separator / optional seconds), returns canonical
 * minute precision. Empty/null clears it. Throws on malformed/nonexistent local
 * times so callers get an explicit error.
 */
function normalizeLocalDateTime(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error('开始时间格式应为本地日期时间 YYYY-MM-DDTHH:mm')
  const raw = value.trim()
  if (!raw) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw)
  if (!match) throw new Error('开始时间格式应为本地日期时间 YYYY-MM-DDTHH:mm')
  const year = Number(match[1]); const month = Number(match[2]); const day = Number(match[3])
  const hour = Number(match[4]); const minute = Number(match[5]); const second = match[6] ? Number(match[6]) : 0
  if (year < 1970 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    throw new Error('开始时间不是有效的本地日期时间')
  }
  const date = new Date(year, month - 1, day, hour, minute, second, 0)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
    || date.getHours() !== hour || date.getMinutes() !== minute || date.getSeconds() !== second) {
    throw new Error('开始时间不是有效的本地日期时间')
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function tryNormalizeStoredLocalDateTime(value) {
  try { return normalizeLocalDateTime(value) } catch { return null }
}

/** Convert a canonical local datetime to epoch ms in the host's local timezone (null when empty/invalid). */
export function localDateTimeToMs(value) {
  const normalized = tryNormalizeStoredLocalDateTime(value)
  if (!normalized) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(normalized)
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), 0, 0).getTime()
}

/**
 * DeepSeek off-peak (半价) default schedule, centralized for host, tests and UI contract.
 * Official rule: Beijing (UTC+8) Mon–Fri (excluding Chinese statutory holidays)
 * 09:00–12:00 and 14:00–18:00 are peak; all other times, including weekends and
 * Chinese statutory holidays all day, are off-peak. Beijing has no DST; use
 * fixed-offset arithmetic so host timezone/DST never affects the result.
 */
const BEIJING_OFFSET_MINUTES = 480
const BEIJING_OFFSET_MS = BEIJING_OFFSET_MINUTES * 60000
const DAY_MS = 24 * 60 * 60000
const MINUTE_MS = 60000

/**
 * Chinese statutory holiday days off (official 国务院办公厅 holiday arrangements,
 * Beijing dates). Weekends are always off-peak by the DeepSeek rule, including
 * adjusted working weekends (调休上班日). Update this list when a new year's
 * arrangement is published; years not listed fall back to weekends only.
 */
export const CN_STATUTORY_HOLIDAYS = Object.freeze([
  // 2025
  '2025-01-01',
  '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31', '2025-02-01', '2025-02-02', '2025-02-03', '2025-02-04',
  '2025-04-04', '2025-04-05', '2025-04-06',
  '2025-05-01', '2025-05-02', '2025-05-03', '2025-05-04', '2025-05-05',
  '2025-05-31', '2025-06-01', '2025-06-02',
  '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-04', '2025-10-05', '2025-10-06', '2025-10-07', '2025-10-08',
  // 2026 (国办发明电〔2025〕7号)
  '2026-01-01', '2026-01-02', '2026-01-03',
  '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-21', '2026-02-22', '2026-02-23',
  '2026-04-04', '2026-04-05', '2026-04-06',
  '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05',
  '2026-06-19', '2026-06-20', '2026-06-21',
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07',
  // 2027 (国办发明电〔2026〕10号)
  '2027-01-01', '2027-01-02', '2027-01-03',
  '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12', '2027-02-13',
  '2027-04-03', '2027-04-04', '2027-04-05',
  '2027-05-01', '2027-05-02', '2027-05-03', '2027-05-04', '2027-05-05',
  '2027-06-09',
  '2027-09-15',
  '2027-10-01', '2027-10-02', '2027-10-03', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07',
])
const CN_HOLIDAY_SET = new Set(CN_STATUTORY_HOLIDAYS)
const OFF_PEAK_DEFAULT_SUMMARY = '周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时'
const OFF_PEAK_PEAK_RANGES = Object.freeze([{ start: 9 * 60, end: 12 * 60 }, { start: 14 * 60, end: 18 * 60 }])

export const OFF_PEAK_SCHEDULE = Object.freeze({
  timezone: 'Asia/Shanghai',
  utcOffsetMinutes: BEIJING_OFFSET_MINUTES,
  mode: 'deepseek',
  label: '闲时（DeepSeek 半价时段）',
  summary: OFF_PEAK_DEFAULT_SUMMARY,
  windowText: `北京时间（UTC+8）默认闲时（DeepSeek）：${OFF_PEAK_DEFAULT_SUMMARY}`,
  note: '默认按 DeepSeek API 官方口径：北京时间周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰，其余时段（含周末及中国法定节假日全天）为闲时；可在「工程设置 → 运行规则 → 闲时时段」自定义（留空 = 本默认）',
})

const pad2 = n => String(n).padStart(2, '0')
const minutesToHHmm = mins => `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`

/**
 * Parse a custom off-peak schedule text. Format: `HH:mm-HH:mm` segments
 * separated by comma/、/;/newline, Beijing local time. Each segment is
 * [start, end); a segment may cross midnight (e.g. 22:00-08:00). 24:00 is
 * accepted as an end time. Empty/whitespace means "use DeepSeek default".
 */
export function parseOffPeakCustom(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return []
  const tokens = raw.split(/[,，、;；\n]+/).map(s => s.trim()).filter(Boolean)
  if (!tokens.length) return []
  if (tokens.length > 24) throw new Error('闲时时段最多 24 段')
  const ranges = []
  for (const token of tokens) {
    const match = /^(\d{1,2})[:：](\d{2})\s*[-–—~至到]\s*(\d{1,2})[:：](\d{2})$/.exec(token)
    const bad = () => { throw new Error(`闲时时段格式不正确：「${token}」，应为 HH:mm-HH:mm（24 小时制），多段用逗号分隔；留空使用 DeepSeek 默认闲时`) }
    if (!match) bad()
    const sh = Number(match[1]), sm = Number(match[2]), eh = Number(match[3]), em = Number(match[4])
    if (sh > 24 || sm > 59 || eh > 24 || em > 59 || (sh === 24 && sm !== 0) || (eh === 24 && em !== 0)) bad()
    const start = sh * 60 + sm
    if (start >= 1440) bad()
    let end = eh * 60 + em
    if (end === 0) end = 1440
    if (end > 1440) bad()
    if (end === start) bad()
    if (end < start) end += 1440
    ranges.push({ start, end })
  }
  return ranges
}

function offPeakRangeLabel(range) {
  const end = range.end > 1440 ? range.end - 1440 : range.end
  return `${minutesToHHmm(range.start)}-${minutesToHHmm(end)}`
}

/** Canonical custom schedule text; empty input stays empty (= DeepSeek default). */
export function normalizeOffPeakCustom(value) {
  const ranges = parseOffPeakCustom(value)
  return ranges.map(offPeakRangeLabel).join(', ')
}

function beijingClock(now) {
  const localMs = now + BEIJING_OFFSET_MS
  const localDayStart = Math.floor(localMs / DAY_MS) * DAY_MS
  const localMinutes = Math.floor((localMs - localDayStart) / MINUTE_MS)
  const localDate = new Date(localDayStart).toISOString().slice(0, 10)
  return {
    offsetMs: BEIJING_OFFSET_MS,
    localMs,
    localDayStart,
    dayStartEpochMs: localDayStart - BEIJING_OFFSET_MS,
    localMinutes,
    localDate,
    weekday: new Date(localDayStart).getUTCDay(),
    localTime: `${pad2(Math.floor(localMinutes / 60))}:${pad2(localMinutes % 60)}`,
  }
}

function mergeIntervals(list) {
  const sorted = list.filter(item => item && item.end > item.start).sort((a, b) => a.start - b.start || a.end - b.end)
  const merged = []
  for (const item of sorted) {
    const last = merged[merged.length - 1]
    if (last && item.start <= last.end) {
      if (item.end > last.end) last.end = item.end
    } else {
      merged.push({ start: item.start, end: item.end })
    }
  }
  return merged
}

function customOffPeakState(now, ranges, clock, custom) {
  const windows = []
  for (let d = -1; d <= 2; d++) {
    const dayStart = clock.dayStartEpochMs + d * DAY_MS
    for (const range of ranges) windows.push({ start: dayStart + range.start * MINUTE_MS, end: dayStart + range.end * MINUTE_MS })
  }
  const merged = mergeIntervals(windows)
  const current = merged.find(win => now >= win.start && now < win.end)
  if (current) {
    const next = merged.find(win => win.start >= current.end)
    return {
      active: true,
      phase: 'off_peak',
      windowStartMs: current.start,
      windowEndMs: current.end,
      nextOffPeakStartMs: next ? next.start : current.end + DAY_MS,
      nextOffPeakEndMs: current.end,
      mode: 'custom',
      custom,
      summary: `自定义闲时（每日，北京时间）：${custom}`,
      windowText: `北京时间（UTC+8）自定义闲时：每日 ${custom}`,
    }
  }
  const next = merged.find(win => win.start > now)
  const windowStartMs = next ? next.start : now + DAY_MS
  const windowEndMs = next ? next.end : windowStartMs + DAY_MS
  return {
    active: false,
    phase: 'peak',
    windowStartMs,
    windowEndMs,
    nextOffPeakStartMs: windowStartMs,
    nextOffPeakEndMs: windowEndMs,
    mode: 'custom',
    custom,
    summary: `自定义闲时（每日，北京时间）：${custom}`,
    windowText: `北京时间（UTC+8）自定义闲时：每日 ${custom}`,
  }
}

function deepseekOffPeakState(now, clock) {
  const peaks = []
  for (let d = -20; d <= 70; d++) {
    const shiftedDayStart = clock.localDayStart + d * DAY_MS
    const localDate = new Date(shiftedDayStart).toISOString().slice(0, 10)
    const weekday = new Date(shiftedDayStart).getUTCDay()
    if (weekday === 0 || weekday === 6 || CN_HOLIDAY_SET.has(localDate)) continue
    const dayStartEpoch = clock.dayStartEpochMs + d * DAY_MS
    for (const range of OFF_PEAK_PEAK_RANGES) {
      peaks.push({ start: dayStartEpoch + range.start * MINUTE_MS, end: dayStartEpoch + range.end * MINUTE_MS })
    }
  }
  const containing = peaks.find(peak => now >= peak.start && now < peak.end)
  const common = {
    mode: 'deepseek',
    custom: '',
    summary: OFF_PEAK_DEFAULT_SUMMARY,
    windowText: OFF_PEAK_SCHEDULE.windowText,
  }
  if (containing) {
    const nextOffPeakStartMs = containing.end
    const nextPeak = peaks.find(peak => peak.start >= nextOffPeakStartMs)
    const windowEndMs = nextPeak ? nextPeak.start : nextOffPeakStartMs + DAY_MS
    return {
      active: false,
      phase: 'peak',
      windowStartMs: nextOffPeakStartMs,
      windowEndMs,
      nextOffPeakStartMs,
      nextOffPeakEndMs: windowEndMs,
      ...common,
    }
  }
  let prevPeakEnd = null
  let nextPeak = null
  for (const peak of peaks) {
    if (peak.end <= now) prevPeakEnd = peak.end
    else if (peak.start > now) { nextPeak = peak; break }
  }
  const windowStartMs = prevPeakEnd ?? clock.dayStartEpochMs
  const windowEndMs = nextPeak ? nextPeak.start : now + 40 * DAY_MS
  const nextOffPeakStartMs = nextPeak ? nextPeak.end : windowEndMs + DAY_MS
  return {
    active: true,
    phase: 'off_peak',
    windowStartMs,
    windowEndMs,
    nextOffPeakStartMs,
    nextOffPeakEndMs: windowEndMs,
    ...common,
  }
}

/**
 * Pure clock helper for the effective off-peak schedule. `custom` is the
 * project's config.offPeak.custom text; empty/undefined means the DeepSeek
 * default. Only epoch arithmetic + UTC getters are used, so host timezone/DST
 * never affects the result.
 */
export function getOffPeakState(now = Date.now(), custom = '') {
  const clock = beijingClock(now)
  const customText = normalizeOffPeakCustom(custom)
  const state = customText
    ? customOffPeakState(now, parseOffPeakCustom(customText), clock, customText)
    : deepseekOffPeakState(now, clock)
  return {
    ...state,
    timezone: 'Asia/Shanghai',
    utcOffsetMinutes: BEIJING_OFFSET_MINUTES,
    localDate: clock.localDate,
    localTime: clock.localTime,
    nextOffPeakStartAt: iso(state.nextOffPeakStartMs),
    nextOffPeakEndAt: iso(state.nextOffPeakEndMs),
  }
}

/** Public window shape exposed on snapshot.offPeakWindow for BX-2 UI. */
function offPeakWindowView(now, project = null) {
  const custom = project?.config?.offPeak?.custom || ''
  return {
    ...OFF_PEAK_SCHEDULE,
    holidayYears: [2025, 2026, 2027],
    ...getOffPeakState(now, custom),
  }
}

/** Continuation prompt sent to a box when a peak-paused task resumes in the next off-peak window. */
export function buildOffPeakResumePrompt({ project, task, box, window = null } = {}) {
  const attempt = task?.currentAttempt || task?.dispatchCount || 1
  const lines = []
  lines.push('【AI 协作工作台 · 闲时恢复】')
  lines.push(`任务编号：${task?.id || ''}`)
  lines.push(`本次派发序号（attempt）：${attempt}`)
  lines.push(`工作包标题：${task?.title || ''}`)
  lines.push(`所属工程：${project?.name || ''}（${project?.workspaceDir || ''}）`)
  lines.push(`协作框：${box?.name || ''}（${box?.id || ''}）`)
  if (task?.branch) lines.push(`任务分支：${task.branch}`)
  if (task?.worktreePath) lines.push(`工作区（任务 worktree）：${task.worktreePath}`)
  lines.push('')
  lines.push(`峰值时段已结束，现已进入闲时时段（${window?.summary || OFF_PEAK_SCHEDULE.summary}）。请继续执行同一任务，复用并保留已有进度/改动，不要重复已完成的工作，不要重新建任务。`)
  lines.push('完成后按上面的原派发序号调用 collab_report_task 回报；需要用户补充或无法继续时按原规则回报 needs_input/blocked。')
  lines.push('')
  lines.push('原任务描述：')
  lines.push(task?.description || '（无）')
  if (Array.isArray(task?.acceptanceCriteria) && task.acceptanceCriteria.length) {
    lines.push('')
    lines.push('验收口径：')
    for (const [index, item] of task.acceptanceCriteria.entries()) lines.push(`${index + 1}. ${item}`)
  }
  return lines.join('\n')
}

/** Prompt sent to the steward when an older open question is auto-decided after autonomy starts. */
export function buildAutonomyDecisionPrompt({ question, scope } = {}) {
  const milestones = Array.isArray(scope?.milestones) ? scope.milestones : []
  const names = milestones.map(m => `「${m.name || ''}」${m.startAt ? `（开始时间 ${m.startAt}）` : ''}`).join('、') || '（自主里程碑）'
  const lines = []
  lines.push('【AI 协作工作台 · 全面自主裁决】')
  lines.push(`里程碑 ${names} 的开始时间已到，全面自主模式已开启。`)
  lines.push(`你之前的提问（${question?.id || 'Q'}）：${question?.text || ''}`)
  if (Array.isArray(question?.options) && question.options.length) lines.push(`当时选项：${question.options.join('；')}`)
  lines.push('请由你自行裁决并继续推进，不要再调用 collab_ask_user 等待用户回复；可调用 collab_board_overview / collab_read_ledger / collab_propose_plan 等按既有规则继续。若无法自动解决，请明确说明阻塞点并停止，不要伪造完成。')
  return lines.join('\n')
}

function normalizePriority(value) {
  const p = cleanString(value).toUpperCase()
  return PRIORITIES.includes(p) ? p : 'P1'
}

function normalizeAcceptance(value) {
  return cleanStringArray(value)
}

/** Deep merge a validated config patch into a project config. */
export function mergeProjectConfig(current, patch) {
  const next = clone(current)
  if (!patch || typeof patch !== 'object') return next
  const reject = message => { throw new Error(message) }

  if ('integrationBranch' in patch) {
    const v = cleanString(patch.integrationBranch)
    if (!v || /[\s~^:?*[\]\\]/.test(v) || v.includes('..')) reject('集成分支名不合法')
    next.integrationBranch = v
  }
  if (patch.steward && typeof patch.steward === 'object') {
    const s = patch.steward
    if ('provider' in s) next.steward.provider = cleanString(s.provider)
    if ('model' in s) next.steward.model = cleanString(s.model)
    if ('persona' in s) next.steward.persona = typeof s.persona === 'string' ? s.persona : ''
    if ('permissionPreset' in s) next.steward.permissionPreset = cleanString(s.permissionPreset)
    if ('canWriteProjectFiles' in s) next.steward.canWriteProjectFiles = Boolean(s.canWriteProjectFiles)
  }
  if (patch.gates && typeof patch.gates === 'object' && 'startConfirmMode' in patch.gates) {
    const mode = cleanString(patch.gates.startConfirmMode)
    if (!['batch', 'task', 'off'].includes(mode)) reject('开工确认模式只能是 batch / task / off')
    next.gates.startConfirmMode = mode
  }
  if (patch.acceptance && typeof patch.acceptance === 'object' && 'autoApprove' in patch.acceptance) {
    if (typeof patch.acceptance.autoApprove !== 'boolean') reject('自动审批开关必须是布尔值')
    if (!next.acceptance || typeof next.acceptance !== 'object') next.acceptance = { autoApprove: false }
    next.acceptance.autoApprove = patch.acceptance.autoApprove
  }
  if (patch.retry && typeof patch.retry === 'object' && 'max' in patch.retry) {
    const n = Number(patch.retry.max)
    if (!Number.isInteger(n) || n < 0 || n > 20) reject('重试上限必须是 0–20 的整数')
    next.retry.max = n
  }
  if (patch.patrol && typeof patch.patrol === 'object' && 'intervalSec' in patch.patrol) {
    const n = Number(patch.patrol.intervalSec)
    if (!Number.isFinite(n) || n < 5 || n > 3600) reject('巡检间隔必须在 5–3600 秒之间')
    next.patrol.intervalSec = Math.round(n)
  }
  if (patch.stall && typeof patch.stall === 'object' && 'timeoutMin' in patch.stall) {
    const n = Number(patch.stall.timeoutMin)
    if (!Number.isFinite(n) || n < 1 || n > 1440) reject('停滞阈值必须在 1–1440 分钟之间')
    next.stall.timeoutMin = n
  }
  if (patch.parallel && typeof patch.parallel === 'object' && 'max' in patch.parallel) {
    const n = Number(patch.parallel.max)
    if (!Number.isInteger(n) || n < 0 || n > 100) reject('最大并行数必须是 0–100 的整数')
    next.parallel.max = n
  }
  if (patch.vcs && typeof patch.vcs === 'object') {
    const v = patch.vcs
    if ('enabled' in v) next.vcs.enabled = Boolean(v.enabled)
    if ('prStrategy' in v) {
      const s = cleanString(v.prStrategy)
      if (!['perRequirement', 'perTask', 'none'].includes(s)) reject('PR 策略只能是 perRequirement / perTask / none')
      next.vcs.prStrategy = s
    }
    if ('prTarget' in v) next.vcs.prTarget = cleanString(v.prTarget)
    if ('verifyCommand' in v) next.vcs.verifyCommand = typeof v.verifyCommand === 'string' ? v.verifyCommand : ''
    if ('worktreeCleanup' in v) {
      const s = cleanString(v.worktreeCleanup)
      if (!['keep', 'onComplete', 'onCancel'].includes(s)) reject('worktree 清理策略只能是 keep / onComplete / onCancel')
      next.vcs.worktreeCleanup = s
    }
    if ('worktreeBaseDir' in v) {
      const s = cleanString(v.worktreeBaseDir)
      if (s && !path.isAbsolute(s)) reject('worktree 存放目录必须是绝对路径')
      next.vcs.worktreeBaseDir = s
    }
  }
  if (patch.board && typeof patch.board === 'object') {
    if ('hiddenColumns' in patch.board) {
      const cols = cleanStringArray(patch.board.hiddenColumns)
      const bad = cols.filter(c => !BOARD_COLUMNS.includes(c))
      if (bad.length) reject(`未知看板列：${bad.join(', ')}`)
      next.board.hiddenColumns = [...new Set(cols)]
    }
    if ('sortBy' in patch.board) {
      const s = cleanString(patch.board.sortBy)
      if (!['priority', 'deadline'].includes(s)) reject('调度排序只能是 priority / deadline')
      next.board.sortBy = s
    }
  }
  if (patch.offPeak && typeof patch.offPeak === 'object' && 'custom' in patch.offPeak) {
    if (typeof patch.offPeak.custom !== 'string') reject('闲时时段必须是文本，例如 22:00-08:00, 12:00-14:00；留空使用 DeepSeek 默认闲时')
    let normalized = ''
    try { normalized = normalizeOffPeakCustom(patch.offPeak.custom) } catch (error) { reject(error instanceof Error ? error.message : String(error)) }
    if (!next.offPeak || typeof next.offPeak !== 'object') next.offPeak = { custom: '' }
    next.offPeak.custom = normalized
  }
  if ('github' in patch) {
    if (!patch.github || typeof patch.github !== 'object' || Array.isArray(patch.github)) reject('GitHub 发布配置必须是对象')
    next.github = normalizeGithubConfigPatch(next.github || GITHUB_CONFIG_DEFAULTS, patch.github)
  }
  return next
}

export function validateDependencies(tasks, changedId) {
  // tasks: [{ id, dependencies: [] }]
  const ids = new Set(tasks.map(t => t.id))
  for (const task of tasks) {
    for (const dep of task.dependencies || []) {
      if (dep === task.id) return `任务 ${task.id} 不能依赖自身`
      if (!ids.has(dep)) return `任务 ${task.id} 依赖了不存在的任务 ${dep}`
    }
  }
  // Cycle detection from the changed task (or whole graph).
  const state = new Map()
  const visit = (id, stack) => {
    const mark = state.get(id)
    if (mark === 1) return true
    if (mark === 2) return false
    state.set(id, 1)
    const task = tasks.find(t => t.id === id)
    for (const dep of task?.dependencies || []) {
      if (visit(dep, stack)) return true
    }
    state.set(id, 2)
    return false
  }
  for (const task of tasks) {
    if (visit(task.id, [])) return `依赖关系成环（涉及任务 ${task.id}）`
  }
  return null
}

/** Build the dispatch message delivered to a collaboration box session. */
export function buildDispatchPrompt({ project, task, box, isRetry, isRework }) {
  const lines = []
  lines.push('【AI 协作工作台 · 任务派发】')
  lines.push(`任务编号：${task.id}`)
  lines.push(`本次派发序号（attempt）：${task.dispatchCount || 1}`)
  lines.push(`工作包标题：${task.title}`)
  lines.push(`所属工程：${project.name}（${project.workspaceDir}）`)
  lines.push(`协作框：${box.name}（${box.id}）`)
  if (task.priority) lines.push(`优先级：${task.priority}`)
  if (task.reworkRound > 0) lines.push(`返工轮次：${task.reworkRound}`)
  if (task.retryCount > 0) lines.push(`重试次数：${task.retryCount}`)
  if (isRetry) lines.push(`本次是失败后的自动重试。上次失败摘要：${task.lastFailureSummary || '（未提供）'}`)
  if (isRework && task.reworkFeedback) {
    lines.push(task.feedbackAuto
      ? `自主模式自动裁决（第 ${task.autonomyNeedsInputAutoAnswers || 1} 次，请据此继续执行）：${task.reworkFeedback}`
      : task.reworkRound > 0 ? `用户打回意见（第 ${task.reworkRound} 轮返工）：${task.reworkFeedback}` : `用户回复过的协作框问题（请据此执行）：${task.reworkFeedback}`)
  }
  lines.push('')
  const vcs = project.config.vcs
  if (vcs.enabled) {
    lines.push(`工作区（任务 worktree）：${task.worktreePath || '（待创建）'}`)
    lines.push(`任务分支：${task.branch || '（待创建）'}`)
    lines.push(`集成分支：${project.config.integrationBranch}`)
    lines.push('')
  }
  const projectTasks = Array.isArray(project.tasks) ? project.tasks : []
  const projectBoxes = Array.isArray(project.boxes) ? project.boxes : []
  const asStringList = value => Array.isArray(value)
    ? value.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim())
    : []
  const clipText = (value, max = 500) => {
    const text = typeof value === 'string' ? value.trim() : ''
    return text.length > max ? `${text.slice(0, max)}…` : text
  }
  const boxLabel = boxId => {
    const found = projectBoxes.find(item => item && item.id === boxId)
    return `${boxId || '未知协作框'}${found?.name ? `「${found.name}」` : ''}`
  }
  const touches = normalizeTouches(task.touches)
  let contextStarted = false
  const beginContext = () => {
    if (contextStarted) return
    contextStarted = true
    lines.push('依赖与必要上下文：')
  }
  const deps = task.dependencies || []
  if (deps.length) {
    beginContext()
    lines.push('前置依赖：')
    for (const depId of deps) {
      const dep = projectTasks.find(t => t.id === depId)
      lines.push(`- ${depId}「${dep?.title || '未知任务'}」（${dep?.status || 'missing'}）`)
      // T-30: include the prerequisite's latest report / ledger completion context.
      const report = dep?.lastReport && typeof dep.lastReport === 'object' && !Array.isArray(dep.lastReport) ? dep.lastReport : {}
      const depBox = projectBoxes.find(item => item && item.id === dep?.boxId)
      const ledgerEntry = (Array.isArray(depBox?.ledger?.completedTasks) ? depBox.ledger.completedTasks : [])
        .find(entry => entry && entry.taskId === depId)
      const summary = clipText(report.summary || ledgerEntry?.summary || '')
      const changedFiles = asStringList(report.changedFiles).length ? asStringList(report.changedFiles) : asStringList(ledgerEntry?.changedFiles)
      const decisions = asStringList(report.decisions).length ? asStringList(report.decisions) : asStringList(ledgerEntry?.decisions)
      const interfaceChanges = asStringList(report.interfaceChanges).length ? asStringList(report.interfaceChanges) : asStringList(ledgerEntry?.interfaceChanges)
      if (summary) lines.push(`  - 回报结论：${summary}`)
      if (changedFiles.length) lines.push(`  - 改动文件：${changedFiles.join('、')}`)
      if (decisions.length) lines.push(`  - 关键决策：${decisions.join('；')}`)
      if (interfaceChanges.length) lines.push(`  - 接口变更：${interfaceChanges.join('；')}`)
    }
    lines.push('')
  }
  // T-30: sibling tasks under the same requirement (box + title + status).
  const siblingTasks = task.requirementId
    ? projectTasks.filter(item => item && item.id !== task.id && item.requirementId === task.requirementId)
    : []
  if (siblingTasks.length) {
    beginContext()
    lines.push('同需求其他任务：')
    for (const sibling of siblingTasks) {
      lines.push(`- ${sibling.id}「${sibling.title || '未命名任务'}」（协作框：${boxLabel(sibling.boxId)}）状态：${sibling.status || 'unknown'}`)
    }
    lines.push('')
  }
  // T-30: ledger summary related to this task's touches.
  if (touches.length) {
    const touchKeys = touches.map(item => normalizeLedgerPath(item).toLowerCase()).filter(Boolean)
    const touchSet = new Set(touchKeys)
    const matchesTouch = value => {
      const key = normalizeLedgerPath(typeof value === 'string' ? value : '').toLowerCase()
      return Boolean(key && touchSet.has(key))
    }
    const ledgerLines = []
    const seen = new Set()
    const pushLine = (key, line) => {
      if (!line || seen.has(key) || ledgerLines.length >= 30) return
      seen.add(key)
      ledgerLines.push(line)
    }
    for (const box of projectBoxes) {
      const ledger = box && box.ledger && typeof box.ledger === 'object' ? box.ledger : null
      if (!ledger) continue
      const label = boxLabel(box.id)
      let matched = false
      for (const entry of (Array.isArray(ledger.fileOwnership) ? ledger.fileOwnership : [])) {
        if (!entry || (!matchesTouch(entry.path) && !matchesTouch(entry.module))) continue
        matched = true
        pushLine(`file|${box.id}|${entry.path || ''}|${entry.module || ''}|${entry.taskId || ''}`, `- 文件归属：${entry.path || entry.module}${entry.path && entry.module ? `（模块 ${entry.module}）` : ''} — 协作框 ${label}${entry.taskId ? `，任务 ${entry.taskId}` : ''}${entry.note ? `，备注：${clipText(entry.note, 200)}` : ''}`)
      }
      for (const entry of (Array.isArray(ledger.handoffPoints) ? ledger.handoffPoints : [])) {
        const files = asStringList(entry?.files)
        if (!files.some(matchesTouch)) continue
        matched = true
        pushLine(`handoff|${box.id}|${files.join(',')}|${entry.otherBoxId || ''}|${entry.taskId || ''}`, `- 交接点：${files.join('、')} — 协作框 ${label}交接给 ${entry.otherBoxId || '其他协作框'}${entry.taskId ? `（任务 ${entry.taskId}）` : ''}${entry.note ? `，备注：${clipText(entry.note, 200)}` : ''}`)
      }
      for (const entry of (Array.isArray(ledger.completedTasks) ? ledger.completedTasks : [])) {
        const files = asStringList(entry?.changedFiles)
        if (!files.some(matchesTouch)) continue
        matched = true
        pushLine(`done|${box.id}|${entry.taskId || ''}|${files.join(',')}`, `- 已完成任务：${entry.taskId || '（未编号）'}${entry.title ? `「${entry.title}」` : ''} — 协作框 ${label}${entry.summary ? `，结论：${clipText(entry.summary, 250)}` : ''}${asStringList(entry.decisions).length ? `，决策：${clipText(asStringList(entry.decisions).join('；'), 300)}` : ''}`)
      }
      const textGroups = [['决策', ledger.decisions], ['契约', ledger.contracts], ['未决问题', ledger.openQuestions], ['已知风险', ledger.knownRisks]]
      for (const [groupLabel, entries] of textGroups) {
        for (const entry of (Array.isArray(entries) ? entries : [])) {
          const text = cleanString(entry?.text)
          if (!text) continue
          if (!touchKeys.some(key => text.toLowerCase().includes(key))) continue
          matched = true
          pushLine(`text|${box.id}|${groupLabel}|${text}`, `- ${groupLabel}：${clipText(text, 300)} — 协作框 ${label}${entry.taskId ? `（任务 ${entry.taskId}）` : ''}`)
        }
      }
      if (matched) {
        if (ledger.responsibilities) pushLine(`resp|${box.id}`, `- 职责：${clipText(ledger.responsibilities, 250)} — 协作框 ${label}`)
        for (const [groupLabel, entries] of textGroups) {
          let count = 0
          for (const entry of (Array.isArray(entries) ? entries : [])) {
            if (count >= 3) break
            const text = cleanString(entry?.text)
            if (!text) continue
            const key = `text|${box.id}|${groupLabel}|${text}`
            if (seen.has(key)) continue
            count += 1
            pushLine(key, `- ${groupLabel}：${clipText(text, 300)} — 协作框 ${label}${entry.taskId ? `（任务 ${entry.taskId}）` : ''}`)
          }
        }
      }
    }
    if (ledgerLines.length) {
      beginContext()
      lines.push('相关账本摘要（与任务 touches 相关）：')
      for (const line of ledgerLines) lines.push(line)
      lines.push('')
    }
  }
  if (touches.length) lines.push(`影响范围（touches）：${touches.join('、')}`)
  lines.push('交付目标与范围：')
  lines.push(task.description || '（未填写；按工作包标题与验收口径自行规划实现）')
  lines.push('')
  lines.push('必要约束：')
  if (vcs.enabled) lines.push('- 范围与配置约束：只在任务 worktree 内改文件、不改工程目录或其他任务文件，完成提交到任务分支；沿用当前专家配置（不切换/修改技能/人设）。')
  else lines.push('- 范围与配置约束：未启用版本管理，仅在任务范围内改文件、不改其他任务文件；沿用当前专家配置（不切换/修改技能/人设）。')
  lines.push('')
  lines.push('验收口径：')
  ;(task.acceptanceCriteria || []).forEach((item, index) => lines.push(`${index + 1}. ${item}`))
  lines.push('')
  lines.push('协作方式与回报：')
  lines.push('- 内部实现由协作框自行规划，不要求按管家步骤执行；完成后一次回报（遇阻塞/需确认除外）。')
  lines.push(`- 完成后调用 collab_report_task 一次回报（勿仅对话）：taskId="${task.id}"，attempt=${task.dispatchCount || 1}，outcome="done" | "failed" | "blocked" | "needs_input"，保留 summary/changedFiles/artifacts/decisions（及 tests/question）供账本与验收。`)
  lines.push('- attempt 原样回填本次派发序号；重复/迟到回报会被忽略。')
  lines.push('- 遇阻塞/需确认，或发现与既有实现重复/冲突（前置任务、同需求任务、账本已覆盖同一文件/模块/接口），不要默默重复做：用既有 outcome="needs_input" 或 "blocked" 回报，在 summary/question 写明重复/冲突对象（任务号/协作框/账本条目）与依据；不要伪造完成。')
  return lines.join('\n')
}

/** Build the steward prompt for a new requirement. */
export function buildRequirementPrompt({ project, requirement, pendingPlan, openQuestions, attachments = [], attachmentContext = '' }) {
  const lines = []
  lines.push('【AI 协作工作台 · 新需求】')
  lines.push(`需求编号：${requirement.id}`)
  lines.push(`工程：${project.name}（工作目录：${project.workspaceDir}）`)
  lines.push('用户需求：')
  lines.push(requirement.text || (attachments.length ? '（用户未输入文字，仅发送了附件）' : ''))
  if (attachments.length) {
    lines.push(`随消息附件（${attachments.length} 个；正文按需读取，不要要求用户重新粘贴）：`)
    lines.push(describeAttachments(attachments))
    lines.push(attachmentRuleText())
  }
  if (attachmentContext) lines.push('', attachmentContext)
  lines.push('')
  lines.push('当前工程协作框：')
  if (!project.boxes.length) {
    lines.push('- （尚未绑定任何协作框）')
  } else {
    for (const box of project.boxes) {
      const authorized = box.stewardControllable && !box.unboundAt
      lines.push(`- ${box.id}「${box.name}」｜${authorized ? '已授权' : '未授权'}｜职责：${box.responsibilities || '（未填写）'}｜负责范围：${(box.scopePaths || []).join('、') || '（未填写）'}`)
    }
  }
  lines.push('')
  lines.push('规则：')
  if (!attachments.length) lines.push(attachmentRuleText())
  lines.push('- 分工/编排：你只决定由哪些协作框负责什么、谁先谁后与交接；每框原则上只给一个完整工作包（同框两件独立大事可拆两包）。工作包写清目标、范围、必要约束、结果层验收口径、touches 与依赖，不写实现子步骤（内部实现由协作框自行规划）；标签/里程碑/截止日/优先级等非必要字段可省（priority 默认 P1，dependencies/touches 默认 []）。')
  lines.push('- 拆解前必须先调用 collab_board_overview（toolBoardOverview）查看任务板，并调用 collab_read_ledger 查看相关协作框账本；不能猜测其他协作框已做过什么。看板默认精简（完整任务回报传 taskId，完整方案对齐/重叠/看板传 full=true）。')
  lines.push('- 涉及已有代码/文件必须在描述或 touches 中引用具体任务号或账本（协作框/文件）与文件路径；遇到重叠校验或「可能重复，先看账本」提示时，先查看对应任务号与账本再决定。')
  lines.push('- 向用户汇报影响范围重叠时只用 overlapSummary 的一句摘要（看板 pendingPlans[].overlapSummary.text），并指向方案卡「影响范围校验」查看明细；不把文件清单或账本长明细贴进对话。')
  lines.push('- 只能把任务建议给“已授权”且“职责/范围已填写”的协作框；无合适框用 collab_ask_user 澄清或 collab_request_authorization 请求授权，不要猜测或指定未授权协作框。')
  lines.push('- 信息不足先用 collab_ask_user；信息足够用 collab_propose_plan 提交分工清单（不要只写正文）。')
  lines.push('- 用户确认前不创建任务；确认后按依赖/优先级/截止/空闲自动派发。你不能改完成状态/授权/分工；用户验收。')
  if (pendingPlan) {
    lines.push('')
    lines.push(`当前有一份待用户确认的拆解方案（${pendingPlan.id}，${pendingPlan.tasks.length} 条任务）：${pendingPlan.tasks.map(t => t.title).join('；')}。用户可能是在补充或修改它。`)
  }
  if (openQuestions?.length) {
    lines.push('')
    lines.push('当前有未回答的问题：' + openQuestions.map(q => q.text).join('；'))
  }
  return lines.join('\n')
}

export function buildAnswerPrompt({ question, answer, attachments = [], attachmentContext = '' }) {
  const lines = [
    '【AI 协作工作台 · 用户回复】',
    `问题编号：${question.id}`,
    `管家的问题：${question.text}`,
    `用户回复：${answer || (attachments.length ? '（用户未输入文字，仅发送了附件）' : '')}`,
  ]
  if (attachments.length) {
    lines.push(`随消息附件（${attachments.length} 个；正文按需读取，不要要求用户重新粘贴）：`)
    lines.push(describeAttachments(attachments))
    lines.push(attachmentRuleText())
  } else {
    lines.push(attachmentRuleText())
  }
  if (attachmentContext) lines.push('', attachmentContext)
  lines.push('', '请根据用户回复继续：信息足够时调用 collab_propose_plan 提交拆解；仍需澄清时再次调用 collab_ask_user；需要用户授权协作框时调用 collab_request_authorization。')
  return lines.join('\n')
}

export function buildProgressPrompt() {
  return [
    '【AI 协作工作台 · 进度询问】',
    '请调用 collab_board_overview 查看本工程最新任务板、协作框与阻塞提醒，然后向用户简明汇报：进度、执行中任务、待验收任务、阻塞/停滞任务与需要用户处理的事项。不要修改任何状态。',
  ].join('\n')
}

/**
 * T-28: uniform task-board view of the latest report.
 * Always returns the same four fields so the steward can rely on the shape:
 * missing reports/fields become '' / [] without mutating stored state.
 */
export function boardLastReport(report) {
  const source = report && typeof report === 'object' && !Array.isArray(report) ? report : {}
  const changedFiles = Array.isArray(source.changedFiles) ? source.changedFiles.filter(file => typeof file === 'string') : []
  const artifacts = Array.isArray(source.artifacts)
    ? source.artifacts.filter(item => item && typeof item === 'object').map(item => ({
      title: cleanString(item.title) || '产物',
      path: cleanString(item.path) || '',
      url: cleanString(item.url) || '',
      kind: cleanString(item.kind) || '',
    }))
    : []
  const decisions = Array.isArray(source.decisions) ? source.decisions.filter(text => typeof text === 'string') : []
  return {
    summary: typeof source.summary === 'string' ? source.summary : '',
    changedFiles,
    artifacts,
    decisions,
  }
}

function clipBoardSummary(value, max = 120) {
  const text = typeof value === 'string' ? value.trim() : ''
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/**
 * T-42: default concise task projection for the steward board tool.
 * Full reports are retrieved on demand via `toolBoardOverview({taskId})`
 * or `{full:true}`; the stored state is never modified.
 */
export function boardTaskBrief(task) {
  const report = boardLastReport(task.lastReport)
  return {
    id: task.id, title: task.title, status: task.status, boxId: task.boxId, priority: task.priority, deadline: task.deadline,
    milestoneId: task.milestoneId, dependencies: task.dependencies, touches: normalizeTouches(task.touches),
    reworkRound: task.reworkRound, retryCount: task.retryCount, holdReason: task.holdReason, blockReason: task.blockReason,
    question: task.lastReport?.question || '',
    hasReport: Boolean(task.lastReport),
    reportSummary: clipBoardSummary(report.summary),
    reportCounts: { changedFiles: report.changedFiles.length, artifacts: report.artifacts.length, decisions: report.decisions.length },
  }
}

/** T-42: full task projection (same contract as R-10 T-28 full board tasks). */
export function boardTaskFull(task) {
  return {
    id: task.id, title: task.title, status: task.status, boxId: task.boxId, priority: task.priority, deadline: task.deadline,
    milestoneId: task.milestoneId, dependencies: task.dependencies, touches: normalizeTouches(task.touches),
    reworkRound: task.reworkRound, retryCount: task.retryCount, holdReason: task.holdReason, blockReason: task.blockReason,
    question: task.lastReport?.question || '',
    lastReport: boardLastReport(task.lastReport),
  }
}

// ---------------------------------------------------------------- T-45 box custom identity / avatar

/** Preset avatar library ids (backend contract; T-46 UI maps these to illustrations). */
export const BOX_AVATAR_PRESET_IDS = Object.freeze([
  'preset-1', 'preset-2', 'preset-3', 'preset-4',
  'preset-5', 'preset-6', 'preset-7', 'preset-8',
])
export const BOX_AVATAR_PRESETS = Object.freeze(BOX_AVATAR_PRESET_IDS.map((id, index) => Object.freeze({ id, label: `预设头像 ${index + 1}` })))
export const BOX_IDENTITY_LIMITS = Object.freeze({
  jobTitleMaxChars: 40,
  presetIdMaxChars: 40,
  avatarMaxBytes: 2 * 1024 * 1024,
  avatarIdMaxChars: 80,
})

const AVATAR_MEDIA_EXT = Object.freeze({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })
const AVATAR_EXT_MEDIA = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' })
const AVATAR_ID_RE = /^[A-Za-z0-9_-]{1,80}$/
const SAFE_PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/

export function normalizeBoxAvatarMediaType(value) {
  const raw = cleanString(value).toLowerCase()
  if (raw === 'image/jpg' || raw === 'image/pjpeg') return 'image/jpeg'
  if (raw === 'image/png' || raw === 'image/jpeg' || raw === 'image/webp') return raw
  return ''
}

function toAvatarBuffer(data) {
  if (Buffer.isBuffer(data)) return data
  if (data instanceof Uint8Array) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  return null
}

/**
 * T-45: validate real avatar image bytes (PNG / JPEG / WebP) by magic and
 * minimal structure (PNG IHDR+IEND, JPEG SOI+SOF+EOI, WebP RIFF/WEBP+chunk).
 * Returns metadata or null when invalid/unsupported. Never trusts file names
 * or declared MIME types.
 */
export function inspectBoxAvatarImage(data) {
  const buffer = toAvatarBuffer(data)
  if (!buffer || buffer.length < 4) return null
  let mediaType = ''
  let ext = ''
  if (buffer.length >= 33
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) {
    if (buffer.readUInt32BE(8) !== 13 || buffer.toString('ascii', 12, 16) !== 'IHDR') return null
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    if (!width || !height) return null
    if (buffer.toString('ascii', buffer.length - 8, buffer.length - 4) !== 'IEND') return null
    mediaType = 'image/png'; ext = 'png'
  } else if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    if (buffer[buffer.length - 2] !== 0xff || buffer[buffer.length - 1] !== 0xd9) return null
    let hasSOF = false
    for (let i = 2; i + 9 < buffer.length; i += 1) {
      if (buffer[i] !== 0xff) continue
      const marker = buffer[i + 1]
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) { hasSOF = true; break }
    }
    if (!hasSOF) return null
    mediaType = 'image/jpeg'; ext = 'jpg'
  } else if (buffer.length >= 20 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const riffSize = buffer.readUInt32LE(4)
    if (riffSize + 8 > buffer.length) return null
    const chunkType = buffer.toString('ascii', 12, 16)
    if (!['VP8 ', 'VP8L', 'VP8X'].includes(chunkType)) return null
    const chunkSize = buffer.readUInt32LE(16)
    if (20 + chunkSize > buffer.length) return null
    mediaType = 'image/webp'; ext = 'webp'
  } else {
    return null
  }
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  return { mediaType, ext, bytes: buffer.length, sha256, id: `av-${sha256.slice(0, 24)}` }
}

function emptyBoxIdentity() {
  return { avatarKind: '', presetId: '', imageRef: null, jobTitle: '' }
}

function cleanStoredImageRef(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const id = cleanString(raw.id)
  if (!AVATAR_ID_RE.test(id)) return null
  const mediaType = normalizeBoxAvatarMediaType(raw.mediaType)
  const bytes = Number.isFinite(Number(raw.bytes)) && Number(raw.bytes) >= 0 ? Math.trunc(Number(raw.bytes)) : 0
  const sha256 = /^[a-f0-9]{64}$/i.test(cleanString(raw.sha256)) ? cleanString(raw.sha256).toLowerCase() : ''
  return { id, mediaType, bytes, sha256 }
}

/** Forgiving normalization for stored/legacy state (never throws). */
export function normalizeStoredBoxIdentity(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const avatarKind = source.avatarKind === 'preset' || source.avatarKind === 'upload' ? source.avatarKind : ''
  const presetId = cleanString(source.presetId).slice(0, BOX_IDENTITY_LIMITS.presetIdMaxChars)
  const imageRef = avatarKind === 'upload' ? cleanStoredImageRef(source.imageRef) : null
  const titleText = typeof source.jobTitle === 'string' ? source.jobTitle.trim() : ''
  const jobTitle = Array.from(titleText).slice(0, BOX_IDENTITY_LIMITS.jobTitleMaxChars).join('')
  return { avatarKind, presetId, imageRef, jobTitle }
}

// ---------------------------------------------------------------- T-49 compact overlap summary

export const OVERLAP_SUMMARY_LIMITS = Object.freeze({
  maxGroups: 20,
  maxFilesPerGroup: 3,
  maxTextChars: 160,
})

function overlapSummaryFile(value) {
  const raw = typeof value === 'string' ? value : ''
  return normalizeLedgerPath(raw) || raw.trim()
}

function overlapSummaryBoxTrail(boxId, boxName) {
  return `${cleanString(boxId)}${boxName ? `「${boxName}」` : ''}`
}

/**
 * T-49: build the compact, conversation-ready overlap summary from an existing
 * overlapCheck review. Detection results are never modified; the full
 * overlapCheck/alignment remain the source of truth for details, checkboxes and
 * audit. Returns null when there is no overlap (no empty summary).
 *
 * Contract (documented in docs/影响范围重叠摘要-T49-实现与验证记录.md §2):
 * - counts: { internal, history, ledger } (raw overlap entries, same numbers
 *   as overlapCheck.internal.length and external by kind)
 * - files: distinct overlapping file/module count (case-insensitive)
 * - groups: counterpart-grouped entries (same task or same ledger entry across
 *   multiple files merges into ONE group); each group has files (first 3),
 *   remaining and fileCount; at most OVERLAP_SUMMARY_LIMITS.maxGroups groups
 *   (omittedGroups reports the rest)
 * - needsConfirm: true when the summary exists (all current overlaps need
 *   the existing allowOverlap/allowDuplicate confirmation)
 * - text: one bounded sentence for steward-to-user reporting, pointing to the
 *   plan card「影响范围校验」for details (never lists long file/ledger details)
 */
export function buildPlanOverlapSummary(review) {
  const internal = Array.isArray(review?.internal) ? review.internal : []
  const external = Array.isArray(review?.external) ? review.external : []
  if (!internal.length && !external.length) return null

  const counts = { internal: internal.length, history: 0, ledger: 0 }
  const allFiles = new Map()
  const recordFile = value => {
    const display = overlapSummaryFile(value)
    if (!display) return
    const key = display.toLowerCase()
    if (!allFiles.has(key)) allFiles.set(key, display)
  }
  const groupsMap = new Map()
  const addGroupFiles = (key, init, files) => {
    let group = groupsMap.get(key)
    if (!group) {
      group = { ...init, fileMap: new Map() }
      groupsMap.set(key, group)
    }
    for (const raw of files) {
      const display = overlapSummaryFile(raw)
      if (!display) continue
      const lower = display.toLowerCase()
      if (!group.fileMap.has(lower)) group.fileMap.set(lower, display)
    }
  }

  for (const entry of internal) {
    const touch = overlapSummaryFile(entry?.touch)
    recordFile(touch)
    const refs = Array.isArray(entry?.tasks) ? entry.tasks.filter(Boolean) : []
    // "Counterpart": tasks outside the pending plan when present; otherwise the
    // overlapping plan tasks themselves (internal plan-vs-plan overlap).
    const activeRefs = refs.filter(ref => ref.kind === 'task')
    const counterparts = activeRefs.length ? activeRefs : refs
    for (const ref of counterparts) {
      const boxName = ref.boxName || ''
      if (ref.kind === 'plan') {
        const planTaskKey = cleanString(ref.key)
        const label = `方案任务 ${ref.label || `#${planTaskKey || '?'}`}「${ref.title || '未命名任务'}」`
        addGroupFiles(`internal:plan:${planTaskKey || label}`, {
          kind: 'internal', label, taskId: '', planTaskKey, boxId: ref.boxId || '', boxName,
          ledgerRef: '', refType: 'planTask',
        }, [touch])
      } else {
        const taskId = cleanString(ref.key || ref.label)
        const label = `任务 ${taskId || '（未编号）'}「${ref.title || '未命名任务'}」（${overlapSummaryBoxTrail(ref.boxId, boxName)}）`
        addGroupFiles(`internal:task:${taskId || label}`, {
          kind: 'internal', label, taskId, planTaskKey: '', boxId: ref.boxId || '', boxName,
          ledgerRef: '', refType: 'activeTask',
        }, [touch])
      }
    }
  }

  for (const entry of external) {
    const kind = entry?.kind === 'history' ? 'history' : 'ledger'
    counts[kind] += 1
    const ref = entry?.reference || {}
    const touch = overlapSummaryFile(entry?.touch)
      || overlapSummaryFile(ref.file) || overlapSummaryFile(ref.path) || overlapSummaryFile(ref.module)
    recordFile(touch)
    if (kind === 'history') {
      const taskId = cleanString(ref.taskId)
      const label = `任务 ${taskId || '（未编号）'}「${cleanString(ref.title) || '未命名任务'}」（${overlapSummaryBoxTrail(ref.boxId, ref.boxName)}）`
      addGroupFiles(`history:${cleanString(ref.boxId)}|${taskId || cleanString(ref.title)}`, {
        kind: 'history', label, taskId, planTaskKey: '', boxId: cleanString(ref.boxId), boxName: cleanString(ref.boxName),
        ledgerRef: `history:${taskId || cleanString(ref.boxId)}`, refType: 'historyTask',
      }, [touch])
    } else {
      const isOwnership = ref.refType === 'fileOwnership'
      const boxId = cleanString(ref.boxId)
      const boxName = cleanString(ref.boxName)
      const taskId = cleanString(ref.taskId)
      const pathKey = isOwnership ? (normalizeLedgerPath(ref.path || '') || normalizeLedgerPath(ref.module || '')) : normalizeLedgerPath(ref.path || '')
      const groupKey = isOwnership
        ? `ledger:${boxId}|fileOwnership|${taskId}|${pathKey || normalizeLedgerPath(ref.module || '')}`
        : `ledger:${boxId}|completedTask|${taskId || pathKey}`
      const label = isOwnership
        ? `账本 ${overlapSummaryBoxTrail(boxId, boxName)}：文件归属 ${ref.path || ref.module || '（未注明）'}${taskId ? `（任务 ${taskId}）` : ''}`
        : `账本 ${overlapSummaryBoxTrail(boxId, boxName)}：已完成任务 ${taskId || '（未编号）'}`
      const ledgerRef = isOwnership
        ? `ledger:${boxId}:fileOwnership:${ref.path || ref.module || '?'}`
        : `ledger:${boxId}:completedTask:${taskId || normalizeLedgerPath(ref.path || '') || '?'}`
      addGroupFiles(groupKey, {
        kind: 'ledger', label, taskId, planTaskKey: '', boxId, boxName, ledgerRef, refType: isOwnership ? 'fileOwnership' : 'completedTask',
      }, [touch])
    }
  }

  const allGroups = [...groupsMap.values()].map(group => {
    const filesAll = [...group.fileMap.values()]
    const files = filesAll.slice(0, OVERLAP_SUMMARY_LIMITS.maxFilesPerGroup)
    return {
      kind: group.kind,
      label: group.label,
      taskId: group.taskId,
      planTaskKey: group.planTaskKey,
      boxId: group.boxId,
      boxName: group.boxName,
      ledgerRef: group.ledgerRef,
      refType: group.refType,
      files,
      fileCount: filesAll.length,
      remaining: Math.max(0, filesAll.length - files.length),
      needsConfirm: true,
    }
  })
  const groups = allGroups.slice(0, OVERLAP_SUMMARY_LIMITS.maxGroups)
  const groupCount = allGroups.length
  const fileCount = allFiles.size
  const total = counts.internal + counts.history + counts.ledger
  const rawText = `发现 ${total} 处影响范围重叠（内部 ${counts.internal}、历史 ${counts.history}、账本 ${counts.ledger}），涉及 ${fileCount} 个文件、${groupCount} 个对方，需你确认；请先核对账本，并在方案卡「影响范围校验」查看明细。`
  const textChars = Array.from(rawText)
  const text = textChars.length > OVERLAP_SUMMARY_LIMITS.maxTextChars
    ? `${textChars.slice(0, OVERLAP_SUMMARY_LIMITS.maxTextChars - 1).join('')}…`
    : rawText
  return {
    counts,
    files: fileCount,
    groupCount,
    omittedGroups: Math.max(0, groupCount - groups.length),
    groups,
    needsConfirm: true,
    text,
  }
}

export class Workbench {
  /**
   * @param {object} options
   * @param {object} options.deps - injected ports (see host/index.js / tests).
   * @param {string} [options.stateFile] - JSON persistence path; omit for memory-only.
   */
  constructor({ deps = {}, stateFile, projectDataDir = null } = {}) {
    this.deps = deps
    this.stateFile = stateFile
    // T-45: per-project data directory for uploaded box avatars. The host
    // passes an explicit path; tests/legacy callers derive it from stateFile.
    this.projectDataDir = projectDataDir || (stateFile ? path.join(path.dirname(stateFile), 'project-data') : null)
    this.git = deps.git
    // T-15/R-19: read-only GitHub publish support (never performs external writes).
    this.github = deps.github || createGithubOps({ now: deps.now })
    this.now = deps.now ?? (() => Date.now())
    this.state = { version: STATE_VERSION, counters: { project: 0 }, projects: [] }
    this.loaded = false
    this._queue = Promise.resolve()
  }

  // ---------------------------------------------------------------- utilities

  _enqueue(fn) {
    const run = this._queue.then(fn, fn)
    this._queue = run.then(() => undefined, () => undefined)
    return run
  }

  _loadSync() {
    if (!this.stateFile) return
    try {
      const raw = fs.readFileSync(this.stateFile, 'utf8')
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.projects)) throw new Error('invalid state shape')
      parsed.version = parsed.version ?? STATE_VERSION
      parsed.counters = parsed.counters ?? { project: 0 }
      for (const project of parsed.projects) {
        const defaults = defaultProjectConfig()
        project.config = mergeProjectConfig(defaults, project.config || {})
        for (const key of ['boxes', 'tasks', 'requirements', 'plans', 'questions', 'alerts', 'milestones', 'events', 'userMessages', 'autonomyAudit', 'githubSubmissions']) {
          if (!Array.isArray(project[key])) project[key] = []
        }
        project.counters = project.counters || {}
        for (const key of ['task', 'requirement', 'plan', 'event', 'alert', 'question', 'milestone', 'userMessage', 'autonomyAudit', 'githubSubmission']) {
          if (typeof project.counters[key] !== 'number') project.counters[key] = 0
        }
        // T-50: legacy milestones load with no start time (behavior unchanged);
        // legacy tasks/questions/plans have no autonomy flags.
        for (const milestone of project.milestones) {
          milestone.startAt = tryNormalizeStoredLocalDateTime(milestone.startAt)
          milestone.autonomyStoppedAt = typeof milestone.autonomyStoppedAt === 'string' && milestone.autonomyStoppedAt.trim() ? milestone.autonomyStoppedAt.trim() : null
          milestone.offPeak = milestone.offPeak === true
        }
        for (const task of project.tasks) {
          task.events = Array.isArray(task.events) ? task.events : []
          task.artifacts = Array.isArray(task.artifacts) ? task.artifacts : []
          task.tags = Array.isArray(task.tags) ? task.tags : []
          task.dependencies = Array.isArray(task.dependencies) ? task.dependencies : []
          task.acceptanceCriteria = Array.isArray(task.acceptanceCriteria) ? task.acceptanceCriteria : []
          task.touches = normalizeTouches(task.touches)
          if (typeof task.autonomyNeedsInputAutoAnswers !== 'number') task.autonomyNeedsInputAutoAnswers = 0
          // T-3: legacy tasks have no peak-pause state; paused tasks keep their
          // persisted pause marker so a reload cannot fabricate a resume.
          task.offPeakPausedAt = typeof task.offPeakPausedAt === 'string' && task.offPeakPausedAt.trim() ? task.offPeakPausedAt.trim() : null
          task.offPeakResumeAt = typeof task.offPeakResumeAt === 'string' && task.offPeakResumeAt.trim() ? task.offPeakResumeAt.trim() : null
          if (typeof task.offPeakResumeCount !== 'number') task.offPeakResumeCount = 0
        }
        for (const plan of project.plans) {
          if (!Array.isArray(plan.tasks)) plan.tasks = []
          for (const pt of plan.tasks) pt.touches = normalizeTouches(pt.touches)
        }
        // T-45: old projects without custom identity load with an empty identity (derived fallback).
        for (const box of project.boxes) box.identity = normalizeStoredBoxIdentity(box.identity)
      }
      this.state = parsed
    } catch (error) {
      if (error && error.code === 'ENOENT') return
      // Corrupt state: keep a backup and start empty instead of failing plugin load.
      try {
        fs.mkdirSync(path.dirname(this.stateFile), { recursive: true })
        fs.renameSync(this.stateFile, `${this.stateFile}.corrupt-${Date.now()}`)
      } catch { /* ignore */ }
      console.warn(`[collab-workbench] 状态文件无法读取，已备份并重建：${errText(error)}`)
    }
  }

  async persist() {
    if (!this.stateFile) return
    await fsp.mkdir(path.dirname(this.stateFile), { recursive: true })
    const tmp = `${this.stateFile}.${process.pid}.tmp`
    await fsp.writeFile(tmp, JSON.stringify(this.state, null, 2), 'utf8')
    // Windows can transiently reject rename with EPERM/EBUSY while a scanner or
    // another reader holds the temp/target handle; retry briefly before failing.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        await fsp.rename(tmp, this.stateFile)
        return
      } catch (error) {
        const transient = process.platform === 'win32' && ['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)
        if (!transient || attempt === 7) {
          try { await fsp.rm(tmp, { force: true }) } catch { /* ignore */ }
          throw error
        }
        await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)))
      }
    }
  }

  async init() {
    this._loadSync()
    this.loaded = true
    return this._enqueue(async () => {
      await this._recover()
      // T-26: migrate existing boxes (state written before ledgers existed) and
      // make sure each box has a ledger + Markdown fact-source file. A write
      // failure must not block plugin startup; it is recorded for the user.
      for (const project of this.state.projects) {
        for (const box of project.boxes || []) {
          try {
            this._syncLedgerIfNeeded(project, box)
          } catch (error) {
            this._projectEvent(project, {
              type: 'box_ledger_sync_failed',
              actor: 'system',
              message: `同步协作框「${box.name || box.id}」账本 Markdown 失败：${errText(error)}`,
              payload: { boxId: box.id },
            })
          }
        }
        // A persisted ON switch applies right after a restart too (review tasks wait in state).
        // T-50: milestone start time/autonomy state and audit also restore after a restart.
        await this._autoAcceptReviewTasks(project)
        await this._autonomyTick(project)
      }
      await this.persist()
    })
  }

  // ------------------------------------------------------------- lookups

  getProject(projectId) {
    const project = this.state.projects.find(p => p.id === projectId)
    if (!project) throw new Error(`工程不存在：${projectId}`)
    return project
  }

  _task(project, taskId) {
    const task = project.tasks.find(t => t.id === taskId)
    if (!task) throw new Error(`任务不存在：${taskId}`)
    return task
  }

  _box(project, boxId) {
    return project.boxes.find(b => b.id === boxId)
  }

  _boxBySession(sessionId) {
    for (const project of this.state.projects) {
      const box = project.boxes.find(b => b.sessionId === sessionId && !b.unboundAt)
      if (box) return { project, box }
    }
    return null
  }

  // ------------------------------------------------------------- box handoff ledger (T-26)

  /** Directory whose `.collab/context/*.md` files are the fact source: integration worktree when VCS is active, else the project workspace. */
  _ledgerRoot(project) {
    const root = project.integrationWorktreePath || project.repoRoot || project.workspaceDir
    if (!root) throw new Error('工程缺少工作区目录，无法同步协作框账本 Markdown')
    return root
  }

  _boxLedgerLocation(project, box) {
    const relativePath = boxLedgerRelativePath(box.id)
    const directory = path.join(this._ledgerRoot(project), ...relativePath.split('/').slice(0, -1))
    return { relativePath, directory, markdownPath: path.join(this._ledgerRoot(project), ...relativePath.split('/')) }
  }

  /**
   * Ensure `box.ledger` exists and is normalized. Returns whether state changed;
   * never touches the Markdown file (callers decide when to sync).
   */
  _ensureBoxLedger(box, { source = 'init', now } = {}) {
    const at = now ?? this.now()
    let created = false
    let changed = false
    if (!box.ledger || typeof box.ledger !== 'object' || Array.isArray(box.ledger)) {
      box.ledger = emptyBoxLedger({ responsibilities: box.responsibilities || '', source, updatedAt: iso(at) })
      created = true
      changed = true
    } else {
      const normalized = normalizeBoxLedger(box.ledger, {
        source: box.ledger.source || source,
        now: box.ledger.updatedAt || iso(at),
        responsibilities: box.responsibilities || '',
      })
      if (JSON.stringify(normalized) !== JSON.stringify(box.ledger)) {
        box.ledger = normalized
        changed = true
      }
    }
    return { created, changed }
  }

  _writeBoxLedgerMarkdown(project, box) {
    if (!box.ledger) throw new Error(`协作框「${box.id}」尚未初始化交接账本`)
    const { relativePath, directory, markdownPath } = this._boxLedgerLocation(project, box)
    const content = boxLedgerMarkdown(project, box, box.ledger)
    try {
      fs.mkdirSync(directory, { recursive: true })
      fs.writeFileSync(markdownPath, content, 'utf8')
    } catch (error) {
      throw new Error(`同步协作框账本 Markdown 失败（${relativePath}）：${errText(error)}`)
    }
    return { markdownPath, relativePath }
  }

  /** Ensure ledger + Markdown exist for a box; rewrites the Markdown when the ledger was created/normalized or the file is missing. */
  _syncLedgerIfNeeded(project, box) {
    const info = this._ensureBoxLedger(box, { source: 'init', now: this.now() })
    const location = this._boxLedgerLocation(project, box)
    let synced = false
    if (info.created || info.changed || !fs.existsSync(location.markdownPath)) {
      this._writeBoxLedgerMarkdown(project, box)
      synced = true
    }
    return { ...info, synced, markdownPath: location.markdownPath, relativePath: location.relativePath }
  }

  /** Read one box ledger (async; lazily initializes legacy boxes and heals a missing Markdown file). */
  async getBoxLedger({ projectId, boxId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const box = this._box(project, boxId)
      if (!box) throw new Error(`协作框不存在：${boxId}`)
      const info = this._syncLedgerIfNeeded(project, box)
      if (info.created || info.changed) await this.persist()
      return {
        projectId: project.id,
        boxId: box.id,
        boxName: box.name,
        ledger: clone(box.ledger),
        markdownPath: info.markdownPath,
        relativePath: info.relativePath,
      }
    })
  }

  /** Read all box ledgers of one project (including historical/unbound boxes). */
  async listBoxLedgers({ projectId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const ledgers = []
      let dirty = false
      for (const box of project.boxes) {
        const info = this._syncLedgerIfNeeded(project, box)
        if (info.created || info.changed) dirty = true
        ledgers.push({
          boxId: box.id,
          boxName: box.name,
          unbound: Boolean(box.unboundAt),
          ledger: clone(box.ledger),
          markdownPath: info.markdownPath,
          relativePath: info.relativePath,
        })
      }
      if (dirty) await this.persist()
      return { projectId: project.id, ledgers, count: ledgers.length }
    })
  }

  /**
   * In-transaction ledger update helper (caller MUST already hold `_enqueue`).
   * Writes Markdown before mutating `box.ledger` so a Markdown write failure
   * leaves state unchanged; the caller owns persist/rollback.
   */
  _applyBoxLedgerUpdate(project, box, { patch = {}, source = 'engine', replaceFields = [], now, event = false } = {}) {
    const at = now ?? this.now()
    const atIso = iso(at)
    const base = box.ledger && typeof box.ledger === 'object' && !Array.isArray(box.ledger)
      ? normalizeBoxLedger(box.ledger, { source: box.ledger.source || 'init', now: box.ledger.updatedAt || atIso, responsibilities: box.responsibilities || '' })
      : emptyBoxLedger({ responsibilities: box.responsibilities || '', source: 'init', updatedAt: atIso })
    const next = applyBoxLedgerPatch(base, patch, { now: atIso, source, replaceFields })
    const { relativePath, directory, markdownPath } = this._boxLedgerLocation(project, box)
    const content = boxLedgerMarkdown(project, box, next)
    try {
      fs.mkdirSync(directory, { recursive: true })
      fs.writeFileSync(markdownPath, content, 'utf8')
    } catch (error) {
      throw new Error(`同步协作框账本 Markdown 失败（${relativePath}）：${errText(error)}`)
    }
    box.ledger = next
    if (event) {
      this._projectEvent(project, {
        type: 'box_ledger_updated',
        actor: 'system',
        message: `更新协作框「${box.name}」交接账本（来源：${next.source}）`,
        payload: { boxId: box.id, source: next.source, updatedAt: next.updatedAt, fields: Object.keys(patch || {}) },
      })
    }
    return { ledger: clone(next), markdownPath, relativePath, updatedAt: next.updatedAt, source: next.source }
  }

  /** Ledger writeback failed: do not break the task/report/acceptance flow; surface a user-visible alert and event. */
  _ledgerWritebackFailed(project, task, box, error, phase) {
    const boxInfo = box ? `协作框 ${box.id}` : `协作框 ${task.boxId}`
    const message = `任务 ${task.id}「${task.title}」已${phase}，但写回${boxInfo}交接账本失败：${errText(error)}；请检查工作区写入权限，稍后可重试同步账本。`
    this._raiseAlert(project, {
      key: `box_ledger_sync_failed:${task.id}`,
      level: 'warn',
      kind: 'box_ledger_sync_failed',
      taskId: task.id,
      boxId: task.boxId || null,
      requirementId: task.requirementId || null,
      message,
    })
    this._projectEvent(project, {
      type: 'box_ledger_sync_failed',
      actor: 'system',
      requirementId: task.requirementId || null,
      message,
      payload: { taskId: task.id, boxId: task.boxId || '', phase },
    })
  }

  _ledgerWritebackSucceeded(project, task) {
    this._resolveAlerts(project, a => a.taskId === task.id && a.kind === 'box_ledger_sync_failed')
  }

  /**
   * Report → ledger sync (T-27). Upserts the task's completedTasks entry with
   * the report's conclusion / changed files / interface changes / decisions /
   * artifacts. Source is `report:<taskId>`; duplicate reports never reach this
   * helper (report() returns early for duplicate/late attempts), and upsert by
   * taskId makes retries idempotent as well. Failures never block reporting.
   */
  _syncReportToLedger(project, task, report) {
    const box = this._box(project, task.boxId)
    if (!box) return
    try {
      const entry = {
        taskId: task.id,
        title: task.title,
        summary: report.summary || '',
        changedFiles: Array.isArray(report.changedFiles) ? report.changedFiles : [],
        interfaceChanges: Array.isArray(report.interfaceChanges) ? report.interfaceChanges : [],
        artifacts: Array.isArray(report.artifacts) ? report.artifacts : [],
        decisions: Array.isArray(report.decisions) ? report.decisions : [],
      }
      this._applyBoxLedgerUpdate(project, box, {
        patch: { completedTasks: [entry] },
        source: `report:${task.id}`,
        now: Date.parse(report.reportedAt) || this.now(),
      })
      this._ledgerWritebackSucceeded(project, task)
    } catch (error) {
      this._ledgerWritebackFailed(project, task, box, error, '记录完成回报')
    }
  }

  /**
   * Acceptance/merge completion → ledger writeback (T-27). Ensures the
   * completedTasks entry has the final summary/files/interface changes and
   * appends the report's key decisions to the ledger-level decisions list.
   * Source is `accept:<taskId>`; idempotent for repeated finalize of the same
   * completion (same taskId/completedAt/source), and failures only alert.
   */
  _writeAcceptanceToLedger(project, task, mergeInfo = null) {
    const box = this._box(project, task.boxId)
    if (!box) return
    try {
      const at = Date.parse(task.completedAt || '') || this.now()
      const atIso = iso(at)
      const source = `accept:${task.id}`
      const existing = (box.ledger?.completedTasks || []).find(entry => entry.taskId === task.id)
      if (existing && existing.source === source && existing.updatedAt === atIso) return
      const report = task.lastReport || {}
      const changedFiles = Array.isArray(report.changedFiles) && report.changedFiles.length ? report.changedFiles : (existing?.changedFiles || [])
      const interfaceChanges = Array.isArray(report.interfaceChanges) ? report.interfaceChanges : (existing?.interfaceChanges || [])
      const decisions = Array.isArray(report.decisions) && report.decisions.length ? report.decisions : (existing?.decisions || [])
      const summary = cleanString(report.summary) || existing?.summary || `任务「${task.title}」已完成验收${mergeInfo?.ok ? '并合并' : ''}`
      const patch = {
        completedTasks: [{
          taskId: task.id,
          title: task.title,
          summary,
          changedFiles,
          interfaceChanges,
          artifacts: Array.isArray(report.artifacts) ? report.artifacts : (existing?.artifacts || []),
          decisions,
        }],
      }
      if (decisions.length) patch.decisions = decisions.map(text => ({ text, taskId: task.id }))
      this._applyBoxLedgerUpdate(project, box, { patch, source, now: at })
      this._ledgerWritebackSucceeded(project, task)
    } catch (error) {
      this._ledgerWritebackFailed(project, task, box, error, '完成验收')
    }
  }

  /**
   * Update one box ledger. Patch semantics are documented in host/ledger.js:
   * scalar replace for responsibilities, completedTasks upsert by taskId,
   * append+dedupe for text/file/handoff lists, `replaceFields` for explicit
   * replacement. State and Markdown stay consistent: the Markdown is written
   * before the state/persist commit (a write failure leaves the ledger unchanged).
   */
  async updateBoxLedger({ projectId, boxId, patch = {}, source = 'engine', replaceFields = [] }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const box = this._box(project, boxId)
      if (!box) throw new Error(`协作框不存在：${boxId}`)
      const previous = box.ledger
      try {
        const result = this._applyBoxLedgerUpdate(project, box, { patch, source, replaceFields, now: this.now(), event: true })
        await this.persist()
        return { projectId: project.id, boxId: box.id, boxName: box.name, ...result }
      } catch (error) {
        // Persist failure: restore the in-memory ledger; Markdown may already
        // contain the new content (rare disk failure; sync retry remedies it).
        box.ledger = previous
        throw error
      }
    })
  }

  /** Force-regenerate one box's Markdown from the stored ledger. */
  async syncBoxLedgerMarkdown({ projectId, boxId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const box = this._box(project, boxId)
      if (!box) throw new Error(`协作框不存在：${boxId}`)
      const info = this._ensureBoxLedger(box, { source: 'init', now: this.now() })
      const { markdownPath, relativePath } = this._writeBoxLedgerMarkdown(project, box)
      if (info.created || info.changed) await this.persist()
      return { projectId: project.id, boxId: box.id, ledger: clone(box.ledger), markdownPath, relativePath }
    })
  }

  /**
   * Steward-facing read API (T-27): read one box ledger or all box ledgers of
   * the project this steward session belongs to. Never reads box session
   * transcripts; includes structure, updatedAt and source.
   */
  async toolReadLedgers({ sessionId, boxId = '' } = {}) {
    return this._enqueue(async () => {
      const project = this._projectBySteward(sessionId)
      if (!project) throw new Error('只有本工程的管家会话可以读取协作框交接账本')
      const wanted = cleanString(boxId)
      let boxes = project.boxes
      if (wanted) {
        boxes = project.boxes.filter(box => box.id === wanted)
        if (!boxes.length) throw new Error(`协作框不存在：${wanted}`)
      }
      let dirty = false
      const ledgers = []
      for (const box of boxes) {
        const info = this._syncLedgerIfNeeded(project, box)
        if (info.created || info.changed) dirty = true
        ledgers.push({
          boxId: box.id,
          boxName: box.name,
          unbound: Boolean(box.unboundAt),
          updatedAt: box.ledger.updatedAt,
          source: box.ledger.source,
          ledger: clone(box.ledger),
          relativePath: info.relativePath,
        })
      }
      if (dirty) await this.persist()
      return { ok: true, projectId: project.id, count: ledgers.length, ledgers }
    })
  }

  /**
   * Box-facing update API (T-27): a bound box session may only update its own
   * ledger. The source is derived from the session (`tool:box:<BX-id>`), not
   * supplied by the model, so ledger provenance cannot be spoofed.
   */
  async toolUpdateBoxLedger({ sessionId, patch = {}, replaceFields = [] } = {}) {
    return this._enqueue(async () => {
      const found = this._boxBySession(sessionId)
      if (!found) throw new Error('只有已绑定的协作框会话可以更新本协作框的交接账本')
      const { project, box } = found
      const source = `tool:box:${box.id}`
      const previous = box.ledger
      try {
        const result = this._applyBoxLedgerUpdate(project, box, {
          patch: patch && typeof patch === 'object' ? patch : {},
          replaceFields,
          source,
          now: this.now(),
          event: true,
        })
        await this.persist()
        return {
          ok: true,
          boxId: box.id,
          updatedAt: result.updatedAt,
          source: result.source,
          note: `已更新本协作框账本（${box.id}，来源 ${result.source}），并同步 ${result.relativePath}。`,
        }
      } catch (error) {
        box.ledger = previous
        throw error
      }
    })
  }

  _projectBySteward(sessionId) {
    return this.state.projects.find(p => p.stewardSessionId === sessionId) ?? null
  }

  _nextId(project, counter, prefix) {
    project.counters[counter] = (project.counters[counter] || 0) + 1
    return `${prefix}-${project.counters[counter]}`
  }

  _iso(ms = this.now()) {
    return iso(ms)
  }

  // ------------------------------------------------------------- events

  _projectEvent(project, { type, actor = 'system', message, payload = null, requirementId = null, at }) {
    const createdAt = this._iso(at)
    const event = {
      id: `${project.id}-PE${project.counters.event + 1}`,
      projectId: project.id,
      requirementId,
      type,
      actor,
      message,
      payload: payload ?? null,
      createdAt,
    }
    project.counters.event += 1
    project.events.push(event)
    if (project.events.length > 1000) project.events.splice(0, project.events.length - 1000)
    return event
  }

  _userMessage(project, text, kind = 'requirement', attachments = []) {
    const at = this.now()
    const message = { id: this._nextId(project, 'userMessage', 'UM'), role: 'user', kind, text, at, createdAt: iso(at) }
    if (Array.isArray(attachments) && attachments.length) message.attachments = clone(attachments)
    project.userMessages.push(message)
    if (project.userMessages.length > 300) project.userMessages.splice(0, project.userMessages.length - 300)
    return message
  }

  _taskEvent(project, task, { type, actor = 'system', from = null, to = null, message, payload = null, at, countActivity = true }) {
    const ms = at ?? this.now()
    const createdAt = iso(ms)
    const event = {
      id: `${project.id}-E${project.counters.event + 1}`,
      taskId: task.id,
      type,
      actor,
      fromStatus: from,
      toStatus: to,
      message,
      payload: payload ?? null,
      createdAt,
    }
    project.counters.event += 1
    task.events.push(event)
    task.updatedAt = createdAt
    if (countActivity) task.lastActivityAt = createdAt
    return event
  }

  _allowed(from, to) {
    return (ALLOWED_TRANSITIONS[from] || []).includes(to)
  }

  _setStatus(project, task, to, { actor = 'system', type, message, payload = null } = {}) {
    const from = task.status
    if (from === to) return null
    if (!this._allowed(from, to)) {
      this._taskEvent(project, task, { type: 'illegal_transition', actor: 'system', from, to, message: `拒绝非法状态转换：${from} → ${to}` })
      throw new Error(`非法状态转换：${from} → ${to}（任务 ${task.id}）`)
    }
    task.status = to
    if (to === 'running') task.startedAt = this._iso()
    if (to === 'done') task.completedAt = this._iso()
    if (to !== 'done') { task.autoAccepted = false; task.autoAcceptedAt = null }
    if (to === 'running' || to === 'ready' || to === 'done') {
      task.blockReason = ''
      task.holdReason = ''
      task.dispatchError = ''
    }
    if (to === 'cancelled') task.completedAt = null
    return this._taskEvent(project, task, { type: type || `task_${to}`, actor, from, to, message, payload })
  }

  // ------------------------------------------------------------- alerts/questions

  _raiseAlert(project, { key, level = 'warn', kind, message, taskId = null, boxId = null, requirementId = null }) {
    const existing = project.alerts.find(a => a.key === key && !a.ack && !a.resolvedAt)
    if (existing) {
      existing.message = message
      existing.updatedAt = this._iso()
      return existing
    }
    const at = this.now()
    const alert = {
      id: this._nextId(project, 'alert', 'AL'),
      key,
      level,
      kind,
      message,
      taskId,
      boxId,
      requirementId,
      createdAt: iso(at),
      updatedAt: iso(at),
      ack: false,
      resolvedAt: null,
    }
    project.alerts.push(alert)
    if (project.alerts.length > 500) project.alerts.splice(0, project.alerts.length - 500)
    return alert
  }

  _resolveAlerts(project, predicate) {
    for (const alert of project.alerts) {
      if (!alert.resolvedAt && predicate(alert)) alert.resolvedAt = this._iso()
    }
  }

  _openQuestion(project, { kind, text, options = [], taskId = null, requirementId = null, boxId = null }) {
    // Only one open steward question per project: supersede older ones.
    if (kind === 'steward') {
      for (const q of project.questions) {
        if (q.kind === 'steward' && q.status === 'open') {
          q.status = 'superseded'
          q.answeredAt = this._iso()
        }
      }
    }
    const at = this.now()
    const question = {
      id: this._nextId(project, 'question', 'Q'),
      kind,
      text,
      options: cleanStringArray(options),
      taskId,
      boxId,
      requirementId,
      status: 'open',
      answer: null,
      createdAt: iso(at),
      answeredAt: null,
    }
    project.questions.push(question)
    if (project.questions.length > 200) project.questions.splice(0, project.questions.length - 200)
    return question
  }

  // ------------------------------------------------------------- project ops

  async createProject({ name, workspaceDir, workspaceId = null, config = null }) {
    const cleanName = cleanString(name)
    const dir = cleanString(workspaceDir)
    if (!cleanName) throw new Error('工程名称必填')
    if (!dir || !path.isAbsolute(dir)) throw new Error('工程目录必须是绝对路径')
    let stat
    try { stat = fs.statSync(dir) } catch { throw new Error(`工程目录不存在：${dir}`) }
    if (!stat.isDirectory()) throw new Error(`工程目录不是文件夹：${dir}`)
    const canonical = fs.realpathSync(dir)
    if (this.state.projects.some(p => p.workspaceDir.toLowerCase() === canonical.toLowerCase())) {
      throw new Error('该目录已存在工程')
    }
    if (!this.deps.createStewardSession) throw new Error('宿主未提供会话创建能力')
    return this._enqueue(async () => {
      const base = defaultProjectConfig()
      const merged = config ? mergeProjectConfig(base, config) : base
      let vcsEnabled = merged.vcs.enabled
      let repoRoot = ''
      if (this.git) {
        const isRepo = await this.git.isRepo(canonical)
        vcsEnabled = isRepo && merged.vcs.enabled
        if (isRepo) repoRoot = (await this.git.repoRoot(canonical)) || canonical
      } else {
        vcsEnabled = false
      }
      merged.vcs.enabled = vcsEnabled
      const created = await this.deps.createStewardSession({ name: cleanName, workspaceDir: canonical, workspaceId })
      const at = this.now()
      const project = {
        id: `P-${(this.state.counters.project = (this.state.counters.project || 0) + 1)}`,
        name: cleanName,
        workspaceDir: canonical,
        workspaceId: created.workspaceId || workspaceId || null,
        repoRoot,
        config: merged,
        stewardSessionId: created.sessionId,
        createdAt: iso(at),
        archivedAt: null,
        lastPatrolAt: 0,
        counters: { task: 0, requirement: 0, plan: 0, event: 0, alert: 0, question: 0, milestone: 0, userMessage: 0, autonomyAudit: 0, githubSubmission: 0 },
        boxes: [],
        tasks: [],
        requirements: [],
        plans: [],
        questions: [],
        alerts: [],
        milestones: [],
        events: [],
        userMessages: [],
        autonomyAudit: [],
        githubSubmissions: [],
        integrationWorktreePath: '',
      }
      this.state.projects.push(project)
      this._projectEvent(project, { type: 'project_created', actor: 'user', message: `创建工程「${cleanName}」并绑定工作区 ${canonical}`, payload: { workspaceDir: canonical, stewardSessionId: created.sessionId, vcsEnabled } })
      await this.persist()
      return { projectId: project.id }
    })
  }

  /**
   * Re-detect the Git repository root when a project was created before its
   * workspace became a repository (for example: `git init` after project
   * creation). Only fills an empty repoRoot; existing repoRoot and the VCS
   * enabled switch are left untouched.
   */
  async _refreshRepoRoot(project, reason = '') {
    if (!project || project.repoRoot || !this.git) return false
    let repoRoot = ''
    try {
      if (await this.git.isRepo(project.workspaceDir)) {
        repoRoot = (await this.git.repoRoot(project.workspaceDir)) || project.workspaceDir
      }
    } catch { /* no repository yet */ }
    if (!repoRoot) return false
    project.repoRoot = repoRoot
    this._projectEvent(project, {
      type: 'project_repo_root_detected',
      actor: 'system',
      message: `检测到 Git 仓库根：${repoRoot}`,
      payload: { repoRoot, workspaceDir: project.workspaceDir, reason },
    })
    return true
  }

  async updateProject({ projectId, patch = {} }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const before = clone(project.config)
      await this._refreshRepoRoot(project, 'updateProject')
      if (typeof patch.name === 'string') {
        const n = cleanString(patch.name)
        if (!n) throw new Error('工程名称不能为空')
        if (n !== project.name) {
          this._projectEvent(project, { type: 'project_renamed', actor: 'user', message: `工程重命名：${project.name} → ${n}` })
          project.name = n
        }
      }
      if (patch.config) {
        const merged = mergeProjectConfig(project.config, patch.config)
        if (merged.vcs.enabled && !project.repoRoot) throw new Error('非 Git 工程无法启用版本管理（集成分支 / worktree / PR 不可用）')
        project.config = merged
        // Record security-relevant changes explicitly.
        if (before.steward.canWriteProjectFiles !== project.config.steward.canWriteProjectFiles) {
          this._projectEvent(project, {
            type: 'steward_write_permission_changed',
            actor: 'user',
            message: project.config.steward.canWriteProjectFiles ? '开启「管家可直接写工程文件」（风险变更）' : '关闭「管家可直接写工程文件」',
            payload: { from: before.steward.canWriteProjectFiles, to: project.config.steward.canWriteProjectFiles },
          })
        }
        const beforeAutoApprove = before.acceptance?.autoApprove === true
        const afterAutoApprove = project.config.acceptance.autoApprove === true
        if (beforeAutoApprove !== afterAutoApprove) {
          this._projectEvent(project, {
            type: 'auto_accept_changed',
            actor: 'user',
            message: afterAutoApprove ? '开启「自动通过任务验收（自动审批）」' : '关闭「自动通过任务验收（自动审批）」',
            payload: { from: beforeAutoApprove, to: afterAutoApprove },
          })
        }
        if (JSON.stringify(before) !== JSON.stringify(project.config)) {
          this._projectEvent(project, { type: 'project_config_updated', actor: 'user', message: '更新工程配置', payload: { from: before, to: project.config } })
        }
      }
      if (patch.archived !== undefined) {
        project.archivedAt = patch.archived ? this._iso() : null
        this._projectEvent(project, { type: 'project_archived', actor: 'user', message: patch.archived ? '归档工程' : '取消归档' })
      }
      await this.persist()
      // Switching auto-approval on takes effect immediately: accept every task
      // already waiting in review (archived projects never auto-accept).
      let autoAcceptedTaskIds = []
      if (!project.archivedAt && project.config.acceptance?.autoApprove === true) {
        autoAcceptedTaskIds = await this._autoAcceptReviewTasks(project)
      }
      return { projectId: project.id, autoAcceptedTaskIds }
    })
  }

  async deleteProject({ projectId, confirm = false }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      if (!confirm) throw new Error('删除工程需要二次确认')
      const running = project.tasks.find(t => t.status === 'running')
      if (running) throw new Error(`仍有执行中的任务 ${running.id}，请先取消或等待完成`)
      this.state.projects = this.state.projects.filter(p => p.id !== projectId)
      await this.persist()
      return { deleted: projectId }
    })
  }

  async rebindSteward({ projectId, sessionId = null }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      if (sessionId) {
        const info = await this.deps.sessionInfo(sessionId)
        if (!info?.exists) throw new Error('所选会话不存在')
        const cwd = info.cwd ? fs.realpathSync(info.cwd) : null
        if (cwd && cwd.toLowerCase() !== project.workspaceDir.toLowerCase()) throw new Error('该会话不在工程工作区内')
        this._projectEvent(project, { type: 'steward_rebound', actor: 'user', message: `更换管家会话为 ${sessionId}`, payload: { from: project.stewardSessionId, to: sessionId } })
        project.stewardSessionId = sessionId
      } else {
        if (!this.deps.createStewardSession) throw new Error('宿主未提供会话创建能力')
        const created = await this.deps.createStewardSession({ name: project.name, workspaceDir: project.workspaceDir, workspaceId: project.workspaceId })
        this._projectEvent(project, { type: 'steward_rebuilt', actor: 'user', message: `重建管家会话（新会话 ${created.sessionId}）`, payload: { from: project.stewardSessionId, to: created.sessionId } })
        project.stewardSessionId = created.sessionId
      }
      await this.persist()
      return { stewardSessionId: project.stewardSessionId }
    })
  }

  // ------------------------------------------------------------- T-45 box identity / avatar storage

  _boxAvatarDir(projectId) {
    if (!this.projectDataDir) throw new Error('工程数据目录未配置，无法读写头像')
    const safeProject = cleanString(projectId)
    if (!SAFE_PROJECT_ID_RE.test(safeProject)) throw new Error('无效的工程编号，无法读写头像')
    const root = path.resolve(this.projectDataDir)
    const dir = path.resolve(root, safeProject, 'avatars')
    const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep
    if (!dir.startsWith(rootWithSep)) throw new Error('头像保存路径非法')
    return dir
  }

  _boxAvatarUrl(projectId, id) {
    return `/api/collab-workbench/box-avatar?projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(id)}`
  }

  _storedAvatarPath(projectId, id, mediaType = '') {
    const safeId = cleanString(id)
    if (!AVATAR_ID_RE.test(safeId)) return null
    let dir
    try { dir = this._boxAvatarDir(projectId) } catch { return null }
    const preferred = normalizeBoxAvatarMediaType(mediaType)
    const all = ['png', 'jpg', 'jpeg', 'webp']
    const exts = preferred ? [AVATAR_MEDIA_EXT[preferred], ...all.filter(item => item !== AVATAR_MEDIA_EXT[preferred])] : all
    const dirWithSep = dir.endsWith(path.sep) ? dir : dir + path.sep
    for (const ext of exts) {
      const file = path.resolve(dir, `${safeId}.${ext}`)
      if (!file.startsWith(dirWithSep)) continue
      try {
        const stat = fs.statSync(file)
        if (stat.isFile()) return { path: file, stat, ext }
      } catch { /* try next extension */ }
    }
    return null
  }

  _quickAvatarMediaType(buffer) {
    if (!buffer || buffer.length < 4) return ''
    if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png'
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
    if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
    return ''
  }

  _inspectStoredAvatarReference(projectId, imageRef) {
    if (!imageRef || typeof imageRef !== 'object' || Array.isArray(imageRef)) return { ok: false, reason: 'invalid_image' }
    const id = cleanString(imageRef.id)
    if (!AVATAR_ID_RE.test(id)) return { ok: false, reason: 'invalid_image' }
    const expectedMedia = normalizeBoxAvatarMediaType(imageRef.mediaType)
    const stored = this._storedAvatarPath(projectId, id, expectedMedia)
    if (!stored) return { ok: false, reason: 'missing_image' }
    try {
      if (!stored.stat.isFile() || stored.stat.size <= 0 || stored.stat.size > BOX_IDENTITY_LIMITS.avatarMaxBytes) return { ok: false, reason: 'invalid_image' }
      const fd = fs.openSync(stored.path, 'r')
      let head
      try {
        head = Buffer.alloc(Math.min(32, stored.stat.size))
        fs.readSync(fd, head, 0, head.length, 0)
      } finally {
        try { fs.closeSync(fd) } catch { /* ignore */ }
      }
      const quick = this._quickAvatarMediaType(head)
      if (!quick) return { ok: false, reason: 'invalid_image' }
      if (expectedMedia && quick !== expectedMedia) return { ok: false, reason: 'invalid_image' }
      if (imageRef.bytes && Number(imageRef.bytes) !== stored.stat.size) return { ok: false, reason: 'invalid_image' }
      return { ok: true, mediaType: quick, bytes: stored.stat.size, sha256: imageRef.sha256 || '' }
    } catch {
      return { ok: false, reason: 'invalid_image' }
    }
  }

  _validateBoxImageRef(project, refInput) {
    if (!refInput || typeof refInput !== 'object' || Array.isArray(refInput)) throw new Error('上传头像缺少 imageRef')
    const id = cleanString(refInput.id)
    if (!id) throw new Error('上传头像缺少有效的图片 id')
    if (!AVATAR_ID_RE.test(id)) throw new Error('上传头像 id 格式不正确')
    const stored = this._storedAvatarPath(project.id, id, refInput.mediaType)
    if (!stored) throw new Error('头像图片不存在或已失效，请重新上传')
    let buffer
    try { buffer = fs.readFileSync(stored.path) } catch { throw new Error('头像图片不存在或已失效，请重新上传') }
    if (buffer.length > BOX_IDENTITY_LIMITS.avatarMaxBytes) throw new Error('头像图片不能超过 2MB')
    const info = inspectBoxAvatarImage(buffer)
    if (!info) throw new Error('头像图片已损坏或不是有效的 PNG/JPG/WebP 图片')
    const declared = normalizeBoxAvatarMediaType(refInput.mediaType)
    if (declared && declared !== info.mediaType) throw new Error('头像图片类型与引用不一致，请重新上传')
    return { id, mediaType: info.mediaType, bytes: info.bytes, sha256: info.sha256 }
  }

  _applyBoxIdentityInput(project, existingRaw, input) {
    if (input === null || input === undefined) return emptyBoxIdentity()
    if (typeof input !== 'object' || Array.isArray(input)) throw new Error('identity 必须为对象')
    const existing = normalizeStoredBoxIdentity(existingRaw)
    const next = { ...existing }
    if ('jobTitle' in input) {
      const raw = input.jobTitle
      if (raw === null || raw === undefined) next.jobTitle = ''
      else if (typeof raw !== 'string') throw new Error('职位名称必须为文本')
      else {
        const trimmed = raw.trim()
        if (Array.from(trimmed).length > BOX_IDENTITY_LIMITS.jobTitleMaxChars) throw new Error(`职位名称最多 ${BOX_IDENTITY_LIMITS.jobTitleMaxChars} 个字`)
        next.jobTitle = trimmed
      }
    }
    const avatarTouched = 'avatarKind' in input || 'presetId' in input || 'imageRef' in input
    if (avatarTouched) {
      const kindProvided = 'avatarKind' in input
      let kind
      if (kindProvided) {
        const raw = input.avatarKind
        if (raw === null || raw === undefined || raw === '') kind = ''
        else if (typeof raw !== 'string') throw new Error('头像类型必须为 preset、upload 或 none')
        else {
          const k = raw.trim()
          if (!['preset', 'upload', 'none', ''].includes(k)) throw new Error('头像类型只能为 preset、upload、none 或空')
          kind = k === 'none' ? '' : k
        }
      } else {
        const presetRaw = 'presetId' in input ? cleanString(input.presetId) : ''
        const imageObj = 'imageRef' in input && input.imageRef && typeof input.imageRef === 'object' && !Array.isArray(input.imageRef) && Object.keys(input.imageRef).length > 0
        if (presetRaw && imageObj) throw new Error('头像只能二选一：presetId 或 imageRef')
        if (presetRaw) kind = 'preset'
        else if (imageObj) kind = 'upload'
        else kind = ''
      }
      if (kind === 'preset') {
        const rawPreset = 'presetId' in input ? input.presetId : (existing.avatarKind === 'preset' ? existing.presetId : '')
        if (rawPreset !== null && rawPreset !== undefined && typeof rawPreset !== 'string') throw new Error('预设头像 id 必须为文本')
        const presetId = cleanString(rawPreset ?? '')
        if (!presetId) throw new Error('预设头像 id 不能为空')
        if (Array.from(presetId).length > BOX_IDENTITY_LIMITS.presetIdMaxChars) throw new Error(`预设头像 id 最多 ${BOX_IDENTITY_LIMITS.presetIdMaxChars} 个字符`)
        if ('imageRef' in input && input.imageRef && typeof input.imageRef === 'object' && Object.keys(input.imageRef).length > 0) throw new Error('头像只能二选一：presetId 或 imageRef')
        next.avatarKind = 'preset'; next.presetId = presetId; next.imageRef = null
      } else if (kind === 'upload') {
        if ('presetId' in input && cleanString(input.presetId)) throw new Error('头像只能二选一：presetId 或 imageRef')
        const refInput = 'imageRef' in input ? input.imageRef : (existing.avatarKind === 'upload' ? existing.imageRef : null)
        if (!refInput || typeof refInput !== 'object' || Array.isArray(refInput)) throw new Error('上传头像缺少 imageRef')
        const resolved = this._validateBoxImageRef(project, refInput)
        next.avatarKind = 'upload'; next.presetId = ''; next.imageRef = resolved
      } else {
        if (kindProvided && (('presetId' in input && cleanString(input.presetId)) || ('imageRef' in input && input.imageRef && typeof input.imageRef === 'object' && Object.keys(input.imageRef).length > 0))) {
          throw new Error('清除头像时不能同时设置 presetId 或 imageRef')
        }
        next.avatarKind = ''; next.presetId = ''; next.imageRef = null
      }
    }
    return normalizeStoredBoxIdentity(next)
  }

  _resolveBoxIdentityView(project, box) {
    const stored = normalizeStoredBoxIdentity(box.identity)
    let avatar = { kind: 'derived' }
    let effectiveKind = ''
    let effectivePreset = ''
    let effectiveRef = null
    let avatarFallbackReason = 'no_custom'
    if (stored.avatarKind === 'preset') {
      if (!stored.presetId) avatarFallbackReason = 'invalid_preset'
      else if (!BOX_AVATAR_PRESET_IDS.includes(stored.presetId)) avatarFallbackReason = 'unknown_preset'
      else {
        effectiveKind = 'preset'; effectivePreset = stored.presetId
        avatar = { kind: 'preset', presetId: stored.presetId }
        avatarFallbackReason = ''
      }
    } else if (stored.avatarKind === 'upload') {
      if (!stored.imageRef || !stored.imageRef.id) avatarFallbackReason = 'invalid_image'
      else {
        const resolved = this._inspectStoredAvatarReference(project.id, stored.imageRef)
        if (!resolved.ok) avatarFallbackReason = resolved.reason || 'invalid_image'
        else {
          effectiveKind = 'upload'
          effectiveRef = {
            id: stored.imageRef.id,
            mediaType: resolved.mediaType,
            bytes: resolved.bytes,
            sha256: stored.imageRef.sha256 || resolved.sha256 || '',
            url: this._boxAvatarUrl(project.id, stored.imageRef.id),
          }
          avatar = {
            kind: 'upload',
            id: effectiveRef.id,
            url: effectiveRef.url,
            mediaType: effectiveRef.mediaType,
            bytes: effectiveRef.bytes,
            sha256: effectiveRef.sha256,
          }
          avatarFallbackReason = ''
        }
      }
    }
    const jobTitle = stored.jobTitle || ''
    const identity = {
      avatarKind: effectiveKind,
      presetId: effectivePreset,
      imageRef: effectiveRef,
      jobTitle,
      jobTitleSource: jobTitle ? 'custom' : 'derived',
      hasCustomAvatar: Boolean(effectiveKind),
      hasCustomJobTitle: Boolean(jobTitle),
      avatarFallbackReason,
      avatar: clone(avatar),
    }
    return { identity, avatar: clone(avatar) }
  }

  /** T-45: store an uploaded box avatar under <projectDataDir>/<projectId>/avatars/. */
  async storeBoxAvatar({ projectId, data, mediaType = '' } = {}) {
    const project = this.getProject(cleanString(projectId))
    if (!project) throw new Error(`工程不存在：${cleanString(projectId)}`)
    const buffer = toAvatarBuffer(data)
    if (!buffer) throw new Error('头像文件数据无效')
    if (buffer.length === 0) throw new Error('头像文件为空')
    if (buffer.length > BOX_IDENTITY_LIMITS.avatarMaxBytes) throw new Error('头像图片不能超过 2MB')
    const declaredRaw = cleanString(mediaType).split(';')[0].trim()
    const declared = declaredRaw ? normalizeBoxAvatarMediaType(declaredRaw) : ''
    if (declaredRaw && !declared && declaredRaw !== 'application/octet-stream' && declaredRaw !== 'binary/octet-stream') {
      throw new Error('仅支持 PNG/JPG/WebP 头像图片')
    }
    const info = inspectBoxAvatarImage(buffer)
    if (!info) {
      const supportedSig = (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)
        || (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
        || (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP')
      throw new Error(supportedSig ? '头像文件已损坏或不是有效的 PNG/JPG/WebP 图片' : '仅支持 PNG/JPG/WebP 头像图片')
    }
    if (declared && declared !== info.mediaType) throw new Error(`头像文件类型不一致：声明为 ${declared}，实际为 ${info.mediaType}`)
    const dir = this._boxAvatarDir(project.id)
    await fsp.mkdir(dir, { recursive: true })
    const file = path.join(dir, `${info.id}.${info.ext}`)
    await fsp.writeFile(file, buffer)
    return { imageRef: { id: info.id, mediaType: info.mediaType, bytes: info.bytes, sha256: info.sha256 } }
  }

  /** T-45: read a stored box avatar for the read-only HTTP route (no path input from callers). */
  async readBoxAvatar({ projectId, id } = {}) {
    const pid = cleanString(projectId)
    const project = this.state.projects.find(item => item.id === pid)
    if (!project) throw new Error('头像图片不存在')
    const safeId = cleanString(id)
    if (!AVATAR_ID_RE.test(safeId)) throw new Error('头像图片不存在')
    const stored = this._storedAvatarPath(pid, safeId)
    if (!stored) throw new Error('头像图片不存在')
    let buffer
    try { buffer = fs.readFileSync(stored.path) } catch { throw new Error('头像图片不存在') }
    if (buffer.length > BOX_IDENTITY_LIMITS.avatarMaxBytes) throw new Error('头像图片不能超过 2MB')
    const info = inspectBoxAvatarImage(buffer)
    if (!info) throw new Error('头像图片已损坏或格式不受支持')
    return { id: safeId, data: buffer, mediaType: info.mediaType, bytes: info.bytes, sha256: info.sha256 }
  }

  // ------------------------------------------------------------- box ops

  async bindBox({ projectId, sessionId, name, responsibilities, scopePaths, expertId = '', identity = null }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const cleanSession = cleanString(sessionId)
      const boxName = cleanString(name)
      const duty = typeof responsibilities === 'string' ? responsibilities.trim() : ''
      const scope = cleanStringArray(scopePaths)
      if (!boxName) throw new Error('协作框名称必填')
      if (!duty) throw new Error('职责说明必填：请填写该协作框负责什么')
      if (!scope.length) throw new Error('负责范围必填：至少填写一个目录或模块（工程根可填 .）')
      if (!cleanSession) throw new Error('请选择一个已创建的 DSH 会话')
      if (cleanSession === project.stewardSessionId) throw new Error('不能把管家会话绑定为协作框')
      if (project.boxes.some(b => b.sessionId === cleanSession && !b.unboundAt)) throw new Error('该会话已绑定为本工程的协作框')
      for (const other of this.state.projects) {
        if (other.id !== project.id && other.boxes.some(b => b.sessionId === cleanSession && !b.unboundAt)) {
          throw new Error(`该会话已绑定到工程「${other.name}」的协作框，工程之间不共享协作框`)
        }
      }
      const info = await this.deps.sessionInfo(cleanSession)
      if (!info?.exists) throw new Error('所选会话不存在，请先在 DSH 原生界面创建会话')
      if (info.cwd) {
        let cwd = info.cwd
        try { cwd = fs.realpathSync(info.cwd) } catch { /* keep */ }
        if (cwd.toLowerCase() !== project.workspaceDir.toLowerCase()) throw new Error('该会话不在工程工作区内，请选择本工程工作区下的会话')
      }
      const at = this.now()
      const identityValue = this._applyBoxIdentityInput(project, null, identity)
      const box = {
        id: this._nextId(project, 'box', 'BX'),
        projectId: project.id,
        name: boxName,
        responsibilities: duty,
        scopePaths: scope,
        sessionId: cleanSession,
        expertId: cleanString(expertId),
        sessionExpert: info.agentPreset || '',
        identity: identityValue,
        stewardControllable: false,
        paused: false,
        unboundAt: null,
        createdAt: iso(at),
        updatedAt: iso(at),
        divisionUpdatedAt: iso(at),
        divisionUpdatedBy: 'user',
      }
      project.boxes.push(box)
      // T-26: every box gets an independent handoff ledger and a Markdown fact-source file at creation.
      box.ledger = emptyBoxLedger({ responsibilities: duty, source: 'init:bindBox', updatedAt: iso(at) })
      try {
        this._writeBoxLedgerMarkdown(project, box)
      } catch (error) {
        this._projectEvent(project, {
          type: 'box_ledger_sync_failed',
          actor: 'system',
          message: `同步协作框「${box.name}」账本 Markdown 失败：${errText(error)}`,
          payload: { boxId: box.id },
        })
      }
      this._projectEvent(project, { type: 'box_bound', actor: 'user', message: `绑定协作框「${box.name}」（${box.id}），授权默认关闭`, payload: { boxId: box.id, sessionId: cleanSession, identity: clone(identityValue) } })
      await this.persist()
      return { boxId: box.id }
    })
  }

  async updateBox({ projectId, boxId, patch = {} }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const box = this._box(project, boxId)
      if (!box || box.unboundAt) throw new Error('协作框不存在或已解绑')
      let changed = false
      if ('name' in patch) {
        const n = cleanString(patch.name)
        if (!n) throw new Error('协作框名称不能为空')
        if (n !== box.name) { box.name = n; changed = true }
      }
      if ('responsibilities' in patch || 'scopePaths' in patch) {
        const duty = 'responsibilities' in patch ? (typeof patch.responsibilities === 'string' ? patch.responsibilities.trim() : '') : box.responsibilities
        const scope = 'scopePaths' in patch ? cleanStringArray(patch.scopePaths) : box.scopePaths
        if (!duty) throw new Error('职责说明必填，不能清空')
        if (!scope.length) throw new Error('负责范围必填，至少保留一项')
        if (duty !== box.responsibilities || JSON.stringify(scope) !== JSON.stringify(box.scopePaths)) {
          const old = { responsibilities: box.responsibilities, scopePaths: box.scopePaths }
          box.responsibilities = duty
          box.scopePaths = scope
          box.divisionUpdatedAt = this._iso()
          box.divisionUpdatedBy = 'user'
          changed = true
          this._projectEvent(project, {
            type: 'box_division_updated',
            actor: 'user',
            message: `更新协作框「${box.name}」分工（职责说明/负责范围）`,
            payload: { boxId: box.id, from: old, to: { responsibilities: duty, scopePaths: scope } },
          })
        }
      }
      if ('expertId' in patch) {
        const v = cleanString(patch.expertId)
        if (v !== box.expertId) { box.expertId = v; changed = true }
      }
      if ('identity' in patch) {
        const beforeIdentity = normalizeStoredBoxIdentity(box.identity)
        const nextIdentity = patch.identity === null || patch.identity === undefined
          ? emptyBoxIdentity()
          : this._applyBoxIdentityInput(project, beforeIdentity, patch.identity)
        if (JSON.stringify(beforeIdentity) !== JSON.stringify(nextIdentity)) {
          box.identity = nextIdentity
          changed = true
          this._projectEvent(project, {
            type: 'box_identity_updated',
            actor: 'user',
            message: `更新协作框「${box.name}」自定义身份（头像/职位）`,
            payload: { boxId: box.id, from: clone(beforeIdentity), to: clone(nextIdentity) },
          })
        }
      }
      if ('paused' in patch) {
        const v = Boolean(patch.paused)
        if (v !== box.paused) {
          box.paused = v
          changed = true
          this._projectEvent(project, { type: 'box_paused_changed', actor: 'user', message: `${v ? '暂停' : '恢复'}协作框「${box.name}」派发`, payload: { boxId: box.id, paused: v } })
          if (!v) this._resolveAlerts(project, a => a.boxId === box.id && a.kind === 'box_paused')
        }
      }
      if ('stewardControllable' in patch) {
        const v = Boolean(patch.stewardControllable)
        if (v !== box.stewardControllable) {
          box.stewardControllable = v
          changed = true
          this._projectEvent(project, {
            type: 'box_authorization_changed',
            actor: 'user',
            message: `${v ? '授权' : '取消授权'}管家操控协作框「${box.name}」`,
            payload: { boxId: box.id, from: !v, to: v },
          })
          if (v) {
            this._resolveAlerts(project, a => a.boxId === box.id && a.kind === 'authorization_request')
          } else {
            // Unauthorizing does not cancel a running task on this box (spec 6.4); new dispatches stop.
            for (const task of project.tasks) {
              if (task.boxId === box.id && task.status === 'running') {
                this._projectEvent(project, { type: 'box_authorization_changed', actor: 'user', message: `取消授权时任务 ${task.id} 仍在执行：不自动取消，由用户决定继续、改派或中止`, payload: { boxId: box.id, taskId: task.id } })
              }
            }
          }
        }
      }
      if (changed) {
        box.updatedAt = this._iso()
        await this._runScheduler(project)
      }
      await this.persist()
      return { boxId: box.id }
    })
  }

  /** Persist the user's WorkBuddy expert selection for one box (the host applies it to the session). */
  async setBoxExpert({ projectId, boxId, expertId = '', expertName = '' }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const box = project.boxes.find(b => b.id === boxId)
      if (!box) throw new Error(`协作框不存在：${boxId}`)
      if (box.unboundAt) throw new Error('协作框已解绑，不能切换专家')
      const nextId = cleanString(expertId)
      const nextName = cleanString(expertName)
      if (box.expertId !== nextId || (box.expertName || '') !== nextName) {
        const before = box.expertName || box.expertId || '（会话当前专家）'
        box.expertId = nextId
        box.expertName = nextId ? (nextName || nextId) : ''
        box.updatedAt = this._iso()
        this._projectEvent(project, {
          type: 'box_expert_changed',
          actor: 'user',
          message: `协作框「${box.name}」专家由 ${before} 切换为 ${box.expertName || '（不指定）'}`,
          payload: { boxId: box.id, expertId: box.expertId, expertName: box.expertName },
        })
        await this.persist()
      }
      return { boxId: box.id, expertId: box.expertId || '', expertName: box.expertName || '' }
    })
  }

  async unbindBox({ projectId, boxId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const box = this._box(project, boxId)
      if (!box || box.unboundAt) throw new Error('协作框不存在或已解绑')
      const active = project.tasks.filter(t => t.boxId === box.id && !TERMINAL.has(t.status))
      if (active.length) throw new Error(`协作框仍有未结束任务（${active.map(t => t.id).join('、')}），请先完成、取消或改派后再解绑`)
      box.unboundAt = this._iso()
      box.stewardControllable = false
      box.paused = false
      box.updatedAt = this._iso()
      this._projectEvent(project, { type: 'box_unbound', actor: 'user', message: `解绑协作框「${box.name}」（会话保留）`, payload: { boxId: box.id, sessionId: box.sessionId } })
      await this.persist()
      return { boxId: box.id }
    })
  }

  // ------------------------------------------------------------- plan & requirement ops

  _normalizePlanTaskInput(input, project, index) {
    if (!input || typeof input !== 'object') throw new Error(`第 ${index + 1} 条任务格式不正确`)
    const title = cleanString(input.title)
    if (!title) throw new Error(`第 ${index + 1} 条任务缺少标题`)
    const description = typeof input.description === 'string' ? input.description.trim() : ''
    const criteria = normalizeAcceptance(input.acceptanceCriteria)
    const boxId = cleanString(input.boxId)
    const priority = normalizePriority(input.priority)
    const tags = cleanStringArray(input.tags)
    const deadline = normalizeDateValue(input.deadline ?? null)
    const milestone = cleanString(input.milestone) || null
    const touches = normalizeTouches(input.touches)
    return { title, description, acceptanceCriteria: criteria, boxId, priority, tags, deadline, milestone, touches }
  }

  // ------------------------------------------------------------- T-29 touches / overlap checks

  _overlapTaskRef(project, task) {
    const box = this._box(project, task.boxId)
    return {
      kind: 'task',
      key: task.id,
      label: task.id,
      title: task.title || '',
      boxId: task.boxId || '',
      boxName: box?.name || task.boxId || '',
    }
  }

  _overlapPlanRef(project, pt, index) {
    const box = this._box(project, pt.boxId)
    return {
      kind: 'plan',
      key: pt.key || `pt-${index + 1}`,
      label: `#${pt.key || index + 1}`,
      title: pt.title || '',
      boxId: pt.boxId || '',
      boxName: box?.name || pt.boxId || '',
    }
  }

  _collectInternalOverlaps(items, includeRef) {
    const groups = new Map()
    for (const item of items) {
      for (const touch of item.touches) {
        const key = touchKey(touch)
        if (!key) continue
        let group = groups.get(key)
        if (!group) { group = { touch, refs: [] }; groups.set(key, group) }
        if (!group.refs.some(ref => ref.kind === item.ref.kind && ref.key === item.ref.key)) group.refs.push(clone(item.ref))
      }
    }
    const out = []
    for (const group of groups.values()) {
      if (group.refs.length < 2) continue
      if (includeRef && !group.refs.some(includeRef)) continue
      out.push({
        touch: group.touch,
        tasks: group.refs,
        message: `${group.refs.map(ref => `${ref.label}「${ref.title || '未命名任务'}」（${ref.boxId}${ref.boxName ? `「${ref.boxName}」` : ''}）`).join('、')} 均影响 ${group.touch}，存在任务/协作框影响范围重叠`,
      })
    }
    return out
  }

  /**
   * External duplicate risk: touches overlapping (a) files recorded on done
   * (merged) tasks, or (b) other boxes' ledger fileOwnership / completed task
   * files. Every entry carries the task/ledger reference and the phrase
   * 「可能重复，先看账本」 for the UI/model.
   */
  _collectExternalOverlaps(project, { targets = [], currentTaskId = '' } = {}) {
    const out = []
    const seen = new Set()
    const historyMatched = new Set()
    const historyTasks = project.tasks.filter(t => t.status === 'done' && t.id !== currentTaskId)
    const historyFilesByTask = historyTasks.map(t => {
      const box = this._box(project, t.boxId)
      const files = new Set()
      for (const file of (t.lastReport?.changedFiles || [])) {
        const normalized = normalizeLedgerPath(file)
        if (normalized) files.add(normalized)
      }
      const ledgerEntry = (box?.ledger?.completedTasks || []).find(entry => entry.taskId === t.id)
      for (const file of (ledgerEntry?.changedFiles || [])) {
        const normalized = normalizeLedgerPath(file)
        if (normalized) files.add(normalized)
      }
      return { task: t, box, files: [...files] }
    })

    for (const target of targets) {
      const ref = target.ref
      const touches = target.touches || []
      if (!touches.length) continue
      for (const touch of touches) {
        const key = touchKey(touch).toLowerCase()
        if (!key) continue
        // (a) Historical done/merged tasks' changed files.
        for (const history of historyFilesByTask) {
          for (const file of history.files) {
            if (touchKey(file).toLowerCase() !== key) continue
            const dedupeKey = `history|${ref.kind}:${ref.key}|${key}|${history.task.id}|${touchKey(file).toLowerCase()}`
            if (seen.has(dedupeKey)) continue
            seen.add(dedupeKey)
            historyMatched.add(`${history.task.boxId}|${history.task.id}|${touchKey(file).toLowerCase()}`)
            const hb = history.box
            const hBoxName = hb?.name || history.task.boxId
            out.push({
              touch,
              task: clone(ref),
              kind: 'history',
              reference: { taskId: history.task.id, title: history.task.title || '', boxId: history.task.boxId || '', boxName: hBoxName, file },
              message: `可能重复，先看账本：${ref.label}「${ref.title || '未命名任务'}」影响 ${touch}，与历史已合入任务 ${history.task.id}「${history.task.title || ''}」（${history.task.boxId}「${hBoxName}」）的改动文件 ${file} 重叠`,
            })
          }
        }
        // (b) Other boxes' ledgers (fileOwnership + completed task changed files).
        for (const box of project.boxes) {
          if (!box || box.id === target.boxId) continue
          const ledger = box.ledger && typeof box.ledger === 'object' ? box.ledger : {}
          for (const entry of (ledger.fileOwnership || [])) {
            const tokens = []
            if (entry.path) tokens.push(normalizeLedgerPath(entry.path))
            if (entry.module) tokens.push(normalizeLedgerPath(entry.module))
            for (const token of tokens) {
              if (!token || touchKey(token).toLowerCase() !== key) continue
              const dedupeKey = `ledger-own|${ref.kind}:${ref.key}|${key}|${box.id}|${token.toLowerCase()}|${entry.taskId || ''}`
              if (seen.has(dedupeKey)) continue
              seen.add(dedupeKey)
              const label = entry.path || entry.module
              const taskText = entry.taskId ? `（任务 ${entry.taskId}）` : ''
              out.push({
                touch,
                task: clone(ref),
                kind: 'ledger',
                reference: {
                  refType: 'fileOwnership', boxId: box.id, boxName: box.name || box.id,
                  taskId: entry.taskId || '', path: entry.path || '', module: entry.module || '',
                  note: entry.note || '', source: entry.source || '', updatedAt: entry.updatedAt || '',
                },
                message: `可能重复，先看账本：${ref.label}「${ref.title || '未命名任务'}」影响 ${touch}，与其他协作框 ${box.id}「${box.name || box.id}」账本中登记的${entry.path ? `文件 ${entry.path}` : `模块 ${entry.module}`}${taskText} 重叠`,
              })
            }
          }
          for (const entry of (ledger.completedTasks || [])) {
            for (const file of (entry.changedFiles || [])) {
              const normalized = normalizeLedgerPath(file)
              if (!normalized || normalized.toLowerCase() !== key) continue
              // A done project task already produced a history entry (with richer task reference); avoid double-reporting.
              if (historyMatched.has(`${box.id}|${entry.taskId || ''}|${normalized.toLowerCase()}`)) continue
              const dedupeKey = `ledger-done|${ref.kind}:${ref.key}|${key}|${box.id}|${entry.taskId || ''}|${normalized.toLowerCase()}`
              if (seen.has(dedupeKey)) continue
              seen.add(dedupeKey)
              out.push({
                touch,
                task: clone(ref),
                kind: 'ledger',
                reference: {
                  refType: 'completedTask', boxId: box.id, boxName: box.name || box.id,
                  taskId: entry.taskId || '', path: normalized, module: '', note: entry.summary || '',
                  source: entry.source || '', updatedAt: entry.updatedAt || '',
                },
                message: `可能重复，先看账本：${ref.label}「${ref.title || '未命名任务'}」影响 ${touch}，与其他协作框 ${box.id}「${box.name || box.id}」账本中已完成任务 ${entry.taskId || '（未编号）'} 的改动文件 ${normalized} 重叠`,
              })
            }
          }
        }
      }
    }
    return out
  }

  _computePlanOverlap(project, plan) {
    const planItems = (plan.tasks || []).map((pt, index) => ({
      ref: this._overlapPlanRef(project, pt, index),
      touches: normalizeTouches(pt.touches),
      boxId: pt.boxId || '',
    }))
    const activeItems = project.tasks
      .filter(task => !['done', 'cancelled'].includes(task.status))
      .map(task => ({ ref: this._overlapTaskRef(project, task), touches: normalizeTouches(task.touches), boxId: task.boxId || '' }))
    const internal = this._collectInternalOverlaps([...planItems, ...activeItems], ref => ref.kind === 'plan')
    const external = this._collectExternalOverlaps(project, { targets: planItems })
    return {
      checkedAt: this._iso(),
      internal,
      external,
      needsAllowOverlap: internal.length > 0,
      needsAllowDuplicate: external.length > 0,
    }
  }

  _computeTaskOverlap(project, task) {
    const ref = this._overlapTaskRef(project, task)
    const items = [{ ref, touches: normalizeTouches(task.touches), boxId: task.boxId || '' }]
    for (const other of project.tasks) {
      if (other.id === task.id || ['done', 'cancelled'].includes(other.status)) continue
      items.push({ ref: this._overlapTaskRef(project, other), touches: normalizeTouches(other.touches), boxId: other.boxId || '' })
    }
    const internal = this._collectInternalOverlaps(items, ref => ref.kind === 'task' && ref.key === task.id)
    const external = this._collectExternalOverlaps(project, { targets: [items[0]], currentTaskId: task.id })
    return {
      checkedAt: this._iso(),
      internal,
      external,
      needsAllowOverlap: internal.length > 0,
      needsAllowDuplicate: external.length > 0,
    }
  }

  _enforceOverlapReview(review, { allowOverlap = false, allowDuplicate = false } = {}) {
    const allowA = allowOverlap === true
    const allowD = allowDuplicate === true || allowA
    if (review.internal.length && !allowA) {
      const details = review.internal.map(group => group.message).join('；')
      throw new Error(`任务/协作框影响范围重叠校验未通过：${details}。请先确认是否允许重叠，并勾选「允许重叠」后再确认。`)
    }
    if (review.external.length && !allowD) {
      const details = review.external.map(entry => entry.message).join('；')
      throw new Error(`可能重复，先看账本：${details}。请先查看相关任务/协作框账本，确认可继续后勾选「已核实重复，继续确认」再确认。`)
    }
    return {
      stage: 'confirm',
      checkedAt: review.checkedAt,
      allowOverlap: allowA,
      allowDuplicate: allowD,
      internal: clone(review.internal),
      external: clone(review.external),
    }
  }

  /**
   * T-31: ledger/history alignment data for a pending plan card.
   * Returns null when nothing real matches (no empty block); otherwise:
   * { ledgerMatches: existing work, fileOwnership, dedupeNotes, overlaps }.
   * Every reference comes from actual task.lastReport/ledger entries and is
   * traceable to taskId + boxId + file/module; no guessed data.
   */
  _computePlanAlignment(project, plan, review = null) {
    const planItems = (plan.tasks || []).map((pt, index) => ({
      ref: this._overlapPlanRef(project, pt, index),
      touches: normalizeTouches(pt.touches),
      boxId: pt.boxId || '',
    }))
    if (!planItems.length) return null
    const overlap = review || this._computePlanOverlap(project, plan)
    const keyOf = value => normalizeLedgerPath(typeof value === 'string' ? value : '').toLowerCase()
    const boxNameOf = boxId => {
      const box = this._box(project, boxId)
      return box?.name || boxId || ''
    }
    const listOf = value => Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim()) : []

    // Done tasks (any box) — files merged/recorded from lastReport + ledger completed entries.
    const history = []
    for (const task of project.tasks || []) {
      if (!task || task.status !== 'done') continue
      const box = this._box(project, task.boxId)
      const ledgerEntry = (Array.isArray(box?.ledger?.completedTasks) ? box.ledger.completedTasks : []).find(entry => entry && entry.taskId === task.id)
      const files = new Set()
      for (const raw of [...(task.lastReport?.changedFiles || []), ...(ledgerEntry?.changedFiles || [])]) {
        const file = normalizeLedgerPath(typeof raw === 'string' ? raw : '')
        if (file) files.add(file)
      }
      if (!files.size) continue
      history.push({
        task, box, files: [...files],
        summary: cleanString(task.lastReport?.summary) || cleanString(ledgerEntry?.summary),
        decisions: [...new Set([...listOf(task.lastReport?.decisions), ...listOf(ledgerEntry?.decisions)])],
      })
    }

    const existingMap = new Map()
    const ownershipMap = new Map()
    const ensureExisting = (key, init) => {
      let entry = existingMap.get(key)
      if (!entry) {
        entry = { ...init, files: [], matches: [] }
        existingMap.set(key, entry)
      }
      return entry
    }
    const ensureOwnership = (key, init) => {
      let entry = ownershipMap.get(key)
      if (!entry) {
        entry = { ...init, files: [], matches: [] }
        ownershipMap.set(key, entry)
      }
      return entry
    }
    const addMatch = (entry, match) => {
      if (!entry.matches.some(item => item.taskKey === match.taskKey && item.touch === match.touch && item.file === match.file)) entry.matches.push(match)
      if (match.file && !entry.files.includes(match.file)) entry.files.push(match.file)
    }

    // 1) Existing work from historical done tasks.
    for (const item of planItems) {
      for (const touch of item.touches) {
        const touchKey = keyOf(touch)
        if (!touchKey) continue
        for (const historyEntry of history) {
          for (const file of historyEntry.files) {
            if (keyOf(file) !== touchKey) continue
            const boxId = historyEntry.task.boxId || ''
            const entry = ensureExisting(`${boxId}|${historyEntry.task.id}`, {
              kind: 'history',
              taskId: historyEntry.task.id,
              title: historyEntry.task.title || '',
              summary: historyEntry.summary,
              decisions: historyEntry.decisions,
              boxId,
              boxName: historyEntry.box?.name || boxId,
              source: '历史已合入任务',
              ledgerRef: `history:${historyEntry.task.id}`,
            })
            if (!entry.summary && historyEntry.summary) entry.summary = historyEntry.summary
            if (!entry.decisions?.length && historyEntry.decisions.length) entry.decisions = historyEntry.decisions
            addMatch(entry, { taskKey: item.ref.key, taskLabel: item.ref.label, touch, file })
          }
        }
      }
    }

    // 2) Ledger matches from every box (including the task's own box for ownership/existing-work context).
    for (const box of project.boxes || []) {
      if (!box || !box.ledger || typeof box.ledger !== 'object') continue
      const boxName = box.name || box.id || ''
      for (const entry of (Array.isArray(box.ledger.fileOwnership) ? box.ledger.fileOwnership : [])) {
        if (!entry || typeof entry !== 'object') continue
        for (const item of planItems) {
          for (const touch of item.touches) {
            const touchKey = keyOf(touch)
            if (!touchKey) continue
            for (const rawToken of [entry.path, entry.module]) {
              const token = normalizeLedgerPath(typeof rawToken === 'string' ? rawToken : '')
              if (!token || keyOf(token) !== touchKey) continue
              const ownership = ensureOwnership(`${box.id}|own|${entry.taskId || ''}|${entry.path || ''}|${entry.module || ''}`, {
                boxId: box.id,
                boxName,
                taskId: entry.taskId || '',
                path: entry.path || '',
                module: entry.module || '',
                note: entry.note || '',
                source: entry.source || '',
                updatedAt: entry.updatedAt || '',
                ledgerRef: `ledger:${box.id}:fileOwnership:${entry.path || entry.module}`,
              })
              addMatch(ownership, { taskKey: item.ref.key, taskLabel: item.ref.label, touch, file: token })
            }
          }
        }
      }
      for (const entry of (Array.isArray(box.ledger.completedTasks) ? box.ledger.completedTasks : [])) {
        if (!entry || typeof entry !== 'object') continue
        const taskId = entry.taskId || ''
        for (const item of planItems) {
          for (const touch of item.touches) {
            const touchKey = keyOf(touch)
            if (!touchKey) continue
            for (const rawFile of (Array.isArray(entry.changedFiles) ? entry.changedFiles : [])) {
              const file = normalizeLedgerPath(typeof rawFile === 'string' ? rawFile : '')
              if (!file || keyOf(file) !== touchKey) continue
              const task = taskId ? (project.tasks || []).find(itemTask => itemTask && itemTask.id === taskId && itemTask.boxId === box.id) : null
              const key = `${box.id}|${taskId || `ledger:${entry.title || file}`}`
              let existing = existingMap.get(key)
              if (!existing) {
                existing = ensureExisting(key, {
                  kind: 'ledger',
                  taskId,
                  title: entry.title || task?.title || '',
                  summary: entry.summary || task?.lastReport?.summary || '',
                  decisions: listOf(entry.decisions),
                  boxId: box.id,
                  boxName,
                  source: '其他协作框账本已完成任务',
                  ledgerRef: `ledger:${box.id}:completedTasks:${taskId}`,
                })
              }
              if (!existing.title && (entry.title || task?.title)) existing.title = entry.title || task?.title || ''
              if (!existing.summary && (entry.summary || task?.lastReport?.summary)) existing.summary = entry.summary || task?.lastReport?.summary || ''
              if (!existing.decisions?.length && listOf(entry.decisions).length) existing.decisions = listOf(entry.decisions)
              addMatch(existing, { taskKey: item.ref.key, taskLabel: item.ref.label, touch, file })
            }
          }
        }
      }
    }

    const ledgerMatches = [...existingMap.values()]
    const fileOwnership = [...ownershipMap.values()]

    // 3) Unified overlap hints (internal + history/ledger external), traceable references.
    const ledgerRefForExternal = entry => entry.kind === 'history'
      ? `history:${entry.reference?.taskId || ''}:${entry.reference?.file || ''}`
      : `ledger:${entry.reference?.boxId || ''}:${entry.reference?.refType || ''}:${entry.reference?.path || entry.reference?.module || ''}:${entry.reference?.taskId || ''}`
    const overlaps = []
    for (const group of overlap.internal) {
      const planRefs = group.tasks.filter(ref => ref.kind === 'plan')
      overlaps.push({
        kind: 'task-task',
        touch: group.touch,
        files: [group.touch],
        taskKeys: planRefs.map(ref => ref.key),
        taskLabels: planRefs.map(ref => ref.label),
        tasks: clone(group.tasks),
        message: group.message,
        requiresAck: true,
      })
    }
    for (const entry of overlap.external) {
      overlaps.push({
        kind: entry.kind === 'history' ? 'task-history' : 'task-ledger',
        touch: entry.touch,
        files: [entry.touch],
        taskKeys: [entry.task?.key].filter(Boolean),
        taskLabels: [entry.task?.label].filter(Boolean),
        otherTaskId: entry.reference?.taskId || '',
        boxId: entry.reference?.boxId || '',
        boxName: entry.reference?.boxName || '',
        ledgerRef: ledgerRefForExternal(entry),
        reference: clone(entry.reference),
        message: entry.message,
        requiresAck: true,
      })
    }

    // 4) Dedupe explanations explicitly tied to history / ledger matches (overlap warnings remain actionable via OverlapNotice).
    const dedupeNotes = []
    const dedupeSeen = new Set()
    const addDedupe = (key, note) => {
      if (!key || dedupeSeen.has(key)) return
      dedupeSeen.add(key)
      dedupeNotes.push(note)
    }
    const coveredExternal = new Set()
    for (const entry of overlap.external) {
      const ref = entry.reference || {}
      if (entry.kind === 'history') coveredExternal.add(`${ref.boxId || ''}|${ref.taskId || ''}|${keyOf(ref.file)}`)
      else if (ref.refType === 'fileOwnership') coveredExternal.add(`${ref.boxId || ''}|${ref.taskId || ''}|own|${keyOf(ref.path || ref.module)}`)
      else coveredExternal.add(`${ref.boxId || ''}|${ref.taskId || ''}|done|${keyOf(ref.path)}`)
      const ledgerRef = ledgerRefForExternal(entry)
      addDedupe(`external|${entry.task?.key || ''}|${keyOf(entry.touch)}|${entry.kind}|${ref.boxId || ''}|${ref.taskId || ''}|${ref.file || ref.path || ref.module || ''}`, {
        kind: entry.kind === 'history' ? 'history-overlap' : 'ledger-overlap',
        taskKey: entry.task?.key || '',
        taskLabel: entry.task?.label || '',
        files: [entry.touch],
        otherTaskId: ref.taskId || '',
        boxId: ref.boxId || '',
        boxName: ref.boxName || '',
        ledgerRef,
        message: entry.message,
        requiresAck: true,
      })
    }
    // Same-box ledger matches are not external warnings (T-29 excludes same box), but still explain real matches.
    for (const box of project.boxes || []) {
      if (!box || !box.ledger || typeof box.ledger !== 'object') continue
      for (const item of planItems) {
        if ((item.boxId || '') !== (box.id || '')) continue
        for (const entry of (Array.isArray(box.ledger.fileOwnership) ? box.ledger.fileOwnership : [])) {
          if (!entry || typeof entry !== 'object') continue
          for (const touch of item.touches) {
            const touchKey = keyOf(touch)
            if (!touchKey) continue
            for (const rawToken of [entry.path, entry.module]) {
              const token = normalizeLedgerPath(typeof rawToken === 'string' ? rawToken : '')
              if (!token || keyOf(token) !== touchKey) continue
              const coveredKey = `${box.id || ''}|${entry.taskId || ''}|own|${keyOf(entry.path || entry.module)}`
              if (coveredExternal.has(coveredKey)) continue
              const target = entry.path || entry.module
              const taskText = entry.taskId ? `（任务 ${entry.taskId}）` : ''
              addDedupe(`same|${item.ref.key}|${box.id}|${entry.taskId || ''}|${keyOf(target)}`, {
                kind: 'same-box-ledger',
                taskKey: item.ref.key,
                taskLabel: item.ref.label,
                files: [touch],
                otherTaskId: entry.taskId || '',
                boxId: box.id || '',
                boxName: box.name || box.id || '',
                ledgerRef: `ledger:${box.id}:fileOwnership:${target}`,
                message: `${item.ref.label}「${item.ref.title || '未命名任务'}」影响 ${touch}，与同框协作框 ${box.id}「${box.name || ''}」账本中登记的${entry.path ? `文件 ${entry.path}` : `模块 ${entry.module}`}${taskText} 相同；请先查看账本确认是否重复`,
                requiresAck: false,
              })
            }
          }
        }
        for (const entry of (Array.isArray(box.ledger.completedTasks) ? box.ledger.completedTasks : [])) {
          if (!entry || typeof entry !== 'object') continue
          for (const touch of item.touches) {
            const touchKey = keyOf(touch)
            if (!touchKey) continue
            for (const rawFile of (Array.isArray(entry.changedFiles) ? entry.changedFiles : [])) {
              const file = normalizeLedgerPath(typeof rawFile === 'string' ? rawFile : '')
              if (!file || keyOf(file) !== touchKey) continue
              const coveredKey = `${box.id || ''}|${entry.taskId || ''}|done|${keyOf(file)}`
              if (coveredExternal.has(coveredKey)) continue
              addDedupe(`same-done|${item.ref.key}|${box.id}|${entry.taskId || ''}|${keyOf(file)}`, {
                kind: 'same-box-completed',
                taskKey: item.ref.key,
                taskLabel: item.ref.label,
                files: [touch],
                otherTaskId: entry.taskId || '',
                boxId: box.id || '',
                boxName: box.name || box.id || '',
                ledgerRef: `ledger:${box.id}:completedTasks:${entry.taskId || ''}`,
                message: `${item.ref.label}「${item.ref.title || '未命名任务'}」影响 ${touch}，与同框协作框 ${box.id}「${box.name || ''}」账本中已完成任务 ${entry.taskId || '（未编号）'}${entry.title ? `「${entry.title}」` : ''}的改动文件 ${file} 相同；请先查看账本确认是否重复`,
                requiresAck: false,
              })
            }
          }
        }
      }
    }

    if (!ledgerMatches.length && !fileOwnership.length && !dedupeNotes.length && !overlaps.length) return null
    return { ledgerMatches, fileOwnership, dedupeNotes, overlaps }
  }

  _validatePlanForConfirm(project, plan) {
    if (!plan.tasks.length) throw new Error('拆解清单为空，至少需要 1 条任务')
    const keys = new Set(plan.tasks.map(t => t.key))
    if (keys.size !== plan.tasks.length) throw new Error('拆解清单中存在重复的任务序号')
    const problems = []
    plan.tasks.forEach((task, index) => {
      if (!task.title) problems.push(`第 ${index + 1} 条任务缺少标题`)
      if (!Array.isArray(task.acceptanceCriteria) || task.acceptanceCriteria.filter(Boolean).length === 0) {
        problems.push(`任务「${task.title || index + 1}」缺少验收标准（至少 1 条可验证标准）`)
      }
      const box = this._box(project, task.boxId)
      if (!box || box.unboundAt) {
        problems.push(`任务「${task.title}」的协作框 ${task.boxId || '（空）'} 不存在或已解绑`)
      } else if (!box.stewardControllable) {
        problems.push(`任务「${task.title}」的目标协作框「${box.name}」未授权管家操控，请先在协作框设置中勾选「允许管家操控」或改派其他已授权协作框`)
      } else if (!box.responsibilities?.trim() || !box.scopePaths?.length) {
        problems.push(`协作框「${box.name}」分工不完整，请先填写职责说明与负责范围`)
      }
      for (const dep of task.dependsOn || []) {
        if (!keys.has(dep)) problems.push(`任务「${task.title}」依赖了不存在的任务序号 ${dep}`)
        if (dep === task.key) problems.push(`任务「${task.title}」不能依赖自身`)
      }
    })
    if (problems.length) throw new Error(problems.join('；'))
    const pseudo = plan.tasks.map(t => ({ id: t.key, dependencies: t.dependsOn || [] }))
    const cycle = validateDependencies(pseudo)
    if (cycle) throw new Error(cycle)
  }

  async proposePlan({ sessionId, requirementId, summary = '', tasks = [] }) {
    return this._enqueue(async () => {
      const project = this._projectBySteward(sessionId)
      if (!project) throw new Error('只有本工程的管家会话可以提交拆解方案')
      const requirement = project.requirements.find(r => r.id === requirementId)
      if (!requirement) throw new Error(`需求编号不存在：${requirementId}`)
      if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('拆解清单至少需要 1 条任务')
      const normalized = []
      const problems = []
      const keyByIndex = new Map()
      tasks.forEach((raw, index) => {
        const key = `pt-${index + 1}`
        keyByIndex.set(index + 1, key)
        try {
          const task = this._normalizePlanTaskInput(raw, project, index)
          const box = this._box(project, task.boxId)
          if (!box || box.unboundAt) {
            problems.push(`第 ${index + 1} 条任务「${task.title}」的协作框 ${task.boxId || '（空）'} 不存在或已解绑；可选协作框：${this._dispatchableBoxesText(project)}`)
          } else if (!box.stewardControllable) {
            problems.push(`第 ${index + 1} 条任务「${task.title}」选择了未授权管家操控的协作框「${box.name}」；只能选择已授权协作框：${this._dispatchableBoxesText(project)}。没有合适协作框时请用 collab_ask_user 澄清或 collab_request_authorization 请求授权`)
          } else if (!box.responsibilities?.trim() || !box.scopePaths?.length) {
            problems.push(`协作框「${box.name}」分工不完整，不能用于派发；请用 collab_ask_user 提示用户补全分工`)
          }
          if (task.acceptanceCriteria.length === 0) problems.push(`第 ${index + 1} 条任务「${task.title}」缺少验收标准（至少 1 条）`)
          normalized.push({ key, ...task, dependsOn: [] })
        } catch (error) {
          problems.push(`第 ${index + 1} 条任务：${errText(error)}`)
          normalized.push({ key, title: '', description: '', acceptanceCriteria: [], boxId: '', priority: 'P1', tags: [], deadline: null, milestone: null, touches: [], dependsOn: [] })
        }
      })
      // Resolve dependencies: the tool accepts 1-based task positions.
      tasks.forEach((raw, index) => {
        const deps = Array.isArray(raw.dependencies) ? raw.dependencies : []
        const resolved = []
        for (const dep of deps) {
          const n = Number(dep)
          const key = Number.isInteger(n) ? keyByIndex.get(n) : undefined
          if (!key) problems.push(`第 ${index + 1} 条任务的依赖 ${JSON.stringify(dep)} 不是本清单中有效的前置任务序号（从 1 开始）`)
          else if (key === `pt-${index + 1}`) problems.push(`第 ${index + 1} 条任务不能依赖自身`)
          else resolved.push(key)
        }
        normalized[index].dependsOn = [...new Set(resolved)]
      })
      if (normalized.length > 0) {
        const cycle = validateDependencies(normalized.map(t => ({ id: t.key, dependencies: t.dependsOn })))
        if (cycle) problems.push(cycle)
      }
      if (problems.length) throw new Error(`拆解方案未通过校验：${problems.join('；')}`)
      // Replace any pending plan for the same requirement.
      for (const old of project.plans) {
        if (old.requirementId === requirement.id && old.status === 'pending') {
          old.status = 'superseded'
          old.updatedAt = this._iso()
        }
      }
      const at = this.now()
      const plan = {
        id: this._nextId(project, 'plan', 'PL'),
        requirementId: requirement.id,
        summary: typeof summary === 'string' ? summary.trim() : '',
        status: 'pending',
        tasks: normalized,
        createdAt: iso(at),
        updatedAt: iso(at),
        confirmedAt: null,
      }
      project.plans.push(plan)
      requirement.planId = plan.id
      requirement.status = 'proposed'
      requirement.updatedAt = iso(at)
      this._projectEvent(project, { type: 'plan_proposed', actor: 'steward', requirementId: requirement.id, message: `管家提交拆解方案 ${plan.id}：${normalized.length} 条任务`, payload: { planId: plan.id, taskCount: normalized.length } })
      await this.persist()
      await this._autonomyTick(project)
      return {
        planId: plan.id,
        taskCount: normalized.length,
        summary: plan.summary,
        note: plan.status === 'confirmed'
          ? '拆解方案已提交并在全面自主模式下自动确认，任务已创建并按规则自动推进。'
          : '拆解方案已呈现在任务板管家对话框，等待用户确认；确认前不会创建任务或派发。',
      }
    })
  }

  _dispatchableBoxesText(project) {
    const list = project.boxes.filter(b => !b.unboundAt && b.stewardControllable && b.responsibilities?.trim() && b.scopePaths?.length)
    return list.length ? list.map(b => `${b.id}「${b.name}」`).join('、') : '（当前没有已授权且分工完整的协作框）'
  }

  _applyPlanEdit(project, plan, { summary, tasks } = {}) {
    if (typeof summary === 'string') plan.summary = summary
    if (Array.isArray(tasks)) {
      const maxKey = plan.tasks.reduce((m, t) => Math.max(m, Number(String(t.key).replace(/^pt-/, '')) || 0), 0)
      let nextKey = maxKey + 1
      const normalized = []
      for (let i = 0; i < tasks.length; i += 1) {
        const raw = tasks[i] || {}
        const input = this._normalizePlanTaskInput(raw, project, i)
        const key = cleanString(raw.key) || `pt-${nextKey++}`
        normalized.push({ key, ...input, dependsOn: cleanStringArray(raw.dependsOn), _rawDeps: raw.dependsOn })
      }
      const keys = new Set(normalized.map(t => t.key))
      if (keys.size !== normalized.length) throw new Error('拆解清单中存在重复的任务序号')
      for (const task of normalized) {
        const deps = Array.isArray(task._rawDeps) ? task._rawDeps.map(String) : task.dependsOn
        task.dependsOn = [...new Set(deps.filter(dep => keys.has(dep) && dep !== task.key))]
        delete task._rawDeps
      }
      const cycle = validateDependencies(normalized.map(t => ({ id: t.key, dependencies: t.dependsOn })))
      if (cycle) throw new Error(cycle)
      plan.tasks = normalized
    }
    plan.updatedAt = this._iso()
  }

  async updatePlan({ projectId, planId, summary, tasks }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const plan = project.plans.find(p => p.id === planId)
      if (!plan) throw new Error('拆解方案不存在')
      if (plan.status !== 'pending') throw new Error('该拆解方案已不在待确认状态')
      this._applyPlanEdit(project, plan, { summary, tasks })
      if (plan.autonomyUnresolvedAt) delete plan.autonomyUnresolvedAt
      this._projectEvent(project, { type: 'plan_updated', actor: 'user', requirementId: plan.requirementId, message: `编辑拆解方案 ${plan.id}`, payload: { planId: plan.id } })
      await this.persist()
      await this._autonomyTick(project)
      return { planId: plan.id, taskCount: plan.tasks.length }
    })
  }

  async discardPlan({ projectId, planId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const plan = project.plans.find(p => p.id === planId)
      if (!plan) throw new Error('拆解方案不存在')
      if (plan.status !== 'pending') throw new Error('该拆解方案已不在待确认状态')
      plan.status = 'discarded'
      plan.updatedAt = this._iso()
      this._projectEvent(project, { type: 'plan_discarded', actor: 'user', requirementId: plan.requirementId, message: `用户放弃拆解方案 ${plan.id}`, payload: { planId: plan.id } })
      await this.persist()
      return { planId: plan.id }
    })
  }

  /**
   * T-29: read-only overlap check for a pending plan (and optional unsaved tasks
   * from the plan editor). Never mutates the plan/state.
   */
  async checkPlanOverlap({ projectId, planId, tasks } = {}) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const plan = project.plans.find(p => p.id === planId)
      if (!plan) throw new Error('拆解方案不存在')
      let target = plan
      if (Array.isArray(tasks)) {
        const normalized = []
        for (let i = 0; i < tasks.length; i += 1) {
          const raw = tasks[i] || {}
          const input = this._normalizePlanTaskInput(raw, project, i)
          const key = cleanString(raw.key) || `pt-${i + 1}`
          normalized.push({ key, ...input, dependsOn: cleanStringArray(raw.dependsOn) })
        }
        target = { ...plan, tasks: normalized }
      }
      const review = this._computePlanOverlap(project, target)
      const alignment = this._computePlanAlignment(project, target, review)
      const overlapSummary = buildPlanOverlapSummary(review)
      return { planId: plan.id, ...review, ...(overlapSummary ? { overlapSummary } : {}), ...(alignment ? { alignment } : {}) }
    })
  }

  /** T-29: read-only overlap check for one task before gate-2 confirmation (task mode). */
  async checkTaskOverlap({ projectId, taskId, touches } = {}) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      const target = Array.isArray(touches) ? { ...task, touches: normalizeTouches(touches) } : task
      const review = this._computeTaskOverlap(project, target)
      return { taskId: task.id, ...review }
    })
  }

  async confirmPlan({ projectId, planId, tasks, allowOverlap = false, allowDuplicate = false }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const plan = project.plans.find(p => p.id === planId)
      if (!plan) throw new Error('拆解方案不存在')
      if (plan.status !== 'pending') throw new Error('该拆解方案已不在待确认状态')
      return this._confirmPlanInPlace(project, plan, { tasks, allowOverlap, allowDuplicate })
    })
  }

  /**
   * T-50: in-queue implementation shared by manual confirmPlan and autonomous
   * auto-confirm. When `autonomy` is set, overlap/duplicate prompts are
   * auto-allowed with the same overlapReview/acknowledgement trail plus
   * auto/autonomy audit metadata; the caller must already be inside _enqueue.
   */
  async _confirmPlanInPlace(project, plan, { tasks, allowOverlap = false, allowDuplicate = false, autonomy = null } = {}) {
      const auto = Boolean(autonomy)
      if (plan.status !== 'pending') throw new Error('该拆解方案已不在待确认状态')
      // T-29: validate/edit against a dry-run copy first so a rejected confirm
      // (overlap gate or plan validation) never mutates the stored plan.
      let draft = plan
      if (Array.isArray(tasks)) {
        draft = clone(plan)
        this._applyPlanEdit(project, draft, { tasks })
      }
      this._validatePlanForConfirm(project, draft)
      const review = this._computePlanOverlap(project, draft)
      const decision = this._enforceOverlapReview(review, {
        allowOverlap: auto ? true : allowOverlap,
        allowDuplicate: auto ? true : allowDuplicate,
      })
      if (draft !== plan) this._applyPlanEdit(project, plan, { tasks })
      const current = plan
      const at = this.now()
      const autonomyMilestones = auto ? (autonomy.milestones || []) : []
      const autonomyInfo = auto
        ? this._autonomyInfo(project, autonomyMilestones, { basis: `${autonomy.basis || 'autonomy'}; plan=${current.id} 自动确认`, planId: current.id })
        : null
      const actor = auto ? 'system' : 'user'
      current.overlapReview = {
        stage: 'confirmPlan',
        checkedAt: decision.checkedAt,
        allowOverlap: decision.allowOverlap,
        allowDuplicate: decision.allowDuplicate,
        internal: clone(decision.internal),
        external: clone(decision.external),
      }
      const mode = project.config.gates.startConfirmMode
      const keyToTaskId = new Map()
      const createdTasks = []
      for (const pt of current.tasks) {
        const relatedInternal = decision.internal.filter(group => group.tasks.some(ref => ref.kind === 'plan' && ref.key === pt.key))
        const relatedExternal = decision.external.filter(entry => entry.task && entry.task.kind === 'plan' && entry.task.key === pt.key)
        const task = {
          id: this._nextId(project, 'task', 'T'),
          projectId: project.id,
          requirementId: current.requirementId,
          title: pt.title,
          description: pt.description,
          acceptanceCriteria: pt.acceptanceCriteria,
          boxId: pt.boxId,
          status: 'todo',
          priority: pt.priority,
          tags: pt.tags,
          touches: normalizeTouches(pt.touches),
          overlapReview: {
            stage: 'plan',
            checkedAt: decision.checkedAt,
            allowOverlap: decision.allowOverlap,
            allowDuplicate: decision.allowDuplicate,
            internal: clone(relatedInternal),
            external: clone(relatedExternal),
          },
          dependencies: [],
          deadline: pt.deadline,
          milestoneId: null,
          reworkRound: 0,
          retryCount: 0,
          reworkFeedback: '',
          feedbackPending: false,
          feedbackAuto: false,
          autonomyNeedsInputAutoAnswers: 0,
          offPeakPausedAt: null,
          offPeakResumeAt: null,
          offPeakResumeCount: 0,
          lastFailureSummary: '',
          worktreePath: '',
          branch: '',
          prUrl: '',
          prStatus: '',
          createdAt: iso(at),
          updatedAt: iso(at),
          completedAt: null,
          autoAccepted: false,
          autoAcceptedAt: null,
          gate2Approved: mode !== 'task',
          startedAt: null,
          lastActivityAt: iso(at),
          holdReason: '',
          blockReason: '',
          dispatchError: '',
          dispatchCount: 0,
          currentAttempt: 0,
          lastDispatchAt: null,
          lastDispatchedReworkRound: 0,
          expertName: '',
          origin: 'plan',
          artifacts: [],
          events: [],
          lastReport: null,
          milestoneName: pt.milestone || null,
          _planKey: pt.key,
        }
        keyToTaskId.set(pt.key, task.id)
        createdTasks.push(task)
        project.tasks.push(task)
      }
      // Resolve dependencies after every task id exists (forward references allowed).
      for (const task of createdTasks) {
        const pt = current.tasks.find(x => x.key === task._planKey)
        task.dependencies = [...new Set((pt?.dependsOn || []).map(k => keyToTaskId.get(k)).filter(Boolean))]
      }
      // Milestones named in the plan are created on demand.
      for (const task of createdTasks) {
        const pt = current.tasks.find(x => x.key === task._planKey)
        if (!pt?.milestone) continue
        let milestone = project.milestones.find(m => m.name === pt.milestone)
        if (!milestone) {
      milestone = { id: this._nextId(project, 'milestone', 'M'), projectId: project.id, name: pt.milestone, description: '', dueDate: null, startAt: null, autonomyStoppedAt: null, offPeak: false }
          project.milestones.push(milestone)
        }
        task.milestoneId = milestone.id
        delete task._planKey
      }
      for (const task of createdTasks) {
        delete task._planKey
        this._taskEvent(project, task, {
          type: 'task_created', actor, from: null, to: 'todo',
          message: auto ? `自主模式自动确认拆解方案 ${current.id}，创建任务` : `用户确认拆解方案 ${current.id}，创建任务`,
          payload: { planId: current.id, touches: task.touches, ...(auto ? { auto: true, autonomy: autonomyInfo } : {}) },
        })
      }
      current.status = 'confirmed'
      current.confirmedAt = iso(at)
      current.updatedAt = iso(at)
      delete current.autonomyUnresolvedAt
      const requirement = project.requirements.find(r => r.id === current.requirementId)
      if (requirement) { requirement.status = 'confirmed'; requirement.updatedAt = iso(at) }
      this._projectEvent(project, {
        type: 'plan_confirmed', actor, requirementId: current.requirementId,
        message: auto
          ? `自主模式自动确认拆解方案 ${current.id}，创建 ${current.tasks.length} 条任务（允许重叠=${decision.allowOverlap}，已核实重复继续=${decision.allowDuplicate}）`
          : `用户确认拆解方案 ${current.id}，创建 ${current.tasks.length} 条任务`,
        payload: { planId: current.id, startConfirmMode: mode, overlapInternal: decision.internal.length, overlapExternal: decision.external.length, allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, ...(auto ? { auto: true, autonomy: autonomyInfo } : {}) },
      })
      if (decision.internal.length || decision.external.length) {
        this._projectEvent(project, {
          type: 'overlap_acknowledged', actor, requirementId: current.requirementId,
          message: auto
            ? `方案 ${current.id} 自主模式自动确认时自动放行重叠：内部影响范围 ${decision.internal.length} 项、历史/账本可能重复 ${decision.external.length} 项（允许重叠=${decision.allowOverlap}，已核实重复继续=${decision.allowDuplicate}）`
            : `确认拆解方案 ${current.id} 时知悉重叠：内部影响范围 ${decision.internal.length} 项、历史/账本可能重复 ${decision.external.length} 项（允许重叠=${decision.allowOverlap}，已核实重复继续=${decision.allowDuplicate}）`,
          payload: { planId: current.id, allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, internal: decision.internal, external: decision.external, ...(auto ? { auto: true, autonomy: autonomyInfo } : {}) },
        })
      }
      if (auto) {
        this._recordAutonomyAudit(project, {
          action: 'plan_confirmed', planId: current.id, milestones: autonomyMilestones,
          basis: `${autonomy.basis || 'autonomy'}; plan=${current.id} 自动确认`,
          detail: { requirementId: current.requirementId, taskIds: [...keyToTaskId.values()], allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, overlapInternal: decision.internal.length, overlapExternal: decision.external.length },
        })
        if (decision.internal.length || decision.external.length) {
          this._recordAutonomyAudit(project, {
            action: 'overlap_acknowledged', planId: current.id, milestones: autonomyMilestones,
            basis: `${autonomy.basis || 'autonomy'}; plan=${current.id} 自动放行重叠提示`,
            detail: { stage: 'confirmPlan', allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, overlapInternal: decision.internal.length, overlapExternal: decision.external.length },
          })
        }
      }
      await this._runScheduler(project)
      await this.persist()
      return { planId: current.id, taskIds: [...keyToTaskId.values()] }
  }

  async submitRequirement({ projectId, text, attachments }) {
    const clean = cleanString(text)
    const parsed = parseAttachments(attachments)
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      if (!project.stewardSessionId) throw new Error('工程尚未绑定管家会话')
      // If a steward question is open, treat the message as its answer.
      const openQuestion = project.questions.find(q => q.kind === 'steward' && q.status === 'open')
      if (openQuestion) {
        return this._answerQuestion(project, openQuestion, clean, parsed)
      }
      if (!clean && !parsed.display.length) throw new Error('需求内容不能为空')
      const requirement = {
        id: this._nextId(project, 'requirement', 'R'),
        title: clean ? (clean.length > 60 ? `${clean.slice(0, 60)}…` : clean) : `附件消息（${parsed.display.length} 个附件）`,
        text: clean,
        status: 'open',
        planId: null,
        prUrl: '',
        prStatus: '',
        createdAt: this._iso(),
        updatedAt: this._iso(),
      }
      project.requirements.push(requirement)
      this._userMessage(project, clean, 'requirement', parsed.display)
      this._projectEvent(project, { type: 'requirement_received', actor: 'user', requirementId: requirement.id, message: `用户提交需求 ${requirement.id}：${requirement.title}`, payload: { requirementId: requirement.id, attachmentCount: parsed.display.length } })
      const pendingPlan = [...project.plans].reverse().find(p => p.status === 'pending') || null
      const openQuestions = project.questions.filter(q => q.status === 'open')
      const attachmentContext = await this._attachmentPromptContext(project, parsed.display)
      await this._promptSteward(project, buildRequirementPrompt({ project, requirement, pendingPlan, openQuestions, attachments: parsed.display, attachmentContext }), { requirementId: requirement.id, attachments: parsed.receipts })
      await this.persist()
      return { requirementId: requirement.id }
    })
  }

  async _answerQuestion(project, question, answer, parsed = null) {
    const clean = cleanString(answer)
    const attachmentInfo = parsed && Array.isArray(parsed.display) ? parsed : { display: [], receipts: [] }
    if (!clean && !attachmentInfo.display.length) throw new Error('回复内容不能为空')
    question.status = 'answered'
    question.answer = clean
    question.answeredAt = this._iso()
    this._userMessage(project, clean, 'answer', attachmentInfo.display)
    this._projectEvent(project, { type: 'question_answered', actor: 'user', requirementId: question.requirementId, message: `用户回答问题 ${question.id}`, payload: { questionId: question.id, answer: clean, attachmentCount: attachmentInfo.display.length } })
    const attachmentContext = await this._attachmentPromptContext(project, attachmentInfo.display)
    await this._promptSteward(project, buildAnswerPrompt({ question, answer: clean, attachments: attachmentInfo.display, attachmentContext }), { requirementId: question.requirementId, attachments: attachmentInfo.receipts })
    await this.persist()
    return { questionId: question.id, answered: true }
  }

  async answerQuestion({ projectId, questionId, answer }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const question = project.questions.find(q => q.id === questionId)
      if (!question) throw new Error('问题不存在')
      if (question.status !== 'open') throw new Error('该问题已处理')
      if (question.kind === 'box') {
        // Box question: deliver the answer by re-dispatching the blocked task.
        return this._resolveBoxQuestion(project, question, cleanString(answer))
      }
      return this._answerQuestion(project, question, answer)
    })
  }

  /**
   * Optional host port: inline small text attachments into the steward prompt.
   * Engine stays parsing-free; host reads bytes/parses and returns a string.
   * Failures are swallowed so attachment problems never block message delivery.
   */
  async _attachmentPromptContext(project, attachments) {
    if (!Array.isArray(attachments) || !attachments.length || typeof this.deps.attachmentPromptContext !== 'function') return ''
    try {
      const value = await this.deps.attachmentPromptContext({ projectId: project.id, attachments })
      return typeof value === 'string' ? value : ''
    } catch {
      return ''
    }
  }

  async _promptSteward(project, prompt, { requirementId = null, attachments = [] } = {}) {
    if (!this.deps.dispatch) return { ok: false, error: '宿主未提供会话投递能力' }
    try {
      const res = await this.deps.dispatch({ projectId: project.id, sessionId: project.stewardSessionId, prompt, role: 'steward', requirementId, attachments: Array.isArray(attachments) ? attachments : [] })
      project.lastStewardError = ''
      project.lastStewardPromptAt = this._iso()
      return { ok: true, expertName: res?.expertName || '' }
    } catch (error) {
      project.lastStewardError = errText(error)
      this._projectEvent(project, { type: 'steward_prompt_failed', actor: 'system', requirementId, message: `管家会话投递失败：${errText(error)}` })
      this._raiseAlert(project, { key: `steward_prompt_failed`, level: 'error', kind: 'steward_unavailable', requirementId, message: `管家会话不可用：${errText(error)}。请在工程设置中重新绑定或重建管家会话。` })
      return { ok: false, error: errText(error) }
    }
  }

  async askStewardProgress({ projectId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      this._userMessage(project, '询问工程进度', 'progress')
      const res = await this._promptSteward(project, buildProgressPrompt())
      await this.persist()
      return { ok: res.ok, error: res.error || '' }
    })
  }

  // ------------------------------------------------------------- attachments (T-22)

  /**
   * Read-only list of attachments referenced by this steward session's stored
   * user messages (deduplicated by attachmentId, newest message wins).
   */
  stewardAttachmentList({ sessionId }) {
    const project = this._projectBySteward(sessionId)
    if (!project) return []
    const seen = new Map()
    for (let mi = project.userMessages.length - 1; mi >= 0; mi -= 1) {
      const message = project.userMessages[mi]
      for (const att of message.attachments || []) {
        if (!att || typeof att !== 'object' || (att.kind !== 'file' && att.kind !== 'image')) continue
        const id = attachmentIdOf(att)
        if (!id || seen.has(id)) continue
        seen.set(id, {
          attachmentId: id,
          name: att.name,
          kind: att.kind,
          bytes: att.bytes,
          mediaType: att.mediaType || '',
          messageId: message.id,
          messageKind: message.kind,
          readable: attachmentReadableHint(att),
        })
      }
    }
    return [...seen.values()]
  }

  /**
   * Resolve an attachment reference for the steward's read tool.
   *
   * Permission scope is strictly "attachments recorded on this project's
   * steward-conversation user messages". No filesystem paths are accepted;
   * cross-project, box-session and unknown ids all get the same denial so the
   * tool never reveals what exists elsewhere.
   */
  findStewardAttachment({ sessionId, attachmentId = '', name = '', messageId = '' } = {}) {
    const project = this._projectBySteward(sessionId)
    const denied = {
      ok: false,
      code: 'ATTACHMENT_NOT_FOUND_OR_FORBIDDEN',
      message: '未找到当前会话中可读取的该附件，或无权读取；只能读取本管家会话随消息发送过的附件。',
    }
    if (!project) return denied
    const idQuery = cleanString(attachmentId).slice(0, 200)
    const nameQuery = cleanString(name).slice(0, 500)
    const messageQuery = cleanString(messageId).slice(0, 100)
    if (!idQuery && !nameQuery) return { ok: false, code: 'BAD_REQUEST', message: '请提供 attachmentId 或当前会话附件名称 name。' }
    const matches = []
    for (let mi = project.userMessages.length - 1; mi >= 0; mi -= 1) {
      const message = project.userMessages[mi]
      if (messageQuery && message.id !== messageQuery) continue
      for (const att of message.attachments || []) {
        if (!att || typeof att !== 'object' || (att.kind !== 'file' && att.kind !== 'image')) continue
        if (idQuery) {
          if (attachmentIdOf(att) !== idQuery) continue
        } else {
          const attName = String(att.name || '')
          if (attName !== nameQuery && attName.toLowerCase() !== nameQuery.toLowerCase()) continue
        }
        matches.push({ message, att })
      }
    }
    if (!matches.length) return denied
    let chosen
    if (idQuery) {
      chosen = matches[0]
      if (!attachmentIdOf(chosen.att)) {
        return { ok: false, code: 'REF_MISSING', message: '该历史附件缺少可读取引用，请重新发送该附件后再读取。' }
      }
    } else {
      const withRefs = matches.filter(entry => attachmentIdOf(entry.att))
      if (!withRefs.length) return { ok: false, code: 'REF_MISSING', message: '该历史附件缺少可读取引用，请重新发送该附件后再读取。' }
      const ids = [...new Set(withRefs.map(entry => attachmentIdOf(entry.att)))]
      if (ids.length > 1) {
        return {
          ok: false,
          code: 'ATTACHMENT_AMBIGUOUS_NAME',
          message: `当前会话有多个名为「${nameQuery}」的附件；请用 attachmentId 指定：${ids.join('、')}。`,
        }
      }
      chosen = withRefs[0]
    }
    const att = chosen.att
    const id = attachmentIdOf(att)
    return {
      ok: true,
      attachment: {
        attachmentId: id,
        name: att.name,
        kind: att.kind,
        bytes: att.bytes,
        mediaType: att.mediaType || '',
        fileRef: att.fileRef ? clone(att.fileRef) : null,
        imageRef: att.imageRef ? clone(att.imageRef) : null,
        messageId: chosen.message.id,
        messageKind: chosen.message.kind,
      },
    }
  }

  /**
   * Record a user-visible attachment read failure: deduplicated project alert
   * plus a readError mark on the matching stored message attachment(s).
   */
  async recordAttachmentIssue({ sessionId, attachmentId, code = 'ATTACHMENT_READ_FAILED', message = '' } = {}) {
    return this._enqueue(async () => {
      const project = this._projectBySteward(sessionId)
      if (!project) return { ok: false }
      const id = cleanString(attachmentId)
      if (!id) return { ok: false }
      const safeCode = cleanString(code).slice(0, 80) || 'ATTACHMENT_READ_FAILED'
      const safeMessage = cleanString(message).slice(0, 500)
      const at = this._iso()
      let updated = 0
      let attName = '附件'
      for (const message of project.userMessages || []) {
        for (const att of message.attachments || []) {
          if (attachmentIdOf(att) !== id) continue
          att.readError = { code: safeCode, message: safeMessage, at }
          updated += 1
          if (att.name) attName = att.name
        }
      }
      const alert = this._raiseAlert(project, {
        key: `attachment_read_failed:${id}`,
        level: 'warn',
        kind: 'attachment_read_failed',
        message: `附件读取失败：${attName}（${safeCode}）${safeMessage ? `：${safeMessage}` : ''}`,
      })
      this._projectEvent(project, { type: 'attachment_read_failed', actor: 'steward', message: `附件读取失败：${attName}（${safeCode}）`, payload: { attachmentId: id, code: safeCode } })
      await this.persist()
      return { ok: true, updated, alertId: alert.id }
    })
  }

  // ------------------------------------------------------------- T-50 autonomous approvals

  /**
   * Called by the host approval/request waterfall for a box session. Allows
   * once (equivalent to user clicking allow) ONLY while that box is running a
   * task whose milestone has reached startAt and autonomy is not stopped/cleared.
   * Records a persisted audit entry + task event; all other requests return
   * allow:false so the normal approval chain continues.
   */
  async approvalAutonomyDecision({ sessionId, toolName = '', callId = '', reason = '', requestId = '' } = {}) {
    return this._enqueue(async () => {
      const sid = cleanString(sessionId)
      if (!sid) return { allow: false, reason: 'no_session' }
      let project = null
      let box = null
      for (const candidate of this.state.projects) {
        if (!candidate || candidate.archivedAt) continue
        const foundBox = (candidate.boxes || []).find(b => b && b.sessionId === sid && !b.unboundAt)
        if (foundBox) { project = candidate; box = foundBox; break }
      }
      if (!project || !box) return { allow: false, reason: 'not_box' }
      const task = project.tasks.find(t => t.boxId === box.id && t.status === 'running') || null
      if (!task) return { allow: false, reason: 'no_running_task' }
      const now = this.now()
      const auto = this._taskAutonomy(project, task, now)
      if (!auto.active) return { allow: false, reason: auto.status || auto.reason }
      const milestone = project.milestones.find(m => m.id === auto.milestoneId)
      const info = this._autonomyInfo(project, milestone ? [milestone] : [], {
      basis: this._autonomyBasis(auto, `task=${task.id}；审批自动放行（等价用户点允许）`),
        taskId: task.id,
      })
      const approval = { sessionId: sid, boxId: box.id, toolName: cleanString(toolName), callId: cleanString(callId), reason: cleanString(reason), requestId: cleanString(requestId) }
      const audit = this._recordAutonomyAudit(project, {
        action: 'approval_allowed', task, milestones: info.milestones,
        basis: info.basis, approval, detail: { boxId: box.id, toolName: approval.toolName, callId: approval.callId, reason: approval.reason },
      })
      this._taskEvent(project, task, {
        type: 'autonomy_approval_allowed', actor: 'system',
        message: `自主模式自动放行协作框会话审批：${approval.toolName || '工具'}（里程碑「${auto.milestoneName}」已到开始时间）`,
        payload: { auto: true, autonomy: info, approval, auditId: audit.id },
      })
      await this.persist()
      return { allow: true, auditId: audit.id, taskId: task.id, milestoneId: auto.milestoneId, milestoneName: auto.milestoneName }
    })
  }

  // ------------------------------------------------------------- box/steward tools

  async toolBoardOverview({ sessionId, full = false, taskId = '' } = {}) {
    const project = this._projectBySteward(sessionId)
    if (!project) throw new Error('只有本工程的管家会话可以查看任务板')
    const snap = await this.snapshot({ projectId: project.id, includeChat: false })
    const projectView = { name: snap.project.name, workspaceDir: snap.project.workspaceDir, vcsEnabled: snap.project.config.vcs.enabled }
    const boxes = snap.project.boxes.map(b => ({ id: b.id, name: b.name, responsibilities: b.responsibilities, scopePaths: b.scopePaths, authorized: b.stewardControllable, status: b.status, currentTaskId: b.currentTaskId, queue: b.queue, paused: b.paused, unbound: Boolean(b.unboundAt) }))
    const openQuestions = snap.project.questions.filter(q => q.status === 'open').map(q => ({ id: q.id, text: q.text }))
    const alerts = snap.project.alerts.map(a => ({ id: a.id, level: a.level, kind: a.kind, message: a.message, taskId: a.taskId }))
    const requirements = snap.project.requirements.map(r => ({ id: r.id, title: r.title, status: r.status, planId: r.planId, prUrl: r.prUrl }))
    const wantedTaskId = cleanString(taskId)
    if (wantedTaskId) {
      const found = snap.project.tasks.find(t => t.id === wantedTaskId)
      if (!found) throw new Error(`任务不存在：${wantedTaskId}`)
      return { projectId: snap.project.id, task: boardTaskFull(found) }
    }
    const pendingPlansFull = snap.project.plans.filter(p => p.status === 'pending').map(p => ({ id: p.id, requirementId: p.requirementId, summary: p.summary, tasks: p.tasks, overlapCheck: p.overlapCheck, ...(p.overlapSummary ? { overlapSummary: p.overlapSummary } : {}), ...(p.alignment ? { alignment: p.alignment } : {}) }))
    if (full === true) {
      return {
        project: projectView,
        boxes,
        tasks: snap.project.tasks.map(boardTaskFull),
        pendingPlans: pendingPlansFull,
        openQuestions,
        alerts,
        requirements,
      }
    }
    const pendingPlansBrief = pendingPlansFull.map(p => ({
      id: p.id,
      requirementId: p.requirementId,
      summary: p.summary,
      taskCount: p.tasks.length,
      tasks: p.tasks.map(t => ({ key: t.key, title: t.title, boxId: t.boxId, dependsOn: t.dependsOn || [], touches: normalizeTouches(t.touches) })),
      overlapCounts: { internal: p.overlapCheck?.internal?.length || 0, external: p.overlapCheck?.external?.length || 0 },
      ...(p.overlapSummary ? { overlapSummary: p.overlapSummary } : {}),
      ...(p.alignment ? {
        alignmentSummary: {
          existingWork: p.alignment.ledgerMatches?.length || 0,
          fileOwnership: p.alignment.fileOwnership?.length || 0,
          dedupeNotes: p.alignment.dedupeNotes?.length || 0,
          overlaps: p.alignment.overlaps?.length || 0,
        },
      } : {}),
    }))
    return {
      project: projectView,
      boxes,
      tasks: snap.project.tasks.map(boardTaskBrief),
      pendingPlans: pendingPlansBrief,
      openQuestions,
      alerts,
      requirements,
      hint: '默认精简看板：任务含 reportSummary/reportCounts 与 hasReport；方案含 overlapSummary（一句摘要+分组）；需要完整任务回报用 taskId 参数，需要完整看板（完整 lastReport、方案 tasks/overlapCheck/alignment）用 full=true；账本详情用 collab_read_ledger；汇报重叠只用 overlapSummary 一句摘要并指向方案卡「影响范围校验」。',
    }
  }

  async toolAskUser({ sessionId, question, options = [] }) {
    return this._enqueue(async () => {
      const project = this._projectBySteward(sessionId)
      if (!project) throw new Error('只有本工程的管家会话可以向用户提问')
      const text = cleanString(question)
      if (!text) throw new Error('问题内容不能为空')
      const openRequirement = [...project.requirements].reverse().find(r => r.status === 'open' || r.status === 'proposed') || null
      const pendingPlan = [...project.plans].reverse().find(p => p.status === 'pending') || null
      const requirementId = openRequirement?.id || pendingPlan?.requirementId || null
      const created = this._openQuestion(project, { kind: 'steward', text, options, requirementId })
      this._projectEvent(project, { type: 'question_asked', actor: 'steward', requirementId, message: `管家提问：${text}`, payload: { questionId: created.id } })
      const now = this.now()
      const scope = this._stewardQuestionAutonomyScope(project, { requirementId, pendingPlan }, now)
      if (scope) {
        if (!created.requirementId && scope.requirementId) created.requirementId = scope.requirementId
        const autoCount = project.questions.filter(item => item && item.kind === 'steward' && item.autoAutonomy === true && (item.requirementId || '') === (created.requirementId || '')).length
        if (autoCount >= AUTONOMY_LIMITS.maxStewardQuestionAutoAnswers) {
          this._markAutonomyUnresolved(project, {
            question: created, milestones: scope.milestones, planId: scope.planId || '',
            basis: `管家提问自动裁决已达上限（${AUTONOMY_LIMITS.maxStewardQuestionAutoAnswers}），无法自动解决：${text}`,
            key: `autonomy_unresolved:steward:${created.id}`,
          })
          await this.persist()
          return { questionId: created.id, auto: false, unresolved: true, note: '全面自主模式无法自动解决（自动裁决已达上限）：问题已保留等待用户，并已告警。' }
        }
        await this._autoAnswerStewardQuestion(project, created, scope, { promptSteward: false, now })
        return { questionId: created.id, answered: true, auto: true, note: '全面自主模式已自动裁决：无需等待用户，请依据当前授权、分工与方案自行决定并继续；无法自动解决时请说明阻塞点并停止。' }
      }
      await this.persist()
      return { questionId: created.id, note: '问题已显示在任务板管家对话框，等待用户回复；其他无依赖任务不受影响。' }
    })
  }

  async toolRequestAuthorization({ sessionId, boxId = '', reason = '' }) {
    return this._enqueue(async () => {
      const project = this._projectBySteward(sessionId)
      if (!project) throw new Error('只有本工程的管家会话可以请求授权')
      const box = boxId ? this._box(project, boxId) : null
      if (boxId && !box) throw new Error(`协作框不存在：${boxId}`)
      const message = box
        ? `管家请求授权操控协作框「${box.name}」（${box.id}）${reason ? `：${reason}` : ''}。请在「协作框」页勾选「允许管家操控」后由系统继续派发。`
        : `管家请求调整协作框授权或分工${reason ? `：${reason}` : ''}。请在「协作框」页由用户完成。`
      this._raiseAlert(project, { key: `authorization_request:${box?.id || 'any'}`, level: 'warn', kind: 'authorization_request', boxId: box?.id || null, message })
      this._projectEvent(project, { type: 'authorization_requested', actor: 'steward', message, payload: { boxId: box?.id || null, reason } })
      await this.persist()
      return { requested: true, note: '已提示用户在界面处理；管家无权修改授权或分工。' }
    })
  }

  async toolWriteProjectFile({ sessionId, filePath, content, mode = 'overwrite' }) {
    return this._enqueue(async () => {
      const project = this._projectBySteward(sessionId)
      if (!project) throw new Error('只有本工程的管家会话可以写工程文件')
      if (!project.config.steward.canWriteProjectFiles) throw new Error('工程未开启「管家可直接写工程文件」；管家默认不直接写工程文件')
      const rel = cleanString(filePath)
      if (!rel) throw new Error('文件路径必填')
      const target = path.resolve(project.workspaceDir, rel)
      const rootWithSep = project.workspaceDir.endsWith(path.sep) ? project.workspaceDir : project.workspaceDir + path.sep
      if (target !== project.workspaceDir && !target.startsWith(rootWithSep)) throw new Error('只能写入工程目录内的文件')
      if (target === project.workspaceDir) throw new Error('路径必须指向工程目录内的文件')
      const text = typeof content === 'string' ? content : String(content ?? '')
      await fsp.mkdir(path.dirname(target), { recursive: true })
      if (mode === 'append') await fsp.appendFile(target, text, 'utf8')
      else await fsp.writeFile(target, text, 'utf8')
      this._projectEvent(project, { type: 'steward_file_written', actor: 'steward', message: `管家写入工程文件 ${rel}（${mode}，${Buffer.byteLength(text, 'utf8')} 字节，已记录风险变更）`, payload: { path: target, bytes: Buffer.byteLength(text, 'utf8') } })
      await this.persist()
      return { path: rel, bytes: Buffer.byteLength(text, 'utf8'), note: '已写入并记录审计事件（工程开启了管家写文件权限）。' }
    })
  }

  async report({ sessionId, taskId, outcome, summary = '', artifacts = [], changedFiles = [], tests = [], question = '', attempt = null, decisions = [], interfaceChanges = [] }) {
    return this._enqueue(async () => {
      const found = this._boxBySession(sessionId)
      if (!found) throw new Error('只有已绑定为协作框的会话可以调用任务回报工具')
      const { project, box } = found
      const task = project.tasks.find(t => t.id === taskId)
      if (!task) throw new Error(`任务不存在：${taskId}`)
      if (task.boxId !== box.id) throw new Error(`任务 ${taskId} 属于协作框 ${task.boxId}，不属于当前会话绑定的协作框 ${box.id}，拒绝回报`)
      const normalizedOutcome = cleanString(outcome)
      if (!['done', 'failed', 'blocked', 'needs_input'].includes(normalizedOutcome)) throw new Error('outcome 只能是 done / failed / blocked / needs_input')
      // A report for a superseded dispatch (e.g. a duplicate after an automatic retry) changes nothing.
      if (attempt !== null && attempt !== undefined && Number(attempt) !== task.currentAttempt) {
        return { accepted: true, duplicate: true, taskId: task.id, status: task.status, note: `该回报的 attempt=${String(attempt)} 与当前派发序号 ${task.currentAttempt} 不一致，属于重复或迟到回报，已忽略（幂等）。` }
      }
      if (task.status !== 'running') {
        // Duplicate or late report: accept without applying anything (idempotent).
        return { accepted: true, duplicate: true, taskId: task.id, status: task.status, note: `任务当前状态为 ${task.status}，该回报为重复或迟到回报，已忽略（幂等）。` }
      }
      const cleanSummary = typeof summary === 'string' ? summary.trim() : ''
      const cleanQuestion = typeof question === 'string' ? question.trim() : ''
      if ((normalizedOutcome === 'blocked' || normalizedOutcome === 'needs_input') && !cleanQuestion) {
        throw new Error('outcome 为 blocked / needs_input 时必须在 question 中说明需要用户拍板或补充的信息')
      }
      let artifactList = Array.isArray(artifacts) ? artifacts : []
      let computedFiles = cleanStringArray(changedFiles)
      if (project.config.vcs.enabled && task.worktreePath) {
        try {
          const commit = await this.git.commitWorktree({ project, task, message: `task ${task.id}: ${task.title}` })
          if (commit?.committed) {
            this._taskEvent(project, task, { type: 'changes_committed', actor: 'steward', message: `管家在任务分支提交了协作框的未提交改动（${commit.files.length} 个文件）`, payload: { files: commit.files } })
          }
          const files = await this.git.changedFiles({ project, task })
          if (Array.isArray(files) && files.length) computedFiles = files
        } catch (error) {
          this._taskEvent(project, task, { type: 'git_warning', actor: 'system', message: `读取/提交任务分支改动失败：${errText(error)}` })
        }
      }
      const at = this.now()
      const report = {
        outcome: normalizedOutcome,
        summary: cleanSummary,
        artifacts: artifactList.map(a => ({ title: cleanString(a?.title) || '产物', path: cleanString(a?.path) || '', url: cleanString(a?.url) || '', kind: cleanString(a?.kind) || '' })),
        changedFiles: computedFiles,
        tests: cleanStringArray(tests),
        decisions: cleanStringArray(decisions),
        interfaceChanges: cleanStringArray(interfaceChanges),
        question: cleanQuestion,
        reportedAt: iso(at),
      }
      task.lastReport = report
      // Archive artifacts.
      for (const a of report.artifacts) {
        const kind = a.kind || (a.url ? 'link' : 'file')
        const artifact = {
          id: `${project.id}-AR${(project.counters.artifact = (project.counters.artifact || 0) + 1)}`,
          taskId: task.id,
          kind: ['file', 'doc', 'test-report', 'summary', 'link'].includes(kind) ? kind : (a.url ? 'link' : 'file'),
          title: a.title,
          path: a.path || '',
          url: a.url || '',
          createdAt: iso(at),
        }
        task.artifacts.push(artifact)
      }
      if (report.changedFiles.length) {
        task.artifacts.push({
          id: `${project.id}-AR${(project.counters.artifact = (project.counters.artifact || 0) + 1)}`,
          taskId: task.id,
          kind: 'summary',
          title: `变更文件清单（${report.changedFiles.length} 个）`,
          path: '',
          url: '',
          content: report.changedFiles.join('\n'),
          createdAt: iso(at),
        })
      }
      if (normalizedOutcome === 'done') {
        task.lastFailureSummary = ''
        this._setStatus(project, task, 'review', { actor: 'box', type: 'task_reported', message: `协作框回报完成：${cleanSummary || '（无摘要）'}`, payload: { outcome: 'done', summary: cleanSummary, changedFiles: report.changedFiles, tests: report.tests, artifacts: report.artifacts } })
        this._resolveAlerts(project, a => a.taskId === task.id && ['stalled', 'dispatch_failed', 'box_unavailable'].includes(a.kind))
        // T-27: report -> ledger sync runs before auto-approval, so the later
        // acceptance writeback (source accept:<taskId>) is the final state.
        this._syncReportToLedger(project, task, report)
        // Auto-approval: when the project switch is on, accept right here (same queued operation).
        const autoAcceptedIds = await this._autoAcceptReviewTasks(project)
        const autoAccepted = autoAcceptedIds.includes(task.id)
        const autoByAutonomy = task.autoAccepted === true && project.config?.acceptance?.autoApprove !== true
        await this._runScheduler(project)
        await this.persist()
        const note = autoAccepted
          ? (autoByAutonomy
            ? `已记录完成回报；自主模式自动验收通过并标记为已完成。改动文件：${report.changedFiles.length} 个，测试记录：${report.tests.length} 条。`
            : `已记录完成回报；工程已开启自动审批，任务已自动验收通过并标记为已完成。改动文件：${report.changedFiles.length} 个，测试记录：${report.tests.length} 条。`)
          : task.status === 'blocked'
            ? `已记录完成回报；自动验收未通过（${task.blockReason === 'verify_failed' ? '校验失败' : '合并失败/冲突'}），任务已阻塞并保留分支/worktree。改动文件：${report.changedFiles.length} 个，测试记录：${report.tests.length} 条。`
            : `已记录完成回报并进入待验收；请在任务板验收或打回。改动文件：${report.changedFiles.length} 个，测试记录：${report.tests.length} 条。`
        return { accepted: true, duplicate: false, taskId: task.id, status: task.status, autoAccepted, note }
      }
      if (normalizedOutcome === 'failed') {
        task.lastFailureSummary = cleanSummary || '（协作框未提供失败原因）'
        this._setStatus(project, task, 'failed', { actor: 'box', type: 'task_failed', message: `协作框回报失败：${task.lastFailureSummary}`, payload: { outcome: 'failed', summary: cleanSummary } })
        const max = project.config.retry.max
        if (task.retryCount >= max) {
          task.blockReason = 'retry_exhausted'
          this._setStatus(project, task, 'blocked', { actor: 'steward', type: 'task_blocked', message: `失败重试已达上限（${max} 次），进入阻塞`, payload: { reason: 'retry_exhausted' } })
          this._raiseAlert(project, { key: `retry_exhausted:${task.id}`, level: 'error', kind: 'retry_exhausted', taskId: task.id, message: `任务 ${task.id}「${task.title}」连续失败 ${max} 次，已阻塞，请解除、改派或取消` })
          this._projectEvent(project, { type: 'escalated', actor: 'steward', requirementId: task.requirementId, message: `任务 ${task.id} 重试超限，已升级提醒`, payload: { taskId: task.id } })
        } else {
          this._taskEvent(project, task, { type: 'retry_scheduled', actor: 'steward', message: `失败后准备自动重试（第 ${task.retryCount + 1}/${max} 次）`, payload: { retryCount: task.retryCount, max, failure: task.lastFailureSummary } })
        }
        this._syncReportToLedger(project, task, report)
        await this._runScheduler(project)
        await this.persist()
        return { accepted: true, duplicate: false, taskId: task.id, status: task.status, note: task.status === 'blocked' ? '已记录失败回报；重试次数已达上限，任务进入阻塞并提醒用户。' : '已记录失败回报；系统将按重试策略自动重新派发，并携带失败摘要。' }
      }
      // blocked / needs_input
      const reason = normalizedOutcome === 'needs_input' ? 'needs_input' : 'blocked_by_box'
      this._setStatus(project, task, 'blocked', { actor: 'box', type: 'task_blocked', message: `协作框回报${normalizedOutcome === 'needs_input' ? '需要用户补充信息' : '阻塞'}：${cleanSummary || '（无摘要）'}${cleanQuestion ? `｜问题：${cleanQuestion}` : ''}`, payload: { outcome: normalizedOutcome, summary: cleanSummary, question: cleanQuestion } })
      task.blockReason = reason
      const q = this._openQuestion(project, { kind: 'box', text: cleanQuestion || cleanSummary || '协作框需要用户处理', taskId: task.id, boxId: box.id, requirementId: task.requirementId })
      this._syncReportToLedger(project, task, report)
      const autonomyNow = this.now()
      const auto = this._taskAutonomy(project, task, autonomyNow)
      if (normalizedOutcome === 'needs_input' && auto.active) {
        const milestone = project.milestones.find(m => m.id === auto.milestoneId)
        const scope = {
          milestones: milestone ? [milestone] : [],
          tasks: [task],
          requirementId: task.requirementId || null,
      basis: this._autonomyBasis(auto, `task=${task.id}；协作框 needs_input 自动裁决`),
        }
        if ((task.autonomyNeedsInputAutoAnswers || 0) < AUTONOMY_LIMITS.maxNeedsInputAutoAnswers) {
          await this._resolveBoxQuestion(project, q, AUTONOMY_ANSWERS.box, { auto: true, autonomy: scope, now: autonomyNow })
          return {
            accepted: true, duplicate: false, taskId: task.id, status: task.status, autoAnswered: true, auto: true,
            note: '已记录协作框待补充信息回报；全面自主模式已自动裁决并继续（无需用户回复）。',
          }
        }
        // Repeated needs_input beyond the cap: remain blocked + alert + audit (never fake completion).
        this._raiseAlert(project, { key: `blocked:${task.id}`, level: 'warn', kind: 'blocked', taskId: task.id, boxId: box.id, message: `任务 ${task.id}「${task.title}」被协作框标记为需要补充信息：${cleanSummary || cleanQuestion}` })
        this._markAutonomyUnresolved(project, {
          question: q, task, milestones: scope.milestones,
          basis: `任务 ${task.id} 连续需要补充信息，自主自动裁决已达上限（${AUTONOMY_LIMITS.maxNeedsInputAutoAnswers} 次）仍无法自动解决`,
          detail: { question: cleanQuestion, summary: cleanSummary },
          key: `autonomy_unresolved:box:${task.id}`,
        })
        this._projectEvent(project, { type: 'escalated', actor: 'box', requirementId: task.requirementId, message: `任务 ${task.id} 阻塞（自主模式无法自动解决），已提醒用户`, payload: { taskId: task.id, questionId: q.id } })
        await this._runScheduler(project)
        await this.persist()
        return { accepted: true, duplicate: false, taskId: task.id, status: task.status, autoAnswered: false, unresolved: true, note: '已记录阻塞/待补充信息回报；全面自主模式无法自动解决（已达自动裁决上限），任务保持阻塞并已提醒用户。' }
      }
      this._raiseAlert(project, { key: `blocked:${task.id}`, level: 'warn', kind: 'blocked', taskId: task.id, boxId: box.id, message: `任务 ${task.id}「${task.title}」被协作框标记为${normalizedOutcome === 'needs_input' ? '需要补充信息' : '阻塞'}：${cleanSummary || cleanQuestion}` })
      this._projectEvent(project, { type: 'escalated', actor: 'box', requirementId: task.requirementId, message: `任务 ${task.id} 阻塞，已提醒用户`, payload: { taskId: task.id, questionId: q.id } })
      await this._runScheduler(project)
      await this.persist()
      return { accepted: true, duplicate: false, taskId: task.id, status: task.status, note: '已记录阻塞/待补充信息回报；用户可在任务详情或管家对话框回复、解除阻塞或改派。' }
    })
  }

  // ------------------------------------------------------------- user task actions

  async addManualTask({ projectId, title, description = '', acceptanceCriteria = [], boxId, priority = 'P1', tags = [], dependencies = [], deadline = null, milestoneId = null, touches = [] }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const cleanTitle = cleanString(title)
      if (!cleanTitle) throw new Error('任务标题必填')
      const box = this._box(project, boxId)
      if (!box || box.unboundAt) throw new Error('请选择有效的协作框')
      const criteria = normalizeAcceptance(acceptanceCriteria)
      if (!criteria.length) throw new Error('验收标准至少需要 1 条')
      const deps = cleanStringArray(dependencies)
      const deadlineValue = normalizeDateValue(deadline)
      const task = {
        id: this._nextId(project, 'task', 'T'),
        projectId: project.id,
        requirementId: null,
        title: cleanTitle,
        description: typeof description === 'string' ? description.trim() : '',
        acceptanceCriteria: criteria,
        boxId: box.id,
        status: 'todo',
        priority: normalizePriority(priority),
        tags: cleanStringArray(tags),
        touches: normalizeTouches(touches),
        dependencies: deps,
        deadline: deadlineValue,
        milestoneId: cleanString(milestoneId) || null,
        reworkRound: 0,
        retryCount: 0,
        reworkFeedback: '',
        feedbackPending: false,
        feedbackAuto: false,
        autonomyNeedsInputAutoAnswers: 0,
        offPeakPausedAt: null,
        offPeakResumeAt: null,
        offPeakResumeCount: 0,
        lastFailureSummary: '',
        worktreePath: '',
        branch: '',
        prUrl: '',
        prStatus: '',
        createdAt: this._iso(),
        updatedAt: this._iso(),
        completedAt: null,
        autoAccepted: false,
        autoAcceptedAt: null,
        gate2Approved: project.config.gates.startConfirmMode !== 'task',
        startedAt: null,
        lastActivityAt: this._iso(),
        holdReason: '',
        blockReason: '',
        dispatchError: '',
        dispatchCount: 0,
        currentAttempt: 0,
        lastDispatchAt: null,
        lastDispatchedReworkRound: 0,
        expertName: '',
        origin: 'manual',
        artifacts: [],
        events: [],
        lastReport: null,
      }
      const cycle = validateDependencies([...project.tasks, task].map(t => ({ id: t.id, dependencies: t.dependencies })))
      if (cycle) throw new Error(cycle)
      project.tasks.push(task)
      this._setStatus(project, task, 'todo', { actor: 'user', type: 'task_created', message: '用户手动创建任务', payload: { origin: 'manual' } })
      this._taskEvent(project, task, { type: 'task_created', actor: 'user', from: null, to: 'todo', message: '用户手动创建任务' })
      await this._runScheduler(project)
      await this.persist()
      return { taskId: task.id }
    })
  }

  async editTask({ projectId, taskId, patch = {} }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (task.status === 'cancelled') throw new Error('已取消的任务不能编辑')
      const changes = {}
      if ('title' in patch) {
        const t = cleanString(patch.title)
        if (!t) throw new Error('任务标题不能为空')
        if (t !== task.title) changes.title = [task.title, t]
        task.title = t
      }
      if ('description' in patch) {
        const d = typeof patch.description === 'string' ? patch.description.trim() : ''
        if (d !== task.description) changes.description = true
        task.description = d
      }
      if ('acceptanceCriteria' in patch) {
        const c = normalizeAcceptance(patch.acceptanceCriteria)
        if (!c.length) throw new Error('验收标准至少需要 1 条')
        if (JSON.stringify(c) !== JSON.stringify(task.acceptanceCriteria)) changes.acceptanceCriteria = true
        task.acceptanceCriteria = c
      }
      if ('priority' in patch) {
        const p = normalizePriority(patch.priority)
        if (p !== task.priority) changes.priority = [task.priority, p]
        task.priority = p
      }
      if ('tags' in patch) {
        const tags = cleanStringArray(patch.tags)
        if (JSON.stringify(tags) !== JSON.stringify(task.tags)) changes.tags = true
        task.tags = tags
      }
      if ('touches' in patch) {
        const touches = normalizeTouches(patch.touches)
        if (JSON.stringify(touches) !== JSON.stringify(normalizeTouches(task.touches))) changes.touches = true
        task.touches = touches
      }
      if ('deadline' in patch) {
        const d = normalizeDateValue(patch.deadline)
        if (d !== task.deadline) changes.deadline = [task.deadline, d]
        task.deadline = d
      }
      if ('milestoneId' in patch) {
        const m = cleanString(patch.milestoneId) || null
        if (m && !project.milestones.some(x => x.id === m)) throw new Error('里程碑不存在')
        if (m !== task.milestoneId) changes.milestoneId = [task.milestoneId, m]
        task.milestoneId = m
      }
      if ('boxId' in patch) {
        const box = this._box(project, cleanString(patch.boxId))
        if (!box || box.unboundAt) throw new Error('目标协作框不存在或已解绑')
        if (box.id !== task.boxId) {
          if (task.status === 'running') throw new Error('任务执行中不能改派：请先取消或等待回报后再改派')
          if (task.status === 'review') throw new Error('任务待验收中不能改派：请先打回或验收')
          if (task.status === 'done') throw new Error('已完成的任务不能改派：请先要求返工')
          changes.boxId = [task.boxId, box.id]
          task.boxId = box.id
          if (task.status === 'blocked') {
            task.blockReason = ''
            this._setStatus(project, task, 'ready', { actor: 'user', type: 'task_unblocked', message: `用户改派任务到「${box.name}」，重新进入就绪`, payload: { boxId: box.id } })
          }
        }
      }
      if ('dependencies' in patch) {
        if (!['todo', 'ready'].includes(task.status)) throw new Error('只有待办/就绪任务可以修改依赖；请先打回或取消')
        const deps = cleanStringArray(patch.dependencies)
        if (deps.includes(task.id)) throw new Error('任务不能依赖自身')
        for (const dep of deps) {
          if (!project.tasks.some(t => t.id === dep && t.id !== task.id)) throw new Error(`依赖任务不存在：${dep}`)
        }
        const cycle = validateDependencies(project.tasks.map(t => ({ id: t.id, dependencies: t.id === task.id ? deps : t.dependencies })))
        if (cycle) throw new Error(cycle)
        if (JSON.stringify(deps) !== JSON.stringify(task.dependencies)) changes.dependencies = true
        task.dependencies = [...new Set(deps)]
      }
      task.updatedAt = this._iso()
      this._taskEvent(project, task, { type: 'task_updated', actor: 'user', message: `用户编辑任务（${Object.keys(changes).join('、') || '无字段变化'}）`, payload: { changes } })
      if (task.status === 'todo' || task.status === 'ready') {
        const depsState = this._depsState(project, task)
        if (task.status === 'todo' && depsState.ok) this._setStatus(project, task, 'ready', { actor: 'system', type: 'task_ready', message: '前置依赖已全部完成，进入就绪' })
        if (task.status === 'ready' && !depsState.ok) this._setStatus(project, task, 'todo', { actor: 'system', type: 'task_updated', message: '依赖变更后前置任务未完成，退回待办' })
      }
      await this._runScheduler(project)
      await this.persist()
      return { taskId: task.id }
    })
  }

  async deleteTask({ projectId, taskId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (task.status === 'running' || task.status === 'review') throw new Error('执行中或待验收的任务不能删除，请先取消')
      const successors = project.tasks.filter(t => t.dependencies.includes(taskId))
      if (successors.length) throw new Error(`存在依赖该任务的后继任务（${successors.map(t => t.id).join('、')}），请先修改依赖`)
      project.tasks = project.tasks.filter(t => t.id !== taskId)
      this._projectEvent(project, { type: 'task_deleted', actor: 'user', message: `用户删除任务 ${taskId}「${task.title}」`, payload: { taskId } })
      await this.persist()
      return { taskId }
    })
  }

  async confirmGate2({ projectId, taskId, allowOverlap = false, allowDuplicate = false }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (project.config.gates.startConfirmMode !== 'task') throw new Error('当前工程未开启「逐任务开工确认」')
      if (task.gate2Approved) return { taskId: task.id, alreadyConfirmed: true }
      if (!['ready', 'failed'].includes(task.status)) throw new Error('只有就绪任务可以确认开工')
      // T-29: gate-2 overlap validation (task vs active tasks / done history / other boxes' ledgers).
      const review = this._computeTaskOverlap(project, task)
      const decision = this._enforceOverlapReview(review, { allowOverlap, allowDuplicate })
      task.gate2Approved = true
      task.overlapReview = {
        stage: 'gate2',
        checkedAt: decision.checkedAt,
        allowOverlap: decision.allowOverlap,
        allowDuplicate: decision.allowDuplicate,
        internal: clone(decision.internal),
        external: clone(decision.external),
      }
      this._taskEvent(project, task, {
        type: 'gate2_confirmed', actor: 'user', message: '用户确认开工',
        payload: { allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, overlapInternal: decision.internal.length, overlapExternal: decision.external.length },
      })
      if (decision.internal.length || decision.external.length) {
        this._projectEvent(project, {
          type: 'overlap_acknowledged', actor: 'user', requirementId: task.requirementId,
          message: `任务 ${task.id} 开工确认时知悉重叠：内部影响范围 ${decision.internal.length} 项、历史/账本可能重复 ${decision.external.length} 项（允许重叠=${decision.allowOverlap}，已核实重复继续=${decision.allowDuplicate}）`,
          payload: { taskId: task.id, allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, internal: decision.internal, external: decision.external },
        })
      }
      await this._runScheduler(project)
      await this.persist()
      return { taskId: task.id, approved: true }
    })
  }

  async acceptTask({ projectId, taskId, comment = '' }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (task.status !== 'review') throw new Error(`只有待验收任务可以通过验收（当前状态：${task.status}）`)
      this._taskEvent(project, task, { type: 'acceptance_started', actor: 'user', message: `用户确认验收通过${comment ? `：${comment}` : ''}`, payload: { comment } })
      return this._finalizeTask(project, task, { fromStatus: 'review', comment: cleanString(comment) })
    })
  }

  /**
   * Auto-approval sweep: accept every task that is currently in `review`
   * through the exact same finalize path as a user click on 「通过验收」.
   * MUST run inside an existing `_enqueue` callback (never enqueue itself;
   * `_enqueue` is not re-entrant). Only `status === 'review'` is eligible —
   * todo/ready/running/blocked/failed/rework/cancelled/done are never touched.
   * Returns the ids of the tasks accepted (not those blocked by verify/merge).
   */
  async _autoAcceptReviewTasks(project, now = null) {
    if (!project || project.archivedAt) return []
    const globalAuto = project.config?.acceptance?.autoApprove === true
    if (!globalAuto && !project.milestones.some(m => this._milestoneAutonomy(project, m, now).active)) return []
    const current = now ?? this.now()
    const accepted = []
    const reviewTasks = this._sortCandidates(project, project.tasks.filter(t => t.status === 'review'))
    for (const task of reviewTasks) {
      if (task.status !== 'review') continue
      const auto = this._taskAutonomy(project, task, current)
      if (!globalAuto && !auto.active) continue
      const milestone = auto.active ? project.milestones.find(m => m.id === auto.milestoneId) : null
      const autonomyInfo = auto.active
        ? this._autonomyInfo(project, milestone ? [milestone] : [], { basis: this._autonomyBasis(auto, `task=${task.id}；自动验收`), taskId: task.id })
        : null
      this._taskEvent(project, task, {
        type: 'acceptance_started',
        actor: 'system',
        message: auto.active
          ? `自主模式自动开始验收（里程碑「${auto.milestoneName}」已到开始时间）`
          : '自动审批开启：自动开始验收（等价于用户点击「通过验收」）',
        payload: { auto: true, ...(autonomyInfo ? { autonomy: autonomyInfo } : {}) },
      })
      const result = await this._finalizeTask(project, task, {
        fromStatus: 'review',
        comment: auto.active ? `自主模式自动验收（里程碑「${auto.milestoneName}」已到开始时间）` : '自动验收（工程开启自动审批）',
        mode: 'auto',
        autonomy: autonomyInfo,
      })
      if (result?.accepted) accepted.push(task.id)
    }
    return accepted
  }

  async _finalizeTask(project, task, { fromStatus, comment = '', mode = 'user', autonomy = null }) {
    const vcs = project.config.vcs
    let mergeInfo = null
    if (vcs.enabled) {
      // 1) verify command in the task worktree
      try {
        const verify = await this.git.verify({ project, task })
        if (!verify.ok) {
          task.blockReason = 'verify_failed'
          this._setStatus(project, task, 'blocked', { actor: 'steward', type: 'verify_failed', message: `合并前校验失败：${verify.output || verify.error || '未知错误'}`, payload: { output: verify.output || verify.error || '' } })
          this._raiseAlert(project, { key: `verify_failed:${task.id}`, level: 'error', kind: 'verify_failed', taskId: task.id, message: `任务 ${task.id}「${task.title}」合并前校验失败，已阻塞` })
          this._projectEvent(project, { type: 'escalated', actor: 'steward', requirementId: task.requirementId, message: `任务 ${task.id} 校验失败，已升级提醒`, payload: { taskId: task.id } })
          if (autonomy) this._recordAutonomyAudit(project, { action: 'task_accept_failed', task, milestones: autonomy.milestones || [], basis: `${autonomy.basis || 'autonomy'}; 自动验收校验失败`, detail: { reason: 'verify_failed', output: verify.output || verify.error || '' } })
          return { taskId: task.id, accepted: false, status: task.status, error: 'verify_failed', message: '合并前校验失败，任务已阻塞' }
        }
      } catch (error) {
        task.blockReason = 'verify_failed'
        this._setStatus(project, task, 'blocked', { actor: 'steward', type: 'verify_failed', message: `合并前校验执行失败：${errText(error)}` })
        this._raiseAlert(project, { key: `verify_failed:${task.id}`, level: 'error', kind: 'verify_failed', taskId: task.id, message: `任务 ${task.id}「${task.title}」合并前校验执行失败：${errText(error)}` })
        if (autonomy) this._recordAutonomyAudit(project, { action: 'task_accept_failed', task, milestones: autonomy.milestones || [], basis: `${autonomy.basis || 'autonomy'}; 自动验收校验执行失败`, detail: { reason: 'verify_failed', error: errText(error) } })
        return { taskId: task.id, accepted: false, status: task.status, error: 'verify_failed', message: errText(error) }
      }
      // 2) merge into the integration branch (never force, never discard commits)
      try {
        mergeInfo = await this.git.mergeTask({ project, task })
      } catch (error) {
        mergeInfo = { ok: false, conflict: false, output: errText(error) }
      }
      if (!mergeInfo?.ok) {
        task.blockReason = mergeInfo?.conflict ? 'merge_conflict' : 'merge_failed'
        this._setStatus(project, task, 'blocked', { actor: 'steward', type: 'merge_failed', message: `${mergeInfo?.conflict ? '合并冲突' : '合并失败'}：${mergeInfo?.output || '未知错误'}（已保留任务分支与 worktree，未丢弃任何提交）`, payload: { conflict: Boolean(mergeInfo?.conflict), output: mergeInfo?.output || '' } })
        this._raiseAlert(project, { key: `merge_failed:${task.id}`, level: 'error', kind: 'merge_conflict', taskId: task.id, message: `任务 ${task.id}「${task.title}」${mergeInfo?.conflict ? '合并冲突' : '合并失败'}，已阻塞并升级；任务分支与 worktree 保留` })
        this._projectEvent(project, { type: 'escalated', actor: 'steward', requirementId: task.requirementId, message: `任务 ${task.id} 合并失败/冲突，已升级提醒`, payload: { taskId: task.id } })
        if (autonomy) this._recordAutonomyAudit(project, { action: 'task_accept_failed', task, milestones: autonomy.milestones || [], basis: `${autonomy.basis || 'autonomy'}; 自动验收合并失败/冲突`, detail: { reason: task.blockReason, conflict: Boolean(mergeInfo?.conflict), output: mergeInfo?.output || '' } })
        return { taskId: task.id, accepted: false, status: task.status, error: task.blockReason, message: '合并未完成，任务已阻塞' }
      }
      this._taskEvent(project, task, { type: 'branch_merged', actor: 'steward', message: `任务分支 ${task.branch} 已合并回 ${project.config.integrationBranch}`, payload: { branch: task.branch, integrationBranch: project.config.integrationBranch, commit: mergeInfo.commit || '' } })
      // 3) transition to done before opening PR (so stats and requirement completion are consistent)
      this._finishAcceptance(project, task, { fromStatus, comment, mergeInfo, mode, autonomy })
      await this._openPrsAfterAccept(project, task)
    } else {
      this._finishAcceptance(project, task, { fromStatus, comment, mergeInfo: null, mode, autonomy })
    }
    // T-27: acceptance/merge completion writeback (idempotent; failures alert without blocking acceptance).
    if (task.status === 'done') this._writeAcceptanceToLedger(project, task, mergeInfo)
    await this._refreshReady(project)
    if (vcs.enabled && vcs.worktreeCleanup === 'onComplete' && task.worktreePath) {
      try {
        const removed = await this.git.removeWorktree({ project, task })
        if (removed?.ok) {
          this._taskEvent(project, task, { type: 'worktree_removed', actor: 'steward', message: `按配置清理任务 worktree（分支 ${task.branch} 保留）` })
          task.worktreePath = ''
        }
      } catch (error) {
        this._taskEvent(project, task, { type: 'git_warning', actor: 'system', message: `清理 worktree 失败（已保留）：${errText(error)}` })
      }
    }
    await this._runScheduler(project)
    await this.persist()
    return { taskId: task.id, accepted: true, status: task.status, auto: mode === 'auto' && task.autoAccepted === true, message: '验收通过，任务已完成' }
  }

  _finishAcceptance(project, task, { fromStatus, comment, mergeInfo, mode = 'user', autonomy = null }) {
    const auto = mode === 'auto' && fromStatus === 'review'
    if (auto) {
      task.autoAccepted = true
      task.autoAcceptedAt = this._iso()
    } else {
      task.autoAccepted = false
      task.autoAcceptedAt = null
    }
    if (fromStatus === 'review') {
      if (auto) {
        const autoByAutonomy = Boolean(autonomy)
        this._setStatus(project, task, 'done', {
          actor: 'system',
          type: 'task_accepted',
          message: autoByAutonomy
            ? `自主模式自动验收通过（里程碑「${autonomy.milestoneName || ''}」已到开始时间）${mergeInfo?.ok ? `；已合并回 ${project.config.integrationBranch}` : ''}`
            : `自动验收通过（工程已开启「自动通过任务验收（自动审批）」）${mergeInfo?.ok ? `；已合并回 ${project.config.integrationBranch}` : ''}`,
          payload: { comment, merged: Boolean(mergeInfo?.ok), commit: mergeInfo?.commit || '', auto: true, autoAcceptedAt: task.autoAcceptedAt, ...(autoByAutonomy ? { autoByAutonomy: true, autonomy } : {}) },
        })
        if (autoByAutonomy) {
          this._recordAutonomyAudit(project, {
            action: 'task_accepted', task, milestones: autonomy.milestones || [],
            basis: `${autonomy.basis || 'autonomy'}; 自动验收通过${mergeInfo?.ok ? '并完成合并' : ''}`,
            detail: { comment, merged: Boolean(mergeInfo?.ok), commit: mergeInfo?.commit || '', autoAcceptedAt: task.autoAcceptedAt },
          })
        }
      } else {
        this._setStatus(project, task, 'done', { actor: 'user', type: 'task_accepted', message: `用户验收通过${comment ? `：${comment}` : ''}${mergeInfo?.ok ? `；已合并回 ${project.config.integrationBranch}` : ''}`, payload: { comment, merged: Boolean(mergeInfo?.ok), commit: mergeInfo?.commit || '' } })
      }
    } else {
      // blocked (merge/verify retry) → done after successful finalize. Acceptance was already user-confirmed earlier.
      this._setStatus(project, task, 'done', { actor: 'user', type: 'task_accepted', message: `用户重新确认后验收通过${mergeInfo?.ok ? `；已合并回 ${project.config.integrationBranch}` : ''}`, payload: { comment, merged: Boolean(mergeInfo?.ok), retryFinalize: true } })
    }
    this._resolveAlerts(project, a => a.taskId === task.id && ['merge_conflict', 'verify_failed', 'blocked', 'stalled', 'recovered', 'dispatch_failed', 'retry_exhausted', 'box_unavailable'].includes(a.kind))
    task.reworkFeedback = ''
    const requirement = project.requirements.find(r => r.id === task.requirementId)
    if (requirement) {
      const siblings = project.tasks.filter(t => t.requirementId === requirement.id)
      if (siblings.every(t => t.status === 'done' || t.status === 'cancelled')) {
        requirement.status = 'done'
        requirement.updatedAt = this._iso()
      }
    }
  }

  async _openPrsAfterAccept(project, task) {
    const vcs = project.config.vcs
    if (!vcs.enabled || vcs.prStrategy === 'none') return
    if (!this.git?.openPr) return
    try {
      if (vcs.prStrategy === 'perTask') {
        const target = await this.git.prTarget({ project })
        const res = await this.git.openPr({
          project,
          head: task.branch,
          base: target,
          title: `[${task.id}] ${task.title}`,
          body: this._prBody(project, task, null),
        })
        if (res?.ok && res.url) {
          task.prUrl = res.url
          task.prStatus = 'open'
          this._taskEvent(project, task, { type: 'pr_opened', actor: 'steward', message: `已创建 PR：${res.url}`, payload: { url: res.url, base: target, head: task.branch } })
        } else {
          task.prStatus = 'unavailable'
          this._taskEvent(project, task, { type: 'pr_failed', actor: 'steward', message: `PR 创建未成功：${res?.error || 'gh 不可用或仓库无远端'}（任务保持已完成，分支已保留）`, payload: { error: res?.error || '' } })
        }
        return
      }
      // perRequirement: open one PR from the integration branch once all requirement tasks are done/cancelled.
      const requirement = project.requirements.find(r => r.id === task.requirementId)
      if (!requirement) return
      const siblings = project.tasks.filter(t => t.requirementId === requirement.id)
      if (!siblings.every(t => t.status === 'done' || t.status === 'cancelled')) return
      if (requirement.prUrl) return
      const target = await this.git.prTarget({ project })
      const res = await this.git.openPr({
        project,
        head: project.config.integrationBranch,
        base: target,
        title: `[${requirement.id}] ${requirement.title}`,
        body: this._prBody(project, null, requirement),
      })
      if (res?.ok && res.url) {
        requirement.prUrl = res.url
        requirement.prStatus = 'open'
        this._projectEvent(project, { type: 'pr_opened', actor: 'steward', requirementId: requirement.id, message: `已为需求 ${requirement.id} 创建 PR：${res.url}`, payload: { url: res.url, base: target, head: project.config.integrationBranch } })
      } else {
        requirement.prStatus = 'unavailable'
        this._projectEvent(project, { type: 'pr_failed', actor: 'steward', requirementId: requirement.id, message: `需求 ${requirement.id} 的 PR 创建未成功：${res?.error || 'gh 不可用或仓库无远端'}（分支与提交已保留）`, payload: { error: res?.error || '' } })
      }
    } catch (error) {
      this._projectEvent(project, { type: 'pr_failed', actor: 'steward', requirementId: task.requirementId, message: `PR 流程异常：${errText(error)}`, payload: { error: errText(error) } })
    }
  }

  _prBody(project, task, requirement) {
    const lines = []
    lines.push('由「AI 协作工作台」自动创建。')
    if (requirement) {
      lines.push('')
      lines.push(`需求：${requirement.id} ${requirement.title}`)
      lines.push('')
      lines.push('| 任务 | 标题 | 状态 | 协作框 | 验收时间 |')
      lines.push('| --- | --- | --- | --- | --- |')
      for (const t of project.tasks.filter(x => x.requirementId === requirement.id)) {
        const box = this._box(project, t.boxId)
        lines.push(`| ${t.id} | ${t.title.replace(/\|/g, '\\|')} | ${t.status} | ${box?.name || t.boxId} | ${t.completedAt || ''} |`)
      }
    }
    if (task) {
      lines.push('')
      lines.push(`任务：${task.id} ${task.title}`)
      lines.push(`协作框：${this._box(project, task.boxId)?.name || task.boxId}`)
      if (task.lastReport?.summary) lines.push('', '完成摘要：' + task.lastReport.summary)
      if (task.lastReport?.changedFiles?.length) lines.push('', '变更文件：', ...task.lastReport.changedFiles.map(f => `- ${f}`))
      if (task.lastReport?.tests?.length) lines.push('', '测试：', ...task.lastReport.tests.map(t => `- ${t}`))
    }
    return lines.join('\n')
  }

  async rejectTask({ projectId, taskId, feedback }) {
    const clean = cleanString(feedback)
    if (!clean) throw new Error('打回必须填写意见')
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (task.status === 'done') {
        // done → ready: user requests rework
        task.reworkRound += 1
        task.reworkFeedback = clean
        task.feedbackPending = true
        task.feedbackAuto = false
        task.completedAt = null
        this._setStatus(project, task, 'ready', { actor: 'user', type: 'task_rework', message: `用户要求返工（第 ${task.reworkRound} 轮）：${clean}`, payload: { feedback: clean, round: task.reworkRound, fromDone: true } })
        this._resolveAlerts(project, a => a.taskId === task.id)
        await this._runScheduler(project)
        await this.persist()
        return { taskId: task.id, status: task.status, reworkRound: task.reworkRound }
      }
      if (task.status !== 'review') throw new Error(`只有待验收或已完成任务可以打回（当前状态：${task.status}）`)
      task.reworkRound += 1
      task.reworkFeedback = clean
      task.feedbackPending = true
      task.feedbackAuto = false
      // review → ready; rework reuses the same worktree/branch and prefers the same box.
      this._setStatus(project, task, 'ready', { actor: 'user', type: 'task_rework', message: `用户打回并要求返工（第 ${task.reworkRound} 轮）：${clean}`, payload: { feedback: clean, round: task.reworkRound } })
      this._resolveAlerts(project, a => a.taskId === task.id)
      await this._runScheduler(project)
      await this.persist()
      return { taskId: task.id, status: task.status, reworkRound: task.reworkRound }
    })
  }

  async cancelTask({ projectId, taskId, reason = '' }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (TERMINAL.has(task.status)) throw new Error('任务已结束，不能取消')
      if (task.status === 'running') {
        const box = this._box(project, task.boxId)
        if (box && this.deps.cancelAgent) {
          try { await this.deps.cancelAgent(box.sessionId, { taskId: task.id }) } catch { /* best effort */ }
        }
      }
      this._setStatus(project, task, 'cancelled', { actor: 'user', type: 'task_cancelled', message: `用户取消任务${reason ? `：${cleanString(reason)}` : ''}`, payload: { reason: cleanString(reason) } })
      this._resolveAlerts(project, a => a.taskId === task.id)
      if (project.config.vcs.enabled && project.config.vcs.worktreeCleanup === 'onCancel' && task.worktreePath) {
        try {
          const removed = await this.git.removeWorktree({ project, task })
          if (removed?.ok) {
            this._taskEvent(project, task, { type: 'worktree_removed', actor: 'steward', message: `按配置清理任务 worktree（分支 ${task.branch} 保留）` })
            task.worktreePath = ''
          }
        } catch (error) {
          this._taskEvent(project, task, { type: 'git_warning', actor: 'system', message: `清理 worktree 失败（已保留）：${errText(error)}` })
        }
      }
      await this._runScheduler(project)
      await this.persist()
      return { taskId: task.id, status: task.status }
    })
  }

  async unblockTask({ projectId, taskId, resolution = 'redispatch', note = '' }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (task.status !== 'blocked') throw new Error('只有阻塞任务可以解除阻塞')
      if (resolution === 'cancel') {
        if (project.config.vcs.enabled && project.config.vcs.worktreeCleanup === 'onCancel' && task.worktreePath) {
          try {
            const removed = await this.git.removeWorktree({ project, task })
            if (removed?.ok) {
              this._taskEvent(project, task, { type: 'worktree_removed', actor: 'steward', message: `按配置清理任务 worktree（分支 ${task.branch} 保留）` })
              task.worktreePath = ''
            }
          } catch (error) {
            this._taskEvent(project, task, { type: 'git_warning', actor: 'system', message: `清理 worktree 失败：${errText(error)}` })
          }
        }
        this._setStatus(project, task, 'cancelled', { actor: 'user', type: 'task_cancelled', message: `用户取消阻塞任务${note ? `：${cleanString(note)}` : ''}`, payload: { reason: cleanString(note) } })
        this._resolveAlerts(project, a => a.taskId === task.id)
        await this._runScheduler(project)
        await this.persist()
        return { taskId: task.id, status: task.status }
      }
      if (task.blockReason === 'merge_conflict' || task.blockReason === 'verify_failed' || task.blockReason === 'merge_failed') {
        if (resolution === 'wait') {
          // Resume waiting on a merge retry is not meaningful; keep blocked.
          return { taskId: task.id, status: task.status, note: '合并/校验类阻塞请修复后点击「重试合并」' }
        }
        // Retry finalize without re-dispatching.
        this._resolveAlerts(project, a => a.taskId === task.id && ['merge_conflict', 'verify_failed'].includes(a.kind))
        const result = await this._finalizeTask(project, task, { fromStatus: 'blocked', comment: cleanString(note) })
        return result
      }
      task.blockReason = ''
      if (resolution === 'wait') {
        task.holdReason = ''
        this._setStatus(project, task, 'running', { actor: 'user', type: 'task_unblocked', message: `用户选择继续等待${note ? `：${cleanString(note)}` : ''}`, payload: { resolution } })
        await this._runScheduler(project)
        await this.persist()
        return { taskId: task.id, status: task.status }
      }
      this._setStatus(project, task, 'ready', { actor: 'user', type: 'task_unblocked', message: `用户解除阻塞，重新进入就绪${note ? `：${cleanString(note)}` : ''}`, payload: { resolution: cleanString(resolution), note: cleanString(note) } })
      this._resolveAlerts(project, a => a.taskId === task.id)
      await this._refreshReady(project)
      await this._runScheduler(project)
      await this.persist()
      return { taskId: task.id, status: task.status }
    })
  }

  async retryTask({ projectId, taskId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (!['failed', 'blocked'].includes(task.status)) throw new Error('只有失败或阻塞任务可以手动重试')
      if (task.blockReason === 'merge_conflict' || task.blockReason === 'verify_failed' || task.blockReason === 'merge_failed') {
        const result = await this._finalizeTask(project, task, { fromStatus: 'blocked', comment: '重试合并' })
        return result
      }
      task.retryCount = 0
      task.blockReason = ''
      task.lastFailureSummary = ''
      task.gate2Approved = true
      this._setStatus(project, task, 'ready', { actor: 'user', type: 'task_unblocked', message: '用户手动重试，重试计数清零并重新进入就绪', payload: { manualRetry: true } })
      this._resolveAlerts(project, a => a.taskId === task.id)
      await this._runScheduler(project)
      await this.persist()
      return { taskId: task.id, status: task.status }
    })
  }

  async _resolveBoxQuestion(project, question, answer, { auto = false, autonomy = null, now = null } = {}) {
    const clean = cleanString(answer)
    if (!clean) throw new Error('回复内容不能为空')
    const task = question.taskId ? project.tasks.find(t => t.id === question.taskId) : null
    question.status = 'answered'
    question.answer = clean
    question.answeredAt = this._iso(now ?? undefined)
    if (auto) {
      question.answeredBy = 'autonomy'
      question.auto = true
      question.autoAutonomy = true
    } else {
      this._userMessage(project, clean, 'answer')
    }
    if (!task) {
      await this.persist()
      return { questionId: question.id, answered: true, ...(auto ? { auto: true, autoAnswered: true } : {}) }
    }
    if (task.status !== 'blocked') {
      await this.persist()
      return { questionId: question.id, answered: true, note: '关联任务已不在阻塞状态', ...(auto ? { auto: true, autoAnswered: true } : {}) }
    }
    const milestones = auto ? (autonomy?.milestones || []) : []
    const info = auto
      ? this._autonomyInfo(project, milestones, { basis: `${autonomy?.basis || `task=${task.id} needs_input 自动裁决`}; question=${question.id}`, taskId: task.id })
      : null
    task.reworkFeedback = clean
    task.feedbackPending = true
    task.feedbackAuto = auto
    task.blockReason = ''
    if (auto) {
      task.autonomyNeedsInputAutoAnswers = (task.autonomyNeedsInputAutoAnswers || 0) + 1
      this._setStatus(project, task, 'ready', {
        actor: 'system', type: 'task_unblocked',
        message: `自主模式自动裁决协作框问题（第 ${task.autonomyNeedsInputAutoAnswers} 次）：${clean}`,
        payload: { questionId: question.id, answer: clean, auto: true, autonomy: info },
      })
      this._projectEvent(project, {
        type: 'box_question_auto_answered', actor: 'system', requirementId: task.requirementId,
        message: `自主模式自动裁决任务 ${task.id}「${task.title}」的待补充信息（第 ${task.autonomyNeedsInputAutoAnswers} 次）`,
        payload: { taskId: task.id, questionId: question.id, answer: clean, auto: true, autonomy: info },
      })
      this._recordAutonomyAudit(project, {
        action: 'box_question_auto_answered', task, milestones, questionId: question.id,
        basis: `${autonomy?.basis || `task=${task.id}`}; answer #${task.autonomyNeedsInputAutoAnswers}`,
        detail: { answer: clean, autoAnswers: task.autonomyNeedsInputAutoAnswers },
      })
    } else {
      this._setStatus(project, task, 'ready', { actor: 'user', type: 'task_unblocked', message: `用户回复协作框问题：${clean}`, payload: { questionId: question.id, answer: clean } })
    }
    this._resolveAlerts(project, a => a.taskId === task.id)
    await this._runScheduler(project)
    await this.persist()
    return { questionId: question.id, answered: true, ...(auto ? { auto: true, autoAnswered: true } : {}) }
  }

  async resolveBlockedQuestion({ projectId, taskId, answer }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (task.status !== 'blocked') throw new Error('任务不在阻塞状态')
      const question = project.questions.find(q => q.kind === 'box' && q.taskId === task.id && q.status === 'open')
      if (!question) throw new Error('该任务没有待回复的问题')
      return this._resolveBoxQuestion(project, question, answer)
    })
  }

  async cleanupWorktree({ projectId, taskId, confirm = false }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const task = this._task(project, taskId)
      if (!confirm) throw new Error('清理 worktree 需要二次确认')
      if (!task.worktreePath) return { taskId, removed: false, message: '该任务没有 worktree' }
      if (!TERMINAL.has(task.status)) throw new Error('只有已结束（已完成/已取消）的任务可以清理 worktree')
      if (!project.config.vcs.enabled || !this.git) throw new Error('版本管理未启用，没有可清理的 worktree')
      const result = await this.git.removeWorktree({ project, task })
      if (!result?.ok) throw new Error(`清理 worktree 失败（已保留）：${result?.error || '未知错误'}`)
      this._taskEvent(project, task, { type: 'worktree_removed', actor: 'user', message: `用户清理任务 worktree（分支 ${task.branch} 保留）` })
      task.worktreePath = ''
      await this.persist()
      return { taskId, removed: true, message: 'worktree 已清理（任务分支保留）' }
    })
  }

  async ackAlert({ projectId, alertId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const alert = project.alerts.find(a => a.id === alertId)
      if (!alert) throw new Error('提醒不存在')
      alert.ack = true
      alert.ackAt = this._iso()
      await this.persist()
      return { alertId }
    })
  }

  async saveMilestone(input = {}) {
    return this._enqueue(async () => {
      const { projectId, id = '', name, description = '', dueDate = null } = input || {}
      const project = this.getProject(projectId)
      const cleanName = cleanString(name)
      if (!cleanName) throw new Error('里程碑名称必填')
      const due = normalizeDateValue(dueDate)
      const hasStartAt = Boolean(input && Object.prototype.hasOwnProperty.call(input, 'startAt') && input.startAt !== undefined)
      const nextStartAt = hasStartAt ? normalizeLocalDateTime(input.startAt) : undefined
      const hasOffPeak = Boolean(input && Object.prototype.hasOwnProperty.call(input, 'offPeak') && input.offPeak !== undefined)
      if (hasOffPeak && typeof input.offPeak !== 'boolean') throw new Error('里程碑闲时开关必须为布尔值')
      let milestone = id ? project.milestones.find(m => m.id === id) : null
      if (id && !milestone) throw new Error('里程碑不存在')
      if (!milestone) {
        milestone = { id: this._nextId(project, 'milestone', 'M'), projectId: project.id, name: cleanName, description: '', dueDate: null, startAt: null, autonomyStoppedAt: null, offPeak: false }
        project.milestones.push(milestone)
      }
      const beforeStartAt = milestone.startAt || null
      const beforeOffPeak = milestone.offPeak === true
      milestone.name = cleanName
      milestone.description = typeof description === 'string' ? description.trim() : ''
      milestone.dueDate = due
      let startChanged = false
      let offPeakChanged = false
      if (hasStartAt && nextStartAt !== beforeStartAt) {
        milestone.startAt = nextStartAt
        // Changing/clearing the start time resets any explicit stop marker: the
        // new schedule governs (future → scheduled, past → active, null → off).
        milestone.autonomyStoppedAt = null
        startChanged = true
      }
      if (hasOffPeak && input.offPeak !== beforeOffPeak) {
        milestone.offPeak = input.offPeak
        // Changing the off-peak switch is a schedule change, just like startAt:
        // clear an explicit stop marker so the new schedule governs.
        milestone.autonomyStoppedAt = null
        offPeakChanged = true
      }
      if (!('startAt' in milestone)) milestone.startAt = null
      if (!('autonomyStoppedAt' in milestone)) milestone.autonomyStoppedAt = null
      if (typeof milestone.offPeak !== 'boolean') milestone.offPeak = false
      this._projectEvent(project, {
        type: 'milestone_saved', actor: 'user', message: `保存里程碑「${cleanName}」`,
        payload: { milestoneId: milestone.id, startAt: milestone.startAt || null, previousStartAt: beforeStartAt, startChanged, offPeak: milestone.offPeak, previousOffPeak: beforeOffPeak, offPeakChanged },
      })
      await this.persist()
      const hasOffPeakWork = project.milestones.some(m => m.offPeak === true) || project.tasks.some(t => t && t.status === 'paused' && t.offPeakPausedAt)
      if (this._milestoneAutonomy(project, milestone).active || hasOffPeakWork) await this._autonomyTick(project)
      return { milestoneId: milestone.id, startAt: milestone.startAt || null, autonomyStoppedAt: milestone.autonomyStoppedAt || null, offPeak: milestone.offPeak }
    })
  }

  /**
   * T-50: explicitly stop full autonomy for one milestone without clearing the
   * start time (the equivalent "停止自主" action). Idempotent; already-completed
   * automatic actions are not revoked. Changing/saving a different startAt
   * clears the stop marker and follows the new schedule.
   */
  async stopMilestoneAutonomy({ projectId, milestoneId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const milestone = project.milestones.find(m => m.id === milestoneId)
      if (!milestone) throw new Error('里程碑不存在')
      if (!milestone.startAt && !milestone.offPeak) throw new Error('里程碑未设置开始时间且未启用闲时，无需停止自主')
      if (!milestone.autonomyStoppedAt) {
        const before = this._milestoneAutonomy(project, milestone)
        milestone.autonomyStoppedAt = this._iso()
        this._projectEvent(project, {
          type: 'milestone_autonomy_stopped', actor: 'user',
          message: `用户停止里程碑「${milestone.name}」全面自主`,
          payload: { milestoneId: milestone.id, startAt: milestone.startAt, stoppedAt: milestone.autonomyStoppedAt, previousStatus: before.status },
        })
        await this.persist()
      }
      return { milestoneId: milestone.id, startAt: milestone.startAt, autonomyStoppedAt: milestone.autonomyStoppedAt, autonomyActive: false, offPeak: milestone.offPeak === true }
    })
  }

  async deleteMilestone({ projectId, milestoneId }) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const milestone = project.milestones.find(m => m.id === milestoneId)
      if (!milestone) throw new Error('里程碑不存在')
      project.milestones = project.milestones.filter(m => m.id !== milestoneId)
      for (const task of project.tasks) if (task.milestoneId === milestoneId) task.milestoneId = null
      this._projectEvent(project, { type: 'milestone_deleted', actor: 'user', message: `删除里程碑「${milestone.name}」（相关任务的里程碑字段已清空）`, payload: { milestoneId } })
      await this.persist()
      if (project.tasks.some(t => t && t.status === 'paused' && t.offPeakPausedAt)) await this._autonomyTick(project)
      return { milestoneId }
    })
  }

  // ------------------------------------------------------------- T-50 milestone start/autonomy

  _milestoneAutonomy(project, milestone, now = null) {
    const current = now ?? this.now()
    const offPeak = getOffPeakState(current, project?.config?.offPeak?.custom)
    const base = {
      milestoneId: milestone?.id || null,
      milestoneName: milestone?.name || '',
      startAt: milestone?.startAt || null,
      startAtMs: null,
      stoppedAt: milestone?.autonomyStoppedAt || null,
      offPeak: milestone?.offPeak === true,
      offPeakActive: offPeak.active,
      offPeakPhase: offPeak.phase,
      offPeakSchedule: offPeak.summary,
      localTime: offPeak.localTime,
      nextOffPeakStartAt: offPeak.nextOffPeakStartAt,
      nextOffPeakEndAt: offPeak.nextOffPeakEndAt,
      active: false,
      reached: false,
      status: 'disabled',
      reason: 'no_milestone',
    }
    if (!milestone) return base
    const offPeakEnabled = milestone.offPeak === true
    if (!milestone.startAt && !offPeakEnabled) return { ...base, reason: 'no_start_at' }
    let startMs = null
    if (milestone.startAt) {
      startMs = localDateTimeToMs(milestone.startAt)
      if (startMs === null) return { ...base, status: 'invalid', reason: 'invalid_start_at' }
    }
    const reached = startMs === null ? true : current >= startMs
    if (milestone.autonomyStoppedAt) return { ...base, startAtMs: startMs, reached, status: 'stopped', reason: 'stopped' }
    if (!reached) return { ...base, startAtMs: startMs, reached: false, status: 'scheduled', reason: 'not_reached' }
    if (offPeakEnabled && !offPeak.active) {
      return { ...base, startAtMs: startMs, reached: true, status: 'scheduled', reason: 'outside_off_peak', offPeakActive: false }
    }
    return { ...base, startAtMs: startMs, reached: true, status: 'active', active: true, reason: '' }
  }

  _milestoneView(project, milestone, now = null) {
    const current = now ?? this.now()
    const autonomy = this._milestoneAutonomy(project, milestone, current)
    const offPeak = getOffPeakState(current, project?.config?.offPeak?.custom)
    return {
      ...clone(milestone),
      startAt: milestone.startAt || null,
      autonomyStoppedAt: milestone.autonomyStoppedAt || null,
      offPeak: milestone.offPeak === true,
      autonomyStatus: autonomy.status,
      autonomyActive: autonomy.active,
      autonomyReached: autonomy.reached,
      autonomyReason: autonomy.reason,
      offPeakActive: offPeak.active,
      offPeakPhase: offPeak.phase,
      offPeakNextStartAt: offPeak.nextOffPeakStartAt,
      offPeakNextEndAt: offPeak.nextOffPeakEndAt,
      offPeakPausedTaskCount: (project?.tasks || []).filter(t => t && t.milestoneId === milestone.id && t.status === 'paused' && t.offPeakPausedAt).length,
    }
  }

  _taskAutonomy(project, task, now = null) {
    const offPeak = getOffPeakState(now ?? this.now(), project?.config?.offPeak?.custom)
    const empty = {
      milestoneId: null, milestoneName: '', startAt: null, startAtMs: null, stoppedAt: null,
      offPeak: false, offPeakActive: offPeak.active, offPeakPhase: offPeak.phase,
      localTime: offPeak.localTime, nextOffPeakStartAt: offPeak.nextOffPeakStartAt, nextOffPeakEndAt: offPeak.nextOffPeakEndAt,
      active: false, reached: false, status: 'disabled', reason: 'no_milestone',
    }
    if (!task?.milestoneId) {
      return empty
    }
    const milestone = project.milestones.find(m => m.id === task.milestoneId) || null
    if (!milestone) {
      return { ...empty, milestoneId: task.milestoneId, milestoneName: task.milestoneName || '', reason: 'missing_milestone' }
    }
    return this._milestoneAutonomy(project, milestone, now)
  }

  _autonomyInfo(project, milestones, { basis = '', planId = '', taskId = '' } = {}) {
    const list = [...new Map((Array.isArray(milestones) ? milestones : []).filter(Boolean).map(m => [m.id, m])).values()]
    const singleOffPeak = list.length === 1 ? list[0].offPeak === true : undefined
    return {
      auto: true,
      autonomous: true,
      milestoneId: list.length === 1 ? list[0].id : null,
      milestoneName: list.map(m => m.name || '').filter(Boolean).join('、'),
      startAt: list.length === 1 ? (list[0].startAt || null) : null,
      ...(singleOffPeak !== undefined ? { offPeak: singleOffPeak } : {}),
      milestones: list.map(m => ({ id: m.id, name: m.name || '', startAt: m.startAt || null, offPeak: m.offPeak === true })),
      basis: cleanString(basis),
      ...(planId ? { planId } : {}),
      ...(taskId ? { taskId } : {}),
    }
  }

  _recordAutonomyAudit(project, { action, task = null, milestones = [], planId = '', questionId = '', approval = null, basis = '', detail = null, at = null } = {}) {
    if (!Array.isArray(project.autonomyAudit)) project.autonomyAudit = []
    const list = [...new Map((Array.isArray(milestones) ? milestones : []).filter(Boolean).map(m => [m.id, m])).values()]
    const entry = {
      id: this._nextId(project, 'autonomyAudit', 'AU'),
      at: iso(at ?? this.now()),
      auto: true,
      autonomous: true,
      action,
      milestoneId: list.length === 1 ? list[0].id : null,
      milestoneName: list.map(m => m.name || '').filter(Boolean).join('、'),
      startAt: list.length === 1 ? (list[0].startAt || null) : null,
      offPeak: list.length === 1 ? list[0].offPeak === true : false,
      milestones: list.map(m => ({ id: m.id, name: m.name || '', startAt: m.startAt || null, offPeak: m.offPeak === true })),
      taskId: task?.id || null,
      taskTitle: task?.title || '',
      planId: planId || null,
      questionId: questionId || null,
      approval: approval ? clone(approval) : null,
      basis: cleanString(basis),
      detail: detail ? clone(detail) : null,
    }
    project.autonomyAudit.push(entry)
    if (project.autonomyAudit.length > AUTONOMY_LIMITS.auditMax) project.autonomyAudit.splice(0, project.autonomyAudit.length - AUTONOMY_LIMITS.auditMax)
    return entry
  }

  /** Audit basis for a milestone autonomy action (startAt and/or off-peak). */
  _autonomyBasis(auto, prefix = '') {
    if (!auto) return cleanString(prefix)
    const timing = auto.offPeak
      ? `里程碑「${auto.milestoneName || ''}」闲时时段（${auto.offPeakSchedule || OFF_PEAK_SCHEDULE.summary}）${auto.startAt ? `且开始时间 ${auto.startAt} 已到` : ''}`
      : `里程碑「${auto.milestoneName || ''}」开始时间 ${auto.startAt || ''} 已到`
    return [cleanString(prefix), timing].filter(Boolean).join('；')
  }

  _milestoneDispatchHold(project, task, now = null) {
    if (!task?.milestoneId) return ''
    const milestone = project.milestones.find(m => m.id === task.milestoneId)
    if (!milestone) return ''
    const current = now ?? this.now()
    if (milestone.startAt) {
      const startMs = localDateTimeToMs(milestone.startAt)
      if (startMs !== null && current < startMs) {
        return `等待里程碑「${milestone.name}」开始时间（${milestone.startAt}）到达后再派发`
      }
    }
    if (milestone.offPeak === true && !milestone.autonomyStoppedAt) {
      const window = getOffPeakState(current, project?.config?.offPeak?.custom)
      if (!window.active) {
        return `等待闲时时段（${window.summary}；当前北京时间 ${window.localTime} 为峰值时段）后再派发`
      }
    }
    return ''
  }

  _planAutonomyScope(project, plan, now = null) {
    const tasks = Array.isArray(plan?.tasks) ? plan.tasks : []
    if (!tasks.length) return null
    const milestones = new Map()
    for (const pt of tasks) {
      const name = cleanString(pt?.milestone)
      if (!name) return null
      const milestone = project.milestones.find(m => m.name === name)
      if (!milestone) return null
      if (!this._milestoneAutonomy(project, milestone, now).active) return null
      milestones.set(milestone.id, milestone)
    }
    return {
      milestones: [...milestones.values()],
      tasks: [],
      requirementId: plan.requirementId || null,
      planId: plan.id || null,
      basis: `plan=${plan.id || ''} 所有任务均属于已到开始时间/当前闲时的自主里程碑`,
    }
  }

  _requirementAutonomyScope(project, requirementId, now = null) {
    const rid = cleanString(requirementId)
    if (!rid) return null
    const tasks = project.tasks.filter(t => t && t.requirementId === rid && t.status !== 'cancelled')
    if (!tasks.length) return null
    const milestones = new Map()
    for (const task of tasks) {
      const auto = this._taskAutonomy(project, task, now)
      if (!auto.active) return null
      const milestone = project.milestones.find(m => m.id === auto.milestoneId)
      if (!milestone) return null
      milestones.set(milestone.id, milestone)
    }
    return { milestones: [...milestones.values()], tasks, requirementId: rid, planId: null, basis: `requirement=${rid} 所有任务均属于已到开始时间/当前闲时的自主里程碑` }
  }

  _projectAutonomyScope(project, now = null) {
    const tasks = project.tasks.filter(t => t && !['done', 'cancelled'].includes(t.status) && this._taskAutonomy(project, t, now).active)
    if (!tasks.length) return null
    const milestones = new Map()
    for (const task of tasks) {
      const auto = this._taskAutonomy(project, task, now)
      const milestone = project.milestones.find(m => m.id === auto.milestoneId)
      if (milestone) milestones.set(milestone.id, milestone)
    }
    return { milestones: [...milestones.values()], tasks, requirementId: null, planId: null, basis: '存在已到开始时间的自主里程碑任务' }
  }

  _stewardQuestionAutonomyScope(project, { requirementId = '', pendingPlan = null } = {}, now = null) {
    if (pendingPlan) {
      const scope = this._planAutonomyScope(project, pendingPlan, now)
      if (!scope) return null
      return { ...scope, planId: pendingPlan.id, requirementId: pendingPlan.requirementId || null, basis: `pending plan=${pendingPlan.id} 全部任务属于已到开始时间的自主里程碑；${scope.basis}` }
    }
    const rid = cleanString(requirementId)
    if (rid) return this._requirementAutonomyScope(project, rid, now)
    return this._projectAutonomyScope(project, now)
  }

  _questionAutonomyScope(project, question, now = null) {
    if (!question) return null
    if (question.kind === 'box') {
      const task = project.tasks.find(t => t.id === question.taskId) || null
      if (!task) return null
      const auto = this._taskAutonomy(project, task, now)
      if (!auto.active) return null
      const milestone = project.milestones.find(m => m.id === auto.milestoneId)
      return {
        milestones: milestone ? [milestone] : [],
        tasks: [task],
        requirementId: task.requirementId || question.requirementId || null,
        planId: null,
        basis: `task=${task.id} 属于已到开始时间的自主里程碑`,
      }
    }
    const rid = cleanString(question.requirementId)
    const pendingPlan = project.plans.filter(p => p.status === 'pending').find(p => !rid || p.requirementId === rid) || null
    return this._stewardQuestionAutonomyScope(project, { requirementId: rid, pendingPlan }, now)
  }

  _taskAutonomyInfo(project, task, now = null, basis = '') {
    const auto = this._taskAutonomy(project, task, now)
    if (!auto.active) return null
    const milestone = project.milestones.find(m => m.id === auto.milestoneId)
    return this._autonomyInfo(project, milestone ? [milestone] : [], { basis: basis || this._autonomyBasis(auto, `task=${task.id}`), taskId: task.id })
  }

  _autoGate2AutonomousTasks(project, now = null) {
    if (!project || project.archivedAt) return []
    if (project.config.gates.startConfirmMode !== 'task') return []
    const current = now ?? this.now()
    const approved = []
    for (const task of project.tasks) {
      if (task.gate2Approved) continue
      if (!['ready', 'failed'].includes(task.status)) continue
      const auto = this._taskAutonomy(project, task, current)
      if (!auto.active) continue
      const milestone = project.milestones.find(m => m.id === auto.milestoneId)
      const info = this._autonomyInfo(project, milestone ? [milestone] : [], { basis: this._autonomyBasis(auto, 'gate2 自动通过'), taskId: task.id })
      const review = this._computeTaskOverlap(project, task)
      // Auto-allow overlap/duplicate prompts in autonomy scope, keeping the same review/acknowledgement trail.
      const decision = this._enforceOverlapReview(review, { allowOverlap: true, allowDuplicate: true })
      task.gate2Approved = true
      task.overlapReview = {
        stage: 'gate2',
        checkedAt: decision.checkedAt,
        allowOverlap: decision.allowOverlap,
        allowDuplicate: decision.allowDuplicate,
        internal: clone(decision.internal),
        external: clone(decision.external),
      }
      this._taskEvent(project, task, {
        type: 'gate2_confirmed', actor: 'system',
        message: `自主模式自动确认开工（里程碑「${auto.milestoneName}」已到开始时间）`,
        payload: { auto: true, autonomy: info, allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, overlapInternal: decision.internal.length, overlapExternal: decision.external.length },
      })
      this._recordAutonomyAudit(project, {
        action: 'gate2_confirmed', task, milestones: info.milestones, basis: info.basis,
        detail: { allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, overlapInternal: decision.internal.length, overlapExternal: decision.external.length },
      })
      if (decision.internal.length || decision.external.length) {
        this._projectEvent(project, {
          type: 'overlap_acknowledged', actor: 'system', requirementId: task.requirementId,
          message: `任务 ${task.id} 自主模式自动确认开工时自动放行重叠：内部影响范围 ${decision.internal.length} 项、历史/账本可能重复 ${decision.external.length} 项（允许重叠=${decision.allowOverlap}，已核实重复继续=${decision.allowDuplicate}）`,
          payload: { taskId: task.id, allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, internal: decision.internal, external: decision.external, auto: true, autonomy: info },
        })
        this._recordAutonomyAudit(project, {
          action: 'overlap_acknowledged', task, milestones: info.milestones,
          basis: `${info.basis}; 自动放行 gate2 重叠提示`,
          detail: { stage: 'gate2', allowOverlap: decision.allowOverlap, allowDuplicate: decision.allowDuplicate, internal: decision.internal.length, external: decision.external.length },
        })
      }
      approved.push(task.id)
    }
    return approved
  }

  _markAutonomyUnresolved(project, { question = null, task = null, planId = '', milestones = [], basis = '', detail = null, key = '' } = {}) {
    const at = this._iso()
    if (question) {
      question.autonomyUnresolvedAt = at
      question.autoUnresolved = true
    }
    const info = this._autonomyInfo(project, milestones, { basis, planId, taskId: task?.id || '' })
    this._recordAutonomyAudit(project, { action: 'autonomy_unresolved', task, questionId: question?.id || '', planId: planId || '', milestones, basis, detail })
    this._projectEvent(project, {
      type: 'autonomy_unresolved', actor: 'system',
      requirementId: question?.requirementId || task?.requirementId || null,
      message: `全面自主模式无法自动解决：${basis}`,
      payload: { taskId: task?.id || null, questionId: question?.id || null, planId: planId || null, auto: true, autonomy: info, detail },
    })
    this._raiseAlert(project, {
      key: key || `autonomy_unresolved:${question?.id || task?.id || planId || 'unknown'}`,
      level: 'error', kind: 'autonomy_unresolved', taskId: task?.id || null,
      requirementId: question?.requirementId || task?.requirementId || null,
      message: `全面自主模式无法自动解决：${basis}。已保留待处理/阻塞并提醒用户。`,
    })
  }

  async _autoAnswerStewardQuestion(project, question, scope, { promptSteward = false, now = null } = {}) {
    const answer = AUTONOMY_ANSWERS.steward
    question.status = 'answered'
    question.answer = answer
    question.answeredAt = this._iso(now ?? undefined)
    question.answeredBy = 'autonomy'
    question.auto = true
    question.autoAutonomy = true
    const info = this._autonomyInfo(project, scope?.milestones || [], {
      basis: scope?.basis || `steward question=${question.id}`,
      planId: scope?.planId || '',
    })
    this._projectEvent(project, {
      type: 'question_auto_answered', actor: 'system', requirementId: question.requirementId || scope?.requirementId || null,
      message: `自主模式自动裁决管家提问 ${question.id}：由管家自行决定并继续`,
      payload: { questionId: question.id, answer, auto: true, autonomy: info },
    })
    this._recordAutonomyAudit(project, {
      action: 'steward_question_auto_answered', milestones: scope?.milestones || [], planId: scope?.planId || '',
      questionId: question.id, basis: `${scope?.basis || 'autonomy'}; question=${question.id}`,
      detail: { answer, text: question.text || '', options: question.options || [] },
    })
    if (promptSteward) {
      const res = await this._promptSteward(project, buildAutonomyDecisionPrompt({ question, scope }), { requirementId: question.requirementId || scope?.requirementId || null })
      if (res && res.ok === false) {
        this._markAutonomyUnresolved(project, {
          question, milestones: scope?.milestones || [], planId: scope?.planId || '',
          basis: `自主模式无法通知管家继续：${res.error || '管家会话不可用'}`,
          detail: { error: res.error || '' },
          key: `autonomy_unresolved:steward-prompt:${question.id}`,
        })
      }
    }
    await this.persist()
    return answer
  }

  async _autoAnswerOpenQuestions(project, now = null) {
    const current = now ?? this.now()
    const openQuestions = project.questions.filter(q => q && q.status === 'open')
    for (const question of openQuestions) {
      if (question.autonomyUnresolvedAt) continue
      if (question.kind === 'steward') {
        const scope = this._questionAutonomyScope(project, question, current)
        if (!scope) continue
        if (!question.requirementId && scope.requirementId) question.requirementId = scope.requirementId
        const autoCount = project.questions.filter(item => item && item.kind === 'steward' && item.autoAutonomy === true && (item.requirementId || '') === (question.requirementId || '')).length
        if (autoCount >= AUTONOMY_LIMITS.maxStewardQuestionAutoAnswers) {
          this._markAutonomyUnresolved(project, {
            question, milestones: scope.milestones, planId: scope.planId || '',
            basis: `管家提问自动裁决已达上限（${AUTONOMY_LIMITS.maxStewardQuestionAutoAnswers}），无法自动解决：${question.text || ''}`,
            key: `autonomy_unresolved:steward:${question.id}`,
          })
          continue
        }
        await this._autoAnswerStewardQuestion(project, question, scope, { promptSteward: true, now: current })
        continue
      }
      if (question.kind === 'box') {
        const task = project.tasks.find(t => t.id === question.taskId)
        if (!task || task.status !== 'blocked' || task.blockReason !== 'needs_input') continue
        const auto = this._taskAutonomy(project, task, current)
        if (!auto.active) continue
        const milestone = project.milestones.find(m => m.id === auto.milestoneId)
        const scope = { milestones: milestone ? [milestone] : [], tasks: [task], requirementId: task.requirementId || null, basis: `task=${task.id} 属于已到开始时间的自主里程碑` }
        if ((task.autonomyNeedsInputAutoAnswers || 0) >= AUTONOMY_LIMITS.maxNeedsInputAutoAnswers) {
          this._markAutonomyUnresolved(project, {
            question, task, milestones: scope.milestones,
            basis: `任务 ${task.id} 连续需要补充信息，自主自动裁决已达上限（${AUTONOMY_LIMITS.maxNeedsInputAutoAnswers} 次）仍无法自动解决`,
            key: `autonomy_unresolved:box:${task.id}`,
          })
          continue
        }
        await this._resolveBoxQuestion(project, question, AUTONOMY_ANSWERS.box, { auto: true, autonomy: scope, now: current })
      }
    }
  }

  /**
   * T-3: pause running tasks at the peak-hour boundary and resume peak-paused
   * tasks in the next off-peak window. Only off-peak-enabled milestones are
   * touched; manual start/cancel/acceptance paths stay unchanged.
   */
  async _syncOffPeakTasks(project, now = null) {
    const current = now ?? this.now()
    const window = getOffPeakState(current, project?.config?.offPeak?.custom)
    const paused = []
    const resumed = []
    if (!window.active) {
      for (const task of project.tasks) {
        if (!task || task.status !== 'running') continue
        const milestone = project.milestones.find(m => m.id === task.milestoneId)
        if (!milestone || milestone.offPeak !== true || milestone.autonomyStoppedAt) continue
        await this._pauseOffPeakTask(project, task, milestone, current, window)
        paused.push(task.id)
      }
    }
    for (const task of project.tasks) {
      if (!task || task.status !== 'paused' || !task.offPeakPausedAt) continue
      const milestone = project.milestones.find(m => m.id === task.milestoneId) || null
      if (milestone && milestone.autonomyStoppedAt) continue
      if (milestone && milestone.offPeak === true && !window.active) continue
      if (milestone && milestone.startAt) {
        const startMs = localDateTimeToMs(milestone.startAt)
        if (startMs === null || current < startMs) continue
      }
      const ok = await this._resumeOffPeakTask(project, task, milestone, current, window)
      if (ok) resumed.push(task.id)
    }
    return { paused, resumed, changed: paused.length > 0 || resumed.length > 0 }
  }

  async _pauseOffPeakTask(project, task, milestone, now, window = getOffPeakState(now, project?.config?.offPeak?.custom)) {
    const box = this._box(project, task.boxId)
    if (box && this.deps.cancelAgent) {
      try { await this.deps.cancelAgent(box.sessionId, { taskId: task.id, reason: 'off_peak_peak' }) } catch { /* best effort: state pause still preserves progress */ }
    }
    const pausedAt = this._iso(now)
    const nextOffPeakAt = window.nextOffPeakStartAt
    task.offPeakPausedAt = pausedAt
    task.offPeakResumeAt = nextOffPeakAt
    const info = this._autonomyInfo(project, [milestone], {
      basis: `task=${task.id} 属于启用闲时的里程碑「${milestone.name}」；当前为峰值时段，自动暂停，下一闲时自动恢复（${window.summary}）`,
      taskId: task.id,
    })
    this._setStatus(project, task, 'paused', {
      actor: 'system', type: 'task_paused_off_peak',
      message: `峰值时段自动暂停任务 ${task.id}：保留进度与分支/worktree，下一闲时自动恢复`,
      payload: {
        auto: true, autoPause: true, reason: 'peak_hour', phase: 'peak', localTime: window.localTime,
        pausedAt, nextOffPeakAt, attempt: task.currentAttempt, autonomy: info,
      },
    })
    task.holdReason = `峰值时段已自动暂停；下一闲时自动恢复（${window.summary}）`
    this._recordAutonomyAudit(project, {
      action: 'task_paused_off_peak', task, milestones: [milestone],
      basis: info.basis,
      detail: { phase: 'peak', localTime: window.localTime, pausedAt, nextOffPeakAt, attempt: task.currentAttempt, boxId: task.boxId, boxName: box?.name || '' },
      at: now,
    })
    this._taskEvent(project, task, {
      type: 'off_peak_paused', actor: 'system',
      message: `闲时引擎在峰值时段自动暂停任务（保留原 attempt=${task.currentAttempt}）`,
      payload: { auto: true, pausedAt, nextOffPeakAt, autonomy: info },
    })
  }

  async _resumeOffPeakTask(project, task, milestone, now, window = getOffPeakState(now, project?.config?.offPeak?.custom)) {
    const box = this._box(project, task.boxId)
    let holdReason = ''
    if (!box) holdReason = '协作框不存在或已解绑'
    else if (box.unboundAt) holdReason = '协作框已解绑'
    else if (!box.stewardControllable) holdReason = '未授权管家操控（请在协作框设置中勾选“允许管家操控”）'
    else if (!box.responsibilities?.trim() || !box.scopePaths?.length) holdReason = '协作框分工不完整（职责说明与负责范围必填）'
    else if (box.paused) holdReason = '协作框已暂停派发'
    if (!holdReason) {
      let exists = true
      try { exists = this.deps.sessionExists ? await this.deps.sessionExists(box.sessionId) : true } catch { exists = false }
      if (!exists) holdReason = '协作框会话不可用（已删除或无法访问），请重新绑定或改派'
    }
    if (!holdReason && project.tasks.some(t => t && t.id !== task.id && t.boxId === box.id && t.status === 'running')) {
      holdReason = '协作框正在执行其他任务，等待闲时恢复'
    }
    if (holdReason) {
      if (task.holdReason !== holdReason) {
        task.holdReason = holdReason
        task.updatedAt = this._iso(now)
      }
      return false
    }
    const attempt = task.currentAttempt || task.dispatchCount || 1
    const resumeCount = (task.offPeakResumeCount || 0) + 1
    const resumedAt = this._iso(now)
    const previousOffPeakPausedAt = task.offPeakPausedAt || null
    const basis = milestone
      ? this._autonomyBasis(this._milestoneAutonomy(project, milestone, now), `task=${task.id} 属于启用闲时的里程碑「${milestone.name}」`)
      : `task=${task.id} 闲时时段到达，自动恢复执行`
    const info = this._autonomyInfo(project, milestone ? [milestone] : [], { basis, taskId: task.id })
    task.offPeakResumeCount = resumeCount
    task.offPeakPausedAt = null
    task.offPeakResumeAt = null
    task.holdReason = ''
    this._setStatus(project, task, 'running', {
      actor: 'system', type: 'task_resumed_off_peak',
      message: `闲时时段到达，自动恢复任务 ${task.id} 继续执行（保留原 attempt=${attempt}）`,
      payload: {
        auto: true, autoResume: true, attempt, resumeCount, phase: 'off_peak',
        localTime: window.localTime, resumedAt, resumedAtLocal: window.localTime, autonomy: info,
      },
    })
    const prompt = buildOffPeakResumePrompt({ project, task, box, window })
    try {
      if (!this.deps.dispatch) throw new Error('宿主未提供会话投递能力')
      const res = await this.deps.dispatch({ projectId: project.id, taskId: task.id, sessionId: box.sessionId, prompt, role: 'box', boxId: box.id })
      if (res?.expertName) task.expertName = res.expertName
    } catch (error) {
      task.dispatchError = errText(error)
      task.blockReason = 'dispatch_failed'
      this._setStatus(project, task, 'blocked', { actor: 'system', type: 'task_blocked', message: `闲时恢复派发失败：${errText(error)}`, payload: { error: errText(error), reason: 'dispatch_failed', auto: true, attempt } })
      this._raiseAlert(project, { key: `dispatch_failed:${task.id}`, level: 'error', kind: 'dispatch_failed', taskId: task.id, boxId: box.id, message: `任务 ${task.id}「${task.title}」闲时恢复派发失败：${errText(error)}` })
      return false
    }
    this._recordAutonomyAudit(project, {
      action: 'task_resumed_off_peak', task, milestones: milestone ? [milestone] : [],
      basis: info.basis,
      detail: { phase: 'off_peak', localTime: window.localTime, resumedAt, attempt, resumeCount, boxId: box.id, boxName: box.name, previousOffPeakPausedAt },
      at: now,
    })
    return true
  }

  async _autonomyTick(project, now = null) {
    const empty = { plans: [], accepted: [], questions: [], offPeakPaused: [], offPeakResumed: [] }
    if (!project || project.archivedAt) return empty
    const current = now ?? this.now()
    const offPeak = await this._syncOffPeakTasks(project, current)
    const activeMilestones = project.milestones.filter(m => this._milestoneAutonomy(project, m, current).active)
    const result = { plans: [], accepted: [], questions: [], offPeakPaused: offPeak.paused, offPeakResumed: offPeak.resumed }
    if (!activeMilestones.length) {
      if (offPeak.changed) await this.persist()
      return result
    }
    // 1) Auto-confirm pending plans fully scoped to active autonomous milestones.
    for (const plan of project.plans.filter(p => p && p.status === 'pending')) {
      if (plan.autonomyUnresolvedAt) continue
      const scope = this._planAutonomyScope(project, plan, current)
      if (!scope) continue
      try {
        await this._confirmPlanInPlace(project, plan, { allowOverlap: true, allowDuplicate: true, autonomy: scope })
        result.plans.push(plan.id)
      } catch (error) {
        plan.autonomyUnresolvedAt = this._iso(current)
        this._markAutonomyUnresolved(project, {
          planId: plan.id, milestones: scope.milestones,
          basis: `方案 ${plan.id} 无法自动确认：${errText(error)}`,
          detail: { planId: plan.id, error: errText(error) },
          key: `autonomy_unresolved:plan:${plan.id}`,
        })
      }
    }
    // 2) Auto-answer open steward/box questions in scope.
    await this._autoAnswerOpenQuestions(project, current)
    // 3) Auto-accept review tasks (global autoApprove or autonomy scope).
    result.accepted = await this._autoAcceptReviewTasks(project, current)
    // 4) Auto gate2 and dispatch are handled by the scheduler below (time gate aware).
    await this._runScheduler(project)
    await this.persist()
    result.questions = project.questions.filter(q => q && q.autoAutonomy === true).map(q => q.id)
    return result
  }

  // ------------------------------------------------------------- scheduler

  _depsState(project, task) {
    const pending = []
    for (const depId of task.dependencies || []) {
      const dep = project.tasks.find(t => t.id === depId)
      if (!dep) pending.push({ id: depId, title: '(缺失的任务)', status: 'missing' })
      else if (dep.status !== 'done') pending.push({ id: dep.id, title: dep.title, status: dep.status })
    }
    return {
      ok: pending.length === 0,
      pending,
      reason: pending.length ? `等待前置任务：${pending.map(d => `${d.id}「${d.title}」(${d.status})`).join('、')}` : '',
    }
  }

  async _refreshReady(project) {
    for (const task of project.tasks) {
      if (task.status !== 'todo') continue
      const depsState = this._depsState(project, task)
      if (depsState.ok) {
        this._setStatus(project, task, 'ready', { actor: 'system', type: 'task_ready', message: '前置依赖已全部完成，进入就绪' })
      }
    }
  }

  _boxHoldReason(project, box, availability) {
    if (!box) return '协作框不存在或已解绑'
    if (box.unboundAt) return '协作框已解绑'
    if (!box.stewardControllable) return '未授权管家操控（请在协作框设置中勾选“允许管家操控”）'
    if (!box.responsibilities?.trim() || !box.scopePaths?.length) return '协作框分工不完整（职责说明与负责范围必填）'
    if (box.paused) return '协作框已暂停派发'
    if (availability?.get(box.sessionId) === false) return '协作框会话不可用（已删除或无法访问），请重新绑定或改派'
    return ''
  }

  _sortCandidates(project, tasks) {
    const bySort = project.config.board.sortBy
    const deadlineValue = t => (t.deadline ? Date.parse(t.deadline) : Number.MAX_SAFE_INTEGER)
    return [...tasks].sort((a, b) => {
      if (bySort === 'deadline') {
        if (deadlineValue(a) !== deadlineValue(b)) return deadlineValue(a) - deadlineValue(b)
        if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
      } else {
        if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
        if (deadlineValue(a) !== deadlineValue(b)) return deadlineValue(a) - deadlineValue(b)
      }
      return Date.parse(a.createdAt) - Date.parse(b.createdAt)
    })
  }

  async _runScheduler(project) {
    if (project.archivedAt) return
    await this._refreshReady(project)
    const now = this.now()
    // T-50: gate-2 auto-approval for tasks under an active autonomous milestone.
    this._autoGate2AutonomousTasks(project, now)
    const maxRetries = project.config.retry.max
    for (const task of project.tasks) {
      if (task.status === 'failed' && task.retryCount >= maxRetries) {
        task.blockReason = 'retry_exhausted'
        this._setStatus(project, task, 'blocked', { actor: 'steward', type: 'task_blocked', message: `失败重试已达上限（${maxRetries} 次），进入阻塞`, payload: { reason: 'retry_exhausted' } })
        this._raiseAlert(project, { key: `retry_exhausted:${task.id}`, level: 'error', kind: 'retry_exhausted', taskId: task.id, message: `任务 ${task.id}「${task.title}」连续失败 ${maxRetries} 次，已阻塞，请解除、改派或取消` })
      }
    }
    // A failed task whose dependencies regressed cannot run.
    for (const task of project.tasks) {
      if (task.status === 'failed') {
        const depsState = this._depsState(project, task)
        if (!depsState.ok) {
          task.holdReason = depsState.reason
          this._setStatus(project, task, 'ready', { actor: 'system', type: 'task_updated', message: `依赖未满足，退回就绪等待：${depsState.reason}` })
        }
      }
    }
    const candidates = this._sortCandidates(project, project.tasks.filter(t => {
      if (t.status === 'ready' && t.gate2Approved) return true
      if (t.status === 'failed' && t.gate2Approved && t.retryCount < maxRetries) return true
      return false
    }))
    if (!candidates.length) return
    const availability = new Map()
    for (const box of project.boxes) {
      if (availability.has(box.sessionId)) continue
      let exists = true
      try { exists = this.deps.sessionExists ? await this.deps.sessionExists(box.sessionId) : true } catch { exists = false }
      availability.set(box.sessionId, Boolean(exists))
    }
    let runningCount = project.tasks.filter(t => t.status === 'running').length
    const maxParallel = project.config.parallel.max

    for (const task of candidates) {
      const box = this._box(project, task.boxId)
      // T-50: milestone start time gate — even when deps/gate are satisfied,
      // tasks under a milestone whose startAt has not arrived must not dispatch.
      const milestoneHold = this._milestoneDispatchHold(project, task, now)
      if (milestoneHold) {
        if (task.holdReason !== milestoneHold) {
          task.holdReason = milestoneHold
          task.updatedAt = this._iso(now)
        }
        continue
      }
      const hold = this._boxHoldReason(project, box, availability)
      if (hold) {
        if (task.holdReason !== hold) {
          task.holdReason = hold
          task.updatedAt = this._iso()
        }
        continue
      }
      const boxBusy = project.tasks.some(t => t.boxId === box.id && t.status === 'running')
      if (boxBusy) {
        if (task.holdReason) task.holdReason = ''
        continue
      }
      if (maxParallel > 0 && runningCount >= maxParallel) break
      // Re-evaluate dependencies at dispatch time.
      const depsState = this._depsState(project, task)
      if (!depsState.ok) {
        task.holdReason = depsState.reason
        continue
      }
      if (project.config.vcs.enabled && this.git) {
        try {
          const info = await this.git.ensureTaskWorktree({ project, task })
          if (info.worktreePath !== task.worktreePath || info.branch !== task.branch) {
            task.worktreePath = info.worktreePath
            task.branch = info.branch
            this._taskEvent(project, task, { type: 'branch_created', actor: 'steward', message: `创建/复用任务 worktree：${info.worktreePath}（分支 ${info.branch}）`, payload: { worktreePath: info.worktreePath, branch: info.branch, created: Boolean(info.created) } })
          }
        } catch (error) {
          const reason = `创建任务 worktree 失败：${errText(error)}`
          task.holdReason = reason
          this._raiseAlert(project, { key: `worktree_failed:${task.id}`, level: 'error', kind: 'worktree_failed', taskId: task.id, message: `任务 ${task.id}「${task.title}」${reason}` })
          continue
        }
      }
      const from = task.status
      const isRetry = from === 'failed'
      const isRework = Boolean(task.feedbackPending) || (task.reworkRound > 0 && task.lastDispatchedReworkRound !== task.reworkRound)
      if (isRetry) {
        task.retryCount += 1
        this._taskEvent(project, task, { type: 'retry_scheduled', actor: 'steward', message: `自动重试（第 ${task.retryCount}/${maxRetries} 次）`, payload: { retryCount: task.retryCount, max: maxRetries, failure: task.lastFailureSummary } })
      }
      task.holdReason = ''
      task.dispatchCount += 1
      task.currentAttempt = task.dispatchCount
      task.lastDispatchAt = this._iso()
      task.lastDispatchedReworkRound = task.reworkRound
      const prompt = buildDispatchPrompt({ project, task, box, isRetry, isRework })
      const autonomyAtDispatch = this._taskAutonomy(project, task, now)
      const dispatchMilestone = autonomyAtDispatch.active ? project.milestones.find(m => m.id === autonomyAtDispatch.milestoneId) : null
      const dispatchAutonomyInfo = autonomyAtDispatch.active
        ? this._autonomyInfo(project, dispatchMilestone ? [dispatchMilestone] : [], { basis: this._autonomyBasis(autonomyAtDispatch, `task=${task.id}；依赖满足且协作框可用，自动派发`), taskId: task.id })
        : null
      const payload = {
        boxId: box.id,
        boxName: box.name,
        sessionId: box.sessionId,
        attempt: task.dispatchCount,
        retry: isRetry,
        retryCount: task.retryCount,
        reworkRound: task.reworkRound,
        branch: task.branch || '',
        worktreePath: task.worktreePath || '',
        ...(dispatchAutonomyInfo ? { auto: true, autonomy: dispatchAutonomyInfo } : {}),
      }
      this._setStatus(project, task, 'running', {
        actor: 'steward',
        type: 'task_dispatched',
        message: isRetry ? `第 ${task.retryCount} 次重试派发到协作框「${box.name}」` : isRework ? `返工第 ${task.reworkRound} 轮派发到协作框「${box.name}」` : `派发任务到协作框「${box.name}」`,
        payload,
      })
      if (isRework && task.reworkFeedback) {
        this._taskEvent(project, task, {
          type: 'rework_dispatched',
          actor: 'steward',
          message: task.feedbackAuto
            ? `自主模式携带自动裁决重新派发（第 ${task.autonomyNeedsInputAutoAnswers || 1} 次）：${task.reworkFeedback}`
            : task.reworkRound > 0 ? `携带打回意见重新派发（第 ${task.reworkRound} 轮）：${task.reworkFeedback}` : `携带用户回复重新派发：${task.reworkFeedback}`,
          payload: { round: task.reworkRound, feedback: task.reworkFeedback, ...(task.feedbackAuto ? { auto: true } : {}) },
        })
      }
      runningCount += 1
      try {
        if (!this.deps.dispatch) throw new Error('宿主未提供会话投递能力')
        const res = await this.deps.dispatch({ projectId: project.id, taskId: task.id, sessionId: box.sessionId, prompt, role: 'box', boxId: box.id })
        if (res?.expertName) task.expertName = res.expertName
        task.feedbackPending = false
        if (dispatchAutonomyInfo) {
          this._recordAutonomyAudit(project, {
            action: 'task_dispatched', task, milestones: dispatchAutonomyInfo.milestones,
            basis: dispatchAutonomyInfo.basis,
            detail: { boxId: box.id, attempt: task.currentAttempt, retry: isRetry, reworkRound: task.reworkRound },
          })
        }
      } catch (error) {
        task.dispatchError = errText(error)
        task.blockReason = 'dispatch_failed'
        this._setStatus(project, task, 'blocked', { actor: 'system', type: 'task_blocked', message: `派发失败：${errText(error)}`, payload: { error: errText(error) } })
        this._raiseAlert(project, { key: `dispatch_failed:${task.id}`, level: 'error', kind: 'dispatch_failed', taskId: task.id, boxId: box.id, message: `任务 ${task.id}「${task.title}」派发失败：${errText(error)}。请检查协作框会话是否可用，或在任务详情中重试/改派` })
        runningCount = Math.max(0, runningCount - 1)
      }
    }
  }

  // ------------------------------------------------------------- recovery & patrol

  async _recover() {
    for (const project of this.state.projects) {
      for (const task of project.tasks) {
        if (task.status === 'running') {
          task.blockReason = 'recovered'
          this._setStatus(project, task, 'blocked', {
            actor: 'system',
            type: 'task_blocked',
            message: '插件重启/热重载：执行中任务缺少有效执行上下文，已置为阻塞待确认；请选择重派、继续等待或取消',
            payload: { reason: 'recovered' },
          })
          this._raiseAlert(project, { key: `recovered:${task.id}`, level: 'warn', kind: 'recovered', taskId: task.id, message: `任务 ${task.id}「${task.title}」在重启时处于执行中，已阻塞等待你选择：重派 / 继续等待 / 取消` })
        }
      }
      await this._runScheduler(project)
    }
  }

  async patrol() {
    return this._enqueue(async () => {
      const now = this.now()
      for (const project of this.state.projects) {
        if (project.archivedAt) continue
        // T-50: while any milestone has a start time (scheduled/active), check
        // autonomy/time-gate on every patrol tick instead of waiting the full
        // health-check interval, so start-time dispatch happens without user action.
        if (project.milestones.some(m => m && (m.startAt || m.offPeak === true)) || project.tasks.some(t => t && t.status === 'paused' && t.offPeakPausedAt)) await this._autonomyTick(project, now)
        if (now - (project.lastPatrolAt || 0) < project.config.patrol.intervalSec * 1000) continue
        project.lastPatrolAt = now
        await this._patrolProject(project, now)
      }
      await this.persist()
    })
  }

  async _patrolProject(project, now) {
    // Fallback sweep: report/updateProject/init are the immediate paths; this
    // catches a review task left behind by a missed event.
    await this._autoAcceptReviewTasks(project, now)
    const stallMs = project.config.stall.timeoutMin * 60000
    const availability = new Map()
    for (const box of project.boxes) {
      if (availability.has(box.sessionId)) continue
      let exists = true
      try { exists = this.deps.sessionExists ? await this.deps.sessionExists(box.sessionId) : true } catch { exists = false }
      availability.set(box.sessionId, Boolean(exists))
    }
    for (const task of project.tasks) {
      if (task.status === 'running') {
        const box = this._box(project, task.boxId)
        if (box && availability.get(box.sessionId) === false) {
          task.blockReason = 'box_unavailable'
          this._setStatus(project, task, 'blocked', { actor: 'system', type: 'task_blocked', message: '协作框会话不可用（已删除或无法访问），任务进入阻塞；请重新绑定协作框或改派任务', payload: { reason: 'box_unavailable', boxId: box.id, sessionId: box.sessionId } })
          this._raiseAlert(project, { key: `box_unavailable:${task.id}`, level: 'error', kind: 'box_unavailable', taskId: task.id, boxId: box.id, message: `任务 ${task.id}「${task.title}」的协作框「${box.name}」会话不可用，请重新绑定协作框或改派` })
          continue
        }
        const last = Date.parse(task.lastActivityAt || task.updatedAt || task.startedAt || iso(now))
        if (now - last > stallMs) {
          task.blockReason = 'stalled'
          this._setStatus(project, task, 'blocked', { actor: 'system', type: 'task_blocked', message: `执行停滞超过 ${project.config.stall.timeoutMin} 分钟没有任何新事件，判定疑似停滞并进入阻塞`, payload: { reason: 'stalled', lastActivityAt: task.lastActivityAt } })
          this._raiseAlert(project, { key: `stalled:${task.id}`, level: 'warn', kind: 'stalled', taskId: task.id, boxId: task.boxId, message: `任务 ${task.id}「${task.title}」疑似停滞（超过 ${project.config.stall.timeoutMin} 分钟无新事件），请确认协作框状态` })
          this._projectEvent(project, { type: 'escalated', actor: 'steward', requirementId: task.requirementId, message: `任务 ${task.id} 疑似停滞，已升级提醒`, payload: { taskId: task.id } })
        }
        continue
      }
      if (task.status === 'review') {
        const last = Date.parse(task.updatedAt || iso(now))
        if (now - last > stallMs) {
          this._raiseAlert(project, { key: `review_stalled:${task.id}`, level: 'warn', kind: 'review_stalled', taskId: task.id, message: `任务 ${task.id}「${task.title}」已待验收超过 ${project.config.stall.timeoutMin} 分钟，请尽快验收或打回` })
        }
        continue
      }
      if (task.status === 'failed' && task.retryCount >= project.config.retry.max) {
        task.blockReason = 'retry_exhausted'
        this._setStatus(project, task, 'blocked', { actor: 'steward', type: 'task_blocked', message: `失败重试已达上限（${project.config.retry.max} 次），进入阻塞`, payload: { reason: 'retry_exhausted' } })
        this._raiseAlert(project, { key: `retry_exhausted:${task.id}`, level: 'error', kind: 'retry_exhausted', taskId: task.id, message: `任务 ${task.id}「${task.title}」连续失败 ${project.config.retry.max} 次，已阻塞` })
      }
    }
    // Refresh PR states for tracked PRs (best effort, throttled).
    if (this.git?.prState) {
      for (const task of project.tasks) {
        if (!task.prUrl || !['open', 'draft'].includes(task.prStatus)) continue
        if (now - (task.lastPrCheckAt || 0) < 5 * 60000) continue
        task.lastPrCheckAt = now
        try {
          const state = await this.git.prState({ project, url: task.prUrl })
          if (state && state !== task.prStatus) {
            const before = task.prStatus
            task.prStatus = state
            this._taskEvent(project, task, { type: 'pr_updated', actor: 'steward', message: `PR 状态更新：${before} → ${state}`, payload: { url: task.prUrl, state } })
          }
        } catch { /* ignore */ }
      }
      for (const requirement of project.requirements) {
        if (!requirement.prUrl || !['open', 'draft'].includes(requirement.prStatus)) continue
        if (now - (requirement.lastPrCheckAt || 0) < 5 * 60000) continue
        requirement.lastPrCheckAt = now
        try {
          const state = await this.git.prState({ project, url: requirement.prUrl })
          if (state && state !== requirement.prStatus) {
            const before = requirement.prStatus
            requirement.prStatus = state
            this._projectEvent(project, { type: 'pr_updated', actor: 'steward', requirementId: requirement.id, message: `需求 ${requirement.id} 的 PR 状态更新：${before} → ${state}`, payload: { url: requirement.prUrl, state } })
          }
        } catch { /* ignore */ }
      }
    }
    await this._runScheduler(project)
  }

  // ------------------------------------------------------------- views

  _taskView(project, task) {
    const box = this._box(project, task.boxId)
    const depsState = this._depsState(project, task)
    const queueTasks = project.tasks.filter(t => t.boxId === task.boxId && ['todo', 'ready', 'failed'].includes(t.status))
    const orderedQueue = this._sortCandidates(project, queueTasks)
    const queuePosition = orderedQueue.findIndex(t => t.id === task.id) + 1
    const milestone = task.milestoneId ? project.milestones.find(m => m.id === task.milestoneId) : null
    const autonomy = this._taskAutonomy(project, task, this.now())
    const { events, artifacts, ...rest } = clone(task)
    const canConfirmGate2 = project.config.gates.startConfirmMode === 'task' && !task.gate2Approved && task.status === 'ready'
    return {
      ...rest,
      touches: normalizeTouches(task.touches),
      autoAccepted: task.autoAccepted === true,
      autoAcceptedAt: task.autoAcceptedAt || null,
      boxName: box?.name || task.boxId,
      boxAuthorized: Boolean(box?.stewardControllable) && !box?.unboundAt,
      depsState,
      queuePosition: queuePosition || 0,
      milestoneName: milestone?.name || task.milestoneName || '',
      milestoneStartAt: milestone?.startAt || null,
      milestoneAutonomyStatus: autonomy.status,
      autonomyActive: autonomy.active,
      milestoneAutonomyReason: autonomy.reason,
      milestoneOffPeak: milestone?.offPeak === true,
      offPeakPaused: task.status === 'paused' && Boolean(task.offPeakPausedAt),
      offPeakPausedAt: task.offPeakPausedAt || null,
      offPeakResumeAt: task.offPeakResumeAt || null,
      offPeakResumeCount: task.offPeakResumeCount || 0,
      eventCount: events.length,
      artifactCount: artifacts.length,
      isStalled: task.status === 'running' && (this.now() - Date.parse(task.lastActivityAt || task.updatedAt)) > project.config.stall.timeoutMin * 60000,
      canConfirmGate2,
      ...(canConfirmGate2 ? { overlapCheck: this._computeTaskOverlap(project, task) } : {}),
      recoverable: task.status === 'blocked' && task.blockReason === 'recovered',
    }
  }

  _planView(project, plan) {
    const view = clone(plan)
    if (plan.status === 'pending') {
      const overlapCheck = this._computePlanOverlap(project, plan)
      view.overlapCheck = overlapCheck
      const overlapSummary = buildPlanOverlapSummary(overlapCheck)
      if (overlapSummary) view.overlapSummary = overlapSummary
      const alignment = this._computePlanAlignment(project, plan, overlapCheck)
      if (alignment) view.alignment = alignment
    }
    return view
  }

  _boxView(project, box, availability) {
    const runningTask = project.tasks.find(t => t.boxId === box.id && t.status === 'running')
    const queueTasks = project.tasks.filter(t => t.boxId === box.id && ['todo', 'ready', 'failed'].includes(t.status))
    const queue = this._sortCandidates(project, queueTasks).map(t => t.id)
    let status = 'idle'
    if (box.unboundAt) status = 'offline'
    else if (box.paused) status = 'paused'
    else if (runningTask) status = 'running'
    else if (project.tasks.some(t => t.boxId === box.id && t.status === 'blocked' && !TERMINAL.has(t.status))) status = 'blocked'
    else if (availability.get(box.sessionId) === false) status = 'offline'
    const identityView = this._resolveBoxIdentityView(project, box)
    return {
      ...clone(box),
      identity: identityView.identity,
      avatar: identityView.avatar,
      status,
      currentTaskId: runningTask?.id || null,
      currentTaskTitle: runningTask?.title || '',
      queue,
      holdReason: this._boxHoldReason(project, box, availability),
      sessionAvailable: availability.get(box.sessionId) !== false,
    }
  }

  // ------------------------------------------------------------- T-15/R-19 GitHub publish support

  _githubConfig(project) {
    return normalizeGithubConfigPatch(project?.config?.github || GITHUB_CONFIG_DEFAULTS, {})
  }

  _githubOps() {
    if (!this.github || typeof this.github.preview !== 'function' || typeof this.github.checkConnection !== 'function') {
      throw new Error('GitHub 发布支撑层不可用')
    }
    return this.github
  }

  _githubTasks(project, taskIds) {
    const raw = taskIds === undefined || taskIds === null ? [] : (Array.isArray(taskIds) ? taskIds : [taskIds])
    const ids = [...new Set(raw.map(id => String(id ?? '').trim()).filter(Boolean))]
    if (!ids.length) {
      const done = project.tasks.filter(task => task.status === 'done')
      if (!done.length) throw new Error('没有已验收（done）的任务可作为 GitHub 发布候选')
      return done.sort((a, b) => compareGithubTaskIds(a.id, b.id))
    }
    const selected = []
    for (const id of ids) {
      const task = project.tasks.find(item => item.id === id)
      if (!task) throw new Error(`任务不存在：${id}`)
      if (task.status !== 'done') throw new Error(`任务 ${id} 尚未验收（当前状态：${task.status}），不能提交到 GitHub`)
      selected.push(task)
    }
    return selected.sort((a, b) => compareGithubTaskIds(a.id, b.id))
  }

  _githubSubmission(project, submissionId) {
    const submission = (project.githubSubmissions || []).find(item => item && item.id === submissionId)
    if (!submission) throw new Error(`发布单不存在：${submissionId}`)
    return submission
  }

  _githubSubmissionEvent(project, submission, { type, actor = 'system', message, payload = {} } = {}) {
    const base = {
      submissionId: submission.id,
      status: submission.status,
      statusLabel: GITHUB_STATUS_LABELS[submission.status] || submission.status,
      branchName: submission.branchName,
      commitSha: submission.execution?.commitSha || '',
      prUrl: submission.execution?.prUrl || '',
      manifestHash: submission.manifestHash,
      taskIds: [...(submission.taskIds || [])],
      executorBoxId: submission.executorBoxId,
      ...payload,
    }
    this._projectEvent(project, { type, actor, message, payload: base })
    for (const taskId of submission.taskIds || []) {
      const task = project.tasks.find(item => item.id === taskId)
      if (task) this._taskEvent(project, task, { type, actor, message, payload: base })
    }
  }

  _githubSourceRefGuard(project, sourceRef) {
    const ref = String(sourceRef || '').trim()
    if (!ref) return
    for (const task of project.tasks) {
      if (!task?.branch) continue
      const isTaskBranch = task.branch === ref || `refs/heads/${task.branch}` === ref
      if (isTaskBranch && task.status !== 'done') {
        throw new Error(`任务 ${task.id} 尚未验收（当前状态：${task.status}），其分支不能作为 GitHub 发布源`)
      }
    }
  }

  async _githubPreviewFor(project, tasks, { sourceRef = '', baseRef = '', commitMessage = '', branchName = '' } = {}) {
    const refInput = String(sourceRef || '').trim()
    this._githubSourceRefGuard(project, refInput)
    const preview = await this._githubOps().preview({
      project,
      config: this._githubConfig(project),
      selectedTasks: tasks,
      sourceRef: refInput,
      baseRef: String(baseRef || '').trim(),
      commitMessage: String(commitMessage ?? ''),
      branchName: String(branchName || '').trim(),
    })
    if (!refInput && preview.sourceBranch) {
      const activeTask = project.tasks.find(task => task && task.branch && task.branch === preview.sourceBranch && task.status !== 'done')
      if (activeTask) throw new Error(`任务 ${activeTask.id} 尚未验收（当前状态：${activeTask.status}），其分支不能作为 GitHub 发布源`)
    }
    const taskSet = new Set(preview.taskIds || [])
    preview.relatedSubmissions = (project.githubSubmissions || [])
      .filter(sub => sub && Array.isArray(sub.taskIds) && sub.taskIds.some(id => taskSet.has(id)))
      .map(sub => ({
        id: sub.id,
        status: sub.status,
        statusLabel: GITHUB_STATUS_LABELS[sub.status] || sub.status,
        branchName: sub.branchName,
        manifestHash: sub.manifestHash,
        createdAt: sub.createdAt,
        updatedAt: sub.updatedAt,
        sameManifest: sub.manifestHash === preview.previewHash,
      }))
    preview.hasActiveOrSuccessfulSubmission = preview.relatedSubmissions.some(sub => ['pending', 'executing', 'pushed', 'pr_created', 'failed'].includes(sub.status) && !sub.sameManifest)
    return preview
  }

  /** Read-only connection/permission detection. Never returns or stores credentials. */
  async githubConnection({ projectId } = {}) {
    const project = this.getProject(projectId)
    return this._githubOps().checkConnection({ project, config: this._githubConfig(project) })
  }

  /** Frozen publish preview. No state mutation, no external write. */
  async previewGithubSubmission({ projectId, taskIds = null, sourceRef = '', baseRef = '', commitMessage = '', branchName = '' } = {}) {
    const project = this.getProject(projectId)
    if (project.archivedAt) throw new Error('工程已归档，不能生成 GitHub 发布预览')
    const tasks = this._githubTasks(project, taskIds)
    return this._githubPreviewFor(project, tasks, { sourceRef, baseRef, commitMessage, branchName })
  }

  /** Confirm a preview and persist a unique, idempotent publish submission for BX-3. */
  async createGithubSubmission({ projectId, previewHash = '', taskIds = null, sourceRef = '', baseRef = '', commitMessage = '', branchName = '' } = {}) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      if (project.archivedAt) throw new Error('工程已归档，不能创建 GitHub 发布单')
      if (typeof previewHash !== 'string' || !previewHash.trim()) throw new Error('缺少 previewHash；请先调用 githubPreview 预览并回传 previewHash')
      const tasks = this._githubTasks(project, taskIds)
      const preview = await this._githubPreviewFor(project, tasks, { sourceRef, baseRef, commitMessage, branchName })
      if (preview.previewHash !== previewHash.trim()) throw new Error('发布预览已过期（仓库或内容已变化），请重新预览后再确认')
      if (preview.blocked || !preview.canConfirm) {
        const reasons = (preview.blockingRisks || []).map(risk => risk.message).slice(0, 3).join('；')
        throw new Error(`发布预览存在阻断风险，无法创建发布单：${reasons || '请检查预览'}`)
      }
      const existing = (project.githubSubmissions || []).find(sub => sub && sub.manifestHash === preview.previewHash && sub.status !== 'cancelled')
      if (existing) {
        return {
          submission: clone(existing),
          idempotent: true,
          created: false,
          canRetry: existing.status === 'failed',
          note: existing.status === 'failed' ? '同一发布清单已存在失败发布单，可重试（未重复创建）' : '同一发布清单已存在有效发布单（幂等返回，未重复创建）',
        }
      }
      const cfg = this._githubConfig(project)
      const executorBox = project.boxes.find(box => box.id === cfg.executorBoxId)
      const at = this._iso()
      const submission = {
        id: this._nextId(project, 'githubSubmission', 'SUB'),
        projectId: project.id,
        kind: 'github_publish',
        schemaVersion: 1,
        status: 'pending',
        statusLabel: GITHUB_STATUS_LABELS.pending,
        createdAt: at,
        updatedAt: at,
        createdBy: 'user',
        executorBoxId: preview.target.executorBoxId,
        executorBoxName: executorBox?.name || '',
        target: clone(preview.target),
        sourceRef: preview.sourceRef,
        sourceCommit: preview.sourceCommit,
        sourceTree: preview.sourceTree,
        sourceBranch: preview.sourceBranch,
        baseRef: preview.baseRef,
        baseCommit: preview.baseCommit,
        baseKind: preview.baseKind,
        branchName: preview.branchName,
        proposedBranch: preview.branchName,
        taskIds: clone(preview.taskIds),
        requirementIds: clone(preview.requirementIds),
        selectedTasks: clone(preview.selectedTasks),
        commitMessage: preview.commitMessage,
        defaultCommitMessage: preview.defaultCommitMessage,
        authorName: preview.target.authorName,
        authorEmail: preview.target.authorEmail,
        manifest: {
          schemaVersion: preview.schemaVersion,
          files: clone(preview.files),
          diffstat: clone(preview.diffstat),
          risks: clone(preview.risks),
          warnings: clone(preview.warnings),
          protectedBranches: clone(preview.protectedBranches),
          guardrails: clone(preview.guardrails),
          previewedAt: preview.previewedAt,
        },
        manifestHash: preview.previewHash,
        previewHash: preview.previewHash,
        risks: clone(preview.risks),
        blocked: preview.blocked,
        canConfirm: preview.canConfirm,
        inputs: {
          taskIds: clone(preview.taskIds),
          sourceRef: String(sourceRef || '').trim(),
          baseRef: String(baseRef || '').trim(),
          commitMessage: preview.commitMessage,
          branchName: preview.branchName,
        },
        execution: {
          attempt: 0,
          claimedByBoxId: '',
          startedAt: null,
          branch: '',
          commitSha: '',
          prUrl: '',
          pushedAt: null,
          prCreatedAt: null,
          finishedAt: null,
          error: '',
          prError: '',
          logs: [],
        },
        reports: [],
        retryCount: 0,
        cancelledAt: null,
        cancelReason: '',
      }
      project.githubSubmissions.push(submission)
      this._githubSubmissionEvent(project, submission, {
        type: 'github_submission_created',
        actor: 'user',
        message: `已创建 GitHub 发布单 ${submission.id}（${submission.taskIds.join('、')}），待执行协作框 ${submission.executorBoxId} 领取`,
        payload: {
          executorBoxId: submission.executorBoxId,
          sourceCommit: submission.sourceCommit,
          baseCommit: submission.baseCommit,
          baseKind: submission.baseKind,
          fileCount: submission.manifest?.files?.length || 0,
          riskCount: submission.risks?.length || 0,
        },
      })
      await this.persist()
      return { submission: clone(submission), idempotent: false, created: true, note: `已创建发布单 ${submission.id}` }
    })
  }

  _githubSubmissionView(submission) {
    return {
      ...clone(submission),
      statusLabel: GITHUB_STATUS_LABELS[submission.status] || submission.status,
    }
  }

  async getGithubSubmission({ projectId, submissionId } = {}) {
    const project = this.getProject(projectId)
    const submission = this._githubSubmission(project, submissionId)
    return { submission: this._githubSubmissionView(submission) }
  }

  async listGithubSubmissions({ projectId } = {}) {
    const project = this.getProject(projectId)
    const submissions = [...(project.githubSubmissions || [])].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).map(sub => this._githubSubmissionView(sub))
    return { submissions }
  }

  /** BX-3 claims a pending submission (pending -> executing). Only the configured executor box may claim. */
  async claimGithubSubmission({ projectId, submissionId, boxId = '' } = {}) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const submission = this._githubSubmission(project, submissionId)
      const actor = String(boxId || '').trim()
      if (!actor) throw new Error('缺少领取协作框 ID')
      if (actor !== submission.executorBoxId) throw new Error(`仅发布执行者（${submission.executorBoxId}）可以领取该发布单；当前为 ${actor}`)
      if (!project.boxes.some(box => box.id === actor)) throw new Error(`协作框不存在：${actor}`)
      if (submission.status === 'executing') {
        return { submission: this._githubSubmissionView(submission), idempotent: true, note: '发布单已由该协作框领取（幂等返回）' }
      }
      if (submission.status !== 'pending') {
        throw new Error(`发布单当前状态为「${GITHUB_STATUS_LABELS[submission.status] || submission.status}」，不能领取`)
      }
      const at = this._iso()
      submission.status = 'executing'
      submission.statusLabel = GITHUB_STATUS_LABELS.executing
      submission.updatedAt = at
      submission.execution.attempt = (submission.execution.attempt || 0) + 1
      submission.execution.claimedByBoxId = actor
      submission.execution.startedAt = at
      submission.execution.finishedAt = null
      submission.execution.error = ''
      submission.claimedAt = at
      this._githubSubmissionEvent(project, submission, {
        type: 'github_submission_claimed',
        actor: 'system',
        message: `协作框 ${actor} 已领取 GitHub 发布单 ${submission.id}（attempt ${submission.execution.attempt}）`,
        payload: { attempt: submission.execution.attempt, boxId: actor },
      })
      await this.persist()
      return { submission: this._githubSubmissionView(submission), idempotent: false, note: `已领取发布单 ${submission.id}` }
    })
  }

  /** BX-3 reports execution evidence (branch / commit SHA / PR URL / failure reason / logs). */
  async reportGithubSubmission({ projectId, submissionId, boxId = '', status = '', branch = '', commitSha = '', prUrl = '', error = '', prError = '', logs = [] } = {}) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const submission = this._githubSubmission(project, submissionId)
      const actor = String(boxId || '').trim()
      if (!actor || actor !== submission.executorBoxId) throw new Error(`仅发布执行者（${submission.executorBoxId}）可以回报该发布单；当前为 ${actor || '未提供'}`)
      if (!project.boxes.some(box => box.id === actor)) throw new Error(`协作框不存在：${actor}`)
      const statusIn = String(status || '').trim()
      if (!['executing', 'pushed', 'pr_created', 'failed'].includes(statusIn)) throw new Error('回报状态只能是 executing / pushed / pr_created / failed')
      const branchIn = branch ? validateGithubBranchName(branch, { label: '回报分支名', allowProtected: false }) : ''
      if (branchIn && branchIn !== submission.branchName) throw new Error(`回报分支 ${branchIn} 与发布单拟推送分支 ${submission.branchName} 不一致；只能推送到发布单指定的新分支`)
      const shaIn = commitSha ? validateGithubCommitSha(commitSha) : ''
      const prIn = prUrl ? validateGithubPrUrl(prUrl) : ''
      const errorIn = error ? redactSecrets(String(error).replace(/\u0000/g, '')).trim().slice(0, 2000) : ''
      const prErrorIn = prError ? redactSecrets(String(prError).replace(/\u0000/g, '')).trim().slice(0, 1000) : ''
      const logsIn = sanitizeGithubLogs(logs)
      const at = this._iso()
      const currentLabel = GITHUB_STATUS_LABELS[submission.status] || submission.status
      const appendLogs = () => {
        submission.execution.logs = sanitizeGithubLogs([...(submission.execution.logs || []), ...logsIn])
      }
      // Idempotent duplicate reports for already-applied states.
      if (submission.status === statusIn) {
        if (statusIn === 'pushed' && shaIn && branchIn && submission.execution.commitSha === shaIn && submission.execution.branch === branchIn) {
          return { submission: this._githubSubmissionView(submission), idempotent: true, note: '重复回报已忽略（发布单已为已推送）' }
        }
        if (statusIn === 'pr_created' && prIn && shaIn && branchIn && submission.execution.prUrl === prIn && submission.execution.commitSha === shaIn && submission.execution.branch === branchIn) {
          return { submission: this._githubSubmissionView(submission), idempotent: true, note: '重复回报已忽略（PR 已创建）' }
        }
        if (statusIn === 'failed' && errorIn && submission.execution.error === errorIn) {
          return { submission: this._githubSubmissionView(submission), idempotent: true, note: '重复回报已忽略（发布单已为失败）' }
        }
        if (statusIn === 'executing') {
          if (!logsIn.length && (!errorIn || errorIn === submission.execution.error)) {
            return { submission: this._githubSubmissionView(submission), idempotent: true, note: '重复回报已忽略（发布单已在提交中）' }
          }
          appendLogs()
          if (errorIn) submission.execution.error = errorIn
          submission.updatedAt = at
          submission.reports.push({ at, status: statusIn, branch: branchIn, commitSha: shaIn, prUrl: prIn, error: errorIn, prError: prErrorIn, logs: logsIn, boxId: actor })
          if (submission.reports.length > 50) submission.reports.splice(0, submission.reports.length - 50)
          this._githubSubmissionEvent(project, submission, {
            type: 'github_submission_executing',
            actor: 'system',
            message: `协作框 ${actor} 回报发布单 ${submission.id} 提交中`,
            payload: { boxId: actor, attempt: submission.execution.attempt, ...(errorIn ? { error: errorIn } : {}) },
          })
          await this.persist()
          return { submission: this._githubSubmissionView(submission), idempotent: false, note: '已记录提交中进度' }
        }
        throw new Error(`发布单已处于「${currentLabel}」，回报内容与当前状态不一致`)
      }
      if (statusIn === 'executing') throw new Error('发布单尚未领取（请先 claim）或不在提交中状态，不能回报提交中')
      if (statusIn === 'pushed') {
        if (!branchIn) throw new Error('回报已推送必须提供 branch')
        if (!shaIn) throw new Error('回报已推送必须提供 commitSha')
        if (submission.status !== 'executing') throw new Error(`发布单当前状态为「${currentLabel}」，不能回报已推送；请先领取并在提交中回报`)
        if (submission.execution.commitSha && submission.execution.commitSha !== shaIn) throw new Error('发布单已记录其他 commit SHA，不能修改已推送提交')
      } else if (statusIn === 'pr_created') {
        if (submission.status !== 'pushed') throw new Error(`回报 PR 已创建前必须先回报已推送（当前：${currentLabel}）`)
        if (!submission.target?.createPr) throw new Error('发布单未启用「创建 PR」，不能回报 PR 已创建')
        if (!branchIn || !shaIn) throw new Error('回报 PR 已创建必须提供 branch 与 commitSha')
        if (!prIn) throw new Error('回报 PR 已创建必须提供 prUrl')
        if (submission.execution.branch && submission.execution.branch !== branchIn) throw new Error('回报分支与已记录的发布分支不一致')
        if (submission.execution.commitSha && submission.execution.commitSha !== shaIn) throw new Error('回报 commit SHA 与已记录的提交不一致')
        if (submission.execution.prUrl && submission.execution.prUrl !== prIn) throw new Error('发布单已记录其他 PR 链接')
        if (prIn && !prIn.toLowerCase().includes(`/${String(submission.target?.owner || '').toLowerCase()}/${String(submission.target?.repo || '').toLowerCase()}/`)) {
          throw new Error('PR 链接与发布单目标仓库不一致')
        }
      } else if (statusIn === 'failed') {
        if (!['executing', 'pushed'].includes(submission.status)) throw new Error(`发布单当前状态为「${currentLabel}」，不能回报失败；请先领取或重试`)
        if (!errorIn) throw new Error('回报失败必须提供可读的 error 原因')
        if (submission.execution.branch && branchIn && submission.execution.branch !== branchIn) throw new Error('回报分支与发布单拟推送分支不一致')
        if (submission.execution.commitSha && shaIn && submission.execution.commitSha !== shaIn) throw new Error('回报 commit SHA 与已记录的提交不一致')
      }
      const report = { at, status: statusIn, branch: branchIn, commitSha: shaIn, prUrl: prIn, error: errorIn, prError: prErrorIn, logs: logsIn, boxId: actor }
      submission.reports.push(report)
      if (submission.reports.length > 50) submission.reports.splice(0, submission.reports.length - 50)
      appendLogs()
      if (branchIn) submission.execution.branch = branchIn
      if (shaIn) submission.execution.commitSha = shaIn
      if (prIn) submission.execution.prUrl = prIn
      if (statusIn === 'pushed') {
        submission.execution.pushedAt = at
        submission.execution.error = ''
        if (prErrorIn) submission.execution.prError = prErrorIn
        submission.execution.finishedAt = null
      } else if (statusIn === 'pr_created') {
        submission.execution.prCreatedAt = at
        submission.execution.error = ''
        submission.execution.prError = ''
        submission.execution.finishedAt = at
      } else if (statusIn === 'failed') {
        submission.execution.error = errorIn
        if (prErrorIn) submission.execution.prError = prErrorIn
        submission.execution.finishedAt = at
      }
      submission.status = statusIn
      submission.statusLabel = GITHUB_STATUS_LABELS[statusIn]
      submission.updatedAt = at
      const eventType = statusIn === 'pushed' ? 'github_submission_pushed' : statusIn === 'pr_created' ? 'github_submission_pr_created' : 'github_submission_failed'
      const message = statusIn === 'failed'
        ? `协作框 ${actor} 回报 GitHub 发布单 ${submission.id} 失败：${errorIn}`
        : statusIn === 'pushed'
          ? `协作框 ${actor} 已推送发布单 ${submission.id} 到新分支 ${branchIn}（commit ${shaIn}）`
          : `协作框 ${actor} 已为发布单 ${submission.id} 创建 PR：${prIn}`
      this._githubSubmissionEvent(project, submission, {
        type: eventType,
        actor: 'system',
        message,
        payload: {
          boxId: actor,
          attempt: submission.execution.attempt,
          ...(branchIn ? { reportedBranch: branchIn } : {}),
          ...(shaIn ? { commitSha: shaIn } : {}),
          ...(prIn ? { prUrl: prIn } : {}),
          ...(errorIn ? { error: errorIn } : {}),
          ...(prErrorIn ? { prError: prErrorIn } : {}),
        },
      })
      await this.persist()
      return { submission: this._githubSubmissionView(submission), idempotent: false, note: message }
    })
  }

  /** Re-queue a failed submission after re-validating its frozen manifest. */
  async retryGithubSubmission({ projectId, submissionId } = {}) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const submission = this._githubSubmission(project, submissionId)
      if (submission.status !== 'failed') throw new Error(`只有失败（failed）的发布单可以重试（当前：${GITHUB_STATUS_LABELS[submission.status] || submission.status}）`)
      const tasks = this._githubTasks(project, submission.inputs?.taskIds || submission.taskIds)
      const preview = await this._githubPreviewFor(project, tasks, {
        sourceRef: submission.inputs?.sourceRef || '',
        baseRef: submission.inputs?.baseRef || '',
        commitMessage: submission.inputs?.commitMessage || submission.commitMessage,
        branchName: submission.inputs?.branchName || submission.branchName,
      })
      if (preview.previewHash !== submission.manifestHash) throw new Error('发布内容已变化（原预览已过期），请重新预览并创建新的发布单')
      if (preview.blocked || !preview.canConfirm) throw new Error('发布预览现存在阻断风险，无法重试')
      const at = this._iso()
      submission.status = 'pending'
      submission.statusLabel = GITHUB_STATUS_LABELS.pending
      submission.updatedAt = at
      submission.retryCount = (submission.retryCount || 0) + 1
      submission.execution.claimedByBoxId = ''
      submission.execution.startedAt = null
      submission.execution.branch = ''
      submission.execution.commitSha = ''
      submission.execution.prUrl = ''
      submission.execution.pushedAt = null
      submission.execution.prCreatedAt = null
      submission.execution.finishedAt = null
      submission.execution.error = ''
      submission.execution.prError = ''
      this._githubSubmissionEvent(project, submission, {
        type: 'github_submission_retried',
        actor: 'user',
        message: `GitHub 发布单 ${submission.id} 已重新进入待执行（重试 ${submission.retryCount} 次）`,
        payload: { retryCount: submission.retryCount },
      })
      await this.persist()
      return { submission: this._githubSubmissionView(submission), idempotent: false, note: `发布单 ${submission.id} 已重新进入待执行` }
    })
  }

  async cancelGithubSubmission({ projectId, submissionId, reason = '' } = {}) {
    return this._enqueue(async () => {
      const project = this.getProject(projectId)
      const submission = this._githubSubmission(project, submissionId)
      if (submission.status === 'cancelled') return { submission: this._githubSubmissionView(submission), idempotent: true, note: '发布单已取消' }
      if (!['pending', 'failed'].includes(submission.status)) {
        throw new Error(`发布单当前状态为「${GITHUB_STATUS_LABELS[submission.status] || submission.status}」，不能取消；仅待执行或失败可取消`)
      }
      const at = this._iso()
      submission.status = 'cancelled'
      submission.statusLabel = GITHUB_STATUS_LABELS.cancelled
      submission.updatedAt = at
      submission.cancelledAt = at
      submission.cancelReason = redactSecrets(String(reason || '').replace(/\u0000/g, '')).trim().slice(0, 500)
      this._githubSubmissionEvent(project, submission, {
        type: 'github_submission_cancelled',
        actor: 'user',
        message: `GitHub 发布单 ${submission.id} 已取消${submission.cancelReason ? `：${submission.cancelReason}` : ''}`,
        payload: { reason: submission.cancelReason },
      })
      await this.persist()
      return { submission: this._githubSubmissionView(submission), idempotent: false, note: `发布单 ${submission.id} 已取消` }
    })
  }

  /** Host tool entry for the configured executor box (BX-3): list/get/claim/report. */
  async toolGithubSubmission({ sessionId, action = '', submissionId = '', status = '', branch = '', commitSha = '', prUrl = '', error = '', prError = '', logs = [] } = {}) {
    const binding = this.findBindingBySession(sessionId)
    if (!binding || binding.role !== 'box' || !binding.box) throw new Error('仅协作框会话可使用 GitHub 发布单工具')
    const project = binding.project
    const box = binding.box
    const cfg = this._githubConfig(project)
    if (cfg.executorBoxId !== box.id) throw new Error(`仅发布执行者（${cfg.executorBoxId}）可以使用 GitHub 发布单工具；当前协作框为 ${box.id}`)
    const act = String(action || '').trim()
    if (act === 'list') {
      const submissions = (project.githubSubmissions || []).filter(sub => sub && sub.executorBoxId === box.id).map(sub => ({
        id: sub.id, status: sub.status, statusLabel: GITHUB_STATUS_LABELS[sub.status] || sub.status,
        branchName: sub.branchName, taskIds: sub.taskIds, manifestHash: sub.manifestHash, createdAt: sub.createdAt, updatedAt: sub.updatedAt,
        retryCount: sub.retryCount || 0,
      }))
      return { ok: true, submissionId: '', status: '', note: `你是发布执行者 ${box.id}，共有 ${submissions.length} 条发布单`, detail: JSON.stringify(submissions, null, 2) }
    }
    if (act === 'get') {
      const submission = this._githubSubmission(project, submissionId)
      if (submission.executorBoxId !== box.id) throw new Error('该发布单不属于当前协作框')
      return { ok: true, submissionId: submission.id, status: submission.status, note: `发布单 ${submission.id}：${GITHUB_STATUS_LABELS[submission.status] || submission.status}`, detail: JSON.stringify(this._githubSubmissionView(submission), null, 2) }
    }
    if (act === 'claim') {
      const result = await this.claimGithubSubmission({ projectId: project.id, submissionId, boxId: box.id })
      return { ok: true, submissionId: result.submission.id, status: result.submission.status, note: result.note, detail: JSON.stringify(result.submission, null, 2) }
    }
    if (act === 'report') {
      const result = await this.reportGithubSubmission({ projectId: project.id, submissionId, boxId: box.id, status, branch, commitSha, prUrl, error, prError, logs })
      return { ok: true, submissionId: result.submission.id, status: result.submission.status, note: result.note, detail: JSON.stringify(result.submission, null, 2) }
    }
    throw new Error('action 只能是 list / get / claim / report')
  }

  async snapshot({ projectId = null, includeChat = true } = {}) {
    const now = this.now()
    const availabilityCache = new Map()
    const sessionAvailable = async sessionId => {
      if (!sessionId) return false
      if (availabilityCache.has(sessionId)) return availabilityCache.get(sessionId)
      let exists = true
      try { exists = this.deps.sessionExists ? await this.deps.sessionExists(sessionId) : true } catch { exists = false }
      availabilityCache.set(sessionId, Boolean(exists))
      return Boolean(exists)
    }
    const projectSummaries = []
    for (const project of this.state.projects) {
      const tasks = project.tasks
      const active = tasks.filter(t => t.status !== 'cancelled')
      let stewardStatus = 'missing'
      if (project.stewardSessionId) {
        const live = this.deps.agentStatus ? this.deps.agentStatus(project.stewardSessionId) : 'missing'
        if (live === 'running' || live === 'idle') stewardStatus = live
        else if (await sessionAvailable(project.stewardSessionId)) stewardStatus = 'idle'
      }
      projectSummaries.push({
        id: project.id,
        name: project.name,
        workspaceDir: project.workspaceDir,
        archived: Boolean(project.archivedAt),
        vcsEnabled: project.config.vcs.enabled,
        stewardStatus,
        counts: {
          total: active.length,
        running: tasks.filter(t => t.status === 'running').length,
          paused: tasks.filter(t => t.status === 'paused').length,
          review: tasks.filter(t => t.status === 'review').length,
          blocked: tasks.filter(t => t.status === 'blocked' || t.status === 'failed').length,
          done: tasks.filter(t => t.status === 'done').length,
          draft: project.plans.filter(p => p.status === 'pending').reduce((n, p) => n + p.tasks.length, 0),
        },
        openQuestions: project.questions.filter(q => q.status === 'open').length,
        activeAlerts: project.alerts.filter(a => !a.ack && !a.resolvedAt).length,
      })
    }
    let selected = null
    if (projectId) selected = this.getProject(projectId)
    else selected = this.state.projects.find(p => !p.archivedAt) || this.state.projects[0] || null
    let project = null
    if (selected) {
      const repoDetected = await this._refreshRepoRoot(selected, 'snapshot')
      const avail = new Map()
      for (const box of selected.boxes) {
        if (avail.has(box.sessionId)) continue
        avail.set(box.sessionId, await sessionAvailable(box.sessionId))
      }
      let chat = []
      if (includeChat) chat = await this._chat(selected)
      project = {
        ...clone({
          id: selected.id,
          name: selected.name,
          workspaceDir: selected.workspaceDir,
          workspaceId: selected.workspaceId,
          repoRoot: selected.repoRoot,
          config: selected.config,
          stewardSessionId: selected.stewardSessionId,
          createdAt: selected.createdAt,
          archivedAt: selected.archivedAt,
          lastPatrolAt: selected.lastPatrolAt,
          lastStewardError: selected.lastStewardError || '',
          integrationWorktreePath: selected.integrationWorktreePath || '',
          milestones: selected.milestones.map(m => this._milestoneView(selected, m, now)),
          autonomyAudit: selected.autonomyAudit || [],
          events: selected.events.slice(-150),
          requirements: selected.requirements,
          plans: selected.plans.map(plan => this._planView(selected, plan)),
          questions: selected.questions,
          alerts: selected.alerts.filter(a => !a.resolvedAt),
          userMessages: selected.userMessages,
          githubSubmissions: selected.githubSubmissions || [],
        }),
        tasks: selected.tasks.map(t => this._taskView(selected, t)),
        boxes: selected.boxes.map(b => this._boxView(selected, b, avail)),
        chat,
      }
      if (repoDetected) await this.persist()
    }
    return { now, projects: projectSummaries, project, offPeakWindow: offPeakWindowView(now, project) }
  }

  async _chat(project) {
    const userMessages = project.userMessages.map(m => ({
      id: m.id, role: 'user', text: m.text, at: m.at, kind: m.kind,
      ...(Array.isArray(m.attachments) && m.attachments.length ? { attachments: clone(m.attachments) } : {}),
    }))
    let transcript = []
    if (this.deps.readTranscript && project.stewardSessionId) {
      try { transcript = await this.deps.readTranscript(project.stewardSessionId) } catch { transcript = [] }
    }
    const assistantMessages = (transcript || [])
      .filter(m => m && m.role === 'assistant' && m.text)
      .map((m, index) => ({ id: `assistant-${m.seq ?? index}`, role: 'assistant', text: m.text, at: m.at ?? 0, seq: m.seq ?? index }))
    const all = [...userMessages, ...assistantMessages].sort((a, b) => (a.at - b.at) || ((a.seq ?? 0) - (b.seq ?? 0)))
    return all.slice(-200)
  }

  async taskDetail({ projectId, taskId }) {
    const project = this.getProject(projectId)
    const task = this._task(project, taskId)
    const box = this._box(project, task.boxId)
    const requirement = task.requirementId ? project.requirements.find(r => r.id === task.requirementId) : null
    return {
      projectId,
      task: this._taskView(project, task),
      events: task.events,
      artifacts: task.artifacts,
      dependencies: task.dependencies.map(id => project.tasks.find(t => t.id === id)).filter(Boolean).map(t => ({ id: t.id, title: t.title, status: t.status })),
      successors: project.tasks.filter(t => t.dependencies.includes(task.id)).map(t => ({ id: t.id, title: t.title, status: t.status })),
      box: box ? this._boxView(project, box, new Map()) : null,
      requirement: requirement ? { id: requirement.id, title: requirement.title, prUrl: requirement.prUrl, prStatus: requirement.prStatus, status: requirement.status } : null,
      questions: project.questions.filter(q => q.taskId === task.id),
      availableBoxes: project.boxes.filter(b => !b.unboundAt).map(b => ({ id: b.id, name: b.name, authorized: b.stewardControllable })),
      milestones: project.milestones.map(m => this._milestoneView(project, m)),
      autonomyAudit: (project.autonomyAudit || []).filter(entry => entry.taskId === task.id),
      gates: project.config.gates,
    }
  }

  async readArtifact({ projectId, taskId, artifactId }) {
    const project = this.getProject(projectId)
    const task = this._task(project, taskId)
    const artifact = task.artifacts.find(a => a.id === artifactId)
    if (!artifact) throw new Error('产物不存在')
    if (artifact.url) return { kind: 'link', title: artifact.title, url: artifact.url, text: '' }
    if (artifact.content) return { kind: 'text', title: artifact.title, text: artifact.content.slice(0, 200000), truncated: artifact.content.length > 200000 }
    if (!artifact.path) return { kind: 'empty', title: artifact.title, text: '' }
    const roots = [project.worktreeBaseDir, project.repoRoot, project.workspaceDir, task.worktreePath]
      .filter(Boolean)
      .map(p => { try { return fs.realpathSync(p) } catch { return p } })
    const candidates = path.isAbsolute(artifact.path)
      ? [artifact.path]
      : [task.worktreePath && path.resolve(task.worktreePath, artifact.path), path.resolve(project.workspaceDir, artifact.path)].filter(Boolean)
    let target = null
    let resolved = null
    for (const candidate of candidates) {
      try {
        resolved = fs.realpathSync(candidate)
      } catch { continue }
      const inside = roots.some(root => resolved === root || resolved.startsWith(root.endsWith(path.sep) ? root : root + path.sep))
      if (inside) { target = resolved; break }
    }
    if (!target) return { kind: 'denied', title: artifact.title, text: '产物路径不在工程目录或 worktree 范围内，无法预览。' }
    const stat = fs.statSync(target)
    if (stat.isDirectory()) return { kind: 'directory', title: artifact.title, text: `目录：${target}`, path: target }
    const ext = path.extname(target).toLowerCase()
    const imageExts = ['.png', '.jpg', '.jpeg', '.webp', '.gif']
    if (imageExts.includes(ext)) {
      if (stat.size > 4 * 1024 * 1024) return { kind: 'binary', title: artifact.title, text: '图片过大（超过 4MB），不内联预览。', path: target }
      const data = fs.readFileSync(target).toString('base64')
      const mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
      return { kind: 'image', title: artifact.title, dataUrl: `data:${mime};base64,${data}`, text: '', path: target }
    }
    const maxBytes = 512 * 1024
    const buffer = fs.readFileSync(target).subarray(0, maxBytes + 1)
    const truncated = buffer.length > maxBytes
    const bytes = truncated ? buffer.subarray(0, maxBytes) : buffer
    if (bytes.includes(0)) return { kind: 'binary', title: artifact.title, text: '二进制文件，不支持文本预览。', path: target }
    return { kind: 'text', title: artifact.title, text: bytes.toString('utf8'), truncated, path: target, size: stat.size }
  }

  async exportProject({ projectId, format = 'md' }) {
    const project = this.getProject(projectId)
    if (format === 'json') {
      return { filename: `${project.id}-export.json`, mime: 'application/json', content: JSON.stringify({ exportedAt: this._iso(), project, boxes: project.boxes, tasks: project.tasks, requirements: project.requirements, milestones: project.milestones }, null, 2) }
    }
    const boxName = id => this._box(project, id)?.name || id
    const lines = []
    lines.push(`# ${project.name} — 任务清单与验收记录`)
    lines.push('')
    lines.push(`- 导出时间：${this._iso()}`)
    lines.push(`- 工程目录：${project.workspaceDir}`)
    lines.push(`- 版本管理：${project.config.vcs.enabled ? `启用（集成分支 ${project.config.integrationBranch}）` : '未启用（非 Git 工程或已关闭）'}`)
    lines.push('')
    lines.push('## 任务清单')
    lines.push('')
    lines.push('| 任务 | 标题 | 状态 | 协作框 | 优先级 | 返工 | 重试 | 依赖 | 分支 | PR |')
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const task of project.tasks) {
      lines.push(`| ${task.id} | ${task.title.replace(/\|/g, '\\|')} | ${task.status} | ${boxName(task.boxId)} | ${task.priority} | ${task.reworkRound} | ${task.retryCount} | ${(task.dependencies || []).join(',')} | ${task.branch || ''} | ${task.prUrl || ''} |`)
    }
    lines.push('')
    lines.push('## 验收记录')
    lines.push('')
    for (const task of project.tasks) {
      const accepted = task.events.filter(e => e.type === 'task_accepted' || e.type === 'task_rework')
      if (!accepted.length && !task.completedAt) continue
      lines.push(`### ${task.id} ${task.title}`)
      lines.push('')
      lines.push(`- 归属协作框：${boxName(task.boxId)}；状态：${task.status}；完成时间：${task.completedAt || '未完成'}`)
      if (task.branch) lines.push(`- 分支：${task.branch}${task.prUrl ? `；PR：${task.prUrl}` : ''}`)
      for (const event of accepted) lines.push(`- ${event.createdAt} ${event.actor}：${event.message}`)
      if (task.lastReport?.summary) lines.push(`- 完成摘要：${task.lastReport.summary}`)
      if (task.lastReport?.changedFiles?.length) lines.push(`- 变更文件：${task.lastReport.changedFiles.join('、')}`)
      if (task.lastReport?.tests?.length) lines.push(`- 测试记录：${task.lastReport.tests.join('；')}`)
      lines.push('')
    }
    lines.push('## 需求与 PR')
    lines.push('')
    for (const req of project.requirements) {
      lines.push(`- ${req.id} ${req.title}（${req.status}）${req.prUrl ? `— PR：${req.prUrl}` : ''}`)
    }
    lines.push('')
    return { filename: `${project.id}-export.md`, mime: 'text/markdown', content: lines.join('\n') }
  }

  /** Resolve the steward prompt-persona text for one project (used by the dynamic system prompt section). */
  stewardPersonaText(projectId) {
    const project = this.state.projects.find(p => p.id === projectId)
    if (!project) return ''
    const persona = project.config.steward.persona?.trim()
    const custom = persona ? `\n\n工程「${project.name}」专属人设：\n${persona}` : ''
    return `${DEFAULT_PERSONA}${custom}`
  }

  /** Return the role binding for a session (used by the host to scope tools/sections). */
  findBindingBySession(sessionId) {
    for (const project of this.state.projects) {
      if (project.stewardSessionId === sessionId) return { project, role: 'steward', box: null }
      const box = project.boxes.find(b => b.sessionId === sessionId && !b.unboundAt)
      if (box) return { project, role: 'box', box }
    }
    return null
  }
}

export { TERMINAL, PRIORITY_RANK, cleanString, cleanStringArray }
