import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { Workbench, AUTONOMY_LIMITS, localDateTimeToMs } from '../host/engine.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function localAt(ms) {
  const d = new Date(ms)
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
function snapshot(engine, projectId) {
  return engine.snapshot({ projectId }).then(snap => snap.project)
}
async function addTask(env, projectId, boxId, overrides = {}) {
  const { taskId } = await env.engine.addManualTask({
    projectId, title: overrides.title || '任务', description: overrides.description || '描述', acceptanceCriteria: overrides.acceptanceCriteria || ['通过'],
    boxId, priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: overrides.milestoneId || null, touches: overrides.touches || [],
  })
  return taskId
}
async function doneHistory(env, projectId, box, files, title = '历史工作包') {
  const taskId = await addTask(env, projectId, box.boxId, { title })
  const project = env.engine.getProject(projectId)
  const task = project.tasks.find(item => item.id === taskId)
  if (project.config.gates.startConfirmMode === 'task' && !task.gate2Approved) await env.engine.confirmGate2({ projectId, taskId })
  await env.engine.report({ sessionId: box.sessionId, taskId, attempt: 1, outcome: 'done', summary: '历史完成', changedFiles: files })
  await env.engine.acceptTask({ projectId, taskId })
  return taskId
}
async function saveMilestone(env, projectId, milestoneId, name, startAt) {
  const input = { projectId, id: milestoneId, name }
  if (startAt !== undefined) input.startAt = startAt
  return env.engine.saveMilestone(input)
}

test('T-50 里程碑开始时间：本地时间校验/保存清除/快照状态/停止自主/重启与旧数据兼容', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B'])
  const { milestoneId } = await env.engine.saveMilestone({ projectId, name: 'M1' })
  let snap = await snapshot(env.engine, projectId)
  let m = snap.milestones.find(item => item.id === milestoneId)
  assert.equal(m.startAt, null)
  assert.equal(m.autonomyStatus, 'disabled')
  assert.equal(m.autonomyActive, false)
  assert.equal(m.autonomyReached, false)

  // Format/validity validation (local wall-clock datetime).
  await assert.rejects(() => saveMilestone(env, projectId, milestoneId, 'M1', '2026-13-01T10:00'), /开始时间不是有效的本地日期时间/)
  await assert.rejects(() => saveMilestone(env, projectId, milestoneId, 'M1', '2026-02-30T10:00'), /开始时间不是有效的本地日期时间/)
  await assert.rejects(() => saveMilestone(env, projectId, milestoneId, 'M1', '2026/12/28 10:00'), /开始时间格式应为本地日期时间/)
  await assert.rejects(() => saveMilestone(env, projectId, milestoneId, 'M1', 12345), /开始时间格式应为/)

  // Future local datetime (optional seconds accepted; canonical minute precision).
  const future = localAt(env.now() + 3_600_000)
  const returned = await saveMilestone(env, projectId, milestoneId, 'M1', `${future}:30`)
  assert.equal(returned.startAt, future)
  snap = await snapshot(env.engine, projectId)
  m = snap.milestones.find(item => item.id === milestoneId)
  assert.equal(m.startAt, future)
  assert.equal(m.autonomyStatus, 'scheduled')
  assert.equal(m.autonomyActive, false)
  assert.equal(m.autonomyReached, false)

  // Explicit stop before the start time: remains stopped; rename without startAt preserves marker; non-idempotent clear stops.
  await env.engine.stopMilestoneAutonomy({ projectId, milestoneId })
  snap = await snapshot(env.engine, projectId)
  m = snap.milestones.find(item => item.id === milestoneId)
  assert.equal(m.autonomyStatus, 'stopped')
  assert.equal(m.autonomyActive, false)
  assert.ok(m.autonomyStoppedAt)
  assert.ok((await env.engine.snapshot({ projectId })).project.events.some(e => e.type === 'milestone_autonomy_stopped' && e.payload?.milestoneId === milestoneId))
  await saveMilestone(env, projectId, milestoneId, 'M1-renamed')
  snap = await snapshot(env.engine, projectId)
  m = snap.milestones.find(item => item.id === milestoneId)
  assert.equal(m.name, 'M1-renamed')
  assert.equal(m.startAt, future)
  assert.equal(m.autonomyStatus, 'stopped')
  assert.ok(m.autonomyStoppedAt, 'saving without startAt must not clear the stop marker')

  // Changing startAt clears the stop marker and follows the new schedule.
  const future2 = localAt(env.now() + 7_200_000)
  await saveMilestone(env, projectId, milestoneId, 'M1-renamed', future2)
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.startAt, future2)
  assert.equal(m.autonomyStoppedAt, null)
  assert.equal(m.autonomyStatus, 'scheduled')
  const past = localAt(env.now() - 60_000)
  await saveMilestone(env, projectId, milestoneId, 'M1-renamed', past)
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.autonomyStatus, 'active')
  assert.equal(m.autonomyActive, true)
  assert.equal(m.autonomyReached, true)
  await env.engine.stopMilestoneAutonomy({ projectId, milestoneId })
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.autonomyStatus, 'stopped')
  // Saving the SAME startAt preserves the explicit stop marker.
  await saveMilestone(env, projectId, milestoneId, 'M1-renamed', past)
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.autonomyStatus, 'stopped')
  assert.ok(m.autonomyStoppedAt)
  // Clearing startAt → disabled; stop on unset milestone errors.
  await saveMilestone(env, projectId, milestoneId, 'M1-renamed', null)
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.startAt, null)
  assert.equal(m.autonomyStoppedAt, null)
  assert.equal(m.autonomyStatus, 'disabled')
  await assert.rejects(() => env.engine.stopMilestoneAutonomy({ projectId, milestoneId }), /未设置开始时间/)

  // Task view exposes milestone start time / autonomy state.
  await saveMilestone(env, projectId, milestoneId, 'M1-renamed', past)
  const taskId = await addTask(env, projectId, boxes[0].boxId, { title: '带里程碑任务', milestoneId })
  const taskView = (await snapshot(env.engine, projectId)).tasks.find(item => item.id === taskId)
  assert.equal(taskView.milestoneStartAt, past)
  assert.equal(taskView.milestoneAutonomyStatus, 'active')
  assert.equal(taskView.autonomyActive, true)

  // Restart persistence: startAt, stop marker, views and audit survive reload.
  await env.engine.stopMilestoneAutonomy({ projectId, milestoneId })
  const saved = JSON.parse(fs.readFileSync(env.stateFile, 'utf8')).projects.find(item => item.id === projectId)
  const savedMilestone = saved.milestones.find(item => item.id === milestoneId)
  assert.equal(savedMilestone.startAt, past)
  assert.ok(savedMilestone.autonomyStoppedAt)
  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  const snap2 = await snapshot(engine2, projectId)
  const m2 = snap2.milestones.find(item => item.id === milestoneId)
  assert.equal(m2.startAt, past)
  assert.ok(m2.autonomyStoppedAt)
  assert.equal(m2.autonomyStatus, 'stopped')
  assert.equal(m2.autonomyActive, false)
  assert.equal(m2.name, 'M1-renamed')

  // Legacy state (no startAt/autonomyStoppedAt) loads cleanly with disabled behavior.
  const raw = JSON.parse(fs.readFileSync(env.stateFile, 'utf8'))
  const rawMilestone = raw.projects.find(item => item.id === projectId).milestones.find(item => item.id === milestoneId)
  delete rawMilestone.startAt
  delete rawMilestone.autonomyStoppedAt
  fs.writeFileSync(env.stateFile, JSON.stringify(raw, null, 2), 'utf8')
  const engine3 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine3.init()
  const snap3 = await snapshot(engine3, projectId)
  const legacy = snap3.milestones.find(item => item.id === milestoneId)
  assert.equal(legacy.name, 'M1-renamed')
  assert.equal(legacy.startAt, null)
  assert.equal(legacy.autonomyStoppedAt, null)
  assert.equal(legacy.autonomyStatus, 'disabled')
  assert.equal(legacy.autonomyActive, false)
})

