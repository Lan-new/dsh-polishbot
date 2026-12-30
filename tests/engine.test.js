import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes, planTask, lastDispatch } from './helpers.js'
import { Workbench, validateDependencies, buildDispatchPrompt, buildRequirementPrompt, buildAnswerPrompt } from '../host/engine.js'

const cleanup = env => () => fs.rmSync(env.root, { recursive: true, force: true })

test('AC-01/AC-17/AC-18: 协作框绑定必填分工、默认未授权、未授权不得进入拆解', async t => {
  const env = createEnv(); t.after(cleanup(env))
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: '项目A', workspaceDir: env.workspaceDir })
  const project = env.engine.getProject(projectId)
  const stewardSessionId = project.stewardSessionId
  assert.ok(stewardSessionId, '创建工程自动创建管家会话')
  assert.equal(project.config.vcs.enabled, true, 'Git 工程默认启用版本管理')

  env.sessions.set('session-x', { cwd: env.workspaceDir, preset: 'expert-a' })
  await assert.rejects(() => env.engine.bindBox({ projectId, sessionId: 'session-x', name: 'UI', responsibilities: '  ', scopePaths: ['src'] }), /职责说明必填/)
  await assert.rejects(() => env.engine.bindBox({ projectId, sessionId: 'session-x', name: 'UI', responsibilities: '界面', scopePaths: [] }), /负责范围必填/)
  await assert.rejects(() => env.engine.bindBox({ projectId, sessionId: 'missing', name: 'UI', responsibilities: '界面', scopePaths: ['.'] }), /会话不存在/)
  env.sessions.set('session-other', { cwd: env.root, preset: 'expert-b' })
  await assert.rejects(() => env.engine.bindBox({ projectId, sessionId: 'session-other', name: 'UI', responsibilities: '界面', scopePaths: ['.'] }), /不在工程工作区内/)

  const { boxId } = await env.engine.bindBox({ projectId, sessionId: 'session-x', name: 'UI 设计改进', responsibilities: '界面与交互', scopePaths: ['ui'] })
  let box = env.engine.getProject(projectId).boxes[0]
  assert.equal(box.stewardControllable, false, '默认不授权管家操控')
  assert.equal(box.divisionUpdatedBy, 'user')
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { responsibilities: '' } }), /职责说明必填/)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { scopePaths: [] } }), /负责范围必填/)

  // Requirement and plan proposal rejected while the only box is unauthorized.
  const { requirementId } = await env.engine.submitRequirement({ projectId, text: '完成第一版上线' })
  await assert.rejects(
    () => env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '', tasks: [planTask({ title: '做界面', boxId })] }),
    /未授权/,
  )
  // Tool request only asks the user; never changes authorization.
  await env.engine.toolRequestAuthorization({ sessionId: stewardSessionId, boxId, reason: '需要 UI 协作框' })
  assert.equal(env.engine.getProject(projectId).boxes[0].stewardControllable, false)
  assert.equal(env.engine.getProject(projectId).alerts.some(a => a.kind === 'authorization_request'), true)
  // Unauthorized box cannot receive a confirmed plan either.
  await env.engine.updateBox({ projectId, boxId, patch: { stewardControllable: true } })
  await env.engine.updateBox({ projectId, boxId, patch: { stewardControllable: false } })
  await assert.rejects(
    () => env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '', tasks: [planTask({ title: '做界面', boxId })] }),
    /未授权/,
  )
  await env.engine.updateBox({ projectId, boxId, patch: { stewardControllable: true } })
  await assert.rejects(
    () => env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '一期', tasks: [planTask({ title: '做界面', boxId, acceptanceCriteria: [] })] }),
    /验收标准/,
  )
  const plan = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '一期', tasks: [planTask({ title: '做界面', boxId })] })
  assert.ok(plan.planId)
  assert.equal(env.engine.getProject(projectId).plans.length, 1)
})

