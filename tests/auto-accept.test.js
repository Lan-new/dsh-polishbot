import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes, planTask, lastDispatch } from './helpers.js'
import { Workbench, defaultProjectConfig, mergeProjectConfig } from '../host/engine.js'

const cleanup = env => () => fs.rmSync(env.root, { recursive: true, force: true })
const hasEvent = (task, type, pred) => task.events.some(e => e.type === type && (!pred || pred(e)))

async function setupProject(env, { boxNames = ['A', 'B'], tasks, config = {} } = {}) {
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, boxNames, config)
  await env.engine.submitRequirement({ projectId, text: '自动审批测试' })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '计划', tasks: tasks(boxes) })
  await env.engine.confirmPlan({ projectId, planId })
  return { projectId, stewardSessionId, boxes, project: env.engine.getProject(projectId) }
}

test('自动审批：默认关闭、布尔校验、旧配置补默认、持久化与多工程隔离', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId } = await createProjectWithBoxes(env)
  const project = env.engine.getProject(projectId)
  assert.deepEqual(project.config.acceptance, { autoApprove: false })

  // Strict boolean validation: strings/numbers are rejected and leave config unchanged.
  await assert.rejects(() => env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: 'yes' } } } }), /布尔值/)
  await assert.rejects(() => env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: 1 } } } }), /布尔值/)
  assert.equal(env.engine.getProject(projectId).config.acceptance.autoApprove, false)

  // Legacy config without `acceptance` gets the default/patch merged safely; unrelated patches keep the value.
  const legacy = defaultProjectConfig()
  delete legacy.acceptance
  const merged = mergeProjectConfig(legacy, { acceptance: { autoApprove: true } })
  assert.deepEqual(merged.acceptance, { autoApprove: true })
  assert.equal(mergeProjectConfig(merged, { retry: { max: 5 } }).acceptance.autoApprove, true)
  assert.equal(mergeProjectConfig(merged, { acceptance: {} }).acceptance.autoApprove, true)

  // Persisted project-level switch; a later unrelated config save keeps it.
  const on = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.deepEqual(on.autoAcceptedTaskIds, [])
  await env.engine.updateProject({ projectId, patch: { config: { retry: { max: 2 } } } })
  assert.equal(env.engine.getProject(projectId).config.acceptance.autoApprove, true)
  const changeEvents = env.engine.getProject(projectId).events.filter(e => e.type === 'auto_accept_changed')
  assert.equal(changeEvents.length, 1)
  assert.deepEqual(changeEvents[0].payload, { from: false, to: true })
  assert.equal(changeEvents[0].actor, 'user')
  assert.match(changeEvents[0].message, /开启/)

  // Snapshot exposes the switch and normalizes task fields.
  const snap = await env.engine.snapshot({ projectId })
  assert.equal(snap.project.config.acceptance.autoApprove, true)
  for (const task of snap.project.tasks) {
    assert.equal(task.autoAccepted, false)
    assert.equal(task.autoAcceptedAt, null)
  }

  // Reload from state.json: the switch survives a restart.
  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  assert.equal(engine2.getProject(projectId).config.acceptance.autoApprove, true)

  // Another project stays default off and is unaffected.
  const otherDir = path.join(env.root, 'other-project')
  fs.mkdirSync(otherDir, { recursive: true })
  const second = await engine2.createProject({ name: '另一个工程', workspaceDir: otherDir })
  const p2 = engine2.getProject(second.projectId)
  assert.equal(p2.config.acceptance.autoApprove, false)
  assert.equal(engine2.getProject(projectId).config.acceptance.autoApprove, true)
})

