import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { Workbench } from '../host/engine.js'
import { createEnv, createProjectWithBoxes } from './helpers.js'
import {
  GITHUB_CONFIG_DEFAULTS,
  createGithubOps,
  normalizeGithubConfigPatch,
  parseGithubRepoUrl,
  redactSecrets,
} from '../host/github.js'

const SECRET_GHP = `ghp_${'S'.repeat(30)}`
const SECRET_SK = `sk-${'T'.repeat(28)}`

function gitc(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }).trim()
}

function realExec(file, args, options = {}) {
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

function makeGhExec({ installed = true, authenticated = true, account = 'octocat', permission = 'WRITE', repoView = 'ok', repoError = 'Could not resolve to a Repository with the name octo/demo.' } = {}) {
  const calls = []
  const exec = async (file, args, options = {}) => {
    calls.push({ file, args: [...args] })
    if (/(^|[\\/])gh(\.exe)?$/i.test(file)) {
      if (args[0] === '--version') return installed ? { ok: true, code: 0, stdout: 'gh version 2.60.0\n', stderr: '' } : { ok: false, code: 'ENOENT', stdout: '', stderr: '', errorMessage: 'spawn gh ENOENT' }
      if (args[0] === 'auth' && args[1] === 'status') {
        return authenticated
          ? { ok: true, code: 0, stdout: `github.com\n  ✓ Logged in to github.com account ${account} (keyring)\n`, stderr: '' }
          : { ok: false, code: 1, stdout: '', stderr: `You are not logged into any GitHub hosts. token: ${SECRET_GHP}` }
      }
      if (args[0] === 'api' && args[1] === 'user') return { ok: true, code: 0, stdout: `${account}\n`, stderr: '' }
      if (args[0] === 'repo' && args[1] === 'view') {
        if (repoView === 'error') return { ok: false, code: 1, stdout: '', stderr: repoError }
        if (repoView === 'permission-error') return { ok: false, code: 1, stdout: '', stderr: `HTTP 403: Resource not accessible by integration (token: ${SECRET_GHP})` }
        return { ok: true, code: 0, stdout: JSON.stringify({ nameWithOwner: args[2] || 'octo/demo', viewerPermission: permission, defaultBranchRef: { name: 'main' }, isPrivate: false }), stderr: '' }
      }
      return { ok: false, code: 1, stdout: '', stderr: `unexpected gh args: ${args.join(' ')}` }
    }
    return realExec(file, args, options)
  }
  return { exec, calls }
}

function makeFixture({ remote = true, risky = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-gh-'))
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  gitc(repo, 'init', '-b', 'main')
  gitc(repo, 'config', 'user.name', 'Test')
  gitc(repo, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo, 'README.md'), '# demo\nhello\n')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'src', 'old.js'), 'export const old = true\n')
  gitc(repo, 'add', '-A')
  gitc(repo, 'commit', '-m', 'base')
  let remoteDir = ''
  if (remote) {
    remoteDir = path.join(root, 'remote.git')
    execFileSync('git', ['init', '--bare', remoteDir], { encoding: 'utf8', windowsHide: true })
    gitc(repo, 'remote', 'add', 'origin', remoteDir)
    gitc(repo, 'push', '-u', 'origin', 'main')
  }
  fs.writeFileSync(path.join(repo, 'README.md'), '# demo\nhello\nupdated\n')
  fs.writeFileSync(path.join(repo, 'src', 'feature.js'), 'export const feature = true\n')
  fs.rmSync(path.join(repo, 'src', 'old.js'))
  if (risky) {
    fs.writeFileSync(path.join(repo, '.env'), `API_KEY="${SECRET_SK}"\n`)
    fs.writeFileSync(path.join(repo, 'src', 'leak.js'), `const token = '${SECRET_GHP}'\n`)
    fs.mkdirSync(path.join(repo, 'node_modules', 'pkg'), { recursive: true })
    fs.writeFileSync(path.join(repo, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1\n')
    fs.writeFileSync(path.join(repo, 'big.bin'), Buffer.alloc(10 * 1024 * 1024 + 32, 0))
  }
  gitc(repo, 'add', '-A')
  gitc(repo, 'commit', '-m', 'feat: accepted change')
  return {
    root,
    repo,
    remoteDir,
    baseSha: remote ? gitc(repo, 'rev-parse', 'refs/remotes/origin/main') : '',
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  }
}

async function setupEngine({ fixture, config = {}, gh = {} } = {}) {
  const env = createEnv({ vcs: false })
  const ghMock = makeGhExec(gh)
  const ops = createGithubOps({ exec: ghMock.exec, now: env.now })
  env.deps.github = ops
  env.engine.github = ops
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B', 'C'], {
    gates: { startConfirmMode: 'task' },
    github: {
      repoPath: fixture.repo,
      owner: 'octo',
      repo: 'demo',
      baselineBranch: 'main',
      remote: 'origin',
      createPr: true,
      executorBoxId: 'BX-3',
      authorName: 'Octo Bot',
      authorEmail: 'bot@example.com',
      ...config,
    },
  })
  await env.engine.submitRequirement({ projectId, text: 'GitHub 发布测试需求' })
  const requirement = env.engine.getProject(projectId).requirements.at(-1)
  const addTask = async (boxId, title, status = 'done') => {
    const { taskId } = await env.engine.addManualTask({
      projectId, title, description: '发布测试', acceptanceCriteria: ['可验证'], boxId,
      priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches: [],
    })
    const task = env.engine.getProject(projectId).tasks.find(item => item.id === taskId)
    task.requirementId = requirement?.id || null
    if (status === 'done') {
      task.status = 'done'
      task.completedAt = new Date(env.now()).toISOString()
      task.currentAttempt = 1
      task.dispatchCount = 1
    } else task.status = status
    return taskId
  }
  const cleanup = () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
  return { env, engine: env.engine, ops, calls: ghMock.calls, projectId, boxes, stewardSessionId, requirement, addTask, cleanup }
}

