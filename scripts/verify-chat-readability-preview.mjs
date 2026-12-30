#!/usr/bin/env node
/**
 * R-22 / T-23 — real Workbench preview for steward chat readability:
 *   1) safe structured Markdown rendering of steward report messages (headings/bold/lists/code/quotes/tables/links/XSS)
 *   2) long quick-choice options + composer suggestion/tool buttons wrap without overflow
 *   3) T-13 chat scroll/anchor behavior still works with taller formatted messages
 *
 * Usage:
 *   node scripts/verify-chat-readability-preview.mjs          # after: assertions + screenshots
 *   node scripts/verify-chat-readability-preview.mjs before   # baseline (4b2ec03): raw text / overflowing options only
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
const evidenceDir = process.env.T23_EVIDENCE_DIR || path.join(root, 'docs/evidence/t23', mode)
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'chat-readability-preview.html')
const resultPath = path.join(evidenceDir, 'chat-readability-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t23-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\\\/g, '/'))}

const params = new URLSearchParams(location.search)
const fixture = params.get('fixture') || 'main'
window.__t23Fixture = fixture
window.__t23Calls = []
window.__t23xss = 0
const BT = String.fromCharCode(96)
const FENCE = BT + BT + BT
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
const report = [
  '# R-22 对话可读性修复 · 阶段汇报',
  '',
  '## 一、总体结论',
  '已完成 **管家汇报结构化渲染** 与 **快捷选择长文本自动换行** 两项修复；当前对话在 1024 / 1440 / 1920 视口下均无横向溢出。',
  '',
  '## 二、完成清单',
  '- **结构化渲染**：支持标题、加粗、斜体、列表、引用、分隔线、行内代码、代码块与表格。',
  '- **安全防护**：消息中的原始 HTML 不会被解析执行，链接仅允许 http / https / mailto。',
  '  - 嵌套项一：解析入口为 ' + BT + 'client/chat-markdown.js' + BT + '，使用纯函数输出 AST。',
  '  - 嵌套项二：长路径 ' + BT + 'client/assets/avatars/anime/bk16-zhaoye.png' + BT + ' 与通配符 client/*.js、src/**/*.js 保持原样。',
  '- **快捷选择**：长选项按钮会自动换行，短选项仍保持紧凑。',
  '',
  '### 2.1 回归结果',
  '1. 全量单元测试通过',
  '2. 现有预览回归通过',
  '   1. T-13 滚动与锚点保持正确',
  '   2. T-11 任务列表精简视图未受影响',
  '',
  '> 注意：**迁移前请先查看** ' + BT + 'docs/T23-实现与记录.md' + BT + '，再执行发布步骤。',
  '',
  '---',
  '',
  '| 检查项 | 结果 | 说明 |',
  '| --- | --- | --- |',
  '| 结构化渲染 | 通过 | 标题 / 列表 / 代码块 / 表格 |',
  '| XSS 防护 | 通过 | 原始 HTML 不执行，危险协议被拦截 |',
  '| 长选项换行 | 通过 | 中文长句 / 长英文 / URL / 无空格串 |',
  '',
  FENCE + 'js',
  'const safe = parseChatMarkdown(messageText)',
  'const nodes = renderMarkdownBlocks(safe) // React elements only, never innerHTML',
  FENCE,
  '',
  '更多证据见 [T-23 报告](https://example.com/reports/T23?tab=readability&lang=zh-CN) 或联系 [管家邮箱](mailto:steward@example.com)。',
  '',
  '_斜体补充说明_ 与 ~~已废弃的旧方案~~ 请忽略。',
].join('\\n')
const xssText = [
  '### 安全与畸形语法自检',
  '原始 HTML：<script>window.__t23xss=1</script> 与 <img src=x onerror="window.__t23xss=2">',
  '事件属性：<div onclick="window.__t23xss=3">点我</div>',
  '危险链接：[点我执行](javascript:window.__t23xss=4) 与 [数据链接](data:text/html,<script>window.__t23xss=5</script>)',
  '安全链接：[官方文档](https://example.com/docs?a=1&b=2) 与 [邮箱](mailto:test@example.com)',
  '未闭合标记：**加粗未闭合 与 ' + BT + 'code 未闭合 与 [坏链接](',
  '特殊字符：<b>不是标签</b> & < > " 与公式 a<b && c>d。',
].join('\\n')
const historyText = [
  '## 历史汇报（已存档）',
  '',
  '- **已完成**：旧消息刷新后仍按 Markdown 渲染。',
  '- 说明：无需重新发送，数据原文未修改。',
].join('\\n')
const unclosedFence = '下面是未闭合代码块：\\n' + FENCE + 'js\\nconst unclosed = true\\n**not bold** because code'
const longReport = Array.from({ length: 80 }, (_, i) => '## 分区 ' + (i + 1) + '\\n\\n- **要点**：这是第 ' + (i + 1) + ' 项长汇报内容，包含 ' + BT + 'client/main.jsx' + BT + ' 与 https://example.com/long/' + (i + 1) + ' 的说明，用于验证超长结构化消息在对话框内的折行、滚动与性能。').join('\\n\\n')
const longZh = '方案 A：保留现有完整视图为默认展示，并在精简视图里优先确保已完成任务全部可访问；如果你希望默认就使用精简视图，请同时确认刷新后仍记住这个偏好，并接受历史任务卡片不再默认展示完整头像、标签与影响范围信息。'
const longEn = 'Option B: keep the full-width Markdown report renderer and sanitize every link; verify the long option button wraps correctly in narrow, wide and fullscreen dialogs without clipping any text.'
const longWord = 'CONFIRM_' + 'x'.repeat(140)
const longUrl = 'https://example.com/reports/2026/12/30/r-22-chat-readability-verification?token=' + 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(3) + '&theme=dark&lang=zh-CN&fullscreen=1'
const question = { id: 'Q-23', kind: 'steward', status: 'open', text: '请确认：对话可读性修复按哪个范围推进？', options: [longZh, longEn, longUrl, longWord, '确认并按计划推进', '先讨论细节'], createdAt: iso(0) }
const mainChat = [
  { id: 'c1', role: 'user', text: '请给我一份本轮进度汇报，并说明 **风险** 与下一步。', at: now - 4000000 },
  { id: 'c2', role: 'assistant', text: report, at: now - 3600000 },
  { id: 'c3', role: 'assistant', text: xssText, at: now - 3000000 },
  { id: 'c4', role: 'user', text: '收到，继续推进。', at: now - 2400000 },
  { id: 'c5', role: 'assistant', text: '收到，我会继续按计划推进。', at: now - 2000000 },
  { id: 'c6', role: 'assistant', text: historyText, at: now - 86400000 * 3 },
  { id: 'c7', role: 'assistant', text: unclosedFence, at: now - 1800000 },
  { id: 'c8', role: 'assistant', text: longReport, at: now - 1200000 },
]
const scrollChat = []
for (let i = 0; i < 70; i += 1) {
  const at = now - (70 - i) * 60000
  if (i % 3 === 0) scrollChat.push({ id: 's' + (i + 1), role: 'user', text: '第 ' + (i + 1) + ' 条消息：请继续按计划推进，并同步当前进度。', at })
  else if (i % 3 === 1) scrollChat.push({ id: 's' + (i + 1), role: 'assistant', text: report, at })
  else scrollChat.push({ id: 's' + (i + 1), role: 'assistant', text: '第 ' + (i + 1) + ' 条简短回复：已同步进度，待确认项保持在方案中，不会自动确认。', at })
}
const baseTask = { description: '验收用任务数据（模拟）', acceptanceCriteria: ['验收通过'], priority: 'P1', dependencies: [], tags: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0, offPeakPausedAt: null, offPeakResumeAt: null, offPeakResumeCount: 0, requirementId: 'R-22', milestoneId: null, milestoneName: '', deadline: dateOnly(2), reworkRound: 0, retryCount: 0, canConfirmGate2: false, overlapCheck: null, branch: '', prUrl: '', lastReport: null, isStalled: false, blockReason: '', holdReason: '', lastFailureSummary: '', dispatchError: '', completedAt: null }
const tasks = [
  { ...baseTask, id: 'T-1', title: '对话可读性修复（看板对照任务）', boxId: 'BX-4', boxName: boxes[3].name, status: 'running', priority: 'P1' },
  { ...baseTask, id: 'T-2', title: '已完成的看板对照任务', boxId: 'BX-2', boxName: boxes[1].name, status: 'done', priority: 'P2' },
]
const chat = fixture === 'scroll' ? scrollChat : mainChat
const project = {
  id: 'P-15', name: 'R-22 对话可读性验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-15', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台/dsh-collab-workbench',
  config: { vcs: { enabled: false, integrationBranch: 'steward/integration' }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, board: { hiddenColumns: [], sortBy: 'priority' }, retry: { max: 3 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, offPeak: { custom: '' } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones: [],
  requirements: [{ id: 'R-22', title: '管家对话可读性修复（Markdown 结构化渲染 + 快捷选择换行）', status: 'in_progress' }],
  plans: [], questions: fixture === 'scroll' ? [] : [question], alerts: [], userMessages: [], events: [], boxes, tasks, chat, autonomyAudit: [], createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
window.__t23Snap = {
  now: iso(0), offPeakWindow: null,
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: tasks.length, running: 1, paused: 0, review: 0, blocked: 0, done: 1, draft: 0 }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · ' + project.name }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: false, items: [] }, boxDirectory, pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
}
function freshSnap() {
  const s = window.__t23Snap
  const p = s.project
  window.__t23Snap = { ...s, project: { ...p, chat: [...p.chat], questions: p.questions.map(q => ({ ...q })), tasks: [...p.tasks] } }
  return window.__t23Snap
}
window.__t23Fresh = freshSnap
const renderSlot = (name) => {
  if (name === 'collab.stewardComposer.suggestions') {
    return (
      <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm t23-suggestion" onClick={() => {}}>
        建议：请按「先修可读性、再补回归」的顺序推进，并在每轮汇报里用标题分区、加粗重点和列表列出已完成项、风险与下一步；如果需要同时展示迁移步骤，请用有序列表与引用块说明风险，并在代码块里给出验证命令，确保这段较长的建议文字在窄屏、宽屏与全屏对话框内都能自动换行而不会溢出，也不会遮挡输入框和发送按钮。
      </button>
    )
  }
  if (name === 'collab.stewardComposer.tools') {
    return (
      <>
        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => {}}>润色：把当前长汇报整理为带标题、加粗、斜体、有序列表、无序列表、引用块、代码块与表格的 Markdown 版本，并保留所有链接、证据路径与影响范围说明，同时确认长文本在按钮内自动换行；如果同一行放不下，请按语义自然换行，确保在任何对话框宽度下都不会被裁切、不出现横向滚动条，也不遮挡输入框和发送按钮。</button>
        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => {}}>提示词 / 技能：https://example.com/skills/premium-ui?very=long&query=string</button>
      </>
    )
  }
  return null
}
const root = createRoot(document.getElementById('root'))
root.render(<Workbench openSession={() => {}} uploadFile={async () => null} renderSlot={renderSlot} getSessionStatusStore={() => null} />)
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
const scenario = params.get('scenario') || 'readability'
const stop = params.get('stop') || ''
const fixture = params.get('fixture') || 'main'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = (sel, scope) => (scope || document).querySelector(sel)
const qa = (sel, scope) => [...(scope || document).querySelectorAll(sel)]
const qaIn = (scope, sel) => (scope ? [...scope.querySelectorAll(sel)] : [])
const BT = String.fromCharCode(96)
const FENCE = BT + BT + BT
async function waitFor(fn, timeout) { const limit = timeout || 9000; const start = Date.now(); while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(70) } return false }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
function rectOf(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) } }
function msgs() { return qa('.cw-msg') }
function msgRoot(anchor) { return q('.cw-msg[data-chat-anchor="' + anchor + '"]') }
function bubbleOf(anchor) { const m = msgRoot(anchor); return m ? q('.cw-msg-bubble', m) : null }
function markdownOf(anchor) { const m = msgRoot(anchor); return m ? q('.cw-md', m) : null }