test('自动审批：开启后回报完成自动验收（校验/合并/PR/解锁后继/需求关闭）并写入标记与事件', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    tasks: boxes => [
      planTask({ title: '第一任务', boxId: boxes[0].boxId }),
      planTask({ title: '后继任务', boxId: boxes[1].boxId, dependencies: [1] }),
    ],
  })
  const [t1, t2] = project.tasks
  const requirement = project.requirements.find(r => r.id === 'R-1')
  assert.equal(t1.status, 'running')
  assert.equal(t2.status, 'todo')
  assert.equal(requirement.status === 'done', false)

  const enabled = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.deepEqual(enabled.autoAcceptedTaskIds, [])

  env.advance(1000)
  const report1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '完成' })
  assert.equal(report1.accepted, true)
  assert.equal(report1.duplicate, false)
  assert.equal(report1.autoAccepted, true)
  assert.equal(report1.status, 'done')
  assert.match(report1.note, /自动验收通过/)
  assert.equal(t1.status, 'done')
  assert.equal(t1.autoAccepted, true)
  assert.ok(t1.autoAcceptedAt)
  assert.equal(t1.completedAt, t1.autoAcceptedAt)
  assert.ok(env.gitState.merged.includes(t1.id), '自动验收仍执行既有校验与合并')
  assert.equal(hasEvent(t1, 'acceptance_started', e => e.actor === 'system' && e.payload?.auto === true), true)
  const acceptedEvent = t1.events.find(e => e.type === 'task_accepted')
  assert.equal(acceptedEvent.actor, 'system')
  assert.equal(acceptedEvent.payload.auto, true)
  assert.equal(acceptedEvent.payload.merged, true)
  assert.equal(acceptedEvent.payload.autoAcceptedAt, t1.autoAcceptedAt)
  assert.match(acceptedEvent.message, /自动验收通过/)

  // Successor unlocked by the existing dependency flow and dispatched; never auto-accepted itself yet.
  assert.equal(t2.status, 'running')
  assert.equal(t2.autoAccepted, false)
  assert.equal(t2.autoAcceptedAt, null)
  assert.match(lastDispatch(env).prompt, /任务编号：T-2/)
  assert.notEqual(requirement.status, 'done')

  env.advance(1000)
  const report2 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: '后继完成' })
  assert.equal(report2.autoAccepted, true)
  assert.equal(t2.status, 'done')
  assert.equal(t2.autoAccepted, true)
  assert.ok(t2.autoAcceptedAt)
  // Existing acceptance side effects are unchanged: requirement closes only when all tasks are done/cancelled, PR per requirement.
  assert.equal(requirement.status, 'done')
  assert.equal(requirement.prUrl, env.gitState.prCount >= 1 ? requirement.prUrl : '')
  assert.ok(requirement.prUrl, 'perRequirement PR 由既有验收流程创建')
  assert.equal(env.gitState.prCount, 1)
})

test('自动审批：开启那一刻已处于待验收的任务立即自动通过；非待验收状态不被自动通过', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    tasks: boxes => [
      planTask({ title: '待验收一', boxId: boxes[0].boxId }),
      planTask({ title: '待验收二', boxId: boxes[1].boxId }),
      planTask({ title: '后继待办', boxId: boxes[1].boxId, dependencies: [1] }),
    ],
  })
  const [t1, t2, t3] = project.tasks
  assert.equal(t1.status, 'running')
  assert.equal(t2.status, 'running')
  assert.equal(t3.status, 'todo')
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: 'ok' })
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: 'ok' })
  assert.equal(t1.status, 'review')
  assert.equal(t2.status, 'review')
  assert.equal(t1.autoAccepted, false)

  env.advance(1000)
  const res = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.deepEqual([...res.autoAcceptedTaskIds].sort(), [t1.id, t2.id].sort())
  assert.equal(t1.status, 'done')
  assert.equal(t2.status, 'done')
  assert.equal(t1.autoAccepted, true)
  assert.equal(t2.autoAccepted, true)
  assert.ok(t1.autoAcceptedAt)
  assert.ok(t2.autoAcceptedAt)
  assert.equal(hasEvent(t1, 'task_accepted', e => e.actor === 'system' && e.payload?.auto === true), true)
  assert.equal(hasEvent(t2, 'task_accepted', e => e.actor === 'system' && e.payload?.auto === true), true)

  // T-3 was todo at switch time: unlocked by the existing dependency flow and dispatched, never auto-accepted.
  assert.notEqual(t3.status, 'done')
  assert.equal(t3.autoAccepted, false)
  assert.equal(t3.autoAcceptedAt, null)
  assert.ok(['ready', 'running'].includes(t3.status))
  const ev = project.events.find(e => e.type === 'auto_accept_changed')
  assert.deepEqual(ev.payload, { from: false, to: true })
  assert.match(ev.message, /开启/)
})

