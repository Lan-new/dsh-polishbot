/**
 * T-15 / R-19 GitHub publish support layer.
 *
 * Read-only connection detection and frozen preview/manifest generation.
 * This module deliberately contains NO external write operations: no git
 * push, no PR creation, no branch deletion, no force. Only BX-3 (the
 * configured executor box) performs real writes after receiving a frozen
 * submission; the host never calls those external write commands.
 */
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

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

export const GITHUB_RISK_LIMITS = Object.freeze({
  blockFileBytes: 10 * 1024 * 1024,
  warnFileBytes: 2 * 1024 * 1024,
  maxFiles: 5000,
  maxScanMatches: 500,
})

export const GITHUB_PROTECTED_BRANCHES = Object.freeze(['main', 'master'])

export const GITHUB_SUBMISSION_STATUSES = Object.freeze(['pending', 'executing', 'pushed', 'pr_created', 'failed', 'cancelled'])

export const GITHUB_STATUS_LABELS = Object.freeze({
  pending: '待执行',
  executing: '提交中',
  pushed: '已推送',
  pr_created: 'PR 已创建',
  failed: '失败',
  cancelled: '已取消',
})

const STATUS_MESSAGES = Object.freeze({
  not_configured: '尚未配置 GitHub 发布绑定（请设置发布仓库路径与 owner/repo 或仓库 URL）',
  invalid_binding: 'GitHub 发布绑定不完整或不合法，请检查发布仓库路径、owner/repo 与基线分支',
  gh_missing: '未检测到 GitHub CLI（gh）；请先安装 gh 并在 host 登录（gh auth login），或由 host 提供环境变量凭据',
  gh_not_authenticated: 'GitHub CLI（gh）未登录；请在 host 执行 gh auth login，或由 host 提供环境变量凭据（凭据不会写入工程或返回前端）',
  repo_unreachable: 'GitHub 目标仓库不可达或不存在，请检查 owner/repo、登录账号与网络',
  no_permission: '当前登录账号对目标仓库权限不足（需要 WRITE 或更高权限才能由 BX-3 推送新分支）',
  remote_not_configured: '发布仓库未配置远端；请配置 origin（或指定 remote）指向目标 GitHub 仓库',
  remote_unreachable: '发布仓库远端不可达；请检查远端地址、网络与登录状态',
  ready: '只读连接检测通过：gh 已登录且目标仓库可访问、权限足够、远端可达',
})

const SECRET_REDACTION_PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]'],
  [/\b(gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-[A-Za-z0-9]{10,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{12,})\b/g, '[REDACTED]'],
  [/((?:token|password|passwd|secret|api[_-]?key|access[_-]?key|authorization)\s*[:=]\s*)(["']?)([^\s"',;]+)/gi, '$1$2[REDACTED]'],
]

/** Remove credential-like values from any text that may leave the host or be persisted. */
export function redactSecrets(input) {
  let text = typeof input === 'string' ? input : (input instanceof Error ? input.message : String(input ?? ''))
  for (const [pattern, replacement] of SECRET_REDACTION_PATTERNS) text = text.replace(pattern, replacement)
  return text
}

function sanitizeRemoteUrl(url) {
  const raw = String(url || '')
  return redactSecrets(raw.replace(/\/\/[^/@\s]+@/, '//[REDACTED]@'))
}

function defaultExec(file, args, options = {}) {
  return new Promise(resolve => {
    execFile(file, args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        code: error && typeof error.code !== 'undefined' ? error.code : (error ? -1 : 0),
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? ''),
        errorMessage: error ? (error.message || String(error)) : '',
      })
    })
  })
}

function normalizeExecResult(res, error) {
  if (error) {
    return {
      ok: false,
      code: error.code ?? -1,
      stdout: String(error.stdout ?? ''),
      stderr: String(error.stderr ?? ''),
      errorMessage: error.message || String(error),
    }
  }
  if (!res || typeof res !== 'object') return { ok: false, code: -1, stdout: '', stderr: '', errorMessage: '空执行结果' }
  const ok = typeof res.ok === 'boolean' ? res.ok : !res.error
  return {
    ok,
    code: typeof res.code !== 'undefined' ? res.code : (ok ? 0 : -1),
    stdout: String(res.stdout ?? ''),
    stderr: String(res.stderr ?? ''),
    errorMessage: res.errorMessage || (res.error ? (res.error.message || String(res.error)) : ''),
  }
}

function resultText(res, limit = 1200) {
  const raw = [res?.stderr, res?.stdout, res?.errorMessage].filter(Boolean).join('\n').trim()
  return redactSecrets(raw).slice(0, limit)
}

function simpleHash(text, algorithm = 'sha256') {
  return crypto.createHash(algorithm).update(String(text)).digest('hex')
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key])
    return out
  }
  return value
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value))
}

function compareNatural(a, b) {
  const ax = String(a).match(/(\d+)|(\D+)/g) || []
  const bx = String(b).match(/(\d+)|(\D+)/g) || []
  const len = Math.max(ax.length, bx.length)
  for (let i = 0; i < len; i += 1) {
    const x = ax[i] || ''
    const y = bx[i] || ''
    if (x === y) continue
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
      const diff = Number(x) - Number(y)
      if (diff !== 0) return diff
      return x.length - y.length
    }
    return x < y ? -1 : 1
  }
  return 0
}

const OWNER_REPO_PART_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,98}[A-Za-z0-9])?$/
const SAFE_BRANCH_RE = /^[A-Za-z0-9._/-]{1,200}$/
const SAFE_REF_RE = /^[A-Za-z0-9._/~^-]{1,200}$/
const SAFE_EMAIL_RE = /^[^\s@]+@[^\s@]+$/
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/

