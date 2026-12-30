#!/usr/bin/env node
/**
 * R-12 / T-7 — real Workbench preview for the anime employee avatar library.
 * Real Workbench/Avatar/team-ui.jsx + real styles.js; stubs only RPC/state with
 * a mutable fixture. Verifies: built-in DEFAULT avatars are the bundled 128px
 * anime PNGs (data URLs, no external paths) across team strip / task cards /
 * plan / roster / task detail; custom preset + uploaded avatars stay unchanged;
 * a broken image falls back to the old inline SVG portrait; fixed avatar boxes
 * never resize. Component-level preview only; no DSH state or P-15 data touched.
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
const evidenceDir = path.join(root, 'docs/evidence/t7')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'anime-avatar-preview.html')
const resultPath = path.join(evidenceDir, 'anime-avatar-preview-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t7-preview-'))
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const params = new URLSearchParams(location.search)
const custom = params.get('custom') === '1'
window.__t7Calls = []
const now = Date.now()
const iso = offset => new Date(now + offset * 86400000).toISOString()
const dateOnly = offset => new Date(now + offset * 86400000).toISOString().slice(0, 10)
const UPLOAD_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3V0AAAAABJRU5ErkJggg=='
const emptyLedger = { schemaVersion: 1, responsibilities: '', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] }
const boxDefs = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', responsibilities: '宿主/引擎', scopePaths: ['host/engine.js'], status: 'running', currentTaskId: 'T-1', currentTaskTitle: '任务卡头像检查' },
  { id: 'BX-2', name: '提示词优化', responsibilities: '提示词', scopePaths: ['prompt-presets/'], status: 'idle' },
  { id: 'BX-3', name: '对话框提示词', responsibilities: '对话框', scopePaths: ['client/main.jsx'], status: 'idle' },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', responsibilities: 'UI 设计', scopePaths: ['client/styles.js'], status: 'idle' },
  { id: 'BX-9', name: '测试协作框', responsibilities: '新协作框（未知 ID）', scopePaths: ['docs/'], status: 'idle' },
]
const boxes = boxDefs.map((def, i) => ({
  ...def, sessionId: 's-' + def.id.toLowerCase(), expertId: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, ledger: emptyLedger,
})) 
if (custom) {
  // Existing custom avatars must stay exactly as they are (preset ids + uploaded URL).
  Object.assign(boxes[1], { identity: { avatarKind: 'preset', presetId: 'preset-2', jobTitle: '提示词调律师' }, avatar: { kind: 'preset', presetId: 'preset-2' } })
  Object.assign(boxes[2], { identity: { avatarKind: 'preset', presetId: 'preset-6', jobTitle: '对话设计师' }, avatar: { kind: 'preset', presetId: 'preset-6' } })
  Object.assign(boxes[3], { identity: { avatarKind: 'upload', presetId: '', jobTitle: '界面设计师', imageRef: { id: 'av-fixture', url: UPLOAD_URL, mediaType: 'image/png', bytes: 68 } }, avatar: { kind: 'upload', url: UPLOAD_URL } })
}
const baseTask = { priority: 'P1', dependencies: [], tags: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0, offPeakPausedAt: null, offPeakResumeAt: null, offPeakResumeCount: 0, requirementId: 'R-12', description: 'T-7 头像预览', acceptanceCriteria: ['可验证'], deadline: dateOnly(3), milestoneId: null, milestoneName: '' }
const tasks = [
  { ...baseTask, id: 'T-1', title: '任务卡头像检查（BX-1 阿构 → BK-5 砚舟）', boxId: 'BX-1', boxName: boxes[0].name, status: 'running', priority: 'P0' },
  { ...baseTask, id: 'T-2', title: '自定义预设头像保持（BX-2）', boxId: 'BX-2', boxName: boxes[1].name, status: 'todo' },
  { ...baseTask, id: 'T-3', title: '自定义预设头像保持（BX-3）', boxId: 'BX-3', boxName: boxes[2].name, status: 'review' },
  { ...baseTask, id: 'T-4', title: '上传头像保持（BX-4，仅 custom 场景）', boxId: 'BX-4', boxName: boxes[3].name, status: 'done' },
  { ...baseTask, id: 'T-5', title: '未知协作框稳定回退（BX-9 → 哈希池）', boxId: 'BX-9', boxName: boxes[4].name, status: 'ready' },
]
const plan = {
  id: 'PL-7', requirementId: 'R-12', status: 'pending', summary: '头像素材与呈现：方案卡/任务卡/团队条/名册统一使用动漫员工头像。', updatedAt: iso(0),
  tasks: [
    { key: 'pt-1', title: '统一默认头像素材与映射', description: '内置头像改为动漫员工素材', acceptanceCriteria: ['16 枚素材按映射使用'], boxId: 'BX-1', priority: 'P1', dependsOn: [], tags: [], touches: ['client/team-ui.jsx'], deadline: dateOnly(4), milestone: '体验优化' },
    { key: 'pt-2', title: '自定义头像与回退回归', description: '保留 preset/upload', acceptanceCriteria: ['自定义头像不变'], boxId: 'BX-4', priority: 'P2', dependsOn: ['pt-1'], tags: [], touches: ['client/identity.js'], deadline: dateOnly(5), milestone: '体验优化' },
  ],
}
const project = {
  id: 'P-17', name: '动漫头像验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-17', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台',
  config: { vcs: { enabled: false, integrationBranch: 'steward/integration', prStrategy: 'perRequirement', prTarget: 'main', verifyCommand: '', worktreeCleanup: 'keep', worktreeBaseDir: '' }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, steward: { provider: 'deepseek', model: 'deepseek-chat', persona: '', permissionPreset: 'default', canWriteProjectFiles: false }, retry: { max: 3 }, patrol: { intervalSec: 60 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, board: { hiddenColumns: [], sortBy: 'priority' } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones: [{ id: 'M-1', projectId: 'P-17', name: '体验优化', description: '', dueDate: dateOnly(9), startAt: null, autonomyStoppedAt: null, offPeak: false, autonomyStatus: 'disabled', autonomyActive: false, autonomyReached: false, autonomyReason: 'no_start_at', offPeakActive: false, offPeakPhase: 'peak', offPeakPausedTaskCount: 0 }],
  requirements: [{ id: 'R-12', title: '协作框内置头像替换为动漫风员工头像', status: 'in_progress' }],
  plans: [plan], questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat: [], autonomyAudit: [], createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
window.__t7Snap = {
  now: iso(0),
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: 5, running: 1, paused: 0, review: 1, blocked: 0, done: 1, draft: 1 }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · 动漫头像验收工程' }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: false, items: [] }, boxDirectory, pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
}
function freshSnap() {
  const s = window.__t7Snap
  const p = s.project
  window.__t7Snap = { ...s, project: { ...p, boxes: [...p.boxes], tasks: [...p.tasks], plans: p.plans.map(x => ({ ...x, tasks: x.tasks.map(t => ({ ...t })) })) } }
  return window.__t7Snap
}
window.__t7FreshSnap = freshSnap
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
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
async function goTab(label) { const btn = qa('.cw-tabs .cw-tab, .cw-tabs button').find(b => clean(b).includes(label)); if (!btn) throw new Error('tab missing ' + label); btn.click(); await sleep(240) }
async function waitImages() {
  await waitFor(() => qa('img.cw-avatar-anime-img').every(img => img.complete && img.naturalWidth > 0) && qa('.cw-avatar').length > 0)
  await sleep(120)
}
function avatarRecord(a) {
  const img = a.querySelector('img.cw-avatar-anime-img')
  const anyImg = a.querySelector('img.cw-avatar-img')
  const frame = a.querySelector('.cw-avatar-frame')
  const svg = a.querySelector('svg.cw-avatar-svg')
  const rect = a.getBoundingClientRect()
  return {
    key: a.getAttribute('data-avatar-key') || '', kind: a.getAttribute('data-avatar-kind') || '', anime: a.getAttribute('data-avatar-anime') || '',
    def: a.getAttribute('data-avatar-default') || '', preset: a.getAttribute('data-avatar-preset') || '',
    sizeAttr: Number(a.getAttribute('data-avatar-size') || 0),
    hasAnimeImg: !!img, hasAnyImg: !!anyImg, hasSvg: !!svg,
    imgPrefix: anyImg ? String(anyImg.getAttribute('src') || '').slice(0, 30) : '',
    naturalWidth: img ? img.naturalWidth : (anyImg ? anyImg.naturalWidth : null), naturalHeight: img ? img.naturalHeight : (anyImg ? anyImg.naturalHeight : null),
    complete: img ? img.complete : (anyImg ? anyImg.complete : null),
    slotW: Math.round(rect.width), slotH: Math.round(rect.height),
    imgFit: anyImg ? getComputedStyle(anyImg).objectFit : '',
    frameOverflow: frame ? getComputedStyle(frame).overflow : '', frameRadius: frame ? getComputedStyle(frame).borderRadius : '',
    label: a.getAttribute('aria-label') || '', role: a.getAttribute('role') || '',
  }
}
const avatarsIn = sel => qa(sel + ' .cw-avatar').map(avatarRecord)
function stripRecord() { return qa('.cw-team-strip .cw-strip-chip').map(chip => ({ member: chip.getAttribute('data-member'), avatar: chip.querySelector('.cw-avatar') ? avatarRecord(chip.querySelector('.cw-avatar')) : null })) }
function cardRecord() { return qa('.cw-card[data-task-id]').map(card => ({ id: card.getAttribute('data-task-id'), avatars: [...card.querySelectorAll('.cw-avatar')].map(avatarRecord) })) }
function planRecord() { return qa('.cw-dialog .cw-plan .cw-avatar').map(avatarRecord) }
function rosterRecord() { return qa('.cw-member-card').map(card => ({ boxId: card.getAttribute('data-box-id'), avatar: card.querySelector('.cw-avatar') ? avatarRecord(card.querySelector('.cw-avatar')) : null })) }
function overflowRecord() { return { docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth } }
async function run() {
  const result = { scenario, custom: params.get('custom') === '1', width: innerWidth, height: innerHeight }
  await waitFor(() => !!q('.cw-top'))
  if (scenario === 'board') {
    await waitImages()
    result.strip = stripRecord()
    result.cards = cardRecord()
    result.plan = planRecord()
    result.all = qa('.cw-avatar').map(avatarRecord)
    result.overflow = overflowRecord()
  } else if (scenario === 'roster') {
    await goTab('协作框')
    await waitImages()
    result.roster = rosterRecord()
    result.overflow = overflowRecord()
  } else if (scenario === 'custom') {
    await waitImages()
    result.strip = stripRecord()
    result.cards = cardRecord()
    result.plan = planRecord()
    await goTab('协作框')
    await waitImages()
    result.roster = rosterRecord()
    result.overflow = overflowRecord()
  } else if (scenario === 'detail') {
    await waitFor(() => !!q('.cw-card[data-task-id="T-1"]'))
    q('.cw-card[data-task-id="T-1"]').click()
    await waitFor(() => !!q('.cw-modal-mask .cw-modal'))
    await waitImages()
    result.modalAvatars = qa('.cw-modal-mask .cw-avatar').map(avatarRecord)
    result.modalTitle = clean(q('.cw-modal-mask .cw-modal-head'))
  } else if (scenario === 'fallback') {
    await waitImages()
    result.before = { steward: avatarRecord(q('.cw-avatar[data-avatar-key="steward"]')), strip: stripRecord() }
    const img = q('.cw-avatar[data-avatar-key="steward"] img.cw-avatar-anime-img')
    if (!img) throw new Error('steward anime img missing')
    img.src = 'data:image/png;base64,AAAA'
    const ok = await waitFor(() => !!q('.cw-avatar[data-avatar-key="steward"][data-avatar-default="svg-fallback"]'))
    await sleep(150)
    result.fallbackReached = ok
    result.after = { steward: avatarRecord(q('.cw-avatar[data-avatar-key="steward"]')), strip: stripRecord(), othersStillAnime: qa('.cw-avatar[data-avatar-default="anime"]').length }
  }
  const pre = document.getElementById('t7-result'); pre.textContent = JSON.stringify(result); document.title = 'T7_DONE'
}
run().catch(error => { const pre = document.getElementById('t7-result'); pre.textContent = JSON.stringify({ scenario, error: String(error && error.stack || error) }); document.title = 'T7_DONE' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-7/R-12 动漫员工头像 · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t7-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t7-result'); if (pre && !pre.textContent) { pre.textContent = JSON.stringify({ scenario: 'runtime-error', error: String(event.message || event.error), source: String(event.filename || ''), line: event.lineno || 0 }); document.title = 'T7_DONE'; } });</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    if (action === 'state') return ok({ ok: true, value: window.__t7FreshSnap() })
    if (action === 'pendingAlerts') return ok({ ok: true, value: { alerts: [], boxDirectory: window.__t7Snap.boxDirectory, pendingInputs: window.__t7Snap.pendingInputs } })
    if (action === 'taskDetail') {
      const project = window.__t7Snap.project
      const task = project.tasks.find(t => t.id === body.taskId)
      if (!task) return ok({ ok: false, error: '任务不存在' }, 404)
      const box = project.boxes.find(b => b.id === task.boxId) || null
      return ok({ ok: true, value: { task, events: [], artifacts: [], dependencies: [], successors: [], requirement: null, box, questions: [], milestones: project.milestones.map(m => ({ ...m })), autonomyAudit: [], gates: project.config.gates } })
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t7-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 48 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const cases = [
  { name: 'anime-avatar-board-default-1440', size: '1440,1000', query: 'scenario=board' },
  { name: 'anime-avatar-roster-default-1440', size: '1440,1000', query: 'scenario=roster' },
  { name: 'anime-avatar-custom-1440', size: '1440,1000', query: 'scenario=custom&custom=1' },
  { name: 'anime-avatar-detail-1440', size: '1440,1000', query: 'scenario=detail' },
  { name: 'anime-avatar-fallback-1440', size: '1440,1000', query: 'scenario=fallback' },
  { name: 'anime-avatar-board-1024', size: '1024,900', query: 'scenario=board' },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t7-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t7-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
  if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))
const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const board = results['anime-avatar-board-default-1440'] || {}
const roster = results['anime-avatar-roster-default-1440'] || {}
const custom = results['anime-avatar-custom-1440'] || {}
const detail = results['anime-avatar-detail-1440'] || {}
const fallback = results['anime-avatar-fallback-1440'] || {}
const narrow = results['anime-avatar-board-1024'] || {}
const ALL_ANIME = [
  ['steward', 'bk1'], ['bx1', 'bk5'], ['bx2', 'bk2'], ['bx3', 'bk3'], ['bx4', 'bk4'], ['fallback', 'bk7'],
]
const isAnime = (a, key, animeKey, size) => a && a.key === key && a.kind === 'derived' && a.anime === animeKey && a.def === 'anime' && a.hasAnimeImg && !a.hasSvg && a.imgPrefix.startsWith('data:image/png;base64,iVBORw0') && a.naturalWidth === 128 && a.naturalHeight === 128 && a.complete === true && a.imgFit === 'cover' && a.frameOverflow === 'hidden' && a.frameRadius === '12px' && a.role === 'img' && /·/.test(a.label) && (size ? a.sizeAttr === size && Math.abs(a.slotW - size) <= 1 && Math.abs(a.slotH - size) <= 1 : true)
add('default board: team strip shows steward 阿衡→bk1, 阿构 BX-1→bk5, 知微 BX-2→bk2, 言溪 BX-3→bk3, 绘野 BX-4→bk4, unknown BX-9→哈希池 bk7, all as inline 128px PNG data-URL <img> (no old SVG)', (() => {
  const strip = board.strip || []
  const by = id => (strip.find(x => x.member === id) || {}).avatar || null
  return strip.length === 6 && isAnime(by('steward'), 'steward', 'bk1', 28) && isAnime(by('BX-1'), 'bx1', 'bk5', 28) && isAnime(by('BX-2'), 'bx2', 'bk2', 28) && isAnime(by('BX-3'), 'bx3', 'bk3', 28) && isAnime(by('BX-4'), 'bx4', 'bk4', 28) && isAnime(by('BX-9'), 'fallback', 'bk7', 28)
})(), JSON.stringify({ strip: board.strip }))
add('default board: task cards use anime default avatars (BX-1→bk5, BX-2→bk2, BX-3→bk3, BX-4→bk4, BX-9→bk7) and every avatar in the view is an anime <img> with no derived SVG left', (() => {
  const cards = board.cards || []
  const first = id => (cards.find(c => c.id === id) || {}).avatars || []
  const all = board.all || []
  return cards.length === 5 && first('T-1').some(a => isAnime(a, 'bx1', 'bk5', 20)) && first('T-2').some(a => isAnime(a, 'bx2', 'bk2', 20)) && first('T-3').some(a => isAnime(a, 'bx3', 'bk3', 20)) && first('T-4').some(a => isAnime(a, 'bx4', 'bk4', 20)) && first('T-5').some(a => isAnime(a, 'fallback', 'bk7', 20)) && all.length >= 15 && all.every(a => a.hasAnimeImg && !a.hasSvg && a.def === 'anime' && a.imgPrefix.startsWith('data:image/png;base64,iVBORw0') && a.naturalWidth === 128 && a.slotW === a.sizeAttr && a.slotH === a.sizeAttr && a.imgFit === 'cover')
})(), JSON.stringify({ cards: board.cards, allErrors: (board.all || []).filter(a => a.hasSvg || !a.hasAnimeImg || a.naturalWidth !== 128 || a.slotW !== a.sizeAttr || a.imgFit !== 'cover') }))
add('default board: dock plan editor + overview chips show anime avatars (BX-1→bk5, BX-4→bk4, steward→bk1) at 16/20/24px sizes without distortion', (() => {
  const plan = board.plan || []
  return plan.length >= 4 && plan.some(a => isAnime(a, 'bx1', 'bk5', 16)) && plan.some(a => isAnime(a, 'bx4', 'bk4', 16)) && plan.some(a => isAnime(a, 'steward', 'bk1', 20) || isAnime(a, 'steward', 'bk1', 24)) && plan.every(a => a.hasAnimeImg && !a.hasSvg && a.naturalWidth === 128 && a.slotW === a.sizeAttr && a.slotH === a.sizeAttr && a.imgFit === 'cover')
})(), JSON.stringify({ plan: (board.plan || []).map(a => ({ key: a.key, anime: a.anime, size: a.sizeAttr, slot: a.slotW, hasSvg: a.hasSvg, fit: a.imgFit })) }))
add('default roster: member cards (56px) use the anime avatars for all five boxes incl. unknown BX-9→bk7, names/roles preserved', (() => {
  const rows = roster.roster || []
  const by = id => (rows.find(x => x.boxId === id) || {}).avatar || null
  return rows.length === 5 && isAnime(by('BX-1'), 'bx1', 'bk5', 56) && isAnime(by('BX-2'), 'bx2', 'bk2', 56) && isAnime(by('BX-3'), 'bx3', 'bk3', 56) && isAnime(by('BX-4'), 'bx4', 'bk4', 56) && isAnime(by('BX-9'), 'fallback', 'bk7', 56)
})(), JSON.stringify({ roster: roster.roster }))
add('custom avatars preserved: preset-2/preset-6 keep inline SVG presets and uploaded avatar keeps its <img>; derived members still use anime defaults', (() => {
  const strip = custom.strip || []
  const by = id => (strip.find(x => x.member === id) || {}).avatar || null
  const rosterRows = custom.roster || []
  const rb = id => (rosterRows.find(x => x.boxId === id) || {}).avatar || null
  const preset2 = by('BX-2'), preset6 = by('BX-3'), upload = by('BX-4')
  const okPreset = a => a && a.kind === 'preset' && a.hasSvg && !a.hasAnimeImg && a.preset === 'preset-2'
  const okPreset6 = a => a && a.kind === 'preset' && a.hasSvg && !a.hasAnimeImg && a.preset === 'preset-6'
  const okUpload = a => a && a.kind === 'upload' && a.hasAnyImg && !a.hasAnimeImg && !a.hasSvg && a.imgPrefix.startsWith('data:image/png;base64,iVBORw0') && a.complete === true
  return okPreset(preset2) && okPreset6(preset6) && okUpload(upload) && isAnime(by('steward'), 'steward', 'bk1', 28) && isAnime(by('BX-1'), 'bx1', 'bk5', 28) && isAnime(by('BX-9'), 'fallback', 'bk7', 28) && okPreset(rb('BX-2')) && okPreset6(rb('BX-3')) && okUpload(rb('BX-4')) && isAnime(rb('BX-1'), 'bx1', 'bk5', 56) && isAnime(rb('BX-9'), 'fallback', 'bk7', 56) && (custom.cards || []).find(c => c.id === 'T-2').avatars.some(a => a.kind === 'preset' && a.preset === 'preset-2' && a.hasSvg) && (custom.cards || []).find(c => c.id === 'T-4').avatars.some(a => a.kind === 'upload' && a.hasAnyImg && !a.hasAnimeImg) && (custom.plan || []).every(a => a.kind !== 'derived' || a.hasAnimeImg)
})(), JSON.stringify({ strip: custom.strip, roster: custom.roster, cards: custom.cards }))
add('task detail modal uses the anime avatar for BX-1 (bk5) with unchanged aria label', (() => {
  const modal = detail.modalAvatars || []
  return modal.length >= 1 && modal.some(a => isAnime(a, 'bx1', 'bk5', 24) || isAnime(a, 'bx1', 'bk5', 28) || isAnime(a, 'bx1', 'bk5', 32) || isAnime(a, 'bx1', 'bk5', 16)) && modal.every(a => a.hasAnimeImg && !a.hasSvg && a.naturalWidth === 128)
})(), JSON.stringify({ modal: detail.modalAvatars, title: detail.modalTitle }))
add('image load failure falls back to the old inline SVG portrait without blanking or resizing; other avatars stay anime', (() => {
  const before = fallback.before && fallback.before.steward
  const after = fallback.after && fallback.after.steward
  const stripAfter = fallback.after && fallback.after.strip || []
  const others = stripAfter.filter(x => x.member !== 'steward').map(x => x.avatar)
  return fallback.fallbackReached === true && before && before.def === 'anime' && before.hasAnimeImg === true && after && after.def === 'svg-fallback' && after.hasSvg === true && after.hasAnimeImg === false && after.kind === 'derived' && after.slotW === after.sizeAttr && after.slotH === after.sizeAttr && after.sizeAttr === before.sizeAttr && after.label && others.length === 5 && others.every(a => a && a.def === 'anime' && a.hasAnimeImg && !a.hasSvg) && fallback.after.othersStillAnime >= 5
})(), JSON.stringify({ before: fallback.before && fallback.before.steward, after: fallback.after && fallback.after.steward, reached: fallback.fallbackReached, others: (fallback.after && fallback.after.othersStillAnime) }))
add('1024 narrow: no document horizontal overflow; every avatar keeps its fixed size slot with a loaded 128px image', (() => {
  const all = narrow.all || []
  return narrow.width >= 900 && narrow.width <= 1024 && narrow.overflow && narrow.overflow.docScroll <= narrow.overflow.docClient + 1 && all.length >= 15 && all.every(a => a.hasAnimeImg && a.naturalWidth === 128 && a.slotW === a.sizeAttr && a.slotH === a.sizeAttr && a.imgFit === 'cover' && !a.hasSvg)
})(), JSON.stringify({ width: narrow.width, overflow: narrow.overflow, bad: (narrow.all || []).filter(a => !a.hasAnimeImg || a.naturalWidth !== 128 || a.slotW !== a.sizeAttr) }))
add('no runtime errors / screenshots written', Object.values(results).every(r => !r.error && !r.screenshotError), Object.entries(results).filter(([, r]) => r.error || r.screenshotError).map(([n, r]) => n + ': ' + (r.error || r.screenshotError)).join('; '))
let fail = 0
for (const check of checks) { console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`); if (!check.ok) fail += 1 }
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