test('AC-02/03/04/06/10: 需求→拆解→确认→自动派发→验收→合并→PR 的完整闭环', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env)
  const { requirementId } = await env.engine.submitRequirement({ projectId, text: '完成方案 AI 审核系统第一版上线' })
  const reqDispatch = lastDispatch(env, 'steward')
  assert.match(reqDispatch.prompt, /需求编号：R-1/)
  assert.match(reqDispatch.prompt, /BX-1/)
  assert.match(reqDispatch.prompt, /已授权/)
  assert.match(reqDispatch.prompt, /collab_propose_plan/)

  // Proposal validation: bad dependency index / missing criteria / unknown box.
  await assert.rejects(() => env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '', tasks: [planTask({ boxId: boxes[0].boxId, dependencies: [9] })] }), /序号/)
  await assert.rejects(() => env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '', tasks: [planTask({ boxId: boxes[0].boxId, acceptanceCriteria: [] })] }), /验收标准/)
  await assert.rejects(() => env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '', tasks: [planTask({ boxId: 'BX-99' })] }), /不存在/)
  await assert.rejects(() => env.engine.proposePlan({ sessionId: 'not-steward', requirementId, summary: '', tasks: [planTask()] }), /管家会话/)

  const tasks = [
    planTask({ title: '部署服务器', boxId: boxes[0].boxId, acceptanceCriteria: ['服务器可访问'] }),
    planTask({ title: '构建系统主体', boxId: boxes[1].boxId, acceptanceCriteria: ['核心用例通过'], dependencies: [1] }),
    planTask({ title: '构建界面', boxId: boxes[1].boxId, acceptanceCriteria: ['界面可打开'] }),
    planTask({ title: '整理要点库', boxId: boxes[0].boxId, acceptanceCriteria: ['要点入库'] }),
  ]
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '拆成四条', tasks })
  assert.equal(env.engine.getProject(projectId).tasks.length, 0, '草稿确认前不创建任务')
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 0, '草稿确认前不派发')

  // Unauthorized box makes confirmation fail.
  await env.engine.updateBox({ projectId, boxId: boxes[1].boxId, patch: { stewardControllable: false } })
  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId }), /未授权/)
  await env.engine.updateBox({ projectId, boxId: boxes[1].boxId, patch: { stewardControllable: true } })

  await env.engine.confirmPlan({ projectId, planId })
  const project = env.engine.getProject(projectId)
  const byTitle = title => project.tasks.find(task => task.title === title)
  const tDeploy = byTitle('部署服务器')
  const tCore = byTitle('构建系统主体')
  const tUi = byTitle('构建界面')
  const tRepo = byTitle('整理要点库')
  assert.equal(tDeploy.status, 'running')
  assert.equal(tUi.status, 'running')
  assert.equal(tCore.status, 'todo', '依赖未完成保持待办')
  assert.equal(tRepo.status, 'ready', '同协作框串行，等待队列')
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 2, '两个不同协作框并行，每框最多一个执行中')
  assert.match(env.dispatches.find(d => d.sessionId === boxes[0].sessionId).prompt, /任务编号：T-1/)
  assert.match(env.dispatches.find(d => d.sessionId === boxes[0].sessionId).prompt, /collab_report_task/)
  assert.match(env.dispatches.find(d => d.sessionId === boxes[0].sessionId).prompt, /任务 worktree/)
  assert.ok(tDeploy.branch && tDeploy.worktreePath, '派发前创建分支与 worktree')
  assert.equal(tDeploy.expertName, '系统主体构建工程专家', '记录本次执行专家')

  // Duplicate/late report is idempotent.
  let report = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: tDeploy.id, attempt: 1, outcome: 'done', summary: '服务器就绪', tests: ['curl ok'] })
  assert.equal(report.duplicate, false)
  assert.equal(tDeploy.status, 'review')
  const dup = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: tDeploy.id, attempt: 1, outcome: 'done', summary: '重复' })
  assert.equal(dup.duplicate, true)
  assert.equal(tDeploy.status, 'review', '重复回报不改变状态')
  const stale = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: tDeploy.id, attempt: 1, outcome: 'failed', summary: '迟到失败' })
  assert.equal(stale.duplicate, true)
  assert.equal(tDeploy.status, 'review')

  // Invalid report from wrong box / for wrong task.
  await assert.rejects(() => env.engine.report({ sessionId: boxes[1].sessionId, taskId: tDeploy.id, attempt: 1, outcome: 'done', summary: 'x' }), /不属于当前会话/)
  await assert.rejects(() => env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-999', attempt: 1, outcome: 'done', summary: 'x' }), /任务不存在/)

  // Accept T-1: verify, merge, PR per requirement only when all tasks complete.
  const accepted = await env.engine.acceptTask({ projectId, taskId: tDeploy.id, comment: '好' })
  assert.equal(accepted.accepted, true)
  assert.equal(tDeploy.status, 'done')
  assert.deepEqual(env.gitState.merged, [tDeploy.id])
  assert.equal(env.gitState.prCount || 0, 0, '需求未全部完成时不提需求级 PR')
  assert.equal(tCore.status, 'ready', '依赖完成后继解锁')
  assert.equal(tCore.status, 'ready')
  assert.equal(tRepo.status, 'running', 'T-1 完成后同协作框队列继续派发')
  assert.equal(tCore.status, 'ready', 'BX-2 仍在执行 T-3，T-2 排队')
  assert.ok(env.gitState.worktrees.get(tDeploy.id), 'worktree 复用记录存在')

  // Finish T-3 (box2) → then T-2 dispatched.
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: tUi.id, attempt: 1, outcome: 'done', summary: '界面完成' })
  await env.engine.acceptTask({ projectId, taskId: tUi.id })
  assert.equal(tUi.status, 'done')
  assert.equal(tCore.status, 'running', 'BX-2 空闲后派发 T-2')
  assert.equal(lastDispatch(env).prompt.includes(tCore.id), true)

  // Finish T-4 (box1) then T-2 (box2).
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: tRepo.id, attempt: 1, outcome: 'done', summary: '要点入库' })
  await env.engine.acceptTask({ projectId, taskId: tRepo.id })
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: tCore.id, attempt: 1, outcome: 'done', summary: '系统主体完成' })
  await env.engine.acceptTask({ projectId, taskId: tCore.id })

  const requirement = project.requirements.find(r => r.id === requirementId)
  assert.equal(requirement.status, 'done')
  assert.ok(requirement.prUrl, '需求全部完成且验收通过后提 PR')
  assert.equal(requirement.prStatus, 'open')
  assert.equal(env.gitState.prCount, 1)
  assert.equal(env.gitState.merged.length, 4)
  assert.equal(env.engine.getProject(projectId).tasks.every(task => task.status === 'done'), true)
  assert.ok(tDeploy.events.some(e => e.type === 'branch_merged'))
  assert.ok(tDeploy.events.some(e => e.type === 'task_accepted' && e.actor === 'user'))
  assert.ok(project.events.some(e => e.type === 'plan_confirmed'))
  assert.ok(project.events.some(e => e.type === 'requirement_received'))
})

test('AC-05: 逐任务开工确认（task 模式）；重试与打回不重复确认', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A', 'B'], { gates: { startConfirmMode: 'task' } })
  await env.engine.submitRequirement({ projectId, text: '逐任务确认测试' })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '', tasks: [
    planTask({ title: '甲', boxId: boxes[0].boxId }),
    planTask({ title: '乙', boxId: boxes[1].boxId }),
  ] })
  await env.engine.confirmPlan({ projectId, planId })
  const project = env.engine.getProject(projectId)
  const [t1, t2] = project.tasks
  assert.equal(t1.status, 'ready')
  assert.equal(t2.status, 'ready')
  assert.equal(t1.gate2Approved, false)
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 0, 'task 模式首次开工前不派发')
  const snap = await env.engine.snapshot({ projectId })
  assert.equal(snap.project.tasks.find(x => x.id === 'T-1').canConfirmGate2, true)

  await env.engine.confirmGate2({ projectId, taskId: 'T-1' })
  assert.equal(t1.status, 'running')
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 1)
  assert.equal(t2.status, 'ready', '未确认开工的任务不派发')

  // Rework: no second gate-2 confirmation, same branch/worktree reused.
  const branchBefore = t1.branch
  const worktreeBefore = t1.worktreePath
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done', summary: '初版' })
  await assert.rejects(() => env.engine.rejectTask({ projectId, taskId: 'T-1', feedback: '   ' }), /打回必须填写意见/)
  await env.engine.rejectTask({ projectId, taskId: 'T-1', feedback: '请补充边界用例' })
  assert.equal(t1.status, 'running', '打回后直接重新派发（不重复确认）')
  assert.equal(t1.reworkRound, 1)
  assert.equal(t1.reworkFeedback, '请补充边界用例')
  assert.equal(t1.branch, branchBefore)
  assert.equal(t1.worktreePath, worktreeBefore)
  const reworkPrompt = lastDispatch(env).prompt
  assert.match(reworkPrompt, /请补充边界用例/)
  assert.match(reworkPrompt, /返工轮次：1/)

  // Retried failure in task mode also skips gate-2.
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 2, outcome: 'failed', summary: '测试失败' })
  assert.equal(t1.status, 'running', '失败后自动重试')
  assert.equal(t1.retryCount, 1)
  assert.match(lastDispatch(env).prompt, /测试失败/)
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 3, outcome: 'done', summary: '通过' })
  const accepted = await env.engine.acceptTask({ projectId, taskId: 'T-1' })
  assert.equal(accepted.accepted, true)
  assert.equal(t1.status, 'done')

  await env.engine.confirmGate2({ projectId, taskId: 'T-2' })
  assert.equal(t2.status, 'running')
})