function eventCounts(project) {
  return {
    project: project.events.length,
    task: project.tasks.reduce((sum, task) => sum + task.events.length, 0),
  }
}

test('T-15 GitHub 绑定配置：非机密字段校验、URL 解析、分支/引用护栏、凭据脱敏', () => {
  const defaults = normalizeGithubConfigPatch(null, {})
  assert.deepEqual(Object.keys(defaults).sort(), Object.keys(GITHUB_CONFIG_DEFAULTS).sort())
  assert.equal(defaults.baselineBranch, 'main')
  assert.equal(defaults.createPr, true)
  assert.equal(defaults.executorBoxId, 'BX-3')
  assert.equal(defaults.repoPath, '')

  const merged = normalizeGithubConfigPatch(defaults, {
    repoPath: 'D:/repo/dsh-collab-workbench',
    owner: 'octo', repo: 'demo', baselineBranch: 'release/main', createPr: false,
    authorName: 'Octo Bot', authorEmail: 'bot@example.com', branchPrefix: 'release',
    executorBoxId: 'BX-3', baseRef: 'HEAD~1',
  })
  assert.equal(merged.owner, 'octo')
  assert.equal(merged.repo, 'demo')
  assert.equal(merged.baselineBranch, 'release/main')
  assert.equal(merged.createPr, false)
  assert.equal(merged.authorName, 'Octo Bot')
  assert.equal(merged.authorEmail, 'bot@example.com')
  // Unknown/secret-looking fields are never persisted: there is no token field in the contract.
  const ignored = normalizeGithubConfigPatch(defaults, { token: SECRET_GHP, password: 'pw', githubToken: SECRET_GHP })
  assert.equal(JSON.stringify(ignored).includes(SECRET_GHP), false)
  assert.equal(/token|password/i.test(JSON.stringify(ignored)), false)

  assert.deepEqual(parseGithubRepoUrl('https://github.com/octo/demo'), { owner: 'octo', repo: 'demo' })
  assert.deepEqual(parseGithubRepoUrl('https://github.com/octo/demo.git'), { owner: 'octo', repo: 'demo' })
  assert.deepEqual(parseGithubRepoUrl('git@github.com:octo/demo.git'), { owner: 'octo', repo: 'demo' })
  assert.equal(parseGithubRepoUrl('https://gitlab.com/octo/demo'), null)
  assert.equal(parseGithubRepoUrl(`https://user:${SECRET_GHP}@github.com/octo/demo`), null)

  const invalidPatches = [
    [{ owner: 'octo' }, /owner 与 repo 需同时填写/],
    [{ owner: '../evil', repo: 'demo' }, /GitHub owner 不合法/],
    [{ repoPath: 'D:/repo', owner: 'octo', repo: 'demo', repoUrl: 'https://github.com/other/demo' }, /不一致/],
    [{ baselineBranch: 'main..evil' }, /不合法/],
    [{ baselineBranch: '-main' }, /不合法/],
    [{ baselineBranch: 'x y' }, /不合法/],
    [{ createPr: 'yes' }, /布尔值/],
    [{ authorEmail: 'not-an-email' }, /邮箱/],
    [{ executorBoxId: 'BX 3' }, /执行协作框/],
    [{ branchPrefix: '-publish' }, /分支前缀/],
    [{ baseRef: '--all' }, /不合法/],
    [{ repoUrl: `https://user:${SECRET_GHP}@github.com/octo/demo` }, /凭据/],
  ]
  for (const [patch, pattern] of invalidPatches) {
    assert.throws(() => normalizeGithubConfigPatch(defaults, patch), pattern, JSON.stringify(patch))
  }

  const redacted = redactSecrets(`push failed token: ${SECRET_GHP} Authorization: Bearer ${SECRET_SK}`)
  assert.equal(redacted.includes(SECRET_GHP), false)
  assert.equal(redacted.includes(SECRET_SK), false)
  assert.match(redacted, /\[REDACTED\]/)
})

