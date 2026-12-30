import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { boxLedgerMarkdown } from '../host/ledger.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}
const readMarkdown = (env, boxId) => fs.readFileSync(path.join(env.workspaceDir, '.collab', 'context', `${boxId}.md`), 'utf8')

async function setupTask(env, { boxCount = 1, boxIndex = 0, config = {} } = {}) {
  const names = ['A', 'B', 'C'].slice(0, Math.max(1, boxCount))
  const created = await createProjectWithBoxes(env, names, config)
  const { projectId, boxes, stewardSessionId } = created
  await env.engine.submitRequirement({ projectId, text: '账本接入测试' })
  const requirement = env.engine.getProject(projectId).requirements.at(-1)
  await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement.id, summary: '测试拆解',
    tasks: [planTask({ title: '账本任务一', description: '描述', acceptanceCriteria: ['验收'], boxId: boxes[boxIndex].boxId, dependencies: [], priority: 'P1' })],
  })
  const plan = env.engine.getProject(projectId).plans.at(-1)
  await env.engine.confirmPlan({ projectId, planId: plan.id })
  const task = env.engine.getProject(projectId).tasks.at(-1)
  assert.equal(task.status, 'running')
  return { ...created, task }
}

test('T-27 回报同步：回报字段写入账本、重复/迟到回报不重复写，Markdown 同步', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, task } = await setupTask(env)
  const boxId = boxes[0].boxId
  env.advance(1000)
  const report = await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done',
    summary: '完成解析与缓存', changedFiles: ['host\\a.js', 'tests\\a.test.js', 'host/a.js'],
    decisions: ['采用统一内容模型', '缓存按内容寻址'],
    interfaceChanges: ['parseAttachment 新增 options', 'updateBoxLedger 返回克隆'],
    artifacts: [{ title: '验证记录', path: 'docs/a.md' }], tests: ['node --test'],
  })
  assert.equal(report.accepted, true)
  assert.equal(report.duplicate, false)
  assert.equal(env.engine.getProject(projectId).tasks[0].status, 'review')
  let ledger = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.equal(ledger.completedTasks.length, 1)
  assert.deepEqual(ledger.completedTasks[0], {
    taskId: 'T-1', title: '账本任务一', summary: '完成解析与缓存',
    changedFiles: ['host/a.js', 'tests/a.test.js'],
    interfaceChanges: ['parseAttachment 新增 options', 'updateBoxLedger 返回克隆'],
    decisions: ['采用统一内容模型', '缓存按内容寻址'],
    artifacts: ['验证记录（docs/a.md）'],
    source: 'report:T-1', updatedAt: '2026-12-25T10:00:01.000Z',
  })
  // Report sync records key decisions in the task entry; acceptance moves them to ledger-level decisions (T-27).
  assert.deepEqual(ledger.decisions, [])
  assert.equal(ledger.source, 'report:T-1')
  assert.equal(ledger.updatedAt, '2026-12-25T10:00:01.000Z')
  const project = env.engine.getProject(projectId)
  const box = project.boxes.find(b => b.id === boxId)
  const md = readMarkdown(env, boxId)
  assert.equal(md, boxLedgerMarkdown(project, box, ledger))
  assert.ok(md.includes('完成解析与缓存'))
  assert.ok(md.includes('`host/a.js`、`tests/a.test.js`'))
  assert.ok(md.includes('接口变更：parseAttachment 新增 options；updateBoxLedger 返回克隆'))
  assert.ok(md.includes('- 关键决策：采用统一内容模型；缓存按内容寻址'))
  assert.ok(md.includes('- 来源：report:T-1；更新时间：2026-12-25T10:00:01.000Z'))
  assert.ok(md.includes('## 关键决策（0）'))

  // Duplicate/late report (task already review) changes nothing — no duplicate entry/decision/markdown rewrite.
  const beforeLedger = JSON.stringify(ledger)
  const beforeMd = md
  const duplicate = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done', summary: '重复摘要不应覆盖', changedFiles: ['x.js'], decisions: ['重复决策'] })
  assert.equal(duplicate.duplicate, true)
  const stale = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 9, outcome: 'failed', summary: '迟到失败' })
  assert.equal(stale.duplicate, true)
  ledger = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.equal(JSON.stringify(ledger), beforeLedger)
  assert.equal(readMarkdown(env, boxId), beforeMd)
  assert.equal(ledger.completedTasks.length, 1)
  assert.deepEqual(ledger.completedTasks[0].changedFiles, ['host/a.js', 'tests/a.test.js'])
})