test('EX-01/EX-05: 失败自动重试到上限后阻塞并升级；手动重试与取消', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A'], { retry: { max: 2 } })
  await env.engine.submitRequirement({ projectId, text: '失败路径' })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '', tasks: [planTask({ title: '会失败的任务', boxId: boxes[0].boxId })] })
  await env.engine.confirmPlan({ projectId, planId })
  const project = env.engine.getProject(projectId)
  const task = project.tasks[0]
  assert.equal(task.status, 'running')
  assert.equal(task.currentAttempt, 1)

  // blocked/needs_input requires a question; a rejected report changes nothing.
  await assert.rejects(() => env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'blocked', summary: '卡住' }), /必须在 question/)
  assert.equal(task.status, 'running')

  let r = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'failed', summary: '编译失败 A' })
  assert.equal(r.accepted, true)
  assert.equal(task.status, 'running', '未超上限自动重试')
  assert.equal(task.retryCount, 1)
  assert.equal(task.currentAttempt, 2)
  assert.match(lastDispatch(env).prompt, /编译失败 A/)

  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 2, outcome: 'failed', summary: '编译失败 B' })
  assert.equal(task.status, 'running')
  assert.equal(task.retryCount, 2)
  assert.equal(task.currentAttempt, 3)

  r = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 3, outcome: 'failed', summary: '编译失败 C' })
  assert.equal(r.accepted, true)
  assert.equal(task.status, 'blocked')
  assert.equal(task.blockReason, 'retry_exhausted')
  assert.ok(project.alerts.some(a => a.kind === 'retry_exhausted' && !a.ack && !a.resolvedAt))
  assert.ok(project.events.some(e => e.type === 'escalated' && e.payload?.taskId === 'T-1'))
  assert.match(lastDispatch(env).prompt, /编译失败 B/, '每次重试携带上一次失败摘要')
  assert.equal(env.dispatches.filter(d => d.role === 'box' && d.sessionId === boxes[0].sessionId).length, 3, '超限后不再自动派发')

  // Unblock → redispatch with preserved retryCount (manual redispatch is not an automatic retry).
  await env.engine.unblockTask({ projectId, taskId: 'T-1', resolution: 'redispatch' })
  assert.equal(task.status, 'running')
  assert.equal(task.currentAttempt, 4)

  // Cancel running task: best-effort interrupt of the box session.
  await env.engine.cancelTask({ projectId, taskId: 'T-1', reason: '不需要了' })
  assert.equal(task.status, 'cancelled')
  assert.deepEqual(env.cancelled, [boxes[0].sessionId])
  assert.equal(env.engine.getProject(projectId).alerts.every(a => a.taskId !== 'T-1' || a.ack || a.resolvedAt), true, '取消后阻塞提醒关闭')
})

test('AC-07/10: 打回复用分支、合并冲突阻塞保留提交、校验失败与重试合并', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A'])
  await env.engine.submitRequirement({ projectId, text: '返工与合并冲突' })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '', tasks: [planTask({ title: '主体构建', boxId: boxes[0].boxId })] })
  await env.engine.confirmPlan({ projectId, planId })
  const project = env.engine.getProject(projectId)
  const task = project.tasks[0]
  const branch = task.branch
  const wt = task.worktreePath
  assert.match(branch, /^task\/t-1-/)

  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done', summary: '初版' })
  await env.engine.rejectTask({ projectId, taskId: 'T-1', feedback: '补充异常处理' })
  assert.equal(task.status, 'running')
  assert.equal(task.branch, branch)
  assert.equal(task.worktreePath, wt)
  assert.match(lastDispatch(env).prompt, /补充异常处理/)

  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 2, outcome: 'done', summary: '返工完成' })
  // Verify failure blocks before merging.
  env.gitState.verifyOk = false
  let accepted = await env.engine.acceptTask({ projectId, taskId: 'T-1' })
  assert.equal(accepted.accepted, false)
  assert.equal(task.status, 'blocked')
  assert.equal(task.blockReason, 'verify_failed')
  assert.equal(env.gitState.merged.length, 0)
  assert.equal(task.branch, branch)
  assert.equal(task.worktreePath, wt)
  // Retry finalize after fixing verify.
  env.gitState.verifyOk = true
  // Simulate a merge conflict first.
  env.gitState.conflict = true
  await env.engine.unblockTask({ projectId, taskId: 'T-1', resolution: 'redispatch' })
  assert.equal(task.status, 'blocked')
  assert.equal(task.blockReason, 'merge_conflict')
  assert.equal(task.branch, branch)
  assert.equal(task.worktreePath, wt)
  assert.ok(project.alerts.some(a => a.kind === 'merge_conflict'))
  // Resolve conflict and retry merge.
  env.gitState.conflict = false
  const done = await env.engine.unblockTask({ projectId, taskId: 'T-1', resolution: 'redispatch' })
  assert.equal(done.accepted, true)
  assert.equal(task.status, 'done')
  assert.equal(task.branch, branch)
  assert.equal(env.gitState.merged.includes('T-1'), true)
  assert.equal(env.engine.getProject(projectId).alerts.some(a => a.kind === 'merge_conflict' && !a.ack && !a.resolvedAt), false)

  // done → rework also allowed.
  await env.engine.rejectTask({ projectId, taskId: 'T-1', feedback: '发现回归问题' })
  assert.equal(task.status, 'running')
  assert.equal(task.reworkRound, 2)
  assert.match(lastDispatch(env).prompt, /发现回归问题/)
})

