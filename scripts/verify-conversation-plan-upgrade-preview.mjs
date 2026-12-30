#!/usr/bin/env node
/**
 * R-16 / T-13 — real Workbench preview for the steward chat + pending-plan confirmation upgrade.
 *
 * Usage:
 *   node scripts/verify-conversation-plan-upgrade-preview.mjs          # after: assertions + screenshots
 *   node scripts/verify-conversation-plan-upgrade-preview.mjs before   # baseline: measure old dialog/scroll only (no new-UI assertions)
 *
 * Real Workbench + real styles.js + React 18 + headless Edge; only RPC/state are stubbed
 * with an in-page mutable fixture. Components only — no DSH state or P-15 data touched.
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
const evidenceDir = process.env.T13_EVIDENCE_DIR || path.join(root, 'docs/evidence/t13', mode)
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'conversation-plan-preview.html')
const resultPath = path.join(evidenceDir, 'conversation-plan-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t13-preview-'))
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\\\/g, '/'))}

const params = new URLSearchParams(location.search)
const fixture = params.get('fixture') || 'chat'
window.__t13Fixture = fixture
window.__t13Async = params.get('async') === '1'
window.__t13AllowFull = false
window.__t13Calls = []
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
  { key: 'pt-1', title: '修复管家对话滚动定位（底部跟随/历史阅读/重开恢复）', description: '把滚动容器从计数驱动改为状态驱动：记录已见内容、是否贴底、可见锚点与比例；重开/切页/缩放/异步加载均按锚点或贴底恢复，不强制拉回正在读历史的用户。', acceptanceCriteria: ['底部附近时新消息自动跟随到底部', '收起重开不再回到最上方', '上翻查看历史时不被强制拉回，可一键回到底部'], boxId: 'BX-4', priority: 'P0', dependsOn: [], tags: ['对话', '滚动'], touches: ['client/main.jsx', 'client/styles.js'], deadline: dateOnly(4), milestone: '' },
  { key: 'pt-2', title: '管家对话框扩容（放大/还原/全屏/拖拽记忆）', description: '默认宽度在 1024/1366/1440/1920 下明显大于旧 Dock；提供放大/还原、全屏、左侧抓手拖拽与键盘调整，偏好写入 localStorage。', acceptanceCriteria: ['1440 默认宽度明显大于改造前 420px', '放大/还原、全屏、拖拽与键盘调整可用且记住偏好', '1024/1366/1440/1920 无溢出遮挡，输入与发送始终可见'], boxId: 'BX-4', priority: 'P1', dependsOn: ['pt-1'], tags: ['对话', '布局'], touches: ['client/main.jsx', 'client/styles.js'], deadline: dateOnly(5), milestone: '' },
  { key: 'pt-3', title: '重叠提示独立列 + 逐项勾选/全选/门禁 + 色块分区', description: '把重叠提示从方案主体移到独立侧栏，宽屏并排、窄屏堆叠；逐项勾选、一键全选、部分选中态、折叠摘要；全部勾选才可确认，取消任一项重新阻止。', acceptanceCriteria: ['重叠提示在独立列，带数量/状态，可折叠展开', '逐项勾选与一键全选/取消全选可用，含部分选中态', '全部逐项勾选后才可确认，取消任一项重新阻止并给可读提示', '各部分色块与标题清晰，不单靠颜色，对比度达标'], boxId: 'BX-4', priority: 'P1', dependsOn: ['pt-1'], tags: ['方案', '重叠'], touches: ['client/main.jsx', 'client/styles.js', 'host/engine.js'], deadline: dateOnly(6), milestone: '' },
]
const overlapCheck = fixture === 'plannone'
  ? { checkedAt: iso(0), internal: [], external: [], needsAllowOverlap: false, needsAllowDuplicate: false }
  : {
      checkedAt: iso(0),
      internal: [{ touch: 'client/styles.js', message: '#pt-1「修复管家对话滚动定位（底部跟随/历史阅读/重开恢复）」与 #pt-2「管家对话框扩容（放大/还原/全屏/拖拽记忆）」均影响 client/styles.js，存在任务影响范围重叠' }],
      external: [
        { touch: 'client/main.jsx', kind: 'history', message: '可能重复，先看账本：#pt-1「修复管家对话滚动定位（底部跟随/历史阅读/重开恢复）」影响 client/main.jsx，与历史已合入任务 T-8「聊天滚动位置恢复与长历史优化」的改动文件 client/main.jsx 重叠' },
        { touch: 'host/engine.js', kind: 'ledger', message: '可能重复，先看账本：#pt-3「重叠提示独立列 + 逐项勾选/全选/门禁 + 色块分区」影响 host/engine.js，与协作框 BX-1「DSH多工程AI协作工作台」账本文件 host/engine.js 重叠' },
      ],
      needsAllowOverlap: true, needsAllowDuplicate: true,
    }
const plan = { id: 'PL-13', requirementId: 'R-16', status: 'pending', summary: '把 R-16 拆成滚动定位、对话框扩容、重叠独立列与色块分区三条工作包：先修对话滚动与尺寸，再把重叠提示独立成列并加逐项门禁与色块分区。', updatedAt: iso(0), tasks: planTasks, alignment: null, overlapCheck }
const makeChat = (count) => {
  const out = []
  for (let i = 0; i < count; i += 1) {
    const isUser = i % 2 === 1
    let text = '第 ' + (i + 1) + ' 条历史消息：' + (isUser ? '请继续按计划推进，并同步当前进度。' : '已同步进度：' + (i + 1) + ' / ' + count + '，待确认项保持在方案中，不会自动确认。')
    if (i === 0) text += ' 超长无空格 token：' + 'x'.repeat(400)
    if (i === Math.floor(count / 3)) text += ' 长段落：' + '这是一段用于验证长消息换行与滚动定位的中文内容。'.repeat(14)
    if (i === count - 1) text = '最新一条消息（第 ' + count + ' 条）：滚动应位于底部，最新消息完整可见。'
    out.push({ id: 'c' + (i + 1), role: isUser ? 'user' : 'assistant', text, at: now - (count - i) * 60000 })
  }
  return out
}
const fullChat = makeChat(140)
const shortChat = fullChat.slice(0, 3)
const planChat = [
  { id: 'c1', role: 'user', text: '帮我把 R-16 的对话滚动、对话框扩容、重叠列和色块分区拆成工作包。', at: now - 360000 },
  { id: 'c2', role: 'assistant', text: '收到。草稿放在待确认方案里：主体列在上，重叠校验独立成列；所有重叠提示都逐项核对后「确认并开始」才会启用。', at: now - 240000 },
  { id: 'c3', role: 'user', text: '好，我先看总览和重叠列。', at: now - 120000 },
]
const chat = fixture === 'chat' ? (window.__t13Async ? shortChat : fullChat) : planChat
window.__t13FullChat = fullChat
const baseTask = { description: '', acceptanceCriteria: ['可验证'], priority: 'P1', dependencies: [], tags: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0, offPeakPausedAt: null, offPeakResumeAt: null, offPeakResumeCount: 0, requirementId: 'R-16', milestoneId: null, milestoneName: '', deadline: dateOnly(2), reworkRound: 0, retryCount: 0 }
const tasks = [
  { ...baseTask, id: 'T-1', title: '对话滚动定位修复（看板对照任务）', boxId: 'BX-2', boxName: boxes[1].name, status: 'running', priority: 'P0' },
  { ...baseTask, id: 'T-2', title: '已完成的看板对照任务', boxId: 'BX-3', boxName: boxes[2].name, status: 'done' },
]
const project = {
  id: 'P-15', name: 'R-16 对话与方案确认升级验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-15', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台/dsh-collab-workbench',
  config: { vcs: { enabled: false, integrationBranch: 'steward/integration' }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, board: { hiddenColumns: [], sortBy: 'priority' }, retry: { max: 3 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, offPeak: { custom: '' } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones: [],
  requirements: [{ id: 'R-16', title: '管家对话与待确认方案界面升级（滚动/扩容/重叠独立列/色块）', status: 'in_progress' }],
  plans: fixture === 'chat' ? [] : [plan], questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat, autonomyAudit: [], createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
window.__t13Snap = {
  now: iso(0), offPeakWindow: null,
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: tasks.length, running: 1, paused: 0, review: 0, blocked: 0, done: 1, draft: planTasks.length }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · ' + project.name }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: false, items: [] }, boxDirectory, pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
}
function freshSnap() {
  const s = window.__t13Snap
  const p = s.project
  window.__t13Snap = { ...s, project: { ...p, chat: [...p.chat], plans: p.plans.map(x => ({ ...x })), tasks: [...p.tasks] } }
  return window.__t13Snap
}
window.__t13Fresh = freshSnap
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
const scenario = params.get('scenario') || 'scroll'
const stop = params.get('stop') || ''
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = sel => document.querySelector(sel)
const qa = sel => [...document.querySelectorAll(sel)]
async function waitFor(fn, timeout) { const limit = timeout || 9000; const start = Date.now(); while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(80) } return false }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
function rectOf(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) } }
function topToggle() { return [...document.querySelectorAll('button')].find(b => { const t = clean(b); return t === '收起管家' || t === '展开管家' }) }
function scrollInfo() {
  const el = q('.cw-dialog-scroll')
  if (!el) return { present: false }
  const msgs = qa('.cw-msg')
  const last = msgs[msgs.length - 1]
  const er = el.getBoundingClientRect()
  const lr = last ? last.getBoundingClientRect() : null
  const jump = q('.cw-chat-jump')
  const content = q('.cw-dialog-content')
  return {
    present: true,
    count: msgs.length,
    scrollTop: Math.round(el.scrollTop),
    max: Math.round(el.scrollHeight - el.clientHeight),
    atBottom: el.scrollHeight - el.scrollTop - el.clientHeight <= 48,
    lastVisible: Boolean(last && lr.bottom <= er.bottom + 1.5 && lr.bottom > er.top && lr.top < er.bottom),
    lastText: last ? clean(last).slice(0, 80) : '',
    firstVisibleText: msgs.length ? clean(msgs.find(m => { const r = m.getBoundingClientRect(); return r.bottom > er.top + 2 && r.top < er.bottom - 2 }) || msgs[0]).slice(0, 60) : '',
    contentOverflowX: content ? content.scrollWidth > content.clientWidth + 1 : null,
    scrollOverflowX: el.scrollWidth > el.clientWidth + 1,
    scrollHeight: Math.round(el.scrollHeight),
    clientHeight: Math.round(el.clientHeight),
    rect: { top: Math.round(er.top), bottom: Math.round(er.bottom), height: Math.round(er.height), width: Math.round(er.width) },
    jump: jump ? { visible: true, text: clean(jump), hasNew: jump.classList.contains('has-new'), label: jump.getAttribute('aria-label') || '', ariaPressed: null, rect: rectOf(jump) } : { visible: false },
  }
}
function anchorState() {
  const el = q('.cw-dialog-scroll')
  if (!el) return { present: false }
  const er = el.getBoundingClientRect()
  const nodes = [...el.querySelectorAll('[data-chat-anchor]')]
  let chosen = null
  for (const n of nodes) { const r = n.getBoundingClientRect(); if (r.height > 0 && r.bottom > er.top + 2) { chosen = n; break } }
  return { key: chosen ? chosen.getAttribute('data-chat-anchor') : '', offset: chosen ? Math.round((chosen.getBoundingClientRect().top - er.top) * 10) / 10 : null, scrollTop: Math.round(el.scrollTop), atBottom: el.scrollHeight - el.scrollTop - el.clientHeight <= 48, elHeight: Math.round(el.clientHeight) }
}
function dialogInfo() {
  const d = q('.cw-dialog')
  if (!d) return { present: false }
  const r = d.getBoundingClientRect()
  const board = q('.cw-board')
  const main = q('.cw-plan-main')
  const col = q('.cw-plan-overlap-col')
  const scroll = q('.cw-dialog-scroll')
  const input = q('.cw-dialog-input')
  const doc = document.documentElement
  const mr = main ? main.getBoundingClientRect() : null
  const cr = col ? col.getBoundingClientRect() : null
  return {
    present: true,
    size: d.getAttribute('data-dialog-size'),
    rect: rectOf(d),
    innerWidth, innerHeight,
    heightRatio: Math.round(r.height / innerHeight * 1000) / 1000,
    closed: d.classList.contains('closed'),
    docScroll: doc.scrollWidth, docClient: doc.clientWidth,
    board: board ? { rect: rectOf(board), scrollWidth: board.scrollWidth, clientWidth: board.clientWidth } : null,
    scrollRect: rectOf(scroll),
    composerVisible: input ? (input.getBoundingClientRect().height > 0 && input.getBoundingClientRect().bottom <= innerHeight + 1 && input.getBoundingClientRect().top >= 0) : false,
    composerRect: rectOf(input),
    headButtons: qa('.cw-dialog-head button').map(clean),
    headRect: rectOf(q('.cw-dialog-head')),
    widePressed: q('.cw-dialog-wide-toggle') ? q('.cw-dialog-wide-toggle').getAttribute('aria-pressed') : null,
    fullPressed: q('.cw-dialog-full-toggle') ? q('.cw-dialog-full-toggle').getAttribute('aria-pressed') : null,
    grip: (() => { const g = q('.cw-dialog-grip'); if (!g) return false; const r = g.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(g).display !== 'none' })(),
    pref: (() => { try { return JSON.parse(localStorage.getItem('collab-workbench:dialog-pref-v1') || 'null') } catch (e) { return null } })(),
    layout: main && col ? { sideBySide: cr.left >= mr.right - 1, stacked: cr.top >= mr.bottom - 1, mainWidth: Math.round(mr.width), colWidth: Math.round(cr.width), mainRect: rectOf(main), colRect: rectOf(col), colPosition: getComputedStyle(col).position, gridColumns: getComputedStyle(q('.cw-plan-shell')).gridTemplateColumns } : null,
    planPresent: Boolean(q('.cw-plan')),
    planOverflowX: q('.cw-plan') ? q('.cw-plan').scrollWidth > q('.cw-plan').clientWidth + 1 : null,
    scrollAtTop: scroll ? Math.round(scroll.scrollTop) === 0 : null,
  }
}
function parseColor(str) { const m = String(str || '').match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map(x => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
function composite(fg, bg) { return { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 } }
function effectiveBg(el) {
  const stack = []
  let node = el
  while (node && node !== document.documentElement) { const c = parseColor(getComputedStyle(node).backgroundColor); if (c && c.a > 0) stack.push(c); node = node.parentElement }
  let out = { r: 11, g: 12, b: 16, a: 1 }
  for (let i = stack.length - 1; i >= 0; i -= 1) out = composite(stack[i], out)
  return out
}
function lum(c) { const f = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
function contrastOf(el) {
  if (!el) return null
  const fg = parseColor(getComputedStyle(el).color)
  if (!fg) return null
  const fgc = composite(fg, effectiveBg(el))
  const bg = effectiveBg(el)
  const l1 = lum(fgc), l2 = lum(bg)
  return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100
}
function planInfo() {
  const plan = q('.cw-plan')
  if (!plan) return { present: false }
  const main = q('.cw-plan-main')
  const col = q('.cw-plan-overlap-col')
  const actions = q('.cw-plan-actions')
  const confirmBtn = q('.cw-plan-confirm')
  const doc = document.documentElement
  const mr = main ? main.getBoundingClientRect() : null
  const cr = col ? col.getBoundingClientRect() : null
  const allInput = col ? col.querySelector('.cw-overlap-all input') : null
  const style = (el, prop) => (el ? getComputedStyle(el)[prop] : null)
  const groups = qa('.cw-plan-task-overview .cw-plan-group').map(g => ({ label: clean(g.querySelector('.cw-plan-group-label')), bg: getComputedStyle(g).backgroundColor, borderLeft: getComputedStyle(g).borderLeftColor, borderLeftWidth: getComputedStyle(g).borderLeftWidth, width: Math.round(g.getBoundingClientRect().width), overflow: g.scrollWidth > g.clientWidth + 1 }))
  const contrast = {}
  const sample = (name, sel) => { const el = q(sel); contrast[name] = el ? contrastOf(el) : null }
  sample('reqTitle', '.cw-plan-req-title')
  sample('byline', '.cw-plan-byline')
  sample('summaryLabel', '.cw-plan-summary-label')
  sample('taskTitle', '.cw-plan-task-title')
  sample('groupLabel', '.cw-plan-group-label')
  sample('sectionKicker', '.cw-plan-section-kicker')
  sample('touchTag', '.cw-plan-touch, .cw-plan-l2-tag.cw-touch')
  sample('overlapTitle', '.cw-plan-overlap-title')
  sample('overlapItemMsg', '.cw-overlap-item-msg')
  sample('overlapCheckLabel', '.cw-overlap-check')
  sample('overlapStatus', '.cw-overlap-status')
  sample('overlapRatio', '.cw-overlap-ratio')
  sample('overlapFoot', '.cw-overlap-foot')
  sample('gateText', '.cw-plan-gate-text')
  sample('actionsLabel', '.cw-plan-actions-label')
  sample('actionBtn', '.cw-plan-actions .cw-btn-accent')
  return {
    present: true,
    rect: rectOf(plan),
    hasShell: Boolean(q('.cw-plan-shell')),
    layout: main && col ? { sideBySide: cr.left >= mr.right - 1, stacked: cr.top >= mr.bottom - 1, mainWidth: Math.round(mr.width), colWidth: Math.round(cr.width), colPosition: getComputedStyle(col).position, gridColumns: getComputedStyle(q('.cw-plan-shell')).gridTemplateColumns } : null,
    col: col ? {
      present: true,
      rect: rectOf(col),
      header: clean(col.querySelector('.cw-plan-overlap-head')),
      count: clean(col.querySelector('.cw-plan-overlap-count')),
      summary: clean(col.querySelector('.cw-plan-overlap-summary')),
      status: clean(col.querySelector('.cw-overlap-status')),
      statusClass: col.querySelector('.cw-overlap-status') ? col.querySelector('.cw-overlap-status').className : '',
      ratio: clean(col.querySelector('.cw-overlap-ratio')),
      toggle: col.querySelector('.cw-plan-overlap-toggle') ? { text: clean(col.querySelector('.cw-plan-overlap-toggle')), expanded: col.querySelector('.cw-plan-overlap-toggle').getAttribute('aria-expanded'), controls: col.querySelector('.cw-plan-overlap-toggle').getAttribute('aria-controls'), tag: col.querySelector('.cw-plan-overlap-toggle').tagName } : null,
      body: col.querySelector('.cw-overlap-body') ? { id: col.querySelector('.cw-overlap-body').id, hidden: col.querySelector('.cw-overlap-body').hidden, hasAlert: Boolean(col.querySelector('.cw-overlap-alert')) } : null,
      items: [...col.querySelectorAll('.cw-overlap-item')].map(el => ({ id: el.getAttribute('data-overlap-item'), kind: el.getAttribute('data-overlap-kind'), checked: el.getAttribute('data-overlap-checked'), msg: clean(el.querySelector('.cw-overlap-item-msg')), label: clean(el.querySelector('.cw-overlap-check')), inputChecked: el.querySelector('input[type=checkbox]') ? el.querySelector('input[type=checkbox]').checked : null })),
      titles: [...col.querySelectorAll('.cw-overlap-title')].map(clean),
      groups: [...col.querySelectorAll('.cw-overlap-group')].map(g => ({ kind: g.getAttribute('data-overlap-kind'), text: clean(g) })),
      all: allInput ? { checked: allInput.checked, indeterminate: allInput.indeterminate, aria: allInput.getAttribute('aria-checked'), label: clean(col.querySelector('.cw-overlap-all')) } : null,
      alert: clean(col.querySelector('.cw-overlap-alert')),
      foot: clean(col.querySelector('.cw-overlap-foot')),
      overflowX: col.scrollWidth > col.clientWidth + 1,
      bg: style(col, 'backgroundColor'), borderLeft: style(col, 'borderLeftColor'), borderLeftWidth: style(col, 'borderLeftWidth'),
    } : { present: false },
    gate: q('[data-overlap-gate]') ? { state: q('[data-overlap-gate]').getAttribute('data-overlap-gate'), text: clean(q('[data-overlap-gate]')), role: q('[data-overlap-gate]').getAttribute('role'), bg: style(q('[data-overlap-gate]'), 'backgroundColor') } : null,
    confirm: confirmBtn ? { present: true, disabled: confirmBtn.disabled, text: clean(confirmBtn), title: confirmBtn.getAttribute('title') || '' } : { present: false },
    labels: { actions: clean(q('.cw-plan-actions-label')), kickers: qa('.cw-plan-section-kicker').map(clean), groups: qa('.cw-plan-group-label').map(clean), taskbar: clean(q('.cw-plan-taskbar')) },
    sections: {
      header: { bg: style(q('.cw-plan-header'), 'backgroundColor'), borderLeft: style(q('.cw-plan-header'), 'borderLeftColor'), borderLeftWidth: style(q('.cw-plan-header'), 'borderLeftWidth') },
      tasks: { bg: style(q('.cw-plan-tasks'), 'backgroundColor'), borderLeft: style(q('.cw-plan-tasks'), 'borderLeftColor'), borderLeftWidth: style(q('.cw-plan-tasks'), 'borderLeftWidth') },
      actions: { bg: style(q('.cw-plan-actions'), 'backgroundColor'), borderLeft: style(q('.cw-plan-actions'), 'borderLeftColor'), borderLeftWidth: style(q('.cw-plan-actions'), 'borderLeftWidth'), position: style(q('.cw-plan-actions'), 'position') },
      groups,
      distinctBgs: [...new Set([style(q('.cw-plan-header'), 'backgroundColor'), style(q('.cw-plan-tasks'), 'backgroundColor'), style(q('.cw-plan-actions'), 'backgroundColor'), col ? style(col, 'backgroundColor') : null].filter(Boolean))],
      distinctGroupBorders: [...new Set(groups.map(g => g.borderLeft))],
    },
    contrast,
    tasks: qa('.cw-plan-task-overview').length,
    overflow: { plan: plan.scrollWidth > plan.clientWidth + 1, doc: doc.scrollWidth > doc.clientWidth + 1, col: col ? col.scrollWidth > col.clientWidth + 1 : null, actions: actions ? actions.scrollWidth > actions.clientWidth + 1 : null, gate: q('.cw-plan-gate') ? q('.cw-plan-gate').scrollWidth > q('.cw-plan-gate').clientWidth + 1 : null },
    buttons: actions ? [...actions.querySelectorAll('button')].map(clean) : [],
  }
}
function callsOf(action) { return (window.__t13Calls || []).filter(c => c.action === action).map(c => c.payload || {}) }
function toasts() { return qa('.cw-toast').map(clean) }
async function run() {
  const result = { scenario, stop, mode: ${JSON.stringify(mode)}, fixture: window.__t13Fixture, width: innerWidth, height: innerHeight }
  await waitFor(() => !!q('.cw-top') && !!q('.cw-dialog'))
  if (scenario === 'scroll' || scenario === 'async') {
    const initialNeed = scenario === 'async' ? 3 : (window.__t13Async ? 3 : 140)
    await waitFor(() => qa('.cw-msg').length >= initialNeed, 12000)
    await waitFor(() => !!q('.cw-dialog-scroll'))
    await sleep(320)
    result.hasNewUi = Boolean(q('.cw-dialog-wide-toggle'))
    result.initial = scrollInfo()
    result.initialAnchor = anchorState()
    if (stop === 'initial') { finish(result); return }
    const bottomTop1 = topToggle()
    if (bottomTop1) {
      bottomTop1.click()
      await waitFor(() => !q('.cw-dialog-scroll'))
      await sleep(140)
      result.collapsedAtBottom = { scrollGone: !q('.cw-dialog-scroll'), closedClass: q('.cw-dialog') ? q('.cw-dialog').classList.contains('closed') : null }
      const bottomTop2 = topToggle()
      if (bottomTop2) bottomTop2.click()
      await waitFor(() => !!q('.cw-dialog-scroll'))
      await sleep(400)
      result.reopenBottom = { ...scrollInfo(), anchor: anchorState() }
    }
    if (scenario === 'async') {
      result.asyncBefore = scrollInfo()
      window.__t13AllowFull = true
      const refreshBtn = q('button[aria-label="刷新"]')
      if (refreshBtn) refreshBtn.click()
      await waitFor(() => qa('.cw-msg').length >= 140, 12000)
      await sleep(420)
      result.loaded = scrollInfo()
      result.loadedAnchor = anchorState()
      result.scrollHeightAfter = q('.cw-dialog-scroll') ? Math.round(q('.cw-dialog-scroll').scrollHeight) : null
      finish(result); return
    }
    const sc0 = q('.cw-dialog-scroll')
    const max0 = sc0.scrollHeight - sc0.clientHeight
    sc0.scrollTop = Math.round(max0 * 0.42)
    sc0.dispatchEvent(new Event('scroll', { bubbles: true }))
    await sleep(380)
    result.middle = { ...scrollInfo(), anchor: anchorState() }
    const topBtn1 = topToggle()
    result.hasTopToggle = Boolean(topBtn1)
    if (topBtn1) {
      topBtn1.click()
      await waitFor(() => !q('.cw-dialog-scroll'))
      await sleep(140)
      result.collapsed = { scrollGone: !q('.cw-dialog-scroll'), closedClass: q('.cw-dialog') ? q('.cw-dialog').classList.contains('closed') : null }
      const topBtn2 = topToggle()
      if (topBtn2) topBtn2.click()
      await waitFor(() => !!q('.cw-dialog-scroll'))
      await sleep(380)
      result.reopenMiddle = { ...scrollInfo(), anchor: anchorState() }
    }
    const closeBtn = q('button[aria-label="收起管家对话框"]')
    if (closeBtn) {
      closeBtn.click()
      await waitFor(() => !q('.cw-dialog-scroll'))
      await sleep(120)
      const topBtn3 = topToggle()
      if (topBtn3) topBtn3.click()
      await waitFor(() => !!q('.cw-dialog-scroll'))
      await sleep(380)
      result.reopenMiddle2 = { ...scrollInfo(), anchor: anchorState() }
    }
    const boxTab = [...document.querySelectorAll('.cw-tab')].find(b => clean(b).includes('协作框'))
    if (boxTab && q('.cw-dialog-wide-toggle')) {
      boxTab.click(); await sleep(260)
      result.tabAway = { scrollPresent: Boolean(q('.cw-dialog-scroll')), activeTab: clean(q('.cw-tab.active')) }
      const boardTab = [...document.querySelectorAll('.cw-tab')].find(b => clean(b).includes('任务板'))
      if (boardTab) boardTab.click()
      await sleep(420)
      result.tabBack = { ...scrollInfo(), anchor: anchorState() }
    }
    if (q('.cw-dialog-wide-toggle')) {
      const wideBtn = q('.cw-dialog-wide-toggle'); wideBtn.click(); await sleep(440)
      result.wide = { size: q('.cw-dialog').getAttribute('data-dialog-size'), width: Math.round(q('.cw-dialog').getBoundingClientRect().width), anchor: anchorState(), scroll: scrollInfo() }
      const backBtn = q('.cw-dialog-wide-toggle'); if (backBtn) backBtn.click(); await sleep(440)
      result.wideBack = { size: q('.cw-dialog').getAttribute('data-dialog-size'), width: Math.round(q('.cw-dialog').getBoundingClientRect().width), anchor: anchorState() }
      const fullBtn = q('.cw-dialog-full-toggle'); if (fullBtn) fullBtn.click(); await sleep(520)
      const fullGrip = q('.cw-dialog-grip'); const fullGripRect = fullGrip ? fullGrip.getBoundingClientRect() : null
      result.fullscreen = { size: q('.cw-dialog').getAttribute('data-dialog-size'), rect: rectOf(q('.cw-dialog')), anchor: anchorState(), scroll: scrollInfo(), grip: Boolean(fullGrip && fullGripRect && fullGripRect.width > 0 && fullGripRect.height > 0 && getComputedStyle(fullGrip).display !== 'none'), wideToggle: Boolean(q('.cw-dialog-wide-toggle')), composerVisible: (() => { const i = q('.cw-dialog-input'); return i ? i.getBoundingClientRect().bottom <= innerHeight + 1 : false })() }
      const exitBtn = q('.cw-dialog-full-toggle'); if (exitBtn) exitBtn.click(); await sleep(440)
      result.fullscreenBack = { size: q('.cw-dialog').getAttribute('data-dialog-size'), width: Math.round(q('.cw-dialog').getBoundingClientRect().width), anchor: anchorState() }
    }
    const beforeUp = { ...scrollInfo(), anchor: anchorState() }
    const p1 = window.__t13Snap.project
    p1.chat.push({ id: 'c-new-1', role: 'assistant', text: '收起后/上翻时到达的新消息：底部应出现「有新消息」提示，但不能把正在阅读历史的用户强制拉到底部。', at: new Date().toISOString() })
    const refreshBtn1 = q('button[aria-label="刷新"]')
    if (refreshBtn1) refreshBtn1.click()
    await waitFor(() => qa('.cw-msg').length >= 141, 9000)
    await sleep(420)
    result.newWhileUp = { ...scrollInfo(), anchor: anchorState(), before: beforeUp }
    if (stop === 'new') { finish(result); return }
    const jumpBtn = q('.cw-chat-jump')
    result.jumpButtonFound = Boolean(jumpBtn)
    if (jumpBtn) { jumpBtn.click(); await sleep(420) }
    result.afterJump = scrollInfo()
    const p2 = window.__t13Snap.project
    p2.chat.push({ id: 'c-new-2', role: 'assistant', text: '已在底部时到达的新消息：应自动跟随到底部并保持最新消息可见。', at: new Date().toISOString() })
    const refreshBtn2 = q('button[aria-label="刷新"]')
    if (refreshBtn2) refreshBtn2.click()
    await waitFor(() => qa('.cw-msg').length >= 142, 9000)
    await sleep(480)
    result.newAtBottom = scrollInfo()
    if (stop === 'atbottom') { finish(result); return }
    const sc2 = q('.cw-dialog-scroll')
    if (sc2) { sc2.scrollTop = 0; sc2.dispatchEvent(new Event('scroll', { bubbles: true })); await sleep(320) }
    result.top = { ...scrollInfo(), firstChunkVisible: qa('.cw-msg')[0] ? (qa('.cw-msg')[0].getBoundingClientRect().top < q('.cw-dialog-scroll').getBoundingClientRect().bottom) : false }
    result.finalCount = qa('.cw-msg').length
    result.calls = window.__t13Calls || []
  } else if (scenario === 'dialog') {
    await waitFor(() => !!q('.cw-dialog'))
    await sleep(360)
    result.hasNewUi = Boolean(q('.cw-dialog-wide-toggle'))
    result.normal = dialogInfo()
    if (!q('.cw-dialog-wide-toggle')) { finish(result); return }
    if (stop === 'normal') { finish(result); return }
    const wideBtn = q('.cw-dialog-wide-toggle')
    wideBtn.click(); await sleep(460)
    result.wide = dialogInfo()
    if (stop === 'wide') { finish(result); return }
    const fullBtn = q('.cw-dialog-full-toggle')
    if (fullBtn) { fullBtn.click(); await sleep(520) }
    result.fullscreen = dialogInfo()
    if (stop === 'fullscreen') { finish(result); return }
    const exitBtn = q('.cw-dialog-full-toggle')
    if (exitBtn) { exitBtn.click(); await sleep(460) }
    result.afterFullscreen = dialogInfo()
    const backWide = q('.cw-dialog-wide-toggle')
    if (backWide && backWide.getAttribute('aria-pressed') === 'true') { backWide.click(); await sleep(440) }
    result.backNormal = dialogInfo()
    const grip = q('.cw-dialog-grip')
    const w0 = Math.round(q('.cw-dialog').getBoundingClientRect().width)
    if (grip) {
      grip.focus()
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
      await sleep(320)
    }
    const w1 = q('.cw-dialog') ? Math.round(q('.cw-dialog').getBoundingClientRect().width) : null
    result.keyboard = { before: w0, after: w1, diff: w1 == null ? null : w1 - w0, focused: document.activeElement === grip, pref: (() => { try { return JSON.parse(localStorage.getItem('collab-workbench:dialog-pref-v1') || 'null') } catch (e) { return null } })(), dialogSize: q('.cw-dialog') ? q('.cw-dialog').getAttribute('data-dialog-size') : null }
    const beforeDrag = q('.cw-dialog').getBoundingClientRect().width
    if (grip) {
      grip.dispatchEvent(new PointerEvent('pointerdown', { clientX: 700, clientY: 400, bubbles: true, cancelable: true, pointerId: 1 }))
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 620, clientY: 400, bubbles: true, pointerId: 1 }))
      await sleep(80)
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 640, clientY: 400, bubbles: true, pointerId: 1 }))
      await sleep(80)
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: 640, clientY: 400, bubbles: true, pointerId: 1 }))
      await sleep(320)
    }
    const afterDrag = q('.cw-dialog') ? q('.cw-dialog').getBoundingClientRect().width : null
    result.drag = { before: Math.round(beforeDrag), after: afterDrag == null ? null : Math.round(afterDrag), delta: afterDrag == null ? null : Math.round(afterDrag - beforeDrag), pref: (() => { try { return JSON.parse(localStorage.getItem('collab-workbench:dialog-pref-v1') || 'null') } catch (e) { return null } })(), info: dialogInfo() }
    if (stop === 'dragged') { finish(result); return }
    const grip2 = q('.cw-dialog-grip')
    if (grip2) { grip2.focus(); grip2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })); await sleep(320) }
    result.homeReset = { width: q('.cw-dialog') ? Math.round(q('.cw-dialog').getBoundingClientRect().width) : null, pref: (() => { try { return JSON.parse(localStorage.getItem('collab-workbench:dialog-pref-v1') || 'null') } catch (e) { return null } })(), dialogSize: q('.cw-dialog') ? q('.cw-dialog').getAttribute('data-dialog-size') : null }
    result.final = dialogInfo()
  } else if (scenario === 'plan') {
    await waitFor(() => !!q('.cw-plan'), 12000)
    await sleep(360)
    result.hasNewUi = Boolean(q('.cw-plan-overlap-col'))
    result.initial = planInfo()
    if (stop === 'overview') {
      const osc = q('.cw-dialog-scroll')
      const oplan = q('.cw-plan')
      if (osc && oplan) {
        osc.scrollTop = Math.max(0, osc.scrollTop + oplan.getBoundingClientRect().top - osc.getBoundingClientRect().top - 8)
        osc.dispatchEvent(new Event('scroll', { bubbles: true }))
      }
      await sleep(320)
      result.overview = { plan: planInfo(), scrollTop: osc ? Math.round(osc.scrollTop) : null }
      finish(result); return
    }
    if (window.__t13Fixture === 'plannone' || !q('.cw-plan-overlap-col')) {
      const btn = q('.cw-plan-confirm')
      if (btn && !btn.disabled) btn.click()
      await sleep(700)
      result.noOverlapConfirm = { calls: window.__t13Calls || [], toasts: toasts(), planPresent: Boolean(q('.cw-plan')), confirmAfter: q('.cw-plan-confirm') ? q('.cw-plan-confirm').disabled : null }
      finish(result); return
    }
    if (stop === 'initial') { finish(result); return }
    const item1 = q('[data-overlap-item="internal:0"] input[type=checkbox]')
    if (item1) item1.click()
    await sleep(260)
    result.partial = { info: planInfo(), calls: (window.__t13Calls || []).slice() }
    if (stop === 'partial') { finish(result); return }
    const allBox = q('.cw-overlap-all input[type=checkbox]')
    if (allBox) allBox.click()
    await sleep(280)
    result.all = { info: planInfo(), calls: (window.__t13Calls || []).slice() }
    if (stop === 'all') { finish(result); return }
    const ext1 = q('[data-overlap-item="external:1"] input[type=checkbox]')
    if (ext1) ext1.click()
    await sleep(280)
    result.unchecked = { info: planInfo(), calls: (window.__t13Calls || []).slice() }
    if (stop === 'unchecked') { finish(result); return }
    const locateBtn = btnByText(q('.cw-plan-actions'), '定位重叠校验')
    result.locateButtonFound = Boolean(locateBtn)
    if (locateBtn) locateBtn.click()
    await sleep(340)
    result.afterLocate = { info: planInfo(), focusedItem: document.activeElement && document.activeElement.closest ? (document.activeElement.closest('[data-overlap-item]') ? document.activeElement.closest('[data-overlap-item]').getAttribute('data-overlap-item') : null) : null, activeTag: document.activeElement ? document.activeElement.tagName : '', activeLabel: document.activeElement ? (document.activeElement.closest('label') ? clean(document.activeElement.closest('label')) : '') : '' }
    const colToggle = q('.cw-plan-overlap-toggle')
    if (colToggle) colToggle.click()
    await sleep(260)
    result.collapsed = { info: planInfo(), toggle: colToggle ? { text: clean(colToggle), expanded: colToggle.getAttribute('aria-expanded') } : null }
    if (stop === 'collapsed') { finish(result); return }
    const locateBtn2 = btnByText(q('.cw-plan-actions'), '定位重叠校验')
    if (locateBtn2) locateBtn2.click()
    await sleep(360)
    result.afterExpandByLocate = { info: planInfo(), focusedItem: document.activeElement && document.activeElement.closest ? (document.activeElement.closest('[data-overlap-item]') ? document.activeElement.closest('[data-overlap-item]').getAttribute('data-overlap-item') : null) : null }
    const allBox2 = q('.cw-overlap-all input[type=checkbox]')
    if (allBox2) allBox2.click()
    await sleep(280)
    result.allAgain = planInfo()
    const allBox3 = q('.cw-overlap-all input[type=checkbox]')
    if (allBox3) allBox3.click()
    await sleep(280)
    result.cleared = { info: planInfo(), calls: (window.__t13Calls || []).slice() }
    const allBox4 = q('.cw-overlap-all input[type=checkbox]')
    if (allBox4) allBox4.click()
    await sleep(280)
    result.allFinal = planInfo()
    if (stop === 'allready') { finish(result); return }
    const confirmBtn = q('.cw-plan-confirm')
    result.confirmBeforeClick = confirmBtn ? { disabled: confirmBtn.disabled } : null
    if (confirmBtn) confirmBtn.click()
    await sleep(900)
    result.confirmed = { calls: window.__t13Calls || [], toasts: toasts(), planPresent: Boolean(q('.cw-plan')), planConfirmAfter: q('.cw-plan-confirm') ? q('.cw-plan-confirm').disabled : null }
    if (stop === 'confirmed') { finish(result); return }
  } else if (scenario === 'async') {
    finish(result); return
  }
  finish(result)
}
function finish(result) {
  result.calls = window.__t13Calls || []
  const pre = document.getElementById('t13-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T13_DONE'
}
run().catch(error => { const pre = document.getElementById('t13-result'); if (pre) pre.textContent = JSON.stringify({ scenario, stop, mode: ${JSON.stringify(mode)}, error: String(error && error.stack || error) }); document.title = 'T13_DONE' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-13/R-16 管家对话与待确认方案升级 · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t13-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t13-result'); if (pre && !pre.textContent) { pre.textContent = JSON.stringify({ scenario: 'runtime-error', error: String(event.message || event.error), source: String(event.filename || ''), line: event.lineno || 0 }); document.title = 'T13_DONE'; } });
try { var sp = new URLSearchParams(location.search); if (sp.get('seed') === '1') { localStorage.setItem('collab-workbench:dialog-pref-v1', JSON.stringify({ width: 680, wide: false, fullscreen: false })); } } catch (e) { /* ignore */ }</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    const snap = window.__t13Snap
    if (action === 'state') {
      if (window.__t13Async) {
        const p = snap.project
        if (!window.__t13AllowFull) { if (p.chat.length > 3) p.chat = p.chat.slice(0, 3) }
        else if (p.chat.length < 140) { p.chat = window.__t13FullChat.slice(0) }
      }
      return ok({ ok: true, value: window.__t13Fresh() })
    }
    if (action === 'pendingAlerts') return ok({ ok: true, value: { alerts: [], boxDirectory: snap.boxDirectory, pendingInputs: {} } })
    if (action === 'checkPlanOverlap' || action === 'confirmPlan' || action === 'updatePlan' || action === 'discardPlan' || action === 'answerQuestion') {
      window.__t13Calls.push({ action: action, payload: body })
      const plan = snap.project.plans && snap.project.plans[0]
      if (action === 'checkPlanOverlap') return ok({ ok: true, value: Object.assign({ internal: [], external: [] }, (plan && plan.overlapCheck) || {}, { alignment: (plan && plan.alignment) || null }) })
      if (action === 'confirmPlan') {
        if (!plan || plan.status !== 'pending') return ok({ ok: false, error: '方案不存在或已不是待确认状态' }, 400)
        plan.status = 'confirmed'
        return ok({ ok: true, value: { planId: plan.id, status: 'confirmed' } })
      }
      return ok({ ok: true, value: {} })
    }
    if (action === 'ackAlert' || action === 'saveMilestone' || action === 'stopMilestoneAutonomy' || action === 'editTask' || action === 'addManualTask') {
      window.__t13Calls.push({ action: action, payload: body })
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t13-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 150000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const results = {}
function runCase(name, { size, query, shot = true, budget = 24000 }) {
  if (process.env.T13_ONLY && !name.includes(process.env.T13_ONLY)) return
  const domRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--dump-dom', urlWith(query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t13-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[name] = { error: 'no t13-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; return }
  try { results[name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[name] = { error: 'bad JSON: ' + error.message } }
  if (shot) {
    const shotPath = path.join(evidenceDir, name + '.png')
    const shotRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--screenshot=' + shotPath, urlWith(query)])
    if (shotRes.error || !fs.existsSync(shotPath)) results[name].screenshotError = shotRes.error?.message || shotRes.stderr?.slice(-200) || 'missing'
  }
}

if (mode === 'before') {
  runCase('baseline-scroll-1440', { size: '1440,900', query: 'scenario=scroll&fixture=chat' })
  runCase('baseline-dialog-1024', { size: '1024,900', query: 'scenario=dialog&fixture=dialog&stop=normal' })
  runCase('baseline-dialog-1366', { size: '1366,900', query: 'scenario=dialog&fixture=dialog&stop=normal' })
  runCase('baseline-dialog-1440', { size: '1440,900', query: 'scenario=dialog&fixture=dialog&stop=normal' })
  runCase('baseline-dialog-1920', { size: '1920,1080', query: 'scenario=dialog&fixture=dialog&stop=normal' })
  runCase('baseline-plan-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan&stop=initial' })
} else {
  runCase('chat-scroll-1440', { size: '1440,900', query: 'scenario=scroll&fixture=chat' })
  runCase('chat-scroll-initial-1440', { size: '1440,900', query: 'scenario=scroll&fixture=chat&stop=initial', shot: true })
  runCase('chat-scroll-newmsg-1440', { size: '1440,900', query: 'scenario=scroll&fixture=chat&stop=new', shot: true })
  runCase('chat-scroll-bottom-1440', { size: '1440,900', query: 'scenario=scroll&fixture=chat&stop=atbottom', shot: true })
  runCase('chat-async-1440', { size: '1440,900', query: 'scenario=async&fixture=chat&async=1' })
  runCase('dialog-1024', { size: '1024,900', query: 'scenario=dialog&fixture=dialog' })
  runCase('dialog-1366', { size: '1366,900', query: 'scenario=dialog&fixture=dialog' })
  runCase('dialog-1440', { size: '1440,900', query: 'scenario=dialog&fixture=dialog' })
  runCase('dialog-1920', { size: '1920,1080', query: 'scenario=dialog&fixture=dialog' })
  runCase('dialog-wide-1440', { size: '1440,900', query: 'scenario=dialog&fixture=dialog&stop=wide', shot: true })
  runCase('dialog-fullscreen-1440', { size: '1440,900', query: 'scenario=dialog&fixture=dialog&stop=fullscreen', shot: true })
  runCase('dialog-dragged-1440', { size: '1440,900', query: 'scenario=dialog&fixture=dialog&stop=dragged', shot: true })
  runCase('dialog-seed-1440', { size: '1440,900', query: 'scenario=dialog&fixture=dialog&stop=normal&seed=1', shot: false })
  runCase('plan-1024', { size: '1024,900', query: 'scenario=plan&fixture=plan', shot: false })
  runCase('plan-1366', { size: '1366,900', query: 'scenario=plan&fixture=plan', shot: false })
  runCase('plan-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan', shot: false })
  runCase('plan-1920', { size: '1920,1080', query: 'scenario=plan&fixture=plan', shot: false })
  runCase('plan-initial-1024', { size: '1024,900', query: 'scenario=plan&fixture=plan&stop=initial', shot: true })
  runCase('plan-initial-1366', { size: '1366,900', query: 'scenario=plan&fixture=plan&stop=initial', shot: true })
  runCase('plan-initial-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan&stop=initial', shot: true })
  runCase('plan-initial-1920', { size: '1920,1080', query: 'scenario=plan&fixture=plan&stop=initial', shot: true })
  runCase('plan-overview-1024', { size: '1024,900', query: 'scenario=plan&fixture=plan&stop=overview', shot: true })
  runCase('plan-overview-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan&stop=overview', shot: true })
  runCase('plan-partial-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan&stop=partial', shot: true })
  runCase('plan-unchecked-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan&stop=unchecked', shot: true })
  runCase('plan-collapsed-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan&stop=collapsed', shot: true })
  runCase('plan-allready-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan&stop=allready', shot: true })
  runCase('plan-confirmed-1440', { size: '1440,900', query: 'scenario=plan&fixture=plan', shot: true })
  runCase('plan-none-1440', { size: '1440,900', query: 'scenario=plan&fixture=plannone' })
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