test('T-27 验收写回：验收后自动把完成摘要/关键决策/文件写回账本并同步 Markdown，重复验收不重复写', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, task } = await setupTask(env)
  const boxId = boxes[0].boxId
  env.advance(1000)
  await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done',
    summary: '完成解析与缓存', changedFiles: ['host/a.js'], decisions: ['采用统一内容模型'],
    interfaceChanges: ['parseAttachment 新增 options'], artifacts: [{ title: '验证记录', path: 'docs/a.md' }],
  })
  let ledger = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.equal(ledger.completedTasks[0].source, 'report:T-1')
  assert.deepEqual(ledger.decisions, [])

  env.advance(1000)
  const accept = await env.engine.acceptTask({ projectId, taskId: task.id })
  assert.equal(accept.accepted, true)
  assert.equal(accept.status, 'done')
  const doneTask = env.engine.getProject(projectId).tasks[0]
  assert.equal(doneTask.status, 'done')
  assert.equal(doneTask.completedAt, '2026-12-25T10:00:02.000Z')
  ledger = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.equal(ledger.completedTasks.length, 1, 'acceptance upserts the same task, no duplicate')
  assert.deepEqual(ledger.completedTasks[0], {
    taskId: 'T-1', title: '账本任务一', summary: '完成解析与缓存',
    changedFiles: ['host/a.js'], interfaceChanges: ['parseAttachment 新增 options'],
    decisions: ['采用统一内容模型'], artifacts: ['验证记录（docs/a.md）'],
    source: 'accept:T-1', updatedAt: '2026-12-25T10:00:02.000Z',
  })
  assert.equal(ledger.decisions.length, 1)
  assert.deepEqual({ text: ledger.decisions[0].text, taskId: ledger.decisions[0].taskId, source: ledger.decisions[0].source }, {
    text: '采用统一内容模型', taskId: 'T-1', source: 'accept:T-1',
  })
  assert.equal(ledger.source, 'accept:T-1')
  assert.equal(ledger.updatedAt, '2026-12-25T10:00:02.000Z')
  const project = env.engine.getProject(projectId)
  const box = project.boxes.find(b => b.id === boxId)
  const md = readMarkdown(env, boxId)
  assert.equal(md, boxLedgerMarkdown(project, box, ledger))
  assert.ok(md.includes('## 关键决策（1）'))
  assert.ok(md.includes('采用统一内容模型（任务 T-1｜来源：accept:T-1｜更新时间：2026-12-25T10:00:02.000Z）'))
  assert.ok(md.includes('- 来源：accept:T-1；更新时间：2026-12-25T10:00:02.000Z'))
  assert.equal(md.includes('沿用 report'), false)
  // persisted in state
  const saved = JSON.parse(fs.readFileSync(env.stateFile, 'utf8'))
  const savedBox = saved.projects.find(p => p.id === projectId).boxes.find(b => b.id === boxId)
  assert.deepEqual(savedBox.ledger, ledger)

  // Repeated acceptance attempt: rejected, nothing appended/changed.
  const mdBefore = md
  await assert.rejects(() => env.engine.acceptTask({ projectId, taskId: task.id }), /只有待验收任务可以通过验收/)
  assert.equal((await env.engine.getBoxLedger({ projectId, boxId })).ledger.completedTasks.length, 1)
  assert.equal(readMarkdown(env, boxId), mdBefore)
  const late = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done', summary: '重复' })
  assert.equal(late.duplicate, true)
  assert.equal(readMarkdown(env, boxId), mdBefore)
})