function reportInfo() {
  const root = markdownOf('msg:c2')
  if (!root) return { present: false, rawText: clean(bubbleOf('msg:c2')).slice(0, 360), rawStars: ((bubbleOf('msg:c2') || {}).textContent || '').split('**').length - 1 }
  const text = (root.textContent || '')
  return {
    present: true,
    headings: qa('.cw-md-heading', root).map(h => ({ tag: h.tagName, text: clean(h) })),
    strong: qa('.cw-md-strong', root).map(clean),
    em: qa('.cw-md-em', root).map(clean),
    strike: qa('.cw-md-strike', root).map(clean),
    inlineCode: qa('.cw-md-code', root).map(clean),
    codeblocks: qa('.cw-md-codeblock', root).map(b => { const pre = q('.cw-md-pre', b); return { lang: clean(q('.cw-md-code-lang', b)), text: clean(pre).slice(0, 120), overflowX: pre ? pre.scrollWidth > pre.clientWidth + 1 : false } }),
    lists: qa('.cw-md-list', root).map(l => ({ tag: l.tagName, nested: Boolean(l.parentElement && l.parentElement.closest('.cw-md-li')), items: qaIn(l, ':scope > .cw-md-li').length })),
    quotes: qa('.cw-md-quote', root).map(clean),
    hrs: qa('.cw-md-hr', root).length,
    tables: qa('.cw-md-table', root).map(t => ({ th: qaIn(t, 'th').map(clean), rows: qaIn(t, 'tbody tr').length, cells: qaIn(t, 'td').map(clean) })),
    links: qaIn(root, 'a.cw-md-link').map(a => ({ text: clean(a), href: a.getAttribute('href') || '', target: a.getAttribute('target') || '', rel: a.getAttribute('rel') || '' })),
    blocked: qaIn(root, '.cw-md-link-blocked').map(clean),
    text: clean(root).slice(0, 380),
    rawStars: text.split('**').length - 1,
    rawHashHeading: /(^|\\n)\\s{0,3}#{1,6}\\s/.test(text) || /# R-22|## 一、/.test(text),
    rawFence: text.includes(FENCE),
    overflow: root.scrollWidth > root.clientWidth + 1,
    width: Math.round(root.getBoundingClientRect().width),
    height: Math.round(root.getBoundingClientRect().height),
  }
}
function xssInfo() {
  const root = markdownOf('msg:c3') || bubbleOf('msg:c3')
  if (!root) return { present: false }
  const eventAttrs = []
  for (const el of qaIn(root, '*')) for (const a of (el.attributes || [])) if (/^on/i.test(a.name)) eventAttrs.push(a.name)
  const anchors = qaIn(root, 'a').map(a => ({ text: clean(a), href: a.getAttribute('href') || '', target: a.getAttribute('target') || '', rel: a.getAttribute('rel') || '' }))
  return {
    present: true,
    xssValue: window.__t23xss,
    dangerousElements: qaIn(root, 'script,img,svg,iframe,object,embed,style,link,form').map(el => el.tagName),
    eventAttrs,
    anchors,
    allAnchorHrefs: qa('.cw-md a').map(a => a.getAttribute('href') || ''),
    blocked: qaIn(root, '.cw-md-link-blocked').map(clean),
    rawScriptVisible: (root.textContent || '').includes('<script>window.__t23xss=1</script>'),
    rawEventVisible: (root.textContent || '').includes('onerror="window.__t23xss=2"'),
    malformedVisible: (root.textContent || '').includes('**加粗未闭合'),
    text: clean(root).slice(0, 420),
    overflow: root.scrollWidth > root.clientWidth + 1,
  }
}
function userInfo() {
  const root = q('.cw-msg.user .cw-msg-bubble')
  if (!root) return { present: false }
  return { present: true, isMarkdown: root.classList.contains('cw-md'), text: root.textContent || '', rawBoldVisible: (root.textContent || '').includes('**风险**'), whiteSpace: getComputedStyle(root).whiteSpace, mdCount: qaIn(root, '.cw-md-p,.cw-md-heading,.cw-md-list').length }
}
function simpleInfo(anchor) {
  const root = markdownOf(anchor) || bubbleOf(anchor)
  if (!root) return { present: false }
  return { present: true, isMarkdown: root.classList.contains('cw-md'), text: clean(root), heading: qaIn(root, '.cw-md-heading').length, strong: qaIn(root, '.cw-md-strong').length, codeblocks: qaIn(root, '.cw-md-codeblock').length, preText: clean(q('.cw-md-pre', root)).slice(0, 100), rawFence: (root.textContent || '').includes(FENCE), rawHash: (root.textContent || '').includes('## ') }
}
function optionsInfo() {
  const card = q('.cw-plan-question')
  if (!card) return { present: false }
  const box = q('.cw-question-options', card) || q('.cw-actions', card)
  const br = rectOf(box)
  const cr = rectOf(card)
  const btns = qaIn(box, 'button')
  const opts = btns.map(b => {
    const r = b.getBoundingClientRect()
    const cs = getComputedStyle(b)
    const lh = parseFloat(cs.lineHeight) || 0
    return {
      text: b.textContent || '', len: (b.textContent || '').length, tag: b.tagName, type: b.getAttribute('type') || '', disabled: b.disabled === true,
      w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right),
      fitsBox: r.right <= br.right + 1.5 && r.left >= br.left - 1.5, fitsCard: r.right <= cr.right + 1.5,
      whiteSpace: cs.whiteSpace, overflowWrap: cs.overflowWrap || cs.wordWrap || '', wordBreak: cs.wordBreak, textAlign: cs.textAlign,
      overflowX: b.scrollWidth > b.clientWidth + 1, lineHeight: lh, lines: lh > 0 ? Math.round((r.height / lh) * 10) / 10 : 0,
    }
  })
  return {
    present: true, count: btns.length, box: { w: Math.round(br.width), scrollW: box.scrollWidth, clientW: box.clientWidth, overflow: box.scrollWidth > box.clientWidth + 1 },
    cardOverflow: card.scrollWidth > card.clientWidth + 1, cardW: Math.round(cr.width), cardRight: Math.round(cr.right),
    options: opts,
    long: opts.slice(0, 4), short: opts.slice(-2),
    shortSameRow: opts.length >= 2 ? Math.abs(opts[opts.length - 1].top - opts[opts.length - 2].top) < 3 : null,
    maxRight: opts.length ? Math.max.apply(null, opts.map(o => o.right)) : null,
  }
}
function slotInfo(box) {
  if (!box) return { present: false }
  const r = rectOf(box)
  const btns = qaIn(box, 'button')
  const dlg = rectOf(q('.cw-dialog'))
  return {
    present: true, w: Math.round(r.width), right: Math.round(r.right), scrollW: box.scrollWidth, clientW: box.clientWidth, overflow: box.scrollWidth > box.clientWidth + 1,
    buttons: btns.map(b => {
      const br = b.getBoundingClientRect()
      const cs = getComputedStyle(b)
      const lh = parseFloat(cs.lineHeight) || 0
      return { text: (b.textContent || '').slice(0, 60), len: (b.textContent || '').length, w: Math.round(br.width), h: Math.round(br.height), right: Math.round(br.right), fitsBox: br.right <= r.right + 1.5, fitsDialog: !dlg || br.right <= dlg.right + 1.5, overflowX: b.scrollWidth > b.clientWidth + 1, whiteSpace: cs.whiteSpace, lines: lh > 0 ? Math.round((br.height / lh) * 10) / 10 : 0 }
    }),
  }
}
function composerInfo() { return { suggestions: slotInfo(q('.cw-composer-suggestions')), tools: slotInfo(q('.cw-composer-tools')) } }
function layoutInfo() {
  const dlg = q('.cw-dialog')
  const scroll = q('.cw-dialog-scroll')
  const content = q('.cw-dialog-content')
  const doc = document.documentElement
  const d = rectOf(dlg)
  const optsBox = q('.cw-question-options') || q('.cw-plan-question .cw-actions')
  const qcard = q('.cw-plan-question')
  const slotBoxes = ['.cw-composer-suggestions', '.cw-composer-tools'].map(sel => q(sel))
  return {
    hasDialog: Boolean(dlg), size: dlg ? dlg.getAttribute('data-dialog-size') : null, rect: d,
    innerWidth, innerHeight, docScroll: doc.scrollWidth, docClient: doc.clientWidth, docOverflow: doc.scrollWidth > doc.clientWidth + 1,
    scrollOverflow: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : null, scrollClientW: scroll ? scroll.clientWidth : null,
    contentOverflow: content ? content.scrollWidth > content.clientWidth + 1 : null,
    preOverflow: qa('.cw-md-pre').filter(el => el.scrollWidth > el.clientWidth + 1).length,
    tableOverflow: qa('.cw-md-table-wrap').filter(el => el.scrollWidth > el.clientWidth + 1).length,
    mdOverflow: qa('.cw-md').filter(el => el.scrollWidth > el.clientWidth + 1).length,
    bubbleOverflow: qa('.cw-msg-bubble').filter(el => el.scrollWidth > el.clientWidth + 1).length,
    questionOverflow: qcard ? qcard.scrollWidth > qcard.clientWidth + 1 : null,
    optionsBoxOverflow: optsBox ? optsBox.scrollWidth > optsBox.clientWidth + 1 : null,
    slotOverflow: slotBoxes.filter(el => el && el.scrollWidth > el.clientWidth + 1).length,
    tables: qa('.cw-md-table').length, codeblocks: qa('.cw-md-codeblock').length, inlineCodes: qa('.cw-md-code').length,
    mdCount: qa('.cw-md').length,
  }
}
function measureAll() {
  return {
    msgCount: msgs().length, assistantCount: qa('.cw-msg.assistant').length, userCount: qa('.cw-msg.user').length, mdCount: qa('.cw-md').length,
    report: reportInfo(), xss: xssInfo(), user: userInfo(), short: simpleInfo('msg:c5'), history: simpleInfo('msg:c6'), unclosed: simpleInfo('msg:c7'), longMsg: simpleInfo('msg:c8'),
    options: optionsInfo(), composer: composerInfo(), layout: layoutInfo(),
  }
}
function scrollToMsg(sel) {
  const sc = q('.cw-dialog-scroll')
  const el = typeof sel === 'string' ? q(sel) : sel
  if (!sc || !el) return false
  sc.scrollTop = Math.max(0, sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 8)
  sc.dispatchEvent(new Event('scroll', { bubbles: true }))
  return true
}
function scrollBottom() {
  const sc = q('.cw-dialog-scroll')
  if (!sc) return
  sc.scrollTop = sc.scrollHeight
  sc.dispatchEvent(new Event('scroll', { bubbles: true }))
}
function scrollInfo() {
  const el = q('.cw-dialog-scroll')
  if (!el) return { present: false }
  const msgs2 = msgs()
  const last = msgs2[msgs2.length - 1]
  const er = el.getBoundingClientRect()
  const lr = last ? last.getBoundingClientRect() : null
  const jump = q('.cw-chat-jump')
  const content = q('.cw-dialog-content')
  return {
    present: true, count: msgs2.length, scrollTop: Math.round(el.scrollTop), max: Math.round(el.scrollHeight - el.clientHeight),
    atBottom: el.scrollHeight - el.scrollTop - el.clientHeight <= 48,
    lastVisible: Boolean(last && lr.bottom <= er.bottom + 1.5 && lr.bottom > er.top && lr.top < er.bottom),
    lastText: last ? clean(last).slice(0, 70) : '', mdCount: qa('.cw-md').length,
    contentOverflowX: content ? content.scrollWidth > content.clientWidth + 1 : null, scrollOverflowX: el.scrollWidth > el.clientWidth + 1,
    jump: jump ? { visible: true, text: clean(jump), hasNew: jump.classList.contains('has-new'), label: jump.getAttribute('aria-label') || '' } : { visible: false },
  }
}
function anchorState() {
  const el = q('.cw-dialog-scroll')
  if (!el) return { present: false }
  const er = el.getBoundingClientRect()
  let chosen = null
  for (const n of qaIn(el, '[data-chat-anchor]')) { const r = n.getBoundingClientRect(); if (r.height > 0 && r.bottom > er.top + 2) { chosen = n; break } }
  return { key: chosen ? chosen.getAttribute('data-chat-anchor') : '', offset: chosen ? Math.round((chosen.getBoundingClientRect().top - er.top) * 10) / 10 : null, scrollTop: Math.round(el.scrollTop), atBottom: el.scrollHeight - el.scrollTop - el.clientHeight <= 48 }
}
function finish(result) {
  result.calls = window.__t23Calls || []
  const pre = document.getElementById('t23-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T23_DONE'
}
async function run() {
  const result = { scenario, stop, mode: ${JSON.stringify(mode)}, fixture, width: innerWidth, height: innerHeight }
  await waitFor(() => !!q('.cw-top') && !!q('.cw-dialog') && !!q('.cw-dialog-scroll'), 12000)
  if (scenario === 'readability') {
    await waitFor(() => msgs().length >= 8, 15000)
    await sleep(420)
    result.hasNewUi = qa('.cw-md').length > 0
    result.initial = measureAll()
    result.scroll = scrollInfo()
    if (stop === 'report' || stop === 'xss' || stop === 'table') {
      if (stop === 'report') scrollToMsg(markdownOf('msg:c2') || msgRoot('msg:c2'))
      else if (stop === 'xss') scrollToMsg(markdownOf('msg:c3') || msgRoot('msg:c3'))
      else scrollToMsg(q('.cw-md-table') || msgRoot('msg:c2'))
      await sleep(380)
      result.stopView = scrollInfo()
      finish(result); return
    }
    if (stop === 'question') {
      scrollBottom(); await sleep(420)
      result.stopView = scrollInfo()
      result.options = optionsInfo(); result.layout = layoutInfo()
      finish(result); return
    }
    if (!result.hasNewUi) { finish(result); return }
    // historical messages stay formatted after a state refresh (same stored text, no resend)
    const refreshBtn = q('button[aria-label="刷新"]')
    if (refreshBtn) { refreshBtn.click(); await sleep(520) }
    result.afterRefresh = { mdCount: qa('.cw-md').length, report: reportInfo(), history: simpleInfo('msg:c6'), xss: xssInfo() }
    // wide
    const wideBtn = q('.cw-dialog-wide-toggle')
    if (wideBtn) { wideBtn.click(); await sleep(520) }
    result.wide = measureAll()
    if (stop === 'wide') { scrollBottom(); await sleep(360); finish(result); return }
    const fullBtn = q('.cw-dialog-full-toggle')
    if (fullBtn) { fullBtn.click(); await sleep(560) }
    result.fullscreen = measureAll()
    if (stop === 'fullscreen') { scrollBottom(); await sleep(360); finish(result); return }
    const exitBtn = q('.cw-dialog-full-toggle')
    if (exitBtn) { exitBtn.click(); await sleep(520) }
    const backWide = q('.cw-dialog-wide-toggle')
    if (backWide && backWide.getAttribute('aria-pressed') === 'true') { backWide.click(); await sleep(480) }
    result.backNormal = layoutInfo()
    // keyboard/focus + option click semantics (value text must be unchanged)
    const firstOpt = q('.cw-plan-question .cw-question-option') || q('.cw-plan-question .cw-actions button')
    let answerText = ''
    if (firstOpt) {
      firstOpt.focus()
      answerText = firstOpt.textContent || ''
      result.focus = { active: document.activeElement === firstOpt, tag: firstOpt.tagName, type: firstOpt.getAttribute('type') || '', tabIndex: firstOpt.tabIndex, ariaLabel: firstOpt.getAttribute('aria-label') || '' }
      firstOpt.click()
      await waitFor(() => !q('.cw-plan-question'), 3000)
      await sleep(420)
    }
    result.answer = { clickedText: answerText, calls: (window.__t23Calls || []).slice(), questionGone: !q('.cw-plan-question'), toasts: qa('.cw-toast').map(clean) }
    result.final = { msgCount: msgs().length, mdCount: qa('.cw-md').length }
  } else if (scenario === 'scroll') {
    await waitFor(() => msgs().length >= 70 && qa('.cw-md').length >= 15, 18000)
    await sleep(450)
    result.formattedCount = qa('.cw-md').length
    result.initial = scrollInfo(); result.initialAnchor = anchorState()
    const topToggle = () => [...document.querySelectorAll('button')].find(b => clean(b) === '收起管家' || clean(b) === '展开管家')
    const t1 = topToggle()
    if (t1) { t1.click(); await waitFor(() => !q('.cw-dialog-scroll')); await sleep(150); topToggle().click(); await waitFor(() => !!q('.cw-dialog-scroll')); await sleep(460) }
    result.reopenBottom = { ...scrollInfo(), anchor: anchorState() }
    const sc = q('.cw-dialog-scroll')
    sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * 0.42)
    sc.dispatchEvent(new Event('scroll', { bubbles: true }))
    await sleep(500)
    result.middle = { ...scrollInfo(), anchor: anchorState() }
    topToggle().click(); await waitFor(() => !q('.cw-dialog-scroll')); await sleep(150); topToggle().click(); await waitFor(() => !!q('.cw-dialog-scroll')); await sleep(500)
    result.reopenMiddle = { ...scrollInfo(), anchor: anchorState() }
    const beforeUp = { ...scrollInfo(), anchor: anchorState() }
    window.__t23Snap.project.chat.push({ id: 's-new-1', role: 'assistant', text: '# 最新追加汇报\\n\\n- **新消息到达**：正在上翻阅读历史时不应被强制拉到底部。\\n- 说明：可点击「有新消息」回到底部。', at: new Date().toISOString() })
    const rb = q('button[aria-label="刷新"]'); if (rb) rb.click()
    await waitFor(() => msgs().length >= 71, 9000); await sleep(520)
    result.newWhileUp = { ...scrollInfo(), anchor: anchorState(), before: beforeUp }
    if (stop === 'new') { finish(result); return }
    const jump = q('.cw-chat-jump'); if (jump) { jump.click(); await sleep(480) }
    result.afterJump = scrollInfo()
    window.__t23Snap.project.chat.push({ id: 's-new-2', role: 'assistant', text: '## 最新追加\\n\\n- **已到达底部**：新消息应自动跟随并显示在底部。', at: new Date().toISOString() })
    const rb2 = q('button[aria-label="刷新"]'); if (rb2) rb2.click()
    await waitFor(() => msgs().length >= 72, 9000); await sleep(540)
    result.newAtBottom = scrollInfo()
    result.mdAfter = qa('.cw-md').length
  } else {
    result.initial = measureAll()
  }
  finish(result)
}
run().catch(error => { const pre = document.getElementById('t23-result'); if (pre) pre.textContent = JSON.stringify({ scenario, stop, mode: ${JSON.stringify(mode)}, error: String(error && error.stack || error) }); document.title = 'T23_DONE' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-23/R-22 管家对话可读性修复 · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t23-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t23-result'); if (pre && !pre.textContent) { pre.textContent = JSON.stringify({ scenario: 'runtime-error', error: String(event.message || event.error), source: String(event.filename || ''), line: event.lineno || 0 }); document.title = 'T23_DONE'; } });</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    const snap = window.__t23Snap
    if (action === 'state') return ok({ ok: true, value: window.__t23Fresh() })
    if (action === 'pendingAlerts') return ok({ ok: true, value: { alerts: [], boxDirectory: snap.boxDirectory, pendingInputs: {} } })
    if (action === 'answerQuestion') {
      window.__t23Calls.push({ action: action, payload: body })
      const qq = snap.project.questions.find(x => x.id === body.questionId)
      if (qq) qq.status = 'answered'
      return ok({ ok: true, value: { questionId: body.questionId, answer: body.answer } })
    }
    if (action === 'ackAlert' || action === 'markAlertRead') {
      window.__t23Calls.push({ action: action, payload: body })
      return ok({ ok: true, value: {} })
    }
    return ok({ ok: true, value: {} })
  }
  if (u.includes('/dsh-windows-mcp/state')) return ok({ available: false, enabled: false })
  return ok({ ok: false, error: 'mock-only preview' }, 404)
}</script>
<script>${bundleCode}</script>
<script>${pageScript.replace(/<\/script/gi, '<\\/script')}</script>
</body></html>`
fs.writeFileSync(htmlPath, html, 'utf8')

function runEdge(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t23-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 180000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const results = {}
function runCase(name, { size, query, shot = true, budget = 30000 }) {
  if (process.env.T23_ONLY && !name.includes(process.env.T23_ONLY)) return
  const domRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--dump-dom', urlWith(query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t23-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[name] = { error: 'no t23-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; return }
  try { results[name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[name] = { error: 'bad JSON: ' + error.message } }
  if (shot) {
    const shotPath = path.join(evidenceDir, name + '.png')
    const shotRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--screenshot=' + shotPath, urlWith(query)])
    if (shotRes.error || !fs.existsSync(shotPath)) results[name].screenshotError = shotRes.error?.message || shotRes.stderr?.slice(-200) || 'missing'
  }
}

if (mode === 'before') {
  for (const w of [1024, 1440, 1920]) {
    runCase('baseline-readability-' + w, { size: w === 1920 ? '1920,1080' : w + ',900', query: 'scenario=readability&fixture=main', shot: w === 1440 })
  }
  runCase('baseline-report-1440', { size: '1440,900', query: 'scenario=readability&fixture=main&stop=report', shot: true, budget: 20000 })
  runCase('baseline-question-1440', { size: '1440,900', query: 'scenario=readability&fixture=main&stop=question', shot: true, budget: 20000 })
  runCase('baseline-question-1024', { size: '1024,900', query: 'scenario=readability&fixture=main&stop=question', shot: true, budget: 20000 })
  runCase('baseline-question-1920', { size: '1920,1080', query: 'scenario=readability&fixture=main&stop=question', shot: true, budget: 20000 })
} else {
  runCase('readability-1440', { size: '1440,900', query: 'scenario=readability&fixture=main', shot: false })
  runCase('readability-1024', { size: '1024,900', query: 'scenario=readability&fixture=main', shot: false })
  runCase('readability-1920', { size: '1920,1080', query: 'scenario=readability&fixture=main', shot: false })
  runCase('readability-report-1440', { size: '1440,900', query: 'scenario=readability&fixture=main&stop=report', shot: true, budget: 20000 })
  runCase('readability-report-1024', { size: '1024,900', query: 'scenario=readability&fixture=main&stop=report', shot: true, budget: 20000 })
  runCase('readability-report-1920', { size: '1920,1080', query: 'scenario=readability&fixture=main&stop=report', shot: true, budget: 20000 })
  runCase('readability-table-1440', { size: '1440,900', query: 'scenario=readability&fixture=main&stop=table', shot: true, budget: 20000 })
  runCase('readability-xss-1440', { size: '1440,900', query: 'scenario=readability&fixture=main&stop=xss', shot: true, budget: 20000 })
  runCase('readability-question-1440', { size: '1440,900', query: 'scenario=readability&fixture=main&stop=question', shot: true, budget: 20000 })
  runCase('readability-question-1024', { size: '1024,900', query: 'scenario=readability&fixture=main&stop=question', shot: true, budget: 20000 })
  runCase('readability-question-1920', { size: '1920,1080', query: 'scenario=readability&fixture=main&stop=question', shot: true, budget: 20000 })
  runCase('readability-wide-1440', { size: '1440,900', query: 'scenario=readability&fixture=main&stop=wide', shot: true, budget: 26000 })
  runCase('readability-fullscreen-1440', { size: '1440,900', query: 'scenario=readability&fixture=main&stop=fullscreen', shot: true, budget: 26000 })
  runCase('readability-scroll-1440', { size: '1440,900', query: 'scenario=scroll&fixture=scroll', shot: false, budget: 36000 })
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

if (mode === 'before') {
  let fail = 0
  for (const name of Object.keys(results)) {
    const r = results[name]
    if (!r || r.error) { console.log('MEASURE FAIL ' + name + ' — ' + ((r && r.error) || 'no result')); fail += 1; continue }
    const init = r.initial || {}
    const opt = init.options || {}
    const sug = (init.composer || {}).suggestions || {}
    const lay = r.layout || (init.layout || {})
    if (r.stop) {
      const o = r.options || {}
      console.log('BASELINE ' + name + '  stop=' + r.stop + '  options=' + (o.options || []).map(x => x.len + '字/' + x.w + 'x' + x.h + (x.fitsBox ? '' : ' OVERFLOW')).join(' | ') + '  boxOverflow=' + ((o.box || {}).overflow) + '  cardOverflow=' + o.cardOverflow)
    } else {
      console.log('BASELINE ' + name + '  md=' + init.mdCount + '  reportPresent=' + ((init.report || {}).present) + '  rawStars=' + ((init.report || {}).rawStars) + '  rawText=' + String((init.report || {}).rawText || '').slice(0, 90) + '  options=' + (opt.options || []).map(x => x.len + '字/' + x.w + 'x' + x.h + (x.fitsBox ? '' : ' OVERFLOW')).join(' | ') + '  boxOverflow=' + ((opt.box || {}).overflow) + '  cardOverflow=' + opt.cardOverflow + '  suggestionOverflow=' + sug.overflow + '  docOverflow=' + lay.docOverflow)
    }
  }
  console.log('\\n基线测量完成（' + (Object.keys(results).length - fail) + '/' + Object.keys(results).length + '）；仅记录改造前（4b2ec03）原始文本与长选项溢出/截图，不执行新 UI 断言。')
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
  process.exit(fail ? 1 : 0)
}

const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const LONG_ZH_EXPECTED = '方案 A：保留现有完整视图为默认展示，并在精简视图里优先确保已完成任务全部可访问；如果你希望默认就使用精简视图，请同时确认刷新后仍记住这个偏好，并接受历史任务卡片不再默认展示完整头像、标签与影响范围信息。'
const R = name => results[name] || {}
const mainR = R('readability-1440')
const init = mainR.initial || {}
const report = init.report || {}
const xss = init.xss || {}
const user = init.user || {}
const shortM = init.short || {}
const history = init.history || {}
const unclosed = init.unclosed || {}
const longMsg = init.longMsg || {}
const options = init.options || {}
const composer = init.composer || {}
const layout = init.layout || {}
const wideR = mainR.wide || {}
const fullR = mainR.fullscreen || {}

add('structured rendering: steward report shows real heading levels + bold/italic/strike + inline code + code block + ordered/unordered nested lists + quote + hr + table; raw ** / # / ``` markers are gone from the rendered text', (() => {
  if (report.present !== true) return false
  const headings = report.headings || []
  const lists = report.lists || []
  return headings.some(h => h.tag === 'H1' && h.text.includes('R-22 对话可读性修复')) && headings.some(h => h.tag === 'H2' && h.text.includes('一、总体结论')) && headings.some(h => h.tag === 'H2' && h.text.includes('二、完成清单')) && headings.some(h => h.tag === 'H3' && h.text.includes('2.1 回归结果')) && (report.strong || []).length >= 2 && (report.strong || []).some(t => t.includes('管家汇报结构化渲染')) && (report.em || []).some(t => t.includes('斜体补充说明')) && (report.strike || []).length >= 1 && (report.inlineCode || []).some(t => t.includes('client/chat-markdown.js')) && (report.inlineCode || []).some(t => t.includes('client/assets/avatars/anime/bk16-zhaoye.png')) && (report.codeblocks || []).length === 1 && (report.codeblocks[0] || {}).lang === 'js' && (report.codeblocks[0] || {}).text.includes('parseChatMarkdown') && (report.codeblocks || []).every(b => b.overflowX === false) && lists.some(l => l.tag === 'UL' && l.items >= 3) && lists.some(l => l.tag === 'OL' && l.items >= 2) && lists.some(l => l.nested === true) && lists.some(l => l.tag === 'OL' && l.nested === true) && (report.quotes || []).length >= 1 && (report.quotes || []).some(q => q.includes('迁移前请先查看')) && report.hrs >= 1 && (report.tables || []).length === 1 && report.tables[0].th.length === 3 && report.tables[0].rows >= 3 && report.rawStars <= 1 && !report.text.includes('**管家汇报') && !report.text.includes('**结构化') && !report.text.includes('**迁移') && report.rawHashHeading === false && report.rawFence === false && !report.text.includes('## 一、') && !report.text.includes('R-22 对话可读性修复 · 阶段汇报 #') && (report.text || '').includes('client/*.js') && (report.text || '').includes('src/**/*.js') && report.overflow === false
})() || false, JSON.stringify({ headings: (report.headings || []).map(h => h.tag + ':' + h.text), strong: report.strong, em: report.em, strike: report.strike, inlineCode: report.inlineCode, codeblocks: report.codeblocks, lists: report.lists, quotes: (report.quotes || []).map(q => q.slice(0, 40)), hrs: report.hrs, tables: report.tables && report.tables.map(t => ({ th: t.th, rows: t.rows })), rawStars: report.rawStars, rawFence: report.rawFence, text: (report.text || '').slice(0, 180) }))