if (mode === 'before') {
  let fail = 0
  for (const name of Object.keys(results)) {
    const r = results[name]
    if (!r || r.error) { console.log('MEASURE FAIL ' + name + ' — ' + ((r && r.error) || 'no result')); fail += 1; continue }
    if (r.scenario === 'scroll') {
      const s = r.initial || {}, m = r.middle || {}, re = r.reopenMiddle || {}, nw = r.newWhileUp || {}
      console.log('BASELINE ' + name + '  initial: top=' + s.scrollTop + ' max=' + s.max + ' atBottom=' + s.atBottom + ' count=' + s.count + ' | reopenMiddle: top=' + re.scrollTop + ' (max=' + re.max + ') | newWhileUp: top=' + nw.scrollTop + ' (before=' + ((nw.before || {}).scrollTop) + ', max=' + nw.max + ') jump=' + Boolean((nw.jump || {}).visible))
    } else if (r.normal) {
      const n = r.normal
      console.log('BASELINE ' + name + '  dialog width=' + n.rect.width + ' height=' + n.rect.height + ' ratio=' + n.heightRatio + ' inner=' + n.innerWidth + 'x' + n.innerHeight + ' | layout=' + JSON.stringify(n.layout) + ' | docOverflow=' + (n.docScroll > n.docClient + 1))
    } else {
      console.log('BASELINE ' + name + '  plan=' + (r.initial || {}).present + ' overlapCol=' + JSON.stringify(((r.initial || {}).col || {}).present) + ' boxes=' + (((r.initial || {}).col || {}).present))
    }
  }
  console.log('\\n基线测量完成（' + (Object.keys(results).length - fail) + '/' + Object.keys(results).length + '）；仅记录改造前尺寸/滚动行为与截图，不执行新 UI 断言。')
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
  process.exit(fail ? 1 : 0)
}

