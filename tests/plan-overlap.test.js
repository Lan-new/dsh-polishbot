import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { buildRequirementPrompt, normalizeTouches } from '../host/engine.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}

async function propose(env, { projectId, stewardSessionId, text = '重叠校验测试', tasks, requirementId = null }) {
  if (!requirementId) {
    await env.engine.submitRequirement({ projectId, text })
    requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  }
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '测试方案', tasks })
  return { planId, requirementId, plan: env.engine.getProject(projectId).plans.find(p => p.id === planId) }
}

async function makeHistoryTask(env, { projectId, boxes, index = 1, title = '历史已合入任务', file = 'host/history.js', touches = [file] }) {
  const { taskId } = await env.engine.addManualTask({
    projectId, title, description: '历史任务', acceptanceCriteria: ['已合入'], boxId: boxes[index].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches,
  })
  const project = env.engine.getProject(projectId)
  const task = project.tasks.find(item => item.id === taskId)
  if (task && !task.gate2Approved && project.config.gates.startConfirmMode === 'task') {
    await env.engine.confirmGate2({ projectId, taskId })
  }
  await env.engine.report({ sessionId: boxes[index].sessionId, taskId, attempt: 1, outcome: 'done', summary: '已合入', changedFiles: [file] })
  await env.engine.acceptTask({ projectId, taskId })
  return taskId
}

test('T-29 touches 模型/创建接口：方案任务、手动任务、编辑任务与提示词均支持且归一化', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  assert.deepEqual(normalizeTouches(['host\\a.js', './host/a.js', ' Module ', '', 3]), ['host/a.js', 'Module'])
  assert.deepEqual(normalizeTouches('a.js\n b.js \nA.JS'), ['a.js', 'b.js'])
  assert.deepEqual(normalizeTouches(null), [])

  const { planId } = await propose(env, {
    projectId, stewardSessionId,
    tasks: [
      planTask({ title: '任务一', boxId: boxes[0].boxId, touches: ['host\\a.js', './host/a.js', 'shared'] }),
      planTask({ title: '任务二', boxId: boxes[1].boxId, touches: ['host/b.js'] }),
    ],
  })
  const plan = env.engine.getProject(projectId).plans.find(p => p.id === planId)
  assert.deepEqual(plan.tasks[0].touches, ['host/a.js', 'shared'])
  assert.deepEqual(plan.tasks[1].touches, ['host/b.js'])
  const snapPending = await env.engine.snapshot({ projectId })
  const pending = snapPending.project.plans.find(p => p.id === planId)
  assert.ok(pending.overlapCheck, 'pending plan snapshot includes overlapCheck')
  assert.deepEqual(pending.overlapCheck.internal, [])
  assert.deepEqual(pending.overlapCheck.external, [])

  // Prompt rule mentions touches so the steward knows to fill it.
  const prompt = buildRequirementPrompt({ project: env.engine.getProject(projectId), requirement: { id: 'R-1', title: 't', text: 'x' } })
  assert.match(prompt, /touches/)

  // Manual task creation/edit supports touches; normalized + deduplicated and exposed in snapshot/task view.
  const manual = await env.engine.addManualTask({
    projectId, title: '手动任务', description: 'd', acceptanceCriteria: ['a'], boxId: boxes[0].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null,
    touches: ['docs\\a.md', './docs/a.md', ' Module '],
  })
  let task = env.engine.getProject(projectId).tasks.find(item => item.id === manual.taskId)
  assert.deepEqual(task.touches, ['docs/a.md', 'Module'])
  await env.engine.editTask({ projectId, taskId: manual.taskId, patch: { touches: ['new/file.js', 'Module'] } })
  task = env.engine.getProject(projectId).tasks.find(item => item.id === manual.taskId)
  assert.deepEqual(task.touches, ['new/file.js', 'Module'])
  const snap = await env.engine.snapshot({ projectId })
  assert.deepEqual(snap.project.tasks.find(item => item.id === manual.taskId).touches, ['new/file.js', 'Module'])

  // Existing no-overlap plan confirms normally and records an empty review.
  const result = await env.engine.confirmPlan({ projectId, planId })
  assert.equal(result.taskIds.length, 2)
  const confirmed = env.engine.getProject(projectId)
  assert.equal(confirmed.plans.find(p => p.id === planId).overlapReview.stage, 'confirmPlan')
  assert.deepEqual(confirmed.plans.find(p => p.id === planId).overlapReview.internal, [])
  assert.deepEqual(confirmed.plans.find(p => p.id === planId).overlapReview.external, [])
  const created = confirmed.tasks.filter(item => result.taskIds.includes(item.id))
  assert.deepEqual(created.map(item => item.touches), [['host/a.js', 'shared'], ['host/b.js']])
  for (const item of created) {
    assert.equal(item.overlapReview.stage, 'plan')
    assert.equal(item.overlapReview.allowOverlap, false)
    assert.equal(item.overlapReview.allowDuplicate, false)
    assert.deepEqual(item.overlapReview.internal, [])
    assert.deepEqual(item.overlapReview.external, [])
  }
  assert.equal(confirmed.events.some(e => e.type === 'overlap_acknowledged'), false)
})

