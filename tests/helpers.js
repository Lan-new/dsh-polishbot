import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Workbench, slugify } from '../host/engine.js'

/** Deterministic engine environment with fake sessions, dispatcher and git port. */
export function createEnv({ vcs = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-test-'))
  const workspaceDir = path.join(root, 'project')
  fs.mkdirSync(workspaceDir, { recursive: true })
  let now = Date.parse('2026-12-25T10:00:00Z')
  let stewardCounter = 0
  let prCounter = 0
  const env = {
    root,
    workspaceDir,
    stateFile: path.join(root, 'state.json'),
    now: () => now,
    advance(ms) { now += ms },
    sessions: new Map(),
    running: new Set(),
    dispatches: [],
    cancelled: [],
    transcripts: new Map(),
    gitState: { conflict: false, verifyOk: true, prAvailable: true, prCount: 0, merged: [], removed: [], worktrees: new Map() },
  }
  env.git = {
    async isRepo() { return vcs },
    async repoRoot() { return vcs ? workspaceDir : null },
    async ensureTaskWorktree({ project, task }) {
      const slug = slugify(task.title)
      const branch = task.branch || `task/${task.id.toLowerCase()}-${slug}`
      const wt = task.worktreePath || path.join(root, 'worktrees', project.id, `${task.id.toLowerCase()}-${slug}`)
      env.gitState.worktrees.set(task.id, { path: wt, branch })
      return { worktreePath: wt, branch, created: !task.worktreePath }
    },
    async commitWorktree() { return { committed: true, files: ['src/a.js'] } },
    async changedFiles() { return ['src/a.js'] },
    async verify() { return env.gitState.verifyOk ? { ok: true, output: 'ok' } : { ok: false, output: 'verify failed' } },
    async mergeTask({ task }) {
      if (env.gitState.conflict) return { ok: false, conflict: true, output: 'CONFLICT' }
      env.gitState.merged.push(task.id)
      return { ok: true, conflict: false, output: 'merged', commit: `sha-${task.id}` }
    },
    async removeWorktree({ task }) { env.gitState.removed.push(task.id); return { ok: true } },
    async prTarget() { return 'main' },
    async openPr() {
      if (!env.gitState.prAvailable) return { ok: false, error: 'gh unavailable' }
      prCounter += 1
      env.gitState.prCount = (env.gitState.prCount || 0) + 1
      return { ok: true, url: `https://example.test/pull/${prCounter}` }
    },
    async prState() { return undefined },
  }
  env.deps = {
    now: env.now,
    sessionExists: async id => env.sessions.has(id),
    sessionInfo: async sessionId => {
      const s = env.sessions.get(sessionId)
      return s ? { exists: true, cwd: s.cwd, agentPreset: s.preset || '' } : { exists: false, cwd: '', agentPreset: '' }
    },
    agentStatus: sessionId => env.running.has(sessionId) ? 'running' : 'idle',
    createStewardSession: async ({ workspaceDir: dir }) => {
      stewardCounter += 1
      const id = `session-steward-${stewardCounter}`
      env.sessions.set(id, { cwd: dir, preset: 'collab-steward' })
      return { sessionId: id, workspaceId: 'ws-1' }
    },
    dispatch: async ({ projectId, sessionId, prompt, role, attachments = [] }) => {
      env.dispatches.push({ projectId, sessionId, prompt, role, attachments: Array.isArray(attachments) ? attachments : [], at: env.now() })
      env.running.add(sessionId)
      return { ok: true, expertName: role === 'steward' ? '协作管家' : '系统主体构建工程专家' }
    },
    cancelAgent: async sessionId => { env.cancelled.push(sessionId) },
    readTranscript: async sessionId => (env.transcripts.get(sessionId) || []).map((m, index) => ({ ...m, seq: index, at: now })),
    git: env.git,
  }
  env.engine = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  return env
}

export async function createProjectWithBoxes(env, boxNames = ['服务器联网部署', '系统主体构建工程'], config = {}) {
  await env.engine.init()
  const { projectId } = await env.engine.createProject({ name: '方案 AI 审核系统', workspaceDir: env.workspaceDir, config })
  const project = env.engine.getProject(projectId)
  const stewardSessionId = project.stewardSessionId
  const boxes = []
  for (let i = 0; i < boxNames.length; i += 1) {
    const sessionId = `session-box-${i + 1}`
    env.sessions.set(sessionId, { cwd: env.workspaceDir, preset: `expert-${i + 1}` })
    const { boxId } = await env.engine.bindBox({
      projectId,
      sessionId,
      name: boxNames[i],
      responsibilities: `${boxNames[i]}相关开发`,
      scopePaths: ['src'],
    })
    await env.engine.updateBox({ projectId, boxId, patch: { stewardControllable: true } })
    boxes.push({ boxId, sessionId, name: boxNames[i] })
  }
  return { projectId, stewardSessionId, boxes }
}

export function planTask(overrides = {}) {
  return {
    title: '任务',
    description: '描述',
    acceptanceCriteria: ['验证通过'],
    boxId: 'BX-1',
    dependencies: [],
    priority: 'P1',
    tags: [],
    deadline: null,
    milestone: null,
    ...overrides,
  }
}

export function lastDispatch(env, role = 'box') {
  return [...env.dispatches].reverse().find(d => d.role === role)
}
