import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}
const emptyReport = { summary: '', changedFiles: [], artifacts: [], decisions: [] }

async function setupBoard(env) {
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  await env.engine.submitRequirement({ projectId, text: '看板回报测试' })
  const requirement = env.engine.getProject(projectId).requirements.at(-1)
  await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement.id, summary: '两任务',
    tasks: [
      planTask({ title: '任务一', description: 'd1', acceptanceCriteria: ['a1'], boxId: boxes[0].boxId, dependencies: [], priority: 'P1' }),
      planTask({ title: '任务二', description: 'd2', acceptanceCriteria: ['a2'], boxId: boxes[1].boxId, dependencies: [], priority: 'P2' }),
    ],
  })
  const plan = env.engine.getProject(projectId).plans.at(-1)
  await env.engine.confirmPlan({ projectId, planId: plan.id })
  return { projectId, boxes, stewardSessionId }
}

test('T-42 toolBoardOverview 默认精简：任务仅 reportSummary/reportCounts；taskId 取单任务完整回报，full=true 返回完整看板', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await setupBoard(env)
  const longSummary = '实现完成：' + '看板精简回归'.repeat(25)
  const report = await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done',
    summary: longSummary, changedFiles: ['host/engine.js', 'tests/board-report.test.js'],
    artifacts: [{ title: '实现记录', path: 'docs/board.md' }, { title: '链接产物', url: 'https://example.test/r' }],
    decisions: ['统一返回结构', '缺省字段不污染状态'],
    interfaceChanges: ['toolBoardOverview.tasks[].lastReport'],
  })
  assert.equal(report.duplicate, false)
  const taskBefore = env.engine.getProject(projectId).tasks.find(item => item.id === 'T-1')
  const stateBefore = JSON.stringify(env.engine.getProject(projectId).tasks.map(task => task.lastReport))

  // Default: concise board — no full lastReport; summary clipped + counts; original small fields preserved.
  const board = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  assert.equal(Array.isArray(board.tasks), true)
  assert.equal(board.tasks.length, 2)
  assert.ok(board.hint.includes('taskId'))
  assert.ok(board.hint.includes('full=true'))
  const t1 = board.tasks.find(task => task.id === 'T-1')
  assert.ok(t1)
  for (const key of ['id', 'title', 'status', 'boxId', 'priority', 'deadline', 'milestoneId', 'dependencies', 'touches', 'reworkRound', 'retryCount', 'holdReason', 'blockReason', 'question']) {
    assert.equal(Object.hasOwn(t1, key), true, `task.${key} must stay present`)
  }
  assert.equal(Object.hasOwn(t1, 'lastReport'), false, 'default concise task must not carry full lastReport')
  assert.equal(t1.hasReport, true)
  assert.equal(t1.reportSummary.length <= 121, true)
  assert.equal(t1.reportSummary.endsWith('…'), true)
  assert.equal(longSummary.startsWith(t1.reportSummary.slice(0, -1)), true)
  assert.deepEqual(t1.reportCounts, { changedFiles: 2, artifacts: 2, decisions: 2 })
  assert.equal(t1.title, '任务一')
  assert.equal(t1.status, 'review')
  assert.equal(t1.boxId, boxes[0].boxId)
  assert.equal(t1.priority, 'P1')
  assert.deepEqual(t1.dependencies, [])
  assert.deepEqual(t1.touches, [])
  assert.equal(t1.question, '')

  // No-report task keeps a deterministic compact shape.
  const t2 = board.tasks.find(task => task.id === 'T-2')
  assert.ok(t2)
  assert.equal(Object.hasOwn(t2, 'lastReport'), false)
  assert.equal(t2.hasReport, false)
  assert.equal(t2.reportSummary, '')
  assert.deepEqual(t2.reportCounts, { changedFiles: 0, artifacts: 0, decisions: 0 })
  for (const key of ['id', 'title', 'status', 'boxId', 'dependencies', 'touches', 'question']) assert.equal(Object.hasOwn(t2, key), true)
  assert.equal(t2.title, '任务二')
  assert.equal(t2.boxId, boxes[1].boxId)
  assert.equal(t2.question, '')
  assert.equal(t2.status, 'running')
  assert.equal(env.engine.getProject(projectId).tasks.find(item => item.id === 'T-2').lastReport, null, 'reading board must not populate a stored lastReport for a no-report task')

  // taskId: full single-task report (R-10 contract preserved on demand).
  const one = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: 'T-1' })
  assert.equal(one.projectId, projectId)
  assert.equal(Array.isArray(one.tasks), false)
  const fullT1 = one.task
  assert.equal(fullT1.id, 'T-1')
  assert.deepEqual(Object.keys(fullT1.lastReport), ['summary', 'changedFiles', 'artifacts', 'decisions'])
  assert.equal(fullT1.lastReport.summary, longSummary)
  assert.equal(fullT1.lastReport.summary, taskBefore.lastReport.summary)
  assert.deepEqual(fullT1.lastReport.changedFiles, ['host/engine.js', 'tests/board-report.test.js'])
  assert.deepEqual(fullT1.lastReport.changedFiles, taskBefore.lastReport.changedFiles)
  assert.deepEqual(fullT1.lastReport.artifacts, [
    { title: '实现记录', path: 'docs/board.md', url: '', kind: '' },
    { title: '链接产物', path: '', url: 'https://example.test/r', kind: '' },
  ])
  assert.deepEqual(fullT1.lastReport.decisions, ['统一返回结构', '缺省字段不污染状态'])
  assert.equal(fullT1.title, '任务一')
  assert.equal(fullT1.status, 'review')
  const oneEmpty = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: 'T-2' })
  assert.deepEqual(oneEmpty.task.lastReport, emptyReport)
  await assert.rejects(() => env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: 'T-404' }), /任务不存在/)

  // full=true: full board with complete lastReport + original sections (R-10 full contract preserved).
  const fullBoard = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  const ft1 = fullBoard.tasks.find(task => task.id === 'T-1')
  assert.deepEqual(ft1.lastReport.summary, longSummary)
  assert.deepEqual(ft1.lastReport.changedFiles, ['host/engine.js', 'tests/board-report.test.js'])
  assert.deepEqual(ft1.lastReport.artifacts, [
    { title: '实现记录', path: 'docs/board.md', url: '', kind: '' },
    { title: '链接产物', path: '', url: 'https://example.test/r', kind: '' },
  ])
  assert.deepEqual(ft1.lastReport.decisions, ['统一返回结构', '缺省字段不污染状态'])
  assert.deepEqual(fullBoard.tasks.find(task => task.id === 'T-2').lastReport, emptyReport)
  assert.equal(Array.isArray(fullBoard.boxes), true)
  assert.equal(Array.isArray(fullBoard.pendingPlans), true)
  assert.equal(Array.isArray(fullBoard.requirements), true)
  assert.equal(Array.isArray(fullBoard.alerts), true)

  // Reading never mutates stored state (before the next report).
  assert.equal(JSON.stringify(env.engine.getProject(projectId).tasks.map(task => task.lastReport)), stateBefore)

  // question still comes from the task's latest report; compact summary/counts stay consistent.
  const blocked = await env.engine.report({ sessionId: boxes[1].sessionId, taskId: 'T-2', attempt: 1, outcome: 'needs_input', summary: '需要接口确认', question: '请确认字段名' })
  assert.equal(blocked.duplicate, false)
  const board2 = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  const t2b = board2.tasks.find(task => task.id === 'T-2')
  assert.equal(t2b.question, '请确认字段名')
  assert.equal(t2b.status, 'blocked')
  assert.equal(t2b.reportSummary, '需要接口确认')
  assert.equal(t2b.hasReport, true)
  assert.deepEqual(t2b.reportCounts, { changedFiles: 0, artifacts: 0, decisions: 0 })
  const oneB = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: 'T-2' })
  assert.equal(oneB.task.question, '请确认字段名')
  assert.equal(oneB.task.lastReport.summary, '需要接口确认')
  assert.deepEqual(oneB.task.lastReport.changedFiles, [])
  assert.equal(env.engine.getProject(projectId).tasks.find(task => task.id === 'T-2').status, 'blocked')
})