test('T-50 时间门与到点自动派发：开始时间未到不派发；到点无需用户操作自动派发；无开始时间行为不变', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B', 'C'])
  const { milestoneId: m1 } = await env.engine.saveMilestone({ projectId, name: 'M1' })
  const startMs = localDateTimeToMs(localAt(env.now() + 3_600_000))
  const startAt = localAt(startMs)
  await saveMilestone(env, projectId, m1, 'M1', startAt)
  const gatedTask = await addTask(env, projectId, boxes[0].boxId, { title: '时间门任务', milestoneId: m1 })
  // Add an un-gated task on the other box: unset start time behavior must be unchanged (dispatches immediately).
  const normalTask = await addTask(env, projectId, boxes[1].boxId, { title: '普通任务' })
  let project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === normalTask).status, 'running', 'no startAt → existing immediate dispatch')
  let gated = project.tasks.find(t => t.id === gatedTask)
  assert.equal(gated.status, 'ready')
  assert.match(gated.holdReason, /等待里程碑「M1」开始时间/)
  assert.equal(env.dispatches.some(d => d.role === 'box' && d.prompt.includes(`任务编号：${gatedTask}`)), false)

  // Still before start: patrol does not dispatch even though deps/gate pass.
  env.advance(30_000)
  await env.engine.patrol()
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === gatedTask).status, 'ready')
  assert.equal(env.dispatches.some(d => d.role === 'box' && d.prompt.includes(`任务编号：${gatedTask}`)), false)

  // Clearing startAt restores unchanged behavior (a normal scheduler pass dispatches).
  const { milestoneId: m2 } = await env.engine.saveMilestone({ projectId, name: 'M2', startAt: localAt(env.now() + 5_400_000) })
  const m2Task = await addTask(env, projectId, boxes[2].boxId, { title: '待清空任务', milestoneId: m2 })
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === m2Task).status, 'ready')
  await saveMilestone(env, projectId, m2, 'M2', null)
  env.engine.getProject(projectId).lastPatrolAt = 0
  await env.engine.patrol()
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === m2Task).status, 'running', 'cleared startAt → unchanged immediate dispatch behavior')
  // Gated task (M1) is still held while M1 start is in the future.
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === gatedTask).status, 'ready')

  // Reach the exact start time; no user action, just patrol tick → auto dispatch + audit.
  env.advance(startMs - env.now())
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  gated = project.tasks.find(t => t.id === gatedTask)
  assert.equal(gated.status, 'running')
  assert.equal(gated.holdReason, '')
  assert.ok(env.dispatches.some(d => d.role === 'box' && d.prompt.includes(`任务编号：${gatedTask}`)))
  const dispatchEvent = gated.events.find(e => e.type === 'task_dispatched')
  assert.equal(dispatchEvent.payload.auto, true)
  assert.equal(dispatchEvent.payload.autonomy.milestoneId, m1)
  assert.ok(dispatchEvent.payload.autonomy.startAt)
  const auditEntries = project.autonomyAudit.filter(a => a.action === 'task_dispatched' && a.taskId === gatedTask)
  assert.equal(auditEntries.length, 1)
  assert.equal(auditEntries[0].auto, true)
  assert.equal(auditEntries[0].autonomous, true)
  assert.equal(auditEntries[0].milestoneId, m1)
  assert.equal(auditEntries[0].startAt, startAt)
  assert.ok(auditEntries[0].at)
  assert.ok(auditEntries[0].basis.includes('开始时间'))
  const view = (await snapshot(env.engine, projectId)).tasks.find(t => t.id === gatedTask)
  assert.equal(view.autonomyActive, true)
  assert.equal(view.milestoneAutonomyStatus, 'active')
})

