import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { DEFAULT_PERSONA, buildRequirementPrompt, buildDispatchPrompt, defaultProjectConfig } from '../host/engine.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}

test('T-42 默认分工/编排规则：管家只做分工排期与交接，工作包完整但非必要字段可省；R-10 规则保留、无模式开关', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  assert.equal(boxes.length, 2)
  const personaPatterns = [
    /分工、排先后与交接/,
    /不做单个协作框的内部实现规划/,
    /不替协作框写内部步骤/,
    /只决定由哪些协作框负责什么、谁先谁后与交接/,
    /每个协作框原则上只给一个完整工作包/,
    /同一框两件独立大事可拆两个包/,
    /写清目标、范围、必要约束、结果层验收口径、touches 与依赖/,
    /不写实现子步骤/,
    /标签\/里程碑\/截止日\/优先级等非必要字段可按需省略/,
    /内部实现由协作框自行规划/,
    /每个工作包完成后一次回报/,
  ]
  for (const pattern of personaPatterns) assert.match(DEFAULT_PERSONA, pattern)
  // R-10 rules are retained in the fixed persona.
  for (const pattern of [/拆解前必须先调用 collab_board_overview/, /toolBoardOverview/, /collab_read_ledger/, /不能猜测其他协作框已做过什么/, /涉及已有代码或文件时，必须引用具体任务号或账本/, /可能重复，先看账本/, /先查看对应任务号与账本再决定/]) {
    assert.match(DEFAULT_PERSONA, pattern)
  }
  assert.match(DEFAULT_PERSONA, /看板默认精简.*taskId.*full=true/)

  // Fixed rules survive a custom project persona; old default (sub-step / single-box) framing is replaced.
  await env.engine.updateProject({ projectId, patch: { config: { steward: { persona: '专属偏好：简洁汇报。' } } } })
  const persona = env.engine.stewardPersonaText(projectId)
  assert.match(persona, /专属偏好：简洁汇报。/)
  for (const pattern of personaPatterns) assert.match(persona, pattern)
  assert.ok(!DEFAULT_PERSONA.includes('先澄清再拆解，按协作框分工派发任务'))
  assert.ok(!DEFAULT_PERSONA.includes('每条任务给出 title、description'))

  const reqPrompt = buildRequirementPrompt({ project: env.engine.getProject(projectId), requirement: { id: 'R-1', title: 't', text: '需求' } })
  for (const pattern of [/分工\/编排/, /每框原则上只给一个完整工作包/, /同框两件独立大事可拆两包/, /不写实现子步骤/, /内部实现由协作框自行规划/, /结果层验收口径/, /touches 与依赖/, /非必要字段可省/, /priority 默认 P1/, /dependencies\/touches 默认 \[\]/, /看板默认精简/, /taskId/, /full=true/, /拆解前必须先调用 collab_board_overview（toolBoardOverview）查看任务板/, /并调用 collab_read_ledger 查看相关协作框账本/, /不能猜测其他协作框已做过什么/, /引用具体任务号或账本（协作框\/文件）与文件路径/, /遇到重叠校验或「可能重复，先看账本」提示时，先查看对应任务号与账本再决定/]) {
    assert.match(reqPrompt, pattern)
  }
  assert.ok(!reqPrompt.includes('拆解要求：每条任务给出 title、description'))
  assert.match(reqPrompt, /只能把任务建议给/)

  // No mode switch is introduced; default behavior is replaced in place.
  const defaults = defaultProjectConfig()
  assert.deepEqual(Object.keys(defaults.steward).sort(), ['canWriteProjectFiles', 'model', 'permissionPreset', 'persona', 'provider'])
  assert.equal(Object.hasOwn(defaults, 'mode'), false)
  assert.equal(Object.hasOwn(defaults.steward, 'mode'), false)
  assert.equal('mode' in env.engine.getProject(projectId).config.steward, false)
})

