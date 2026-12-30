import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { DEFAULT_PERSONA, buildRequirementPrompt, buildPlanOverlapSummary, OVERLAP_SUMMARY_LIMITS } from '../host/engine.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}

test('T-49 overlapSummary：内部/历史/账本三类计数、按对方分组去重、文件截断与一句摘要；完整字段/校验/留痕不变', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B', 'C'])
  const histFiles = [1, 2, 3, 4, 5].map(i => `host/hist/${i}.js`)
  const ledgerFiles = [1, 2, 3, 4, 5].map(i => `host/ledger/${i}.js`)
  const internalActiveFiles = [1, 2, 3, 4].map(i => `host/internal/${i}.js`)
  const ownFiles = ['host/own/1.js', 'host/own/module']

  // 1) History: done/merged task with 5 changed files.
  const history = await env.engine.addManualTask({
    projectId, title: '历史工作包', description: '历史', acceptanceCriteria: ['完成'], boxId: boxes[0].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches: [],
  })
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: history.taskId, attempt: 1, outcome: 'done', summary: '历史完成', changedFiles: histFiles })
  await env.engine.acceptTask({ projectId, taskId: history.taskId })

  // 2) Active project task on another box: 4 internal overlap files with the pending plan.
  const active = await env.engine.addManualTask({
    projectId, title: '进行中工作包', description: '进行中', acceptanceCriteria: ['进行中'], boxId: boxes[2].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches: internalActiveFiles,
  })

  // 3) Ledger: completed task entry with 5 changed files + ownership entry whose path & module both match.
  await env.engine.updateBoxLedger({
    projectId, boxId: boxes[1].boxId, source: 'test',
    patch: {
      completedTasks: [{ taskId: 'T-L2', title: '账本已完成', summary: '账本完成', changedFiles: ledgerFiles, source: 'test' }],
      fileOwnership: [{ path: 'host/own/1.js', module: 'host/own/module', taskId: 'T-L1', note: '归属说明', source: 'test' }],
    },
  })

  await env.engine.submitRequirement({ projectId, text: '影响范围重叠摘要测试' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId, summary: '重叠摘要方案',
    tasks: [
      planTask({ title: '总工作包', boxId: boxes[0].boxId, touches: [...internalActiveFiles, 'host/internal/5.js', ...histFiles, ...ledgerFiles, ...ownFiles] }),
      planTask({ title: '同方案内部重叠包', boxId: boxes[1].boxId, touches: ['host/internal/5.js'] }),
    ],
  })
  // host/internal/5.js is touched by plan task 1 & plan task 2 only (plan-only internal overlap); task 2 has no external overlaps.
  const project = env.engine.getProject(projectId)
  const rawPlan = project.plans.find(item => item.id === planId)

  const check = await env.engine.checkPlanOverlap({ projectId, planId })
  assert.equal(check.internal.length, 5, '4 active-task internal files + 1 plan-only internal file')
  assert.equal(check.external.length, 12, '5 history + 5 ledger completed + 2 ledger ownership (path+module)')
  assert.ok(check.alignment, 'full alignment unchanged/present')
  assert.equal(Object.hasOwn(check, 'overlapSummary'), true)
  const summary = check.overlapSummary
  assert.deepEqual(summary.counts, { internal: 5, history: 5, ledger: 7 })
  assert.equal(summary.files, 17, '5 internal + 5 history + 5 ledger completed + 2 ownership files')
  assert.equal(summary.groupCount, 6, 'active task + 2 plan tasks + history task + completed ledger entry + ownership ledger entry')
  assert.equal(summary.omittedGroups, 0)
  assert.equal(summary.needsConfirm, true)
  assert.equal(summary.groups.length, 6)
  for (const group of summary.groups) {
    assert.equal(group.needsConfirm, true)
    assert.ok(group.files.length <= OVERLAP_SUMMARY_LIMITS.maxFilesPerGroup)
    assert.equal(group.fileCount, group.files.length + group.remaining)
    assert.equal(typeof group.label, 'string')
    assert.ok(group.label.length > 0)
  }
  assert.equal(summary.groups.every(group => group.kind === 'internal' || group.kind === 'history' || group.kind === 'ledger'), true)
  // Internal: active task counterpart merges all 4 files (truncated to 3 + remaining 1); plan tasks each merge their files.
  const activeGroup = summary.groups.find(group => group.kind === 'internal' && group.taskId === active.taskId)
  assert.ok(activeGroup)
  assert.equal(activeGroup.fileCount, 4)
  assert.deepEqual(activeGroup.files, internalActiveFiles.slice(0, 3))
  assert.equal(activeGroup.remaining, 1)
  assert.match(activeGroup.label, new RegExp(active.taskId))
  assert.match(activeGroup.label, /进行中工作包/)
  for (const key of ['pt-1', 'pt-2']) {
    const planGroup = summary.groups.find(group => group.kind === 'internal' && group.planTaskKey === key)
    assert.ok(planGroup, `plan-only internal group ${key}`)
    assert.equal(planGroup.taskId, '')
    assert.deepEqual(planGroup.files, ['host/internal/5.js'])
    assert.equal(planGroup.remaining, 0)
    assert.equal(planGroup.fileCount, 1)
  }
  // History: 5 files grouped into ONE counterpart group, first 3 + remaining 2.
  const historyGroups = summary.groups.filter(group => group.kind === 'history')
  assert.equal(historyGroups.length, 1)
  assert.equal(historyGroups[0].taskId, history.taskId)
  assert.equal(historyGroups[0].boxId, boxes[0].boxId)
  assert.equal(historyGroups[0].refType, 'historyTask')
  assert.equal(historyGroups[0].ledgerRef, `history:${history.taskId}`)
  assert.deepEqual(historyGroups[0].files, histFiles.slice(0, 3))
  assert.equal(historyGroups[0].remaining, 2)
  assert.equal(historyGroups[0].fileCount, 5)
  assert.match(historyGroups[0].label, /历史工作包/)
  // Ledger: completed task 5 files merged; ownership path+module merged into one group.
  const ledgerGroups = summary.groups.filter(group => group.kind === 'ledger')
  assert.equal(ledgerGroups.length, 2)
  const completedGroup = ledgerGroups.find(group => group.refType === 'completedTask')
  assert.equal(completedGroup.taskId, 'T-L2')
  assert.equal(completedGroup.boxId, boxes[1].boxId)
  assert.equal(completedGroup.ledgerRef, `ledger:${boxes[1].boxId}:completedTask:T-L2`)
  assert.deepEqual(completedGroup.files, ledgerFiles.slice(0, 3))
  assert.equal(completedGroup.remaining, 2)
  assert.equal(completedGroup.fileCount, 5)
  assert.match(completedGroup.label, /已完成任务 T-L2/)
  const ownGroup = ledgerGroups.find(group => group.refType === 'fileOwnership')
  assert.equal(ownGroup.boxId, boxes[1].boxId)
  assert.equal(ownGroup.taskId, 'T-L1')
  assert.equal(ownGroup.ledgerRef, `ledger:${boxes[1].boxId}:fileOwnership:host/own/1.js`)
  assert.equal(ownGroup.fileCount, 2)
  assert.equal(ownGroup.remaining, 0)
  assert.deepEqual([...ownGroup.files].sort(), [...ownFiles].sort())
  assert.match(ownGroup.label, /文件归属/)

  // One-sentence text: counts only, points to plan card「影响范围校验」, no long file details.
  assert.equal(summary.text.match(/。/g)?.length, 1, 'exactly one sentence')
  assert.ok(Array.from(summary.text).length <= OVERLAP_SUMMARY_LIMITS.maxTextChars)
  for (const token of ['内部 5', '历史 5', '账本 7', '17 个文件', '6 个对方', '需你确认', '方案卡「影响范围校验」', '核对账本']) {
    assert.ok(summary.text.includes(token), `summary.text missing ${token}`)
  }
  for (const file of [...histFiles, ...ledgerFiles, ...internalActiveFiles, ...ownFiles]) {
    assert.equal(summary.text.includes(file), false, `summary.text must not paste long file detail ${file}`)
  }

  // Snapshot pending plan view: same summary; full overlapCheck/alignment values unchanged and no summary embedded inside overlapCheck.
  const baselineReview = env.engine._computePlanOverlap(project, rawPlan)
  const baselineAlignment = env.engine._computePlanAlignment(project, rawPlan, baselineReview)
  const snapshot = await env.engine.snapshot({ projectId })
  const pending = snapshot.project.plans.find(item => item.id === planId)
  assert.deepEqual(pending.overlapSummary, summary)
  assert.deepEqual(pending.overlapCheck.internal, baselineReview.internal)
  assert.deepEqual(pending.overlapCheck.external, baselineReview.external)
  assert.equal(pending.overlapCheck.needsAllowOverlap, baselineReview.needsAllowOverlap)
  assert.equal(pending.overlapCheck.needsAllowDuplicate, baselineReview.needsAllowDuplicate)
  assert.equal(Object.hasOwn(pending.overlapCheck, 'overlapSummary'), false, 'full overlapCheck shape stays unchanged')
  assert.deepEqual(pending.alignment, baselineAlignment)
  assert.equal(JSON.stringify(env.engine.getProject(projectId).plans.find(item => item.id === planId)).includes('overlapSummary'), false, 'summary is a view field, not persisted into state')

  // Steward compact & full board pendingPlans both carry overlapSummary; existing overlapCounts/overlapCheck/alignment preserved.
  const boardCompact = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  const boardFull = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  const compactPlan = boardCompact.pendingPlans.find(item => item.id === planId)
  const fullPlan = boardFull.pendingPlans.find(item => item.id === planId)
  assert.deepEqual(compactPlan.overlapSummary, summary)
  assert.deepEqual(fullPlan.overlapSummary, summary)
  assert.deepEqual(compactPlan.overlapCounts, { internal: 5, external: 12 })
  assert.equal(Object.hasOwn(compactPlan, 'overlapCheck'), false)
  assert.equal(Object.hasOwn(compactPlan, 'alignment'), false)
  assert.deepEqual(fullPlan.overlapCheck.internal, baselineReview.internal)
  assert.deepEqual(fullPlan.overlapCheck.external, baselineReview.external)
  assert.deepEqual(fullPlan.alignment, baselineAlignment)
  assert.equal(Object.hasOwn(fullPlan.overlapCheck, 'overlapSummary'), false)

  // Existing confirm gate/allow flags/acknowledgement/overlapReview logic is unchanged.
  await assert.rejects(() => env.engine.confirmPlan({ projectId, planId }), /任务\/协作框影响范围重叠校验未通过/)
  assert.equal(env.engine.getProject(projectId).plans.find(item => item.id === planId).status, 'pending')
  await env.engine.confirmPlan({ projectId, planId, allowOverlap: true })
  const confirmed = env.engine.getProject(projectId).plans.find(item => item.id === planId)
  assert.equal(confirmed.status, 'confirmed')
  assert.equal(confirmed.overlapReview.allowOverlap, true)
  assert.equal(confirmed.overlapReview.internal.length, baselineReview.internal.length)
  assert.equal(confirmed.overlapReview.external.length, baselineReview.external.length)
  assert.ok(env.engine.getProject(projectId).events.some(event => event.type === 'overlap_acknowledged' && event.payload?.planId === planId && event.payload?.allowOverlap === true))
  const created = env.engine.getProject(projectId).tasks.find(task => task.origin === 'plan' && task.title === '总工作包')
  assert.equal(created.overlapReview.internal.length, baselineReview.internal.length)
  assert.equal(created.overlapReview.external.length, baselineReview.external.length)
})

