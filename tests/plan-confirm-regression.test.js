import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask, lastDispatch } from './helpers.js'

const cleanup = env => () => fs.rmSync(env.root, { recursive: true, force: true })

test('T-19 方案确认流程回归：修改/放弃/多方案隔离 + 确认后建任务与派发保持原行为', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A', 'B'])
  await env.engine.submitRequirement({ projectId, text: '需求一：计算器功能' })
  const first = await env.engine.proposePlan({
    sessionId: stewardSessionId,
    requirementId: 'R-1',
    summary: '方案一原摘要',
    tasks: [
      planTask({ title: '任务一', description: '实现核心逻辑', boxId: boxes[0].boxId, priority: 'P0', milestone: 'v0.1', deadline: '2026-12-30', tags: ['核心'] }),
      planTask({ title: '任务二', description: '补充文档', boxId: boxes[1].boxId, priority: 'P1', dependencies: [1] }),
      planTask({ title: '任务三', description: '回归验证', boxId: boxes[0].boxId, priority: 'P2', dependencies: [2] }),
    ],
  })
  await env.engine.submitRequirement({ projectId, text: '需求二：文档整理' })
  const second = await env.engine.proposePlan({
    sessionId: stewardSessionId,
    requirementId: 'R-2',
    summary: '方案二摘要',
    tasks: [planTask({ title: '另一需求任务', boxId: boxes[1].boxId })],
  })
  const project = env.engine.getProject(projectId)
  assert.equal(project.plans.filter(p => p.status === 'pending').length, 2, '两个待确认方案并存')
  assert.equal(project.tasks.length, 0)
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 0, '确认前不建任务/不派发')
  assert.deepEqual(project.requirements.map(r => r.status), ['proposed', 'proposed'])

  // 修改方案一：只有目标方案变化；方案二保持原样（多方案切换互不影响）。
  const plan1 = project.plans.find(p => p.id === first.planId)
  const rawTasks = plan1.tasks.map(task => ({
    key: task.key,
    title: task.title,
    description: task.description,
    acceptanceCriteria: [...task.acceptanceCriteria],
    boxId: task.boxId,
    priority: task.priority,
    tags: [...(task.tags || [])],
    deadline: task.deadline,
    milestone: task.milestone,
    dependsOn: [...(task.dependsOn || [])],
  }))
  rawTasks[0].title = '任务一（已修改）'
  rawTasks[0].acceptanceCriteria.push('新增验收标准')
  const edited = await env.engine.updatePlan({ projectId, planId: first.planId, summary: '方案一已修改摘要', tasks: rawTasks })
  assert.equal(edited.planId, first.planId)
  assert.equal(edited.taskCount, 3)
  assert.equal(plan1.summary, '方案一已修改摘要')
  assert.equal(plan1.tasks[0].title, '任务一（已修改）')
  assert.ok(plan1.tasks[0].acceptanceCriteria.includes('新增验收标准'))
  const plan2 = project.plans.find(p => p.id === second.planId)
  assert.equal(plan2.status, 'pending')
  assert.equal(plan2.summary, '方案二摘要')
  assert.equal(plan2.tasks[0].title, '另一需求任务')
  assert.equal(project.requirements.find(r => r.id === 'R-2').status, 'proposed')
  assert.equal(project.tasks.length, 0)
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 0)

  // 放弃方案二：丢弃该方案、不建任务；方案一仍可继续；已放弃方案不能修改/放弃/确认。
  await env.engine.discardPlan({ projectId, planId: second.planId })
  assert.equal(plan2.status, 'discarded')
  assert.equal(project.plans.filter(p => p.status === 'pending').length, 1)
  assert.equal(project.requirements.find(r => r.id === 'R-2').status, 'proposed')
  assert.equal(project.tasks.length, 0)
  await assert.rejects(() => env.engine.updatePlan({ projectId, planId: second.planId, summary: 'x' }), /不在待确认状态/)
  await assert.rejects(() => env.engine.discardPlan({ projectId, planId: second.planId }), /不在待确认状态/)
  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId: second.planId }), /不在待确认状态/)

  // 确认方案一：建任务、依赖/里程碑/字段映射、用户确认事件、既有派发（T-1 running，后继 todo）。
  env.advance(1000)
  const confirmed = await env.engine.confirmPlan({ projectId, planId: first.planId })
  assert.deepEqual(confirmed.taskIds, ['T-1', 'T-2', 'T-3'])
  assert.equal(plan1.status, 'confirmed')
  assert.equal(plan2.status, 'discarded')
  assert.equal(project.requirements.find(r => r.id === 'R-1').status, 'confirmed')
  assert.equal(project.requirements.find(r => r.id === 'R-2').status, 'proposed')
  assert.equal(project.tasks.length, 3)
  assert.equal(project.plans.filter(p => p.status === 'pending').length, 0)
  const [t1, t2, t3] = project.tasks
  assert.equal(t1.title, '任务一（已修改）')
  assert.equal(t1.description, '实现核心逻辑')
  assert.equal(t1.priority, 'P0')
  assert.deepEqual(t1.tags, ['核心'])
  assert.ok(t1.acceptanceCriteria.includes('新增验收标准'))
  assert.equal(t1.boxId, boxes[0].boxId)
  assert.equal(String(t1.deadline).slice(0, 10), '2026-12-30')
  assert.equal(t1.milestoneName, 'v0.1')
  assert.ok(project.milestones.some(m => m.name === 'v0.1'), '里程碑按需创建')
  assert.deepEqual(t2.dependencies, ['T-1'])
  assert.deepEqual(t3.dependencies, ['T-2'])
  assert.deepEqual([t1.status, t2.status, t3.status], ['running', 'todo', 'todo'])
  const boxDispatches = env.dispatches.filter(d => d.role === 'box')
  assert.equal(boxDispatches.length, 1, '确认后仅按既有规则派发可开工任务')
  const dispatched = lastDispatch(env, 'box')
  assert.equal(dispatched.sessionId, boxes[0].sessionId)
  assert.match(dispatched.prompt, /任务编号：T-1/)
  assert.match(dispatched.prompt, /attempt=1/)
  assert.match(dispatched.prompt, /任务一（已修改）/)
  assert.equal(t2.currentAttempt, 0)
  assert.equal(t3.currentAttempt, 0)
  const createdEvents = project.events.filter(e => e.type === 'plan_confirmed')
  assert.equal(createdEvents.length, 1)
  assert.equal(createdEvents[0].actor, 'user')

  // 已确认方案不能重复确认/修改，需求一保持 confirmed，任务不受影响。
  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId: first.planId }), /不在待确认状态/)
  await assert.rejects(() => env.engine.updatePlan({ projectId, planId: first.planId, summary: '重复修改' }), /不在待确认状态/)
  assert.equal(project.requirements.find(r => r.id === 'R-1').status, 'confirmed')
  assert.equal(project.tasks.length, 3)

  // 需求二重新提交方案后确认：多方案切换继续正常，只追加需求二的任务，不影响已确认的需求一。
  const rebuilt = await env.engine.proposePlan({
    sessionId: stewardSessionId,
    requirementId: 'R-2',
    summary: '方案二重建',
    tasks: [planTask({ title: '另一需求任务（重建）', boxId: boxes[1].boxId })],
  })
  assert.notEqual(rebuilt.planId, second.planId)
  assert.equal(project.plans.find(p => p.id === rebuilt.planId).status, 'pending')
  assert.equal(project.plans.filter(p => p.status === 'pending').length, 1)
  await env.engine.confirmPlan({ projectId, planId: rebuilt.planId })
  assert.equal(project.tasks.length, 4)
  assert.equal(project.tasks[3].title, '另一需求任务（重建）')
  assert.notEqual(project.tasks[3].id, t1.id)
  assert.equal(project.requirements.find(r => r.id === 'R-2').status, 'confirmed')
  assert.equal(project.requirements.find(r => r.id === 'R-1').status, 'confirmed')
  assert.equal(project.plans.find(p => p.id === first.planId).status, 'confirmed')
})

