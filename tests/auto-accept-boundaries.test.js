import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { Workbench } from '../host/engine.js'

const cleanup = env => () => fs.rmSync(env.root, { recursive: true, force: true })
const hasEvent = (task, type, pred) => task.events.some(e => e.type === type && (!pred || pred(e)))

async function setupProject(env, { boxNames = ['A', 'B'], tasks, config = {} } = {}) {
  const created = await createProjectWithBoxes(env, boxNames, config)
  await env.engine.submitRequirement({ projectId: created.projectId, text: '自动审批边界回归' })
  const { planId } = await env.engine.proposePlan({ sessionId: created.stewardSessionId, requirementId: 'R-1', summary: '计划', tasks: tasks(created.boxes) })
  await env.engine.confirmPlan({ projectId: created.projectId, planId })
  return { ...created, project: env.engine.getProject(created.projectId) }
}

test('自动审批开启期间：todo/ready/running/blocked/failed/返工/已取消状态不会被自动验收或改状态', async t => {
  const env = createEnv(); t.after(cleanup(env))
  // Real user/box flows create every non-review state while auto-approval is still OFF.
  const { projectId, boxes, project } = await setupProject(env, {
    boxNames: ['A', 'B', 'C'],
    config: { gates: { startConfirmMode: 'task' } },
    tasks: boxes => [
      planTask({ title: '运行中任务', boxId: boxes[0].boxId }), // T-1
      planTask({ title: '待办任务（依赖 T-1）', boxId: boxes[0].boxId, dependencies: [1] }), // T-2
      planTask({ title: '就绪待确认开工', boxId: boxes[1].boxId }), // T-3
      planTask({ title: '将阻塞任务', boxId: boxes[1].boxId }), // T-4
      planTask({ title: '将失败任务', boxId: boxes[2].boxId }), // T-5
      planTask({ title: '返工就绪任务', boxId: boxes[1].boxId }), // T-6
      planTask({ title: '将取消任务', boxId: boxes[0].boxId }), // T-7
    ],
  })
  const [t1, t2, t3, t4, t5, t6, t7] = project.tasks
  // T-1 running; T-2 stays todo (dependency unmet); T-3 ready (gate2 unconfirmed).
  await env.engine.confirmGate2({ projectId, taskId: t1.id })
  // T-4 running → box reports blocked/needs_input → blocked.
  await env.engine.confirmGate2({ projectId, taskId: t4.id })
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t4.id, attempt: 1, outcome: 'blocked', summary: '等待接口约定', question: '请确认接口字段' })
  // T-5 running → pause its box → failed report stays `failed` (retry is held by the paused box).
  await env.engine.confirmGate2({ projectId, taskId: t5.id })
  await env.engine.updateBox({ projectId, boxId: boxes[2].boxId, patch: { paused: true } })
  await env.engine.report({ sessionId: boxes[2].sessionId, taskId: t5.id, attempt: 1, outcome: 'failed', summary: '失败一次' })
  // T-6 running → done report → manual accept (OFF) → done; pause box; user requests rework → ready (reworkRound=1).
  await env.engine.confirmGate2({ projectId, taskId: t6.id })
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t6.id, attempt: 1, outcome: 'done', summary: '完成' })
  await env.engine.acceptTask({ projectId, taskId: t6.id })
  await env.engine.updateBox({ projectId, boxId: boxes[1].boxId, patch: { paused: true } })
  await env.engine.rejectTask({ projectId, taskId: t6.id, feedback: '补充测试' })
  // T-7 ready → cancelled by user.
  await env.engine.cancelTask({ projectId, taskId: t7.id, reason: '不需要了' })
  env.advance(1000)

  assert.deepEqual(
    { t1: t1.status, t2: t2.status, t3: t3.status, t4: t4.status, t5: t5.status, t6: t6.status, t7: t7.status },
    { t1: 'running', t2: 'todo', t3: 'ready', t4: 'blocked', t5: 'failed', t6: 'ready', t7: 'cancelled' },
  )
  assert.equal(t6.reworkRound, 1)
  assert.equal(t6.autoAccepted, false, '返工清除旧自动标记')
  for (const task of [t1, t2, t3, t4, t5, t6, t7]) {
    assert.equal(task.autoAccepted, false, `${task.id} 不应带自动验收标记`)
    assert.equal(task.autoAcceptedAt, null, `${task.id} 不应有自动验收时间`)
  }
  assert.equal(hasEvent(t6, 'task_accepted', e => e.actor === 'system' || e.payload?.auto === true), false)

  const statuses = () => [t1, t2, t3, t4, t5, t6, t7].map(task => task.status)
  const before = statuses()
  const autoBefore = [t1, t2, t3, t4, t5, t6, t7].map(task => task.autoAccepted)

  // Enable auto-approval while every non-review state exists: sweep must only look at `review`.
  const enabled = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.deepEqual(enabled.autoAcceptedTaskIds, [], '开启瞬间没有 review 任务 → 不自动验收任何任务')
  assert.deepEqual(statuses(), before, '开启自动审批不改变非待验收任务的状态')
  assert.deepEqual([t1, t2, t3, t4, t5, t6, t7].map(task => task.autoAccepted), autoBefore)

  // Patrol trigger: only review tasks are eligible; non-review states stay untouched.
  project.lastPatrolAt = env.now() - 120000
  await env.engine.patrol()
  assert.deepEqual(statuses(), before, '巡检不自动验收/不改非待验收状态')
  assert.equal(t6.reworkRound, 1)
  assert.equal([t1, t2, t3, t4, t5, t6, t7].some(task => task.autoAccepted), false)
  assert.equal([t1, t2, t3, t4, t5, t6, t7].some(task => hasEvent(task, 'task_accepted', e => e.actor === 'system' || e.payload?.auto === true)), false)

  // updateProject trigger while still ON (unrelated config patch) + explicit ON re-save: still nothing accepted.
  env.advance(1000)
  const reEnabled = await env.engine.updateProject({ projectId, patch: { config: { retry: { max: 3 } } } })
  assert.deepEqual(reEnabled.autoAcceptedTaskIds, [])
  env.advance(1000)
  const reOn = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.deepEqual(reOn.autoAcceptedTaskIds, [])
  assert.deepEqual(statuses(), before)
  assert.equal([t1, t2, t3, t4, t5, t6, t7].some(task => task.autoAccepted || task.autoAcceptedAt), false)
  assert.equal(t6.reworkRound, 1)
  // T-5 failed with paused box is not auto-retried or auto-accepted; T-3 ready awaiting gate2 is untouched.
  assert.equal(t5.status, 'failed')
  assert.equal(t3.status, 'ready')
  assert.equal(t3.currentAttempt, 0)
})

