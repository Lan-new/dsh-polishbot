import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createGitOps } from '../host/git.js'

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }).trim()
}

function makeRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-git-'))
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  git(repo, 'init', '-b', 'main')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo, 'README.md'), 'hello\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-m', 'init')
  const worktreeBase = path.join(root, 'wt')
  const project = {
    id: 'P-1',
    repoRoot: repo,
    workspaceDir: repo,
    config: {
      integrationBranch: 'steward/integration',
      vcs: { enabled: true, prTarget: '', prStrategy: 'perRequirement', verifyCommand: '', worktreeCleanup: 'keep', worktreeBaseDir: worktreeBase },
    },
  }
  const ops = createGitOps({ worktreesRoot: () => worktreeBase })
  return { root, repo, worktreeBase, project, ops, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }
}

test('git port: worktree 创建、提交、合并互不干扰主工作区；清理只删 worktree 保留分支', async t => {
  const env = makeRepo(); t.after(env.cleanup)
  const { repo, worktreeBase, project, ops } = env
  assert.equal(await ops.isRepo(repo), true)
  assert.equal(path.basename(await ops.repoRoot(repo)), 'repo')
  assert.equal(path.isAbsolute(await ops.repoRoot(repo)), true)
  assert.equal(await ops.defaultBranch(repo), 'main')

  const task = { id: 'T-1', title: 'Fix login bug', branch: '', worktreePath: '' }
  const created = await ops.ensureTaskWorktree({ project, task })
  task.branch = created.branch
  task.worktreePath = created.worktreePath
  assert.equal(created.branch, 'task/t-1-fix-login-bug')
  assert.equal(created.worktreePath, path.join(worktreeBase, 't-1-fix-login-bug'))
  assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', '主工作区分支不被切换')
  assert.equal(git(repo, 'rev-parse', '--verify', 'refs/heads/steward/integration').length > 0, true)
  assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main')

  fs.writeFileSync(path.join(task.worktreePath, 'login.js'), 'export const ok = true\n')
  const commit = await ops.commitWorktree({ project, task, message: 'task T-1' })
  assert.equal(commit.committed, true)
  assert.ok(commit.files.includes('login.js'))
  assert.equal(git(task.worktreePath, 'status', '--porcelain'), '', '提交后 worktree 干净')
  const files = await ops.changedFiles({ project, task })
  assert.ok(files.includes('login.js'))
  assert.equal(files.includes('README.md'), false, '变更文件只列任务改动')

  // Verification command runs inside the task worktree.
  project.config.vcs.verifyCommand = 'echo ok'
  let verify = await ops.verify({ project, task })
  assert.equal(verify.ok, true)
  project.config.vcs.verifyCommand = 'node --bad-option'
  verify = await ops.verify({ project, task })
  assert.equal(verify.ok, false)
  assert.match(verify.output, /bad option/)
  project.config.vcs.verifyCommand = ''

  const merged = await ops.mergeTask({ project, task })
  assert.equal(merged.ok, true, merged.output)
  assert.equal(merged.conflict, false)
  assert.equal(fs.existsSync(path.join(project.integrationWorktreePath, 'login.js')), true, '成果已进入集成分支')
  assert.equal(fs.existsSync(path.join(repo, 'login.js')), false, '主工作区不被合并操作改动')
  assert.equal(git(repo, 'rev-parse', 'steward/integration'), merged.commit)
  assert.equal(git(repo, 'merge-base', '--is-ancestor', task.branch, 'steward/integration').length >= 0, true)

  // Cleanup removes only the worktree; the branch and its commit remain.
  const removed = await ops.removeWorktree({ project, task })
  assert.equal(removed.ok, true, removed.error)
  assert.equal(fs.existsSync(task.worktreePath), false)
  assert.equal(git(repo, 'rev-parse', '--verify', 'refs/heads/task/t-1-fix-login-bug').length > 0, true, '清理不删除分支')
  assert.equal(git(repo, 'show', 'task/t-1-fix-login-bug:login.js'), 'export const ok = true')
})

test('git port: 重试/打回复用既有分支；合并冲突自动中止并保留提交与分支', async t => {
  const env = makeRepo(); t.after(env.cleanup)
  const { repo, project, ops } = env
  const t1 = { id: 'T-1', title: 'Task one', branch: '', worktreePath: '' }
  const t2 = { id: 'T-2', title: 'Task two', branch: '', worktreePath: '' }
  const w1 = await ops.ensureTaskWorktree({ project, task: t1 }); t1.branch = w1.branch; t1.worktreePath = w1.worktreePath
  const w2 = await ops.ensureTaskWorktree({ project, task: t2 }); t2.branch = w2.branch; t2.worktreePath = w2.worktreePath
  // Second call reuses the existing worktree/branch.
  const again = await ops.ensureTaskWorktree({ project, task: t1 })
  assert.equal(again.created, false)
  assert.equal(again.branch, t1.branch)
  assert.equal(again.worktreePath, t1.worktreePath)

  // Both branches change the same file differently → conflict on the second merge.
  fs.writeFileSync(path.join(t1.worktreePath, 'shared.txt'), 'from task one\n')
  await ops.commitWorktree({ project, task: t1, message: 'one' })
  fs.writeFileSync(path.join(t2.worktreePath, 'shared.txt'), 'from task two\n')
  await ops.commitWorktree({ project, task: t2, message: 'two' })

  const m1 = await ops.mergeTask({ project, task: t1 })
  assert.equal(m1.ok, true, m1.output)
  const m2 = await ops.mergeTask({ project, task: t2 })
  assert.equal(m2.ok, false)
  assert.equal(m2.conflict, true, m2.output)
  // Integration worktree is clean after abort; conflicts did not discard task commits.
  assert.equal(git(project.integrationWorktreePath, 'status', '--porcelain'), '')
  assert.equal(git(repo, 'show', 'task/t-2-task-two:shared.txt'), 'from task two')
  assert.equal(fs.readFileSync(path.join(project.integrationWorktreePath, 'shared.txt'), 'utf8').trim(), 'from task one')

  // Dirty task worktree is not force-removed.
  fs.writeFileSync(path.join(t2.worktreePath, 'dirty.txt'), 'uncommitted\n')
  const dirtyRemove = await ops.removeWorktree({ project, task: t2 })
  assert.equal(dirtyRemove.ok, false)
  assert.equal(fs.existsSync(t2.worktreePath), true)
})

test('git port: 非 Git 目录识别与无远端/gh 时 PR 失败但不抛异常', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-nogit-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const ops = createGitOps()
  assert.equal(await ops.isRepo(dir), false)
  assert.equal(await ops.repoRoot(dir), null)
  const env = makeRepo(); t.after(env.cleanup)
  const res = await env.ops.openPr({ project: env.project, head: 'steward/integration', base: 'main', title: 'x', body: 'y' })
  assert.equal(res.ok, false)
  assert.match(res.error, /gh|origin|远端|PR/)
})
