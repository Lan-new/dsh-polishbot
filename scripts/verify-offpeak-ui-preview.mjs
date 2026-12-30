#!/usr/bin/env node
/**
 * T-4/R-8 — real Workbench component preview for the off-peak (闲时) milestone UI.
 * Real Workbench/MilestoneModal/TimeView/TaskCard/TaskDetailModal + real styles.js;
 * stubs only RPC/state with a mutable fixture mirroring the T-3 contract
 * (snapshot.offPeakWindow, milestone.offPeak/autonomyStatus/autonomyReason,
 * task paused + offPeakPaused* fields, saveMilestone offPeak / stopMilestoneAutonomy).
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
const evidenceDir = path.join(root, 'docs/evidence/t4')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'offpeak-preview.html')
const resultPath = path.join(evidenceDir, 'offpeak-preview-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t4-preview-'))
const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const params = new URLSearchParams(location.search)
const phaseOff = params.get('phase') === 'off'
window.__t4Phase = phaseOff ? 'off_peak' : 'peak'
window.__t4Calls = []
window.__t4FailSave = false
const now = Date.now()
const day = 86400000
const iso = offset => new Date(now + offset * day).toISOString()
const dateOnly = offset => new Date(now + offset * day).toISOString().slice(0, 10)
const localAt = (offset, hh, mm) => { const d = new Date(now + offset * day); d.setHours(hh, mm || 0, 0, 0); const p = n => String(n).padStart(2, '0'); return dateOnly(offset) + 'T' + p(hh) + ':' + p(mm || 0) }
const PAST_START = localAt(-1, 9, 0)
const FUTURE_START = localAt(3, 10, 30)
const RESUME_AT = new Date(now + 2.5 * 3600000).toISOString()
window.__t4ResumeAt = RESUME_AT
window.__t4OffPeakWindow = {
  timezone: 'Asia/Shanghai', utcOffsetMinutes: 480, mode: 'deepseek', custom: '',
  label: '闲时（DeepSeek 半价时段）',
  summary: '周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时',
  windowText: '北京时间（UTC+8）默认闲时（DeepSeek）：周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时',
  note: '默认按 DeepSeek API 官方口径；可在「工程设置 → 运行规则 → 闲时时段」自定义（留空 = 默认）',
  active: phaseOff, phase: window.__t4Phase,
  localDate: dateOnly(0), localTime: phaseOff ? '02:15' : '14:30',
  windowStartMs: now - 3600000, windowEndMs: now + 3600000, nextOffPeakStartMs: now + 7200000, nextOffPeakEndMs: now + 10800000,
  nextOffPeakStartAt: new Date(now + (phaseOff ? 60000 : 2.5 * 3600000)).toISOString(),
  nextOffPeakEndAt: new Date(now + (phaseOff ? 3600000 : 2.5 * 3600000 + 8 * 3600000)).toISOString(),
}
const emptyLedger = { schemaVersion: 1, responsibilities: '', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] }
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '宿主/引擎', scopePaths: ['host/engine.js'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', responsibilities: '提示词', scopePaths: ['prompt-presets/'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', responsibilities: '对话框', scopePaths: ['client/main.jsx'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', responsibilities: 'UI 设计', scopePaths: ['client/styles.js'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: emptyLedger },
]
const milestones = [
  { id: 'M-1', projectId: 'P-15', name: 'v1 闲时纯勾选', description: '仅勾选闲时，无开始时间', dueDate: dateOnly(7), startAt: null, offPeak: true, autonomyStoppedAt: null, autonomyStatus: 'active', autonomyActive: true, autonomyReached: true, autonomyReason: '', offPeakActive: true, offPeakPhase: 'off_peak', offPeakPausedTaskCount: 0 },
  { id: 'M-2', projectId: 'P-15', name: 'v2 闲时+开始时间双门', description: '闲时 + 未来开始时间', dueDate: dateOnly(12), startAt: FUTURE_START, offPeak: true, autonomyStoppedAt: null, autonomyStatus: 'scheduled', autonomyActive: false, autonomyReached: false, autonomyReason: 'not_reached', offPeakActive: true, offPeakPhase: 'off_peak', offPeakPausedTaskCount: 0 },
  { id: 'M-3', projectId: 'P-15', name: 'v3 手动自定义开始时间', description: '未勾选闲时，保留自定义开始时间', dueDate: dateOnly(15), startAt: PAST_START, offPeak: false, autonomyStoppedAt: null, autonomyStatus: 'active', autonomyActive: true, autonomyReached: true, autonomyReason: '', offPeakActive: false, offPeakPhase: 'peak', offPeakPausedTaskCount: 0 },
  { id: 'M-4', projectId: 'P-15', name: 'v4 手动里程碑', description: '未勾选闲时且无开始时间', dueDate: dateOnly(20), startAt: null, offPeak: false, autonomyStoppedAt: null, autonomyStatus: 'disabled', autonomyActive: false, autonomyReached: false, autonomyReason: 'no_start_at', offPeakActive: false, offPeakPhase: 'peak', offPeakPausedTaskCount: 0 },
]
const baseTask = { priority: 'P1', dependencies: [], tags: [], touches: [], createdAt: iso(-3), updatedAt: iso(-1), autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0, offPeakPausedAt: null, offPeakResumeAt: null, offPeakResumeCount: 0 }
const tasks = [
  { ...baseTask, id: 'T-1', title: '闲时运行中的任务（峰值自动暂停）', description: 'M-1 闲时任务', acceptanceCriteria: ['可验证'], boxId: 'BX-1', boxName: boxes[0].name, status: phaseOff ? 'running' : 'paused', requirementId: 'R-8', milestoneId: 'M-1', milestoneName: 'v1 闲时纯勾选', deadline: dateOnly(2), ...(phaseOff ? {} : { offPeakPausedAt: iso(-0.15), offPeakResumeAt: RESUME_AT }), _pausedByOffPeak: !phaseOff },
  { ...baseTask, id: 'T-2', title: '闲时范围内的就绪任务', description: '等待下一闲时/空闲', acceptanceCriteria: ['可验证'], boxId: 'BX-2', boxName: boxes[1].name, status: 'ready', requirementId: 'R-8', milestoneId: 'M-1', milestoneName: 'v1 闲时纯勾选', deadline: dateOnly(3), ...(phaseOff ? {} : { holdReason: '等待闲时时段（周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时；当前北京时间 14:30 为峰值时段）后再派发' }) },
  { ...baseTask, id: 'T-3', title: '闲时双门的就绪任务', description: '到开始时间且闲时才派发', acceptanceCriteria: ['可验证'], boxId: 'BX-3', boxName: boxes[2].name, status: 'ready', requirementId: 'R-8', milestoneId: 'M-2', milestoneName: 'v2 闲时+开始时间双门', deadline: dateOnly(5), holdReason: '等待里程碑「v2 闲时+开始时间双门」开始时间到达后再派发', priority: 'P0' },
  { ...baseTask, id: 'T-4', title: '自定义开始时间的手动任务', description: '未勾选闲时的原自主规则', acceptanceCriteria: ['可验证'], boxId: 'BX-1', boxName: boxes[0].name, status: 'todo', requirementId: 'R-8', milestoneId: 'M-3', milestoneName: 'v3 手动自定义开始时间', deadline: dateOnly(4), priority: 'P2' },
  { ...baseTask, id: 'T-5', title: '无开始时间的手动任务', description: '行为不变', acceptanceCriteria: ['可验证'], boxId: 'BX-4', boxName: boxes[3].name, status: 'todo', requirementId: 'R-8', milestoneId: 'M-4', milestoneName: 'v4 手动里程碑', deadline: dateOnly(6), priority: 'P3' },
  { ...baseTask, id: 'T-6', title: '闲时范围内的待验收任务', description: '闲时自动验收', acceptanceCriteria: ['可验证'], boxId: 'BX-2', boxName: boxes[1].name, status: 'review', requirementId: 'R-8', milestoneId: 'M-1', milestoneName: 'v1 闲时纯勾选', deadline: dateOnly(1) },
]
function syncFixture() {
  const current = Date.now()
  for (const m of milestones) {
    if (m.id === 'M-1') { m.autonomyStatus = phaseOff ? 'active' : 'scheduled'; m.autonomyActive = phaseOff; m.autonomyReached = phaseOff; m.autonomyReason = phaseOff ? '' : 'outside_off_peak'; m.offPeakActive = phaseOff; m.offPeakPhase = phaseOff ? 'off_peak' : 'peak' }
    else if (m.id === 'M-2') { m.autonomyStatus = 'scheduled'; m.autonomyActive = false; m.autonomyReached = false; m.autonomyReason = 'not_reached'; m.offPeakActive = phaseOff; m.offPeakPhase = phaseOff ? 'off_peak' : 'peak' }
    m.offPeakPausedTaskCount = tasks.filter(t => t.milestoneId === m.id && t.status === 'paused' && t.offPeakPausedAt).length
  }
  for (const t of tasks) {
    const m = milestones.find(x => x.id === t.milestoneId) || null
    t.milestoneStartAt = m ? (m.startAt || null) : null
    t.milestoneOffPeak = Boolean(m && m.offPeak)
    t.milestoneAutonomyStatus = m ? m.autonomyStatus : 'disabled'
    t.milestoneAutonomyReason = m ? (m.autonomyReason || '') : 'no_milestone'
    t.autonomyActive = Boolean(m && m.autonomyActive)
  }
}
syncFixture()
const audit = [
  { id: 'AU-1', at: iso(-0.3), auto: true, autonomous: true, action: 'plan_confirmed', offPeak: true, milestoneId: 'M-1', milestoneName: 'v1 闲时纯勾选', startAt: null, milestones: [{ id: 'M-1', name: 'v1 闲时纯勾选', startAt: null, offPeak: true }], taskId: null, planId: 'PL-80', questionId: null, approval: null, basis: '闲时时段（周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时）：自动确认 PL-80（重叠自动放行）', detail: null },
  { id: 'AU-2', at: iso(-0.25), auto: true, autonomous: true, action: 'task_resumed_off_peak', offPeak: true, milestoneId: 'M-1', milestoneName: 'v1 闲时纯勾选', startAt: null, milestones: [{ id: 'M-1', name: 'v1 闲时纯勾选', startAt: null, offPeak: true }], taskId: 'T-1', taskTitle: '闲时运行中的任务（峰值自动暂停）', planId: null, questionId: null, approval: null, basis: '下一闲时自动恢复（保留原 attempt=1）', detail: null },
  { id: 'AU-3', at: iso(-0.2), auto: true, autonomous: true, action: 'task_paused_off_peak', offPeak: true, milestoneId: 'M-1', milestoneName: 'v1 闲时纯勾选', startAt: null, milestones: [{ id: 'M-3', name: 'v3', offPeak: true }], taskId: 'T-1', taskTitle: '闲时运行中的任务（峰值自动暂停）', planId: null, questionId: null, approval: null, basis: '峰值时段自动暂停；保留进度不变', detail: { reason: 'peak_hour' } },
  { id: 'AU-4', at: iso(-0.15), auto: true, autonomous: true, action: 'gate2_confirmed', offPeak: false, milestoneId: 'M-3', milestoneName: 'v3 手动自定义开始时间', startAt: PAST_START, milestones: [{ id: 'M-3', name: 'v3 手动自定义开始时间', startAt: PAST_START, offPeak: false }], taskId: 'T-4', taskTitle: '自定义开始时间的手动任务', planId: null, questionId: null, approval: null, basis: '已到开始时间：自动确认开工', detail: null },
]
const project = {
  id: 'P-15', name: '闲时 UI 验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-15', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台',
  config: { vcs: { enabled: false, integrationBranch: 'steward/integration', prStrategy: 'perRequirement', prTarget: 'main', verifyCommand: '', worktreeCleanup: 'keep', worktreeBaseDir: '' }, acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, steward: { provider: 'deepseek', model: 'deepseek-chat', persona: '', permissionPreset: 'default', canWriteProjectFiles: false }, retry: { max: 3 }, patrol: { intervalSec: 60 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, board: { hiddenColumns: [], sortBy: 'priority' } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones, requirements: [{ id: 'R-8', title: '里程碑闲时自主调度', status: 'in_progress' }],
  plans: [{
    id: 'PL-80', requirementId: 'R-8', status: 'pending', summary: '分工方案：闲时里程碑任务 + 普通里程碑任务混合。', updatedAt: iso(0),
    tasks: [
      { key: 'pt-1', title: '闲时里程碑内的工作包', description: '闲时自动开工', acceptanceCriteria: ['可验证'], boxId: 'BX-1', priority: 'P1', dependsOn: [], tags: [], touches: [], deadline: dateOnly(2), milestone: 'v1 闲时纯勾选' },
      { key: 'pt-2', title: '手动里程碑的工作包', description: '沿用原规则', acceptanceCriteria: ['可验证'], boxId: 'BX-2', priority: 'P2', dependsOn: [], tags: [], touches: [], deadline: dateOnly(4), milestone: 'v4 手动里程碑' },
    ],
  }],
  questions: [], alerts: [], userMessages: [], events: [], boxes, tasks, chat: [], autonomyAudit: audit, createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
const snap = {
  now: iso(0), offPeakWindow: window.__t4OffPeakWindow,
  projects: [{ id: project.id, name: project.name, workspaceDir: project.workspaceDir, archived: false, vcsEnabled: false, stewardStatus: 'idle', counts: { total: 6, running: phaseOff ? 1 : 0, paused: phaseOff ? 0 : 1, review: 1, blocked: 0, done: 0, draft: 2 }, openQuestions: 0, activeAlerts: 0 }],
  project, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · 闲时 UI 验收工程' }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
  experts: { available: false, items: [] }, boxDirectory, pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
}
window.__t4Snap = snap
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
const setterOf = el => Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype, 'value').set
function setNative(el, value) { if (!el) throw new Error('setNative missing'); setterOf(el).call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
async function goTab(label) { const btn = qa('.cw-tabs .cw-tab, .cw-tabs button').find(b => clean(b).includes(label)); if (!btn) throw new Error('tab missing ' + label); btn.click(); await sleep(220) }
async function closeModal() { const btn = q('.cw-modal-mask button[aria-label="关闭"]') || qa('.cw-modal-foot button').find(b => clean(b) === '取消'); if (btn) btn.click(); await waitFor(() => !q('.cw-modal-mask')); await sleep(150) }
async function openTime() { await waitFor(() => !!q('.cw-top')); const seg = [...document.querySelectorAll('.cw-seg button')].find(b => clean(b).includes('里程碑 / 截止视图')); if (!seg) throw new Error('time toggle missing'); seg.click(); await waitFor(() => !!q('.cw-time-view')); await sleep(240) }
function syncAll() {
  const project = window.__t4Snap.project
  const phase = window.__t4Phase
  const current = Date.now()
  for (const m of project.milestones) {
    m.startAt = m.startAt || null
    m.offPeak = m.offPeak === true
    m.autonomyStoppedAt = m.autonomyStoppedAt || null
    m.offPeakPausedTaskCount = project.tasks.filter(t => t && t.milestoneId === m.id && t.status === 'paused' && t.offPeakPausedAt).length
    if (m.autonomyStoppedAt) { m.autonomyStatus = 'stopped'; m.autonomyActive = false; m.autonomyReached = Boolean(m.startAt) || m.offPeak; m.autonomyReason = ''; continue }
    if (m.startAt && Number.isNaN(new Date(m.startAt).getTime())) { m.autonomyStatus = 'invalid'; m.autonomyActive = false; m.autonomyReason = 'invalid_start_at'; continue }
    const startReached = !m.startAt || new Date(m.startAt).getTime() <= current
    m.autonomyReached = m.offPeak ? startReached : (m.startAt ? startReached : false)
    if (m.offPeak) {
      m.offPeakActive = phase === 'off_peak'
      m.offPeakPhase = phase
      if (!startReached) { m.autonomyStatus = 'scheduled'; m.autonomyActive = false; m.autonomyReason = 'not_reached' }
      else if (phase === 'off_peak') { m.autonomyStatus = 'active'; m.autonomyActive = true; m.autonomyReason = '' }
      else { m.autonomyStatus = 'scheduled'; m.autonomyActive = false; m.autonomyReason = 'outside_off_peak' }
    } else if (m.startAt) {
      m.offPeakActive = false; m.offPeakPhase = 'peak'
      m.autonomyStatus = startReached ? 'active' : 'scheduled'; m.autonomyActive = startReached; m.autonomyReason = startReached ? '' : 'not_reached'
    } else { m.autonomyStatus = 'disabled'; m.autonomyActive = false; m.autonomyReason = 'no_start_at' }
  }
  for (const t of project.tasks) {
    const m = project.milestones.find(x => x.id === t.milestoneId) || null
    t.milestoneStartAt = m ? (m.startAt || null) : null
    t.milestoneOffPeak = Boolean(m && m.offPeak)
    t.milestoneAutonomyStatus = m ? m.autonomyStatus : 'disabled'
    t.milestoneAutonomyReason = m ? (m.autonomyReason || '') : 'no_milestone'
    t.autonomyActive = Boolean(m && m.autonomyActive)
    if (t.status === 'paused' && t._pausedByOffPeak && m && !(m.offPeak && !m.autonomyStoppedAt && phase === 'peak')) {
      t.status = 'running'; t.offPeakPausedAt = null; t.offPeakResumeAt = null; t.offPeakPaused = false; delete t.holdReason
    }
  }
  window.__t4Snap = { ...window.__t4Snap, project: { ...project, milestones: [...project.milestones], tasks: [...project.tasks], autonomyAudit: [...project.autonomyAudit], plans: [...project.plans] } }
}
function boardSnapshot() {
  const cards = {}
  for (const card of qa('.cw-card[data-task-id]')) {
    const id = card.getAttribute('data-task-id')
    cards[id] = { status: card.getAttribute('data-task-status'), text: clean(card), autonomyTag: clean(card.querySelector('.cw-autonomy-tag')), warnings: [...card.querySelectorAll('.cw-task-warning')].map(clean), tags: [...card.querySelectorAll('.cw-tag')].map(clean) }
  }
  const header = q('.cw-autonomy-panel')
  return { cards, panelText: clean(header), windowLine: clean(q('.cw-offpeak-panel-line')), phase: q('.cw-offpeak-panel-line') ? q('.cw-offpeak-panel-line').getAttribute('data-offpeak-phase') : null, msRows: qa('.cw-autonomy-ms').map(el => ({ text: clean(el), offpeak: el.getAttribute('data-offpeak'), chip: clean(el.querySelector('.cw-autonomy-chip')), start: clean(el.querySelector('.cw-autonomy-start')), title: el.getAttribute('title') || '', actions: [...el.querySelectorAll('.cw-autonomy-ms-actions button')].map(clean) })), detailsToggle: clean(q('.cw-autonomy-details-toggle')), hasDetailsOpen: !!q('.cw-autonomy-details'), stats: qa('.cw-stat-chip').map(clean), planNote: clean(q('.cw-plan-autonomy-note')) }
}
function headers() {
  return qa('.cw-time-section').map(sec => ({
    section: sec.getAttribute('data-section'), status: sec.getAttribute('data-autonomy-status'), offpeak: sec.getAttribute('data-offpeak'),
    title: clean(sec.querySelector('.cw-time-ms')), chip: clean(sec.querySelector('.cw-autonomy-chip')), start: clean(sec.querySelector('.cw-time-ms-start')),
    actions: [...sec.querySelectorAll('.cw-time-ms-actions button')].map(clean),
    groups: [...sec.querySelectorAll('.cw-time-group')].map(g => ({ key: g.getAttribute('data-group'), label: clean(g.querySelector('.cw-time-group-label')), count: Number(g.getAttribute('data-count')), rows: [...g.querySelectorAll('.cw-time-row')].map(r => ({ id: r.getAttribute('data-task-id'), status: r.getAttribute('data-status'), text: clean(r) })) })),
    rowOverflow: [...sec.querySelectorAll('.cw-time-row')].filter(el => el.scrollWidth > el.clientWidth + 2).length, sectionOverflow: sec.scrollWidth > sec.clientWidth + 2,
  }))
}
function modalState(modal) {
  const check = modal.querySelector('.cw-milestone-offpeak-field input[type="checkbox"]')
  return {
    title: clean(modal.querySelector('.cw-modal-head')), checkboxChecked: check ? check.checked : null, checkboxLabel: check ? check.getAttribute('aria-label') : '',
    windowText: clean(modal.querySelector('.cw-offpeak-check .cw-offpeak-range')), windowLine: clean(modal.querySelector('.cw-offpeak-window-line')),
    statusText: clean(modal.querySelector('.cw-milestone-start-status')), chip: clean(modal.querySelector('.cw-milestone-start-status .cw-autonomy-chip')),
    startValue: modal.querySelector('input[type="datetime-local"]') ? modal.querySelector('input[type="datetime-local"]').value : null,
    stopButton: !!btnByText(modal, '停止自主'), error: clean(modal.querySelector('.cw-banner.error')), text: clean(modal),
  }
}
async function run() {
  const result = { scenario, phase: window.__t4Phase, width: innerWidth, height: innerHeight, calls: [], fixtures: { offPeakWindow: window.__t4Snap.offPeakWindow, resumeAt: window.__t4ResumeAt } }
  await waitFor(() => !!q('.cw-top'))
  if (scenario === 'board') {
    await sleep(180)
    result.board = boardSnapshot()
    const detailsBtn = btnByText(q('.cw-autonomy-panel'), '规则与详情')
    if (detailsBtn) { detailsBtn.click(); await waitFor(() => !!q('.cw-autonomy-details')); await sleep(160) }
    result.panelDetails = q('.cw-autonomy-details') ? { text: clean(q('.cw-autonomy-details')), rows: qa('.cw-autonomy-detail-row').map(clean), toggle: clean(q('.cw-autonomy-details-toggle')), expanded: q('.cw-autonomy-details-toggle') ? q('.cw-autonomy-details-toggle').getAttribute('aria-expanded') : '' } : null
    if (q('.cw-autonomy-details')) { const closeBtn = btnByText(q('.cw-autonomy-details'), '收起'); if (closeBtn) closeBtn.click(); await waitFor(() => !q('.cw-autonomy-details')); await sleep(140) }
    result.panelDetailsClosed = !q('.cw-autonomy-details')
    btnByText(q('.cw-autonomy-panel'), '自动操作记录')?.click(); await sleep(160)
    result.audit = qa('.cw-audit-row').map(el => ({ action: el.getAttribute('data-audit-action'), text: clean(el) }))
  } else if (scenario === 'detail') {
    q('.cw-card[data-task-id="T-1"]')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(280)
    result.detail = { text: clean(q('.cw-modal-mask')), pausedBanner: clean(q('.cw-modal-mask [data-task-paused]')), chip: clean(q('.cw-task-autonomy .cw-autonomy-chip')), autoSection: clean(q('.cw-task-autonomy')), buttons: [...q('.cw-modal-mask').querySelectorAll('button')].map(clean), audit: qa('.cw-audit-row').map(el => clean(el)) }
  } else if (scenario === 'time') {
    await openTime(); result.headers = headers(); result.overflow = { docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth, viewOverflow: q('.cw-time-view') ? q('.cw-time-view').scrollWidth - q('.cw-time-view').clientWidth : null }
    result.panelText = clean(q('.cw-autonomy-panel')); result.windowLine = clean(q('.cw-offpeak-panel-line'))
  } else if (scenario === 'disable') {
    await openTime()
    result.before = headers()
    btnByText(q('.cw-time-section[data-section="M-1"]'), '关闭闲时')?.click()
    await waitFor(() => !!q('.cw-time-section[data-section="M-1"][data-autonomy-status="disabled"]')); await sleep(220)
    result.after = headers(); result.headers = result.after
    const boardSeg = [...document.querySelectorAll('.cw-seg button')].find(x => clean(x) === '看板')
    if (boardSeg) boardSeg.click()
    await waitFor(() => !!q('.cw-card[data-task-id="T-1"]')); await sleep(180)
    result.afterBoard = boardSnapshot(); result.audit = qa('.cw-autonomy-panel') ? clean(q('.cw-autonomy-panel')) : ''
  } else if (scenario === 'modal') {
    await goTab('工程设置')
    const findRow = id => qa('.cw-settings-milestone').find(r => clean(r).includes(id))
    btnByText(findRow('M-4'), '编辑')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    let modal = q('.cw-modal-mask')
    result.m4Before = modalState(modal)
    const check4 = modal.querySelector('.cw-milestone-offpeak-field input[type="checkbox"]')
    check4.click(); await sleep(140)
    result.m4Checked = modalState(modal)
    btnByText(modal.querySelector('.cw-modal-foot'), '保存')?.click(); await waitFor(() => !q('.cw-modal-mask')); await sleep(300)
    result.m4RowAfter = clean(findRow('M-4'))
    btnByText(findRow('M-4'), '编辑')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    modal = q('.cw-modal-mask')
    result.m4Reopened = modalState(modal)
    modal.querySelector('.cw-milestone-offpeak-field input[type="checkbox"]').click(); await sleep(140)
    result.m4Unchecked = modalState(modal)
    // simulate a failed save: readable error, checkbox state stays editable
    window.__t4FailSave = true
    btnByText(modal.querySelector('.cw-modal-foot'), '保存')?.click(); await sleep(320)
    result.m4SaveError = { open: !!q('.cw-modal-mask'), error: clean(q('.cw-modal-mask .cw-banner.error')), checkboxChecked: q('.cw-modal-mask input[type="checkbox"]') ? q('.cw-modal-mask input[type="checkbox"]').checked : null }
    window.__t4FailSave = false
    btnByText(modal.querySelector('.cw-modal-foot'), '保存')?.click(); await waitFor(() => !q('.cw-modal-mask')); await sleep(300)
    btnByText(findRow('M-4'), '编辑')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    modal = q('.cw-modal-mask')
    result.m4ReopenedUnchecked = modalState(modal)
    await closeModal()
    btnByText(findRow('M-1'), '编辑')?.click(); await waitFor(() => !!q('.cw-modal-mask .cw-modal')); await sleep(160)
    modal = q('.cw-modal-mask')
    result.m1Modal = modalState(modal)
  }
  result.calls = window.__t4Calls || []
  const pre = document.getElementById('t4-result'); pre.textContent = JSON.stringify(result); document.title = 'T4_DONE'
}
run().catch(error => { const pre = document.getElementById('t4-result'); pre.textContent = JSON.stringify({ scenario, error: String(error && error.stack || error) }); document.title = 'T4_DONE' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-4/R-8 里程碑闲时 UI · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t4-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t4-result'); if (pre && !pre.textContent) { pre.textContent = JSON.stringify({ scenario: 'runtime-error', error: String(event.message || event.error), source: String(event.filename || ''), line: event.lineno || 0 }); document.title = 'T4_DONE'; } });</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    if (action === 'state') return ok({ ok: true, value: window.__t4Snap })
    if (action === 'pendingAlerts') return ok({ ok: true, value: { alerts: [], boxDirectory: window.__t4Snap.boxDirectory, pendingInputs: window.__t4Snap.pendingInputs } })
    if (action === 'saveMilestone') {
      window.__t4Calls.push({ action, payload: body })
      if (window.__t4FailSave) return ok({ ok: false, error: '模拟保存失败：无法写入里程碑（请稍后重试）' }, 500)
      if (Object.prototype.hasOwnProperty.call(body, 'offPeak') && typeof body.offPeak !== 'boolean') return ok({ ok: false, error: '里程碑闲时开关必须为布尔值' }, 400)
      const project = window.__t4Snap.project
      let m = project.milestones.find(x => x.id === body.id)
      if (!m) { m = { id: 'M-' + (project.milestones.length + 1), projectId: project.id, name: '', description: '', dueDate: null, startAt: null, offPeak: false, autonomyStoppedAt: null }; project.milestones.push(m) }
      const previousStart = m.startAt || ''
      const previousOffPeak = m.offPeak === true
      const hasStart = Object.prototype.hasOwnProperty.call(body, 'startAt')
      const nextStart = hasStart ? (body.startAt || '') : previousStart
      const nextOffPeak = Object.prototype.hasOwnProperty.call(body, 'offPeak') ? body.offPeak === true : previousOffPeak
      if (nextOffPeak !== previousOffPeak || nextStart !== previousStart) m.autonomyStoppedAt = null
      m.startAt = nextStart || null
      m.offPeak = nextOffPeak
      m.name = body.name || m.name; m.description = body.description || ''; m.dueDate = body.dueDate || null
      syncAll()
      return ok({ ok: true, value: { milestoneId: m.id, startAt: m.startAt, autonomyStoppedAt: m.autonomyStoppedAt, offPeak: m.offPeak } })
    }
    if (action === 'stopMilestoneAutonomy') {
      window.__t4Calls.push({ action, payload: body })
      const project = window.__t4Snap.project
      const m = project.milestones.find(x => x.id === body.milestoneId)
      if (!m) return ok({ ok: false, error: '里程碑不存在' }, 400)
      if (!m.startAt && !m.offPeak) return ok({ ok: false, error: '里程碑未设置开始时间且未启用闲时，无需停止自主' }, 400)
      if (!m.autonomyStoppedAt) m.autonomyStoppedAt = new Date().toISOString()
      syncAll()
      return ok({ ok: true, value: { milestoneId: m.id, startAt: m.startAt, autonomyStoppedAt: m.autonomyStoppedAt, offPeak: m.offPeak, autonomyActive: false } })
    }
    if (action === 'taskDetail') {
      const project = window.__t4Snap.project
      const task = project.tasks.find(t => t.id === body.taskId)
      if (!task) return ok({ ok: false, error: '任务不存在' }, 404)
      const box = project.boxes.find(b => b.id === task.boxId) || null
      return ok({ ok: true, value: { task, events: [], artifacts: [], dependencies: [], successors: [], requirement: null, box, questions: [], milestones: project.milestones.map(m => ({ ...m })), autonomyAudit: project.autonomyAudit.filter(e => e.taskId === task.id), gates: project.config.gates } })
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t4-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 48 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const cases = [
  { name: 'offpeak-board-peak-1440', size: '1440,1000', query: 'scenario=board&phase=peak' },
  { name: 'offpeak-task-paused-1440', size: '1440,1000', query: 'scenario=detail&phase=peak' },
  { name: 'offpeak-time-off-1440', size: '1440,1000', query: 'scenario=time&phase=off' },
  { name: 'offpeak-time-peak-1440', size: '1440,1000', query: 'scenario=time&phase=peak' },
  { name: 'offpeak-time-peak-1024', size: '1024,900', query: 'scenario=time&phase=peak' },
  { name: 'offpeak-time-peak-760', size: '760,900', query: 'scenario=time&phase=peak' },
  { name: 'offpeak-modal-1440', size: '1440,1000', query: 'scenario=modal&phase=peak' },
  { name: 'offpeak-disable-1440', size: '1440,1000', query: 'scenario=disable&phase=off' },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t4-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t4-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=9000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
  if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))
const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const board = (results['offpeak-board-peak-1440'] || {}).board || {}
const bAudit = results['offpeak-board-peak-1440'] || {}
const detail = (results['offpeak-task-paused-1440'] || {}).detail || {}
const off = results['offpeak-time-off-1440'] || {}
const peak = results['offpeak-time-peak-1440'] || {}
const m1024 = results['offpeak-time-peak-1024'] || {}
const m760 = results['offpeak-time-peak-760'] || {}
const modal = results['offpeak-modal-1440'] || {}
const disable = results['offpeak-disable-1440'] || {}
const hdr = (res, id) => ((res.headers || []).find(x => x.section === id) || {})
add('R-8 peak board (compact T-10): off-peak line shows label/current peak/next window/mode only; M-1 等待闲时 + next window + paused count; M-2 计划开始（闲时）+ start + next window; M-3 manual unchanged; M-4 hidden; long rule not repeated in default state', (board.windowLine || '').includes('闲时（DeepSeek 半价时段）') && (board.windowLine || '').includes('当前峰值') && (board.windowLine || '').includes('下一闲时') && (board.windowLine || '').includes('默认口径') && !(board.windowLine || '').includes('周一至周五') && board.phase === 'peak' && !board.hasDetailsOpen && (board.msRows || []).some(r => r.offpeak === 'true' && r.chip === '等待闲时（峰值暂停）' && r.text.includes('下一闲时') && r.text.includes('暂停 1')) && (board.msRows || []).some(r => r.offpeak === 'true' && r.chip === '计划开始（闲时）' && r.text.includes('开始 ') && r.text.includes('下一闲时')) && (board.msRows || []).some(r => r.offpeak === 'false' && r.chip === '自主进行中' && r.text.includes('开始 ')) && !(board.msRows || []).some(r => r.text.includes('v4 手动里程碑')) && !(board.msRows || []).some(r => r.text.includes('默认闲时（DeepSeek）')) && !(board.panelText || '').includes('周一至周五'), JSON.stringify({ window: board.windowLine, phase: board.phase, rows: (board.msRows || []).map(r => ({ chip: r.chip, off: r.offpeak, start: r.start, actions: r.actions, text: r.text.slice(0, 90) })) }))
add('R-8/T-10 peak board details disclosure: 规则与详情 opens a region with the full R-13 rule/note/general hint + per-milestone full start/hint, then closes; default DOM has no details', (() => { const d = bAudit.panelDetails || {}; return bAudit.panelDetailsClosed === true && Boolean(d.text) && d.text.includes('周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时') && d.text.includes('默认按 DeepSeek API 官方口径') && d.text.includes('工程设置 → 运行规则 → 闲时时段') && d.text.includes('到点且未停止（或闲时窗口内）时') && d.text.includes('闲时 北京时间（UTC+8）默认闲时（DeepSeek）') && d.text.includes('峰值已自动停止，等待') && (d.rows || []).length === 3 && d.expanded === 'true' && (d.toggle || '').includes('规则与详情') })(), JSON.stringify({ closed: bAudit.panelDetailsClosed, toggle: (bAudit.board || {}).detailsToggle, details: bAudit.panelDetails && { rows: (bAudit.panelDetails.rows || []).length, text: (bAudit.panelDetails.text || '').slice(0, 360), toggle: bAudit.panelDetails.toggle, expanded: bAudit.panelDetails.expanded } }))
add('R-8 peak board: paused task card (T-1) shows 暂停/峰值暂停/next-resume warning; off-peak ready T-2 shows 等待闲时; M-2 task 计划开始（闲时）; manual T-4 自主中; M-4 task no autonomy tag', board.cards && board.cards['T-1'] && board.cards['T-1'].status === 'paused' && board.cards['T-1'].autonomyTag === '峰值暂停' && board.cards['T-1'].warnings.some(w => w.includes('峰值暂停') && w.includes('下一闲时') && w.includes('保留原 attempt')) && board.cards['T-2'].autonomyTag === '等待闲时' && board.cards['T-3'].autonomyTag === '计划开始（闲时）' && board.cards['T-4'].autonomyTag === '自主中' && board.cards['T-5'].autonomyTag === '' && (board.stats || []).some(s => s.includes('暂停') && s.includes('1')), JSON.stringify({ t1: board.cards && board.cards['T-1'], t2: board.cards && board.cards['T-2'], t3: board.cards && board.cards['T-3'], t4: board.cards && board.cards['T-4'], stats: board.stats }))
add('R-8 audit: T-3 off-peak actions labelled 峰值自动暂停 / 下一闲时自动恢复 and tagged 闲时; existing T-50 audit labels preserved', (bAudit.audit || []).some(r => r.action === 'task_paused_off_peak' && r.text.includes('峰值自动暂停') && r.text.includes('闲时')) && (bAudit.audit || []).some(r => r.action === 'task_resumed_off_peak' && r.text.includes('下一闲时自动恢复')) && (bAudit.audit || []).some(r => r.action === 'plan_confirmed' && r.text.includes('自动确认分工方案')), JSON.stringify((bAudit.audit || []).map(r => r.text.slice(0, 80))))
add('R-8 paused task detail: paused banner/next-resume/window + chip 峰值暂停 + manual cancel available + audit rows', (detail.pausedBanner || '').includes('峰值暂停（闲时调度）') && (detail.pausedBanner || '').includes('下一闲时') && (detail.pausedBanner || '').includes('保留原 attempt/分支/worktree/进度') && (detail.pausedBanner || '').includes('可手动取消任务') && detail.chip === '峰值暂停' && (detail.buttons || []).some(b => b.includes('取消任务')) && (detail.audit || []).length >= 2, JSON.stringify({ banner: (detail.pausedBanner || '').slice(0, 140), chip: detail.chip, buttons: detail.buttons, audit: (detail.audit || []).map(x => x.slice(0, 60)) }))
add('R-8 off-peak time view: M-1 闲时运行中 + window, M-2 计划开始（闲时）+ window+start, M-3 自主进行中 + start (manual unchanged), M-4 no chip/start; close/halt actions', hdr(off, 'M-1').chip === '闲时运行中' && hdr(off, 'M-1').offpeak === 'true' && (hdr(off, 'M-1').start || '').startsWith('闲时 北京时间（UTC+8）默认闲时（DeepSeek）') && hdr(off, 'M-1').actions.includes('关闭闲时') && hdr(off, 'M-1').actions.includes('停止自主') && hdr(off, 'M-2').chip === '计划开始（闲时）' && (hdr(off, 'M-2').start || '').includes('· 开始 ') && hdr(off, 'M-3').chip === '自主进行中' && (hdr(off, 'M-3').start || '').startsWith('开始 ') && !hdr(off, 'M-3').actions.includes('关闭闲时') && hdr(off, 'M-4').status === 'disabled' && hdr(off, 'M-4').chip === '' && hdr(off, 'M-4').start === '' && hdr(off, 'M-4').actions.join(',') === '设置开始', JSON.stringify({ M1: hdr(off, 'M-1'), M2: hdr(off, 'M-2'), M3: hdr(off, 'M-3'), M4: hdr(off, 'M-4') }))
add('R-8 peak time view: M-1 等待闲时（峰值暂停）+ window, M-2 计划开始（闲时）, M-3 手动自主 unchanged, 暂停 group with T-1 paused row; window/phase line present', hdr(peak, 'M-1').chip === '等待闲时（峰值暂停）' && (hdr(peak, 'M-1').start || '').startsWith('闲时 北京时间（UTC+8）默认闲时（DeepSeek）') && hdr(peak, 'M-2').chip === '计划开始（闲时）' && hdr(peak, 'M-3').chip === '自主进行中' && (peak.panelText || '').includes('当前峰值') && (hdr(peak, 'M-1').groups || []).some(g => g.key === 'paused' && g.count === 1 && g.rows.some(r => r.id === 'T-1' && r.status === 'paused')) && (hdr(peak, 'M-1').groups || []).some(g => g.key === 'active' && g.count === 1 && g.rows.some(r => r.id === 'T-6')), JSON.stringify({ M1: hdr(peak, 'M-1'), panel: (peak.panelText || '').slice(0, 120) }))
add('R-8 narrow 1024/760: off-peak window/start text + actions + paused group wrap with no row/section/view/doc overflow', [m1024, m760].every(r => r.headers && r.headers.length === 4 && r.headers.every(x => x.rowOverflow === 0 && x.sectionOverflow === false) && r.overflow && r.overflow.docScroll <= r.overflow.docClient + 1 && (r.overflow.viewOverflow || 0) <= 2 && r.headers.some(x => x.chip === '等待闲时（峰值暂停）')), JSON.stringify([m1024, m760].map(r => ({ w: r.width, ov: r.overflow, h: (r.headers || []).map(x => ({ s: x.section, row: x.rowOverflow, sec: x.sectionOverflow, text: (x.start || '').slice(0, 40) })) }))))
add('R-8 milestone modal: 闲时 checkbox (checked label + Beijing window + phase/next), save offPeak true → reopen checked (回显), save error readable + still editable, uncheck + save offPeak false → reopen unchecked; M-1 checkbox checked + 等待闲时（峰值暂停）+ stop button', (modal.m4Before || {}).checkboxChecked === false && (modal.m4Before || {}).checkboxLabel === '闲时（DeepSeek 半价时段）' && ((modal.m4Before || {}).windowLine || '').includes('当前峰值') && ((modal.m4Before || {}).windowLine || '').includes('下一闲时') && (modal.m4Checked || {}).checkboxChecked === true && (modal.calls || []).some(c => c.action === 'saveMilestone' && c.payload.id === 'M-4' && c.payload.offPeak === true) && (modal.m4Reopened || {}).checkboxChecked === true && (modal.m4SaveError || {}).error.includes('模拟保存失败') && (modal.m4SaveError || {}).open === true && (modal.m4SaveError || {}).checkboxChecked === false && (modal.calls || []).some(c => c.action === 'saveMilestone' && c.payload.id === 'M-4' && c.payload.offPeak === false) && (modal.m4ReopenedUnchecked || {}).checkboxChecked === false && (modal.m1Modal || {}).checkboxChecked === true && (modal.m1Modal || {}).chip === '等待闲时（峰值暂停）' && (modal.m1Modal || {}).stopButton === true, JSON.stringify({ before: modal.m4Before, calls: (modal.calls || []).map(c => ({ a: c.action, id: c.payload.id, o: c.payload.offPeak, s: c.payload.startAt })), err: modal.m4SaveError, m1: modal.m1Modal }))
add('R-8 uncheck/关闭闲时: off-phase M-1 active → click 关闭闲时 → saveMilestone offPeak:false, M-1 disabled/no chip/no start, T-1 loses 闲时运行中 tag, audit history preserved', (disable.calls || []).some(c => c.action === 'saveMilestone' && c.payload.id === 'M-1' && c.payload.offPeak === false) && hdr(disable, 'M-1').status === 'disabled' && hdr(disable, 'M-1').offpeak === 'false' && hdr(disable, 'M-1').chip === '' && hdr(disable, 'M-1').start === '' && (disable.afterBoard || {}).cards && (disable.afterBoard.cards['T-1'] || {}).autonomyTag === '' && (disable.afterBoard || {}).panelText && (disable.afterBoard.panelText || '').includes('自动操作记录 4') && (disable.afterBoard || {}).msRows && !(disable.afterBoard || {}).msRows.some(r => r.text.includes('v1 闲时纯勾选')), JSON.stringify({ beforeM1: hdr(disable, 'M-1'), afterM1: hdr(disable, 'M-1'), card: disable.afterBoard && disable.afterBoard.cards && disable.afterBoard.cards['T-1'], panel: (disable.afterBoard && disable.afterBoard.panelText || '').slice(0, 140), calls: (disable.calls || []).map(c => ({ a: c.action, o: c.payload.offPeak })) }))
add('no runtime errors / screenshots written', Object.values(results).every(r => !r.error && !r.screenshotError), Object.entries(results).filter(([, r]) => r.error || r.screenshotError).map(([n, r]) => n + ': ' + (r.error || r.screenshotError)).join('; '))
let fail = 0
for (const check of checks) { console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`); if (!check.ok) fail += 1 }
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
