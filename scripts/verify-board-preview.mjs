#!/usr/bin/env node
/**
 * R-12 / T-38 — real production Workbench component preview for the A board.
 *
 * Bundles the REAL client/main.jsx `Workbench` + `Overlay` + styles.js with
 * React 18 / ReactDOM 18 from the DSH checkout, stubs only the RPC/state fetch
 * with a deterministic fixture, and renders in headless Edge. It is a
 * component-level preview, NOT the running DSH workbench and it touches no
 * DSH state / P-3 files.
 *
 * Outputs (docs/evidence/t38):
 *   board-preview.html (self-contained)
 *   board-1920.png / board-1440.png / board-1280.png / board-1024.png
 *   board-time-1440.png / board-time-1024.png / board-more-1440.png
 *   board-auto-1440.png / overlay-900.png
 *   board-preview-result.json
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
const evidenceDir = path.join(root, 'docs/evidence/t38')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'board-preview.html')
const resultPath = path.join(evidenceDir, 'board-preview-result.json')

async function loadEsbuild() {
  const candidates = []
  if (process.env.ESBUILD_MODULE) candidates.push(process.env.ESBUILD_MODULE)
  try { candidates.push(require.resolve('esbuild')) } catch { /* not local */ }
  candidates.push(path.join(dshRoot, 'node_modules/esbuild/lib/main.js'))
  const pnpm = path.join(dshRoot, 'node_modules/.pnpm')
  if (fs.existsSync(pnpm)) for (const name of fs.readdirSync(pnpm).filter(n => n.startsWith('esbuild@'))) candidates.push(path.join(pnpm, name, 'node_modules/esbuild/lib/main.js'))
  for (const candidate of candidates) {
    try {
      const mod = await import(pathToFileURL(candidate).href)
      const build = mod.build ? mod : mod.default
      if (build && typeof build.build === 'function') return build
    } catch { /* try next */ }
  }
  throw new Error('esbuild not found (set ESBUILD_MODULE)')
}
function findPnpmPackage(prefix) {
  const pnpm = path.join(dshRoot, 'node_modules/.pnpm')
  for (const name of fs.readdirSync(pnpm).filter(n => n.startsWith(prefix))) {
    const pkg = path.join(pnpm, name, 'node_modules', prefix.replace(/@.*$/, ''))
    if (fs.existsSync(pkg)) return pkg
  }
  throw new Error(`package ${prefix} not found under ${pnpm}`)
}