test('T-15 只读连接检测：区分 gh 未安装/未登录/无权限/仓库或远端不可达/远端为空/ready，且不泄露 token', async t => {
  const fixture = makeFixture({ remote: true }); t.after(fixture.cleanup)
  const project = { workspaceDir: fixture.root }
  const baseConfig = { repoPath: fixture.repo, owner: 'octo', repo: 'demo', remote: 'origin', baselineBranch: 'main', createPr: true }
  const check = async (ghOptions = {}, configPatch = {}) => {
    const ghMock = makeGhExec(ghOptions)
    const ops = createGithubOps({ exec: ghMock.exec, now: () => Date.parse('2026-12-30T04:00:00Z') })
    return ops.checkConnection({ project, config: { ...baseConfig, ...configPatch } })
  }

  const ready = await check({})
  assert.equal(ready.status, 'ready')
  assert.equal(ready.ok, true)
  assert.equal(ready.checks.ghInstalled, true)
  assert.equal(ready.checks.ghAuthenticated, true)
  assert.equal(ready.checks.account, 'octocat')
  assert.equal(ready.checks.viewerPermission, 'WRITE')
  assert.equal(ready.checks.canPush, true)
  assert.equal(ready.checks.remoteConfigured, true)
  assert.equal(ready.checks.remoteReachable, true)
  assert.equal(ready.checks.remoteBaseLineSha, undefined)
  assert.equal(ready.checks.remoteBaselineSha, fixture.baseSha)
  assert.equal(ready.checks.diverged, true)
  assert.ok(ready.warnings.some(text => text.includes('不一致')))
  assert.equal(ready.binding.owner, 'octo')
  assert.equal(ready.binding.repo, 'demo')

  const missing = await check({ installed: false })
  assert.equal(missing.status, 'gh_missing')
  assert.equal(missing.checks.ghInstalled, false)
  assert.ok(missing.errors.some(text => text.includes('未检测到 GitHub CLI')))

  const notAuth = await check({ authenticated: false })
  assert.equal(notAuth.status, 'gh_not_authenticated')
  assert.ok(notAuth.errors.some(text => text.includes('未登录')))
  assert.equal(JSON.stringify(notAuth).includes(SECRET_GHP), false, 'gh 错误输出中的 token 必须被脱敏')

  const readOnly = await check({ permission: 'READ' })
  assert.equal(readOnly.status, 'no_permission')
  assert.equal(readOnly.checks.canPush, false)
  assert.ok(readOnly.errors.some(text => text.includes('权限不足')))

  const permissionError = await check({ repoView: 'permission-error' })
  assert.equal(permissionError.status, 'no_permission')
  assert.equal(JSON.stringify(permissionError).includes(SECRET_GHP), false)

  const notFound = await check({ repoView: 'error' })
  assert.equal(notFound.status, 'repo_unreachable')

  const noRemote = await check({}, { remote: 'nope' })
  assert.equal(noRemote.status, 'remote_not_configured')

  const notConfigured = await check({}, { repoPath: '' })
  assert.equal(notConfigured.status, 'not_configured')

  const badPath = await check({}, { repoPath: path.join(fixture.root, 'missing-repo') })
  assert.equal(badPath.status, 'invalid_binding')

  // Remote unreachable: configured remote exists locally but points somewhere that cannot be read.
  const badRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-gh-bad-'))
  t.after(() => fs.rmSync(badRoot, { recursive: true, force: true }))
  const repo2 = path.join(badRoot, 'repo'); fs.mkdirSync(repo2)
  gitc(repo2, 'init', '-b', 'main')
  gitc(repo2, 'config', 'user.name', 'Test'); gitc(repo2, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo2, 'README.md'), 'x\n'); gitc(repo2, 'add', '-A'); gitc(repo2, 'commit', '-m', 'init')
  gitc(repo2, 'remote', 'add', 'origin', path.join(badRoot, 'missing.git'))
  const unreachableGh = makeGhExec({})
  const unreachableOps = createGithubOps({ exec: unreachableGh.exec })
  const unreachable = await unreachableOps.checkConnection({ project: { workspaceDir: badRoot }, config: { ...baseConfig, repoPath: repo2 } })
  assert.equal(unreachable.status, 'remote_unreachable')
  assert.ok(unreachable.errors.some(text => text.includes('远端不可达')))

  // Empty remote: reachable but has no branches; first publish has no PR target yet.
  const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-gh-empty-'))
  t.after(() => fs.rmSync(emptyRoot, { recursive: true, force: true }))
  const repo3 = path.join(emptyRoot, 'repo'); fs.mkdirSync(repo3)
  gitc(repo3, 'init', '-b', 'main')
  gitc(repo3, 'config', 'user.name', 'Test'); gitc(repo3, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo3, 'README.md'), 'x\n'); gitc(repo3, 'add', '-A'); gitc(repo3, 'commit', '-m', 'init')
  const emptyRemote = path.join(emptyRoot, 'empty.git')
  execFileSync('git', ['init', '--bare', emptyRemote], { encoding: 'utf8', windowsHide: true })
  gitc(repo3, 'remote', 'add', 'origin', emptyRemote)
  const emptyGh = makeGhExec({})
  const emptyOps = createGithubOps({ exec: emptyGh.exec })
  const emptyResult = await emptyOps.checkConnection({ project: { workspaceDir: emptyRoot }, config: { ...baseConfig, repoPath: repo3 } })
  assert.equal(emptyResult.status, 'ready')
  assert.equal(emptyResult.checks.remoteEmpty, true)
  assert.ok(emptyResult.warnings.some(text => text.includes('远端仓库为空')))

  const combined = JSON.stringify([ready, missing, notAuth, readOnly, permissionError, notFound, noRemote, notConfigured, badPath, unreachable, emptyResult])
  assert.equal(combined.includes(SECRET_GHP), false, '任何连接检测响应都不得包含 token')
  assert.equal(combined.includes(SECRET_SK), false)
})

