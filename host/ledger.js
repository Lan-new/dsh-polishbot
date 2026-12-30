/**
 * Per-box handoff ledger (R-10 / T-26).
 *
 * This module is the single source of truth for the ledger shape, patch
 * semantics and the generated `.collab/context/BX-<n>.md` Markdown. The engine
 * stores the normalized ledger on `box.ledger`, syncs the Markdown into the
 * project's fact-source workspace, and exposes read/update/sync APIs for the
 * steward, collaboration boxes and host wiring (flow integration is T-27+).
 *
 * No DSH imports here; state stays plain JSON-serializable data.
 */

export const BOX_LEDGER_SCHEMA_VERSION = 1

export const BOX_LEDGER_TEXT_FIELDS = ['responsibilities']
export const BOX_LEDGER_LIST_FIELDS = [
  'completedTasks',
  'decisions',
  'contracts',
  'openQuestions',
  'knownRisks',
  'fileOwnership',
  'handoffPoints',
]
export const BOX_LEDGER_FIELDS = [...BOX_LEDGER_TEXT_FIELDS, ...BOX_LEDGER_LIST_FIELDS]

function cleanText(value, max = 8000) {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'string' ? value : String(value)
  return text.replace(/\r\n?/g, '\n').trim().slice(0, max)
}

function cleanId(value, max = 120) {
  if (value === null || value === undefined) return ''
  return (typeof value === 'string' ? value : String(value)).trim().slice(0, max)
}

