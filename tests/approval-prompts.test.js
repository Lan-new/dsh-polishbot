import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPendingPromptItems,
  isPromptEligibleBox,
  pickLocalized,
  summarizeApproval,
  updateSuppressedSessions,
} from '../client/approval-prompts.js'

const boxes = [
  { projectId: 'P-1', projectName: '工程一', boxId: 'BX-1', boxName: '提示词优化', sessionId: 's-a' },
  { projectId: 'P-2', projectName: '工程二', boxId: 'BX-1', boxName: '文档协作框', sessionId: 's-b' },
  { projectId: 'P-1', projectName: '工程一', boxId: 'BX-2', boxName: '已解绑框', sessionId: 's-c', unbound: true },
  { projectId: 'P-1', projectName: '工程一', boxId: 'BX-3', boxName: '归档框', sessionId: 's-d', archived: true },
]

function statusMap(entries) {
  const map = new Map()
  for (const [sessionId, pendingInteraction] of entries) {
    map.set(sessionId, { running: false, pendingInteraction, completionUnread: false })
  }
  return map
}

test('client approval interaction → prompt with box name and approval summary', () => {
  const map = statusMap([['s-a', {
    kind: 'approval',
    toolName: 'pwsh',
    callId: 'call_1',
    reason: 'escalate sandbox',
    displayReason: { en: 'Allow danger-full-access', zh: '允许本次操作使用 danger-full-access 权限：审批现场抓取' },
  }]])
  const items = buildPendingPromptItems({ statusMap: map, boxDirectory: boxes, pendingInputs: {}, currentProjectId: 'P-1' })
  assert.equal(items.length, 1)
  const item = items[0]
  assert.equal(item.sessionId, 's-a')
  assert.equal(item.boxId, 'BX-1')
  assert.equal(item.boxName, '提示词优化')
  assert.equal(item.projectName, '工程一')
  assert.equal(item.kind, 'approval')
  assert.equal(item.badge, '审批')
  assert.equal(item.source, 'client')
  assert.equal(item.title, '协作框「提示词优化」等待你确认审批')
  assert.match(item.detail, /pwsh/)
  assert.match(item.detail, /允许本次操作使用 danger-full-access 权限/)
  assert.equal(item.toolName, 'pwsh')
  assert.equal(item.currentProject, true)
})

test('fallback reason, displayReason localization and default detail', () => {
  assert.equal(pickLocalized({ en: 'Allow', zh: '允许' }), '允许')
  assert.equal(pickLocalized({ en: 'Allow' }), 'Allow')
  assert.equal(pickLocalized({ de: 'Erlauben' }), 'Erlauben')
  assert.equal(pickLocalized('  text  '), 'text')
  assert.equal(pickLocalized(null), '')
  assert.equal(summarizeApproval({ toolName: 'bash', reason: 'write outside workspace' }), 'bash · write outside workspace')
  assert.equal(summarizeApproval({}), '')

  const map = statusMap([
    ['s-a', { kind: 'approval', toolName: 'bash', reason: '需要写入工作区外' }],
    ['s-b', { kind: 'approval' }],
  ])
  const items = buildPendingPromptItems({ statusMap: map, boxDirectory: boxes, pendingInputs: {}, currentProjectId: 'P-1' })
  assert.equal(items.length, 2)
  const a = items.find(i => i.sessionId === 's-a')
  const b = items.find(i => i.sessionId === 's-b')
  assert.equal(a.detail, 'bash · 需要写入工作区外')
  assert.equal(b.detail, '请打开该会话，在审批卡片中允许或拒绝')
})

test('non-approval pending kinds get kind-specific copy', () => {
  const map = statusMap([
    ['s-a', { kind: 'question' }],
    ['s-b', { kind: 'plan-review' }],
    ['s-x', { kind: 'approval', toolName: 'pwsh' }], // not a box session
  ])
  const items = buildPendingPromptItems({ statusMap: map, boxDirectory: boxes, pendingInputs: {}, currentProjectId: 'P-1' })
  assert.equal(items.length, 2)
  const q = items.find(i => i.sessionId === 's-a')
  const p = items.find(i => i.sessionId === 's-b')
  assert.equal(q.title, '协作框「提示词优化」等待你回答问题')
  assert.equal(q.badge, '回答')
  assert.equal(p.title, '协作框「文档协作框」有待确认的分工方案')
  assert.equal(p.badge, '方案')
})

