import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { DEFAULT_PERSONA, buildRequirementPrompt } from '../host/engine.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}

async function propose(env, { projectId, stewardSessionId, text, tasks }) {
  await env.engine.submitRequirement({ projectId, text })
  const requirement = env.engine.getProject(projectId).requirements.at(-1)
  const { planId } = await env.engine.proposePlan({ sessionId: stewardSessionId, requirementId: requirement.id, summary: '对齐测试方案', tasks })
  return { planId, requirementId: requirement.id }
}

test('T-31 管家固定规则：系统提示/需求提示/自定义人设均包含账本与任务板先查、引用与重叠提示规则', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  const patterns = [
    /拆解前必须先调用 collab_board_overview/,
    /toolBoardOverview/,
    /collab_read_ledger/,
    /不能猜测其他协作框已做过什么/,
    /涉及已有代码或文件时，必须引用具体任务号或账本/,
    /遇到重叠校验或「可能重复，先看账本」提示时/,
    /先查看对应任务号与账本再决定/,
  ]
  for (const pattern of patterns) assert.match(DEFAULT_PERSONA, pattern)
  for (const pattern of patterns) assert.match(env.engine.stewardPersonaText(projectId), pattern)
  // Custom persona is appended, fixed rules are never replaced.
  await env.engine.updateProject({ projectId, patch: { config: { steward: { persona: '我的自定义管家偏好：简洁汇报。' } } } })
  const withCustom = env.engine.stewardPersonaText(projectId)
  assert.match(withCustom, /我的自定义管家偏好：简洁汇报。/)
  for (const pattern of patterns) assert.match(withCustom, pattern)

  const reqPrompt = buildRequirementPrompt({ project: env.engine.getProject(projectId), requirement: { id: 'R-1', title: 't', text: '需求' } })
  assert.match(reqPrompt, /拆解前必须先调用 collab_board_overview（toolBoardOverview）查看任务板/)
  assert.match(reqPrompt, /并调用 collab_read_ledger 查看相关协作框账本/)
  assert.match(reqPrompt, /不能猜测其他协作框已做过什么/)
  assert.match(reqPrompt, /引用具体任务号或账本（协作框\/文件）与文件路径/)
  assert.match(reqPrompt, /遇到重叠校验或「可能重复，先看账本」提示时，先查看对应任务号与账本再决定/)
  assert.equal(boxes.length, 2)
})