test('T-50 全面自主闭环：自动确认方案（重叠自动放行+留痕）/自动开工/自动派发/自动验收与审计', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' }, acceptance: { autoApprove: false } })
  await doneHistory(env, projectId, boxes[0], ['host/shared.js'], '历史共享模块')
  const { milestoneId: m1 } = await env.engine.saveMilestone({ projectId, name: 'M-Auto' })
  const startMs = localDateTimeToMs(localAt(env.now() + 3_600_000))
  const startAt = localAt(startMs)
  await saveMilestone(env, projectId, m1, 'M-Auto', startAt)
  await env.engine.submitRequirement({ projectId, text: '全面自主需求' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: env.engine.getProject(projectId).stewardSessionId, requirementId, summary: '自主双工作包',
    tasks: [
      planTask({ title: '自主工作包', boxId: boxes[0].boxId, milestone: 'M-Auto', touches: ['host/shared.js'] }),
      planTask({ title: '后继工作包', boxId: boxes[1].boxId, milestone: 'M-Auto', touches: ['host/next.js'], dependencies: [1] }),
    ],
  })
  // Before startAt: plan stays pending, no autonomous task created/dispatched, no auto audit actions.
  let project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === planId).status, 'pending')
  assert.equal(project.tasks.filter(t => t.requirementId === requirementId).length, 0)
  assert.equal(project.autonomyAudit.filter(a => a.auto === true).length, 0)

  // Reach startAt; patrol → auto confirm plan (with overlap auto-allow), auto gate2, auto dispatch.
  env.advance(startMs - env.now())
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  const plan = project.plans.find(p => p.id === planId)
  assert.equal(plan.status, 'confirmed')
  assert.equal(plan.overlapReview.allowOverlap, true)
  assert.equal(plan.overlapReview.allowDuplicate, true)
  assert.equal(plan.overlapReview.external.length, 1)
  const requirements = project.requirements.find(r => r.id === requirementId)
  assert.equal(requirements.status, 'confirmed')
  const t1 = project.tasks.find(t => t.title === '自主工作包')
  const t2 = project.tasks.find(t => t.title === '后继工作包')
  assert.ok(t1 && t2)
  assert.equal(t1.overlapReview.allowOverlap, true)
  assert.equal(t1.overlapReview.allowDuplicate, true)
  assert.equal(t1.overlapReview.external.length, 1, 'task overlapReview kept with auto-allow flags')
  assert.equal(t1.gate2Approved, true, 'auto gate2')
  assert.equal(t1.status, 'running', 'auto dispatched')
  assert.equal(t2.status, 'todo', 'dependent task waits for t1')

  const planConfirmed = project.events.find(e => e.type === 'plan_confirmed' && e.payload?.planId === planId)
  assert.equal(planConfirmed.payload.auto, true)
  assert.equal(planConfirmed.payload.autonomy.milestoneId, m1)
  assert.ok(planConfirmed.payload.autonomy.startAt)
  const overlapAck = project.events.filter(e => e.type === 'overlap_acknowledged' && e.payload?.auto === true)
  assert.ok(overlapAck.some(e => e.payload?.planId === planId && e.payload?.allowOverlap === true && e.payload?.allowDuplicate === true))
  assert.ok(overlapAck.some(e => e.payload?.taskId === t1.id && e.payload?.allowOverlap === true && e.payload?.allowDuplicate === true))
  for (const e of overlapAck) {
    assert.equal(e.actor, 'system')
    assert.equal(e.payload.auto, true)
    assert.ok(e.payload.autonomy && e.payload.autonomy.milestoneId === m1)
  }
  const gate2Event = t1.events.find(e => e.type === 'gate2_confirmed')
  assert.equal(gate2Event.actor, 'system')
  assert.equal(gate2Event.payload.auto, true)
  assert.equal(gate2Event.payload.autonomy.milestoneId, m1)
  assert.equal(gate2Event.payload.allowOverlap, true)
  assert.equal(gate2Event.payload.allowDuplicate, true)
  const dispatchEvent = t1.events.find(e => e.type === 'task_dispatched')
  assert.equal(dispatchEvent.payload.auto, true)
  assert.equal(dispatchEvent.payload.autonomy.milestoneId, m1)
  assert.match(dispatchEvent.payload.autonomy.basis, /自动派发/)
  // Audit trail: auto mark, time, milestone, basis for each auto action.
  const actions = project.autonomyAudit.map(a => a.action)
  for (const action of ['plan_confirmed', 'overlap_acknowledged', 'gate2_confirmed', 'task_dispatched']) {
    assert.ok(actions.includes(action), `audit missing ${action}`)
  }
  for (const entry of project.autonomyAudit) {
    assert.equal(entry.auto, true)
    assert.equal(entry.autonomous, true)
    assert.ok(entry.at)
    assert.ok(entry.basis)
    assert.ok(Array.isArray(entry.milestones) && entry.milestones.length >= 1)
    assert.equal(entry.milestoneId, m1)
    assert.equal(entry.startAt, startAt)
  }
  const dispatchAudit = project.autonomyAudit.find(a => a.action === 'task_dispatched' && a.taskId === t1.id)
  assert.ok(dispatchAudit)
  assert.ok(dispatchAudit.at)
  assert.ok(dispatchAudit.basis.includes('里程碑'))

  // Report done → autonomous auto-accept (even though project autoApprove is false), ledger writeback, successor auto-gate2 + dispatch.
  const r1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: t1.currentAttempt, outcome: 'done', summary: '自主完成', changedFiles: ['host/shared.js'] })
  assert.equal(r1.accepted, true)
  assert.equal(r1.autoAccepted, true)
  assert.match(r1.note, /自主模式自动验收通过/)
  project = env.engine.getProject(projectId)
  const t1After = project.tasks.find(t => t.id === t1.id)
  assert.equal(t1After.status, 'done')
  assert.equal(t1After.autoAccepted, true)
  assert.ok(t1After.autoAcceptedAt)
  const t1Start = t1After.events.find(e => e.type === 'acceptance_started' && e.payload?.auto === true)
  assert.ok(t1Start.payload.autonomy && t1Start.payload.autonomy.milestoneId === m1)
  const t1Accept = t1After.events.find(e => e.type === 'task_accepted')
  assert.equal(t1Accept.actor, 'system')
  assert.equal(t1Accept.payload.auto, true)
  assert.equal(t1Accept.payload.autoByAutonomy, true)
  assert.equal(t1Accept.payload.autonomy.milestoneId, m1)
  assert.ok(t1Accept.payload.autoAcceptedAt)
  assert.ok(project.autonomyAudit.some(a => a.action === 'task_accepted' && a.taskId === t1.id && a.milestoneId === m1 && a.startAt === startAt))
  // Successor was auto gate2-approved and dispatched after t1 completed.
  const t2Now = project.tasks.find(t => t.id === t2.id)
  assert.equal(t2Now.gate2Approved, true)
  assert.equal(t2Now.status, 'running')
  assert.ok(t2Now.events.some(e => e.type === 'gate2_confirmed' && e.payload?.auto === true))
  assert.ok(t2Now.events.some(e => e.type === 'task_dispatched' && e.payload?.auto === true))
  // Finish successor → auto accepted, requirement done; ledger decisions retained.
  const r2 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: t2Now.currentAttempt, outcome: 'done', summary: '后继完成', changedFiles: ['host/next.js'], decisions: ['自主决策 D1'] })
  assert.equal(r2.autoAccepted, true)
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === t2.id).status, 'done')
  assert.equal(project.requirements.find(r => r.id === requirementId).status, 'done')
  assert.ok(project.autonomyAudit.filter(a => a.action === 'task_accepted').length >= 2)
  assert.equal(project.autonomyAudit.every(a => a.milestoneId === m1 && a.startAt === startAt), true)
})

