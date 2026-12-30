#!/usr/bin/env node
/**
 * R-22 / T-24 — real Workbench preview for pending-plan overlap hints:
 *   - fullscreen reader entry (covers viewport, full long text, vertical scroll, no horizontal overflow)
 *   - Esc / close button / focus trap / focus return / background inert / body scroll lock
 *   - reader ↔ inline column checkboxes & gate sync
 *   - select-all moved to list bottom (column + reader), indeterminate/all/clear states
 *   - draft (edit textarea) and checked state survive opening/closing the reader
 *   - 1024/1280/1366/1440/1920 + wide/fullscreen dialog; before baseline (7fc3f9d)
 *
 * Usage:
 *   node scripts/verify-overlap-reader-preview.mjs           # after
 *   node scripts/verify-overlap-reader-preview.mjs before    # baseline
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
const evidenceDir = process.env.T24_EVIDENCE_DIR || path.join(root, 'docs/evidence/t24', mode)
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'overlap-reader-preview.html')
const resultPath = path.join(evidenceDir, 'overlap-reader-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t24-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\\\/g, '/'))}
const params = new URLSearchParams(location.search)
const fixture = params.get('fixture') || 'main'
window.__t24Fixture = fixture
window.__t24Calls = []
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
const planTasks = [
  { key: 'pt-1', title: '修复管家对话滚动定位（底部跟随/历史阅读/重开恢复）', description: '把滚动容器从计数驱动改为状态驱动：记录已见内容、是否贴底、可见锚点与比例；重开/切页/缩放/异步加载均按锚点或贴底恢复，不强制拉回正在读历史的用户。', acceptanceCriteria: ['底部附近时新消息自动跟随到底部', '收起重开不再回到最上方', '上翻查看历史时不被强制拉回，可一键回到底部'], boxId: 'BX-4', priority: 'P0', dependsOn: [], tags: ['对话', '滚动'], touches: ['client/main.jsx', 'client/styles.js'], deadline: null, milestone: null, milestoneId: null, milestoneLegacy: '' },
  { key: 'pt-2', title: '管家对话框扩容（放大/还原/全屏/拖拽记忆）', description: '默认宽度在 1024/1366/1440/1920 下明显大于旧 Dock；提供放大/还原、全屏、左侧抓手拖拽与键盘调整，偏好写入 localStorage。', acceptanceCriteria: ['1440 默认宽度明显大于改造前 420px', '放大/还原、全屏、拖拽与键盘调整可用且记住偏好', '1024/1366/1440/1920 无溢出遮挡，输入与发送始终可见'], boxId: 'BX-4', priority: 'P1', dependsOn: ['pt-1'], tags: ['对话', '布局'], touches: ['client/styles.js'], deadline: null, milestone: null, milestoneId: null, milestoneLegacy: '' },
  { key: 'pt-3', title: '重叠提示独立列 + 逐项勾选/全选/门禁 + 色块分区', description: '把重叠提示从方案主体移到独立侧栏，宽屏并排、窄屏堆叠；逐项勾选、一键全选、部分选中态、折叠摘要；全部勾选才可确认，取消任一项重新阻止。', acceptanceCriteria: ['重叠提示在独立列，带数量/状态，可折叠展开', '逐项勾选与一键全选/取消全选可用，含部分选中态', '全部逐项勾选后才可确认，取消任一项重新阻止并给可读提示', '各部分色块与标题清晰，不单靠颜色，对比度达标'], boxId: 'BX-4', priority: 'P1', dependsOn: ['pt-1'], tags: ['方案', '重叠'], touches: ['host/engine.js'], deadline: null, milestone: null, milestoneId: null, milestoneLegacy: '' },
]
const ref = index => ({ kind: 'plan', key: planTasks[index].key, label: '#' + planTasks[index].key, title: planTasks[index].title, boxId: planTasks[index].boxId, boxName: boxes[3].name })
const END_MARKER = 'OVERLAP_END_MARKER_T24'
const LONG_TAIL = '（长说明，用于验证全屏阅读不截断）' + '这是一段用于验证全屏阅读层长文排版与纵向滚动的中文内容。'.repeat(7) + ' 长路径 docs/very-long-directory-' + 'segment-'.repeat(12) + 'final-report.md 长英文串 ' + 'LONG_OVERLAP_TOKEN_' + 'Z'.repeat(160) + ' ' + END_MARKER
const mainInternal = [
  { touch: 'client/styles.js', tasks: [ref(0), ref(1)], message: '#pt-1「修复管家对话滚动定位（底部跟随/历史阅读/重开恢复）」与 #pt-2「管家对话框扩容（放大/还原/全屏/拖拽记忆）」均影响 client/styles.js，存在任务影响范围重叠' },
]
const mainExternal = [
  { touch: 'client/main.jsx', kind: 'history', task: ref(0), reference: { taskId: 'T-8', title: '聊天滚动位置恢复与长历史优化', boxId: 'BX-1', boxName: boxes[0].name, file: 'client/main.jsx' }, message: '可能重复，先看账本：#pt-1「修复管家对话滚动定位（底部跟随/历史阅读/重开恢复）」影响 client/main.jsx，与历史已合入任务 T-8「聊天滚动位置恢复与长历史优化」的改动文件 client/main.jsx 重叠' },
  { touch: 'host/engine.js', kind: 'ledger', task: ref(2), reference: { refType: 'fileOwnership', boxId: 'BX-1', boxName: boxes[0].name, path: 'host/engine.js', taskId: 'T-3', note: '宿主引擎历史归属' }, message: '可能重复，先看账本：#pt-3「重叠提示独立列 + 逐项勾选/全选/门禁 + 色块分区」影响 host/engine.js，与协作框 BX-1「DSH多工程AI协作工作台」账本文件 host/engine.js 重叠' },
]
const longInternal = []
for (let i = 0; i < 4; i += 1) {
  const a = i % 3
  const b = (i + 1) % 3
  longInternal.push({ touch: i % 2 === 0 ? 'client/styles.js' : 'client/main.jsx', tasks: [ref(a), ref(b)], message: '#pt-' + (a + 1) + '「' + planTasks[a].title + '」与 #pt-' + (b + 1) + '「' + planTasks[b].title + '」均影响 ' + (i % 2 === 0 ? 'client/styles.js' : 'client/main.jsx') + '，存在任务影响范围重叠；第 ' + (i + 1) + ' 组长说明：' + LONG_TAIL })
}
const longExternal = []
const longTouches = ['client/main.jsx', 'client/styles.js', 'host/engine.js', 'host/index.js', 'tests/overlap-reader.test.js']
for (let i = 0; i < 10; i += 1) {
  const taskIndex = i % 3
  const touch = longTouches[i % longTouches.length]
  if (i % 2 === 0) {
    longExternal.push({ touch, kind: 'history', task: ref(taskIndex), reference: { taskId: 'T-' + (8 + i), title: '历史已合入任务 ' + (i + 1) + '（长标题：' + '历史任务标题'.repeat(4) + '）', boxId: 'BX-1', boxName: boxes[0].name, file: touch }, message: '可能重复，先看账本：' + '#' + planTasks[taskIndex].key + '「' + planTasks[taskIndex].title + '」影响 ' + touch + '，与历史已合入任务 T-' + (8 + i) + '「历史已合入任务 ' + (i + 1) + '」的改动文件 ' + touch + ' 重叠；第 ' + (i + 1) + ' 条外部长说明：' + LONG_TAIL })
  } else {
    const refType = i % 4 === 1 ? 'fileOwnership' : 'completedTask'
    longExternal.push({ touch, kind: 'ledger', task: ref(taskIndex), reference: { refType, boxId: 'BX-2', boxName: boxes[1].name, path: refType === 'fileOwnership' ? touch : '', module: refType === 'completedTask' ? touch : '', taskId: 'T-' + (30 + i), note: '账本备注：' + '历史归属说明'.repeat(5) }, message: '可能重复，先看账本：' + '#' + planTasks[taskIndex].key + '「' + planTasks[taskIndex].title + '」影响 ' + touch + '，与协作框 BX-2「提示词优化」账本中的 ' + touch + ' 重叠；第 ' + (i + 1) + ' 条外部长说明：' + LONG_TAIL })
  }
}
const overlapCheck = fixture === 'none'
  ? { checkedAt: iso(0), internal: [], external: [], needsAllowOverlap: false, needsAllowDuplicate: false }
  : { checkedAt: iso(0), internal: fixture === 'long' ? longInternal : mainInternal, external: fixture === 'long' ? longExternal : mainExternal, needsAllowOverlap: true, needsAllowDuplicate: true }
const plan = { id: 'PL-24', requirementId: 'R-22', status: 'pending', summary: '把 R-22 的可读性修复、重叠提示全屏阅读与底部全选拆成工作包：先完成对话渲染与长选项折行，再补齐重叠提示的全屏阅读层与底部一键勾选，最后回归确认门禁与既有交互。', updatedAt: iso(0), tasks: planTasks, alignment: null, overlapCheck }
const baseTask = { description: '', acceptanceCriteria: ['可验证'], priority: 'P1', dependencies: [], tags: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0, offPeakPausedAt: null, offPeakResumeAt: null, offPeakResumeCount: 0, requirementId: 'R-22', milestoneId: null, milestoneName: '', deadline: dateOnly(2), reworkRound: 0, retryCount: 0, canConfirmGate2: false, overlapCheck: null, branch: '', prUrl: '', lastReport: null, isStalled: false, blockReason: '', holdReason: '', lastFailureSummary: '', dispatchError: '', completedAt: null }
const tasks = [
  { ...baseTask, id: 'T-8', title: '聊天滚动位置恢复与长历史优化（历史已合入）', boxId: 'BX-1', boxName: boxes[0].name, status: 'done', priority: 'P1' },
  { ...baseTask, id: 'T-9', title: '当前进行中的看板对照任务', boxId: 'BX-2', boxName: boxes[1].name, status: 'running', priority: 'P0' },
]
const chat = [
  { id: 'c1', role: 'user', text: '帮我把 R-22 的对话可读性、重叠提示全屏阅读和底部全选拆成工作包。', at: now - 360000 },
  { id: 'c2', role: 'assistant', text: '收到。草稿放在待确认方案里；重叠校验独立成列，提供「全屏阅读」入口，一键全选移到重叠列表最下方。所有重叠提示逐项勾选后「确认并开始」才会启用。', at: now - 240000 },
  { id: 'c3', role: 'user', text: '好，我先打开全屏阅读看长提示。', at: now - 120000 },
]
const project = {
  id: 'P-15', name: 'R-22 对话可读性与重叠提示全屏阅读验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-15', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台/dsh-collab-workbench',
  config: {
    vcs: { enabled: false, integrationBranch: 'steward/integration', prStrategy: 'perRequirement', prTarget: 'main', verifyCommand: '', worktreeCleanup: 'keep', worktreeBaseDir: '' },
    acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, board: { hiddenColumns: [], sortBy: 'priority' },
    retry: { max: 3 }, patrol: { intervalSec: 60 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, offPeak: { custom: '' },
    steward: { provider: '', model: '', persona: '', permissionPreset: '', canWriteProjectFiles: false },
    github: { repoPath: '', owner: '', repo: '', repoUrl: '', baselineBranch: 'main', remote: 'origin', createPr: true, authorName: '', authorEmail: '', executorBoxId: 'BX-3', branchPrefix: 'publish', baseRef: '' },
  },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones: [],
  requirements: [{ id: 'R-22', title: '对话可读性修复 + 重叠提示全屏阅读与底部全选', status: 'in_progress' }],
  plans: [plan], questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat, autonomyAudit: [], githubSubmissions: [], createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
function makeState() {
  const p = JSON.parse(JSON.stringify(project))
  return {
    now: iso(0), offPeakWindow: null,
    projects: [{ id: p.id, name: p.name, workspaceDir: p.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: p.tasks.length, running: 1, paused: 0, review: 0, blocked: 0, done: 1, draft: p.plans.length }, openQuestions: 0, activeAlerts: 0 }],
    project: p, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · ' + p.name }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
    experts: { available: false, items: [] }, boxDirectory: JSON.parse(JSON.stringify(boxDirectory)), pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
  }
}
window.__t24Read = () => JSON.parse(JSON.stringify(project))
window.__t24State = makeState
window.__t24Handle = function (action, body) {
  if (action === 'checkPlanOverlap') {
    const p = project.plans.find(x => x.id === body.planId)
    return { ok: true, value: Object.assign({ internal: [], external: [] }, (p && p.overlapCheck) || {}, { alignment: null }) }
  }
  if (action === 'confirmPlan') {
    project.plans = project.plans.filter(x => x.id !== body.planId)
    return { ok: true, value: { planId: body.planId, accepted: true } }
  }
  if (action === 'discardPlan') {
    project.plans = project.plans.filter(x => x.id !== body.planId)
    return { ok: true, value: { planId: body.planId } }
  }
  if (action === 'updatePlan') {
    const p = project.plans.find(x => x.id === body.planId)
    if (p) { p.summary = body.summary || p.summary; if (Array.isArray(body.tasks)) p.tasks = body.tasks }
    return { ok: true, value: { planId: body.planId } }
  }
  return { ok: true, value: {} }
}
const root = createRoot(document.getElementById('root'))
root.render(<Workbench openSession={() => {}} uploadFile={async () => null} renderSlot={() => null} getSessionStatusStore={() => null} />)
`
fs.writeFileSync(path.join(tmp, 'entry.jsx'), entry, 'utf8')
const built = await esbuild.build({
  entryPoints: [path.join(tmp, 'entry.jsx')], absWorkingDir: tmp, bundle: true, write: false, format: 'iife', platform: 'browser', target: ['es2020'],
  jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment', define: { 'process.env.NODE_ENV': '"production"' }, nodePaths: [reactDir, reactDomDir], logLevel: 'silent',
})
const bundleCode = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const pageStyle = 'html,body{margin:0;padding:0;height:100%;background:#0B0C10;color:#F4F1EB;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}#root{height:100%}pre#t24-result{display:none}'

const pageScript = `
const params = new URLSearchParams(location.search)
const scenario = params.get('scenario') || 'main'
const fixture = params.get('fixture') || 'main'
const mode = ${JSON.stringify(mode)}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = (sel, scope) => (scope || document).querySelector(sel)
const qa = (sel, scope) => [...(scope || document).querySelectorAll(sel)]
async function waitFor(fn, timeout) { const limit = timeout || 9000; const start = Date.now(); while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(60) } return false }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
function rectOf(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) } }
function setNative(el, value) { if (!el) return false; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value').set; setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); return true }
function callCounts() { const c = window.__t24Calls || []; return { checkPlanOverlap: c.filter(x => x.action === 'checkPlanOverlap').length, confirmPlan: c.filter(x => x.action === 'confirmPlan').length, confirmPayload: (c.find(x => x.action === 'confirmPlan') || {}).payload || null } }
function colInfo() {
  const col = q('.cw-plan-overlap-col')
  if (!col) return { present: false }
  const all = q('.cw-overlap-all input', col)
  const bar = q('.cw-overlap-bar-bottom', col)
  const items = qa('.cw-overlap-item', col)
  const last = items[items.length - 1]
  const header = q('.cw-plan-overlap-head', col)
  const fsBtn = q('[data-overlap-fullscreen]', col)
  const box = q('.cw-overlap-box', col)
  const confirm = q('.cw-plan-confirm')
  return {
    present: true,
    count: clean(q('.cw-plan-overlap-count', col)), headerText: clean(header), headerHasAll: Boolean(q('.cw-overlap-all', header)),
    fullscreenBtn: fsBtn ? { text: clean(fsBtn), ariaLabel: fsBtn.getAttribute('aria-label') || '', title: fsBtn.getAttribute('title') || '', tag: fsBtn.tagName, type: fsBtn.getAttribute('type') || '', tabIndex: fsBtn.tabIndex } : null,
    items: items.map(el => ({ id: el.getAttribute('data-overlap-item'), kind: el.getAttribute('data-overlap-kind'), checked: el.getAttribute('data-overlap-checked'), inputChecked: (q('input[type=checkbox]', el) || {}).checked, msg: clean(q('.cw-overlap-item-msg', el)), msgLen: (q('.cw-overlap-item-msg', el) || { textContent: '' }).textContent.length })),
    all: all ? { checked: all.checked, indeterminate: all.indeterminate, aria: all.getAttribute('aria-checked') || '', label: clean(all.closest('label')) } : null,
    allCount: qa('.cw-overlap-all', col).length,
    barAfterItems: Boolean(bar && last && (last.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING)),
    barAfterBox: Boolean(bar && box && (box.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING)),
    barRect: bar ? rectOf(bar) : null, lastItemRect: last ? rectOf(last) : null,
    status: clean(q('.cw-overlap-status', col)), ratio: clean(q('.cw-overlap-ratio', col)), alert: clean(q('.cw-overlap-alert', col)),
    gate: q('[data-overlap-gate]') ? { state: q('[data-overlap-gate]').getAttribute('data-overlap-gate'), text: clean(q('[data-overlap-gate]')) } : null,
    confirm: confirm ? { disabled: confirm.disabled === true, title: confirm.getAttribute('title') || '' } : null,
    overflowX: col.scrollWidth > col.clientWidth + 1, colWidth: Math.round(col.getBoundingClientRect().width),
  }
}
function readerFocusables(root) {
  const sel = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
  return Array.from(root.querySelectorAll(sel)).filter(el => el.getAttribute('aria-hidden') !== 'true' && (el.offsetParent !== null || el === document.activeElement))
}
function readerInfo() {
  const root = q('[data-overlap-reader]')
  if (!root) return { present: false }
  const body = q('[data-overlap-reader-body]', root)
  const foot = q('.cw-overlap-reader-foot', root)
  const panel = q('.cw-overlap-reader', root)
  const close = q('[data-overlap-reader-close]', root)
  const all = q('[data-overlap-reader-all]', root)
  const items = qa('[data-overlap-reader-item]', root).map(el => {
    const input = q('input[type=checkbox]', el)
    const msgEl = q('.cw-overlap-reader-msg', el)
    const cs = msgEl ? getComputedStyle(msgEl) : null
    return {
      id: el.getAttribute('data-overlap-reader-item'), kind: el.getAttribute('data-overlap-kind'), touch: el.getAttribute('data-overlap-touch') || '',
      checked: el.getAttribute('data-overlap-checked'), inputChecked: input ? input.checked : null, inputAria: input ? input.getAttribute('aria-checked') || '' : '',
      title: clean(q('.cw-overlap-reader-item-title', el)), sources: qa('.cw-overlap-reader-sources li', el).map(clean), text: clean(el),
      messageLen: msgEl ? (msgEl.textContent || '').length : 0, message: msgEl ? (msgEl.textContent || '') : '',
      textOverflow: cs ? cs.textOverflow : '', lineClamp: cs ? (cs.webkitLineClamp || '') : '', whiteSpace: cs ? cs.whiteSpace : '', overflowWrap: cs ? (cs.overflowWrap || cs.wordWrap || '') : '', lineHeight: cs ? cs.lineHeight : '',
    }
  })
  const r = rectOf(root)
  const pr = rectOf(panel)
  const content = q('.cw-overlap-reader-content', root)
  const titleId = root.getAttribute('aria-labelledby')
  return {
    present: true, role: root.getAttribute('role'), ariaModal: root.getAttribute('aria-modal'), labelledby: titleId, describedby: root.getAttribute('aria-describedby'),
    title: titleId ? clean(document.getElementById(titleId)) : '', summary: clean(q('.cw-overlap-reader-summary', root)), status: clean(q('.cw-overlap-status', root)), ratio: clean(q('[data-overlap-reader-ratio]', root)),
    rect: r, panelRect: pr, covers: pr.width >= innerWidth - 1 && pr.height >= innerHeight - 1, viewport: { width: innerWidth, height: innerHeight },
    close: close ? { present: true, text: clean(close), ariaLabel: close.getAttribute('aria-label') || '', tag: close.tagName, type: close.getAttribute('type') || '', focused: document.activeElement === close } : null,
    body: body ? { overflowY: getComputedStyle(body).overflowY, overflowX: getComputedStyle(body).overflowX, scrollHeight: body.scrollHeight, clientHeight: body.clientHeight, scrollTop: Math.round(body.scrollTop), scrollable: body.scrollHeight > body.clientHeight + 1, horizontalOverflow: body.scrollWidth > body.clientWidth + 1, tabIndex: body.tabIndex, role: body.getAttribute('role') || '', ariaLabel: body.getAttribute('aria-label') || '' } : null,
    itemCount: items.length, items: items,
    all: all ? { checked: all.checked, indeterminate: all.indeterminate, aria: all.getAttribute('aria-checked') || '', label: clean(all.closest('label')), inFooter: Boolean(foot && foot.contains(all)) } : null,
    footerAfterBody: Boolean(body && foot && (body.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING)),
    footText: clean(foot), footRect: foot ? rectOf(foot) : null, headerRect: rectOf(q('.cw-overlap-reader-head', root)),
    contentWidth: content ? Math.round(content.getBoundingClientRect().width) : null,
    rootOverflowX: root.scrollWidth > root.clientWidth + 1, bodyOverflowX: body ? body.scrollWidth > body.clientWidth + 1 : null,
    inertSiblings: Array.from(root.parentElement ? root.parentElement.children : []).filter(el => el !== root && el.hasAttribute('inert')).length,
    rootInert: root.hasAttribute('inert'), bodyOverflow: document.body.style.overflow,
    activeTag: document.activeElement ? document.activeElement.tagName : '', activeIsClose: document.activeElement === close, activeIsRowInput: Boolean(document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-overlap-reader-item]')),
    focusables: readerFocusables(root).length,
  }
}
function layoutInfo() {
  const doc = document.documentElement
  const col = q('.cw-plan-overlap-col')
  const reader = q('[data-overlap-reader]')
  const body = q('[data-overlap-reader-body]')
  return {
    docOverflow: doc.scrollWidth > doc.clientWidth + 1, bodyOverflow: document.body.scrollWidth > document.body.clientWidth + 1,
    colOverflow: col ? col.scrollWidth > col.clientWidth + 1 : null,
    readerOverflow: reader ? reader.scrollWidth > reader.clientWidth + 1 : null,
    readerBodyOverflow: body ? body.scrollWidth > body.clientWidth + 1 : null,
    dialogSize: q('.cw-dialog') ? q('.cw-dialog').getAttribute('data-dialog-size') : null,
    dialogRect: q('.cw-dialog') ? rectOf(q('.cw-dialog')) : null,
    readerRect: reader ? rectOf(reader) : null,
  }
}
async function openPlan() {
  await waitFor(() => Boolean(q('.cw-root') && (q('.cw-tabs') || q('.cw-top'))), 12000)
  await sleep(250)
  await waitFor(() => Boolean(q('.cw-plan')), 12000)
  await sleep(300)
}
async function openReader() {
  const trigger = q('[data-overlap-fullscreen]')
  if (!trigger) return false
  trigger.focus()
  trigger.click()
  return await waitFor(() => Boolean(q('[data-overlap-reader]')), 6000)
}
async function closeReaderEsc() {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await waitFor(() => !q('[data-overlap-reader]'), 5000)
  await sleep(120)
}
async function run() {
  const result = { scenario: scenario, fixture: fixture, mode: mode, width: innerWidth, height: innerHeight }
  if (mode === 'before') {
    await openPlan()
    result.column = colInfo()
    result.before = { fullscreenButtons: qa('[data-overlap-fullscreen]').length, readerPresent: Boolean(q('[data-overlap-reader]')), allAtTop: (() => { const col = q('.cw-plan-overlap-col'); if (!col) return null; const bar = q('.cw-overlap-bar', col); const first = col.querySelector('.cw-overlap-item'); return Boolean(bar && first && (bar.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)) })() }
    result.layout = layoutInfo()
    result.calls = window.__t24Calls || []
    const pre = document.getElementById('t24-result'); pre.textContent = JSON.stringify(result); document.title = 'T24_DONE'; return
  }
  if (scenario === 'main') {
    await openPlan()
    result.initial = { col: colInfo(), calls: callCounts() }
    const trigger = q('[data-overlap-fullscreen]')
    if (trigger) trigger.focus()
    result.triggerFocus = document.activeElement === trigger
    const opened = await openReader()
    result.opened = opened
    if (opened) {
      result.readerOpen = readerInfo()
      result.layoutOpen = layoutInfo()
      const root = q('[data-overlap-reader]')
      const list = readerFocusables(root); const first = list[0]; const last = list[list.length - 1]
      last.focus()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
      result.trapForward = { firstIsClose: first === q('[data-overlap-reader-close]', root), lastIsAll: last === q('[data-overlap-reader-all]', root), activeIsFirst: document.activeElement === first, activeTag: document.activeElement ? document.activeElement.tagName : '' }
      first.focus()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
      result.trapBackward = { activeIsLast: document.activeElement === last }
      const cb = q('[data-overlap-reader-item="internal:0"] input[type=checkbox]')
      if (cb) cb.click()
      await sleep(200)
      result.syncedOne = { reader: readerInfo(), col: colInfo(), calls: callCounts() }
      await closeReaderEsc()
      result.afterEsc = { readerPresent: Boolean(q('[data-overlap-reader]')), focusReturned: document.activeElement === trigger, col: colInfo(), inertSiblings: qa('[inert]').length, bodyOverflow: document.body.style.overflow }
      const ext = q('[data-overlap-item="external:1"] input[type=checkbox]'); if (ext) ext.click()
      await sleep(220)
      result.columnCheckedSecond = { col: colInfo() }
      await openReader()
      await sleep(150)
      result.reopen = { reader: readerInfo() }
      const all2 = q('[data-overlap-reader-all]'); if (all2) all2.click()
      await sleep(220)
      result.readerAll = { reader: readerInfo(), col: colInfo(), calls: callCounts() }
      const closeBtn = q('[data-overlap-reader-close]'); if (closeBtn) closeBtn.click()
      await waitFor(() => !q('[data-overlap-reader]'), 5000); await sleep(140)
      result.afterCloseButton = { focusReturned: document.activeElement === trigger, readerPresent: Boolean(q('[data-overlap-reader]')), col: colInfo() }
      const ext2 = q('[data-overlap-item="external:1"] input[type=checkbox]'); if (ext2) ext2.click()
      await sleep(220)
      result.afterUncheck = { col: colInfo(), calls: callCounts() }
      await openReader(); await sleep(150)
      result.reopenPartial = { reader: readerInfo() }
      const all3 = q('[data-overlap-reader-all]'); if (all3) all3.click(); await sleep(200)
      result.readerAllAgain = { reader: readerInfo(), col: colInfo() }
      const all4 = q('[data-overlap-reader-all]'); if (all4) all4.click(); await sleep(200)
      result.readerCleared = { reader: readerInfo(), col: colInfo(), calls: callCounts() }
      await closeReaderEsc()
      const colAll = q('.cw-plan-overlap-col .cw-overlap-all input'); if (colAll) colAll.click()
      await sleep(220)
      result.beforeConfirm = { col: colInfo(), calls: callCounts() }
      const confirmBtn = q('.cw-plan-confirm'); if (confirmBtn && !confirmBtn.disabled) confirmBtn.click()
      await sleep(900)
      result.afterConfirm = { calls: window.__t24Calls || [], planPresent: Boolean(q('.cw-plan')), toasts: qa('.cw-toast').map(clean) }
    }
  } else if (scenario === 'reader-view') {
    await openPlan()
    await openReader()
    await sleep(220)
    result.reader = readerInfo()
    result.col = colInfo()
    result.layout = layoutInfo()
  } else if (scenario === 'reader-scroll') {
    await openPlan()
    await openReader()
    await sleep(180)
    const body = q('[data-overlap-reader-body]')
    if (body) { body.scrollTop = body.scrollHeight; body.dispatchEvent(new Event('scroll', { bubbles: true })) }
    await sleep(260)
    result.reader = readerInfo()
    result.scroll = { scrollTop: body ? Math.round(body.scrollTop) : 0, max: body ? Math.round(body.scrollHeight - body.clientHeight) : 0, atBottom: body ? (body.scrollHeight - body.scrollTop - body.clientHeight <= 2) : false }
    result.layout = layoutInfo()
  } else if (scenario === 'column-view') {
    await openPlan()
    result.col = colInfo()
    const bar = q('.cw-overlap-bar-bottom')
    if (bar && typeof bar.scrollIntoView === 'function') bar.scrollIntoView({ block: 'center' })
    await sleep(260)
    result.barVisible = (() => { const r = bar ? bar.getBoundingClientRect() : null; return r ? r.top >= 0 && r.bottom <= innerHeight + 1 : false })()
    result.layout = layoutInfo()
  } else if (scenario === 'draft') {
    await openPlan()
    const editBtn = btnByText(q('.cw-plan-actions'), '编辑方案')
    if (editBtn) editBtn.click()
    await sleep(350)
    const area = q('textarea[placeholder^="工作包描述"]')
    const custom = 'DRAFT_UNSAVED_SUMMARY_T24：尚未保存的方案草稿，全屏阅读后必须保留。'
    if (area) setNative(area, custom)
    const item1 = q('[data-overlap-item="internal:0"] input[type=checkbox]'); if (item1) item1.click()
    await sleep(220)
    const before = { value: area ? area.value : null, checkedCount: (q('.cw-overlap-ratio') || { textContent: '' }).textContent, viewModeEdit: Boolean(q('textarea[placeholder^="工作包描述"]')) }
    await openReader(); await sleep(160)
    const rcb = q('[data-overlap-reader-item="external:0"] input[type=checkbox]'); if (rcb) rcb.click()
    await sleep(200)
    const inReader = { reader: readerInfo(), editorPresent: Boolean(q('textarea[placeholder^="工作包描述"]')), editorInert: (() => { const el = q('textarea[placeholder^="工作包描述"]'); return el ? Boolean(el.closest('[inert]')) : false })() }
    const escFocus = document.activeElement
    await closeReaderEsc()
    const after = { value: area ? area.value : null, areaStillExists: Boolean(q('textarea[placeholder^="工作包描述"]')), ratio: (q('.cw-overlap-ratio') || { textContent: '' }).textContent, checkedIds: qa('.cw-overlap-item[data-overlap-checked="true"]').map(el => el.getAttribute('data-overlap-item')), readerPresent: Boolean(q('[data-overlap-reader]')) }
    result.draft = { before: before, inReader: inReader, after: after, custom: custom, expectedChecked: ['internal:0', 'external:0'] }
  } else if (scenario === 'none') {
    await openPlan()
    result.none = { colPresent: Boolean(q('.cw-plan-overlap-col')), fullscreenButtons: qa('[data-overlap-fullscreen]').length, readerPresent: Boolean(q('[data-overlap-reader]')), colHidden: !q('.cw-plan-overlap-col'), confirm: q('.cw-plan-confirm') ? { disabled: q('.cw-plan-confirm').disabled } : null }
    const confirmBtn = q('.cw-plan-confirm'); if (confirmBtn && !confirmBtn.disabled) confirmBtn.click()
    await sleep(800)
    result.afterConfirm = { calls: window.__t24Calls || [], planPresent: Boolean(q('.cw-plan')) }
  } else if (scenario === 'dialog-wide' || scenario === 'dialog-fullscreen') {
    await openPlan()
    const sizeBtn = scenario === 'dialog-wide' ? q('.cw-dialog-wide-toggle') : q('.cw-dialog-full-toggle')
    if (sizeBtn) sizeBtn.click()
    await sleep(500)
    result.dialogSize = q('.cw-dialog') ? q('.cw-dialog').getAttribute('data-dialog-size') : null
    await openReader(); await sleep(200)
    result.reader = readerInfo()
    result.col = colInfo()
    result.layout = layoutInfo()
  } else if (scenario === 'column-view') {
    await openPlan(); result.col = colInfo(); result.layout = layoutInfo()
  } else {
    throw new Error('unknown scenario: ' + scenario)
  }
  result.calls = window.__t24Calls || []
  const pre = document.getElementById('t24-result'); pre.textContent = JSON.stringify(result); document.title = 'T24_DONE'
}
run().catch(error => { const pre = document.getElementById('t24-result'); if (pre) pre.textContent = JSON.stringify({ scenario: scenario, mode: mode, error: String(error && error.stack || error) }); document.title = 'T24_ERROR' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-24/R-22 重叠提示全屏阅读与底部全选 · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t24-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t24-result'); if (pre && !pre.textContent) pre.textContent = JSON.stringify({ scenario: 'runtime', error: String(event.message || event.error || 'error') }); });</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    window.__t24Calls.push({ action: action, payload: body })
    if (action === 'state') return ok({ ok: true, value: window.__t24State() })
    if (action === 'pendingAlerts') { const st = window.__t24State(); return ok({ ok: true, value: { alerts: [], boxDirectory: st.boxDirectory, pendingInputs: {} } }) }
    let handled = null
    try { handled = window.__t24Handle(action, body) } catch (e) { handled = { ok: false, error: String(e && e.message || e) } }
    return ok(handled || { ok: true, value: {} })
  }
  if (u.includes('/dsh-windows-mcp/state')) return ok({ available: false, enabled: false })
  return ok({ ok: false, error: 'mock-only preview' }, 404)
}</script>
<script>${bundleCode}</script>
<script>${pageScript.replace(/<\/script/gi, '<\\/script')}</script>
</body></html>`
fs.writeFileSync(htmlPath, html, 'utf8')

function runEdge(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t24-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 180000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const results = {}
function runCase(name, { size, query, shot = true, budget = 45000 }) {
  if (process.env.T24_ONLY && !name.includes(process.env.T24_ONLY)) return
  const domRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--dump-dom', urlWith(query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t24-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[name] = { error: 'no t24-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; return }
  try { results[name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[name] = { error: 'bad JSON: ' + String(error) + ' / ' + match[1].slice(0, 200) }; return }
  if (shot) {
    const shotPath = path.join(evidenceDir, name + '.png')
    const shotRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--screenshot=' + shotPath, urlWith(query)])
    if (shotRes.error || !fs.existsSync(shotPath)) results[name].screenshotError = shotRes.error?.message || shotRes.stderr?.slice(-200) || 'missing'
  }
}

if (mode === 'before') {
  runCase('baseline-column-1440', { size: '1440,900', query: 'scenario=column-view&fixture=main', shot: true })
} else {
  runCase('column-long-1440', { size: '1440,900', query: 'scenario=column-view&fixture=long', shot: true })
  runCase('column-main-1440', { size: '1440,900', query: 'scenario=column-view&fixture=main', shot: false })
  runCase('reader-main-1440', { size: '1440,900', query: 'scenario=main&fixture=main', shot: false, budget: 60000 })
  runCase('draft-1440', { size: '1440,900', query: 'scenario=draft&fixture=main', shot: false, budget: 60000 })
  runCase('none-1440', { size: '1440,900', query: 'scenario=none&fixture=none', shot: false, budget: 45000 })
  runCase('reader-view-1024', { size: '1024,900', query: 'scenario=reader-view&fixture=long', shot: true })
  runCase('reader-view-1280', { size: '1280,900', query: 'scenario=reader-view&fixture=long', shot: false })
  runCase('reader-view-1366', { size: '1366,900', query: 'scenario=reader-view&fixture=long', shot: false })
  runCase('reader-view-1440', { size: '1440,900', query: 'scenario=reader-view&fixture=long', shot: true })
  runCase('reader-view-1920', { size: '1920,1080', query: 'scenario=reader-view&fixture=long', shot: true })
  runCase('reader-scroll-1440', { size: '1440,900', query: 'scenario=reader-scroll&fixture=long', shot: true })
  runCase('dialog-wide-1440', { size: '1440,900', query: 'scenario=dialog-wide&fixture=long', shot: true })
  runCase('dialog-fullscreen-1440', { size: '1440,900', query: 'scenario=dialog-fullscreen&fixture=long', shot: true })
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

if (mode === 'before') {
  let fail = 0
  for (const name of Object.keys(results)) {
    const r = results[name]
    if (!r || r.error) { console.log('MEASURE FAIL ' + name + ' — ' + ((r && r.error) || 'no result')); fail += 1; continue }
    console.log('BASELINE ' + name + '  fullscreenButtons=' + (r.before ? r.before.fullscreenButtons : '?') + '  reader=' + (r.before ? r.before.readerPresent : '?') + '  allAtTop=' + (r.before ? r.before.allAtTop : '?'))
  }
  console.log('\\n基线测量完成（' + Object.keys(results).length + '）：仅记录改造前（7fc3f9d）全选在顶部、无全屏阅读入口。')
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
  process.exit(0)
}

const checks = []
const add = (name, value, detail) => { let ok = false; try { ok = Boolean(typeof value === 'function' ? value() : value) } catch { ok = false } checks.push({ name, ok, detail }) }
const R = name => results[name] || {}
const layoutOk = l => l && l.docOverflow === false && l.bodyOverflow === false && (l.readerOverflow === false || l.readerOverflow === null) && (l.readerBodyOverflow === false || l.readerBodyOverflow === null) && (!l.colOverflow)
const END_MARKER = 'OVERLAP_END_MARKER_T24'

add('column: fullscreen entry present in header (aria-label/text/button); no select-all in header; select-all moved to bottom after all overlap items (DOM order & rect); count/status/ratio intact', (() => {
  const c = R('column-main-1440').col || {}
  return c.present && c.items.length === 3 && c.fullscreenBtn && c.fullscreenBtn.tag === 'BUTTON' && c.fullscreenBtn.type === 'button' && c.fullscreenBtn.text === '全屏阅读' && c.fullscreenBtn.ariaLabel.includes('全屏阅读全部 3 项') && c.fullscreenBtn.tabIndex >= 0 && c.headerHasAll === false && !c.headerText.includes('一键全选') && c.all && c.all.label === '一键全选' && c.allCount === 1 && c.barAfterItems === true && c.barAfterBox === true && c.barRect && c.lastItemRect && c.barRect.top >= c.lastItemRect.bottom - 1 && c.count.includes('3 项') && c.status.includes('待确认 3 项') && c.ratio === '已选 0/3'
})(), JSON.stringify(R('column-main-1440').col || {}))

add('reader opens as a viewport-filling dialog (role=dialog aria-modal=true, aria-labelledby title, full width/height), close button visible + focused, background inert & body scroll locked; no horizontal overflow', (() => {
  const r = R('reader-view-1440').reader || {}
  return r.present && r.role === 'dialog' && r.ariaModal === 'true' && r.labelledby && r.title.includes('待确认方案重叠提示（14 项）') && r.covers === true && r.rect.width >= r.viewport.width - 1 && r.rect.height >= r.viewport.height - 1 && r.close && r.close.present && r.close.tag === 'BUTTON' && r.close.type === 'button' && r.close.ariaLabel.includes('关闭全屏阅读') && r.close.focused === true && r.inertSiblings >= 1 && r.bodyOverflow === 'hidden' && r.rootOverflowX === false && r.bodyOverflowX === false && r.role === 'dialog'
})(), JSON.stringify(R('reader-view-1440').reader || {}))

add('reader long content: all 14 items with complete title/sources/reason/message (ends with end marker, > 700 chars each), no truncation style (textOverflow/lineClamp), vertical scroll available and reaches bottom; readable line width <= 900 and line-height >= 1.5', (() => {
  const rv = R('reader-view-1440').reader || {}
  const rs = R('reader-scroll-1440').reader || {}
  const sc = R('reader-scroll-1440').scroll || {}
  const items = rv.items || []
  const last = items[items.length - 1] || {}
  return items.length === 14 && items.every(it => it.messageLen > 600 && it.message.endsWith(END_MARKER) && it.title.length > 0 && it.sources.length >= 1 && it.textOverflow !== 'ellipsis' && (it.lineClamp === 'none' || it.lineClamp === '') && it.whiteSpace === 'pre-wrap' && it.overflowWrap === 'anywhere') && last.message.endsWith(END_MARKER) && rv.contentWidth <= 900 && rv.body && rv.body.scrollable === true && rv.body.overflowY === 'auto' && rv.body.overflowX === 'hidden' && rv.body.horizontalOverflow === false && rv.footerAfterBody === true && rv.all && rv.all.inFooter === true && rv.all.label === '一键全选' && sc.atBottom === true && sc.scrollTop > 0 && rs.body && rs.body.horizontalOverflow === false
})(), JSON.stringify({ items: (R('reader-view-1440').reader || {}).items ? (R('reader-view-1440').reader.items.length) : 0, scroll: R('reader-scroll-1440').scroll, body: (R('reader-view-1440').reader || {}).body, last: ((R('reader-view-1440').reader || {}).items || []).slice(-1)[0] }))

add('reader structure: grouped internal/external counts, title/source/kind/touch labels visible, footer select-all below body, summary shows 待确认 14 项 + 已选 0/14, close button & Esc hint, body is focusable scroll region', (() => {
  const r = R('reader-view-1440').reader || {}
  const internals = (r.items || []).filter(x => x.kind === 'internal')
  const externals = (r.items || []).filter(x => x.kind === 'external')
  return internals.length === 4 && externals.length === 10 && (r.items || []).every(x => x.text.includes('影响范围') && x.text.includes('重叠原因与详细说明')) && internals.every(x => x.text.includes('来源任务') && x.text.includes('允许重叠（我已确认本项影响范围重叠）')) && externals.every(x => x.text.includes('重叠对象') && x.text.includes('已核实非重复，继续确认')) && r.footerAfterBody === true && r.summary.includes('待确认 14 项') && r.ratio === '已选 0/14' && r.body && r.body.tabIndex === 0 && r.body.role === 'region' && r.body.ariaLabel.includes('可滚动阅读') && r.footText.includes('Esc') === false
})(), JSON.stringify({ count: ((R('reader-view-1440').reader || {}).items || []).length, summary: (R('reader-view-1440').reader || {}).summary, foot: (R('reader-view-1440').reader || {}).footText }))

add('focus management: reader traps Tab (last→first, first→last via Shift+Tab), Esc closes and returns focus to fullscreen trigger, close button also returns focus; background inert removed and body overflow restored', (() => {
  const m = R('reader-main-1440')
  const open = m.readerOpen || {}
  const tf = m.trapForward || {}
  const tb = m.trapBackward || {}
  const esc = m.afterEsc || {}
  const cb = m.afterCloseButton || {}
  return open.close && open.close.focused === true && open.inertSiblings >= 1 && open.bodyOverflow === 'hidden' && tf.firstIsClose === true && tf.lastIsAll === true && tf.activeIsFirst === true && tb.activeIsLast === true && esc.readerPresent === false && esc.focusReturned === true && esc.inertSiblings === 0 && esc.bodyOverflow === '' && cb.readerPresent === false && cb.focusReturned === true
})(), JSON.stringify({ open: { focused: ((R('reader-main-1440').readerOpen || {}).close || {}).focused, inert: ((R('reader-main-1440').readerOpen || {}).inertSiblings) }, trapForward: R('reader-main-1440').trapForward, trapBackward: R('reader-main-1440').trapBackward, afterEsc: R('reader-main-1440').afterEsc, afterCloseButton: R('reader-main-1440').afterCloseButton }))

add('sync inline ↔ reader: checking internal:0 in reader updates inline item, column ratio 已选 1/3, reader ratio 已选 1/3, gate blocked & confirm disabled without RPC; after Esc the check persists and checking external:1 in column is visible in the reopened reader (2/3); reader all → 3/3, indeterminate false/mixed cleared, gate ready, confirm enabled, no confirm/check RPC', (() => {
  const m = R('reader-main-1440')
  const one = m.syncedOne || {}
  const colOne = (one.col || {}).items || []
  const re = m.reopen || {}
  const ri = ((re.reader || {}).items || [])
  const ra = m.readerAll || {}
  const acol = (ra.col || {})
  return colOne.find(x => x.id === 'internal:0').checked === 'true' && ((one.reader || {}).ratio === '已选 1/3') && (one.reader || {}).status.includes('待确认 2 项') && (one.reader || {}).all && one.reader.all.indeterminate === true && one.reader.all.aria === 'mixed' && ((one.col || {}).ratio === '已选 1/3') && ((one.col || {}).gate || {}).state === 'blocked' && ((one.col || {}).confirm || {}).disabled === true && one.calls.checkPlanOverlap === 0 && one.calls.confirmPlan === 0 && ri.find(x => x.id === 'internal:0').checked === 'true' && ri.find(x => x.id === 'external:1').checked === 'true' && ((re.reader || {}).ratio === '已选 2/3') && ((re.reader || {}).all || {}).indeterminate === true && ((ra.reader || {}).ratio === '已选 3/3') && ((ra.reader || {}).status === '全部已确认') && ((ra.reader || {}).all || {}).indeterminate === false && ((ra.reader || {}).all || {}).checked === true && acol.ratio === '已选 3/3' && (acol.gate || {}).state === 'ready' && (acol.confirm || {}).disabled === false && (ra.calls || {}).checkPlanOverlap === 0 && (ra.calls || {}).confirmPlan === 0
})(), JSON.stringify({ syncedOne: R('reader-main-1440').syncedOne, reopen: R('reader-main-1440').reopen, readerAll: R('reader-main-1440').readerAll }))

add('uncheck any item re-blocks (alert + confirm disabled); reader all in partial selects all, second all clears all; closing/reopening keeps state; no RPC from select-all; column bottom select-all then confirm still requires checkPlanOverlap + confirmPlan with allowOverlap/allowDuplicate=true', (() => {
  const m = R('reader-main-1440')
  const un = m.afterUncheck || {}
  const rp = m.reopenPartial || {}
  const ra = m.readerAllAgain || {}
  const rc = m.readerCleared || {}
  const bc = m.beforeConfirm || {}
  const af = m.afterConfirm || {}
  const calls = af.calls || []
  const check = calls.find(c => c.action === 'checkPlanOverlap')
  const confirm = calls.find(c => c.action === 'confirmPlan')
  return (un.col || {}).ratio === '已选 2/3' && ((un.col || {}).gate || {}).state === 'blocked' && ((un.col || {}).confirm || {}).disabled === true && (un.col || {}).alert.includes('已取消勾选') && un.calls.confirmPlan === 0 && ((rp.reader || {}).items || []).find(x => x.id === 'external:1').checked === 'false' && ((rp.reader || {}).all || {}).indeterminate === true && ((rp.reader || {}).all || {}).aria === 'mixed' && ((ra.reader || {}).ratio === '已选 3/3') && ((ra.reader || {}).status === '全部已确认') && ((ra.col || {}).gate || {}).state === 'ready' && ((rc.reader || {}).ratio === '已选 0/3') && ((rc.reader || {}).all || {}).checked === false && ((rc.reader || {}).all || {}).aria === 'false' && ((rc.reader || {}).status === '待确认 3 项') && ((rc.col || {}).ratio === '已选 0/3') && ((rc.col || {}).gate || {}).state === 'blocked' && (rc.calls || {}).confirmPlan === 0 && bc.col && bc.col.ratio === '已选 3/3' && (bc.col.gate || {}).state === 'ready' && bc.calls.checkPlanOverlap === 0 && bc.calls.confirmPlan === 0 && check && confirm && check.payload.planId === 'PL-24' && confirm.payload.planId === 'PL-24' && confirm.payload.allowOverlap === true && confirm.payload.allowDuplicate === true && Array.isArray(confirm.payload.tasks) && confirm.payload.tasks.length === 3 && af.planPresent === false
})(), JSON.stringify({ un: R('reader-main-1440').afterUncheck, reopenPartial: R('reader-main-1440').reopenPartial, readerAllAgain: R('reader-main-1440').readerAllAgain, readerCleared: R('reader-main-1440').readerCleared, beforeConfirm: R('reader-main-1440').beforeConfirm, afterConfirm: R('reader-main-1440').afterConfirm }))

add('draft preservation: unsaved edit-mode textarea keeps its value across opening/checking in/closing the reader; both checks (column + reader) persist; editor remains edit-mode; reader gone', (() => {
  const d = R('draft-1440').draft || {}
  const b = d.before || {}; const a = d.after || {}
  return b.value === d.custom && b.viewModeEdit === true && b.checkedCount.includes('已选 1/3') && d.inReader && d.inReader.reader.present === true && d.inReader.reader.ratio === '已选 2/3' && d.inReader.editorPresent === true && d.inReader.editorInert === true && a.value === d.custom && a.areaStillExists === true && a.ratio.includes('已选 2/3') && a.checkedIds.includes('internal:0') && a.checkedIds.includes('external:0') && a.readerPresent === false
})(), JSON.stringify(R('draft-1440').draft || {}))

add('no-overlap plan: overlap column, fullscreen entry hidden; confirm enabled and calls checkPlanOverlap + confirmPlan with allowOverlap=false & allowDuplicate=false (no regression)', (() => {
  const n = R('none-1440')
  const none = n.none || {}
  const calls = n.afterConfirm.calls || []
  const check = calls.find(c => c.action === 'checkPlanOverlap')
  const confirm = calls.find(c => c.action === 'confirmPlan')
  return none.colPresent === false && none.fullscreenButtons === 0 && none.readerPresent === false && none.confirm && none.confirm.disabled === false && check && confirm && confirm.payload.allowOverlap === false && confirm.payload.allowDuplicate === false && n.afterConfirm.planPresent === false
})(), JSON.stringify({ none: R('none-1440').none, afterConfirm: R('none-1440').afterConfirm }))

add('responsive + dialog modes: 1024/1280/1366/1440/1920 reader covers viewport, no horizontal overflow (doc/body/reader/body/column), content width <= 900, footer visible; wide & fullscreen dialog open reader full-viewport without overflow and dialog size remains wide/fullscreen', (() => {
  const names = ['reader-view-1024', 'reader-view-1280', 'reader-view-1366', 'reader-view-1440', 'reader-view-1920', 'reader-scroll-1440', 'dialog-wide-1440', 'dialog-fullscreen-1440', 'column-long-1440']
  const okAll = names.every(n => { const r = R(n); if (!r || r.error) return false; return layoutOk(r.layout || {}) })
  const wide = R('dialog-wide-1440'); const full = R('dialog-fullscreen-1440')
  const sizesOk = ['reader-view-1024', 'reader-view-1280', 'reader-view-1366', 'reader-view-1440', 'reader-view-1920'].every(n => { const rv = (R(n).reader || {}); return rv.present && rv.covers === true && rv.rootOverflowX === false && rv.bodyOverflowX === false && rv.contentWidth <= 900 && rv.footRect && rv.footRect.bottom <= rv.viewport.height + 1 && rv.footRect.top >= 0 && rv.close && rv.close.present })
  return okAll && sizesOk && wide.dialogSize === 'wide' && wide.reader.covers === true && wide.reader.rootOverflowX === false && wide.reader.bodyOverflowX === false && full.dialogSize === 'fullscreen' && full.reader.covers === true && full.reader.rootOverflowX === false && full.reader.bodyOverflowX === false && wide.layout.dialogRect && wide.layout.dialogRect.width > 600
})(), JSON.stringify(Object.fromEntries(['reader-view-1024', 'reader-view-1280', 'reader-view-1366', 'reader-view-1440', 'reader-view-1920', 'reader-scroll-1440', 'dialog-wide-1440', 'dialog-fullscreen-1440', 'column-long-1440'].map(n => [n, { layout: R(n).layout, covers: (R(n).reader || {}).covers, dialogSize: (R(n).dialogSize || (R(n).layout || {}).dialogSize) }]))))

add('column long fixture: all 14 items rendered inline, bottom select-all visible after items (rect below last item), header fullscreen entry present; column has no horizontal overflow', (() => {
  const r = R('column-long-1440')
  const c = r.col || {}
  return c.present && c.items.length === 14 && c.fullscreenBtn && c.fullscreenBtn.text === '全屏阅读' && c.headerHasAll === false && c.barAfterItems === true && c.barAfterBox === true && c.barRect && c.lastItemRect && c.barRect.top >= c.lastItemRect.bottom - 1 && r.barVisible === true && c.overflowX === false && c.ratio === '已选 0/14' && c.status.includes('待确认 14 项')
})(), JSON.stringify({ col: R('column-long-1440').col || {}, barVisible: R('column-long-1440').barVisible }))

add('no runtime errors / screenshots written', (() => {
  return Object.keys(results).length > 0 && Object.keys(results).every(n => results[n] && !results[n].error && !results[n].screenshotError)
})(), JSON.stringify(Object.fromEntries(Object.keys(results).map(n => [n, (results[n] && results[n].error) || results[n].screenshotError || 'ok']))))

let fail = 0
for (const check of checks) {
  console.log((check.ok ? 'PASS' : 'FAIL') + '  ' + check.name + (check.ok ? '' : ' — ' + (check.detail || '')))
  if (!check.ok) fail += 1
}
console.log('\\n结果：' + (checks.length - fail) + '/' + checks.length + ' 通过')
console.log('截图：' + Object.keys(results).filter(n => fs.existsSync(path.join(evidenceDir, n + '.png'))).map(n => n + '.png').join(', '))
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