test('T-31 待确认方案 alignment：已有工作/文件归属/去重说明/重叠引用真实可追溯，与看板数据一致', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B', 'C'])

  // Real history: a done task in box B whose report changed host/a.js.
  const { taskId: historyId } = await env.engine.addManualTask({
    projectId, title: '历史基础任务', description: 'd', acceptanceCriteria: ['a'], boxId: boxes[1].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches: ['host/a.js'],
  })
  await env.engine.report({ sessionId: boxes[1].sessionId, taskId: historyId, attempt: 1, outcome: 'done', summary: '完成历史基础任务', changedFiles: ['host/a.js'], decisions: ['历史决策'] })
  await env.engine.acceptTask({ projectId, taskId: historyId })

  // Ledger seeds: other-box ownership + completed work, and same-box ownership.
  await env.engine.updateBoxLedger({
    projectId, boxId: boxes[2].boxId, source: 'test',
    patch: {
      fileOwnership: [{ path: 'host/feature.js', module: 'feature', taskId: 'T-9', note: '接口归属', source: 'test' }],
      completedTasks: [{ taskId: 'T-7', title: '接口实现', summary: '接口已完成', changedFiles: ['host/feature.js'], decisions: ['保持兼容'], source: 'test' }],
    },
  })
  await env.engine.updateBoxLedger({
    projectId, boxId: boxes[0].boxId, source: 'test',
    patch: { fileOwnership: [{ path: 'host/own.js', module: 'own', taskId: 'T-0', note: '本框归属', source: 'test' }] },
  })

  const { planId } = await propose(env, {
    projectId, stewardSessionId, text: '账本对齐方案',
    tasks: [
      planTask({ title: '实现功能', boxId: boxes[0].boxId, touches: ['host/feature.js', 'host/a.js', 'host/own.js'] }),
      planTask({ title: '写文档', boxId: boxes[1].boxId, touches: ['docs/readme.md'] }),
    ],
  })
  const snapshot = await env.engine.snapshot({ projectId })
  const pending = snapshot.project.plans.find(plan => plan.id === planId)
  assert.ok(pending.alignment, 'pending plan with real matches exposes alignment')
  const alignment = pending.alignment
  assert.deepEqual(alignment.overlaps.map(item => item.kind).sort(), ['task-history', 'task-ledger', 'task-ledger'])
  assert.equal(alignment.overlaps.some(item => item.kind === 'task-task'), false)

  // Existing work: history task T-1 + other-box ledger completed task T-7.
  const historyMatch = alignment.ledgerMatches.find(entry => entry.taskId === historyId)
  assert.ok(historyMatch)
  assert.equal(historyMatch.kind, 'history')
  assert.equal(historyMatch.title, '历史基础任务')
  assert.equal(historyMatch.summary, '完成历史基础任务')
  assert.equal(historyMatch.boxId, 'BX-2')
  assert.equal(historyMatch.boxName, 'B')
  assert.deepEqual(historyMatch.files, ['host/a.js'])
  assert.equal(historyMatch.ledgerRef, `history:${historyId}`)
  assert.deepEqual(historyMatch.matches.map(match => [match.taskKey, match.taskLabel, match.touch, match.file]), [['pt-1', '#pt-1', 'host/a.js', 'host/a.js']])
  const ledgerDoneMatch = alignment.ledgerMatches.find(entry => entry.taskId === 'T-7')
  assert.ok(ledgerDoneMatch)
  assert.equal(ledgerDoneMatch.kind, 'ledger')
  assert.equal(ledgerDoneMatch.title, '接口实现')
  assert.equal(ledgerDoneMatch.summary, '接口已完成')
  assert.equal(ledgerDoneMatch.boxId, 'BX-3')
  assert.equal(ledgerDoneMatch.boxName, 'C')
  assert.deepEqual(ledgerDoneMatch.files, ['host/feature.js'])
  assert.equal(ledgerDoneMatch.ledgerRef, 'ledger:BX-3:completedTasks:T-7')

  // File ownership: other-box T-9 + same-box T-0, both traceable to real box ledger entries.
  const featureOwnership = alignment.fileOwnership.find(entry => entry.path === 'host/feature.js')
  assert.ok(featureOwnership)
  assert.equal(featureOwnership.boxId, 'BX-3')
  assert.equal(featureOwnership.boxName, 'C')
  assert.equal(featureOwnership.taskId, 'T-9')
  assert.equal(featureOwnership.module, 'feature')
  assert.equal(featureOwnership.note, '接口归属')
  assert.deepEqual(featureOwnership.files, ['host/feature.js'])
  assert.equal(featureOwnership.ledgerRef, 'ledger:BX-3:fileOwnership:host/feature.js')
  const ownOwnership = alignment.fileOwnership.find(entry => entry.path === 'host/own.js')
  assert.ok(ownOwnership)
  assert.equal(ownOwnership.boxId, 'BX-1')
  assert.equal(ownOwnership.taskId, 'T-0')
  assert.equal(ownOwnership.boxName, 'A')

  // Dedupe notes: external warnings (with refs) + same-box ownership note (no external warning).
  const externalNotes = alignment.dedupeNotes.filter(note => note.requiresAck === true)
  assert.equal(externalNotes.length, 3)
  assert.ok(externalNotes.some(note => note.kind === 'history-overlap' && note.otherTaskId === historyId && note.message.includes('可能重复，先看账本') && note.message.includes(historyId)))
  assert.ok(externalNotes.some(note => note.kind === 'ledger-overlap' && note.boxId === 'BX-3' && note.otherTaskId === 'T-9' && note.ledgerRef.includes('BX-3') && note.message.includes('T-9')))
  assert.ok(externalNotes.some(note => note.kind === 'ledger-overlap' && note.boxId === 'BX-3' && note.otherTaskId === 'T-7' && note.message.includes('T-7')))
  const sameBoxNote = alignment.dedupeNotes.find(note => note.kind === 'same-box-ledger')
  assert.ok(sameBoxNote)
  assert.equal(sameBoxNote.requiresAck, false)
  assert.equal(sameBoxNote.boxId, 'BX-1')
  assert.equal(sameBoxNote.otherTaskId, 'T-0')
  assert.equal(sameBoxNote.taskLabel, '#pt-1')
  assert.match(sameBoxNote.message, /同框协作框 BX-1.*host\/own\.js.*T-0/)
  assert.ok(sameBoxNote.message.includes('请先查看账本确认是否重复'))

  // Unified overlaps trace to real task/ledger references.
  const historyOverlap = alignment.overlaps.find(item => item.kind === 'task-history')
  assert.equal(historyOverlap.otherTaskId, historyId)
  assert.equal(historyOverlap.boxId, 'BX-2')
  assert.deepEqual(historyOverlap.files, ['host/a.js'])
  assert.deepEqual(historyOverlap.taskKeys, ['pt-1'])
  assert.deepEqual(historyOverlap.taskLabels, ['#pt-1'])
  assert.equal(historyOverlap.requiresAck, true)
  assert.equal(historyOverlap.reference.file, 'host/a.js')
  const ledgerOverlaps = alignment.overlaps.filter(item => item.kind === 'task-ledger')
  assert.deepEqual(ledgerOverlaps.map(item => [item.otherTaskId, item.boxId, item.files[0]]).sort(), [['T-7', 'BX-3', 'host/feature.js'], ['T-9', 'BX-3', 'host/feature.js']].sort())
  for (const item of ledgerOverlaps) {
    assert.equal(item.reference.boxId, 'BX-3')
    assert.equal(item.reference.refType, item.otherTaskId === 'T-9' ? 'fileOwnership' : 'completedTask')
    assert.ok(item.ledgerRef.includes(`BX-3`))
    assert.ok(item.message.includes('可能重复，先看账本'))
  }

  // Consistency with real stored state / board data (no guessed references).
  const project = env.engine.getProject(projectId)
  const storedHistory = project.tasks.find(task => task.id === historyId)
  assert.equal(storedHistory.status, 'done')
  assert.equal(storedHistory.lastReport.summary, historyMatch.summary)
  assert.deepEqual(storedHistory.lastReport.changedFiles, ['host/a.js'])
  const ledgerC = project.boxes.find(box => box.id === 'BX-3').ledger
  assert.ok(ledgerC.completedTasks.some(entry => entry.taskId === 'T-7' && entry.summary === '接口已完成' && entry.changedFiles.includes('host/feature.js')))
  assert.ok(ledgerC.fileOwnership.some(entry => entry.path === 'host/feature.js' && entry.taskId === 'T-9' && entry.note === '接口归属'))
  const ledgerA = project.boxes.find(box => box.id === 'BX-1').ledger
  assert.ok(ledgerA.fileOwnership.some(entry => entry.path === 'host/own.js' && entry.taskId === 'T-0'))

  const board = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  const boardPending = board.pendingPlans.find(plan => plan.id === planId)
  assert.deepEqual(boardPending.alignment, pending.alignment, 'board pending plan alignment equals snapshot plan alignment')
  assert.deepEqual(boardPending.overlapCheck, pending.overlapCheck)
  const boardHistoryTask = board.tasks.find(task => task.id === historyId)
  assert.equal(boardHistoryTask.lastReport.summary, historyMatch.summary)
  assert.deepEqual(boardHistoryTask.lastReport.changedFiles, historyMatch.files)

  // checkPlanOverlap with draft tasks returns fresh alignment without mutating stored plan.
  const storedBefore = JSON.stringify(project.plans.find(plan => plan.id === planId).tasks)
  const draft = [
    planTask({ key: 'pt-1', title: '实现功能', boxId: boxes[0].boxId, touches: ['host/a.js'] }),
    planTask({ key: 'pt-2', title: '写文档', boxId: boxes[1].boxId, touches: ['docs/readme.md'] }),
  ]
  const check = await env.engine.checkPlanOverlap({ projectId, planId, tasks: draft })
  assert.ok(check.alignment)
  assert.equal(check.alignment.ledgerMatches.length, 1, 'draft check only includes host/a.js history match')
  assert.equal(check.alignment.fileOwnership.length, 0)
  assert.equal(JSON.stringify(env.engine.getProject(projectId).plans.find(plan => plan.id === planId).tasks), storedBefore)
})