test('T-50 范围外/混合方案不自动推进：混合待确认方案仍人工、无自主里程碑任务自动验收/开工/提问仍按原规则', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' }, acceptance: { autoApprove: false } })
  const past = localAt(localDateTimeToMs(localAt(env.now() - 60_000)))
  const { milestoneId: activeM } = await env.engine.saveMilestone({ projectId, name: 'Active', startAt: past })
  // Another milestone with NO start time (out of scope).
  const { milestoneId: noStartM } = await env.engine.saveMilestone({ projectId, name: 'NoStart' })
  await env.engine.submitRequirement({ projectId, text: '混合方案' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId, summary: '混合范围方案',
    tasks: [
      planTask({ title: '范围内任务', boxId: boxes[0].boxId, milestone: 'Active', touches: ['host/a.js'] }),
      planTask({ title: '范围外任务', boxId: boxes[1].boxId, milestone: 'NoStart', touches: ['host/b.js'] }),
    ],
  })
  // Mixed plan must not be auto-confirmed.
  await env.engine.patrol()
  let project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === planId).status, 'pending')
  assert.equal(project.tasks.filter(t => t.requirementId === requirementId).length, 0)
  // ask_user with a mixed/out-of-scope pending plan remains open (manual).
  const ask = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '混合方案询问', options: ['A', 'B'] })
  project = env.engine.getProject(projectId)
  const askQ = project.questions.find(q => q.id === ask.questionId)
  assert.equal(askQ.status, 'open')
  assert.equal(Boolean(askQ.autoAutonomy), false)
  assert.equal(project.autonomyAudit.some(a => a.action === 'steward_question_auto_answered'), false)

  // Manually confirm mixed plan: allowed as before; no auto gate2/accept for out-of-scope task.
  await env.engine.confirmPlan({ projectId, planId })
  project = env.engine.getProject(projectId)
  const inTask = project.tasks.find(t => t.title === '范围内任务')
  const outTask = project.tasks.find(t => t.title === '范围外任务')
  assert.ok(inTask && outTask)
  assert.equal(inTask.gate2Approved, true, 'in-scope task auto gate2')
  assert.equal(inTask.status, 'running')
  assert.equal(outTask.gate2Approved, false, 'out-of-scope task gate2 stays manual')
  assert.equal(outTask.status, 'ready')
  const outView = (await snapshot(env.engine, projectId)).tasks.find(item => item.id === outTask.id)
  assert.equal(outView.autonomyActive, false)
  // Out-of-scope task manual gate2 works as before (existing semantics unchanged).
  await env.engine.confirmGate2({ projectId, taskId: outTask.id })
  project = env.engine.getProject(projectId)
  const outTask2 = project.tasks.find(t => t.id === outTask.id)
  assert.equal(outTask2.gate2Approved, true)
  assert.equal(outTask2.status, 'running')
  // Report done on out-of-scope task must stay in review (no auto acceptance, no audit).
  const auditCount = project.autonomyAudit.length
  const reportOut = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: outTask.id, attempt: outTask2.currentAttempt, outcome: 'done', summary: '范围外完成', changedFiles: ['host/b.js'] })
  assert.equal(reportOut.autoAccepted, false)
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === outTask.id).status, 'review')
  assert.equal(project.tasks.find(t => t.id === outTask.id).autoAccepted, false)
  assert.equal(project.autonomyAudit.length, auditCount, 'out-of-scope report creates no autonomous audit entry')
  // Manual acceptance still works.
  await env.engine.acceptTask({ projectId, taskId: outTask.id })
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === outTask.id).status, 'done')
  // A task with no milestone is out of scope: report done stays review.
  const noM = await addTask(env, projectId, boxes[0].boxId, { title: '无里程碑任务' })
  // box A currently running in-scope task, so wait? add task status ready; don't force; test gate/autonomy false via view.
  const viewNoM = (await snapshot(env.engine, projectId)).tasks.find(t => t.id === noM)
  assert.equal(viewNoM.autonomyActive, false)
  assert.equal(viewNoM.milestoneAutonomyStatus, 'disabled')
})