const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const R = name => results[name] || {}
const scroll = R('chat-scroll-1440')
const sInit = scroll.initial || {}
const sMid = scroll.middle || {}
const sReopenMid = scroll.reopenMiddle || {}
const sReopenMid2 = scroll.reopenMiddle2 || {}
const sTabBack = scroll.tabBack || {}
const sWide = scroll.wide || {}
const sWideBack = scroll.wideBack || {}
const sFull = scroll.fullscreen || {}
const sFullBack = scroll.fullscreenBack || {}
const sNewUp = scroll.newWhileUp || {}
const sAfterJump = scroll.afterJump || {}
const sNewBottom = scroll.newAtBottom || {}
const sTop = scroll.top || {}
const anchor = x => x.anchor || x || {}
const near = (a, b, tol) => a != null && b != null && Math.abs(a - b) <= (tol == null ? 4 : tol)

add('scroll initial long history (140 msgs): opens at the bottom, latest message visible, not at top, long tokens wrap (no horizontal overflow)', sInit.present === true && sInit.count === 140 && sInit.scrollTop > sInit.max - 80 && sInit.atBottom === true && sInit.lastVisible === true && sInit.scrollTop > 0 && sInit.contentOverflowX === false && sInit.scrollOverflowX === false && sInit.scrollHeight > sInit.clientHeight * 2, JSON.stringify({ count: sInit.count, scrollTop: sInit.scrollTop, max: sInit.max, atBottom: sInit.atBottom, lastVisible: sInit.lastVisible, overflowX: sInit.contentOverflowX, h: sInit.scrollHeight, c: sInit.clientHeight }))
add('scroll after collapsing + reopening at bottom: stays at the latest message (never back to top)', scroll.collapsedAtBottom && scroll.collapsedAtBottom.scrollGone === true && scroll.reopenBottom && scroll.reopenBottom.present === true && scroll.reopenBottom.atBottom === true && scroll.reopenBottom.lastVisible === true && scroll.reopenBottom.scrollTop > 0, JSON.stringify({ collapsed: scroll.collapsedAtBottom, reopen: { top: (scroll.reopenBottom || {}).scrollTop, max: (scroll.reopenBottom || {}).max, atBottom: (scroll.reopenBottom || {}).atBottom, lastVisible: (scroll.reopenBottom || {}).lastVisible } }))
add('scroll mid-history reading: collapse/reopen restores the same visible anchor & relative position (header close and topbar toggle), not top', sMid.anchor && sMid.anchor.key && sMid.anchor.key !== 'empty' && sReopenMid.anchor && sReopenMid.anchor.key === sMid.anchor.key && near(sReopenMid.anchor.offset, sMid.anchor.offset, 5) && near(sReopenMid.scrollTop, sMid.scrollTop, 12) && sReopenMid.atBottom === false && sReopenMid.scrollTop > 0 && sReopenMid2.atBottom === false && sReopenMid2.anchor && sReopenMid2.anchor.key === sMid.anchor.key && near(sReopenMid2.anchor.offset, sMid.anchor.offset, 5), JSON.stringify({ mid: { top: sMid.scrollTop, anchor: sMid.anchor }, reopen1: { top: sReopenMid.scrollTop, anchor: sReopenMid.anchor }, reopen2: { top: sReopenMid2.scrollTop, anchor: sReopenMid2.anchor } }))
add('scroll across tabs: leaving to 协作框 and returning keeps the same anchor (not top)', scroll.tabAway && scroll.tabAway.scrollPresent === false && sTabBack.atBottom === false && sTabBack.scrollTop > 0 && sTabBack.anchor && sTabBack.anchor.key === sMid.anchor.key && near(sTabBack.anchor.offset, sMid.anchor.offset, 6), JSON.stringify({ away: scroll.tabAway, back: { top: sTabBack.scrollTop, anchor: sTabBack.anchor } }))
add('scroll across resize: 放大/还原 and 全屏/退出 keep the reading anchor (not top); 放大 enlarges width and 全屏 covers the viewport; composer stays visible', sWide.width > 600 && sWide.anchor && sWide.anchor.key === sMid.anchor.key && near(sWide.anchor.offset, sMid.anchor.offset, 6) && sWideBack.anchor && sWideBack.anchor.key === sMid.anchor.key && near(sWideBack.anchor.offset, sMid.anchor.offset, 6) && sFull.size === 'fullscreen' && sFull.rect && sFull.rect.width === scroll.width && sFull.rect.height === scroll.height && sFull.grip === false && sFull.wideToggle === false && sFull.composerVisible === true && sFull.anchor && sFull.anchor.key === sMid.anchor.key && near(sFull.anchor.offset, sMid.anchor.offset, 8) && sFullBack.anchor && sFullBack.anchor.key === sMid.anchor.key && near(sFullBack.anchor.offset, sMid.anchor.offset, 6), JSON.stringify({ wide: { w: sWide.width, anchor: sWide.anchor }, wideBack: sWideBack.anchor, full: { rect: sFull.rect, anchor: sFull.anchor, grip: sFull.grip }, fullBack: sFullBack.anchor }))
add('scroll new message while reading history: NOT yanked to bottom (scrollTop + anchor preserved), "有新消息" jump button appears with has-new', scroll.hasNewUi === true && sNewUp.count === 141 && sNewUp.atBottom === false && near(sNewUp.scrollTop, (sNewUp.before || {}).scrollTop, 3) && near((sNewUp.anchor || {}).offset, ((sNewUp.before || {}).anchor || {}).offset, 5) && sNewUp.jump && sNewUp.jump.visible === true && sNewUp.jump.hasNew === true && sNewUp.jump.text.includes('有新消息') && sNewUp.lastVisible === false, JSON.stringify({ top: sNewUp.scrollTop, beforeTop: (sNewUp.before || {}).scrollTop, anchor: sNewUp.anchor, jump: sNewUp.jump, lastVisible: sNewUp.lastVisible }))
add('scroll jump button: clicking returns to the bottom, latest message visible, hint disappears', scroll.jumpButtonFound === true && sAfterJump.atBottom === true && sAfterJump.lastVisible === true && sAfterJump.jump && sAfterJump.jump.visible === false, JSON.stringify({ jump: sAfterJump.jump, atBottom: sAfterJump.atBottom, lastVisible: sAfterJump.lastVisible, top: sAfterJump.scrollTop, max: sAfterJump.max }))
add('scroll auto-follow at bottom: a new message keeps the view pinned to the newest message; manual top scroll still reaches history and shows 回到底部', sNewBottom.count === 142 && sNewBottom.atBottom === true && sNewBottom.lastVisible === true && sNewBottom.jump && sNewBottom.jump.visible === false && sTop.atBottom === false && sTop.jump && sTop.jump.visible === true && sTop.jump.text.includes('回到底部') && sTop.scrollTop === 0 && sTop.count === 142 && sTop.firstChunkVisible === true, JSON.stringify({ bottom: { atBottom: sNewBottom.atBottom, lastVisible: sNewBottom.lastVisible, jump: sNewBottom.jump }, top: { top: sTop.scrollTop, jump: sTop.jump, first: sTop.firstChunkVisible, count: sTop.count } }))
const asyncRes = R('chat-async-1440')
add('async history load: short history then 140 messages loaded later stays at the latest message (does not reset to top)', asyncRes.asyncBefore && asyncRes.loaded && asyncRes.loaded.count === 140 && asyncRes.loaded.atBottom === true && asyncRes.loaded.lastVisible === true && asyncRes.loaded.scrollTop > 0 && asyncRes.loaded.scrollOverflowX === false, JSON.stringify({ before: asyncRes.asyncBefore && { count: asyncRes.asyncBefore.count, top: asyncRes.asyncBefore.scrollTop }, loaded: asyncRes.loaded && { count: asyncRes.loaded.count, top: asyncRes.loaded.scrollTop, max: asyncRes.loaded.max, atBottom: asyncRes.loaded.atBottom, lastVisible: asyncRes.loaded.lastVisible } }))
add('no runtime errors in scroll/async scenarios', !scroll.error && !asyncRes.error && scroll.screenshotError !== 'missing' && asyncRes.screenshotError !== 'missing', JSON.stringify({ scroll: scroll.error || scroll.screenshotError || '', async: asyncRes.error || asyncRes.screenshotError || '' }))

