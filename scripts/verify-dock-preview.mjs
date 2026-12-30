#!/usr/bin/env node
/**
 * R-12 / T-39 — real production Steward Dock + plan-confirmation card preview.
 *
 * Bundles the REAL client/main.jsx `Workbench` + styles.js with React 18 /
 * ReactDOM 18 from the DSH checkout, stubs only RPC/state/uploadFile with a
 * deterministic fixture, and renders in headless Edge. It is a component-level
 * preview, NOT the running DSH workbench and it touches no DSH state / P-3 files.
 *
 * The preview simulates real composer interactions through the DOM:
 *   - file input pick → mock uploadFile receipts → pending attachment rail
 *     (image thumbnail + file card) → clicking the image opens the lightbox;
 *   - extension slots (`collab.stewardComposer.suggestions` / `.tools`) render
 *     real preview content and record the unchanged `extensionProps` contract;
 *   - optional send: type + click 发送给管家 and inspect the submitRequirement
 *     payload (text + receipt/attachment refs) and composer clear.
 *
 * Outputs (docs/evidence/t39):
 *   dock-preview.html (self-contained)
 *   dock-1920.png / dock-1440.png / dock-1024.png
 *   dock-plan-1440.png / dock-plan-1024.png
 *   dock-plus-1440.png / dock-lightbox-1440.png
 *   dock-preview-result.json
 *   (plan-overview / alignment / edit / overlap / stress screenshots are copied
 *    from the real T-19 PlanEditor preview — see plan-*.png in this directory.)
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
const evidenceDir = path.join(root, 'docs/evidence/t39')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'dock-preview.html')
const resultPath = path.join(evidenceDir, 'dock-preview-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t39-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}

const params = new URLSearchParams(location.search)
const auto = params.get('auto') === '1'
const now = Date.now()
const day = 86400000
const dateOnly = offset => new Date(now + offset * day).toISOString().slice(0, 10)
const iso = offset => new Date(now + offset * day).toISOString()

const tasks = [
  { id: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', priority: 'P0', status: 'done', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', dependencies: [], tags: ['账本', '数据模型'], touches: [], milestoneId: 'M-1', milestoneName: 'v0.3 账本与上下文对齐', deadline: dateOnly(-3), reworkRound: 0, retryCount: 0, autoAccepted: true, autoAcceptedAt: iso(-3), branch: 'task/t-26-ledger', description: '为协作框建立可持久化的交接账本。', acceptanceCriteria: ['账本字段按 T-26 契约落盘'] },
  { id: 'T-33', title: '调研现有工作台界面并产出团队化 UI 重设计方案', priority: 'P1', status: 'done', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', dependencies: [], tags: ['设计'], touches: [], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(-1), reworkRound: 0, retryCount: 0, autoAccepted: true, autoAcceptedAt: iso(-1), branch: 'task/t-33-ui-design', description: '产出 T-33 设计文档与 T-34 高保真预览。', acceptanceCriteria: ['设计文档通过评审'] },
  { id: 'T-27', title: '账本接入会话与验收流程：回报同步、验收/合并后自动写回、管家可读', priority: 'P0', status: 'running', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', dependencies: ['T-26'], tags: ['账本', '回报'], touches: ['host/engine.js', 'host/index.js'], milestoneId: 'M-1', milestoneName: 'v0.3 账本与上下文对齐', deadline: dateOnly(2), reworkRound: 0, retryCount: 0, autoAccepted: false, isStalled: false, branch: 'task/t-27-ledger', description: '账本写入回报同步与验收/合并后自动写回。', acceptanceCriteria: ['回报同步后账本更新'] },
  { id: 'T-29', title: '任务级 touches 字段与确认前重叠校验（confirmPlan / confirmGate2）', priority: 'P1', status: 'ready', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', dependencies: ['T-27'], tags: ['touches', '校验'], touches: ['host/engine.js', 'client/main.jsx'], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(3), reworkRound: 0, retryCount: 0, autoAccepted: false, canConfirmGate2: true, description: '确认前校验任务 touches 与历史/账本重叠。', acceptanceCriteria: ['未勾选允许重叠时不能确认'], overlapCheck: {
      internal: [{ touch: 'client/styles.js', message: '#pt-1「落地设计令牌与派生身份」与 #pt-2「重做任务板与团队工作台」均影响 client/styles.js，存在任务影响范围重叠' }],
      external: [{ touch: 'host/engine.js', kind: 'history', task: { kind: 'plan', key: 'pt-1', label: '#pt-1', title: '落地设计令牌与派生身份', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计' }, reference: { taskId: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', file: 'host/engine.js' }, message: '可能重复，先看账本：#pt-1「落地设计令牌与派生身份」影响 host/engine.js，与历史已合入任务 T-26「实现协作框交接账本的数据模型、持久化与仓库文档同步」的改动文件 host/engine.js 重叠' }],
      needsAllowOverlap: true, needsAllowDuplicate: true,
    } },
  { id: 'T-30', title: '派发上下文增强：同伴上下文与重复/冲突回报指引', priority: 'P1', status: 'review', boxId: 'BX-2', boxName: '提示词优化', dependencies: ['T-27'], tags: ['提示词', '上下文'], touches: [], milestoneId: 'M-1', milestoneName: 'v0.3 账本与上下文对齐', deadline: dateOnly(-1), reworkRound: 0, retryCount: 0, autoAccepted: false, branch: 'task/t-30-context', lastReport: { summary: '已在派发提示中加入同伴摘要、改动文件与重复/冲突指引。' }, description: '增强派发上下文。', acceptanceCriteria: ['包含前置回报摘要'] },
  { id: 'T-31', title: '固定管家规则与方案确认卡片的账本对齐留痕', priority: 'P1', status: 'todo', boxId: 'BX-3', boxName: '对话框提示词', dependencies: ['T-27'], tags: ['管家规则', '方案卡'], touches: ['client/main.jsx', 'host/engine.js'], milestoneId: 'M-1', milestoneName: 'v0.3 账本与上下文对齐', deadline: dateOnly(1), reworkRound: 0, retryCount: 0, autoAccepted: false, description: '管家规则与方案卡账本对齐。', acceptanceCriteria: ['规则写入人设'] },
  { id: 'T-35', title: '团队化 UI 视觉回归与截图归档（预览评审后）', priority: 'P1', status: 'blocked', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', dependencies: ['T-33'], tags: ['UI', '视觉回归'], touches: ['client/main.jsx', 'design/r11/'], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(1), reworkRound: 0, retryCount: 0, autoAccepted: false, blockReason: 'merge_conflict', branch: 'task/t-35-ui-regression', description: '视觉回归与截图归档。', acceptanceCriteria: ['截图归档'] },
  { id: 'T-39', title: '重做管家对话 Dock 与拆解方案确认卡（A 方案）并保留 R-7/R-9/R-10 能力，同时处理超长标题与连续无空格内容 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', priority: 'P2', status: 'todo', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', dependencies: ['T-35'], tags: ['超长标签测试_用于验证任务卡在较窄窗口下不会横向溢出或遮挡操作入口', '对话'], touches: ['client/main.jsx', 'client/styles.js', 'client/plan-view.js'], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(8), reworkRound: 0, retryCount: 0, autoAccepted: false, description: '重做 Dock 与方案卡，保留 R-7/R-9/R-10。', acceptanceCriteria: ['保留全部入口'] },
  { id: 'T-40', title: '重做工程设置/团队设置页（A 方案）并保留 R-6 自动审批开关与全部设置项', priority: 'P2', status: 'todo', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计', dependencies: ['T-35'], tags: ['设置'], touches: ['client/main.jsx', 'client/styles.js'], milestoneId: 'M-2', milestoneName: 'v0.4 团队化 UI 评审与落地', deadline: dateOnly(6), reworkRound: 0, retryCount: 0, autoAccepted: false, description: '重做设置页。', acceptanceCriteria: ['保留 R-6 开关'] },
  { id: 'T-99', title: '新协作框的首个任务（回退身份与待办）', priority: 'P2', status: 'todo', boxId: 'BX-9', boxName: '测试协作框', dependencies: [], tags: ['回退身份'], touches: ['docs/'], milestoneId: null, milestoneName: '', deadline: null, reworkRound: 0, retryCount: 0, autoAccepted: false, description: '未知协作框的回退身份任务。', acceptanceCriteria: ['不出现空白头像'] },
]
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '负责工作台宿主与引擎。', scopePaths: ['host/engine.js', 'host/index.js', 'tests/'], expertId: 'standard', currentTaskId: 'T-27', currentTaskTitle: '账本接入会话与验收流程', queue: ['T-29'], paused: false, sessionAvailable: true, stewardControllable: true, status: 'running', ledger: { schemaVersion: 1, responsibilities: '负责工作台宿主与引擎', updatedAt: iso(-2), source: 'tool:box:BX-1', completedTasks: [{ taskId: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', summary: '完成账本模型与 Markdown 同步。', changedFiles: ['host/ledger.js', 'host/engine.js'], updatedAt: iso(-3) }], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', responsibilities: '负责提示词调优与回归。', scopePaths: ['prompt-presets/', 'docs/'], expertId: 'prompt', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责提示词调优', updatedAt: iso(-2), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', responsibilities: '负责对话框文案与管家规则。', scopePaths: ['client/main.jsx', 'prompt-presets/'], expertId: 'dialogue', currentTaskId: null, currentTaskTitle: '', queue: ['T-31'], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责对话文案', updatedAt: iso(-1), source: 'tool:box:BX-3', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
  { id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', responsibilities: '负责工作台 UI 设计与预览。', scopePaths: ['design/r11/', 'docs/'], expertId: 'ui', currentTaskId: null, currentTaskTitle: '', queue: ['T-39', 'T-40'], paused: false, sessionAvailable: true, stewardControllable: true, status: 'idle', ledger: { schemaVersion: 1, responsibilities: '负责 UI 设计', updatedAt: iso(-1), source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] } },
]
const requirements = [{ id: 'R-11', title: '重新设计AI工作台的UI界面，让它更像一个团队而不是流水线', status: 'in_progress' }]
const milestones = [
  { id: 'M-1', name: 'v0.3 账本与上下文对齐', description: 'R-10 账本、回报与重叠校验', dueDate: dateOnly(5) },
  { id: 'M-2', name: 'v0.4 团队化 UI 评审与落地', description: 'R-11 设计、预览与实施', dueDate: dateOnly(10) },
]
const plan = {
  id: 'PL-10', requirementId: 'R-11', status: 'pending', summary: '把 R-11 团队化视觉拆成身份数据层、设计系统、工作台/名册、对话与文案四条线：先定身份与令牌，再铺界面，最后回归 R-5/R-6/R-7/R-9 全部既有入口。', updatedAt: iso(0),
  tasks: [
    { key: 'pt-1', title: '落地设计令牌与派生身份', description: '落地 A 主题令牌、工牌肖像与派生身份。', acceptanceCriteria: ['令牌与 T-33 一致', '身份可复用'], boxId: 'BX-4', priority: 'P0', dependsOn: [], tags: ['设计'], touches: ['client/styles.js', 'client/identity.js'], deadline: dateOnly(3), milestone: 'v0.4 团队化 UI 评审与落地' },
    { key: 'pt-2', title: '重做管家对话 Dock 与拆解方案确认卡', description: '按 A 方案重做 Dock 与方案卡，保留 R-7/R-9/R-10，并补齐团队身份与附件/槽位展示。', acceptanceCriteria: ['对话气泡与附件展示正常', '方案卡 R-7 层级与操作完整', 'R-9 槽位契约不变', 'R-10 重叠勾选与禁用逻辑正常'], boxId: 'BX-4', priority: 'P1', dependsOn: ['pt-1'], tags: ['对话', '方案卡'], touches: ['client/main.jsx', 'client/styles.js'], deadline: dateOnly(6), milestone: 'v0.4 团队化 UI 评审与落地' },
    { key: 'pt-3', title: 'Dock 与方案卡的无头预览和视觉回归', description: '用真实 Workbench/PlanEditor 做无头预览与截图。', acceptanceCriteria: ['T-19 回归通过', 'T-39 预览断言通过'], boxId: 'BX-1', priority: 'P2', dependsOn: ['pt-2'], tags: ['预览'], touches: ['scripts/verify-dock-preview.mjs'], deadline: dateOnly(8), milestone: 'v0.4 团队化 UI 评审与落地' },
  ],
  alignment: {
    ledgerMatches: [
      { kind: 'history', taskId: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', summary: '完成账本模型与 Markdown 同步', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', files: ['host/ledger.js', 'host/engine.js'], ledgerRef: 'history:T-26' },
    ],
    fileOwnership: [
      { boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', taskId: 'T-27', path: 'host/engine.js', module: 'engine', files: ['host/engine.js'], note: '账本接入会话与验收流程', ledgerRef: 'ledger:BX-1:fileOwnership:host/engine.js' },
    ],
    dedupeNotes: [
      { kind: 'task-history', files: ['host/engine.js'], taskKeys: ['pt-2'], taskLabels: ['#pt-2'], otherTaskId: 'T-26', boxId: 'BX-1', ledgerRef: 'history:T-26:host/engine.js', message: '可能重复，先看账本：#pt-2「重做管家对话 Dock 与拆解方案确认卡」影响 host/engine.js，与历史已合入任务 T-26 的改动文件 host/engine.js 重叠；请先查看账本确认是否重复', requiresAck: true },
    ],
  },
  overlapCheck: {
    internal: [{ touch: 'client/styles.js', message: '#pt-1「落地设计令牌与派生身份」与 #pt-2「重做管家对话 Dock 与拆解方案确认卡」均影响 client/styles.js，存在任务影响范围重叠' }],
    external: [{ touch: 'host/engine.js', kind: 'history', task: { kind: 'plan', key: 'pt-2', label: '#pt-2', title: '重做管家对话 Dock 与拆解方案确认卡', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计' }, reference: { taskId: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', file: 'host/engine.js' }, message: '可能重复，先看账本：#pt-2「重做管家对话 Dock 与拆解方案确认卡」影响 host/engine.js，与历史已合入任务 T-26「实现协作框交接账本的数据模型、持久化与仓库文档同步」的改动文件 host/engine.js 重叠' }],
    needsAllowOverlap: true, needsAllowDuplicate: true,
  },
}
const chat = [
  { id: 'c1', role: 'user', text: '把 R-11 的团队化改版拆一下，参照账本看看有没有和 T-26/T-27 重复的地方。先看这份需求补充。', at: now - 360000,
    attachments: [{ kind: 'file', name: 'R-12-需求补充.md', bytes: 9216, fileRef: { attachmentId: 'file-req-1', name: 'R-12-需求补充.md' } }] },
  { id: 'c2', role: 'assistant', text: '收到。我看过 T-26 / T-27 的账本了：host/engine.js 已有账本与回报改动，方案里会标出「可能重复」和「允许重叠」。草稿放在「待确认」列，你可以先看总览；下方还附上对齐说明。', at: now - 300000,
    attachments: [{ kind: 'file', name: '账本对齐说明.md', bytes: 18432, fileRef: { attachmentId: 'file-ledger-1', name: '账本对齐说明.md' } }] },
  { id: 'c3', role: 'user', text: '可以，先按这个拆；T-39 的 Dock 和方案卡我等下检查截图。', at: now - 240000 },
  { id: 'c4', role: 'assistant', text: '好。我先按总览推进；账本对齐说明和待确认方案都在下面。确认前不会创建任务或派发。', at: now - 180000 },
]
const questions = [{ id: 'Q-1', kind: 'steward', status: 'open', text: 'T-39 确认前，你希望我优先保证 R-7 的信息层级完整，还是优先压缩方案卡高度？', options: ['优先保证 R-7 层级完整', '优先压缩高度'], createdAt: iso(0) }]
const project = {
  id: 'P-3', name: 'DSH插件构建', workspaceDir: 'D:/DSH work/plugin creat', workspaceId: 'ws-1', repoRoot: 'D:/DSH work/plugin creat/dsh-collab-workbench',
  config: { vcs: { enabled: true }, acceptance: { autoApprove: auto }, gates: { startConfirmMode: 'batch' }, board: { hiddenColumns: [] }, retry: { max: 3 }, stall: { timeoutMin: 30 } },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones, requirements, plans: [plan], questions, alerts: [{ id: 'a1', level: 'warn', kind: 'merge_conflict', taskId: 'T-35', message: 'T-35「团队化 UI 视觉回归」合并冲突：client/main.jsx 有未合并改动，分支与 worktree 已保留。' }], userMessages: [], events: [], boxes, tasks, chat,
  createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: 'P-3', projectName: 'DSH插件构建', boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
const pendingInputs = { 's-bx3': ['approval'] }
const workspaceSessions = [{ sessionId: 's-steward', title: '管家 · DSH插件构建' }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))]
const experts = { available: true, items: [{ id: 'standard', displayName: 'standard · 系统工程师' }, { id: 'prompt', displayName: 'standard · 提示词专家' }, { id: 'dialogue', displayName: 'standard · 对话设计' }, { id: 'ui', displayName: 'premium-ui-designer' }] }
const activeTasks = tasks.filter(t => t.status !== 'cancelled')
const counts = { total: activeTasks.length, running: tasks.filter(t => t.status === 'running').length, review: tasks.filter(t => t.status === 'review').length, blocked: tasks.filter(t => t.status === 'blocked' || t.status === 'failed').length, done: tasks.filter(t => t.status === 'done').length, draft: plan.tasks.length }
const snap = {
  now: iso(0),
  projects: [{ id: 'P-3', name: 'DSH插件构建', workspaceDir: project.workspaceDir, archived: false, vcsEnabled: true, stewardStatus: 'idle', counts, openQuestions: 0, activeAlerts: 1 }],
  project,
  workspaceSessions,
  experts,
  boxDirectory,
  pendingInputs,
}
window.__t39Snapshot = snap
let uploadSeq = 0
const uploadFile = async (sessionId, file, kind) => {
  await new Promise(resolve => setTimeout(resolve, 40))
  uploadSeq += 1
  const receiptId = 'rcpt-' + uploadSeq
  const name = file.name || (kind === 'image' ? '图片' : '文件')
  if (kind === 'image') return { ok: true, value: { receiptId, image: { attachmentId: 'img-' + uploadSeq, name } } }
  return { ok: true, value: { receiptId, file: { attachmentId: 'file-' + uploadSeq, name } } }
}
const renderSlot = (name, props) => {
  if (!window.__t39Slots) window.__t39Slots = []
  window.__t39Slots.push({ name, keys: Object.keys(props || {}) })
  if (name === 'collab.stewardComposer.suggestions') {
    return (
      <div className="t39-slot-row">
        <button type="button" className="t39-slot-suggestion" onClick={() => { window.__t39SuggestionClicks = (window.__t39SuggestionClicks || 0) + 1 }}>建议：先看账本对齐，再确认分工</button>
      </div>
    )
  }
  if (name === 'collab.stewardComposer.tools') {
    return (
      <>
        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => { window.__t39ToolClicks = (window.__t39ToolClicks || 0) + 1 }}>润色</button>
        <button type="button" className="cw-btn cw-btn-ghost cw-btn-sm" onClick={() => { window.__t39ToolClicks = (window.__t39ToolClicks || 0) + 1 }}>提示词 / 技能</button>
      </>
    )
  }
  return null
}
const root = createRoot(document.getElementById('root'))
root.render(<Workbench openSession={() => {}} uploadFile={uploadFile} renderSlot={renderSlot} getSessionStatusStore={() => null} />)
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
const dock = params.get('dock') || 'top'
const plus = params.get('plus') === '1'
const lightbox = params.get('lightbox') === '1'
const send = params.get('send') === '1'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(fn, timeout) {
  const limit = timeout || 10000
  const start = Date.now()
  while (Date.now() - start < limit) {
    try { if (fn()) return true } catch (error) { /* retry */ }
    await sleep(100)
  }
  return false
}
function setTextareaValue(el, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
  setter.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
async function addAttachmentFiles() {
  const input = document.querySelector('.cw-dialog input[type=file]')
  if (!input) throw new Error('composer file input missing')
  const canvas = document.createElement('canvas')
  canvas.width = 360
  canvas.height = 200
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#15161d'
  ctx.fillRect(0, 0, 360, 200)
  ctx.strokeStyle = '#e2724f'
  ctx.lineWidth = 2
  ctx.strokeRect(10, 10, 340, 180)
  ctx.fillStyle = '#e2724f'
  ctx.font = '600 20px sans-serif'
  ctx.fillText('T-39 Dock 验收截图', 28, 62)
  ctx.fillStyle = '#b9b4a9'
  ctx.font = '13px sans-serif'
  ctx.fillText('R-7 方案卡 / R-9 附件 / R-10 账本对齐', 28, 94)
  ctx.fillStyle = '#33343f'
  ctx.fillRect(28, 118, 300, 8)
  ctx.fillStyle = '#5f6270'
  ctx.fillRect(28, 136, 210, 8)
  ctx.fillStyle = '#cfc7b8'
  ctx.font = '11px monospace'
  ctx.fillText('workbench preview · 2026-12-26', 28, 172)
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('canvas.toBlob failed')
  const imgFile = new File([blob], 'T-39 验收截图.png', { type: 'image/png' })
  const mdFile = new File(['# T-39 验收记录\\n\\n- Dock 与方案卡\\n- R-7 / R-9 / R-10\\n'], 'T-39-验收记录.md', { type: 'text/markdown' })
  const dt = new DataTransfer()
  dt.items.add(imgFile)
  dt.items.add(mdFile)
  input.files = dt.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  const ok = await waitFor(() => {
    const items = [...document.querySelectorAll('.cw-attach-item')]
    return items.length >= 2 && items.every(el => !el.querySelector('.cw-attach-uploading') && !el.querySelector('.cw-attach-spinner') && !el.querySelector('.cw-attach-error'))
  }, 10000)
  if (!ok) throw new Error('attachments did not become ready: ' + [...document.querySelectorAll('.cw-attach-item')].map(el => el.textContent).join(' | '))
  await sleep(180)
}
async function run() {
  const ready = await waitFor(() => !!document.querySelector('.cw-top') && !!document.querySelector('.cw-dialog') && !!document.querySelector('.cw-board'))
  if (!ready) throw new Error('workbench preview did not render')
  await addAttachmentFiles()
  const confirmBtn = () => document.querySelector('.cw-plan[data-plan-id] .cw-plan-confirm')
  const confirmDisabledBefore = confirmBtn() ? confirmBtn().disabled : null
  const checks = [...document.querySelectorAll('.cw-plan[data-plan-id] .cw-overlap-check input[type=checkbox]')]
  for (const cb of checks) { if (!cb.checked) cb.click() }
  await sleep(160)
  const confirmDisabledAfter = confirmBtn() ? confirmBtn().disabled : null
  const toolBtn = [...document.querySelectorAll('.cw-composer-tools button')].find(b => b.textContent.includes('润色'))
  if (toolBtn) toolBtn.click()
  const suggestionBtn = document.querySelector('.cw-composer-suggestions button')
  if (suggestionBtn) suggestionBtn.click()
  await sleep(120)
  const dockScroll = document.querySelector('.cw-dialog-scroll')
  if (dock === 'plan') {
    const planEl = document.querySelector('.cw-plan[data-plan-id]')
    if (planEl && dockScroll) {
      const delta = planEl.getBoundingClientRect().top - dockScroll.getBoundingClientRect().top
      dockScroll.scrollTop = Math.max(0, dockScroll.scrollTop + delta - 12)
    }
  } else if (dockScroll) dockScroll.scrollTop = 0
  await sleep(160)
  if (plus) {
    const plusBtn = document.querySelector('.cw-plus-btn')
    if (plusBtn) plusBtn.click()
    await waitFor(() => !!document.querySelector('.cw-plus-menu'))
    await sleep(120)
  }
  if (lightbox) {
    const img = document.querySelector('.cw-attach-image')
    if (!img) throw new Error('pending image attachment missing')
    img.click()
    await waitFor(() => !!document.querySelector('.cw-lightbox'))
    await sleep(160)
  }
  const q = sel => document.querySelector(sel)
  const qa = sel => [...document.querySelectorAll(sel)]
  const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) } }
  const text = el => el ? el.textContent.replace(/\\s+/g, ' ').trim() : ''
  const planEl = q('.cw-plan[data-plan-id]')
  const composer = q('.cw-dialog-input')
  const textarea = q('.cw-composer-text')
  const suggestions = q('.cw-composer-suggestions')
  const tools = q('.cw-composer-tools')
  const planButtons = qa('.cw-plan[data-plan-id] .cw-plan-actions button').map(b => b.textContent.replace(/\\s+/g, ' ').trim())
  const result = {
    width: innerWidth, height: innerHeight,
    docScrollWidth: document.documentElement.scrollWidth,
    docClientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    dockParam: dock, plus, lightbox, send,
  }
  result.dockHead = text(q('.cw-dialog-head'))
  result.dockCloseLabel = q('.cw-dialog-head button[aria-label*="收起管家"]') ? q('.cw-dialog-head button[aria-label*="收起管家"]').getAttribute('aria-label') : ''
  result.dockRect = rect(q('.cw-dialog'))
  result.dockClosed = Boolean(q('.cw-dialog.closed'))
  result.dockHeadCircles = qa('.cw-dialog-head .cw-identity-chip').length
  result.alertHeads = qa('.cw-alert-head').map(text)
  result.alertText = text(q('.cw-alert'))
  result.alertButtons = qa('.cw-alert button').map(b => b.textContent.trim())
  result.alertHasEmoji = /[⚠⛔]/.test(text(q('.cw-alert')))
  result.msgCount = qa('.cw-msg').length
  result.assistantMsgs = qa('.cw-msg.assistant').length
  result.userMsgs = qa('.cw-msg.user').length
  result.assistantAvatars = qa('.cw-msg.assistant > .cw-msg-avatar').length
  result.assistantRoles = qa('.cw-msg.assistant .cw-msg-role').map(text)
  result.assistantBubbles = qa('.cw-msg.assistant .cw-msg-bubble').length
  result.userBubbles = qa('.cw-msg.user .cw-msg-bubble').length
  result.userBubbleBg = q('.cw-msg.user .cw-msg-bubble') ? getComputedStyle(q('.cw-msg.user .cw-msg-bubble')).backgroundColor : ''
  result.assistantBubbleBg = q('.cw-msg.assistant .cw-msg-bubble') ? getComputedStyle(q('.cw-msg.assistant .cw-msg-bubble')).backgroundColor : ''
  result.chatFiles = qa('.cw-msg-att-file').length
  result.chatFileNames = qa('.cw-msg-att-file .cw-attach-name').map(el => el.textContent.trim())
  result.questionCount = qa('.cw-plan-question').length
  result.questionHead = text(q('.cw-question-head'))
  result.questionIdentity = qa('.cw-question-head .cw-identity-chip').length
  result.questionTitle = text(q('.cw-question-title'))
  result.questionOptions = qa('.cw-plan-question .cw-actions button').map(b => b.textContent.trim())
  result.questionTextarea = Boolean(q('.cw-plan-question textarea'))
  result.questionReplyButton = Boolean(qa('.cw-plan-question button').find(b => b.textContent.trim() === '回复'))
  result.planPresent = Boolean(planEl)
  result.planByline = text(q('.cw-plan-byline'))
  result.planHead = text(q('.cw-plan[data-plan-id] .cw-plan-head'))
  result.planReqId = text(q('.cw-plan[data-plan-id] .cw-plan-req-id'))
  result.planButtons = planButtons
  result.planActionPosition = q('.cw-plan-actions') ? getComputedStyle(q('.cw-plan-actions')).position : ''
  result.planActionBox = rect(q('.cw-plan-actions'))
  result.planBox = rect(planEl)
  result.planOverviewAvatars = qa('.cw-plan[data-plan-id] .cw-plan-overview .cw-avatar').length
  result.planBoxTagTexts = qa('.cw-plan-box-tag').map(text)
  result.planBoxTagAvatars = qa('.cw-plan-box-tag .cw-avatar').length
  result.planTaskCount = qa('.cw-plan[data-plan-id] .cw-plan-task-overview').length
  result.planTouches = qa('.cw-plan[data-plan-id] .cw-plan-touches .cw-touch').map(el => el.textContent.trim())
  result.planAlignment = Boolean(q('.cw-alignment'))
  result.planAlignmentText = text(q('.cw-alignment'))
  result.planOverlapBoxes = qa('.cw-plan[data-plan-id] .cw-overlap-box').length
  result.planOverlapText = qa('.cw-plan[data-plan-id] .cw-overlap-box').map(text).join(' | ')
  result.planConfirmText = text(confirmBtn())
  result.planConfirmDisabledBefore = confirmDisabledBefore
  result.planConfirmDisabledAfter = confirmDisabledAfter
  result.planConfirmDisabledNow = confirmBtn() ? confirmBtn().disabled : null
  result.planOverlapChecks = qa('.cw-plan[data-plan-id] .cw-overlap-check input[type=checkbox]').length
  result.planOverlapChecked = qa('.cw-plan[data-plan-id] .cw-overlap-check input[type=checkbox]').filter(el => el.checked).length
  result.planDescOpen = qa('.cw-plan[data-plan-id] .cw-plan-desc.open').length
  result.planCriteriaLists = qa('.cw-plan[data-plan-id] .cw-plan-criteria-list').length
  result.planToggleAllText = text(q('.cw-plan-toggle-all'))
  result.planScrollWidth = planEl ? planEl.scrollWidth : null
  result.planClientWidth = planEl ? planEl.clientWidth : null
  result.planOverflow = Boolean(planEl && planEl.scrollWidth > planEl.clientWidth + 1)
  result.planActionOverflow = q('.cw-plan-actions') ? q('.cw-plan-actions').scrollWidth > q('.cw-plan-actions').clientWidth + 1 : null
  result.planActionInside = planEl && q('.cw-plan-actions') ? q('.cw-plan-actions').getBoundingClientRect().left >= planEl.getBoundingClientRect().left - 1 && q('.cw-plan-actions').getBoundingClientRect().right <= planEl.getBoundingClientRect().right + 1 : null
  result.attachItems = qa('.cw-attach-item').length
  result.attachImages = qa('.cw-attach-image-item').length
  result.attachFiles = qa('.cw-attach-file').length
  result.attachNames = qa('.cw-attach-item .cw-attach-name').map(el => el.textContent.trim())
  result.attachImageTitle = q('.cw-attach-image-item') ? q('.cw-attach-image-item').getAttribute('title') || '' : ''
  result.attachRailLabel = q('.cw-attach-rail') ? q('.cw-attach-rail').getAttribute('aria-label') : ''
  result.attachImageSrcPrefix = q('.cw-attach-image') ? String(q('.cw-attach-image').getAttribute('src') || '').slice(0, 5) : ''
  result.attachError = qa('.cw-attach-error').length
  result.plusBtnIcon = Boolean(q('.cw-plus-btn .cw-icon'))
  result.plusMenuText = text(q('.cw-plus-menu'))
  result.plusMenuIcon = qa('.cw-plus-menu-item .cw-icon').length
  result.plusMenuOpen = Boolean(q('.cw-plus-menu'))
  result.lightboxOpen = Boolean(q('.cw-lightbox'))
  result.lightboxSrcPrefix = q('.cw-lightbox img') ? String(q('.cw-lightbox img').getAttribute('src') || '').slice(0, 5) : ''
  result.lightboxAlt = q('.cw-lightbox img') ? q('.cw-lightbox img').getAttribute('alt') : ''
  result.lightboxClose = Boolean(q('.cw-lightbox-close'))
  result.slotCalls = window.__t39Slots || []
  result.slotNames = (window.__t39Slots || []).map(item => item.name)
  result.slotKeys = (window.__t39Slots || []).map(item => item.keys)
  result.slotSuggestionText = text(suggestions)
  result.slotSuggestionButton = Boolean(suggestions && suggestions.querySelector('button'))
  result.slotToolsText = text(tools)
  result.slotToolButtons = qa('.cw-composer-tools button').map(b => b.textContent.replace(/\\s+/g, ' ').trim())
  result.slotSuggestionClicks = window.__t39SuggestionClicks || 0
  result.slotToolClicks = window.__t39ToolClicks || 0
  result.suggestionAboveInput = Boolean(suggestions && textarea && suggestions.getBoundingClientRect().top < textarea.getBoundingClientRect().top)
  result.toolsBelowInput = Boolean(tools && textarea && tools.getBoundingClientRect().top > textarea.getBoundingClientRect().top)
  result.sendButtonText = text(qa('.cw-dialog-input button').find(b => /发送给管家|回复管家/.test(b.textContent)))
  result.askProgressButtonText = text(qa('.cw-dialog-input button').find(b => b.textContent.includes('询问进度')))
  result.composerHint = text(q('.cw-dialog-input .cw-hint'))
  result.composerTextPresent = Boolean(textarea)
  result.dockInputRect = rect(composer)
  result.dockRectWidth = rect(q('.cw-dialog')) ? rect(q('.cw-dialog')).width : null
  result.dockScrollTop = q('.cw-dialog-scroll') ? Math.round(q('.cw-dialog-scroll').scrollTop) : null
  result.dockScrollHeight = q('.cw-dialog-scroll') ? Math.round(q('.cw-dialog-scroll').scrollHeight) : null
  result.dockScrollClientHeight = q('.cw-dialog-scroll') ? Math.round(q('.cw-dialog-scroll').clientHeight) : null
  result.composerVisible = Boolean(composer && composer.getBoundingClientRect().bottom <= innerHeight + 1 && composer.getBoundingClientRect().top >= 0)
  result.planTop = planEl ? Math.round(planEl.getBoundingClientRect().top) : null
  result.msgOverflow = qa('.cw-msg').filter(el => el.scrollWidth > el.clientWidth + 2).length
  result.composerOverflow = composer ? composer.scrollWidth > composer.clientWidth + 2 : null
  result.rootPresent = Boolean(q('.cw-root'))
  if (send) {
    const ta = q('.cw-composer-text')
    setTextareaValue(ta, '补充验收截图与记录，请按 R-11 继续推进。')
    await sleep(160)
    const sendBtn = qa('.cw-dialog-input button').find(b => /发送给管家|回复管家/.test(b.textContent))
    if (!sendBtn) throw new Error('send button missing')
    if (sendBtn.disabled) throw new Error('send button disabled (draft not reflected)')
    sendBtn.click()
    await waitFor(() => (window.__t39Calls || []).some(call => call.action === 'submitRequirement'), 10000)
    await sleep(320)
    const call = (window.__t39Calls || []).find(item => item.action === 'submitRequirement')
    result.sendCall = call ? call.payload : null
    result.sendTextAfter = q('.cw-composer-text') ? q('.cw-composer-text').value : null
    result.attachItemsAfterSend = qa('.cw-attach-item').length
    result.railAfterSend = Boolean(q('.cw-attach-rail'))
    result.toastAfterSend = text(q('.cw-toast'))
  }
  const pre = document.getElementById('t39-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T39_DONE'
}
run().catch(error => {
  const pre = document.getElementById('t39-result')
  pre.textContent = JSON.stringify({ error: String(error && error.stack || error) })
  document.title = 'T39_DONE'
})
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>R-12 T-39 管家 Dock / 方案确认卡 · 真实 Workbench 组件预览</title>
  <style>${pageStyle}</style>