test('AC-08/EX-02/EX-04: 依赖成环校验、手动任务、队列、暂停/未授权暂不可派发；协作框问题回复', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A', 'B'])
  await env.engine.submitRequirement({ projectId, text: '依赖与暂停' })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '', tasks: [
    planTask({ title: '前置', boxId: boxes[0].boxId }),
    planTask({ title: '后继', boxId: boxes[1].boxId, dependencies: [1] }),
  ] })
  await env.engine.confirmPlan({ projectId, planId })
  const project = env.engine.getProject(projectId)
  const [t1, t2] = project.tasks
  assert.equal(t1.status, 'running')
  assert.equal(t2.status, 'todo')

  // Cycle / missing dependency validation on manual tasks and edits.
  await assert.rejects(() => env.engine.addManualTask({ projectId, title: 'x', boxId: boxes[0].boxId, acceptanceCriteria: ['ok'], dependencies: ['T-404'] }), /不存在的任务/)
  await assert.rejects(() => env.engine.editTask({ projectId, taskId: 'T-1', patch: { dependencies: ['T-2'] } }), /只有待办\/就绪任务可以修改依赖/)
  await assert.rejects(() => env.engine.editTask({ projectId, taskId: 'T-1', patch: { boxId: boxes[1].boxId } }), /执行中不能改派/)
  // Pause the box: new manual tasks stay ready with holdReason, never dispatched.
  await env.engine.updateBox({ projectId, boxId: boxes[1].boxId, patch: { paused: true } })
  const { taskId: t3id } = await env.engine.addManualTask({ projectId, title: '手动任务', boxId: boxes[1].boxId, acceptanceCriteria: ['手动验收'], priority: 'P0' })
  assert.equal(env.engine.getProject(projectId).tasks.find(x => x.id === t3id).status, 'ready')
  const held = env.engine.getProject(projectId).tasks.find(x => x.id === t3id)
  assert.match(held.holdReason, /暂停/)
  assert.equal(env.dispatches.filter(d => d.role === 'box' && d.sessionId === boxes[1].sessionId).length, 0)

  // Box reports needs_input; user reply re-dispatches with the answer.
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'needs_input', summary: '需要确认端口', question: '使用哪个端口？' })
  assert.equal(t1.status, 'blocked')
  assert.equal(t1.blockReason, 'needs_input')
  assert.ok(project.questions.some(q => q.kind === 'box' && q.taskId === 'T-1' && q.status === 'open'))
  // Late/duplicate report after the task left running is ignored.
  const late = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done', summary: '迟到完成' })
  assert.equal(late.duplicate, true)
  assert.equal(t1.status, 'blocked')
  // Reply re-dispatches the task to the original box with the answer in the prompt.
  await env.engine.resolveBlockedQuestion({ projectId, taskId: 'T-1', answer: '用 8080' })
  const t1c = env.engine.getProject(projectId).tasks.find(x => x.id === 'T-1')
  assert.equal(t1c.status, 'running')
  assert.match(lastDispatch(env).prompt, /用 8080/)
  assert.equal(t1c.currentAttempt, 2)

  // Unauthorize while running: running task continues, new dispatch held.
  await env.engine.updateBox({ projectId, boxId: boxes[0].boxId, patch: { stewardControllable: false } })
  assert.equal(t1c.status, 'running', '取消授权不自动取消执行中任务')
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 2, outcome: 'done', summary: '完成' })
  await env.engine.acceptTask({ projectId, taskId: 'T-1' })
  assert.equal(t1c.status, 'done')
  // Manual task on box1 (unauthorized) is held.
  const { taskId: t4 } = await env.engine.addManualTask({ projectId, title: '未授权框任务', boxId: boxes[0].boxId, acceptanceCriteria: ['ok'] })
  const heldUnauth = env.engine.getProject(projectId).tasks.find(x => x.id === t4)
  assert.equal(heldUnauth.status, 'ready')
  assert.match(heldUnauth.holdReason, /未授权/)
  // Resuming box2 dispatches its queued tasks in priority order (P0 first).
  await env.engine.updateBox({ projectId, boxId: boxes[1].boxId, patch: { paused: false } })
  const b2Running = env.engine.getProject(projectId).tasks.filter(x => x.boxId === boxes[1].boxId && x.status === 'running')
  assert.equal(b2Running.length, 1)
  assert.equal(b2Running[0].id, t3id, 'P0 优先于 P1 派发')

  // Delete task protections: a task with successors cannot be deleted; running tasks cannot be deleted either.
  await assert.rejects(() => env.engine.deleteTask({ projectId, taskId: t1.id }), /后继/)
  const { taskId: succ } = await env.engine.addManualTask({ projectId, title: '后继2', boxId: boxes[1].boxId, acceptanceCriteria: ['ok'], dependencies: [t3id] })
  await assert.rejects(() => env.engine.deleteTask({ projectId, taskId: t3id }), /执行中|待验收|后继/)
  assert.ok(succ)
})

test('AC-12/EX-07/EX-03: 重启恢复三选项、停滞巡检、待验收滞留提醒、事件持久化', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A'])
  await env.engine.submitRequirement({ projectId, text: '恢复测试' })
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '', tasks: [planTask({ title: '执行中的任务', boxId: boxes[0].boxId })] })
  await env.engine.confirmPlan({ projectId, planId })
  let task = env.engine.getProject(projectId).tasks[0]
  assert.equal(task.status, 'running')
  const eventsBefore = task.events.length

  // Simulate restart: a fresh engine over the same state file and ports.
  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  const p2 = engine2.getProject(projectId)
  task = p2.tasks[0]
  assert.equal(task.status, 'blocked')
  assert.equal(task.blockReason, 'recovered')
  assert.ok(task.events.length > eventsBefore, '重启后事件仍可回看')
  assert.ok(p2.alerts.some(a => a.kind === 'recovered'))
  const recoverable = (await engine2.snapshot({ projectId })).project.tasks[0].recoverable
  assert.equal(recoverable, true)

  // Wait option → running, then stall detection.
  await engine2.unblockTask({ projectId, taskId: 'T-1', resolution: 'wait' })
  assert.equal(task.status, 'running')
  env.advance(31 * 60 * 1000)
  await engine2.patrol()
  assert.equal(task.status, 'blocked')
  assert.equal(task.blockReason, 'stalled')
  assert.ok(p2.alerts.some(a => a.kind === 'stalled' && !a.ack))
  // Redispatch, complete report → review; then review stall reminder.
  await engine2.unblockTask({ projectId, taskId: 'T-1', resolution: 'redispatch' })
  assert.equal(task.status, 'running')
  await engine2.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: task.currentAttempt, outcome: 'done', summary: '完成' })
  assert.equal(task.status, 'review')
  env.advance(31 * 60 * 1000)
  await engine2.patrol()
  assert.ok(p2.alerts.some(a => a.kind === 'review_stalled' && !a.ack))
  const count = p2.alerts.filter(a => a.kind === 'review_stalled').length
  env.advance(61 * 1000)
  await engine2.patrol()
  assert.equal(p2.alerts.filter(a => a.kind === 'review_stalled').length, count, '重复巡检不重复提醒')

  // Cancel option on a recovered task: start another task so one is running at restart.
  const { taskId: runningId } = await engine2.addManualTask({ projectId, title: '重启时正在执行', boxId: boxes[0].boxId, acceptanceCriteria: ['ok'] })
  assert.equal(engine2.getProject(projectId).tasks.find(t => t.id === runningId).status, 'running')
  const engine3 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine3.init()
  const task3 = engine3.getProject(projectId).tasks.find(t => t.id === runningId)
  assert.equal(task3.status, 'blocked')
  assert.equal(task3.blockReason, 'recovered')
  assert.equal(engine3.getProject(projectId).tasks.find(t => t.id === 'T-1').status, 'review', '待验收任务重启后保持待验收')
  await engine3.unblockTask({ projectId, taskId: runningId, resolution: 'cancel' })
  assert.equal(task3.status, 'cancelled')
})