const dialogCache = {}
const D = name => { if (!dialogCache[name]) dialogCache[name] = R(name); return dialogCache[name] }
const d1024 = D('dialog-1024'), d1366 = D('dialog-1366'), d1440 = D('dialog-1440'), d1920 = D('dialog-1920')
const normalWidth = (d) => ((d || {}).normal || {}).rect ? d.normal.rect.width : null
add('dialog enlargement: default width clearly bigger than old dock at 1024/1366/1440/1920 (≥430 / ≥520 / ≥540 / ≥580), height ≥70vh, no document/plan horizontal overflow, composer visible', [d1024, d1366, d1440, d1920].every(d => (d.normal || {}).present === true) && normalWidth(d1024) >= 430 && normalWidth(d1366) >= 520 && normalWidth(d1440) >= 540 && normalWidth(d1920) >= 580 && [d1024, d1366, d1440, d1920].every(d => d.normal.heightRatio >= 0.7 && d.normal.docScroll <= d.normal.docClient + 1 && d.normal.composerVisible === true && d.normal.planOverflowX === false && d.normal.board && d.normal.board.rect.width >= 380 && d.normal.headButtons.includes('放大') && d.normal.headButtons.includes('全屏')), JSON.stringify({ widths: { 1024: normalWidth(d1024), 1366: normalWidth(d1366), 1440: normalWidth(d1440), 1920: normalWidth(d1920) }, heights: { 1024: (d1024.normal || {}).rect, 1366: (d1366.normal || {}).rect, 1440: (d1440.normal || {}).rect, 1920: (d1920.normal || {}).rect }, overflow: { 1024: d1024.normal && d1024.normal.docScroll > d1024.normal.docClient + 1, 1366: d1366.normal && d1366.normal.docScroll > d1366.normal.docClient + 1, 1440: d1440.normal && d1440.normal.docScroll > d1440.normal.docClient + 1, 1920: d1920.normal && d1920.normal.docScroll > d1920.normal.docClient + 1 } }))
const sideBySide = (d) => ((d || {}).normal || {}).layout && d.normal.layout.sideBySide === true
const stacked = (d) => ((d || {}).normal || {}).layout && d.normal.layout.stacked === true
add('independent overlap column layout: side-by-side at wide viewports (1366/1440/1920) with main column, stacked separately at 1024 — never inside the main column text', sideBySide(d1366) && sideBySide(d1440) && sideBySide(d1920) && (stacked(d1024) || sideBySide(d1024)) && [d1024, d1366, d1440, d1920].every(d => { const l = d.normal.layout; if (!l) return false; const planContent = (d.normal.rect ? d.normal.rect.width : 0) - 52; return l.colWidth >= 170 && l.mainWidth >= 180 && (!l.sideBySide || l.colWidth + l.mainWidth <= planContent + 2) }), JSON.stringify({ 1024: (d1024.normal || {}).layout, 1366: (d1366.normal || {}).layout, 1440: (d1440.normal || {}).layout, 1920: (d1920.normal || {}).layout }))
add('放大/还原: clicking 放大 widens the dialog (data-dialog-size=wide, ≥600px at 1440), aria-pressed reflects state and 还原 returns to default; 全屏 covers the full viewport (data-dialog-size=fullscreen) with grip hidden, then returns to normal without overflow/occlusion', (() => {
  const d = D('dialog-1440'); if (!d.normal) return false
  const w = d.wide || {}, f = d.fullscreen || {}, after = d.afterFullscreen || {}, back = d.backNormal || {}
  return w.present === true && w.size === 'wide' && w.rect.width > d.normal.rect.width + 40 && w.rect.width >= 600 && w.widePressed === 'true' && w.docScroll <= w.docClient + 1 && w.composerVisible === true && f.size === 'fullscreen' && f.rect.left <= 1 && f.rect.top <= 1 && f.rect.width >= f.innerWidth - 1 && f.rect.height >= f.innerHeight - 1 && f.grip === false && f.widePressed === null && f.fullPressed === 'true' && f.composerVisible === true && after.size === 'wide' && after.fullPressed === 'false' && after.rect.width === w.rect.width && back.size === 'normal' && back.rect.width === d.normal.rect.width && back.docScroll <= back.docClient + 1
})(), JSON.stringify({ normal: (D('dialog-1440').normal || {}).rect, wide: (D('dialog-1440').wide || {}).rect, full: (D('dialog-1440').fullscreen || {}).rect, inner: { w: (D('dialog-1440').fullscreen || {}).innerWidth, h: (D('dialog-1440').fullscreen || {}).innerHeight }, after: (D('dialog-1440').afterFullscreen || {}).size, back: (D('dialog-1440').backNormal || {}).rect }))
add('drag/keyboard width + remembered preference: ArrowLeft widens by 32px, drag on the grip changes width and persists localStorage; Home resets to default; seeded localStorage pref is applied on mount (680px) — all without overflow', (() => {
  const d = D('dialog-1440'); const k = d.keyboard || {}, dr = d.drag || {}, h = d.homeReset || {}, seed = D('dialog-seed-1440')
  return k.before != null && k.after === k.before + 32 && k.focused === true && k.dialogSize === 'normal' && k.pref && k.pref.width === k.after && k.pref.wide === false && dr.before === k.after && dr.after === dr.before + 60 && dr.pref && dr.pref.width === dr.after && dr.info && dr.info.rect && dr.info.docScroll <= dr.info.docClient + 1 && dr.info.composerVisible === true && h.width === d.normal.rect.width && h.pref && h.pref.width === 0 && h.dialogSize === 'normal' && seed.normal && seed.normal.rect && Math.abs(seed.normal.rect.width - 680) <= 1 && seed.normal.size === 'normal' && seed.normal.docScroll <= seed.normal.docClient + 1 && seed.normal.pref && seed.normal.pref.width === 680
})(), JSON.stringify({ keyboard: (D('dialog-1440').keyboard || {}), drag: (D('dialog-1440').drag || {}).pref, dragWidths: { before: ((D('dialog-1440').drag || {}) || {}).before, after: ((D('dialog-1440').drag || {}) || {}).after }, home: (D('dialog-1440').homeReset || {}), seed: (D('dialog-seed-1440').normal || {}).rect }))

