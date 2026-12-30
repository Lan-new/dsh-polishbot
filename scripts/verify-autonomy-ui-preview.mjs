#!/usr/bin/env node
/**
 * T-51 — real production Workbench preview for milestone start time / full autonomy UI.
 * Component-level preview (real Workbench + real styles.js + headless Edge); stubs
 * only RPC/state with a mutable in-page T-50 fixture. No DSH state / P-3 files touched.
 * Outputs: docs/evidence/t51/*
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = path.resolve(import.meta.dirname, '..')
const require = createRequire(import.meta.url)
const dshRoot = process.env.DSH_CHECKOUT || 'D:/dsh-0.2.2-rc.5'
const edgePath = process.env.EDGE_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p))
if (!edgePath) { console.error('msedge.exe not found; set EDGE_PATH'); process.exit(1) }
const evidenceDir = path.join(root, 'docs/evidence/t51')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'autonomy-preview.html')
const resultPath = path.join(evidenceDir, 'autonomy-preview-result.json')

async function loadEsbuild() {
  const candidates = []
  if (process.env.ESBUILD_MODULE) candidates.push(process.env.ESBUILD_MODULE)
  try { candidates.push(require.resolve('esbuild')) } catch { /* not local */ }
  candidates.push(path.join(dshRoot, 'node_modules/esbuild/lib/main.js'))
  const pnpm = path.join(dshRoot, 'node_modules/.pnpm')
  if (fs.existsSync(pnpm)) for (const name of fs.readdirSync(pnpm).filter(n => n.startsWith('esbuild@'))) candidates.push(path.join(pnpm, name, 'node_modules/esbuild/lib/main.js'))
  for (const candidate of candidates) {
    try { const mod = await import(pathToFileURL(candidate).href); const build = mod.build ? mod : mod.default; if (build && typeof build.build === 'function') return build } catch { /* next */ }
  }
  throw new Error('esbuild not found')
}
function findPnpmPackage(prefix) {
  const pnpm = path.join(dshRoot, 'node_modules/.pnpm')
  for (const name of fs.readdirSync(pnpm).filter(n => n.startsWith(prefix))) {
    const pkg = path.join(pnpm, name, 'node_modules', prefix.replace(/@.*$/, ''))
    if (fs.existsSync(pkg)) return pkg
  }
  throw new Error(`package ${prefix} not found`)
}
const esbuild = await loadEsbuild()
const reactDir = path.dirname(findPnpmPackage('react@'))
const reactDomDir = path.dirname(findPnpmPackage('react-dom@'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t51-preview-'))
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const now = Date.now()
const day = 86400000
const iso = offset => new Date(now + offset * day).toISOString()
const dateOnly = offset => new Date(now + offset * day).toISOString().slice(0, 10)
const localAt = (offset, hh, mm) => { const d = new Date(now + offset * day); d.setHours(hh, mm || 0, 0, 0); const p = n => String(n).padStart(2, '0'); return Math.round(d.getTime() / 60000) * 60000 === 0 ? '' : (dateOnly(offset) + 'T' + p(hh) + ':' + p(mm || 0)) }
const PAST_START = localAt(-1, 9, 0)
const FUTURE_START = localAt(2, 10, 30)
const OLD_START = localAt(-2, 9, 0)
window.__t51Calls = []
window.__t51Fixtures = { PAST_START, FUTURE_START, OLD_START, futureNew: '2026-12-30T09:30' }
const emptyLedger = { schemaVersion: 1, responsibilities: '', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] }
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '宿主/引擎', scopePaths: ['host/engine.js'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', responsibilities: '提示词', scopePaths: ['prompt-presets/'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', responsibilities: '对话框', scopePaths: ['client/main.jsx'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', responsibilities: 'UI 设计', scopePaths: ['client/styles.js'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
]
const milestones = [
  { id: 'M-1', projectId: 'P-51', name: 'v1 自主启动', description: '已到开始时间的自主里程碑', dueDate: dateOnly(6), startAt: PAST_START, autonomyStoppedAt: null, autonomyStatus: 'active', autonomyActive: true, autonomyReached: true },
  { id: 'M-2', projectId: 'P-51', name: 'v2 计划开始', description: '未到开始时间', dueDate: dateOnly(12), startAt: FUTURE_START, autonomyStoppedAt: null, autonomyStatus: 'scheduled', autonomyActive: false, autonomyReached: false },
  { id: 'M-3', projectId: 'P-51', name: 'v3 已停止自主', description: '显式停止', dueDate: dateOnly(15), startAt: OLD_START, autonomyStoppedAt: iso(-1), autonomyStatus: 'stopped', autonomyActive: false, autonomyReached: true },
  { id: 'M-4', projectId: 'P-51', name: 'v4 普通里程碑', description: '没有开始时间', dueDate: dateOnly(20), startAt: null, autonomyStoppedAt: null, autonomyStatus: 'disabled', autonomyActive: false, autonomyReached: false },
]
const baseTask = { priority: 'P1', dependencies: [], tags: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0 }
const tasks = [
  { ...baseTask, id: 'T-1', title: '自主范围内的待开工任务', description: '自主里程碑内自动开工', acceptanceCriteria: ['可验证'], boxId: 'BX-1', boxName: boxes[0].name, status: 'ready', requirementId: 'R-51', milestoneId: 'M-1', milestoneName: 'v1 自主启动', deadline: dateOnly(3), gate2Approved: true },
  { ...baseTask, id: 'T-2', title: '计划开始后被时间门拦截', description: '未到时间不派发', acceptanceCriteria: ['可验证'], boxId: 'BX-2', boxName: boxes[1].name, status: 'ready', requirementId: 'R-51', milestoneId: 'M-2', milestoneName: 'v2 计划开始', deadline: dateOnly(5), holdReason: '等待里程碑「v2 计划开始」开始时间到达后再派发', priority: 'P0' },
  { ...baseTask, id: 'T-3', title: '已停止自主后的阻塞任务', description: '回到人工处理', acceptanceCriteria: ['可验证'], boxId: 'BX-3', boxName: boxes[2].name, status: 'blocked', requirementId: 'R-51', milestoneId: 'M-3', milestoneName: 'v3 已停止自主', blockReason: 'needs_input', priority: 'P1' },
  { ...baseTask, id: 'T-4', title: '无开始时间的普通任务', description: '行为不变', acceptanceCriteria: ['可验证'], boxId: 'BX-1', boxName: boxes[0].name, status: 'todo', requirementId: 'R-51', milestoneId: 'M-4', milestoneName: 'v4 普通里程碑', deadline: dateOnly(1), priority: 'P2' },
  { ...baseTask, id: 'T-5', title: '无里程碑的已完成任务', description: '人工/全局自动验收', acceptanceCriteria: ['可验证'], boxId: 'BX-4', boxName: boxes[3].name, status: 'done', requirementId: 'R-51', milestoneId: null, milestoneName: '', completedAt: iso(-1), autoAccepted: true, autoAcceptedAt: iso(-1), priority: 'P2' },
  { ...baseTask, id: 'T-6', title: '自主范围待验收任务', description: '自主范围自动验收', acceptanceCriteria: ['可验证'], boxId: 'BX-2', boxName: boxes[1].name, status: 'review', requirementId: 'R-51', milestoneId: 'M-1', milestoneName: 'v1 自主启动', deadline: dateOnly(2), priority: 'P1' },
  { ...baseTask, id: 'T-7', title: '已自动验收任务', description: '自动验收完成', acceptanceCriteria: ['可验证'], boxId: 'BX-4', boxName: boxes[3].name, status: 'done', requirementId: 'R-51', milestoneId: 'M-1', milestoneName: 'v1 自主启动', completedAt: iso(-1), autoAccepted: true, autoAcceptedAt: iso(-1), priority: 'P1' },
]
const audit = [
  ['AU-1', 'plan_confirmed', null, 'PL-50', '自动确认 PL-50：全部工作包属于已开始的自主里程碑', null],
  ['AU-2', 'overlap_acknowledged', 'T-1', 'PL-50', '自动放行重叠/可能重复提示（历史账本重叠）', null],
  ['AU-3', 'gate2_confirmed', 'T-1', null, '自动确认开工 T-1（自主里程碑）', null],
  ['AU-4', 'task_dispatched', 'T-6', null, '自动派发 T-6 到 BX-2', null],
  ['AU-5', 'task_accepted', 'T-7', null, '自动验收通过 T-7（校验/合并通过）', null],
  ['AU-6', 'approval_allowed', 'T-6', null, '自动放行命令/工具审批：pwsh', { toolName: 'pwsh', reason: '运行单元测试' }],
  ['AU-7', 'box_question_auto_answered', 'T-3', null, '自动回复协作框 needs_input（第 1 次）', null],
  ['AU-8', 'steward_question_auto_answered', null, 'PL-50', '自动裁决管家提问：由管家自行决定并继续', null],
  ['AU-9', 'task_accept_failed', 'T-6', null, '自动验收校验失败，任务保持阻塞', null],
  ['AU-10', 'autonomy_unresolved', 'T-3', null, '自主自动裁决达到上限，保留给用户', null],
]
const auditEntries = audit.map(([id, action, taskId, planId, basis, approval], index) => {
  const task = tasks.find(t => t.id === taskId) || null
  const ms = task ? milestones.find(m => m.id === task.milestoneId) : milestones[0]
  return { id, at: iso(-0.2 + index * 0.01), auto: true, autonomous: true, action, milestoneId: ms ? ms.id : null, milestoneName: ms ? ms.name : 'v1 自主启动', startAt: ms ? ms.startAt : PAST_START, milestones: ms ? [{ id: ms.id, name: ms.name, startAt: ms.startAt }] : [], taskId: taskId || null, taskTitle: task ? task.title : '', planId: planId || null, questionId: taskId === 'T-3' ? 'Q-77' : null, approval: approval || null, basis, detail: action === 'task_accept_failed' ? { reason: 'verify_failed' } : null }
})
const project = {
  id: 'P-51', name: '全面自主验收工程', workspaceDir: 'D:/DSH work/plugin creat', workspaceId: 'ws-51', repoRoot: 'D:/DSH work/plugin creat/dsh-collab-workbench',
  config: { vcs: { enabled: false, integrationBranch: 'steward/integration', prStrategy: 'perRequirement', prTarget: 'main', verifyCommand: '', worktreeCleanup: 'keep', worktreeBaseDir: '' }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'task' }, steward: { provider: 'deepseek', model: 'deepseek-chat', persona: '', permissionPreset: 'default', canWriteProjectFiles: false }, retry: { max: 3 }, patrol: { intervalSec: 60 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, board: { hiddenColumns: [], sortBy: 'priority' } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones, requirements: [{ id: 'R-51', title: '里程碑开始时间与全面自主 UI', status: 'in_progress' }],
  plans: [{
    id: 'PL-51', requirementId: 'R-51', status: 'pending', summary: '分工方案：自主任务 + 普通任务混合，需人工确认。', updatedAt: iso(0),
    tasks: [
      { key: 'pt-1', title: '自主里程碑内的工作包', description: '已到开始时间', acceptanceCriteria: ['可验证'], boxId: 'BX-1', priority: 'P1', dependsOn: [], tags: [], touches: [], deadline: dateOnly(2), milestone: 'v1 自主启动' },
      { key: 'pt-2', title: '普通里程碑的工作包', description: '无开始时间', acceptanceCriteria: ['可验证'], boxId: 'BX-2', priority: 'P2', dependsOn: [], tags: [], touches: [], deadline: dateOnly(4), milestone: 'v4 普通里程碑' },
    ],
  }],
  questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat: [], autonomyAudit: auditEntries, createdAt: iso(-20), integrationWorktreePath: '',
}
function syncAutonomy() {
  const current = Date.now()
  for (const m of milestones) {
    m.startAt = m.startAt || null
    m.autonomyStoppedAt = m.autonomyStoppedAt || null
    if (!m.startAt) { m.autonomyStatus = 'disabled'; m.autonomyActive = false; m.autonomyReached = false; continue }
    const startMs = new Date(m.startAt).getTime()
    m.autonomyReached = current >= startMs
    if (m.autonomyStoppedAt) { m.autonomyStatus = 'stopped'; m.autonomyActive = false }
    else if (m.autonomyReached) { m.autonomyStatus = 'active'; m.autonomyActive = true }
    else { m.autonomyStatus = 'scheduled'; m.autonomyActive = false }
  }
  for (const t of tasks) {
    const m = milestones.find(x => x.id === t.milestoneId) || null
    t.milestoneStartAt = m ? (m.startAt || null) : null
    t.milestoneAutonomyStatus = m ? m.autonomyStatus : 'disabled'
    t.autonomyActive = Boolean(m && m.autonomyActive)
  }
}
syncAutonomy()
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
const snap = {
  now: iso(0),
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: 7, running: 0, review: 1, blocked: 1, done: 2, draft: 2 }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · 全面自主验收工程' }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: false, items: [] }, boxDirectory, pendingInputs: {},
  models: [], presets: [], workspaces: [], agents: [],
}
window.__t51Snap = snap
function newSnap() { window.__t51Snap = { ...window.__t51Snap, project: { ...window.__t51Snap.project, milestones: [...milestones], tasks: [...tasks], autonomyAudit: [...auditEntries], plans: [...window.__t51Snap.project.plans] } } }
const root = createRoot(document.getElementById('root'))
root.render(<Workbench openSession={() => {}} uploadFile={async () => null} renderSlot={() => null} getSessionStatusStore={() => null} />)
`

fs.writeFileSync(path.join(tmp, 'entry.jsx'), entry, 'utf8')
const built = await esbuild.build({
  entryPoints: [path.join(tmp, 'entry.jsx')], absWorkingDir: tmp, bundle: true, write: false, format: 'iife', platform: 'browser', target: ['es2020'],
  jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment', define: { 'process.env.NODE_ENV': '"production"' }, nodePaths: [reactDir, reactDomDir], logLevel: 'silent',
})
const bundleCode = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const pageStyle = `html,body{margin:0;padding:0;height:100%;background:#0B0C10;color:#F4F1EB;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}#root{height:100%}`
const pageScript = `
const params = new URLSearchParams(location.search)
const scenario = params.get('scenario') || 'board'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = sel => document.querySelector(sel)
const qa = sel => [...document.querySelectorAll(sel)]
async function waitFor(fn, timeout) { const limit = timeout || 9000; const start = Date.now(); while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(80) } return false }
const setterOf = el => Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype, 'value').set
function setNative(el, value) { if (!el) throw new Error('setNative missing'); setterOf(el).call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
async function goTab(label) { const btn = qa('.cw-tabs .cw-tab, .cw-tabs button').find(b => clean(b).includes(label)); if (!btn) throw new Error('tab missing ' + label); btn.click(); await sleep(220) }
async function closeModal() { const btn = q('.cw-modal-mask button[aria-label="关闭"]') || qa('.cw-modal-foot button').find(b => clean(b) === '取消'); if (btn) btn.click(); await waitFor(() => !q('.cw-modal-mask')); await sleep(150) }
async function openTime() { await waitFor(() => !!q('.cw-top')); const seg = [...document.querySelectorAll('.cw-seg button')].find(b => clean(b).includes('里程碑 / 截止视图')); if (!seg) throw new Error('time toggle missing'); seg.click(); await waitFor(() => !!q('.cw-time-view')); await sleep(240) }
function auditRows() { return qa('.cw-audit-row').map(el => ({ action: el.getAttribute('data-audit-action'), text: clean(el) })) }
function cards() {
  const m = {}
  for (const card of qa('.cw-card[data-task-id]')) {
    const id = card.getAttribute('data-task-id')
    m[id] = { text: clean(card), autonomyTag: clean(card.querySelector('.cw-autonomy-tag')), autoTags: [...card.querySelectorAll('.cw-auto-tag')].map(clean), autoChips: [...card.querySelectorAll('.cw-tag')].map(clean).filter(t => t.includes('自动')) }
  }
  return m
}
function headers() {
  return qa('.cw-time-section').map(sec => ({
    section: sec.getAttribute('data-section'), status: sec.getAttribute('data-autonomy-status'),
    title: clean(sec.querySelector('.cw-time-ms')), chip: clean(sec.querySelector('.cw-autonomy-chip')),
    start: clean(sec.querySelector('.cw-time-ms-start')),
    actions: [...sec.querySelectorAll('.cw-time-ms-actions button')].map(clean),
    hasPlaceholder: /开始|自主|未启用/.test(clean(sec.querySelector('.cw-time-section-head-row'))) && !sec.querySelector('.cw-autonomy-chip'),
    rowOverflow: [...sec.querySelectorAll('.cw-time-row')].filter(el => el.scrollWidth > el.clientWidth + 2).length,
    sectionOverflow: sec.scrollWidth > sec.clientWidth + 2,
  }))
}
function syncAll() {
  const project = window.__t51Snap.project
  const current = Date.now()
  for (const m of project.milestones) {
    m.startAt = m.startAt || null
    m.autonomyStoppedAt = m.autonomyStoppedAt || null
    if (!m.startAt) { m.autonomyStatus = 'disabled'; m.autonomyActive = false; m.autonomyReached = false; continue }
    const startMs = new Date(m.startAt).getTime()
    m.autonomyReached = current >= startMs
    if (m.autonomyStoppedAt) { m.autonomyStatus = 'stopped'; m.autonomyActive = false }
    else if (m.autonomyReached) { m.autonomyStatus = 'active'; m.autonomyActive = true }
    else { m.autonomyStatus = 'scheduled'; m.autonomyActive = false }
  }
  for (const t of project.tasks) {
    const m = project.milestones.find(x => x.id === t.milestoneId) || null
    t.milestoneStartAt = m ? (m.startAt || null) : null
    t.milestoneAutonomyStatus = m ? m.autonomyStatus : 'disabled'
    t.autonomyActive = Boolean(m && m.autonomyActive)
  }
  window.__t51Snap = { ...window.__t51Snap, project: { ...project, milestones: [...project.milestones], tasks: [...project.tasks], autonomyAudit: [...project.autonomyAudit], plans: [...project.plans] } }
}
async function run() {
  const result = { scenario, width: innerWidth, height: innerHeight, calls: [], fixtures: window.__t51Fixtures }
  await waitFor(() => !!q('.cw-top'))
  if (scenario === 'board') {
    await sleep(160)
    result.initial = { cards: cards(), auditToggle: clean(btnByText(q('body'), '自动操作记录')), planNote: clean(q('.cw-plan-autonomy-note')), planNotes: qa('.cw-plan-autonomy-note').map(clean), taskDetail: null }
    btnByText(q('.cw-autonomy-panel'), '自动操作记录')?.click(); await sleep(160)
    result.audit = auditRows()
    q('.cw-card[data-task-id="T-1"]')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(260)
    result.taskDetail = { text: clean(q('.cw-modal-mask')), autoSection: clean(q('.cw-task-autonomy')), detailsSummary: clean(q('.cw-task-autonomy .cw-auto-details > summary')), audit: auditRows(), chip: clean(q('.cw-task-autonomy .cw-autonomy-chip')) }
    q('.cw-task-autonomy .cw-auto-details > summary')?.click(); await sleep(150)
    result.taskDetailAuditAfterExpand = auditRows()
    await closeModal()
  } else if (scenario === 'detail') {
    q('.cw-card[data-task-id="T-1"]')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(280)
    q('.cw-task-autonomy .cw-auto-details > summary')?.click(); await sleep(180)
    result.taskDetail = { text: clean(q('.cw-modal-mask')), autoSection: clean(q('.cw-task-autonomy')), audit: auditRows(), chip: clean(q('.cw-task-autonomy .cw-autonomy-chip')) }
  } else if (scenario === 'time') {
    await openTime(); result.headers = headers(); result.overflow = { docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth, viewOverflow: q('.cw-time-view') ? q('.cw-time-view').scrollWidth - q('.cw-time-view').clientWidth : null }
    result.toolbar = clean(q('.cw-time-toolbar'))
  } else if (scenario === 'stop-clear') {
    await openTime()
    btnByText(q('.cw-time-section[data-section="M-1"]'), '停止自主')?.click()
    await waitFor(() => !!q('.cw-time-section[data-section="M-1"][data-autonomy-status="stopped"]')); await sleep(220)
    result.afterStop = { headers: headers(), chips: qa('.cw-autonomy-chip').map(clean), auditTop: clean(q('.cw-autonomy-panel')) }
    btnByText(q('.cw-time-section[data-section="M-1"]'), '清除开始')?.click()
    await waitFor(() => !!q('.cw-time-section[data-section="M-1"][data-autonomy-status="disabled"]')); await sleep(220)
    result.afterClear = { headers: headers(), chips: qa('.cw-autonomy-chip').map(clean) }
    await goTab('任务板')
    const boardSeg = [...document.querySelectorAll('.cw-seg button')].find(x => clean(x) === '看板')
    if (boardSeg) boardSeg.click()
    await waitFor(() => !!q('.cw-card[data-task-id="T-1"]')); await sleep(180)
    result.afterClearBoard = { cards: cards(), auditToggle: clean(btnByText(q('body'), '自动操作记录')), panelText: clean(q('.cw-autonomy-panel')) }
  } else if (scenario === 'modal') {
    await goTab('工程设置')
    const row4 = qa('.cw-settings-milestone').find(r => clean(r).includes('M-4'))
    btnByText(row4, '编辑')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    const modal1 = q('.cw-modal-mask')
    const input1 = modal1.querySelector('input[type="datetime-local"]')
    result.modalBefore = { title: clean(modal1.querySelector('.cw-modal-head')), startValue: input1 ? input1.value : null, statusText: clean(modal1), typeAccept: input1 ? input1.getAttribute('type') : '' }
    setNative(input1, result.fixtures.futureNew); await sleep(100)
    btnByText(modal1.querySelector('.cw-modal-foot'), '保存')?.click(); await waitFor(() => !q('.cw-modal-mask')); await sleep(300)
    const row4b = qa('.cw-settings-milestone').find(r => clean(r).includes('M-4'))
    result.rowAfterSave = clean(row4b)
    btnByText(row4b, '编辑')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    const modal2 = q('.cw-modal-mask')
    result.reopened = { startValue: modal2.querySelector('input[type="datetime-local"]') ? modal2.querySelector('input[type="datetime-local"]').value : null, text: clean(modal2) }
    btnByText(modal2, '清除开始时间')?.click(); await sleep(100)
    result.afterClearClick = { startValue: modal2.querySelector('input[type="datetime-local"]') ? modal2.querySelector('input[type="datetime-local"]').value : null }
    btnByText(modal2.querySelector('.cw-modal-foot'), '保存')?.click(); await waitFor(() => !q('.cw-modal-mask')); await sleep(300)
    const row1 = qa('.cw-settings-milestone').find(r => clean(r).includes('M-1'))
    btnByText(row1, '编辑')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    const modal3 = q('.cw-modal-mask')
    result.m1Modal = { text: clean(modal3), chip: clean(modal3.querySelector('.cw-autonomy-chip')), stopButton: !!btnByText(modal3, '停止自主'), startValue: modal3.querySelector('input[type="datetime-local"]') ? modal3.querySelector('input[type="datetime-local"]').value : null, clearButton: !!btnByText(modal3, '清除开始时间') }
  }
  result.calls = window.__t51Calls || []
  const pre = document.getElementById('t51-result'); pre.textContent = JSON.stringify(result); document.title = 'T51_DONE'
}
run().catch(error => { const pre = document.getElementById('t51-result'); pre.textContent = JSON.stringify({ scenario, error: String(error && error.stack || error) }); document.title = 'T51_DONE' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-51 里程碑开始时间与全面自主 UI · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t51-result" style="display:none"></pre>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    if (action === 'state') return ok({ ok: true, value: window.__t51Snap })
    if (action === 'pendingAlerts') return ok({ ok: true, value: { alerts: [], boxDirectory: window.__t51Snap.boxDirectory, pendingInputs: window.__t51Snap.pendingInputs } })
    if (action === 'saveMilestone') {
      window.__t51Calls.push({ action, payload: body })
      const project = window.__t51Snap.project
      let m = project.milestones.find(x => x.id === body.id)
      if (!m) { m = { id: 'M-' + (project.milestones.length + 1), projectId: project.id, name: '', description: '', dueDate: null, startAt: null, autonomyStoppedAt: null }; project.milestones.push(m) }
      const previous = m.startAt || ''
      const hasStart = Object.prototype.hasOwnProperty.call(body, 'startAt')
      const next = hasStart ? (body.startAt || '') : previous
      if (!next) { m.startAt = null; m.autonomyStoppedAt = null }
      else if (next !== previous) { m.startAt = next; m.autonomyStoppedAt = null }
      else { m.startAt = next }
      m.name = body.name || m.name; m.description = body.description || ''; m.dueDate = body.dueDate || null
      syncAll()
      return ok({ ok: true, value: { milestoneId: m.id, startAt: m.startAt, autonomyStoppedAt: m.autonomyStoppedAt } })
    }
    if (action === 'stopMilestoneAutonomy') {
      window.__t51Calls.push({ action, payload: body })
      const project = window.__t51Snap.project
      const m = project.milestones.find(x => x.id === body.milestoneId)
      if (!m) return ok({ ok: false, error: '里程碑不存在' }, 400)
      if (!m.startAt) return ok({ ok: false, error: '里程碑未设置开始时间，无需停止自主' }, 400)
      if (!m.autonomyStoppedAt) m.autonomyStoppedAt = new Date().toISOString()
      syncAll()
      return ok({ ok: true, value: { milestoneId: m.id, startAt: m.startAt, autonomyStoppedAt: m.autonomyStoppedAt, autonomyActive: false } })
    }
    if (action === 'taskDetail') {
      const project = window.__t51Snap.project
      const task = project.tasks.find(t => t.id === body.taskId)
      if (!task) return ok({ ok: false, error: '任务不存在' }, 404)
      const box = project.boxes.find(b => b.id === task.boxId) || null
      return ok({ ok: true, value: { task, events: [], artifacts: [], dependencies: [], successors: [], requirement: null, box, questions: [], milestones: project.milestones.map(m => ({ ...m })), autonomyAudit: project.autonomyAudit.filter(e => e.taskId === task.id), gates: project.config.gates } })
    }
    return ok({ ok: true, value: {} })
  }
  if (u.includes('/dsh-windows-mcp/state')) return ok({ available: false, enabled: false })
  return ok({ ok: false, error: 'mock-only preview' }, 404)
}</script>
<script>${bundleCode}</script>
<script>${pageScript}</script>
</body></html>`
fs.writeFileSync(htmlPath, html, 'utf8')

function runEdge(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t51-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 48 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const cases = [
  { name: 'autonomy-board-1440', size: '1440,1000', query: 'scenario=board' },
  { name: 'autonomy-task-detail-1440', size: '1440,1000', query: 'scenario=detail' },
  { name: 'autonomy-time-1440', size: '1440,1000', query: 'scenario=time' },
  { name: 'autonomy-time-1024', size: '1024,900', query: 'scenario=time' },
  { name: 'autonomy-time-760', size: '760,900', query: 'scenario=time' },
  { name: 'autonomy-stop-clear-1440', size: '1440,1000', query: 'scenario=stop-clear' },
  { name: 'autonomy-modal-1440', size: '1440,1000', query: 'scenario=modal' },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t51-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t51-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
  if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))
const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const board = results['autonomy-board-1440'] || {}
const b = board.initial || {}
const detail = results['autonomy-task-detail-1440'] || {}
const t1 = (results['autonomy-time-1440'] || {}).headers || []
const t1024 = results['autonomy-time-1024'] || {}
const t760 = results['autonomy-time-760'] || {}
const stopClear = results['autonomy-stop-clear-1440'] || {}
const modal = results['autonomy-modal-1440'] || {}
const expectedLabels = ['自动确认分工方案', '自动放行重叠提示', '自动确认开工', '自动派发任务', '自动验收通过', '自动验收失败（未伪造完成）', '自动裁决管家提问', '自动回复协作框 needs_input', '自动放行命令/工具审批', '自主无法解决（保留人工处理）']
add('T-51 current autonomy panel: visible summary, expandable audit with all 10 action labels (plan/overlap/gate2/dispatch/accept/fail/steward/box/approval/unresolved)', !!b.auditToggle && (board.audit || []).length === 10 && expectedLabels.every(label => (board.audit || []).some(r => r.text.includes(label))), JSON.stringify({ toggle: b.auditToggle, rows: (board.audit || []).map(r => r.text.slice(0, 40)) }))
add('T-51 task cards: active 自主中, scheduled 计划开始 + time, stopped 自主已停, disabled/no-start no autonomy tag; auto audit/acceptance/reply tags visible', b.cards && b.cards['T-1'] && b.cards['T-1'].autonomyTag === '自主中' && b.cards['T-2'].autonomyTag.includes('计划开始') && b.cards['T-3'].autonomyTag === '自主已停' && b.cards['T-4'].autonomyTag === '' && b.cards['T-1'].autoChips.some(t => t.includes('自动')) && b.cards['T-7'].autoChips.some(t => t.includes('自动验收')) && b.cards['T-1'].autoChips.includes('自动 2'), JSON.stringify({ t1: b.cards && b.cards['T-1'], t2: b.cards && b.cards['T-2'], t3: b.cards && b.cards['T-3'], t4: b.cards && b.cards['T-4'] }))
add('T-51b done task under an active autonomous milestone: no 自主中 tag (task is already done); auto acceptance tag remains', b.cards && b.cards['T-7'] && b.cards['T-7'].autonomyTag === '' && b.cards['T-7'].autoChips.some(t => t.includes('自动验收')), JSON.stringify({ t7: b.cards && b.cards['T-7'] }))
add('T-51 pending plan card shows mixed autonomy scope note (partial tasks active → manual confirmation needed)', (b.planNote || '').includes('混合方案仍需人工确认') && b.planNotes.length >= 1, JSON.stringify({ note: b.planNote, notes: b.planNotes }))
add('T-51 task detail: autonomy section + milestone hint + auto audit expandable rows', (board.taskDetail || {}).autoSection && (board.taskDetail.autoSection || '').includes('自主进行中') && (board.taskDetail.autoSection || '').includes('开始 ') && (board.taskDetail.detailsSummary || '').includes('自动操作记录') && (board.taskDetailAuditAfterExpand || []).length >= 2 && (board.taskDetail.autoSection || '').includes('自动操作记录'), JSON.stringify({ section: (board.taskDetail || {}).autoSection, summary: (board.taskDetail || {}).detailsSummary, auditAfter: board.taskDetailAuditAfterExpand }))
add('T-51 detail scenario: same task detail markers (audit rows visible after expanding)', (detail.taskDetail || {}).autoSection && (detail.taskDetail.autoSection || '').includes('自主与自动操作') && (detail.taskDetail.audit || []).length >= 2 && (detail.taskDetail.text || '').includes('自动放行'), JSON.stringify({ audit: detail.taskDetail && detail.taskDetail.audit }))
const h = k => t1.find(x => x.section === k) || {}
add('T-51 time view headers: M-1 自主进行中 + start; M-2 计划开始 + start; M-3 自主已停止 + start; M-4 no start → no chip/start placeholder, only 设置开始 action', h('M-1').status === 'active' && h('M-1').chip === '自主进行中' && h('M-1').start.startsWith('开始 ') && h('M-2').status === 'scheduled' && h('M-2').chip === '计划开始' && h('M-2').start.startsWith('开始 ') && h('M-3').status === 'stopped' && h('M-3').chip === '自主已停止' && h('M-3').start.startsWith('开始 ') && h('M-4').status === 'disabled' && h('M-4').chip === '' && h('M-4').start === '' && h('M-4').actions.join(',') === '设置开始' && h('M-1').actions.includes('停止自主') && h('M-1').actions.includes('清除开始') && h('M-1').actions.includes('编辑开始') && h('M-3').actions.includes('清除开始') && !h('M-3').actions.includes('停止自主'), JSON.stringify({ M1: h('M-1'), M2: h('M-2'), M3: h('M-3'), M4: h('M-4') }))
add('T-51 narrow 1024/760: milestone header controls/start chips wrap with no row/section/view/doc overflow', [t1024, t760].every(r => r.headers && r.headers.every(x => x.rowOverflow === 0 && x.sectionOverflow === false) && r.overflow && r.overflow.docScroll <= r.overflow.docClient + 1 && (r.overflow.viewOverflow || 0) <= 2 && ['M-1', 'M-2', 'M-3', 'M-4'].every(sec => r.headers.some(x => x.section === sec)) && r.headers.some(x => x.chip === '自主进行中')), JSON.stringify([t1024, t760].map(r => ({ w: r.width, ov: r.overflow, headers: (r.headers || []).map(x => ({ s: x.section, row: x.rowOverflow, sec: x.sectionOverflow })) }))))
add('T-51 stop autonomy: one click calls stopMilestoneAutonomy, M-1 becomes 自主已停止 (keeps startAt), stop button gone, audit not revoked', (stopClear.calls || []).some(c => c.action === 'stopMilestoneAutonomy' && c.payload.milestoneId === 'M-1') && ((stopClear.afterStop || {}).headers || []).find(x => x.section === 'M-1')?.chip === '自主已停止' && ((stopClear.afterStop || {}).headers || []).find(x => x.section === 'M-1')?.start.startsWith('开始 ') && !((stopClear.afterStop || {}).headers || []).find(x => x.section === 'M-1')?.actions.includes('停止自主') && ((stopClear.afterStop || {}).auditTop || '').includes('自动操作记录'), JSON.stringify({ calls: stopClear.calls, afterStop: (stopClear.afterStop || {}).headers && (stopClear.afterStop.headers || []).find(x => x.section === 'M-1') }))
add('T-51 clear start time: one click calls saveMilestone startAt:"", M-1 disabled/no chip/no start, tasks lose autonomy tag, audit history retained', (stopClear.calls || []).some(c => c.action === 'saveMilestone' && c.payload.id === 'M-1' && c.payload.startAt === '') && ((stopClear.afterClear || {}).headers || []).find(x => x.section === 'M-1')?.status === 'disabled' && ((stopClear.afterClear || {}).headers || []).find(x => x.section === 'M-1')?.chip === '' && ((stopClear.afterClear || {}).headers || []).find(x => x.section === 'M-1')?.start === '' && (stopClear.afterClearBoard || {}).cards && (stopClear.afterClearBoard.cards['T-1'] || {}).autonomyTag === '' && (stopClear.afterClearBoard || {}).panelText && (stopClear.afterClearBoard.panelText || '').includes('已停止 1') && (stopClear.afterClearBoard || {}).panelText.includes('自动操作记录 10'), JSON.stringify({ afterClear: ((stopClear.afterClear || {}).headers || []).find(x => x.section === 'M-1'), card: (stopClear.afterClearBoard || {}).cards && (stopClear.afterClearBoard.cards || {})['T-1'], panel: ((stopClear.afterClearBoard || {}).panelText || '').slice(0, 160) }))
add('T-51 milestone modal: datetime-local field; save startAt; input reopens with saved value; clear button + save sends null; M-1 modal shows active chip/stop button', (modal.modalBefore || {}).typeAccept === 'datetime-local' && (modal.modalBefore || {}).startValue === '' && (modal.reopened || {}).startValue === (modal.fixtures || {}).futureNew && (modal.afterClearClick || {}).startValue === '' && (modal.calls || []).some(c => c.action === 'saveMilestone' && c.payload.id === 'M-4' && c.payload.startAt === (modal.fixtures || {}).futureNew) && (modal.calls || []).some(c => c.action === 'saveMilestone' && c.payload.id === 'M-4' && c.payload.startAt === null) && (modal.m1Modal || {}).stopButton === true && (modal.m1Modal || {}).chip === '自主进行中' && ((modal.m1Modal || {}).startValue || '').length === 16 && (modal.m1Modal || {}).clearButton === true && (modal.rowAfterSave || '').includes('计划开始'), JSON.stringify({ before: modal.modalBefore, reopened: modal.reopened, calls: (modal.calls || []).map(c => ({ a: c.action, id: c.payload.id, s: c.payload.startAt })), m1: modal.m1Modal }))
add('no runtime errors / screenshots written', Object.values(results).every(r => !r.error && !r.screenshotError), Object.entries(results).filter(([, r]) => r.error || r.screenshotError).map(([n, r]) => n + ': ' + (r.error || r.screenshotError)).join('; '))
let fail = 0
for (const check of checks) { console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`); if (!check.ok) fail += 1 }
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
