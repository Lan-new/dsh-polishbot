/**
 * Pure, presentation-only helpers for the pending-plan header/overview.
 *
 * Everything here is derived at render time from data the plan already has
 * (`plan.tasks`, `project.boxes`, the linked `project.requirements` row); no
 * values are persisted or added to the plan/task data structures.
 */

export const PLAN_PRIORITY_ORDER = ['P0', 'P1', 'P2', 'P3']

function asString(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizePlanDate(value) {
  const text = asString(value)
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}

/** Resolve the requirement identity shown in the plan header. */
export function planRequirement(plan, requirements) {
  const id = asString(plan?.requirementId)
  const list = Array.isArray(requirements) ? requirements : []
  const requirement = id ? list.find(entry => entry && entry.id === id) : null
  return { id, title: asString(requirement?.title) }
}

/**
 * Derive the plan overview from the current task list and project boxes.
 * Only data that exists is returned; empty categories are omitted (no
 * placeholder values are invented for missing fields).
 *
 * @returns {{
 *   taskCount: number,
 *   priorities: Array<{ priority: string, count: number }>,
 *   boxes: Array<{ boxId: string, name: string, count: number, missing: boolean, unauthorized: boolean }>,
 *   milestones: string[],
 *   deadlineRange: { from: string, to: string } | null,
 * }}
 */
export function planOverview({ tasks, boxes } = {}) {
  const list = Array.isArray(tasks) ? tasks : []
  const boxList = Array.isArray(boxes) ? boxes : []
  const priorityCounts = new Map()
  const boxStats = new Map()
  const milestones = []
  let earliest = ''
  let latest = ''

  for (const task of list) {
    if (!task || typeof task !== 'object') continue

    const priority = asString(task.priority)
    if (PLAN_PRIORITY_ORDER.includes(priority)) {
      priorityCounts.set(priority, (priorityCounts.get(priority) || 0) + 1)
    }

    const boxId = asString(task.boxId)
    if (boxId) {
      let stat = boxStats.get(boxId)
      if (!stat) {
        const box = boxList.find(entry => entry && entry.id === boxId)
        const missing = !box || Boolean(box.unboundAt)
        const unauthorized = Boolean(box && !box.unboundAt && !box.stewardControllable)
        const boxName = asString(box?.name) || boxId
        stat = { boxId, name: boxName, count: 0, missing, unauthorized }
        boxStats.set(boxId, stat)
      }
      stat.count += 1
    }

    const milestone = asString(task.milestone)
    if (milestone && !milestones.includes(milestone)) milestones.push(milestone)

    const deadline = normalizePlanDate(task.deadline)
    if (deadline) {
      if (!earliest || deadline < earliest) earliest = deadline
      if (!latest || deadline > latest) latest = deadline
    }
  }

  return {
    taskCount: list.length,
    priorities: PLAN_PRIORITY_ORDER
      .filter(priority => priorityCounts.get(priority))
      .map(priority => ({ priority, count: priorityCounts.get(priority) })),
    boxes: [...boxStats.values()],
    milestones,
    deadlineRange: earliest ? { from: earliest, to: latest || earliest } : null,
  }
}

function splitCriteria(value) {
  if (Array.isArray(value)) return value.map(asString).filter(Boolean)
  const text = typeof value === 'string' ? value : ''
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
}

function splitTags(value) {
  if (Array.isArray(value)) return value.map(asString).filter(Boolean)
  if (typeof value === 'string') return value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean)
  return []
}

function splitTouches(value) {
  if (Array.isArray(value)) return value.map(asString).filter(Boolean)
  if (typeof value === 'string') return value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  return []
}

function alignmentObjects(value) {
  return Array.isArray(value) ? value.filter(entry => entry && typeof entry === 'object') : []
}

/**
 * T-31: presentation model for the pending-plan alignment area.
 * Only real ledger/history matches are returned; an absent/empty alignment
 * yields empty arrays plus hasData=false so the UI can hide the whole block.
 * Never invents files, task IDs or summaries.
 */
