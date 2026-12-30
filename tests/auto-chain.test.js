import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask, lastDispatch } from './helpers.js'

const cleanup = env => () => fs.rmSync(env.root, { recursive: true, force: true })
const acceptedEvents = task => task.events.filter(e => e.type === 'task_accepted')
const autoStartedEvents = task => task.events.filter(e => e.type === 'acceptance_started' && e.actor === 'system' && e.payload?.auto === true)

async function setupProject(env, { boxNames = ['A', 'B'], tasks, config = {} } = {}) {
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, boxNames, config)
  await env.engine.submitRequirement({ projectId, text: '自动审批依赖推进测试' })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '计划', tasks: tasks(boxes) })
  await env.engine.confirmPlan({ projectId, planId })
  return { projectId, boxes, project: env.engine.getProject(projectId) }
}

const boxDispatches = env => env.dispatches.filter(d => d.role === 'box')
const dispatchedTaskIds = env => boxDispatches(env).map(d => (String(d.prompt).match(/任务编号：(T-\d+)/) || [])[1]).filter(Boolean)

test('T-14 链式推进：T-1 自动验收→T-2 自动派发→T-2 自动验收→T-3 自动派发→完成，全程无人工验收/派发', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    tasks: boxes => [
      planTask({ title: '第一环', boxId: boxes[0].boxId }),
      planTask({ title: '第二环', boxId: boxes[1].boxId, dependencies: [1] }),
      planTask({ title: '第三环', boxId: boxes[0].boxId, dependencies: [2] }),
    ],
  })
  const [t1, t2, t3] = project.tasks
  assert.equal(t1.status, 'running')
  assert.equal(t2.status, 'todo')
  assert.equal(t3.status, 'todo')
  assert.deepEqual(dispatchedTaskIds(env), [t1.id], '确认后只派发无依赖的 T-1')

  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  env.advance(1000)

  // T-1 done → auto-accepted → T-2 dispatched (no manual accept / dispatch)
  const r1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '环一完成' })
  assert.equal(r1.autoAccepted, true)
  assert.equal(t1.status, 'done')
  assert.equal(t1.autoAccepted, true)
  assert.ok(t1.autoAcceptedAt)
  assert.equal(t2.status, 'running', 'T-2 依赖已满足，自动就绪并派发')
  assert.equal(t2.autoAccepted, false)
  assert.equal(t3.status, 'todo', 'T-3 依赖 T-2 未完成，不提前派发')
  assert.deepEqual(dispatchedTaskIds(env), [t1.id, t2.id])
  assert.match(lastDispatch(env).prompt, /任务编号：T-2/)

  env.advance(1000)
  // T-2 done → auto-accepted → T-3 dispatched
  const r2 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: '环二完成' })
  assert.equal(r2.autoAccepted, true)
  assert.equal(t2.status, 'done')
  assert.equal(t2.autoAccepted, true)
  assert.equal(t3.status, 'running', 'T-3 依赖已满足，自动就绪并派发')
  assert.equal(t3.autoAccepted, false)
  assert.deepEqual(dispatchedTaskIds(env), [t1.id, t2.id, t3.id])

  env.advance(1000)
  // T-3 done → auto-accepted; requirement closes through the existing acceptance flow
  const r3 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t3.id, attempt: 1, outcome: 'done', summary: '环三完成' })
  assert.equal(r3.autoAccepted, true)
  assert.equal(t3.status, 'done')
  assert.equal(t3.autoAccepted, true)
  for (const task of [t1, t2, t3]) {
    assert.equal(task.status, 'done')
    assert.equal(task.autoAccepted, true)
    assert.ok(task.autoAcceptedAt)
    assert.equal(task.dispatchCount, 1, `${task.id} 只派发一次`)
    assert.equal(autoStartedEvents(task).length, 1, `${task.id} 自动验收开始一次`)
    assert.equal(acceptedEvents(task).length, 1, `${task.id} 验收事件一次`)
    assert.equal(acceptedEvents(task)[0].actor, 'system')
    assert.equal(acceptedEvents(task)[0].payload.auto, true)
  }
  assert.deepEqual(boxDispatches(env).map(d => d.at), [...boxDispatches(env).map(d => d.at)].sort((a, b) => a - b))
  assert.equal(new Set(dispatchedTaskIds(env)).size, 3, '三个任务各自只派发一次')
  assert.equal(project.requirements.find(r => r.id === 'R-1').status, 'done')
  assert.equal(env.gitState.prCount, 1)

  // A duplicate/late report cannot re-accept or re-dispatch anything.
  const before = boxDispatches(env).length
  const dup = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '重复' })
  assert.equal(dup.duplicate, true)
  await env.engine.patrol()
  assert.equal(boxDispatches(env).length, before, '重复回报/巡检不会重复派发')
  assert.equal(t1.autoAcceptedAt, t1.autoAcceptedAt)
  assert.equal(acceptedEvents(t1).length, 1)
})