test('T-42 工作包口径派发提示：目标/范围/约束/验收口径/依赖上下文/一次回报，缺省无空段落', () => {
  const project = {
    name: 'P', workspaceDir: 'C:/p',
    config: { vcs: { enabled: false }, integrationBranch: 'steward/integration' },
    boxes: [{ id: 'BX-1', name: '框' }], tasks: [],
  }
  const task = {
    id: 'T-1', title: '完整工作包', dispatchCount: 1, priority: 'P1',
    description: '交付目标：完成甲模块；范围：host/a.js；必要约束：不破坏既有接口。',
    acceptanceCriteria: ['结果 A 可验证', '结果 B 可验证'], dependencies: [], touches: ['host/a.js'],
  }
  const prompt = buildDispatchPrompt({ project, task, box: project.boxes[0] })
  for (const expected of [
    '【AI 协作工作台 · 任务派发】', '任务编号：T-1', '工作包标题：完整工作包',
    '影响范围（touches）：host/a.js', '交付目标与范围：', '交付目标：完成甲模块；范围：host/a.js；必要约束：不破坏既有接口。',
    '必要约束：', '范围与配置约束：', '验收口径：', '1. 结果 A 可验证', '2. 结果 B 可验证', '协作方式与回报：',
    '内部实现由协作框自行规划，不要求按管家步骤执行；完成后一次回报（遇阻塞/需确认除外）。',
    'collab_report_task', '保留 summary/changedFiles/artifacts/decisions（及 tests/question）供账本与验收',
    '不要默默重复做', 'outcome="needs_input" 或 "blocked"', '重复/冲突对象', '依据', '不要伪造完成',
  ]) assert.ok(prompt.includes(expected), `dispatch prompt missing: ${expected}`)
  // Old step-oriented headings are gone; missing optional context produces no empty sections.
  for (const old of ['任务标题：', '任务描述：', '验收标准：', '执行要求：', '依赖与必要上下文：', '前置依赖：', '同需求其他任务：', '相关账本摘要']) {
    assert.ok(!prompt.includes(old), `dispatch prompt should not contain: ${old}`)
  }
  assert.equal(prompt.includes('\n\n\n'), false)
  assert.match(prompt, /重复\/冲突/)
  assert.ok(prompt.includes('outcome="done" | "failed" | "blocked" | "needs_input"'))
  assert.ok(!prompt.includes('outcome="duplicate"'))

  // Context wrapper only appears when prerequisite / sibling / ledger context exists.
  const depProject = {
    ...project,
    tasks: [
      { id: 'T-0', title: '前置工作包', status: 'done', boxId: 'BX-1', lastReport: { summary: '完成前置', changedFiles: ['host/a.js'], decisions: ['复用 helper'], interfaceChanges: ['接口 v1'] } },
      { ...task, dependencies: ['T-0'], requirementId: 'R-1' },
      { id: 'T-2', title: '同需求另一工作包', status: 'todo', boxId: 'BX-1', requirementId: 'R-1' },
    ],
  }
  const withContext = buildDispatchPrompt({ project: depProject, task: depProject.tasks[1], box: project.boxes[0] })
  assert.ok(withContext.includes('依赖与必要上下文：'))
  assert.ok(withContext.includes('前置依赖：'))
  assert.ok(withContext.includes('- T-0「前置工作包」（done）'))
  assert.ok(withContext.includes('  - 回报结论：完成前置'))
  assert.ok(withContext.includes('  - 改动文件：host/a.js'))
  assert.ok(withContext.includes('  - 关键决策：复用 helper'))
  assert.ok(withContext.includes('  - 接口变更：接口 v1'))
  assert.ok(withContext.includes('同需求其他任务：'))
  assert.ok(withContext.includes('- T-2「同需求另一工作包」（协作框：BX-1「框」）状态：todo'))
  assert.equal(withContext.includes('\n\n\n'), false)
})