test('关闭开关后：人工验收、拆解方案确认、需求状态流转、协作框授权与分工仍由用户操作', async t => {
  const env = createEnv(); t.after(cleanup(env))
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: '人工流程工程', workspaceDir: env.workspaceDir })
  const project = env.engine.getProject(projectId)
  const stewardSessionId = project.stewardSessionId
  env.sessions.set('session-box-manual', { cwd: env.workspaceDir, preset: 'expert-1' })
  const { boxId } = await env.engine.bindBox({ projectId, sessionId: 'session-box-manual', name: '未授权协作框', responsibilities: '实现核心模块', scopePaths: ['src'] })
  assert.equal(project.boxes[0].stewardControllable, false, '绑定后默认未授权')

  // Turn auto-approval ON and submit a requirement: nothing user-owned becomes automatic.
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  await env.engine.submitRequirement({ projectId, text: '实现一个功能（自动审批不应越权）' })
  assert.equal(project.requirements[0].status, 'open')
  await assert.rejects(
    () => env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '计划', tasks: [planTask({ boxId })] }),
    /未授权/,
    '未授权协作框不能提交方案（自动审批不代替用户授权）',
  )
  project.lastPatrolAt = env.now() - 120000
  await env.engine.patrol()
  assert.equal(project.boxes[0].stewardControllable, false, '巡检/自动审批不会自动授权协作框')
  assert.equal(project.boxes[0].responsibilities, '实现核心模块')
  assert.deepEqual(project.boxes[0].scopePaths, ['src'])
  assert.equal(project.plans.length, 0)
  assert.equal(project.tasks.length, 0)
  const authEvents = project.events.filter(e => e.type === 'box_authorization_changed')
  assert.equal(authEvents.length, 0)

  // User explicitly authorizes the box (actor user) → plan can be proposed.
  await env.engine.updateBox({ projectId, boxId, patch: { stewardControllable: true } })
  assert.equal(project.boxes[0].stewardControllable, true)
  assert.equal(project.events.filter(e => e.type === 'box_authorization_changed').length, 1)
  assert.equal(project.events.find(e => e.type === 'box_authorization_changed').actor, 'user')

  // User updates division (responsibilities/scopePaths). Auto-approval ON + patrol never alters it.
  await env.engine.updateBox({ projectId, boxId, patch: { responsibilities: '实现核心模块与测试', scopePaths: ['src', 'test'] } })
  assert.equal(project.boxes[0].divisionUpdatedBy, 'user')
  const divisionBefore = { responsibilities: project.boxes[0].responsibilities, scopePaths: [...project.boxes[0].scopePaths] }
  const divisionEvent = project.events.find(e => e.type === 'box_division_updated')
  assert.equal(divisionEvent.actor, 'user')
  project.lastPatrolAt = env.now() - 120000
  await env.engine.patrol()
  assert.deepEqual({ responsibilities: project.boxes[0].responsibilities, scopePaths: project.boxes[0].scopePaths }, divisionBefore, '自动审批不改变协作框分工')

  // Plan confirmation stays pending until the user confirms (even while autoApprove is ON).
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '计划', tasks: [planTask({ boxId })] })
  assert.equal(project.plans[0].id, planId)
  assert.equal(project.plans[0].status, 'pending')
  assert.equal(project.requirements[0].status, 'proposed')
  assert.equal(project.tasks.length, 0, '确认前不创建任务')
  project.lastPatrolAt = env.now() - 120000
  await env.engine.patrol()
  env.advance(1000)
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.equal(project.plans[0].status, 'pending', '自动审批不会自动确认拆解方案')
  assert.equal(project.requirements[0].status, 'proposed')
  assert.equal(project.tasks.length, 0)
  assert.equal(project.events.some(e => e.type === 'plan_confirmed'), false)

  // User turns the switch OFF (persisted + event actor user).
  const off = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: false } } } })
  assert.deepEqual(off.autoAcceptedTaskIds, [])
  assert.equal(project.config.acceptance.autoApprove, false)
  const toggles = project.events.filter(e => e.type === 'auto_accept_changed')
  assert.deepEqual(toggles.map(e => e.payload), [{ from: false, to: true }, { from: true, to: false }])
  assert.equal(toggles.every(e => e.actor === 'user'), true)
  assert.match(toggles[1].message, /关闭/)

  // User confirms the plan → tasks created; requirement moves to confirmed.
  await env.engine.confirmPlan({ projectId, planId })
  const confirmedEvent = project.events.find(e => e.type === 'plan_confirmed')
  assert.equal(confirmedEvent.actor, 'user')
  assert.equal(project.plans[0].status, 'confirmed')
  assert.equal(project.requirements[0].status, 'confirmed')
  assert.equal(project.tasks.length, 1)
  const task = project.tasks[0]
  assert.equal(task.status, 'running')

  // Switch OFF: done report waits in review; requirement does not close until the user accepts.
  env.advance(1000)
  const report = await env.engine.report({ sessionId: 'session-box-manual', taskId: task.id, attempt: 1, outcome: 'done', summary: '完成' })
  assert.equal(report.accepted, true)
  assert.equal(report.autoAccepted, false)
  assert.equal(report.status, 'review')
  assert.equal(task.status, 'review')
  assert.equal(task.autoAccepted, false)
  assert.equal(task.autoAcceptedAt, null)
  assert.notEqual(project.requirements[0].status, 'done')
  assert.equal(hasEvent(task, 'task_accepted'), false)

  // User manually accepts → done/requirement done; no auto marker, actor user.
  env.advance(1000)
  const accepted = await env.engine.acceptTask({ projectId, taskId: task.id })
  assert.equal(accepted.accepted, true)
  assert.equal(accepted.auto, false)
  assert.equal(task.status, 'done')
  assert.equal(task.autoAccepted, false)
  assert.equal(task.autoAcceptedAt, null)
  const acceptEvent = [...task.events].reverse().find(e => e.type === 'task_accepted')
  assert.equal(acceptEvent.actor, 'user')
  assert.notEqual(acceptEvent.payload.auto, true)
  assert.match(acceptEvent.message, /用户验收通过/)
  assert.equal(project.requirements[0].status, 'done')
  // No automatic acceptance anywhere in this project.
  assert.equal(project.events.some(e => e.type === 'auto_accept_changed' && e.actor !== 'user'), false)
  assert.equal(project.events.some(e => e.type === 'box_authorization_changed' && e.actor !== 'user'), false)
  assert.equal(project.events.some(e => e.type === 'box_division_updated' && e.actor !== 'user'), false)
})