test('T-49 overlapSummary：无重叠不产出；旧数据/完整字段可派生回退；纯函数不改入参', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  await env.engine.submitRequirement({ projectId, text: '无重叠摘要测试' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId, summary: '无重叠方案',
    tasks: [planTask({ title: '独立工作包', boxId: boxes[0].boxId, touches: ['host/unique.js'] })],
  })
  const check = await env.engine.checkPlanOverlap({ projectId, planId })
  assert.equal(check.internal.length, 0)
  assert.equal(check.external.length, 0)
  assert.equal(Object.hasOwn(check, 'overlapSummary'), false)
  assert.deepEqual(check.internal, [])
  assert.deepEqual(check.external, [])
  const snapshot = await env.engine.snapshot({ projectId })
  const pending = snapshot.project.plans.find(item => item.id === planId)
  assert.equal(Object.hasOwn(pending, 'overlapSummary'), false, 'no overlap → no summary in plan view')
  assert.ok(pending.overlapCheck)
  const compact = await env.engine.toolBoardOverview({ sessionId: stewardSessionId })
  const full = await env.engine.toolBoardOverview({ sessionId: stewardSessionId, full: true })
  assert.equal(Object.hasOwn(compact.pendingPlans.find(item => item.id === planId), 'overlapSummary'), false)
  assert.deepEqual(compact.pendingPlans.find(item => item.id === planId).overlapCounts, { internal: 0, external: 0 })
  assert.equal(Object.hasOwn(full.pendingPlans.find(item => item.id === planId), 'overlapSummary'), false)
  assert.ok(full.pendingPlans.find(item => item.id === planId).overlapCheck)
  assert.equal(buildPlanOverlapSummary({ internal: [], external: [] }), null)
  assert.equal(buildPlanOverlapSummary(null), null)

  // Synthetic review purity: builder never mutates the full review/alignment source objects.
  const externalEntry = {
    touch: 'host/x.js', kind: 'history',
    task: { kind: 'plan', key: 'pt-1', label: '#pt-1', title: '包', boxId: 'BX-1', boxName: 'A' },
    reference: { taskId: 'T-1', title: '历史', boxId: 'BX-2', boxName: 'B', file: 'host/x.js' },
    message: '可能重复，先看账本：...',
  }
  const review = { checkedAt: 't', internal: [], external: [externalEntry], needsAllowOverlap: false, needsAllowDuplicate: true }
  const before = JSON.stringify(review)
  const derived1 = buildPlanOverlapSummary(review)
  const derived2 = buildPlanOverlapSummary({ internal: review.internal, external: review.external })
  assert.equal(JSON.stringify(review), before, 'source review object must not be mutated')
  assert.deepEqual(derived1, derived2)

  // Old data / old client fallback: a pending plan whose saved state has only overlapCheck/alignment (no overlapSummary) still gets a live summary;
  // a consumer holding only the old overlapCheck fields can derive the same summary via buildPlanOverlapSummary.
  const history = await env.engine.addManualTask({
    projectId, title: '旧历史任务', description: '旧', acceptanceCriteria: ['完成'], boxId: boxes[0].boxId,
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches: [],
  })
  await env.engine.report({ sessionId: boxes[0].sessionId, taskId: history.taskId, attempt: 1, outcome: 'done', summary: '完成', changedFiles: ['host/legacy.js'] })
  await env.engine.acceptTask({ projectId, taskId: history.taskId })
  await env.engine.submitRequirement({ projectId, text: '旧数据回退测试' })
  const requirement2 = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId: oldPlanId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement2, summary: '旧数据方案',
    tasks: [planTask({ title: '碰旧文件', boxId: boxes[1].boxId, touches: ['host/legacy.js'] })],
  })
  const oldProject = env.engine.getProject(projectId)
  const oldRawPlan = oldProject.plans.find(item => item.id === oldPlanId)
  assert.equal(Object.hasOwn(oldRawPlan, 'overlapSummary'), false, 'saved old data has no persisted summary')
  const oldCheck = await env.engine.checkPlanOverlap({ projectId, planId: oldPlanId })
  const oldView = (await env.engine.snapshot({ projectId })).project.plans.find(item => item.id === oldPlanId)
  assert.ok(oldView.overlapSummary)
  assert.deepEqual(oldView.overlapSummary, buildPlanOverlapSummary({ internal: oldView.overlapCheck.internal, external: oldView.overlapCheck.external }))
  assert.deepEqual(oldView.overlapSummary, oldCheck.overlapSummary)
  assert.equal(oldView.overlapSummary.counts.history, 1)
  assert.equal(Object.hasOwn(oldView.overlapCheck, 'overlapSummary'), false)
})