test('T-50 停止自主/清空/改开始时间：立即阻止后续自动推进；已发生不撤销；改到新未来时间到点恢复自主', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' }, acceptance: { autoApprove: false } })
  const { milestoneId: m1 } = await env.engine.saveMilestone({ projectId, name: 'M-Stop' })
  const startMs = localDateTimeToMs(localAt(env.now() + 3_600_000))
  const startAt = localAt(startMs)
  await saveMilestone(env, projectId, m1, 'M-Stop', startAt)
  await env.engine.submitRequirement({ projectId, text: '停止自主需求' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId, summary: '停止测试方案',
    tasks: [planTask({ title: '停止测试任务', boxId: boxes[0].boxId, milestone: 'M-Stop', touches: ['host/stop.js'] })],
  })
  env.advance(startMs - env.now())
  await env.engine.patrol()
  let project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === planId).status, 'confirmed')
  const task = project.tasks.find(t => t.title === '停止测试任务')
  assert.equal(task.status, 'running')
  const auditBefore = project.autonomyAudit.length
  assert.ok(auditBefore >= 2)

  // Explicit stop: immediately blocks approval/auto accept/auto questions; past actions remain.
  await env.engine.stopMilestoneAutonomy({ projectId, milestoneId: m1 })
  let approval = await env.engine.approvalAutonomyDecision({ sessionId: boxes[0].sessionId, toolName: 'bash', callId: 'c-stop', reason: 'stop test' })
  assert.equal(approval.allow, false)
  const report = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: task.currentAttempt, outcome: 'done', summary: '停止后完成', changedFiles: ['host/stop.js'] })
  assert.equal(report.autoAccepted, false)
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === task.id).status, 'review', 'stop prevents subsequent auto acceptance')
  assert.equal(project.tasks.find(t => t.id === task.id).autoAccepted, false)
  assert.equal(project.autonomyAudit.length, auditBefore, 'stopped scope creates no new autonomous audit entry; existing actions untouched')
  // Existing auto actions are not revoked; stop marker persisted.
  assert.equal(project.plans.find(p => p.id === planId).status, 'confirmed')
  assert.equal(project.tasks.find(t => t.id === task.id).gate2Approved, true)
  assert.ok(project.milestones.find(m => m.id === m1).autonomyStoppedAt)

  // New pending plan under a stopped past-start milestone must stay pending (manual), not auto-confirm.
  await env.engine.submitRequirement({ projectId, text: '停止后新需求' })
  const requirement2 = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId: plan2 } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement2, summary: '停止后新方案',
    tasks: [planTask({ title: '停止后任务', boxId: boxes[1].boxId, milestone: 'M-Stop', touches: ['host/stop2.js'] })],
  })
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === plan2).status, 'pending')
  // ask_user under stopped scope remains open.
  const ask = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '停止后提问', options: ['A'] })
  assert.equal(env.engine.getProject(projectId).questions.find(q => q.id === ask.questionId).status, 'open')
  // Manual acceptance of the stopped review task still works (normal rule).
  await env.engine.acceptTask({ projectId, taskId: task.id })
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === task.id).status, 'done')

  // Change start time to a new future time: stop marker resets, scheduled; time gate blocks dispatch until new time.
  const future2Ms = localDateTimeToMs(localAt(env.now() + 7_200_000))
  const future2 = localAt(future2Ms)
  await saveMilestone(env, projectId, m1, 'M-Stop', future2)
  project = env.engine.getProject(projectId)
  let milestone = project.milestones.find(m => m.id === m1)
  assert.equal(milestone.startAt, future2)
  assert.equal(milestone.autonomyStoppedAt, null)
  assert.equal(env.engine._milestoneAutonomy(project, milestone, env.now()).status, 'scheduled')
  // New manual ready task under this milestone is gated until future2.
  const gated = await addTask(env, projectId, boxes[0].boxId, { title: '新未来时间任务', milestoneId: m1 })
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === gated).status, 'ready')
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === gated).gate2Approved, false)
  // Ask remains manual while scheduled (not active).
  const ask2 = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '未来前提问', options: ['A'] })
  assert.equal(env.engine.getProject(projectId).questions.find(q => q.id === ask2.questionId).status, 'open')
  approval = await env.engine.approvalAutonomyDecision({ sessionId: boxes[0].sessionId, toolName: 'bash' })
  assert.equal(approval.allow, false)
  // At new start time: autonomy resumes; pending plan2 auto-confirms, gated task auto-gate2/dispatch.
  env.advance(future2Ms - env.now())
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === plan2).status, 'confirmed')
  const newTask = project.tasks.find(t => t.title === '停止后任务')
  assert.equal(newTask.status, 'running')
  assert.equal(newTask.gate2Approved, true)
  assert.equal(project.tasks.find(t => t.id === gated).status, 'running')

  // Clearing startAt → disabled; not autonomous; stop marker cleared; behavior returns to unchanged (no auto decisions).
  await env.engine.stopMilestoneAutonomy({ projectId, milestoneId: m1 })
  await saveMilestone(env, projectId, m1, 'M-Stop', null)
  project = env.engine.getProject(projectId)
  milestone = project.milestones.find(m => m.id === m1)
  assert.equal(milestone.startAt, null)
  assert.equal(milestone.autonomyStoppedAt, null)
  assert.equal(env.engine._milestoneAutonomy(project, milestone, env.now()).status, 'disabled')
  assert.equal((await env.engine.approvalAutonomyDecision({ sessionId: boxes[0].sessionId, toolName: 'bash' })).allow, false)
  const ask3 = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '清空后提问', options: ['A'] })
  assert.equal(env.engine.getProject(projectId).questions.find(q => q.id === ask3.questionId).status, 'open')
})

