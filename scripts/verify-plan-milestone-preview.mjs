#!/usr/bin/env node
/**
 * T-6/R-11 — real Workbench component preview for the pending-plan milestone dropdown.
 * Real Workbench/PlanEditor + real styles.js; stubs only RPC/state with a mutable
 * fixture mirroring the engine's plan contract: plan tasks store a milestone NAME,
 * confirmPlan resolves `project.milestones.find(m => m.name === pt.milestone)` and
 * creates a missing milestone on demand (no name uniqueness guard, no id input).
 * Component-level preview only; no DSH state or P-15 data touched.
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
const evidenceDir = path.join(root, 'docs/evidence/t6')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'plan-milestone-preview.html')
const resultPath = path.join(evidenceDir, 'plan-milestone-preview-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t6-preview-'))
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const params = new URLSearchParams(location.search)
const noMilestones = params.get('nomilestones') === '1'
window.__t6Calls = []
window.__t6Created = []
window.__t6CreatedMilestones = []
window.__t6Tick = 0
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
const milestoneBase = { description: '', dueDate: null, startAt: null, offPeak: false, autonomyStoppedAt: null, autonomyStatus: 'disabled', autonomyActive: false, autonomyReached: false, autonomyReason: 'no_start_at', offPeakActive: false, offPeakPhase: 'peak', offPeakPausedTaskCount: 0 }
const milestones = noMilestones ? [] : [
  { ...milestoneBase, id: 'M-1', projectId: 'P-16', name: 'v1 闲时纯勾选', description: '真实里程碑：现有名称', dueDate: dateOnly(7) },
  { ...milestoneBase, id: 'M-2', projectId: 'P-16', name: 'v2 闲时+开始时间双门', description: '真实里程碑：双门', dueDate: dateOnly(12) },
  { ...milestoneBase, id: 'M-3', projectId: 'P-16', name: 'v4 手动里程碑', description: '真实里程碑：手动', dueDate: dateOnly(20) },
  { ...milestoneBase, id: 'M-4', projectId: 'P-16', name: '同名里程碑', description: '同名重复（一）', dueDate: dateOnly(25) },
  { ...milestoneBase, id: 'M-5', projectId: 'P-16', name: '同名里程碑', description: '同名重复（二）', dueDate: dateOnly(26) },
]
const planTaskBase = { description: 'T-6 预览工作包', acceptanceCriteria: ['里程碑选择正确', '可验证'], priority: 'P1', dependsOn: [], tags: [], touches: [], deadline: dateOnly(3), boxId: 'BX-1' }
const plan = {
  id: 'PL-6', requirementId: 'R-11', status: 'pending', summary: '待确认方案：验证里程碑下拉选择（T-6）。', updatedAt: iso(0),
  tasks: [
    { ...planTaskBase, key: 'pt-1', title: '归属 M-1 的工作包（原名唯一匹配）', milestone: 'v1 闲时纯勾选' },
    { ...planTaskBase, key: 'pt-2', title: '未设置里程碑的工作包', milestone: null, boxId: 'BX-2', priority: 'P2' },
    { ...planTaskBase, key: 'pt-3', title: '原值失效的工作包（旧名不在里程碑中）', milestone: 'v1 闲时旧名', boxId: 'BX-3', priority: 'P2' },
    { ...planTaskBase, key: 'pt-4', title: '原值同名歧义的工作包', milestone: '同名里程碑', boxId: 'BX-1', priority: 'P3' },
    { ...planTaskBase, key: 'pt-5', title: '改选目标的工作包（默认无里程碑）', milestone: '', boxId: 'BX-2', priority: 'P3' },
  ],
}
const project = {
  id: 'P-16', name: '里程碑下拉验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-16', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台',
  config: { vcs: { enabled: false, integrationBranch: 'steward/integration', prStrategy: 'perRequirement', prTarget: 'main', verifyCommand: '', worktreeCleanup: 'keep', worktreeBaseDir: '' }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, steward: { provider: 'deepseek', model: 'deepseek-chat', persona: '', permissionPreset: 'default', canWriteProjectFiles: false }, retry: { max: 3 }, patrol: { intervalSec: 60 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, board: { hiddenColumns: [], sortBy: 'priority' } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones, requirements: [{ id: 'R-11', title: '待确认方案里程碑改为真实里程碑下拉', status: 'proposed' }],
  plans: [plan], questions: [], alerts: [], userMessages: [], events: [], boxes, tasks: [], chat: [], autonomyAudit: [], createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
window.__t6Snap = {
  now: iso(0),
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: 0, running: 0, paused: 0, review: 0, blocked: 0, done: 0, draft: 1 }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · 里程碑下拉验收工程' }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: false, items: [] }, boxDirectory, pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
}
function freshSnap() {
  const s = window.__t6Snap
  const p = s.project
  window.__t6Snap = { ...s, project: { ...p, plans: p.plans.map(x => ({ ...x, tasks: x.tasks.map(t => ({ ...t })) })), milestones: [...p.milestones], tasks: [...p.tasks] } }
  return window.__t6Snap
}
window.__t6FreshSnap = freshSnap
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
const scenario = params.get('scenario') || 'edit'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = sel => document.querySelector(sel)
const qa = sel => [...document.querySelectorAll(sel)]
async function waitFor(fn, timeout) { const limit = timeout || 9000; const start = Date.now(); while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(80) } return false }
const setterOf = el => Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype, 'value').set
function setNative(el, value) { if (!el) throw new Error('setNative missing'); setterOf(el).call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
function planEl() { return q('.cw-dialog .cw-plan') || null }
function selFor(key) { return [...document.querySelectorAll('.cw-plan-milestone-select')].find(el => (el.getAttribute('aria-label') || '').includes('#' + key)) }
function setMilestone(key, value) { const sel = selFor(key); if (!sel) throw new Error('milestone select missing ' + key); setNative(sel, value) }
function copyCalls() { return window.__t6Calls.map(c => ({ action: c.action, payload: c.payload })) }
function callsOf(action) { return window.__t6Calls.filter(c => c.action === action) }
function trimTask(t) {
  const x = { ...t }
  return x
}
function planSnapshot() {
  const plan = planEl()
  if (!plan) return null
  const editing = !!plan.querySelector('.cw-plan-milestone-select')
  const taskEls = [...plan.querySelectorAll('.cw-plan-task')]
  return {
    editing,
    buttons: [...plan.querySelectorAll('.cw-plan-actions button')].map(clean),
    emptyNote: clean(plan.querySelector('.cw-plan-milestone-empty')),
    err: clean(plan.querySelector('.cw-banner.error')),
    overflow: { docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth, planOverflow: plan.scrollWidth - plan.clientWidth },
    tasks: taskEls.map((t, i) => {
      const sel = t.querySelector('.cw-plan-milestone-select')
      return {
        key: 'pt-' + (i + 1),
        hasSelect: !!sel,
        selectLabel: sel ? sel.getAttribute('aria-label') : '',
        value: sel ? sel.value : '',
        selectedText: sel ? clean(sel.options[sel.selectedIndex] || sel) : '',
        options: sel ? [...sel.options].map(o => ({ value: o.value, text: clean(o) })) : [],
        notes: [...t.querySelectorAll('.cw-plan-milestone-note')].map(clean),
        freeText: !!t.querySelector('input[placeholder="里程碑（可空）"]'),
        overviewMilestoneTags: [...t.querySelectorAll('.cw-plan-l2-tag')].map(clean).filter(x => x.startsWith('◆ ')),
        freeInputs: [...t.querySelectorAll('input.cw-input')].map(el => el.getAttribute('placeholder') || el.getAttribute('type') || ''),
      }
    }),
  }
}
async function openPlanEdit() {
  await waitFor(() => !!planEl())
  const plan = planEl()
  const btn = btnByText(plan.querySelector('.cw-plan-actions'), '编辑方案')
  if (!btn) throw new Error('编辑方案 button missing')
  btn.click()
  await waitFor(() => !!planEl() && !!planEl().querySelector('.cw-plan-milestone-select'))
  await sleep(160)
  return planEl()
}
async function scrollPlan() {
  const target = q('.cw-plan .cw-banner.error') || q('.cw-plan-milestone-empty') || q('.cw-plan-milestone-note') || q('.cw-plan-milestone-select') || planEl()
  if (!target) return
  try { target.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
  await sleep(160)
}
async function run() {
  const result = { scenario, width: innerWidth, height: innerHeight, milestones: window.__t6Snap.project.milestones.map(m => ({ id: m.id, name: m.name })) }
  await waitFor(() => !!q('.cw-top'))
  await waitFor(() => !!planEl())
  if (scenario === 'edit') {
    await openPlanEdit()
    result.state = planSnapshot()
  } else if (scenario === 'save') {
    await openPlanEdit()
    result.initial = planSnapshot()
    setMilestone('pt-1', 'M-2')
    setMilestone('pt-3', 'M-3')
    setMilestone('pt-4', 'M-4')
    await sleep(120)
    result.beforeBlock = planSnapshot()
    btnByText(planEl().querySelector('.cw-plan-actions'), '保存修改').click()
    await sleep(360)
    result.blocked = { state: planSnapshot(), updatePlanCalls: callsOf('updatePlan').length }
    setMilestone('pt-4', '')
    await sleep(120)
    btnByText(planEl().querySelector('.cw-plan-actions'), '保存修改').click()
    await waitFor(() => !!planEl() && !planEl().querySelector('.cw-plan-milestone-select'))
    await sleep(320)
    result.saved = planSnapshot()
    result.savedCalls = copyCalls()
    await openPlanEdit()
    result.reopened = planSnapshot()
    const beforeCancel = window.__t6Calls.length
    setMilestone('pt-2', 'M-1')
    await sleep(100)
    result.beforeCancel = planSnapshot()
    btnByText(planEl().querySelector('.cw-plan-actions'), '取消编辑').click()
    await waitFor(() => !!planEl() && !planEl().querySelector('.cw-plan-milestone-select'))
    await sleep(220)
    result.cancelled = planSnapshot()
    result.cancelCallDelta = window.__t6Calls.length - beforeCancel
    await openPlanEdit()
    result.afterCancelReopen = planSnapshot()
  } else if (scenario === 'confirm') {
    await openPlanEdit()
    setMilestone('pt-2', 'M-3')
    setMilestone('pt-4', 'M-5')
    setMilestone('pt-5', 'M-2')
    await sleep(120)
    btnByText(planEl().querySelector('.cw-plan-actions'), '确认并开始').click()
    await sleep(360)
    result.blocked = { state: planSnapshot(), confirmPlanCalls: callsOf('confirmPlan').length }
    if (selFor('pt-4')) {
      setMilestone('pt-4', '')
      await sleep(120)
      btnByText(planEl().querySelector('.cw-plan-actions'), '确认并开始').click()
      await waitFor(() => callsOf('confirmPlan').length > 0)
      await sleep(420)
    }
    result.calls = copyCalls()
    result.created = window.__t6Created
    result.createdMilestones = window.__t6CreatedMilestones
    result.after = planSnapshot()
  } else if (scenario === 'empty') {
    await openPlanEdit()
    result.initial = planSnapshot()
    btnByText(planEl().querySelector('.cw-plan-actions'), '保存修改').click()
    await waitFor(() => !!planEl() && !planEl().querySelector('.cw-plan-milestone-select'))
    await sleep(320)
    result.calls = copyCalls()
    result.saved = planSnapshot()
  } else if (scenario === 'duplicate') {
    await openPlanEdit()
    setMilestone('pt-4', 'M-5')
    await sleep(120)
    result.before = planSnapshot()
    btnByText(planEl().querySelector('.cw-plan-actions'), '确认并开始').click()
    await sleep(360)
    result.blocked = { state: planSnapshot(), confirmPlanCalls: callsOf('confirmPlan').length, calls: copyCalls() }
  }
  await scrollPlan()
  result.callsAll = copyCalls()
  const pre = document.getElementById('t6-result'); pre.textContent = JSON.stringify(result); document.title = 'T6_DONE'
}
run().catch(error => { const pre = document.getElementById('t6-result'); pre.textContent = JSON.stringify({ scenario, error: String(error && error.stack || error) }); document.title = 'T6_DONE' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-6/R-11 待确认方案里程碑下拉 · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t6-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t6-result'); if (pre && !pre.textContent) { pre.textContent = JSON.stringify({ scenario: 'runtime-error', error: String(event.message || event.error), source: String(event.filename || ''), line: event.lineno || 0 }); document.title = 'T6_DONE'; } });</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    if (action === 'state') return ok({ ok: true, value: window.__t6FreshSnap() })
    if (action === 'pendingAlerts') return ok({ ok: true, value: { alerts: [], boxDirectory: window.__t6Snap.boxDirectory, pendingInputs: window.__t6Snap.pendingInputs } })
    if (action === 'updatePlan') {
      window.__t6Calls.push({ action, payload: body })
      const project = window.__t6Snap.project
      const plan = project.plans.find(p => p.id === body.planId)
      if (!plan) return ok({ ok: false, error: '拆解方案不存在' }, 400)
      if (plan.status !== 'pending') return ok({ ok: false, error: '该拆解方案已不在待确认状态' }, 400)
      plan.summary = typeof body.summary === 'string' ? body.summary : plan.summary
      plan.tasks = body.tasks.map(t => ({ ...t }))
      plan.updatedAt = new Date(Date.now() + (++window.__t6Tick) * 1000).toISOString()
      return ok({ ok: true, value: { planId: plan.id, taskCount: plan.tasks.length } })
    }
    if (action === 'checkPlanOverlap') {
      window.__t6Calls.push({ action, payload: body })
      return ok({ ok: true, value: { planId: body.planId, internal: [], external: [], alignment: null } })
    }
    if (action === 'confirmPlan') {
      window.__t6Calls.push({ action, payload: body })
      const project = window.__t6Snap.project
      const plan = project.plans.find(p => p.id === body.planId)
      if (!plan) return ok({ ok: false, error: '拆解方案不存在' }, 400)
      if (plan.status !== 'pending') return ok({ ok: false, error: '该拆解方案已不在待确认状态' }, 400)
      // Mirror host/engine.js _confirmPlanInPlace: exact NAME lookup; create on demand.
      const created = []
      const createdMilestones = []
      for (const t of body.tasks) {
        let m = null
        if (t.milestone) {
          m = project.milestones.find(x => x.name === t.milestone)
          if (!m) {
            m = { id: 'M-' + (project.milestones.length + 1), projectId: project.id, name: t.milestone, description: '', dueDate: null, startAt: null, offPeak: false }
            project.milestones.push(m)
            createdMilestones.push(m.id)
          }
        }
        created.push({ key: t.key, title: t.title, milestoneName: m ? m.name : null, milestoneId: m ? m.id : null })
      }
      plan.tasks = body.tasks.map(t => ({ ...t }))
      plan.status = 'confirmed'
      plan.confirmedAt = new Date().toISOString()
      plan.updatedAt = new Date(Date.now() + (++window.__t6Tick) * 1000).toISOString()
      window.__t6Created = created
      window.__t6CreatedMilestones = createdMilestones
      return ok({ ok: true, value: { planId: plan.id, taskIds: created.map((_, i) => 'T-' + (i + 1)) } })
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t6-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 48 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const cases = [
  { name: 'plan-milestone-edit-1440', size: '1440,1000', query: 'scenario=edit' },
  { name: 'plan-milestone-save-1440', size: '1440,1000', query: 'scenario=save' },
  { name: 'plan-milestone-confirm-1440', size: '1440,1000', query: 'scenario=confirm' },
  { name: 'plan-milestone-empty-1440', size: '1440,1000', query: 'scenario=empty&nomilestones=1' },
  { name: 'plan-milestone-no-milestones-edit-1440', size: '1440,1000', query: 'scenario=edit&nomilestones=1' },
  { name: 'plan-milestone-duplicate-1440', size: '1440,1000', query: 'scenario=duplicate' },
  { name: 'plan-milestone-edit-1024', size: '1024,900', query: 'scenario=edit' },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t6-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t6-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
  if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))
const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const edit = results['plan-milestone-edit-1440'] || {}
const save = results['plan-milestone-save-1440'] || {}
const confirm = results['plan-milestone-confirm-1440'] || {}
const empty = results['plan-milestone-empty-1440'] || {}
const narrow = results['plan-milestone-edit-1024'] || {}
const noMsEdit = results['plan-milestone-no-milestones-edit-1440'] || {}
const dup = results['plan-milestone-duplicate-1440'] || {}
const taskBy = (state, key) => ((state && state.tasks) || []).find(t => t.key === key) || {}
const editState = edit.state || {}
const e1 = taskBy(editState, 'pt-1')
const e2 = taskBy(editState, 'pt-2')
const e3 = taskBy(editState, 'pt-3')
const e4 = taskBy(editState, 'pt-4')
const e5 = taskBy(editState, 'pt-5')
add('edit: milestone field is a select (no free-text input), only real milestones + 不设置里程碑 as options', Boolean(editState.editing) && editState.tasks.length === 5 && editState.tasks.every(t => t.hasSelect && !t.freeText && !t.freeInputs.some(p => /里程碑/.test(p))) && (e1.options || []).length === 6 && e1.options[0].value === '' && e1.options[0].text === '不设置里程碑' && e1.options.slice(1).map(o => o.value).join(',') === 'M-1,M-2,M-3,M-4,M-5' && e1.options.slice(1).map(o => o.text).join('|') === 'v1 闲时纯勾选|v2 闲时+开始时间双门|v4 手动里程碑|同名里程碑（M-4）|同名里程碑（M-5）' && !(e1.options || []).some(o => o.text.includes('v1 闲时旧名')), JSON.stringify({ editing: editState.editing, t: editState.tasks && editState.tasks.map(t => ({ key: t.key, value: t.value, sel: t.selectedText, opts: t.options, freeInputs: t.freeInputs, freeText: t.freeText })) }))
add('edit: existing values preselect by exact real name; empty stays 不设置里程碑; stale/duplicate original values show clear notices and are not selected', e1.value === 'M-1' && e1.selectedText === 'v1 闲时纯勾选' && e2.value === '' && e2.selectedText === '不设置里程碑' && e3.value === '' && (e3.notes || []).some(n => n.includes('原值「v1 闲时旧名」不是当前工程的里程碑') && n.includes('不会提交') && n.includes('保存/确认后将清除')) && e4.value === '' && (e4.notes || []).some(n => n.includes('原值「同名里程碑」对应多个同名里程碑（M-4、M-5）') && n.includes('无法确定归属')) && e5.value === '' && (e1.notes || []).length === 0 && (e2.notes || []).length === 0, JSON.stringify({ e1: { v: e1.value, t: e1.selectedText, n: e1.notes }, e2: { v: e2.value, t: e2.selectedText, n: e2.notes }, e3: { v: e3.value, n: e3.notes }, e4: { v: e4.value, n: e4.notes }, e5: { v: e5.value, n: e5.notes } }))
add('save: selecting a duplicate-named milestone blocks 保存修改 with a clear error and no updatePlan RPC', (save.blocked || {}).updatePlanCalls === 0 && ((save.blocked || {}).state || {}).err && ((save.blocked || {}).state || {}).err.includes('里程碑无法唯一归属') && ((save.blocked || {}).state || {}).err.includes('M-5 同名') && ((save.blocked || {}).state || {}).err.includes('请先在「工程设置 → 里程碑」为同名里程碑改名'), JSON.stringify({ blocked: save.blocked, errs: (save.blocked || {}).state && ((save.blocked || {}).state || {}).err }))
add('save: after clearing the duplicate, updatePlan sends resolved REAL names/ids (selected by id, stale value dropped, no duplicate/unknown text)', (() => {
  const call = (save.savedCalls || []).find(c => c.action === 'updatePlan')
  if (!call) return false
  const t = (k) => call.payload.tasks.find(x => x.key === k) || {}
  return t('pt-1').milestone === 'v2 闲时+开始时间双门' && t('pt-1').milestoneId === 'M-2' && t('pt-2').milestone === null && t('pt-2').milestoneId === null && t('pt-3').milestone === 'v4 手动里程碑' && t('pt-3').milestoneId === 'M-3' && t('pt-4').milestone === null && t('pt-5').milestone === null && call.payload.tasks.every(x => x.milestone === null || ['v1 闲时纯勾选', 'v2 闲时+开始时间双门', 'v4 手动里程碑', '同名里程碑'].includes(x.milestone))
})(), JSON.stringify(((save.savedCalls || []).find(c => c.action === 'updatePlan') || {}).payload || null))
add('save: overview reflects the saved selections, re-open edit preselects them (回显), 取消编辑 discards the draft with no RPC', (() => {
  const tag = (state, key) => (taskBy(state, key).overviewMilestoneTags || []).join('|')
  const r1 = taskBy(save.reopened, 'pt-1')
  const r2 = taskBy(save.reopened, 'pt-2')
  const r3 = taskBy(save.reopened, 'pt-3')
  const r4 = taskBy(save.reopened, 'pt-4')
  const c2 = taskBy(save.cancelled, 'pt-2')
  const b2 = taskBy(save.beforeCancel, 'pt-2')
  const a2 = taskBy(save.afterCancelReopen, 'pt-2')
  return Boolean(save.saved && !save.saved.editing) && tag(save.saved, 'pt-1') === '◆ v2 闲时+开始时间双门' && tag(save.saved, 'pt-3') === '◆ v4 手动里程碑' && tag(save.saved, 'pt-4') === '' && tag(save.saved, 'pt-2') === '' && r1.value === 'M-2' && r1.selectedText === 'v2 闲时+开始时间双门' && r2.value === '' && r3.value === 'M-3' && r3.selectedText === 'v4 手动里程碑' && r4.value === '' && (r4.notes || []).length === 0 && save.cancelCallDelta === 0 && b2.value === 'M-1' && c2.value === '' && save.cancelled && !save.cancelled.editing && a2.value === ''
})(), JSON.stringify({ saved: save.saved && save.saved.tasks && save.saved.tasks.map(t => ({ key: t.key, tags: t.overviewMilestoneTags })), reopened: (save.reopened && save.reopened.tasks || []).map(t => ({ key: t.key, v: t.value, s: t.selectedText, n: t.notes })), beforeCancel: taskBy(save.beforeCancel, 'pt-2').value, cancelled: save.cancelled && save.cancelled.editing, cancelCallDelta: save.cancelCallDelta, after: taskBy(save.afterCancelReopen, 'pt-2').value, calls: (save.savedCalls || []).map(c => c.action) }))
add('confirm: selecting a duplicate name blocks 确认并开始 with no confirmPlan RPC and readable error', (confirm.blocked || {}).confirmPlanCalls === 0 && ((confirm.blocked || {}).state || {}).err && ((confirm.blocked || {}).state || {}).err.includes('里程碑无法唯一归属') && ((confirm.blocked || {}).state || {}).err.includes('M-4 同名'), JSON.stringify({ blocked: confirm.blocked }))
add('confirm: payload resolves every task to a real milestone by current name/id; stale dropped; mock engine assigns the exact real milestoneId, creates no new milestone', (() => {
  const call = (confirm.calls || []).find(c => c.action === 'confirmPlan')
  if (!call) return false
  const t = (k) => call.payload.tasks.find(x => x.key === k) || {}
  const c = (k) => (confirm.created || []).find(x => x.key === k) || {}
  return t('pt-1').milestone === 'v1 闲时纯勾选' && t('pt-1').milestoneId === 'M-1' && t('pt-2').milestone === 'v4 手动里程碑' && t('pt-2').milestoneId === 'M-3' && t('pt-3').milestone === null && t('pt-4').milestone === null && t('pt-5').milestone === 'v2 闲时+开始时间双门' && t('pt-5').milestoneId === 'M-2' && (confirm.created || []).length === 5 && c('pt-1').milestoneId === 'M-1' && c('pt-1').milestoneName === 'v1 闲时纯勾选' && c('pt-2').milestoneId === 'M-3' && c('pt-3').milestoneId === null && c('pt-4').milestoneId === null && c('pt-5').milestoneId === 'M-2' && (confirm.createdMilestones || []).length === 0 && !call.payload.tasks.some(x => x.milestone === 'v1 闲时旧名' || x.milestone === '同名里程碑')
})(), JSON.stringify({ payload: ((confirm.calls || []).find(c => c.action === 'confirmPlan') || {}).payload, created: confirm.created, createdMilestones: confirm.createdMilestones, actions: (confirm.calls || []).map(c => c.action) }))
add('empty milestones: honest empty-state note, only 不设置里程碑 option, stale original cleared on save, editing/confirm not blocked', (() => {
  const i = empty.initial || {}
  const t1 = taskBy(i, 'pt-1')
  const t3 = taskBy(i, 'pt-3')
  const call = (empty.calls || []).find(c => c.action === 'updatePlan')
  const saved = empty.saved || {}
  return i.editing === true && i.emptyNote.includes('当前工程暂无里程碑可选') && i.emptyNote.includes('不设置里程碑') && (t1.options || []).length === 1 && t1.options[0].value === '' && t1.options[0].text === '不设置里程碑' && t3.value === '' && (t3.notes || []).some(n => n.includes('不是当前工程的里程碑')) && !i.err && call && call.payload.tasks.every(x => x.milestone === null) && saved.editing === false && !saved.err && (empty.createdMilestones || []).length === 0
})(), JSON.stringify({ initial: empty.initial && { editing: empty.initial.editing, emptyNote: empty.initial.emptyNote, err: empty.initial.err, t: empty.initial.tasks && empty.initial.tasks.map(t => ({ k: t.key, v: t.value, o: t.options, n: t.notes })) }, calls: (empty.calls || []).map(c => c.action), saved: empty.saved && { editing: empty.saved.editing, err: empty.saved.err, tags: empty.saved.tasks && empty.saved.tasks.map(t => ({ k: t.key, tags: t.overviewMilestoneTags })) } }))
add('1024 narrow: milestone edit form keeps wrapping inside the dock (no document/plan horizontal overflow)', narrow && narrow.scenario === 'edit' && narrow.width >= 900 && narrow.width <= 1024 && narrow.state && narrow.state.editing && narrow.state.overflow && narrow.state.overflow.docScroll <= narrow.state.overflow.docClient + 1 && narrow.state.overflow.planOverflow <= 2, JSON.stringify({ width: narrow && narrow.width, state: narrow && narrow.state && { editing: narrow.state.editing, overflow: narrow.state.overflow, err: narrow.state.err } }))
add('no-milestones edit: empty-state note visible, selects still usable with only 不设置里程碑, stale originals flagged', Boolean(noMsEdit.state && noMsEdit.state.editing) && (noMsEdit.state.emptyNote || '').includes('当前工程暂无里程碑可选') && noMsEdit.state.tasks.every(t => t.hasSelect && (t.options || []).length === 1 && t.options[0].value === '' && t.options[0].text === '不设置里程碑') && taskBy(noMsEdit.state, 'pt-1').notes.length === 1 && taskBy(noMsEdit.state, 'pt-3').notes.length === 1 && !noMsEdit.state.err, JSON.stringify({ editing: noMsEdit.state && noMsEdit.state.editing, note: noMsEdit.state && noMsEdit.state.emptyNote, t: noMsEdit.state && noMsEdit.state.tasks.map(t => ({ k: t.key, v: t.value, o: t.options, n: t.notes })) }))
add('duplicate selection error is visible in the edit form and no confirmPlan RPC is sent', dup.blocked && dup.blocked.confirmPlanCalls === 0 && dup.blocked.state && dup.blocked.state.editing && (dup.blocked.state.err || '').includes('里程碑无法唯一归属') && (dup.blocked.state.err || '').includes('M-4 同名') && (dup.blocked.state.err || '').includes('请先在「工程设置 → 里程碑」为同名里程碑改名'), JSON.stringify(dup.blocked && { err: dup.blocked.state && dup.blocked.state.err, calls: dup.blocked.confirmPlanCalls }))
add('no runtime errors / screenshots written', Object.values(results).every(r => !r.error && !r.screenshotError), Object.entries(results).filter(([, r]) => r.error || r.screenshotError).map(([n, r]) => n + ': ' + (r.error || r.screenshotError)).join('; '))
let fail = 0
for (const check of checks) { console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`); if (!check.ok) fail += 1 }
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