function validateOwnerPart(part, label) {
  if (!OWNER_REPO_PART_RE.test(part) || part === '.' || part === '..') throw new Error(`${label} 不合法：只允许字母、数字、点、下划线和连字符`)
  return part
}

/** Accept https://github.com/owner/repo(.git) or git@github.com:owner/repo(.git). */
export function parseGithubRepoUrl(value) {
  const raw = String(value || '').trim()
  if (!raw) return null
  if (/\/\/[^/@\s]+@/.test(raw)) return null
  let match = /^https?:\/\/(?:www\.)?github\.com\/([^/\s?#]+)\/([^/\s?#]+?)(?:\.git)?\/?$/i.exec(raw)
  if (!match) match = /^git@github\.com:([^/\s:]+)\/([^/\s]+?)(?:\.git)?$/i.exec(raw)
  if (!match) match = /^ssh:\/\/git@github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(raw)
  if (!match) return null
  const owner = match[1]
  const repo = match[2]
  if (!OWNER_REPO_PART_RE.test(owner) || !OWNER_REPO_PART_RE.test(repo)) return null
  return { owner, repo }
}

export function validateGithubBranchName(name, { label = '发布分支名', allowProtected = true } = {}) {
  const value = String(name ?? '').trim()
  if (!value) throw new Error(`${label}不能为空`)
  if (value.startsWith('-')) throw new Error(`${label}不合法：不能以 - 开头`)
  if (!SAFE_BRANCH_RE.test(value)) throw new Error(`${label}不合法：只允许字母、数字、点、下划线、斜杠和连字符，不得包含空格或控制字符`)
  if (value.includes('..') || value.includes('//') || value.includes('@{')) throw new Error(`${label}不合法：不得包含 ..、// 或 @{`)
  if (value.startsWith('/') || value.endsWith('/') || value.endsWith('.') || value.endsWith('.lock')) throw new Error(`${label}不合法：不能以 / 或 . 结尾，也不能以 .lock 结尾`)
  const segments = value.split('/')
  if (segments.some(seg => !seg || seg.startsWith('.') || seg.endsWith('.lock'))) throw new Error(`${label}不合法：路径段不能为空、不能以 . 开头或以 .lock 结尾`)
  if (!allowProtected) {
    const lower = segments[segments.length - 1].toLowerCase()
    if (lower === 'main' || lower === 'master') throw new Error(`不能直接推送到受保护分支「${value}」；只允许新分支`)
  }
  return value
}

export function validateGithubCommitSha(value) {
  const sha = String(value ?? '').trim().toLowerCase()
  if (!/^[0-9a-f]{7,64}$/.test(sha)) throw new Error('commit SHA 不合法：必须为 7–64 位十六进制提交哈希（建议完整 40 位）')
  return sha
}

export function validateGithubPrUrl(value) {
  const url = String(value ?? '').trim()
  if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+\/?$/.test(url)) {
    throw new Error('PR 链接不合法：必须为 https://github.com/<owner>/<repo>/pull/<编号>')
  }
  return url
}

/** Sanitize BX-3 supplied logs: redact secrets, strip NUL, bound count/size. */
export function sanitizeGithubLogs(value) {
  let lines = []
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = typeof item === 'string' ? item : String(item ?? '')
      lines.push(...text.split(/\r?\n/))
    }
  } else if (typeof value === 'string') {
    lines = value.split(/\r?\n/)
  }
  return lines
    .map(line => redactSecrets(String(line).replace(/\u0000/g, '')).slice(0, 2000))
    .filter(Boolean)
    .slice(-100)
}

function validateSafeRef(value, label) {
  const ref = String(value ?? '').trim()
  if (!ref) throw new Error(`${label}不能为空`)
  if (ref.startsWith('-')) throw new Error(`${label}不合法：不能以 - 开头`)
  if (!SAFE_REF_RE.test(ref) || ref.includes('..') || ref.includes('//') || ref.includes('@{')) throw new Error(`${label}不合法：只允许字母、数字、点、下划线、斜杠和连字符`)
  if (ref.endsWith('/') || ref.endsWith('.') || ref.endsWith('.lock')) throw new Error(`${label}不合法`)
  return ref
}

function normalizeStringField(patch, next, key, { max = 500, label = key } = {}) {
  if (!(key in patch)) return
  if (typeof patch[key] !== 'string') throw new Error(`${label}必须是文本`)
  const value = patch[key].trim()
  if (value.length > max) throw new Error(`${label}过长（最多 ${max} 字符）`)
  if (CONTROL_RE.test(value)) throw new Error(`${label}包含非法控制字符`)
  next[key] = value
}

/**
 * Validate and merge a project.config.github patch. Secrets/tokens are not
 * accepted here by design: only non-secret binding fields exist.
 */