test('T-50 自动回答：管家提问自动裁决（上限后保留告警）；协作框 needs_input 自动回复并重派，达上限仍阻塞告警', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' }, acceptance: { autoApprove: false } })
  const { milestoneId: m1 } = await env.engine.saveMilestone({ projectId, name: 'M-Ask' })
  const startMs = localDateTimeToMs(localAt(env.now() + 3_600_000))
  await saveMilestone(env, projectId, m1, 'M-Ask', localAt(startMs))
  await env.engine.submitRequirement({ projectId, text: '自动答复需求' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId, summary: '自动答复方案',
    tasks: [planTask({ title: '问答任务', boxId: boxes[0].boxId, milestone: 'M-Ask', touches: ['host/ask.js'] })],
  })
  // Before time reached, pending plan not autonomous; ask_user stays open (manual).
  let ask = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '到点前提问', options: ['A', 'B'] })
  let project = env.engine.getProject(projectId)
  assert.equal(project.questions.find(q => q.id === ask.questionId).status, 'open')
  // Reach start, but do not patrol yet: pending plan is now fully autonomous → ask_user auto-answered.
  env.advance(startMs - env.now())
  ask = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '自主提问一', options: ['A', 'B'] })
  project = env.engine.getProject(projectId)
  const autoQ = project.questions.find(q => q.id === ask.questionId)
  assert.equal(autoQ.status, 'answered')
  assert.equal(autoQ.auto, true)
  assert.equal(autoQ.autoAutonomy, true)
  assert.equal(autoQ.answeredBy, 'autonomy')
  assert.match(autoQ.answer, /自主模式自动裁决/)
  assert.equal(ask.auto, true)
  assert.equal(project.questions.some(q => q.kind === 'steward' && q.status === 'open'), false, 'earlier open question auto-answered? wait: older open question')
  // Note: the pre-start open question is superseded by the new steward question (single open steward question semantics).
  assert.ok(project.autonomyAudit.some(a => a.action === 'steward_question_auto_answered' && a.questionId === ask.questionId && a.milestoneId === m1 && a.at))
  assert.ok(project.events.some(e => e.type === 'question_auto_answered' && e.payload?.questionId === ask.questionId && e.payload?.auto === true))

  // Repeat auto-asked questions until cap; the (max+1)th stays open + alert + unresolved audit.
  for (let i = 2; i <= AUTONOMY_LIMITS.maxStewardQuestionAutoAnswers; i += 1) {
    const r = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: `自主提问${i}`, options: ['A'] })
    assert.equal(r.auto, true)
  }
  const over = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '自主提问超限', options: ['A'] })
  project = env.engine.getProject(projectId)
  const overQ = project.questions.find(q => q.id === over.questionId)
  assert.equal(overQ.status, 'open')
  assert.equal(over.unresolved, true)
  assert.ok(overQ.autonomyUnresolvedAt)
  assert.ok(project.alerts.some(a => a.kind === 'autonomy_unresolved' && a.requirementId === requirementId && !a.resolvedAt))
  assert.ok(project.autonomyAudit.some(a => a.action === 'autonomy_unresolved' && a.questionId === over.questionId))

  // Now patrol: auto-confirm plan + auto gate2/dispatch task (open unresolved steward question does not block plan/task).
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === planId).status, 'confirmed')
  const task = project.tasks.find(t => t.title === '问答任务')
  assert.equal(task.status, 'running')

  // Box needs_input: auto-answer + re-dispatch, up to cap; beyond cap stays blocked + alert, never fake completion.
  const reportNeeds = async () => {
    const current = env.engine.getProject(projectId).tasks.find(t => t.id === task.id)
    return env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: current.currentAttempt, outcome: 'needs_input', summary: '需要确认', question: '请确认参数' })
  }
  const first = await reportNeeds()
  assert.equal(first.autoAnswered, true)
  project = env.engine.getProject(projectId)
  let q1 = project.questions.find(q => q.kind === 'box' && q.taskId === task.id && q.status === 'answered')
  assert.ok(q1)
  assert.equal(q1.autoAutonomy, true)
  assert.equal(q1.answeredBy, 'autonomy')
  let taskNow = project.tasks.find(item => item.id === task.id)
  assert.equal(taskNow.autonomyNeedsInputAutoAnswers, 1)
  assert.equal(taskNow.status, 'running', 'auto-answered needs_input re-dispatched automatically')
  assert.ok(env.dispatches.some(d => d.role === 'box' && d.prompt.includes('自主模式自动裁决') && d.prompt.includes('任务编号：' + task.id)))
  assert.ok(project.autonomyAudit.some(a => a.action === 'box_question_auto_answered' && a.taskId === task.id && a.questionId === q1.id && a.milestoneId === m1))

  const second = await reportNeeds()
  assert.equal(second.autoAnswered, true)
  project = env.engine.getProject(projectId)
  taskNow = project.tasks.find(item => item.id === task.id)
  assert.equal(taskNow.autonomyNeedsInputAutoAnswers, 2)
  assert.equal(taskNow.status, 'running')

  const third = await reportNeeds()
  assert.equal(third.autoAnswered, false)
  assert.equal(third.unresolved, true)
  project = env.engine.getProject(projectId)
  taskNow = project.tasks.find(item => item.id === task.id)
  assert.equal(taskNow.status, 'blocked')
  assert.equal(taskNow.blockReason, 'needs_input')
  assert.equal(taskNow.autonomyNeedsInputAutoAnswers, 2)
  assert.equal(taskNow.autoAccepted, false)
  assert.ok(!taskNow.events.some(e => e.type === 'task_accepted'))
  const openBoxQ = project.questions.find(q => q.kind === 'box' && q.taskId === task.id && q.status === 'open')
  assert.ok(openBoxQ && openBoxQ.autonomyUnresolvedAt)
  assert.ok(project.alerts.some(a => a.kind === 'autonomy_unresolved' && a.taskId === task.id && !a.resolvedAt))
  assert.ok(project.autonomyAudit.some(a => a.action === 'autonomy_unresolved' && a.taskId === task.id))
  // Manual resolution remains available (normal rule).
  await env.engine.answerQuestion({ projectId, questionId: openBoxQ.id, answer: '用户人工补充参数' })
  assert.equal(env.engine.getProject(projectId).tasks.find(t => t.id === task.id).status, 'running')
})

