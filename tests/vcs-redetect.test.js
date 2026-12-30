import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv } from './helpers.js'
import { Workbench } from '../host/engine.js'

const cleanup = env => () => fs.rmSync(env.root, { recursive: true, force: true })
const enableRepo = env => {
  env.git.isRepo = async () => true
  env.git.repoRoot = async () => env.workspaceDir
}
const readSavedProject = env => JSON.parse(fs.readFileSync(env.stateFile, 'utf8')).projects[0]

test('T-2: git init after project creation — snapshot re-detects repoRoot, allows enabling VCS and persists', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: 'P-15', workspaceDir: env.workspaceDir })
  let project = env.engine.getProject(projectId)
  assert.equal(project.repoRoot, '')
  assert.equal(project.config.vcs.enabled, false)

  enableRepo(env)
  const snap = await env.engine.snapshot({ projectId })
  assert.equal(snap.project.repoRoot, env.workspaceDir, '刷新快照后识别工作区根 Git 仓库')
  assert.equal(snap.project.config.vcs.enabled, false, '识别仓库不应自动打开 VCS 开关')
  project = env.engine.getProject(projectId)
  assert.equal(project.repoRoot, env.workspaceDir)
  assert.equal(project.events.filter(e => e.type === 'project_repo_root_detected').length, 1)
  assert.equal(readSavedProject(env).repoRoot, env.workspaceDir, 'repoRoot 识别已持久化')

  await env.engine.snapshot({ projectId })
  assert.equal(env.engine.getProject(projectId).events.filter(e => e.type === 'project_repo_root_detected').length, 1, '已识别的 repoRoot 不重复记事件')

  await env.engine.updateProject({ projectId, patch: { config: { vcs: { enabled: true, worktreeCleanup: 'onComplete' } } } })
  project = env.engine.getProject(projectId)
  assert.equal(project.config.vcs.enabled, true, '保存版本配置后可启用 VCS')
  assert.equal(project.config.vcs.worktreeCleanup, 'onComplete')
  const saved = readSavedProject(env)
  assert.equal(saved.repoRoot, env.workspaceDir)
  assert.equal(saved.config.vcs.enabled, true)
  assert.equal(saved.config.vcs.worktreeCleanup, 'onComplete')

  const reloaded = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await reloaded.init()
  const reopened = reloaded.getProject(projectId)
  assert.equal(reopened.repoRoot, env.workspaceDir, '重新加载后 repoRoot 保留')
  assert.equal(reopened.config.vcs.enabled, true, '重新加载后 VCS 启用状态保留')
})

test('T-2: updateProject directly re-detects a newly initialized repo before validating VCS enable', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: 'P-15', workspaceDir: env.workspaceDir })
  assert.equal(env.engine.getProject(projectId).repoRoot, '')
  enableRepo(env)
  await env.engine.updateProject({ projectId, patch: { config: { vcs: { enabled: true } } } })
  const project = env.engine.getProject(projectId)
  assert.equal(project.repoRoot, env.workspaceDir)
  assert.equal(project.config.vcs.enabled, true)
  assert.equal(project.events.filter(e => e.type === 'project_repo_root_detected').length, 1)
})

test('T-2: non-Git project still rejects enabling VCS and keeps repoRoot empty', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: 'P-15', workspaceDir: env.workspaceDir })
  await env.engine.snapshot({ projectId })
  await assert.rejects(
    () => env.engine.updateProject({ projectId, patch: { config: { vcs: { enabled: true } } } }),
    /非 Git 工程无法启用版本管理/,
  )
  const project = env.engine.getProject(projectId)
  assert.equal(project.repoRoot, '')
  assert.equal(project.config.vcs.enabled, false)
})
