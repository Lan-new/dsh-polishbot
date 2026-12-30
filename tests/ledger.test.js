import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Workbench } from '../host/engine.js'
import { createEnv, createProjectWithBoxes, planTask, lastDispatch } from './helpers.js'
import { boxLedgerMarkdown, boxLedgerRelativePath, normalizeLedgerPath } from '../host/ledger.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}

const readMarkdown = (env, boxId) => fs.readFileSync(path.join(env.workspaceDir, '.collab', 'context', `${boxId}.md`), 'utf8')
const ledgerKeys = ['schemaVersion', 'responsibilities', 'completedTasks', 'decisions', 'contracts', 'openQuestions', 'knownRisks', 'fileOwnership', 'handoffPoints', 'updatedAt', 'source']

test('T-26 账本初始化：每个协作框独立空账本与首次 Markdown（含更新时间/来源），原有协作框字段保留', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['服务器联网部署', '系统主体构建工程'])
  const project = env.engine.getProject(projectId)
  assert.equal(project.boxes.length, 2)
  for (const box of project.boxes) {
    assert.deepEqual(Object.keys(box.ledger), ledgerKeys)
    assert.equal(box.ledger.schemaVersion, 1)
    assert.equal(box.ledger.responsibilities, box.responsibilities, '初始长期职责来自协作框职责')
    for (const field of ['completedTasks', 'decisions', 'contracts', 'openQuestions', 'knownRisks', 'fileOwnership', 'handoffPoints']) {
      assert.deepEqual(box.ledger[field], [], `${box.id}.${field} 初始为空数组`)
    }
    assert.equal(box.ledger.source, 'init:bindBox')
    assert.equal(box.ledger.updatedAt, '2026-12-25T10:00:00.000Z')
    // Existing box fields are untouched.
    assert.ok(box.id && box.name && box.sessionId && box.responsibilities && Array.isArray(box.scopePaths))
    assert.equal(box.stewardControllable, true)
    // First creation writes the Markdown fact-source file with metadata and empty sections.
    const file = path.join(env.workspaceDir, '.collab', 'context', `${box.id}.md`)
    assert.equal(fs.existsSync(file), true)
    assert.equal(boxLedgerRelativePath(box.id), `.collab/context/${box.id}.md`)
    const md = fs.readFileSync(file, 'utf8')
    assert.match(md, new RegExp(`^# 协作框交接账本 · ${box.id}「${box.name}」`))
    assert.ok(md.includes(`- 更新时间：${box.ledger.updatedAt}`))
    assert.ok(md.includes(`- 来源：${box.ledger.source}`))
    assert.ok(md.includes('## 长期职责'))
    assert.ok(md.includes(box.responsibilities))
    assert.ok(md.includes('## 已完成任务（0）'))
    assert.ok(md.includes('## 关键决策（0）'))
    assert.ok(md.includes('## 约定 / 接口契约（0）'))
    assert.ok(md.includes('## 未决问题（0）'))
    assert.ok(md.includes('## 已知风险（0）'))
    assert.ok(md.includes('## 相关文件 / 模块归属（0）'))
    assert.ok(md.includes('## 与其他协作框的交接点（0）'))
    assert.ok(md.includes('（暂无）'))
    // Markdown equals the pure renderer for the stored ledger.
    assert.equal(md, boxLedgerMarkdown(project, box, box.ledger))
  }
  // Two boxes have independent ledgers/files.
  assert.notEqual(readMarkdown(env, boxes[0].boxId), readMarkdown(env, boxes[1].boxId))
  // Snapshot exposes box ledger while preserving existing view fields.
  const snap = await env.engine.snapshot({ projectId })
  const viewed = snap.project.boxes.find(b => b.id === boxes[0].boxId)
  assert.ok(viewed.ledger)
  assert.equal(viewed.name, '服务器联网部署')
  assert.equal(viewed.responsibilities, '服务器联网部署相关开发')
  assert.ok(Array.isArray(viewed.queue))
  assert.equal(typeof viewed.status, 'string')
})