</head>
<body>
  <div id="root"></div>
  <pre id="t39-result" style="display:none"></pre>
  <script>window.fetch = async function (url, options) {
    const u = String(url || '')
    let body = {}
    try { body = JSON.parse((options && options.body) || '{}') } catch (e) { body = {} }
    const json = value => ({ ok: true, status: 200, json: async () => value })
    if (u.includes('/api/collab-workbench/rpc')) {
      if (body.action === 'state') return json({ ok: true, value: window.__t39Snapshot })
      if (body.action === 'submitRequirement') {
        window.__t39Calls = window.__t39Calls || []
        window.__t39Calls.push({ action: body.action, payload: body })
        return json({ ok: true, value: { requirementId: 'R-12' } })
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t39-edge-'))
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
  { name: 'dock-1920', size: '1920,1080', query: 'dock=top' },
  { name: 'dock-1440', size: '1440,1000', query: 'dock=top' },
  { name: 'dock-1024', size: '1024,900', query: 'dock=top' },
  { name: 'dock-plan-1440', size: '1440,1000', query: 'dock=plan' },
  { name: 'dock-plan-1024', size: '1024,900', query: 'dock=plan' },
  { name: 'dock-plus-1440', size: '1440,1000', query: 'dock=top&plus=1' },
  { name: 'dock-lightbox-1440', size: '1440,1000', query: 'dock=top&lightbox=1' },
  { name: 'dock-send', size: '1440,1000', query: 'dock=top&send=1', noShot: true },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=12000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t39-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t39-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) }
  catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  if (!testCase.noShot) {
    const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=12000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
    if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) {
      results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
    }
  }
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