test('T-29 两任务/两协作框重叠：确认前阻止，勾选允许重叠后继续并留痕任务/方案', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])

  // Two boxes touching the same file (also covers two tasks overlap).
  const first = await propose(env, {
    projectId, stewardSessionId,
    tasks: [
      planTask({ title: '做接口', boxId: boxes[0].boxId, touches: ['host/shared.js'] }),
      planTask({ title: '写客户端', boxId: boxes[1].boxId, touches: ['host\\shared.js'] }),
    ],
  })
  const check = await env.engine.checkPlanOverlap({ projectId, planId: first.planId })
  assert.equal(check.internal.length, 1)
  assert.equal(check.internal[0].touch, 'host/shared.js')
  assert.deepEqual(check.internal[0].tasks.map(ref => [ref.label, ref.title, ref.boxId]), [
    ['#pt-1', '做接口', 'BX-1'], ['#pt-2', '写客户端', 'BX-2'],
  ])
  assert.match(check.internal[0].message, /#pt-1「做接口」.*#pt-2「写客户端」.*均影响 host\/shared\.js/)
  assert.equal(check.needsAllowOverlap, true)
  assert.equal(check.needsAllowDuplicate, false)
  assert.deepEqual(check.external, [])

  const snap = await env.engine.snapshot({ projectId })
  const pending = snap.project.plans.find(p => p.id === first.planId)
  assert.equal(pending.overlapCheck.internal.length, 1, 'pending plan snapshot exposes overlaps for the confirm card')

  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId: first.planId }), error => {
    assert.match(error.message, /影响范围重叠/)
    assert.match(error.message, /允许重叠/)
    assert.match(error.message, /#pt-1.*做接口/)
    assert.match(error.message, /#pt-2.*写客户端/)
    assert.match(error.message, /host\/shared\.js/)
    return true
  })
  let project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === first.planId).status, 'pending')
  assert.equal(project.plans.find(p => p.id === first.planId).overlapReview, undefined)
  assert.equal(project.tasks.length, 0, 'failed overlap gate must not create tasks')

  await env.engine.confirmPlan({ projectId, planId: first.planId, allowOverlap: true })
  project = env.engine.getProject(projectId)
  const plan = project.plans.find(p => p.id === first.planId)
  assert.equal(plan.status, 'confirmed')
  assert.equal(plan.overlapReview.stage, 'confirmPlan')
  assert.equal(plan.overlapReview.allowOverlap, true)
  assert.equal(plan.overlapReview.internal.length, 1)
  assert.equal(project.tasks.length, 2)
  for (const task of project.tasks) {
    assert.deepEqual(task.touches, ['host/shared.js'])
    assert.equal(task.overlapReview.stage, 'plan')
    assert.equal(task.overlapReview.allowOverlap, true)
    assert.equal(task.overlapReview.internal.length, 1)
    assert.equal(task.overlapReview.external.length, 0)
  }
  const ack = project.events.find(e => e.type === 'overlap_acknowledged' && e.payload?.planId === first.planId)
  assert.ok(ack)
  assert.equal(ack.payload.allowOverlap, true)
  assert.equal(ack.payload.internal.length, 1)

  // Two tasks in the SAME box touching the same module also block until allowOverlap.
  const second = await propose(env, {
    projectId, stewardSessionId,
    tasks: [
      planTask({ title: '同框甲', boxId: boxes[0].boxId, touches: ['module/core'] }),
      planTask({ title: '同框乙', boxId: boxes[0].boxId, touches: ['module/core'] }),
    ],
  })
  const snap2 = await env.engine.snapshot({ projectId })
  assert.equal(snap2.project.plans.find(p => p.id === second.planId).overlapCheck.internal.length, 1)
  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId: second.planId }), /允许重叠/)
  await env.engine.confirmPlan({ projectId, planId: second.planId, allowOverlap: true })
  project = env.engine.getProject(projectId)
  assert.deepEqual(project.plans.find(p => p.id === second.planId).overlapReview.internal.map(g => g.touch), ['module/core'])
  assert.equal(project.tasks.length, 4)
})