test('自动审批：多工程隔离 + 刷新/重开后持久化（开关、自动标记、待验收与人工验收）', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const createdA = await createProjectWithBoxes(env, ['A1'])
  const projectA = createdA.projectId
  const boxA = createdA.boxes[0]
  const stewardA = createdA.stewardSessionId

  const dirB = path.join(env.root, 'project-b')
  fs.mkdirSync(dirB, { recursive: true })
  const { projectId: projectB } = await env.engine.createProject({ name: '工程B', workspaceDir: dirB })
  env.sessions.set('session-box-b1', { cwd: dirB, preset: 'expert-2' })
  const { boxId: boxB } = await env.engine.bindBox({ projectId: projectB, sessionId: 'session-box-b1', name: 'B 协作框', responsibilities: '实现 B 功能', scopePaths: ['src'] })
  await env.engine.updateBox({ projectId: projectB, boxId: boxB, patch: { stewardControllable: true } })
  const projectBRow = env.engine.getProject(projectB)
  const stewardB = projectBRow.stewardSessionId

  async function makeTask(projectId, stewardSessionId, boxId, title) {
    await env.engine.submitRequirement({ projectId, text: title })
    const project = env.engine.getProject(projectId)
    const requirement = project.requirements[project.requirements.length - 1]
    const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: requirement.id, summary: 's', tasks: [planTask({ title, boxId })] })
    await env.engine.confirmPlan({ projectId, planId })
    return project.tasks[project.tasks.length - 1]
  }
  const taskA = await makeTask(projectA, stewardA, boxA.boxId, 'A 任务')
  const taskB = await makeTask(projectB, stewardB, boxB, 'B 任务')
  assert.equal(taskA.status, 'running')
  assert.equal(taskB.status, 'running')

  // Only project A turns auto-approval ON.
  await env.engine.updateProject({ projectId: projectA, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.equal(env.engine.getProject(projectA).config.acceptance.autoApprove, true)
  assert.equal(env.engine.getProject(projectB).config.acceptance.autoApprove, false)

  env.advance(1000)
  const reportA = await env.engine.report({ sessionId: boxA.sessionId, taskId: taskA.id, attempt: 1, outcome: 'done', summary: 'A 完成' })
  assert.equal(reportA.autoAccepted, true)
  assert.equal(taskA.status, 'done')
  assert.equal(taskA.autoAccepted, true)
  const acceptedAtA = taskA.autoAcceptedAt
  assert.ok(acceptedAtA)
  assert.equal(env.gitState.merged.includes(taskA.id), true)

  env.advance(1000)
  const reportB = await env.engine.report({ sessionId: 'session-box-b1', taskId: taskB.id, attempt: 1, outcome: 'done', summary: 'B 完成' })
  assert.equal(reportB.autoAccepted, false, 'A 开启自动审批不影响 B（B 保持关闭）')
  assert.equal(taskB.status, 'review')
  assert.equal(taskB.autoAccepted, false)
  assert.equal(taskB.autoAcceptedAt, null)

  // A's patrol / ON sweep does not touch B's review task.
  env.engine.getProject(projectA).lastPatrolAt = env.now() - 120000
  await env.engine.patrol()
  await env.engine.updateProject({ projectId: projectA, patch: { config: { retry: { max: 3 } } } })
  assert.equal(taskB.status, 'review')
  assert.equal(taskB.autoAccepted, false)

  // Reopen (fresh Workbench from the same state.json = refresh/restart): switches, markers, timestamps and review state persist.
  const rawState = JSON.parse(fs.readFileSync(env.stateFile, 'utf8'))
  const rawA = rawState.projects.find(p => p.id === projectA)
  const rawB = rawState.projects.find(p => p.id === projectB)
  assert.equal(rawA.config.acceptance.autoApprove, true)
  assert.equal(rawB.config.acceptance.autoApprove, false)
  assert.equal(rawA.tasks.find(x => x.id === taskA.id).autoAccepted, true)

  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  const a2 = engine2.getProject(projectA)
  const b2 = engine2.getProject(projectB)
  assert.equal(a2.config.acceptance.autoApprove, true)
  assert.equal(b2.config.acceptance.autoApprove, false)
  const ta2 = a2.tasks.find(x => x.id === taskA.id)
  assert.equal(ta2.status, 'done')
  assert.equal(ta2.autoAccepted, true)
  assert.equal(ta2.autoAcceptedAt, acceptedAtA)
  const tb2 = b2.tasks.find(x => x.id === taskB.id)
  assert.equal(tb2.status, 'review')
  assert.equal(tb2.autoAccepted, false)
  assert.equal(tb2.autoAcceptedAt, null)
  assert.equal(b2.requirements[0].status === 'done', false, 'B 未人工验收前需求不关闭')

  // Manual acceptance on B after reopen still works as user; A's auto record is untouched.
  env.advance(1000)
  const acceptedB = await engine2.acceptTask({ projectId: projectB, taskId: taskB.id })
  assert.equal(acceptedB.accepted, true)
  assert.equal(acceptedB.auto, false)
  assert.equal(tb2.status, 'done')
  assert.equal(tb2.autoAccepted, false)
  assert.equal(tb2.autoAcceptedAt, null)
  const accEventB = tb2.events.find(e => e.type === 'task_accepted')
  assert.equal(accEventB.actor, 'user')
  assert.notEqual(accEventB.payload.auto, true)
  assert.equal(b2.requirements[0].status, 'done')

  // Second reopen: both records still persisted; toggling B ON later never rewrites A's historical marker.
  const engine3 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine3.init()
  const a3 = engine3.getProject(projectA)
  const b3 = engine3.getProject(projectB)
  assert.equal(a3.tasks.find(x => x.id === taskA.id).autoAccepted, true)
  assert.equal(a3.tasks.find(x => x.id === taskA.id).autoAcceptedAt, acceptedAtA)
  assert.equal(b3.tasks.find(x => x.id === taskB.id).status, 'done')
  assert.equal(b3.tasks.find(x => x.id === taskB.id).autoAccepted, false)
  await engine3.updateProject({ projectId: projectB, patch: { config: { acceptance: { autoApprove: true } } } })
  assert.equal(engine3.getProject(projectA).config.acceptance.autoApprove, true)
  assert.equal(engine3.getProject(projectB).config.acceptance.autoApprove, true)
  assert.equal(engine3.getProject(projectA).tasks.find(x => x.id === taskA.id).autoAccepted, true)
  const togglesA = a3.events.filter(e => e.type === 'auto_accept_changed')
  const togglesB = b3.events.filter(e => e.type === 'auto_accept_changed')
  assert.deepEqual(togglesA.map(e => ({ actor: e.actor, payload: e.payload })), [{ actor: 'user', payload: { from: false, to: true } }])
  assert.deepEqual(togglesB.map(e => ({ actor: e.actor, payload: e.payload })), [{ actor: 'user', payload: { from: false, to: true } }])
})
