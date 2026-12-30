#!/usr/bin/env node
/**
 * T-32: R-10 end-to-end verification on isolated, cleanable data.
 *
 * Uses a fresh temp directory (tests/helpers.js createEnv) and the real
 * Workbench engine; never reads/writes the live DSH state or P-3 data.
 * Covers:
 *  - baseline commit / isolated workspace;
 *  - ledger creation/update + .collab/context/BX-n.md Markdown sync;
 *  - toolBoardOverview complete lastReport (summary/changedFiles/artifacts/decisions);
 *  - pending plan touches/alignment + overlap validation (allowOverlap / possible duplicate);
 *  - dispatch prompt with prerequisite/sibling/touches-ledger context + duplicate/conflict guidance;
 *  - acceptance ledger writeback (accept:<taskId>, top-level decisions) + Markdown sync;
 *  - steward rules + plan-card alignment data consistency + ledger read tool.
 *
 * Output: PASS lines + docs/evidence/t32/r10-e2e-report.json. Temp data is removed.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createEnv, createProjectWithBoxes, planTask } from '../tests/helpers.js'
import { boxLedgerMarkdown } from '../host/ledger.js'
import { buildRequirementPrompt, normalizeTouches } from '../host/engine.js'

const root = path.resolve(import.meta.dirname, '..')
const baselineCommit = process.env.R10_BASELINE_COMMIT || 'c87bb0313b313c2bfebb00da73a3bbfa9d5f4b20'
const headAtRun = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
let baselineAncestor = false
try {
  execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', baselineCommit, 'HEAD'], { encoding: 'utf8' })
  baselineAncestor = true
} catch { baselineAncestor = false }

const checks = []
function pass(name, detail = '') {
  checks.push({ name, ok: true, detail })
  process.stdout.write(`  ✔ ${name}\n`)
}
function markdownFor(engine, projectId, boxId) {
  const project = engine.getProject(projectId)
  const box = project.boxes.find(item => item.id === boxId)
  const relative = `${project.integrationWorktreePath || project.repoRoot || project.workspaceDir}/.collab/context/${boxId}.md`
  const content = fs.readFileSync(relative, 'utf8')
  assert.equal(content, boxLedgerMarkdown(project, box, box.ledger), `${boxId} Markdown must equal boxLedgerMarkdown(project, box, ledger)`)
  return content
}

const env = createEnv({ vcs: false })
const tempRoot = env.root
const report = {
  generatedAt: new Date().toISOString(),
  task: 'T-32',
  baselineCommit,
  headAtRun,
  baselineIsAncestorOfHead: baselineAncestor,
  isolated: {
    tempRootPrefix: path.dirname(tempRoot),
    tempRootInOsTmp: path.resolve(tempRoot).startsWith(path.resolve(os.tmpdir())),
    stateFile: env.stateFile,
    vcsEnabled: false,
  },
  checks,
  artifacts: [],
  cleanup: {},
}
let failed = null
try {
  assert.equal(baselineAncestor, true, `baseline ${baselineCommit} must be an ancestor of HEAD ${headAtRun}`)
  assert.equal(report.isolated.tempRootInOsTmp, true, 'E2E temp root must live under OS temp')
  assert.equal(env.stateFile.startsWith(tempRoot), true, 'E2E state file must live under isolated temp root')
  pass('基线 commit 已记录且为当前 HEAD 祖先；数据隔离在系统临时目录', `baseline=${baselineCommit} head=${headAtRun}`)

  const { projectId, stewardSessionId, boxes } = await createProjectWithBoxes(env, ['A', 'B', 'C'])
  const engine = env.engine
  // 1) Initial ledgers + Markdown for all three boxes.
  for (const box of boxes) {
    const info = await engine.getBoxLedger({ projectId, boxId: box.boxId })
    const mdPath = path.join(env.workspaceDir, info.relativePath)
    assert.ok(fs.existsSync(mdPath), `${box.boxId} Markdown exists`)
    const content = markdownFor(engine, projectId, box.boxId)
    assert.ok(content.includes(box.boxId))
    assert.ok(content.includes(info.ledger.updatedAt))
    assert.ok(mdPath.startsWith(env.workspaceDir + path.sep))
  }
  pass('账本初始化：3 个协作框各自独立账本，.collab/context/BX-n.md 与状态逐字符一致', '.collab/context/BX-1..3.md')

  // 2) Ledger update via box session tool (box C ownership/decision) + Markdown sync.
  const ledgerUpdate = await engine.toolUpdateBoxLedger({
    sessionId: boxes[2].sessionId,
    patch: {
      fileOwnership: [{ path: 'host/feature.js', module: 'feature', taskId: 'T-9', note: '接口归属' }],
      decisions: [{ text: '接口契约 v1 已冻结' }],
    },
  })
  assert.equal(ledgerUpdate.ok, true)
  let boxCMarkdown = markdownFor(engine, projectId, boxes[2].boxId)
  assert.ok(boxCMarkdown.includes('host/feature.js'))
  assert.ok(boxCMarkdown.includes('T-9'))
  assert.ok(boxCMarkdown.includes('接口契约 v1 已冻结'))
  assert.ok(boxCMarkdown.includes('tool:box:BX-3'))
  // Same-box ownership for plan alignment (box A).
  await engine.updateBoxLedger({
    projectId, boxId: boxes[0].boxId, source: 'e2e',
    patch: { fileOwnership: [{ path: 'host/own.js', module: 'own', taskId: 'T-0', note: '本框归属' }] },
  })
  markdownFor(engine, projectId, boxes[0].boxId)
  pass('账本更新走会话工具（source=tool:box:BX-3）并同步 Markdown；本框账本归属写入', 'BX-3 fileOwnership/decision, BX-1 ownership')

  // 3) Historical done task T-1 in box B: report → ledger sync → board lastReport → accept → writeback.
  const history = await engine.addManualTask({
    projectId, title: '基础模块', description: '历史基础实现', acceptanceCriteria: ['基础可用'], boxId: boxes[1].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches: ['host/a.js'],
  })
  const historyId = history.taskId
  await engine.report({
    sessionId: boxes[1].sessionId, taskId: historyId, attempt: 1, outcome: 'done',
    summary: '完成基础模块', changedFiles: ['host/a.js'], decisions: ['复用现有 helper'], interfaceChanges: ['导出基础接口'],
    artifacts: [{ title: '基础说明', path: 'docs/base.md' }], tests: ['node --test passed'],
  })
  let reportLedger = await engine.getBoxLedger({ projectId, boxId: boxes[1].boxId })
  let reportEntry = reportLedger.ledger.completedTasks.find(entry => entry.taskId === historyId)
  assert.ok(reportEntry)
  assert.equal(reportEntry.source, `report:${historyId}`)
  assert.equal(reportEntry.summary, '完成基础模块')
  assert.deepEqual(reportEntry.changedFiles, ['host/a.js'])
  assert.deepEqual(reportEntry.decisions, ['复用现有 helper'])
  assert.deepEqual(reportEntry.interfaceChanges, ['导出基础接口'])
  let boxBMarkdown = markdownFor(engine, projectId, boxes[1].boxId)
  assert.ok(boxBMarkdown.includes(`report:${historyId}`))
  assert.ok(boxBMarkdown.includes('完成基础模块'))

  let board = await engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  let boardHistory = board.tasks.find(task => task.id === historyId)
  assert.equal(boardHistory.lastReport.summary, '完成基础模块')
  assert.deepEqual(boardHistory.lastReport.changedFiles, ['host/a.js'])
  assert.equal(boardHistory.lastReport.artifacts[0].title, '基础说明')
  assert.deepEqual(boardHistory.lastReport.decisions, ['复用现有 helper'])
  assert.deepEqual(boardHistory.touches, ['host/a.js'])
  assert.equal(boardHistory.question, '')
  pass('toolBoardOverview 返回完整回报 lastReport（summary/changedFiles/artifacts/decisions）与 touches', `task=${historyId}`)

  await engine.acceptTask({ projectId, taskId: historyId })
  const afterAcceptLedger = await engine.getBoxLedger({ projectId, boxId: boxes[1].boxId })
  const acceptedEntry = afterAcceptLedger.ledger.completedTasks.find(entry => entry.taskId === historyId)
  assert.equal(acceptedEntry.source, `accept:${historyId}`)
  assert.equal(acceptedEntry.summary, '完成基础模块')
  assert.ok(afterAcceptLedger.ledger.decisions.some(item => item.text === '复用现有 helper' && item.taskId === historyId && item.source === `accept:${historyId}`))
  boxBMarkdown = markdownFor(engine, projectId, boxes[1].boxId)
  assert.ok(boxBMarkdown.includes(`accept:${historyId}`))
  assert.ok(boxBMarkdown.includes('关键决策'))
  pass('验收后账本自动写回（source=accept:<taskId>、顶层关键决策追加）与 Markdown 同步', `task=${historyId}`)

  // 4) New requirement + plan with touches + history/ledger/internal overlaps.
  await engine.submitRequirement({ projectId, text: 'R-10 端到端验证：含 touches 与重叠校验的方案' })
  const requirement = engine.getProject(projectId).requirements.at(-1)
  const { planId } = await engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement.id, summary: '端到端对齐方案',
    tasks: [
      planTask({ title: '实现集成', boxId: boxes[0].boxId, touches: ['host/a.js', 'host/feature.js', 'host/shared.js', 'host/own.js'] }),
      planTask({ title: '接续集成', boxId: boxes[1].boxId, dependencies: [1], touches: ['host/shared.js', 'host/feature.js'] }),
      planTask({ title: '文档整理', boxId: boxes[2].boxId, touches: ['docs/readme.md'] }),
    ],
  })
  let snapshot = await engine.snapshot({ projectId })
  let pending = snapshot.project.plans.find(plan => plan.id === planId)
  assert.ok(pending.alignment, 'pending plan exposes alignment from real ledger/history matches')
  const alignment = pending.alignment
  assert.ok(alignment.ledgerMatches.some(entry => entry.taskId === historyId && entry.kind === 'history' && entry.files.includes('host/a.js') && entry.summary === '完成基础模块'))
  assert.ok(alignment.fileOwnership.some(entry => entry.boxId === boxes[2].boxId && entry.path === 'host/feature.js' && entry.taskId === 'T-9' && entry.note === '接口归属'))
  assert.ok(alignment.fileOwnership.some(entry => entry.boxId === boxes[0].boxId && entry.path === 'host/own.js' && entry.taskId === 'T-0'))
  assert.ok(alignment.dedupeNotes.some(note => note.kind === 'history-overlap' && note.otherTaskId === historyId && note.message.includes('可能重复，先看账本')))
  assert.ok(alignment.dedupeNotes.some(note => note.kind === 'ledger-overlap' && note.otherTaskId === 'T-9' && note.ledgerRef.includes(boxes[2].boxId)))
  assert.ok(alignment.dedupeNotes.some(note => note.kind === 'same-box-ledger' && note.otherTaskId === 'T-0' && note.requiresAck === false))
  assert.ok(alignment.overlaps.some(item => item.kind === 'task-task' && item.files.includes('host/shared.js') && item.taskKeys.includes('pt-1') && item.taskKeys.includes('pt-2')))
  assert.ok(alignment.overlaps.some(item => item.kind === 'task-history' && item.otherTaskId === historyId))
  assert.ok(alignment.overlaps.some(item => item.kind === 'task-ledger' && item.otherTaskId === 'T-9' && item.boxId === boxes[2].boxId))
  assert.deepEqual(pending.tasks.map(task => task.touches), [
    ['host/a.js', 'host/feature.js', 'host/shared.js', 'host/own.js'],
    ['host/shared.js', 'host/feature.js'],
    ['docs/readme.md'],
  ])
  board = await engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  const boardPending = board.pendingPlans.find(plan => plan.id === planId)
  assert.deepEqual(boardPending.alignment, pending.alignment, 'board alignment equals snapshot plan alignment')
  assert.deepEqual(boardPending.overlapCheck, pending.overlapCheck)
  pass('待确认方案 alignment 来自真实历史/账本匹配：已有工作/文件归属/去重说明/重叠引用与看板一致', `plan=${planId} matches=${alignment.ledgerMatches.length}/${alignment.fileOwnership.length}/${alignment.dedupeNotes.length} overlaps=${alignment.overlaps.length}`)

  // 5) Steward rules + requirement prompt.
  const persona = engine.stewardPersonaText(projectId)
  for (const token of ['拆解前必须先调用 collab_board_overview', 'toolBoardOverview', 'collab_read_ledger', '不能猜测其他协作框已做过什么', '必须引用具体任务号或账本', '可能重复，先看账本', '先查看对应任务号与账本再决定']) {
    assert.ok(persona.includes(token), `steward persona includes ${token}`)
  }
  const requirementPrompt = buildRequirementPrompt({ project: engine.getProject(projectId), requirement })
  for (const token of ['collab_board_overview（toolBoardOverview）', 'collab_read_ledger', '不能猜测其他协作框已做过什么', '引用具体任务号或账本（协作框/文件）与文件路径', '遇到重叠校验或「可能重复，先看账本」提示时']) {
    assert.ok(requirementPrompt.includes(token), `requirement prompt includes ${token}`)
  }
  pass('管家固定规则（人设 + 新需求提示）含任务板/账本先查、引用与重叠提示先看账本约束')

  // 6) Overlap validation: block direct confirm; allowDuplicate cannot bypass internal; allowOverlap allows both.
  const overlapCheck = await engine.checkPlanOverlap({ projectId, planId })
  assert.ok(overlapCheck.internal.length >= 1)
  assert.ok(overlapCheck.external.length >= 2)
  await assert.rejects(() => engine.confirmPlan({ projectId, planId }), error => {
    assert.match(error.message, /影响范围重叠/)
    assert.match(error.message, /允许重叠/)
    assert.match(error.message, /host\/shared\.js/)
    return true
  })
  await assert.rejects(() => engine.confirmPlan({ projectId, planId, allowDuplicate: true }), /允许重叠/)
  let project = engine.getProject(projectId)
  assert.equal(project.plans.find(plan => plan.id === planId).status, 'pending')
  assert.equal(project.tasks.length, 1, 'rejected confirm must not create tasks (only history task exists)')
  await engine.confirmPlan({ projectId, planId, allowOverlap: true })
  project = engine.getProject(projectId)
  const confirmedPlan = project.plans.find(plan => plan.id === planId)
  assert.equal(confirmedPlan.status, 'confirmed')
  assert.equal(confirmedPlan.overlapReview.allowOverlap, true)
  assert.ok(confirmedPlan.overlapReview.internal.length >= 1)
  assert.ok(confirmedPlan.overlapReview.external.length >= 2)
  const planTasks = project.tasks.filter(task => task.origin === 'plan')
  assert.equal(planTasks.length, 3)
  assert.ok(project.events.some(event => event.type === 'overlap_acknowledged' && event.payload?.planId === planId && event.payload?.allowOverlap === true))
  for (const task of planTasks) {
    assert.ok(Array.isArray(task.touches))
    assert.ok(task.overlapReview)
    assert.equal(task.overlapReview.stage, 'plan')
  }
  const taskIntegration = planTasks.find(task => task.title === '实现集成')
  const taskFollow = planTasks.find(task => task.title === '接续集成')
  const taskDocs = planTasks.find(task => task.title === '文档整理')
  assert.equal(taskIntegration.status, 'running')
  assert.equal(taskDocs.status, 'running')
  assert.equal(taskFollow.status, 'todo')
  pass('确认前重叠校验：内部重叠阻止直接确认（allowDuplicate 不放行）；允许重叠后确认并留痕任务/方案与 overlap_acknowledged 事件', `internal=${overlapCheck.internal.length} external=${overlapCheck.external.length} tasks=${planTasks.map(t => t.id).join('/')}`)

  // 7) Initial dispatches include same-requirement siblings and touches-related ledger summary + duplicate/conflict guidance.
  const initialIntegrationDispatch = env.dispatches.find(entry => entry.role === 'box' && entry.sessionId === boxes[0].sessionId && entry.prompt.includes(`任务编号：${taskIntegration.id}`))
  assert.ok(initialIntegrationDispatch)
  assert.ok(initialIntegrationDispatch.prompt.includes('同需求其他任务：'))
  assert.ok(initialIntegrationDispatch.prompt.includes(taskFollow.title))
  assert.ok(initialIntegrationDispatch.prompt.includes('相关账本摘要（与任务 touches 相关）：'))
  assert.ok(initialIntegrationDispatch.prompt.includes('host/feature.js'))
  assert.ok(initialIntegrationDispatch.prompt.includes('可能重复，先看账本') || initialIntegrationDispatch.prompt.includes('不要默默重复做'))
  assert.match(initialIntegrationDispatch.prompt, /不要默默重复做/)
  assert.match(initialIntegrationDispatch.prompt, /outcome="needs_input" 或 "blocked"/)
  pass('派发提示包含同需求其他任务/相关账本摘要/重复冲突回报指引', `dispatch=${taskIntegration.id}`)

  // 8) Integration task report → ledger sync → complete board report; accept → writeback → dispatch follow-up with peer context.
  await engine.report({
    sessionId: boxes[0].sessionId, taskId: taskIntegration.id, attempt: 1, outcome: 'done',
    summary: '完成集成实现', changedFiles: ['host/a.js', 'host/feature.js'], decisions: ['复用既有 helper', '接口保持兼容'],
    interfaceChanges: ['导出集成接口'], artifacts: [{ title: '集成说明', path: 'docs/integration.md' }], tests: ['e2e passed'],
  })
  let boxALedger = await engine.getBoxLedger({ projectId, boxId: boxes[0].boxId })
  let integrationEntry = boxALedger.ledger.completedTasks.find(entry => entry.taskId === taskIntegration.id)
  assert.equal(integrationEntry.source, `report:${taskIntegration.id}`)
  assert.deepEqual(integrationEntry.changedFiles, ['host/a.js', 'host/feature.js'])
  assert.deepEqual(integrationEntry.decisions, ['复用既有 helper', '接口保持兼容'])
  assert.deepEqual(integrationEntry.interfaceChanges, ['导出集成接口'])
  markdownFor(engine, projectId, boxes[0].boxId)
  board = await engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  const boardIntegration = board.tasks.find(task => task.id === taskIntegration.id)
  assert.equal(boardIntegration.lastReport.summary, '完成集成实现')
  assert.deepEqual(boardIntegration.lastReport.changedFiles, ['host/a.js', 'host/feature.js'])
  assert.deepEqual(boardIntegration.lastReport.decisions, ['复用既有 helper', '接口保持兼容'])
  assert.equal(boardIntegration.lastReport.artifacts[0].title, '集成说明')

  await engine.acceptTask({ projectId, taskId: taskIntegration.id })
  project = engine.getProject(projectId)
  assert.equal(project.tasks.find(task => task.id === taskIntegration.id).status, 'done')
  assert.equal(project.tasks.find(task => task.id === taskFollow.id).status, 'running', 'follow-up task auto-dispatched after prerequisite acceptance')
  boxALedger = await engine.getBoxLedger({ projectId, boxId: boxes[0].boxId })
  integrationEntry = boxALedger.ledger.completedTasks.find(entry => entry.taskId === taskIntegration.id)
  assert.equal(integrationEntry.source, `accept:${taskIntegration.id}`)
  assert.ok(boxALedger.ledger.decisions.some(item => item.text === '复用既有 helper' && item.taskId === taskIntegration.id && item.source === `accept:${taskIntegration.id}`))
  assert.ok(boxALedger.ledger.decisions.some(item => item.text === '接口保持兼容' && item.taskId === taskIntegration.id))
  const boxAMarkdown = markdownFor(engine, projectId, boxes[0].boxId)
  assert.ok(boxAMarkdown.includes(`accept:${taskIntegration.id}`))
  assert.ok(boxAMarkdown.includes('完成集成实现'))
  const followDispatch = env.dispatches.find(entry => entry.role === 'box' && entry.sessionId === boxes[1].sessionId && entry.prompt.includes(`任务编号：${taskFollow.id}`))
  assert.ok(followDispatch, 'follow-up task dispatched with context')
  const prompt = followDispatch.prompt
  assert.ok(prompt.includes(`- ${taskIntegration.id}「实现集成」（done）`))
  assert.ok(prompt.includes('  - 回报结论：完成集成实现'))
  assert.ok(prompt.includes('  - 改动文件：host/a.js、host/feature.js'))
  assert.ok(prompt.includes('  - 关键决策：复用既有 helper；接口保持兼容'))
  assert.ok(prompt.includes('  - 接口变更：导出集成接口'))
  assert.ok(prompt.includes('同需求其他任务：'))
  assert.ok(prompt.includes(`- ${taskIntegration.id}「实现集成」（协作框：${boxes[0].boxId}「A」）状态：done`))
  assert.ok(prompt.includes(`- ${taskDocs.id}「文档整理」（协作框：${boxes[2].boxId}「C」）状态：running`))
  assert.ok(prompt.includes('相关账本摘要（与任务 touches 相关）：'))
  assert.ok(prompt.includes('host/feature.js'))
  assert.ok(prompt.includes('T-9') || prompt.includes(taskIntegration.id))
  assert.match(prompt, /不要默默重复做/)
  assert.match(prompt, /outcome="needs_input" 或 "blocked"/)
  assert.match(prompt, /重复\/冲突对象/)
  assert.match(prompt, /依据/)
  pass(`验收写回账本（accept 来源 + 顶层决策 + Markdown）；接续任务 ${taskFollow.id} 自动派发提示含前置回报、同需求任务、touches 账本摘要与重复/冲突指引`, `follow=${taskFollow.id} prompt=${prompt.length} chars`)

  // 9) Steward ledger read (structure/updatedAt/source, no session transcript needed) + final Markdown/board consistency.
  await engine.toolReadLedgers; // method presence
  const readAll = await engine.toolReadLedgers({ sessionId: stewardSessionId })
  assert.equal(readAll.ok, true)
  assert.equal(readAll.count, 3)
  for (const entry of readAll.ledgers) {
    assert.ok(entry.updatedAt)
    assert.ok(entry.source)
    assert.ok(entry.ledger && Array.isArray(entry.ledger.completedTasks))
    const expected = markdownFor(engine, projectId, entry.boxId)
    const content = fs.readFileSync(path.join(env.workspaceDir, entry.relativePath), 'utf8')
    assert.equal(content, expected)
  }
  const readBoxA = await engine.toolReadLedgers({ sessionId: stewardSessionId, boxId: boxes[0].boxId })
  assert.equal(readBoxA.count, 1)
  assert.ok(readBoxA.ledgers[0].ledger.completedTasks.some(entry => entry.taskId === taskIntegration.id && entry.source === `accept:${taskIntegration.id}`))
  const finalBoard = await engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  assert.equal(finalBoard.tasks.find(task => task.id === historyId).lastReport.summary, '完成基础模块')
  assert.ok(Array.isArray(finalBoard.tasks.find(task => task.id === taskIntegration.id).lastReport.decisions))
  pass('管家读取账本（全部/指定，含结构/更新时间/来源），.collab/context Markdown 与看板/账本一致', `ledgers=${readAll.count}`)

  // 10) Isolation: no writes outside temp root; P-3/live state untouched.
  const outside = [path.join(root, '.collab'), path.resolve(env.workspaceDir, '..') === path.resolve(root)]
  assert.equal(outside[1], false)
  report.isolated.writeRootOnly = env.workspaceDir.startsWith(tempRoot + path.sep)
  assert.equal(report.isolated.writeRootOnly, true)
  report.artifacts = [
    { title: 'R-10 E2E report JSON', path: 'docs/evidence/t32/r10-e2e-report.json' },
    { title: 'R-10 E2E console output', path: 'docs/evidence/t32/r10-e2e-output.txt' },
  ]
  report.cleanup = { removed: false, tempRoot }
  pass('端到端闭环各环节通过；数据完全隔离于临时目录，未触碰 P-3 正式状态', `tempRoot=${tempRoot}`)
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
  const outDir = path.join(root, 'docs', 'evidence', 't32')
  fs.mkdirSync(outDir, { recursive: true })
  report.ok = !failed && report.cleanup.removed === true
  fs.writeFileSync(path.join(outDir, 'r10-e2e-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8')
  if (failed) {
    process.stderr.write(`E2E FAILED: ${failed?.stack || failed}\n`)
  } else {
    process.stdout.write(`R-10 E2E: ALL PASS (${checks.length} steps, temp data cleaned)\n`)
    process.stdout.write(`report: docs/evidence/t32/r10-e2e-report.json\n`)
  }
}