test('host pendingInputs is a generic fallback when the client has no details', () => {
  const items = buildPendingPromptItems({
    statusMap: new Map(),
    boxDirectory: boxes,
    pendingInputs: { 's-a': ['approval', 'question'], 's-b': ['other'], 's-c': ['approval'], 's-x': ['approval'] },
    currentProjectId: 'P-1',
  })
  assert.equal(items.length, 2, 'unbound/unknown sessions are ignored')
  const a = items.find(i => i.sessionId === 's-a')
  const b = items.find(i => i.sessionId === 's-b')
  assert.equal(a.source, 'host')
  assert.equal(a.kind, 'approval', 'approval wins when several kinds are pending')
  assert.equal(a.title, '协作框「提示词优化」等待你确认审批')
  assert.match(a.detail, /审批/)
  assert.equal(b.source, 'host')
  assert.equal(b.kind, 'other')
  assert.equal(b.title, '协作框「文档协作框」有待确认事项')
})

test('client detail overrides host fallback for the same session (no duplicates) and first box wins', () => {
  const duplicateBoxes = [...boxes, { projectId: 'P-1', projectName: '工程一', boxId: 'BX-9', boxName: '重复绑定框', sessionId: 's-a' }]
  const map = statusMap([['s-a', { kind: 'approval', toolName: 'pwsh', reason: 'x' }]])
  const items = buildPendingPromptItems({
    statusMap: map,
    boxDirectory: duplicateBoxes,
    pendingInputs: { 's-a': ['approval', 'question'] },
    currentProjectId: 'P-1',
  })
  assert.equal(items.length, 1)
  assert.equal(items[0].source, 'client')
  assert.equal(items[0].boxName, '提示词优化')
  assert.equal(items[0].detail, 'pwsh · x')
})

test('stable ordering: current project first, then box directory order', () => {
  const map = statusMap([
    ['s-b', { kind: 'approval', toolName: 'pwsh' }],
    ['s-a', { kind: 'approval', toolName: 'pwsh' }],
  ])
  const fromP2 = buildPendingPromptItems({ statusMap: map, boxDirectory: boxes, pendingInputs: {}, currentProjectId: 'P-2' })
  assert.deepEqual(fromP2.map(i => i.sessionId), ['s-b', 's-a'])
  const fromP1 = buildPendingPromptItems({ statusMap: map, boxDirectory: boxes, pendingInputs: {}, currentProjectId: 'P-1' })
  assert.deepEqual(fromP1.map(i => i.sessionId), ['s-a', 's-b'])
  const noProject = buildPendingPromptItems({ statusMap: map, boxDirectory: boxes, pendingInputs: {} })
  assert.deepEqual(noProject.map(i => i.sessionId), ['s-a', 's-b'])
  assert.equal(noProject.every(i => i.currentProject === false), true)
})

test('suppression hides host-only rows for locally resolved sessions until the host catches up', () => {
  const suppressed = new Set(['s-a'])
  const items = buildPendingPromptItems({
    statusMap: new Map(),
    boxDirectory: boxes,
    pendingInputs: { 's-a': ['approval'], 's-b': ['approval'] },
    currentProjectId: 'P-1',
    suppressed,
  })
  assert.deepEqual(items.map(i => i.sessionId), ['s-b'], 'resolved session s-a is not re-shown by stale host data')
})

test('updateSuppressedSessions lifecycle', () => {
  // Client resolves while host still lists the session → suppress.
  let suppressed = updateSuppressedSessions(new Set(['s-a']), new Set(), { 's-a': ['approval'] }, new Set())
  assert.deepEqual([...suppressed], ['s-a'])
  // Still pending on host → stays suppressed across renders.
  suppressed = updateSuppressedSessions(new Set(), new Set(), { 's-a': ['approval'] }, suppressed)
  assert.deepEqual([...suppressed], ['s-a'])
  // Host catches up (no longer pending) → release suppression.
  suppressed = updateSuppressedSessions(new Set(), new Set(), {}, suppressed)
  assert.deepEqual([...suppressed], [])
  // Client has the session again (e.g. a new approval) → never suppressed.
  suppressed = updateSuppressedSessions(new Set(['s-a']), new Set(['s-a']), { 's-a': ['approval'] }, new Set(['s-a']))
  assert.deepEqual([...suppressed], [])
  // Resolution when the host has already caught up → nothing to suppress.
  suppressed = updateSuppressedSessions(new Set(['s-a']), new Set(), {}, new Set())
  assert.deepEqual([...suppressed], [])
  // Fresh page load: client map never had the session → no suppression (host fallback shows).
  suppressed = updateSuppressedSessions(new Set(), new Set(), { 's-b': ['approval'] }, new Set())
  assert.deepEqual([...suppressed], [])
})