add('structured rendering detail assertions: heading/bold/italic/list/code/quote/table/link counts match the fixture; paragraph & line breaks and nested ordered/unordered lists render; code block language label present', (() => {
  if (report.present !== true) return false
  const headings = report.headings || []
  const lists = report.lists || []
  const links = report.links || []
  return headings.length >= 4 && headings.filter(h => h.tag === 'H2').length >= 2 && (report.em || []).length >= 1 && (report.strike || []).length >= 1 && (report.inlineCode || []).length >= 3 && (report.codeblocks || []).length === 1 && lists.filter(l => l.tag === 'UL').length >= 2 && lists.filter(l => l.tag === 'OL').length >= 2 && lists.filter(l => l.nested).length >= 2 && (report.quotes || []).length >= 1 && report.hrs >= 1 && (report.tables || []).length === 1 && (report.tables[0].th || []).length === 3 && (report.tables[0].cells || []).some(c => c.includes('长选项换行')) && links.some(l => l.href === 'https://example.com/reports/T23?tab=readability&lang=zh-CN' && l.target === '_blank' && l.rel.includes('noopener') && l.rel.includes('noreferrer') && l.rel.includes('nofollow')) && links.some(l => l.href === 'mailto:steward@example.com' && l.rel.includes('noopener')) && (report.lists || []).filter(l => l.tag === 'UL').some(l => l.items === 3) && (report.boldCount || (report.strong || []).length) >= 2
})(), JSON.stringify({ headings: report.headings, links: report.links, tables: report.tables, lists: report.lists, counts: { strong: (report.strong || []).length, em: (report.em || []).length, code: (report.inlineCode || []).length, quotes: (report.quotes || []).length } }))

