/**
 * T-16 / R-19 — pure helpers for the GitHub publish UI (settings, preview, submissions).
 * No React / DOM / network access. Mirrors the host contract published by T-15
 * (docs/R-19-GitHub发布-BX2接口契约.md) without duplicating any git/GitHub operation:
 * the browser only calls the documented RPCs and the executor box (default BX-3) performs writes.
 */

export const GITHUB_CONFIG_DEFAULTS = Object.freeze({
  repoPath: '',
  owner: '',
  repo: '',
  repoUrl: '',
  baselineBranch: 'main',
  remote: 'origin',
  createPr: true,
  authorName: '',
  authorEmail: '',
  executorBoxId: 'BX-3',
  branchPrefix: 'publish',
  baseRef: '',
})

const CONFIG_STRING_KEYS = ['repoPath', 'owner', 'repo', 'repoUrl', 'baselineBranch', 'remote', 'authorName', 'authorEmail', 'executorBoxId', 'branchPrefix', 'baseRef']

/** Fill missing github config fields with contract defaults; never keeps unknown/secret-looking fields. */
export function normalizeGithubConfigClient(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const next = {}
  for (const key of CONFIG_STRING_KEYS) {
    next[key] = typeof source[key] === 'string' ? source[key] : GITHUB_CONFIG_DEFAULTS[key]
  }
  next.createPr = source.createPr === undefined ? GITHUB_CONFIG_DEFAULTS.createPr : source.createPr === true
  // Never echo token/password-like fields even if a stale fixture contains them.
  return next
}

/** Payload sent to updateProject.config.github — non-secret binding only. */
export function githubConfigPayload(draft) {
  const normalized = normalizeGithubConfigClient(draft)
  return {
    repoPath: normalized.repoPath.trim(),
    owner: normalized.owner.trim(),
    repo: normalized.repo.trim(),
    repoUrl: normalized.repoUrl.trim(),
    baselineBranch: normalized.baselineBranch.trim() || GITHUB_CONFIG_DEFAULTS.baselineBranch,
    remote: normalized.remote.trim() || GITHUB_CONFIG_DEFAULTS.remote,
    createPr: normalized.createPr === true,
    authorName: normalized.authorName.trim(),
    authorEmail: normalized.authorEmail.trim(),
    executorBoxId: normalized.executorBoxId.trim() || GITHUB_CONFIG_DEFAULTS.executorBoxId,
    branchPrefix: normalized.branchPrefix.trim() || GITHUB_CONFIG_DEFAULTS.branchPrefix,
    baseRef: normalized.baseRef.trim(),
  }
}

export const GITHUB_CONNECTION_LABELS = Object.freeze({
  not_configured: '未配置',
  invalid_binding: '绑定无效',
  gh_missing: '未安装 gh',
  gh_not_authenticated: 'gh 未登录',
  repo_unreachable: '仓库不可达',
  no_permission: '权限不足',
  remote_not_configured: '未配置远端',
  remote_unreachable: '远端不可达',
  ready: '连接就绪',
})

export function githubConnectionLabel(status) {
  return GITHUB_CONNECTION_LABELS[status] || '未知状态'
}

export function githubConnectionTone(status) {
  if (status === 'ready') return 'ok'
  if (status === 'not_configured' || status === 'invalid_binding') return 'warn'
  return 'danger'
}

export function githubConnectionGuidance(status) {
  switch (status) {
    case 'ready':
      return '只读连接检测通过，可对已验收任务生成提交预览并确认创建发布单。'
    case 'not_configured':
      return '请在上方填写发布仓库路径，以及 owner/repo（或仓库 URL），保存后重新检测。'
    case 'invalid_binding':
      return '绑定不完整或不合法：请修正发布仓库路径、owner/repo、仓库 URL 与基线分支后保存并重新检测。'
    case 'gh_missing':
      return '请在运行 DSH 的 host 上安装 GitHub CLI（gh）并执行 gh auth login；或由 host 配置环境变量凭据。本页面不接收、不显示 token。'
    case 'gh_not_authenticated':
      return '请在 host 执行 gh auth login（或配置 host 环境变量凭据）后重新检测。不要把 token 粘贴到页面。'
    case 'repo_unreachable':
      return '请检查 owner/repo、网络，以及当前登录账号是否能看到目标仓库。'
    case 'no_permission':
      return '当前登录账号对目标仓库权限不足，需要 WRITE 或更高权限才能由执行协作框推送新分支；无法创建发布单。'
    case 'remote_not_configured':
      return '发布仓库未配置远端：请在仓库中配置 origin（或指定 remote）指向 GitHub 仓库后重新检测。'
    case 'remote_unreachable':
      return '发布仓库远端不可达：请检查远端地址、网络与登录状态后重新检测。'
    default:
      return '请检查绑定与 host 的 GitHub CLI 登录状态后重新检测。'
  }
}