export function normalizeGithubConfigPatch(current, patch) {
  const next = { ...GITHUB_CONFIG_DEFAULTS, ...(current && typeof current === 'object' ? current : {}) }
  for (const key of Object.keys(GITHUB_CONFIG_DEFAULTS)) {
    if (typeof GITHUB_CONFIG_DEFAULTS[key] === 'boolean') next[key] = next[key] === true
    else next[key] = typeof next[key] === 'string' ? next[key] : String(GITHUB_CONFIG_DEFAULTS[key])
  }
  if (!patch || typeof patch !== 'object') return next
  normalizeStringField(patch, next, 'repoPath', { max: 1000, label: '发布仓库路径' })
  normalizeStringField(patch, next, 'owner', { max: 100, label: 'GitHub owner' })
  normalizeStringField(patch, next, 'repo', { max: 100, label: 'GitHub repo' })
  normalizeStringField(patch, next, 'repoUrl', { max: 500, label: 'GitHub 仓库地址' })
  normalizeStringField(patch, next, 'baselineBranch', { max: 200, label: '目标基线分支' })
  normalizeStringField(patch, next, 'remote', { max: 64, label: 'Git 远端名' })
  normalizeStringField(patch, next, 'authorName', { max: 100, label: '提交作者名' })
  normalizeStringField(patch, next, 'authorEmail', { max: 200, label: '提交作者邮箱' })
  normalizeStringField(patch, next, 'executorBoxId', { max: 32, label: '发布执行协作框' })
  normalizeStringField(patch, next, 'branchPrefix', { max: 40, label: '发布分支前缀' })
  normalizeStringField(patch, next, 'baseRef', { max: 200, label: '比较基线引用' })
  if ('createPr' in patch) {
    if (typeof patch.createPr !== 'boolean') throw new Error('创建 PR 开关必须是布尔值')
    next.createPr = patch.createPr
  }
  if (next.owner || next.repo) {
    if (!next.owner || !next.repo) throw new Error('GitHub owner 与 repo 需同时填写')
    validateOwnerPart(next.owner, 'GitHub owner')
    validateOwnerPart(next.repo, 'GitHub repo')
  }
  if (next.repoUrl) {
    if (/\/\/[^/@\s]+@/.test(next.repoUrl)) throw new Error('GitHub 仓库地址不应包含凭据')
    const parsed = parseGithubRepoUrl(next.repoUrl)
    if (!parsed) throw new Error('GitHub 仓库地址不合法（支持 https://github.com/owner/repo 或 git@github.com:owner/repo.git）')
    if (next.owner && next.repo && (parsed.owner !== next.owner || parsed.repo !== next.repo)) throw new Error('GitHub 仓库地址与 owner/repo 不一致')
  }
  if (!next.baselineBranch) next.baselineBranch = 'main'
  validateGithubBranchName(next.baselineBranch, { label: '目标基线分支', allowProtected: true })
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(next.remote) || next.remote === '.' || next.remote === '..') throw new Error('Git 远端名不合法')
  if (next.authorEmail && !SAFE_EMAIL_RE.test(next.authorEmail)) throw new Error('提交作者邮箱格式不合法')
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(next.executorBoxId)) throw new Error('发布执行协作框 ID 不合法')
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/.test(next.branchPrefix)) throw new Error('发布分支前缀不合法')
  if (next.baseRef) validateSafeRef(next.baseRef, '比较基线引用')
  return next
}

function envTokenPresent(env = process.env) {
  return Boolean(env && (env.GH_TOKEN || env.GITHUB_TOKEN || env.GH_ENTERPRISE_TOKEN))
}

function parseGhAccount(text) {
  const raw = String(text || '')
  const match = /account\s+([A-Za-z0-9][A-Za-z0-9-]*)/i.exec(raw) || /Logged in to [^\s]+ as ([A-Za-z0-9][A-Za-z0-9-]*)/i.exec(raw)
  return match ? match[1] : ''
}

function defaultCommitMessage(tasks, requirementIds) {
  const sortedTasks = [...tasks].sort((a, b) => compareNatural(a.id, b.id))
  const ids = sortedTasks.map(task => task.id)
  const shown = ids.slice(0, 8).join('、') + (ids.length > 8 ? ' 等' : '')
  const lines = [`feat(publish): 发布已验收成果${ids.length ? `（${shown}）` : ''}`, '']
  if (requirementIds.length) lines.push(`需求：${requirementIds.join('、')}`)
  if (sortedTasks.length) {
    lines.push('任务：')
    for (const task of sortedTasks) lines.push(`- ${task.id}: ${task.title || ''}`)
  }
  return lines.join('\n').trim()
}

function normalizeCommitMessage(value, fallback) {
  let text = typeof value === 'string' ? value : ''
  text = redactSecrets(text).replace(/\r\n?/g, '\n').replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').trim()
  if (!text) text = fallback
  if (!text) throw new Error('提交信息不能为空')
  if (text.length > 8000) throw new Error('提交信息过长（最多 8000 字符）')
  return text
}

function branchPathRisk(filePath, size) {
  const lower = filePath.toLowerCase()
  const risks = []
  const push = (level, code, message) => risks.push({ level, code, path: filePath, message })
  if (/(^|\/)(node_modules|\.venv|venv|__pycache__|\.pytest_cache|\.mypy_cache|\.cache|\.idea|\.next|\.turbo)(\/|$)/.test(lower)) push('block', 'local_cache', '不应提交本地环境/缓存目录')
  else if (/(^|\/)(dist|build|coverage)(\/|$)/.test(lower)) push('warn', 'generated_path', '疑似生成产物目录，请确认是否应纳入发布')
  if (/\.(pyc|pyo)$/.test(lower) || /(^|\/)(\.ds_store|thumbs\.db)$/.test(lower)) push('block', 'local_cache_file', '不应提交本地缓存/系统文件')
  else if (/\.(log|map|tmp|swp)$/.test(lower) || /\.min\.(js|css)$/.test(lower)) push('warn', 'generated_file', '疑似生成物/日志文件，请确认是否应纳入发布')
  if (/(^|\/)\.env(\.|$)/.test(lower) && !/\.env\.(example|sample|template)$/.test(lower)) push('block', 'env_file', '不应提交 .env 环境文件（可能包含凭据）')
  if (/(^|\/)(id_rsa|id_ed25519|id_ecdsa|id_dsa)(\.pub)?$/.test(lower) || /\.(pem|key|p12|pfx|keystore)$/.test(lower)) push('block', 'private_key_file', '疑似私钥/证书文件，不应提交')
  if (/(^|\/)(\.npmrc|\.pypirc|\.netrc|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|auth\.json)$/.test(lower)) push('block', 'credential_file', '疑似凭据文件，不应提交')
  if (size > GITHUB_RISK_LIMITS.blockFileBytes) push('block', 'large_file', `文件过大（${size} 字节，超过 ${GITHUB_RISK_LIMITS.blockFileBytes} 字节上限）`)
  else if (size > GITHUB_RISK_LIMITS.warnFileBytes) push('warn', 'large_file', `文件较大（${size} 字节，超过 ${GITHUB_RISK_LIMITS.warnFileBytes} 字节建议阈值）`)
  return risks
}