test('empty / malformed inputs produce no prompts', () => {
  assert.deepEqual(buildPendingPromptItems(), [])
  assert.deepEqual(buildPendingPromptItems({ statusMap: null, boxDirectory: null, pendingInputs: null }), [])
  assert.deepEqual(buildPendingPromptItems({ statusMap: new Map([['s-a', { pendingInteraction: null }]]), boxDirectory: boxes }), [])
  assert.deepEqual(buildPendingPromptItems({ statusMap: new Map(), boxDirectory: boxes, pendingInputs: { 's-a': [], 's-b': 'approval' } }), [])
})

test('isPromptEligibleBox: 活动协作框才可提示；归档/解绑/暂停/会话失效均不可提示', () => {
  const base = { sessionId: 's-x', projectId: 'P-1', boxId: 'BX-1' }
  assert.equal(isPromptEligibleBox(base), true)
  assert.equal(isPromptEligibleBox({ ...base, paused: true }), false)
  assert.equal(isPromptEligibleBox({ ...base, unbound: true }), false)
  assert.equal(isPromptEligibleBox({ ...base, archived: true }), false)
  assert.equal(isPromptEligibleBox({ ...base, live: false }), false)
  assert.equal(isPromptEligibleBox({ ...base, live: true }), true)
  assert.equal(isPromptEligibleBox({ ...base, live: undefined }), true, '托管端未提供 live（旧版/未知）时不误隐藏')
  assert.equal(isPromptEligibleBox({ ...base, paused: false, live: null }), true)
  assert.equal(isPromptEligibleBox({}), false)
  assert.equal(isPromptEligibleBox(null), false)
})

test('两协作框同时待确认：分别提示、各自一行；处理其中一个只消除对应项', () => {
  const lifeBoxes = [
    { projectId: 'P-1', projectName: '工程一', boxId: 'BX-1', boxName: '协作框甲', sessionId: 's-a', paused: false, live: true },
    { projectId: 'P-1', projectName: '工程一', boxId: 'BX-2', boxName: '协作框乙', sessionId: 's-b', paused: false, live: true },
  ]
  const both = statusMap([
    ['s-a', { kind: 'approval', toolName: 'pwsh', reason: '甲审批' }],
    ['s-b', { kind: 'question' }],
  ])
  const hostPending = { 's-a': ['approval'], 's-b': ['question'] }
  const initial = buildPendingPromptItems({ statusMap: both, boxDirectory: lifeBoxes, pendingInputs: hostPending, currentProjectId: 'P-1' })
  assert.equal(initial.length, 2, '两个协作框两条提示，数量正确')
  assert.deepEqual(initial.map(i => i.sessionId), ['s-a', 's-b'])
  assert.deepEqual(initial.map(i => i.title), ['协作框「协作框甲」等待你确认审批', '协作框「协作框乙」等待你回答问题'])
  assert.equal(new Set(initial.map(i => i.key)).size, 2, 'key 唯一不重复')

  // 甲处理完成（客户端先消失），宿主仍滞后报告甲 → 只抑制甲，乙提示保持。
  const eligible = new Set(['s-a', 's-b'])
  let suppressed = updateSuppressedSessions(new Set(['s-a', 's-b']), new Set(['s-b']), hostPending, new Set(), eligible)
  assert.deepEqual([...suppressed], ['s-a'])
  const afterA = buildPendingPromptItems({ statusMap: statusMap([['s-b', { kind: 'question' }]]), boxDirectory: lifeBoxes, pendingInputs: hostPending, currentProjectId: 'P-1', suppressed })
  assert.deepEqual(afterA.map(i => i.sessionId), ['s-b'], '只剩乙，甲的残留宿主数据被抑制')
  assert.equal(afterA[0].title, '协作框「协作框乙」等待你回答问题')
  assert.equal(afterA.length, 1, '数量随处理减少')

  // 宿主追上（只剩乙）→ 释放甲的抑制。
  suppressed = updateSuppressedSessions(new Set(['s-b']), new Set(['s-b']), { 's-b': ['question'] }, suppressed, eligible)
  assert.deepEqual([...suppressed], [])
  // 乙也处理完成（宿主也已清空）→ 无提示、无残留。
  suppressed = updateSuppressedSessions(new Set(['s-b']), new Set(), {}, suppressed, eligible)
  const done = buildPendingPromptItems({ statusMap: new Map(), boxDirectory: lifeBoxes, pendingInputs: {}, currentProjectId: 'P-1', suppressed })
  assert.deepEqual(done, [])
  assert.deepEqual([...suppressed], [])
})