add('history / compatibility: stored historical steward messages render as Markdown on initial load and after a state refresh; a plain assistant message stays a simple paragraph; user messages keep raw pre-wrap text and are never parsed as Markdown', (() => {
  const afterRefresh = mainR.afterRefresh || {}
  const hr = afterRefresh.history || {}
  const rr = afterRefresh.report || {}
  return history.present === true && history.isMarkdown === true && history.heading >= 1 && history.strong >= 1 && history.text.includes('历史汇报（已存档）') && hr.present === true && hr.isMarkdown === true && hr.heading >= 1 && hr.strong >= 1 && afterRefresh.mdCount >= 6 && rr.present === true && (rr.headings || []).length >= 4 && shortM.present === true && shortM.isMarkdown === true && shortM.heading === 0 && shortM.strong === 0 && shortM.text.includes('收到，我会继续按计划推进。') && user.present === true && user.isMarkdown === false && user.rawBoldVisible === true && user.whiteSpace === 'pre-wrap' && user.mdCount === 0
})(), JSON.stringify({ history: { isMarkdown: history.isMarkdown, heading: history.heading, strong: history.strong }, afterRefresh: { mdCount: (mainR.afterRefresh || {}).mdCount, reportHeadings: ((mainR.afterRefresh || {}).report || {}).headings && ((mainR.afterRefresh || {}).report || {}).headings.length, history: (mainR.afterRefresh || {}).history }, short: { isMarkdown: shortM.isMarkdown, heading: shortM.heading, strong: shortM.strong, text: shortM.text }, user: { isMarkdown: user.isMarkdown, rawBoldVisible: user.rawBoldVisible, whiteSpace: user.whiteSpace } }))