test('T-29 历史已合入文件重叠：提示「可能重复，先看账本」并附任务号，用户可继续并留痕', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  const historyId = await makeHistoryTask(env, { projectId, boxes, index: 1, title: '历史已合入任务', file: 'host/history.js' })

  const { planId } = await propose(env, {
    projectId, stewardSessionId,
    tasks: [planTask({ title: '复用历史实现', boxId: boxes[0].boxId, touches: ['host/history.js'] })],
  })
  const check = await env.engine.checkPlanOverlap({ projectId, planId })
  assert.equal(check.internal.length, 0)
  assert.equal(check.external.length, 1)
  const ext = check.external[0]
  assert.equal(ext.kind, 'history')
  assert.equal(ext.touch, 'host/history.js')
  assert.equal(ext.task.label, '#pt-1')
  assert.equal(ext.reference.taskId, historyId)
  assert.equal(ext.reference.boxId, 'BX-2')
  assert.equal(ext.reference.boxName, 'B')
  assert.equal(ext.reference.file, 'host/history.js')
  assert.match(ext.message, /可能重复，先看账本/)
  assert.match(ext.message, new RegExp(historyId))

  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId }), error => {
    assert.match(error.message, /可能重复，先看账本/)
    assert.match(error.message, new RegExp(historyId))
    assert.match(error.message, /历史已合入任务/)
    return true
  })
  assert.equal(env.engine.getProject(projectId).plans.find(p => p.id === planId).status, 'pending')

  await env.engine.confirmPlan({ projectId, planId, allowDuplicate: true })
  const project = env.engine.getProject(projectId)
  const plan = project.plans.find(p => p.id === planId)
  assert.equal(plan.overlapReview.allowOverlap, false)
  assert.equal(plan.overlapReview.allowDuplicate, true)
  assert.equal(plan.overlapReview.external.length, 1)
  assert.equal(plan.overlapReview.external[0].reference.taskId, historyId)
  const created = project.tasks.find(task => task.origin === 'plan')
  assert.deepEqual(created.touches, ['host/history.js'])
  assert.equal(created.overlapReview.external.length, 1)
  assert.equal(created.overlapReview.allowDuplicate, true)
  assert.ok(project.events.some(e => e.type === 'overlap_acknowledged' && e.payload?.planId === planId && e.payload?.allowDuplicate === true))
})

test('T-29 其他协作框账本文件/模块重叠：可能重复提示附账本引用；同框不误报；可继续', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  await env.engine.updateBoxLedger({
    projectId, boxId: boxes[1].boxId, source: 'test',
    patch: { fileOwnership: [{ path: 'host/shared.js', module: 'shared-module', taskId: 'T-9', note: '历史归属', source: 'test' }] },
  })

  const { planId } = await propose(env, {
    projectId, stewardSessionId,
    tasks: [planTask({ title: '碰别人文件', boxId: boxes[0].boxId, touches: ['host/shared.js', 'shared-module'] })],
  })
  const check = await env.engine.checkPlanOverlap({ projectId, planId })
  assert.equal(check.internal.length, 0)
  assert.equal(check.external.length, 2, 'fileOwnership path and module both match')
  const fileEntry = check.external.find(entry => entry.reference.path === 'host/shared.js')
  const moduleEntry = check.external.find(entry => entry.reference.module === 'shared-module')
  assert.ok(fileEntry && moduleEntry)
  for (const entry of check.external) {
    assert.equal(entry.kind, 'ledger')
    assert.equal(entry.touch === 'host/shared.js' ? entry.reference.path : entry.reference.module, entry.touch)
    assert.equal(entry.reference.refType, 'fileOwnership')
    assert.equal(entry.reference.boxId, 'BX-2')
    assert.equal(entry.reference.boxName, 'B')
    assert.equal(entry.reference.taskId, 'T-9')
    assert.equal(entry.task.label, '#pt-1')
    assert.match(entry.message, /可能重复，先看账本/)
    assert.match(entry.message, /BX-2/)
    assert.match(entry.message, /T-9/)
  }

  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId }), error => {
    assert.match(error.message, /可能重复，先看账本/)
    assert.match(error.message, /BX-2/)
    assert.match(error.message, /T-9/)
    return true
  })
  // Same-box ledger ownership is not an "other box" external risk (check before confirming creates active tasks).
  const sameBox = await env.engine.checkPlanOverlap({
    projectId, planId,
    tasks: [planTask({ key: 'pt-1', title: '本框复用', boxId: boxes[1].boxId, touches: ['host/shared.js'] })],
  })
  assert.equal(sameBox.external.length, 0)
  assert.equal(sameBox.internal.length, 0)

  await env.engine.confirmPlan({ projectId, planId, allowDuplicate: true })
  const project = env.engine.getProject(projectId)
  const plan = project.plans.find(p => p.id === planId)
  assert.equal(plan.overlapReview.external.length, 2)
  assert.equal(plan.overlapReview.allowDuplicate, true)
  const created = project.tasks.find(task => task.origin === 'plan')
  assert.equal(created.overlapReview.external.length, 2)
  assert.equal(created.overlapReview.allowDuplicate, true)
})