/** Normalize a repository-relative path/module id for dedupe and overlap checks. */
export function normalizeLedgerPath(value) {
  let p = cleanText(value, 500).replace(/\\/g, '/')
  while (p.startsWith('./')) p = p.slice(2)
  p = p.replace(/\/{2,}/g, '/').replace(/^\//, '')
  if (p.length > 1 && p.endsWith('/')) p = p.replace(/\/+$/g, '')
  return p
}

function isoTime(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback ?? null
  const ms = typeof value === 'number' ? value : Date.parse(String(value))
  if (!Number.isFinite(ms)) return fallback ?? null
  return new Date(ms).toISOString()
}

function uniquePush(list, entry, keyOf) {
  const key = keyOf(entry)
  if (list.some(existing => keyOf(existing) === key)) return false
  list.push(entry)
  return true
}

function stringArray(value, { maxItems = 500, maxLen = 8000 } = {}) {
  if (value === null || value === undefined) return []
  const raw = Array.isArray(value) ? value : [value]
  const out = []
  for (const item of raw) {
    let text = ''
    if (typeof item === 'string') text = cleanText(item, maxLen)
    else if (item && typeof item === 'object') {
      if (typeof item.path === 'string') text = cleanText(item.path, maxLen)
      else if (typeof item.text === 'string') text = cleanText(item.text, maxLen)
      else if (typeof item.title === 'string') text = cleanText(item.title, maxLen)
    }
    if (!text || out.includes(text)) continue
    out.push(text)
    if (out.length >= maxItems) break
  }
  return out
}

function artifactLines(value) {
  if (value === null || value === undefined) return []
  const raw = Array.isArray(value) ? value : [value]
  const out = []
  for (const item of raw) {
    let text = ''
    if (typeof item === 'string') text = cleanText(item, 1000)
    else if (item && typeof item === 'object') {
      const title = cleanText(item.title || item.name || item.path || item.url || '', 300)
      const locator = cleanText(item.path || item.url || '', 500)
      text = title && locator && title !== locator ? `${title}（${locator}）` : (title || locator)
    }
    if (!text || out.includes(text)) continue
    out.push(text)
    if (out.length >= 200) break
  }
  return out
}

function normalizeTextEntry(raw, { field, source, now, strict = false }) {
  let text = ''
  let taskId = ''
  let entrySource = source
  let updatedAt = now
  if (typeof raw === 'string') text = cleanText(raw)
  else if (raw && typeof raw === 'object') {
    text = cleanText(raw.text ?? raw.summary ?? raw.conclusion ?? raw.title ?? '')
    taskId = cleanId(raw.taskId ?? raw.task_id ?? '')
    entrySource = cleanId(raw.source) || source
    updatedAt = isoTime(raw.updatedAt ?? raw.at, now) || now
  }
  if (!text) {
    if (strict) throw new Error(`账本字段 ${field} 的条目必须包含非空 text`)
    return null
  }
  return { text, taskId, source: entrySource, updatedAt }
}

function normalizeCompletedTask(raw, { source, now, strict = false }) {
  if (typeof raw === 'string') {
    if (strict) throw new Error('完成任务账本条目必须包含 taskId')
    return { taskId: '', title: '', summary: cleanText(raw), changedFiles: [], interfaceChanges: [], decisions: [], artifacts: [], source, updatedAt: now }
  }
  if (!raw || typeof raw !== 'object') {
    if (strict) throw new Error('完成任务账本条目必须是对象（至少包含 taskId）')
    return null
  }
  const taskId = cleanId(raw.taskId ?? raw.task_id ?? raw.id ?? '')
  if (strict && !taskId) throw new Error('完成任务账本条目必须包含 taskId')
  const summary = cleanText(raw.summary ?? raw.conclusion ?? raw.result ?? raw.text ?? '', 12000)
  const title = cleanText(raw.title ?? '', 500)
  const changedFiles = []
  for (const file of stringArray(raw.changedFiles ?? raw.changed_files ?? raw.files ?? [])) {
    const normalizedPath = normalizeLedgerPath(file)
    if (normalizedPath && !changedFiles.includes(normalizedPath)) changedFiles.push(normalizedPath)
  }
  const interfaceChanges = stringArray(raw.interfaceChanges ?? raw.interface_changes ?? raw.apiChanges ?? raw.interfaces ?? [])
  const decisions = stringArray(raw.decisions ?? [])
  const artifacts = artifactLines(raw.artifacts ?? [])
  const entrySource = cleanId(raw.source) || source
  const updatedAt = isoTime(raw.updatedAt ?? raw.at, now) || now
  if (!taskId && !summary && !title && !changedFiles.length && !interfaceChanges.length) {
    if (strict) throw new Error('完成任务账本条目必须包含 taskId、结论或改动信息')
    return null
  }
  return { taskId, title, summary, changedFiles, interfaceChanges, decisions, artifacts, source: entrySource, updatedAt }
}

function completedTaskKey(entry) {
  return entry.taskId || `__no-task__:${entry.title}:${entry.summary.slice(0, 80)}`
}

function normalizeFileOwnership(raw, { field = 'fileOwnership', source, now, strict = false }) {
  let pathValue = ''
  let moduleValue = ''
  let taskId = ''
  let note = ''
  let entrySource = source
  let updatedAt = now
  if (typeof raw === 'string') pathValue = normalizeLedgerPath(raw)
  else if (raw && typeof raw === 'object') {
    pathValue = normalizeLedgerPath(raw.path ?? raw.file ?? '')
    moduleValue = cleanText(raw.module ?? raw.moduleName ?? '', 500)
    taskId = cleanId(raw.taskId ?? raw.task_id ?? '')
    note = cleanText(raw.note ?? raw.description ?? '', 2000)
    entrySource = cleanId(raw.source) || source
    updatedAt = isoTime(raw.updatedAt ?? raw.at, now) || now
  }
  if (!pathValue && !moduleValue) {
    if (strict) throw new Error(`账本字段 ${field} 的条目必须包含 path 或 module`)
    return null
  }
  return { path: pathValue, module: moduleValue, taskId, note, source: entrySource, updatedAt }
}

function fileOwnershipKey(entry) {
  return `${entry.path}::${entry.module}::${entry.taskId}`
}

function normalizeHandoffPoint(raw, { source, now, strict = false }) {
  let otherBoxId = ''
  let files = []
  let note = ''
  let taskId = ''
  let entrySource = source
  let updatedAt = now
  if (typeof raw === 'string') note = cleanText(raw, 4000)
  else if (raw && typeof raw === 'object') {
    otherBoxId = cleanId(raw.otherBoxId ?? raw.boxId ?? raw.toBoxId ?? '')
    files = stringArray(raw.files ?? raw.paths ?? raw.fileOwnership ?? []).map(normalizeLedgerPath).filter(Boolean)
    note = cleanText(raw.note ?? raw.summary ?? raw.description ?? '', 4000)
    taskId = cleanId(raw.taskId ?? raw.task_id ?? '')
    entrySource = cleanId(raw.source) || source
    updatedAt = isoTime(raw.updatedAt ?? raw.at, now) || now
  }
  if (!otherBoxId && !note && !files.length) {
    if (strict) throw new Error('交接点条目必须包含 otherBoxId、files 或 note')
    return null
  }
  return { otherBoxId, files, note, taskId, source: entrySource, updatedAt }
}

function handoffKey(entry) {
  return `${entry.otherBoxId}|${entry.files.join(',')}|${entry.note}`
}

function normalizeTextEntries(value, { field, source, now, strict }) {
  if (value === null || value === undefined) return []
  if (!Array.isArray(value)) {
    if (strict) throw new Error(`账本字段 ${field} 必须是数组`)
    return []
  }
  const out = []
  for (const item of value) {
    const entry = normalizeTextEntry(item, { field, source, now, strict })
    if (entry) uniquePush(out, entry, item => item.text)
  }
  return out
}

function normalizeCompletedTaskList(value, { source, now, strict }) {
  if (value === null || value === undefined) return []
  if (!Array.isArray(value)) {
    if (strict) throw new Error('账本字段 completedTasks 必须是数组')
    return []
  }
  const out = []
  for (const item of value) {
    const entry = normalizeCompletedTask(item, { source, now, strict })
    if (entry) uniquePush(out, entry, completedTaskKey)
  }
  return out
}

function normalizeFileOwnershipList(value, { source, now, strict }) {
  if (value === null || value === undefined) return []
  if (!Array.isArray(value)) {
    if (strict) throw new Error('账本字段 fileOwnership 必须是数组')
    return []
  }
  const out = []
  for (const item of value) {
    const entry = normalizeFileOwnership(item, { source, now, strict })
    if (entry) uniquePush(out, entry, fileOwnershipKey)
  }
  return out
}

function normalizeHandoffList(value, { source, now, strict }) {
  if (value === null || value === undefined) return []
  if (!Array.isArray(value)) {
    if (strict) throw new Error('账本字段 handoffPoints 必须是数组')
    return []
  }
  const out = []
  for (const item of value) {
    const entry = normalizeHandoffPoint(item, { source, now, strict })
    if (entry) uniquePush(out, entry, handoffKey)
  }
  return out
}

/** Empty ledger with every field present (used when a box is first created). */
export function emptyBoxLedger({ responsibilities = '', source = 'init', updatedAt = null } = {}) {
  return {
    schemaVersion: BOX_LEDGER_SCHEMA_VERSION,
    responsibilities: cleanText(responsibilities, 20000),
    completedTasks: [],
    decisions: [],
    contracts: [],
    openQuestions: [],
    knownRisks: [],
    fileOwnership: [],
    handoffPoints: [],
    updatedAt: isoTime(updatedAt, null),
    source: cleanId(source) || 'init',
  }
}

/**
 * Lenient normalization for loaded state and API reads. Unknown fields are
 * dropped; malformed list entries are skipped; missing fields become empty.
 */
export function normalizeBoxLedger(raw, { source = 'init', now = null, responsibilities = '' } = {}) {
  const at = isoTime(now, null)
  const base = emptyBoxLedger({ responsibilities: cleanText(raw?.responsibilities ?? responsibilities, 20000), source: raw?.source || source, updatedAt: raw?.updatedAt ?? at })
  if (!raw || typeof raw !== 'object') return base
  return {
    schemaVersion: BOX_LEDGER_SCHEMA_VERSION,
    responsibilities: cleanText(raw.responsibilities ?? responsibilities, 20000),
    completedTasks: normalizeCompletedTaskList(raw.completedTasks, { source: base.source, now: base.updatedAt || at, strict: false }),
    decisions: normalizeTextEntries(raw.decisions, { field: 'decisions', source: base.source, now: base.updatedAt || at, strict: false }),
    contracts: normalizeTextEntries(raw.contracts, { field: 'contracts', source: base.source, now: base.updatedAt || at, strict: false }),
    openQuestions: normalizeTextEntries(raw.openQuestions, { field: 'openQuestions', source: base.source, now: base.updatedAt || at, strict: false }),
    knownRisks: normalizeTextEntries(raw.knownRisks, { field: 'knownRisks', source: base.source, now: base.updatedAt || at, strict: false }),
    fileOwnership: normalizeFileOwnershipList(raw.fileOwnership, { source: base.source, now: base.updatedAt || at, strict: false }),
    handoffPoints: normalizeHandoffList(raw.handoffPoints, { source: base.source, now: base.updatedAt || at, strict: false }),
    updatedAt: isoTime(raw.updatedAt, at),
    source: cleanId(raw.source) || base.source,
  }
}

/**
 * Apply a strict patch to a ledger.
 *
 * Update semantics:
 *  - `responsibilities`: scalar replace when the key is present.
 *  - `completedTasks`: upsert by taskId; an existing task keeps fields not
 *    supplied by the patch (so repeated partial writes do not wipe data).
 *  - `decisions/contracts/openQuestions/knownRisks`: append + dedupe by text.
 *  - `fileOwnership`: append + dedupe by (path, module, taskId).
 *  - `handoffPoints`: append + dedupe by (otherBoxId, files, note).
 *  - `replaceFields`: listed array fields are replaced (cleared when the key
 *    is absent from the patch) instead of append/upsert.
 *  - `updatedAt` and `source` always reflect the current update.
 */
export function applyBoxLedgerPatch(current, patch = {}, { now = Date.now(), source = 'unknown', replaceFields = [] } = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('账本更新内容必须是对象')
  const allowed = new Set(BOX_LEDGER_FIELDS)
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) throw new Error(`账本不支持字段：${key}`)
  }
  if (replaceFields !== undefined && replaceFields !== null && !Array.isArray(replaceFields)) throw new Error('replaceFields 必须是数组')
  const replaceSet = new Set(Array.isArray(replaceFields) ? replaceFields : [])
  for (const field of replaceSet) {
    if (!BOX_LEDGER_LIST_FIELDS.includes(field)) throw new Error(`replaceFields 只能包含数组字段：${field}`)
  }
  const nowIso = isoTime(now, new Date().toISOString())
  const safeSource = cleanId(source) || 'unknown'
  const next = normalizeBoxLedger(current, { source: safeSource, now: nowIso })
  const ctx = { source: safeSource, now: nowIso, strict: true }

  if ('responsibilities' in patch) {
    if (patch.responsibilities !== null && patch.responsibilities !== undefined && typeof patch.responsibilities !== 'string') {
      throw new Error('账本字段 responsibilities 必须是字符串')
    }
    next.responsibilities = cleanText(patch.responsibilities ?? '', 20000)
  }

  const listNormalizers = {
    completedTasks: value => normalizeCompletedTaskList(value, ctx),
    decisions: value => normalizeTextEntries(value, { field: 'decisions', ...ctx }),
    contracts: value => normalizeTextEntries(value, { field: 'contracts', ...ctx }),
    openQuestions: value => normalizeTextEntries(value, { field: 'openQuestions', ...ctx }),
    knownRisks: value => normalizeTextEntries(value, { field: 'knownRisks', ...ctx }),
    fileOwnership: value => normalizeFileOwnershipList(value, ctx),
    handoffPoints: value => normalizeHandoffList(value, ctx),
  }

  for (const field of BOX_LEDGER_LIST_FIELDS) {
    const present = field in patch
    if (replaceSet.has(field)) {
      const raw = present ? patch[field] : []
      if (raw !== null && raw !== undefined && !Array.isArray(raw)) throw new Error(`账本字段 ${field} 必须是数组`)
      next[field] = listNormalizers[field](raw ?? [])
      continue
    }
    if (!present) continue
    const raw = patch[field]
    if (raw !== null && raw !== undefined && !Array.isArray(raw)) throw new Error(`账本字段 ${field} 必须是数组`)
    if (field === 'completedTasks') {
      const list = raw ?? []
      for (const item of list) {
        const incoming = normalizeCompletedTask(item, ctx)
        if (!incoming) continue
        const idx = next.completedTasks.findIndex(existing => existing.taskId && existing.taskId === incoming.taskId)
        if (idx >= 0) {
          const existing = next.completedTasks[idx]
          const obj = item && typeof item === 'object' ? item : {}
          // Keep fields the patch did not mention; explicit empty arrays/strings replace.
          // Use the normalized incoming values so alias keys (files/conclusion/...) override too.
          const merged = { ...existing }
          if ('title' in obj) merged.title = incoming.title
          if (['summary', 'conclusion', 'result', 'text'].some(key => key in obj)) merged.summary = incoming.summary
          if (['changedFiles', 'changed_files', 'files'].some(key => key in obj)) merged.changedFiles = incoming.changedFiles
          if (['interfaceChanges', 'interface_changes', 'apiChanges', 'interfaces'].some(key => key in obj)) merged.interfaceChanges = incoming.interfaceChanges
          if ('decisions' in obj) merged.decisions = incoming.decisions
          if ('artifacts' in obj) merged.artifacts = incoming.artifacts
          if (['taskId', 'task_id', 'id'].some(key => key in obj)) merged.taskId = incoming.taskId
          merged.source = cleanId(obj.source) || safeSource
          merged.updatedAt = nowIso
          next.completedTasks[idx] = normalizeCompletedTask(merged, { ...ctx, source: merged.source, now: nowIso })
        } else uniquePush(next.completedTasks, incoming, completedTaskKey)
      }
    } else {
      const entries = listNormalizers[field](raw ?? [])
      const keyOf = field === 'fileOwnership' ? fileOwnershipKey : field === 'handoffPoints' ? handoffKey : entry => entry.text
      for (const entry of entries) uniquePush(next[field], entry, keyOf)
    }
  }

  next.schemaVersion = BOX_LEDGER_SCHEMA_VERSION
  next.updatedAt = nowIso
  next.source = safeSource
  return next
}

