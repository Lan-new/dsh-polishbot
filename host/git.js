/**
 * Git / worktree / PR port used by the workbench engine.
 *
 * Never force-pushes and never deletes branches: only worktrees may be removed
 * (by configuration) and task branches are always preserved for audit.
 */
import { execFile } from 'node:child_process'
import fsp from 'node:fs/promises'
import fs from 'node:fs'
import path from 'node:path'
import { slugify } from './engine.js'

function defaultExec(file, args, options) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
        return
      }
      resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

function outputOf(error) {
  const parts = []
  if (error?.stdout) parts.push(String(error.stdout).trim())
  if (error?.stderr) parts.push(String(error.stderr).trim())
  if (!parts.length) parts.push(error instanceof Error ? error.message : String(error))
  return parts.filter(Boolean).join('\n').slice(0, 4000)
}

function gitTimeout(ms) {
  return Math.max(1000, Math.min(Number(ms) || 120000, 15 * 60000))
}

/**
 * @param {object} [options]
 * @param {(projectId: string) => string} [options.worktreesRoot] default base dir per project.
 * @param {typeof defaultExec} [options.exec] injectable subprocess runner for tests.
 * @param {NodeJS.Platform} [options.platform]
 */
export function createGitOps({ worktreesRoot, exec = defaultExec, platform = process.platform } = {}) {
  const run = (file, args, { cwd, timeout } = {}) => exec(file, args, { cwd, timeout: gitTimeout(timeout), windowsHide: true })
  const git = (cwd, args, timeout) => run('git', ['-C', cwd, ...args], { cwd, timeout })
  const rootFor = project => {
    if (!project?.repoRoot) throw new Error('工程不是 Git 仓库或版本管理已关闭')
    return project.repoRoot
  }
  const baseFor = project => {
    const configured = project?.config?.vcs?.worktreeBaseDir?.trim()
    if (configured) return configured
    if (worktreesRoot) return worktreesRoot(project.id)
    const home = process.env.DSH_HOME || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh')
    return path.join(home, 'worktrees', project.id)
  }
  const integrationPath = project => path.join(baseFor(project), '_integration')

  // When the worktree base lives inside the repository (a supported configuration for
  // sandboxed box sessions), keep the main working tree clean via .git/info/exclude.
  async function ensureBaseExcluded(project) {
    const repo = project?.repoRoot
    const base = baseFor(project)
    if (!repo || !base) return
    const rel = path.relative(repo, base)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return
    try {
      const out = await git(repo, ['rev-parse', '--git-path', 'info/exclude'])
      const excludeFile = path.resolve(repo, out.stdout.trim())
      await fsp.mkdir(path.dirname(excludeFile), { recursive: true })
      let content = ''
      try { content = await fsp.readFile(excludeFile, 'utf8') } catch { /* new file */ }
      const pattern = `/${rel.replace(/\\/g, '/')}/`
      if (!content.split(/\r?\n/).includes(pattern)) {
        await fsp.appendFile(excludeFile, `${content && !content.endsWith('\n') ? '\n' : ''}${pattern}\n`, 'utf8')
      }
    } catch { /* non-fatal */ }
  }

  async function isRepo(dir) {
    try {
      const res = await git(dir, ['rev-parse', '--is-inside-work-tree'])
      return res.stdout.trim() === 'true'
    } catch { return false }
  }

  async function repoRoot(dir) {
    try {
      const res = await git(dir, ['rev-parse', '--show-toplevel'])
      const out = res.stdout.trim()
      return out ? path.resolve(out) : null
    } catch { return null }
  }

  async function refExists(repo, ref) {
    try {
      await git(repo, ['rev-parse', '--verify', '--quiet', ref])
      return true
    } catch { return false }
  }

  async function defaultBranch(repo) {
    try {
      const sym = await git(repo, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
      const name = sym.stdout.trim().replace(/^origin\//, '')
      if (name) return name
    } catch { /* no origin HEAD */ }
    for (const candidate of ['main', 'master']) {
      if (await refExists(repo, `refs/heads/${candidate}`)) return candidate
    }
    try {
      const head = await git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])
      const name = head.stdout.trim()
      if (name && name !== 'HEAD') return name
    } catch { /* detached */ }
    return 'main'
  }

  async function currentBranchOf(repo) {
    try {
      const res = await git(repo, ['rev-parse', '--abbrev-ref', 'HEAD'])
      return res.stdout.trim()
    } catch { return '' }
  }

  async function ensureIntegrationBranch(project) {
    const repo = rootFor(project)
    const branch = project.config.integrationBranch || 'steward/integration'
    if (await refExists(repo, `refs/heads/${branch}`)) return branch
    // Base: configured PR target if it exists locally, else the repository default branch, else HEAD.
    const candidates = []
    const prTarget = project.config?.vcs?.prTarget?.trim()
    if (prTarget) candidates.push(prTarget)
    candidates.push(await defaultBranch(repo), 'HEAD')
    let base = null
    for (const candidate of candidates) {
      if (candidate === 'HEAD') {
        if (await refExists(repo, 'HEAD')) { base = 'HEAD'; break }
      } else if (await refExists(repo, `refs/heads/${candidate}`) || await refExists(repo, `refs/remotes/origin/${candidate}`)) {
        base = (await refExists(repo, `refs/heads/${candidate}`)) ? candidate : `refs/remotes/origin/${candidate}`
        break
      }
    }
    if (!base) throw new Error('无法确定集成分支的基线：仓库没有任何提交')
    await git(repo, ['branch', branch, base])
    return branch
  }

  async function ensureIntegrationWorktree(project) {
    const repo = rootFor(project)
    const branch = await ensureIntegrationBranch(project)
    await ensureBaseExcluded(project)
    const wt = integrationPath(project)
    fs.mkdirSync(path.dirname(wt), { recursive: true })
    if (fs.existsSync(wt)) {
      try {
        const current = await currentBranchOf(wt)
        if (current === branch) {
          project.integrationWorktreePath = wt
          return { worktreePath: wt, branch }
        }
      } catch { /* fall through */ }
      throw new Error(`集成分支 worktree 路径已被占用且不是分支 ${branch}：${wt}`)
    }
    try { await git(repo, ['worktree', 'prune']) } catch { /* ignore */ }
    await git(repo, ['worktree', 'add', wt, branch])
    project.integrationWorktreePath = wt
    return { worktreePath: wt, branch }
  }

  async function ensureTaskWorktree({ project, task }) {
    const repo = rootFor(project)
    const slug = slugify(task.title)
    const taskLower = String(task.id).toLowerCase()
    const branch = task.branch || `task/${taskLower}-${slug}`
    const wt = task.worktreePath || path.join(baseFor(project), `${taskLower}-${slug}`)
    if (fs.existsSync(wt)) {
      try {
        const current = await currentBranchOf(wt)
        if (current === branch) return { worktreePath: wt, branch, created: false }
      } catch { /* fall through */ }
      throw new Error(`worktree 路径已存在且不属于分支 ${branch}：${wt}`)
    }
    await ensureIntegrationBranch(project)
    await ensureBaseExcluded(project)
    fs.mkdirSync(path.dirname(wt), { recursive: true })
    try { await git(repo, ['worktree', 'prune']) } catch { /* ignore */ }
    if (await refExists(repo, `refs/heads/${branch}`)) {
      // Reuse an existing branch (retry / rework reuse worktree & branch).
      await git(repo, ['worktree', 'add', wt, branch])
    } else {
      await git(repo, ['worktree', 'add', '-b', branch, wt, project.config.integrationBranch || 'steward/integration'])
    }
    return { worktreePath: wt, branch, created: true }
  }

  async function statusLines(wt) {
    const res = await git(wt, ['status', '--porcelain'])
    return res.stdout.split(/\r?\n/).filter(Boolean)
  }

  async function changedFiles({ project, task }) {
    const wt = task.worktreePath
    if (!wt || !fs.existsSync(wt)) return []
    const files = new Set()
    try {
      for (const line of await statusLines(wt)) {
        const p = line.slice(3).trim().replace(/^.* -> /, '')
        if (p) files.add(p.replace(/^"|"$/g, ''))
      }
    } catch { /* ignore */ }
    try {
      const branch = project.config.integrationBranch || 'steward/integration'
      if (await refExists(rootFor(project), `refs/heads/${branch}`)) {
        let base = branch
        try {
          const mb = await git(wt, ['merge-base', branch, 'HEAD'])
          base = mb.stdout.trim() || branch
        } catch { /* use branch tip */ }
        const diff = await git(wt, ['diff', '--name-only', base, 'HEAD'])
        for (const line of diff.stdout.split(/\r?\n/)) if (line.trim()) files.add(line.trim())
      }
    } catch { /* ignore */ }
    return [...files]
  }

  async function commitWorktree({ project, task, message }) {
    const wt = task.worktreePath
    if (!wt || !fs.existsSync(wt)) return { committed: false, files: [] }
    const lines = await statusLines(wt)
    if (!lines.length) return { committed: false, files: await changedFiles({ project, task }) }
    await git(wt, ['add', '-A'])
    await git(wt, ['-c', 'user.name=DSH Steward', '-c', 'user.email=steward@collab.local', '-c', 'commit.gpgsign=false', 'commit', '-m', message || `task ${task.id}`])
    return { committed: true, files: await changedFiles({ project, task }) }
  }

  async function verify({ project, task }) {
    const command = project.config?.vcs?.verifyCommand?.trim()
    if (!command) return { ok: true, output: '' }
    const wt = task.worktreePath
    if (!wt || !fs.existsSync(wt)) return { ok: false, output: '任务 worktree 不存在，无法执行校验命令' }
    try {
      const res = platform === 'win32'
        ? await run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], { cwd: wt, timeout: 10 * 60000 })
        : await run('/bin/sh', ['-c', command], { cwd: wt, timeout: 10 * 60000 })
      return { ok: true, output: `${res.stdout}\n${res.stderr}`.trim().slice(0, 4000) }
    } catch (error) {
      return { ok: false, output: outputOf(error) }
    }
  }

  async function mergeTask({ project, task }) {
    if (!task.branch) return { ok: false, conflict: false, output: '任务没有分支，无法合并' }
    const repo = rootFor(project)
    if (!(await refExists(repo, `refs/heads/${task.branch}`))) return { ok: false, conflict: false, output: `任务分支不存在：${task.branch}` }
    const integration = await ensureIntegrationWorktree(project)
    const wt = integration.worktreePath
    // Guard: never merge on top of uncommitted integration changes.
    const dirty = await statusLines(wt)
    if (dirty.length) return { ok: false, conflict: false, output: '集成分支工作区存在未提交改动，无法自动合并（请先清理）' }
    try {
      const res = await git(wt, ['merge', '--no-ff', '--no-edit', task.branch, '-m', `Merge ${task.branch} into ${integration.branch} (task ${task.id})`], 5 * 60000)
      const head = await git(wt, ['rev-parse', 'HEAD'])
      return { ok: true, conflict: false, output: `${res.stdout}\n${res.stderr}`.trim(), commit: head.stdout.trim(), integrationBranch: integration.branch, integrationWorktree: wt }
    } catch (error) {
      const text = outputOf(error)
      // Detect conflicts and abort the merge so the integration worktree stays clean.
      let conflict = false
      try {
        const unmerged = await git(wt, ['diff', '--name-only', '--diff-filter=U'])
        conflict = unmerged.stdout.trim().length > 0
      } catch { /* ignore */ }
      try { await git(wt, ['merge', '--abort']) } catch { /* ignore */ }
      return { ok: false, conflict, output: text }
    }
  }

  async function removeWorktree({ project, task }) {
    if (!task.worktreePath) return { ok: false, error: '没有 worktree 可清理' }
    try {
      // No --force: dirty worktrees are kept (never discard uncommitted work).
      await git(rootFor(project), ['worktree', 'remove', task.worktreePath], 2 * 60000)
      try { await git(rootFor(project), ['worktree', 'prune']) } catch { /* ignore */ }
      return { ok: true }
    } catch (error) {
      return { ok: false, error: outputOf(error) }
    }
  }

  async function prTarget({ project }) {
    const configured = project.config?.vcs?.prTarget?.trim()
    if (configured) return configured
    return defaultBranch(rootFor(project))
  }

  async function gh(args, cwd, timeout) {
    return run(platform === 'win32' ? 'gh.exe' : 'gh', args, { cwd, timeout })
  }

  async function openPr({ project, head, base, title, body }) {
    const repo = rootFor(project)
    try {
      await gh(['--version'], repo, 15000)
    } catch {
      return { ok: false, error: 'GitHub CLI（gh）不可用，无法创建 PR；分支与提交已保留' }
    }
    try {
      const remote = await git(repo, ['remote', 'get-url', 'origin'])
      if (!remote.stdout.trim()) return { ok: false, error: '仓库没有 origin 远端，无法创建 PR' }
    } catch {
      return { ok: false, error: '仓库没有 origin 远端，无法创建 PR' }
    }
    try {
      // Push without force (never --force).
      await git(repo, ['push', '-u', 'origin', `refs/heads/${head}:refs/heads/${head}`], 5 * 60000)
    } catch (error) {
      return { ok: false, error: `推送分支失败：${outputOf(error)}` }
    }
    try {
      const existing = await gh(['pr', 'list', '--head', head, '--base', base, '--state', 'open', '--json', 'url'], repo, 30000)
      const list = JSON.parse(existing.stdout || '[]')
      if (Array.isArray(list) && list.length && list[0].url) return { ok: true, url: list[0].url, existing: true }
    } catch { /* fall through to create */ }
    try {
      const created = await gh(['pr', 'create', '--base', base, '--head', head, '--title', title, '--body', body], repo, 60000)
      const out = `${created.stdout}\n${created.stderr}`
      const match = out.match(/https?:\/\/\S+\/pull\/\d+/)
      if (match) return { ok: true, url: match[0] }
      return { ok: true, url: out.trim().split(/\r?\n/).filter(Boolean).pop() || '' }
    } catch (error) {
      return { ok: false, error: outputOf(error) }
    }
  }

  async function prState({ project, url }) {
    try {
      const res = await gh(['pr', 'view', url, '--json', 'state'], rootFor(project), 30000)
      const parsed = JSON.parse(res.stdout || '{}')
      const state = String(parsed.state || '').toLowerCase()
      if (['open', 'merged', 'closed'].includes(state)) return state
      return undefined
    } catch {
      return undefined
    }
  }

  return {
    isRepo,
    repoRoot,
    ensureTaskWorktree,
    commitWorktree,
    changedFiles,
    verify,
    mergeTask,
    removeWorktree,
    prTarget,
    openPr,
    prState,
    // exposed for tests / diagnostics
    defaultBranch,
    ensureIntegrationWorktree,
  }
}
