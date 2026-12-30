#!/usr/bin/env node
/**
 * R-19 / T-16 — real Workbench preview for the GitHub publish UI (settings binding + readonly
 * connection check, done-only task entry, frozen preview/confirm flow, submission statuses,
 * retry/cancel, refresh persistence, responsive layout and keyboard-reachable controls).
 *
 * The REAL client/main.jsx Workbench + styles.js are bundled with React 18 from the DSH checkout
 * and rendered in headless Edge. Only RPC/state is stubbed (in-memory contract mock of T-15's
 * host responses); no git/GitHub/DSH state is touched and nothing is pushed anywhere.
 *
 * Usage:
 *   node scripts/verify-github-publish-preview.mjs          # after: assertions + screenshots
 *   node scripts/verify-github-publish-preview.mjs before   # baseline (005d0ae): UI absent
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
const evidenceDir = process.env.T16_EVIDENCE_DIR || path.join(root, 'docs/evidence/t16', mode)
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'github-publish-preview.html')
const resultPath = path.join(evidenceDir, 'github-publish-result.json')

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t16-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Workbench } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\\\/g, '/'))}
const params = new URLSearchParams(location.search)
const fixture = params.get('fixture') || 'main'
window.__t16Fixture = fixture
window.__t16Calls = []
window.__t16PreviewMode = params.get('pv') || 'normal'
window.__t16ConnectionStatus = params.get('conn') || 'ready'
window.__t16Copied = ''
const now = Date.now()
const iso = offset => new Date(now + offset * 86400000).toISOString()
const dateOnly = offset => new Date(now + offset * 86400000).toISOString().slice(0, 10)
const clone = value => JSON.parse(JSON.stringify(value))
const LONG_PATH = 'docs/evidence/t16/' + 'very-long-segment-'.repeat(7) + 'verification-report.md'
let subCounter = 100
const boxes = [
  { id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', responsibilities: '宿主/引擎', scopePaths: ['host/'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, stewardControllable: true, sessionAvailable: true },
  { id: 'BX-2', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx2', responsibilities: 'UI 设计与预览', scopePaths: ['client/'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, stewardControllable: true, sessionAvailable: true },
  { id: 'BX-3', name: 'git代码提交-DSH多工程AI协作工作台', sessionId: 's-bx3', responsibilities: '唯一 GitHub 写入执行者', scopePaths: ['docs/'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, stewardControllable: true, sessionAvailable: true },
  { id: 'BX-4', name: '提示词优化', sessionId: 's-bx4', responsibilities: '提示词', scopePaths: ['prompt-presets/'], expertId: '', currentTaskId: null, currentTaskTitle: '', queue: [], paused: false, stewardControllable: true, sessionAvailable: true },
]
const githubConfig = {
  repoPath: 'D:/DSH work/DSH 多智能体协同工作台/dsh-collab-workbench', owner: 'octo', repo: 'demo', repoUrl: '', baselineBranch: 'main',
  remote: 'origin', createPr: true, authorName: 'DSH Workbench', authorEmail: 'dsh-workbench@local', executorBoxId: 'BX-3', branchPrefix: 'publish', baseRef: '',
}
const baseTask = {
  description: 'GitHub 提交界面验收任务（模拟）', acceptanceCriteria: ['验收通过'], priority: 'P1', dependencies: [], tags: ['github'], touches: ['client/main.jsx'], createdAt: iso(-4), updatedAt: iso(-1),
  autoAccepted: false, feedbackAuto: false, autonomyNeedsInputAutoAnswers: 0, offPeakPausedAt: null, offPeakResumeAt: null, offPeakResumeCount: 0, requirementId: 'R-19', milestoneId: null, milestoneName: '',
  deadline: dateOnly(3), reworkRound: 0, retryCount: 0, canConfirmGate2: false, overlapCheck: null, prUrl: '', isStalled: false, blockReason: '', holdReason: '', lastFailureSummary: '', dispatchError: '', completedAt: null,
}
const doneReport = { outcome: 'done', summary: 'GitHub 提交界面实现完成：设置绑定、只读连接检测、预览确认、发布单状态与重试取消。', changedFiles: ['client/github-ui.js', 'client/main.jsx', 'client/styles.js'], tests: ['254/254 通过'], reportedAt: iso(-1) }
const tasks = [
  { ...baseTask, id: 'T-101', title: 'GitHub 提交界面：设置绑定、预览确认与发布单状态（已验收）', boxId: 'BX-2', boxName: boxes[1].name, status: 'done', branch: 'task/t-16-github-pr-ui', lastReport: doneReport, completedAt: iso(-1) },
  { ...baseTask, id: 'T-102', title: 'GitHub 支持层（已验收，第二任务）', boxId: 'BX-1', boxName: boxes[0].name, status: 'done', branch: 'task/t-15-github-host', lastReport: doneReport, completedAt: iso(-2) },
  { ...baseTask, id: 'T-103', title: '运行中的任务：不可提交到 GitHub（用于禁用态与原因解释）', boxId: 'BX-1', boxName: boxes[0].name, status: 'running', branch: 'task/t-103-running', startedAt: iso(-1) },
  { ...baseTask, id: 'T-104', title: '待验收的任务：不可提交到 GitHub', boxId: 'BX-2', boxName: boxes[1].name, status: 'review', branch: 'task/t-104-review', lastReport: doneReport },
  { ...baseTask, id: 'T-105', title: '待办任务：不可提交到 GitHub', boxId: 'BX-2', boxName: boxes[1].name, status: 'todo', branch: '' },
]
const basePreview = {
  target: { ...githubConfig, repoPath: githubConfig.repoPath, repoUrl: '', executorBoxId: 'BX-3' },
  sourceRef: 'HEAD', sourceCommit: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0', sourceTree: '9f8e7d6c5b4a39281716151413121110fedcba98', sourceBranch: 'task/t-16-github-pr-ui',
  baseRef: 'refs/remotes/origin/main', baseCommit: '1111111111111111111111111111111111111111', baseKind: 'remote_tracking',
  protectedBranches: ['main', 'master'], requirementIds: ['R-19'],
  guardrails: { writeCapable: false, externalWritesAllowed: false, executorBoxId: 'BX-3', newBranchOnly: true, forcePushAllowed: false, branchDeletionAllowed: false, directBaselinePushAllowed: false },
}
const normalFiles = [
  { path: 'host/github.js', status: 'M', additions: 12, deletions: 3, binary: false, size: 20480, sha: 'aaaa' },
  { path: 'client/github-ui.js', status: 'A', additions: 210, deletions: 0, binary: false, size: 16384, sha: 'bbbb' },
  { path: 'docs/R-19-GitHub发布-T16-实现与记录.md', status: 'A', additions: 88, deletions: 0, binary: false, size: 9000, sha: 'cccc' },
  { path: 'client/assets/logo.png', status: 'M', additions: 0, deletions: 0, binary: true, size: 42000, sha: 'dddd' },
  { path: LONG_PATH, status: 'M', additions: 4, deletions: 1, binary: false, size: 1200, sha: 'eeee' },
]
const blockedFiles = [
  { path: '.env', status: 'A', additions: 3, deletions: 0, binary: false, size: 120, sha: 'ffff' },
  { path: 'client/config.js', status: 'M', additions: 2, deletions: 0, binary: false, size: 800, sha: 'gggg' },
  ...normalFiles.slice(0, 2),
]
const normalRisks = [
  { level: 'warn', code: 'generated_file', path: 'docs/evidence/t16/after/verify-output.txt', line: null, message: '生成物文件（如日志/产物）请确认是否确需提交' },
]
const blockedRisks = [
  { level: 'block', code: 'env_file', path: '.env', line: null, message: '疑似环境变量文件 .env（可能包含密钥），禁止提交；请先从发布范围排除' },
  { level: 'block', code: 'suspected_secret', path: 'client/config.js', line: 12, message: '疑似密钥：检测到高置信度令牌模式（内容已脱敏）' },
  { level: 'warn', code: 'generated_file', path: 'docs/evidence/t16/after/verify-output.txt', line: null, message: '生成物文件（如日志/产物）请确认是否确需提交' },
]
const defaultCommitMessage = 'feat(T-16): GitHub 提交界面（预览确认与状态反馈）\\n\\n- 工程设置 GitHub 绑定与只读连接检测\\n- 已验收任务预览/确认/发布单状态/重试/取消\\n\\nTasks: T-101\\nRequirements: R-19'
const statusLabels = { pending: '待执行', executing: '提交中', pushed: '已推送', pr_created: 'PR 已创建', failed: '失败', cancelled: '已取消' }
function makeSubmission(id, status, createdAt, extra) {
  const e = extra || {}
  const target = { ...basePreview.target }
  return {
    id: id, projectId: 'P-15', kind: 'github_publish', schemaVersion: 1, status: status, statusLabel: statusLabels[status], createdAt: createdAt, updatedAt: createdAt, createdBy: 'user',
    executorBoxId: 'BX-3', executorBoxName: boxes[2].name, target: target,
    sourceRef: 'HEAD', sourceCommit: basePreview.sourceCommit, sourceTree: basePreview.sourceTree, sourceBranch: basePreview.sourceBranch,
    baseRef: basePreview.baseRef, baseCommit: basePreview.baseCommit, baseKind: basePreview.baseKind,
    branchName: e.branchName || ('publish/' + id.toLowerCase() + '-branch'), proposedBranch: e.branchName || ('publish/' + id.toLowerCase() + '-branch'),
    taskIds: ['T-101'], requirementIds: ['R-19'], selectedTasks: [{ id: 'T-101', title: tasks[0].title, status: 'done', requirementId: 'R-19', branch: tasks[0].branch }],
    commitMessage: e.commitMessage || defaultCommitMessage, defaultCommitMessage: defaultCommitMessage, authorName: 'DSH Workbench', authorEmail: 'dsh-workbench@local',
    manifest: { schemaVersion: 1, files: normalFiles.slice(), diffstat: { filesChanged: 5, additions: 314, deletions: 4, binaryFiles: 1 }, risks: normalRisks.slice(), warnings: [], protectedBranches: ['main', 'master'], guardrails: basePreview.guardrails, previewedAt: createdAt },
    manifestHash: e.manifestHash || ('hash-' + id), previewHash: e.manifestHash || ('hash-' + id), risks: e.risks || normalRisks.slice(), blocked: false, canConfirm: true,
    inputs: { taskIds: ['T-101'], sourceRef: '', baseRef: '', commitMessage: e.commitMessage || defaultCommitMessage, branchName: e.branchName || '' },
    execution: { attempt: 0, claimedByBoxId: '', startedAt: null, branch: '', commitSha: '', prUrl: '', pushedAt: null, prCreatedAt: null, finishedAt: null, error: '', prError: '', logs: [] },
    reports: [], retryCount: 0, cancelledAt: null, cancelReason: '', ...(e.extra || {}),
  }
}
const initialSubmissions = []
if (fixture === 'statuses') {
  initialSubmissions.push(makeSubmission('SUB-1', 'pending', iso(-6), { branchName: 'publish/aaaa1111-111111' }))
  initialSubmissions.push(makeSubmission('SUB-2', 'executing', iso(-5), { branchName: 'publish/bbbb2222-222222', extra: { execution: { attempt: 1, claimedByBoxId: 'BX-3', startedAt: iso(-5), branch: 'publish/bbbb2222-222222', commitSha: '', prUrl: '', pushedAt: null, prCreatedAt: null, finishedAt: null, error: '', prError: '', logs: ['checking frozen manifest'] } } }))
  initialSubmissions.push(makeSubmission('SUB-3', 'pushed', iso(-4), { branchName: 'publish/cccc3333-333333', extra: { execution: { attempt: 1, claimedByBoxId: 'BX-3', startedAt: iso(-4), branch: 'publish/cccc3333-333333', commitSha: 'c0ffee'.repeat(6) + 'c0ff', prUrl: '', pushedAt: iso(-4), prCreatedAt: null, finishedAt: null, error: '', prError: 'PR 创建失败：gh 权限不足（示例）', logs: ['pushed branch'] }, reports: [{ at: iso(-4), status: 'pushed', branch: 'publish/cccc3333-333333', commitSha: 'c0ffee'.repeat(6) + 'c0ff', prUrl: '', error: '', prError: 'PR 创建失败：gh 权限不足（示例）', logs: [], boxId: 'BX-3' }] } }))
  initialSubmissions.push(makeSubmission('SUB-4', 'pr_created', iso(-3), { branchName: 'publish/dddd4444-444444', extra: { execution: { attempt: 1, claimedByBoxId: 'BX-3', startedAt: iso(-3), branch: 'publish/dddd4444-444444', commitSha: 'd00dfeed'.repeat(5), prUrl: 'https://github.com/octo/demo/pull/42', pushedAt: iso(-3), prCreatedAt: iso(-3), finishedAt: iso(-3), error: '', prError: '', logs: ['pushed branch', 'created pull request #42'] }, reports: [{ at: iso(-3), status: 'pr_created', branch: 'publish/dddd4444-444444', commitSha: 'd00dfeed'.repeat(5), prUrl: 'https://github.com/octo/demo/pull/42', error: '', prError: '', logs: [], boxId: 'BX-3' }] } }))
  initialSubmissions.push(makeSubmission('SUB-5', 'failed', iso(-2), { branchName: 'publish/eeee5555-555555', extra: { execution: { attempt: 1, claimedByBoxId: 'BX-3', startedAt: iso(-2), branch: 'publish/eeee5555-555555', commitSha: '', prUrl: '', pushedAt: null, prCreatedAt: null, finishedAt: iso(-2), error: '推送失败：远端拒绝（non-fast-forward，已脱敏）', prError: '', logs: ['git push origin HEAD:refs/heads/publish/eeee5555-555555', 'remote: error: hook declined', '推送失败：远端拒绝'] }, reports: [{ at: iso(-2), status: 'failed', branch: '', commitSha: '', prUrl: '', error: '推送失败：远端拒绝（non-fast-forward，已脱敏）', prError: '', logs: [], boxId: 'BX-3' }] } }))
  initialSubmissions.push(makeSubmission('SUB-6', 'cancelled', iso(-1), { branchName: 'publish/ffff6666-666666', extra: { cancelledAt: iso(-1), cancelReason: '用户取消' } }))
}
if (fixture === 'idempotent') {
  initialSubmissions.push(makeSubmission('SUB-7', 'pending', iso(-1), { branchName: 'publish/fixed000-000000', manifestHash: 'hash-fixed' }))
}
if (fixture === 'related') {
  initialSubmissions.push(makeSubmission('SUB-8', 'pr_created', iso(-1), { branchName: 'publish/other000-000000', manifestHash: 'hash-other', extra: { execution: { attempt: 1, claimedByBoxId: 'BX-3', startedAt: iso(-1), branch: 'publish/other000-000000', commitSha: '0'.repeat(40), prUrl: 'https://github.com/octo/demo/pull/7', pushedAt: iso(-1), prCreatedAt: iso(-1), finishedAt: iso(-1), error: '', prError: '', logs: [] } } }))
}
const project = {
  id: 'P-15', name: 'R-19 GitHub 发布验收工程', workspaceDir: 'D:/DSH work/DSH 多智能体协同工作台', workspaceId: 'ws-15', repoRoot: 'D:/DSH work/DSH 多智能体协同工作台/dsh-collab-workbench',
  config: {
    vcs: { enabled: true, integrationBranch: 'steward/integration', prStrategy: 'perRequirement', prTarget: 'main', verifyCommand: '', worktreeCleanup: 'keep', worktreeBaseDir: '' },
    acceptance: { autoApprove: false }, gates: { startConfirmMode: 'batch' }, board: { hiddenColumns: [], sortBy: 'priority' },
    retry: { max: 3 }, patrol: { intervalSec: 60 }, stall: { timeoutMin: 30 }, parallel: { max: 0 }, offPeak: { custom: '' },
    steward: { provider: '', model: '', persona: '', permissionPreset: '', canWriteProjectFiles: false }, github: { ...githubConfig },
  },
  stewardSessionId: 's-steward', archivedAt: null, lastStewardError: '', milestones: [],
  requirements: [{ id: 'R-19', title: 'GitHub 提交功能：设置绑定、预览确认与状态反馈', status: 'in_progress' }],
  plans: [], questions: [], alerts: [], userMessages: [], events: [], boxes: boxes, tasks: tasks, chat: [], autonomyAudit: [],
  githubSubmissions: initialSubmissions, createdAt: iso(-20), integrationWorktreePath: '',
}
const boxDirectory = boxes.map(b => ({ projectId: project.id, projectName: project.name, boxId: b.id, boxName: b.name, sessionId: b.sessionId, unbound: false, paused: false, live: true, archived: false }))
function makeState() {
  const p = clone(project)
  return {
    now: iso(0), offPeakWindow: null,
    projects: [{ id: p.id, name: p.name, workspaceDir: p.workspaceDir, archived: false, vcsEnabled: true, stewardStatus: 'idle', counts: { total: p.tasks.length, running: 1, paused: 0, review: 1, blocked: 0, done: 2, draft: 0 }, openQuestions: 0, activeAlerts: 0 }],
    project: p, workspaceSessions: [{ sessionId: 's-steward', title: '管家 · ' + p.name }, ...boxes.map(b => ({ sessionId: b.sessionId, title: b.name }))],
    experts: { available: false, items: [] }, boxDirectory: clone(boxDirectory), pendingInputs: {}, models: [], presets: [], workspaces: [], agents: [],
  }
}
function connectionFor(status) {
  const messages = {
    not_configured: '尚未配置 GitHub 发布绑定（请设置发布仓库路径与 owner/repo 或仓库 URL）',
    invalid_binding: 'GitHub 发布绑定不完整或不合法，请检查发布仓库路径、owner/repo 与基线分支',
    gh_missing: '未检测到 GitHub CLI（gh）；请先安装 gh 并在 host 登录（gh auth login），或由 host 提供环境变量凭据',
    gh_not_authenticated: 'GitHub CLI（gh）未登录；请在 host 执行 gh auth login，或由 host 提供环境变量凭据（凭据不会写入工程或返回前端）',
    repo_unreachable: 'GitHub 目标仓库不可达或不存在，请检查 owner/repo、登录账号与网络',
    no_permission: '当前登录账号对目标仓库权限不足（需要 WRITE 或更高权限才能由 BX-3 推送新分支）',
    remote_not_configured: '发布仓库未配置远端；请配置 origin（或指定 remote）指向目标 GitHub 仓库',
    remote_unreachable: '发布仓库远端不可达；请检查远端地址、网络与登录状态',
    ready: '只读连接检测通过：gh 已登录且目标仓库可访问、权限足够、远端可达',
  }
  const s = status || 'ready'
  const c = {
    ghInstalled: s !== 'not_configured' && s !== 'invalid_binding' && s !== 'gh_missing',
    ghAuthenticated: !['not_configured', 'invalid_binding', 'gh_missing', 'gh_not_authenticated'].includes(s),
    account: ['gh_authenticated_placeholder'].length ? (['not_configured', 'invalid_binding', 'gh_missing', 'gh_not_authenticated'].includes(s) ? '' : 'octo-bot') : '',
    authSource: 'gh', tokenSource: 'gh', repoAccessible: !['not_configured', 'invalid_binding', 'gh_missing', 'gh_not_authenticated', 'repo_unreachable'].includes(s),
    viewerPermission: s === 'ready' || s === 'remote_not_configured' || s === 'remote_unreachable' ? 'WRITE' : (s === 'no_permission' ? 'READ' : ''),
    canPush: s === 'ready' || s === 'remote_not_configured' || s === 'remote_unreachable', canCreatePr: s === 'ready',
    remoteConfigured: !['not_configured', 'invalid_binding', 'gh_missing', 'gh_not_authenticated', 'repo_unreachable', 'no_permission', 'remote_not_configured'].includes(s),
    remoteReachable: ['ready'].includes(s), remoteEmpty: false, baselineBranchExists: s === 'ready', localBaselineSha: '1111111111111111111111111111111111111111', remoteBaselineSha: s === 'ready' ? '1111111111111111111111111111111111111111' : '',
    diverged: false, headShort: 'abc1234', remoteUrl: 'https://github.com/octo/demo.git',
  }
  const errors = []
  const warnings = []
  if (s === 'invalid_binding') errors.push('发布仓库路径不存在或不是 Git 仓库：D:/repo/not-found')
  if (s === 'gh_missing') errors.push('gh --version 失败：未安装 GitHub CLI')
  if (s === 'gh_not_authenticated') errors.push('gh auth status 失败：未登录 GitHub')
  if (s === 'repo_unreachable') errors.push('gh repo view 失败：仓库不可达（已脱敏）')
  if (s === 'no_permission') errors.push('当前账号对 octo/demo 的权限为 READ，需要 WRITE 或更高权限')
  if (s === 'remote_not_configured') errors.push('发布仓库未配置远端 origin')
  if (s === 'remote_unreachable') errors.push('git ls-remote 失败：远端不可达（已脱敏）')
  if (s === 'ready') warnings.push('本地基线分支与远端基线提交一致；按远端跟踪分支比较')
  return {
    ok: s === 'ready', status: s, code: s, ready: s === 'ready', message: messages[s], checks: c,
    binding: { repoPath: project.config.github.repoPath, owner: 'octo', repo: 'demo', repoUrl: '', remote: 'origin', baselineBranch: 'main', createPr: true, originUrl: 'https://github.com/octo/demo.git', executorBoxId: 'BX-3' },
    errors: errors, warnings: warnings, checkedAt: new Date().toISOString(),
    token: 'ghp_SHOULD_NOT_APPEAR_1234567890', secret: 'top-secret-should-not-render',
  }
}
function makePreview(payload) {
  const mode = window.__t16PreviewMode || 'normal'
  const blocked = mode === 'blocked'
  const files = blocked ? blockedFiles.slice() : normalFiles.slice()
  const risks = blocked ? blockedRisks.slice() : normalRisks.slice()
  const commitMessage = String(payload.commitMessage || '').trim() || defaultCommitMessage
  const branchName = String(payload.branchName || '').trim() || 'publish/abc12345-deadbe'
  let previewHash = 'hash-' + (blocked ? 'blocked' : 'normal') + '-' + commitMessage.length + '-' + branchName.length
  if (fixture === 'idempotent') previewHash = 'hash-fixed'
  if (fixture === 'related') previewHash = 'hash-new-related'
  const selectedIds = Array.isArray(payload.taskIds) ? payload.taskIds : (payload.taskIds ? [payload.taskIds] : ['T-101'])
  const selectedTasks = tasks.filter(t => selectedIds.includes(t.id)).map(t => ({ id: t.id, title: t.title, status: t.status, requirementId: t.requirementId, branch: t.branch || '' }))
  const relatedSubmissions = (project.githubSubmissions || []).filter(sub => Array.isArray(sub.taskIds) && sub.taskIds.some(id => selectedIds.includes(id))).map(sub => ({ id: sub.id, status: sub.status, statusLabel: statusLabels[sub.status] || sub.status, branchName: sub.branchName, manifestHash: sub.manifestHash, createdAt: sub.createdAt, updatedAt: sub.updatedAt, sameManifest: sub.manifestHash === previewHash }))
  const diffstat = { filesChanged: files.length, additions: files.reduce((sum, f) => sum + (f.additions || 0), 0), deletions: files.reduce((sum, f) => sum + (f.deletions || 0), 0), binaryFiles: files.filter(f => f.binary).length }
  return {
    schemaVersion: 1, previewedAt: new Date().toISOString(), previewHash: previewHash, manifestHash: previewHash, blocked: blocked, canConfirm: !blocked,
    target: { repoPath: project.config.github.repoPath, owner: project.config.github.owner || 'octo', repo: project.config.github.repo || 'demo', repoUrl: project.config.github.repoUrl || '', remote: project.config.github.remote || 'origin', baselineBranch: project.config.github.baselineBranch || 'main', createPr: project.config.github.createPr !== false, authorName: project.config.github.authorName || '', authorEmail: project.config.github.authorEmail || '', executorBoxId: project.config.github.executorBoxId || 'BX-3' },
    sourceRef: payload.sourceRef || 'HEAD', sourceCommit: basePreview.sourceCommit, sourceTree: basePreview.sourceTree, sourceBranch: basePreview.sourceBranch,
    baseRef: basePreview.baseRef, baseCommit: basePreview.baseCommit, baseKind: basePreview.baseKind, branchName: branchName, proposedBranch: branchName,
    protectedBranches: ['main', 'master'], taskIds: selectedIds, requirementIds: ['R-19'], selectedTasks: selectedTasks,
    commitMessage: commitMessage, defaultCommitMessage: defaultCommitMessage, diffstat: diffstat, files: files, risks: risks, blockingRisks: risks.filter(r => r.level === 'block'),
    warnings: ['发布仓库工作区有未提交改动：冻结预览仅包含提交快照的变更，未提交内容不会进入发布单'], workingTreeDirty: true,
    guardrails: basePreview.guardrails, relatedSubmissions: relatedSubmissions, hasActiveOrSuccessfulSubmission: relatedSubmissions.some(sub => ['pending', 'executing', 'pushed', 'pr_created', 'failed'].includes(sub.status) && !sub.sameManifest),
  }
}
window.__t16Handle = function (action, body) {
  if (action === 'updateProject') {
    if (body.config && body.config.github) project.config.github = { ...project.config.github, ...body.config.github }
    return { ok: true, value: { project: clone(project) } }
  }
  if (action === 'githubConnection') return { ok: true, value: connectionFor(window.__t16ConnectionStatus) }
  if (action === 'githubPreview') {
    const ids = Array.isArray(body.taskIds) ? body.taskIds : (body.taskIds ? [body.taskIds] : [])
    if (ids.some(id => { const t = tasks.find(x => x.id === id); return !t || t.status !== 'done' })) return { ok: false, error: '任务尚未验收，不能提交到 GitHub' }
    return { ok: true, value: makePreview(body) }
  }
  if (action === 'githubCreateSubmission') {
    if (!body.previewHash) return { ok: false, error: '缺少 previewHash；请先调用 githubPreview 预览并回传 previewHash' }
    const pv = makePreview(body)
    if (pv.blocked) return { ok: false, error: '发布预览存在阻断风险，无法创建发布单' }
    const existing = (project.githubSubmissions || []).find(sub => sub.manifestHash === body.previewHash && sub.status !== 'cancelled')
    if (existing) return { ok: true, value: { submission: clone(existing), idempotent: true, created: false, canRetry: existing.status === 'failed', note: '同一发布清单已存在有效发布单（幂等返回，未重复创建）' } }
    subCounter += 1
    const id = 'SUB-' + subCounter
    const at = new Date().toISOString()
    const sub = {
      id: id, projectId: 'P-15', kind: 'github_publish', schemaVersion: 1, status: 'pending', statusLabel: '待执行', createdAt: at, updatedAt: at, createdBy: 'user',
      executorBoxId: pv.target.executorBoxId, executorBoxName: boxes[2].name, target: pv.target, sourceRef: pv.sourceRef, sourceCommit: pv.sourceCommit, sourceTree: pv.sourceTree, sourceBranch: pv.sourceBranch,
      baseRef: pv.baseRef, baseCommit: pv.baseCommit, baseKind: pv.baseKind, branchName: pv.branchName, proposedBranch: pv.branchName, taskIds: pv.taskIds, requirementIds: pv.requirementIds, selectedTasks: pv.selectedTasks,
      commitMessage: pv.commitMessage, defaultCommitMessage: pv.defaultCommitMessage, authorName: pv.target.authorName, authorEmail: pv.target.authorEmail,
      manifest: { schemaVersion: 1, files: pv.files, diffstat: pv.diffstat, risks: pv.risks, warnings: pv.warnings, protectedBranches: pv.protectedBranches, guardrails: pv.guardrails, previewedAt: pv.previewedAt },
      manifestHash: pv.previewHash, previewHash: pv.previewHash, risks: pv.risks, blocked: false, canConfirm: true,
      inputs: { taskIds: pv.taskIds, sourceRef: body.sourceRef || '', baseRef: body.baseRef || '', commitMessage: pv.commitMessage, branchName: pv.branchName },
      execution: { attempt: 0, claimedByBoxId: '', startedAt: null, branch: '', commitSha: '', prUrl: '', pushedAt: null, prCreatedAt: null, finishedAt: null, error: '', prError: '', logs: [] },
      reports: [], retryCount: 0, cancelledAt: null, cancelReason: '',
    }
    project.githubSubmissions.push(sub)
    return { ok: true, value: { submission: clone(sub), idempotent: false, created: true, note: '已创建发布单 ' + id } }
  }
  if (action === 'githubSubmissions') {
    const submissions = [...(project.githubSubmissions || [])].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return { ok: true, value: { submissions: clone(submissions) } }
  }
  if (action === 'githubSubmission') {
    const sub = (project.githubSubmissions || []).find(item => item.id === body.submissionId)
    return sub ? { ok: true, value: { submission: clone(sub) } } : { ok: false, error: '发布单不存在：' + body.submissionId }
  }
  if (action === 'githubRetrySubmission') {
    const sub = (project.githubSubmissions || []).find(item => item.id === body.submissionId)
    if (!sub) return { ok: false, error: '发布单不存在：' + body.submissionId }
    if (sub.status !== 'failed') return { ok: false, error: '仅失败的发布单可重试（当前状态：' + sub.statusLabel + '）' }
    sub.status = 'pending'; sub.statusLabel = '待执行'; sub.retryCount = (sub.retryCount || 0) + 1; sub.updatedAt = new Date().toISOString()
    sub.execution = { attempt: 0, claimedByBoxId: '', startedAt: null, branch: '', commitSha: '', prUrl: '', pushedAt: null, prCreatedAt: null, finishedAt: null, error: '', prError: '', logs: [] }
    return { ok: true, value: { submission: clone(sub), note: '已重新置为待执行（重试 ' + sub.retryCount + ' 次）' } }
  }
  if (action === 'githubCancelSubmission') {
    const sub = (project.githubSubmissions || []).find(item => item.id === body.submissionId)
    if (!sub) return { ok: false, error: '发布单不存在：' + body.submissionId }
    if (!['pending', 'failed'].includes(sub.status)) return { ok: false, error: '当前状态不可取消（仅待执行/失败可取消）' }
    sub.status = 'cancelled'; sub.statusLabel = '已取消'; sub.cancelledAt = new Date().toISOString(); sub.cancelReason = body.reason || '用户取消'; sub.updatedAt = new Date().toISOString()
    return { ok: true, value: { submission: clone(sub), note: '已取消发布单 ' + sub.id } }
  }
  return { ok: true, value: {} }
}
function taskDetail(taskId) {
  const task = project.tasks.find(t => t.id === taskId)
  if (!task) return null
  const req = project.requirements.find(r => r.id === task.requirementId) || null
  const box = project.boxes.find(b => b.id === task.boxId) || null
  return {
    task: clone(task), events: [], artifacts: [],
    dependencies: (task.dependencies || []).map(id => clone(project.tasks.find(t => t.id === id))).filter(Boolean),
    successors: project.tasks.filter(t => (t.dependencies || []).includes(task.id)).map(t => clone(t)),
    requirement: req ? clone(req) : null, box: box ? clone(box) : null, questions: [], autonomyAudit: [],
  }
}
window.__t16Read = () => clone(project)
window.__t16MakeState = makeState
window.__t16TaskDetail = taskDetail
const root = createRoot(document.getElementById('root'))
root.render(<Workbench openSession={() => {}} uploadFile={async () => null} renderSlot={() => null} getSessionStatusStore={() => null} />)
`
fs.writeFileSync(path.join(tmp, 'entry.jsx'), entry, 'utf8')
const built = await esbuild.build({
  entryPoints: [path.join(tmp, 'entry.jsx')], absWorkingDir: tmp, bundle: true, write: false, format: 'iife', platform: 'browser', target: ['es2020'],
  jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment', define: { 'process.env.NODE_ENV': '"production"' }, nodePaths: [reactDir, reactDomDir], logLevel: 'silent',
})
const bundleCode = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const pageStyle = 'html,body{margin:0;padding:0;height:100%;background:#0B0C10;color:#F4F1EB;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;} #root{height:100%;} pre#t16-result{display:none;}'

const pageScript = `
const params = new URLSearchParams(location.search)
const scenario = params.get('scenario') || 'settings'
const fixture = params.get('fixture') || 'main'
const mode = ${JSON.stringify(mode)}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clean = el => (el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : '')
const q = (sel, scope) => (scope || document).querySelector(sel)
const qa = (sel, scope) => [...(scope || document).querySelectorAll(sel)]
const qaIn = (scope, sel) => (scope ? [...scope.querySelectorAll(sel)] : [])
async function waitFor(fn, timeout) { const limit = timeout || 9000; const start = Date.now(); while (Date.now() - start < limit) { try { if (fn()) return true } catch (e) { /* retry */ } await sleep(60) } return false }
function btnByText(scope, text) { return [...(scope || document).querySelectorAll('button')].find(b => clean(b).includes(text)) }
function rectOf(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) } }
function overflowOf(el) { if (!el) return null; return { scrollW: el.scrollWidth, clientW: el.clientWidth, overflow: el.scrollWidth > el.clientWidth + 1 } }
function bodyText() { return (document.body.innerText || document.body.textContent || '') }
function setNative(el, value) { if (!el) return false; const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value').set; setter.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true }
function calls(action) { return (window.__t16Calls || []).filter(c => c.action === action) }
function callCount(action) { return calls(action).length }
async function openSettings() { const tab = btnByText(document, '工程设置'); if (tab) tab.click(); await waitFor(() => q('#cw-settings-github') || q('.cw-settings-content')); await sleep(120) }
async function openBoard() { const tab = btnByText(document, '任务板'); if (tab) tab.click(); await waitFor(() => q('.cw-board') || q('.cw-card[data-task-id]')); await sleep(120) }
async function openTask(taskId) { await openBoard(); const card = q('.cw-card[data-task-id="' + taskId + '"]'); if (!card) return false; card.click(); return await waitFor(() => q('.cw-modal-mask .cw-modal')) }
async function closeModal() { const btn = q('.cw-modal-head button[aria-label="关闭"]') || q('.cw-modal-head button'); if (btn) btn.click(); await waitFor(() => !q('.cw-modal-mask')); await sleep(80) }
function confirmDialogButton(text) { const modals = qa('.cw-modal-mask .cw-modal'); const top = modals[modals.length - 1]; return top ? btnByText(top, text) : null }
function layoutInfo() {
  const doc = document.documentElement
  const modal = q('.cw-modal-body')
  const ghSection = q('.cw-github-task-section')
  const settingsSection = q('#cw-settings-github')
  return {
    docOverflow: doc.scrollWidth > doc.clientWidth + 1, bodyOverflow: document.body.scrollWidth > document.body.clientWidth + 1,
    modal: modal ? overflowOf(modal) : null, modalBodyScrollable: modal ? modal.scrollHeight > modal.clientHeight + 1 : null,
    ghSection: ghSection ? overflowOf(ghSection) : null, settingsSection: settingsSection ? overflowOf(settingsSection) : null,
    preview: q('.cw-github-preview') ? overflowOf(q('.cw-github-preview')) : null,
    files: q('.cw-github-files') ? overflowOf(q('.cw-github-files')) : null,
    subs: qa('.cw-github-sub').map(overflowOf), subsOverflow: qa('.cw-github-sub').filter(el => el.scrollWidth > el.clientWidth + 1).length,
    panels: qa('.cw-github-panel').filter(el => el.scrollWidth > el.clientWidth + 1).length,
    table: q('.cw-github-table') ? overflowOf(q('.cw-github-table')) : null,
  }
}
function settingsInfo() {
  const sec = q('#cw-settings-github')
  if (!sec) return { present: false }
  const fields = {}
  for (const el of qaIn(sec, '[data-github-field]')) {
    const key = el.getAttribute('data-github-field')
    fields[key] = el.type === 'checkbox' ? el.checked : el.value
  }
  const conn = q('[data-github-connection]', sec)
  return {
    present: true,
    sectionText: clean(sec).slice(0, 260),
    fields: fields,
    hasTokenInput: Boolean(q('input[type="password"]', sec)) || qaIn(sec, '[data-github-field]').some(el => /token|secret|password/i.test(el.getAttribute('data-github-field') || '')),
    noTokenNote: clean(q('[data-github-no-token]', sec)),
    connection: conn ? { status: conn.getAttribute('data-github-connection'), chip: clean(q('[data-github-connection-chip]', conn)), guidance: clean(q('[data-github-guidance]', conn)), rows: qaIn(conn, '[data-github-check]').map(row => ({ key: row.getAttribute('data-github-check'), text: clean(row) })), errors: clean(q('[data-github-errors]', conn)), warnings: clean(q('[data-github-warnings]', conn)), busy: conn.getAttribute('aria-busy'), role: conn.getAttribute('role'), live: conn.getAttribute('aria-live') } : null,
    records: qaIn(sec, '[data-github-submission]').map(el => ({ id: el.getAttribute('data-github-submission'), status: el.getAttribute('data-submission-status'), chip: clean(q('[data-submission-status-chip]', el)), text: clean(el).slice(0, 180), hasRetry: Boolean(q('[data-github-retry]', el)), hasCancel: Boolean(q('[data-github-cancel]', el)) })),
    layout: { section: overflowOf(sec), content: overflowOf(q('.cw-settings-content')) },
    leaksToken: /ghp_SHOULD_NOT_APPEAR|top-secret-should-not-render/.test(bodyText()),
  }
}
function taskGithubInfo() {
  const sec = q('[data-github-task-section]')
  if (!sec) return { present: false }
  const openBtn = q('[data-github-open]', sec)
  const disabledBtn = q('[data-github-open-disabled]', sec)
  return {
    present: true,
    openButton: openBtn ? { text: clean(openBtn), disabled: openBtn.disabled === true, tag: openBtn.tagName, type: openBtn.getAttribute('type') } : null,
    disabledButton: disabledBtn ? { text: clean(disabledBtn), disabled: disabledBtn.disabled === true, ariaDisabled: disabledBtn.getAttribute('aria-disabled') } : null,
    disabledText: clean(q('[data-github-disabled]', sec)),
    existing: clean(q('[data-github-existing]', sec)),
    panel: Boolean(q('[data-github-panel]', sec)),
    subs: qaIn(sec, '[data-github-submission]').map(el => ({ id: el.getAttribute('data-github-submission'), status: el.getAttribute('data-submission-status'), chip: clean(q('[data-submission-status-chip]', el)), text: clean(el).slice(0, 200), hasRetry: Boolean(q('[data-github-retry]', el)), hasCancel: Boolean(q('[data-github-cancel]', el)), prUrl: q('[data-github-pr-link]', el) ? q('[data-github-pr-link]', el).getAttribute('href') : '', rel: q('[data-github-pr-link]', el) ? q('[data-github-pr-link]', el).getAttribute('rel') : '' })),
    text: clean(sec).slice(0, 240),
  }
}
function panelInfo() {
  const panel = q('[data-github-panel]')
  if (!panel) return { present: false }
  const conn = q('[data-github-connection]', panel)
  const pv = q('[data-github-preview-view]', panel)
  const confirm = q('[data-github-confirm]', panel)
  return {
    present: true,
    connection: conn ? { status: conn.getAttribute('data-github-connection'), chip: clean(q('[data-github-connection-chip]', conn)), guidance: clean(q('[data-github-guidance]', conn)), rows: qaIn(conn, '[data-github-check]').map(row => ({ key: row.getAttribute('data-github-check'), text: clean(row) })), errors: clean(q('[data-github-errors]', conn)), warnings: clean(q('[data-github-warnings]', conn)), busy: conn.getAttribute('aria-busy'), live: conn.getAttribute('aria-live') } : null,
    previewButton: q('[data-github-preview]', panel) ? { text: clean(q('[data-github-preview]', panel)), disabled: q('[data-github-preview]', panel).disabled === true } : null,
    cancelButton: q('[data-github-cancel-preview]', panel) ? { text: clean(q('[data-github-cancel-preview]', panel)) } : null,
    preview: pv ? {
      hash: pv.getAttribute('data-preview-hash'), blocked: pv.getAttribute('data-blocked') === 'true',
      blockedText: clean(q('[data-github-blocked]', pv)),
      sameManifest: clean(q('[data-github-same-manifest]', pv)),
      related: clean(q('[data-github-related]', pv)),
      text: clean(pv).slice(0, 480),
      proposedBranch: clean(q('[data-github-proposed-branch]', pv)),
      sourceCommit: clean(q('[data-github-source-commit]', pv)),
      baseCommit: clean(q('[data-github-base-commit]', pv)),
      guardrails: clean(q('[data-github-guardrails]', pv)),
      diffstat: clean(q('[data-github-diffstat]', pv)),
      files: qaIn(pv, '[data-github-file]').map(row => ({ path: row.getAttribute('data-github-file'), text: clean(row) })),
      risks: qaIn(pv, '[data-github-risk]').map(row => ({ level: row.getAttribute('data-github-risk'), code: row.getAttribute('data-risk-code'), text: clean(row) })),
      warnings: clean(q('[data-github-preview-warnings]', pv)),
      filesOverflow: q('.cw-github-files', pv) ? overflowOf(q('.cw-github-files', pv)).overflow : null,
      filesScrollWidth: q('.cw-github-files', pv) ? q('.cw-github-files', pv).scrollWidth : null,
      filesClientWidth: q('.cw-github-files', pv) ? q('.cw-github-files', pv).clientWidth : null,
      filesHasFocus: q('.cw-github-files', pv) ? (q('.cw-github-files', pv).tabIndex >= 0) : null,
      filesRole: q('.cw-github-files', pv) ? q('.cw-github-files', pv).getAttribute('role') : null,
      filesAriaLabel: q('.cw-github-files', pv) ? q('.cw-github-files', pv).getAttribute('aria-label') : null,
    } : null,
    commitInput: q('[data-github-commit-input]', panel) ? { value: q('[data-github-commit-input]', panel).value, tag: q('[data-github-commit-input]', panel).tagName, aria: q('[data-github-commit-input]', panel).getAttribute('aria-label') } : null,
    branchInput: q('[data-github-branch-input]', panel) ? { value: q('[data-github-branch-input]', panel).value, aria: q('[data-github-branch-input]', panel).getAttribute('aria-label') } : null,
    confirm: confirm ? { text: clean(confirm), disabled: confirm.disabled === true, type: confirm.getAttribute('type'), tabIndex: confirm.tabIndex, title: confirm.getAttribute('title') || '', reason: clean(q('[data-github-confirm-reason]', panel)) } : null,
    createdNote: clean(q('[data-github-created-note]', panel)),
    created: Boolean(q('[data-github-created]', panel)),
    resultSub: q('[data-github-created] [data-github-submission]', panel) ? { id: q('[data-github-created] [data-github-submission]', panel).getAttribute('data-github-submission'), status: q('[data-github-created] [data-github-submission]', panel).getAttribute('data-submission-status'), chip: clean(q('[data-submission-status-chip]', q('[data-github-created] [data-github-submission]', panel))), text: clean(q('[data-github-created] [data-github-submission]', panel)).slice(0, 220) } : null,
    busy: panel.getAttribute('aria-busy'),
    error: clean(q('[data-github-error-banner]', panel)),
  }
}
function taskSubsInfo() {
  return qa('[data-github-submission]').map(el => {
    const ex = q('[data-github-error]', el); const pr = q('[data-github-pr-link]', el)
    return {
      id: el.getAttribute('data-github-submission'), status: el.getAttribute('data-submission-status'), chip: clean(q('[data-submission-status-chip]', el)),
      text: clean(el).slice(0, 300), error: clean(ex), prError: clean(q('[data-github-pr-error]', el)),
      prUrl: pr ? pr.getAttribute('href') : '', prRel: pr ? pr.getAttribute('rel') : '', prTarget: pr ? pr.getAttribute('target') : '',
      copyButtons: qaIn(el, '[data-github-copy]').map(b => b.getAttribute('data-github-copy')),
      hasRetry: Boolean(q('[data-github-retry]', el)), hasCancel: Boolean(q('[data-github-cancel]', el)),
      steps: qaIn(el, '[data-github-steps] li').map(li => ({ text: clean(li), current: li.getAttribute('aria-current') || '', done: li.classList.contains('done') })),
      errorRole: ex ? ex.getAttribute('role') : '',
      hasDetails: Boolean(q('.cw-github-sub-details', el)),
      progressCurrent: (qaIn(el, '[data-github-steps] li').find(li => li.getAttribute('aria-current') === 'step') || {}).textContent || '',
    }
  })
}
async function run() {
  const result = { scenario: scenario, mode: mode, fixture: fixture, width: innerWidth, height: innerHeight }
  await waitFor(() => Boolean(q('.cw-root') && (q('.cw-tabs') || q('.cw-top'))), 12000)
  await sleep(250)
  if (mode === 'before') {
    await openSettings()
    result.settings = { present: Boolean(q('#cw-settings-github')), githubTab: Boolean(btnByText(q('.cw-settings-nav'), 'GitHub 发布')), sectionCount: qa('[data-settings-section]').length, settingsText: clean(q('.cw-settings-content')).slice(0, 200) }
    if (params.get('taskshot') === '1') {
      await openTask('T-101')
      await sleep(300)
      result.task = { modal: Boolean(q('.cw-modal-mask .cw-modal')), present: Boolean(q('[data-github-task-section]')), openButtons: qa('[data-github-open], [data-github-open-disabled]').length, text: clean(q('.cw-modal-body')).slice(0, 260) }
    } else {
      result.task = { opened: false }
    }
    result.layout = layoutInfo()
    const pre = document.getElementById('t16-result'); pre.textContent = JSON.stringify(result); document.title = 'T16_DONE'; return
  }
  if (scenario === 'settings' || scenario === 'settings-missing') {
    await openSettings()
    const initial = settingsInfo()
    await waitFor(() => Boolean(q('#cw-settings-github')))
    // edit fields + save
    setNative(q('[data-github-field="repoPath"]'), 'D:/repo/dsh-collab-workbench')
    setNative(q('[data-github-field="owner"]'), ' octo ')
    setNative(q('[data-github-field="repo"]'), 'demo')
    setNative(q('[data-github-field="baselineBranch"]'), 'release')
    setNative(q('[data-github-field="authorEmail"]'), 'dev@example.com')
    const createPr = q('[data-github-field="createPr"]')
    if (createPr && createPr.checked) createPr.click()
    await sleep(80)
    const saveBtn = q('[data-github-save]')
    if (saveBtn) saveBtn.focus()
    const saveFocus = { active: document.activeElement === saveBtn, tag: saveBtn ? saveBtn.tagName : '', type: saveBtn ? saveBtn.getAttribute('type') : '' }
    if (saveBtn) saveBtn.click()
    await waitFor(() => callCount('updateProject') >= 1 && calls('updateProject').some(c => c.payload && c.payload.config && c.payload.config.github))
    await sleep(200)
    const update = calls('updateProject').filter(c => c.payload && c.payload.config && c.payload.config.github).pop()
    const afterSave = settingsInfo()
    const savedFields = (window.__t16Read().config.github || {})
    // connection detection: ready + every failure status
    const statuses = ['ready', 'not_configured', 'invalid_binding', 'gh_missing', 'gh_not_authenticated', 'repo_unreachable', 'no_permission', 'remote_not_configured', 'remote_unreachable']
    const conn = {}
    for (const status of statuses) {
      window.__t16ConnectionStatus = status
      const checkBtn = q('[data-github-check]')
      if (checkBtn) checkBtn.click()
      await waitFor(() => { const el = q('[data-github-connection="' + status + '"]'); return Boolean(el) })
      await sleep(80)
      const info = settingsInfo()
      conn[status] = info.connection
    }
    result.settings = { initial: initial.fields, initialRecords: initial.records.length, saveFocus: saveFocus, updatePayload: update ? update.payload.config.github : null, savedFields: savedFields, afterSaveFields: afterSave.fields, afterSaveRecords: afterSave.records, connection: conn, noTokenNote: initial.noTokenNote, hasTokenInput: initial.hasTokenInput, connectionCalls: callCount('githubConnection'), leaksToken: settingsInfo().leaksToken }
    result.layout = layoutInfo()
    if (scenario === 'settings-missing') {
      window.__t16ConnectionStatus = 'gh_missing'
      const checkBtn = q('[data-github-check]'); if (checkBtn) checkBtn.click()
      await waitFor(() => Boolean(q('#cw-settings-github [data-github-connection="gh_missing"]'))); await sleep(100)
      result.missing = settingsInfo().connection
      result.layout = layoutInfo()
    }
  } else if (scenario === 'records') {
    await openSettings()
    await waitFor(() => Boolean(q('#cw-settings-github')))
    const initial = settingsInfo()
    // copy branch from a submission via mocked clipboard
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__t16Copied = text } }, configurable: true }) } catch (e) { window.__t16ClipboardError = String(e) }
    const copyBtn = q('[data-github-submission="SUB-4"] [data-github-copy]')
    const copyTarget = q('[data-github-submission="SUB-4"] [data-github-branch]') ? clean(q('[data-github-submission="SUB-4"] [data-github-branch]')) : ''
    if (copyBtn) copyBtn.click()
    await sleep(150)
    // retry failed SUB-5 from settings records
    const retryBtn = q('[data-github-submission="SUB-5"] [data-github-retry]')
    if (retryBtn) retryBtn.click()
    await waitFor(() => Boolean(confirmDialogButton('重试')))
    const confirmRetry = confirmDialogButton('重试'); if (confirmRetry) confirmRetry.click()
    await waitFor(() => (window.__t16Read().githubSubmissions || []).find(s => s.id === 'SUB-5').status === 'pending')
    await waitFor(() => { const el = q('[data-github-submission="SUB-5"]'); return el && el.getAttribute('data-submission-status') === 'pending' })
    await sleep(200)
    const afterRetry = settingsInfo()
    // cancel pending SUB-1 from settings records
    const cancelBtn = q('[data-github-submission="SUB-1"] [data-github-cancel]')
    if (cancelBtn) cancelBtn.click()
    await waitFor(() => Boolean(confirmDialogButton('取消发布单')))
    const confirmCancel = confirmDialogButton('取消发布单'); if (confirmCancel) confirmCancel.click()
    await waitFor(() => (window.__t16Read().githubSubmissions || []).find(s => s.id === 'SUB-1').status === 'cancelled')
    await waitFor(() => { const el = q('[data-github-submission="SUB-1"]'); return el && el.getAttribute('data-submission-status') === 'cancelled' })
    await sleep(200)
    const afterCancel = settingsInfo()
    // refresh list
    const refresh = q('[data-github-refresh-settings]'); if (refresh) refresh.click()
    await waitFor(() => callCount('githubSubmissions') >= 1 && !q('[data-github-refresh-settings]').disabled)
    await sleep(150)
    result.records = {
      initial: initial.records, afterRetry: afterRetry.records, afterCancel: afterCancel.records,
      copy: { attempted: Boolean(copyBtn), clicked: window.__t16Copied, expected: copyTarget },
      calls: { retry: callCount('githubRetrySubmission'), cancel: callCount('githubCancelSubmission'), list: callCount('githubSubmissions') },
      persisted: (window.__t16Read().githubSubmissions || []).map(s => ({ id: s.id, status: s.status, retryCount: s.retryCount, cancelReason: s.cancelReason })),
    }
    result.layout = layoutInfo()
  } else if (scenario === 'entry' || scenario === 'entry-disabled') {
    await openTask('T-101')
    await waitFor(() => Boolean(q('[data-github-task-section]')))
    await sleep(120)
    const done = taskGithubInfo()
    const doneFocus = {}
    const openBtn = q('[data-github-open]')
    if (openBtn) { openBtn.focus(); doneFocus.active = document.activeElement === openBtn; doneFocus.tag = openBtn.tagName; doneFocus.type = openBtn.getAttribute('type') }
    if (scenario === 'entry' && openBtn) {
      openBtn.click()
      await waitFor(() => Boolean(q('[data-github-panel]')))
      await waitFor(() => Boolean(q('[data-github-panel] [data-github-connection="ready"]')))
      await sleep(150)
    }
    const panel = scenario === 'entry' ? panelInfo() : null
    result.done = { task: done, focus: doneFocus, panel: panel }
    result.doneLayout = layoutInfo()
    if (scenario === 'entry-disabled') {
      await closeModal()
      const disabledTasks = {}
      for (const id of ['T-103', 'T-104']) {
        const ok = await openTask(id)
        if (!ok) { disabledTasks[id] = { error: 'card not found' }; continue }
        await waitFor(() => Boolean(q('[data-github-task-section]')))
        await sleep(80)
        disabledTasks[id] = taskGithubInfo()
        await closeModal()
      }
      const okLast = await openTask('T-105')
      if (okLast) { await waitFor(() => Boolean(q('[data-github-task-section]'))); await sleep(80); disabledTasks['T-105'] = taskGithubInfo() }
      result.disabled = disabledTasks
    } else {
      // close and verify running task also disabled
      await closeModal()
      const ok = await openTask('T-103')
      if (ok) { await waitFor(() => Boolean(q('[data-github-task-section]'))); await sleep(80); result.disabled = { 'T-103': taskGithubInfo() }; await closeModal() }
      if (params.get('view') === 'preview') {
        const okDone = await openTask('T-101')
        if (okDone) {
          await waitFor(() => Boolean(q('[data-github-task-section]')))
          const b = q('[data-github-open]'); if (b) b.click()
          await waitFor(() => Boolean(q('[data-github-panel]')))
          await waitFor(() => Boolean(q('[data-github-panel] [data-github-connection="ready"]')))
          await sleep(150)
        }
      }
    }
    result.layout = layoutInfo()
  } else if (scenario === 'preview' || scenario === 'blocked' || scenario === 'notready' || scenario === 'related' || scenario === 'idempotent') {
    await openTask('T-101')
    await waitFor(() => Boolean(q('[data-github-task-section]')))
    await sleep(100)
    const openBtn = q('[data-github-open]'); if (openBtn) openBtn.click()
    await waitFor(() => Boolean(q('[data-github-panel]')))
    await waitFor(() => Boolean(q('[data-github-panel] [data-github-connection]')))
    await sleep(150)
    const initial = panelInfo()
    const previewBtn = q('[data-github-panel] [data-github-preview]')
    if (previewBtn) previewBtn.click()
    await waitFor(() => Boolean(q('[data-github-panel] [data-github-preview-view]')))
    await sleep(150)
    const afterPreview = panelInfo()
    const callsAfterPreview = callCount('githubPreview')
    let focus = null
    if (scenario === 'preview' || scenario === 'blocked') {
      const confirmBtn = q('[data-github-panel] [data-github-confirm]')
      if (confirmBtn) { confirmBtn.focus(); focus = { active: document.activeElement === confirmBtn, tag: confirmBtn.tagName, type: confirmBtn.getAttribute('type'), tabIndex: confirmBtn.tabIndex, disabled: confirmBtn.disabled, title: confirmBtn.getAttribute('title') || '' } }
    }
    result.initial = { connection: initial.connection, previewButton: initial.previewButton, confirmBeforePreview: initial.confirm }
    result.preview = afterPreview
    result.focus = focus
    result.callsAfterPreview = callsAfterPreview
    if (scenario === 'preview') {
      // edit commit -> confirm disabled (dirty)
      const commitEl = q('[data-github-commit-input]')
      const original = commitEl ? commitEl.value : ''
      setNative(commitEl, original + ' [edited]')
      await sleep(120)
      const dirty = panelInfo()
      const reBtn = q('[data-github-panel] [data-github-preview]'); const hashBefore = dirty.preview ? dirty.preview.hash : ''
      if (reBtn) reBtn.click()
      await waitFor(() => { const pv = q('[data-github-preview-view]'); return pv && pv.getAttribute('data-preview-hash') && pv.getAttribute('data-preview-hash') !== hashBefore })
      await sleep(120)
      const afterRePreview = panelInfo()
      const lastPreviewCall = calls('githubPreview')[calls('githubPreview').length - 1]
      // cancel preview: no RPC, no create
      const cancelBtn = q('[data-github-cancel-preview]')
      const callsBeforeCancel = (window.__t16Calls || []).length
      if (cancelBtn) cancelBtn.click()
      await waitFor(() => !q('[data-github-panel]'))
      await sleep(100)
      const afterCancel = { panel: Boolean(q('[data-github-panel]')), callsBefore: callsBeforeCancel, callsAfter: (window.__t16Calls || []).length, createCalls: callCount('githubCreateSubmission'), entry: taskGithubInfo() }
      // reopen: fresh default preview -> confirm -> created
      const reopen = q('[data-github-open]'); if (reopen) reopen.click()
      await waitFor(() => Boolean(q('[data-github-panel]')))
      await waitFor(() => Boolean(q('[data-github-panel] [data-github-connection="ready"]')))
      await sleep(100)
      const freshBefore = panelInfo()
      const pBtn2 = q('[data-github-panel] [data-github-preview]'); if (pBtn2) pBtn2.click()
      await waitFor(() => Boolean(q('[data-github-panel] [data-github-preview-view]')))
      await sleep(120)
      const freshPreview = panelInfo()
      const confirmBtn2 = q('[data-github-panel] [data-github-confirm]')
      if (confirmBtn2) confirmBtn2.click()
      await waitFor(() => Boolean(q('[data-github-panel] [data-github-created]')))
      await sleep(250)
      const created = panelInfo()
      const createCall = calls('githubCreateSubmission')[0] || null
      const afterCreateState = (window.__t16Read().githubSubmissions || []).map(s => ({ id: s.id, status: s.status, manifestHash: s.manifestHash, branchName: s.branchName, commitMessage: s.commitMessage }))
      // done -> entry shows existing + task subs
      const doneBtn = q('[data-github-done]'); if (doneBtn) doneBtn.click()
      await waitFor(() => !q('[data-github-panel]'))
      await waitFor(() => Boolean(q('[data-github-existing]')))
      await sleep(200)
      const afterDone = taskGithubInfo()
      // reopen panel and preview same manifest -> idempotent guard (confirm disabled)
      const openAgain = q('[data-github-open]'); if (openAgain) openAgain.click()
      await waitFor(() => Boolean(q('[data-github-panel]')))
      await waitFor(() => Boolean(q('[data-github-panel] [data-github-connection="ready"]')))
      await sleep(100)
      const pBtn3 = q('[data-github-panel] [data-github-preview]'); if (pBtn3) pBtn3.click()
      await waitFor(() => Boolean(q('[data-github-panel] [data-github-preview-view]')))
      await sleep(150)
      const sameManifestPanel = panelInfo()
      result.flow = {
        dirty: { confirm: dirty.confirm, commitValue: dirty.commitInput ? dirty.commitInput.value : '' },
        afterRePreview: { confirm: afterRePreview.confirm, commitValue: afterRePreview.commitInput ? afterRePreview.commitInput.value : '', branchValue: afterRePreview.branchInput ? afterRePreview.branchInput.value : '', previewHash: afterRePreview.preview ? afterRePreview.preview.hash : '', lastPreviewPayload: lastPreviewCall ? lastPreviewCall.payload : null },
        afterCancel: afterCancel,
        freshBefore: { confirm: freshBefore.confirm, existing: freshBefore.preview ? freshBefore.preview.sameManifest : '' },
        freshPreview: { confirm: freshPreview.confirm, previewHash: freshPreview.preview ? freshPreview.preview.hash : '' },
        created: { panel: created, createCallPayload: createCall ? createCall.payload : null, createCalls: callCount('githubCreateSubmission'), state: afterCreateState },
        afterDone: afterDone,
        sameManifest: { confirm: sameManifestPanel.confirm, preview: sameManifestPanel.preview, createCalls: callCount('githubCreateSubmission') },
      }
      result.layout = layoutInfo()
    } else if (scenario === 'blocked') {
      const confirmBtn = q('[data-github-panel] [data-github-confirm]')
      const beforeClicks = callCount('githubCreateSubmission')
      if (confirmBtn && !confirmBtn.disabled) confirmBtn.click()
      await sleep(150)
      result.blocked = { confirm: panelInfo().confirm, createCalls: callCount('githubCreateSubmission'), beforeClicks: beforeClicks, risks: panelInfo().preview ? panelInfo().preview.risks : [] }
      result.layout = layoutInfo()
    } else if (scenario === 'notready') {
      const conn = q('[data-github-panel] [data-github-connection]')
      const confirmBtn = q('[data-github-panel] [data-github-confirm]')
      if (confirmBtn && !confirmBtn.disabled) confirmBtn.click()
      await sleep(150)
      result.notReady = { connection: panelInfo().connection, confirm: panelInfo().confirm, createCalls: callCount('githubCreateSubmission'), guidance: clean(q('[data-github-guidance]')) , existing: panelInfo().preview ? '' : '' }
      result.layout = layoutInfo()
    } else if (scenario === 'related') {
      result.relatedInfo = { preview: panelInfo().preview, confirm: panelInfo().confirm, existing: clean(q('[data-github-task-section] [data-github-existing]')) }
      result.layout = layoutInfo()
    } else if (scenario === 'idempotent') {
      result.idempotentInfo = { preview: panelInfo().preview, confirm: panelInfo().confirm, createCalls: callCount('githubCreateSubmission') }
      result.layout = layoutInfo()
    }
  } else if (scenario === 'statuses') {
    await openTask('T-101')
    await waitFor(() => Boolean(q('[data-github-task-section]')))
    await sleep(150)
    const initial = { task: taskGithubInfo(), subs: taskSubsInfo(), layout: layoutInfo() }
    // retry failed SUB-5 -> confirm dialog -> click 重试
    const retryBtn = q('[data-github-submission="SUB-5"] [data-github-retry]')
    const retryFocus = {}
    if (retryBtn) { retryBtn.focus(); retryFocus.active = document.activeElement === retryBtn; retryFocus.tag = retryBtn.tagName; retryFocus.type = retryBtn.getAttribute('type') }
    if (retryBtn) retryBtn.click()
    await waitFor(() => Boolean(confirmDialogButton('重试')))
    const dialogRetry = confirmDialogButton('重试'); if (dialogRetry) dialogRetry.click()
    await waitFor(() => { const el = q('[data-github-submission="SUB-5"]'); return el && el.getAttribute('data-submission-status') === 'pending' })
    await sleep(200)
    const afterRetry = { subs: taskSubsInfo(), calls: { retry: callCount('githubRetrySubmission'), list: callCount('githubSubmissions') } }
    // cancel pending SUB-1 -> confirm dialog -> click 取消发布单
    const cancelBtn = q('[data-github-submission="SUB-1"] [data-github-cancel]')
    if (cancelBtn) cancelBtn.click()
    await waitFor(() => Boolean(confirmDialogButton('取消发布单')))
    const dialogCancel = confirmDialogButton('取消发布单'); if (dialogCancel) dialogCancel.click()
    await waitFor(() => { const el = q('[data-github-submission="SUB-1"]'); return el && el.getAttribute('data-submission-status') === 'cancelled' })
    await sleep(200)
    const afterCancel = { subs: taskSubsInfo(), calls: { cancel: callCount('githubCancelSubmission') } }
    // copy commit sha from SUB-4 (via mocked clipboard)
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__t16Copied = text } }, configurable: true }) } catch (e) { window.__t16ClipboardError = String(e) }
    const copyBtn = q('[data-github-submission="SUB-4"] [data-github-copy="commit SHA"]')
    const commitText = q('[data-github-submission="SUB-4"] [data-github-commit]') ? clean(q('[data-github-submission="SUB-4"] [data-github-commit]')) : ''
    if (copyBtn) copyBtn.click()
    await sleep(150)
    // close + reopen: state persists from state snapshot
    await closeModal()
    await openTask('T-101')
    await waitFor(() => Boolean(q('[data-github-task-section]')))
    await sleep(150)
    const reopened = { subs: taskSubsInfo() }
    await closeModal()
    // settings records reflect retried/cancelled statuses
    await openSettings()
    await waitFor(() => Boolean(q('#cw-settings-github')))
    await sleep(150)
    const refreshBtn = q('[data-github-refresh-settings]')
    if (refreshBtn) refreshBtn.click()
    await waitFor(() => callCount('githubSubmissions') >= 1 && q('[data-github-refresh-settings]') && !q('[data-github-refresh-settings]').disabled)
    await sleep(150)
    const settings = settingsInfo()
    if (params.get('view') === 'task') {
      const okTask = await openTask('T-101')
      if (okTask) { await waitFor(() => Boolean(q('[data-github-task-section]'))); await sleep(180) }
    }
    result.statuses = {
      initial: initial, retryFocus: retryFocus, afterRetry: afterRetry, afterCancel: afterCancel,
      copy: { attempted: Boolean(copyBtn), clicked: window.__t16Copied, expected: commitText },
      reopened: reopened, settingsRecords: settings.records,
      calls: { retry: callCount('githubRetrySubmission'), cancel: callCount('githubCancelSubmission'), list: callCount('githubSubmissions') },
      state: (window.__t16Read().githubSubmissions || []).map(s => ({ id: s.id, status: s.status, statusLabel: s.statusLabel, retryCount: s.retryCount, cancelReason: s.cancelReason })),
    }
    result.layout = layoutInfo()
  } else {
    throw new Error('unknown scenario: ' + scenario)
  }
  const view = params.get('view') || ''
  if (view) {
    const target = view === 'settings' ? q('#cw-settings-github') : (view === 'preview' ? (q('[data-github-preview-view]') || q('[data-github-task-section]')) : q('[data-github-task-section]'))
    if (target) target.scrollIntoView({ block: 'start' })
    await sleep(280)
  }
  result.calls = window.__t16Calls || []
  const pre = document.getElementById('t16-result'); pre.textContent = JSON.stringify(result); document.title = 'T16_DONE'
}
run().catch(error => { const pre = document.getElementById('t16-result'); if (pre) pre.textContent = JSON.stringify({ scenario: scenario, mode: mode, error: String(error && error.stack || error) }); document.title = 'T16_ERROR' })
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T-16/R-19 GitHub 提交界面 · 组件预览</title><style>${pageStyle}</style></head>
<body><div id="root"></div><pre id="t16-result" style="display:none"></pre>
<script>window.addEventListener('error', function (event) { var pre = document.getElementById('t16-result'); if (pre && !pre.textContent) pre.textContent = JSON.stringify({ scenario: 'runtime', error: String(event.message || event.error || 'error') }); });</script>
<script>window.fetch = async function (url, options) {
  const u = String(url || ''); const opts = options || {}; let body = {}
  try { if (opts.body && typeof opts.body === 'string') body = JSON.parse(opts.body) } catch (e) { body = {} }
  const ok = (value, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => value })
  if (u.includes('/api/collab-workbench/rpc')) {
    const action = body.action
    window.__t16Calls.push({ action: action, payload: body })
    if (action === 'state') return ok({ ok: true, value: window.__t16MakeState() })
    if (action === 'pendingAlerts') { const st = window.__t16MakeState(); return ok({ ok: true, value: { alerts: [], boxDirectory: st.boxDirectory, pendingInputs: {} } }) }
    if (action === 'taskDetail') return ok({ ok: true, value: window.__t16TaskDetail(body.taskId) })
    let handled = null
    try { handled = window.__t16Handle(action, body) } catch (e) { handled = { ok: false, error: String(e && e.message || e) } }
    return ok(handled || { ok: true, value: {} })
  }
  if (u.includes('/dsh-windows-mcp/state')) return ok({ available: false, enabled: false })
  return ok({ ok: false, error: 'mock-only preview' }, 404)
}</script>
<script>${bundleCode}</script>
<script>${pageScript.replace(/<\/script/gi, '<\\/script')}</script>
</body></html>`
fs.writeFileSync(htmlPath, html, 'utf8')

function runEdge(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t16-edge-'))
  try { return spawnSync(edgePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', '--user-data-dir=' + profile, ...args], { encoding: 'utf8', timeout: 180000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }) }
  finally { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function urlWith(query) { return pathToFileURL(htmlPath).href + (query ? '?' + query : '') }
const results = {}
function runCase(name, { size, query, shot = true, budget = 45000 }) {
  if (process.env.T16_ONLY && !name.includes(process.env.T16_ONLY)) return
  const domRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--dump-dom', urlWith(query)])
  const dom = domRes.stdout || ''
  const match = dom.match(/<pre id="t16-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!match) { results[name] = { error: 'no t16-result in DOM' + (domRes.stderr ? ' / ' + domRes.stderr.slice(-300) : '') }; return }
  try { results[name] = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) } catch (error) { results[name] = { error: 'bad JSON: ' + String(error) + ' / ' + match[1].slice(0, 200) }; return }
  if (shot) {
    const shotPath = path.join(evidenceDir, name + '.png')
    const shotRes = runEdge(['--window-size=' + size, '--virtual-time-budget=' + budget, '--screenshot=' + shotPath, urlWith(query)])
    if (shotRes.error || !fs.existsSync(shotPath)) results[name].screenshotError = shotRes.error?.message || shotRes.stderr?.slice(-200) || 'missing'
  }
}

if (mode === 'before') {
  runCase('baseline-settings-1440', { size: '1440,900', query: 'scenario=before&fixture=main', shot: true })
  runCase('baseline-task-1440', { size: '1440,900', query: 'scenario=before&fixture=main&taskshot=1', shot: true })
} else {
  runCase('settings-1440', { size: '1440,900', query: 'scenario=settings&fixture=main&view=settings', shot: true, budget: 60000 })
  runCase('settings-1024', { size: '1024,900', query: 'scenario=settings&fixture=main', shot: false, budget: 60000 })
  runCase('settings-1920', { size: '1920,1080', query: 'scenario=settings&fixture=main', shot: false, budget: 60000 })
  runCase('settings-missing-1440', { size: '1440,900', query: 'scenario=settings-missing&fixture=main&view=settings', shot: true, budget: 60000 })
  runCase('records-1440', { size: '1440,900', query: 'scenario=records&fixture=statuses&view=settings', shot: true, budget: 60000 })
  runCase('entry-1440', { size: '1440,900', query: 'scenario=entry&fixture=main&view=preview', shot: true, budget: 45000 })
  runCase('entry-disabled-1440', { size: '1440,900', query: 'scenario=entry-disabled&fixture=main&view=entry', shot: true, budget: 45000 })
  runCase('entry-1024', { size: '1024,900', query: 'scenario=entry&fixture=main', shot: false, budget: 45000 })
  runCase('entry-1920', { size: '1920,1080', query: 'scenario=entry&fixture=main', shot: false, budget: 45000 })
  runCase('preview-1440', { size: '1440,900', query: 'scenario=preview&fixture=main&view=preview', shot: true, budget: 90000 })
  runCase('preview-1024', { size: '1024,900', query: 'scenario=preview&fixture=main', shot: false, budget: 90000 })
  runCase('preview-1920', { size: '1920,1080', query: 'scenario=preview&fixture=main', shot: false, budget: 90000 })
  runCase('preview-fresh-1440', { size: '1440,900', query: 'scenario=related&fixture=main&view=preview', shot: true, budget: 60000 })
  runCase('preview-blocked-1440', { size: '1440,900', query: 'scenario=blocked&fixture=main&pv=blocked&view=preview', shot: true, budget: 60000 })
  runCase('preview-notready-1440', { size: '1440,900', query: 'scenario=notready&fixture=main&conn=gh_missing&view=preview', shot: true, budget: 60000 })
  runCase('preview-related-1440', { size: '1440,900', query: 'scenario=related&fixture=related&view=preview', shot: true, budget: 60000 })
  runCase('preview-idempotent-1440', { size: '1440,900', query: 'scenario=idempotent&fixture=idempotent&view=preview', shot: true, budget: 60000 })
  runCase('statuses-1440', { size: '1440,900', query: 'scenario=statuses&fixture=statuses&view=task', shot: true, budget: 90000 })
  runCase('statuses-1024', { size: '1024,900', query: 'scenario=statuses&fixture=statuses', shot: false, budget: 90000 })
  runCase('statuses-1920', { size: '1920,1080', query: 'scenario=statuses&fixture=statuses', shot: false, budget: 90000 })
}
fs.writeFileSync(resultPath, JSON.stringify(results, null, 2))

if (mode === 'before') {
  let fail = 0
  for (const name of Object.keys(results)) {
    const r = results[name]
    if (!r || r.error) { console.log('MEASURE FAIL ' + name + ' — ' + ((r && r.error) || 'no result')); fail += 1; continue }
    console.log('BASELINE ' + name + '  settingsGithub=' + (r.settings ? r.settings.present : '?') + '  taskGithub=' + (r.task ? r.task.present : '?') + '  modal=' + (r.task ? r.task.modal : '?'))
  }
  console.log('\\n基线测量完成（' + (Object.keys(results).length) + '），仅记录改造前（005d0ae）无 GitHub 提交界面。')
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
  process.exit(0)
}

const checks = []
const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail })
const R = name => results[name] || {}
const mainS = R('settings-1440')
const settings = mainS.settings || {}
const conn = settings.connection || {}
const statusList = ['ready', 'not_configured', 'invalid_binding', 'gh_missing', 'gh_not_authenticated', 'repo_unreachable', 'no_permission', 'remote_not_configured', 'remote_unreachable']
const layoutOk = l => l && l.docOverflow === false && l.bodyOverflow === false && (!l.ghSection || l.ghSection.overflow === false) && (!l.settingsSection || l.settingsSection.overflow === false) && (!l.modal || l.modal.overflow === false) && (!l.preview || l.preview.overflow === false) && (!l.files || l.files.overflow === false) && (!l.table || l.table.overflow === false) && l.subsOverflow === 0 && l.panels === 0

add('settings binding save: fills/saves non-secret GitHub config via updateProject; payload has all contract fields, trimmed, createPr=false; no token/password keys', (() => {
  const p = settings.updatePayload || {}
  return settings.initialRecords === 0 && p.repoPath === 'D:/repo/dsh-collab-workbench' && p.owner === 'octo' && p.repo === 'demo' && p.baselineBranch === 'release' && p.createPr === false && p.authorEmail === 'dev@example.com' && p.executorBoxId === 'BX-3' && p.remote === 'origin' && p.branchPrefix === 'publish' && !('token' in p) && !('password' in p) && !JSON.stringify(p).match(/ghp_|password|secret/i) && settings.savedFields.owner === 'octo' && settings.savedFields.createPr === false && settings.saveFocus.active === true && settings.saveFocus.tag === 'BUTTON' && settings.saveFocus.type === 'button'
})(), JSON.stringify({ updatePayload: settings.updatePayload, savedFields: settings.savedFields, saveFocus: settings.saveFocus }))

add('connection detection: all 9 contract statuses render readable label + guidance + checks; ready tone ok, failure guidance points to gh login / host setup, never asks for a token on the page', (() => {
  const all = settings.connection || {}
  const ok = statusList.every(s => all[s] && all[s].chip && all[s].guidance && all[s].guidance.length > 8 && all[s].rows.length === 7)
  return ok && all.ready.chip === '连接就绪' && all.gh_missing.chip === '未安装 gh' && all.gh_missing.guidance.includes('gh') && all.gh_missing.guidance.includes('不接收') && all.gh_not_authenticated.guidance.includes('gh auth login') && all.no_permission.guidance.includes('WRITE') && all.remote_not_configured.guidance.includes('origin') && all.gh_missing.errors.includes('gh') && all.ready.live === 'polite' && all.ready.role === 'status' && settings.hasTokenInput === false && settings.noTokenNote.includes('token') && !settings.leaksToken
})(), JSON.stringify({ statuses: statusList.map(s => ({ s, chip: (settings.connection || {})[s] && (settings.connection || {})[s].chip, guidance: (settings.connection || {})[s] && (settings.connection || {})[s].guidance })), hasTokenInput: settings.hasTokenInput, leaksToken: settings.leaksToken }))

add('connection detection: no token/secret value from the mock host response appears anywhere in the rendered page (decoy token ghp_SHOULD_NOT_APPEAR + secret)', (() => {
  return !settings.leaksToken && !JSON.stringify(results['settings-missing-1440'] || {}).includes('ghp_SHOULD_NOT_APPEAR')
})(), JSON.stringify({ leaksToken: settings.leaksToken }))

add('settings responsive: 1024 / 1440 / 1920 have no document/settings-content/section horizontal overflow; fields wrap and save stays reachable', (() => {
  return ['settings-1024', 'settings-1440', 'settings-1920'].every(n => { const r = R(n); return layoutOk(r.layout) })
})(), JSON.stringify(['settings-1024', 'settings-1440', 'settings-1920'].map(n => ({ n, layout: R(n).layout }))))

add('settings-missing: gh_missing state shows readable status + host-side install/login guidance and errors (no token input / placement)', (() => {
  const m = (R('settings-missing-1440').missing) || {}
  return m.status === 'gh_missing' && m.chip === '未安装 gh' && m.guidance.includes('安装 GitHub CLI') && m.guidance.includes('gh auth login') && m.errors.includes('gh') && m.live === 'polite'
})(), JSON.stringify(R('settings-missing-1440').missing))

add('records: settings lists six contract submissions newest-first with status chips, PR link safety, retry only on failed, cancel only on pending/failed, log/details available', (() => {
  const rec = R('records-1440').records || {}
  const init = rec.initial || []
  const byStatus = Object.fromEntries(init.map(x => [x.status, x]))
  return init.length === 6 && init[0].id === 'SUB-6' && init[0].status === 'cancelled' && init[0].hasRetry === false && init[0].hasCancel === false && byStatus.pending.hasCancel === true && byStatus.pending.hasRetry === false && byStatus.executing.hasRetry === false && byStatus.executing.hasCancel === false && byStatus.pushed.hasRetry === false && byStatus.pushed.hasCancel === false && byStatus.pr_created.hasRetry === false && byStatus.pr_created.hasCancel === false && byStatus.failed.hasRetry === true && byStatus.failed.hasCancel === true && init.every(x => ['待执行', '提交中', '已推送', 'PR 已创建', '失败', '已取消'].some(l => x.chip === l))
})(), JSON.stringify(R('records-1440').records))

add('records actions: retry failed → pending (retryCount+1) with confirm dialog; cancel pending → cancelled; refresh list; copy branch writes clipboard; state persists', (() => {
  const rec = R('records-1440').records || {}
  const afterRetry = Object.fromEntries((rec.afterRetry || []).map(x => [x.id, x]))
  const afterCancel = Object.fromEntries((rec.afterCancel || []).map(x => [x.id, x]))
  const persisted = Object.fromEntries((rec.persisted || []).map(x => [x.id, x]))
  return afterRetry['SUB-5'] && afterRetry['SUB-5'].status === 'pending' && afterRetry['SUB-5'].chip === '待执行' && afterCancel['SUB-5'] && afterCancel['SUB-5'].status === 'pending' && afterCancel['SUB-1'] && afterCancel['SUB-1'].status === 'cancelled' && afterCancel['SUB-1'].chip === '已取消' && persisted['SUB-5'].retryCount === 1 && persisted['SUB-1'].cancelReason && rec.copy && rec.copy.attempted === true && rec.copy.clicked && rec.copy.clicked === rec.copy.expected && rec.copy.clicked.length > 0 && rec.calls.retry >= 1 && rec.calls.cancel >= 1 && rec.calls.list >= 1
})(), JSON.stringify({ rec: R('records-1440').records }))

add('task entry: only done task exposes enabled "提交到 GitHub"; running/review/todo show disabled button + readable reason mentioning done-only and current status', (() => {
  const entry = R('entry-1440')
  const done = entry.done || {}
  const disabled = entry.disabled || {}
  const d103 = disabled['T-103'] || {}
  return done.task && done.task.present === true && done.task.openButton && done.task.openButton.disabled === false && done.task.openButton.text.includes('提交到 GitHub') && done.task.openButton.tag === 'BUTTON' && done.task.openButton.type === 'button' && done.task.disabledButton === null && done.focus && done.focus.active === true && d103.present === true && d103.disabledButton && d103.disabledButton.disabled === true && d103.disabledButton.ariaDisabled === 'true' && d103.openButton === null && d103.disabledText.includes('仅已验收（done）任务可提交到 GitHub') && d103.disabledText.includes('执行中') && done.panel && done.panel.present === true && done.panel.connection && done.panel.connection.status === 'ready'
})(), JSON.stringify({ done: (R('entry-1440').done || {}), disabled: (R('entry-1440').disabled || {}) }))

add('task entry disabled for running / review / todo (each shows disabled control and explanation; no usable open button)', (() => {
  const d = R('entry-disabled-1440').disabled || {}
  return ['T-103', 'T-104', 'T-105'].every(id => d[id] && d[id].present === true && d[id].disabledButton && d[id].disabledButton.disabled === true && d[id].disabledButton.ariaDisabled === 'true' && d[id].openButton === null && d[id].disabledText.includes('仅已验收（done）任务可提交到 GitHub') && d[id].disabledText.includes('当前状态'))
})(), JSON.stringify(R('entry-disabled-1440').disabled))

add('preview displays target repo, source commit/tree, baseline, proposed new branch, files/diffstat, risks, warnings, guardrails, editable commit message and branch; default commit contains task/requirement ids', (() => {
  const p = (R('preview-1440').preview || {}).preview || {}
  const text = p.text || ''
  return p.blocked === false && text.includes('octo/demo') && text.includes('task/t-16-github-pr-ui') && p.sourceCommit.includes('a1b2c3d4') && p.baseCommit.includes('11111111') && p.proposedBranch.includes('publish/') && p.diffstat.includes('5 个文件') && p.files.length === 5 && p.files.some(f => f.text.includes('新增')) && p.files.some(f => f.text.includes('二进制')) && p.files.some(f => f.path.includes('very-long-segment-')) && p.risks.length === 1 && p.risks[0].level === 'warn' && p.risks[0].text.includes('生成物') && p.warnings.includes('未提交改动') && p.guardrails.includes('不会 force push') && p.guardrails.includes('不直推保护分支') && p.guardrails.includes('仅手动触发') && (R('preview-1440').preview || {}).commitInput && R('preview-1440').preview.commitInput.value.includes('Tasks: T-101') && R('preview-1440').preview.commitInput.value.includes('Requirements: R-19') && R('preview-1440').preview.branchInput.value.includes('publish/')
})(), JSON.stringify({ preview: ((R('preview-1440').preview || {}).preview || {}), commit: (R('preview-1440').preview || {}).commitInput, branch: (R('preview-1440').preview || {}).branchInput }))

add('preview gating: editing commit message disables confirm with "重新生成预览" reason; re-preview updates hash and re-enables confirm; preview button and cancel are keyboard-focusable buttons', (() => {
  const f = R('preview-1440').flow || {}
  const dirty = f.dirty || {}
  const re = f.afterRePreview || {}
  return dirty.confirm && dirty.confirm.disabled === true && dirty.confirm.reason.includes('重新生成预览') && re.confirm && re.confirm.disabled === false && re.previewHash && re.previewHash !== ((R('preview-1440').preview || {}).preview || {}).hash && re.commitValue.includes('[edited]') && re.lastPreviewPayload && re.lastPreviewPayload.commitMessage.includes('[edited]') && (R('preview-1440').preview.confirm || {}).type === 'button'
})(), JSON.stringify({ dirty: (R('preview-1440').flow || {}).dirty, re: (R('preview-1440').flow || {}).afterRePreview }))

add('preview cancel has no side effects: closing preview sends no RPC and creates no submission; entry returns', (() => {
  const c = ((R('preview-1440').flow || {}).afterCancel) || {}
  return c.panel === false && c.callsAfter === c.callsBefore && c.createCalls === 0 && c.entry && c.entry.openButton && c.entry.openButton.disabled === false
})(), JSON.stringify(((R('preview-1440').flow || {}).afterCancel) || {}))

add('confirm creates exactly one pending submission via githubCreateSubmission with previewHash + taskIds + commit/branch; result card shows SUB-x 待执行, progress step and guidance; browser never pushes', (() => {
  const f = R('preview-1440').flow || {}
  const created = f.created || {}
  const call = created.createCallPayload || {}
  const panel = created.panel || {}
  const sub = panel.resultSub || {}
  const fresh = f.freshPreview || {}
  return created.createCalls === 1 && call.previewHash && call.previewHash === fresh.previewHash && call.taskIds && call.taskIds.length === 1 && call.taskIds[0] === 'T-101' && call.commitMessage && call.commitMessage.includes('Tasks: T-101') && call.branchName && call.branchName.includes('publish/') && !('git' in call) && panel.created === true && panel.createdNote.includes('已创建发布单') && sub.id === 'SUB-101' && sub.status === 'pending' && sub.chip === '待执行' && panel.confirm === null && created.state && created.state.some(s => s.id === 'SUB-101' && s.status === 'pending' && s.branchName === call.branchName)
})(), JSON.stringify((R('preview-1440').flow || {}).created || {}))

add('after done: task entry shows existing submission and task list has SUB-x; reopening preview for same manifest warns same-manifest, disables confirm with SUB id, and does not create a second submission', (() => {
  const f = R('preview-1440').flow || {}
  const same = f.sameManifest || {}
  const done = f.afterDone || {}
  const pv = same.preview || {}
  return done.existing && done.existing.includes('SUB-101') && done.existing.includes('待执行') && done.subs && done.subs.some(s => s.id === 'SUB-101' && s.status === 'pending') && pv.sameManifest && pv.sameManifest.includes('SUB-101') && pv.sameManifest.includes('不会重复创建') && same.confirm && same.confirm.disabled === true && same.confirm.reason.includes('SUB-101') && same.createCalls === 1
})(), JSON.stringify(((R('preview-1440').flow || {}).sameManifest) || {}))

add('blocked preview: blocking risks are listed (2 block + 1 warn), confirm is disabled with readable reason, clicking disabled confirm never calls create (0 RPC)', (() => {
  const r = R('preview-blocked-1440')
  const p = (r.preview || {}).preview || {}
  const b = r.blocked || {}
  return p.blocked === true && p.blockedText.includes('存在阻断风险') && p.risks.filter(x => x.level === 'block').length === 2 && p.risks.some(x => x.code === 'env_file') && p.risks.some(x => x.code === 'suspected_secret') && p.risks.some(x => x.level === 'warn') && b.confirm && b.confirm.disabled === true && b.confirm.reason.includes('阻断风险') && b.createCalls === 0
})(), JSON.stringify({ preview: (R('preview-blocked-1440').preview || {}).preview, blocked: R('preview-blocked-1440').blocked }))

add('connection not ready (gh_missing): guidance shown, preview can still be generated, but confirm is disabled with "连接检测未通过" and create is never called', (() => {
  const r = R('preview-notready-1440')
  const nr = r.notReady || {}
  const p = (r.preview || {}).preview || {}
  return nr.connection && nr.connection.status === 'gh_missing' && nr.connection.chip === '未安装 gh' && nr.connection.guidance.includes('gh auth login') && nr.connection.guidance.includes('不接收') && nr.confirm && nr.confirm.disabled === true && nr.confirm.reason.includes('连接检测未通过') && nr.createCalls === 0 && p.blocked === false
})(), JSON.stringify({ notReady: R('preview-notready-1440').notReady, preview: (R('preview-notready-1440').preview || {}).preview }))

add('related submissions: existing successful submission for same task shows active/existing notice + related warning; different manifest keeps confirm available (new submission would be a new hash)', (() => {
  const r = R('preview-related-1440')
  const info = r.relatedInfo || {}
  const p = info.preview || {}
  return info.existing && info.existing.includes('SUB-8') && p.related && p.related.includes('SUB-8') && p.related.includes('提示') && info.confirm && info.confirm.disabled === false
})(), JSON.stringify(R('preview-related-1440').relatedInfo || {}))

add('idempotent fixture: pre-existing pending SUB-7 with same manifestHash shows same-manifest notice, disables confirm with SUB-7 reason, and never calls create', (() => {
  const r = R('preview-idempotent-1440')
  const info = r.idempotentInfo || {}
  const p = info.preview || {}
  return p.sameManifest && p.sameManifest.includes('SUB-7') && p.sameManifest.includes('不会重复创建') && info.confirm && info.confirm.disabled === true && info.confirm.reason.includes('SUB-7') && info.createCalls === 0
})(), JSON.stringify(R('preview-idempotent-1440').idempotentInfo || {}))

add('submission statuses: task detail shows all six contract states with chips, branch/commit/PR link, failed reason/logs, PR error on pushed, and progress steps for forward states', (() => {
  const s = R('statuses-1440').statuses || {}
  const initial = s.initial || {}
  const subs = initial.subs || []
  const byId = Object.fromEntries(subs.map(x => [x.id, x]))
  return subs.length === 6 && ['待执行', '提交中', '已推送', 'PR 已创建', '失败', '已取消'].every(l => subs.some(x => x.chip === l)) && byId['SUB-1'].hasCancel === true && byId['SUB-1'].hasRetry === false && byId['SUB-2'].hasCancel === false && byId['SUB-2'].hasRetry === false && byId['SUB-3'].hasCancel === false && byId['SUB-3'].prError.includes('PR 创建失败') && byId['SUB-4'].hasRetry === false && byId['SUB-4'].prUrl === 'https://github.com/octo/demo/pull/42' && byId['SUB-4'].prRel.includes('noopener') && byId['SUB-4'].prRel.includes('noreferrer') && byId['SUB-4'].prTarget === '_blank' && byId['SUB-5'].hasRetry === true && byId['SUB-5'].hasCancel === true && byId['SUB-5'].error.includes('推送失败') && byId['SUB-5'].errorRole === 'alert' && byId['SUB-5'].progressCurrent === '' && byId['SUB-6'].hasRetry === false && byId['SUB-6'].hasCancel === false && initial.task.existing.includes('SUB-5') && byId['SUB-4'].steps.length === 4 && byId['SUB-4'].steps.find(x => x.current).text === 'PR 已创建' && byId['SUB-3'].steps.filter(x => x.done).length === 3
})(), JSON.stringify((R('statuses-1440').statuses || {}).initial || {}))

add('submission retry (confirm dialog): failed SUB-5 → pending, retryCount+1; cancel (confirm dialog): pending SUB-1 → cancelled with reason; no duplicate create RPC; list refreshes', (() => {
  const s = R('statuses-1440').statuses || {}
  const afterRetry = Object.fromEntries(((s.afterRetry || {}).subs || []).map(x => [x.id, x]))
  const afterCancel = Object.fromEntries(((s.afterCancel || {}).subs || []).map(x => [x.id, x]))
  const state = Object.fromEntries((s.state || []).map(x => [x.id, x]))
  return afterRetry['SUB-5'] && afterRetry['SUB-5'].status === 'pending' && afterRetry['SUB-5'].chip === '待执行' && afterRetry['SUB-5'].hasRetry === false && afterRetry['SUB-5'].hasCancel === true && afterCancel['SUB-1'] && afterCancel['SUB-1'].status === 'cancelled' && afterCancel['SUB-1'].chip === '已取消' && afterCancel['SUB-1'].hasCancel === false && state['SUB-5'].retryCount === 1 && state['SUB-1'].status === 'cancelled' && state['SUB-1'].cancelReason && s.calls.retry === 1 && s.calls.cancel === 1 && (s.initial.subs || []).length === 6
})(), JSON.stringify({ afterRetry: (R('statuses-1440').statuses || {}).afterRetry, afterCancel: (R('statuses-1440').statuses || {}).afterCancel, state: (R('statuses-1440').statuses || {}).state }))

add('persistence after close/reopen and settings records reflect retried/cancelled states; refresh list RPC was called; copied commit SHA matches displayed value', (() => {
  const s = R('statuses-1440').statuses || {}
  const reopened = Object.fromEntries(((s.reopened || {}).subs || []).map(x => [x.id, x]))
  const records = s.settingsRecords || []
  const recById = Object.fromEntries(records.map(x => [x.id, x]))
  return reopened['SUB-5'] && reopened['SUB-5'].status === 'pending' && reopened['SUB-1'] && reopened['SUB-1'].status === 'cancelled' && records.length === 6 && recById['SUB-5'].status === 'pending' && recById['SUB-1'].status === 'cancelled' && s.copy && s.copy.attempted === true && s.copy.clicked && s.copy.clicked === s.copy.expected && s.copy.clicked.length >= 12 && s.calls.list >= 1
})(), JSON.stringify({ reopened: (R('statuses-1440').statuses || {}).reopened, records: (R('statuses-1440').statuses || {}).settingsRecords, copy: (R('statuses-1440').statuses || {}).copy }))

add('responsive & overflow: preview/blocked/notready/related/idempotent/entry/statuses at 1024/1440/1920 keep document/settings/modal/preview/files/table/submission cards inside bounds (no horizontal overflow)', (() => {
  const names = ['preview-1024', 'preview-1440', 'preview-1920', 'preview-blocked-1440', 'preview-notready-1440', 'preview-related-1440', 'preview-idempotent-1440', 'entry-1024', 'entry-1440', 'entry-1920', 'entry-disabled-1440', 'statuses-1024', 'statuses-1440', 'statuses-1920', 'settings-1024', 'settings-1440', 'settings-1920', 'settings-missing-1440']
  return names.every(n => { const r = R(n); if (!r || r.error) return false; const l = r.layout || (r.statuses && r.statuses.initial && r.statuses.initial.layout); return layoutOk(l) && (!r.preview || !r.preview.preview || r.preview.preview.filesOverflow === false) })
})(), JSON.stringify(Object.fromEntries(['preview-1024', 'preview-1440', 'preview-1920', 'preview-blocked-1440', 'preview-notready-1440', 'preview-related-1440', 'preview-idempotent-1440', 'entry-1024', 'entry-1440', 'entry-1920', 'entry-disabled-1440', 'statuses-1024', 'statuses-1440', 'statuses-1920', 'settings-1024', 'settings-1440', 'settings-1920', 'settings-missing-1440'].map(n => [n, R(n).layout || null]))))

add('no runtime errors / screenshots written', (() => {
  return Object.keys(results).length > 0 && Object.keys(results).every(n => results[n] && !results[n].error && !results[n].screenshotError)
})(), JSON.stringify(Object.fromEntries(Object.keys(results).map(n => [n, (results[n] && results[n].error) || results[n].screenshotError || 'ok']))))

let fail = 0
for (const check of checks) {
  console.log((check.ok ? 'PASS' : 'FAIL') + '  ' + check.name + (check.ok ? '' : ' — ' + (check.detail || '')))
  if (!check.ok) fail += 1
}
console.log('\\n结果：' + (checks.length - fail) + '/' + checks.length + ' 通过')
console.log('截图：' + Object.keys(results).filter(n => fs.existsSync(path.join(evidenceDir, n + '.png'))).map(n => n + '.png').join(', '))
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