test('T-31 无相关匹配/仅内部重叠：不产生空 alignment；待确认方案保持原数据；确认后不再输出临时 alignment', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])

  const noMatch = await propose(env, {
    projectId, stewardSessionId, text: '无匹配方案',
    tasks: [planTask({ key: 'pt-1', title: '普通任务', boxId: boxes[0].boxId, touches: ['docs/none.md'] })],
  })
  let snapshot = await env.engine.snapshot({ projectId })
  let pending = snapshot.project.plans.find(plan => plan.id === noMatch.planId)
  assert.equal(Object.hasOwn(pending, 'alignment'), false, 'no matched ledger/history/overlap -> no alignment field')
  assert.deepEqual(pending.overlapCheck.internal, [])
  assert.deepEqual(pending.overlapCheck.external, [])
  const check = await env.engine.checkPlanOverlap({ projectId, planId: noMatch.planId })
  assert.equal(Object.hasOwn(check, 'alignment'), false)
  const board = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  assert.equal(Object.hasOwn(board.pendingPlans.find(plan => plan.id === noMatch.planId), 'alignment'), false)

  // Confirm normally: confirmed plan no longer exposes transient alignment/overlapCheck.
  await env.engine.confirmPlan({ projectId, planId: noMatch.planId })
  snapshot = await env.engine.snapshot({ projectId })
  const confirmed = snapshot.project.plans.find(plan => plan.id === noMatch.planId)
  assert.equal(confirmed.status, 'confirmed')
  assert.equal(Object.hasOwn(confirmed, 'alignment'), false)
  assert.equal(Object.hasOwn(confirmed, 'overlapCheck'), false)
  assert.equal(confirmed.overlapReview.stage, 'confirmPlan')

  // Internal task overlap without any ledger/history match: alignment exists but only overlaps (no ledger blocks).
  const internalOnly = await propose(env, {
    projectId, stewardSessionId, text: '内部重叠方案',
    tasks: [
      planTask({ title: '甲', boxId: boxes[0].boxId, touches: ['host/task-shared.js'] }),
      planTask({ title: '乙', boxId: boxes[1].boxId, touches: ['host/task-shared.js'] }),
    ],
  })
  snapshot = await env.engine.snapshot({ projectId })
  pending = snapshot.project.plans.find(plan => plan.id === internalOnly.planId)
  assert.ok(pending.alignment)
  assert.deepEqual(pending.alignment.ledgerMatches, [])
  assert.deepEqual(pending.alignment.fileOwnership, [])
  assert.deepEqual(pending.alignment.dedupeNotes, [])
  assert.equal(pending.alignment.overlaps.length, 1)
  assert.equal(pending.alignment.overlaps[0].kind, 'task-task')
  assert.deepEqual(pending.alignment.overlaps[0].files, ['host/task-shared.js'])
  assert.equal(pending.alignment.overlaps[0].requiresAck, true)
  assert.deepEqual(pending.overlapCheck.internal.length, 1)
  assert.deepEqual(pending.overlapCheck.external, [])
})
