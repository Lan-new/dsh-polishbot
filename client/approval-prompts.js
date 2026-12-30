/**
 * Pure helpers for the workbench's "waiting for your confirmation" prompts.
 *
 * Primary data is the browser-side `uiSession.sessionStatus` snapshot: every
 * SessionStatus carries a `pendingInteraction` object populated by the native
 * approval/question plugins (rich: toolName / reason / displayReason) and is
 * event-driven. The host snapshot `pendingInputs` (pending forwarded Remote
 * events, kinds only) is used as a fallback and reconciliation source.
 */

export const PENDING_KIND_LABEL = {
  approval: '审批',
  question: '回答',
  'plan-review': '方案',
  other: '待确认',
}

export const PENDING_KIND_TITLE = {
  approval: '等待你确认审批',
  question: '等待你回答问题',
  'plan-review': '有待确认的分工方案',
  other: '有待确认事项',
}

const CLIENT_DETAIL = {
  approval: '请打开该会话，在审批卡片中允许或拒绝',
  question: '请打开该会话回答问题',
  'plan-review': '请打开该会话确认或调整分工方案',
  other: '请打开该会话查看并处理',
}

const HOST_DETAIL = {
  approval: '有审批等待你处理（请打开该会话查看详情）',
  question: '有待你回答或确认的事项（请打开该会话查看详情）',
  other: '有待确认事项（请打开该会话查看详情）',
}