const esbuild = await loadEsbuild()
const reactDir = path.dirname(findPnpmPackage('react@'))
const reactDomDir = path.dirname(findPnpmPackage('react-dom@'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t38-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench, Overlay } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const params = new URLSearchParams(location.search)
const auto = params.get('auto') === '1'
const now = Date.now()
const day = 86400000
const dateOnly = offset => new Date(now + offset * day).toISOString().slice(0, 10)
const iso = offset => new Date(now + offset * day).toISOString()

const tasks = [
  { id: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', priority: 'P0', status: 'done', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', dependencies: [], tags: ['账本', '数据模型'], touches: [], milestoneId: 'M-1', milestoneName: 'v0.3 账本与上下文对齐', deadline: dateOnly(-3), reworkRound: 0, retryCount: 0, autoAccepted: true, autoAcceptedAt: iso(-3), branch: 'task/t-26-ledger', description: '为协作框建立可持久化的交接账本。', acceptanceCriteria: ['账本字段按 T-26 契约落盘'] },
  { id: 'T-33', title: '调研现有工作台界面并产出团队化 UI 重设计方案', priority: 'P1', status: 'done', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', dependencies: [], tags: ['设计'], touches: [], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(-1), reworkRound: 0, retryCount: 0, autoAccepted: true, autoAcceptedAt: iso(-1), branch: 'task/t-33-ui-design', description: '产出 T-33 设计文档与 T-34 高保真预览。', acceptanceCriteria: ['设计文档通过评审'] },
  { id: 'T-27', title: '账本接入会话与验收流程：回报同步、验收/合并后自动写回、管家可读', priority: 'P0', status: 'running', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', dependencies: ['T-26'], tags: ['账本', '回报'], touches: ['host/engine.js', 'host/index.js'], milestoneId: 'M-1', milestoneName: 'v0.3 账本与上下文对齐', deadline: dateOnly(2), reworkRound: 0, retryCount: 0, autoAccepted: false, isStalled: false, branch: 'task/t-27-ledger', description: '账本写入回报同步与验收/合并后自动写回。', acceptanceCriteria: ['回报同步后账本更新'] },
  { id: 'T-29', title: '任务级 touches 字段与确认前重叠校验（confirmPlan / confirmGate2）', priority: 'P1', status: 'ready', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', dependencies: ['T-27'], tags: ['touches', '校验'], touches: ['host/engine.js', 'client/main.jsx'], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(3), reworkRound: 0, retryCount: 0, autoAccepted: false, canConfirmGate2: true, description: '确认前校验任务 touches 与历史/账本重叠。', acceptanceCriteria: ['未勾选允许重叠时不能确认'], overlapCheck: {
      internal: [{ touch: 'client/styles.js', message: '#pt-1「落地设计令牌与派生身份」与 #pt-2「重做任务板与团队工作台」均影响 client/styles.js，存在任务影响范围重叠' }],
      external: [{ touch: 'host/engine.js', kind: 'history', task: { kind: 'plan', key: 'pt-1', label: '#pt-1', title: '落地设计令牌与派生身份', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计' }, reference: { taskId: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', file: 'host/engine.js' }, message: '可能重复，先看账本：#pt-1「落地设计令牌与派生身份」影响 host/engine.js，与历史已合入任务 T-26「实现协作框交接账本的数据模型、持久化与仓库文档同步」的改动文件 host/engine.js 重叠' }],
      needsAllowOverlap: true, needsAllowDuplicate: true,
    } },
  { id: 'T-30', title: '派发上下文增强：同伴上下文与重复/冲突回报指引', priority: 'P1', status: 'review', boxId: 'BX-2', boxName: '提示词优化', dependencies: ['T-27'], tags: ['提示词', '上下文'], touches: [], milestoneId: 'M-1', milestoneName: 'v0.3 账本与上下文对齐', deadline: dateOnly(-1), reworkRound: 0, retryCount: 0, autoAccepted: false, branch: 'task/t-30-context', lastReport: { summary: '已在派发提示中加入同伴摘要、改动文件与重复/冲突指引。' }, description: '增强派发上下文。', acceptanceCriteria: ['包含前置回报摘要'] },
  { id: 'T-31', title: '固定管家规则与方案确认卡片的账本对齐留痕', priority: 'P1', status: 'todo', boxId: 'BX-3', boxName: '对话框提示词', dependencies: ['T-27'], tags: ['管家规则', '方案卡'], touches: ['client/main.jsx', 'host/engine.js'], milestoneId: 'M-1', milestoneName: 'v0.3 账本与上下文对齐', deadline: dateOnly(1), reworkRound: 0, retryCount: 0, autoAccepted: false, description: '管家规则与方案卡账本对齐。', acceptanceCriteria: ['规则写入人设'] },
  { id: 'T-35', title: '团队化 UI 视觉回归与截图归档（预览评审后）', priority: 'P1', status: 'blocked', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', dependencies: ['T-33'], tags: ['UI', '视觉回归'], touches: ['client/main.jsx', 'design/r11/'], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(1), reworkRound: 0, retryCount: 0, autoAccepted: false, blockReason: 'merge_conflict', branch: 'task/t-35-ui-regression', description: '视觉回归与截图归档。', acceptanceCriteria: ['截图归档'] },
  { id: 'T-39', title: '重做管家对话 Dock 与拆解方案确认卡（A 方案）并保留 R-7/R-9/R-10 能力，同时处理超长标题与连续无空格内容 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', priority: 'P2', status: 'todo', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', dependencies: ['T-35'], tags: ['超长标签测试_用于验证任务卡在较窄窗口下不会横向溢出或遮挡操作入口', '对话'], touches: ['client/main.jsx', 'client/styles.js', 'client/plan-view.js'], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(8), reworkRound: 0, retryCount: 0, autoAccepted: false, description: '重做 Dock 与方案卡，保留 R-7/R-9/R-10。', acceptanceCriteria: ['保留全部入口'] },
  { id: 'T-40', title: '重做工程设置/团队设置页（A 方案）并保留 R-6 自动审批开关与全部设置项', priority: 'P2', status: 'todo', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', dependencies: ['T-35'], tags: ['设置'], touches: ['client/main.jsx', 'client/styles.js'], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(6), reworkRound: 0, retryCount: 0, autoAccepted: false, description: '重做设置页。', acceptanceCriteria: ['保留 R-6 开关'] },
  { id: 'T-99', title: '新协作框的首个任务（回退身份与待办）', priority: 'P2', status: 'todo', boxId: 'BX-9', boxName: '测试协作框', dependencies: [], tags: ['回退身份'], touches: ['docs/'], milestoneId: null, milestoneName: '', deadline: null, reworkRound: 0, retryCount: 0, autoAccepted: false, description: '未知协作框的回退身份任务。', acceptanceCriteria: ['不出现空白头像'] },
]
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '负责工作台宿主与引擎。', scopePaths: ['host/engine.js', 'host/index.js', 'tests/'], expertId: 'standard', currentTaskId: 'T-27', currentTaskTitle: '账本接入会话与验收流程', queue: ['T-29'], paused: false, sessionAvailable: true, stewardControllable: true, status: 'running', ledger: { schemaVersion: 1, responsibilities: '负责工作台宿主与引擎', updatedAt: iso(-2), source: 'tool:box:BX-1', completedTasks: [{ taskId: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', summary: '完成账本模型与 Markdown 同步。', changedFiles: ['host/ledger.js', 'host/engine.js'], updatedAt: iso(-3) }], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', responsibilities: '负责提示词调优与回归。', scopePaths: ['prompt-presets/', 'docs/'], expertId: 'prompt', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责提示词调优', updatedAt: iso(-2), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', responsibilities: '负责对话框文案与管家规则。', scopePaths: ['client/main.jsx', 'prompt-presets/'], expertId: 'dialogue', currentTaskId: null, currentTaskTitle: '', queue: ['T-31'], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责对话文案', updatedAt: iso(-1), source: 'tool:box:BX-3', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', responsibilities: '负责工作台 UI 设计与预览。', scopePaths: ['design/r11/', 'docs/'], expertId: 'ui', currentTaskId: null, currentTaskTitle: '', queue: ['T-39', 'T-40'], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责 UI 设计', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
]
const requirements = [{ id: 'R-11', title: '重新设计AI工作台的UI界面，让它更像一个团队而不是流水线', status: 'in_progress' }]
const milestones = [
  { id: 'M-1', name: 'v0.3 账本与上下文对齐', description: 'R-10 账本、回报与重叠校验', dueDate: dateOnly(5) },
  { id: 'M-2', name: 'v0.4 团队化 UI 评审与落地', description: 'R-11 设计、预览与实施', dueDate: dateOnly(10) },
]
const plan = {
  id: 'PL-10', requirementId: 'R-11', status: 'pending', summary: '把 R-11 团队化视觉拆成身份数据层、设计系统、工作台/名册、对话与文案四条线：先定身份与令牌，再铺界面，最后回归 R-5/R-6/R-7/R-9 全部既有入口。', updatedAt: iso(0),
  tasks: [
    { key: 'pt-1', title: '落地设计令牌与派生身份', description: '落地 A 主题令牌、工牌肖像与派生身份。', acceptanceCriteria: ['令牌与 T-33 一致', '身份可复用'], boxId: 'BX-4', priority: 'P0', dependsOn: [], tags: ['设计'], touches: ['client/styles.js', 'client/identity.js'], deadline: dateOnly(3), milestone: 'v0.4 团队化 UI 评审与落地' },
    { key: 'pt-2', title: '重做任务板与团队工作台', description: '按 A 方案重做任务板，保留 R-5/R-6/R-7/R-10。', acceptanceCriteria: ['6 列看板与时间视图正常', '保留全部原有入口'], boxId: 'BX-4', priority: 'P1', dependsOn: ['pt-1'], tags: ['任务板'], touches: ['client/main.jsx', 'client/styles.js'], deadline: dateOnly(6), milestone: 'v0.4 团队化 UI 评审与落地' },
  ],
}
const chat = [
  { id: 'c1', role: 'user', text: '把 R-11 的团队化改版拆一下，参照账本看看有没有和 T-26/T-27 重复的地方。', at: now - 300000 },
  { id: 'c2', role: 'assistant', text: '收到。我看过 T-26 / T-27 的账本了：host/engine.js 已有账本与回报改动，方案里会标出「可能重复」和「允许重叠」。草稿放在「待确认」列，你可以先看总览。', at: now - 240000 },
]
const project = {
  id: 'P-3', name: 'DSH插件构建', workspaceDir: 'D:/DSH work/plugin creat', workspaceId: 'ws-1', repoRoot: 'D:/DSH work/plugin creat/dsh-collab-workbench',
  config: { vcs: { enabled: true }, acceptance: { autoApprove: auto }, gates: { startConfirmMode: 'task' }, board: { hiddenColumns: [] }, retry: { max: 3 }, stall: { timeoutMin: 30 } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones, requirements, plans: [plan], questions: [], alerts: [{ id: 'a1', level: 'warn', kind: 'merge_conflict', taskId: 'T-35', message: 'T-35「团队化 UI 视觉回归」合并冲突：client/main.jsx 有未合并改动，分支与 worktree 已保留。' }], userMessages: [], events: [], boxes, tasks, chat,
  createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: 'P-3', projectName: 'DSH插件构建', boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
const pendingInputs = { 's-bx3': ['approval'] }
const workspaceSessions = [{ sessionId: 's-steward', title: '管家 · DSH插件构建' }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))]
const experts = { available: true, items: [{ id: 'standard', displayName: 'standard · 系统工程师' }, { id: 'prompt', displayName: 'standard · 提示词专家' }, { id: 'dialogue', displayName: 'standard · 对话设计' }, { id: 'ui', displayName: 'premium-ui-designer' }] }
const activeTasks = tasks.filter(t => t.status !== 'cancelled')
const counts = { total: activeTasks.length, running: tasks.filter(t => t.status === 'running').length, review: tasks.filter(t => t.status === 'review').length, blocked: tasks.filter(t => t.status === 'blocked' || t.status === 'failed').length, done: tasks.filter(t => t.status === 'done').length, draft: plan.tasks.length }
const snap = {
  now: iso(0),
  projects: [{ id: 'P-3', name: 'DSH插件构建', workspaceDir: project.workspaceDir, archived: false, vcsEnabled: true, stewardStatus: 'idle', counts, openQuestions: 0, activeAlerts: 1 }],
  project,
  workspaceSessions,
  experts,
  boxDirectory,
  pendingInputs,
}
window.__t38Snapshot = snap
window.__t38OverlayPayload = { alerts: [], boxDirectory, pendingInputs }
const mode = params.get('mode') || 'workbench'
const root = createRoot(document.getElementById('root'))
if (mode === 'overlay') {
  root.render(<><div className="t38-page-note">DSH 页面（非工作台）· R-5 全局浮层提醒预览</div><Overlay openPanel={() => {}} openSession={() => {}} getSessionStatusStore={() => null} getPanelInfoStore={() => null} /></>)
} else {
  root.render(<Workbench openSession={() => {}} uploadFile={async () => null} renderSlot={() => null} getSessionStatusStore={() => null} />)
}
`
fs.writeFileSync(path.join(tmp, 'entry.jsx'), entry, 'utf8')
const built = await esbuild.build({
  entryPoints: [path.join(tmp, 'entry.jsx')],
  absWorkingDir: tmp,
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths: [reactDir, reactDomDir],
  logLevel: 'silent',
})
const bundleCode = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')

const pageStyle = `html,body{margin:0;padding:0;height:100%;background:#0B0C10;color:#F4F1EB;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}#root{height:100%}.t38-page-note{position:fixed;top:24px;left:24px;font-size:13px;color:#8A857C;letter-spacing:.02em}`
const pageScript = `
const params = new URLSearchParams(location.search)
const mode = params.get('mode') || 'workbench'
const view = params.get('view') || 'columns'
const more = params.get('more') === '1'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(fn, timeout) {
  const limit = timeout || 9000
  const start = Date.now()
  while (Date.now() - start < limit) {
    try { if (fn()) return true } catch (error) { /* retry */ }
    await sleep(100)
  }
  return false
}
async function run() {
  const target = mode === 'overlay' ? '.cw-overlay .cw-toast-card' : '.cw-top'
  const ready = await waitFor(() => !!document.querySelector(target) && (mode === 'overlay' || !!document.querySelector('.cw-board') || !!document.querySelector('.cw-time-view') || !!document.querySelector('.cw-empty')))
  if (!ready) throw new Error('preview did not render: ' + target)
  if (mode !== 'overlay' && view === 'time') {
    const btn = [...document.querySelectorAll('.cw-tabs button')].find(b => b.textContent.includes('里程碑 / 截止视图'))
    if (!btn) throw new Error('time toggle missing')
    btn.click()
    await waitFor(() => !!document.querySelector('.cw-time-view'))
    await sleep(120)
    const expandAll = [...document.querySelectorAll('.cw-time-toolbar button')].find(b => b.textContent.includes('全部展开'))
    if (expandAll) expandAll.click()
    await sleep(120)
  }
  if (mode !== 'overlay' && more) {
    const btn = document.querySelector('.cw-more-btn')
    if (btn) btn.click()
    await waitFor(() => !!document.querySelector('.cw-more-menu'))
  }
  await sleep(350)
  const q = sel => document.querySelector(sel)
  const qa = sel => [...document.querySelectorAll(sel)]
  const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } }
  const result = {
    mode, view, more, width: innerWidth, height: innerHeight,
    docScrollWidth: document.documentElement.scrollWidth,
    docClientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    title: document.title,
  }
  if (mode === 'overlay') {
    const card = q('.cw-overlay .cw-toast-card')
    result.overlayCards = qa('.cw-overlay .cw-toast-card').length
    result.overlayIdentity = qa('.cw-overlay .cw-identity-chip').length
    result.overlayText = card ? card.textContent.replace(/\\s+/g, ' ').trim() : ''
    result.overlayButton = card ? (card.querySelector('button')?.textContent || '') : ''
    result.overlayRect = rect(card)
    result.overlayToken = q('.cw-overlay') ? getComputedStyle(q('.cw-overlay')).getPropertyValue('--cw-canvas').trim() : ''
    result.overlayBg = card ? getComputedStyle(card).backgroundColor : ''
    result.overlayColor = card ? getComputedStyle(card).color : ''
  } else {
    const rootEl = q('.cw-root')
    result.topbar = !!q('.cw-top')
    result.brandText = q('.cw-brand') ? q('.cw-brand').textContent.replace(/\\s+/g, ' ').trim() : ''
    result.projectPicker = !!q('.cw-project-picker select')
    result.moreBtn = !!q('.cw-more-btn')
    result.moreMenuText = q('.cw-more-menu') ? q('.cw-more-menu').textContent.replace(/\\s+/g, ' ').trim() : ''
    result.autoChip = q('.cw-stat-chip.auto') ? q('.cw-stat-chip.auto').textContent.replace(/\\s+/g, ' ').trim() : ''
    result.stats = qa('.cw-stat-chip').map(el => el.textContent.replace(/\\s+/g, ' ').trim())
    result.dock = q('.cw-dialog') ? { ...rect(q('.cw-dialog')), closed: q('.cw-dialog').classList.contains('closed') } : null
    result.dockHead = q('.cw-dialog-head') ? q('.cw-dialog-head').textContent.replace(/\\s+/g, ' ').trim() : ''
    result.stripChips = qa('.cw-strip-chip').length
    result.stripPending = qa('.cw-strip-chip[data-status="pending"]').length
    result.stripText = q('.cw-team-strip') ? q('.cw-team-strip').textContent.replace(/\\s+/g, ' ').trim() : ''
    result.pendingRows = qa('.cw-approval-row').length
    result.pendingIdentity = qa('.cw-approval-row .cw-identity-chip').length
    result.pendingText = q('.cw-approval-banner') ? q('.cw-approval-banner').textContent.replace(/\\s+/g, ' ').trim() : ''
    result.search = !!q('.cw-search')
    result.moreFilterBtn = !!qa('.cw-filters button').find(b => b.textContent.includes('更多筛选'))
    result.newTaskBtn = !!qa('.cw-filters button').find(b => b.textContent.includes('新建任务'))
    result.timeToggle = !!qa('.cw-seg button').find(b => b.textContent.includes('里程碑 / 截止视图'))
    result.collapseDock = !!qa('.cw-tabs button').find(b => b.textContent.includes('收起管家') || b.textContent.includes('展开管家'))
    result.columns = qa('.cw-col').length
    result.columnLabels = qa('.cw-col-title').map(el => el.textContent.replace(/\\s+/g, ' ').trim())
    result.planCards = qa('.cw-plan-card').length
    result.taskCards = qa('.cw-card[data-task-id]').length
    result.taskIds = qa('.cw-card[data-task-id]').map(el => el.getAttribute('data-task-id'))
    result.cardOverflow = qa('.cw-board .cw-card').filter(el => el.scrollWidth > el.clientWidth + 2).map(el => el.getAttribute('data-task-id') || el.className)
    result.columnOverflow = qa('.cw-col').filter(el => el.scrollWidth > el.clientWidth + 2).length
    result.boardText = q('.cw-board') ? q('.cw-board').textContent.replace(/\\s+/g, ' ').trim() : ''
    result.overlapBoxes = qa('.cw-overlap-box').length
    result.overlapText = qa('.cw-overlap-box').map(el => el.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')
    result.touches = qa('.cw-plan-touches .cw-touch').map(el => el.textContent.trim())
    result.warnings = qa('.cw-task-warning').map(el => el.textContent.replace(/\\s+/g, ' ').trim())
    result.timeToolbar = !!q('.cw-time-toolbar')
    result.timeSections = qa('.cw-time-section').length
    result.timeSectionTitles = qa('.cw-time-section-head .cw-time-ms').map(el => el.textContent.replace(/\\s+/g, ' ').trim())
    result.timeGroups = qa('.cw-time-group').length
    result.timeGroupLabels = qa('.cw-time-group .cw-time-group-label').map(el => el.textContent.trim())
    result.timeDoneGroups = qa('.cw-time-group[data-group="done"]').length
    result.timeCancelledGroups = qa('.cw-time-group[data-group="cancelled"]').length
    result.timeRows = qa('.cw-time-row').length
    result.timeDoneRows = qa('.cw-time-row[data-status="done"]').length
    result.timeRowIdentities = qa('.cw-time-row .cw-identity-chip').length
    result.timeRowOverflow = qa('.cw-time-row').filter(el => el.scrollWidth > el.clientWidth + 2).length
    result.timeGroupOverflow = qa('.cw-time-group').filter(el => el.scrollWidth > el.clientWidth + 2).length
    result.timeSectionOverflow = qa('.cw-time-section').filter(el => el.scrollWidth > el.clientWidth + 2).length
    result.timeText = q('.cw-time-view') ? q('.cw-time-view').textContent.replace(/\\s+/g, ' ').trim() : ''
    result.rootScrollWidth = rootEl ? rootEl.scrollWidth : null
    result.rootClientWidth = rootEl ? rootEl.clientWidth : null
  }
  const pre = document.getElementById('t38-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T38_DONE'
}
run().catch(error => {
  const pre = document.getElementById('t38-result')
  pre.textContent = JSON.stringify({ error: String(error && error.stack || error) })
  document.title = 'T38_DONE'
})
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>R-12 T-38 团队工作台/任务板 · 真实 Workbench 组件预览</title>
  <style>${pageStyle}</style>
</head>
<body>
  <div id="root"></div>
  <pre id="t38-result" style="display:none"></pre>
  <script>window.fetch = async function (url, options) {
    const u = String(url || '')
    let body = {}
    try { body = JSON.parse((options && options.body) || '{}') } catch (e) { body = {} }
    const json = value => ({ ok: true, status: 200, json: async () => value })
    if (u.includes('/api/collab-workbench/rpc')) {
      if (body.action === 'state') return json({ ok: true, value: window.__t38Snapshot })
      if (body.action === 'pendingAlerts') return json({ ok: true, value: window.__t38OverlayPayload })
      return json({ ok: true, value: {} })
    }
    if (u.includes('/dsh-windows-mcp/state')) return json({ available: false, enabled: false })
    return json({ ok: false, error: 'mock-only preview' })
  }</script>
  <script>${bundleCode}</script>
  <script>${pageScript}</script>
</body>
</html>`
fs.writeFileSync(htmlPath, html, 'utf8')

function runEdge(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t38-edge-'))
  try {
    return spawnSync(edgePath, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox',
      `--user-data-dir=${profile}`, ...args,
    ], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 48 * 1024 * 1024 })
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }

const cases = [
  { name: 'board-1920', size: '1920,1080', query: 'mode=workbench' },
  { name: 'board-1440', size: '1440,1000', query: 'mode=workbench' },
  { name: 'board-1280', size: '1280,900', query: 'mode=workbench' },
  { name: 'board-1024', size: '1024,900', query: 'mode=workbench' },
  { name: 'board-time-1440', size: '1440,1000', query: 'mode=workbench&view=time' },
  { name: 'board-time-1024', size: '1024,900', query: 'mode=workbench&view=time' },
  { name: 'board-more-1440', size: '1440,1000', query: 'mode=workbench&more=1' },
  { name: 'board-auto-1440', size: '1440,1000', query: 'mode=workbench&auto=1' },
  { name: 'overlay-900', size: '900,560', query: 'mode=overlay' },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t38-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t38-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) }
  catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
  if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) {
    results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
  }
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

const colResults = ['board-1920', 'board-1440', 'board-1280', 'board-1024', 'board-more-1440', 'board-auto-1440'].map(name => results[name]).filter(r => r && !r.error)
const timeResults = ['board-time-1440', 'board-time-1024'].map(name => results[name]).filter(r => r && !r.error)
const overlay = results['overlay-900'] || {}
const moreResult = results['board-more-1440'] || {}
const autoResult = results['board-auto-1440'] || {}
const base = results['board-1920'] || {}
const noError = [...colResults, ...timeResults, overlay].every(r => !r.error) && !Object.values(results).some(r => r.screenshotError || r.error)
const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
add('topbar / project picker / more button / brand', base.topbar && base.projectPicker && base.moreBtn && base.brandText.includes('AI 协作工作台') && base.brandText.includes('团队工作室'), base.brandText)
add('team strip: steward + 4 boxes with names / roles / status', base.stripChips === 5 && base.stripPending === 1 && ['阿衡', '团队管家', '阿构', '系统工程师', '知微', '提示词调律师', '言溪', '对话设计师', '绘野', '界面设计师'].every(s => (base.stripText || '').includes(s)), String(base.stripChips) + ' chips')
add('6 columns with original labels + draft plan + task cards', base.columns === 6 && ['待确认', '待办 / 就绪', '执行中', '待验收', '已完成', '阻塞 / 失败'].every(s => (base.columnLabels || []).includes(s)) && base.planCards >= 1 && base.taskCards >= 8, JSON.stringify(base.columnLabels))
add('R-5 banner: identity chip + box name + summary + 去确认', base.pendingRows >= 1 && base.pendingIdentity >= 1 && (base.pendingText || '').includes('对话框提示词') && (base.pendingText || '').includes('去确认') && (base.pendingText || '').includes('审批'), base.pendingText?.slice(0, 140))
add('topbar 更多 menu contains 显示已归档 + 刷新', (moreResult.moreMenuText || '').includes('显示已归档') && (moreResult.moreMenuText || '').includes('刷新'), moreResult.moreMenuText)
add('filters / more filters / new task / view toggle / collapse dock', base.search && base.moreFilterBtn && base.newTaskBtn && base.timeToggle && base.collapseDock, JSON.stringify({ search: base.search, moreFilterBtn: base.moreFilterBtn, newTaskBtn: base.newTaskBtn, timeToggle: base.timeToggle, collapseDock: base.collapseDock }))
add('task cards: identity + priority + touches + R-10 overlap warnings', base.taskCards >= 8 && (base.boardText || '').includes('影响范围') && base.overlapBoxes >= 1 && (base.overlapText || '').includes('影响范围重叠') && (base.overlapText || '').includes('可能重复，先看账本') && (base.overlapText || '').includes('允许重叠') && base.touches.includes('host/engine.js') && base.warnings.some(w => w.includes('合并冲突')), JSON.stringify({ overlapBoxes: base.overlapBoxes, touches: base.touches.length, warnings: base.warnings.length }))
add('R-6 auto chip: default 关 / auto=1 shows 开', (base.autoChip || '').includes('自动验收') && (base.autoChip || '').includes('关') && (autoResult.autoChip || '').includes('自动验收') && (autoResult.autoChip || '').includes('开'), base.autoChip + ' → ' + autoResult.autoChip)
add('dock identity + T-13 enlarged width (1920 >= 580 / 1024 >= 430)', base.dockHead.includes('阿衡') && base.dockHead.includes('团队管家') && base.dock && base.dock.width >= 580 && results['board-1024'].dock && results['board-1024'].dock.width >= 430 && results['board-1024'].dock.width <= 520, '1920=' + (base.dock && base.dock.width) + ',1024=' + (results['board-1024'].dock && results['board-1024'].dock.width))
add('no document horizontal overflow and cards/columns do not overflow at 1920/1440/1280/1024', colResults.length === 6 && colResults.every(r => r.docScrollWidth <= r.docClientWidth + 1 && (r.cardOverflow || []).length === 0 && r.columnOverflow === 0), JSON.stringify(colResults.map(r => ({ w: r.width, doc: r.docScrollWidth, client: r.docClientWidth, cards: (r.cardOverflow || []).length, cols: r.columnOverflow }))))
add('time / milestone view: milestone sections + status groups (进行中/待办/需处理/已完成) + done rows with completion, no overflow (1440 & 1024)', timeResults.length === 2 && timeResults.every(r => r.timeToolbar && r.timeSections >= 3 && r.timeRows > 0 && r.timeRowIdentities === r.timeRows && r.timeRowOverflow === 0 && r.timeGroupOverflow === 0 && r.timeSectionOverflow === 0 && r.docScrollWidth <= r.docClientWidth + 1 && r.timeSectionTitles.some(t => t.includes('v0.3')) && r.timeSectionTitles.some(t => t.includes('v0.4')) && r.timeSectionTitles.some(t => t.includes('未归属里程碑')) && ['进行中', '待办', '需处理', '已完成'].every(s => (r.timeGroupLabels || []).includes(s)) && r.timeDoneGroups >= 1 && r.timeDoneRows >= 1 && (r.timeText || '').includes('完成 ')), JSON.stringify(timeResults.map(r => ({ w: r.width, sections: r.timeSections, groups: r.timeGroupLabels, rows: r.timeRows, doneRows: r.timeDoneRows, ids: r.timeRowIdentities, rowOverflow: r.timeRowOverflow, sectionOverflow: r.timeSectionOverflow }))))
add('R-5 global overlay keeps team visual & tokens (avatar/nickname/role/title/detail/去确认)', overlay.overlayCards >= 1 && overlay.overlayIdentity >= 1 && (overlay.overlayText || '').includes('对话框提示词') && (overlay.overlayText || '').includes('等待你确认审批') && (overlay.overlayText || '').includes('去确认') && overlay.overlayToken === '#0B0C10' && overlay.overlayBg && overlay.overlayBg !== 'rgba(0, 0, 0, 0)', JSON.stringify({ cards: overlay.overlayCards, identity: overlay.overlayIdentity, token: overlay.overlayToken, bg: overlay.overlayBg, text: (overlay.overlayText || '').slice(0, 100) }))
add('no runtime errors / screenshots written', noError, Object.entries(results).filter(([, r]) => r.error || r.screenshotError).map(([n, r]) => n + ': ' + (r.error || r.screenshotError)).join('; '))

let fail = 0
for (const check of checks) {
  console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`)
  if (!check.ok) fail += 1
}
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