test('T-26 字段更新、追加/去重、completedTasks upsert、replaceFields 与 Markdown 同步', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['服务器联网部署', '系统主体构建工程'])
  const boxId = boxes[0].boxId
  env.advance(1000)
  const r1 = await env.engine.updateBoxLedger({
    projectId, boxId, source: 'tool:box:BX-1',
    patch: {
      responsibilities: '负责附件、管家与部署相关模块',
      completedTasks: [{
        taskId: 'T-1',
        title: '实现附件解析',
        summary: '完成解析层与缓存',
        changedFiles: ['host\\attachment-content.js', './tests/attachment-content.test.js', 'host/attachment-content.js'],
        interfaceChanges: ['parseAttachment(input, options) 返回 ContentModel'],
        decisions: ['采用统一内容模型'],
        artifacts: [{ title: '实现记录', path: 'docs/附件解析与内容模型-T21-实现与验证记录.md' }],
      }],
      decisions: ['采用统一内容模型', { text: '缓存按内容寻址', taskId: 'T-1' }],
      contracts: ['parseAttachment(input) 返回统一内容模型'],
      openQuestions: ['扫描件 PDF 是否默认 OCR'],
      knownRisks: ['MinerU 依赖本机环境'],
      fileOwnership: [
        'host/attachment-content.js',
        { path: 'host\\engine.js', module: 'ledger', taskId: 'T-1', note: '账本集成' },
      ],
      handoffPoints: [{ otherBoxId: 'BX-2', files: ['host\\engine.js'], note: '回报同步字段需对齐', taskId: 'T-1' }],
    },
  })
  assert.equal(r1.source, 'tool:box:BX-1')
  assert.equal(r1.updatedAt, '2026-12-25T10:00:01.000Z')
  assert.equal(r1.markdownPath, path.join(env.workspaceDir, '.collab', 'context', 'BX-1.md'))
  assert.equal(r1.relativePath, '.collab/context/BX-1.md')
  let ledger = r1.ledger
  assert.equal(ledger.responsibilities, '负责附件、管家与部署相关模块')
  assert.equal(ledger.completedTasks.length, 1)
  assert.deepEqual(ledger.completedTasks[0], {
    taskId: 'T-1', title: '实现附件解析', summary: '完成解析层与缓存',
    changedFiles: ['host/attachment-content.js', 'tests/attachment-content.test.js'],
    interfaceChanges: ['parseAttachment(input, options) 返回 ContentModel'],
    decisions: ['采用统一内容模型'],
    artifacts: ['实现记录（docs/附件解析与内容模型-T21-实现与验证记录.md）'],
    source: 'tool:box:BX-1', updatedAt: '2026-12-25T10:00:01.000Z',
  })
  assert.deepEqual(ledger.decisions.map(d => d.text), ['采用统一内容模型', '缓存按内容寻址'])
  assert.equal(ledger.decisions[1].taskId, 'T-1')
  assert.equal(ledger.decisions[0].source, 'tool:box:BX-1')
  assert.deepEqual(ledger.contracts.map(c => c.text), ['parseAttachment(input) 返回统一内容模型'])
  assert.deepEqual(ledger.openQuestions.map(q => q.text), ['扫描件 PDF 是否默认 OCR'])
  assert.deepEqual(ledger.knownRisks.map(r => r.text), ['MinerU 依赖本机环境'])
  assert.deepEqual(ledger.fileOwnership, [
    { path: 'host/attachment-content.js', module: '', taskId: '', note: '', source: 'tool:box:BX-1', updatedAt: '2026-12-25T10:00:01.000Z' },
    { path: 'host/engine.js', module: 'ledger', taskId: 'T-1', note: '账本集成', source: 'tool:box:BX-1', updatedAt: '2026-12-25T10:00:01.000Z' },
  ])
  assert.deepEqual(ledger.handoffPoints, [{
    otherBoxId: 'BX-2', files: ['host/engine.js'], note: '回报同步字段需对齐', taskId: 'T-1',
    source: 'tool:box:BX-1', updatedAt: '2026-12-25T10:00:01.000Z',
  }])
  assert.equal(ledger.updatedAt, '2026-12-25T10:00:01.000Z')
  assert.equal(ledger.source, 'tool:box:BX-1')
  assert.equal(normalizeLedgerPath('./a\\b//c/'), 'a/b/c')

  // First update Markdown: exact renderer output, all sections/metadata present, independent BX-2 unchanged.
  const project = env.engine.getProject(projectId)
  const box = project.boxes.find(b => b.id === boxId)
  let md = readMarkdown(env, boxId)
  assert.equal(md, boxLedgerMarkdown(project, box, ledger))
  for (const needle of [
    '# 协作框交接账本 · BX-1', `- 更新时间：${ledger.updatedAt}`, `- 来源：${ledger.source}`,
    '负责附件、管家与部署相关模块', '### T-1 实现附件解析', '结论：完成解析层与缓存',
    '`host/attachment-content.js`', '`tests/attachment-content.test.js`',
    '接口变更：parseAttachment(input, options) 返回 ContentModel',
    '- 关键决策：采用统一内容模型', '产物：实现记录', '## 关键决策（2）', '缓存按内容寻址',
    '## 约定 / 接口契约（1）', '## 未决问题（1）', '## 已知风险（1）',
    '`host/engine.js`', '模块：ledger', '↔ BX-2', '回报同步字段需对齐',
  ]) assert.ok(md.includes(needle), `Markdown missing: ${needle}`)
  const bx2 = await env.engine.getBoxLedger({ projectId, boxId: boxes[1].boxId })
  assert.equal(bx2.ledger.decisions.length, 0)
  assert.equal(bx2.ledger.completedTasks.length, 0)
  assert.equal(readMarkdown(env, boxes[1].boxId).includes('负责附件'), false)

  // Partial completedTasks upsert uses same taskId: supplied fields replace (alias `files` overrides), omitted fields are preserved; no duplicate entry.
  env.advance(1000)
  const r2 = await env.engine.updateBoxLedger({
    projectId, boxId, source: 'report:T-1',
    patch: {
      completedTasks: [{ taskId: 'T-1', summary: '完成解析层与缓存（已补测）', files: ['host/new.js'] }],
      decisions: [{ text: '采用统一内容模型', taskId: 'T-1' }, { text: '重复追加应去重' }, { text: '重复追加应去重' }],
      fileOwnership: [{ path: 'host/engine.js', module: 'ledger', taskId: 'T-1' }, { path: 'host/engine.js', module: 'ledger', taskId: 'T-2' }],
      handoffPoints: [{ otherBoxId: 'BX-2', files: ['host/engine.js'], note: '回报同步字段需对齐', taskId: 'T-1' }],
    },
  })
  ledger = r2.ledger
  assert.equal(r2.updatedAt, '2026-12-25T10:00:02.000Z')
  assert.equal(r2.source, 'report:T-1')
  assert.equal(ledger.completedTasks.length, 1, 'same taskId is updated in place')
  assert.equal(ledger.completedTasks[0].summary, '完成解析层与缓存（已补测）')
  assert.deepEqual(ledger.completedTasks[0].changedFiles, ['host/new.js'], 'files alias overrides changedFiles')
  assert.equal(ledger.completedTasks[0].title, '实现附件解析', 'title preserved')
  assert.deepEqual(ledger.completedTasks[0].interfaceChanges, ['parseAttachment(input, options) 返回 ContentModel'], 'interfaceChanges preserved')
  assert.deepEqual(ledger.completedTasks[0].decisions, ['采用统一内容模型'])
  assert.equal(ledger.completedTasks[0].source, 'report:T-1')
  assert.equal(ledger.completedTasks[0].updatedAt, '2026-12-25T10:00:02.000Z')
  assert.deepEqual(ledger.decisions.map(d => d.text), ['采用统一内容模型', '缓存按内容寻址', '重复追加应去重'])
  assert.equal(ledger.fileOwnership.length, 3, 'same path/module with a different taskId is kept; exact duplicate would dedupe')
  assert.equal(ledger.handoffPoints.length, 1, 'duplicate handoff point deduped')
  md = readMarkdown(env, boxId)
  assert.equal(md, boxLedgerMarkdown(project, box, ledger))
  assert.ok(md.includes('完成解析层与缓存（已补测）'))
  assert.equal(md.includes('完成解析层与缓存\n'), false)
  assert.equal((md.match(/- 重复追加应去重/g) || []).length, 1)

  // Explicit replaceFields: replace one list, clear another when omitted; Markdown stays consistent.
  env.advance(1000)
  const r3 = await env.engine.updateBoxLedger({
    projectId, boxId, source: 'steward:manual',
    replaceFields: ['openQuestions', 'knownRisks', 'decisions'],
    patch: { openQuestions: ['只剩新问题'], decisions: [] },
  })
  ledger = r3.ledger
  assert.deepEqual(ledger.openQuestions.map(q => q.text), ['只剩新问题'])
  assert.deepEqual(ledger.knownRisks, [])
  assert.deepEqual(ledger.decisions, [])
  assert.equal(ledger.contracts.length, 1, 'fields not in replaceFields are untouched')
  assert.equal(ledger.completedTasks.length, 1)
  md = readMarkdown(env, boxId)
  assert.equal(md, boxLedgerMarkdown(project, box, ledger))
  assert.ok(md.includes('## 关键决策（0）'))
  assert.ok(md.includes('## 已知风险（0）'))
  assert.ok(md.includes('## 未决问题（1）'))
  assert.ok(md.includes('只剩新问题'))
  assert.equal(md.includes('MinerU 依赖本机环境'), false)

  // State file persisted the full normalized ledger.
  const saved = JSON.parse(fs.readFileSync(env.stateFile, 'utf8'))
  const savedBox = saved.projects.find(p => p.id === projectId).boxes.find(b => b.id === boxId)
  assert.deepEqual(savedBox.ledger, ledger)

  // Validation errors do not mutate ledger/Markdown.
  const before = JSON.stringify(ledger)
  const mdBefore = md
  await assert.rejects(() => env.engine.updateBoxLedger({ projectId, boxId, patch: { nope: [] } }), /账本不支持字段：nope/)
  await assert.rejects(() => env.engine.updateBoxLedger({ projectId, boxId, patch: { decisions: 'not-array' } }), /decisions 必须是数组/)
  await assert.rejects(() => env.engine.updateBoxLedger({ projectId, boxId, patch: { completedTasks: [{ summary: '无任务号' }] } }), /taskId/)
  await assert.rejects(() => env.engine.updateBoxLedger({ projectId, boxId, patch: {}, replaceFields: ['responsibilities'] }), /replaceFields 只能包含数组字段/)
  const after = await env.engine.getBoxLedger({ projectId, boxId })
  assert.equal(JSON.stringify(after.ledger), before)
  assert.equal(readMarkdown(env, boxId), mdBefore)
  await assert.rejects(() => env.engine.getBoxLedger({ projectId, boxId: 'BX-999' }), /协作框不存在/)
})

