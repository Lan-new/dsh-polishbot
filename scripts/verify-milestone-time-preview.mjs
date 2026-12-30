#!/usr/bin/env node
/**
 * T-47 — real production Workbench preview for the milestone-first deadline view.
 *
 * Bundles REAL client/main.jsx `Workbench` + styles.js with React 18 from the DSH
 * checkout, stubs only RPC/state with a deterministic fixture that covers all 8
 * task statuses (todo/ready/running/review/blocked/failed/done/cancelled), two
 * milestones (plus an empty milestone that must not render) and unassigned tasks.
 * Headless Edge only; component-level preview, NOT the running DSH workbench; it
 * touches no DSH state / P-3 files.
 *
 * Outputs (docs/evidence/t47):
 *   time-preview.html, time-preview-result.json
 *   time-default-1440.png, time-expanded-1440.png, time-collapsed-1440.png,
 *   time-done-expanded-1440.png, time-overdue-filter-1440.png,
 *   time-expanded-1024.png, time-expanded-760.png, time-interactions-1440.png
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
const evidenceDir = path.join(root, 'docs/evidence/t47')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'time-preview.html')
const resultPath = path.join(evidenceDir, 'time-preview-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t47-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const params = new URLSearchParams(location.search)
const scenario = params.get('scenario') || 'default'
const now = Date.now()
const day = 86400000
const dateOnly = offset => new Date(now + offset * day).toISOString().slice(0, 10)
const iso = offset => new Date(now + offset * day).toISOString()

const tasks = [
  { id: 'T-101', title: '超长标题任务：在任务 worktree 中完成核心计算、边界输入校验、错误提示、日志记录与单元测试覆盖并且不产生任何横向溢出 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', priority: 'P1', status: 'todo', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: dateOnly(3), tags: ['长标题'], touches: [], dependencies: [], description: '长标题与临期提示', acceptanceCriteria: ['不溢出'], createdAt: iso(-10), updatedAt: iso(-1) },
  { id: 'T-102', title: '已就绪但已逾期的任务', priority: 'P0', status: 'ready', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: dateOnly(-2), tags: [], touches: [], dependencies: [], description: '逾期提示', acceptanceCriteria: ['可验证'], createdAt: iso(-10), updatedAt: iso(-1) },
  { id: 'T-103', title: '执行中的工作包（1 天内到期）', priority: 'P1', status: 'running', boxId: 'BX-2', boxName: '提示词优化', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: dateOnly(1), tags: [], touches: [], dependencies: [], description: '临近提示', acceptanceCriteria: ['可验证'], createdAt: iso(-9), updatedAt: iso(-1) },
  { id: 'T-104', title: '待验收：review 归入进行中', priority: 'P2', status: 'review', boxId: 'BX-3', boxName: '对话框提示词', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: dateOnly(6), tags: [], touches: [], dependencies: [], description: '待验收', acceptanceCriteria: ['可验证'], createdAt: iso(-9), updatedAt: iso(-1) },
  { id: 'T-105', title: '阻塞且无截止日期的任务', priority: 'P1', status: 'blocked', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: null, tags: [], touches: [], dependencies: [], blockReason: 'merge_conflict', description: '需处理', acceptanceCriteria: ['可验证'], createdAt: iso(-8), updatedAt: iso(-1) },
  { id: 'T-106', title: '失败待重试的任务', priority: 'P1', status: 'failed', boxId: 'BX-2', boxName: '提示词优化', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: dateOnly(2), tags: [], touches: [], dependencies: [], description: '失败', acceptanceCriteria: ['可验证'], createdAt: iso(-8), updatedAt: iso(-1) },
  { id: 'T-107', title: '已完成：较早完成的任务', priority: 'P1', status: 'done', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: dateOnly(-5), tags: [], touches: [], dependencies: [], description: '已完成', acceptanceCriteria: ['可验证'], createdAt: iso(-12), updatedAt: iso(-4), completedAt: iso(-4), autoAccepted: true, autoAcceptedAt: iso(-4) },
  { id: 'T-108', title: '已完成：最近完成的任务', priority: 'P2', status: 'done', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: null, tags: [], touches: [], dependencies: [], description: '已完成', acceptanceCriteria: ['可验证'], createdAt: iso(-7), updatedAt: iso(-1), completedAt: iso(-1) },
  { id: 'T-109', title: '已取消：不得混入已完成', priority: 'P2', status: 'cancelled', boxId: 'BX-3', boxName: '对话框提示词', milestoneId: 'M-A', milestoneName: 'v0.5 身份与里程碑视图', deadline: dateOnly(-1), tags: [], touches: [], dependencies: [], description: '已取消', acceptanceCriteria: ['可验证'], createdAt: iso(-6), updatedAt: iso(-1), completedAt: null },
  { id: 'T-110', title: '里程碑 B 的就绪任务', priority: 'P1', status: 'ready', boxId: 'BX-2', boxName: '提示词优化', milestoneId: 'M-B', milestoneName: 'v0.6 交付与收尾', deadline: dateOnly(10), tags: [], touches: [], dependencies: [], description: '待办组', acceptanceCriteria: ['可验证'], createdAt: iso(-6), updatedAt: iso(-1) },
  { id: 'T-111', title: '里程碑 B 的已完成任务', priority: 'P2', status: 'done', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', milestoneId: 'M-B', milestoneName: 'v0.6 交付与收尾', deadline: null, tags: [], touches: [], dependencies: [], description: '已完成', acceptanceCriteria: ['可验证'], createdAt: iso(-5), updatedAt: iso(-2), completedAt: iso(-2) },
  { id: 'T-112', title: '里程碑 B 的已取消任务', priority: 'P3', status: 'cancelled', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', milestoneId: 'M-B', milestoneName: 'v0.6 交付与收尾', deadline: null, tags: [], touches: [], dependencies: [], description: '已取消', acceptanceCriteria: ['可验证'], createdAt: iso(-5), updatedAt: iso(-2), completedAt: null },
  { id: 'T-113', title: '未归属里程碑：逾期待办', priority: 'P1', status: 'todo', boxId: 'BX-3', boxName: '对话框提示词', milestoneId: null, milestoneName: '', deadline: dateOnly(-1), tags: [], touches: [], dependencies: [], description: '无里程碑', acceptanceCriteria: ['可验证'], createdAt: iso(-4), updatedAt: iso(-1) },
  { id: 'T-114', title: '未归属里程碑：已完成', priority: 'P2', status: 'done', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', milestoneId: null, milestoneName: '', deadline: null, tags: [], touches: [], dependencies: [], description: '已完成', acceptanceCriteria: ['可验证'], createdAt: iso(-4), updatedAt: iso(-1), completedAt: iso(-1) },
]
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '负责工作台宿主与引擎。', scopePaths: ['host/engine.js', 'tests/'], expertId: 'standard', currentTaskId: 'T-102', currentTaskTitle: '已就绪但已逾期的任务', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责工作台宿主与引擎', updatedAt: iso(-2), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', responsibilities: '负责提示词调优。', scopePaths: ['prompt-presets/'], expertId: 'prompt', currentTaskId: 'T-103', currentTaskTitle: '执行中的工作包', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'running', ledger: { schemaVersion: 1, responsibilities: '负责提示词调优', updatedAt: iso(-2), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', responsibilities: '负责对话框文案。', scopePaths: ['client/main.jsx'], expertId: 'dialogue', currentTaskId: 'T-104', currentTaskTitle: '待验收', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责对话文案', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', responsibilities: '负责工作台 UI 设计与预览。', scopePaths: ['design/', 'docs/'], expertId: 'ui', currentTaskId: 'T-101', currentTaskTitle: '超长标题任务', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责 UI 设计', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
]
const requirements = [{ id: 'R-14', title: '新协作框入口与身份编辑 UI', status: 'in_progress' }]
const milestones = [
  { id: 'M-A', name: 'v0.5 身份与里程碑视图', description: '身份与视图迭代', dueDate: dateOnly(6) },
  { id: 'M-B', name: 'v0.6 交付与收尾', description: '交付', dueDate: dateOnly(14) },
  { id: 'M-EMPTY', name: '空里程碑（不应显示）', description: '没有任务', dueDate: dateOnly(20) },
]
const project = {
  id: 'P-47', name: '里程碑视图验收工程', workspaceDir: 'D:/DSH work/plugin creat', workspaceId: 'ws-47', repoRoot: 'D:/DSH work/plugin creat/dsh-collab-workbench',
  config: { vcs: { enabled: true }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, board: { hiddenColumns: [] }, retry: { max: 3 }, stall: { timeoutMin: 30 } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones, requirements, plans: [], questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat: [],
  createdAt: iso(-20), integrationWorktreePath: '',
}
const activeTasks = tasks.filter(t => t.status !== 'cancelled')
const counts = { total: activeTasks.length, running: tasks.filter(t => t.status === 'running').length, review: tasks.filter(t => t.status === 'review').length, blocked: tasks.filter(t => t.status === 'blocked' || t.status === 'failed').length, done: tasks.filter(t => t.status === 'done').length, draft: 0 }
const boxDirectory = boxes.map(b => ({ projectId: 'P-47', projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
const snap = {
  now: iso(0),
  projects: [{ id: 'P-47', name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: true, stewardStatus: 'idle', counts, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · 里程碑视图验收工程' }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: true, items: [] }, boxDirectory, pendingInputs: {},
}
window.__t47Snapshot = snap
window.__t47OverlayPayload = { alerts: [], boxDirectory, pendingInputs: {} }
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
const scenario = params.get('scenario') || 'default'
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
const q = sel => document.querySelector(sel)
const qa = sel => [...document.querySelectorAll(sel)]
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const btnByText = (scope, text) => [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text))
function snapshot() {
  const sections = qa('.cw-time-section').map(sec => {
    const groups = [...sec.querySelectorAll('.cw-time-group')].map(group => ({
      key: group.getAttribute('data-group'),
      milestone: group.getAttribute('data-milestone'),
      label: clean(group.querySelector('.cw-time-group-label')),
      count: Number(group.getAttribute('data-count')),
      expanded: group.querySelector('.cw-time-subhead')?.getAttribute('aria-expanded'),
      hint: clean(group.querySelector('.cw-time-subhead .cw-hint')),
      rows: [...group.querySelectorAll('.cw-time-row')].map(row => ({
        id: row.getAttribute('data-task-id'), status: row.getAttribute('data-status'), text: clean(row),
      })),
    }))
    return {
      key: sec.getAttribute('data-section'),
      title: clean(sec.querySelector('.cw-time-ms')),
      total: clean(sec.querySelector('.cw-time-count')),
      summary: clean(sec.querySelector('.cw-time-section-status')),
      expanded: sec.querySelector('.cw-time-section-head')?.getAttribute('aria-expanded'),
      groups,
      rowCount: sec.querySelectorAll('.cw-time-row').length,
    }
  })
  const rows = qa('.cw-time-row').map(el => ({ id: el.getAttribute('data-task-id'), status: el.getAttribute('data-status'), text: clean(el), hasIdentity: !!el.querySelector('.cw-identity-chip'), title: clean(el.querySelector('.cw-time-title')), due: clean(el.querySelector('.cw-time-due')), done: clean(el.querySelector('.cw-time-done')) }))
  return {
    width: innerWidth, height: innerHeight, scenario,
    sections, sectionTitles: sections.map(s => s.title), sectionKeys: sections.map(s => s.key),
    groupLabels: qa('.cw-time-group-label').map(clean),
    rowCount: rows.length, rows,
    doneRows: rows.filter(r => r.status === 'done'), cancelledRows: rows.filter(r => r.status === 'cancelled'),
    doneRowCount: rows.filter(r => r.status === 'done').length, cancelledRowCount: rows.filter(r => r.status === 'cancelled').length,
    rowIdentities: qa('.cw-time-row .cw-identity-chip').length,
    rowOverflow: qa('.cw-time-row').filter(el => el.scrollWidth > el.clientWidth + 2).map(el => el.getAttribute('data-task-id')),
    sectionOverflow: qa('.cw-time-section').filter(el => el.scrollWidth > el.clientWidth + 2).map(el => el.getAttribute('data-section')),
    viewOverflow: q('.cw-time-view') ? q('.cw-time-view').scrollWidth - q('.cw-time-view').clientWidth : null,
    docScrollWidth: document.documentElement.scrollWidth, docClientWidth: document.documentElement.clientWidth,
    toolbar: {
      text: clean(q('.cw-time-toolbar')), expand: !!btnByText(q('.cw-time-toolbar'), '全部展开'), collapse: !!btnByText(q('.cw-time-toolbar'), '全部折叠'),
      overdueChip: clean(btnByText(q('.cw-time-toolbar'), '已逾期')), soonChip: clean(btnByText(q('.cw-time-toolbar'), '7 天内到期')),
      clearChip: clean(btnByText(q('.cw-time-toolbar'), '全部截止')),
      overduePressed: btnByText(q('.cw-time-toolbar'), '已逾期')?.getAttribute('aria-pressed') || null,
    },
    timeText: q('.cw-time-view') ? clean(q('.cw-time-view')) : '',
  }
}
async function closeModal() {
  const btn = document.querySelector('.cw-modal-mask button[aria-label="关闭"]')
  if (btn) btn.click()
  await waitFor(() => !document.querySelector('.cw-modal-mask'))
  await sleep(100)
}
async function openTime() {
  await waitFor(() => !!document.querySelector('.cw-top'))
  const seg = [...document.querySelectorAll('.cw-seg button')].find(b => clean(b).includes('里程碑 / 截止视图'))
  if (!seg) throw new Error('time toggle missing')
  seg.click()
  await waitFor(() => !!document.querySelector('.cw-time-view'))
  await sleep(220)
}
async function run() {
  const result = { scenario, width: innerWidth, height: innerHeight }
  await openTime()
  if (scenario === 'default') {
    result.snap = snapshot()
  } else if (scenario === 'expanded') {
    btnByText(q('.cw-time-toolbar'), '全部展开')?.click(); await sleep(180)
    result.snap = snapshot()
  } else if (scenario === 'collapsed') {
    btnByText(q('.cw-time-toolbar'), '全部折叠')?.click(); await sleep(180)
    result.snap = snapshot()
  } else if (scenario === 'done') {
    q('.cw-time-section[data-section="M-A"] .cw-time-group[data-group="done"] .cw-time-subhead')?.click(); await sleep(180)
    result.snap = snapshot()
  } else if (scenario === 'filter') {
    btnByText(q('.cw-time-toolbar'), '已逾期')?.click(); await sleep(260)
    result.overdueSnap = snapshot()
    const clear = btnByText(q('.cw-time-toolbar'), '全部截止')
    clear?.click(); await sleep(260)
    result.afterClearSnap = snapshot()
  } else if (scenario === 'narrow') {
    btnByText(q('.cw-time-toolbar'), '全部展开')?.click(); await sleep(180)
    result.snap = snapshot()
  } else if (scenario === 'interactions') {
    const inter = {}
    inter.defaultExpandedDone = q('.cw-time-section[data-section="M-A"] .cw-time-group[data-group="done"] .cw-time-subhead')?.getAttribute('aria-expanded')
    // expand M-A done via single group toggle
    q('.cw-time-section[data-section="M-A"] .cw-time-group[data-group="done"] .cw-time-subhead')?.click(); await sleep(150)
    inter.doneExpanded = snapshot()
    // click opens task detail
    q('.cw-time-row[data-task-id="T-107"]')?.click(); await sleep(220)
    inter.clickModal = { open: !!q('.cw-modal-mask'), label: q('.cw-modal-mask')?.getAttribute('aria-label') || '', text: clean(q('.cw-modal-mask')) }
    await closeModal()
    // keyboard Enter opens task detail (todo row T-101)
    const enterRow = q('.cw-time-row[data-task-id="T-101"]')
    enterRow?.focus()
    enterRow?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await sleep(220)
    inter.enterModal = { open: !!q('.cw-modal-mask'), label: q('.cw-modal-mask')?.getAttribute('aria-label') || '', focused: document.activeElement?.getAttribute('data-task-id') || '' }
    await closeModal()
    // keyboard Space opens task detail (review row T-104)
    const spaceRow = q('.cw-time-row[data-task-id="T-104"]')
    spaceRow?.focus()
    spaceRow?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })); await sleep(220)
    inter.spaceModal = { open: !!q('.cw-modal-mask'), label: q('.cw-modal-mask')?.getAttribute('aria-label') || '' }
    await closeModal()
    // single milestone collapse / expand
    const msBtn = q('.cw-time-section[data-section="M-A"] .cw-time-section-head')
    msBtn?.click(); await sleep(150)
    inter.milestoneCollapsed = { expanded: msBtn?.getAttribute('aria-expanded'), groupsInMA: document.querySelectorAll('.cw-time-section[data-section="M-A"] .cw-time-group').length, groupsInMB: document.querySelectorAll('.cw-time-section[data-section="M-B"] .cw-time-group').length, rows: qa('.cw-time-row').length }
    msBtn?.click(); await sleep(150)
    inter.milestoneReopened = { expanded: msBtn?.getAttribute('aria-expanded'), groupsInMA: document.querySelectorAll('.cw-time-section[data-section="M-A"] .cw-time-group').length }
    // all collapse / expand
    btnByText(q('.cw-time-toolbar'), '全部折叠')?.click(); await sleep(160)
    inter.allCollapsed = snapshot()
    btnByText(q('.cw-time-toolbar'), '全部展开')?.click(); await sleep(160)
    inter.allExpanded = snapshot()
    result.interactions = inter
  }
  const pre = document.getElementById('t47-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T47_DONE'
}
run().catch(error => {
  const pre = document.getElementById('t47-result')
  pre.textContent = JSON.stringify({ scenario, error: String(error && error.stack || error) })
  document.title = 'T47_DONE'
})
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>T-47 里程碑/截止视图 · 真实 Workbench 组件预览</title>
  <style>${pageStyle}</style>
</head>
<body>
  <div id="root"></div>
  <pre id="t47-result" style="display:none"></pre>
  <script>window.fetch = async function (url, options) {
    const u = String(url || '')
    let body = {}
    try { body = JSON.parse((options && options.body) || '{}') } catch (e) { body = {} }
    const json = value => ({ ok: true, status: 200, json: async () => value })
    if (u.includes('/api/collab-workbench/rpc')) {
      if (body.action === 'state') return json({ ok: true, value: window.__t47Snapshot })
      if (body.action === 'pendingAlerts') return json({ ok: true, value: window.__t47OverlayPayload })
      if (body.action === 'taskDetail') {
        const project = window.__t47Snapshot.project
        const task = project.tasks.find(t => t.id === body.taskId) || { id: body.taskId, title: '', status: 'todo', boxId: '', boxName: '', priority: 'P1' }
        const box = project.boxes.find(b => b.id === task.boxId) || null
        const requirement = project.requirements.find(r => r.id === task.requirementId) || null
        return json({ ok: true, value: { task, events: [], artifacts: [], dependencies: [], successors: [], requirement, box } })
      }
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t47-edge-'))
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
  { name: 'time-default-1440', size: '1440,1000', query: 'scenario=default' },
  { name: 'time-expanded-1440', size: '1440,1000', query: 'scenario=expanded' },
  { name: 'time-collapsed-1440', size: '1440,1000', query: 'scenario=collapsed' },
  { name: 'time-done-expanded-1440', size: '1440,1000', query: 'scenario=done' },
  { name: 'time-overdue-filter-1440', size: '1440,1000', query: 'scenario=filter' },
  { name: 'time-expanded-1024', size: '1024,900', query: 'scenario=narrow' },
  { name: 'time-expanded-760', size: '760,900', query: 'scenario=narrow' },
  { name: 'time-interactions-1440', size: '1440,1000', query: 'scenario=interactions' },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t47-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t47-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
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
const def = results['time-default-1440'] || {}
const d = def.snap || { sections: [], rows: [], toolbar: {} }
const sec = key => (d.sections || []).find(s => s.key === key) || { groups: [] }
const grp = (s, key) => (s.groups || []).find(g => g.key === key) || { rows: [], count: 0 }
const mA = sec('M-A'), mB = sec('M-B'), mU = sec('__unassigned__')
const exp = (results['time-expanded-1440'] || {}).snap || {}
const expDone = (exp.doneRows || [])
const expCancel = (exp.cancelledRows || [])
const collapsed = (results['time-collapsed-1440'] || {}).snap || {}
const done = (results['time-done-expanded-1440'] || {}).snap || {}
const filter = results['time-overdue-filter-1440'] || {}
const narrows = ['time-expanded-1024', 'time-expanded-760'].map(n => results[n] || {}).filter(r => r.snap)

add('fixture all 8 statuses represented in default/expanded view', ['todo', 'ready', 'running', 'review', 'blocked', 'failed', 'done', 'cancelled'].every(st => (exp.rows || []).some(r => r.status === st)), JSON.stringify([...new Set((exp.rows || []).map(r => r.status))]))
add('milestone-first sections: M-A / M-B / 未归属里程碑; empty M-EMPTY hidden', def.snap && def.snap.sectionKeys.length === 3 && def.snap.sectionKeys[0] === 'M-A' && def.snap.sectionKeys[1] === 'M-B' && def.snap.sectionKeys[2] === '__unassigned__' && (def.snap.sectionTitles || []).join('|').includes('v0.5') && (def.snap.sectionTitles || []).join('|').includes('v0.6') && (def.snap.sectionTitles || []).join('|').includes('未归属里程碑') && !(def.snap.sectionTitles || []).join('|').includes('空里程碑'), JSON.stringify(def.snap && def.snap.sectionTitles))
add('M-A status groups + exact counts: 进行中2/待办2/需处理2/已完成2/已取消1', mA.groups && mA.groups.length === 5 && ['active', 'todo', 'attention', 'done', 'cancelled'].every((key, i) => mA.groups[i] && mA.groups[i].key === key) && ['2', '2', '2', '2', '1'].every((n, i) => mA.groups[i].count === Number(n)) && mA.rowCount === 6, JSON.stringify(mA.groups && mA.groups.map(g => ({ k: g.key, c: g.count, e: g.expanded, rows: g.rows.length }))))
add('M-B: no empty 进行中/需处理 groups; only 待办1/已完成1/已取消1', mB.groups && mB.groups.length === 3 && ['todo', 'done', 'cancelled'].every((key, i) => mB.groups[i] && mB.groups[i].key === key) && mB.groups.map(g => g.count).join(',') === '1,1,1' && mB.rowCount === 1, JSON.stringify(mB.groups && mB.groups.map(g => ({ k: g.key, c: g.count, rows: g.rows.length }))))
add('未归属里程碑 explicit group with 待办1/已完成1', mU.groups && mU.groups.length === 2 && mU.groups[0].key === 'todo' && mU.groups[1].key === 'done' && mU.groups.map(g => g.count).join(',') === '1,1' && mU.rowCount === 1, JSON.stringify(mU.groups && mU.groups.map(g => ({ k: g.key, c: g.count, rows: g.rows.length }))))
add('default collapse: done/cancelled collapsed (counts still visible), other groups expanded; 8 visible rows, 0 done/cancelled rows', grp(mA, 'done').expanded === 'false' && grp(mA, 'cancelled').expanded === 'false' && grp(mA, 'active').expanded === 'true' && grp(mA, 'todo').expanded === 'true' && grp(mA, 'attention').expanded === 'true' && d.rowCount === 8 && d.doneRowCount === 0 && d.cancelledRowCount === 0 && (d.groupLabels || []).includes('已完成') && (d.groupLabels || []).includes('已取消') && (d.toolbar || {}).expand && (d.toolbar || {}).collapse, JSON.stringify({ rows: d.rowCount, doneRows: d.doneRowCount, cancelledRows: d.cancelledRowCount, groups: d.groupLabels }))
add('expand all: 14 rows visible, 4 done rows with 完成 + 时间, 2 cancelled rows; cancelled not mixed into done', exp.rowCount === 14 && exp.doneRowCount === 4 && exp.cancelledRowCount === 2 && expDone.every(r => /完成 \d{2}-\d{2} \d{2}:\d{2}/.test(r.text)) && expDone.every(r => r.status === 'done') && expCancel.every(r => r.status === 'cancelled' && !/完成 \d/.test(r.text)) && !expDone.some(r => r.id === 'T-109' || r.id === 'T-112') && expDone.some(r => r.id === 'T-107') && expDone.some(r => r.id === 'T-108') && expDone.some(r => r.id === 'T-111') && expDone.some(r => r.id === 'T-114') && expCancel.some(r => r.id === 'T-109') && expCancel.some(r => r.id === 'T-112'), JSON.stringify({ rows: exp.rowCount, done: expDone.map(r => r.id + ':' + r.text.slice(-40)), cancelled: expCancel.map(r => r.id) }))
add('single done group expand (M-A): 2 done rows visible, completion time + click target preserved', done.rowCount === 10 && done.doneRowCount === 2 && done.doneRows && done.doneRows.every(r => r.status === 'done' && /完成 \d{2}-\d{2} \d{2}:\d{2}/.test(r.text)) && done.doneRows.some(r => r.id === 'T-107') && done.doneRows.some(r => r.id === 'T-108'), JSON.stringify(done.doneRows && done.doneRows.map(r => r.id)))
add('all collapse: every status group aria-expanded=false, 0 rows, counts/sections still visible, done count still 2', collapsed.rowCount === 0 && collapsed.sections && collapsed.sections.length === 3 && collapsed.sections.every(s => s.groups.every(g => g.expanded === 'false')) && grp(sec('M-A'), 'done').count === 2 && collapsed.sections.some(s => s.key === 'M-A' && s.groups.some(g => g.key === 'done' && g.count === 2 && g.expanded === 'false')), JSON.stringify(collapsed.sections && collapsed.sections.map(s => ({ k: s.key, rows: s.rowCount, groups: s.groups.map(g => g.key + ':' + g.count + ':' + g.expanded) }))))
add('task rows keep identity chip, priority/status/deadline/overdue/soon info + long title', (exp.rows || []).length === 14 && exp.rows.every(r => r.hasIdentity && r.title && r.text.includes(r.id) && r.text.includes('P')) && exp.rows.some(r => r.id === 'T-101' && r.due.includes('临近') && r.title.includes('aaaaaaaaaaaaaaaa')) && exp.rows.some(r => r.id === 'T-102' && r.due.includes('逾期')) && exp.rows.some(r => r.id === 'T-105' && r.due.includes('无截止')) && exp.rows.some(r => r.id === 'T-107' && r.done.includes('完成 ')) && exp.rows.some(r => r.status === 'blocked') && exp.rows.some(r => r.status === 'failed') && exp.rows.some(r => r.status === 'review'), JSON.stringify(exp.rows && { n: exp.rows.length, ids: exp.rows.length, t101: exp.rows.find(r => r.id === 'T-101')?.due, t102: exp.rows.find(r => r.id === 'T-102')?.due, t105: exp.rows.find(r => r.id === 'T-105')?.due }))
add('urgent entry (non-replacing): 已逾期 2 / 7 天内到期 4 from filtered source; quick chip reuses deadline filter', (d.toolbar || {}).overdueChip === '已逾期 2' && (d.toolbar || {}).soonChip === '7 天内到期 4' && (d.toolbar || {}).overduePressed === 'false', JSON.stringify(d.toolbar))
const fOver = filter.overdueSnap || {}
add('quick filter 已逾期: sections M-A + 未归属, rows only T-102/T-113 (2), non-overdue milestones/groups hidden; clear restores default', fOver.sectionKeys && fOver.sectionKeys.join(',') === 'M-A,__unassigned__' && fOver.rowCount === 2 && fOver.rows && fOver.rows.map(r => r.id).sort().join(',') === 'T-102,T-113' && fOver.groupLabels && fOver.groupLabels.join(',') === '待办,待办' && (fOver.toolbar || {}).overduePressed === 'true' && (fOver.toolbar || {}).clearChip === '全部截止' && (filter.afterClearSnap || {}).rowCount === 8 && (filter.afterClearSnap || {}).sectionKeys && (filter.afterClearSnap || {}).sectionKeys.length === 3, JSON.stringify({ over: { sections: fOver.sectionKeys, rows: (fOver.rows || []).map(r => r.id), groups: fOver.groupLabels }, cleared: (filter.afterClearSnap || {}).rowCount }))
const inter = (results['time-interactions-1440'] || {}).interactions || {}
add('interactions: single done toggle; click opens detail; Enter/Space opens detail; milestone collapse/expand; all collapse/expand', inter.defaultExpandedDone === 'false' && inter.doneExpanded && inter.doneExpanded.rowCount === 10 && inter.clickModal && inter.clickModal.open && (inter.clickModal.text || '').includes('T-107') && inter.enterModal && inter.enterModal.open && (inter.enterModal.label || '').includes('T-101') && inter.spaceModal && inter.spaceModal.open && (inter.spaceModal.label || '').includes('T-104') && inter.milestoneCollapsed && inter.milestoneCollapsed.expanded === 'false' && inter.milestoneCollapsed.groupsInMA === 0 && inter.milestoneCollapsed.groupsInMB === 3 && inter.milestoneCollapsed.rows > 0 && inter.milestoneReopened && inter.milestoneReopened.expanded === 'true' && inter.milestoneReopened.groupsInMA === 5 && inter.allCollapsed && inter.allCollapsed.rowCount === 0 && inter.allExpanded && inter.allExpanded.rowCount === 14, JSON.stringify({ done: inter.doneExpanded && inter.doneExpanded.rowCount, click: inter.clickModal && inter.clickModal.label, enter: inter.enterModal, space: inter.spaceModal, ms: inter.milestoneCollapsed, all: { c: inter.allCollapsed && inter.allCollapsed.rowCount, e: inter.allExpanded && inter.allExpanded.rowCount } }))
add('narrow 1024 / 760 with all groups expanded: 14 rows, no row/section/view overflow, doc no horizontal overflow', narrows.length === 2 && narrows.every(r => r.snap.rowCount === 14 && r.snap.rowIdentities === 14 && r.snap.rowOverflow.length === 0 && r.snap.sectionOverflow.length === 0 && (r.snap.viewOverflow || 0) <= 2 && r.snap.docScrollWidth <= r.snap.docClientWidth + 1), JSON.stringify(narrows.map(r => ({ w: r.snap.width, rows: r.snap.rowCount, rowOver: r.snap.rowOverflow, secOver: r.snap.sectionOverflow, view: r.snap.viewOverflow, doc: [r.snap.docScrollWidth, r.snap.docClientWidth] }))))
add('no runtime errors / screenshots written', Object.values(results).every(r => !r.error && !r.screenshotError), Object.entries(results).filter(([, r]) => r.error || r.screenshotError).map(([n, r]) => n + ': ' + (r.error || r.screenshotError)).join('; '))

let fail = 0
for (const check of checks) {
  console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`)
  if (!check.ok) fail += 1
}
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