test('T-15 提交预览：只选已验收成果、冻结清单/diffstat/哈希、无副作用、分支与引用护栏', async t => {
  const fixture = makeFixture({ remote: true }); t.after(fixture.cleanup)
  const ctx = await setupEngine({ fixture }); t.after(ctx.cleanup)
  const { env, engine, projectId, boxes, addTask } = ctx
  const t1 = await addTask(boxes[0].boxId, '已验收任务一', 'done')
  const t2 = await addTask(boxes[1].boxId, '已验收任务二', 'done')
  const t3 = await addTask(boxes[2].boxId, '运行中任务', 'running')

  const stateBefore = fs.readFileSync(env.stateFile, 'utf8')
  const remoteBefore = gitc(fixture.remoteDir, 'for-each-ref', '--format=%(refname) %(objectname)')
  const refsBefore = gitc(fixture.repo, 'for-each-ref', '--format=%(refname) %(objectname)')

  const preview = await engine.previewGithubSubmission({ projectId })
  assert.deepEqual(preview.taskIds, [t1, t2], '默认只选择已验收任务，并按任务号排序')
  assert.equal(preview.taskIds.includes(t3), false, '运行中任务不得进入发布候选')
  assert.deepEqual(preview.requirementIds, [ctx.requirement.id])
  assert.equal(preview.target.owner, 'octo')
  assert.equal(preview.target.repo, 'demo')
  assert.equal(preview.target.baselineBranch, 'main')
  assert.equal(preview.target.createPr, true)
  assert.equal(preview.target.executorBoxId, 'BX-3')
  assert.equal(preview.target.authorName, 'Octo Bot')
  assert.equal(preview.target.authorEmail, 'bot@example.com')
  assert.equal(preview.sourceRef, 'HEAD')
  assert.equal(preview.sourceBranch, 'main')
  assert.equal(preview.sourceCommit, gitc(fixture.repo, 'rev-parse', 'HEAD'))
  assert.equal(preview.sourceTree, gitc(fixture.repo, 'rev-parse', 'HEAD^{tree}'))
  assert.equal(preview.baseKind, 'remote_tracking')
  assert.equal(preview.baseRef, 'refs/remotes/origin/main')
  assert.equal(preview.baseCommit, fixture.baseSha)
  assert.match(preview.branchName, /^publish\/[0-9a-f]{8}-[0-9a-f]{6}$/)
  assert.notEqual(preview.branchName, 'main')
  assert.equal(preview.proposedBranch, preview.branchName)
  assert.ok(preview.protectedBranches.includes('main'))
  assert.ok(preview.protectedBranches.includes('master'))
  assert.equal(preview.blocked, false)
  assert.equal(preview.canConfirm, true)
  assert.ok(preview.guardrails.newBranchOnly)
  assert.equal(preview.guardrails.forcePushAllowed, false)
  assert.equal(preview.guardrails.branchDeletionAllowed, false)
  assert.equal(preview.guardrails.externalWritesAllowed, false)
  assert.equal(preview.guardrails.writeCapable, false)
  assert.equal(preview.guardrails.executorBoxId, 'BX-3')

  assert.equal(preview.diffstat.filesChanged, 3)
  assert.ok(preview.diffstat.additions >= 2)
  assert.equal(preview.diffstat.deletions, 1)
  const byPath = new Map(preview.files.map(file => [file.path, file]))
  assert.equal(byPath.get('README.md').status, 'M')
  assert.equal(byPath.get('src/feature.js').status, 'A')
  assert.equal(byPath.get('src/old.js').status, 'D')
  assert.ok(byPath.get('src/feature.js').additions >= 1)
  assert.equal(byPath.get('src/old.js').deletions, 1)
  assert.match(preview.commitMessage, /T-1/)
  assert.match(preview.commitMessage, /T-2/)
  assert.match(preview.commitMessage, new RegExp(ctx.requirement.id))
  assert.ok(preview.commitMessage.includes('已验收任务一'))
  assert.ok(preview.previewHash.length === 64)
  assert.equal(preview.previewHash, preview.manifestHash)

  // Preview is repeatable and side-effect free (state file, refs and remote unchanged).
  const previewAgain = await engine.previewGithubSubmission({ projectId })
  assert.equal(previewAgain.manifestHash, preview.manifestHash)
  assert.deepEqual(previewAgain.files, preview.files)
  assert.deepEqual(previewAgain.diffstat, preview.diffstat)
  assert.equal(previewAgain.commitMessage, preview.commitMessage)
  assert.equal(fs.readFileSync(env.stateFile, 'utf8'), stateBefore)
  assert.equal(gitc(fixture.remoteDir, 'for-each-ref', '--format=%(refname) %(objectname)'), remoteBefore)
  assert.equal(gitc(fixture.repo, 'for-each-ref', '--format=%(refname) %(objectname)'), refsBefore)
  assert.equal((env.engine.getProject(projectId).githubSubmissions || []).length, 0)

  // Only accepted (done) tasks may be selected; running/unaccepted tasks are rejected readably.
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, taskIds: [t3] }), /尚未验收.*running/)
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, taskIds: ['T-999'] }), /任务不存在/)
  const projectForGuard = env.engine.getProject(projectId)
  const runningTask = projectForGuard.tasks.find(task => task.id === t3)
  runningTask.branch = 'task/running-guard'
  gitc(fixture.repo, 'branch', 'task/running-guard', 'HEAD')
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, taskIds: [t1], sourceRef: 'task/running-guard' }), /尚未验收/)
  gitc(fixture.repo, 'branch', '-D', 'task/running-guard')

  // Custom editable commit message / branch name change the frozen hash; protected branch & injection are rejected.
  const custom = await engine.previewGithubSubmission({ projectId, commitMessage: 'docs: custom release message', branchName: 'publish/custom-1' })
  assert.equal(custom.commitMessage, 'docs: custom release message')
  assert.equal(custom.branchName, 'publish/custom-1')
  assert.notEqual(custom.manifestHash, preview.manifestHash)
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, branchName: 'main' }), /受保护分支/)
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, branchName: 'master' }), /受保护分支/)
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, branchName: '../main' }), /不合法/)
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, branchName: '-evil' }), /不合法/)
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, sourceRef: '--all' }), /不合法/)
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, sourceRef: 'HEAD; rm -rf /' }), /不合法/)
  await assert.rejects(() => engine.previewGithubSubmission({ projectId, baseRef: '--all' }), /不合法/)
  const redactedMessage = await engine.previewGithubSubmission({ projectId, commitMessage: `release token ${SECRET_GHP}` })
  assert.equal(redactedMessage.commitMessage.includes(SECRET_GHP), false)
  assert.match(redactedMessage.commitMessage, /\[REDACTED\]/)

  // Working tree changes are excluded from the frozen commit snapshot (warning only, same commit/hash).
  fs.appendFileSync(path.join(fixture.repo, 'README.md'), 'uncommitted dirty change\n')
  const dirty = await engine.previewGithubSubmission({ projectId })
  assert.equal(dirty.workingTreeDirty, true)
  assert.ok(dirty.warnings.some(text => text.includes('未提交改动')))
  assert.equal(dirty.manifestHash, preview.manifestHash)
  gitc(fixture.repo, 'checkout', '--', 'README.md')

  // No changes between base and source => blocked, cannot confirm.
  const noChanges = await engine.previewGithubSubmission({ projectId, baseRef: 'HEAD' })
  assert.equal(noChanges.blocked, true)
  assert.equal(noChanges.canConfirm, false)
  assert.ok(noChanges.risks.some(risk => risk.code === 'no_changes' && risk.level === 'block'))

  // First publish with no remote/local base different from source: empty-base full-tree manifest with warning.
  const noRemoteFixture = makeFixture({ remote: false }); t.after(noRemoteFixture.cleanup)
  const noRemoteCtx = await setupEngine({ fixture: noRemoteFixture }); t.after(noRemoteCtx.cleanup)
  await noRemoteCtx.addTask(noRemoteCtx.boxes[0].boxId, '首次发布任务', 'done')
  const first = await noRemoteCtx.engine.previewGithubSubmission({ projectId: noRemoteCtx.projectId })
  assert.equal(first.baseKind, 'empty')
  assert.match(first.baseCommit, /^[0-9a-f]{40}$/)
  assert.ok(first.warnings.some(text => text.includes('空基线')))
  assert.ok(first.files.some(file => file.path === 'README.md' && file.status === 'A'))
  assert.ok(first.files.some(file => file.path === 'src/feature.js' && file.status === 'A'))
  assert.equal(first.canConfirm, true)
})