test('T-14 多依赖/多就绪：只派发依赖全部完成的任务；不重复派发/验收', async t => {
  const env = createEnv(); t.after(cleanup(env))
  // T-1(A)、T-2(B) 独立；T-3(B) 依赖 T-1+T-2；T-4(A) 依赖 T-1；T-5(A) 依赖 T-2。
  const { projectId, boxes, project } = await setupProject(env, {
    tasks: boxes => [
      planTask({ title: '独立甲', boxId: boxes[0].boxId }),
      planTask({ title: '独立乙', boxId: boxes[1].boxId }),
      planTask({ title: '双依赖丙', boxId: boxes[1].boxId, dependencies: [1, 2] }),
      planTask({ title: '依赖甲丁', boxId: boxes[0].boxId, dependencies: [1] }),
      planTask({ title: '依赖乙戊', boxId: boxes[0].boxId, dependencies: [2] }),
    ],
  })
  const [t1, t2, t3, t4, t5] = project.tasks
  assert.equal(t1.status, 'running')
  assert.equal(t2.status, 'running')
  for (const task of [t3, t4, t5]) assert.equal(task.status, 'todo')

  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  env.advance(1000)

  // T-1 done → auto-accepted; T-4 (deps [1]) ready+dispatched on box A; T-3/T-5 still waiting on T-2.
  const r1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '甲完成' })
  assert.equal(r1.autoAccepted, true)
  assert.equal(t4.status, 'running')
  assert.equal(t4.dispatchCount, 1)
  assert.equal(t3.status, 'todo', '双依赖未全部完成，不派发')
  assert.equal(t5.status, 'todo', '依赖 T-2 未完成，不派发')
  assert.equal(t2.status, 'running')
  assert.equal(t3.dispatchCount, 0)
  assert.equal(t5.dispatchCount, 0)

  env.advance(1000)
  // T-2 done → auto-accepted; T-3 (box B free) dispatched; T-5 ready but box A busy with T-4 → stays ready, not dispatched.
  const r2 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: '乙完成' })
  assert.equal(r2.autoAccepted, true)
  assert.equal(t3.status, 'running')
  assert.equal(t3.dispatchCount, 1)
  assert.equal(t5.status, 'ready', 'T-5 依赖已满足但协作框 A 正在执行 T-4，保持就绪等待')
  assert.equal(t5.dispatchCount, 0)
  assert.equal(t4.status, 'running')
  assert.equal(t4.dispatchCount, 1, '已派发的 T-4 不重复派发')

  env.advance(1000)
  // T-4 done → auto-accepted; T-5 now dispatched on the freed box A.
  const r4 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t4.id, attempt: 1, outcome: 'done', summary: '丁完成' })
  assert.equal(r4.autoAccepted, true)
  assert.equal(t5.status, 'running')
  assert.equal(t5.dispatchCount, 1)

  env.advance(1000)
  // Duplicate/late reports: no extra dispatch, no extra acceptance.
  const beforeDispatchCount = boxDispatches(env).length
  const dup4 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t4.id, attempt: 1, outcome: 'done', summary: '重复' })
  assert.equal(dup4.duplicate, true)
  const stale1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'failed', summary: '迟到失败' })
  assert.equal(stale1.duplicate, true)
  assert.equal(boxDispatches(env).length, beforeDispatchCount, '重复/迟到回报不触发重复派发')
  assert.equal(t3.status, 'running')
  assert.equal(t5.status, 'running')

  env.advance(1000)
  const r3 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t3.id, attempt: 1, outcome: 'done', summary: '丙完成' })
  assert.equal(r3.autoAccepted, true)
  env.advance(1000)
  const r5 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t5.id, attempt: 1, outcome: 'done', summary: '戊完成' })
  assert.equal(r5.autoAccepted, true)

  for (const task of [t1, t2, t3, t4, t5]) {
    assert.equal(task.status, 'done')
    assert.equal(task.autoAccepted, true)
    assert.ok(task.autoAcceptedAt)
    assert.equal(task.dispatchCount, 1, `${task.id} 恰好派发一次`)
    assert.equal(acceptedEvents(task).length, 1, `${task.id} 恰好验收一次`)
    assert.equal(autoStartedEvents(task).length, 1)
    assert.equal(acceptedEvents(task)[0].payload.auto, true)
  }
  assert.deepEqual(dispatchedTaskIds(env), [t1.id, t2.id, t4.id, t3.id, t5.id], '派发顺序遵守依赖与协作框串行约束')
  assert.equal(project.requirements.find(r => r.id === 'R-1').status, 'done')
  assert.equal(env.gitState.prCount, 1)

  // Patrol after completion stays idempotent.
  project.lastPatrolAt = env.now() - 120000
  env.advance(1000)
  await env.engine.patrol()
  assert.equal(boxDispatches(env).length, 5)
  for (const task of [t1, t2, t3, t4, t5]) assert.equal(acceptedEvents(task).length, 1)
})

