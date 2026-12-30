#!/usr/bin/env node
/**
 * T-15 standalone acceptance demo: auto-approval boundary regressions.
 *
 * Runs against the real Workbench engine with the deterministic in-memory
 * session/dispatch/Git ports from tests/helpers.js. Every scenario uses its own
 * os.tmpdir() state file and never reads/writes DSH_HOME or formal projects.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createEnv, createProjectWithBoxes, planTask } from '../tests/helpers.js'
import { Workbench } from '../host/engine.js'

const results = []
let current = ''
function step(name, fn) {
  current = name
  fn()
  process.stdout.write(`  ✔ ${name}\n`)
}

async function withEnv(fn) {
  const env = createEnv()
  try { await fn(env) } finally {
    try { await fs.promises.rm(env.root, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

async function setupPlan(env, { boxNames = ['A', 'B'], tasks, config = {} }) {
  const created = await createProjectWithBoxes(env, boxNames, config)
  await env.engine.submitRequirement({ projectId: created.projectId, text: '自动审批边界回归' })
  const { planId } = await env.engine.proposePlan({ sessionId: created.stewardSessionId, requirementId: 'R-1', summary: '计划', tasks: tasks(created.boxes) })
  await env.engine.confirmPlan({ projectId: created.projectId, planId })
  return { ...created, project: env.engine.getProject(created.projectId) }
}

console.log('T-15 自动审批边界回归 · 连续验证（真实 Workbench 引擎 + 隔离临时 state）')

// ---------------------------------------------------------------- scenario 1
console.log('\n场景 1：ON 期间 todo/ready/running/blocked/failed/返工/已取消 不被自动验收或改状态')
await withEnv(async env => {
  const { projectId, boxes, project } = await setupPlan(env, {
    boxNames: ['A', 'B', 'C'],
    config: { gates: { startConfirmMode: 'task' } },
    tasks: boxes => [
      planTask({ title: '运行中任务', boxId: boxes[0].boxId }),
      planTask({ title: '待办任务（依赖 T-1）', boxId: boxes[0].boxId, dependencies: [1] }),
      planTask({ title: '就绪待确认开工', boxId: boxes[1].boxId }),
      planTask({ title: '将阻塞任务', boxId: boxes[1].boxId }),
      planTask({ title: '将失败任务', boxId: boxes[2].boxId }),
      planTask({ title: '返工就绪任务', boxId: boxes[1].boxId }),
      planTask({ title: '将取消任务', boxId: boxes[0].boxId }),
    ],
  })
  const [t1, t2, t3, t4, t5, t6, t7] = project.tasks
  await env.engine.confirmGate2({ projectId, taskId: t1.id })
  await env.engine.confirmGate2({ projectId, taskId: t4.id })
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t4.id, attempt: 1, outcome: 'blocked', summary: '等待接口约定', question: '请确认接口字段' })
  await env.engine.confirmGate2({ projectId, taskId: t5.id })
  await env.engine.updateBox({ projectId, boxId: boxes[2].boxId, patch: { paused: true } })
  await env.engine.report({ sessionId: boxes[2].sessionId, taskId: t5.id, attempt: 1, outcome: 'failed', summary: '失败一次' })
  await env.engine.confirmGate2({ projectId, taskId: t6.id })
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t6.id, attempt: 1, outcome: 'done', summary: '完成' })
  await env.engine.acceptTask({ projectId, taskId: t6.id })
  await env.engine.updateBox({ projectId, boxId: boxes[1].boxId, patch: { paused: true } })
  await env.engine.rejectTask({ projectId, taskId: t6.id, feedback: '补充测试' })
  await env.engine.cancelTask({ projectId, taskId: t7.id, reason: '不需要了' })
  env.advance(1000)

  const expect = { [t1.id]: 'running', [t2.id]: 'todo', [t3.id]: 'ready', [t4.id]: 'blocked', [t5.id]: 'failed', [t6.id]: 'ready', [t7.id]: 'cancelled' }
  step('准备状态：todo/ready/running/blocked/failed/返工(ready)/cancelled 均已就位', () => {
    for (const task of [t1, t2, t3, t4, t5, t6, t7]) assert.equal(task.status, expect[task.id], task.id)
    assert.equal(t6.reworkRound, 1)
    for (const task of [t1, t2, t3, t4, t5, t6, t7]) assert.equal(task.autoAccepted, false, task.id)
  })
  const enabled = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  step('开启自动审批：autoAcceptedTaskIds 为空，全部非 review 状态不变', () => {
    assert.deepEqual(enabled.autoAcceptedTaskIds, [])
    for (const task of [t1, t2, t3, t4, t5, t6, t7]) {
      assert.equal(task.status, expect[task.id], task.id)
      assert.equal(task.autoAccepted, false, task.id)
      assert.equal(task.autoAcceptedAt, null, task.id)
    }
  })
  project.lastPatrolAt = env.now() - 120000
  await env.engine.patrol()
  env.advance(1000)
  const afterPatch = await env.engine.updateProject({ projectId, patch: { config: { retry: { max: 3 } } } })
  step('巡检 + 再次 updateProject：非 review 状态仍不变，无系统自动验收事件', () => {
    assert.deepEqual(afterPatch.autoAcceptedTaskIds, [])
    for (const task of [t1, t2, t3, t4, t5, t6, t7]) {
      assert.equal(task.status, expect[task.id], task.id)
      assert.equal(task.autoAccepted, false, task.id)
      assert.equal(task.events.some(e => e.type === 'task_accepted' && (e.actor === 'system' || e.payload?.auto === true)), false, task.id)
    }
    assert.equal(t3.currentAttempt, 0, 'ready 待确认开工任务不被派发/验收')
    assert.equal(t6.reworkRound, 1)
  })
  results.push(current)
})

// ---------------------------------------------------------------- scenario 2
console.log('\n场景 2：OFF 后人工验收；方案确认/需求流转/协作框授权与分工仍需用户操作')
await withEnv(async env => {
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: '人工流程工程', workspaceDir: env.workspaceDir })
  const project = env.engine.getProject(projectId)
  const stewardSessionId = project.stewardSessionId
  env.sessions.set('session-box-manual', { cwd: env.workspaceDir, preset: 'expert-1' })
  const { boxId } = await env.engine.bindBox({ projectId, sessionId: 'session-box-manual', name: '未授权协作框', responsibilities: '实现核心模块', scopePaths: ['src'] })
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  await env.engine.submitRequirement({ projectId, text: '实现一个功能（自动审批不应越权）' })
  let rejected = false
  try { await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '计划', tasks: [planTask({ boxId })] }) } catch (error) { rejected = /未授权/.test(String(error?.message || error)) }
  step('自动审批 ON：未授权协作框仍不能提交方案，巡检不自动授权/不改分工', () => {
    assert.equal(rejected, true)
    assert.equal(project.boxes[0].stewardControllable, false)
    assert.equal(project.boxes[0].responsibilities, '实现核心模块')
    assert.deepEqual(project.boxes[0].scopePaths, ['src'])
    assert.equal(project.plans.length, 0)
  })
  project.lastPatrolAt = env.now() - 120000
  await env.engine.patrol()
  step('ON 巡检后：方案仍为 0、任务仍为 0、协作框未授权/分工未变', () => {
    assert.equal(project.plans.length, 0)
    assert.equal(project.tasks.length, 0)
    assert.equal(project.boxes[0].stewardControllable, false)
    assert.equal(project.events.some(e => e.type === 'box_authorization_changed'), false)
  })
  await env.engine.updateBox({ projectId, boxId, patch: { stewardControllable: true } })
  await env.engine.updateBox({ projectId, boxId, patch: { responsibilities: '实现核心模块与测试', scopePaths: ['src', 'test'] } })
  step('用户授权 + 更新分工：事件 actor=user', () => {
    assert.equal(project.boxes[0].stewardControllable, true)
    assert.equal(project.boxes[0].divisionUpdatedBy, 'user')
    assert.equal(project.events.find(e => e.type === 'box_authorization_changed').actor, 'user')
    assert.equal(project.events.find(e => e.type === 'box_division_updated').actor, 'user')
  })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '计划', tasks: [planTask({ boxId })] })
  project.lastPatrolAt = env.now() - 120000
  await env.engine.patrol()
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  step('方案提交后 ON 巡检/保存：方案仍 pending、需求 proposed、无任务创建', () => {
    assert.equal(project.plans[0].id, planId)
    assert.equal(project.plans[0].status, 'pending')
    assert.equal(project.requirements[0].status, 'proposed')
    assert.equal(project.tasks.length, 0)
    assert.equal(project.events.some(e => e.type === 'plan_confirmed'), false)
  })
  const off = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: false } } } })
  step('用户关闭开关：持久化 false、事件 actor=user', () => {
    assert.deepEqual(off.autoAcceptedTaskIds, [])
    assert.equal(project.config.acceptance.autoApprove, false)
    const toggles = project.events.filter(e => e.type === 'auto_accept_changed')
    assert.deepEqual(toggles.map(e => ({ actor: e.actor, payload: e.payload })), [{ actor: 'user', payload: { from: false, to: true } }, { actor: 'user', payload: { from: true, to: false } }])
  })
  await env.engine.confirmPlan({ projectId, planId })
  const task = project.tasks[0]
  step('用户确认方案：建任务、需求 confirmed、任务 running', () => {
    assert.equal(project.events.find(e => e.type === 'plan_confirmed').actor, 'user')
    assert.equal(project.plans[0].status, 'confirmed')
    assert.equal(project.requirements[0].status, 'confirmed')
    assert.equal(project.tasks.length, 1)
    assert.equal(task.status, 'running')
  })
  const report = await env.engine.report({ sessionId: 'session-box-manual', taskId: task.id, attempt: 1, outcome: 'done', summary: '完成' })
  step('OFF 下 done 回报：进入待验收、需求未完成、无自动标记', () => {
    assert.equal(report.autoAccepted, false)
    assert.equal(report.status, 'review')
    assert.equal(task.status, 'review')
    assert.equal(task.autoAccepted, false)
    assert.notEqual(project.requirements[0].status, 'done')
  })
  env.advance(1000)
  const accepted = await env.engine.acceptTask({ projectId, taskId: task.id })
  step('人工验收：done、actor=user、auto=false、需求 done', () => {
    assert.equal(accepted.accepted, true)
    assert.equal(accepted.auto, false)
    assert.equal(task.status, 'done')
    assert.equal(task.autoAccepted, false)
    assert.equal(project.requirements[0].status, 'done')
    const ev = [...task.events].reverse().find(e => e.type === 'task_accepted')
    assert.equal(ev.actor, 'user')
    assert.notEqual(ev.payload.auto, true)
  })
  results.push(current)
})

// ---------------------------------------------------------------- scenario 3
console.log('\n场景 3：多工程隔离 + 重开（state.json 重新加载）后的持久化')
await withEnv(async env => {
  const createdA = await createProjectWithBoxes(env, ['A1'])
  const projectA = createdA.projectId
  const boxA = createdA.boxes[0]
  const dirB = path.join(env.root, 'project-b')
  fs.mkdirSync(dirB, { recursive: true })
  const { projectId: projectB } = await env.engine.createProject({ name: '工程B', workspaceDir: dirB })
  env.sessions.set('session-box-b1', { cwd: dirB, preset: 'expert-2' })
  const { boxId: boxB } = await env.engine.bindBox({ projectId: projectB, sessionId: 'session-box-b1', name: 'B 协作框', responsibilities: '实现 B 功能', scopePaths: ['src'] })
  await env.engine.updateBox({ projectId: projectB, boxId: boxB, patch: { stewardControllable: true } })
  const stewardB = env.engine.getProject(projectB).stewardSessionId
  async function makeTask(projectId, stewardSessionId, boxId, title) {
    await env.engine.submitRequirement({ projectId, text: title })
    const project = env.engine.getProject(projectId)
    const requirement = project.requirements[project.requirements.length - 1]
    const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: requirement.id, summary: 's', tasks: [planTask({ title, boxId })] })
    await env.engine.confirmPlan({ projectId, planId })
    return project.tasks[project.tasks.length - 1]
  }
  const taskA = await makeTask(projectA, createdA.stewardSessionId, boxA.boxId, 'A 任务')
  const taskB = await makeTask(projectB, stewardB, boxB, 'B 任务')
  await env.engine.updateProject({ projectId: projectA, patch: { config: { acceptance: { autoApprove: true } } } })
  env.advance(1000)
  const reportA = await env.engine.report({ sessionId: boxA.sessionId, taskId: taskA.id, attempt: 1, outcome: 'done', summary: 'A 完成' })
  env.advance(1000)
  const reportB = await env.engine.report({ sessionId: 'session-box-b1', taskId: taskB.id, attempt: 1, outcome: 'done', summary: 'B 完成' })
  const acceptedAtA = taskA.autoAcceptedAt
  step('仅 A 开启：A 回报自动验收 done/autoAccepted=true；B 保持 review 未自动验收', () => {
    assert.equal(reportA.autoAccepted, true)
    assert.equal(taskA.status, 'done')
    assert.equal(taskA.autoAccepted, true)
    assert.ok(acceptedAtA)
    assert.equal(reportB.autoAccepted, false)
    assert.equal(taskB.status, 'review')
    assert.equal(taskB.autoAccepted, false)
    assert.equal(env.engine.getProject(projectB).config.acceptance.autoApprove, false)
  })
  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  const a2 = engine2.getProject(projectA)
  const b2 = engine2.getProject(projectB)
  const ta2 = a2.tasks.find(x => x.id === taskA.id)
  const tb2 = b2.tasks.find(x => x.id === taskB.id)
  step('重新加载 state.json：开关、自动标记/时间、待验收与需求状态全部持久化', () => {
    assert.equal(a2.config.acceptance.autoApprove, true)
    assert.equal(b2.config.acceptance.autoApprove, false)
    assert.equal(ta2.status, 'done')
    assert.equal(ta2.autoAccepted, true)
    assert.equal(ta2.autoAcceptedAt, acceptedAtA)
    assert.equal(tb2.status, 'review')
    assert.equal(tb2.autoAccepted, false)
    assert.notEqual(b2.requirements[0].status, 'done')
  })
  env.advance(1000)
  const acceptedB = await engine2.acceptTask({ projectId: projectB, taskId: taskB.id })
  step('重开后 B 人工验收仍正常：done、auto=false、actor=user；A 自动记录不受影响', () => {
    assert.equal(acceptedB.accepted, true)
    assert.equal(acceptedB.auto, false)
    assert.equal(tb2.status, 'done')
    assert.equal(tb2.autoAccepted, false)
    assert.equal(tb2.events.find(e => e.type === 'task_accepted').actor, 'user')
    assert.equal(b2.requirements[0].status, 'done')
    assert.equal(a2.tasks.find(x => x.id === taskA.id).autoAccepted, true)
  })
  const engine3 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine3.init()
  await engine3.updateProject({ projectId: projectB, patch: { config: { acceptance: { autoApprove: true } } } })
  step('再次重开：A 自动标记与 B 人工验收结果仍在；B 后开开关不改写 A 历史标记', () => {
    const a3 = engine3.getProject(projectA)
    const b3 = engine3.getProject(projectB)
    assert.equal(a3.tasks.find(x => x.id === taskA.id).autoAccepted, true)
    assert.equal(a3.tasks.find(x => x.id === taskA.id).autoAcceptedAt, acceptedAtA)
    assert.equal(b3.tasks.find(x => x.id === taskB.id).status, 'done')
    assert.equal(b3.tasks.find(x => x.id === taskB.id).autoAccepted, false)
    assert.equal(engine3.getProject(projectA).config.acceptance.autoApprove, true)
    assert.equal(engine3.getProject(projectB).config.acceptance.autoApprove, true)
    assert.equal(engine3.getProject(projectA).tasks.find(x => x.id === taskA.id).autoAccepted, true)
  })
  results.push(current)
})

console.log(`\n结果：${results.length}/3 个场景断言全部通过`)
console.log('说明：仅使用 os.tmpdir() 隔离临时 state，未读写 DSH_HOME、未触碰正式工程/任务。')