add('XSS safety: raw HTML/script/img/event attributes in a message are shown as inert text (no script/img/svg/iframe/form elements, no on* attributes, window.__t23xss stays 0); dangerous link protocols (javascript:, data:) are blocked to plain text; only http/https/mailto become anchors with rel=noopener noreferrer nofollow', (() => {
  const anchors = xss.anchors || []
  const hrefs = xss.allAnchorHrefs || []
  return xss.present === true && xss.xssValue === 0 && (xss.dangerousElements || []).length === 0 && (xss.eventAttrs || []).length === 0 && xss.rawScriptVisible === true && xss.rawEventVisible === true && (xss.blocked || []).length >= 2 && (xss.blocked || []).some(t => t.includes('点我执行')) && (xss.blocked || []).some(t => t.includes('数据链接')) && anchors.some(a => a.href === 'https://example.com/docs?a=1&b=2' && a.target === '_blank' && a.rel.includes('noopener') && a.rel.includes('noreferrer') && a.rel.includes('nofollow')) && anchors.every(a => /^(https?:\/\/|mailto:)/i.test(a.href)) && hrefs.length > 0 && hrefs.every(h => /^(https?:\/\/|mailto:)/i.test(h)) && !hrefs.some(h => /^\s*javascript:/i.test(h) || /^\s*data:/i.test(h) || /^\s*vbscript:/i.test(h)) && xss.overflow === false
})(), JSON.stringify({ xssValue: xss.xssValue, dangerousElements: xss.dangerousElements, eventAttrs: xss.eventAttrs, rawScriptVisible: xss.rawScriptVisible, blocked: xss.blocked, anchors: xss.anchors, allAnchorHrefs: xss.allAnchorHrefs, overflow: xss.overflow }))