const plan = R('plan-1440')
const pi = plan.initial || {}
const pPartial = (plan.partial || {}).info || {}
const pAll = (plan.all || {}).info || {}
const pUnchecked = (plan.unchecked || {}).info || {}
const pLocate = plan.afterLocate || {}
const pCollapsed = plan.collapsed || {}
const pExpandLocate = plan.afterExpandByLocate || {}
const pAllAgain = plan.allAgain || {}
const pCleared = (plan.cleared || {}).info || {}
const pAllFinal = plan.allFinal || {}
const pConfirmed = plan.confirmed || {}
const itemById = (info, id) => ((info.col || {}).items || []).find(it => it.id === id) || {}
const labels = pi.labels || {}
const contrastMin = (() => { const vals = Object.entries(pi.contrast || {}).filter(([, v]) => typeof v === 'number').map(([, v]) => v); return vals.length ? Math.min.apply(null, vals) : 0 })()
const contrastFails = Object.entries(pi.contrast || {}).filter(([, v]) => typeof v === 'number' && v < 4.5).map(([k, v]) => k + '=' + v)
add('overlap is a standalone column with count/status header: 3 items (1 internal + 2 external) visible, titles 影响范围重叠/可能重复，先看账本, summary 待确认 3 项 + 已选 0/3, confirm disabled, gate hint 已选 0/3 · 尚有 3 项 + 定位重叠校验 button; no RPC before any user action', pi.col && pi.col.present === true && pi.col.count.includes('3 项') && pi.col.ratio.includes('已选 0/3') && pi.col.status.includes('待确认 3 项') && pi.col.titles.some(t => t.includes('影响范围重叠')) && pi.col.titles.some(t => t.includes('可能重复，先看账本')) && pi.col.items.length === 3 && itemById(pi, 'internal:0').msg.includes('client/styles.js') && itemById(pi, 'external:0').msg.includes('T-8') && itemById(pi, 'external:1').msg.includes('BX-1') && itemById(pi, 'internal:0').label.includes('允许重叠') && itemById(pi, 'external:0').label.includes('已核实非重复，继续确认') && pi.confirm && pi.confirm.disabled === true && pi.gate && pi.gate.state === 'blocked' && pi.gate.text.includes('已选 0/3') && pi.gate.text.includes('尚有 3 项') && pi.gate.role === 'status' && (pi.buttons || []).some(b => b.includes('定位重叠校验')) && (plan.initial.calls || []).length === 0 && (plan.initial.calls || []).every(c => c.action !== 'confirmPlan'), JSON.stringify({ col: pi.col && { count: pi.col.count, ratio: pi.col.ratio, status: pi.col.status, titles: pi.col.titles, items: pi.col.items }, confirm: pi.confirm, gate: pi.gate, calls: (plan.initial.calls || []).length }))
add('per-item acknowledgment + select-all (all/clear/partial & indeterminate): 1/3 → indeterminate mixed, confirm still blocked; 全选 → 3/3, all checked, indeterminate false, confirm enabled, no auto confirm; 取消一项 → re-blocked with readable alert; 取消全选 → cleared with readable alert; all steps send no confirm RPC', (() => {
  const a = pi.col.all || {}, b = (pPartial.col || {}).all || {}, c = (pAll.col || {}).all || {}, d = (pUnchecked.col || {}).all || {}, e = (pCleared.col || {}).all || {}
  const one = itemById(pPartial, 'internal:0')
  const allChecked = (pAll.col || {}).items.every(it => it.checked === 'true' && it.inputChecked === true)
  const uncheckAlert = pUnchecked.col ? (pUnchecked.col.alert || '') : ''
  const clearAlert = pCleared.col ? (pCleared.col.alert || '') : ''
  return a.checked === false && a.indeterminate === false && a.aria === 'false' && b.indeterminate === true && b.aria === 'mixed' && b.checked === false && one.checked === 'true' && one.inputChecked === true && (pPartial.gate || {}).state === 'blocked' && ((pPartial.confirm || {}).disabled === true) && (pPartial.col || {}).ratio.includes('已选 1/3') && c.checked === true && c.indeterminate === false && c.aria === 'true' && allChecked && pAll.col.ratio.includes('已选 3/3') && pAll.col.status.includes('全部已确认') && pAll.confirm.disabled === false && pAll.gate.state === 'ready' && pUnchecked.col.ratio.includes('已选 2/3') && pUnchecked.col.status.includes('待确认 1 项') && pUnchecked.confirm.disabled === true && pUnchecked.gate.state === 'blocked' && uncheckAlert.includes('已取消勾选') && uncheckAlert.includes('重新阻止') && pUnchecked.col.items.some(it => it.checked === 'false') && d.indeterminate === true && e.checked === false && e.indeterminate === false && pCleared.confirm.disabled === true && clearAlert.includes('已取消全选') && clearAlert.includes('重新阻止') && (plan.partial.calls || []).length === 0 && (plan.all.calls || []).length === 0 && (plan.unchecked.calls || []).length === 0 && (plan.cleared.calls || []).length === 0
})(), JSON.stringify({ initial: (pi.col || {}).all, partial: { all: (pPartial.col || {}).all, gate: pPartial.gate, confirm: pPartial.confirm, one: itemById(pPartial, 'internal:0') }, all: { all: (pAll.col || {}).all, status: (pAll.col || {}).status, confirm: pAll.confirm, gate: pAll.gate }, unchecked: { all: (pUnchecked.col || {}).all, alert: (pUnchecked.col || {}).alert, confirm: pUnchecked.confirm, gate: pUnchecked.gate }, cleared: { all: (pCleared.col || {}).all, alert: (pCleared.col || {}).alert, confirm: pCleared.confirm }, calls: { partial: (plan.partial.calls || []).length, all: (plan.all.calls || []).length, unchecked: (plan.unchecked.calls || []).length } }))
add('collapse/expand: header keeps count + pending status while collapsed (body hidden, aria-expanded=false, aria-controls points at body); gate still blocked; 定位重叠校验 expands the column, focuses the first unchecked checkbox (keyboard reachable)', (() => {
  const t = (pCollapsed.info || {}).col ? pCollapsed.info.col.toggle : null
  const b = (pCollapsed.info || {}).col ? pCollapsed.info.col.body : null
  const pinfo = pCollapsed.info || {}
  const pinfoCol = pinfo.col || {}
  return pLocate.focusedItem === 'external:1' && pLocate.activeTag === 'INPUT' && t && t.tag === 'BUTTON' && t.expanded === 'false' && t.controls && b && b.id === t.controls && b.hidden === true && pinfoCol.count.includes('3 项') && pinfoCol.status.includes('待确认 1 项') && pinfoCol.ratio.includes('已选 2/3') && pinfo.confirm.disabled === true && pinfo.gate.state === 'blocked' && pinfo.gate.text.includes('尚有 1 项') && pExpandLocate.focusedItem === 'external:1' && pExpandLocate.info.col.toggle.expanded === 'true' && pExpandLocate.info.col.body.hidden === false
})(), JSON.stringify({ locate: { focused: pLocate.focusedItem, tag: pLocate.activeTag, label: pLocate.activeLabel }, collapsed: pCollapsed.info && { toggle: (pCollapsed.info.col || {}).toggle, body: (pCollapsed.info.col || {}).body, count: (pCollapsed.info.col || {}).count, status: (pCollapsed.info.col || {}).status, ratio: (pCollapsed.info.col || {}).ratio, gate: pCollapsed.info.gate, confirm: pCollapsed.info.confirm }, expanded: { focused: pExpandLocate.focusedItem, toggle: pExpandLocate.info && (pExpandLocate.info.col || {}).toggle } }))
add('confirmation gate end-to-end: only after every item is individually checked does 确认并开始 call checkPlanOverlap then confirmPlan with allowOverlap=true & allowDuplicate=true; payload keeps tasks; toast shown; plan leaves pending', (() => {
  const calls = pConfirmed.calls || []
  const check = calls.find(c => c.action === 'checkPlanOverlap') || null
  const confirm = calls.find(c => c.action === 'confirmPlan') || null
  return pAllFinal.confirm && pAllFinal.confirm.disabled === false && plan.confirmBeforeClick && plan.confirmBeforeClick.disabled === false && check && confirm && Array.isArray(check.payload.tasks) && check.payload.tasks.length === 3 && confirm.payload.allowOverlap === true && confirm.payload.allowDuplicate === true && confirm.payload.planId === 'PL-13' && Array.isArray(confirm.payload.tasks) && confirm.payload.tasks.length === 3 && pConfirmed.planPresent === false && (pConfirmed.toasts || []).some(t => t.includes('已确认分工'))
})(), JSON.stringify({ before: plan.confirmBeforeClick, calls: (pConfirmed.calls || []).map(c => ({ action: c.action, label: c.label, allowOverlap: c.payload && c.payload.allowOverlap, allowDuplicate: c.payload && c.payload.allowDuplicate, tasks: c.payload && Array.isArray(c.payload.tasks) ? c.payload.tasks.length : null })), toasts: pConfirmed.toasts, planPresent: pConfirmed.planPresent }))
add('no-overlap plan: overlap column and gate are hidden (graceful empty), confirm enabled, and confirmPlan is called with allowOverlap=false & allowDuplicate=false', (() => {
  const none = R('plan-none-1440')
  const init = none.initial || {}
  const calls = (none.noOverlapConfirm || {}).calls || []
  const check = calls.find(c => c.action === 'checkPlanOverlap') || null
  const confirm = calls.find(c => c.action === 'confirmPlan') || null
  return init.present === true && init.col && init.col.present === false && init.gate === null && init.confirm && init.confirm.disabled === false && !(init.buttons || []).some(b => b.includes('定位重叠校验')) && check && confirm && confirm.payload.allowOverlap === false && confirm.payload.allowDuplicate === false && none.noOverlapConfirm.planPresent === false
})(), JSON.stringify({ initial: { col: (R('plan-none-1440').initial || {}).col, gate: (R('plan-none-1440').initial || {}).gate, confirm: (R('plan-none-1440').initial || {}).confirm, buttons: (R('plan-none-1440').initial || {}).buttons }, calls: ((R('plan-none-1440').noOverlapConfirm || {}).calls || []).map(c => ({ action: c.action, allowOverlap: c.payload && c.payload.allowOverlap, allowDuplicate: c.payload && c.payload.allowDuplicate })) }))
add('color blocks & labels: overview/source, work-package list, per-field groups (分工与依赖 / 目标与范围 / 验收标准 / 影响范围 touches), overlap column and bottom action block each have a distinct tinted background + left band + visible title/icon label (not color-only); AA contrast of sampled texts ≥4.5', (() => {
  const sec = pi.sections || {}
  const needLabels = ['方案概览 · 来源', '工作包分工', '方案操作 · 方案总览']
  const groupLabels = labels.groups || []
  const groupNeeded = ['分工与依赖', '目标与范围', '验收标准']
  return sec.header && sec.tasks && sec.actions && sec.header.borderLeftWidth === '3px' && sec.tasks.borderLeftWidth === '3px' && sec.actions.borderLeftWidth === '3px' && pi.col && pi.col.borderLeftWidth === '3px' && (sec.distinctBgs || []).length >= 4 && (sec.distinctGroupBorders || []).length >= 3 && needLabels.every(l => (labels.kickers || []).includes(l) || (labels.actions || '').includes('方案操作')) && (labels.actions || '').includes('方案操作') && (labels.actions || '').includes('方案总览') && groupNeeded.every(l => groupLabels.includes(l)) && groupLabels.includes('影响范围 touches') && (labels.kickers || []).includes('方案概览 · 来源') && (labels.kickers || []).includes('工作包分工') && (sec.groups || []).length >= 9 && (sec.groups || []).every(g => g.label && g.borderLeftWidth === '2px' && g.width > 150 && g.overflow === false) && pi.col.header.includes('重叠校验') && pi.col.header.includes('收起') && (pi.col.foot || '').includes('不会自动确认') && contrastMin >= 4.5 && contrastFails.length === 0 && pi.overflow.plan === false && pi.overflow.col === false && pi.overflow.actions === false && pi.overflow.gate === false && pi.overflow.doc === false
})(), JSON.stringify({ labels: labels, contrast: pi.contrast, contrastMin, contrastFails, sections: { distinctBgs: (pi.sections || {}).distinctBgs, distinctGroupBorders: (pi.sections || {}).distinctGroupBorders, header: (pi.sections || {}).header, tasks: (pi.sections || {}).tasks, actions: (pi.sections || {}).actions, groupCount: ((pi.sections || {}).groups || []).length, groups: ((pi.sections || {}).groups || []).slice(0, 6) }, overflow: pi.overflow }))
add('plan layout at 1024/1366/1440/1920: no horizontal overflow, overlap column independent (side-by-side on wide, stacked/still separate on 1024), actions sticky inside plan, all field groups titled', (() => {
  const names = ['plan-1024', 'plan-1366', 'plan-1440', 'plan-1920']
  const infos = names.map(n => R(n).initial || {})
  return infos.every(i => i.present === true && i.overflow.plan === false && i.overflow.doc === false && i.overflow.col === false && i.overflow.actions === false && i.sections.actions.position === 'sticky' && i.hasShell === true && i.layout && (i.layout.sideBySide || i.layout.stacked) && i.col.present === true && i.labels.groups.length >= 9) && (R('plan-1024').initial.layout.sideBySide || R('plan-1024').initial.layout.stacked) && R('plan-1440').initial.layout.sideBySide === true && R('plan-1920').initial.layout.sideBySide === true
})(), JSON.stringify({ 1024: (R('plan-1024').initial || {}).layout, 1366: (R('plan-1366').initial || {}).layout, 1440: (R('plan-1440').initial || {}).layout, 1920: (R('plan-1920').initial || {}).layout }))
add('no runtime errors / screenshots written', Object.values(results).every(r => !r.error), Object.entries(results).filter(([, r]) => r.error).map(([n, r]) => n + ': ' + r.error).join('; '))

let fail = 0
for (const check of checks) { console.log((check.ok ? 'PASS' : 'FAIL') + '  ' + check.name + (check.ok ? '' : ' — ' + (check.detail || ''))); if (!check.ok) fail += 1 }
console.log('\\n结果：' + (checks.length - fail) + '/' + checks.length + ' 通过')
console.log('截图：' + Object.keys(results).filter(n => fs.existsSync(path.join(evidenceDir, n + '.png'))).map(n => n + '.png').join(', '))
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
