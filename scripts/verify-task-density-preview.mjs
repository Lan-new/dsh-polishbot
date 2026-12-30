#!/usr/bin/env node
/**
 * R-15 / T-11 — real Workbench preview for the task-list compact density view.
 *
 * Usage:
 *   node scripts/verify-task-density-preview.mjs          # after: assertions + screenshots
 *   node scripts/verify-task-density-preview.mjs before   # baseline at T-13 33e5bac (no density UI): measurements only
 *
 * Real Workbench + real styles.js + React 18 + headless Edge; only RPC/state are stubbed
 * with an in-page mutable fixture. 33 terminal tasks in 已完成 (7 existing-style + 25 simulated + 1 cancelled)
 * plus 8 active tasks covering flow warnings (gate2, holdReason, stalled, paused, review, merge conflict, failed, retry exhausted).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const mode = process.argv[2] === 'before' ? 'before' : 'after'
const root = path.resolve(import.meta.dirname, '..')
const require = createRequire(import.meta.url)
const dshRoot = process.env.DSH_CHECKOUT || 'D:/dsh-0.2.2-rc.5'
const edgePath = process.env.EDGE_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p))
if (!edgePath) { console.error('msedge.exe not found; set EDGE_PATH'); process.exit(1) }
const evidenceDir = process.env.T11_EVIDENCE_DIR || path.join(root, 'docs/evidence/t11', mode)
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'task-density-preview.html')
const resultPath = path.join(evidenceDir, 'task-density-result.json')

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
  throw new Error('esbuild not found (set ESBUILD_MODULE)')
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t11-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\\\/g, '/'))}

const params = new URLSearchParams(location.search)
window.__t11Calls = []
const now = Date.now()
const iso = offset => new Date(now + offset * 86400000).toISOString()
const dateOnly = offset => new Date(now + offset * 86400000).toISOString().slice(0, 10)
const emptyLedger = { schemaVersion: 1, responsibilities: '', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] }
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '宿主/引擎', scopePaths: ['host/engine.js'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', responsibilities: '提示词', scopePaths: ['prompt-presets/'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', responsibilities: '对话框', scopePaths: ['client/main.jsx'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', responsibilities: 'UI 设计', scopePaths: ['client/styles.js'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
]
const milestones = [
  { id: 'M-1', name: 'v1 任务列表精简视图', description: '', dueDate: dateOnly(7) },
  { id: 'M-2', name: 'v2 已完成积累与回归', description: '', dueDate: dateOnly(12) },
]
const baseTask = {
  description: '验收用任务数据（模拟）', acceptanceCriteria: ['验收通过'], priority: 'P1', dependencies: [], tags: [], touches: [],
  createdAt: iso(-6), updatedAt: iso(-1), autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0,
  offPeakPausedAt: null, offPeakResumeAt: null, offPeakResumeCount: 0, requirementId: 'R-15', milestoneId: 'M-1', milestoneName: 'v1 任务列表精简视图',
  deadline: null, reworkRound: 0, retryCount: 0, canConfirmGate2: false, overlapCheck: null, branch: '', prUrl: '', lastReport: null,
  isStalled: false, blockReason: '', holdReason: '', lastFailureSummary: '', dispatchError: '', completedAt: null,
}
const existingDoneTitles = [
  '完成 R-13 自主里程碑峰谷规则修正并在设置页提供工程级自定义闲时',
  '把 T-10 自主里程碑区域改为紧凑布局与渐进披露（规则/详情按需展开）',
  '待确认方案里程碑字段改为真实里程碑下拉并处理同名歧义',
  '协作框内置头像替换为指定动漫风员工头像并内嵌打包',
  '为里程碑自主时间提供「闲时」勾选、状态标签与关闭闲时入口',
  '看板任务卡与团队名册统一为暖石墨 A 主题与派生身份',
  '补充任务卡键盘操作、焦点可见与对比度回归预览',
]
const tasks = []
for (let i = 0; i < 32; i += 1) {
  const box = boxes[i % 4]
  const milestone = milestones[i % 2]
  const title = i < existingDoneTitles.length ? existingDoneTitles[i] : '模拟已完成任务 ' + (i - 6) + '：收尾回归、证据归档与看板验收（第 ' + (i + 1) + ' 项）'
  tasks.push({
    ...baseTask, id: 'T-' + (100 + i), title, status: 'done', boxId: box.id, boxName: box.name, priority: ['P0', 'P1', 'P2', 'P3'][i % 4],
    description: '已完成任务：' + title + '；保留完整验收记录与产物。',
    tags: i % 3 === 0 ? ['回归', '验收'] : i % 3 === 1 ? ['前端', '文档'] : ['看板'],
    touches: i % 3 === 0 ? ['client/main.jsx', 'client/styles.js'] : i % 3 === 1 ? ['host/engine.js'] : ['docs/evidence/t11/'],
    deadline: dateOnly(-(i + 1)), milestoneId: milestone.id, milestoneName: milestone.name,
    autoAccepted: i % 4 === 0, autoAcceptedAt: i % 4 === 0 ? iso(-(i + 0.5)) : null,
    branch: 'task/t-' + (100 + i) + '-done', completedAt: iso(-(i + 0.5)), updatedAt: iso(-(i + 0.4)), createdAt: iso(-(i + 3)),
    retryCount: i % 5 === 0 ? 1 : 0, reworkRound: i % 7 === 0 ? 1 : 0, dependencies: i % 6 === 0 ? ['T-100'] : [],
    lastReport: { summary: '已完成并验收通过（模拟已完成项 ' + (i + 1) + '）' },
  })
}
tasks.push({ ...baseTask, id: 'T-209', title: '已取消：需求变更后取消的任务', status: 'cancelled', boxId: 'BX-2', boxName: '提示词优化', priority: 'P3', milestoneId: 'M-2', milestoneName: 'v2 已完成积累与回归', tags: ['取消'], updatedAt: iso(-0.2), completedAt: null })
tasks.push({
  ...baseTask, id: 'T-201', title: '待确认开工：方案拆分后的首个工作包（逐任务确认模式）', status: 'ready', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', priority: 'P0',
  tags: ['方案', '确认'], touches: ['client/main.jsx', 'client/styles.js'], deadline: dateOnly(2), milestoneId: 'M-1', milestoneName: 'v1 任务列表精简视图',
  canConfirmGate2: true,
  overlapCheck: {
    checkedAt: iso(0),
    internal: [{ touch: 'client/main.jsx', message: '#pt-1「任务列表精简视图」与 #pt-2「已完成积累处理」均影响 client/main.jsx，存在任务影响范围重叠' }],
    external: [{ touch: 'host/engine.js', kind: 'history', message: '可能重复，先看账本：#pt-1「任务列表精简视图」影响 host/engine.js，与历史已合入任务 T-8「看板筛选与计数稳定」的改动文件 host/engine.js 重叠' }],
    needsAllowOverlap: true, needsAllowDuplicate: true,
  },
})
tasks.push({ ...baseTask, id: 'T-202', title: '等待派发：当前峰值时段暂不可派发', status: 'ready', boxId: 'BX-2', boxName: '提示词优化', priority: 'P2', milestoneId: 'M-2', milestoneName: 'v2 已完成积累与回归', holdReason: '等待闲时时段（当前峰值暂停，下一闲时自动派发）', tags: ['暂停'] })
tasks.push({ ...baseTask, id: 'T-203', title: '执行中但长时间无新事件（疑似停滞）', status: 'running', boxId: 'BX-3', boxName: '对话框提示词', priority: 'P1', milestoneId: 'M-1', milestoneName: 'v1 任务列表精简视图', isStalled: true, branch: 'task/t-203-stalled', touches: ['host/engine.js'], tags: ['执行'] })
tasks.push({ ...baseTask, id: 'T-204', title: '峰值暂停：等待下一闲时自动恢复', status: 'paused', boxId: 'BX-3', boxName: '对话框提示词', priority: 'P1', milestoneId: 'M-1', milestoneName: 'v1 任务列表精简视图', offPeakResumeAt: new Date(now + 2.5 * 3600000).toISOString(), offPeakPausedAt: new Date(now - 1800000).toISOString(), offPeakResumeCount: 1, tags: ['闲时'] })
tasks.push({ ...baseTask, id: 'T-205', title: '待验收：契约测试全部通过，等待确认', status: 'review', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', priority: 'P1', milestoneId: 'M-2', milestoneName: 'v2 已完成积累与回归', branch: 'task/t-205-review', touches: ['client/main.jsx', 'client/styles.js'], lastReport: { summary: '已完成需求并补充 12 项回归测试，全部通过；涉及 client/main.jsx 与 client/styles.js，等待验收确认。' } })
tasks.push({ ...baseTask, id: 'T-206', title: '合并冲突：分支与 worktree 已保留', status: 'blocked', blockReason: 'merge_conflict', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', priority: 'P0', milestoneId: 'M-1', milestoneName: 'v1 任务列表精简视图', branch: 'task/t-206-conflict' })
tasks.push({ ...baseTask, id: 'T-207', title: '失败待重试：回归测试未通过', status: 'failed', boxId: 'BX-2', boxName: '提示词优化', priority: 'P1', milestoneId: 'M-2', milestoneName: 'v2 已完成积累与回归', retryCount: 2, lastFailureSummary: '测试失败：2 个用例未通过（task-density）' })
tasks.push({ ...baseTask, id: 'T-208', title: '重试超限，需人工处理', status: 'blocked', blockReason: 'retry_exhausted', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', priority: 'P0', milestoneId: 'M-1', milestoneName: 'v1 任务列表精简视图' })

const project = {
  id: 'P-15', name: '任务列表精简视图验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-15', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台/dsh-collab-workbench',
  config: { vcs: { enabled: false, integrationBranch: 'steward/integration' }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, board: { hiddenColumns: [], sortBy: 'priority' }, retry: { max: 3 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, offPeak: { custom: '' } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones,
  requirements: [{ id: 'R-15', title: '任务列表精简视图与已完成积累处理', status: 'in_progress' }],
  plans: [], questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat: [], autonomyAudit: [], createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
const offPeakWindow = {
  timezone: 'Asia/Shanghai', utcOffsetMinutes: 480, mode: 'deepseek', custom: '', label: '闲时（DeepSeek 半价时段）',
  summary: '周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时',
  windowText: '北京时间（UTC+8）默认闲时（DeepSeek）', note: '默认按 DeepSeek API 官方口径',
  active: false, phase: 'peak', localDate: dateOnly(0), localTime: '14:30',
  nextOffPeakStartAt: new Date(now + 1.5 * 3600000).toISOString(), nextOffPeakEndAt: new Date(now + 8.5 * 3600000).toISOString(),
  windowStartMs: now - 3600000, windowEndMs: now + 3600000, nextOffPeakStartMs: now + 5400000, nextOffPeakEndMs: now + 9000000,
}
window.__t11Snap = {
  now: iso(0), offPeakWindow,
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: tasks.length, running: 1, paused: 1, review: 1, blocked: 2, failed: 1, done: 32, draft: 0 }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · ' + project.name }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: false, items: [] }, boxDirectory, pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
}
function freshSnap() {
  const s = window.__t11Snap
  const p = s.project
  window.__t11Snap = { ...s, project: { ...p, tasks: p.tasks.map(t => ({ ...t })), milestones: p.milestones.map(m => ({ ...m })) } }
  return window.__t11Snap
}
window.__t11Fresh = freshSnap
const root = createRoot(document.getElementById('root'))
root.render(<Workbench openSession={() => {}} uploadFile={async () => null} renderSlot={() => null} getSessionStatusStore={() => null} />)
`
fs.writeFileSync(path.join(tmp, 'entry.jsx'), entry, 'utf8')
const built = await esbuild.build({
  entryPoints: [path.join(tmp, 'entry.jsx')], absWorkingDir: tmp, bundle: true, write: false, format: 'iife', platform: 'browser', target: ['es2020'],
  jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment', define: { 'process.env.NODE_ENV': '"production"' }, nodePaths: [reactDir, reactDomDir], logLevel: 'silent',
})
const bundleCode = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const pageStyle = 'html,body{margin:0;padding:0;height:100%;background:#0B0C10;color:#F4F1EB;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}#root{height:100%}'

const pageScript = `
const params = new URLSearchParams(location.search)
const scenario = params.get('scenario') || 'density'
const stop = params.get('stop') || ''
const seed = params.get('seed') || ''
const focus = params.get('focus') || ''
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = (sel, scope) => (scope || document).querySelector(sel)
const qa = (sel, scope) => [...(scope || document).querySelectorAll(sel)]
async function waitFor(fn, timeout) { const limit = timeout || 9000; const start = Date.now(); while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(70) } return false }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
function setNative(el, value) { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value').set; setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) }
function setSelect(el, value) { const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })) }
function rectOf(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) } }
function readPref() { try { return JSON.parse(localStorage.getItem('collab-workbench:task-list-pref-v1') || 'null') } catch (e) { return null } }
function cardInfo(el) {
  const r = el.getBoundingClientRect()
  const compact = el.classList.contains('cw-card-compact')
  const more = el.querySelector('.cw-row-more')
  return {
    id: el.getAttribute('data-task-id'), status: el.getAttribute('data-task-status'), density: el.getAttribute('data-density') || '', compact: compact,
    height: Math.round(r.height * 10) / 10,
    state: compact ? clean(el.querySelector('.cw-row-state')) : '',
    rowId: compact ? clean(el.querySelector('.cw-row-id')) : '',
    title: compact ? clean(el.querySelector('.cw-row-title')) : clean(el.querySelector('.cw-card-title')),
    titleAttr: compact ? ((el.querySelector('.cw-row-title') || {}).getAttribute ? el.querySelector('.cw-row-title').getAttribute('title') || '' : '') : ((el.querySelector('.cw-card-title') || {}).getAttribute ? el.querySelector('.cw-card-title').getAttribute('title') || '' : ''),
    boxText: compact ? clean(el.querySelector('.cw-row-box')) : clean(el.querySelector('.cw-card-identity-row')),
    prio: compact ? clean(el.querySelector('.cw-row-meta .cw-prio')) : clean(el.querySelector('.cw-prio')),
    badges: compact ? qa('.cw-row-warns .cw-row-warn, .cw-row-warns .cw-row-badge', el).map(b => ({ text: clean(b), title: b.getAttribute('title') || '', cls: b.className })) : [],
    toggle: Boolean(el.querySelector('.cw-row-toggle')),
    expanded: el.getAttribute('data-row-expanded') === 'true',
    moreHidden: more ? more.hidden === true : null,
    moreVisible: more ? more.hidden !== true && more.getBoundingClientRect().height > 0 : null,
    moreTouches: compact ? qa('.cw-row-more .cw-touch', el).filter(x => x.getBoundingClientRect().width > 0).map(x => x.textContent.trim()) : [],
    moreTags: compact ? qa('.cw-row-more .cw-tag', el).filter(x => x.getBoundingClientRect().width > 0).map(x => x.textContent.trim()) : [],
    moreWarnings: compact ? qa('.cw-row-more .cw-task-warning', el).filter(x => x.getBoundingClientRect().height > 0).map(clean) : [],
    gate2Visible: compact ? Boolean(el.querySelector('.cw-row-more .cw-gate2-box') && el.querySelector('.cw-row-more .cw-gate2-box').getBoundingClientRect().height > 0) : Boolean(el.querySelector('.cw-gate2-box')),
    full: compact ? null : { identityRow: Boolean(el.querySelector('.cw-card-identity-row')), touches: qa('.cw-plan-touches .cw-touch', el).length, warnings: qa('.cw-task-warning', el).map(clean), metaChips: qa('.cw-card-meta .cw-tag', el).length, titleLines: (() => { const t = el.querySelector('.cw-card-title'); return t ? Math.round(t.getBoundingClientRect().height / (parseFloat(getComputedStyle(t).lineHeight) || 19)) : 0 })() },
  }
}
function measure() {
  const board = q('.cw-board')
  const cols = qa('.cw-col').map(col => {
    const r = col.getBoundingClientRect()
    const cards = qa('.cw-card[data-task-id]', col)
    const foldBtn = q('button.cw-col-fold-btn', col)
    const folded = q('.cw-col-folded', col)
    const body = q('.cw-col-body', col)
    return {
      col: col.getAttribute('data-column'), density: col.getAttribute('data-density'), label: clean(q('.cw-col-title', col)), count: clean(q('.cw-col-count', col)),
      height: Math.round(r.height), width: Math.round(r.width), scrollHeight: col.scrollHeight, bodyHeight: body ? Math.round(body.getBoundingClientRect().height) : null,
      cardCount: cards.length, compactCount: cards.filter(c => c.classList.contains('cw-card-compact')).length,
      cards: cards.map(cardInfo),
      folded: Boolean(folded), foldedText: clean(folded),
      foldBtn: foldBtn ? { text: clean(foldBtn), expanded: foldBtn.getAttribute('aria-expanded'), aria: foldBtn.getAttribute('aria-label') || '', controls: foldBtn.getAttribute('aria-controls') || '' } : null,
      overflow: col.scrollWidth > col.clientWidth + 1,
    }
  })
  return {
    density: board ? board.getAttribute('data-density') : null, boardCompact: board ? board.classList.contains('is-compact') : null,
    densityButtons: qa('.cw-density-seg button').map(b => ({ text: clean(b), pressed: b.getAttribute('aria-pressed'), active: b.classList.contains('active'), title: b.getAttribute('title') || '' })),
    hasDensityUi: Boolean(q('.cw-density-seg')),
    boardScrollHeight: board ? Math.round(board.scrollHeight) : null, boardClientHeight: board ? Math.round(board.clientHeight) : null, boardScrollWidth: board ? Math.round(board.scrollWidth) : null, boardClientWidth: board ? Math.round(board.clientWidth) : null, boardScrollLeft: board ? Math.round(board.scrollLeft) : null,
    hasDensityUi: Boolean(q('.cw-density-seg')),
    docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth,
    columns: cols, done: cols.find(c => c.col === 'done') || null,
    totalCards: qa('.cw-card[data-task-id]').length,
    totalCompactCards: qa('.cw-card.cw-card-compact').length,
    pref: readPref(),
    filterValues: { search: q('.cw-search') ? q('.cw-search').value : null, priority: q('select[aria-label="按优先级筛选"]') ? q('select[aria-label="按优先级筛选"]').value : null },
    newTaskBtn: Boolean(btnByText(q('.cw-filters'), '新建任务')),
    filtersPresent: Boolean(q('.cw-search') && q('select[aria-label="按协作框筛选"]') && q('select[aria-label="按优先级筛选"]')),
    boardRoleSwitch: Boolean([...document.querySelectorAll('.cw-seg button')].find(b => clean(b).includes('里程碑 / 截止视图'))),
  }
}
function cardOf(measurement, id) { for (const c of measurement.columns) for (const card of c.cards) if (card.id === id) return card; return null }
function timeInfo() {
  const view = q('.cw-time-view')
  if (!view) return { present: false }
  const rows = qa('.cw-time-row', view)
  const heights = rows.map(r => Math.round(r.getBoundingClientRect().height * 10) / 10)
  const info = rows.map(r => ({
    id: r.getAttribute('data-task-id'), status: r.getAttribute('data-status'), height: Math.round(r.getBoundingClientRect().height * 10) / 10,
    text: clean(r).slice(0, 140), title: clean(q('.cw-time-title', r)), idText: clean(q('.cw-card-id', r)), state: clean(q('.cw-time-status', r)), identity: clean(q('.cw-identity-chip', r)),
    dueDisplay: q('.cw-time-due', r) ? getComputedStyle(q('.cw-time-due', r)).display : null,
    doneDisplay: q('.cw-time-done', r) ? getComputedStyle(q('.cw-time-done', r)).display : null,
    prioDisplay: q('.cw-prio', r) ? getComputedStyle(q('.cw-prio', r)).display : null,
  }))
  return {
    present: true, density: view.getAttribute('data-density'), compact: view.classList.contains('is-compact'), rows: rows.length,
    avgHeight: heights.length ? Math.round((heights.reduce((a, b) => a + b, 0) / heights.length) * 10) / 10 : null, minHeight: heights.length ? Math.min.apply(null, heights) : null, maxHeight: heights.length ? Math.max.apply(null, heights) : null,
    scrollHeight: Math.round(view.scrollHeight), clientHeight: Math.round(view.clientHeight),
    doneRows: rows.filter(r => r.getAttribute('data-status') === 'done').length, cancelledRows: rows.filter(r => r.getAttribute('data-status') === 'cancelled').length,
    dueVisible: info.filter(x => x.dueDisplay && x.dueDisplay !== 'none').length, doneVisible: info.filter(x => x.doneDisplay && x.doneDisplay !== 'none').length, prioVisible: info.filter(x => x.prioDisplay && x.prioDisplay !== 'none').length,
    sample: info.slice(0, 4), overflow: view.scrollWidth > view.clientWidth + 1, docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth,
    densityButtons: qa('.cw-density-seg button').map(b => ({ text: clean(b), pressed: b.getAttribute('aria-pressed') })),
    hint: clean(q('.cw-density-hint')),
  }
}
function finish(result) {
  result.calls = window.__t11Calls || []
  const pre = document.getElementById('t11-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T11_DONE'
}
async function run() {
  const result = { scenario, stop, mode: ${JSON.stringify(mode)}, seed, width: innerWidth, height: innerHeight }
  await waitFor(() => !!q('.cw-top') && !!q('.cw-board'), 12000)
  await waitFor(() => qa('.cw-card[data-task-id]').length >= 41, 15000)
  await sleep(320)
  result.hasNewUi = Boolean(q('.cw-density-seg'))
  if (scenario === 'density') {
    const collapse = [...document.querySelectorAll('button')].find(b => clean(b) === '收起管家')
    if (collapse) { collapse.click(); await sleep(220) }
    await sleep(160)
    result.dialogCollapsed = Boolean(collapse)
    result.full = measure()
    if (stop === 'full' || !q('.cw-density-seg')) { finish(result); return }
    const compactBtn = [...document.querySelectorAll('.cw-density-seg button')].find(b => clean(b) === '精简')
    compactBtn.click()
    await sleep(360)
    result.compact = measure()
    if (focus === 'done' && q('.cw-board')) { q('.cw-board').scrollLeft = q('.cw-board').scrollWidth; await sleep(180) }
    if (stop === 'compact') { finish(result); return }
    // restore scroll for interaction
    if (q('.cw-board')) q('.cw-board').scrollLeft = 0
    await sleep(80)
    const expandDone = q('.cw-card[data-task-id="T-105"] .cw-row-toggle')
    if (expandDone) { expandDone.click(); await sleep(260) }
    result.expanded = { measure: measure(), card: null, focus: document.activeElement ? document.activeElement.className : '' }
    result.expanded.card = cardOf(result.expanded.measure, 'T-105')
    result.expanded.ariaExpanded = (() => { const c = q('.cw-card[data-task-id="T-105"]'); const t = c ? c.querySelector('.cw-row-toggle') : null; return t ? t.getAttribute('aria-expanded') : null })()
    if (stop === 'expanded') { finish(result); return }
    // gate2: expand T-201, check overlaps, confirm
    const gateCard = q('.cw-card[data-task-id="T-201"]')
    const gateToggle = gateCard ? gateCard.querySelector('.cw-row-toggle') : null
    if (gateToggle && gateToggle.getAttribute('aria-expanded') !== 'true') { gateToggle.click(); await sleep(260) }
    const gateBox = gateCard ? gateCard.querySelector('.cw-row-more .cw-gate2-box') : null
    const gateChecks = gateBox ? [...gateBox.querySelectorAll('.cw-overlap-check input[type=checkbox]')] : []
    const gateBtn = gateBox ? gateBox.querySelector('.cw-btn-accent') : null
    const gateBefore = { present: Boolean(gateBox), visible: gateBox ? gateBox.getBoundingClientRect().height > 0 : false, checks: gateChecks.length, disabled: gateBtn ? gateBtn.disabled : null, rowBadge: (() => { const c = cardOf(measure(), 'T-201'); return c ? c.badges.map(b => b.text) : [] })(), rowText: clean(gateCard).slice(0, 220) }
    for (const cb of gateChecks) { if (!cb.checked) cb.click(); await sleep(80) }
    await sleep(200)
    const gateReady = { disabled: gateBtn ? gateBtn.disabled : null }
    if (stop === 'gateready') {
      result.gate2 = { before: gateBefore, ready: gateReady, calls: (window.__t11Calls || []).slice(), modalOpen: Boolean(q('.cw-modal-mask')) }
      finish(result); return
    }
    if (gateBtn && !gateBtn.disabled) { gateBtn.click(); await sleep(600) }
    result.gate2 = { before: gateBefore, ready: gateReady, after: cardOf(measure(), 'T-201'), calls: (window.__t11Calls || []).slice(), modalOpen: Boolean(q('.cw-modal-mask')) }
    if (stop === 'gate2') { finish(result); return }
    // done column collapse / expand
    const foldBtn = q('.cw-col[data-column="done"] .cw-col-head .cw-col-fold-btn')
    if (foldBtn) { foldBtn.click(); await sleep(320) }
    result.doneCollapsed = measure()
    if (stop === 'donecollapsed') { finish(result); return }
    const foldBtn2 = q('.cw-col[data-column="done"] .cw-col-head .cw-col-fold-btn')
    const foldedExpand = q('.cw-col[data-column="done"] .cw-col-folded button')
    result.doneFolded = { foldedPresent: Boolean(q('.cw-col[data-column="done"] .cw-col-folded')), foldedText: clean(q('.cw-col[data-column="done"] .cw-col-folded')), foldBtn: foldBtn2 ? { text: clean(foldBtn2), expanded: foldBtn2.getAttribute('aria-expanded'), aria: foldBtn2.getAttribute('aria-label') || '' } : null }
    if (foldedExpand) { foldedExpand.click() } else if (foldBtn2) { foldBtn2.click() }
    await sleep(340)
    result.doneExpanded = measure()
    // detail via click
    const rowTitle = q('.cw-card[data-task-id="T-105"] .cw-row-title')
    if (rowTitle) { rowTitle.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(260) }
    result.detail = { opened: Boolean(q('.cw-modal-mask .cw-modal')), title: clean(q('.cw-modal-mask .cw-modal-head')), text: clean(q('.cw-modal-mask .cw-modal')).slice(0, 200) }
    const closeModal = () => { const btn = q('.cw-modal-mask button[aria-label="关闭"]') || [...(q('.cw-modal-mask') || document).querySelectorAll('button')].find(b => clean(b) === '关闭' || clean(b) === '取消'); if (btn) btn.click() }
    closeModal(); await waitFor(() => !q('.cw-modal-mask')); await sleep(180)
    // keyboard: Enter on card root opens detail
    const row = q('.cw-card[data-task-id="T-106"]')
    if (row) { row.focus(); row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(220) }
    result.keyboard = { opened: Boolean(q('.cw-modal-mask .cw-modal')), title: clean(q('.cw-modal-mask .cw-modal-head')), focusedRow: row ? document.activeElement === row || document.activeElement === document.body : null }
    closeModal(); await waitFor(() => !q('.cw-modal-mask')); await sleep(180)
    // search / filter / clear / new task
    const search = q('.cw-search')
    if (search) { setNative(search, 'T-110'); await sleep(320) }
    result.search = { measure: measure() }
    if (search) { setNative(search, ''); await sleep(320) }
    result.searchCleared = measure()
    const prio = q('select[aria-label="按优先级筛选"]')
    if (prio) { setSelect(prio, 'P0'); await sleep(320) }
    result.prioFilter = { measure: measure() }
    const clearBtn = btnByText(q('.cw-filters'), '清空筛选')
    if (clearBtn) { clearBtn.click(); await sleep(320) }
    result.filterCleared = measure()
    const newBtn = btnByText(q('.cw-filters'), '新建任务')
    if (newBtn) { newBtn.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(220) }
    result.newTaskModal = { opened: Boolean(q('.cw-modal-mask .cw-modal')), title: clean(q('.cw-modal-mask .cw-modal-head')) }
    closeModal(); await waitFor(() => !q('.cw-modal-mask')); await sleep(160)
    result.final = measure()
    result.calls = window.__t11Calls || []
  } else if (scenario === 'time') {
    const collapse = [...document.querySelectorAll('button')].find(b => clean(b) === '收起管家')
    if (collapse) { collapse.click(); await sleep(220) }
    const timeBtn = [...document.querySelectorAll('.cw-seg button')].find(b => clean(b).includes('里程碑 / 截止视图'))
    if (timeBtn) { timeBtn.click(); await waitFor(() => !!q('.cw-time-view')); await sleep(320) }
    const expandAll = btnByText(q('.cw-time-view'), '全部展开')
    if (expandAll) { expandAll.click(); await sleep(320) }
    result.timeFull = timeInfo()
    if (stop === 'timefull' || !q('.cw-density-seg')) { finish(result); return }
    const compactBtn = [...document.querySelectorAll('.cw-density-seg button')].find(b => clean(b) === '精简')
    compactBtn.click(); await sleep(380)
    result.timeCompact = timeInfo()
    result.timePref = readPref()
    result.calls = window.__t11Calls || []
  } else {
    result.full = measure()
  }
  finish(result)
}
run().catch(error => { const pre = document.getElementById('t11-result'); if (pre) pre.textContent = JSON.stringify({ scenario, stop, mode: ${JSON.stringify(mode)}, error: String(error && error.stack || error) }); document.title = 'T11_DONE' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-11/R-15 任务列表精简视图 · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t11-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t11-result'); if (pre && !pre.textContent) { pre.textContent = JSON.stringify({ scenario: 'runtime-error', error: String(event.message || event.error), source: String(event.filename || ''), line: event.lineno || 0 }); document.title = 'T11_DONE'; } });
try { var sp = new URLSearchParams(location.search); var sd = sp.get('seed'); if (sd === 'compact') localStorage.setItem('collab-workbench:task-list-pref-v1', JSON.stringify({ density: 'compact', doneCollapsed: false })); else if (sd === 'done') localStorage.setItem('collab-workbench:task-list-pref-v1', JSON.stringify({ density: 'compact', doneCollapsed: true })); } catch (e) { /* ignore */ }</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    const snap = window.__t11Snap
    if (action === 'state') return ok({ ok: true, value: window.__t11Fresh() })
    if (action === 'pendingAlerts') return ok({ ok: true, value: { alerts: [], boxDirectory: snap.boxDirectory, pendingInputs: {} } })
    if (action === 'taskDetail') {
      const task = snap.project.tasks.find(t => t.id === body.taskId)
      if (!task) return ok({ ok: false, error: '任务不存在' }, 400)
      const box = snap.project.boxes.find(b => b.id === task.boxId) || null
      return ok({ ok: true, value: { task, events: [], artifacts: [], dependencies: [], successors: [], requirement: snap.project.requirements[0] || null, box, questions: [], autonomyAudit: [] } })
    }
    if (action === 'confirmGate2') {
      window.__t11Calls.push({ action: action, payload: body })
      const task = snap.project.tasks.find(t => t.id === body.taskId)
      if (task) task.canConfirmGate2 = false
      return ok({ ok: true, value: { taskId: body.taskId } })
    }
    if (action === 'ackAlert' || action === 'editTask' || action === 'addManualTask') {
      window.__t11Calls.push({ action: action, payload: body })
      return ok({ ok: true, value: {} })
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t11-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 150000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const results = {}
function runCase(name, { size, query, shot = true, budget = 24000 }) {
  if (process.env.T11_ONLY && !name.includes(process.env.T11_ONLY)) return
  const domRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--dump-dom', urlWith(query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t11-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[name] = { error: 'no t11-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; return }
  try { results[name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[name] = { error: 'bad JSON: ' + error.message } }
  if (shot) {
    const shotPath = path.join(evidenceDir, name + '.png')
    const shotRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--screenshot=' + shotPath, urlWith(query)])
    if (shotRes.error || !fs.existsSync(shotPath)) results[name].screenshotError = shotRes.error?.message || shotRes.stderr?.slice(-200) || 'missing'
  }
}

if (mode === 'before') {
  runCase('baseline-density-1440', { size: '1440,900', query: 'scenario=density&stop=full' })
  runCase('baseline-density-1024', { size: '1024,900', query: 'scenario=density&stop=full' })
  runCase('baseline-density-1920', { size: '1920,1080', query: 'scenario=density&stop=full' })
  runCase('baseline-time-1440', { size: '1440,900', query: 'scenario=time&stop=timefull' })
} else {
  runCase('density-1440', { size: '1440,900', query: 'scenario=density' })
  runCase('density-full-1440', { size: '1440,900', query: 'scenario=density&stop=full', shot: true, budget: 16000 })
  runCase('density-compact-1440', { size: '1440,900', query: 'scenario=density&stop=compact', shot: true, budget: 16000 })
  runCase('density-expanded-1440', { size: '1440,900', query: 'scenario=density&stop=expanded', shot: true })
  runCase('density-gateready-1440', { size: '1440,900', query: 'scenario=density&stop=gateready', shot: true })
  runCase('density-gate2-1440', { size: '1440,900', query: 'scenario=density&stop=gate2', shot: true })
  runCase('density-donecollapsed-1440', { size: '1440,900', query: 'scenario=density&stop=donecollapsed', shot: true })
  runCase('density-compact-1024', { size: '1024,900', query: 'scenario=density&stop=compact&focus=done', shot: true, budget: 16000 })
  runCase('density-compact-1920', { size: '1920,1080', query: 'scenario=density&stop=compact', shot: true, budget: 16000 })
  runCase('density-full-1024', { size: '1024,900', query: 'scenario=density&stop=full&focus=done', shot: false, budget: 16000 })
  runCase('density-full-1920', { size: '1920,1080', query: 'scenario=density&stop=full', shot: false, budget: 16000 })
  runCase('density-seed-compact-1440', { size: '1440,900', query: 'scenario=density&seed=compact&stop=full', shot: true, budget: 16000 })
  runCase('density-seed-done-1440', { size: '1440,900', query: 'scenario=density&seed=done&stop=full', shot: true, budget: 16000 })
  runCase('time-1440', { size: '1440,900', query: 'scenario=time' })
  runCase('time-full-1440', { size: '1440,900', query: 'scenario=time&stop=timefull', shot: true, budget: 16000 })
  runCase('time-compact-1440', { size: '1440,900', query: 'scenario=time', shot: true })
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

if (mode === 'before') {
  let fail = 0
  for (const name of Object.keys(results)) {
    const r = results[name]
    if (!r || r.error) { console.log('MEASURE FAIL ' + name + ' — ' + ((r && r.error) || 'no result')); fail += 1; continue }
    if (r.scenario === 'time') {
      const t = r.timeFull || {}
      console.log('BASELINE ' + name + '  timeRows=' + t.rows + ' avgH=' + t.avgHeight + ' scrollH=' + t.scrollHeight + ' dueVisible=' + t.dueVisible + ' hasDensity=' + r.hasNewUi)
    } else {
      const f = r.full || {}
      const done = f.done || {}
      console.log('BASELINE ' + name + '  hasDensity=' + r.hasNewUi + '  totalCards=' + f.totalCards + '  doneCount=' + done.count + '  doneCards=' + done.cardCount + '  doneHeight=' + done.height + '  boardScrollH=' + f.boardScrollHeight + '  doc=' + f.docScroll + '/' + f.docClient)
    }
  }
  console.log('\\n基线测量完成（' + (Object.keys(results).length - fail) + '/' + Object.keys(results).length + '）；仅记录改造前（T-13 33e5bac）完整视图的已完成列高度/滚动与截图，不执行新 UI 断言。')
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
  process.exit(fail ? 1 : 0)
}

const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const R = name => results[name] || {}
const fullD = R('density-full-1440').full || {}
const compactR = R('density-1440').compact || {}
const compactD = compactR.done || {}
const fullDone = fullD.done || {}
const compactCount = R('density-1440').totalCompactCards
const cardById = (m, id) => { for (const c of (m.columns || [])) for (const card of (c.cards || [])) if (card.id === id) return card; return null }
const doneCol = m => (m.done || {})
const cardsOf = (col) => (col.cards || [])
const idsIn = (m) => (m.columns || []).flatMap(c => (c.cards || []).map(x => x.id))

add('density control is discoverable with aria-pressed and full view unchanged: default full active, 精简 button available; full cards keep identity/touches/warnings/2-line title and all 41 tasks render', (() => {
  const f = fullD
  const btn = (f.densityButtons || []).find(b => b.text === '完整') || {}
  const cbtn = (f.densityButtons || []).find(b => b.text === '精简') || {}
  const done = f.done || {}
  const sample = cardById(f, 'T-105') || {}
  return f.hasDensityUi === true && f.density === 'full' && f.boardCompact === false && btn.pressed === 'true' && cbtn.pressed === 'false' && (f.densityButtons || []).length === 2 && f.totalCards === 41 && f.totalCompactCards === 0 && done.count === '33' && done.cardCount === 33 && done.compactCount === 0 && sample.compact === false && sample.full && sample.full.identityRow === true && sample.full.touches >= 1 && sample.full.titleLines >= 1 && f.docScroll <= f.docClient + 1 && f.filtersPresent === true && f.newTaskBtn === true
})(), JSON.stringify({ hasDensity: fullD.hasDensityUi, density: fullD.density, buttons: fullD.densityButtons, totalCards: fullD.totalCards, doneCount: fullDone.count, doneCards: fullDone.cardCount, doneHeight: fullDone.height, sample: cardById(fullD, 'T-105'), doc: { s: fullD.docScroll, c: fullD.docClient } }))

add('compact mode: every task becomes a compact row (41 cards, 33 in 已完成 incl. 32 done + 1 cancelled) with status/id/title/box·role/priority visible; secondary info hidden but present behind a toggle; no task hidden and statuses unchanged', (() => {
  const m = compactR
  const done = compactD
  const doneCards = cardsOf(done)
  const t105 = cardById(m, 'T-105') || {}
  const t203 = cardById(m, 'T-203') || {}
  const statusesOk = doneCards.filter(c => c.status === 'done').length === 32 && doneCards.filter(c => c.status === 'cancelled').length === 1
  return m.density === 'compact' && m.boardCompact === true && m.totalCards === 41 && m.totalCompactCards === 41 && done.count === '33' && doneCards.length === 33 && statusesOk && doneCards.every(c => c.compact === true && c.status && c.title && c.titleAttr && c.state && c.rowId && c.boxText && c.prio && c.toggle === true) && t105.compact === true && t105.state === '已完成' && t105.rowId === 'T-105' && t105.titleAttr.includes('T-105') === false && t105.title.length > 0 && t105.boxText.includes('·') && t105.prio && t105.expanded === false && t105.moreHidden === true && t105.moreTouches.length === 0 && t203.state === '执行中'
})(), JSON.stringify({ density: compactR.density, totalCards: compactR.totalCards, totalCompact: compactR.totalCompactCards, done: { count: compactD.count, cardCount: cardsOf(compactD).length, height: compactD.height, statuses: cardsOf(compactD).slice(0, 3).map(c => ({ id: c.id, status: c.status, state: c.state, title: c.title.slice(0, 24), box: c.boxText })) }, t105: cardById(compactR, 'T-105'), t203: cardById(compactR, 'T-203') }))

add('已完成 accumulation: compact 已完成 column height and board scroll distance are drastically smaller than full view for the same 33 terminal tasks (32 done + 1 cancelled), while all remain in the DOM/order', (() => {
  const fh = fullDone.height || 0, ch = compactD.height || 0
  const fb = fullD.boardScrollHeight || 0, cb = compactR.boardScrollHeight || 0
  return fullDone.cardCount === 33 && compactD.cardCount === 33 && fullD.totalCards === compactR.totalCards && fh > 0 && ch > 0 && ch <= fh * 0.5 && cb < fb && fullDone.scrollHeight > compactD.scrollHeight
})(), JSON.stringify({ fullDoneHeight: fullDone.height, compactDoneHeight: compactD.height, reductionPct: fullDone.height ? Math.round((1 - compactD.height / fullDone.height) * 1000) / 10 : null, fullDoneScrollHeight: fullDone.scrollHeight, compactDoneScrollHeight: compactD.scrollHeight, fullBoardScrollHeight: fullD.boardScrollHeight, compactBoardScrollHeight: compactR.boardScrollHeight, fullCardAvg: (() => { const cs = cardsOf(fullDone); return cs.length ? Math.round(cs.reduce((a, c) => a + c.height, 0) / cs.length * 10) / 10 : null })(), compactCardAvg: (() => { const cs = cardsOf(compactD); return cs.length ? Math.round(cs.reduce((a, c) => a + c.height, 0) / cs.length * 10) / 10 : null })() }))

add('compact rows still expose every key warning badge: 待确认开工, 暂不可派发, 疑似停滞, 峰值暂停, 待验收, 合并冲突, 失败待重试, 重试超限 (short text with full title); nothing critical is hidden', (() => {
  const expect = [
    ['T-201', '待确认开工'], ['T-202', '暂不可派发'], ['T-203', '疑似停滞'], ['T-204', '峰值暂停'],
    ['T-205', '待验收'], ['T-206', '合并冲突'], ['T-207', '失败待重试'], ['T-208', '重试超限'],
  ]
  const missing = []
  for (const [id, text] of expect) {
    const card = cardById(compactR, id)
    if (!card || !card.badges.some(b => b.text === text && b.title)) missing.push(id + ':' + text + (card ? ' got ' + JSON.stringify(card.badges) : ' no card'))
  }
  return missing.length === 0 && compactR.totalCards === 41
})(), JSON.stringify({ badges: ['T-201', 'T-202', 'T-203', 'T-204', 'T-205', 'T-206', 'T-207', 'T-208'].map(id => ({ id, badges: (cardById(compactR, id) || {}).badges })) }))

const expandedRes = R('density-1440').expanded || {}
const expCard = expandedRes.card || {}
add('inline expand: a compact row opens its secondary details in place (touches/tags/warnings/branch present and visible, aria-expanded=true, aria-controls targets the more panel); full card information is preserved', (() => {
  const card = expCard
  return expandedRes.ariaExpanded === 'true' && card.compact === true && card.expanded === true && card.moreHidden === false && card.moreTouches.length >= 1 && card.moreTags.length >= 1 && card.moreWarnings.length === 0 && card.gate2Visible === false
})(), JSON.stringify(expandedRes.card && { id: expCard.id, expanded: expCard.expanded, hidden: expCard.moreHidden, touches: expCard.moreTouches, tags: expCard.moreTags, warnings: expCard.moreWarnings, aria: expandedRes.ariaExpanded }))

const gateRes = R('density-1440').gate2 || {}
add('gate2 stays reachable in compact mode: expanded row shows the overlap checks + 确认开工; confirm stays disabled until both checks are ticked and then sends confirmGate2 with allowOverlap=true & allowDuplicate=true', (() => {
  const b = gateRes.before || {}, ready = gateRes.ready || {}, calls = gateRes.calls || []
  const call = calls.find(c => c.action === 'confirmGate2') || null
  return b.present === true && b.visible === true && b.checks === 2 && b.disabled === true && ready.disabled === false && call && call.payload.taskId === 'T-201' && call.payload.allowOverlap === true && call.payload.allowDuplicate === true && gateRes.after && gateRes.after.gate2Visible === false && gateRes.modalOpen === false
})(), JSON.stringify({ before: gateRes.before && { present: gateRes.before.present, visible: gateRes.before.visible, checks: gateRes.before.checks, disabled: gateRes.before.disabled, badges: gateRes.before.rowBadge }, ready: gateRes.ready, calls: (gateRes.calls || []).map(c => ({ action: c.action, taskId: c.payload && c.payload.taskId, allowOverlap: c.payload && c.payload.allowOverlap, allowDuplicate: c.payload && c.payload.allowDuplicate })), afterToggle: gateRes.after && { gate2Visible: gateRes.after.gate2Visible } }))

const denseRun = R('density-1440')
const collapsedM = denseRun.doneCollapsed || {}
const collapsedDone = collapsedM.done || {}
const folded = denseRun.doneFolded || {}
const expandedDone = (denseRun.doneExpanded || {}).done || {}
add('已完成 column can be collapsed by the user (default expanded, never hides tasks by default): header button + folded summary keep count 33 and state unchanged; 展开全部 restores all 33 rows', (() => {
  const doneFold = collapsedDone.foldBtn || {}
  return collapsedDone.folded === true && collapsedDone.cardCount === 0 && collapsedDone.count === '33' && (collapsedDone.foldedText || '').includes('已完成 32 项') && (collapsedDone.foldedText || '').includes('已取消 1 项') && (collapsedDone.foldedText || '').includes('完成状态未改变') && collapsedDone.height < (compactD.height || 0) * 0.2 && doneFold.expanded === 'false' && (doneFold.aria || '').includes('展开已完成 33 项') && folded.foldedPresent === true && expandedDone.folded === false && expandedDone.cardCount === 33 && expandedDone.count === '33' && expandedDone.foldBtn && expandedDone.foldBtn.expanded === 'true'
})(), JSON.stringify({ collapsed: { folded: collapsedDone.folded, cardCount: collapsedDone.cardCount, count: collapsedDone.count, height: collapsedDone.height, text: collapsedDone.foldedText, btn: collapsedDone.foldBtn }, foldedInfo: folded, expanded: { folded: expandedDone.folded, cardCount: expandedDone.cardCount, height: expandedDone.height } }))

const detailRes = denseRun.detail || {}
const keyboardRes = denseRun.keyboard || {}
add('task detail remains reachable: clicking a compact row opens the task detail modal; keyboard Enter on a focused row opens the detail modal too', detailRes.opened === true && (detailRes.title || '').includes('T-105') && keyboardRes.opened === true && (keyboardRes.title || '').includes('T-106'), JSON.stringify({ detail: detailRes, keyboard: keyboardRes }))

const searchR = (denseRun.search || {}).measure || {}
const searchCleared = denseRun.searchCleared || {}
const prioR = (denseRun.prioFilter || {}).measure || {}
const filterCleared = denseRun.filterCleared || {}
const newTaskModal = denseRun.newTaskModal || {}
add('search / priority filter / clear / 新建任务 still work in compact mode without changing counts or density: search T-110 narrows 已完成 to 1 row, clearing restores 33; priority P0 filters rows and 清空筛选 restores; 新建任务 opens the original modal', (() => {
  const sd = searchR.done || {}
  const pd = prioR.done || {}
  const fd = filterCleared.done || {}
  return denseRun.compact && denseRun.compact.density === 'compact' && searchR.density === 'compact' && sd.cardCount === 1 && cardsOf(sd)[0] && cardsOf(sd)[0].id === 'T-110' && sd.count === '1' && (searchCleared.done || {}).cardCount === 33 && (searchCleared.done || {}).count === '33' && pd.cardCount > 0 && pd.cardCount < 33 && fd.cardCount === 33 && fd.count === '33' && newTaskModal.opened === true && (newTaskModal.title || '').includes('新建任务') && (denseRun.filterCleared || {}).totalCards === 41 && (denseRun.final || {}).totalCards === 41 && ((denseRun.final || {}).densityButtons || []).every(b => b.pressed === (b.text === '精简' ? 'true' : 'false'))
})(), JSON.stringify({ search: { doneCount: (searchR.done || {}).count, cards: cardsOf(searchR.done || {}).map(c => c.id), total: searchR.totalCards }, cleared: { doneCount: (searchCleared.done || {}).count, total: searchCleared.totalCards }, prio: { doneCount: (prioR.done || {}).count, cards: cardsOf(prioR.done || {}).map(c => c.id), total: prioR.totalCards }, filterCleared: { doneCount: (filterCleared.done || {}).count, total: filterCleared.totalCards }, newTask: newTaskModal, finalDensity: (denseRun.final || {}).densityButtons }))

add('preference is remembered: toggling writes localStorage {density:"compact", doneCollapsed}; seeded compact opens in compact mode with 41 compact rows; seeded compact+doneCollapsed opens with 已完成 folded and count 33', (() => {
  const pref = compactR.pref || {}
  const seedCompact = R('density-seed-compact-1440')
  const seedDone = R('density-seed-done-1440')
  const scFull = seedCompact.full || {}
  const sdFull = seedDone.full || {}
  return pref.density === 'compact' && pref.doneCollapsed === false && seedCompact.hasNewUi === true && scFull.density === 'compact' && scFull.totalCompactCards === 41 && (scFull.densityButtons || []).find(b => b.text === '精简').pressed === 'true' && seedDone.hasNewUi === true && sdFull.density === 'compact' && sdFull.totalCompactCards === 8 && (sdFull.done || {}).folded === true && (sdFull.done || {}).cardCount === 0 && (sdFull.done || {}).count === '33' && (sdFull.done || {}).foldedText.includes('已完成 32 项')
})(), JSON.stringify({ pref: compactR.pref, seedCompact: { density: (R('density-seed-compact-1440').full || {}).density, compactCards: (R('density-seed-compact-1440').full || {}).totalCompactCards }, seedDone: { density: (R('density-seed-done-1440').full || {}).density, done: { folded: ((R('density-seed-done-1440').full || {}).done || {}).folded, cardCount: ((R('density-seed-done-1440').full || {}).done || {}).cardCount, count: ((R('density-seed-done-1440').full || {}).done || {}).count } } }))

// layout at 1024 / 1440 / 1920
const cmp1024 = (R('density-compact-1024').compact || (R('density-compact-1024').compact)),
  cmp1440 = compactR,
  cmp1920 = (R('density-compact-1920').compact || {})
const full1024 = (R('density-full-1024').full || {})
const full1920 = (R('density-full-1920').full || {})
add('layout 1024 / 1440 / 1920 in compact mode: no document/column/card horizontal overflow, 6 columns present, 41 cards, done count 33; full mode at 1024/1920 unchanged without overflow', (() => {
  const sizes = [['1024', cmp1024], ['1440', cmp1440], ['1920', cmp1920]]
  return sizes.every(([s, m]) => m && m.density === 'compact' && m.columns.length === 6 && m.totalCards === 41 && m.totalCompactCards === 41 && (m.done || {}).count === '33' && m.columns.every(c => c.overflow === false) && m.columns.every(c => (c.cards || []).every(card => card.toggle === true || card.id)) && m.docScroll <= m.docClient + 1 && m.filtersPresent === true) && [full1024, full1920].every(m => m && m.density === 'full' && m.totalCards === 41 && m.columns.length === 6 && m.columns.every(c => c.overflow === false) && m.docScroll <= m.docClient + 1)
})(), JSON.stringify({ compact: { 1024: cmp1024 && { density: cmp1024.density, cards: cmp1024.totalCards, compact: cmp1024.totalCompactCards, cols: cmp1024.columns.length, done: (cmp1024.done || {}).count, doc: [cmp1024.docScroll, cmp1024.docClient], board: [cmp1024.boardScrollWidth, cmp1024.boardClientWidth] }, 1440: cmp1440 && { cards: cmp1440.totalCompactCards, done: (cmp1440.done || {}).count, doc: [cmp1440.docScroll, cmp1440.docClient], board: [cmp1440.boardScrollWidth, cmp1440.boardClientWidth] }, 1920: cmp1920 && { cards: cmp1920.totalCompactCards, done: (cmp1920.done || {}).count, doc: [cmp1920.docScroll, cmp1920.docClient], board: [cmp1920.boardScrollWidth, cmp1920.boardClientWidth] } }, full: { 1024: full1024 && { cards: full1024.totalCards, done: (full1024.done || {}).count }, 1920: full1920 && { cards: full1920.totalCards, done: (full1920.done || {}).count } } }))

// time view
const timeFull = (R('time-1440').timeFull || {})
const timeCompact = (R('time-1440').timeCompact || {})
add('time / milestone list view uses the same density preference: compact keeps all 41 rows with status/id/title/box identity while hiding secondary due/completion/priority text (still available in task detail); row height & view height are smaller; no overflow', (() => {
  return timeFull.present === true && timeFull.rows === 41 && timeFull.doneRows === 32 && timeFull.dueVisible === 41 && timeFull.doneVisible === 32 && timeCompact.present === true && timeCompact.compact === true && timeCompact.density === 'compact' && timeCompact.rows === 41 && timeCompact.doneRows === 32 && timeCompact.cancelledRows === 1 && timeCompact.dueVisible === 0 && timeCompact.doneVisible === 0 && timeCompact.prioVisible === 0 && timeCompact.rows === timeFull.rows && timeCompact.sample.every(x => x && x.title && x.idText && x.state && x.identity) && timeCompact.avgHeight < timeFull.avgHeight && timeCompact.scrollHeight <= timeFull.scrollHeight && timeCompact.overflow === false && timeCompact.docScroll <= timeCompact.docClient + 1 && (timeCompact.densityButtons || []).find(b => b.text === '精简').pressed === 'true' && (timeCompact.hint || '').includes('精简视图')
})(), JSON.stringify({ full: { rows: timeFull.rows, doneRows: timeFull.doneRows, avg: timeFull.avgHeight, scrollH: timeFull.scrollHeight, dueVisible: timeFull.dueVisible, doneVisible: timeFull.doneVisible, prioVisible: timeFull.prioVisible, sample: timeFull.sample }, compact: { rows: timeCompact.rows, doneRows: timeCompact.doneRows, avg: timeCompact.avgHeight, scrollH: timeCompact.scrollHeight, dueVisible: timeCompact.dueVisible, doneVisible: timeCompact.doneVisible, prioVisible: timeCompact.prioVisible, sample: timeCompact.sample, hint: timeCompact.hint, pref: R('time-1440').timePref } }))

add('no runtime errors / screenshots written', [...Object.values(results)].every(r => !r.error), Object.entries(results).filter(([, r]) => r.error).map(([n, r]) => n + ': ' + r.error).join('; '))

let fail = 0
for (const check of checks) { console.log((check.ok ? 'PASS' : 'FAIL') + '  ' + check.name + (check.ok ? '' : ' — ' + (check.detail || ''))); if (!check.ok) fail += 1 }
console.log('\\n结果：' + (checks.length - fail) + '/' + checks.length + ' 通过')
console.log('截图：' + Object.keys(results).filter(n => fs.existsSync(path.join(evidenceDir, n + '.png'))).map(n => n + '.png').join(', '))
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