test('T-29 未保存编辑的 tasks 覆盖校验不污染方案；确认时才保存并留痕', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  const { planId } = await propose(env, {
    projectId, stewardSessionId,
    tasks: [
      planTask({ title: '原任务一', boxId: boxes[0].boxId, touches: ['host/one.js'] }),
      planTask({ title: '原任务二', boxId: boxes[1].boxId, touches: ['host/two.js'] }),
    ],
  })
  const storedBefore = JSON.stringify(env.engine.getProject(projectId).plans.find(p => p.id === planId).tasks)
  const edited = [
    planTask({ key: 'pt-1', title: '改后一', boxId: boxes[0].boxId, touches: ['host/x.js'] }),
    planTask({ key: 'pt-2', title: '改后二', boxId: boxes[1].boxId, touches: ['host/x.js'] }),
  ]
  const check = await env.engine.checkPlanOverlap({ projectId, planId, tasks: edited })
  assert.equal(check.internal.length, 1)
  assert.equal(check.internal[0].touch, 'host/x.js')
  assert.equal(JSON.stringify(env.engine.getProject(projectId).plans.find(p => p.id === planId).tasks), storedBefore, 'check must not mutate stored plan tasks')

  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId, tasks: edited }), /允许重叠/)
  // A rejected confirm (overlap gate) must not mutate the stored plan either.
  assert.equal(JSON.stringify(env.engine.getProject(projectId).plans.find(p => p.id === planId).tasks), storedBefore, 'rejected confirm must not mutate stored plan tasks')
  assert.equal(env.engine.getProject(projectId).tasks.length, 0)
  assert.equal(env.engine.getProject(projectId).plans.find(p => p.id === planId).overlapReview, undefined)

  await env.engine.confirmPlan({ projectId, planId, tasks: edited, allowOverlap: true })
  const project = env.engine.getProject(projectId)
  const plan = project.plans.find(p => p.id === planId)
  assert.equal(plan.status, 'confirmed')
  assert.deepEqual(plan.tasks.map(t => t.touches), [['host/x.js'], ['host/x.js']])
  assert.equal(plan.overlapReview.internal.length, 1)
  assert.equal(project.tasks.length, 2)
  assert.deepEqual(project.tasks.map(t => t.touches), [['host/x.js'], ['host/x.js']])
})