test('T-14 关闭开关：已派发的任务继续执行；新完成留待验收；人工验收后下游仍自动就绪并派发', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, project } = await setupProject(env, {
    tasks: boxes => [
      planTask({ title: '链首', boxId: boxes[0].boxId }),
      planTask({ title: '链中', boxId: boxes[1].boxId, dependencies: [1] }),
      planTask({ title: '链尾', boxId: boxes[0].boxId, dependencies: [2] }),
    ],
  })
  const [t1, t2, t3] = project.tasks
  await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: true } } } })
  env.advance(1000)

  // T-1 auto-accepted → T-2 dispatched before the switch is turned off.
  const r1 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '首完成' })
  assert.equal(r1.autoAccepted, true)
  assert.equal(t2.status, 'running', '关闭前已自动派发 T-2')
  assert.equal(t2.dispatchCount, 1)
  assert.equal(t3.status, 'todo')

  // Turn the switch OFF while T-2 is running.
  const off = await env.engine.updateProject({ projectId, patch: { config: { acceptance: { autoApprove: false } } } })
  assert.deepEqual(off.autoAcceptedTaskIds, [])
  await env.engine.patrol()
  assert.equal(t2.status, 'running', '关闭开关不影响已派发任务的执行')
  assert.equal(t3.status, 'todo')

  env.advance(1000)
  // T-2 finishes after OFF: must stay in review, no auto-accept, T-3 not dispatched.
  const r2 = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', summary: '中完成' })
  assert.equal(r2.autoAccepted, false)
  assert.equal(r2.status, 'review')
  assert.equal(t2.status, 'review')
  assert.equal(t2.autoAccepted, false)
  assert.equal(t2.autoAcceptedAt, null)
  assert.equal(acceptedEvents(t2).length, 0)
  assert.equal(t3.status, 'todo', '前序未验收，下游不就绪不派发')
  assert.equal(t3.dispatchCount, 0)
  project.lastPatrolAt = env.now() - 120000
  env.advance(1000)
  await env.engine.patrol()
  assert.equal(t2.status, 'review', '关闭状态巡检不会自动验收')
  assert.equal(t3.status, 'todo')

  // Manual acceptance by the user: T-2 done → T-3 still gets unlocked and dispatched normally.
  const manual2 = await env.engine.acceptTask({ projectId, taskId: t2.id, comment: '人工验收' })
  assert.equal(manual2.accepted, true)
  assert.equal(manual2.auto, false)
  assert.equal(t2.status, 'done')
  assert.equal(t2.autoAccepted, false)
  assert.equal(acceptedEvents(t2)[0].actor, 'user')
  assert.equal(t3.status, 'running', '人工验收后依赖推进/派发仍正常工作')
  assert.equal(t3.dispatchCount, 1)

  env.advance(1000)
  // T-3 finishes after OFF as well: stays in review until a manual acceptance.
  const r3 = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: t3.id, attempt: 1, outcome: 'done', summary: '尾完成' })
  assert.equal(r3.autoAccepted, false)
  assert.equal(t3.status, 'review')
  const manual3 = await env.engine.acceptTask({ projectId, taskId: t3.id })
  assert.equal(manual3.accepted, true)
  assert.equal(t3.status, 'done')
  assert.equal(t3.autoAccepted, false)
  assert.equal(t3.autoAcceptedAt, null)
  assert.equal(acceptedEvents(t3)[0].actor, 'user')
  for (const task of [t1, t2, t3]) assert.equal(task.dispatchCount, 1, `${task.id} 只派发一次`)
  assert.equal(t3.dispatchCount, 1)
  assert.equal(project.requirements.find(r => r.id === 'R-1').status, 'done')
})