add('malformed / incomplete syntax degrades to readable text without crashing: unclosed bold/backtick/link stay literal; an unclosed code fence still renders as one code block; long 80-section report renders without horizontal overflow', (() => {
  return xss.present === true && xss.malformedVisible === true && unclosed.present === true && unclosed.isMarkdown === true && unclosed.codeblocks === 1 && unclosed.preText.includes('const unclosed = true') && unclosed.preText.includes('**not bold**') && unclosed.rawFence === false && longMsg.present === true && longMsg.isMarkdown === true && longMsg.heading >= 60 && longMsg.text.length > 5000 && (init.layout || {}).mdCount >= 6 && !(init.layout || {}).docOverflow
})(), JSON.stringify({ unclosed: { codeblocks: unclosed.codeblocks, pre: unclosed.preText, rawFence: unclosed.rawFence }, longMsg: { heading: longMsg.heading, chars: (longMsg.text || '').length }, malformedVisible: xss.malformedVisible, mdCount: (init.layout || {}).mdCount }))

add('long quick-choice options wrap inside the question card (1024/1440/1920 + wide + fullscreen): all 6 option buttons are real buttons with unchanged full option text; long Chinese/English/URL/unbroken options are multi-line and fit the options box & card; no horizontal overflow in options box/card/dialog/doc; short options stay compact and share a row', (() => {
  const opt = options || {}
  const longs = opt.long || []
  const shorts = opt.short || []
  const opt1 = opt.options || []
  return opt.present === true && opt.count === 6 && opt1.every(o => o.tag === 'BUTTON' && o.type === 'button' && o.disabled === false) && longs.length === 4 && longs.every(o => o.len >= 80 && o.whiteSpace !== 'nowrap' && o.lines >= 2 && o.fitsBox === true && o.fitsCard === true && o.overflowX === false) && longs[0].text.includes('方案 A：保留现有完整视图为默认展示') && longs[1].text.includes('Option B: keep the full-width Markdown report renderer') && longs[2].text.startsWith('https://example.com/reports') && longs[3].text.startsWith('CONFIRM_') && longs[3].len >= 140 && shorts.length === 2 && shorts.every(o => o.h <= 36 && o.fitsBox === true && o.fitsCard === true) && opt.shortSameRow === true && opt.box.overflow === false && opt.cardOverflow === false && opt.maxRight <= opt.cardRight + 1.5
})(), JSON.stringify({ count: options.count, box: options.box, cardOverflow: options.cardOverflow, long: options.long && options.long.map(o => ({ len: o.len, w: o.w, h: o.h, lines: o.lines, whiteSpace: o.whiteSpace, overflowWrap: o.overflowWrap, wordBreak: o.wordBreak, fitsBox: o.fitsBox, fitsCard: o.fitsCard, overflowX: o.overflowX })), short: options.short && options.short.map(o => ({ len: o.len, w: o.w, h: o.h, fitsBox: o.fitsBox })), shortSameRow: options.shortSameRow, maxRight: options.maxRight, cardRight: options.cardRight }))