test('T-42 管家看板精简与按需取回：默认不塞完整回报/方案对齐，taskId/full 仍保留 R-10 完整能力', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  const longSummary = '完成基础模块并验证边界：' + '结果摘要'.repeat(40)
  const history = await env.engine.addManualTask({
    projectId, title: '历史工作包', description: 'd', acceptanceCriteria: ['a'], boxId: boxes[0].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches: [],
  })
  await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: history.taskId, attempt: 1, outcome: 'done',
    summary: longSummary, changedFiles: ['host/base.js', 'host/feature.js', 'host/api.js', 'host/ui.js'],
    decisions: ['决策一', '决策二', '决策三'], interfaceChanges: ['接口一'],
    artifacts: [{ title: '记录', path: 'docs/impl.md' }, { title: '测试', path: 'docs/tests.txt' }],
  })
  await env.engine.acceptTask({ projectId, taskId: history.taskId })
  await env.engine.updateBoxLedger({
    projectId, boxId: boxes[1].boxId, source: 'test',
    patch: {
      fileOwnership: [{ path: 'host/feature.js', module: 'feature', taskId: 'T-9', note: '接口归属' }],
      decisions: ['接口契约已冻结'],
    },
  })
  await env.engine.submitRequirement({ projectId, text: 'T-42 看板精简与取回' })
  const requirement = env.engine.getProject(projectId).requirements.at(-1)
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement.id, summary: '两条工作包',
    tasks: [
      planTask({ title: '接口工作包', description: '目标与范围甲', acceptanceCriteria: ['结果甲'], boxId: boxes[0].boxId, touches: ['host/feature.js', 'host/shared.js'] }),
      planTask({ title: '接入工作包', description: '目标与范围乙', acceptanceCriteria: ['结果乙'], boxId: boxes[1].boxId, touches: ['host/shared.js'] }),
    ],
  })

  const compact = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  const full = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  assert.ok(JSON.stringify(compact).length < JSON.stringify(full).length / 2, 'default board must be substantially smaller than full board')
  assert.equal(compact.hint.includes('taskId'), true)
  assert.equal(compact.hint.includes('full=true'), true)
  const cTask = compact.tasks.find(task => task.id === history.taskId)
  assert.equal(Object.hasOwn(cTask, 'lastReport'), false)
  assert.equal(cTask.hasReport, true)
  assert.equal(cTask.reportSummary.endsWith('…'), true)
  assert.equal(cTask.reportSummary.length <= 121, true)
  assert.deepEqual(cTask.reportCounts, { changedFiles: 4, artifacts: 2, decisions: 3 })
  const fTask = full.tasks.find(task => task.id === history.taskId)
  assert.equal(fTask.lastReport.summary, longSummary)
  assert.deepEqual(fTask.lastReport.changedFiles, ['host/base.js', 'host/feature.js', 'host/api.js', 'host/ui.js'])
  assert.deepEqual(fTask.lastReport.decisions, ['决策一', '决策二', '决策三'])
  assert.equal(fTask.lastReport.artifacts.length, 2)

  const cPlan = compact.pendingPlans.find(plan => plan.id === planId)
  assert.equal(cPlan.taskCount, 2)
  assert.deepEqual(cPlan.tasks.map(task => Object.keys(task).sort()), [['boxId', 'dependsOn', 'key', 'title', 'touches'], ['boxId', 'dependsOn', 'key', 'title', 'touches']])
  assert.equal(Object.hasOwn(cPlan, 'alignment'), false)
  assert.equal(Object.hasOwn(cPlan, 'overlapCheck'), false)
  assert.equal(cPlan.overlapCounts.internal, 1)
  assert.ok(cPlan.overlapCounts.external >= 1)
  assert.ok(cPlan.alignmentSummary.existingWork >= 1)
  assert.ok(cPlan.alignmentSummary.fileOwnership >= 1)
  assert.ok(cPlan.alignmentSummary.dedupeNotes >= 1)
  assert.ok(cPlan.alignmentSummary.overlaps >= 1)

  const fPlan = full.pendingPlans.find(plan => plan.id === planId)
  assert.ok(fPlan.alignment && fPlan.overlapCheck)
  assert.equal(fPlan.overlapCheck.internal.length, cPlan.overlapCounts.internal)
  assert.equal(fPlan.overlapCheck.external.length, cPlan.overlapCounts.external)
  assert.equal(fPlan.alignment.ledgerMatches.length, cPlan.alignmentSummary.existingWork)
  assert.equal(fPlan.alignment.fileOwnership.length, cPlan.alignmentSummary.fileOwnership)
  assert.equal(fPlan.alignment.dedupeNotes.length, cPlan.alignmentSummary.dedupeNotes)
  assert.equal(fPlan.alignment.overlaps.length, cPlan.alignmentSummary.overlaps)
  assert.ok(fPlan.tasks.every(task => task.description && task.acceptanceCriteria && task.touches))
  const snapshot = await env.engine.snapshot({ projectId })
  assert.deepEqual(snapshot.project.plans.find(plan => plan.id === planId).alignment, fPlan.alignment, 'full board alignment still equals snapshot alignment')

  // On-demand full task report; state untouched.
  const one = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: history.taskId })
  assert.deepEqual(one.task.lastReport, fTask.lastReport)
  await assert.rejects(() => env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: 'T-404' }), /任务不存在/)

  // R-10 capabilities remain: overlap check + ledger read/writeback (accept entry + decisions).
  const overlap = await env.engine.checkPlanOverlap({ projectId, planId })
  assert.equal(overlap.internal.length, 1)
  assert.ok(overlap.external.length >= 1)
  assert.ok(overlap.alignment && overlap.alignment.overlaps.length >= 1)
  const read = await env.engine.toolReadLedgers({ sessionId: stewardSessionId })
  assert.equal(read.ok, true)
  assert.equal(read.count, 2)
  const boxALedger = read.ledgers.find(entry => entry.boxId === boxes[0].boxId).ledger
  assert.ok(boxALedger.completedTasks.some(entry => entry.taskId === history.taskId && entry.source === `accept:${history.taskId}`))
  assert.ok(boxALedger.decisions.some(entry => entry.text === '决策一' && entry.taskId === history.taskId))
  assert.equal(env.engine.getProject(projectId).tasks.find(task => task.id === history.taskId).lastReport.summary, longSummary, 'board reads never mutate stored state')
})

