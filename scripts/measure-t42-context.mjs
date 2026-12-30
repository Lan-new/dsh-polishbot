#!/usr/bin/env node
/**
 * T-42: quantitative context-size measurement for the default "division &
 * orchestration" steward mode.
 *
 * Uses a deterministic, isolated fixture (fresh temp env, cleaned at the end)
 * so the same data can be measured before and after the T-42 changes:
 *   node scripts/measure-t42-context.mjs before
 *   node scripts/measure-t42-context.mjs after
 * Writes docs/evidence/t42/<phase>-context.json and prints a summary.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes, planTask } from '../tests/helpers.js'
import { buildDispatchPrompt, buildRequirementPrompt } from '../host/engine.js'

const phase = process.argv[2] === 'before' ? 'before' : 'after'
const root = path.resolve(import.meta.dirname, '..')
const env = createEnv({ vcs: false })
const tempRoot = env.root

const longSummary = (label) => `${label}：完成核心实现并通过自检。覆盖边界输入、错误处理、日志、兼容性与回归验证，确保现有调用方不受影响；详细变更见改动文件与产物。`.repeat(2)
const longDescription = (label) => `交付目标：${label} 的完整工作包。范围包含相关模块实现、必要测试与结果验证；必要约束：保持现有接口兼容、不引入新依赖、不修改其他工作包负责的文件；不限定内部实现步骤，由承接协作框自行规划。`.repeat(1)

const report = { phase, generatedAt: new Date().toISOString(), fixture: {}, board: {}, dispatchPrompt: {}, requirementPrompt: {}, plan: {} }
try {
  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A', 'B', 'C', 'D'])
  const engine = env.engine
  const boxA = boxes[0].boxId
  const boxB = boxes[1].boxId
  const boxC = boxes[2].boxId
  const boxD = boxes[3].boxId

  // R-1: a real confirmed plan with rich reports/ledger entries.
  await engine.submitRequirement({ projectId, text: 'R-1 基础平台工作包：多协作框分工与交接' })
  const req1 = engine.getProject(projectId).requirements.at(-1)
  const { planId: plan1Id } = await engine.proposePlan({
    sessionId: stewardSessionId, requirementId: req1.id, summary: '基础平台工作包：先数据层，再接口层，再前端与回归文档',
    tasks: [
      planTask({ title: '基础数据层工作包', description: longDescription('基础数据层'), boxId: boxA, touches: ['host/base.js', 'host/shared.js', 'host/schema.js'], tags: ['core'], deadline: '2026-12-30', milestone: 'v1' }),
      planTask({ title: '服务接口层工作包', description: longDescription('服务接口层'), boxId: boxB, dependencies: [1], touches: ['host/api.js', 'host/feature.js'], tags: ['api'], deadline: '2027-01-05', milestone: 'v1' }),
      planTask({ title: '前端集成工作包', description: longDescription('前端集成'), boxId: boxC, dependencies: [2], touches: ['host/ui.js'], tags: ['ui'] }),
      planTask({ title: '回归与文档工作包', description: longDescription('回归与文档'), boxId: boxD, touches: ['docs/guide.md', 'docs/review.md'], tags: ['docs'] }),
    ],
  })
  await engine.confirmPlan({ projectId, planId: plan1Id })
  let project = engine.getProject(projectId)
  const [t1, t2, t3, t4] = project.tasks
  const richArtifacts = [
    { title: '实现记录', path: 'docs/evidence/impl.md' },
    { title: '测试输出', path: 'docs/evidence/tests.txt' },
    { title: '在线说明', url: 'https://example.test/package' },
  ]
  const richReport = (label) => ({
    summary: longSummary(label),
    changedFiles: ['host/base.js', 'host/shared.js', 'host/schema.js', 'host/api.js', 'host/feature.js', 'host/ui.js'],
    decisions: [`${label} 采用统一错误格式`, '保持现有对外接口兼容', '复用共享 helper', '不引入新运行时依赖'],
    interfaceChanges: ['新增稳定接口层导出', '补充结果对象字段'],
    artifacts: richArtifacts,
  })
  // T-1 report → accept → T-2 auto-dispatched.
  await engine.report({ sessionId: boxes[0].sessionId, taskId: t1.id, attempt: 1, outcome: 'done', ...richReport('基础数据层'), tests: ['node --test passed'] })
  await engine.acceptTask({ projectId, taskId: t1.id })
  // T-4 report → accept (richer board, sibling done).
  await engine.report({ sessionId: boxes[3].sessionId, taskId: t4.id, attempt: 1, outcome: 'done', ...richReport('回归与文档'), tests: ['ui preview passed'] })
  await engine.acceptTask({ projectId, taskId: t4.id })

  // Seed ledger file ownership/decisions for dispatch context and plan alignment.
  await engine.updateBoxLedger({
    projectId, boxId: boxA, source: 'measure',
    patch: { fileOwnership: [{ path: 'host/own.js', module: 'own', taskId: 'T-0', note: '本框归属' }] },
  })
  await engine.updateBoxLedger({
    projectId, boxId: boxC, source: 'measure',
    patch: {
      fileOwnership: [{ path: 'host/feature.js', module: 'feature', taskId: 'T-9', note: '接口归属' }],
      decisions: ['接口契约 v1 已冻结', 'host/feature.js 兼容旧调用'],
      contracts: ['结果对象字段保持稳定'],
    },
  })
  await engine.updateBoxLedger({
    projectId, boxId: boxB, source: 'measure',
    patch: {
      fileOwnership: [{ path: 'host/api.js', module: 'api', taskId: 'T-8', note: 'API 归属' }],
      openQuestions: ['host/api.js 是否需要分页？'],
      knownRisks: ['host/api.js 旧版本兼容风险'],
    },
  })

  // R-2: a pending plan whose tasks touch historical files, ledger files and each other.
  await engine.submitRequirement({ projectId, text: 'R-2 跨协作框接口升级：请按协作框分工编排工作包' })
  const req2 = engine.getProject(projectId).requirements.at(-1)
  const { planId: plan2Id } = await engine.proposePlan({
    sessionId: stewardSessionId, requirementId: req2.id,
    summary: '跨协作框接口升级：按已有实现与账本归属分工，先接口与数据，再前端接入，最后回归文档；重叠处已确认可接受。',
    tasks: [
      planTask({ title: '接口编排工作包', description: longDescription('接口编排'), boxId: boxA, touches: ['host/feature.js', 'host/base.js', 'host/shared-2.js'], dependencies: [], tags: ['api', 'core'], deadline: '2027-01-10', milestone: 'v2' }),
      planTask({ title: '服务接入工作包', description: longDescription('服务接入'), boxId: boxB, dependencies: [1], touches: ['host/api.js', 'host/feature.js'], tags: ['api'], deadline: '2027-01-15', milestone: 'v2' }),
      planTask({ title: '界面接入工作包', description: longDescription('界面接入'), boxId: boxC, dependencies: [2], touches: ['host/ui.js', 'docs/guide.md'], tags: ['ui'] }),
    ],
  })

  project = engine.getProject(projectId)
  const requirement2 = project.requirements.find(item => item.id === req2.id)
  const pendingPlan = project.plans.find(plan => plan.id === plan2Id)
  const targetTask = project.tasks.find(task => task.id === t2.id)
  const targetBox = project.boxes.find(box => box.id === targetTask.boxId)

  const boardDefault = await engine.toolBoardOverview({ sessionId: stewardSessionId })
  // Before T-42 these extra args are ignored (old full board); after T-42 they return full/one-task views.
  const boardFull = await engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  const boardTask = await engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: targetTask.id })
  const dispatchPrompt = buildDispatchPrompt({ project, task: targetTask, box: targetBox, isRetry: false, isRework: false })
  const requirementPrompt = buildRequirementPrompt({ project, requirement: requirement2, pendingPlan })
  const snapshot = await engine.snapshot({ projectId })
  const pendingSnapshot = snapshot.project.plans.find(plan => plan.id === plan2Id)

  const size = text => ({ chars: text.length, bytes: Buffer.byteLength(text, 'utf8') })
  const json = value => JSON.stringify(value)
  const boardDefaultJson = json(boardDefault)
  const boardFullJson = json(boardFull)
  const boardTaskJson = json(boardTask)
  report.fixture = {
    boxes: project.boxes.length,
    tasks: project.tasks.length,
    doneReports: project.tasks.filter(task => task.lastReport).length,
    pendingPlans: project.plans.filter(plan => plan.status === 'pending').length,
    targetTaskId: targetTask.id,
    targetBoxId: targetBox.id,
    pendingPlanId: plan2Id,
    reportsRich: true,
    ledgerEntries: project.boxes.reduce((sum, box) => sum + (box.ledger?.fileOwnership?.length || 0) + (box.ledger?.decisions?.length || 0) + (box.ledger?.completedTasks?.length || 0), 0),
  }
  report.board = {
    default: { ...size(boardDefaultJson), tasksHaveFullLastReport: Object.hasOwn(boardDefault.tasks[0] || {}, 'lastReport'), taskCount: boardDefault.tasks.length, pendingPlanKeys: Object.keys(boardDefault.pendingPlans?.[0] || {}) },
    full: { ...size(boardFullJson), tasksHaveFullLastReport: Object.hasOwn(boardFull.tasks[0] || {}, 'lastReport'), pendingPlanKeys: Object.keys(boardFull.pendingPlans?.[0] || {}) },
    singleTask: { ...size(boardTaskJson), keys: Object.keys(boardTask || {}) },
    defaultTasks: size(json(boardDefault.tasks)),
    defaultPendingPlans: size(json(boardDefault.pendingPlans)),
    fullTasks: size(json(boardFull.tasks)),
    fullPendingPlans: size(json(boardFull.pendingPlans)),
  }
  report.dispatchPrompt = { ...size(dispatchPrompt), lines: dispatchPrompt.split('\n').length }
  report.requirementPrompt = { ...size(requirementPrompt), lines: requirementPrompt.split('\n').length }
  report.plan = {
    snapshotPendingPlan: size(json(pendingSnapshot)),
    alignment: size(json(pendingSnapshot.alignment || null)),
    overlapCheck: size(json(pendingSnapshot.overlapCheck || null)),
    pendingTasks: size(json(pendingSnapshot.tasks)),
  }
  // Small samples (first 600 chars) to make before/after framing auditable.
  report.samples = {
    boardDefaultHead: boardDefaultJson.slice(0, 700),
    boardTaskHead: boardTaskJson.slice(0, 500),
    dispatchHead: dispatchPrompt.slice(0, 700),
    requirementHead: requirementPrompt.slice(0, 700),
  }
  const outDir = path.join(root, 'docs', 'evidence', 't42')
  fs.mkdirSync(outDir, { recursive: true })
  const outFile = path.join(outDir, `${phase}-context.json`)
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n', 'utf8')
  console.log(`T-42 context [${phase}] -> ${path.relative(root, outFile)}`)
  console.log(`  board default: ${report.board.default.chars} chars / ${report.board.default.bytes} bytes (full ${report.board.full.chars}/${report.board.full.bytes}, singleTask ${report.board.singleTask.chars}/${report.board.singleTask.bytes})`)
  console.log(`  dispatch prompt: ${report.dispatchPrompt.chars} chars / ${report.dispatchPrompt.bytes} bytes`)
  console.log(`  requirement prompt: ${report.requirementPrompt.chars} chars / ${report.requirementPrompt.bytes} bytes`)
  console.log(`  pending plan snapshot: ${report.plan.snapshotPendingPlan.chars} chars (alignment ${report.plan.alignment.chars})`)
} catch (error) {
  console.error(`T-42 context measurement [${phase}] FAILED:`, error?.stack || error)
  process.exitCode = 1
} finally {
  try { fs.rmSync(tempRoot, { recursive: true, force: true }) } catch { /* ignore */ }
}