test('自动审批：关闭后新报告保持待验收，可正常人工验收且不写自动标记', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    boxNames: ['A'],
    tasks: boxes => [planTask({ title: '任务一', boxId: boxes[0].boxId })],
  })
  const task = project.tasks[0]
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  const off = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: false } } } })
  assert.deepEqual(off.autoAcceptedTaskIds, [])
  const events = project.events.filter(e => e.type === 'auto_accept_changed')
  assert.deepEqual(events.map(e => e.payload), [{ from: false, to: true }, { from: true, to: false }])
  assert.match(events[1].message, /关闭/)

  const report = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done', summary: '完成' })
  assert.equal(report.autoAccepted, false)
  assert.equal(report.status, 'review')
  assert.match(report.note, /待验收/)
  assert.equal(task.status, 'review')
  assert.equal(task.autoAccepted, false)
  assert.equal(task.autoAcceptedAt, null)
  assert.equal(hasEvent(task, 'task_accepted'), false)
  assert.equal(hasEvent(task, 'acceptance_started', e => e.actor === 'system'), false)

  env.advance(1000)
  const accepted = await env.engine.acceptTask({ projectId, taskId: task.id })
  assert.equal(accepted.accepted, true)
  assert.equal(accepted.auto, false)
  assert.equal(task.status, 'done')
  assert.equal(task.autoAccepted, false)
  assert.equal(task.autoAcceptedAt, null)
  const ev = task.events.find(e => e.type === 'task_accepted')
  assert.equal(ev.actor, 'user')
  assert.notEqual(ev.payload.auto, true)
  assert.match(ev.message, /用户验收通过/)
})

test('自动审批：只自动验收待验收任务；ready/running/failed/cancelled 不会被自动通过', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    config: { gates: { startConfirmMode: 'task' } },
    tasks: boxes => [
      planTask({ title: '待确认开工甲', boxId: boxes[0].boxId }),
      planTask({ title: '待确认开工乙', boxId: boxes[1].boxId }),
    ],
  })
  const [t1, t2] = project.tasks
  assert.equal(t1.status, 'ready')
  assert.equal(t2.status, 'ready')
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.equal(t1.status, 'ready')
  assert.equal(t2.status, 'ready')
  assert.equal(t1.autoAccepted, false)
  assert.equal(t2.autoAccepted, false)
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 0, '开启自动审批不改变开工闸门/派发')

  await env.engine.confirmGate2({ projectId, taskId: t1.id })
  assert.equal(t1.status, 'running')
  assert.equal(t1.autoAccepted, false)
  // A failed report keeps the existing retry behavior and never becomes an auto-accepted done task.
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'failed', summary: '失败一次' })
  assert.equal(t1.status, 'running')
  assert.equal(t1.autoAccepted, false)
  assert.equal(t1.autoAcceptedAt, null)
  assert.equal(hasEvent(t1, 'task_accepted'), false)

  await env.engine.cancelTask({ projectId, taskId: t2.id, reason: '不需要了' })
  assert.equal(t2.status, 'cancelled')
  assert.equal(t2.autoAccepted, false)
})

test('自动审批：校验失败/合并冲突转阻塞且无自动标记；重试合并、返工为人工动作；返工后再验收仍自动通过', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    boxNames: ['A'],
    tasks: boxes => [planTask({ title: '任务', boxId: boxes[0].boxId })],
  })
  const task = project.tasks[0]
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })

  // 1) verify failure during auto acceptance → blocked, no auto marker.
  env.gitState.verifyOk = false
  const r1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done', summary: '完成' })
  assert.equal(r1.autoAccepted, false)
  assert.equal(r1.status, 'blocked')
  assert.match(r1.note, /自动验收未通过/)
  assert.equal(task.status, 'blocked')
  assert.equal(task.blockReason, 'verify_failed')
  assert.equal(task.autoAccepted, false)
  assert.equal(task.autoAcceptedAt, null)
  assert.equal(hasEvent(task, 'task_accepted'), false)
  assert.equal(hasEvent(task, 'acceptance_started', e => e.actor === 'system' && e.payload?.auto === true), true)

  // 2) manual retry-merge after fixing verify: done as user (retryFinalize), no auto marker.
  env.gitState.verifyOk = true
  const retry = await env.engine.unblockTask({ projectId, taskId: task.id, resolution: 'redispatch', note: '重试合并' })
  assert.equal(retry.accepted, true)
  assert.equal(retry.auto, false)
  assert.equal(task.status, 'done')
  assert.equal(task.autoAccepted, false)
  assert.equal(task.autoAcceptedAt, null)
  const firstAccept = task.events.find(e => e.type === 'task_accepted')
  assert.equal(firstAccept.actor, 'user')
  assert.equal(firstAccept.payload.retryFinalize, true)
  assert.notEqual(firstAccept.payload.auto, true)

  // 3) rework (done → ready → re-dispatched) clears the auto marker; the next done report is auto-accepted again.
  env.advance(1000)
  await env.engine.rejectTask({ projectId, taskId: task.id, feedback: '补充测试' })
  assert.equal(task.autoAccepted, false)
  assert.equal(task.autoAcceptedAt, null)
  assert.notEqual(task.status, 'done')
  env.advance(1000)
  const r2 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: task.currentAttempt, outcome: 'done', summary: '返工完成' })
  assert.equal(r2.autoAccepted, true)
  assert.equal(task.status, 'done')
  assert.equal(task.autoAccepted, true)
  assert.ok(task.autoAcceptedAt)

  // 4) merge conflict on auto acceptance → blocked, still no auto marker; manual retryTask completes as user.
  env.advance(1000)
  await env.engine.rejectTask({ projectId, taskId: task.id, feedback: '再改' })
  assert.equal(task.autoAccepted, false)
  env.gitState.conflict = true
  const r3 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: task.currentAttempt, outcome: 'done', summary: '冲突' })
  assert.equal(r3.autoAccepted, false)
  assert.equal(task.status, 'blocked')
  assert.equal(task.blockReason, 'merge_conflict')
  assert.equal(task.autoAccepted, false)
  assert.equal(task.autoAcceptedAt, null)
  env.gitState.conflict = false
  const retry2 = await env.engine.retryTask({ projectId, taskId: task.id })
  assert.equal(retry2.accepted, true)
  assert.equal(retry2.auto, false)
  assert.equal(task.status, 'done')
  assert.equal(task.autoAccepted, false)
  const lastAccept = [...task.events].reverse().find(e => e.type === 'task_accepted')
  assert.equal(lastAccept.actor, 'user')
  assert.notEqual(lastAccept.payload.auto, true)
})