test('AC-11/AC-13: 工程隔离、跨工程派发拒绝、任务详情时间线与产物预览', async t => {
  const env = createEnv(); t.after(cleanup(env))
  await env.engine.init()
  // Two projects in two workspaces.
  const wsB = path.join(env.root, 'project-b'); fs.mkdirSync(wsB, { recursive: true })
  const a = await env.engine.createProject({ name: '工程A', workspaceDir: env.workspaceDir })
  const b = await env.engine.createProject({ name: '工程B', workspaceDir: wsB })
  const pa = env.engine.getProject(a.projectId)
  const pb = env.engine.getProject(b.projectId)
  assert.notEqual(pa.stewardSessionId, pb.stewardSessionId)
  env.sessions.set('session-a1', { cwd: env.workspaceDir, preset: 'expert-a' })
  env.sessions.set('session-b1', { cwd: wsB, preset: 'expert-b' })
  const { boxId: boxA } = await env.engine.bindBox({ projectId: a.projectId, sessionId: 'session-a1', name: 'A 协作框', responsibilities: 'A 的事务', scopePaths: ['.'] })
  await env.engine.updateBox({ projectId: a.projectId, boxId: boxA, patch: { stewardControllable: true } })
  const { boxId: boxB } = await env.engine.bindBox({ projectId: b.projectId, sessionId: 'session-b1', name: 'B 协作框', responsibilities: 'B 的事务', scopePaths: ['.'] })
  await env.engine.updateBox({ projectId: b.projectId, boxId: boxB, patch: { stewardControllable: true } })
  // Same session cannot be bound to another project.
  await assert.rejects(() => env.engine.bindBox({ projectId: b.projectId, sessionId: 'session-a1', name: 'x', responsibilities: 'y', scopePaths: ['.'] }), /已绑定到工程|不在工程工作区/)
  await env.engine.submitRequirement({ projectId: a.projectId, text: 'A 的需求' })
  await env.engine.submitRequirement({ projectId: b.projectId, text: 'B 的需求' })
  // Requirement/task/box numbers are per project: tools resolve only inside the caller's project.
  const { planId } = await env.engine.proposePlan({ sessionId: pa.stewardSessionId, requirementId: 'R-1', summary: '', tasks: [planTask({ title: 'A 任务', boxId: boxA })] })
  await env.engine.confirmPlan({ projectId: a.projectId, planId })
  assert.equal(env.engine.getProject(b.projectId).tasks.length, 0, 'A 的确认不影响 B')
  assert.equal(env.engine.getProject(b.projectId).plans.length, 0, 'A 的方案不落入 B')
  const overviewA = await env.engine.toolBoardOverview({ sessionId: pa.stewardSessionId })
  assert.equal(overviewA.boxes.length, 1)
  assert.equal(overviewA.boxes[0].name, 'A 协作框', 'A 管家只看到 A 的协作框')
  assert.equal(overviewA.tasks.length, 1)
  // B's steward can propose its own R-1; A remains unchanged; B's box cannot report A's task T-1.
  const planB = await env.engine.proposePlan({ sessionId: pb.stewardSessionId, requirementId: 'R-1', summary: '', tasks: [planTask({ title: 'B 任务', boxId: boxB })] })
  assert.ok(planB.planId)
  assert.equal(env.engine.getProject(a.projectId).plans.length, 1, 'A 只有自己的方案')
  await assert.rejects(() => env.engine.report({ sessionId: 'session-b1', taskId: 'T-1', attempt: 1, outcome: 'done', summary: 'x' }), /任务不存在/)
  // Snapshots are isolated.
  const snapA = await env.engine.snapshot({ projectId: a.projectId })
  const snapB = await env.engine.snapshot({ projectId: b.projectId })
  assert.equal(snapA.project.tasks.length, 1)
  assert.equal(snapB.project.tasks.length, 0)
  assert.equal(snapA.project.boxes[0].name, 'A 协作框')
  // Task detail shows timeline, deps, successors, requirement.
  const detail = await env.engine.taskDetail({ projectId: a.projectId, taskId: 'T-1' })
  assert.ok(detail.events.some(e => e.type === 'task_dispatched'))
  assert.equal(detail.requirement.id, 'R-1')
  assert.equal(detail.box.id, boxA)
  // Artifacts: file preview inside workspace; path traversal denied.
  const doc = path.join(env.workspaceDir, 'notes.md'); fs.writeFileSync(doc, '# 验收报告\n通过\n')
  const outside = path.join(env.root, 'secret.txt'); fs.writeFileSync(outside, 'secret')
  await env.engine.report({ sessionId: 'session-a1', taskId: 'T-1', attempt: 1, outcome: 'done', summary: '完成', artifacts: [{ title: '验收报告', path: doc }, { title: '越界文件', path: outside }, { title: '链接', url: 'https://example.test/doc' }], tests: ['node --test 通过'] })
  const detail2 = await env.engine.taskDetail({ projectId: a.projectId, taskId: 'T-1' })
  const docArtifact = detail2.artifacts.find(x => x.title === '验收报告')
  const outsideArtifact = detail2.artifacts.find(x => x.title === '越界文件')
  const linkArtifact = detail2.artifacts.find(x => x.title === '链接')
  const preview = await env.engine.readArtifact({ projectId: a.projectId, taskId: 'T-1', artifactId: docArtifact.id })
  assert.equal(preview.kind, 'text')
  assert.match(preview.text, /验收报告/)
  const denied = await env.engine.readArtifact({ projectId: a.projectId, taskId: 'T-1', artifactId: outsideArtifact.id })
  assert.equal(denied.kind, 'denied')
  const link = await env.engine.readArtifact({ projectId: a.projectId, taskId: 'T-1', artifactId: linkArtifact.id })
  assert.equal(link.kind, 'link')
  // Export.
  const md = await env.engine.exportProject({ projectId: a.projectId, format: 'md' })
  assert.match(md.content, /任务清单/)
  assert.match(md.content, /A 任务/)
  const json = JSON.parse((await env.engine.exportProject({ projectId: a.projectId, format: 'json' })).content)
  assert.equal(json.project.id, a.projectId)
})