test('T-42 toolBoardOverview：无回报/legacy 缺字段/畸形字段在精简与完整模式均不报错、不污染状态、返回克隆', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await setupBoard(env)
  const project = env.engine.getProject(projectId)
  project.tasks.find(t => t.id === 'T-1').lastReport = { summary: '旧版只有摘要', question: '旧问题', changedFiles: 'not-an-array', artifacts: [{ title: '仅标题' }], decisions: null }
  project.tasks.find(t => t.id === 'T-2').lastReport = null
  const stateBefore = JSON.stringify(project.tasks.map(t => t.lastReport))

  // Concise default: legacy malformed values are summarized safely.
  const board = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  const t1 = board.tasks.find(task => task.id === 'T-1')
  assert.equal(t1.hasReport, true)
  assert.equal(t1.reportSummary, '旧版只有摘要')
  assert.deepEqual(t1.reportCounts, { changedFiles: 0, artifacts: 1, decisions: 0 })
  assert.equal(t1.question, '旧问题')
  const t2 = board.tasks.find(task => task.id === 'T-2')
  assert.equal(t2.hasReport, false)
  assert.equal(t2.reportSummary, '')
  assert.deepEqual(t2.reportCounts, { changedFiles: 0, artifacts: 0, decisions: 0 })
  assert.equal(t2.question, '')
  assert.equal(JSON.stringify(project.tasks.map(t => t.lastReport)), stateBefore)

  // Full / taskId modes: uniform four-field structure, no state mutation.
  const full = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  const ft1 = full.tasks.find(task => task.id === 'T-1')
  assert.deepEqual(Object.keys(ft1.lastReport), ['summary', 'changedFiles', 'artifacts', 'decisions'])
  assert.equal(ft1.lastReport.summary, '旧版只有摘要')
  assert.deepEqual(ft1.lastReport.changedFiles, [])
  assert.deepEqual(ft1.lastReport.artifacts, [{ title: '仅标题', path: '', url: '', kind: '' }])
  assert.deepEqual(ft1.lastReport.decisions, [])
  assert.deepEqual(full.tasks.find(task => task.id === 'T-2').lastReport, emptyReport)
  assert.equal(JSON.stringify(project.tasks.map(t => t.lastReport)), stateBefore)

  // Mutating returned full objects must not pollute state or later calls.
  ft1.lastReport.changedFiles.push('hacked.js')
  ft1.lastReport.artifacts[0].title = 'mutated'
  ft1.lastReport.decisions.push('mutated')
  assert.equal(JSON.stringify(project.tasks.map(t => t.lastReport)), stateBefore)
  const boardAgain = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  const t1Again = boardAgain.tasks.find(task => task.id === 'T-1')
  assert.equal(t1Again.reportSummary, '旧版只有摘要')
  assert.deepEqual(t1Again.reportCounts, { changedFiles: 0, artifacts: 1, decisions: 0 })
  const oneAgain = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: 'T-1' })
  assert.deepEqual(oneAgain.task.lastReport.changedFiles, [])
  assert.deepEqual(oneAgain.task.lastReport.artifacts, [{ title: '仅标题', path: '', url: '', kind: '' }])
  assert.deepEqual(oneAgain.task.lastReport.decisions, [])

  // A report with only summary yields the full uniform structure on demand.
  const report = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done', summary: '只给摘要' })
  assert.equal(report.duplicate, false)
  const board3 = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: 'T-1' })
  assert.deepEqual(board3.task.lastReport, { summary: '只给摘要', changedFiles: [], artifacts: [], decisions: [] })
  assert.equal(board3.task.title, '任务一')
  assert.equal(board3.task.boxId, boxes[0].boxId)
})