/** Rows for the readonly connection panel (never contains token fields). */
export function githubConnectionRows(connection) {
  const c = (connection && connection.checks) || {}
  const b = (connection && connection.binding) || {}
  const repoLabel = (b.owner && b.repo) ? `${b.owner}/${b.repo}` : '—'
  const remoteLabel = c.remoteConfigured ? (c.remoteUrl || b.remote || 'origin') : '未配置'
  return [
    { key: 'gh', label: 'GitHub CLI', value: c.ghInstalled ? '已安装' : '未安装', tone: c.ghInstalled ? 'ok' : 'danger' },
    { key: 'auth', label: 'gh 登录', value: c.ghAuthenticated ? ('已登录' + (c.account ? ' · ' + c.account : '')) : '未登录', tone: c.ghAuthenticated ? 'ok' : 'danger' },
    { key: 'repo', label: '目标仓库', value: repoLabel, tone: c.repoAccessible ? 'ok' : 'danger' },
    { key: 'permission', label: '仓库权限', value: c.viewerPermission ? `${c.viewerPermission}${c.canPush ? ' · 可推送' : ' · 不可推送'}` : (c.canPush ? '可推送' : '未知'), tone: c.canPush ? 'ok' : 'danger' },
    { key: 'remote', label: '远端', value: remoteLabel, tone: c.remoteConfigured ? (c.remoteReachable ? 'ok' : 'danger') : 'danger' },
    { key: 'baseline', label: '基线分支', value: `${b.baselineBranch || 'main'} · ${c.remoteEmpty ? '远端为空' : c.baselineBranchExists ? '已找到' : '未找到（按空基线）'}`, tone: c.remoteEmpty ? 'warn' : c.baselineBranchExists ? 'ok' : 'warn' },
    { key: 'source', label: '当前检出', value: c.headShort ? 'HEAD ' + c.headShort : '—', tone: c.headShort ? 'ok' : 'warn' },
  ]
}

export const GITHUB_STATUS_LABELS = Object.freeze({
  pending: '待执行',
  executing: '提交中',
  pushed: '已推送',
  pr_created: 'PR 已创建',
  failed: '失败',
  cancelled: '已取消',
})

export function githubSubmissionStatusLabel(status, fallback) {
  return GITHUB_STATUS_LABELS[status] || fallback || status || '未知'
}

export function githubSubmissionTone(status) {
  if (status === 'pr_created' || status === 'pushed') return 'ok'
  if (status === 'failed') return 'danger'
  if (status === 'cancelled') return 'muted'
  if (status === 'pending' || status === 'executing') return 'accent'
  return 'warn'
}

const ACTIVE_OR_SUCCESS = ['pending', 'executing', 'pushed', 'pr_created', 'failed']
const PROGRESS_STEPS = ['pending', 'executing', 'pushed', 'pr_created']

export function githubSubmissionIsActiveOrSuccess(status) {
  return ACTIVE_OR_SUCCESS.includes(status)
}

export function githubCanRetrySubmission(status) {
  return status === 'failed'
}

export function githubCanCancelSubmission(status) {
  return status === 'pending' || status === 'failed'
}

/** 0..3 for the four forward steps; -1 for failed/cancelled. */
export function githubProgressIndex(status) {
  return PROGRESS_STEPS.indexOf(status)
}