add('quick choices + composer slots at other widths and dialog sizes: same wrap behavior at 1024 and 1920; 放大 (wide) and 全屏 (fullscreen) also keep option/composer buttons inside their containers, no dialog/content/doc horizontal overflow; composer long suggestion & tool buttons wrap instead of overflowing', (() => {
  const r1024 = R('readability-1024'), r1920 = R('readability-1920')
  const opt1024 = ((r1024.initial || {}).options || {}), opt1920 = ((r1920.initial || {}).options || {})
  const okOpts = o => o.present === true && o.count === 6 && (o.long || []).every(x => x.lines >= 2 && x.fitsBox === true && x.fitsCard === true && x.overflowX === false) && (o.short || []).every(x => x.h <= 36 && x.fitsBox === true) && o.box.overflow === false && o.cardOverflow === false && o.shortSameRow === true
  const slot = s => s.present === true && (s.buttons || []).length >= 1 && (s.buttons || []).every(b => b.fitsBox === true && b.fitsDialog === true && b.overflowX === false && b.whiteSpace !== 'nowrap') && (s.buttons || []).some(b => b.lines >= 2) && s.overflow === false
  const lay = x => x && x.docOverflow === false && x.scrollOverflow === false && x.contentOverflow === false && x.preOverflow === 0 && x.tableOverflow === 0 && x.mdOverflow === 0 && x.bubbleOverflow === 0 && x.questionOverflow === false && x.optionsBoxOverflow === false && x.slotOverflow === 0
  const cw = wideR.composer || {}, cf = fullR.composer || {}
  return okOpts(opt1024) && okOpts(opt1920) && slot(composer.suggestions || {}) && slot(composer.tools || {}) && lay(layout) && lay((mainR.backNormal || {})) && lay((wideR.layout || {})) && lay((fullR.layout || {})) && wideR.options && wideR.options.count === 6 && (wideR.options.long || []).every(x => x.fitsBox === true && x.fitsCard === true && x.lines >= 2) && wideR.options.box.overflow === false && fullR.options && fullR.options.count === 6 && (fullR.options.long || []).every(x => x.fitsBox === true && x.fitsCard === true) && fullR.options.box.overflow === false && slot(cw.suggestions || {}) && slot(cw.tools || {}) && slot(cf.suggestions || {}) && slot(cf.tools || {}) && wideR.layout && wideR.layout.size === 'wide' && fullR.layout && fullR.layout.size === 'fullscreen' && wideR.layout.overflowSafe !== false
})(), JSON.stringify({ opt1024: { count: (R('readability-1024').initial.options || {}).count, long: (((R('readability-1024').initial || {}).options || {}).long || []).map(o => ({ w: o.w, h: o.h, lines: o.lines, fitsBox: o.fitsBox })), box: (((R('readability-1024').initial || {}).options || {}).box), shortSameRow: ((R('readability-1024').initial || {}).options || {}).shortSameRow }, opt1920: { count: (R('readability-1920').initial.options || {}).count, long: (((R('readability-1920').initial || {}).options || {}).long || []).map(o => ({ w: o.w, h: o.h, lines: o.lines, fitsBox: o.fitsBox })), box: (((R('readability-1920').initial || {}).options || {}).box), shortSameRow: ((R('readability-1920').initial || {}).options || {}).shortSameRow }, composer: { suggestions: composer.suggestions, tools: composer.tools }, layout, wide: { layout: wideR.layout, options: wideR.options && { box: wideR.options.box, long: wideR.options.long.map(o => ({ fitsBox: o.fitsBox, fitsCard: o.fitsCard, lines: o.lines })) } }, fullscreen: { layout: fullR.layout, options: fullR.options && { box: fullR.options.box, long: fullR.options.long.map(o => ({ fitsBox: o.fitsBox, fitsCard: o.fitsCard, lines: o.lines })) } }, backNormal: mainR.backNormal }))