test('T-26 持久化/重启读取、旧状态迁移与 Markdown 缺失自愈；读取返回克隆', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B'])
  const boxId = boxes[0].boxId
  await env.engine.updateBoxLedger({
    projectId, boxId, source: 'tool:box',
    patch: {
      responsibilities: '持久化职责',
      completedTasks: [{ taskId: 'T-7', summary: '重启前完成', changedFiles: ['host/x.js'], interfaceChanges: [] }],
      decisions: ['重启后保留'],
      contracts: ['契约保留'],
      openQuestions: ['问题保留'],
      knownRisks: ['风险保留'],
      fileOwnership: [{ path: 'host/x.js', taskId: 'T-7' }],
      handoffPoints: [{ otherBoxId: 'BX-2', files: ['host/x.js'], note: '交接保留' }],
    },
  })
  const before = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  const mdBefore = readMarkdown(env, boxId)
  await env.engine.persist()

  // A fresh Workbench reading the same state file keeps ledger + Markdown.
  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  const reloaded = await engine2.getBoxLedger({ projectId, boxId })
  assert.deepEqual(reloaded.ledger, before)
  assert.equal(readMarkdown(env, boxId), mdBefore)
  assert.equal(reloaded.markdownPath, path.join(env.workspaceDir, '.collab', 'context', 'BX-1.md'))
  const list = await engine2.listBoxLedgers({ projectId })
  assert.equal(list.count, 2)
  assert.deepEqual(list.ledgers.find(x => x.boxId === boxId).ledger, before)
  assert.deepEqual(list.ledgers.find(x => x.boxId === boxes[1].boxId).ledger.decisions, [])
  // Returned ledgers are defensive clones.
  reloaded.ledger.responsibilities = '外部修改'
  const again = await engine2.getBoxLedger({ projectId, boxId })
  assert.equal(again.ledger.responsibilities, '持久化职责')

  // Missing Markdown is regenerated on read/sync; explicit sync forces rewrite.
  fs.rmSync(path.join(env.workspaceDir, '.collab', 'context', 'BX-1.md'))
  const healed = await engine2.getBoxLedger({ projectId, boxId })
  assert.equal(fs.existsSync(healed.markdownPath), true)
  assert.equal(readMarkdown(env, boxId), boxLedgerMarkdown(engine2.getProject(projectId), engine2.getProject(projectId).boxes.find(b => b.id === boxId), healed.ledger))
  fs.writeFileSync(path.join(env.workspaceDir, '.collab', 'context', 'BX-1.md'), 'stale content')
  const forced = await engine2.syncBoxLedgerMarkdown({ projectId, boxId })
  assert.equal(forced.relativePath, '.collab/context/BX-1.md')
  assert.equal(readMarkdown(env, boxId).includes('stale content'), false)
  assert.deepEqual(forced.ledger, before)

  // Legacy state (box without ledger): init migrates to a complete empty ledger and creates Markdown files.
  const raw = JSON.parse(fs.readFileSync(env.stateFile, 'utf8'))
  const savedProject = raw.projects.find(p => p.id === projectId)
  for (const b of savedProject.boxes) delete b.ledger
  fs.writeFileSync(env.stateFile, JSON.stringify(raw, null, 2), 'utf8')
  for (const b of savedProject.boxes) fs.rmSync(path.join(env.workspaceDir, '.collab', 'context', `${b.id}.md`), { force: true })
  const engine3 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine3.init()
  const migrated = engine3.getProject(projectId)
  for (const b of migrated.boxes) {
    assert.deepEqual(Object.keys(b.ledger), ledgerKeys)
    assert.equal(b.ledger.responsibilities, b.responsibilities)
    assert.equal(b.ledger.source, 'init')
    assert.equal(fs.existsSync(path.join(env.workspaceDir, '.collab', 'context', `${b.id}.md`)), true)
    for (const field of ['completedTasks', 'decisions', 'contracts', 'openQuestions', 'knownRisks', 'fileOwnership', 'handoffPoints']) assert.deepEqual(b.ledger[field], [])
  }
})