test('T-15 风险扫描：.env/疑似密钥/缓存/大文件阻断且不泄露内容；无副作用', async t => {
  const fixture = makeFixture({ remote: true, risky: true }); t.after(fixture.cleanup)
  const ctx = await setupEngine({ fixture }); t.after(ctx.cleanup)
  const { env, engine, projectId, boxes, addTask } = ctx
  await addTask(boxes[0].boxId, '含风险产物任务', 'done')
  const stateBefore = fs.readFileSync(env.stateFile, 'utf8')
  const preview = await engine.previewGithubSubmission({ projectId })
  assert.equal(preview.blocked, true)
  assert.equal(preview.canConfirm, false)
  const codes = new Set(preview.risks.map(risk => risk.code))
  for (const code of ['env_file', 'local_cache', 'large_file', 'suspected_secret']) assert.ok(codes.has(code), `missing risk ${code}`)
  assert.ok(preview.risks.some(risk => risk.level === 'block'))
  const previewJson = JSON.stringify(preview)
  assert.equal(previewJson.includes(SECRET_GHP), false, '风险信息绝不能回显密钥原文')
  assert.equal(previewJson.includes(SECRET_SK), false, '风险信息绝不能回显密钥原文')
  assert.equal(fs.readFileSync(env.stateFile, 'utf8'), stateBefore, '预览不写状态')
  await assert.rejects(() => engine.createGithubSubmission({ projectId, previewHash: preview.previewHash }), /阻断风险/)
  assert.equal((env.engine.getProject(projectId).githubSubmissions || []).length, 0)
  assert.equal(fs.readFileSync(env.stateFile, 'utf8').includes(SECRET_GHP), false)
  assert.equal(fs.readFileSync(env.stateFile, 'utf8').includes(SECRET_SK), false)
})