add('option interaction semantics unchanged: option button is a focusable native button, focusing works, clicking sends answerQuestion with the full original option text, question card is removed after answering, and no other RPC is triggered by rendering/formatting', (() => {
  const answer = mainR.answer || {}
  const call = (answer.calls || []).find(c => c.action === 'answerQuestion') || null
  return mainR.focus && mainR.focus.active === true && mainR.focus.tag === 'BUTTON' && mainR.focus.type === 'button' && mainR.focus.tabIndex >= 0 && call && call.payload.questionId === 'Q-23' && call.payload.answer === LONG_ZH_EXPECTED && answer.clickedText === LONG_ZH_EXPECTED && answer.questionGone === true && (answer.calls || []).length === 1
})(), JSON.stringify({ focus: mainR.focus, clickedLen: ((mainR.answer || {}).clickedText || '').length, calls: (mainR.answer || {}).calls && mainR.answer.calls.map(c => ({ action: c.action, questionId: c.payload && c.payload.questionId, answerLen: c.payload && c.payload.answer && c.payload.answer.length, answerHead: c.payload && c.payload.answer && c.payload.answer.slice(0, 24) })), questionGone: (mainR.answer || {}).questionGone }))

const scrollR = R('readability-scroll-1440')
const sInit = scrollR.initial || {}, sReopenBottom = scrollR.reopenBottom || {}, sMiddle = scrollR.middle || {}, sReopenMid = scrollR.reopenMiddle || {}, sNewUp = scrollR.newWhileUp || {}, sAfterJump = scrollR.afterJump || {}, sNewBottom = scrollR.newAtBottom || {}
add('T-13 scroll regression with taller formatted messages: opens at the bottom (latest visible); collapse/reopen at bottom stays bottom; mid-history collapse/reopen restores the same anchor/offset (not top); a new markdown message while reading history is NOT yanked bottom and shows 有新消息; jump returns to bottom; a new message at bottom auto-follows; no horizontal overflow', (() => {
  const near = (a, b, tol) => a != null && b != null && Math.abs(a - b) <= tol
  return scrollR.formattedCount >= 15 && sInit.present === true && sInit.atBottom === true && sInit.lastVisible === true && sInit.scrollOverflowX === false && sInit.contentOverflowX === false && sReopenBottom.atBottom === true && sReopenBottom.lastVisible === true && sReopenBottom.scrollTop > 0 && sMiddle.atBottom === false && sMiddle.anchor && sMiddle.anchor.key && sReopenMid.atBottom === false && sReopenMid.anchor && sReopenMid.anchor.key === sMiddle.anchor.key && near(sReopenMid.anchor.offset, sMiddle.anchor.offset, 6) && near(sReopenMid.scrollTop, sMiddle.scrollTop, 16) && sNewUp.atBottom === false && near(sNewUp.scrollTop, sReopenMid.scrollTop, 6) && near((sNewUp.anchor || {}).offset, ((sNewUp.before || {}).anchor || {}).offset, 6) && sNewUp.jump && sNewUp.jump.visible === true && sNewUp.jump.hasNew === true && sNewUp.jump.text.includes('有新消息') && sAfterJump.atBottom === true && sAfterJump.lastVisible === true && (!sAfterJump.jump || sAfterJump.jump.visible === false) && sNewBottom.atBottom === true && sNewBottom.lastVisible === true && (!sNewBottom.jump || sNewBottom.jump.visible === false) && sNewBottom.mdCount >= 24 && scrollR.mdAfter >= 24
})(), JSON.stringify({ formattedCount: scrollR.formattedCount, initial: { top: sInit.scrollTop, max: sInit.max, atBottom: sInit.atBottom, lastVisible: sInit.lastVisible, count: sInit.count }, reopenBottom: { top: sReopenBottom.scrollTop, atBottom: sReopenBottom.atBottom, lastVisible: sReopenBottom.lastVisible }, middle: { top: sMiddle.scrollTop, anchor: sMiddle.anchor }, reopenMid: { top: sReopenMid.scrollTop, anchor: sReopenMid.anchor }, newWhileUp: { top: sNewUp.scrollTop, before: (sNewUp.before || {}).scrollTop, anchor: sNewUp.anchor, jump: sNewUp.jump }, afterJump: { atBottom: sAfterJump.atBottom, lastVisible: sAfterJump.lastVisible, jump: sAfterJump.jump }, newAtBottom: { atBottom: sNewBottom.atBottom, lastVisible: sNewBottom.lastVisible, jump: sNewBottom.jump, mdCount: sNewBottom.mdCount }, mdAfter: scrollR.mdAfter }))

add('no runtime errors / screenshots written', [...Object.values(results)].every(r => !r.error), Object.entries(results).filter(([, r]) => r.error).map(([n, r]) => n + ': ' + r.error).join('; '))

let fail = 0
for (const check of checks) { console.log((check.ok ? 'PASS' : 'FAIL') + '  ' + check.name + (check.ok ? '' : ' — ' + (check.detail || ''))); if (!check.ok) fail += 1 }
console.log('\\n结果：' + (checks.length - fail) + '/' + checks.length + ' 通过')
console.log('截图：' + Object.keys(results).filter(n => fs.existsSync(path.join(evidenceDir, n + '.png'))).map(n => n + '.png').join(', '))
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