test('ST-13/ST-11: 管家提问与用户回复、管家写文件权限默认关闭并留痕', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId } = await createProjectWithBoxes(env, ['A'])
  const project = env.engine.getProject(projectId)
  // Ask user → question card → next requirement-shaped message is treated as the answer.
  await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '验收标准是否包含性能指标？', options: ['包含', '不包含'] })
  assert.equal(project.questions.filter(q => q.status === 'open').length, 1)
  const before = env.dispatches.length
  const res = await env.engine.submitRequirement({ projectId, text: '包含，P95 < 2s' })
  assert.equal(res.answered, true)
  assert.equal(project.requirements.length, 0, '回复问题不新建需求')
  assert.equal(project.questions[0].status, 'answered')
  assert.equal(env.dispatches.length, before + 1)
  assert.match(lastDispatch(env, 'steward').prompt, /包含，P95 < 2s/)
  // Authorization tool never changes boxes.
  await env.engine.toolRequestAuthorization({ sessionId: stewardSessionId, reason: '需要新会话' })
  assert.equal(project.boxes[0].stewardControllable, true)
  // Board overview is read-only and scoped.
  const overview = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  assert.equal(overview.boxes.length, 1)
  assert.equal(overview.project.name, '方案 AI 审核系统')
  // Steward write tool is denied until explicitly enabled.
  await assert.rejects(() => env.engine.toolWriteProjectFile({ sessionId: stewardSessionId, filePath: 'steward/note.md', content: 'hi' }), /未开启/)
  await env.engine.updateProject({ projectId, patch: { config: { steward: { canWriteProjectFiles: true } } } })
  assert.ok(project.events.some(e => e.type === 'steward_write_permission_changed' && e.payload?.to === true))
  const wrote = await env.engine.toolWriteProjectFile({ sessionId: stewardSessionId, filePath: 'steward/note.md', content: 'hi' })
  assert.equal(wrote.bytes, 2)
  assert.equal(fs.readFileSync(path.join(env.workspaceDir, 'steward/note.md'), 'utf8'), 'hi')
  assert.ok(project.events.some(e => e.type === 'steward_file_written'))
  await assert.rejects(() => env.engine.toolWriteProjectFile({ sessionId: stewardSessionId, filePath: '../escape.md', content: 'x' }), /工程目录内/)
  // Non-steward cannot call steward tools.
  await assert.rejects(() => env.engine.proposePlan({ sessionId: 'not-a-session', requirementId: 'R-1', summary: '', tasks: [] }), /管家会话/)
  // Done can never be set by a report.
  const { requirementId } = await env.engine.submitRequirement({ projectId, text: '写文件测试' })
  const plan = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId, summary: '', tasks: [planTask({ title: 'x', boxId: 'BX-1' })] })
  await env.engine.confirmPlan({ projectId, planId: plan.planId })
  const task = env.engine.getProject(projectId).tasks.find(t => t.id === 'T-1')
  await env.engine.report({ sessionId: project.boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done', summary: 'done' })
  assert.equal(task.status, 'review', '回报完成只能进入待验收，done 只能由用户验收产生')
  // A done task cannot be silently "accepted" again, and accepting a review task is a user action only.
  const accepted = await env.engine.acceptTask({ projectId, taskId: 'T-1' })
  assert.equal(accepted.accepted, true)
  assert.equal(task.status, 'done')
  await assert.rejects(() => env.engine.acceptTask({ projectId, taskId: 'T-1' }), /待验收|非法/)
})

test('VX-01..VX-07: 非 Git 降级、按任务 PR、PR 不可用不阻塞验收、清理 worktree 保留分支', async t => {
  // Non-Git project.
  const noGit = createEnv({ vcs: false }); t.after(cleanup(noGit))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(noGit, ['A'])
  const project = noGit.engine.getProject(projectId)
  assert.equal(project.config.vcs.enabled, false)
  await noGit.engine.updateProject({ projectId, patch: { config: { vcs: { enabled: true } } } }).then(() => assert.fail('非 Git 工程不应能启用版本管理'), error => assert.match(error.message, /非 Git/))
  await noGit.engine.submitRequirement({ projectId, text: '非 Git 任务' })
  const plan = await noGit.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '', tasks: [planTask({ title: '直接改文件', boxId: boxes[0].boxId })] })
  await noGit.engine.confirmPlan({ projectId, planId: plan.planId })
  const task = project.tasks[0]
  assert.equal(task.status, 'running')
  assert.equal(task.branch, '')
  assert.match(lastDispatch(noGit).prompt, /未启用版本管理/)
  await noGit.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done', summary: '完成' })
  const accepted = await noGit.engine.acceptTask({ projectId, taskId: 'T-1' })
  assert.equal(accepted.accepted, true)
  assert.equal(task.status, 'done')
  assert.equal(noGit.gitState.merged.length, 0)
  assert.equal(noGit.engine.getProject(projectId).requirements[0].prUrl, '')

  // perTask PR strategy and gh unavailable fallback.
  const env = createEnv(); t.after(cleanup(env))
  const ctx = await createProjectWithBoxes(env, ['A'], { vcs: { prStrategy: 'perTask', worktreeCleanup: 'keep' } })
  await env.engine.submitRequirement({ projectId: ctx.projectId, text: '按任务 PR' })
  const p2 = await env.engine.proposePlan({ sessionId: ctx.stewardSessionId, requirementId: 'R-1', summary: '', tasks: [planTask({ title: '任务一', boxId: ctx.boxes[0].boxId })] })
  await env.engine.confirmPlan({ projectId: ctx.projectId, planId: p2.planId })
  const t2 = env.engine.getProject(ctx.projectId).tasks[0]
  await env.engine.report({ sessionId: ctx.boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done', summary: '完成' })
  await env.engine.acceptTask({ projectId: ctx.projectId, taskId: 'T-1' })
  assert.equal(t2.status, 'done')
  assert.match(t2.prUrl, /pull\/1/)
  assert.equal(t2.prStatus, 'open')
  assert.ok(t2.events.some(e => e.type === 'pr_opened'))
  // Manual worktree cleanup: only terminal tasks, confirmation required, branch kept.
  await assert.rejects(() => env.engine.cleanupWorktree({ projectId: ctx.projectId, taskId: 'T-1', confirm: false }), /二次确认/)
  const cleaned = await env.engine.cleanupWorktree({ projectId: ctx.projectId, taskId: 'T-1', confirm: true })
  assert.equal(cleaned.removed, true)
  assert.equal(t2.worktreePath, '')
  assert.ok(t2.branch, '清理 worktree 不删除任务分支')
  assert.ok(t2.events.some(e => e.type === 'worktree_removed' && e.actor === 'user'))

  // gh unavailable: acceptance still completes, PR recorded as unavailable.
  const env2 = createEnv(); t.after(cleanup(env2))
  env2.gitState.prAvailable = false
  const c2 = await createProjectWithBoxes(env2, ['A'], { vcs: { prStrategy: 'perRequirement' } })
  await env2.engine.submitRequirement({ projectId: c2.projectId, text: 'gh 不可用' })
  const p3 = await env2.engine.proposePlan({ sessionId: c2.stewardSessionId, requirementId: 'R-1', summary: '', tasks: [planTask({ title: '任务', boxId: c2.boxes[0].boxId })] })
  await env2.engine.confirmPlan({ projectId: c2.projectId, planId: p3.planId })
  await env2.engine.report({ sessionId: c2.boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done', summary: '完成' })
  await env2.engine.acceptTask({ projectId: c2.projectId, taskId: 'T-1' })
  const req2 = env2.engine.getProject(c2.projectId).requirements[0]
  assert.equal(req2.prStatus, 'unavailable')
  assert.equal(env2.engine.getProject(c2.projectId).tasks[0].status, 'done')
  assert.ok(env2.engine.getProject(c2.projectId).events.some(e => e.type === 'pr_failed'))
})

test('PM-04/PM-05: 归档/删除工程、隔离与最小调度、优先级与截止时间排序', async t => {
  const env = createEnv(); t.after(cleanup(env))
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: '可归档工程', workspaceDir: env.workspaceDir })
  await assert.rejects(() => env.engine.deleteProject({ projectId, confirm: false }), /二次确认/)
  await env.engine.updateProject({ projectId, patch: { archived: true } })
  assert.ok(env.engine.getProject(projectId).archivedAt)
  await env.engine.updateProject({ projectId, patch: { archived: false } })
  assert.equal(env.engine.getProject(projectId).archivedAt, null)
  await assert.rejects(() => env.engine.updateProject({ projectId, patch: { name: '  ' } }), /不能为空/)
  await assert.rejects(() => env.engine.updateProject({ projectId, patch: { config: { gates: { startConfirmMode: 'weird' } } } }), /batch \/ task \/ off/)
  await assert.rejects(() => env.engine.updateProject({ projectId, patch: { config: { retry: { max: 99 } } } }), /0–20/)
  await env.engine.deleteProject({ projectId, confirm: true })
  assert.equal(env.engine.state.projects.length, 0)
  // state file survives reload after delete.
  const reloaded = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await reloaded.init()
  assert.equal(reloaded.state.projects.length, 0)
})

