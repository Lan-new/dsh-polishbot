#!/usr/bin/env node
/**
 * T-14 reproducible verification: auto-acceptance → dependency advance → dispatch.
 *
 * Runs the REAL engine (`host/engine.js` via tests/helpers.js) against isolated
 * temporary state directories and deterministic fake session/git ports. It never
 * reads or writes DSH_HOME/collab-workbench/state.json, never touches real
 * projects/tasks/sessions, and cleans its temp directories up afterwards.
 *
 * Usage: node scripts/verify-auto-chain.mjs
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createEnv, createProjectWithBoxes, planTask } from '../tests/helpers.js'

const cleanup = env => fs.rmSync(env.root, { recursive: true, force: true })
const boxDispatches = env => env.dispatches.filter(d => d.role === 'box')
const dispatchedTaskIds = env => boxDispatches(env).map(d => (String(d.prompt).match(/任务编号：(T-\d+)/) || [])[1]).filter(Boolean)
const accepted = task => task.events.filter(e => e.type === 'task_accepted')
const autoStarted = task => task.events.filter(e => e.type === 'acceptance_started' && e.actor === 'system' && e.payload?.auto === true)

async function setup(env, taskFactory, boxNames = ['A', 'B']) {
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, boxNames)
  await env.engine.submitRequirement({ projectId, text: 'T-14 独立验证：自动审批依赖推进' })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '独立验证方案', tasks: taskFactory(boxes) })
  await env.engine.confirmPlan({ projectId, planId })
  return { projectId, boxes, project: env.engine.getProject(projectId) }
}

async function scenarioChain(env) {
  const { projectId, boxes, project } = await setup(env, boxes => [
    planTask({ title: '第一环', boxId: boxes[0].boxId }),
    planTask({ title: '第二环', boxId: boxes[1].boxId, dependencies: [1] }),
    planTask({ title: '第三环', boxId: boxes[0].boxId, dependencies: [2] }),
  ])
  const [t1, t2, t3] = project.tasks
  assert.deepEqual(dispatchedTaskIds(env), [t1.id], '确认后只派发无依赖的 T-1')
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  env.advance(1000)
  const r1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '环一' })
  assert.equal(r1.autoAccepted, true)
  assert.equal(t1.status, 'done')
  assert.equal(t2.status, 'running', 'T-1 自动验收后 T-2 自动派发')
  assert.equal(t3.status, 'todo', 'T-3 的前置 T-2 未完成，不提前派发')
  env.advance(1000)
  const r2 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: '环二' })
  assert.equal(r2.autoAccepted, true)
  assert.equal(t2.status, 'done')
  assert.equal(t3.status, 'running', 'T-2 自动验收后 T-3 自动派发')
  env.advance(1000)
  const r3 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t3.id, attempt: 1, outcome: 'done', summary: '环三' })
  assert.equal(r3.autoAccepted, true)
  for (const task of [t1, t2, t3]) {
    assert.equal(task.status, 'done')
    assert.equal(task.autoAccepted, true)
    assert.ok(task.autoAcceptedAt)
    assert.equal(task.dispatchCount, 1)
    assert.equal(accepted(task).length, 1)
    assert.equal(autoStarted(task).length, 1)
    assert.equal(accepted(task)[0].actor, 'system')
    assert.equal(accepted(task)[0].payload.auto, true)
  }
  assert.deepEqual(dispatchedTaskIds(env), ['T-1', 'T-2', 'T-3'])
  assert.equal(project.requirements.find(r => r.id === 'R-1').status, 'done')
  assert.equal(env.gitState.prCount, 1)
  return '派发顺序 T-1 → T-2 → T-3；3 个任务均自动验收（autoAccepted=true、有 autoAcceptedAt）；无人工验收/派发；需求 R-1 完成，perRequirement PR 1 个'
}

async function scenarioMulti(env) {
  const { projectId, boxes, project } = await setup(env, boxes => [
    planTask({ title: '独立甲', boxId: boxes[0].boxId }),
    planTask({ title: '独立乙', boxId: boxes[1].boxId }),
    planTask({ title: '双依赖丙', boxId: boxes[1].boxId, dependencies: [1, 2] }),
    planTask({ title: '依赖甲丁', boxId: boxes[0].boxId, dependencies: [1] }),
    planTask({ title: '依赖乙戊', boxId: boxes[0].boxId, dependencies: [2] }),
  ])
  const [t1, t2, t3, t4, t5] = project.tasks
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  env.advance(1000)
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '甲' })
  assert.equal(t4.status, 'running')
  assert.equal(t3.status, 'todo', 'T-3 双依赖（T-1+T-2）未全部完成，不派发')
  assert.equal(t5.status, 'todo', 'T-5 依赖 T-2 未完成，不派发')
  assert.equal(t3.dispatchCount, 0)
  assert.equal(t5.dispatchCount, 0)
  env.advance(1000)
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: '乙' })
  assert.equal(t3.status, 'running')
  assert.equal(t5.status, 'ready', 'T-5 依赖已满足，但协作框 A 正执行 T-4，保持就绪等待')
  assert.equal(t5.dispatchCount, 0)
  assert.equal(t4.dispatchCount, 1)
  env.advance(1000)
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t4.id, attempt: 1, outcome: 'done', summary: '丁' })
  assert.equal(t5.status, 'running')
  assert.equal(t5.dispatchCount, 1)
  // Duplicate/late report must not dispatch or accept again.
  const dup = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t4.id, attempt: 1, outcome: 'done', summary: '重复' })
  assert.equal(dup.duplicate, true)
  assert.equal(boxDispatches(env).length, 5, '重复回报不触发重复派发')
  env.advance(1000)
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t3.id, attempt: 1, outcome: 'done', summary: '丙' })
  env.advance(1000)
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t5.id, attempt: 1, outcome: 'done', summary: '戊' })
  for (const task of [t1, t2, t3, t4, t5]) {
    assert.equal(task.status, 'done')
    assert.equal(task.autoAccepted, true)
    assert.equal(task.dispatchCount, 1, `${task.id} 只派发一次`)
    assert.equal(accepted(task).length, 1, `${task.id} 只验收一次`)
  }
  assert.deepEqual(dispatchedTaskIds(env), ['T-1', 'T-2', 'T-4', 'T-3', 'T-5'])
  project.lastPatrolAt = env.now() - 120000
  env.advance(1000)
  await env.engine.patrol()
  assert.equal(boxDispatches(env).length, 5, '重复回报 + 巡检后无重复派发')
  return '派发顺序 T-1 → T-2 → T-4 → T-3 → T-5；T-3 在 T-2 验收前保持 todo；T-5 等待协作框 A 空闲后才派发；5 个任务各派发/验收一次；重复回报 + 巡检无重复派发'
}

async function scenarioOff(env) {
  const { projectId, boxes, project } = await setup(env, boxes => [
    planTask({ title: '链首', boxId: boxes[0].boxId }),
    planTask({ title: '链中', boxId: boxes[1].boxId, dependencies: [1] }),
    planTask({ title: '链尾', boxId: boxes[0].boxId, dependencies: [2] }),
  ])
  const [t1, t2, t3] = project.tasks
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  env.advance(1000)
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '首' })
  assert.equal(t1.autoAccepted, true)
  assert.equal(t2.status, 'running', '关闭前已自动派发 T-2')
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: false } } } })
  await env.engine.patrol()
  assert.equal(t2.status, 'running', '关闭开关不影响已派发的 T-2')
  env.advance(1000)
  const r2 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: '中' })
  assert.equal(r2.autoAccepted, false)
  assert.equal(t2.status, 'review', '关闭后新完成留待验收')
  assert.equal(t2.autoAccepted, false)
  assert.equal(t3.status, 'todo')
  assert.equal(t3.dispatchCount, 0)
  project.lastPatrolAt = env.now() - 120000
  env.advance(1000)
  await env.engine.patrol()
  assert.equal(t2.status, 'review', '关闭状态巡检不会自动验收')
  const manual2 = await env.engine.acceptTask({ projectId, taskId: t2.id, comment: '人工验收' })
  assert.equal(manual2.accepted, true)
  assert.equal(manual2.auto, false)
  assert.equal(t2.status, 'done')
  assert.equal(t3.status, 'running', '人工验收后下游仍自动就绪并派发')
  assert.equal(t3.dispatchCount, 1)
  env.advance(1000)
  const r3 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t3.id, attempt: 1, outcome: 'done', summary: '尾' })
  assert.equal(r3.autoAccepted, false)
  assert.equal(t3.status, 'review')
  const manual3 = await env.engine.acceptTask({ projectId, taskId: t3.id })
  assert.equal(manual3.accepted, true)
  assert.equal(t3.status, 'done')
  assert.equal(t3.autoAccepted, false)
  for (const task of [t1, t2, t3]) assert.equal(task.dispatchCount, 1)
  assert.equal(accepted(t2)[0].actor, 'user')
  assert.equal(accepted(t3)[0].actor, 'user')
  return '关闭前已派发的 T-2 正常跑完；关闭后 T-2/T-3 报告均留待验收（autoAccepted=false），巡检不自动验收；人工验收 T-2 后 T-3 仍自动就绪并被派发；三任务各派发一次'
}

const scenarios = [
  ['场景 1 链式推进（T-1→T-2→T-3，全程自动验收+派发）', scenarioChain],
  ['场景 2 多依赖/多就绪/去重（T-3 依赖 T-1+T-2；T-5 等协作框空闲）', scenarioMulti],
  ['场景 3 关闭开关（已派发不受影响；新完成留待验收；人工验收后继续推进）', scenarioOff],
]

console.log('=== T-14 自动审批依赖推进 · 独立连续执行验证 ===')
console.log('（真实 Workbench 引擎 + 隔离临时 state + 确定性假会话/Git 端口；不读写 DSH_HOME/collab-workbench/state.json，不触碰正式工程/任务/会话）')
let failed = 0
for (const [name, fn] of scenarios) {
  const env = createEnv()
  try {
    const detail = await fn(env)
    console.log(`PASS  ${name}`)
    console.log(`      ${detail}`)
  } catch (error) {
    failed += 1
    console.error(`FAIL  ${name}`)
    console.error(`      ${error && error.stack ? error.stack.split('\n').slice(0, 3).join(' | ') : error}`)
  } finally {
    cleanup(env)
  }
}
console.log(`结果：${scenarios.length - failed}/${scenarios.length} 通过（临时目录已清理）`)
process.exit(failed ? 1 : 0)