test('T-29 confirmGate2：任务与任务重叠时阻止，勾选允许重叠后确认并留痕', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' } })
  const { planId } = await propose(env, {
    projectId, stewardSessionId,
    tasks: [
      planTask({ title: '甲', boxId: boxes[0].boxId, touches: ['host/gate.js'] }),
      planTask({ title: '乙', boxId: boxes[1].boxId, touches: ['host/gate.js'] }),
    ],
  })
  await env.engine.confirmPlan({ projectId, planId, allowOverlap: true })
  let project = env.engine.getProject(projectId)
  const [t1, t2] = project.tasks
  assert.equal(t1.status, 'ready')
  assert.equal(t1.gate2Approved, false)
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 0)

  const snap = await env.engine.snapshot({ projectId })
  const view1 = snap.project.tasks.find(task => task.id === t1.id)
  assert.equal(view1.canConfirmGate2, true)
  assert.equal(view1.overlapCheck.internal.length, 1, 'ready task snapshot exposes gate-2 overlapCheck')
  assert.equal(view1.overlapCheck.needsAllowOverlap, true)

  const check = await env.engine.checkTaskOverlap({ projectId, taskId: t1.id })
  assert.equal(check.internal.length, 1)
  assert.equal(check.internal[0].touch, 'host/gate.js')
  assert.deepEqual(check.internal[0].tasks.map(ref => ref.label), [t1.id, t2.id])
  assert.match(check.internal[0].message, /host\/gate\.js/)

  await assert.rejects(() => env.engine.confirmGate2({ projectId, taskId: t1.id }), error => {
    assert.match(error.message, /影响范围重叠/)
    assert.match(error.message, /允许重叠/)
    assert.match(error.message, new RegExp(t2.id))
    assert.match(error.message, /host\/gate\.js/)
    return true
  })
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(task => task.id === t1.id).gate2Approved, false)
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 0)

  await env.engine.confirmGate2({ projectId, taskId: t1.id, allowOverlap: true })
  project = env.engine.getProject(projectId)
  const task1 = project.tasks.find(task => task.id === t1.id)
  assert.equal(task1.gate2Approved, true)
  assert.equal(task1.overlapReview.stage, 'gate2')
  assert.equal(task1.overlapReview.allowOverlap, true)
  assert.equal(task1.overlapReview.internal.length, 1)
  assert.equal(task1.overlapReview.external.length, 0)
  assert.equal(task1.status, 'running')
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 1)
  const event = task1.events.find(e => e.type === 'gate2_confirmed')
  assert.equal(event.payload.allowOverlap, true)
  assert.equal(event.payload.overlapInternal, 1)
  assert.ok(project.events.some(e => e.type === 'overlap_acknowledged' && e.payload?.taskId === t1.id && e.payload?.allowOverlap === true))
})

test('T-29 confirmGate2：历史已合入文件与其他框账本重叠提示可能重复，用户可继续并留痕', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' } })
  await env.engine.updateBoxLedger({
    projectId, boxId: boxes[1].boxId, source: 'test',
    patch: { fileOwnership: [{ path: 'host/gate-ledger.js', taskId: 'T-7', note: '账本归属', source: 'test' }] },
  })
  const historyId = await makeHistoryTask(env, {
    projectId, boxes, index: 1, title: '历史已合入任务', file: 'host/gate-history.js',
    touches: ['host/gate-history.js'],
  })
  const { taskId } = await env.engine.addManualTask({
    projectId, title: '新任务复用历史', description: 'd', acceptanceCriteria: ['a'], boxId: boxes[0].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null,
    touches: ['host/gate-history.js', 'host/gate-ledger.js'],
  })
  const check = await env.engine.checkTaskOverlap({ projectId, taskId })
  assert.equal(check.internal.length, 0)
  assert.equal(check.external.length, 2)
  const histEntry = check.external.find(entry => entry.kind === 'history')
  const ledgerEntry = check.external.find(entry => entry.kind === 'ledger')
  assert.equal(histEntry.reference.taskId, historyId)
  assert.equal(histEntry.reference.file, 'host/gate-history.js')
  assert.match(histEntry.message, /可能重复，先看账本/)
  assert.equal(ledgerEntry.reference.boxId, 'BX-2')
  assert.equal(ledgerEntry.reference.taskId, 'T-7')
  assert.match(ledgerEntry.message, /可能重复，先看账本/)
  assert.match(ledgerEntry.message, /BX-2/)
  assert.match(ledgerEntry.message, /T-7/)

  await assert.rejects(() => env.engine.confirmGate2({ projectId, taskId }), error => {
    assert.match(error.message, /可能重复，先看账本/)
    assert.match(error.message, new RegExp(historyId))
    assert.match(error.message, /BX-2/)
    assert.match(error.message, /T-7/)
    return true
  })
  assert.equal(env.engine.getProject(projectId).tasks.find(task => task.id === taskId).gate2Approved, false)

  await env.engine.confirmGate2({ projectId, taskId, allowDuplicate: true })
  const project = env.engine.getProject(projectId)
  const task = project.tasks.find(item => item.id === taskId)
  assert.equal(task.gate2Approved, true)
  assert.equal(task.overlapReview.stage, 'gate2')
  assert.equal(task.overlapReview.allowOverlap, false)
  assert.equal(task.overlapReview.allowDuplicate, true)
  assert.equal(task.overlapReview.external.length, 2)
  assert.ok(project.events.some(e => e.type === 'overlap_acknowledged' && e.payload?.taskId === taskId && e.payload?.allowDuplicate === true))
})