test('刷新/切换工程恢复：客户端状态为空时由宿主兜底恢复提示；切换工程只改排序不漏项', () => {
  const lifeBoxes = [
    { projectId: 'P-1', projectName: '工程一', boxId: 'BX-1', boxName: '协作框甲', sessionId: 's-a', paused: false, live: true },
    { projectId: 'P-2', projectName: '工程二', boxId: 'BX-1', boxName: '协作框乙', sessionId: 's-b', paused: false, live: true },
  ]
  const hostPending = { 's-a': ['approval'], 's-b': ['question'] }
  // 刷新后 uiSession.sessionStatus 为空、抑制集合重置：宿主兜底在 1 次轮询内恢复两条提示。
  const refreshed = buildPendingPromptItems({ statusMap: new Map(), boxDirectory: lifeBoxes, pendingInputs: hostPending, currentProjectId: 'P-1', suppressed: new Set() })
  assert.deepEqual(refreshed.map(i => i.sessionId), ['s-a', 's-b'], '刷新后恢复显示，不漏报')
  assert.deepEqual(refreshed.map(i => i.kind), ['approval', 'question'])
  // 切到工程二：两条提示都在，只是当前工程（s-b）优先。
  const switched = buildPendingPromptItems({ statusMap: new Map(), boxDirectory: lifeBoxes, pendingInputs: hostPending, currentProjectId: 'P-2', suppressed: new Set() })
  assert.deepEqual(switched.map(i => i.sessionId), ['s-b', 's-a'], '切换工程后提示仍恢复显示且排序正确')
  assert.equal(switched.length, 2)
})

test('取消/会话结束/失败/协作框暂停/关闭：对应提示被清除（客户端与宿主来源均不显示）', () => {
  const map = statusMap([
    ['s-a', { kind: 'approval', toolName: 'pwsh', reason: '旧审批' }],
    ['s-b', { kind: 'approval', toolName: 'pwsh', reason: '旧审批' }],
    ['s-c', { kind: 'approval', toolName: 'pwsh', reason: '旧审批' }],
    ['s-d', { kind: 'question' }],
  ])
  const hostPending = { 's-a': ['approval'], 's-b': ['approval'], 's-c': ['approval'], 's-d': ['question'] }
  const mixed = [
    { projectId: 'P-1', projectName: '工程一', boxId: 'BX-1', boxName: '暂停框', sessionId: 's-a', paused: true, live: true },
    { projectId: 'P-1', projectName: '工程一', boxId: 'BX-2', boxName: '结束框', sessionId: 's-b', paused: false, live: false },
    { projectId: 'P-1', projectName: '工程一', boxId: 'BX-3', boxName: '归档框', sessionId: 's-c', paused: false, live: true, archived: true },
    { projectId: 'P-1', projectName: '工程一', boxId: 'BX-4', boxName: '解绑框', sessionId: 's-d', paused: false, live: true, unbound: true },
  ]
  const items = buildPendingPromptItems({ statusMap: map, boxDirectory: mixed, pendingInputs: hostPending, currentProjectId: 'P-1' })
  assert.deepEqual(items, [], '暂停/结束或失败/归档/解绑的残留待确认全部清除')
  // 即使客户端 sessionStatus 尚未同步（刷新后），宿主兜底同样不显示这些框。
  const hostOnly = buildPendingPromptItems({ statusMap: new Map(), boxDirectory: mixed, pendingInputs: hostPending, currentProjectId: 'P-1' })
  assert.deepEqual(hostOnly, [])
  // 正常运行中的同批其他协作框不受影响。
  const withLive = [...mixed, { projectId: 'P-1', projectName: '工程一', boxId: 'BX-5', boxName: '正常框', sessionId: 's-e', paused: false, live: true }]
  const liveItems = buildPendingPromptItems({
    statusMap: statusMap([['s-e', { kind: 'approval', toolName: 'pwsh' }]]),
    boxDirectory: withLive,
    pendingInputs: { ...hostPending, 's-e': ['approval'] },
    currentProjectId: 'P-1',
  })
  assert.deepEqual(liveItems.map(i => i.sessionId), ['s-e'])
})

test('updateSuppressedSessions: 不可提示/已移除协作框的抑制项被清理；暂停恢复后不保留陈旧抑制', () => {
  const eligible = new Set(['s-a'])
  // s-a 仍可提示、宿主仍滞后 → 保留抑制；s-b 已被暂停/移除（不在 eligible）→ 清理。
  const next = updateSuppressedSessions(new Set(['s-a', 's-b']), new Set(), { 's-a': ['approval'], 's-b': ['approval'] }, new Set(['s-a', 's-b', 's-x']), eligible)
  assert.deepEqual([...next].sort(), ['s-a'])
  // 未提供 eligible 时保持旧行为（仅按宿主数据释放）。
  const legacy = updateSuppressedSessions(new Set(['s-a']), new Set(), { 's-a': ['approval'] }, new Set(['s-a']))
  assert.deepEqual([...legacy], ['s-a'])
})