test('T-27 自动验收路径：回报后自动验收，账本最终为验收写回状态（一条任务/不重复关键决策）', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, task } = await setupTask(env, { config: { acceptance: { autoApprove: true } } })
  const boxId = boxes[0].boxId
  env.advance(1000)
  const report = await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done',
    summary: '自动验收完成', changedFiles: ['host/a.js'], decisions: ['D1', 'D1'],
    interfaceChanges: ['I1'], artifacts: [{ title: '记录', path: 'docs/a.md' }],
  })
  assert.equal(report.accepted, true)
  assert.equal(report.autoAccepted, true)
  assert.equal(env.engine.getProject(projectId).tasks[0].status, 'done')
  const ledger = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.equal(ledger.completedTasks.length, 1)
  assert.equal(ledger.completedTasks[0].source, 'accept:T-1')
  assert.equal(ledger.completedTasks[0].summary, '自动验收完成')
  assert.deepEqual(ledger.completedTasks[0].changedFiles, ['host/a.js'])
  assert.equal(ledger.completedTasks[0].updatedAt, env.engine.getProject(projectId).tasks[0].completedAt)
  assert.deepEqual(ledger.decisions.map(d => d.text), ['D1'])
  assert.equal(ledger.decisions[0].taskId, 'T-1')
  assert.equal(ledger.decisions[0].source, 'accept:T-1')
  const md = readMarkdown(env, boxId)
  assert.equal(md, boxLedgerMarkdown(env.engine.getProject(projectId), env.engine.getProject(projectId).boxes.find(b => b.id === boxId), ledger))
  assert.ok(md.includes('自动验收完成'))
  assert.ok(md.includes('## 关键决策（1）'))
  assert.equal(md.includes('accept:T-1'), true)
  const late = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done', summary: '重复' })
  assert.equal(late.duplicate, true)
  assert.equal((await env.engine.getBoxLedger({ projectId, boxId })).ledger.completedTasks.length, 1)
})

test('T-27 VCS 合并路径：验收合并成功后写回账本（含实际合并文件），来源 accept 且告警为空', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, task } = await setupTask(env)
  const boxId = boxes[0].boxId
  const report = await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done',
    summary: '合并完成摘要', changedFiles: ['requested.js'], decisions: ['合并决策'], interfaceChanges: ['合并接口变更'],
  })
  assert.equal(report.duplicate, false)
  assert.equal(env.engine.getProject(projectId).tasks[0].status, 'review')
  let ledger = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.deepEqual(ledger.completedTasks[0].changedFiles, ['src/a.js'], 'report uses computed task-branch files under VCS')
  assert.equal(ledger.completedTasks[0].source, 'report:T-1')
  env.advance(1000)
  const accept = await env.engine.acceptTask({ projectId, taskId: task.id })
  assert.equal(accept.accepted, true)
  const doneTask = env.engine.getProject(projectId).tasks[0]
  assert.equal(doneTask.status, 'done')
  assert.ok(doneTask.events.some(e => e.type === 'branch_merged'), 'real finalize merge path ran')
  ledger = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.equal(ledger.completedTasks.length, 1)
  assert.equal(ledger.completedTasks[0].source, 'accept:T-1')
  assert.equal(ledger.completedTasks[0].summary, '合并完成摘要')
  assert.deepEqual(ledger.completedTasks[0].changedFiles, ['src/a.js'])
  assert.deepEqual(ledger.completedTasks[0].interfaceChanges, ['合并接口变更'])
  assert.deepEqual(ledger.decisions.map(d => d.text), ['合并决策'])
  assert.equal(ledger.updatedAt, doneTask.completedAt)
  const project = env.engine.getProject(projectId)
  assert.equal(project.alerts.filter(a => a.kind === 'box_ledger_sync_failed' && !a.resolvedAt).length, 0)
  assert.equal(readMarkdown(env, boxId), boxLedgerMarkdown(project, project.boxes.find(b => b.id === boxId), ledger))
})