test('T-26 账本同步不影响既有任务/回报/验收流程，且原状态结构保留', async t => {
  const env = createEnv(); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A'], { acceptance: { autoApprove: true } })
  const boxId = boxes[0].boxId
  await env.engine.submitRequirement({ projectId, text: '账本回归' })
  const requirement = env.engine.getProject(projectId).requirements[0]
  await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId: requirement.id, summary: 's',
    tasks: [planTask({ title: '任务一', description: 'd', acceptanceCriteria: ['a'], boxId, dependencies: [], priority: 'P1' })],
  })
  const plan = env.engine.getProject(projectId).plans[0]
  await env.engine.confirmPlan({ projectId, planId: plan.id })
  const task = env.engine.getProject(projectId).tasks[0]
  assert.equal(task.status, 'running')
  const before = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  const mdBefore = readMarkdown(env, boxId)
  const report = await env.engine.report({ sessionId: boxes[0].sessionId, taskId: task.id, attempt: 1, outcome: 'done', summary: '任务一完成', changedFiles: ['src/a.js'], tests: ['ok'] })
  assert.equal(report.duplicate, false)
  const finished = env.engine.getProject(projectId).tasks[0]
  assert.equal(finished.status, 'done')
  assert.equal(finished.lastReport.summary, '任务一完成')
  // T-27 wires report/auto-accept into the ledger: the same task entry is upserted
  // (one entry, final source accept:T-1) and the Markdown stays consistent, while
  // the original report/acceptance flow and old box fields are unchanged.
  const after = (await env.engine.getBoxLedger({ projectId, boxId })).ledger
  assert.equal(after.completedTasks.length, 1)
  assert.equal(after.completedTasks[0].taskId, 'T-1')
  assert.equal(after.completedTasks[0].summary, '任务一完成')
  assert.equal(after.completedTasks[0].source, 'accept:T-1')
  assert.deepEqual(after.completedTasks[0].changedFiles, ['src/a.js'])
  assert.equal(after.responsibilities, before.responsibilities)
  assert.notEqual(readMarkdown(env, boxId), mdBefore)
  const project = env.engine.getProject(projectId)
  const box = project.boxes.find(b => b.id === boxId)
  assert.equal(readMarkdown(env, boxId), boxLedgerMarkdown(project, box, after))
  // Existing state structure / snapshot stays intact alongside box.ledger.
  assert.equal(box.sessionId, boxes[0].sessionId)
  assert.equal(box.responsibilities, 'A相关开发')
  assert.deepEqual(box.scopePaths, ['src'])
  assert.equal(box.stewardControllable, true)
  assert.equal(box.ledger.source, 'accept:T-1')
  const snap = await env.engine.snapshot({ projectId })
  assert.equal(snap.project.boxes[0].ledger.updatedAt, before.updatedAt)
  assert.ok(Array.isArray(snap.project.tasks) && snap.project.tasks.length === 1)
  assert.ok(lastDispatch(env, 'steward'), '原有派发/会话流程仍正常')
})