test('T-50 自动验收失败仍阻塞告警：校验失败/合并冲突不伪造完成并留审计', async t => {
  const env = createEnv({ vcs: true }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'batch' }, acceptance: { autoApprove: false } })
  const { milestoneId: m1 } = await env.engine.saveMilestone({ projectId, name: 'M-Fail', startAt: localAt(localDateTimeToMs(localAt(env.now() - 60_000))) })
  const task1 = await addTask(env, projectId, boxes[0].boxId, { title: '校验失败任务', milestoneId: m1, touches: ['host/f1.js'] })
  const task2 = await addTask(env, projectId, boxes[1].boxId, { title: '合并冲突任务', milestoneId: m1, touches: ['host/f2.js'] })
  let project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === task1).status, 'running')
  assert.equal(project.tasks.find(t => t.id === task2).status, 'running')
  env.gitState.verifyOk = false
  const r1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task1, attempt: 1, outcome: 'done', summary: '校验失败场景', changedFiles: ['host/f1.js'] })
  assert.equal(r1.autoAccepted, false)
  project = env.engine.getProject(projectId)
  let t1 = project.tasks.find(t => t.id === task1)
  assert.equal(t1.status, 'blocked')
  assert.equal(t1.blockReason, 'verify_failed')
  assert.equal(t1.autoAccepted, false)
  assert.ok(!t1.events.some(e => e.type === 'task_accepted'))
  assert.ok(project.alerts.some(a => a.kind === 'verify_failed' && a.taskId === task1 && !a.resolvedAt))
  assert.ok(project.autonomyAudit.some(a => a.action === 'task_accept_failed' && a.taskId === task1 && a.detail?.reason === 'verify_failed'))

  env.gitState.verifyOk = true
  env.gitState.conflict = true
  const r2 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: task2, attempt: 1, outcome: 'done', summary: '合并冲突场景', changedFiles: ['host/f2.js'] })
  assert.equal(r2.autoAccepted, false)
  project = env.engine.getProject(projectId)
  const t2 = project.tasks.find(t => t.id === task2)
  assert.equal(t2.status, 'blocked')
  assert.equal(t2.blockReason, 'merge_conflict')
  assert.equal(t2.autoAccepted, false)
  assert.ok(!t2.events.some(e => e.type === 'task_accepted'))
  assert.ok(project.alerts.some(a => a.kind === 'merge_conflict' && a.taskId === task2 && !a.resolvedAt))
  assert.ok(project.autonomyAudit.some(a => a.action === 'task_accept_failed' && a.taskId === task2 && a.detail?.reason === 'merge_conflict'))
  assert.equal(env.gitState.merged.includes(task1), false)
  assert.equal(env.gitState.merged.includes(task2), false)
})

test('T-50 既有未决问题在自主生效时自动裁决：到点自动回答旧管家提问；设置已过开始时间后自动解决旧 needs_input', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' }, acceptance: { autoApprove: false } })
  // A) Pending plan under a future milestone + steward open question; when startAt arrives the plan auto-confirms and the open question is auto-answered with a steward autonomy prompt.
  const { milestoneId: m1 } = await env.engine.saveMilestone({ projectId, name: 'M-OpenQ' })
  const startMs = localDateTimeToMs(localAt(env.now() + 3_600_000))
  await saveMilestone(env, projectId, m1, 'M-OpenQ', localAt(startMs))
  await env.engine.submitRequirement({ projectId, text: '旧提问需求' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId, summary: '旧提问方案',
    tasks: [planTask({ title: '旧提问任务', boxId: boxes[0].boxId, milestone: 'M-OpenQ', touches: ['host/openq.js'] })],
  })
  const ask = await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '到点前未决提问', options: ['A', 'B'] })
  let project = env.engine.getProject(projectId)
  assert.equal(project.questions.find(q => q.id === ask.questionId).status, 'open')
  env.advance(startMs - env.now())
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === planId).status, 'confirmed')
  const oldQ = project.questions.find(q => q.id === ask.questionId)
  assert.equal(oldQ.status, 'answered')
  assert.equal(oldQ.autoAutonomy, true)
  assert.equal(oldQ.answeredBy, 'autonomy')
  assert.ok(project.events.some(e => e.type === 'question_auto_answered' && e.payload?.questionId === ask.questionId && e.payload?.auto === true))
  assert.ok(project.autonomyAudit.some(a => a.action === 'steward_question_auto_answered' && a.questionId === ask.questionId))
  const stewardPrompt = [...env.dispatches].reverse().find(d => d.role === 'steward' && d.prompt.includes('全面自主裁决') && d.prompt.includes('到点前未决提问'))
  assert.ok(stewardPrompt, 'open steward question sweep prompts the steward to decide and continue autonomously')

  // B) Box needs_input reported while milestone had no startAt (normal manual alert); setting startAt to past auto-resolves it and re-dispatches.
  const { milestoneId: m2 } = await env.engine.saveMilestone({ projectId, name: 'M-Later' })
  const taskId = await addTask(env, projectId, boxes[1].boxId, { title: '旧阻塞任务', milestoneId: m2, touches: ['host/later.js'] })
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === taskId).status, 'ready', 'no startAt → existing gate behavior (manual gate2 in task mode)')
  await env.engine.confirmGate2({ projectId, taskId })
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === taskId).status, 'running', 'manual gate2 dispatches immediately when no startAt')
  const r = await env.engine.report({ sessionId: boxes[1].sessionId, taskId, attempt: 1, outcome: 'needs_input', summary: '等待确认', question: '请确认旧参数' })
  assert.ok(!r.autoAnswered)
  project = env.engine.getProject(projectId)
  const openBox = project.questions.find(q => q.kind === 'box' && q.taskId === taskId && q.status === 'open')
  assert.ok(openBox)
  assert.equal(project.tasks.find(t => t.id === taskId).status, 'blocked')
  const auditBefore = project.autonomyAudit.length
  // User sets a past startAt → autonomy active immediately; tick sweeps open box question.
  await saveMilestone(env, projectId, m2, 'M-Later', localAt(localDateTimeToMs(localAt(env.now() - 60_000))))
  project = env.engine.getProject(projectId)
  const qAfter = project.questions.find(q => q.id === openBox.id)
  assert.equal(qAfter.status, 'answered')
  assert.equal(qAfter.autoAutonomy, true)
  const taskNow = project.tasks.find(t => t.id === taskId)
  assert.equal(taskNow.autonomyNeedsInputAutoAnswers, 1)
  assert.equal(taskNow.status, 'running', 'old blocked needs_input auto-resolved and re-dispatched')
  assert.ok(project.autonomyAudit.length > auditBefore)
  assert.ok(project.autonomyAudit.some(a => a.action === 'box_question_auto_answered' && a.taskId === taskId && a.questionId === openBox.id))
  assert.ok(env.dispatches.some(d => d.role === 'box' && d.prompt.includes('自主模式自动裁决') && d.prompt.includes(`任务编号：${taskId}`)))
})