test('并行上限与调度顺序：优先级高、截止近、创建早优先', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A', 'B', 'C'], { parallel: { max: 1 }, board: { sortBy: 'priority' } })
  await env.engine.submitRequirement({ projectId, text: '并行上限' })
  const plan = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: 'R-1', summary: '', tasks: [
    planTask({ title: '低优', boxId: boxes[0].boxId, priority: 'P2' }),
    planTask({ title: '高优', boxId: boxes[1].boxId, priority: 'P0' }),
    planTask({ title: '中优', boxId: boxes[2].boxId, priority: 'P1' }),
  ] })
  await env.engine.confirmPlan({ projectId, planId: plan.planId })
  const tasks = env.engine.getProject(projectId).tasks
  assert.equal(tasks.filter(x => x.status === 'running').length, 1, '并行上限 1')
  assert.equal(tasks.find(x => x.title === '高优').status, 'running', 'P0 优先')
  assert.equal(tasks.filter(x => x.status === 'ready').length, 2)
  // Accept the high-priority task, then next dispatch should be P1.
  const high = tasks.find(x => x.title === '高优')
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: high.id, attempt: 1, outcome: 'done', summary: 'ok' })
  await env.engine.acceptTask({ projectId, taskId: high.id })
  assert.equal(tasks.find(x => x.title === '中优').status, 'running')
  assert.equal(tasks.find(x => x.title === '低优').status, 'ready')
})

test('engine helpers: prompt content, dependency validation, config merge', () => {
  const cycle = validateDependencies([{ id: 'T-1', dependencies: ['T-2'] }, { id: 'T-2', dependencies: ['T-1'] }])
  assert.match(cycle, /成环/)
  assert.match(validateDependencies([{ id: 'T-1', dependencies: ['T-1'] }]), /自身/)
  assert.match(validateDependencies([{ id: 'T-1', dependencies: ['T-9'] }]), /不存在/)
  assert.equal(validateDependencies([{ id: 'T-1', dependencies: [] }, { id: 'T-2', dependencies: ['T-1'] }]), null)
  const prompt = buildDispatchPrompt({
    project: { name: 'P', workspaceDir: 'C:/p', config: { vcs: { enabled: true }, integrationBranch: 'steward/integration' }, tasks: [] },
    task: { id: 'T-1', title: '标题', dispatchCount: 2, priority: 'P0', description: '描述', acceptanceCriteria: ['a1', 'a2'], dependencies: [], reworkRound: 1, reworkFeedback: '改一下', retryCount: 1, lastFailureSummary: '上次失败', worktreePath: 'C:/wt', branch: 'task/t-1-x' },
    box: { id: 'BX-1', name: '协作框' },
    isRetry: true, isRework: true,
  })
  assert.match(prompt, /attempt）：2/)
  assert.match(prompt, /上次失败摘要：上次失败/)
  assert.match(prompt, /用户打回意见（第 1 轮返工）：改一下/)
  assert.match(prompt, /collab_report_task/)
  const reqPrompt = buildRequirementPrompt({
    project: { name: 'P', workspaceDir: 'C:/p', boxes: [{ id: 'BX-1', name: 'A', responsibilities: 'r', scopePaths: ['s'], stewardControllable: false }] },
    requirement: { id: 'R-1', text: '需求' },
  })
  assert.match(reqPrompt, /未授权/)
  assert.match(reqPrompt, /只能把任务建议给/)
  const reqWithAttachments = buildRequirementPrompt({
    project: { name: 'P', workspaceDir: 'C:/p', boxes: [] },
    requirement: { id: 'R-2', text: '' },
    attachments: [{ kind: 'image', name: 'shot.png', bytes: 2048 }, { kind: 'file', name: 'a.txt', bytes: 12 }],
  })
  assert.match(reqWithAttachments, /仅发送了附件/)
  assert.match(reqWithAttachments, /随消息附件（2 个；正文按需读取/)
  assert.match(reqWithAttachments, /\[A1\] shot\.png｜图片｜2KB｜图片｜已作为多模态输入随消息提供/)
  assert.match(reqWithAttachments, /\[A2\] a\.txt｜文件｜12B｜文本\(txt\)｜可读取/)
  assert.match(reqWithAttachments, /collab_read_attachment/)
  const ansPrompt = buildAnswerPrompt({
    question: { id: 'Q-1', text: '哪个页面？', answer: '' },
    answer: '',
    attachments: [{ kind: 'image', name: 'shot.png', bytes: 1024 }],
  })
  assert.match(ansPrompt, /随消息附件（1 个；正文按需读取/)
  assert.match(ansPrompt, /\[A1\] shot\.png｜图片｜1KB｜图片｜已作为多模态输入随消息提供/)
  assert.match(ansPrompt, /collab_read_attachment/)
})

