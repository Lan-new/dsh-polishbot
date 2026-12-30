#!/usr/bin/env node
/**
 * T-42: isolated end-to-end verification of the default "division &
 * orchestration work-package" mode (with R-10 ledger/alignment/overlap intact).
 * Uses tests/helpers.js createEnv (fresh temp dir, cleaned at the end).
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createEnv, createProjectWithBoxes } from '../tests/helpers.js'
import { buildRequirementPrompt } from '../host/engine.js'

const root = path.resolve(import.meta.dirname, '..')
const env = createEnv({ vcs: false })
const tempRoot = env.root
const checks = []
const report = { generatedAt: new Date().toISOString(), task: 'T-42', isolated: { tempRootInOsTmp: path.resolve(tempRoot).startsWith(path.resolve(os.tmpdir())), stateUnderTemp: env.stateFile.startsWith(tempRoot), vcsEnabled: false }, checks, cleanup: {} }
let failed = null
function pass(name, detail = '') {
  checks.push({ name, ok: true, detail })
  process.stdout.write(`  ✔ ${name}\n`)
}
try {
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B', 'C'])
  const engine = env.engine
  const project = () => engine.getProject(projectId)

  // 1) Fixed rules: division/orchestration + work-package + R-10 retained.
  await engine.submitRequirement({ projectId, text: '交付三个协作框的完整工作包' })
  const requirement1 = project().requirements.at(-1)
  const persona = engine.stewardPersonaText(projectId)
  for (const token of ['分工、排先后与交接', '不做单个协作框的内部实现规划', '不替协作框写内部步骤', '每个协作框原则上只给一个完整工作包', '同一框两件独立大事可拆两个包', '写清目标、范围、必要约束、结果层验收口径、touches 与依赖', '不写实现子步骤', '标签/里程碑/截止日/优先级等非必要字段可按需省略', '内部实现由协作框自行规划', '每个工作包完成后一次回报', '拆解前必须先调用 collab_board_overview', 'collab_read_ledger', '不能猜测其他协作框已做过什么', '必须引用具体任务号或账本', '可能重复，先看账本']) {
    assert.ok(persona.includes(token), `persona missing ${token}`)
  }
  const reqPrompt = buildRequirementPrompt({ project: project(), requirement: requirement1, pendingPlan: null })
  for (const token of ['分工/编排', '每框原则上只给一个完整工作包', '不写实现子步骤', '内部实现由协作框自行规划', '非必要字段可省', '看板默认精简', 'taskId', 'full=true', '拆解前必须先调用 collab_board_overview（toolBoardOverview）查看任务板', '并调用 collab_read_ledger 查看相关协作框账本', '不能猜测其他协作框已做过什么', '引用具体任务号或账本（协作框/文件）与文件路径', '遇到重叠校验或「可能重复，先看账本」提示时，先查看对应任务号与账本再决定']) {
    assert.ok(reqPrompt.includes(token), `requirement prompt missing ${token}`)
  }
  pass('固定规则已改为分工/编排工作包口径，R-10 任务板/账本/引用/重叠规则保留')

  // 2) Minimal work packages (non-essential fields omitted) for each box, one package per box.
  const { planId } = await engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement1.id, summary: '三个协作框各一个完整工作包',
    tasks: [
      { title: '数据层结果工作包', description: '目标：完成数据层；范围：host/data.js；必要约束：兼容旧接口；不写实现子步骤。', acceptanceCriteria: ['结果：数据层可用并通过验证'], boxId: boxes[0].boxId, touches: ['host/data.js'] },
      { title: '接口层结果工作包', description: '目标：完成接口层；范围：host/api.js；必要约束：复用既有接口。', acceptanceCriteria: ['结果：接口可调用'], boxId: boxes[1].boxId, dependencies: [1], touches: ['host/api.js'] },
      { title: '界面文档结果工作包', description: '目标：完成界面与文档；范围：docs/ui.md。', acceptanceCriteria: ['结果：说明可复现'], boxId: boxes[2].boxId, touches: ['docs/ui.md'] },
    ],
  })
  let plan = project().plans.find(item => item.id === planId)
  assert.equal(plan.tasks.length, 3)
  assert.equal(plan.tasks[0].priority, 'P1')
  assert.deepEqual(plan.tasks[0].tags, [])
  assert.equal(plan.tasks[0].deadline, null)
  assert.equal(plan.tasks[0].milestone, null)
  assert.deepEqual(plan.tasks[0].dependsOn, [])
  assert.deepEqual(plan.tasks[1].dependsOn, ['pt-1'])
  pass('proposePlan 支持最小工作包：非必要字段省略时用默认值（priority=P1、tags/deadline/milestone 空、依赖按序号）')

  await engine.confirmPlan({ projectId, planId })
  let tasks = project().tasks
  const t1 = tasks.find(task => task.title === '数据层结果工作包')
  const t2 = tasks.find(task => task.title === '接口层结果工作包')
  const t3 = tasks.find(task => task.title === '界面文档结果工作包')
  assert.equal(t1.status, 'running')
  assert.equal(t3.status, 'running')
  assert.equal(t2.status, 'todo')
  assert.deepEqual(t1.touches, ['host/data.js'])
  assert.deepEqual(t1.acceptanceCriteria, ['结果：数据层可用并通过验证'])

  // 3) Dispatch prompt is work-package framed (no step-following requirement; one report; R-10 guidance).
  const t1Dispatch = env.dispatches.find(entry => entry.role === 'box' && entry.sessionId === boxes[0].sessionId && entry.prompt.includes(`任务编号：${t1.id}`))
  assert.ok(t1Dispatch)
  for (const token of ['【AI 协作工作台 · 任务派发】', `任务编号：${t1.id}`, '工作包标题：数据层结果工作包', '影响范围（touches）：host/data.js', '交付目标与范围：', '目标：完成数据层', '必要约束：', '范围与配置约束：', '验收口径：', '1. 结果：数据层可用并通过验证', '依赖与必要上下文：', '同需求其他任务：', '协作方式与回报：', '内部实现由协作框自行规划，不要求按管家步骤执行；完成后一次回报（遇阻塞/需确认除外）。', 'collab_report_task', '保留 summary/changedFiles/artifacts/decisions', '不要默默重复做', 'outcome="needs_input" 或 "blocked"', '重复/冲突对象', '依据']) {
    assert.ok(t1Dispatch.prompt.includes(token), `dispatch prompt missing ${token}`)
  }
  for (const old of ['任务标题：', '任务描述：', '验收标准：', '执行要求：']) assert.ok(!t1Dispatch.prompt.includes(old), `dispatch prompt still has old label ${old}`)
  assert.equal(t1Dispatch.prompt.includes('\n\n\n'), false)
  pass('派发提示为工作包口径：目标/范围/约束/验收口径/touches/依赖与上下文/一次回报；旧步骤化标题已替换', `chars=${t1Dispatch.prompt.length}`)

  // 4) Seed ledger ownership for the ledger-summary context; report once → duplicate ignored → accept → writeback + auto dispatch T-2.
  await engine.updateBoxLedger({
    projectId, boxId: boxes[2].boxId, source: 't42-e2e',
    patch: { fileOwnership: [{ path: 'host/api.js', module: 'api', taskId: 'T-9', note: 'API 归属' }], decisions: ['接口契约 v1 已冻结'] },
  })
  const richReport = (label, files) => ({
    summary: `${label}完成：结果已按工作包验收口径验证。`, changedFiles: files,
    decisions: [`${label} 复用既有 helper`], interfaceChanges: [`${label} 导出结果接口`],
    artifacts: [{ title: `${label}记录`, path: 'docs/evidence/result.md' }],
  })
  await engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', ...richReport('数据层', ['host/data.js']) })
  const duplicate = await engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', summary: '重复回报' })
  assert.equal(duplicate.duplicate, true, 'each work package reports completion once; duplicate ignored')
  await engine.acceptTask({ projectId, taskId: t1.id })
  tasks = project().tasks
  assert.equal(tasks.find(task => task.id === t1.id).status, 'done')
  assert.equal(tasks.find(task => task.id === t2.id).status, 'running')
  let ledgerA = (await engine.getBoxLedger({ projectId, boxId: boxes[0].boxId })).ledger
  let entryA = ledgerA.completedTasks.filter(entry => entry.taskId === t1.id)
  assert.equal(entryA.length, 1)
  assert.equal(entryA[0].source, `accept:${t1.id}`)
  assert.deepEqual(entryA[0].changedFiles, ['host/data.js'])
  assert.deepEqual(entryA[0].decisions, ['数据层 复用既有 helper'])
  assert.ok(ledgerA.decisions.some(entry => entry.text === '数据层 复用既有 helper' && entry.taskId === t1.id && entry.source === `accept:${t1.id}`))
  const mdA = path.join(env.workspaceDir, '.collab/context/BX-1.md')
  assert.ok(fs.readFileSync(mdA, 'utf8').includes(`accept:${t1.id}`))
  pass('每个工作包一次完成回报（重复被忽略）；验收后账本写回 accept 来源/决策并同步 Markdown', `task=${t1.id}`)

  // 5) Follow-up dispatch prompt carries prerequisite/sibling/ledger context + work-package framing.
  const t2Dispatch = env.dispatches.find(dispatch => dispatch.role === 'box' && dispatch.sessionId === boxes[1].sessionId && dispatch.prompt.includes(`任务编号：${t2.id}`))
  assert.ok(t2Dispatch)
  for (const token of ['依赖与必要上下文：', '前置依赖：', `- ${t1.id}「数据层结果工作包」（done）`, '  - 回报结论：数据层完成', '  - 改动文件：host/data.js', '  - 关键决策：数据层 复用既有 helper', '  - 接口变更：数据层 导出结果接口', '同需求其他任务：', `- ${t3.id}「界面文档结果工作包」（协作框：${boxes[2].boxId}「C」）状态：running`, '相关账本摘要（与任务 touches 相关）：', '文件归属：host/api.js（模块 api）', '任务 T-9', '不要默默重复做', 'outcome="needs_input" 或 "blocked"']) {
    assert.ok(t2Dispatch.prompt.includes(token), `follow-up dispatch missing ${token}`)
  }
  pass('接续工作包派发提示含前置结果/同需求其他工作包/touches 账本摘要与重复冲突指引', `task=${t2.id} chars=${t2Dispatch.prompt.length}`)

  // 6) Finish remaining work packages and verify writebacks.
  await engine.report({ sessionId: boxes[2].sessionId, taskId: t3.id, attempt: 1, outcome: 'done', ...richReport('界面文档', ['docs/ui.md']) })
  await engine.acceptTask({ projectId, taskId: t3.id })
  await engine.report({ sessionId: boxes[1].sessionId, taskId: t2.id, attempt: 1, outcome: 'done', ...richReport('接口层', ['host/api.js']) })
  await engine.acceptTask({ projectId, taskId: t2.id })
  for (const [boxId, taskId] of [[boxes[0].boxId, t1.id], [boxes[1].boxId, t2.id], [boxes[2].boxId, t3.id]]) {
    const lg = (await engine.getBoxLedger({ projectId, boxId })).ledger
    const entry = lg.completedTasks.find(item => item.taskId === taskId)
    assert.ok(entry && entry.source === `accept:${taskId}`, `${taskId} ledger accept writeback`)
    assert.ok(lg.decisions.some(item => item.taskId === taskId && item.source === `accept:${taskId}`))
  }
  pass('三个工作包全部完成验收并各自写回账本（accept 来源 + 顶层决策）')

  // 7) Concise board default vs full/taskId retrieval; R-10 alignment/overlap preserved on a pending plan with history/ledger matches.
  await engine.submitRequirement({ projectId, text: '接口升级工作包（账本对齐/重叠回归）' })
  const requirement2 = project().requirements.at(-1)
  const { planId: plan2Id } = await engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement2.id, summary: '接口升级工作包',
    tasks: [{ title: '接口升级工作包', description: '目标：复用既有接口并升级；范围：host/api.js。', acceptanceCriteria: ['结果：旧调用兼容'], boxId: boxes[0].boxId, touches: ['host/api.js'] }],
  })
  const compact = await engine.toolBoardOverview({ sessionId: stewardSessionId })
  const full = await engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  assert.ok(JSON.stringify(compact).length < JSON.stringify(full).length / 2, 'concise board is less than half of full board')
  const compactT1 = compact.tasks.find(task => task.id === t1.id)
  assert.equal(Object.hasOwn(compactT1, 'lastReport'), false)
  assert.equal(compactT1.hasReport, true)
  assert.equal(compactT1.reportSummary.endsWith('。'), true)
  assert.deepEqual(compactT1.reportCounts, { changedFiles: 1, artifacts: 1, decisions: 1 })
  const fullT1 = full.tasks.find(task => task.id === t1.id)
  assert.equal(fullT1.lastReport.summary, '数据层完成：结果已按工作包验收口径验证。')
  assert.deepEqual(fullT1.lastReport.changedFiles, ['host/data.js'])
  const one = await engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: t2.id })
  assert.deepEqual(one.task.lastReport.changedFiles, ['host/api.js'])
  assert.equal(one.task.lastReport.artifacts[0].title, '接口层记录')
  const compactPlan = compact.pendingPlans.find(planItem => planItem.id === plan2Id)
  assert.equal(Object.hasOwn(compactPlan, 'alignment'), false)
  assert.equal(compactPlan.alignmentSummary.existingWork >= 1, true)
  assert.equal(compactPlan.alignmentSummary.fileOwnership >= 1, true)
  assert.equal(compactPlan.overlapCounts.external >= 1, true)
  const fullPlan = full.pendingPlans.find(planItem => planItem.id === plan2Id)
  assert.ok(fullPlan.alignment && fullPlan.overlapCheck && Array.isArray(fullPlan.tasks))
  const snapshot = await engine.snapshot({ projectId })
  assert.deepEqual(snapshot.project.plans.find(planItem => planItem.id === plan2Id).alignment, fullPlan.alignment)
  const overlapCheck = await engine.checkPlanOverlap({ projectId, planId: plan2Id })
  assert.ok(overlapCheck.external.length >= 1 && overlapCheck.alignment.overlaps.some(item => item.kind === 'task-history' || item.kind === 'task-ledger'))
  await assert.rejects(() => engine.confirmPlan({ projectId, planId: plan2Id }), /可能重复，先看账本/)
  await engine.confirmPlan({ projectId, planId: plan2Id, allowOverlap: true })
  assert.equal(project().plans.find(planItem => planItem.id === plan2Id).status, 'confirmed')
  const ledgerRead = await engine.toolReadLedgers({ sessionId: stewardSessionId })
  assert.equal(ledgerRead.ok, true)
  assert.equal(ledgerRead.count, 3)
  pass('看板默认精简（<全量一半）、taskId/full 按需取回；R-10 账本/对齐/重叠校验能力保留', `compactChars=${JSON.stringify(compact).length} fullChars=${JSON.stringify(full).length} singleChars=${JSON.stringify(one).length}`)

  report.isolated.tempRoot = tempRoot
  report.cleanup = { removed: false }
  // 8) Isolation/cleanup is checked in finally.
} catch (error) {
  failed = error
  report.error = { message: String(error?.message || error), stack: String(error?.stack || '') }
  process.exitCode = 1
} finally {
  try {
    fs.rmSync(tempRoot, { recursive: true, force: true })
    report.cleanup.removed = !fs.existsSync(tempRoot)
  } catch (error) {
    report.cleanup.error = String(error?.message || error)
    process.exitCode = 1
  }
  const outDir = path.join(root, 'docs', 'evidence', 't42')
  fs.mkdirSync(outDir, { recursive: true })
  report.ok = !failed && report.cleanup.removed === true && report.isolated.tempRootInOsTmp === true && report.isolated.stateUnderTemp === true
  fs.writeFileSync(path.join(outDir, 't42-e2e-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8')
  if (failed) process.stderr.write(`T-42 E2E FAILED: ${failed?.stack || failed}\n`)
  else {
    process.stdout.write(`T-42 E2E: ALL PASS (${checks.length} steps, temp data cleaned)\n`)
    process.stdout.write('report: docs/evidence/t42/t42-e2e-report.json\n')
  }
}