test('T-42 非必要字段可省 + 每工作包一次完成回报：最小工作包创建/确认/回报/验收与账本写回', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  await env.engine.submitRequirement({ projectId, text: '最小工作包' })
  const requirement = env.engine.getProject(projectId).requirements.at(-1)
  // Only title/description/acceptanceCriteria/boxId: priority/dependencies/tags/deadline/milestone/touches omitted.
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement.id, summary: '最小工作包',
    tasks: [{ title: '最小工作包', description: '目标、范围与必要约束', acceptanceCriteria: ['结果可验证'], boxId: boxes[0].boxId }],
  })
  let plan = env.engine.getProject(projectId).plans.find(item => item.id === planId)
  assert.equal(plan.tasks.length, 1)
  assert.equal(plan.tasks[0].priority, 'P1')
  assert.deepEqual(plan.tasks[0].tags, [])
  assert.equal(plan.tasks[0].deadline, null)
  assert.equal(plan.tasks[0].milestone, null)
  assert.deepEqual(plan.tasks[0].touches, [])
  assert.deepEqual(plan.tasks[0].dependsOn, [])
  await env.engine.confirmPlan({ projectId, planId })
  const project = env.engine.getProject(projectId)
  const task = project.tasks.find(item => item.origin === 'plan')
  assert.ok(task)
  assert.equal(task.status, 'running')
  assert.equal(task.priority, 'P1')
  assert.deepEqual(task.touches, [])
  assert.deepEqual(task.dependencies, [])

  // One completion report; duplicate is ignored and ledger has exactly one completedTasks entry with all report fields.
  await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done',
    summary: '工作包完成', changedFiles: ['host/out.js'], decisions: ['D1'], interfaceChanges: ['I1'],
    artifacts: [{ title: '结果', path: 'docs/out.md' }],
  })
  const dup = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done', summary: '重复回报' })
  assert.equal(dup.duplicate, true)
  let ledger = await env.engine.getBoxLedger({ projectId, boxId: boxes[0].boxId })
  let entries = ledger.ledger.completedTasks.filter(entry => entry.taskId === task.id)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].source, `report:${task.id}`)
  assert.equal(entries[0].summary, '工作包完成')
  assert.deepEqual(entries[0].changedFiles, ['host/out.js'])
  assert.deepEqual(entries[0].decisions, ['D1'])
  assert.deepEqual(entries[0].interfaceChanges, ['I1'])
  assert.equal(entries[0].artifacts.length, 1)

  await env.engine.acceptTask({ projectId, taskId: task.id })
  ledger = await env.engine.getBoxLedger({ projectId, boxId: boxes[0].boxId })
  entries = ledger.ledger.completedTasks.filter(entry => entry.taskId === task.id)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].source, `accept:${task.id}`)
  assert.equal(entries[0].summary, '工作包完成')
  assert.deepEqual(entries[0].changedFiles, ['host/out.js'])
  assert.ok(ledger.ledger.decisions.some(entry => entry.text === 'D1' && entry.taskId === task.id && entry.source === `accept:${task.id}`))

  // Steward can retrieve the full report by taskId while default board stays concise.
  const compact = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  const compactTask = compact.tasks.find(item => item.id === task.id)
  assert.equal(compactTask.hasReport, true)
  assert.equal(compactTask.reportSummary, '工作包完成')
  assert.deepEqual(compactTask.reportCounts, { changedFiles: 1, artifacts: 1, decisions: 1 })
  const one = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: task.id })
  assert.equal(one.task.lastReport.summary, '工作包完成')
  assert.deepEqual(one.task.lastReport.changedFiles, ['host/out.js'])
  assert.deepEqual(one.task.lastReport.decisions, ['D1'])
  assert.equal(one.task.lastReport.artifacts[0].title, '结果')
})