function oneLine(value) {
  return cleanText(value, 20000).replace(/\s*\n\s*/g, ' ').trim()
}

function code(value) {
  const text = oneLine(value).replace(/`/g, "'")
  return `\`${text}\``
}

function metaText(entry) {
  const parts = []
  if (entry.taskId) parts.push(`任务 ${entry.taskId}`)
  if (entry.source) parts.push(`来源：${entry.source}`)
  if (entry.updatedAt) parts.push(`更新时间：${entry.updatedAt}`)
  return parts.length ? `（${parts.join('｜')}）` : ''
}

function listOrEmpty(lines) {
  if (!lines.length) lines.push('- （暂无）')
  return lines
}

export function safeLedgerBoxId(boxId) {
  const raw = cleanId(boxId || 'box', 80).replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^\.+$/, 'box')
  return raw || 'box'
}

/** Repository-relative Markdown path for one box (always forward slashes). */
export function boxLedgerRelativePath(boxId) {
  return `.collab/context/${safeLedgerBoxId(boxId)}.md`
}

/**
 * Generate the human/model-readable Markdown for one box. Deterministic for a
 * given ledger and includes the ledger's updatedAt/source near the top.
 */
export function boxLedgerMarkdown(project, box, ledgerInput) {
  const ledger = normalizeBoxLedger(ledgerInput, { source: box?.ledger?.source || 'unknown', now: ledgerInput?.updatedAt || null })
  const projectName = oneLine(project?.name || '') || '（未命名工程）'
  const boxName = oneLine(box?.name || '') || '（未命名协作框）'
  const boxId = safeLedgerBoxId(box?.id || 'box')
  const lines = []
  lines.push(`# 协作框交接账本 · ${boxId}「${boxName}」`)
  lines.push('')
  lines.push(`- 工程：${projectName}`)
  lines.push(`- 更新时间：${ledger.updatedAt || '（未更新）'}`)
  lines.push(`- 来源：${ledger.source || '（未知）'}`)
  lines.push('- 说明：本文件由 AI 协作工作台根据工程状态自动生成/更新，请勿手工直接编辑；内容以工程状态中的协作框账本为准。')
  lines.push('')
  lines.push('## 长期职责')
  lines.push(ledger.responsibilities ? oneLine(ledger.responsibilities) : '（暂无）')
  lines.push('')
  lines.push(`## 已完成任务（${ledger.completedTasks.length}）`)
  if (!ledger.completedTasks.length) lines.push('（暂无）')
  for (const task of ledger.completedTasks) {
    lines.push(`### ${task.taskId || '（未编号任务）'}${task.title ? ` ${oneLine(task.title)}` : ''}`)
    lines.push(`- 结论：${task.summary ? oneLine(task.summary) : '（无）'}`)
    lines.push(`- 改动文件：${task.changedFiles.length ? task.changedFiles.map(code).join('、') : '（无）'}`)
    lines.push(`- 接口变更：${task.interfaceChanges.length ? task.interfaceChanges.map(oneLine).join('；') : '（无）'}`)
    if (task.decisions.length) lines.push(`- 关键决策：${task.decisions.map(oneLine).join('；')}`)
    if (task.artifacts.length) lines.push(`- 产物：${task.artifacts.map(oneLine).join('；')}`)
    lines.push(`- 来源：${task.source || '（未知）'}；更新时间：${task.updatedAt || '（未知）'}`)
    lines.push('')
  }
  if (ledger.completedTasks.length) lines.pop()

  const sections = [
    ['关键决策', 'decisions', ledger.decisions],
    ['约定 / 接口契约', 'contracts', ledger.contracts],
    ['未决问题', 'openQuestions', ledger.openQuestions],
    ['已知风险', 'knownRisks', ledger.knownRisks],
  ]
  for (const [title, , entries] of sections) {
    lines.push('')
    lines.push(`## ${title}（${entries.length}）`)
    const out = entries.map(entry => `- ${oneLine(entry.text)}${metaText(entry)}`)
    lines.push(...listOrEmpty(out))
  }

  lines.push('')
  lines.push(`## 相关文件 / 模块归属（${ledger.fileOwnership.length}）`)
  lines.push(...listOrEmpty(ledger.fileOwnership.map(entry => {
    const parts = []
    if (entry.path) parts.push(code(entry.path))
    if (entry.module) parts.push(`模块：${oneLine(entry.module)}`)
    if (entry.taskId) parts.push(`任务：${entry.taskId}`)
    if (entry.note) parts.push(`说明：${oneLine(entry.note)}`)
    parts.push(`来源：${entry.source || '（未知）'}`, `更新时间：${entry.updatedAt || '（未知）'}`)
    return `- ${parts.join('｜')}`
  })))

  lines.push('')
  lines.push(`## 与其他协作框的交接点（${ledger.handoffPoints.length}）`)
  lines.push(...listOrEmpty(ledger.handoffPoints.map(entry => {
    const parts = []
    if (entry.otherBoxId) parts.push(`↔ ${entry.otherBoxId}`)
    if (entry.files.length) parts.push(`文件：${entry.files.map(code).join('、')}`)
    if (entry.note) parts.push(oneLine(entry.note))
    if (entry.taskId) parts.push(`任务：${entry.taskId}`)
    parts.push(`来源：${entry.source || '（未知）'}`, `更新时间：${entry.updatedAt || '（未知）'}`)
    return `- ${parts.join('｜')}`
  })))

  lines.push('')
  return `${lines.join('\n')}\n`
}

export { normalizeBoxLedger as normalizeLedger }