test('T-19 既有区域冒烟：需求提交、协作框授权/分工/暂停、任务列表与快照字段仍正常', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A', 'B'])
  const project = env.engine.getProject(projectId)

  // 需求提交：两条需求独立记录，事件 actor=user；方案只管对应需求。
  await env.engine.submitRequirement({ projectId, text: '需求一' })
  await env.engine.submitRequirement({ projectId, text: '需求二' })
  assert.deepEqual(project.requirements.map(r => ({ id: r.id, title: r.title, status: r.status })), [
    { id: 'R-1', title: '需求一', status: 'open' },
    { id: 'R-2', title: '需求二', status: 'open' },
  ])
  assert.equal(project.events.filter(e => e.type === 'requirement_received' && e.actor === 'user').length, 2)
  const proposed = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: 's', tasks: [planTask({ title: '已确认任务', boxId: boxes[0].boxId })] })
  assert.equal(project.requirements[0].status, 'proposed')
  assert.equal(project.requirements[1].status, 'open')

  // 协作框配置：职责/范围修改、暂停/恢复、授权切换均保持用户操作与原事件。
  const boxA = project.boxes[0]
  await env.engine.updateBox({ projectId, boxId: boxA.id, patch: { responsibilities: '实现与测试（更新）', scopePaths: ['src', 'test'] } })
  assert.equal(boxA.responsibilities, '实现与测试（更新）')
  assert.deepEqual(boxA.scopePaths, ['src', 'test'])
  assert.equal(boxA.divisionUpdatedBy, 'user')
  assert.equal(project.events.find(e => e.type === 'box_division_updated').actor, 'user')
  await env.engine.updateBox({ projectId, boxId: boxA.id, patch: { paused: true } })
  assert.equal(boxA.paused, true)
  assert.equal(project.events.find(e => e.type === 'box_paused_changed').payload.paused, true)
  await env.engine.updateBox({ projectId, boxId: boxA.id, patch: { paused: false } })
  assert.equal(boxA.paused, false)
  const authEventsBefore = project.events.filter(e => e.type === 'box_authorization_changed' && e.actor === 'user').length
  await env.engine.updateBox({ projectId, boxId: boxA.id, patch: { stewardControllable: false } })
  assert.equal(boxA.stewardControllable, false)
  await env.engine.updateBox({ projectId, boxId: boxA.id, patch: { stewardControllable: true } })
  assert.equal(boxA.stewardControllable, true)
  assert.equal(project.events.filter(e => e.type === 'box_authorization_changed' && e.actor === 'user').length, authEventsBefore + 2)

  // 确认方案 + 手工任务：既有任务列表/派发/详情保持正常。
  await env.engine.confirmPlan({ projectId, planId: proposed.planId })
  const planTaskRow = project.tasks[0]
  assert.equal(planTaskRow.title, '已确认任务')
  assert.equal(planTaskRow.status, 'running')
  const added = await env.engine.addManualTask({
    projectId, title: '手工任务', description: '从任务表单添加', acceptanceCriteria: ['可验证'],
    boxId: boxes[1].boxId, priority: 'P2', tags: ['manual'], dependencies: [], deadline: null, milestoneId: null,
  })
  const manualTask = project.tasks.find(task => task.id === added.taskId)
  assert.equal(manualTask.title, '手工任务')
  assert.equal(manualTask.status, 'running')
  assert.equal(manualTask.boxId, boxes[1].boxId)

  // 快照（任务板/需求/协作框/任务详情的数据源）字段与状态保持正常。
  const snap = await env.engine.snapshot({ projectId })
  assert.equal(snap.project.name, '方案 AI 审核系统')
  assert.deepEqual(snap.project.requirements.map(r => ({ id: r.id, status: r.status })), [
    { id: 'R-1', status: 'confirmed' },
    { id: 'R-2', status: 'open' },
  ])
  const snapBoxA = snap.project.boxes.find(b => b.id === boxA.id)
  assert.equal(snapBoxA.name, 'A')
  assert.equal(snapBoxA.responsibilities, '实现与测试（更新）')
  assert.deepEqual(snapBoxA.scopePaths, ['src', 'test'])
  assert.equal(snapBoxA.stewardControllable, true)
  assert.equal(snapBoxA.paused, false)
  assert.equal(snapBoxA.status, 'running')
  assert.deepEqual(snap.project.tasks.map(task => task.id), [planTaskRow.id, manualTask.id])
  assert.deepEqual(snap.project.tasks.map(task => task.status), ['running', 'running'])
  const detail = await env.engine.taskDetail({ projectId, taskId: manualTask.id })
  assert.equal(detail.task.title, '手工任务')
  assert.deepEqual(detail.task.acceptanceCriteria, ['可验证'])
  assert.equal(detail.requirement, null)
  const planDetail = await env.engine.taskDetail({ projectId, taskId: planTaskRow.id })
  assert.equal(planDetail.requirement.id, 'R-1')
  assert.equal(planDetail.box.name, 'A')

  // 取消手工任务后，已确认方案任务与需求状态不受影响。
  await env.engine.cancelTask({ projectId, taskId: manualTask.id, reason: '冒烟清理' })
  assert.equal(manualTask.status, 'cancelled')
  assert.equal(planTaskRow.status, 'running')
  assert.equal(project.requirements[0].status, 'confirmed')

  // 样式/组件静态冒烟：既有区域关键类/组件仍在（T-17/T-18 仅追加方案呈现类）。
  const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')
  for (const selector of ['.cw-root', '.cw-box-card', '.cw-approval-banner', '.cw-card', '.cw-input', '.cw-btn', '.cw-tag', '.cw-dialog', '.cw-plan']) {
    assert.ok(styles.includes(selector), `styles.js 缺少既有选择器 ${selector}`)
  }
  const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
  for (const marker of ['function BoxesView', 'function TaskCard', 'function PlanEditor', 'pendingBySession', '提交需求']) {
    assert.ok(main.includes(marker), `main.jsx 缺少既有标记 ${marker}`)
  }
})