test('T-49 overlapSummary：大量重叠下摘要长度受控（分组上限/文件截断/text 上限），计数不丢', () => {
  // 50 distinct history counterparts → groups capped at 20, omittedGroups 30, text bounded.
  const manyCounterparts = {
    internal: [],
    external: Array.from({ length: 50 }, (_, index) => ({
      touch: `host/many/${index + 1}.js`, kind: 'history',
      task: { kind: 'plan', key: 'pt-1', label: '#pt-1', title: '包', boxId: 'BX-1', boxName: 'A' },
      reference: { taskId: `T-${index + 1}`, title: `历史 ${index + 1}`, boxId: 'BX-2', boxName: 'B', file: `host/many/${index + 1}.js` },
      message: '可能重复，先看账本：...',
    })),
  }
  const summary = buildPlanOverlapSummary(manyCounterparts)
  assert.deepEqual(summary.counts, { internal: 0, history: 50, ledger: 0 })
  assert.equal(summary.files, 50)
  assert.equal(summary.groupCount, 50)
  assert.equal(summary.groups.length, OVERLAP_SUMMARY_LIMITS.maxGroups)
  assert.equal(summary.omittedGroups, 30)
  assert.equal(summary.needsConfirm, true)
  assert.ok(Array.from(summary.text).length <= OVERLAP_SUMMARY_LIMITS.maxTextChars)
  assert.equal(summary.text.match(/。/g)?.length, 1)
  assert.ok(summary.text.includes('历史 50'))
  assert.ok(summary.text.includes('50 个文件'))
  assert.ok(summary.text.includes('50 个对方'))
  assert.ok(summary.text.includes('方案卡「影响范围校验」'))

  // 100 files for ONE counterpart → one group, first 3 files, remaining 97; counts/files/text bounded.
  const manyFiles = {
    internal: [],
    external: Array.from({ length: 100 }, (_, index) => ({
      touch: `host/bulk/${index + 1}.js`, kind: 'ledger',
      task: { kind: 'plan', key: 'pt-1', label: '#pt-1', title: '包', boxId: 'BX-1', boxName: 'A' },
      reference: { refType: 'completedTask', taskId: 'T-9', title: '账本任务', boxId: 'BX-2', boxName: 'B', path: `host/bulk/${index + 1}.js`, module: '', source: 'test', updatedAt: 't' },
      message: '可能重复，先看账本：...',
    })),
  }
  const bulk = buildPlanOverlapSummary(manyFiles)
  assert.deepEqual(bulk.counts, { internal: 0, history: 0, ledger: 100 })
  assert.equal(bulk.files, 100)
  assert.equal(bulk.groupCount, 1)
  assert.equal(bulk.omittedGroups, 0)
  assert.equal(bulk.groups.length, 1)
  assert.equal(bulk.groups[0].files.length, 3)
  assert.deepEqual(bulk.groups[0].files, ['host/bulk/1.js', 'host/bulk/2.js', 'host/bulk/3.js'])
  assert.equal(bulk.groups[0].remaining, 97)
  assert.equal(bulk.groups[0].fileCount, 100)
  assert.ok(Array.from(bulk.text).length <= OVERLAP_SUMMARY_LIMITS.maxTextChars)
  // Compact JSON size stays bounded regardless of huge overlaps (groups capped, files capped, no long text).
  assert.ok(JSON.stringify(summary).length < 10000)
  assert.ok(JSON.stringify(bulk).length < 2000)
})