const base = results['dock-1920'] || {}
const d1440 = results['dock-1440'] || {}
const d1024 = results['dock-1024'] || {}
const p1440 = results['dock-plan-1440'] || {}
const p1024 = results['dock-plan-1024'] || {}
const plusCase = results['dock-plus-1440'] || {}
const lightboxCase = results['dock-lightbox-1440'] || {}
const sendCase = results['dock-send'] || {}
const all = [base, d1440, d1024, p1440, p1024, plusCase, lightboxCase, sendCase]
const noError = all.every(r => r && !r.error && !r.screenshotError) && results['dock-send'] && !results['dock-send'].screenshotError
const expectedSlotKeys = ['sessionId', 'inputActions', 'useInput', 'api']
const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
add('dock header: 阿衡 identity + 团队管家 + status + 原生会话 + 收起管家; T-13 dialog enlarged (1920 ≥590 / 1440 ≥550 / 1024 ≥430)', ['阿衡', '团队管家', '空闲', '原生会话'].every(s => (base.dockHead || '').includes(s)) && (base.dockCloseLabel || '').includes('收起管家') && base.dockRectWidth >= 590 && d1440.dockRectWidth >= 550 && d1024.dockRectWidth >= 430 && d1024.dockRectWidth <= 500, base.dockHead + ' / close=' + base.dockCloseLabel + ' / ' + base.dockRectWidth + ',' + d1024.dockRectWidth)
add('messages: assistant avatar left + 阿衡/团队管家 role labels + bubble hierarchy; user bubble right', base.assistantMsgs >= 2 && base.userMsgs >= 2 && base.assistantAvatars === base.assistantMsgs && base.assistantRoles.every(t => t.includes('阿衡') && t.includes('团队管家')) && base.assistantBubbles >= 2 && base.userBubbles >= 2 && base.userBubbleBg !== base.assistantBubbleBg, JSON.stringify({ a: base.assistantMsgs, u: base.userMsgs, avatars: base.assistantAvatars, ui: base.userBubbleBg, ai: base.assistantBubbleBg }))
add('alerts keep icon/title/body/actions without emoji', base.alertHeads.some(t => t.includes('阿衡提醒')) && base.alertButtons.includes('查看任务') && base.alertButtons.includes('知道了') && base.alertHasEmoji === false, base.alertHeads.join('|'))
add('R-9 chat file cards (file name + ext/size) render in bubbles', base.chatFiles >= 2 && base.chatFileNames.includes('R-12-需求补充.md') && base.chatFileNames.includes('账本对齐说明.md'), JSON.stringify(base.chatFileNames))
add('R-9 pending attachments: image thumbnail + file card, ready (no error), rail label', base.attachItems === 2 && base.attachImages === 1 && base.attachFiles === 1 && base.attachImageTitle.includes('T-39 验收截图.png') && base.attachNames.includes('T-39-验收记录.md') && base.attachRailLabel === '待发送附件' && base.attachError === 0 && base.attachImageSrcPrefix === 'blob:', JSON.stringify({ items: base.attachItems, img: base.attachImages, file: base.attachFiles, imageTitle: base.attachImageTitle, src: base.attachImageSrcPrefix }))
add('R-9 lightbox opens from image thumbnail and closes via ×', lightboxCase.lightboxOpen && lightboxCase.lightboxSrcPrefix === 'blob:' && lightboxCase.lightboxAlt === 'T-39 验收截图.png' && lightboxCase.lightboxClose, JSON.stringify({ open: lightboxCase.lightboxOpen, src: lightboxCase.lightboxSrcPrefix, alt: lightboxCase.lightboxAlt }))
add('R-9 plus menu: linear icon + 文件 item; composer send/ask-progress/hint preserved', base.plusBtnIcon && plusCase.plusMenuOpen && (plusCase.plusMenuText || '').includes('文件') && plusCase.plusMenuIcon >= 1 && (base.sendButtonText || '').includes('管家') && (base.askProgressButtonText || '').includes('询问进度') && (base.composerHint || '').includes('分工确认与验收必须由你操作'), JSON.stringify({ plus: plusCase.plusMenuText, send: base.sendButtonText, hint: base.composerHint }))
add('R-9 send: submitRequirement called with text + both attachments/receipt refs; composer clears + rail removed', Boolean(sendCase.sendCall) && sendCase.sendCall.projectId === 'P-3' && sendCase.sendCall.text.includes('R-11') && Array.isArray(sendCase.sendCall.attachments) && sendCase.sendCall.attachments.length === 2 && sendCase.sendCall.attachments.some(a => a.kind === 'image' && a.receiptId && a.imageRef && a.imageRef.attachmentId) && sendCase.sendCall.attachments.some(a => a.kind === 'file' && a.receiptId && a.fileRef && a.fileRef.attachmentId) && sendCase.sendTextAfter === '' && sendCase.attachItemsAfterSend === 0 && sendCase.railAfterSend === false, JSON.stringify({ call: sendCase.sendCall, after: { text: sendCase.sendTextAfter, items: sendCase.attachItemsAfterSend } }))
add('composer slots: suggestions above input + tools below, clickable; slot names + extensionProps contract unchanged', base.slotNames.includes('collab.stewardComposer.suggestions') && base.slotNames.includes('collab.stewardComposer.tools') && base.slotKeys.every(keys => expectedSlotKeys.every(k => keys.includes(k))) && base.slotSuggestionButton && base.slotToolButtons.includes('润色') && base.slotToolButtons.some(t => t.includes('提示词')) && base.slotSuggestionClicks >= 1 && base.slotToolClicks >= 1 && base.suggestionAboveInput === true && base.toolsBelowInput === true, JSON.stringify({ calls: base.slotNames, keys: base.slotKeys, clicks: [base.slotSuggestionClicks, base.slotToolClicks], order: [base.suggestionAboveInput, base.toolsBelowInput] }))
add('question card: 阿衡 identity + 阿衡想确认一件事 + options + textarea/reply', base.questionCount === 1 && base.questionIdentity >= 1 && (base.questionHead || '').includes('阿衡') && (base.questionHead || '').includes('团队管家') && base.questionTitle === '阿衡想确认一件事' && base.questionOptions.length === 2 && base.questionTextarea && base.questionReplyButton, base.questionHead + ' | ' + base.questionOptions.join('/'))
add('R-7 plan card: 阿衡 byline + box avatars/names/roles + overview avatars; overview buttons exact; sticky actions', (base.planByline || '').includes('阿衡') && (base.planByline || '').includes('团队管家') && base.planBoxTagAvatars === base.planTaskCount && base.planBoxTagTexts.every(t => t.includes('协作框：')) && base.planBoxTagTexts.some(t => t.includes('阿绘') || t.includes('绘野') || t.includes('阿构') || t.includes('阿构')) && base.planOverviewAvatars >= 2 && base.planButtons.join('|') === '编辑方案|确认并开始|放弃' && base.planActionPosition === 'sticky' && base.planActionInside === true && base.planActionOverflow === false, JSON.stringify({ byline: base.planByline, tags: base.planBoxTagTexts, buttons: base.planButtons, pos: base.planActionPosition }))
add('R-7 default collapsed L3/L4 + expandable; criteria carets use icons, lists start empty', base.planDescOpen === 0 && base.planCriteriaLists === 0 && (base.planToggleAllText || '').includes('全部展开') && p1440.planTaskCount >= 3, JSON.stringify({ descOpen: base.planDescOpen, criteria: base.planCriteriaLists, toggleAll: base.planToggleAllText }))
add('composer pinned visible at 1920 / 1440 / 1024 with dock scroll constrained (body flex fix)', [base, d1440, d1024].every(r => r.composerVisible === true && r.dockScrollHeight > r.dockScrollClientHeight) && p1440.planTop >= 0 && p1440.dockScrollTop > 0 && p1024.planTop >= 0 && p1024.dockScrollTop > 0, JSON.stringify({ visible: [base, d1440, d1024].map(r => r.composerVisible), planScroll: [p1440.dockScrollTop, p1024.dockScrollTop], planTop: [p1440.planTop, p1024.planTop] }))
add('R-10 real data: touches + 账本对齐 (已有工作/文件归属/去重说明) + overlap text; checkboxes gate confirm', base.planTouches.length >= 3 && base.planTouches.includes('client/styles.js') && base.planAlignment && ['开工前账本对齐', '已有工作', '文件归属', '去重说明', 'T-26', 'host/engine.js'].every(s => (base.planAlignmentText || '').includes(s)) && base.planOverlapBoxes >= 1 && (base.planOverlapText || '').includes('影响范围重叠') && (base.planOverlapText || '').includes('可能重复，先看账本') && base.planConfirmDisabledBefore === true && base.planConfirmDisabledAfter === false && base.planOverlapChecks === 2 && base.planOverlapChecked === 2, JSON.stringify({ touches: base.planTouches.length, overlap: base.planOverlapBoxes, before: base.planConfirmDisabledBefore, after: base.planConfirmDisabledAfter, alignment: Boolean(base.planAlignment) }))
add('no document horizontal overflow / plan / composer overflow at 1920, 1440, 1024 (incl. plan scrolled view)', [base, d1440, d1024, p1440, p1024].every(r => r.docScrollWidth <= r.docClientWidth + 1 && r.planOverflow === false && r.composerOverflow === false && r.msgOverflow === 0), JSON.stringify([base, d1440, d1024, p1440, p1024].map(r => ({ w: r.width, doc: r.docScrollWidth, client: r.docClientWidth, planOverflow: r.planOverflow, composerOverflow: r.composerOverflow, msgOverflow: r.msgOverflow }))))
add('no runtime errors / screenshots written', noError, all.filter(r => r && (r.error || r.screenshotError)).map(r => r.error || r.screenshotError).join('; '))

let fail = 0
for (const check of checks) {
  console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`)
  if (!check.ok) fail += 1
}
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.filter(c => !c.noShot).map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
