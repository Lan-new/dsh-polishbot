/**
 * T-24 / R-22 — pure presentation helpers for plan overlap hints and the fullscreen reader.
 * No React / DOM / network access; overlap detection results and gate semantics are untouched.
 */

export function overlapItemKindLabel(kind) {
  return kind === 'internal' ? '影响范围重叠' : '可能重复，先看账本'
}

export function overlapItemOrdinal(item) {
  const id = String((item && item.id) || '')
  const tail = Number(id.split(':')[1])
  if (Number.isFinite(tail) && tail >= 0) return tail + 1
  const index = Number(item && item.index)
  return Number.isFinite(index) && index >= 0 ? index + 1 : 1
}

/** Structured, lossless description of one overlap item for long-form reading. */
export function overlapItemDetail(item) {
  const source = item && typeof item === 'object' ? item : {}
  const raw = source.raw && typeof source.raw === 'object' ? source.raw : {}
  const kind = source.kind === 'internal' ? 'internal' : 'external'
  const message = String(source.message || raw.message || '')
  const touch = typeof raw.touch === 'string' ? raw.touch : ''
  const ordinal = overlapItemOrdinal(source)
  const checkLabel = kind === 'internal' ? '允许重叠（我已确认本项影响范围重叠）' : '已核实非重复，继续确认'
  if (kind === 'internal') {
    const tasks = Array.isArray(raw.tasks) ? raw.tasks : []
    const sources = tasks.map(task => {
      const label = task && task.label ? String(task.label) : ''
      const title = task && task.title ? String(task.title) : '未命名任务'
      const boxId = task && task.boxId ? String(task.boxId) : ''
      const boxName = task && task.boxName ? String(task.boxName) : ''
      return {
        label,
        title,
        boxId,
        boxName,
        text: `${label}「${title}」${boxId ? ` · ${boxId}${boxName && boxName !== boxId ? `「${boxName}」` : ''}` : ''}`,
      }
    })
    const headline = sources.length ? sources.map(one => `${one.label}「${one.title}」`).join('、') : '多个工作包影响同一范围'
    return {
      ordinal, kind, kindLabel: overlapItemKindLabel(kind), touch,
      headline,
      origin: touch ? `多个工作包均影响 ${touch}` : '多个工作包均影响同一范围',
      reference: '',
      sources: sources.map(one => one.text),
      sourceRows: sources,
      message,
      checkLabel,
      hasLongText: message.length > 240 || sources.some(one => one.text.length > 160),
    }
  }
  const task = raw.task && typeof raw.task === 'object' ? raw.task : {}
  const ref = raw.reference && typeof raw.reference === 'object' ? raw.reference : {}
  const origin = (task.label || task.title)
    ? `${task.label ? String(task.label) : ''}「${task.title ? String(task.title) : '未命名任务'}」${task.boxId ? ` · ${task.boxId}${task.boxName && task.boxName !== task.boxId ? `「${task.boxName}」` : ''}` : ''}`
    : ''
  let reference = ''
  if (raw.kind === 'history') {
    const box = ref.boxId ? `（${ref.boxId}${ref.boxName && ref.boxName !== ref.boxId ? `「${ref.boxName}」` : ''}）` : ''
    reference = `历史已合入任务 ${ref.taskId ? String(ref.taskId) : '—'}「${ref.title ? String(ref.title) : '未命名任务'}」${box}${ref.file ? ` · 改动文件 ${String(ref.file)}` : ''}`
  } else if (raw.kind === 'ledger') {
    const refType = ref.refType === 'fileOwnership' ? '文件归属' : (ref.refType === 'completedTask' ? '已完成任务' : '账本条目')
    const box = `${ref.boxId ? String(ref.boxId) : '—'}${ref.boxName && ref.boxName !== ref.boxId ? `「${String(ref.boxName)}」` : ''}`
    reference = `协作框 ${box}账本（${refType}）${ref.path ? ` · 文件 ${String(ref.path)}` : ''}${ref.module ? ` · 模块 ${String(ref.module)}` : ''}${ref.taskId ? ` · 任务 ${String(ref.taskId)}` : ''}${ref.note ? ` · 备注 ${String(ref.note)}` : ''}`
  }
  const sources = reference ? [reference] : []
  return {
    ordinal, kind, kindLabel: overlapItemKindLabel(kind), touch,
    headline: origin || (touch ? `影响 ${touch}` : '可能重复，先看账本'),
    origin,
    reference,
    sources,
    sourceRows: [],
    message,
    checkLabel,
    hasLongText: message.length > 240 || sources.some(one => one.length > 160),
  }
}

export function overlapReaderSummary({ items, checked } = {}) {
  const list = Array.isArray(items) ? items : []
  const map = checked && typeof checked === 'object' ? checked : {}
  const total = list.length
  const checkedCount = list.filter(item => item && map[item.id] === true).length
  const remaining = total - checkedCount
  const allChecked = total > 0 && remaining === 0
  const someChecked = checkedCount > 0 && !allChecked
  return {
    total, checkedCount, remaining, allChecked, someChecked,
    statusText: allChecked ? '全部已确认' : `待确认 ${remaining} 项`,
    ratioText: `已选 ${checkedCount}/${total}`,
    allLabel: allChecked ? '取消全选' : '一键全选',
  }
}

export function overlapSelectAllState(total, checkedCount) {
  const count = Math.max(0, Number(total) || 0)
  const selected = Math.min(count, Math.max(0, Number(checkedCount) || 0))
  return { allChecked: count > 0 && selected === count, someChecked: selected > 0 && selected < count }
}