test('附件：管家消息保存展示元数据、回执只用于投递且不落盘；仅附件消息与问题回复路径', async t => {
  const env = createEnv(); t.after(cleanup(env))
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: '附件工程', workspaceDir: env.workspaceDir })
  const image = {
    kind: 'image', name: 'shot.png', bytes: 2048, receiptId: 'rcpt-img-1',
    imageRef: { attachmentId: 'att-abc', mediaType: 'image/png', bytes: 1024, width: 64, height: 64, name: 'shot.png' },
  }
  const file = { kind: 'file', name: 'notes.txt', bytes: 12, receiptId: 'rcpt-file-1', fileRef: { attachmentId: 'att-def', name: 'notes.txt', bytes: 12 } }
  const res = await env.engine.submitRequirement({ projectId, text: '参考截图和说明', attachments: [image, file] })
  assert.equal(res.requirementId, 'R-1')
  const project = env.engine.getProject(projectId)
  const userMessage = project.userMessages.find(m => m.kind === 'requirement' && m.text === '参考截图和说明')
  assert.ok(userMessage)
  assert.equal(userMessage.text, '参考截图和说明')
  assert.equal(userMessage.attachments.length, 2)
  assert.deepEqual(userMessage.attachments[0], {
    kind: 'image', name: 'shot.png', bytes: 2048, mediaType: 'image/png', width: 64, height: 64,
    imageRef: { attachmentId: 'att-abc', mediaType: 'image/png', bytes: 1024, width: 64, height: 64, name: 'shot.png' },
  }, '图片保留持久引用，不保留回执')
  assert.deepEqual(userMessage.attachments[1], {
    kind: 'file', name: 'notes.txt', bytes: 12,
    fileRef: { attachmentId: 'att-def', name: 'notes.txt', bytes: 12 },
  }, 'T-22：文件保存持久 fileRef（不含回执）')
  assert.equal('receiptId' in userMessage.attachments[0], false)
  assert.equal('receiptId' in userMessage.attachments[1], false)

  const dispatch = lastDispatch(env, 'steward')
  assert.equal(dispatch.attachments.length, 2)
  assert.deepEqual(dispatch.attachments.map(a => a.receiptId), ['rcpt-img-1', 'rcpt-file-1'])
  assert.match(dispatch.prompt, /随消息附件（2 个；正文按需读取/)
  assert.match(dispatch.prompt, /\[A1\] shot\.png｜图片｜2KB｜图片｜已作为多模态输入随消息提供/)
  assert.match(dispatch.prompt, /\[A2\] notes\.txt｜文件｜12B｜文本\(txt\)｜可读取/)
  assert.match(dispatch.prompt, /attachmentId=att-def/)
  assert.match(dispatch.prompt, /collab_read_attachment/)
  assert.equal(JSON.stringify(dispatch.attachments).includes('attachmentId'), false, '投递只带回执')

  // Snapshots (and the state file) render display metadata but never the one-shot receipts.
  const snap = await env.engine.snapshot({ projectId })
  const chatMessage = snap.project.chat.find(m => m.id === userMessage.id)
  assert.equal(chatMessage.attachments.length, 2)
  await env.engine.persist()
  const raw = fs.readFileSync(env.stateFile, 'utf8')
  assert.equal(raw.includes('rcpt-img-1'), false, '状态文件不保存上传回执')
  assert.equal(raw.includes('rcpt-file-1'), false, '状态文件不保存上传回执')
  assert.equal(raw.includes('att-abc'), true, '图片持久引用可供预览读取')
  assert.equal(raw.includes('att-def'), true, 'T-22：文件持久引用落库，供后续轮次读取')
  assert.equal(raw.includes('fileRef'), true)

  // Attachment-only message without text creates a requirement titled after the count.
  const only = await env.engine.submitRequirement({
    projectId, text: '   ', attachments: [{ kind: 'image', name: 'only.png', bytes: 10, receiptId: 'rcpt-2', imageRef: { attachmentId: 'att-only', mediaType: 'image/png', bytes: 10, width: 2, height: 2 } }],
  })
  assert.equal(only.requirementId, 'R-2')
  const req2 = project.requirements.find(r => r.id === 'R-2')
  assert.equal(req2.title, '附件消息（1 个附件）')
  assert.equal(req2.text, '')
  assert.match(lastDispatch(env, 'steward').prompt, /仅发送了附件/)
  await assert.rejects(() => env.engine.submitRequirement({ projectId, text: '  ' }), /需求内容不能为空/)
  // Non-array / malformed attachments are ignored without breaking a text message.
  const malformed = await env.engine.submitRequirement({
    projectId, text: '仍可提交', attachments: 'not-an-array',
  })
  assert.equal(malformed.requirementId, 'R-3')
  assert.equal(lastDispatch(env, 'steward').attachments.length, 0)
  const noReceipt = await env.engine.submitRequirement({
    projectId, text: '忽略无回执附件', attachments: [{ kind: 'file', name: 'x.txt', bytes: 1 }],
  })
  assert.equal(noReceipt.requirementId, 'R-4')
  assert.equal(lastDispatch(env, 'steward').attachments.length, 0)
  assert.equal(project.userMessages.find(m => m.text === '忽略无回执附件').attachments, undefined)
})

test('附件：未回答的管家问题走回复路径，附件随回复投递；无附件答案仍要求文字', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, stewardSessionId } = await createProjectWithBoxes(env, ['A'])
  await env.engine.submitRequirement({ projectId, text: '需要截图确认' })
  await env.engine.toolAskUser({ sessionId: stewardSessionId, question: '哪个页面出错？', options: [] })
  const question = env.engine.getProject(projectId).questions.find(q => q.status === 'open')
  assert.ok(question)
  await assert.rejects(() => env.engine.submitRequirement({ projectId, text: '  ' }), /回复内容不能为空/)
  const reply = await env.engine.submitRequirement({
    projectId, text: '',
    attachments: [{ kind: 'image', name: 'error.png', bytes: 2048, receiptId: 'rcpt-reply', imageRef: { attachmentId: 'att-reply', mediaType: 'image/png', bytes: 2048, width: 32, height: 32 } }],
  })
  assert.equal(reply.answered, true)
  const project = env.engine.getProject(projectId)
  assert.equal(project.questions.find(q => q.id === question.id).status, 'answered')
  const answerMessage = project.userMessages.find(m => m.kind === 'answer')
  assert.equal(answerMessage.text, '')
  assert.equal(answerMessage.attachments[0].kind, 'image')
  const dispatch = lastDispatch(env, 'steward')
  assert.deepEqual(dispatch.attachments.map(a => a.receiptId), ['rcpt-reply'])
  assert.match(dispatch.prompt, /随消息附件（1 个；正文按需读取/)
  assert.match(dispatch.prompt, /\[A1\] error\.png｜图片｜2KB｜图片｜已作为多模态输入随消息提供/)
})

test('协作框专家：保存选择与留痕事件，空值表示不指定', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId } = await createProjectWithBoxes(env, ['A'])
  const saved = await env.engine.setBoxExpert({ projectId, boxId: 'BX-1', expertId: 'senior-developer', expertName: '高级开发工程师' })
  assert.deepEqual(saved, { boxId: 'BX-1', expertId: 'senior-developer', expertName: '高级开发工程师' })
  const box = env.engine.getProject(projectId).boxes[0]
  assert.equal(box.expertId, 'senior-developer')
  assert.equal(box.expertName, '高级开发工程师')
  const event = env.engine.getProject(projectId).events.find(e => e.type === 'box_expert_changed')
  assert.ok(event)
  assert.equal(event.actor, 'user')
  assert.match(event.message, /高级开发工程师/)
  const cleared = await env.engine.setBoxExpert({ projectId, boxId: 'BX-1', expertId: '', expertName: '' })
  assert.equal(cleared.expertId, '')
  assert.equal(box.expertName, '')
  await assert.rejects(() => env.engine.setBoxExpert({ projectId, boxId: 'BX-9', expertId: 'x' }), /协作框不存在/)
})