test('T-27 账本读取/主动更新权限与来源：管家可读指定/全部账本（不读会话记录），协作框只能改自己的账本', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B'])
  const [a, b] = boxes
  let transcriptCalls = 0
  env.deps.readTranscript = async () => { transcriptCalls += 1; return [] }

  // Box A updates only its own ledger through the box-facing API; source is derived from the session.
  env.advance(1000)
  const updateA = await env.engine.toolUpdateBoxLedger({
    sessionId: a.sessionId,
    patch: {
      responsibilities: '负责 A 模块',
      decisions: ['A 决策'],
      completedTasks: [{ taskId: 'T-9', summary: '主动记录的完成项', changedFiles: ['src/a.js'], interfaceChanges: ['I-a'] }],
      fileOwnership: [{ path: 'src/a.js', taskId: 'T-9' }],
      handoffPoints: [{ otherBoxId: b.boxId, files: ['src/a.js'], note: '与 B 交接' }],
    },
  })
  assert.equal(updateA.ok, true)
  assert.equal(updateA.source, 'tool:box:BX-1')
  assert.equal(updateA.updatedAt, '2026-12-25T10:00:01.000Z')
  assert.match(updateA.note, /BX-1/)
  const ledgerA = (await env.engine.getBoxLedger({ projectId, boxId: a.boxId })).ledger
  assert.equal(ledgerA.source, 'tool:box:BX-1')
  assert.equal(ledgerA.completedTasks[0].source, 'tool:box:BX-1')
  assert.equal(ledgerA.completedTasks[0].summary, '主动记录的完成项')
  const ledgerB = (await env.engine.getBoxLedger({ projectId, boxId: b.boxId })).ledger
  assert.equal(ledgerB.completedTasks.length, 0, 'other box ledger remains independent')
  assert.equal(ledgerB.source, 'init:bindBox')

  // Box B updating its own ledger does not touch A.
  const updateB = await env.engine.toolUpdateBoxLedger({ sessionId: b.sessionId, patch: { openQuestions: ['B 的未决问题'] } })
  assert.equal(updateB.source, 'tool:box:BX-2')
  assert.equal((await env.engine.getBoxLedger({ projectId, boxId: a.boxId })).ledger.decisions.length, 1)
  assert.deepEqual((await env.engine.getBoxLedger({ projectId, boxId: b.boxId })).ledger.openQuestions.map(q => q.text), ['B 的未决问题'])

  // Steward can read all or one box ledger, with structure/updatedAt/source; no transcript reads.
  const all = await env.engine.toolReadLedgers({ sessionId: stewardSessionId })
  assert.equal(all.ok, true)
  assert.equal(all.count, 2)
  assert.deepEqual(all.ledgers.map(l => l.boxId).sort(), ['BX-1', 'BX-2'])
  const one = await env.engine.toolReadLedgers({ sessionId: stewardSessionId, boxId: a.boxId })
  assert.equal(one.count, 1)
  assert.equal(one.ledgers[0].boxId, a.boxId)
  assert.equal(one.ledgers[0].updatedAt, ledgerA.updatedAt)
  assert.equal(one.ledgers[0].source, 'tool:box:BX-1')
  assert.deepEqual(one.ledgers[0].ledger.completedTasks[0].changedFiles, ['src/a.js'])
  assert.equal(one.ledgers[0].ledger.fileOwnership[0].path, 'src/a.js')
  assert.equal(one.ledgers[0].ledger.handoffPoints[0].otherBoxId, 'BX-2')
  assert.equal(transcriptCalls, 0, 'ledger read never touches box session transcripts')
  await assert.rejects(() => env.engine.toolReadLedgers({ sessionId: stewardSessionId, boxId: 'BX-404' }), /协作框不存在/)
  // Steward/box/unknown session permissions.
  await assert.rejects(() => env.engine.toolReadLedgers({ sessionId: a.sessionId }), /只有本工程的管家会话可以读取/)
  await assert.rejects(() => env.engine.toolReadLedgers({ sessionId: 'session-nope' }), /只有本工程的管家会话可以读取/)
  await assert.rejects(() => env.engine.toolUpdateBoxLedger({ sessionId: stewardSessionId, patch: { decisions: ['x'] } }), /只有已绑定的协作框会话可以更新/)
  await assert.rejects(() => env.engine.toolUpdateBoxLedger({ sessionId: 'session-nope', patch: { decisions: ['x'] } }), /只有已绑定的协作框会话可以更新/)
  // Invalid box update leaves ledger/Markdown unchanged and throws a clear error.
  const mdBefore = readMarkdown(env, a.boxId)
  const ledgerBefore = JSON.stringify((await env.engine.getBoxLedger({ projectId, boxId: a.boxId })).ledger)
  await assert.rejects(() => env.engine.toolUpdateBoxLedger({ sessionId: a.sessionId, patch: { nope: [] } }), /账本不支持字段/)
  await assert.rejects(() => env.engine.toolUpdateBoxLedger({ sessionId: a.sessionId, patch: { completedTasks: [{ summary: '缺 taskId' }] } }), /taskId/)
  assert.equal(JSON.stringify((await env.engine.getBoxLedger({ projectId, boxId: a.boxId })).ledger), ledgerBefore)
  assert.equal(readMarkdown(env, a.boxId), mdBefore)
})

