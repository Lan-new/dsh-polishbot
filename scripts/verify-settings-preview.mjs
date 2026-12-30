#!/usr/bin/env node
/**
 * R-12 / T-40 — real production SettingsView preview (inside the REAL Workbench).
 *
 * Bundles the REAL client/main.jsx `Workbench` + styles.js with React 18 /
 * ReactDOM 18 from the DSH checkout. Only RPC/state is stubbed (including
 * `updateProject` mutating the in-memory fixture `acceptance.autoApprove`);
 * it renders in headless Edge and touches no DSH state / P-3 files.
 *
 * The preview exercises the real settings DOM:
 *   - open 工程设置 tab; 8-section sticky nav + scrollspy (incl. T-16 GitHub publish); team identities;
 *   - R-6: default OFF → toggle → real confirm dialog → confirm → immediate
 *     `updateProject` save → switch/chip/topbar sync → refresh → still ON →
 *     toggle OFF immediately without confirm;
 *   - R-10/R-9/R-7 settings are not touched here; all existing fields kept;
 *   - danger confirmations: write-file risk, archive, delete project.
 *
 * Outputs (docs/evidence/t40):
 *   settings-preview.html (self-contained)
 *   settings-rules-1440.png / settings-rules-1024.png / settings-team-1440.png
 *   settings-team-760.png / settings-vcs-1440.png / settings-ops-1440.png
 *   settings-auto-on-1440.png / settings-confirm-1440.png
 *   settings-danger-confirm-1440.png / settings-preview-result.json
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
const evidenceDir = path.join(root, 'docs/evidence/t40')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'settings-preview.html')
const resultPath = path.join(evidenceDir, 'settings-preview-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t40-preview-'))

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
  { id: 'M-1', name: 'v0.3 账本与上下文对齐', description: 'R-10 账本、回报与重叠校验；长文本回归：' + 'milestone-long-text-'.repeat(14), dueDate: dateOnly(5) },
  { id: 'M-2', name: 'v0.4 团队化 UI 评审与落地', description: 'R-11 设计、预览与实施；T-36/T-37/T-38/T-39/T-40/T-41 全链路回归', dueDate: dateOnly(10) },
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
  config: {
    vcs: { enabled: true, integrationBranch: 'steward/integration', prStrategy: 'perRequirement', prTarget: 'main', verifyCommand: 'node --test "tests/*.test.js"', worktreeCleanup: 'keep', worktreeBaseDir: '' },
    acceptance: { autoApprove: auto },
    gates: { startConfirmMode: 'batch' },
    steward: { provider: 'deepseek', model: 'deepseek-chat', persona: '优先保证 R-6/R-7/R-9/R-10 的回归与可验收性；涉及界面改动前先给出预览。', permissionPreset: 'default', canWriteProjectFiles: false },
    retry: { max: 3 }, patrol: { intervalSec: 60 }, stall: { timeoutMin: 30 }, parallel: { max: 0 },
    board: { hiddenColumns: [], sortBy: 'priority' },
  },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones, requirements, plans: [plan], questions, alerts: [{ id: 'a1', level: 'warn', kind: 'merge_conflict', taskId: 'T-35', message: 'T-35「团队化 UI 视觉回归」合并冲突：client/main.jsx 有未合并改动，分支与 worktree 已保留。' }], userMessages: [], events: [], boxes, tasks, chat,
  createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: 'P-3', projectName: 'DSH插件构建', boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
const pendingInputs = { 's-bx3': ['approval'] }
const workspaceSessions = [{ sessionId: 's-steward', title: '管家 · DSH插件构建' }, { sessionId: 's-extra', title: '已有会话 · 设计讨论（待换绑）', bound: false }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name, bound: true }))]
const experts = { available: true, items: [{ id: 'standard', displayName: 'standard · 系统工程师' }, { id: 'prompt', displayName: 'standard · 提示词专家' }, { id: 'dialogue', displayName: 'standard · 对话设计' }, { id: 'ui', displayName: 'premium-ui-designer' }] }
const models = [
  { provider: 'deepseek', model: 'deepseek-chat', providerName: 'DeepSeek', name: 'DeepSeek Chat' },
  { provider: 'deepseek', model: 'deepseek-reasoner', providerName: 'DeepSeek', name: 'DeepSeek Reasoner' },
]
const permissionPresets = [{ value: 'default', name: '跟随 DSH 默认' }, { value: 'workspace', name: '工作区读写' }]
const activeTasks = tasks.filter(t => t.status !== 'cancelled')
const counts = { total: activeTasks.length, running: tasks.filter(t => t.status === 'running').length, review: tasks.filter(t => t.status === 'review').length, blocked: tasks.filter(t => t.status === 'blocked' || t.status === 'failed').length, done: tasks.filter(t => t.status === 'done').length, draft: plan.tasks.length }
const snap = {
  now: iso(0),
  projects: [{ id: 'P-3', name: 'DSH插件构建', workspaceDir: project.workspaceDir, archived: false, vcsEnabled: true, stewardStatus: 'idle', counts, openQuestions: 0, activeAlerts: 1 }],
  project,
  workspaceSessions,
  experts,
  models,
  permissionPresets,
  attachmentLimits: undefined,
  boxDirectory,
  pendingInputs,
}
window.__t40Snapshot = snap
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
const caseName = params.get('case') || 'rules'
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
async function run() {
  const ready = await waitFor(() => !!document.querySelector('.cw-top') && !!document.querySelector('.cw-tabs'))
  if (!ready) throw new Error('workbench preview did not render')
  const q = sel => document.querySelector(sel)
  const qa = sel => [...document.querySelectorAll(sel)]
  const text = el => el ? el.textContent.replace(/\\s+/g, ' ').trim() : ''
  const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) } }
  const tabBtn = qa('.cw-tabs .cw-tab').find(b => b.textContent.includes('工程设置'))
  if (!tabBtn) throw new Error('settings tab missing')
  tabBtn.click()
  await waitFor(() => !!q('.cw-settings') && qa('.cw-settings-nav-item').length === 8 && qa('.cw-settings-section').length === 8)
  await sleep(420)
  const page = q('.cw-settings')
  const nav = q('.cw-settings-nav')
  const content = q('.cw-settings-content')
  const header = q('.cw-settings-header')
  const section = id => q('.cw-settings-section[data-settings-section="' + id + '"]')
  const sectionText = id => text(section(id))
  const navLabels = qa('.cw-settings-nav-item').map(text)
  const activeLabel = () => text(q('.cw-settings-nav-item.active'))
  const clickNav = async label => {
    const btn = qa('.cw-settings-nav-item').find(b => b.textContent.includes(label))
    if (!btn) throw new Error('nav missing: ' + label)
    btn.click()
    await waitFor(() => text(q('.cw-settings-nav-item.active')).includes(label))
    await sleep(300)
  }
  const modalInfo = () => {
    const m = q('.cw-modal')
    if (!m) return null
    return {
      title: text(m.querySelector('.cw-modal-head')),
      body: text(m.querySelector('.cw-modal-body')),
      buttons: [...m.querySelectorAll('.cw-modal-foot button')].map(b => b.textContent.trim()),
      headClose: Boolean(m.querySelector('.cw-modal-head button[aria-label="关闭"]')),
    }
  }
  const clickModalButton = async label => {
    const m = q('.cw-modal')
    if (!m) throw new Error('modal missing for click ' + label)
    const btn = [...m.querySelectorAll('button')].find(b => b.textContent.trim().includes(label))
    if (!btn) throw new Error('modal button missing: ' + label + ' in ' + [...m.querySelectorAll('button')].map(b => b.textContent.trim()).join('|'))
    btn.click()
    await sleep(120)
  }
  const autoInput = () => q('.cw-auto-approve input[type="checkbox"]')
  const autoChip = () => text(q('.cw-auto-chip'))
  const autoTopbar = () => text(q('.cw-stat-chip.auto'))
  const result = {
    caseName, width: innerWidth, height: innerHeight,
    docScrollWidth: document.documentElement.scrollWidth,
    docClientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    initialActive: activeLabel(),
    navLabels,
    sectionIds: qa('.cw-settings-section').map(el => el.getAttribute('data-settings-section')),
    sectionTitles: qa('.cw-settings-section .cw-section-head h3').map(text),
    pageScrollTop: page ? Math.round(page.scrollTop) : null,
    pageScrollHeight: page ? Math.round(page.scrollHeight) : null,
    pageClientHeight: page ? Math.round(page.clientHeight) : null,
    rulesTop: section('rules') ? Math.round(section('rules').getBoundingClientRect().top - page.getBoundingClientRect().top) : null,
    header: header ? {
      sticky: getComputedStyle(header).position,
      height: rect(header).height,
      topRel: Math.round(header.getBoundingClientRect().top - page.getBoundingClientRect().top),
      text: text(header),
    } : null,
    navSticky: nav ? getComputedStyle(nav).position : '',
    navDirection: nav ? getComputedStyle(nav).flexDirection : '',
    navOverflowX: nav ? getComputedStyle(nav).overflowX : '',
    navWidth: rect(nav) ? rect(nav).width : null,
    contentWidth: rect(content) ? rect(content).width : null,
    contentMaxWidth: content ? getComputedStyle(content).maxWidth : '',
    settingsOverflow: page ? page.scrollWidth > page.clientWidth + 1 : null,
    contentOverflow: content ? content.scrollWidth > content.clientWidth + 1 : null,
    navInternalScroll: nav ? nav.scrollWidth > nav.clientWidth + 1 : null,
    counts: {
      sections: qa('.cw-settings-section').length,
      navItems: qa('.cw-settings-nav-item').length,
      subcards: qa('.cw-settings-subcard').length,
      teamIdCards: qa('.cw-settings-id-card').length,
      teamInputs: qa('.cw-settings-section[data-settings-section="team"] input, .cw-settings-section[data-settings-section="team"] textarea, .cw-settings-section[data-settings-section="team"] select').length,
      stewardInputs: qa('.cw-settings-section[data-settings-section="steward"] input, .cw-settings-section[data-settings-section="steward"] select, .cw-settings-section[data-settings-section="steward"] textarea').length,
      rulesInputs: qa('.cw-settings-section[data-settings-section="rules"] input').length,
      gateRadios: qa('.cw-settings-radio-row input[type="radio"]').length,
      boardChecks: qa('.cw-settings-section[data-settings-section="board"] input[type="checkbox"]').length,
      vcsControls: qa('.cw-settings-section[data-settings-section="vcs"] input, .cw-settings-section[data-settings-section="vcs"] select, .cw-settings-section[data-settings-section="vcs"] textarea').length,
      milestoneRows: qa('.cw-settings-milestone').length,
      opsButtons: qa('.cw-settings-section[data-settings-section="ops"] button').length,
    },
    texts: {
      team: sectionText('team'),
      steward: sectionText('steward'),
      rules: sectionText('rules'),
      vcs: sectionText('vcs'),
      board: sectionText('board'),
      milestones: sectionText('milestones'),
      ops: sectionText('ops'),
    },
    team: {
      steward: text(q('.cw-settings-steward-card')),
      stewardColor: q('.cw-settings-steward-card') ? q('.cw-settings-steward-card').getAttribute('data-identity-color') : '',
      idCards: qa('.cw-settings-id-card').map(el => ({ id: el.getAttribute('data-identity-id'), color: el.getAttribute('data-identity-color'), text: text(el) })),
      hexes: qa('.cw-settings-id-color').map(text),
      linkText: text(q('.cw-settings-team-actions button')),
      linkButton: Boolean(q('.cw-settings-team-actions button')),
    },
    auto: {
      present: Boolean(q('.cw-auto-approve')),
      position: q('.cw-auto-approve') && q('.cw-settings-radio-row') ? (q('.cw-auto-approve').compareDocumentPosition(q('.cw-settings-radio-row')) & Node.DOCUMENT_POSITION_FOLLOWING ? 'before-open-radio' : 'after-open-radio') : '',
      checked: autoInput() ? autoInput().checked : null,
      chip: autoChip(),
      topbar: autoTopbar(),
      disabled: autoInput() ? autoInput().disabled : null,
      inputClass: autoInput() ? autoInput().className : '',
      r6Tag: text(q('.cw-settings-auto-tag')),
      label: text(q('.cw-auto-toggle')),
      hint: text(q('.cw-settings-auto-hint')),
    },
    danger: {
      card: Boolean(q('.cw-settings-danger')),
      button: text(q('.cw-btn-danger-solid')),
      buttonClass: q('.cw-btn-danger-solid') ? q('.cw-btn-danger-solid').className : '',
      cardText: text(q('.cw-settings-danger')),
    },
  }
  if (caseName === 'team') {
    await clickNav('团队与身份')
    result.active = activeLabel()
    result.teamActive = true
  } else if (caseName === 'vcs') {
    await clickNav('版本与分支')
    result.active = activeLabel()
  } else if (caseName === 'ops') {
    await clickNav('导出与工程操作')
    result.active = activeLabel()
  } else if (caseName === 'auto-on') {
    await clickNav('运行规则')
    result.active = activeLabel()
  } else if (caseName === 'confirm-auto') {
    await clickNav('运行规则')
    result.active = activeLabel()
    const input = autoInput()
    if (!input) throw new Error('auto approval checkbox missing')
    input.click()
    await waitFor(() => !!q('.cw-modal'))
    await sleep(180)
    result.modal = modalInfo()
  } else if (caseName === 'auto-flow') {
    await clickNav('运行规则')
    result.active = activeLabel()
    result.flow = { initial: { checked: autoInput() ? autoInput().checked : null, chip: autoChip(), topbar: autoTopbar() } }
    window.__t40Calls = window.__t40Calls || []
    const input = autoInput()
    if (!input) throw new Error('auto approval checkbox missing')
    input.click()
    await waitFor(() => !!q('.cw-modal'))
    await sleep(120)
    result.flow.confirmModal = modalInfo()
    await clickModalButton('开启自动审批')
    await waitFor(() => !q('.cw-modal') && autoInput() && autoInput().checked === true)
    await sleep(450)
    result.flow.afterConfirm = { checked: autoInput() ? autoInput().checked : null, chip: autoChip(), topbar: autoTopbar(), toast: text(q('.cw-toast')), modalOpen: Boolean(q('.cw-modal')) }
    const refreshBtn = q('.cw-icon-btn[title="刷新"]')
    if (!refreshBtn) throw new Error('refresh button missing')
    refreshBtn.click()
    await sleep(600)
    result.flow.afterRefresh = { checked: autoInput() ? autoInput().checked : null, chip: autoChip(), topbar: autoTopbar() }
    const input2 = autoInput()
    input2.click()
    await waitFor(() => autoInput() && autoInput().checked === false && autoChip() === '默认关闭')
    await sleep(450)
    result.flow.afterOff = { checked: autoInput() ? autoInput().checked : null, chip: autoChip(), topbar: autoTopbar(), toast: text(q('.cw-toast')), modalOpen: Boolean(q('.cw-modal')) }
    result.flow.calls = (window.__t40Calls || []).map(call => ({ action: call.action, autoApprove: call.payload && call.payload.config && call.payload.config.acceptance ? call.payload.config.acceptance.autoApprove : null, projectId: call.payload ? call.payload.projectId : null }))
  } else if (caseName === 'danger') {
    await clickNav('导出与工程操作')
    result.active = activeLabel()
    const archiveBtn = qa('.cw-settings-section[data-settings-section="ops"] button').find(b => /归档工程|取消归档/.test(b.textContent))
    if (!archiveBtn) throw new Error('archive button missing')
    archiveBtn.click()
    await waitFor(() => !!q('.cw-modal'))
    await sleep(120)
    result.archiveModal = modalInfo()
    await clickModalButton('取消')
    await waitFor(() => !q('.cw-modal'))
    await clickNav('管家')
    result.stewardActive = activeLabel()
    const writeToggle = q('.cw-settings-write-toggle input[type="checkbox"]')
    if (!writeToggle) throw new Error('write-file checkbox missing')
    writeToggle.click()
    await waitFor(() => !!q('.cw-modal'))
    await sleep(120)
    result.riskModal = modalInfo()
    await clickModalButton('取消')
    await waitFor(() => !q('.cw-modal'))
    await clickNav('导出与工程操作')
    const deleteBtn = q('.cw-btn-danger-solid')
    if (!deleteBtn) throw new Error('delete project button missing')
    deleteBtn.click()
    await waitFor(() => !!q('.cw-modal'))
    await sleep(160)
    result.deleteModal = modalInfo()
  } else if (caseName === 'team-link') {
    await clickNav('团队与身份')
    result.active = activeLabel()
    const link = q('.cw-settings-team-actions button')
    if (!link) throw new Error('team roster link missing')
    link.click()
    await waitFor(() => !!q('.cw-roster'))
    await sleep(250)
    result.linkResult = { activeTab: text(q('.cw-tab.active')), roster: Boolean(q('.cw-roster')), settingsGone: !q('.cw-settings') }
  }
  const pre = document.getElementById('t40-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T40_DONE'
}
run().catch(error => {
  const pre = document.getElementById('t40-result')
  pre.textContent = JSON.stringify({ error: String(error && error.stack || error) })
  document.title = 'T40_DONE'
})
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>R-12 T-40 工程设置/团队设置 · 真实 Workbench 组件预览</title>
  <style>${pageStyle}</style>
</head>
<body>
  <div id="root"></div>
  <pre id="t40-result" style="display:none"></pre>
  <script>window.fetch = async function (url, options) {
    const u = String(url || '')
    let body = {}
    try { body = JSON.parse((options && options.body) || '{}') } catch (e) { body = {} }
    const json = value => ({ ok: true, status: 200, json: async () => value })
    window.__t40Calls = window.__t40Calls || []
    if (u.includes('/api/collab-workbench/rpc')) {
      if (body.action === 'state') return json({ ok: true, value: window.__t40Snapshot })
      if (body.action === 'updateProject') {
        window.__t40Calls.push({ action: body.action, payload: body })
        const patch = body.config || {}
        const cfg = window.__t40Snapshot.project.config
        for (const key of Object.keys(patch)) cfg[key] = { ...(cfg[key] && typeof cfg[key] === 'object' ? cfg[key] : {}), ...(patch[key] && typeof patch[key] === 'object' ? patch[key] : {}) }
        return json({ ok: true, value: { autoAcceptedTaskIds: [] } })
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t40-edge-'))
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
  { name: 'settings-rules-1440', size: '1440,900', query: 'case=rules' },
  { name: 'settings-team-1440', size: '1440,900', query: 'case=team' },
  { name: 'settings-rules-1024', size: '1024,900', query: 'case=rules' },
  { name: 'settings-team-760', size: '760,900', query: 'case=team' },
  { name: 'settings-vcs-1440', size: '1440,900', query: 'case=vcs' },
  { name: 'settings-ops-1440', size: '1440,900', query: 'case=ops' },
  { name: 'settings-auto-on-1440', size: '1440,900', query: 'case=auto-on&auto=1' },
  { name: 'settings-confirm-1440', size: '1440,900', query: 'case=confirm-auto' },
  { name: 'settings-danger-confirm-1440', size: '1440,900', query: 'case=danger' },
  { name: 'auto-flow', size: '1440,900', query: 'case=auto-flow', noShot: true },
  { name: 'team-link', size: '1440,900', query: 'case=team-link', noShot: true },
]
const results = {}
for (const testCase of cases) {
  const domRes = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=14000', '--dump-dom', urlWith(testCase.query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t40-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[testCase.name] = { error: 'no t40-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; continue }
  try { results[testCase.name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) }
  catch (error) { results[testCase.name] = { error: 'bad JSON: ' + error.message } }
  if (!testCase.noShot) {
    const shot = runEdge(['--window-size=' + testCase.size, '--virtual-time-budget=14000', '--screenshot=' + path.join(evidenceDir, testCase.name + '.png'), urlWith(testCase.query)])
    if (shot.error || !fs.existsSync(path.join(evidenceDir, testCase.name + '.png'))) {
      results[testCase.name].screenshotError = shot.error?.message || shot.stderr?.slice(-200) || 'missing'
    }
  }
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

const rules1440 = results['settings-rules-1440'] || {}
const team1440 = results['settings-team-1440'] || {}
const rules1024 = results['settings-rules-1024'] || {}
const team760 = results['settings-team-760'] || {}
const vcs1440 = results['settings-vcs-1440'] || {}
const ops1440 = results['settings-ops-1440'] || {}
const autoOn = results['settings-auto-on-1440'] || {}
const confirmAuto = results['settings-confirm-1440'] || {}
const dangerCase = results['settings-danger-confirm-1440'] || {}
const flow = results['auto-flow'] || {}
const teamLink = results['team-link'] || {}
const all = [rules1440, team1440, rules1024, team760, vcs1440, ops1440, autoOn, confirmAuto, dangerCase, flow, teamLink]
const noError = all.every(r => r && !r.error && !r.screenshotError)
const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const EXPECTED_SECTIONS = ['team', 'steward', 'rules', 'vcs', 'github', 'board', 'milestones', 'ops']
const EXPECTED_NAV = ['团队与身份', '管家', '运行规则', '版本与分支', 'GitHub 发布', '看板', '里程碑', '导出与工程操作']
add('settings opens with 8-section nav + 8 cards (incl. T-16 GitHub publish); default active 运行规则 (R-6), sticky page header visible, rules in view; nav sticky 200 / content <= 880', rules1440.initialActive === '运行规则' && JSON.stringify(rules1440.sectionIds) === JSON.stringify(EXPECTED_SECTIONS) && JSON.stringify(rules1440.navLabels) === JSON.stringify(EXPECTED_NAV) && rules1440.navSticky === 'sticky' && rules1440.navDirection === 'column' && rules1440.navWidth >= 195 && rules1440.contentWidth <= 881 && rules1440.auto.position === 'before-open-radio' && rules1440.pageScrollTop > 0 && rules1440.rulesTop >= rules1440.header.height - 2 && rules1440.rulesTop <= rules1440.header.height + 40 && rules1440.header.sticky === 'sticky' && rules1440.header.topRel >= -2 && rules1440.header.topRel <= 2 && ['工程设置', '运行规则', '自动审批开关（R-6）', 'PROJECT SETTINGS'].every(s => (rules1440.header.text || '').includes(s)), JSON.stringify({ active: rules1440.initialActive, ids: rules1440.sectionIds, nav: rules1440.navLabels, sticky: rules1440.navSticky, navW: rules1440.navWidth, contentW: rules1440.contentWidth, header: rules1440.header, rulesTop: rules1440.rulesTop, autoPos: rules1440.auto.position }))
add('all existing settings fields/actions kept (steward / rules / vcs / board / milestones / ops)', ['管家模型', '权限预设', '管家人设', '允许管家直接写工程文件', '保存管家配置', '更换管家会话', '重建管家会话'].every(s => (rules1440.texts.steward || '').includes(s)) && ['自动通过任务验收（自动审批）', '开工确认（闸门 2）', '按需求批次确认一次', '逐任务确认', '关闭（确认分工后自动派发）', '失败重试上限', '巡检间隔', '停滞阈值', '最大并行任务数', '调度排序', '保存闸门与调度'].every(s => (rules1440.texts.rules || '').includes(s)) && ['启用版本管理', '集成分支', 'PR 策略', 'PR 目标分支', 'worktree 清理策略', 'worktree 存放目录', '合并前校验命令', '保存版本配置'].every(s => (rules1440.texts.vcs || '').includes(s)) && ['显示「待确认」', '显示「待办 / 就绪」', '显示「执行中」', '显示「待验收」', '显示「已完成」', '显示「阻塞 / 失败」'].every(s => (rules1440.texts.board || '').includes(s)) && ['M-1', '编辑', '删除', '＋ 新增里程碑'].every(s => (rules1440.texts.milestones || '').includes(s)) && ['导出任务清单与验收记录（Markdown）', '导出 JSON', '归档工程', '删除工程（仅插件数据）'].every(s => (rules1440.texts.ops || '').includes(s)) && rules1440.counts.gateRadios === 3 && rules1440.counts.boardChecks === 6 && rules1440.counts.milestoneRows === 2 && rules1440.counts.stewardInputs >= 5 && rules1440.counts.vcsControls >= 7, JSON.stringify({ counts: rules1440.counts }))
add('R-6 default OFF: switch unchecked + 默认关闭 + topbar 自动验收 关; R-6 card has tag/label/original hint', rules1440.auto.checked === false && rules1440.auto.chip === '默认关闭' && rules1440.auto.topbar.replace(/\\s+/g, '') === '自动验收关' && rules1440.auto.r6Tag === 'R-6' && (rules1440.auto.label || '').includes('自动通过任务验收（自动审批）') && (rules1440.auto.hint || '').includes('默认关闭。开启后，本工程的待验收任务将自动通过验收') && (rules1440.auto.hint || '').includes('开启后立即处理当前工程的待验收任务；关闭后立即停止自动验收（已在执行的一次不回收）') && (rules1440.auto.inputClass || '').includes('cw-switch'), JSON.stringify(rules1440.auto))
add('R-6 confirm dialog: real modal title/body/confirm label/cancel/close preserved', confirmAuto.modal && confirmAuto.modal.title.includes('开启自动审批') && confirmAuto.modal.body.includes('开启后，本工程当前所有待验收任务将立即自动通过验收（等价于你点击「通过验收」）') && confirmAuto.modal.body.includes('校验命令与合并仍照常执行') && confirmAuto.modal.body.includes('分工方案确认、需求关闭规则、协作框授权与分工不变') && confirmAuto.modal.buttons.includes('开启自动审批') && confirmAuto.modal.buttons.includes('取消') && confirmAuto.modal.headClose === true, JSON.stringify(confirmAuto.modal))
add('R-6 flow: confirm → immediate updateProject(true) → switch/chip/topbar/toast sync → refresh keeps ON → toggle OFF immediately without confirm → updateProject(false)', flow.flow && flow.flow.initial.checked === false && flow.flow.initial.chip === '默认关闭' && flow.flow.initial.topbar.replace(/\\s+/g, '') === '自动验收关' && flow.flow.confirmModal && flow.flow.confirmModal.title.includes('开启自动审批') && flow.flow.afterConfirm.checked === true && flow.flow.afterConfirm.chip === '已开启' && flow.flow.afterConfirm.topbar.replace(/\\s+/g, '') === '自动验收开' && flow.flow.afterConfirm.toast.includes('已开启自动审批') && flow.flow.afterRefresh.checked === true && flow.flow.afterRefresh.chip === '已开启' && flow.flow.afterRefresh.topbar.replace(/\\s+/g, '') === '自动验收开' && flow.flow.afterOff.checked === false && flow.flow.afterOff.chip === '默认关闭' && flow.flow.afterOff.topbar.replace(/\\s+/g, '') === '自动验收关' && flow.flow.afterOff.toast.includes('已关闭自动审批') && flow.flow.afterOff.modalOpen === false && flow.flow.calls.length === 2 && flow.flow.calls[0].action === 'updateProject' && flow.flow.calls[0].autoApprove === true && flow.flow.calls[0].projectId === 'P-3' && flow.flow.calls[1].action === 'updateProject' && flow.flow.calls[1].autoApprove === false, JSON.stringify(flow.flow))
add('R-6 persisted ON fixture: switch checked + 已开启 + topbar 自动验收 开', autoOn.auto && autoOn.auto.checked === true && autoOn.auto.chip === '已开启' && autoOn.auto.topbar.replace(/\\s+/g, '') === '自动验收开' && autoOn.auto.inputClass.includes('cw-switch'), JSON.stringify(autoOn.auto))
add('team identity section: steward + BX-1..BX-4 with badge / nickname / role / identity color; read-only (no inputs) + roster link', team1440.team && team1440.team.steward.includes('阿衡') && team1440.team.steward.includes('团队管家') && team1440.team.stewardColor === '#CBB38B' && team1440.team.idCards.length === 4 && JSON.stringify(team1440.team.idCards.map(c => c.id)) === JSON.stringify(['BX-1', 'BX-2', 'BX-3', 'BX-4']) && team1440.team.idCards.some(c => c.text.includes('阿构') && c.text.includes('系统工程师') && c.color === '#4FB3A5') && team1440.team.idCards.some(c => c.text.includes('知微') && c.text.includes('提示词调律师') && c.color === '#E18D8D') && team1440.team.idCards.some(c => c.text.includes('言溪') && c.text.includes('对话设计师') && c.color === '#7F9CF5') && team1440.team.idCards.some(c => c.text.includes('绘野') && c.text.includes('界面设计师') && c.color === '#A78BFA') && ['#CBB38B', '#4FB3A5', '#E18D8D', '#7F9CF5', '#A78BFA'].every(hex => team1440.team.hexes.some(h => h.includes(hex))) && team1440.counts.teamInputs === 0 && team1440.team.linkButton === true && (team1440.texts.team || '').includes('由协作框身份解析') && (team1440.texts.team || '').includes('编辑分工'), JSON.stringify({ cards: team1440.team.idCards.map(c => ({ id: c.id, color: c.color })), teamInputs: team1440.counts.teamInputs, hexes: team1440.team.hexes }))
add('team roster link switches to 协作框 tab (+roster) without new data/rpc', teamLink.linkResult && teamLink.linkResult.activeTab.includes('协作框') && teamLink.linkResult.roster === true && teamLink.linkResult.settingsGone === true, JSON.stringify(teamLink.linkResult))
add('danger confirmations: archive project, write-file risk, delete project (title/body/confirm/cancel) + solid danger button in danger card', dangerCase.archiveModal && dangerCase.archiveModal.title.includes('归档工程') && dangerCase.archiveModal.body.includes('归档仅隐藏工程') && dangerCase.archiveModal.buttons.includes('取消') && dangerCase.riskModal && dangerCase.riskModal.title.includes('开启「管家可直接写工程文件」') && dangerCase.riskModal.body.includes('风险提示') && dangerCase.riskModal.buttons.includes('开启并保存') && dangerCase.deleteModal && dangerCase.deleteModal.title.includes('删除工程') && dangerCase.deleteModal.body.includes('此操作不可恢复，需要二次确认') && dangerCase.deleteModal.buttons.includes('确认删除工程') && dangerCase.deleteModal.buttons.includes('取消') && dangerCase.danger.card === true && dangerCase.danger.button.includes('删除工程（仅插件数据）') && dangerCase.danger.buttonClass.includes('cw-btn-danger-solid'), JSON.stringify({ archive: dangerCase.archiveModal && dangerCase.archiveModal.title, risk: dangerCase.riskModal && dangerCase.riskModal.title, del: dangerCase.deleteModal && dangerCase.deleteModal.title }))
add('responsive 1024: desktop nav (200px column, sticky), sticky header top 0, no document/content overflow; rules default visible', rules1024.navSticky === 'sticky' && rules1024.navDirection === 'column' && rules1024.navWidth >= 195 && rules1024.docScrollWidth <= rules1024.docClientWidth + 1 && rules1024.settingsOverflow === false && rules1024.contentOverflow === false && rules1024.initialActive === '运行规则' && rules1024.header.sticky === 'sticky' && rules1024.header.topRel >= -2 && rules1024.header.topRel <= 2, JSON.stringify({ navW: rules1024.navWidth, dir: rules1024.navDirection, doc: rules1024.docScrollWidth, client: rules1024.docClientWidth, contentOverflow: rules1024.contentOverflow, header: rules1024.header }))
add('responsive 760: nav becomes horizontal scrollable chips (48px), sticky header below nav, no document/content/nav overflow; team cards & long text fit', team760.navDirection === 'row' && team760.navOverflowX === 'auto' && team760.navSticky === 'sticky' && team760.docScrollWidth <= team760.docClientWidth + 1 && team760.settingsOverflow === false && team760.contentOverflow === false && team760.counts.teamIdCards === 4 && team760.team.linkButton === true && team760.header.sticky === 'sticky' && team760.header.topRel >= 46 && team760.header.topRel <= 50, JSON.stringify({ dir: team760.navDirection, overflowX: team760.navOverflowX, doc: team760.docScrollWidth, client: team760.docClientWidth, contentOverflow: team760.contentOverflow, settingsOverflow: team760.settingsOverflow, header: team760.header }))
add('long text / long paths do not overflow (vcs card + milestone card at 1440 & 760)', vcs1440.docScrollWidth <= vcs1440.docClientWidth + 1 && vcs1440.contentOverflow === false && vcs1440.settingsOverflow === false && ops1440.docScrollWidth <= ops1440.docClientWidth + 1 && ops1440.contentOverflow === false && team760.contentOverflow === false, JSON.stringify({ vcs: [vcs1440.docScrollWidth, vcs1440.docClientWidth, vcs1440.contentOverflow], ops: [ops1440.docScrollWidth, ops1440.docClientWidth, ops1440.contentOverflow] }))
add('no runtime errors / screenshots written', noError, all.filter(r => r && (r.error || r.screenshotError)).map(r => r.error || r.screenshotError).join('; '))

let fail = 0
for (const check of checks) {
  console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.ok ? '' : ' — ' + (check.detail || '')}`)
  if (!check.ok) fail += 1
}
console.log(`\n结果：${checks.length - fail}/${checks.length} 通过；截图：${cases.filter(c => !c.noShot).map(c => c.name + '.png').join(', ')}`)
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