function asString(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function truncate(text, max = 96) {
  const value = asString(text)
  if (value.length <= max) return value
  return `${value.slice(0, max - 1)}…`
}

/** Pick the best localized string from a displayReason-shaped value. */
export function pickLocalized(value) {
  if (typeof value === 'string') return value.trim()
  if (!value || typeof value !== 'object') return ''
  for (const key of ['zh', 'zh-CN', 'zh_CN', 'en']) {
    const s = asString(value[key])
    if (s) return s
  }
  for (const key of Object.keys(value)) {
    const s = asString(value[key])
    if (s) return s
  }
  return ''
}

/** Approval summary text: "toolName · displayReason/reason" (when available). */
export function summarizeApproval(interaction) {
  const tool = asString(interaction?.toolName)
  const reason = asString(pickLocalized(interaction?.displayReason)) || asString(interaction?.reason)
  const parts = []
  if (tool) parts.push(tool)
  if (reason) parts.push(reason)
  return parts.length ? truncate(parts.join(' · '), 110) : ''
}

function normalizeKind(interaction) {
  const kind = interaction?.kind
  if (kind === 'approval' || kind === 'question' || kind === 'plan-review') return kind
  return 'other'
}

/**
 * Whether a box-directory row may produce a prompt at all.
 *
 * Archived/unbound/paused boxes never show prompts, and a session whose agent
 * is gone (`live === false`, i.e. ended/failed/closed) can no longer answer a
 * pending approval/question — both client details and host fallback rows are
 * dropped for it. `live` is optional: older hosts (or a box snapshot without
 * liveness) keep the previous behavior and never hide a live-looking prompt.
 */
export function isPromptEligibleBox(box) {
  const sid = asString(box?.sessionId)
  if (!sid) return false
  if (box.archived || box.unbound || box.paused) return false
  if (box.live === false) return false
  return true
}

/**
 * Suppression set for host-only fallback rows.
 *
 * When a session leaves the client `sessionStatus` map (the approval/question
 * was answered or withdrawn), the host snapshot can lag by one poll. Keep such
 * sessions suppressed until the host no longer reports them pending, so a
 * resolved prompt never briefly reappears. Sessions that were never seen in the
 * client map are not suppressed and stay visible through the generic host
 * fallback (e.g. right after a page reload).
 *
 * `eligibleSessionIds` (optional) is the set of box sessions that can still
 * show a prompt; suppressed rows for paused/unbound/dead/removed boxes are
 * dropped so the suppression set cannot retain stale ids.
 */
export function updateSuppressedSessions(prevClientIds, nextClientIds, hostPendingInputs, suppressed, eligibleSessionIds) {
  const next = new Set(suppressed instanceof Set ? suppressed : [])
  const prevIds = prevClientIds instanceof Set ? prevClientIds : new Set(prevClientIds || [])
  const nextIds = nextClientIds instanceof Set ? nextClientIds : new Set(nextClientIds || [])
  const hostPending = hostPendingInputs && typeof hostPendingInputs === 'object' ? hostPendingInputs : {}
  const eligible = eligibleSessionIds instanceof Set ? eligibleSessionIds : null
  const hostHas = id => Array.isArray(hostPending[id]) && hostPending[id].length > 0
  for (const id of nextIds) next.delete(id)
  for (const id of prevIds) {
    if (!nextIds.has(id) && hostHas(id)) next.add(id)
  }
  for (const id of [...next]) {
    if (nextIds.has(id) || !hostHas(id) || (eligible && !eligible.has(id))) next.delete(id)
  }
  return next
}

/**
 * Build the stable, deduplicated prompt list (one row per collaborating-box
 * session). Sessions not present in the box directory (steward sessions, etc.)
 * and unbound/archived boxes are ignored.
 *
 * @returns {Array<{key:string, sessionId:string, boxId:string, boxName:string, projectId:string,
 *   projectName:string, kind:string, badge:string, title:string, detail:string,
 *   source:'client'|'host', toolName:string, reason:string, order:number, currentProject:boolean}>}
 */
export function buildPendingPromptItems({ statusMap, boxDirectory, pendingInputs, currentProjectId = '', suppressed } = {}) {
  const boxes = new Map()
  const order = new Map()
  let index = 0
  for (const box of Array.isArray(boxDirectory) ? boxDirectory : []) {
    const sid = asString(box?.sessionId)
    if (isPromptEligibleBox(box) && !boxes.has(sid)) {
      boxes.set(sid, box)
      order.set(sid, index)
    }
    index += 1
  }

  const clientPending = new Map()
  if (statusMap && typeof statusMap.forEach === 'function') {
    statusMap.forEach((status, sid) => {
      const interaction = status && status.pendingInteraction
      if (sid && interaction && typeof interaction === 'object' && interaction.kind) clientPending.set(sid, interaction)
    })
  }

  const hostPending = pendingInputs && typeof pendingInputs === 'object' ? pendingInputs : {}
  const suppressedIds = suppressed instanceof Set ? suppressed : new Set()
  const sessionIds = new Set([...clientPending.keys()])
  for (const sid of Object.keys(hostPending)) sessionIds.add(sid)

  const items = []
  for (const sid of sessionIds) {
    const box = boxes.get(sid)
    if (!box) continue
    const interaction = clientPending.get(sid)
    const hostKinds = Array.isArray(hostPending[sid]) ? hostPending[sid] : []
    let kind
    let source
    let detail
    if (interaction) {
      kind = normalizeKind(interaction)
      source = 'client'
      detail = kind === 'approval' ? (summarizeApproval(interaction) || CLIENT_DETAIL.approval) : CLIENT_DETAIL[kind]
    } else {
      if (suppressedIds.has(sid) || !hostKinds.length) continue
      kind = hostKinds.includes('approval') ? 'approval' : hostKinds.includes('question') ? 'question' : 'other'
      source = 'host'
      detail = HOST_DETAIL[kind]
    }
    const boxName = asString(box.boxName) || asString(box.boxId) || '协作框'
    items.push({
      key: sid,
      sessionId: sid,
      boxId: asString(box.boxId),
      boxName,
      projectId: asString(box.projectId),
      projectName: asString(box.projectName),
      // T-46: optional identity/avatar carried from the box view when the caller
      // has it (Workbench enriches its own directory); pure pass-through, R-5 logic unchanged.
      boxIdentity: box.identity && typeof box.identity === 'object' ? box.identity : null,
      boxAvatar: box.avatar && typeof box.avatar === 'object' ? box.avatar : null,
      kind,
      badge: PENDING_KIND_LABEL[kind] || PENDING_KIND_LABEL.other,
      title: `协作框「${boxName}」${PENDING_KIND_TITLE[kind] || PENDING_KIND_TITLE.other}`,
      detail,
      source,
      toolName: source === 'client' ? asString(interaction?.toolName) : '',
      reason: source === 'client' ? truncate(asString(pickLocalized(interaction?.displayReason)) || asString(interaction?.reason)) : '',
      order: order.get(sid) ?? Number.MAX_SAFE_INTEGER,
      currentProject: Boolean(currentProjectId) && asString(box.projectId) === currentProjectId,
    })
  }
  items.sort((a, b) => {
    if (a.currentProject !== b.currentProject) return a.currentProject ? -1 : 1
    if (a.order !== b.order) return a.order - b.order
    return a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0
  })
  return items
}