test('T-49 管家规则/需求提示：新增「汇报重叠只用一句摘要并指向方案卡明细」且保留 R-10 与分工模式规则', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  await env.engine.submitRequirement({ projectId, text: '提示词测试' })
  const project = env.engine.getProject(projectId)
  const reqPrompt = buildRequirementPrompt({ project, requirement: project.requirements.at(-1) })
  const persona = env.engine.stewardPersonaText(projectId)

  for (const text of [DEFAULT_PERSONA, persona]) {
    assert.ok(text.includes('向用户汇报影响范围重叠时只用 overlapSummary 的一句摘要'))
    assert.ok(text.includes('方案卡「影响范围校验」'))
    assert.ok(text.includes('不把文件清单或账本长明细贴进对话'))
    // R-10 retained.
    for (const re of [/拆解前必须先调用 collab_board_overview/, /toolBoardOverview/, /collab_read_ledger/, /不能猜测其他协作框已做过什么/, /必须引用具体任务号或账本/, /可能重复，先看账本/, /先查看对应任务号与账本再决定/, /不得无视提示直接确认/]) {
      assert.match(text, re)
    }
    // Division/orchestration mode retained.
    for (const token of ['分工、排先后与交接', '每个协作框原则上只给一个完整工作包', '不替协作框写内部步骤', '内部实现由协作框自行规划']) {
      assert.ok(text.includes(token), `persona missing division rule: ${token}`)
    }
  }
  // Requirement prompt: new reporting rule + retained R-10 + division + authorization rules.
  assert.ok(reqPrompt.includes('向用户汇报影响范围重叠时只用 overlapSummary 的一句摘要'))
  assert.ok(reqPrompt.includes('方案卡「影响范围校验」'))
  assert.ok(reqPrompt.includes('不把文件清单或账本长明细贴进对话'))
  for (const re of [/拆解前必须先调用 collab_board_overview（toolBoardOverview）查看任务板/, /并调用 collab_read_ledger 查看相关协作框账本/, /不能猜测其他协作框已做过什么/, /引用具体任务号或账本（协作框\/文件）与文件路径/, /遇到重叠校验或「可能重复，先看账本」提示时，先查看对应任务号与账本再决定/]) {
    assert.match(reqPrompt, re)
  }
  for (const token of ['分工/编排', '每框原则上只给一个完整工作包', '不写实现子步骤', '内部实现由协作框自行规划', '只能把任务建议给', '未授权']) {
    assert.ok(reqPrompt.includes(token), `requirement prompt missing: ${token}`)
  }
})
