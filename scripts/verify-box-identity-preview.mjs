#!/usr/bin/env node
/**
 * T-46 — real production Workbench preview for box identity editing.
 *
 * Bundles REAL client/main.jsx `Workbench` + styles.js with React 18 from the DSH
 * checkout; stubs only RPC/state/upload with a deterministic in-page fixture and
 * mutable snapshot. Headless Edge; component-level preview, NOT the running DSH
 * workbench; it touches no DSH state / P-3 files.
 *
 * Scenarios: roster, bind-modal-preset, bind, bind-modal-upload, bind-upload,
 * edit-sync, edit-upload, edit-clear.
 * Outputs: docs/evidence/t46/identity-preview.html, identity-preview-result.json,
 * identity-*.png.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = path.resolve(import.meta.dirname, '..')
const require = createRequire(import.meta.url)
const dshRoot = process.env.DSH_CHECKOUT || 'D:/dsh-0.2.2-rc.5'
const edgePath = process.env.EDGE_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p))
if (!edgePath) { console.error('msedge.exe not found; set EDGE_PATH'); process.exit(1) }
const evidenceDir = path.join(root, 'docs/evidence/t46')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'identity-preview.html')
const resultPath = path.join(evidenceDir, 'identity-preview-result.json')

// A 96x96 warm portrait-ish PNG used as the mocked upload / stored upload avatar.
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i]
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0)
  const t = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
  return Buffer.concat([len, t, data, crc])
}
function makeAvatarPng() {
  const w = 96, h = 96
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y += 1) {
    raw[y * (w * 4 + 1)] = 0
    for (let x = 0; x < w; x += 1) {
      const o = y * (w * 4 + 1) + 1 + x * 4
      raw[o] = Math.round(40 + 190 * (x / w))
      raw[o + 1] = Math.round(70 + 120 * (y / h))
      raw[o + 2] = Math.round(150 - 80 * (x / w))
      raw[o + 3] = 255
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)),
  ])
  return 'data:image/png;base64,' + png.toString('base64')
}
const AVATAR_DATA_URL = makeAvatarPng()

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t46-preview-'))

const emptyIdentity = "{ avatarKind: '', presetId: '', imageRef: null, jobTitle: '', jobTitleSource: 'derived', hasCustomAvatar: false, hasCustomJobTitle: false, avatarFallbackReason: 'no_custom', avatar: { kind: 'derived' } }"
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const now = Date.now()
const day = 86400000
const iso = offset => new Date(now + offset * day).toISOString()
const dateOnly = offset => new Date(now + offset * day).toISOString().slice(0, 10)
const AVATAR_URL = ${JSON.stringify(AVATAR_DATA_URL)}
window.__t46AvatarDataUrl = AVATAR_URL
window.__t46Calls = []
window.__t46Uploads = []
window.__t46UploadedRefs = {}
window.__t46Seq = 0

const emptyLedger = { schemaVersion: 1, responsibilities: '', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] }
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '负责工作台宿主、引擎与身份接口。', scopePaths: ['host/engine.js', 'tests/'], expertId: '', currentTaskId: 'T-1', currentTaskTitle: '实现身份编辑接口对接', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', responsibilities: '负责提示词调优与回归。', scopePaths: ['prompt-presets/'], expertId: '', currentTaskId: 'T-2', currentTaskTitle: '编写身份文案回归', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'running',
    identity: { avatarKind: 'preset', presetId: 'preset-2', imageRef: null, jobTitle: '提示词架构师', jobTitleSource: 'custom', hasCustomAvatar: true, hasCustomJobTitle: true, avatarFallbackReason: '', avatar: { kind: 'preset', presetId: 'preset-2' } },
    avatar: { kind: 'preset', presetId: 'preset-2' } },
  { id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', responsibilities: '负责对话框文案与管家规则。', scopePaths: ['client/main.jsx'], expertId: '', currentTaskId: 'T-4', currentTaskTitle: '核对身份同步', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', responsibilities: '负责工作台 UI 设计与预览。', scopePaths: ['client/main.jsx', 'client/styles.js', 'docs/'], expertId: '', currentTaskId: 'T-3', currentTaskTitle: '完成身份编辑 UI', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle',
    identity: { avatarKind: 'upload', presetId: '', imageRef: { id: 'av-fixture', mediaType: 'image/png', bytes: 512, sha256: 'fixture', url: AVATAR_URL }, jobTitle: '首席界面设计师', jobTitleSource: 'custom', hasCustomAvatar: true, hasCustomJobTitle: true, avatarFallbackReason: '', avatar: { kind: 'upload', id: 'av-fixture', url: AVATAR_URL, mediaType: 'image/png', bytes: 512, sha256: 'fixture' } },
    avatar: { kind: 'upload', id: 'av-fixture', url: AVATAR_URL, mediaType: 'image/png', bytes: 512, sha256: 'fixture' } },
]
const tasks = [
  { id: 'T-1', title: '实现身份编辑接口对接', description: '对接 T-45 的 bindBox / updateBox identity 字段。', acceptanceCriteria: ['可保存'], boxId: 'BX-1', boxName: boxes[0].name, priority: 'P1', status: 'todo', requirementId: 'R-46', milestones: [], milestoneId: null, tags: ['身份'], deadline: dateOnly(2), dependencies: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false },
  { id: 'T-2', title: '编写身份文案回归', description: '覆盖预设/上传/职位。', acceptanceCriteria: ['测试通过'], boxId: 'BX-2', boxName: boxes[1].name, priority: 'P1', status: 'running', requirementId: 'R-46', milestoneId: null, tags: ['测试'], deadline: dateOnly(3), dependencies: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false },
  { id: 'T-3', title: '完成身份编辑 UI', description: '预设头像库 + 上传 + 职位。', acceptanceCriteria: ['预览通过'], boxId: 'BX-4', boxName: boxes[3].name, priority: 'P1', status: 'done', requirementId: 'R-46', milestoneId: null, tags: ['UI'], deadline: null, dependencies: [], touches: [], createdAt: iso(-5), updatedAt: iso(-1), completedAt: iso(-1), autoAccepted: false },
  { id: 'T-4', title: '核对身份同步', description: '名册/任务卡/方案卡/R-5 同步。', acceptanceCriteria: ['一致'], boxId: 'BX-3', boxName: boxes[2].name, priority: 'P2', status: 'review', requirementId: 'R-46', milestoneId: null, tags: [], deadline: null, dependencies: [], touches: [], createdAt: iso(-4), updatedAt: iso(-1), autoAccepted: false },
]
const project = {
  id: 'P-46', name: '身份编辑验收工程', workspaceDir: 'D:/DSH work/plugin creat', workspaceId: 'ws-46', repoRoot: 'D:/DSH work/plugin creat/dsh-collab-workbench',
  config: { vcs: { enabled: false }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, board: { hiddenColumns: [] }, retry: { max: 3 }, stall: { timeoutMin: 30 } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones: [],
  requirements: [{ id: 'R-46', title: '新增协作框入口与身份编辑 UI', status: 'in_progress' }],
  plans: [{
    id: 'PL-46', requirementId: 'R-46', status: 'pending', summary: '分工方案：新增协作框身份入口与编辑，保留既有分工。', updatedAt: iso(0),
    tasks: [
      { key: 'pt-1', title: '身份编辑入口与预览', description: '新增/编辑入口共用身份编辑器。', acceptanceCriteria: ['预设/上传/职位可用'], boxId: 'BX-1', priority: 'P1', dependsOn: [], tags: ['身份'], touches: ['client/main.jsx'], deadline: dateOnly(4) },
      { key: 'pt-2', title: '上传与预览细节', description: '上传错误提示、替换与移除。', acceptanceCriteria: ['上传预览正常'], boxId: 'BX-4', priority: 'P2', dependsOn: ['pt-1'], tags: ['UI'], touches: ['client/styles.js'], deadline: dateOnly(5) },
    ],
  }],
  questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat: [],
  createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
const pendingInputs = { 's-bx1': ['approval'] }
const workspaceSessions = [
  { sessionId: 's-steward', title: '管家 · 身份编辑验收工程', isSteward: true, bound: true },
  ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name, bound: true })),
  { sessionId: 's-new', title: '数据面板新会话', bound: false },
]
const snap = {
  now: iso(0),
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: 4, running: 1, review: 1, blocked: 0, done: 1, draft: 2 }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions, experts: { available: false, items: [] }, boxDirectory, pendingInputs,
  boxDirectoryNoIdentity: true,
}
window.__t46Snap = snap
window.__t46Boxes0 = boxes
const root = createRoot(document.getElementById('root'))
root.render(<Workbench openSession={() => {}} uploadFile={async () => null} renderSlot={() => null} getSessionStatusStore={() => null} />)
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
const pageStyle = `html,body{margin:0;padding:0;height:100%;background:#0B0C10;color:#F4F1EB;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}#root{height:100%}`
const pageScript = `
const params = new URLSearchParams(location.search)
const scenario = params.get('scenario') || 'roster'
const AVATAR_URL = ${JSON.stringify(AVATAR_DATA_URL)}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = sel => document.querySelector(sel)
const qa = sel => [...document.querySelectorAll(sel)]
async function waitFor(fn, timeout) {
  const limit = timeout || 9000
  const start = Date.now()
  while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(80) }
  return false
}
function json(value, status) { const s = status || 200; return { ok: s >= 200 && s < 300, status: s, json: async () => value } }
function dataUrlToFile(dataUrl, name) {
  const bin = atob(dataUrl.split(',')[1])
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return new File([bytes], name, { type: 'image/png' })
}
function makeCorruptFile() { return new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], 'corrupt.png', { type: 'image/png' }) }
function makeGifFile() { return new File([new Uint8Array([71, 73, 70, 56, 57, 97])], 'anim.gif', { type: 'image/gif' }) }
function makeBigFile() { return new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' }) }

// ---- mutable mock host ------------------------------------------------------
function emptyStoredIdentity() { return { avatarKind: '', presetId: '', imageRef: null, jobTitle: '' } }
function buildIdentity(input) {
  const src = input && typeof input === 'object' ? input : {}
  const title = Array.from(String(src.jobTitle || '').trim()).slice(0, 40).join('')
  let avatar = { kind: 'derived' }
  let avatarKind = ''
  let presetId = ''
  let imageRef = null
  if (src.avatarKind === 'preset' && src.presetId) {
    avatarKind = 'preset'; presetId = src.presetId
    avatar = { kind: 'preset', presetId: src.presetId }
  } else if (src.avatarKind === 'upload' && src.imageRef && src.imageRef.id) {
    const saved = window.__t46UploadedRefs[src.imageRef.id]
    const url = (saved && saved.url) || AVATAR_URL
    const mediaType = (saved && saved.mediaType) || src.imageRef.mediaType || 'image/png'
    const bytes = (saved && saved.bytes) || Number(src.imageRef.bytes) || 0
    const sha256 = (saved && saved.sha256) || src.imageRef.sha256 || ''
    avatarKind = 'upload'; imageRef = { id: src.imageRef.id, mediaType, bytes, sha256, url }
    avatar = { kind: 'upload', id: src.imageRef.id, url, mediaType, bytes, sha256 }
  }
  return {
    identity: { avatarKind, presetId, imageRef, jobTitle: title, jobTitleSource: title ? 'custom' : 'derived', hasCustomAvatar: Boolean(avatarKind), hasCustomJobTitle: Boolean(title), avatarFallbackReason: avatarKind ? '' : 'no_custom', avatar },
    avatar,
  }
}
function applyMockIdentity(box, input) { const r = buildIdentity(input); box.identity = r.identity; box.avatar = r.avatar }
function nextBoxId() {
  const nums = window.__t46Snap.project.boxes.map(b => Number(String(b.id).replace(/^BX-/, '')) || 0)
  return 'BX-' + ((nums.length ? Math.max(...nums) : 0) + 1)
}
window.fetch = async function (url, options) {
  const u = String(url || '')
  const opts = options || {}
  let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  if (u.includes('/api/collab-workbench/box-avatar/upload')) {
    const file = opts.body
    window.__t46Uploads.push({ name: file && file.name, type: file && file.type, size: file && file.size, contentType: opts.headers && (opts.headers['content-type'] || opts.headers['Content-Type']) })
    if (file && /corrupt/i.test(file.name || '')) return json({ ok: false, code: 'AVATAR_CORRUPT', error: '头像文件已损坏或不是有效的 PNG/JPG/WebP 图片' }, 400)
    const seq = (window.__t46Seq += 1)
    const id = 'av-mock' + seq
    const mediaType = (file && file.type) || 'image/png'
    const saved = { url: AVATAR_URL, mediaType, bytes: (file && file.size) || 0, sha256: 'mocksha' + seq }
    window.__t46UploadedRefs[id] = saved
    return json({ ok: true, imageRef: { id, mediaType, bytes: saved.bytes, sha256: saved.sha256 }, avatarUrl: AVATAR_URL }, 200)
  }
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    if (action === 'state') return json({ ok: true, value: window.__t46Snap })
    if (action === 'pendingAlerts') return json({ ok: true, value: { alerts: [], boxDirectory: window.__t46Snap.boxDirectory, pendingInputs: window.__t46Snap.pendingInputs } })
    if (action === 'bindBox') {
      window.__t46Calls.push({ action, payload: body })
      const project = window.__t46Snap.project
      const id = nextBoxId()
      const box = { id, name: body.name, responsibilities: body.responsibilities, scopePaths: body.scopePaths || [], sessionId: body.sessionId, expertId: body.expertId || '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: false, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '', updatedAt: new Date().toISOString(), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } }
      applyMockIdentity(box, body.identity || null)
      project.boxes = [...project.boxes, box]
      window.__t46Snap = { ...window.__t46Snap, project: { ...project, boxes: project.boxes }, boxDirectory: [...window.__t46Snap.boxDirectory, { projectId: project.id, projectName: project.name, boxId: id, boxName: box.name, sessionId: box.sessionId, unbound: false, paused: false, live: true, archived: false }] }
      return json({ ok: true, value: { boxId: id } })
    }
    if (action === 'updateBox') {
      window.__t46Calls.push({ action, payload: body })
      const project = window.__t46Snap.project
      const box = project.boxes.find(b => b.id === body.boxId)
      if (!box) return json({ ok: false, error: '协作框不存在' }, 404)
      const patch = body.patch || {}
      if ('name' in patch) box.name = patch.name
      if ('responsibilities' in patch) box.responsibilities = patch.responsibilities
      if ('scopePaths' in patch) box.scopePaths = patch.scopePaths
      if ('identity' in patch) applyMockIdentity(box, patch.identity)
      window.__t46Snap = { ...window.__t46Snap, project: { ...project, boxes: [...project.boxes] } }
      return json({ ok: true, value: { boxId: box.id } })
    }
    if (action === 'taskDetail') {
      const project = window.__t46Snap.project
      const task = project.tasks.find(t => t.id === body.taskId)
      if (!task) return json({ ok: false, error: '任务不存在' }, 404)
      const box = project.boxes.find(b => b.id === task.boxId) || null
      const requirement = project.requirements.find(r => r.id === task.requirementId) || null
      return json({ ok: true, value: { task, events: [], artifacts: [], dependencies: [], successors: [], requirement, box } })
    }
    return json({ ok: true, value: {} })
  }
  if (u.includes('/dsh-windows-mcp/state')) return json({ available: false, enabled: false })
  return json({ ok: false, error: 'mock-only preview' }, 404)
}

// ---- page helpers ----------------------------------------------------------
const setterOf = el => Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype, 'value').set
function setNative(el, value) {
  if (!el) throw new Error('setNative: element missing')
  setterOf(el).call(el, value)
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
}
async function goTab(label) {
  const btn = qa('.cw-tabs .cw-tab, .cw-tabs button').find(b => clean(b).includes(label))
  if (!btn) throw new Error('tab missing: ' + label)
  btn.click(); await sleep(220)
}
async function waitModal() { await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160) }
async function closeModal() {
  const btn = q('.cw-modal-mask button[aria-label="关闭"]') || qa('.cw-modal-foot button').find(b => clean(b) === '取消')
  if (btn) btn.click()
  await waitFor(() => !q('.cw-modal-mask')); await sleep(160)
}
function fillBasics(modal, name, duty) {
  const selects = [...modal.querySelectorAll('select')]
  const sessionSel = selects[0]
  const opt = [...sessionSel.options].find(o => o.value === 's-new') || [...sessionSel.options].find(o => o.value)
  if (opt) setNative(sessionSel, opt.value)
  const nameInput = modal.querySelector('input[placeholder^="例如：服务器"]')
  setNative(nameInput, name)
  const dutyInput = modal.querySelector('textarea[placeholder="该协作框长期负责什么"]')
  setNative(dutyInput, duty)
}
function jobTitleInput(scope) { return (scope || document).querySelector('.cw-identity-editor input[placeholder="例如：系统工程师"]') }
async function pickFile(modal, file) {
  const input = modal.querySelector('.cw-identity-editor input[type="file"]')
  const dt = new DataTransfer(); dt.items.add(file)
  input.files = dt.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await sleep(120)
}
async function waitPreview(modal) { await waitFor(() => !!modal.querySelector('.cw-identity-upload-thumb img')); await sleep(120) }
async function waitError(modal, text) { await waitFor(() => { const e = modal.querySelector('.cw-form-error'); return !!e && clean(e).includes(text) }); await sleep(100) }
function modalState(modal) {
  const editor = modal.querySelector('.cw-identity-editor')
  const options = [...editor.querySelectorAll('.cw-avatar-option')]
  const uploadThumb = editor.querySelector('.cw-identity-upload-thumb')
  const titleInput = jobTitleInput(editor)
  return {
    title: clean(modal.querySelector('.cw-modal-head')),
    editor: !!editor,
    options: options.length,
    presetOptions: options.filter(o => o.getAttribute('data-preset-id')).length,
    optionNames: options.map(o => clean(o.querySelector('.cw-avatar-option-name'))),
    optionTitles: options.map(o => o.getAttribute('title') || ''),
    selectedCount: options.filter(o => o.classList.contains('active') && o.getAttribute('aria-pressed') === 'true').length,
    selectedPreset: options.filter(o => o.classList.contains('active')).map(o => o.getAttribute('data-preset-id') || 'derived'),
    checks: editor.querySelectorAll('.cw-avatar-option-check').length,
    previewImg: uploadThumb.querySelector('img') ? { src: uploadThumb.querySelector('img').getAttribute('src') || '', alt: uploadThumb.querySelector('img').getAttribute('alt') || '' } : null,
    previewText: editor.querySelector('.cw-identity-preview') ? clean(editor.querySelector('.cw-identity-preview')) : '',
    jobTitle: titleInput ? titleInput.value : '',
    jobTitlePlaceholder: titleInput ? titleInput.getAttribute('placeholder') : '',
    counter: titleInput && titleInput.parentElement ? clean(titleInput.parentElement.querySelector('.cw-hint')) : '',
    error: editor.querySelector('.cw-form-error') ? clean(editor.querySelector('.cw-form-error')) : '',
    uploadLabel: clean(editor.querySelector('.cw-identity-file-label')),
    uploadInputAccept: editor.querySelector('input[type="file"]') ? editor.querySelector('input[type="file"]').getAttribute('accept') : '',
    removeBtn: !!btnByText(editor, '移除头像'),
    derivedActive: options.some(o => o.getAttribute('data-preset-id') === null && o.classList.contains('active')),
  }
}
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
function cardMeasure() {
  return [...document.querySelectorAll('.cw-member-card')].map(card => ({
    boxId: card.getAttribute('data-box-id'), text: clean(card),
    role: clean(card.querySelector('.cw-member-role')), name: clean(card.querySelector('.cw-member-name')),
    avatarKind: card.querySelector('.cw-avatar')?.getAttribute('data-avatar-kind') || '',
    preset: card.querySelector('.cw-avatar')?.getAttribute('data-avatar-preset') || '',
    avatarImg: card.querySelector('.cw-avatar-img') ? (card.querySelector('.cw-avatar-img').getAttribute('src') || '') : '',
  }))
}
function pageState() {
  const strip = q('.cw-team-strip')
  const banner = q('.cw-approval-banner')
  const overview = q('.cw-plan-overview')
  const cards = cardMeasure()
  return {
    cards,
    byId: Object.fromEntries(cards.map(c => [c.boxId, c])),
    stripText: clean(strip),
    stripKinds: [...(strip ? strip.querySelectorAll('.cw-avatar') : [])].map(a => a.getAttribute('data-avatar-kind')),
    stripPresets: [...(strip ? strip.querySelectorAll('.cw-avatar') : [])].map(a => a.getAttribute('data-avatar-preset') || ''),
    bannerText: clean(banner),
    bannerKinds: [...(banner ? banner.querySelectorAll('.cw-avatar') : [])].map(a => a.getAttribute('data-avatar-kind')),
    bannerPresets: [...(banner ? banner.querySelectorAll('.cw-avatar') : [])].map(a => a.getAttribute('data-avatar-preset') || ''),
    overviewText: clean(overview),
    dockText: clean(q('.cw-dialog')),
    modal: q('.cw-modal-mask') ? modalState(q('.cw-modal-mask')) : null,
  }
}
function taskCard() {
  const card = q('.cw-card[data-task-id="T-1"]')
  return card ? { text: clean(card), role: clean(card.querySelector('.cw-identity-role')), avatarKind: card.querySelector('.cw-avatar')?.getAttribute('data-avatar-kind') || '', preset: card.querySelector('.cw-avatar')?.getAttribute('data-avatar-preset') || '', html: card.querySelector('.cw-avatar-img') ? (card.querySelector('.cw-avatar-img').getAttribute('src') || '') : '' } : null
}
async function openEdit(boxId) {
  await goTab('协作框')
  const card = q('.cw-member-card[data-box-id="' + boxId + '"]')
  if (!card) throw new Error('member card missing: ' + boxId)
  const btn = btnByText(card, '编辑分工')
  if (!btn) throw new Error('edit button missing: ' + boxId)
  btn.click(); await waitModal()
}
async function saveModal() {
  const modal = q('.cw-modal-mask')
  const btn = [...modal.querySelectorAll('.cw-modal-foot button')].find(b => b.classList.contains('cw-btn-primary'))
  btn.click()
  await waitFor(() => !q('.cw-modal-mask')); await sleep(320)
}
async function run() {
  const result = { scenario, width: innerWidth, height: innerHeight, calls: [], uploads: [] }
  await waitFor(() => !!q('.cw-top'))
  if (scenario === 'roster') {
    await goTab('协作框')
    result.initial = pageState()
    await goTab('任务板')
    result.board = pageState()
    await goTab('协作框')
  } else if (scenario === 'bind-modal-preset' || scenario === 'bind-modal-upload' || scenario === 'bind' || scenario === 'bind-upload') {
    await goTab('协作框')
    const addBtn = btnByText(document, '新增协作框')
    addBtn.click(); await waitModal()
    const modal = q('.cw-modal-mask')
    fillBasics(modal, '数据面板协作框', '负责数据面板与身份展示回归。')
    await sleep(120)
    if (scenario === 'bind-modal-preset') {
      modal.querySelector('.cw-avatar-option[data-preset-id="preset-3"]').click(); await sleep(120)
      setNative(jobTitleInput(modal), '界面视觉工程师'); await sleep(120)
      result.modal = modalState(modal)
    } else if (scenario === 'bind-modal-upload') {
      await pickFile(modal, dataUrlToFile(AVATAR_URL, 'panel.png'))
      await waitPreview(modal)
      result.modal = modalState(modal)
    } else if (scenario === 'bind') {
      await pickFile(modal, makeGifFile()); await waitError(modal, '仅支持 PNG/JPG/WebP')
      result.invalidType = modalState(modal)
      await pickFile(modal, makeBigFile()); await waitError(modal, '不能超过 2MB')
      result.invalidSize = modalState(modal)
      modal.querySelector('.cw-avatar-option[data-preset-id="preset-3"]').click(); await sleep(120)
      setNative(jobTitleInput(modal), '界面视觉工程师'); await sleep(120)
      result.beforeBind = modalState(modal)
      await saveModal()
      result.afterBind = pageState()
    } else if (scenario === 'bind-upload') {
      await pickFile(modal, makeCorruptFile()); await waitError(modal, '已损坏')
      result.corruptError = modalState(modal)
      await pickFile(modal, dataUrlToFile(AVATAR_URL, 'panel.png')); await waitPreview(modal)
      result.afterUpload = modalState(modal)
      await pickFile(modal, dataUrlToFile(AVATAR_URL, 'panel-2.png')); await waitPreview(modal)
      result.afterReplace = modalState(modal)
      btnByText(modal, '移除头像').click(); await sleep(180)
      result.afterRemove = modalState(modal)
      await pickFile(modal, dataUrlToFile(AVATAR_URL, 'panel-3.png')); await waitPreview(modal)
      setNative(jobTitleInput(modal), '视觉平台工程师'); await sleep(120)
      result.beforeBind = modalState(modal)
      await saveModal()
      result.afterBind = pageState()
    }
  } else if (scenario === 'edit-sync') {
    await openEdit('BX-1')
    const modal = q('.cw-modal-mask')
    result.modalBefore = modalState(modal)
    modal.querySelector('.cw-avatar-option[data-preset-id="preset-6"]').click(); await sleep(120)
    setNative(jobTitleInput(modal), '平台系统架构师'); await sleep(120)
    result.modalEdited = modalState(modal)
    await saveModal()
    result.rosterAfter = pageState()
    await goTab('任务板')
    result.board = { card: taskCard(), stripText: clean(q('.cw-team-strip')), bannerText: clean(q('.cw-approval-banner')), overviewText: clean(q('.cw-plan-overview')), dockText: clean(q('.cw-dialog')), cardPresets: [...document.querySelectorAll('.cw-card[data-task-id="T-1"] .cw-avatar')].map(a => a.getAttribute('data-avatar-preset') || ''), bannerPresets: [...document.querySelectorAll('.cw-approval-banner .cw-avatar')].map(a => a.getAttribute('data-avatar-preset') || ''), teamStripPresets: [...document.querySelectorAll('.cw-team-strip .cw-avatar')].map(a => a.getAttribute('data-avatar-preset') || '') }
    q('.cw-card[data-task-id="T-1"]').click()
    await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(260)
    result.taskDetail = { text: clean(q('.cw-modal-mask')), presets: [...document.querySelectorAll('.cw-modal-mask .cw-avatar')].map(a => a.getAttribute('data-avatar-preset') || ''), title: q('.cw-modal-mask .cw-modal-head') ? clean(q('.cw-modal-mask .cw-modal-head')) : '' }
    await closeModal()
    await goTab('任务板')
    result.finalTab = 'board'
  } else if (scenario === 'edit-upload') {
    await openEdit('BX-1')
    const modal = q('.cw-modal-mask')
    await pickFile(modal, dataUrlToFile(AVATAR_URL, 'interface.png')); await waitPreview(modal)
    result.modalUploaded = modalState(modal)
    setNative(jobTitleInput(modal), '接口体验工程师'); await sleep(120)
    await saveModal()
    await goTab('协作框')
    result.rosterAfter = pageState()
  } else if (scenario === 'edit-clear') {
    await openEdit('BX-2')
    const modal = q('.cw-modal-mask')
    result.modalBefore = modalState(modal)
    btnByText(modal, '默认派生').click(); await sleep(120)
    setNative(jobTitleInput(modal), ''); await sleep(120)
    result.modalCleared = modalState(modal)
    await saveModal()
    await goTab('协作框')
    result.rosterAfter = pageState()
    await goTab('任务板')
    result.boardAfter = pageState()
    await goTab('协作框')
  }
  result.calls = window.__t46Calls || []
  result.uploads = window.__t46Uploads || []
  result.uploadSeq = window.__t46Seq || 0
  const pre = document.getElementById('t46-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T46_DONE'
}
run().catch(error => {
  const pre = document.getElementById('t46-result')
  pre.textContent = JSON.stringify({ scenario, error: String(error && error.stack || error) })
  document.title = 'T46_DONE'
})
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>T-46 协作框身份编辑 · 真实 Workbench 组件预览</title>
  <style>${pageStyle}</style>
</head>
<body>
  <div id="root"></div>
  <pre id="t46-result" style="display:none"></pre>
  <script>${bundleCode}</script>
  <script>${pageScript}</script>
</body>
</html>`
fs.writeFileSync(htmlPath, html, 'utf8')

function runEdge(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t46-edge-'))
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
  { name: 'identity-roster-initial-1440', size: '1440,1000', query: 'scenario=roster' },
  { name: 'identity-bind-modal-preset-1440', size: '1440,1000', query: 'scenario=bind-modal-preset' },
  { name: 'identity-bind-modal-upload-1440', size: '1440,1000', query: 'scenario=bind-modal-upload' },
  { name: 'identity-roster-after-create-preset-1440', size: '1440,1000', query: 'scenario=bind' },
  { name: 'identity-roster-after-create-upload-1440', size: '1440,1000', query: 'scenario=bind-upload' },
  { name: 'identity-edit-sync-board-1440', size: '1440,1000', query: 'scenario=edit-sync' },
  { name: 'identity-roster-after-edit-upload-1440', size: '1440,1000', query: 'scenario=edit-upload' },
  { name: 'identity-roster-after-clear-1440', size: '1440,1000', query: 'scenario=edit-clear' },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t46-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t46-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) }
  catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
  if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) {
    results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
  }
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const initial = (results['identity-roster-initial-1440'] || {}).initial || {}
const modalPreset = (results['identity-bind-modal-preset-1440'] || {}).modal || {}
const modalUpload = (results['identity-bind-modal-upload-1440'] || {}).modal || {}
const bindRes = results['identity-roster-after-create-preset-1440'] || {}
const bindUpload = results['identity-roster-after-create-upload-1440'] || {}
const editSync = results['identity-edit-sync-board-1440'] || {}
const editUpload = results['identity-roster-after-edit-upload-1440'] || {}
const editClear = results['identity-roster-after-clear-1440'] || {}

const initialBoard = (results['identity-roster-initial-1440'] || {}).board || {}
add('initial fixture: custom preset (BX-2) + upload avatar (BX-4) + derived (BX-1) visible in roster/team strip/plan overview', initial.byId && initial.byId['BX-2'] && initial.byId['BX-2'].avatarKind === 'preset' && initial.byId['BX-2'].preset === 'preset-2' && initial.byId['BX-2'].role === '提示词架构师' && initial.byId['BX-4'] && initial.byId['BX-4'].avatarKind === 'upload' && initial.byId['BX-4'].avatarImg.startsWith('data:image/png') && initial.byId['BX-4'].role === '首席界面设计师' && initial.byId['BX-1'] && initial.byId['BX-1'].avatarKind === 'derived' && initial.byId['BX-1'].role === '系统工程师' && initialBoard.stripText && initialBoard.stripText.includes('提示词架构师') && initialBoard.stripText.includes('首席界面设计师') && initialBoard.stripPresets.includes('preset-2') && initialBoard.stripKinds.includes('upload') && initialBoard.overviewText.includes('首席界面设计师') && initialBoard.overviewText.includes('系统工程师'), JSON.stringify({ cards: initial.cards, strip: initialBoard.stripText, overview: initialBoard.overviewText }))
add('bind modal preset picker: default-derived + 8 presets, one selected, active/aria-pressed state, hover name+description, job title input/counter/preview', modalPreset.editor && modalPreset.presetOptions === 8 && modalPreset.options === 9 && modalPreset.selectedCount === 1 && modalPreset.selectedPreset && modalPreset.selectedPreset[0] === 'preset-3' && modalPreset.checks === 1 && ['暖阳', '青杉', '绯樱', '星屿', '墨羽', '金穗', '青柠', '澜心'].every(n => modalPreset.optionNames.includes(n)) && modalPreset.optionTitles.filter(t => t.includes('工牌')).length === 8 && modalPreset.optionTitles.some(t => t.includes('暖阳') && t.includes('暖橘工牌')) && modalPreset.jobTitle === '界面视觉工程师' && modalPreset.jobTitlePlaceholder === '例如：系统工程师' && String(modalPreset.counter).includes('7/40') && modalPreset.previewText.includes('界面视觉工程师') && modalPreset.uploadInputAccept.includes('image/png') && modalPreset.uploadInputAccept.includes('image/webp') && modalPreset.derivedActive === false, JSON.stringify(modalPreset))
add('bind upload modal: local preview appears after valid selection before saving; no error; upload called once', modalUpload.previewImg && modalUpload.previewImg.src && modalUpload.previewImg.src.startsWith('data:image/png') && !modalUpload.error && modalUpload.selectedPreset && modalUpload.selectedPreset.length === 0 && modalUpload.derivedActive === false && modalUpload.uploadLabel.includes('更换图片') && modalUpload.removeBtn === true && (results['identity-bind-modal-upload-1440'].uploads || []).length === 1, JSON.stringify({ modal: { preview: !!modalUpload.previewImg, error: modalUpload.error, label: modalUpload.uploadLabel, remove: modalUpload.removeBtn }, uploads: (results['identity-bind-modal-upload-1440'] || {}).uploads }))
add('create with preset: invalid type + >2MB show explicit errors, do not block, no upload request; bindBox payload.identity preset + jobTitle; roster immediately shows BX-5 preset-3/custom role', bindRes.invalidType && bindRes.invalidType.error.includes('仅支持 PNG/JPG/WebP 头像图片') && bindRes.invalidType.selectedPreset && bindRes.invalidType.selectedPreset[0] === 'derived' && bindRes.invalidSize && bindRes.invalidSize.error.includes('头像图片不能超过 2MB') && bindRes.beforeBind && bindRes.beforeBind.selectedPreset[0] === 'preset-3' && bindRes.beforeBind.jobTitle === '界面视觉工程师' && (bindRes.uploads || []).length === 0 && (bindRes.calls || []).some(c => c.action === 'bindBox' && c.payload.identity && c.payload.identity.avatarKind === 'preset' && c.payload.identity.presetId === 'preset-3' && c.payload.identity.jobTitle === '界面视觉工程师') && bindRes.afterBind && bindRes.afterBind.byId['BX-5'] && bindRes.afterBind.byId['BX-5'].avatarKind === 'preset' && bindRes.afterBind.byId['BX-5'].preset === 'preset-3' && bindRes.afterBind.byId['BX-5'].role === '界面视觉工程师', JSON.stringify({ invalidType: bindRes.invalidType && bindRes.invalidType.error, invalidSize: bindRes.invalidSize && bindRes.invalidSize.error, uploads: bindRes.uploads, calls: (bindRes.calls || []).map(c => c.action), card: bindRes.afterBind && bindRes.afterBind.byId['BX-5'] }))
add('create with upload: corrupt server error shown then valid preview, replace, remove, re-upload; bindBox payload.identity upload; roster shows image + role', bindUpload.corruptError && bindUpload.corruptError.error.includes('头像文件已损坏') && bindUpload.afterUpload && bindUpload.afterUpload.previewImg && bindUpload.afterUpload.previewImg.src.startsWith('data:image/png') && bindUpload.afterReplace && bindUpload.afterReplace.previewImg && bindUpload.afterReplace.previewImg.src.startsWith('data:image/png') && bindUpload.afterRemove && !bindUpload.afterRemove.previewImg && bindUpload.afterRemove.derivedActive === true && bindUpload.beforeBind && bindUpload.beforeBind.previewImg && bindUpload.beforeBind.selectedPreset.length === 0 && bindUpload.beforeBind.derivedActive === false && bindUpload.beforeBind.jobTitle === '视觉平台工程师' && (bindUpload.uploads || []).length === 4 && (bindUpload.calls || []).some(c => c.action === 'bindBox' && c.payload.identity && c.payload.identity.avatarKind === 'upload' && /^av-mock/.test(c.payload.identity.imageRef && c.payload.identity.imageRef.id || '') && c.payload.identity.jobTitle === '视觉平台工程师') && bindUpload.afterBind && bindUpload.afterBind.byId['BX-5'] && bindUpload.afterBind.byId['BX-5'].avatarKind === 'upload' && bindUpload.afterBind.byId['BX-5'].avatarImg.startsWith('data:image/png') && bindUpload.afterBind.byId['BX-5'].role === '视觉平台工程师', JSON.stringify({ corrupt: bindUpload.corruptError && bindUpload.corruptError.error, remove: bindUpload.afterRemove && bindUpload.afterRemove.previewImg, uploads: bindUpload.uploads, calls: (bindUpload.calls || []).map(c => c.action), card: bindUpload.afterBind && bindUpload.afterBind.byId['BX-5'] }))
add('edit BX-1 (preset-6 + custom job title): updateBox payload + roster/team strip/R-5 banner/plan overview/task card/task detail all reflect custom identity', (editSync.calls || []).some(c => c.action === 'updateBox' && c.payload.boxId === 'BX-1' && c.payload.patch.identity && c.payload.patch.identity.avatarKind === 'preset' && c.payload.patch.identity.presetId === 'preset-6' && c.payload.patch.identity.jobTitle === '平台系统架构师') && editSync.rosterAfter && editSync.rosterAfter.byId['BX-1'] && editSync.rosterAfter.byId['BX-1'].role === '平台系统架构师' && editSync.rosterAfter.byId['BX-1'].avatarKind === 'preset' && editSync.rosterAfter.byId['BX-1'].preset === 'preset-6' && editSync.board && editSync.board.card && editSync.board.card.role === '平台系统架构师' && editSync.board.card.text.includes('平台系统架构师') && editSync.board.cardPresets.includes('preset-6') && editSync.board.stripText.includes('平台系统架构师') && editSync.board.teamStripPresets.includes('preset-6') && editSync.board.bannerText.includes('平台系统架构师') && editSync.board.bannerPresets.includes('preset-6') && editSync.board.overviewText.includes('平台系统架构师') && editSync.board.dockText.includes('平台系统架构师') && editSync.taskDetail && editSync.taskDetail.text.includes('平台系统架构师') && editSync.taskDetail.presets.includes('preset-6') && editSync.taskDetail.title.includes('T-1'), JSON.stringify({ roster: editSync.rosterAfter && editSync.rosterAfter.byId['BX-1'], board: editSync.board && { card: editSync.board.card && editSync.board.card.role, presets: editSync.board.cardPresets, banner: editSync.board.bannerText.slice(0, 90), overview: editSync.board.overviewText.slice(0, 90), dock: editSync.board.dockText.includes('平台系统架构师') }, detail: editSync.taskDetail && { title: editSync.taskDetail.title, presets: editSync.taskDetail.presets } }))
add('edit BX-1 to uploaded avatar: upload payload + roster row kind/upload image + custom title kept', (editUpload.calls || []).some(c => c.action === 'updateBox' && c.payload.boxId === 'BX-1' && c.payload.patch.identity && c.payload.patch.identity.avatarKind === 'upload' && /^av-mock/.test(c.payload.patch.identity.imageRef && c.payload.patch.identity.imageRef.id || '') && c.payload.patch.identity.jobTitle === '接口体验工程师') && editUpload.modalUploaded && editUpload.modalUploaded.previewImg && editUpload.modalUploaded.previewImg.src.startsWith('data:image/png') && editUpload.rosterAfter && editUpload.rosterAfter.byId['BX-1'] && editUpload.rosterAfter.byId['BX-1'].avatarKind === 'upload' && editUpload.rosterAfter.byId['BX-1'].avatarImg.startsWith('data:image/png') && editUpload.rosterAfter.byId['BX-1'].role === '接口体验工程师', JSON.stringify({ preview: editUpload.modalUploaded && editUpload.modalUploaded.previewImg, card: editUpload.rosterAfter && editUpload.rosterAfter.byId['BX-1'], calls: (editUpload.calls || []).map(c => ({ a: c.action, k: c.payload.patch && c.payload.patch.identity && c.payload.patch.identity.avatarKind })) }))
add('edit BX-2 clear avatar + job title: payload clears, roster/team strip fall back to derived (提示词调律师, derived avatar)', (editClear.calls || []).some(c => c.action === 'updateBox' && c.payload.boxId === 'BX-2' && c.payload.patch.identity && c.payload.patch.identity.avatarKind === '' && c.payload.patch.identity.presetId === '' && c.payload.patch.identity.imageRef === null && c.payload.patch.identity.jobTitle === '') && editClear.modalBefore && editClear.modalBefore.selectedPreset && editClear.modalBefore.selectedPreset[0] === 'preset-2' && editClear.modalBefore.jobTitle === '提示词架构师' && editClear.modalCleared && editClear.modalCleared.selectedPreset[0] === 'derived' && editClear.modalCleared.jobTitle === '' && editClear.rosterAfter && editClear.rosterAfter.byId['BX-2'] && editClear.rosterAfter.byId['BX-2'].role === '提示词调律师' && editClear.rosterAfter.byId['BX-2'].avatarKind === 'derived' && editClear.rosterAfter.byId['BX-2'].preset === '' && editClear.boardAfter && !editClear.boardAfter.stripText.includes('提示词架构师') && editClear.boardAfter.stripText.includes('提示词调律师'), JSON.stringify({ before: editClear.modalBefore && { p: editClear.modalBefore.selectedPreset, t: editClear.modalBefore.jobTitle }, after: editClear.rosterAfter && editClear.rosterAfter.byId['BX-2'], strip: editClear.boardAfter && editClear.boardAfter.stripText.slice(0, 160) }))
add('no runtime errors / screenshots written', Object.values(results).every(r => !r.error && !r.screenshotError), Object.entries(results).filter(([, r]) => r.error || r.screenshotError).map(([n, r]) => n + ': ' + (r.error || r.screenshotError)).join('; '))

let fail = 0
for (const check of checks) {
  console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`)
  if (!check.ok) fail += 1
}
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