export const GITHUB_PROGRESS_STEPS = Object.freeze(PROGRESS_STEPS.map(status => ({ status, label: GITHUB_STATUS_LABELS[status] })))

export function githubSubmissionGuidance(status) {
  switch (status) {
    case 'pending': return '发布单待执行：等待执行协作框领取；领取后进入「提交中」。可在此状态下取消。'
    case 'executing': return '执行协作框已领取，正在提交；期间不可取消，请稍候刷新状态。'
    case 'pushed': return '新分支已推送；若配置创建 PR，等待执行协作框回报 PR 创建结果。'
    case 'pr_created': return 'PR 已创建：可复制分支名、commit SHA 或打开 PR 链接。'
    case 'failed': return '提交失败：可查看可读原因与日志；重试会重新校验冻结清单并回到待执行，或取消该发布单后重新预览。'
    case 'cancelled': return '发布单已取消，不会被执行；可重新生成预览并创建新的发布单。'
    default: return ''
  }
}

export function githubTaskSubmissions(submissions, taskId) {
  const list = Array.isArray(submissions) ? submissions : []
  return list
    .filter(sub => sub && Array.isArray(sub.taskIds) && sub.taskIds.includes(taskId))
    .slice()
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
}

export function githubLatestActiveSubmission(submissions, taskId) {
  return githubTaskSubmissions(submissions, taskId).find(sub => githubSubmissionIsActiveOrSuccess(sub.status)) || null
}

export function githubFileStatusLabel(status) {
  if (status === 'A') return '新增'
  if (status === 'M') return '修改'
  if (status === 'D') return '删除'
  if (status === 'R') return '重命名'
  return status || '变更'
}

export function githubDiffstatText(diffstat) {
  const d = diffstat || {}
  const files = Number(d.filesChanged) || 0
  const add = Number(d.additions) || 0
  const del = Number(d.deletions) || 0
  const bin = Number(d.binaryFiles) || 0
  return `${files} 个文件 · +${add} / −${del}${bin > 0 ? ` · ${bin} 个二进制` : ''}`
}

/** Only canonical GitHub PR URLs are turned into links; everything else stays text. */
export function githubPrLink(url) {
  const value = String(url == null ? '' : url).trim()
  if (!value || value.length > 300) return ''
  if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+\/?$/.test(value)) return ''
  return value
}

export function githubRiskLevelLabel(level) {
  return level === 'block' ? '阻断' : level === 'warn' ? '警告' : '提示'
}

export function githubRiskTone(level) {
  return level === 'block' ? 'danger' : 'warn'
}

/**
 * Confirmation gate for a frozen preview. Keeps all disable reasons explicit so the UI can
 * explain why "确认并创建发布单" is unavailable instead of silently doing nothing.
 */
export function githubConfirmState({ preview, connectionReady, dirty, creating, existingSameManifest, creatingDone }) {
  if (creatingDone) return { disabled: true, reason: '发布单已创建，无需重复确认' }
  if (creating) return { disabled: true, reason: '正在创建发布单…' }
  if (!preview) return { disabled: true, reason: '请先生成预览' }
  if (dirty) return { disabled: true, reason: '提交信息或分支名已修改，请重新生成预览' }
  if (preview.blocked || preview.canConfirm === false) return { disabled: true, reason: '预览存在阻断风险，无法创建发布单' }
  if (existingSameManifest) return { disabled: true, reason: `同一清单已有发布单 ${existingSameManifest.id}（${existingSameManifest.statusLabel || githubSubmissionStatusLabel(existingSameManifest.status)}），不会重复创建` }
  if (!connectionReady) return { disabled: true, reason: '连接检测未通过，请先修复连接并重新检测' }
  return { disabled: false, reason: '' }
}

export function githubPreviewSameManifest(preview) {
  const list = (preview && preview.relatedSubmissions) || []
  return list.find(sub => sub && sub.sameManifest && sub.status !== 'cancelled') || null
}

export function githubPreviewOtherActive(preview) {
  const list = (preview && preview.relatedSubmissions) || []
  return list.filter(sub => sub && !sub.sameManifest && githubSubmissionIsActiveOrSuccess(sub.status))
}