test('自动审批：持久化 ON 在重启后自动验收遗留待验收任务（init sweep）', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    tasks: boxes => [
      planTask({ title: '重启时待验收甲', boxId: boxes[0].boxId }),
      planTask({ title: '重启时待验收乙', boxId: boxes[1].boxId }),
    ],
  })
  const [t1, t2] = project.tasks
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: 'ok' })
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: 'ok' })
  assert.equal(t1.status, 'review')
  assert.equal(t2.status, 'review')

  // Simulate a persisted state where the switch is ON while review tasks are still waiting
  // (e.g. crash before the sweep): mutate + persist directly, then start a fresh engine.
  project.config.acceptance.autoApprove = true
  await env.engine.persist()
  env.advance(1000)
  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  const p2 = engine2.getProject(projectId)
  assert.equal(p2.config.acceptance.autoApprove, true)
  const a = p2.tasks.find(t => t.id === t1.id)
  const b = p2.tasks.find(t => t.id === t2.id)
  assert.equal(a.status, 'done')
  assert.equal(a.autoAccepted, true)
  assert.ok(a.autoAcceptedAt)
  assert.equal(b.status, 'done')
  assert.equal(b.autoAccepted, true)
  assert.ok(b.autoAcceptedAt)
})

test('自动审批：巡检兜底处理遗留待验收任务；归档工程不自动验收', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    boxNames: ['A'],
    tasks: boxes => [planTask({ title: '巡检兜底任务', boxId: boxes[0].boxId })],
  })
  const task = project.tasks[0]
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done', summary: 'ok' })
  assert.equal(task.status, 'review')
  // Switch ON + review task left behind (no report/updateProject/init sweep ran).
  project.config.acceptance.autoApprove = true
  project.lastPatrolAt = env.now() - 120000
  await env.engine.persist()
  env.advance(1000)
  await env.engine.patrol()
  assert.equal(task.status, 'done')
  assert.equal(task.autoAccepted, true)
  assert.ok(task.autoAcceptedAt)

  // Archived project: ON + review task + persisted state → init must not auto-accept it.
  const env2 = createEnv(); t.after(cleanup(env2))
  const setup = await setupProject(env2, {
    boxNames: ['A'],
    tasks: boxes => [planTask({ title: '归档工程任务', boxId: boxes[0].boxId })],
  })
  const archivedTask = setup.project.tasks[0]
  await env2.engine.report({ sessionId: setup.boxes[0].sessionId, taskId: archivedTask.id, attempt: 1, outcome: 'done', summary: 'ok' })
  assert.equal(archivedTask.status, 'review')
  setup.project.config.acceptance.autoApprove = true
  setup.project.archivedAt = new Date(env2.now()).toISOString()
  await env2.engine.persist()
  const engine3 = new Workbench({ deps: env2.deps, stateFile: env2.stateFile })
  await engine3.init()
  const archived = engine3.getProject(setup.projectId)
  assert.equal(archived.config.acceptance.autoApprove, true)
  const stillReview = archived.tasks.find(t => t.id === archivedTask.id)
  assert.equal(stillReview.status, 'review')
  assert.equal(stillReview.autoAccepted, false)
  assert.equal(stillReview.autoAcceptedAt, null)
})