const SECRET_SCAN_ERE = [
  '-----BEGIN [A-Z ]*PRIVATE KEY-----',
  'AKIA[0-9A-Z]{16}',
  'gh[pousr]_[A-Za-z0-9]{20,}',
  'github_pat_[A-Za-z0-9_]{20,}',
  'sk-[A-Za-z0-9]{20,}',
  'xox[baprs]-[A-Za-z0-9-]{10,}',
  'AIza[0-9A-Za-z_-]{35}',
  '(password|passwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|access[_-]?token)[[:space:]]*[:=][[:space:]]*["\'][^"\']{8,}["\']',
]
const SECRET_HIGH_CONFIDENCE = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /AIza[0-9A-Za-z_-]{35}/,
]

function parseNullRecords(stdout) {
  return String(stdout || '').split('\0').filter((entry, index, arr) => entry !== '' || index < arr.length - 1)
}

function parseNameStatus(stdout) {
  const parts = parseNullRecords(stdout)
  const out = new Map()
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const status = parts[i].trim()
    const filePath = parts[i + 1]
    if (filePath) out.set(filePath, status[0] || 'M')
  }
  return out
}

function parseNumstat(stdout) {
  const out = new Map()
  for (const entry of parseNullRecords(stdout)) {
    const first = entry.indexOf('\t')
    const second = entry.indexOf('\t', first + 1)
    if (first < 0 || second < 0) continue
    const adds = entry.slice(0, first)
    const dels = entry.slice(first + 1, second)
    const filePath = entry.slice(second + 1)
    if (!filePath) continue
    const binary = adds === '-' || dels === '-'
    out.set(filePath, { additions: binary ? 0 : (Number(adds) || 0), deletions: binary ? 0 : (Number(dels) || 0), binary })
  }
  return out
}

function parseLsTree(stdout) {
  const out = new Map()
  for (const entry of parseNullRecords(stdout)) {
    const tab = entry.indexOf('\t')
    if (tab < 0) continue
    const meta = entry.slice(0, tab).trim().split(/\s+/)
    const filePath = entry.slice(tab + 1)
    if (meta.length < 4 || !filePath) continue
    const mode = meta[0]
    const type = meta[1]
    const sha = meta[2]
    const size = Number(meta[3]) || 0
    out.set(filePath, { mode, type, sha, size })
  }
  return out
}

function emptyTreeHash(algorithm) {
  return crypto.createHash(algorithm === 'sha256' ? 'sha256' : 'sha1').update('tree 0\0').digest('hex')
}

/**
 * @param {object} [options]
 * @param {Function} [options.exec] injectable subprocess runner (returns {ok,code,stdout,stderr})
 * @param {() => number} [options.now]
 * @param {NodeJS.ProcessEnv} [options.env]
 */