test('T-50 自主审批裁决：仅对已到点自主里程碑下运行中的协作框任务放行并留痕；范围外/停止后不放行', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B'])
  const { milestoneId: m1 } = await env.engine.saveMilestone({ projectId, name: 'M-Approve', startAt: localAt(localDateTimeToMs(localAt(env.now() - 60_000))) })
  const task1 = await addTask(env, projectId, boxes[0].boxId, { title: '审批任务', milestoneId: m1, touches: ['host/approve.js'] })
  let project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === task1).status, 'running')
  const decision = await env.engine.approvalAutonomyDecision({ sessionId: boxes[0].sessionId, toolName: 'bash', callId: 'call-1', reason: '需要批准命令' })
  assert.equal(decision.allow, true)
  project = env.engine.getProject(projectId)
  const audit = project.autonomyAudit.find(a => a.action === 'approval_allowed')
  assert.ok(audit)
  assert.equal(audit.auto, true)
  assert.equal(audit.autonomous, true)
  assert.equal(audit.taskId, task1)
  assert.equal(audit.milestoneId, m1)
  assert.ok(audit.milestoneName)
  assert.ok(audit.startAt)
  assert.ok(audit.at)
  assert.ok(audit.basis)
  assert.equal(audit.approval.toolName, 'bash')
  assert.equal(audit.approval.callId, 'call-1')
  assert.equal(audit.approval.reason, '需要批准命令')
  assert.equal(audit.approval.sessionId, boxes[0].sessionId)
  const taskEvent = project.tasks.find(t => t.id === task1).events.find(e => e.type === 'autonomy_approval_allowed')
  assert.ok(taskEvent)
  assert.equal(taskEvent.actor, 'system')
  assert.equal(taskEvent.payload.auto, true)
  assert.equal(taskEvent.payload.autonomy.milestoneId, m1)
  assert.equal(taskEvent.payload.approval.toolName, 'bash')
  // Scope checks: session not bound / box with no running task → no allow, no audit.
  const auditCount = project.autonomyAudit.length
  assert.equal((await env.engine.approvalAutonomyDecision({ sessionId: 'session-not-bound', toolName: 'bash' })).allow, false)
  assert.equal((await env.engine.approvalAutonomyDecision({ sessionId: boxes[1].sessionId, toolName: 'bash' })).allow, false)
  assert.equal(env.engine.getProject(projectId).autonomyAudit.length, auditCount)
  // Changing startAt to the future while the task is still running stops auto-approval immediately.
  await saveMilestone(env, projectId, m1, 'M-Approve', localAt(env.now() + 3_600_000))
  assert.equal((await env.engine.approvalAutonomyDecision({ sessionId: boxes[0].sessionId, toolName: 'bash', callId: 'call-future' })).allow, false)
  assert.equal(env.engine.getProject(projectId).autonomyAudit.length, auditCount)
  // Changing startAt to a new reached time makes it active again → approval allowed once more with audit.
  await saveMilestone(env, projectId, m1, 'M-Approve', localAt(localDateTimeToMs(localAt(env.now() - 120_000))))
  assert.equal((await env.engine.approvalAutonomyDecision({ sessionId: boxes[0].sessionId, toolName: 'bash', callId: 'call-reactivated' })).allow, true)
  const auditCount2 = env.engine.getProject(projectId).autonomyAudit.length
  assert.equal(auditCount2, auditCount + 1)
  // Stop autonomy → subsequent approval is not auto-allowed.
  await env.engine.stopMilestoneAutonomy({ projectId, milestoneId: m1 })
  const denied = await env.engine.approvalAutonomyDecision({ sessionId: boxes[0].sessionId, toolName: 'bash', callId: 'call-2' })
  assert.equal(denied.allow, false)
  assert.equal(env.engine.getProject(projectId).autonomyAudit.length, auditCount2)
})

test('T-50 重启持久化：开始时间/自主状态/审计保留；重载后到点仍自动推进', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' }, acceptance: { autoApprove: false } })
  const { milestoneId: m1 } = await env.engine.saveMilestone({ projectId, name: 'M-Restart' })
  const startMs = localDateTimeToMs(localAt(env.now() + 3_600_000))
  const startAt = localAt(startMs)
  await saveMilestone(env, projectId, m1, 'M-Restart', startAt)
  await env.engine.submitRequirement({ projectId, text: '重启自主需求' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId, summary: '重启方案',
    tasks: [planTask({ title: '重启任务', boxId: boxes[0].boxId, milestone: 'M-Restart', touches: ['host/restart.js'] })],
  })
  // Before start: persisted pending plan; no auto actions yet.
  env.advance(startMs - env.now())
  const rawBefore = JSON.parse(fs.readFileSync(env.stateFile, 'utf8')).projects.find(p => p.id === projectId)
  assert.equal(rawBefore.milestones.find(m => m.id === m1).startAt, startAt)
  assert.equal(rawBefore.plans.find(p => p.id === planId).status, 'pending')
  // Restart with time already reached: init auto-advances (confirm plan, gate2, dispatch, audit) and persists.
  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  const project2 = engine2.getProject(projectId)
  assert.equal(project2.milestones.find(m => m.id === m1).startAt, startAt)
  assert.equal(engine2._milestoneAutonomy(project2, project2.milestones.find(m => m.id === m1), env.now()).status, 'active')
  assert.equal(project2.plans.find(p => p.id === planId).status, 'confirmed')
  const task = project2.tasks.find(t => t.title === '重启任务')
  assert.ok(task)
  assert.equal(task.gate2Approved, true)
  assert.equal(task.status, 'running')
  assert.ok(project2.autonomyAudit.some(a => a.action === 'plan_confirmed' && a.planId === planId && a.milestoneId === m1 && a.startAt === startAt))
  assert.ok(project2.autonomyAudit.some(a => a.action === 'task_dispatched' && a.taskId === task.id && a.milestoneId === m1))
  const saved = JSON.parse(fs.readFileSync(env.stateFile, 'utf8')).projects.find(p => p.id === projectId)
  assert.ok(Array.isArray(saved.autonomyAudit) && saved.autonomyAudit.length >= 2)
  assert.ok(saved.autonomyAudit.every(a => a.auto === true && a.at && a.basis))
  assert.equal(saved.tasks.find(t => t.id === task.id).gate2Approved, true)
})