test('T-15 发布单状态机：唯一持久/幂等、BX-3 领取与回报、PR/失败/重试/取消、审计、重启持久化、无外网写入', async t => {
  const fixture = makeFixture({ remote: true }); t.after(fixture.cleanup)
  const ctx = await setupEngine({ fixture }); t.after(ctx.cleanup)
  const { env, engine, projectId, boxes, addTask, calls } = ctx
  const t1 = await addTask(boxes[0].boxId, '发布任务一', 'done')
  const t2 = await addTask(boxes[1].boxId, '发布任务二', 'done')
  const remoteBefore = gitc(fixture.remoteDir, 'for-each-ref', '--format=%(refname) %(objectname)')
  const refsBefore = gitc(fixture.repo, 'for-each-ref', '--format=%(refname) %(objectname)')
  const preview = await engine.previewGithubSubmission({ projectId })
  assert.equal(preview.taskIds.length, 2)

  await assert.rejects(() => engine.createGithubSubmission({ projectId, previewHash: '' }), /缺少 previewHash/)
  await assert.rejects(() => engine.createGithubSubmission({ projectId, previewHash: '0'.repeat(64) }), /预览已过期/)

  const created = await engine.createGithubSubmission({ projectId, previewHash: preview.previewHash })
  assert.equal(created.created, true)
  assert.equal(created.idempotent, false)
  const submission = created.submission
  assert.equal(submission.id, 'SUB-1')
  assert.equal(submission.status, 'pending')
  assert.equal(submission.statusLabel, '待执行')
  assert.equal(submission.manifestHash, preview.previewHash)
  assert.equal(submission.branchName, preview.branchName)
  assert.equal(submission.taskIds.length, 2)
  assert.equal(submission.executorBoxId, 'BX-3')
  assert.equal(submission.manifest.files.length, preview.files.length)
  assert.equal(submission.manifest.diffstat.filesChanged, preview.diffstat.filesChanged)
  assert.equal(submission.authorName, 'Octo Bot')
  assert.equal(submission.authorEmail, 'bot@example.com')
  let project = engine.getProject(projectId)
  assert.ok(project.events.some(event => event.type === 'github_submission_created' && event.payload?.submissionId === 'SUB-1'))
  for (const taskId of [t1, t2]) {
    const task = project.tasks.find(item => item.id === taskId)
    assert.ok(task.events.some(event => event.type === 'github_submission_created' && event.payload?.submissionId === 'SUB-1'), '任务审计事件应写入')
  }
  assert.equal(fs.readFileSync(env.stateFile, 'utf8').includes('"id": "SUB-1"'), true)
  const countsAfterCreate = eventCounts(project)

  const duplicate = await engine.createGithubSubmission({ projectId, previewHash: preview.previewHash })
  assert.equal(duplicate.idempotent, true)
  assert.equal(duplicate.created, false)
  assert.equal(duplicate.submission.id, 'SUB-1')
  project = engine.getProject(projectId)
  assert.equal(project.githubSubmissions.length, 1)
  assert.deepEqual(eventCounts(project), countsAfterCreate, '幂等重复不新增提交记录或事件')

  const bx1Session = boxes[0].sessionId
  const bx3Session = boxes[2].sessionId
  await assert.rejects(() => engine.claimGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-1' }), /仅发布执行者/)
  await assert.rejects(() => engine.toolGithubSubmission({ sessionId: bx1Session, action: 'list' }), /仅发布执行者/)
  const claimed = await engine.claimGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3' })
  assert.equal(claimed.submission.status, 'executing')
  assert.equal(claimed.submission.execution.attempt, 1)
  assert.equal(claimed.submission.execution.claimedByBoxId, 'BX-3')
  assert.equal(claimed.submission.execution.startedAt !== null, true)
  const claimedAgain = await engine.claimGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3' })
  assert.equal(claimedAgain.idempotent, true)
  const list = await engine.toolGithubSubmission({ sessionId: bx3Session, action: 'list' })
  assert.equal(list.ok, true)
  assert.match(list.note, /共有 1 条发布单/)
  assert.ok(JSON.parse(list.detail)[0].id === 'SUB-1')

  await assert.rejects(() => engine.reportGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-1', status: 'pushed', branch: submission.branchName, commitSha: 'a'.repeat(40) }), /仅发布执行者/)
  await assert.rejects(() => engine.reportGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pushed', branch: 'main', commitSha: 'a'.repeat(40) }), /受保护分支/)
  await assert.rejects(() => engine.reportGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pushed', branch: 'publish/other', commitSha: 'a'.repeat(40) }), /不一致/)
  await assert.rejects(() => engine.reportGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pushed', branch: submission.branchName, commitSha: 'abc' }), /commit SHA 不合法/)
  await assert.rejects(() => engine.reportGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pr_created', branch: submission.branchName, commitSha: 'a'.repeat(40), prUrl: 'https://github.com/octo/demo/pull/7' }), /必须先回报已推送/)
  await assert.rejects(() => engine.reportGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pr_created', branch: submission.branchName, commitSha: 'a'.repeat(40), prUrl: 'javascript:alert(1)' }), /PR 链接不合法/)

  const commitSha = 'a'.repeat(40)
  const pushed = await engine.reportGithubSubmission({
    projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pushed', branch: submission.branchName, commitSha,
    prError: 'PR not created yet: simulated transient error',
    logs: ['pushed to new branch', `token: ${SECRET_GHP}`, `Authorization: Bearer ${SECRET_SK}`],
  })
  assert.equal(pushed.submission.status, 'pushed')
  assert.equal(pushed.submission.statusLabel, '已推送')
  assert.equal(pushed.submission.execution.commitSha, commitSha)
  assert.equal(pushed.submission.execution.branch, submission.branchName)
  assert.equal(pushed.submission.execution.pushedAt !== null, true)
  assert.equal(pushed.submission.execution.prError, 'PR not created yet: simulated transient error')
  assert.equal(pushed.submission.execution.logs.join('\n').includes(SECRET_GHP), false, '回报日志中的 token 必须脱敏')
  assert.equal(pushed.submission.execution.logs.join('\n').includes(SECRET_SK), false)
  assert.equal(JSON.stringify(pushed.submission).includes(SECRET_GHP), false)
  assert.ok(engine.getProject(projectId).events.some(event => event.type === 'github_submission_pushed' && event.payload?.commitSha === commitSha))

  const pushedAgain = await engine.reportGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pushed', branch: submission.branchName, commitSha })
  assert.equal(pushedAgain.idempotent, true)

  const prReport = await engine.reportGithubSubmission({
    projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pr_created', branch: submission.branchName, commitSha,
    prUrl: 'https://github.com/octo/demo/pull/7', logs: ['PR created'],
  })
  assert.equal(prReport.submission.status, 'pr_created')
  assert.equal(prReport.submission.statusLabel, 'PR 已创建')
  assert.equal(prReport.submission.execution.prUrl, 'https://github.com/octo/demo/pull/7')
  assert.equal(prReport.submission.execution.prCreatedAt !== null, true)
  assert.equal(prReport.submission.execution.prError, '')
  const prAgain = await engine.reportGithubSubmission({ projectId, submissionId: 'SUB-1', boxId: 'BX-3', status: 'pr_created', branch: submission.branchName, commitSha, prUrl: 'https://github.com/octo/demo/pull/7' })
  assert.equal(prAgain.idempotent, true)
  const detail = await engine.getGithubSubmission({ projectId, submissionId: 'SUB-1' })
  assert.equal(detail.submission.status, 'pr_created')
  assert.equal(detail.submission.execution.commitSha, commitSha)
  assert.equal(detail.submission.execution.prUrl, 'https://github.com/octo/demo/pull/7')
  assert.ok(engine.getProject(projectId).events.some(event => event.type === 'github_submission_pr_created'))
  assert.ok(engine.getProject(projectId).tasks.find(task => task.id === t1).events.some(event => event.type === 'github_submission_pr_created'))

  // Same preview after success is idempotent, no duplicate valid request is created.
  const duplicate2 = await engine.createGithubSubmission({ projectId, previewHash: preview.previewHash })
  assert.equal(duplicate2.idempotent, true)
  assert.equal(duplicate2.submission.id, 'SUB-1')

  // A different preview (edited commit message) is a different frozen manifest; related submission info is surfaced.
  const preview2 = await engine.previewGithubSubmission({ projectId, commitMessage: 'chore: second publish order' })
  assert.equal(preview2.hasActiveOrSuccessfulSubmission, true)
  assert.ok(preview2.relatedSubmissions.some(item => item.id === 'SUB-1'))
  const created2 = await engine.createGithubSubmission({ projectId, previewHash: preview2.previewHash, commitMessage: 'chore: second publish order' })
  assert.equal(created2.created, true)
  assert.equal(created2.submission.id, 'SUB-2')
  assert.equal(created2.submission.status, 'pending')
  const cancelled = await engine.cancelGithubSubmission({ projectId, submissionId: 'SUB-2', reason: 'user changed mind' })
  assert.equal(cancelled.submission.status, 'cancelled')
  assert.equal(cancelled.submission.statusLabel, '已取消')
  const cancelledAgain = await engine.cancelGithubSubmission({ projectId, submissionId: 'SUB-2' })
  assert.equal(cancelledAgain.idempotent, true)
  await assert.rejects(() => engine.claimGithubSubmission({ projectId, submissionId: 'SUB-2', boxId: 'BX-3' }), /不能领取/)
  await assert.rejects(() => engine.retryGithubSubmission({ projectId, submissionId: 'SUB-2' }), /只有失败/)
  const recreated = await engine.createGithubSubmission({ projectId, previewHash: preview2.previewHash, commitMessage: 'chore: second publish order' })
  assert.equal(recreated.created, true)
  assert.equal(recreated.submission.id, 'SUB-3')
  assert.equal(recreated.submission.status, 'pending')

  // Failed -> retry -> claim again -> pushed; error/logs are persisted redacted and state survives reload.
  const preview3 = await engine.previewGithubSubmission({ projectId, commitMessage: 'chore: failure and retry' })
  const created3 = await engine.createGithubSubmission({ projectId, previewHash: preview3.previewHash, commitMessage: 'chore: failure and retry' })
  const failedId = created3.submission.id
  await engine.claimGithubSubmission({ projectId, submissionId: failedId, boxId: 'BX-3' })
  const failed = await engine.reportGithubSubmission({ projectId, submissionId: failedId, boxId: 'BX-3', status: 'failed', error: `push rejected by protected branch (token ${SECRET_GHP})`, logs: [`remote: error ${SECRET_GHP}`] })
  assert.equal(failed.submission.status, 'failed')
  assert.equal(failed.submission.execution.error.includes(SECRET_GHP), false)
  assert.equal(JSON.stringify(failed.submission).includes(SECRET_GHP), false)
  assert.equal(fs.readFileSync(env.stateFile, 'utf8').includes(SECRET_GHP), false)
  assert.ok(engine.getProject(projectId).events.some(event => event.type === 'github_submission_failed' && event.payload?.submissionId === failedId))
  const retried = await engine.retryGithubSubmission({ projectId, submissionId: failedId })
  assert.equal(retried.submission.status, 'pending')
  assert.equal(retried.submission.retryCount, 1)
  assert.equal(retried.submission.execution.error, '')
  const claimedAgain2 = await engine.claimGithubSubmission({ projectId, submissionId: failedId, boxId: 'BX-3' })
  assert.equal(claimedAgain2.submission.status, 'executing')
  assert.equal(claimedAgain2.submission.execution.attempt, 2)
  const retriedPush = await engine.reportGithubSubmission({ projectId, submissionId: failedId, boxId: 'BX-3', status: 'pushed', branch: claimedAgain2.submission.branchName, commitSha: 'b'.repeat(40) })
  assert.equal(retriedPush.submission.status, 'pushed')

  // Persistence across a fresh Workbench instance (restart/reload).
  const engine2 = new Workbench({ deps: { ...env.deps, github: ctx.ops }, stateFile: env.stateFile })
  await engine2.init()
  const persisted = await engine2.getGithubSubmission({ projectId, submissionId: 'SUB-1' })
  assert.equal(persisted.submission.status, 'pr_created')
  assert.equal(persisted.submission.execution.commitSha, commitSha)
  const persistedFailed = await engine2.getGithubSubmission({ projectId, submissionId: failedId })
  assert.equal(persistedFailed.submission.status, 'pushed')
  assert.equal(persistedFailed.submission.execution.attempt, 2)
  assert.equal(persistedFailed.submission.retryCount, 1)

  // BX-3 can claim/report through the host tool; other boxes are rejected.
  const preview4 = await engine2.previewGithubSubmission({ projectId, commitMessage: 'chore: tool report' })
  const created4 = await engine2.createGithubSubmission({ projectId, previewHash: preview4.previewHash, commitMessage: 'chore: tool report' })
  const toolClaim = await engine2.toolGithubSubmission({ sessionId: bx3Session, action: 'claim', submissionId: created4.submission.id })
  assert.equal(toolClaim.ok, true)
  assert.equal(toolClaim.status, 'executing')
  const toolReport = await engine2.toolGithubSubmission({ sessionId: bx3Session, action: 'report', submissionId: created4.submission.id, status: 'failed', error: `simulated failure token ${SECRET_GHP}`, logs: [SECRET_GHP] })
  assert.equal(toolReport.status, 'failed')
  assert.equal(toolReport.detail.includes(SECRET_GHP), false)
  await assert.rejects(() => engine2.toolGithubSubmission({ sessionId: bx1Session, action: 'get', submissionId: 'SUB-1' }), /仅发布执行者/)

  // The host layer never performed external writes: refs/remote stay untouched and no write command was invoked.
  assert.equal(gitc(fixture.remoteDir, 'for-each-ref', '--format=%(refname) %(objectname)'), remoteBefore)
  assert.equal(gitc(fixture.repo, 'for-each-ref', '--format=%(refname) %(objectname)'), refsBefore)
  const invoked = calls.map(call => `${path.basename(call.file)} ${call.args.join(' ')}`).join('\n')
  assert.equal(/\bpush\b/.test(invoked), false, 'host 支撑层不得调用 git push')
  assert.equal(/\bpr\s+create\b/.test(invoked), false, 'host 支撑层不得调用 gh pr create')
  assert.equal(/--force\b/.test(invoked), false, 'host 支撑层不得使用 --force')
  assert.equal(/\bbranch\s+-D\b/.test(invoked), false, 'host 支撑层不得删除分支')
  const source = fs.readFileSync(new URL('../host/github.js', import.meta.url), 'utf8')
  assert.ok(source.includes('NO external write operations'))
  assert.equal(source.includes("'push'"), false)
  assert.equal(source.includes("'pr', 'create'"), false)
})
