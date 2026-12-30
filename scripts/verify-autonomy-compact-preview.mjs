#!/usr/bin/env node
/**
 * R-15 / T-10 — real Workbench preview + before/after height measurement for the
 * compact "自主里程碑 / 计划开始" overview panel (AutonomyPanel).
 *
 * Usage:
 *   node scripts/verify-autonomy-compact-preview.mjs before   # baseline layout: measure + screenshots only (no compact assertions)
 *   node scripts/verify-autonomy-compact-preview.mjs          # after: measure + assert compact/default/reveal/actions/regression
 *
 * Real Workbench + real styles.js; stubs only RPC/state with a mutable fixture whose
 * offPeakWindow mirrors R-13 (DeepSeek default weekday peak rule + custom schedule).
 * Component-level preview only; no DSH state or P-15 data touched.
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
const evidenceDir = path.join(root, 'docs/evidence/t10', mode)
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'autonomy-compact-preview.html')
const resultPath = path.join(evidenceDir, 'autonomy-compact-result.json')
const metricsPath = path.join(evidenceDir, 'autonomy-compact-metrics.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t10-preview-'))
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const params = new URLSearchParams(location.search)
const phase = params.get('phase') === 'off' ? 'off' : 'peak'
const custom = params.get('custom') === '1'
const zero = params.get('zero') === '1'
const single = params.get('single') === '1'
window.__t10Phase = phase
window.__t10Custom = custom
window.__t10Calls = []
const now = Date.now()
const iso = offset => new Date(now + offset * 86400000).toISOString()
const dateOnly = offset => new Date(now + offset * 86400000).toISOString().slice(0, 10)
const localAt = (offset, hh, mm) => { const d = new Date(now + offset * 86400000); d.setHours(hh, mm || 0, 0, 0); const p = n => String(n).padStart(2, '0'); return dateOnly(offset) + 'T' + p(hh) + ':' + p(mm || 0) }
const PAST_START = localAt(-1, 9, 0)
const FUTURE_START = localAt(3, 10, 30)
const emptyLedger = { schemaVersion: 1, responsibilities: '', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] }
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '宿主/引擎', scopePaths: ['host/engine.js'], expertId: '', currentTaskId: single ? null : 'T-1', currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', responsibilities: '提示词', scopePaths: ['prompt-presets/'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', responsibilities: '对话框', scopePaths: ['client/main.jsx'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', responsibilities: 'UI 设计', scopePaths: ['client/styles.js'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
]
const baseMilestone = { projectId: 'P-15', description: '', dueDate: dateOnly(7), startAt: null, offPeak: false, autonomyStoppedAt: null, autonomyStatus: 'disabled', autonomyActive: false, autonomyReached: false, autonomyReason: 'no_start_at', offPeakActive: false, offPeakPhase: phase === 'off' ? 'off_peak' : 'peak', offPeakNextStartAt: null, offPeakNextEndAt: null, offPeakPausedTaskCount: 0 }
const ms1 = phase === 'off'
  ? { ...baseMilestone, id: 'M-1', name: 'v1 闲时纯开启（当前闲时运行中）', offPeak: true, autonomyStatus: 'active', autonomyActive: true, autonomyReached: true, autonomyReason: '', offPeakActive: true, offPeakPausedTaskCount: 0 }
  : { ...baseMilestone, id: 'M-1', name: 'v1 闲时纯开启（峰值暂停）', offPeak: true, autonomyStatus: 'scheduled', autonomyReason: 'outside_off_peak', offPeakPausedTaskCount: 1 }
const ms2 = { ...baseMilestone, id: 'M-2', name: 'v2 闲时双门 + 未来开始时间（未到开始时间）', startAt: FUTURE_START, offPeak: true, autonomyStatus: 'scheduled', autonomyReason: 'not_reached', offPeakPausedTaskCount: 0 }
const ms3 = { ...baseMilestone, id: 'M-3', name: 'v3 手动自定义开始时间（已到）', startAt: PAST_START, offPeak: false, autonomyStatus: 'active', autonomyActive: true, autonomyReached: true, autonomyReason: '' }
const ms4 = { ...baseMilestone, id: 'M-4', name: 'v4 已停止自主（保留开始时间与闲时）', startAt: PAST_START, offPeak: true, autonomyStoppedAt: iso(-0.05), autonomyStatus: 'stopped', autonomyReached: true, autonomyReason: 'stopped' }
const ms5 = { ...baseMilestone, id: 'M-5', name: 'v5 长名称里程碑：验证 1024 宽度下名称、开始时间与操作区不溢出也不互相遮挡', startAt: FUTURE_START, offPeak: false, autonomyStatus: 'scheduled', autonomyReason: 'not_reached' }
const allMilestones = [ms1, ms2, ms3, ms4, ms5]
const milestones = zero ? [] : (single ? [ms1] : allMilestones)
const baseTask = { priority: 'P1', dependencies: [], tags: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0, offPeakPausedAt: null, offPeakResumeAt: null, offPeakResumeCount: 0, requirementId: 'R-15', milestoneId: null, milestoneName: '', acceptanceCriteria: ['可验证'], deadline: dateOnly(2) }
const tasks = zero ? [] : [
  { ...baseTask, id: 'T-1', title: '峰值暂停/闲时运行的里程碑任务', boxId: 'BX-1', boxName: boxes[0].name, status: phase === 'off' ? 'running' : 'paused', milestoneId: 'M-1', milestoneName: ms1.name, priority: 'P0', ...(phase === 'off' ? {} : { offPeakPausedAt: iso(-0.1), offPeakResumeAt: new Date(now + 2.5 * 3600000).toISOString() }) },
  { ...baseTask, id: 'T-2', title: '就绪任务（看板对照）', boxId: 'BX-2', boxName: boxes[1].name, status: 'todo', milestoneId: 'M-2', milestoneName: ms2.name },
  { ...baseTask, id: 'T-3', title: '待验收任务（看板对照）', boxId: 'BX-3', boxName: boxes[2].name, status: 'review', milestoneId: 'M-3', milestoneName: ms3.name },
  { ...baseTask, id: 'T-4', title: '已完成任务（看板对照）', boxId: 'BX-4', boxName: boxes[3].name, status: 'done', milestoneId: 'M-5', milestoneName: ms5.name },
]
const audits = zero
  ? [{ id: 'AU-0', at: iso(-0.1), auto: true, autonomous: true, action: 'gate2_confirmed', offPeak: false, milestoneId: null, milestoneName: '', startAt: null, milestones: [], taskId: 'T-4', taskTitle: '已完成任务（看板对照）', planId: null, questionId: null, approval: null, basis: '已到开始时间：自动确认开工', detail: null }]
  : [
      { id: 'AU-1', at: iso(-0.3), auto: true, autonomous: true, action: 'plan_confirmed', offPeak: true, milestoneId: 'M-1', milestoneName: ms1.name, startAt: null, milestones: [{ id: 'M-1', name: ms1.name, startAt: null, offPeak: true }], taskId: null, planId: 'PL-80', questionId: null, approval: null, basis: '闲时时段：自动确认 PL-80', detail: null },
      { id: 'AU-2', at: iso(-0.2), auto: true, autonomous: true, action: 'task_resumed_off_peak', offPeak: true, milestoneId: 'M-1', milestoneName: ms1.name, startAt: null, milestones: [{ id: 'M-1', name: ms1.name, startAt: null, offPeak: true }], taskId: 'T-1', taskTitle: '峰值暂停/闲时运行的里程碑任务', planId: null, questionId: null, approval: null, basis: '下一闲时自动恢复（保留原 attempt=1）', detail: null },
      { id: 'AU-3', at: iso(-0.15), auto: true, autonomous: true, action: 'task_paused_off_peak', offPeak: true, milestoneId: 'M-1', milestoneName: ms1.name, startAt: null, milestones: [{ id: 'M-1', name: ms1.name, startAt: null, offPeak: true }], taskId: 'T-1', taskTitle: '峰值暂停/闲时运行的里程碑任务', planId: null, questionId: null, approval: null, basis: '峰值时段自动暂停（保留进度不变）', detail: { reason: 'peak_hour' } },
    ]
const win = {
  timezone: 'Asia/Shanghai', utcOffsetMinutes: 480, mode: custom ? 'custom' : 'deepseek', custom: custom ? '22:00-08:00' : '',
  label: '闲时（DeepSeek 半价时段）',
  summary: custom ? '自定义闲时（每日，北京时间）：22:00-08:00' : '周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时',
  windowText: custom ? '北京时间（UTC+8）自定义闲时：每日 22:00-08:00' : '北京时间（UTC+8）默认闲时（DeepSeek）：周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时',
  note: '默认按 DeepSeek API 官方口径；可在「工程设置 → 运行规则 → 闲时时段」自定义（留空 = 默认）',
  active: phase === 'off', phase: phase === 'off' ? 'off_peak' : 'peak',
  localDate: dateOnly(0), localTime: phase === 'off' ? '02:15' : '14:30',
  nextOffPeakStartAt: new Date(now + (phase === 'off' ? 2.5 : 1.5) * 3600000).toISOString(),
  nextOffPeakEndAt: new Date(now + (phase === 'off' ? 1 : 1.5 + 8) * 3600000).toISOString(),
  windowStartMs: now - 3600000, windowEndMs: now + 3600000, nextOffPeakStartMs: now + 5400000, nextOffPeakEndMs: now + 9000000,
}
const project = {
  id: 'P-15', name: '里程碑紧凑布局验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-15', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台',
  config: { vcs: { enabled: false, integrationBranch: 'steward/integration', prStrategy: 'perRequirement', prTarget: 'main', verifyCommand: '', worktreeCleanup: 'keep', worktreeBaseDir: '' }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, steward: { provider: 'deepseek', model: 'deepseek-chat', persona: '', permissionPreset: 'default', canWriteProjectFiles: false }, retry: { max: 3 }, patrol: { intervalSec: 60 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, board: { hiddenColumns: [], sortBy: 'priority' }, offPeak: { custom: custom ? '22:00-08:00' : '' } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones, requirements: [{ id: 'R-15', title: '自主里程碑区域紧凑化', status: 'in_progress' }],
  plans: [], questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat: [], autonomyAudit: audits, createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
window.__t10Snap = {
  now: iso(0), offPeakWindow: win,
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: tasks.length, running: phase === 'off' && !zero ? 1 : 0, paused: phase === 'peak' && !zero ? 1 : 0, review: zero ? 0 : 1, blocked: 0, done: zero ? 0 : 1, draft: 0 }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · 里程碑紧凑布局验收工程' }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: false, items: [] }, boxDirectory, pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
}
function freshSnap() {
  const s = window.__t10Snap
  const p = s.project
  window.__t10Snap = { ...s, project: { ...p, milestones: p.milestones.map(m => ({ ...m })), tasks: [...p.tasks], autonomyAudit: [...p.autonomyAudit] } }
  return window.__t10Snap
}
window.__t10Fresh = freshSnap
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
const scenario = params.get('scenario') || 'layout'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = sel => document.querySelector(sel)
const qa = sel => [...document.querySelectorAll(sel)]
async function waitFor(fn, timeout) { const limit = timeout || 9000; const start = Date.now(); while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(80) } return false }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
function row(id) { return q('.cw-autonomy-ms[data-milestone="' + id + '"]') || [...document.querySelectorAll('.cw-autonomy-ms')].find(el => clean(el.querySelector('.cw-autonomy-ms-name')).includes(id)) || null }
async function closeModal() {
  const mask = q('.cw-modal-mask')
  if (!mask) return
  const btn = mask.querySelector('button[aria-label="关闭"]') || [...mask.querySelectorAll('button')].find(b => clean(b) === '取消') || [...mask.querySelectorAll('button')].find(b => clean(b) === '关闭')
  if (btn) btn.click()
  await waitFor(() => !q('.cw-modal-mask')); await sleep(140)
}
function rowsInfo() {
  return qa('.cw-autonomy-ms').map(el => {
    const r = el.getBoundingClientRect()
    const actions = [...el.querySelectorAll('.cw-autonomy-ms-actions button')]
    const actionRects = actions.map(b => b.getBoundingClientRect())
    return {
      id: el.getAttribute('data-milestone') || '', offpeak: el.getAttribute('data-offpeak'), chip: clean(el.querySelector('.cw-autonomy-chip')),
      name: clean(el.querySelector('.cw-autonomy-ms-name')), start: clean(el.querySelector('.cw-autonomy-start')),
      actions: actions.map(clean), title: el.getAttribute('title') || '', nameTitle: el.querySelector('.cw-autonomy-ms-name') ? (el.querySelector('.cw-autonomy-ms-name').getAttribute('title') || '') : '',
      startTitle: el.querySelector('.cw-autonomy-start') ? (el.querySelector('.cw-autonomy-start').getAttribute('title') || '') : '',
      height: Math.round(r.height * 10) / 10, text: clean(el),
      actionOutOfRow: actionRects.filter(ar => ar.right > r.right + 1.5 || ar.left < r.left - 1.5).length,
      scrollOverflow: el.scrollWidth > el.clientWidth + 1,
    }
  })
}
function layoutMetrics() {
  const panel = q('.cw-autonomy-panel')
  if (!panel) return { panel: null }
  const r = panel.getBoundingClientRect()
  const filters = q('.cw-filters')
  const board = q('.cw-board')
  const cardRects = qa('.cw-card').map(c => c.getBoundingClientRect())
  const rows = rowsInfo()
  const toggle = q('.cw-autonomy-details-toggle')
  const auditBtn = q('.cw-autonomy-audit-toggle')
  const details = q('.cw-autonomy-details')
  const line = q('.cw-offpeak-panel-line')
  return {
    width: innerWidth, height: innerHeight,
    panelHeight: Math.round(r.height * 10) / 10, panelTop: Math.round(r.top), panelWidth: Math.round(r.width),
    filtersTop: filters ? Math.round(filters.getBoundingClientRect().top) : null,
    boardTop: board ? Math.round(board.getBoundingClientRect().top) : null,
    visibleCards: cardRects.filter(c => c.top >= 0 && c.top < innerHeight && c.bottom > 0).length,
    rows, rowCount: rows.length,
    rowHeights: rows.map(x => x.height), rowOverflow: rows.filter(x => x.scrollOverflow || x.actionOutOfRow > 0).length,
    windowLine: line ? { text: clean(line), phase: line.getAttribute('data-offpeak-phase'), height: Math.round(line.getBoundingClientRect().height * 10) / 10 } : null,
    headHeight: q('.cw-autonomy-head') ? Math.round(q('.cw-autonomy-head').getBoundingClientRect().height * 10) / 10 : null,
    overflow: { docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth, panelScroll: panel.scrollWidth, panelClient: panel.clientWidth },
    panelText: clean(panel), headText: clean(q('.cw-autonomy-head')),
    buttons: [...panel.querySelectorAll('button')].map(clean),
    toggle: toggle ? { text: clean(toggle), tag: toggle.tagName, expanded: toggle.getAttribute('aria-expanded'), controls: toggle.getAttribute('aria-controls'), title: toggle.getAttribute('title') || '' } : null,
    auditToggle: auditBtn ? { text: clean(auditBtn), expanded: auditBtn.getAttribute('aria-expanded') } : null,
    details: details ? { id: details.id, role: details.getAttribute('role'), ariaLabel: details.getAttribute('aria-label') || '', height: Math.round(details.getBoundingClientRect().height * 10) / 10, text: clean(details), rows: qa('.cw-autonomy-detail-row').map(clean), buttons: [...details.querySelectorAll('button')].map(clean) } : null,
    auditRows: qa('.cw-audit-row').map(clean),
  }
}
async function run() {
  const result = { scenario, mode: ${JSON.stringify(mode)}, phase: window.__t10Phase, custom: window.__t10Custom, width: innerWidth, height: innerHeight }
  await waitFor(() => !!q('.cw-top'))
  await waitFor(() => !!q('.cw-autonomy-panel') || (params.get('zero') === '1' && !!q('.cw-filters')))
  await sleep(200)
  if (scenario === 'layout') {
    result.metrics = layoutMetrics()
  } else if (scenario === 'details') {
    result.beforeOpen = layoutMetrics()
    const toggle = q('.cw-autonomy-details-toggle')
    if (!toggle) throw new Error('规则与详情 toggle missing')
    toggle.focus()
    result.focused = document.activeElement === toggle
    result.focusable = toggle.tabIndex >= 0 && toggle.tagName === 'BUTTON'
    toggle.click()
    await waitFor(() => !!q('.cw-autonomy-details')); await sleep(160)
    result.opened = layoutMetrics()
    const closeBtn = btnByText(q('.cw-autonomy-details'), '收起')
    result.closeButtonText = closeBtn ? clean(closeBtn) : ''
    if (closeBtn) closeBtn.click()
    await waitFor(() => !q('.cw-autonomy-details')); await sleep(140)
    result.closedByButton = layoutMetrics()
    q('.cw-autonomy-details-toggle').click()
    await waitFor(() => !!q('.cw-autonomy-details')); await sleep(140)
    result.reopened = !!q('.cw-autonomy-details')
    q('.cw-autonomy-details-toggle').click()
    await waitFor(() => !q('.cw-autonomy-details')); await sleep(140)
    result.closedByToggle = !q('.cw-autonomy-details')
    q('.cw-autonomy-details-toggle').click()
    await waitFor(() => !!q('.cw-autonomy-details')); await sleep(160)
    result.finalOpen = layoutMetrics()
    result.finalOpenState = !!q('.cw-autonomy-details')
  } else if (scenario === 'actions') {
    result.initial = layoutMetrics()
    const editOffPeak = row('M-1') ? btnByText(row('M-1'), '编辑闲时') : null
    result.foundEditOffPeak = !!editOffPeak
    if (editOffPeak) editOffPeak.click()
    await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    result.editOffPeakModal = { open: !!q('.cw-modal-mask .cw-modal'), title: clean(q('.cw-modal-mask .cw-modal-head')), offPeakCheckbox: !!q('.cw-modal-mask .cw-milestone-offpeak-field input[type="checkbox"]') }
    await closeModal()
    const editStart = row('M-3') ? btnByText(row('M-3'), '编辑开始') : null
    result.foundEditStart = !!editStart
    if (editStart) editStart.click()
    await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    result.editStartModal = { open: !!q('.cw-modal-mask .cw-modal'), title: clean(q('.cw-modal-mask .cw-modal-head')), startInput: !!q('.cw-modal-mask input[type="datetime-local"]') }
    await closeModal()
    const stop2 = row('M-2') ? btnByText(row('M-2'), '停止自主') : null
    result.foundStop = !!stop2
    if (stop2) stop2.click()
    await waitFor(() => !!(row('M-2') && clean(row('M-2')).includes('自主已停止'))); await sleep(200)
    result.afterStop = { row: rowsInfo().find(x => x.id === 'M-2') || null, panel: layoutMetrics() }
    const close2 = row('M-2') ? btnByText(row('M-2'), '关闭闲时') : null
    result.foundCloseOffPeak = !!close2
    if (close2) close2.click()
    await waitFor(() => !!(row('M-2') && row('M-2').getAttribute('data-offpeak') === 'false')); await sleep(220)
    result.afterCloseOffPeak = { row: rowsInfo().find(x => x.id === 'M-2') || null, panel: layoutMetrics() }
    const clear3 = row('M-3') ? btnByText(row('M-3'), '清除开始') : null
    result.foundClearStart = !!clear3
    if (clear3) clear3.click()
    await waitFor(() => !row('M-3')); await sleep(200)
    result.afterClearStart = { m3Present: !!row('M-3'), rows: rowsInfo(), panel: layoutMetrics() }
    const auditToggle = q('.cw-autonomy-audit-toggle')
    if (auditToggle) auditToggle.click()
    await waitFor(() => qa('.cw-audit-row').length > 0); await sleep(160)
    result.audit = { expanded: q('.cw-autonomy-audit-toggle') ? q('.cw-autonomy-audit-toggle').getAttribute('aria-expanded') : null, rows: qa('.cw-audit-row').map(clean) }
    result.calls = window.__t10Calls || []
  }
  result.calls = window.__t10Calls || []
  const pre = document.getElementById('t10-result'); pre.textContent = JSON.stringify(result); document.title = 'T10_DONE'
}
run().catch(error => { const pre = document.getElementById('t10-result'); pre.textContent = JSON.stringify({ scenario, mode: ${JSON.stringify(mode)}, error: String(error && error.stack || error) }); document.title = 'T10_DONE' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-10/R-15 自主里程碑紧凑布局 · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t10-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t10-result'); if (pre && !pre.textContent) { pre.textContent = JSON.stringify({ scenario: 'runtime-error', error: String(event.message || event.error), source: String(event.filename || ''), line: event.lineno || 0 }); document.title = 'T10_DONE'; } });</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    if (action === 'state') return ok({ ok: true, value: window.__t10Fresh() })
    if (action === 'pendingAlerts') return ok({ ok: true, value: { alerts: [], boxDirectory: window.__t10Snap.boxDirectory, pendingInputs: window.__t10Snap.pendingInputs } })
    if (action === 'saveMilestone' || action === 'stopMilestoneAutonomy') {
      window.__t10Calls.push({ action: action, payload: body })
      const project = window.__t10Snap.project
      const id = action === 'stopMilestoneAutonomy' ? body.milestoneId : body.id
      const m = project.milestones.find(x => x.id === id)
      if (!m) return ok({ ok: false, error: '里程碑不存在' }, 400)
      if (action === 'stopMilestoneAutonomy') {
        if (!m.startAt && !m.offPeak) return ok({ ok: false, error: '里程碑未设置开始时间且未启用闲时，无需停止自主' }, 400)
        if (!m.autonomyStoppedAt) m.autonomyStoppedAt = new Date().toISOString()
      } else {
        const hadStart = Object.prototype.hasOwnProperty.call(body, 'startAt')
        const hadOff = Object.prototype.hasOwnProperty.call(body, 'offPeak')
        if (hadOff && typeof body.offPeak !== 'boolean') return ok({ ok: false, error: '里程碑闲时开关必须为布尔值' }, 400)
        const prevStart = m.startAt || null
        const prevOff = m.offPeak === true
        const nextStart = hadStart ? (body.startAt || null) : prevStart
        const nextOff = hadOff ? body.offPeak === true : prevOff
        if ((hadStart && nextStart !== prevStart) || (hadOff && nextOff !== prevOff)) m.autonomyStoppedAt = null
        m.startAt = nextStart
        m.offPeak = nextOff
        if (typeof body.name === 'string') m.name = body.name
        if (typeof body.description === 'string') m.description = body.description
        if (Object.prototype.hasOwnProperty.call(body, 'dueDate')) m.dueDate = body.dueDate || null
      }
      if (m.autonomyStoppedAt) {
        m.autonomyStatus = 'stopped'; m.autonomyActive = false; m.autonomyReached = Boolean(m.startAt) || m.offPeak; m.autonomyReason = ''
      } else if (!m.startAt && !m.offPeak) {
        m.autonomyStatus = 'disabled'; m.autonomyActive = false; m.autonomyReached = false; m.autonomyReason = 'no_start_at'
      } else {
        const startMs = m.startAt ? new Date(m.startAt).getTime() : NaN
        if (m.startAt && Number.isNaN(startMs)) { m.autonomyStatus = 'invalid'; m.autonomyActive = false; m.autonomyReason = 'invalid_start_at' }
        else {
          const reached = !m.startAt || startMs <= Date.now()
          if (!reached) { m.autonomyStatus = 'scheduled'; m.autonomyActive = false; m.autonomyReached = false; m.autonomyReason = 'not_reached' }
          else if (m.offPeak && window.__t10Phase !== 'off') { m.autonomyStatus = 'scheduled'; m.autonomyActive = false; m.autonomyReached = true; m.autonomyReason = 'outside_off_peak' }
          else { m.autonomyStatus = 'active'; m.autonomyActive = true; m.autonomyReached = true; m.autonomyReason = '' }
        }
      }
      return ok({ ok: true, value: { milestoneId: m.id, startAt: m.startAt, autonomyStoppedAt: m.autonomyStoppedAt, offPeak: m.offPeak, autonomyActive: m.autonomyActive } })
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t10-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 48 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const layoutCases = [
  { name: 'autonomy-compact-peak-1440', size: '1440,1000', query: 'scenario=layout&phase=peak' },
  { name: 'autonomy-compact-off-1440', size: '1440,1000', query: 'scenario=layout&phase=off' },
  { name: 'autonomy-compact-peak-1920', size: '1920,1080', query: 'scenario=layout&phase=peak' },
  { name: 'autonomy-compact-peak-1024', size: '1024,900', query: 'scenario=layout&phase=peak' },
  { name: 'autonomy-compact-custom-1440', size: '1440,1000', query: 'scenario=layout&phase=peak&custom=1' },
  { name: 'autonomy-compact-zero-1440', size: '1440,1000', query: 'scenario=layout&phase=peak&zero=1' },
  { name: 'autonomy-compact-single-1440', size: '1440,1000', query: 'scenario=layout&phase=peak&single=1' },
]
const extraCases = [
  { name: 'autonomy-compact-details-1440', size: '1440,1000', query: 'scenario=details&phase=peak' },
  { name: 'autonomy-compact-details-custom-1440', size: '1440,1000', query: 'scenario=details&phase=peak&custom=1' },
  { name: 'autonomy-compact-actions-1440', size: '1440,1000', query: 'scenario=actions&phase=peak' },
]
const cases = mode === 'before' ? layoutCases : [...layoutCases, ...extraCases]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t10-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t10-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
  if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))
const metrics = {}
for (const c of layoutCases) {
  const r = results[c.name] || {}
  if (r.metrics) metrics[c.name] = r.metrics
}
fs.writeFileSync(metricsPath, JSON.stringify(metrics, null, 2))
if (mode === 'before') {
  let fail = 0
  for (const c of layoutCases) {
    const m = (results[c.name] || {}).metrics
    if (!m) { console.log('MEASURE FAIL ' + c.name + ' — ' + ((results[c.name] || {}).error || 'no metrics')); fail += 1; continue }
    console.log('MEASURED ' + c.name + '  panelHeight=' + m.panelHeight + 'px  head=' + m.headHeight + '  windowLine=' + (m.windowLine ? m.windowLine.height + 'px' : '-') + '  rows=' + m.rows.map(r => r.height).join('/') + '  filtersTop=' + m.filtersTop + '  boardTop=' + m.boardTop + '  visibleCards=' + m.visibleCards)
  }
  console.log('\\n基线测量完成（' + (layoutCases.length - fail) + '/' + layoutCases.length + '）；仅记录基线高度/截图，不执行紧凑断言。')
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
  process.exit(fail ? 1 : 0)
}
const beforeMetrics = fs.existsSync(path.join(root, 'docs/evidence/t10/before/autonomy-compact-metrics.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'docs/evidence/t10/before/autonomy-compact-metrics.json'), 'utf8')) : {}
const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const R = name => results[name] || {}
const M = name => R(name).metrics || {}
const peak = M('autonomy-compact-peak-1440')
const off = M('autonomy-compact-off-1440')
const m1920 = M('autonomy-compact-peak-1920')
const m1024 = M('autonomy-compact-peak-1024')
const customM = M('autonomy-compact-custom-1440')
const zeroM = M('autonomy-compact-zero-1440')
const singleM = M('autonomy-compact-single-1440')
const details = R('autonomy-compact-details-1440')
const detailsCustom = R('autonomy-compact-details-custom-1440')
const actions = R('autonomy-compact-actions-1440')
const rowOf = (m, id) => (m.rows || []).find(r => r.id === id) || {}
const pct = (a, b) => b ? Math.round((1 - a / b) * 1000) / 10 : 0
add('1440 default multi-milestone: panel height reduced by ≥50% vs baseline (before → after, pixels)', (() => {
  const b = (beforeMetrics['autonomy-compact-peak-1440'] || {}).panelHeight
  return Boolean(b && peak.panelHeight) && peak.panelHeight <= b * 0.5 + 1
})(), JSON.stringify({ before: (beforeMetrics['autonomy-compact-peak-1440'] || {}).panelHeight, after: peak.panelHeight, reductionPct: pct(peak.panelHeight, (beforeMetrics['autonomy-compact-peak-1440'] || {}).panelHeight), head: peak.headHeight, windowLine: peak.windowLine && peak.windowLine.height, rows: peak.rowHeights }))
add('1440 default: filters and task board move up (more board visible in the first screen)', (() => {
  const b = beforeMetrics['autonomy-compact-peak-1440'] || {}
  return Boolean(b.filtersTop != null && peak.filtersTop != null) && peak.filtersTop < b.filtersTop - 100 && peak.boardTop < b.boardTop - 100 && peak.visibleCards >= b.visibleCards
})(), JSON.stringify({ beforeFilters: (beforeMetrics['autonomy-compact-peak-1440'] || {}).filtersTop, afterFilters: peak.filtersTop, beforeBoard: (beforeMetrics['autonomy-compact-peak-1440'] || {}).boardTop, afterBoard: peak.boardTop, beforeCards: (beforeMetrics['autonomy-compact-peak-1440'] || {}).visibleCards, afterCards: peak.visibleCards }))
add('1440 default peak: header + counts, global current peak + next transition visible; long R-13 rule NOT repeated in default state', Boolean(peak.panel) !== true && (peak.panelText || '').includes('自主里程碑') && (peak.panelText || '').includes('1 个自主进行中') && (peak.panelText || '').includes('计划开始 3') && (peak.panelText || '').includes('已停止 1') && (peak.windowLine || {}).phase === 'peak' && (peak.windowLine || {}).text.includes('闲时（DeepSeek 半价时段）') && (peak.windowLine || {}).text.includes('当前峰值') && (peak.windowLine || {}).text.includes('下一闲时') && !(peak.windowLine || {}).text.includes('周一至周五') && !(peak.panelText || '').includes('周一至周五') && !(peak.panelText || '').includes('09:00–12:00') && !(peak.panelText || '').includes('闲时时段可在工程设置 → 运行规则') && !(peak.rows || []).some(r => (r.text || '').includes('默认闲时（DeepSeek）')) && (peak.rows || []).length === 5, JSON.stringify({ head: peak.headText, line: peak.windowLine, rows: (peak.rows || []).map(r => ({ id: r.id, chip: r.chip, name: r.name, start: r.start, text: r.text })) }))
add('1440 default peak: each milestone row shows chip + name + key time/next resume + unchanged actions on a single compact line', (() => {
  const r1 = rowOf(peak, 'M-1'), r2 = rowOf(peak, 'M-2'), r3 = rowOf(peak, 'M-3'), r4 = rowOf(peak, 'M-4'), r5 = rowOf(peak, 'M-5')
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  return r1.chip === '等待闲时（峰值暂停）' && r1.start.includes('下一闲时') && r1.start.includes('暂停 1') && eq(r1.actions, ['编辑闲时', '停止自主', '关闭闲时']) && r2.chip === '计划开始（闲时）' && r2.start.includes('开始 ') && r2.start.includes('下一闲时') && eq(r2.actions, ['编辑闲时', '停止自主', '关闭闲时', '清除开始']) && r3.chip === '自主进行中' && r3.start.startsWith('开始 ') && eq(r3.actions, ['编辑开始', '停止自主', '清除开始']) && r4.chip === '自主已停止' && r4.start.startsWith('开始 ') && eq(r4.actions, ['编辑闲时', '关闭闲时', '清除开始']) && r5.chip === '计划开始' && r5.start.startsWith('开始 ') && eq(r5.actions, ['编辑开始', '停止自主', '清除开始']) && r1.title.includes('峰值已自动停止') && r3.title.includes('已到开始时间') && (peak.rowHeights || []).every(h => h <= 44) && peak.rowOverflow === 0
})(), JSON.stringify({ rows: peak.rows, rowHeights: peak.rowHeights, rowOverflow: peak.rowOverflow }))
add('1440 default: no overflow, compact head/window line, 规则与详情 + 自动操作记录 toggles present with aria-expanded/controls', Boolean(peak.overflow) && peak.overflow.docScroll <= peak.overflow.docClient + 1 && peak.overflow.panelScroll <= peak.overflow.panelClient + 1 && peak.headHeight <= 32 && peak.windowLine.height <= 32 && peak.toggle && peak.toggle.tag === 'BUTTON' && peak.toggle.text.includes('规则与详情') && peak.toggle.expanded === 'false' && peak.toggle.controls && peak.auditToggle && peak.auditToggle.text.includes('自动操作记录 3') && peak.auditToggle.expanded === 'false' && peak.auditRows.length === 0, JSON.stringify({ overflow: peak.overflow, head: peak.headHeight, line: peak.windowLine, toggle: peak.toggle, audit: peak.auditToggle }))
add('1440 off-peak phase: current 闲时 + window end, M-1 闲时运行中 / M-2 计划开始（闲时）+ start + next window, manual rows unchanged', (() => {
  const r1 = rowOf(off, 'M-1'), r2 = rowOf(off, 'M-2'), r3 = rowOf(off, 'M-3')
  return (off.windowLine || {}).phase === 'off_peak' && (off.windowLine || {}).text.includes('当前闲时') && (off.windowLine || {}).text.includes('闲时结束') && r1.chip === '闲时运行中' && r1.start.includes('闲时结束') && r2.chip === '计划开始（闲时）' && r2.start.includes('开始 ') && (r2.start.includes('下一闲时') || r2.start.includes('闲时结束')) && r3.chip === '自主进行中' && !(off.panelText || '').includes('周一至周五') && !(off.rows || []).some(r => (r.text || '').includes('默认闲时（DeepSeek）')) && (off.rowHeights || []).every(h => h <= 44) && off.rowOverflow === 0
})(), JSON.stringify({ line: off.windowLine, rows: (off.rows || []).map(r => ({ id: r.id, chip: r.chip, start: r.start })) }))
add('1920: compact single-line rows, no overflow, same key info; panel still reduced vs baseline', (() => {
  const b = (beforeMetrics['autonomy-compact-peak-1920'] || {}).panelHeight
  return m1920.rows && m1920.rows.length === 5 && m1920.rowOverflow === 0 && (m1920.rowHeights || []).every(h => h <= 44) && m1920.overflow.docScroll <= m1920.overflow.docClient + 1 && m1920.overflow.panelScroll <= m1920.overflow.panelClient + 1 && (m1920.windowLine || {}).text.includes('当前峰值') && (m1920.windowLine || {}).text.includes('下一闲时') && (!b || m1920.panelHeight <= b * 0.55 + 1)
})(), JSON.stringify({ before: (beforeMetrics['autonomy-compact-peak-1920'] || {}).panelHeight, after: m1920.panelHeight, reductionPct: pct(m1920.panelHeight, (beforeMetrics['autonomy-compact-peak-1920'] || {}).panelHeight), overflow: m1920.overflow, rows: m1920.rowHeights }))
add('1024 narrow: no horizontal overflow/occlusion; long milestone name is ellipsized with full title; all actions remain visible/clickable', (() => {
  const r5 = rowOf(m1024, 'M-5')
  return m1024.rows && m1024.rows.length === 5 && m1024.overflow.docScroll <= m1024.overflow.docClient + 1 && m1024.overflow.panelScroll <= m1024.overflow.panelClient + 1 && m1024.rowOverflow === 0 && r5.nameTitle.includes('长名称里程碑') && r5.startTitle && JSON.stringify(r5.actions) === JSON.stringify(['编辑开始', '停止自主', '清除开始']) && (m1024.windowLine || {}).text.includes('当前峰值') && (m1024.windowLine || {}).text.includes('下一闲时') && (m1024.panelText || '').includes('自主里程碑')
})(), JSON.stringify({ overflow: m1024.overflow, rowOverflow: m1024.rowOverflow, rowHeights: m1024.rowHeights, r5: rowOf(m1024, 'M-5') }))
add('custom schedule (R-13): default line shows short 自定义 22:00-08:00 + phase/next without long rule; full custom rule only in details', Boolean(customM.windowLine) && customM.windowLine.text.includes('自定义 22:00-08:00') && customM.windowLine.text.includes('当前峰值') && customM.windowLine.text.includes('下一闲时') && !(customM.panelText || '').includes('北京时间（UTC+8）自定义闲时') && !(customM.panelText || '').includes('默认按 DeepSeek API') && detailsCustom.opened && detailsCustom.opened.details && detailsCustom.opened.details.text.includes('北京时间（UTC+8）自定义闲时：每日 22:00-08:00') && detailsCustom.opened.details.text.includes('默认按 DeepSeek API 官方口径'), JSON.stringify({ line: customM.windowLine, beforeOpenText: (customM.panelText || '').slice(0, 160), detailsText: detailsCustom.opened && detailsCustom.opened.details && detailsCustom.opened.details.text.slice(0, 260) }))
add('zero tracked milestones: compact empty state with audit toggle, no rows, no overflow', zeroM.rows && zeroM.rows.length === 0 && (zeroM.panelText || '').includes('当前未启用自主') && (zeroM.panelText || '').includes('当前工程没有启用中的自主里程碑') && zeroM.auditToggle && zeroM.auditToggle.text.includes('自动操作记录 1') && zeroM.windowLine === null && zeroM.overflow.docScroll <= zeroM.overflow.docClient + 1 && zeroM.panelHeight <= 100, JSON.stringify({ height: zeroM.panelHeight, text: (zeroM.panelText || '').slice(0, 220), line: zeroM.windowLine, toggle: zeroM.toggle, audit: zeroM.auditToggle }))
add('single milestone: one compact row, key info + actions intact', singleM.rows && singleM.rows.length === 1 && singleM.rows[0].chip === '等待闲时（峰值暂停）' && singleM.rows[0].start.includes('下一闲时') && JSON.stringify(singleM.rows[0].actions) === JSON.stringify(['编辑闲时', '停止自主', '关闭闲时']) && (singleM.windowLine || {}).text.includes('当前峰值') && singleM.rowOverflow === 0 && singleM.overflow.docScroll <= singleM.overflow.docClient + 1, JSON.stringify({ height: singleM.panelHeight, rows: singleM.rows, line: singleM.windowLine }))
add('details disclosure: keyboard-focusable button opens region (aria-expanded/aria-controls), shows full R-13 rule + note + general hint + per-milestone full start/hint, closes by 收起 and by toggle', (() => {
  const before = details.beforeOpen || {}
  const opened = (details.opened || {}).details || null
  const closed = details.closedByButton || {}
  const text = (opened && opened.text) || ''
  return details.focused === true && details.focusable === true && opened && opened.id && details.beforeOpen.toggle && details.beforeOpen.toggle.controls === opened.id && details.opened.toggle && details.opened.toggle.expanded === 'true' && opened.role === 'region' && text.includes('周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时') && text.includes('默认按 DeepSeek API 官方口径') && text.includes('工程设置 → 运行规则 → 闲时时段') && text.includes('到点且未停止（或闲时窗口内）时') && text.includes('闲时 北京时间（UTC+8）默认闲时（DeepSeek）') && text.includes('峰值已自动停止，等待') && (opened.rows || []).length === 5 && details.closeButtonText && details.closeButtonText.includes('收起') && details.closedByButton && details.closedByButton.details === null && details.closedByButton.toggle && details.closedByButton.toggle.expanded === 'false' && details.reopened === true && details.closedByToggle === true && details.finalOpenState === true && (details.finalOpen || {}).details && !(before.panelText || '').includes('周一至周五')
})(), JSON.stringify({ beforeToggle: (details.beforeOpen || {}).toggle, focus: details.focused, opened: details.opened && details.opened.details && { id: details.opened.details.id, role: details.opened.details.role, rows: details.opened.details.rows, text: details.opened.details.text.slice(0, 420) }, closed: { details: (details.closedByButton || {}).details, toggle: (details.closedByButton || {}).toggle }, reopened: details.reopened, closedByToggle: details.closedByToggle, finalOpen: details.finalOpenState }))
add('actions still work from the compact panel: 编辑闲时/编辑开始 open the original modals; 停止自主, 关闭闲时, 清除开始 call the original RPCs and update rows; 自动操作记录 expands', (() => {
  const calls = actions.calls || []
  const save = calls.filter(c => c.action === 'saveMilestone')
  const stop = calls.filter(c => c.action === 'stopMilestoneAutonomy')
  return actions.foundEditOffPeak && actions.editOffPeakModal && actions.editOffPeakModal.open && actions.editOffPeakModal.title.includes('编辑里程碑') && actions.editOffPeakModal.offPeakCheckbox === true && actions.foundEditStart && actions.editStartModal && actions.editStartModal.open && actions.editStartModal.title.includes('编辑里程碑') && actions.editStartModal.startInput === true && actions.foundStop && stop.some(c => c.payload.milestoneId === 'M-2') && actions.afterStop.row && actions.afterStop.row.chip === '自主已停止' && actions.afterStop.row.text.includes('自主已停止') && actions.foundCloseOffPeak && save.some(c => c.payload.id === 'M-2' && c.payload.offPeak === false && c.payload.startAt === '2027-01-01T10:30' || (c.payload.id === 'M-2' && c.payload.offPeak === false && c.payload.startAt)) && actions.afterCloseOffPeak.row && actions.afterCloseOffPeak.row.offpeak === 'false' && actions.afterCloseOffPeak.row.text.includes('计划开始') && actions.foundClearStart && save.some(c => c.payload.id === 'M-3' && c.payload.startAt === '') && actions.afterClearStart.m3Present === false && actions.afterStop.panel && actions.afterStop.panel.rowOverflow === 0 && actions.audit && actions.audit.expanded === 'true' && actions.audit.rows.length === 3
})(), JSON.stringify({ modal: actions.editOffPeakModal, editStart: actions.editStartModal, afterStop: actions.afterStop && actions.afterStop.row, afterClose: actions.afterCloseOffPeak && actions.afterCloseOffPeak.row, afterClear: { m3Present: (actions.afterClearStart || {}).m3Present, rowIds: ((actions.afterClearStart || {}).rows || []).map(r => r.id) }, calls: (actions.calls || []).map(c => ({ a: c.action, id: c.payload.milestoneId || c.payload.id, start: c.payload.startAt, off: c.payload.offPeak })), audit: actions.audit && { expanded: actions.audit.expanded, rows: actions.audit.rows.length } }))
add('no runtime errors / screenshots written', Object.values(results).every(r => !r.error && !r.screenshotError), Object.entries(results).filter(([, r]) => r.error || r.screenshotError).map(([n, r]) => n + ': ' + (r.error || r.screenshotError)).join('; '))
let fail = 0
for (const check of checks) { console.log((check.ok ? 'PASS' : 'FAIL') + '  ' + check.name + (check.ok ? '' : ' — ' + (check.detail || ''))); if (!check.ok) fail += 1 }
console.log('\\n结果：' + (checks.length - fail) + '/' + checks.length + ' 通过')
const base = beforeMetrics['autonomy-compact-peak-1440'] || {}
console.log('1440 默认多里程碑面板：改造前 ' + base.panelHeight + 'px → 改造后 ' + peak.panelHeight + 'px（降低 ' + pct(peak.panelHeight, base.panelHeight) + '%）；filtersTop ' + base.filtersTop + ' → ' + peak.filtersTop + '；boardTop ' + base.boardTop + ' → ' + peak.boardTop + '；可见任务卡 ' + base.visibleCards + ' → ' + peak.visibleCards)
console.log('截图：' + cases.map(c => c.name + '.png').join(', '))
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