test('T-27 失败提示：账本写失败不阻断回报/验收，记录用户可见告警；恢复后验收可补写并解除告警', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, task } = await setupTask(env)
  const boxId = boxes[0].boxId
  // Make `.collab` unwritable by replacing its directory with a regular file.
  const collabDir = path.join(env.workspaceDir, '.collab')
  fs.rmSync(collabDir, { recursive: true, force: true })
  fs.writeFileSync(collabDir, 'blocked')
  const report = await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done',
    summary: '回报成功但账本写失败', changedFiles: ['host/a.js'], decisions: ['D1'], interfaceChanges: ['I1'],
  })
  assert.equal(report.accepted, true, 'report still committed when ledger write fails')
  assert.equal(report.duplicate, false)
  const project = env.engine.getProject(projectId)
  assert.equal(project.tasks[0].status, 'review')
  assert.equal(project.tasks[0].lastReport.summary, '回报成功但账本写失败')
  let alerts = project.alerts.filter(a => a.kind === 'box_ledger_sync_failed' && !a.resolvedAt)
  assert.equal(alerts.length, 1)
  assert.equal(alerts[0].taskId, task.id)
  assert.match(alerts[0].message, /账本写回失败|写回协作框.*账本失败/)
  assert.match(alerts[0].message, /T-1/)
  let ledger = env.engine.getProject(projectId).boxes.find(b => b.id === boxId).ledger
  assert.equal(ledger.completedTasks.length, 0, 'failed write leaves ledger state unchanged')
  assert.equal(project.events.some(e => e.type === 'box_ledger_sync_failed' && e.payload?.taskId === task.id), true)

  // Recover the workspace; acceptance writeback succeeds using task.lastReport and resolves the alert.
  fs.rmSync(collabDir, { force: true })
  const accept = await env.engine.acceptTask({ projectId, taskId: task.id })
  assert.equal(accept.accepted, true)
  assert.equal(env.engine.getProject(projectId).tasks[0].status, 'done')
  ledger = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.equal(ledger.completedTasks.length, 1)
  assert.equal(ledger.completedTasks[0].summary, '回报成功但账本写失败')
  assert.deepEqual(ledger.completedTasks[0].changedFiles, ['host/a.js'])
  assert.deepEqual(ledger.completedTasks[0].interfaceChanges, ['I1'])
  assert.equal(ledger.completedTasks[0].source, 'accept:T-1')
  assert.deepEqual(ledger.decisions.map(d => d.text), ['D1'])
  alerts = env.engine.getProject(projectId).alerts.filter(a => a.kind === 'box_ledger_sync_failed' && !a.resolvedAt)
  assert.equal(alerts.length, 0, 'successful writeback resolves the sync-failure alert')
  const md = readMarkdown(env, boxId)
  assert.ok(md.includes('回报成功但账本写失败'))
  assert.ok(md.includes('D1'))
})

test('T-27 验收时账本写失败：验收仍成功、任务 done、账本保留回报状态并给出告警', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, task } = await setupTask(env)
  const boxId = boxes[0].boxId
  await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done',
    summary: '回报已完成', changedFiles: ['host/a.js'], decisions: ['D1'], interfaceChanges: ['I1'],
  })
  assert.ok(readMarkdown(env, boxId).includes('回报已完成'))
  const collabDir = path.join(env.workspaceDir, '.collab')
  fs.rmSync(collabDir, { recursive: true, force: true })
  fs.writeFileSync(collabDir, 'blocked')
  const accept = await env.engine.acceptTask({ projectId, taskId: task.id })
  assert.equal(accept.accepted, true, 'acceptance still succeeds when ledger writeback fails')
  assert.equal(env.engine.getProject(projectId).tasks[0].status, 'done')
  const project = env.engine.getProject(projectId)
  const alerts = project.alerts.filter(a => a.kind === 'box_ledger_sync_failed' && !a.resolvedAt)
  assert.equal(alerts.length, 1)
  assert.match(alerts[0].message, /完成验收/)
  assert.match(alerts[0].message, /写回协作框.*账本失败/)
  // Ledger keeps the report state (source report:T-1) because the acceptance write failed atomically.
  const ledger = env.engine.getProject(projectId).boxes.find(b => b.id === boxId).ledger
  assert.equal(ledger.completedTasks.length, 1)
  assert.equal(ledger.completedTasks[0].source, 'report:T-1')
  assert.equal(ledger.updatedAt, ledger.completedTasks[0].updatedAt)
  // The Markdown write also failed atomically: `.collab` is still the blocking file, no partial file was written.
  assert.equal(fs.statSync(path.join(env.workspaceDir, '.collab')).isFile(), true)
  assert.equal(fs.existsSync(path.join(env.workspaceDir, '.collab', 'context', 'BX-1.md')), false)
})