test('T-42 toolBoardOverview：多框/多任务精简摘要与完整取回一致，保留框/依赖/产物/决策信息', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await setupBoard(env)
  await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done',
    summary: 'A 完成', changedFiles: ['src/a.js'], artifacts: [{ title: 'A 产物', path: 'docs/a.md' }], decisions: ['A 决策'],
  })
  await env.engine.report({
    sessionId: boxes[1].sessionId, taskId: 'T-2', attempt: 1, outcome: 'done',
    summary: 'B 完成', changedFiles: ['src/b.js'], artifacts: [{ title: 'B 产物', url: 'https://example.test/b' }], decisions: ['B 决策'],
  })
  const board = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  const byId = Object.fromEntries(board.tasks.map(task => [task.id, task]))
  assert.equal(byId['T-1'].boxId, boxes[0].boxId)
  assert.equal(byId['T-2'].boxId, boxes[1].boxId)
  assert.equal(byId['T-1'].reportSummary, 'A 完成')
  assert.equal(byId['T-2'].reportSummary, 'B 完成')
  assert.deepEqual(byId['T-1'].reportCounts, { changedFiles: 1, artifacts: 1, decisions: 1 })
  assert.deepEqual(byId['T-2'].reportCounts, { changedFiles: 1, artifacts: 1, decisions: 1 })

  const full = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  const fullById = Object.fromEntries(full.tasks.map(task => [task.id, task]))
  assert.equal(fullById['T-1'].lastReport.summary, 'A 完成')
  assert.deepEqual(fullById['T-1'].lastReport.changedFiles, ['src/a.js'])
  assert.deepEqual(fullById['T-1'].lastReport.decisions, ['A 决策'])
  assert.deepEqual(fullById['T-1'].lastReport.artifacts, [{ title: 'A 产物', path: 'docs/a.md', url: '', kind: '' }])
  assert.equal(fullById['T-2'].lastReport.summary, 'B 完成')
  assert.deepEqual(fullById['T-2'].lastReport.changedFiles, ['src/b.js'])
  assert.deepEqual(fullById['T-2'].lastReport.decisions, ['B 决策'])
  assert.deepEqual(fullById['T-2'].lastReport.artifacts, [{ title: 'B 产物', path: '', url: 'https://example.test/b', kind: '' }])
  const one = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, taskId: 'T-2' })
  assert.deepEqual(one.task.lastReport, fullById['T-2'].lastReport)
  // Original board sections still work.
  assert.equal(Array.isArray(board.boxes), true)
  assert.equal(board.boxes.length, 2)
  assert.equal(Array.isArray(board.requirements), true)
  assert.equal(Array.isArray(board.alerts), true)
  assert.equal(Array.isArray(board.openQuestions), true)
  assert.equal(board.project.name.length > 0, true)
})