export function createGithubOps({ exec = defaultExec, now = () => Date.now(), env = process.env } = {}) {
  const run = async (file, args, options = {}) => {
    let res
    let error = null
    try { res = await exec(file, args, { windowsHide: true, ...options }) } catch (caught) { error = caught }
    return normalizeExecResult(res, error)
  }
  const gitBin = 'git'
  const ghBin = process.platform === 'win32' ? 'gh.exe' : 'gh'
  const git = (repo, args, timeout = 120000) => run(gitBin, ['-C', repo, ...args], { cwd: repo, timeout })
  const gh = (args, repo, timeout = 60000) => run(ghBin, args, { cwd: repo || process.cwd(), timeout })
  const isoNow = () => new Date(now()).toISOString()

  async function refCommit(repo, ref) {
    const res = await git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
    return res.ok ? res.stdout.trim() : ''
  }

  async function resolveBinding({ project, config }) {
    const cfg = normalizeGithubConfigPatch(null, config || {})
    const errors = []
    const binding = {
      repoPath: '',
      repoPathRaw: cfg.repoPath,
      owner: '',
      repo: '',
      repoUrl: cfg.repoUrl,
      remote: cfg.remote,
      baselineBranch: cfg.baselineBranch,
      originUrl: '',
      createPr: cfg.createPr === true,
      authorName: cfg.authorName,
      authorEmail: cfg.authorEmail,
      executorBoxId: cfg.executorBoxId,
      branchPrefix: cfg.branchPrefix,
      baseRef: cfg.baseRef,
    }
    if (!cfg.repoPath) {
      errors.push('未配置 GitHub 发布仓库路径（repoPath）')
      return { ok: false, status: 'not_configured', errors, binding }
    }
    const repoPath = path.isAbsolute(cfg.repoPath) ? path.resolve(cfg.repoPath) : path.resolve(project?.workspaceDir || process.cwd(), cfg.repoPath)
    binding.repoPath = repoPath
    if (!fs.existsSync(repoPath)) {
      errors.push(`发布仓库路径不存在：${repoPath}`)
      return { ok: false, status: 'invalid_binding', errors, binding }
    }
    const isRepo = await git(repoPath, ['rev-parse', '--is-inside-work-tree'])
    if (!isRepo.ok || isRepo.stdout.trim() !== 'true') {
      errors.push(`发布路径不是 Git 仓库：${repoPath}`)
      return { ok: false, status: 'invalid_binding', errors, binding }
    }
    const remoteInfo = await git(repoPath, ['remote', 'get-url', cfg.remote])
    const remoteUrl = remoteInfo.ok ? remoteInfo.stdout.trim() : ''
    if (remoteUrl) binding.originUrl = sanitizeRemoteUrl(remoteUrl)
    let owner = ''
    let repo = ''
    if (cfg.owner || cfg.repo) {
      if (!cfg.owner || !cfg.repo) errors.push('GitHub owner 与 repo 需同时填写')
      else { owner = cfg.owner; repo = cfg.repo }
    }
    let urlOwner = ''
    let urlRepo = ''
    if (cfg.repoUrl) {
      const parsed = parseGithubRepoUrl(cfg.repoUrl)
      if (!parsed) errors.push('GitHub 仓库地址不合法（支持 https://github.com/owner/repo 或 git@github.com:owner/repo.git）')
      else { urlOwner = parsed.owner; urlRepo = parsed.repo }
    }
    if ((!owner || !repo) && urlOwner && urlRepo) { owner = urlOwner; repo = urlRepo }
    if (owner && repo && urlOwner && urlRepo && (owner !== urlOwner || repo !== urlRepo)) errors.push('GitHub 仓库地址与 owner/repo 不一致')
    if (!owner || !repo) {
      if (remoteUrl) {
        const parsed = parseGithubRepoUrl(remoteUrl)
        if (parsed) { owner = parsed.owner; repo = parsed.repo }
        else errors.push(`发布仓库远端 ${cfg.remote} 不是 GitHub 地址；请配置 GitHub owner/repo 或 repoUrl`)
      } else {
        errors.push(`未配置 GitHub owner/repo 或 URL，且发布仓库没有远端 ${cfg.remote}`)
      }
    }
    if (owner && !OWNER_REPO_PART_RE.test(owner)) errors.push('GitHub owner 不合法')
    if (repo && !OWNER_REPO_PART_RE.test(repo)) errors.push('GitHub repo 不合法')
    binding.owner = owner
    binding.repo = repo
    binding.originUrl = remoteUrl ? sanitizeRemoteUrl(remoteUrl) : ''
    return { ok: errors.length === 0, status: errors.length ? 'invalid_binding' : 'ok', errors, binding }
  }

  async function checkConnection({ project, config } = {}) {
    const cfg = normalizeGithubConfigPatch(null, config || {})
    const bindingRes = await resolveBinding({ project, config: cfg })
    const binding = bindingRes.binding
    const errors = [...bindingRes.errors]
    const checks = {
      ghInstalled: false,
      ghAuthenticated: false,
      account: '',
      authSource: '',
      tokenSource: '',
      repoAccessible: false,
      viewerPermission: '',
      canPush: false,
      canCreatePr: false,
      remoteConfigured: false,
      remoteReachable: false,
      remoteEmpty: false,
      baselineBranchExists: false,
      localBaselineSha: '',
      remoteBaselineSha: '',
      diverged: false,
      headShort: '',
      remoteUrl: binding.originUrl || '',
    }
    const repoPath = binding.repoPath && fs.existsSync(binding.repoPath) ? binding.repoPath : null
    if (!cfg.repoPath) {
      return {
        ok: false,
        status: 'not_configured',
        code: 'not_configured',
        ready: false,
        message: STATUS_MESSAGES.not_configured,
        checks,
        binding: {
          repoPath: '', owner: binding.owner || '', repo: binding.repo || '', repoUrl: binding.repoUrl || '',
          remote: cfg.remote, baselineBranch: cfg.baselineBranch, createPr: cfg.createPr === true,
          originUrl: binding.originUrl || '', executorBoxId: cfg.executorBoxId,
        },
        errors: [...new Set([...errors, STATUS_MESSAGES.not_configured].map(redactSecrets))],
        warnings: [],
        checkedAt: isoNow(),
      }
    }
    const version = await gh(['--version'], repoPath, 15000)
    if (!version.ok) {
      errors.push(STATUS_MESSAGES.gh_missing)
    } else {
      checks.ghInstalled = true
      const auth = await gh(['auth', 'status'], repoPath, 15000)
      if (!auth.ok) {
        errors.push(STATUS_MESSAGES.gh_not_authenticated)
      } else {
        checks.ghAuthenticated = true
        checks.account = parseGhAccount(`${auth.stdout}\n${auth.stderr}`)
        checks.authSource = envTokenPresent(env) ? 'host-env' : 'gh-login'
        checks.tokenSource = checks.authSource
        if (!checks.account) {
          const api = await gh(['api', 'user', '--jq', '.login'], repoPath, 20000)
          if (api.ok) checks.account = api.stdout.trim().slice(0, 80)
        }
      }
    }
    let repoFailure = ''
    if (checks.ghInstalled && checks.ghAuthenticated && binding.owner && binding.repo) {
      const view = await gh(['repo', 'view', `${binding.owner}/${binding.repo}`, '--json', 'nameWithOwner,viewerPermission,defaultBranchRef,isPrivate'], repoPath, 30000)
      if (!view.ok) {
        const text = resultText(view)
        repoFailure = /permission|forbidden|403|not accessible|must have|insufficient/i.test(text) ? 'no_permission' : 'repo_unreachable'
        errors.push(repoFailure === 'no_permission' ? `${STATUS_MESSAGES.no_permission}（目标 ${binding.owner}/${binding.repo}）` : `${STATUS_MESSAGES.repo_unreachable}（目标 ${binding.owner}/${binding.repo}）`)
      } else {
        let viewJson = null
        try { viewJson = JSON.parse(view.stdout || '{}') } catch { viewJson = null }
        if (!viewJson || typeof viewJson !== 'object') {
          repoFailure = 'repo_unreachable'
          errors.push(`${STATUS_MESSAGES.repo_unreachable}（无法解析 gh repo view 结果）`)
        } else {
          checks.repoAccessible = true
          checks.viewerPermission = String(viewJson.viewerPermission || '').toUpperCase()
          checks.canPush = ['ADMIN', 'MAINTAIN', 'WRITE'].includes(checks.viewerPermission)
          checks.canCreatePr = checks.canPush
          if (!checks.canPush) {
            repoFailure = 'no_permission'
            errors.push(`权限不足：当前账号对 ${binding.owner}/${binding.repo} 的权限为 ${checks.viewerPermission || '未知'}，需要 WRITE 或更高权限才能由 BX-3 推送新分支`)
          }
        }
      }
    }
    if (repoPath) {
      const remoteInfo = await git(repoPath, ['remote', 'get-url', cfg.remote])
      if (!remoteInfo.ok) {
        errors.push(STATUS_MESSAGES.remote_not_configured)
      } else {
        checks.remoteConfigured = true
        checks.remoteUrl = sanitizeRemoteUrl(remoteInfo.stdout.trim())
        const ls = await git(repoPath, ['ls-remote', '--heads', cfg.remote, `refs/heads/${cfg.baselineBranch}`], 30000)
        if (!ls.ok) {
          checks.remoteReachable = false
          errors.push(`${STATUS_MESSAGES.remote_unreachable}（远端 ${cfg.remote}）`)
        } else {
          checks.remoteReachable = true
          const line = ls.stdout.trim().split(/\r?\n/).filter(Boolean)[0] || ''
          if (line) {
            checks.remoteBaselineSha = line.split(/\s+/)[0] || ''
            checks.baselineBranchExists = Boolean(checks.remoteBaselineSha)
            checks.remoteEmpty = false
          } else {
            checks.remoteEmpty = true
            checks.baselineBranchExists = false
          }
        }
      }
      const localBaseline = await git(repoPath, ['rev-parse', '--verify', '--quiet', `refs/heads/${cfg.baselineBranch}`])
      if (localBaseline.ok) checks.localBaselineSha = localBaseline.stdout.trim()
      checks.diverged = Boolean(checks.localBaselineSha && checks.remoteBaselineSha && checks.localBaselineSha !== checks.remoteBaselineSha)
      const head = await git(repoPath, ['rev-parse', '--short', 'HEAD'])
      if (head.ok) checks.headShort = head.stdout.trim()
    }
    let status = 'ready'
    if (!cfg.repoPath) status = 'not_configured'
    else if (!bindingRes.ok) status = bindingRes.status === 'not_configured' ? 'not_configured' : 'invalid_binding'
    else if (!checks.ghInstalled) status = 'gh_missing'
    else if (!checks.ghAuthenticated) status = 'gh_not_authenticated'
    else if (repoFailure === 'no_permission') status = 'no_permission'
    else if (repoFailure === 'repo_unreachable') status = 'repo_unreachable'
    else if (!checks.repoAccessible) status = 'repo_unreachable'
    else if (!checks.canPush) status = 'no_permission'
    else if (!checks.remoteConfigured) status = 'remote_not_configured'
    else if (!checks.remoteReachable) status = 'remote_unreachable'
    const warnings = []
    if (checks.diverged) warnings.push('本地基线分支与远端基线提交不一致（可能存在未同步/分叉）；发布前请确认基线或配置 baseRef')
    if (checks.remoteEmpty && checks.remoteReachable) warnings.push('远端仓库为空：首次发布将推送新分支，无法创建 PR')
    if (checks.remoteReachable && !checks.baselineBranchExists && !checks.remoteEmpty) warnings.push(`远端未找到基线分支 ${cfg.baselineBranch}，将以空基线计算首次发布全量清单`)
    const uniqueErrors = [...new Set(errors.map(redactSecrets))]
    return {
      ok: status === 'ready',
      status,
      code: status,
      ready: status === 'ready',
      message: STATUS_MESSAGES[status] || STATUS_MESSAGES.invalid_binding,
      checks,
      binding: {
        repoPath: binding.repoPath || '',
        owner: binding.owner || '',
        repo: binding.repo || '',
        repoUrl: binding.repoUrl || '',
        remote: cfg.remote,
        baselineBranch: cfg.baselineBranch,
        createPr: cfg.createPr === true,
        originUrl: binding.originUrl || '',
        executorBoxId: cfg.executorBoxId,
      },
      errors: uniqueErrors,
      warnings: warnings.map(redactSecrets),
      checkedAt: isoNow(),
    }
  }

  async function preview({ project, config, selectedTasks = [], sourceRef = '', baseRef = '', commitMessage = '', branchName = '' } = {}) {
    const cfg = normalizeGithubConfigPatch(null, config || {})
    const bindingRes = await resolveBinding({ project, config: cfg })
    if (!bindingRes.ok) throw new Error(`GitHub 发布绑定不完整：${bindingRes.errors.join('；')}`)
    const binding = bindingRes.binding
    const repoPath = binding.repoPath
    const tasks = [...selectedTasks].sort((a, b) => compareNatural(a.id, b.id))
    const taskIds = [...new Set(tasks.map(task => String(task.id)))]
    if (!taskIds.length) throw new Error('未选择已验收任务，无法生成 GitHub 发布预览')
    const requirementIds = [...new Set(tasks.map(task => task.requirementId).filter(Boolean))].sort(compareNatural)
    const srcInput = sourceRef ? validateSafeRef(sourceRef, '发布源引用') : 'HEAD'
    const sourceCommit = await refCommit(repoPath, srcInput)
    if (!sourceCommit) throw new Error(`发布源引用不存在或不是提交：${srcInput}`)
    const treeRes = await git(repoPath, ['rev-parse', '--verify', '--quiet', `${sourceCommit}^{tree}`])
    if (!treeRes.ok) throw new Error(`发布源提交的树对象不可用：${sourceCommit}`)
    const sourceTree = treeRes.stdout.trim()
    const sourceBranchRes = await git(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'])
    const headBranch = sourceBranchRes.ok ? sourceBranchRes.stdout.trim() : ''
    let resolvedSourceBranch = ''
    if (srcInput === 'HEAD') resolvedSourceBranch = headBranch === 'HEAD' ? '' : headBranch
    else if (srcInput.startsWith('refs/heads/')) resolvedSourceBranch = srcInput.slice('refs/heads/'.length)
    else if (!/^[0-9a-f]{7,64}$/i.test(srcInput)) resolvedSourceBranch = srcInput

    const warnings = []
    const worktree = await git(repoPath, ['status', '--porcelain', '--untracked-files=normal'])
    const workingTreeDirty = worktree.ok && worktree.stdout.trim().length > 0
    if (workingTreeDirty) warnings.push('发布仓库工作区有未提交改动：冻结预览仅包含提交快照的变更，未提交内容不会进入发布单')
    if (headBranch && headBranch !== srcInput && srcInput !== 'HEAD') warnings.push(`发布源引用 ${srcInput} 与当前检出分支 ${headBranch} 不同；以提交 ${sourceCommit.slice(0, 12)} 为准`)

    let baseCommit = ''
    let baseRefResolved = ''
    let baseKind = ''
    const explicitBase = (baseRef || cfg.baseRef || '').trim()
    if (explicitBase) {
      const safeExplicit = validateSafeRef(explicitBase, '比较基线引用')
      baseCommit = await refCommit(repoPath, safeExplicit)
      if (!baseCommit) throw new Error(`比较基线引用不存在或不是提交：${explicitBase}`)
      baseRefResolved = safeExplicit
      baseKind = 'explicit'
    } else {
      const remoteRef = `refs/remotes/${cfg.remote}/${cfg.baselineBranch}`
      const remoteCommit = await refCommit(repoPath, remoteRef)
      if (remoteCommit) {
        baseCommit = remoteCommit
        baseRefResolved = remoteRef
        baseKind = 'remote_tracking'
      } else {
        const localRef = `refs/heads/${cfg.baselineBranch}`
        const localCommit = await refCommit(repoPath, localRef)
        if (localCommit && localCommit !== sourceCommit) {
          baseCommit = localCommit
          baseRefResolved = localRef
          baseKind = 'local_branch'
        } else {
          const fmt = await git(repoPath, ['rev-parse', '--show-object-format'])
          const algorithm = fmt.ok && fmt.stdout.trim() === 'sha256' ? 'sha256' : 'sha1'
          baseCommit = emptyTreeHash(algorithm)
          baseKind = 'empty'
          warnings.push(`未找到可比较的基线分支 ${cfg.baselineBranch} 提交（且本地基线与发布源相同/不存在）；按空基线计算首次发布全量文件清单`)
        }
      }
    }

    const protectedNames = new Set([cfg.baselineBranch, ...GITHUB_PROTECTED_BRANCHES].map(name => String(name).toLowerCase()))
    let resolvedBranchName = ''
    if (branchName) {
      resolvedBranchName = validateGithubBranchName(branchName, { label: '发布分支名', allowProtected: false })
      if (protectedNames.has(resolvedBranchName.toLowerCase())) throw new Error(`不能直接推送到受保护分支「${resolvedBranchName}」；只允许新分支`)
    } else {
      const prefix = String(cfg.branchPrefix || 'publish').replace(/\/+$/g, '')
      const taskHash = simpleHash(taskIds.join(','), 'sha256').slice(0, 6)
      resolvedBranchName = `${prefix}/${sourceCommit.slice(0, 8)}-${taskHash}`
      validateGithubBranchName(resolvedBranchName, { label: '发布分支名', allowProtected: false })
      if (protectedNames.has(resolvedBranchName.toLowerCase())) throw new Error(`生成的发布分支与受保护分支冲突：${resolvedBranchName}`)
    }

    const diffArgs = ['diff', '--no-renames', '--no-ext-diff', '--no-color']
    const nameStatusRes = await git(repoPath, [...diffArgs, '--name-status', '-z', baseCommit, sourceCommit])
    const numstatRes = await git(repoPath, [...diffArgs, '--numstat', '-z', baseCommit, sourceCommit])
    const lsTreeRes = await git(repoPath, ['ls-tree', '-r', '-l', '-z', sourceCommit])
    if (!nameStatusRes.ok) throw new Error(`无法计算发布变更：${resultText(nameStatusRes)}`)
    if (!numstatRes.ok) throw new Error(`无法计算 diffstat：${resultText(numstatRes)}`)
    if (!lsTreeRes.ok) throw new Error(`无法读取发布树：${resultText(lsTreeRes)}`)
    const statusMap = parseNameStatus(nameStatusRes.stdout)
    const numstatMap = parseNumstat(numstatRes.stdout)
    const treeMap = parseLsTree(lsTreeRes.stdout)
    let files = [...statusMap.entries()].map(([filePath, status]) => {
      const stat = numstatMap.get(filePath) || { additions: 0, deletions: 0, binary: false }
      const tree = treeMap.get(filePath)
      return {
        path: filePath,
        status,
        additions: stat.additions,
        deletions: stat.deletions,
        binary: Boolean(stat.binary),
        size: tree ? tree.size : 0,
        sha: tree ? tree.sha : '',
      }
    }).sort((a, b) => a.path.localeCompare(b.path))
    if (files.length > GITHUB_RISK_LIMITS.maxFiles) {
      files = files.slice(0, GITHUB_RISK_LIMITS.maxFiles)
    }

    const risks = []
    for (const file of files) risks.push(...branchPathRisk(file.path, file.size))
    const changedSourcePaths = files.filter(file => file.status !== 'D').map(file => file.path)
    const scan = await git(repoPath, ['grep', '-I', '-i', '-n', '-E', ...SECRET_SCAN_ERE.flatMap(pattern => ['-e', pattern]), sourceCommit], 120000)
    if (!scan.ok && scan.code !== 1) {
      risks.push({ level: 'block', code: 'secret_scan_failed', path: '', message: '密钥/凭据扫描失败，无法确认发布内容安全' })
    } else if (scan.ok) {
      const changedSet = new Set(changedSourcePaths)
      const seen = new Set()
      let matches = 0
      const prefix = `${sourceCommit}:`
      for (const line of scan.stdout.split(/\r?\n/)) {
        if (!line.startsWith(prefix)) continue
        const rest = line.slice(prefix.length)
        const match = /^(.+?):(\d+):(.*)$/.exec(rest)
        if (!match) continue
        const filePath = match[1]
        if (!changedSet.has(filePath)) continue
        if (matches >= GITHUB_RISK_LIMITS.maxScanMatches) { risks.push({ level: 'warn', code: 'secret_scan_truncated', path: '', message: `密钥扫描匹配超过 ${GITHUB_RISK_LIMITS.maxScanMatches} 条，请人工复核` }); break }
        const content = match[3]
        const high = SECRET_HIGH_CONFIDENCE.some(pattern => pattern.test(content))
        const level = high ? 'block' : 'warn'
        const code = high ? 'suspected_secret' : 'suspected_credential_pattern'
        const key = `${level}:${code}:${filePath}:${match[2]}`
        if (seen.has(key)) continue
        seen.add(key)
        matches += 1
        risks.push({ level, code, path: filePath, line: Number(match[2]), message: high ? '检测到疑似密钥/凭据（已脱敏，不展示内容）' : '检测到疑似凭据赋值模式（已脱敏，不展示内容）' })
      }
    }
    if (!files.length) risks.push({ level: 'block', code: 'no_changes', path: '', message: '基线与发布源之间没有文件变更，无需提交' })
    risks.sort((a, b) => (a.path || '').localeCompare(b.path || '') || String(a.code).localeCompare(String(b.code)) || (a.line || 0) - (b.line || 0))
    const blocked = risks.some(risk => risk.level === 'block')
    const diffstat = {
      filesChanged: files.length,
      additions: files.reduce((sum, file) => sum + file.additions, 0),
      deletions: files.reduce((sum, file) => sum + file.deletions, 0),
      binaryFiles: files.filter(file => file.binary).length,
    }
    const defaultMessage = defaultCommitMessage(tasks, requirementIds)
    const finalMessage = normalizeCommitMessage(commitMessage, defaultMessage)
    const target = {
      repoPath,
      owner: binding.owner,
      repo: binding.repo,
      repoUrl: cfg.repoUrl || '',
      remote: cfg.remote,
      baselineBranch: cfg.baselineBranch,
      createPr: cfg.createPr === true,
      authorName: cfg.authorName || '',
      authorEmail: cfg.authorEmail || '',
      executorBoxId: cfg.executorBoxId || 'BX-3',
    }
    const selectedTaskSummaries = tasks.map(task => ({
      id: task.id,
      title: task.title || '',
      status: task.status,
      requirementId: task.requirementId || null,
      branch: task.branch || '',
    }))
    const manifestCore = {
      schemaVersion: 1,
      target,
      sourceCommit,
      sourceTree,
      sourceBranch: resolvedSourceBranch,
      baseCommit,
      baseKind,
      branchName: resolvedBranchName,
      taskIds,
      requirementIds,
      selectedTasks: selectedTaskSummaries,
      commitMessage: finalMessage,
      diffstat,
      files,
      risks,
      blocked,
    }
    const manifestHash = simpleHash(canonicalJson(manifestCore), 'sha256')
    const protectedLower = [...protectedNames]
    return {
      schemaVersion: 1,
      previewedAt: isoNow(),
      previewHash: manifestHash,
      manifestHash,
      blocked,
      canConfirm: !blocked,
      target,
      sourceRef: srcInput,
      sourceCommit,
      sourceTree,
      sourceBranch: resolvedSourceBranch,
      baseRef: baseRefResolved,
      baseCommit,
      baseKind,
      branchName: resolvedBranchName,
      proposedBranch: resolvedBranchName,
      protectedBranches: protectedLower,
      taskIds,
      requirementIds,
      selectedTasks: selectedTaskSummaries,
      commitMessage: finalMessage,
      defaultCommitMessage: defaultMessage,
      diffstat,
      files,
      risks,
      blockingRisks: risks.filter(risk => risk.level === 'block'),
      warnings,
      workingTreeDirty,
      guardrails: {
        writeCapable: false,
        externalWritesAllowed: false,
        executorBoxId: target.executorBoxId,
        newBranchOnly: true,
        forcePushAllowed: false,
        branchDeletionAllowed: false,
        directBaselinePushAllowed: false,
      },
    }
  }

  return { checkConnection, preview, resolveBinding }
}