export function planAlignmentModel(alignment) {
  const source = alignment && typeof alignment === 'object' && !Array.isArray(alignment) ? alignment : {}
  const ledgerMatches = alignmentObjects(source.ledgerMatches).map(entry => {
    const files = splitTouches(entry.files)
    const matches = alignmentObjects(entry.matches).map(match => ({
      taskKey: asString(match.taskKey),
      taskLabel: asString(match.taskLabel),
      touch: asString(match.touch),
      file: asString(match.file),
    })).filter(match => match.taskKey || match.touch || match.file)
    return {
      kind: asString(entry.kind),
      taskId: asString(entry.taskId),
      title: asString(entry.title),
      summary: asString(entry.summary),
      boxId: asString(entry.boxId),
      boxName: asString(entry.boxName) || asString(entry.boxId),
      files,
      decisions: Array.isArray(entry.decisions) ? entry.decisions.map(asString).filter(Boolean) : [],
      ledgerRef: asString(entry.ledgerRef),
      matches,
    }
  }).filter(entry => entry.taskId || entry.title || entry.summary || entry.files.length)
  const fileOwnership = alignmentObjects(source.fileOwnership).map(entry => {
    const path = asString(entry.path)
    const module = asString(entry.module)
    const files = splitTouches(entry.files)
    const normalizedFiles = files.length ? files : [path, module].filter(Boolean)
    const matches = alignmentObjects(entry.matches).map(match => ({
      taskKey: asString(match.taskKey),
      taskLabel: asString(match.taskLabel),
      touch: asString(match.touch),
      file: asString(match.file),
    })).filter(match => match.taskKey || match.touch || match.file)
    return {
      boxId: asString(entry.boxId),
      boxName: asString(entry.boxName) || asString(entry.boxId),
      taskId: asString(entry.taskId),
      path,
      module,
      files: normalizedFiles,
      note: asString(entry.note),
      source: asString(entry.source),
      ledgerRef: asString(entry.ledgerRef),
      matches,
    }
  }).filter(entry => entry.path || entry.module || entry.taskId || entry.files.length)
  const dedupeNotes = alignmentObjects(source.dedupeNotes).map(entry => {
    if (typeof entry === 'string') return { message: asString(entry) }
    return {
      kind: asString(entry.kind),
      taskKey: asString(entry.taskKey),
      taskLabel: asString(entry.taskLabel),
      files: splitTouches(entry.files),
      otherTaskId: asString(entry.otherTaskId),
      boxId: asString(entry.boxId),
      boxName: asString(entry.boxName) || asString(entry.boxId),
      ledgerRef: asString(entry.ledgerRef),
      message: asString(entry.message),
      requiresAck: entry.requiresAck === true,
    }
  }).filter(entry => entry.message)
  const overlaps = alignmentObjects(source.overlaps).map(entry => ({
    kind: asString(entry.kind),
    touch: asString(entry.touch),
    files: splitTouches(entry.files),
    taskKeys: Array.isArray(entry.taskKeys) ? entry.taskKeys.map(asString).filter(Boolean) : [],
    taskLabels: Array.isArray(entry.taskLabels) ? entry.taskLabels.map(asString).filter(Boolean) : [],
    otherTaskId: asString(entry.otherTaskId),
    boxId: asString(entry.boxId),
    boxName: asString(entry.boxName) || asString(entry.boxId),
    ledgerRef: asString(entry.ledgerRef),
    message: asString(entry.message),
    requiresAck: entry.requiresAck === true,
  })).filter(entry => entry.message || entry.files.length || entry.taskKeys.length)
  return {
    ledgerMatches,
    fileOwnership,
    dedupeNotes,
    overlaps,
    hasData: ledgerMatches.length + fileOwnership.length + dedupeNotes.length + overlaps.length > 0,
  }
}

/**
 * Presentation model for one pending-plan task card (read-only overview).
 * Literal values come straight from the plan/draft task; only the box name and
 * the dependency titles are joined from the project boxes / sibling tasks.
 */
export function planTaskCard({ task, tasks, boxes } = {}) {
  const list = Array.isArray(tasks) ? tasks : []
  const boxList = Array.isArray(boxes) ? boxes : []
  const key = asString(task?.key)
  const boxId = asString(task?.boxId)
  const box = boxId ? boxList.find(entry => entry && entry.id === boxId) : null
  const boxMissing = !box || Boolean(box.unboundAt)
  const boxUnauthorized = Boolean(box && !box.unboundAt && !box.stewardControllable)
  const boxName = asString(box?.name) || boxId
  const dependencyKeys = Array.isArray(task?.dependsOn) ? task.dependsOn : []
  const dependencies = dependencyKeys.map(depKey => {
    const depId = asString(depKey)
    const dependency = list.find(entry => entry && entry.key === depId)
    const depTitle = asString(dependency?.title)
    return {
      key: depId,
      title: depTitle,
      missing: !dependency,
      label: dependency ? `#${depId} ${depTitle || '（未命名任务）'}` : `#${depId}（缺失）`,
    }
  })
  const criteria = splitCriteria(task?.criteria !== undefined ? task.criteria : task?.acceptanceCriteria)
  const description = typeof task?.description === 'string' ? task.description.trim() : ''
  return {
    key,
    seq: key ? `#${key.replace(/^#/, '')}` : '',
    title: asString(task?.title),
    priority: asString(task?.priority),
    boxId,
    boxName,
    boxMissing,
    boxUnauthorized,
    dependencies,
    milestone: asString(task?.milestone),
    deadline: normalizePlanDate(task?.deadline),
    tags: splitTags(task?.tags),
    touches: splitTouches(task?.touches),
    description,
    criteria,
    criteriaCount: criteria.length,
  }
}
