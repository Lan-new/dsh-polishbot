import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../host/index.js'
import { TINY_PNG, TINY_JPEG, makePng } from './avatar-fixtures.js'

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }).trim()
}

const ALLOWED_SCHEMA_KEYS = new Set(['type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'description', 'title', 'default'])

function assertSupportedSchema(schema, where) {
  assert.equal(typeof schema, 'object', `${where}: schema must be an object`)
  for (const key of Object.keys(schema)) assert.ok(ALLOWED_SCHEMA_KEYS.has(key), `${where}: unsupported schema keyword ${key}`)
  if (schema.properties) for (const [k, v] of Object.entries(schema.properties)) assertSupportedSchema(v, `${where}.${k}`)
  if (schema.items) assertSupportedSchema(schema.items, `${where}[]`)
  if (schema.oneOf) schema.oneOf.forEach((s, i) => assertSupportedSchema(s, `${where}.oneOf[${i}]`))
}

function createFakeDsh(root) {
  const sessions = new Map()
  const agents = new Map()
  const listeners = new Map()
  const agentTools = new Map()
  const agentSections = new Map()
  const prompts = []
  const modelSelections = []
  const permissionSets = []
  const expertSwitches = []
  const expertClears = []
  const expertState = new Map()
  const routes = new Map()
  const disposers = []
  const workspaces = []
  const pendingRemoteEvents = []
  const attachmentFiles = new Map()
  const attachmentImages = new Map()
  const flags = { gateway: true, imageInput: true }
  let sessionCounter = 0
  let wsCounter = 0

  const fire = (event, payload) => {
    for (const handler of [...(listeners.get(event) || [])]) handler(payload)
  }
  const addSession = (id, cwd, preset = 'expert-a') => {
    const session = {
      id, header: { id, cwd, agentPreset: preset }, events: [], snapshotEvents: () => session.events,
      requestHeader: () => ({ config: { provider: 'deepseek-official', model: 'deepseek-flash' } }),
    }
    sessions.set(id, session)
    return session
  }
  const ensureAgent = (sessionId) => {
    if (agents.has(sessionId)) return agents.get(sessionId)
    const session = sessions.get(sessionId)
    if (!session) throw new Error(`fake: unknown session ${sessionId}`)
    const tools = new Map()
    const sections = new Map()
    agentTools.set(sessionId, tools)
    agentSections.set(sessionId, sections)
    const agent = {
      id: sessionId,
      session,
      status: 'idle',
      ctx: {
        tools: {
          register(definition) {
            assert.equal(typeof definition.name, 'string')
            assert.equal(typeof definition.description, 'string')
            assert.equal(typeof definition.execute, 'function')
            assert.equal(typeof definition.output?.render, 'function')
            assertSupportedSchema(definition.parameters, `${definition.name}.parameters`)
            assertSupportedSchema(definition.output.schema, `${definition.name}.output`)
            if (tools.has(definition.name)) throw new Error(`duplicate tool ${definition.name}`)
            tools.set(definition.name, definition)
            return () => { tools.delete(definition.name) }
          },
        },
        systemPrompt: {
          section(section) {
            assert.equal(typeof section.name, 'string')
            assert.equal(typeof section.order, 'number')
            sections.set(section.name, section)
            return () => { sections.delete(section.name) }
          },
        },
      },
      model: { select(selection) { modelSelections.push({ sessionId, ...selection }) } },
      options: { provider: 'deepseek-official', model: 'deepseek-flash' },
      cancel() {},
    }
    agents.set(sessionId, agent)
    fire('agent/created', { agent, source: 'resume' })
    return agent
  }

  const sessionController = {
    async create(request) {
      const workspace = request.workspaceId ? workspaces.find(w => w.id === request.workspaceId) : null
      const cwd = workspace?.path || request.cwd
      sessionCounter += 1
      const sessionId = `session-fake-${sessionCounter}`
      addSession(sessionId, cwd, request.agentPreset || 'standard')
      if (workspace) workspace.sessionIds.push(sessionId)
      ensureAgent(sessionId)
      return { sessionId, agentPreset: request.agentPreset || 'standard' }
    },
    async prompt(request) {
      prompts.push(request)
      if (!agents.has(request.sessionId)) ensureAgent(request.sessionId)
      const session = sessions.get(request.sessionId)
      session.events.push({ type: 'user/message', seq: session.events.length, time: Date.now(), data: { content: request.content, source: { kind: 'user' } } })
      return { accepted: true }
    },
    async rename(request) { return { title: request.title, seq: 1 } },
    async list() {
      return {
        items: [...sessions.values()].map(session => ({
          sessionId: session.id, cwd: session.header.cwd, running: false, blank: false,
          agentAvailable: agents.has(session.id), updatedAt: 0,
          projections: { kind: 'cached', asOfSeq: 0, values: { title: `会话 ${session.id.slice(-4)}` } },
        })),
      }
    },
    async modelCatalog() {
      return { default: { provider: 'deepseek-official', model: 'deepseek-flash' }, groups: [{ id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }] }] }
    },
    async resolveAgent(sessionId) {
      if (!sessions.has(sessionId)) return { error: { code: 'SESSION_NOT_FOUND', message: 'no such session' } }
      return { agent: ensureAgent(sessionId) }
    },
    async state(request) {
      const sessionId = request && request.sessionId
      if (!sessionId || !sessions.has(sessionId)) {
        const error = new Error('session not found')
        error.code = 'SESSION_QUERY_SESSION_NOT_FOUND'
        throw error
      }
      const kinds = new Set()
      for (const entry of pendingRemoteEvents) {
        if (entry && entry.agentId === sessionId) kinds.add(entry.event === 'approval/request' ? 'approval' : entry.event === 'user-questions/request' ? 'question' : 'other')
      }
      return { cursor: 0, active: agents.has(sessionId), running: false, queue: null, pendingInput: [...kinds] }
    },
  }
  const workspaceRegistry = {
    list: () => workspaces,
    get: id => workspaces.find(w => w.id === id),
    async create(dir, title) {
      wsCounter += 1
      const workspace = { id: `ws-fake-${wsCounter}`, path: dir, title: title || dir, sessionIds: [] }
      workspaces.push(workspace)
      return workspace
    },
  }
  const ctx = {
    agents: { list: () => [...agents.values()], get: id => agents.get(id) },
    sessions: { get: id => sessions.get(id) },
    sessionController,
    workspaceRegistry,
    connection: { fetch: { register(route) { routes.set(route.path, route); return () => { routes.delete(route.path) } } } },
    tools: { register() { return () => {} } },
    get(name) {
      if (name === 'agentPresets') {
        return {
          async list() { return [{ id: 'collab-steward', name: '协作管家' }, { id: 'expert-a', name: '专家 A' }, { id: 'standard', name: '标准' }] },
          presetForSession(session) { return session.header.agentPreset || null },
        }
      }
      if (name === 'permissionPresets') return { set(session, name) { permissionSets.push({ sessionId: session.id, name }) }, catalog() { return { options: [{ value: 'workspace-write', name: '工作区写入' }] } } }
      if (name === 'sessionPersistence') return { async stat(id) { return sessions.has(id) ? { header: sessions.get(id).header } : undefined } }
      if (name === 'experts') {
        return {
          async list() {
            return {
              experts: [
                { id: 'senior-developer', displayName: '高级开发工程师', description: '实现与测试' },
                { id: 'broken-x', displayName: '坏专家', broken: 'missing role.md' },
              ],
              warnings: [],
            }
          },
          async switch(agent, expertId) {
            expertSwitches.push({ sessionId: agent.id, expertId })
            expertState.set(agent.id, { id: expertId })
            return { kind: 'success', text: `已切换为专家 ${expertId}。` }
          },
          async clear(agent) {
            expertClears.push(agent.id)
            expertState.delete(agent.id)
            return { kind: 'success', text: '已移除专家。' }
          },
          stateOf(sessionId) { return expertState.get(sessionId) },
          async composeForCreation(agent, expertId) { return this.switch(agent, expertId) },
        }
      }
      if (name === 'typertGateway') {
        if (!flags.gateway) return undefined
        return { getPendingRemoteEvents: () => pendingRemoteEvents.map(entry => ({ ...entry })) }
      }
      if (name === 'attachments') {
        return {
          imageLimits: {
            maxImageBytes: 50 * 1024 * 1024,
            maxImagesPerMessage: 20,
            maxMessageImageBytes: 200 * 1024 * 1024,
            maxImagePixels: 64_000_000,
            maxImageDimension: 65_535,
            mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
          },
          async readImage(ref) {
            const custom = attachmentImages.get(ref.attachmentId)
            if (custom) return { ref: { ...ref, ...(custom.ref || {}) }, data: custom.data }
            return { ref, data: new TextEncoder().encode(`img:${ref.attachmentId}`) }
          },
          async *readFileStream(ref) {
            const data = attachmentFiles.get(ref.attachmentId)
            if (!data) {
              const error = new Error(`attachment not found: ${ref.attachmentId}`)
              error.code = 'ATTACHMENT_NOT_FOUND'
              throw error
            }
            const buf = Buffer.from(data)
            // Two chunks exercise stream accumulation in the host tool.
            const cut = Math.max(1, Math.ceil(buf.length / 2))
            yield buf.subarray(0, cut)
            if (cut < buf.length) yield buf.subarray(cut)
          },
        }
      }
      if (name === 'llm') {
        return {
          async resolveModelInfo(provider, model) {
            return { provider, model, inputModalities: flags.imageInput === false ? ['text'] : ['text', 'image'] }
          },
        }
      }
      return undefined
    },
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, [])
      listeners.get(event).push(handler)
      return () => { const list = listeners.get(event) || []; const i = list.indexOf(handler); if (i >= 0) list.splice(i, 1) }
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
  }
  return {
    ctx, sessions, agents, agentTools, agentSections, prompts, modelSelections, permissionSets, expertSwitches, expertClears, expertState, routes, disposers, workspaces, pendingRemoteEvents, flags, listeners, addSession, ensureAgent, fire,
    setFile(id, bytes) { attachmentFiles.set(id, bytes) },
    setImage(id, bytes, ref = {}) { attachmentImages.set(id, { data: bytes, ref }) },
  }
}

test('host wiring: 路由、管家/协作框作用域工具、真实 Git 合并、写权限开关与错误处理', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  git(repo, 'init', '-b', 'main')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo, 'README.md'), '# demo\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-m', 'init')
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })

  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  assert.ok(route, 'RPC 路由已注册')
  assert.equal(route.path, '/api/collab-workbench/rpc')
  assert.deepEqual([...route.methods], ['POST'])
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }

  let r = await rpc('state')
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.projects.length, 0)
  assert.equal(Array.isArray(r.value.models), true)
  assert.equal(r.value.models[0].model, 'deepseek-flash')

  // -------- create project (real git repo + fake DSH session creation)
  r = await rpc('createProject', { name: '演示工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  const project = r.value.project
  assert.equal(project.name, '演示工程')
  assert.equal(project.config.vcs.enabled, true)
  const stewardId = project.stewardSessionId
  assert.ok(stewardId, '自动创建管家会话')
  // The steward scope is attached after the project row exists (ensureStewardScope).
  const stewardTools = fake.agentTools.get(stewardId)
  assert.ok(stewardTools, '管家被注册工具')
  assert.deepEqual([...stewardTools.keys()].sort(), ['collab_ask_user', 'collab_board_overview', 'collab_propose_plan', 'collab_read_attachment', 'collab_read_ledger', 'collab_request_authorization'])
  assert.equal(stewardTools.has('collab_write_project_file'), false, '默认不挂写文件工具')
  assert.ok(fake.agentSections.get(stewardId).has('collab-workbench:steward-persona'))
  const persona = fake.agentSections.get(stewardId).get('collab-workbench:steward-persona')
  assert.equal(typeof persona.text, 'function')
  assert.match(persona.text(), /工程管家|管家/)
  assert.equal(fake.prompts.length, 0)

  // -------- bind a live box session (created natively, agent already live)
  fake.addSession('session-box-a', repo, 'expert-a')
  fake.ensureAgent('session-box-a')
  r = await rpc('bindBox', { projectId, sessionId: 'session-box-a', name: '实现协作框', responsibilities: '实现代码与测试', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  const boxTools = fake.agentTools.get('session-box-a')
  assert.ok(boxTools.has('collab_report_task'), '已存活的协作框会话在绑定时获得回报工具')
  assert.ok(boxTools.has('collab_update_ledger'), '协作框会话获得本框账本更新工具')
  assert.equal(boxTools.has('collab_read_ledger'), false, '协作框不挂载管家账本读取工具')
  r = await rpc('bindBox', { projectId, sessionId: 'session-box-a', name: '重复', responsibilities: 'x', scopePaths: ['src'] })
  assert.equal(r.ok, false)
  assert.match(r.error, /已绑定/)

  // -------- pending confirmations: forwarded Remote events → state/pendingAlerts metadata
  fake.pendingRemoteEvents.push({ event: 'approval/request', agentId: 'session-box-a' })
  fake.pendingRemoteEvents.push({ event: 'user-questions/request', agentId: 'session-box-a' })
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.pendingInputs['session-box-a'], ['approval', 'question'])
  assert.equal(r.value.project.boxes.find(b => b.sessionId === 'session-box-a').pendingInput.includes('approval'), true)
  assert.deepEqual(r.value.boxDirectory.find(b => b.sessionId === 'session-box-a'), {
    projectId, projectName: '演示工程', archived: false, boxId: 'BX-1', boxName: '实现协作框', sessionId: 'session-box-a', unbound: false, paused: false, live: true,
  })
  r = await rpc('pendingAlerts')
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.pendingInputs['session-box-a'], ['approval', 'question'])
  assert.equal(Array.isArray(r.value.boxDirectory), true)
  fake.pendingRemoteEvents.length = 0
  r = await rpc('state', { projectId })
  assert.equal(Object.keys(r.value.pendingInputs).length, 0)
  assert.equal(r.value.project.boxes.find(b => b.sessionId === 'session-box-a').pendingInput.length, 0)

  // -------- requirement → steward proposal rejected while unauthorized
  r = await rpc('submitRequirement', { projectId, text: '实现一个计算器模块' })
  assert.equal(r.ok, true, r.error)
  assert.equal(fake.prompts.length, 1)
  assert.equal(fake.prompts[0].sessionId, stewardId)
  assert.match(fake.prompts[0].content[0].text, /需求编号：R-1/)
  const proposeTool = stewardTools.get('collab_propose_plan')
  const planTask = { title: '实现计算器', description: '实现 add/multiply', acceptanceCriteria: ['node --check src/calculator.js 通过'], boxId: 'BX-1', dependencies: [], priority: 'P0', tags: ['core'], deadline: null, milestone: 'v0.1' }
  await assert.rejects(() => proposeTool.execute({ requirementId: 'R-1', summary: '一条任务', tasks: [planTask] }, { agent: { id: stewardId } }), /未授权/)

  // -------- authorize + configure verify command, then propose & confirm
  r = await rpc('updateBox', { projectId, boxId: 'BX-1', patch: { stewardControllable: true } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('updateProject', { projectId, config: { vcs: { verifyCommand: 'node --check src/calculator.js', worktreeBaseDir: path.join(root, 'wt') } } })
  assert.equal(r.ok, true, r.error)
  const proposal = await proposeTool.execute({ requirementId: 'R-1', summary: '一条任务', tasks: [planTask] }, { agent: { id: stewardId } })
  assert.equal(proposal.planId, 'PL-1')
  assert.equal(proposal.taskCount, 1)
  assert.match(proposeTool.output.render({}, proposal)[0].text, /拆解方案/)
  r = await rpc('state', { projectId })
  assert.equal(r.value.project.plans.filter(p => p.status === 'pending').length, 1)
  assert.equal(r.value.project.tasks.length, 0, '确认前不创建任务')
  r = await rpc('confirmPlan', { projectId, planId: 'PL-1' })
  assert.equal(r.ok, true, r.error)

  // Dispatch happened through sessionController.prompt and created a real worktree.
  r = await rpc('taskDetail', { projectId, taskId: 'T-1' })
  assert.equal(r.value.task.status, 'running')
  assert.match(r.value.task.branch, /^task\/t-1-/)
  const worktreePath = r.value.task.worktreePath
  const branch = r.value.task.branch
  assert.ok(fs.existsSync(worktreePath), '任务 worktree 已创建')
  assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', '主工作区分支不变')
  assert.equal(git(repo, 'rev-parse', '--verify', 'refs/heads/steward/integration').length > 0, true)
  const boxPrompts = fake.prompts.filter(p => p.sessionId === 'session-box-a')
  assert.equal(boxPrompts.length, 1)
  assert.match(boxPrompts[0].content[0].text, /任务编号：T-1/)
  assert.match(boxPrompts[0].content[0].text, /collab_report_task/)
  assert.match(boxPrompts[0].content[0].text, /attempt/)
  assert.equal(r.value.task.expertName, '专家 A', '记录本次执行专家')

  // -------- box works in the worktree, then reports via the scoped tool
  fs.mkdirSync(path.join(worktreePath, 'src'), { recursive: true })
  fs.writeFileSync(path.join(worktreePath, 'src/calculator.js'), "'use strict'\nexports.add = (a, b) => a + b\nexports.multiply = (a, b) => a * b\n")
  const reportTool = boxTools.get('collab_report_task')
  // Invalid calls are rejected as tool failures without changing the task.
  await assert.rejects(() => reportTool.execute({ taskId: 'T-1', attempt: 1, outcome: 'blocked', summary: 'x' }, { agent: { id: 'session-box-a' } }), /question/)
  await assert.rejects(() => reportTool.execute({ taskId: 'T-404', attempt: 1, outcome: 'done', summary: 'x' }, { agent: { id: 'session-box-a' } }), /任务不存在/)
  const reported = await reportTool.execute({ taskId: 'T-1', attempt: 1, outcome: 'done', summary: '实现完成', tests: ['node --check 通过'], artifacts: [{ title: 'calculator.js', path: 'src/calculator.js' }] }, { agent: { id: 'session-box-a' } })
  assert.equal(reported.status, 'review')
  assert.match(reportTool.output.render({}, reported)[0].text, /待验收/)
  // Tool output is validated strictly by DSH (additionalProperties: false): every returned field must be declared.
  assert.equal(reported.autoAccepted, false)
  for (const key of Object.keys(reported)) assert.ok(Object.hasOwn(reportTool.output.schema.properties, key), `输出字段 ${key} 必须在 collab_report_task.output.schema 中声明`)

  // -------- user accepts: verify command, merge into integration branch, task done
  r = await rpc('acceptTask', { projectId, taskId: 'T-1', comment: 'LGTM' })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.accepted, true, r.value.message)
  r = await rpc('taskDetail', { projectId, taskId: 'T-1' })
  assert.equal(r.value.task.status, 'done')
  assert.ok(r.value.events.some(e => e.type === 'branch_merged'))
  assert.ok(r.value.events.some(e => e.type === 'task_accepted' && e.actor === 'user'))
  assert.ok(fs.existsSync(path.join(root, 'wt', '_integration', 'src', 'calculator.js')), '成果已进入集成分支 worktree')
  assert.equal(fs.existsSync(path.join(repo, 'src/calculator.js')), false, '主工作区未被直接改动')
  // PR: gh is not installed in this environment → task still done and PR recorded unavailable (or open if gh exists).
  assert.ok(['unavailable', 'open'].includes(r.value.task.prStatus) || r.value.task.prStatus === '', `prStatus=${r.value.task.prStatus}`)

  // -------- manual worktree cleanup (confirm required, branch kept)
  r = await rpc('cleanupWorktree', { projectId, taskId: 'T-1', confirm: false })
  assert.equal(r.ok, false)
  r = await rpc('cleanupWorktree', { projectId, taskId: 'T-1', confirm: true })
  assert.equal(r.ok, true, r.error)
  assert.equal(fs.existsSync(worktreePath), false)
  assert.equal(git(repo, 'rev-parse', '--verify', `refs/heads/${branch}`).length > 0, true, '清理不删除任务分支')

  // -------- steward write permission toggles the scoped tool and is audited
  r = await rpc('updateProject', { projectId, config: { steward: { canWriteProjectFiles: true } } })
  assert.equal(r.ok, true, r.error)
  assert.ok(stewardTools.has('collab_write_project_file'))
  const writeTool = stewardTools.get('collab_write_project_file')
  const wrote = await writeTool.execute({ filePath: 'steward/notes.md', content: '# notes' }, { agent: { id: stewardId } })
  assert.equal(wrote.bytes, 7)
  assert.equal(fs.readFileSync(path.join(repo, 'steward/notes.md'), 'utf8'), '# notes')
  r = await rpc('state', { projectId })
  assert.ok(r.value.project.events.some(e => e.type === 'steward_file_written'))
  assert.ok(r.value.project.events.some(e => e.type === 'steward_write_permission_changed'))
  r = await rpc('updateProject', { projectId, config: { steward: { canWriteProjectFiles: false } } })
  assert.equal(r.ok, true)
  assert.equal(stewardTools.has('collab_write_project_file'), false, '关闭后写文件工具被移除')
  await assert.rejects(() => writeTool.execute({ filePath: 'x.md', content: 'x' }, { agent: { id: stewardId } }), /未开启/)

  // -------- state snapshot extras for the UI
  r = await rpc('state', { projectId })
  assert.ok(Array.isArray(r.value.workspaceSessions))
  assert.ok(r.value.workspaceSessions.some(s => s.sessionId === 'session-box-a' && s.bound === true))
  assert.ok(Array.isArray(r.value.presets))
  assert.ok(r.value.presets.some(p => p.id === 'collab-steward'))
  assert.ok(Array.isArray(r.value.workspaces))
  assert.ok(r.value.workspaces.some(w => w.path === repo))

  // -------- malformed and unknown requests
  const bad = await route.fetch(new Request('http://x/api/collab-workbench/rpc', { method: 'POST', body: '{broken' }))
  assert.equal(bad.status, 400)
  r = await rpc('does-not-exist')
  assert.equal(r.ok, false)
  assert.match(r.error, /未知操作/)

  // -------- persisted state survives a fresh engine instance through the same file
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'state.json'), 'utf8'))
  assert.equal(saved.projects.length, 1)
  assert.equal(saved.projects[0].tasks[0].status, 'done')
  assert.ok(saved.projects[0].tasks[0].events.length > 0)
})

test('host 附件投递：回执按原生顺序进 prompt、展示元数据入库、图片预览路由只服务本项目引用', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-att-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '附件工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  assert.equal(r.value.experts.available, true)
  assert.equal(r.value.experts.items[0].displayName, '高级开发工程师')
  assert.equal(r.value.attachmentLimits.maxImagesPerMessage, 20)
  assert.equal(r.value.attachmentLimits.maxImageBytes, 50 * 1024 * 1024)

  r = await rpc('submitRequirement', {
    projectId, text: '看截图和说明',
    attachments: [
      { receiptId: 'rcpt-img', kind: 'image', name: 'shot.png', bytes: 2048, imageRef: { attachmentId: 'att-1', mediaType: 'image/png', bytes: 1024, width: 64, height: 64 } },
      { receiptId: 'rcpt-file', kind: 'file', name: 'notes.txt', bytes: 12 },
    ],
  })
  assert.equal(r.ok, true, r.error)
  const prompt = fake.prompts.at(-1)
  assert.deepEqual(prompt.content.map(part => part.type), ['file', 'file', 'text'])
  assert.equal(prompt.content[0].receiptId, 'rcpt-img')
  assert.equal(prompt.content[1].receiptId, 'rcpt-file')
  assert.match(prompt.content[2].text, /随消息附件（2 个；正文按需读取/)
  assert.match(prompt.content[2].text, /\[A1\] shot\.png｜图片｜2KB｜图片｜已作为多模态输入随消息提供/)
  assert.match(prompt.content[2].text, /\[A2\] notes\.txt｜文件｜12B｜文本\(txt\)｜可读取/)
  assert.match(prompt.content[2].text, /collab_read_attachment/)

  r = await rpc('state', { projectId })
  assert.equal(prompt.sessionId, r.value.project.stewardSessionId, 'prompt target is the steward session')
  const chatMsg = r.value.project.chat.find(m => Array.isArray(m.attachments) && m.attachments.length)
  assert.ok(chatMsg, '聊天快照带回附件元数据')
  assert.equal(chatMsg.attachments[0].imageRef.attachmentId, 'att-1')
  assert.equal(JSON.stringify(chatMsg).includes('rcpt-img'), false, '回执不出现在快照里')

  const imageRoute = fake.routes.get('/api/collab-workbench/image')
  assert.ok(imageRoute, '图片预览路由已注册')
  assert.deepEqual([...imageRoute.methods], ['GET', 'HEAD'])
  const okImage = await imageRoute.fetch(new Request(`http://127.0.0.1:3080/api/collab-workbench/image?projectId=${projectId}&id=att-1`))
  assert.equal(okImage.status, 200)
  assert.equal(okImage.headers.get('content-type'), 'image/png')
  assert.equal(await okImage.text(), 'img:att-1')
  const headImage = await imageRoute.fetch(new Request(`http://127.0.0.1:3080/api/collab-workbench/image?projectId=${projectId}&id=att-1`, { method: 'HEAD' }))
  assert.equal(headImage.status, 200)
  assert.equal(await headImage.text(), '')
  assert.equal((await imageRoute.fetch(new Request(`http://127.0.0.1:3080/api/collab-workbench/image?projectId=${projectId}&id=att-unknown`))).status, 404)
  assert.equal((await imageRoute.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/image?projectId=P-404&id=att-1'))).status, 404)

  // Attachments are one-shot receipts at dispatch; stored metadata keeps only durable references.
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'state.json'), 'utf8'))
  assert.equal(JSON.stringify(saved).includes('rcpt-img'), false)
})

test('host 协作框专家：按工作台选择切换 WorkBuddy 专家（可激活冷会话）、校验与清除', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-expert-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '专家工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  fake.addSession('session-box-cold', repo, 'standard')
  r = await rpc('bindBox', { projectId, sessionId: 'session-box-cold', name: '实现协作框', responsibilities: '实现与测试', scopePaths: ['.'] })
  assert.equal(r.ok, true, r.error)

  r = await rpc('setBoxExpert', { projectId, boxId: 'BX-1', expertId: 'senior-developer' })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.expertName, '高级开发工程师')
  assert.deepEqual(fake.expertSwitches, [{ sessionId: 'session-box-cold', expertId: 'senior-developer' }], '冷会话被激活并切换专家')
  r = await rpc('state', { projectId })
  const box = r.value.project.boxes.find(b => b.id === 'BX-1')
  assert.equal(box.expertName, '高级开发工程师')
  assert.equal(box.liveExpertId, 'senior-developer')
  assert.ok(r.value.project.events.some(e => e.type === 'box_expert_changed' && e.actor === 'user'))

  // Clearing restores the session default and is recorded.
  r = await rpc('setBoxExpert', { projectId, boxId: 'BX-1', expertId: '' })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.expertId, '')
  assert.equal(r.value.expertName, '')
  assert.equal(fake.expertClears.length, 1)
  // Unknown and broken experts are refused without touching the stored selection.
  r = await rpc('setBoxExpert', { projectId, boxId: 'BX-1', expertId: 'nope' })
  assert.equal(r.ok, false)
  assert.match(r.error, /专家不存在/)
  r = await rpc('setBoxExpert', { projectId, boxId: 'BX-1', expertId: 'broken-x' })
  assert.equal(r.ok, false)
  assert.match(r.error, /不可用/)
  r = await rpc('setBoxExpert', { projectId, boxId: 'BX-1', expertId: 'senior-developer' })
  assert.equal(r.ok, true, r.error)
  // Next dispatch re-applies the saved expert before prompting (state map was cleared by the live-state check).
  assert.equal(fake.expertState.get('session-box-cold')?.id, 'senior-developer')
})

test('host 自动审批：collab_report_task 输出 schema 声明 autoAccepted；开启自动审批时 done 回报在工具内即自动验收', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-auto-report-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '自动审批工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  fake.addSession('session-box-auto', repo, 'expert-a')
  fake.ensureAgent('session-box-auto')
  r = await rpc('bindBox', { projectId, sessionId: 'session-box-auto', name: '自动验收协作框', responsibilities: '实现与测试', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('updateBox', { projectId, boxId: 'BX-1', patch: { stewardControllable: true } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('updateProject', { projectId, config: { acceptance: { autoApprove: true } } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('addManualTask', { projectId, title: '自动验收回报任务', description: 'd', acceptanceCriteria: ['可验证'], boxId: 'BX-1', priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null })
  assert.equal(r.ok, true, r.error)
  const taskId = r.value.taskId
  const boxTools = fake.agentTools.get('session-box-auto')
  const reportTool = boxTools.get('collab_report_task')
  assert.equal(reportTool.output.schema.properties.autoAccepted?.type, 'boolean', 'output.schema 必须声明 autoAccepted（否则 DSH 严格校验拒绝 done 回报）')
  const reported = await reportTool.execute({ taskId, attempt: 1, outcome: 'done', summary: '实现完成', tests: ['ok'] }, { agent: { id: 'session-box-auto' } })
  for (const key of Object.keys(reported)) assert.ok(Object.hasOwn(reportTool.output.schema.properties, key), `输出字段 ${key} 必须在 output.schema 中声明`)
  assert.equal(reported.status, 'done', 'autoApprove 开启时工具回报即自动验收')
  assert.equal(reported.autoAccepted, true)
  assert.match(reportTool.output.render({}, reported)[0].text, /自动验收通过/)
  r = await rpc('taskDetail', { projectId, taskId })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.task.status, 'done')
  assert.equal(r.value.task.autoAccepted, true)
  assert.ok(r.value.task.autoAcceptedAt)
  // Duplicate report result also satisfies the declared output schema (no undeclared fields).
  const dup = await reportTool.execute({ taskId, attempt: 1, outcome: 'done', summary: '重复' }, { agent: { id: 'session-box-auto' } })
  assert.equal(dup.duplicate, true)
  for (const key of Object.keys(dup)) assert.ok(Object.hasOwn(reportTool.output.schema.properties, key), `重复回报字段 ${key} 必须在 output.schema 中声明`)
})

test('host 待确认提示生命周期：多框并存、暂停/解绑/会话结束过滤与 controller.state 兜底', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-pending-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '提示生命周期工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  fake.addSession('session-box-life-a', repo, 'expert-a')
  fake.ensureAgent('session-box-life-a')
  fake.addSession('session-box-life-b', repo, 'expert-a')
  fake.ensureAgent('session-box-life-b')
  r = await rpc('bindBox', { projectId, sessionId: 'session-box-life-a', name: '协作框甲', responsibilities: '实现', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('bindBox', { projectId, sessionId: 'session-box-life-b', name: '协作框乙', responsibilities: '文档', scopePaths: ['docs'] })
  assert.equal(r.ok, true, r.error)

  // 两个协作框同时待确认 → 两个会话分别报告（不合并、不重复）。
  fake.pendingRemoteEvents.push({ event: 'approval/request', agentId: 'session-box-life-a' })
  fake.pendingRemoteEvents.push({ event: 'user-questions/request', agentId: 'session-box-life-b' })
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.pendingInputs['session-box-life-a'], ['approval'])
  assert.deepEqual(r.value.pendingInputs['session-box-life-b'], ['question'])
  const boxA = r.value.boxDirectory.find(b => b.sessionId === 'session-box-life-a')
  const boxB = r.value.boxDirectory.find(b => b.sessionId === 'session-box-life-b')
  assert.equal(boxA.paused, false); assert.equal(boxA.live, true)
  assert.equal(boxB.paused, false); assert.equal(boxB.live, true)
  assert.deepEqual(r.value.project.boxes.find(b => b.sessionId === 'session-box-life-a').pendingInput, ['approval'])
  r = await rpc('pendingAlerts')
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.pendingInputs['session-box-life-a'], ['approval'])
  assert.deepEqual(r.value.pendingInputs['session-box-life-b'], ['question'])

  // 暂停协作框乙 → 其待确认不再报告（提示清除）；恢复后如仍未处理则重新出现。
  r = await rpc('updateBox', { projectId, boxId: 'BX-2', patch: { paused: true } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.pendingInputs['session-box-life-a'], ['approval'])
  assert.equal(Object.hasOwn(r.value.pendingInputs, 'session-box-life-b'), false, '暂停协作框不报告待确认')
  assert.equal(r.value.boxDirectory.find(b => b.sessionId === 'session-box-life-b').paused, true)
  assert.equal(r.value.project.boxes.find(b => b.sessionId === 'session-box-life-b').pendingInput.length, 0)
  r = await rpc('updateBox', { projectId, boxId: 'BX-2', patch: { paused: false } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  assert.deepEqual(r.value.pendingInputs['session-box-life-b'], ['question'], '恢复后仍未处理的待确认重新报告')

  // 协作框甲会话结束/失败（无存活 agent）→ 即使网关仍有未结算事件也不再报告。
  fake.agents.delete('session-box-life-a')
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.equal(Object.hasOwn(r.value.pendingInputs, 'session-box-life-a'), false, '会话结束/失败后不报告残留待确认')
  assert.equal(r.value.boxDirectory.find(b => b.sessionId === 'session-box-life-a').live, false)
  assert.equal(r.value.pendingInputs['session-box-life-b'][0], 'question', '另一个协作框不受影响')

  // 解绑协作框乙 → 不再报告（提示清除）。
  r = await rpc('unbindBox', { projectId, boxId: 'BX-2' })
  assert.equal(r.ok, true, r.error)
  r = await rpc('pendingAlerts')
  assert.equal(r.ok, true, r.error)
  assert.equal(Object.hasOwn(r.value.pendingInputs, 'session-box-life-b'), false, '解绑协作框不报告待确认')
  assert.equal(r.value.boxDirectory.find(b => b.sessionId === 'session-box-life-b').unbound, true)

  // 网关不可用 → controller.state().pendingInput 兜底；active:false 的会话不报告。
  fake.pendingRemoteEvents.length = 0
  fake.addSession('session-box-life-c', repo, 'expert-a')
  fake.ensureAgent('session-box-life-c')
  fake.addSession('session-box-life-d', repo, 'expert-a')
  fake.ensureAgent('session-box-life-d')
  r = await rpc('bindBox', { projectId, sessionId: 'session-box-life-c', name: '协作框丙', responsibilities: '测试', scopePaths: ['test'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('bindBox', { projectId, sessionId: 'session-box-life-d', name: '协作框丁', responsibilities: '验收', scopePaths: ['test'] })
  assert.equal(r.ok, true, r.error)
  fake.pendingRemoteEvents.push({ event: 'approval/request', agentId: 'session-box-life-c' })
  fake.pendingRemoteEvents.push({ event: 'approval/request', agentId: 'session-box-life-d' })
  fake.flags.gateway = false
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.pendingInputs['session-box-life-c'], ['approval'], '兜底读取活跃会话的 pendingInput')
  assert.deepEqual(r.value.pendingInputs['session-box-life-d'], ['approval'])
  fake.agents.delete('session-box-life-d')
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.pendingInputs['session-box-life-c'], ['approval'])
  assert.equal(Object.hasOwn(r.value.pendingInputs, 'session-box-life-d'), false, '兜底路径过滤 active:false 的会话')
})

test('T-22 host 附件读取链路：prompt 清单/小文本内联、collab_read_attachment（42KB MD 分段/图片多模态与 OCR/PDF/Word/Excel/PPT）、权限与失败告警', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-att-read-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  const FIX = path.resolve(import.meta.dirname, 'fixtures/attachments')
  const manifest = JSON.parse(fs.readFileSync(path.join(FIX, 'manifest.json'), 'utf8'))
  const M = manifest.markers
  const fixture = name => fs.readFileSync(path.join(FIX, name))
  const adapterCalls = { ocrImage: 0, parsePdf: 0 }
  const fakeAdapters = {
    async ocrImage() { adapterCalls.ocrImage += 1; return { text: `FAKE-OCR-${M.png}` } },
    async parsePdf({ ocr }) { adapterCalls.parsePdf += 1; return { pages: [`FAKE-PDF-${M.pdf_p1}`], method: ocr ? 'ocr' : 'auto' } },
  }
  apply(fake.ctx, { stateFile: path.join(root, 'state.json'), attachmentAdaptersFactory: () => fakeAdapters })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '附件读取工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  const stewardId = r.value.project.stewardSessionId
  const readTool = fake.agentTools.get(stewardId).get('collab_read_attachment')
  assert.ok(readTool, '管家作用域注册 collab_read_attachment')
  const callRead = async (args, sessionId = stewardId) => readTool.execute(args, { agent: fake.ensureAgent(sessionId) })
  const render = value => readTool.output.render({}, value)

  const mdBytes = fixture('sample-42kb.md')
  const pngBytes = fixture(`sample-${M.png}.png`)
  const smallBytes = Buffer.from('SMALL-INLINE-MARKER-T22\n', 'utf8')
  const small2Bytes = Buffer.from('SECOND-SMALL-FILE-T22\n', 'utf8')
  fake.setFile('att-md', mdBytes)
  fake.setFile('att-small', smallBytes)
  fake.setFile('att-small2', small2Bytes)
  fake.setFile('att-pdf', fixture('sample.pdf'))
  fake.setFile('att-docx', fixture('sample.docx'))
  fake.setFile('att-xlsx', fixture('sample.xlsx'))
  fake.setFile('att-pptx', fixture('sample.pptx'))
  fake.setFile('att-corrupt', fixture('corrupt.docx'))
  fake.setFile('att-unsupported', fixture('unsupported.dwg'))
  fake.setImage('att-img', pngBytes, {
    attachmentId: 'att-img', mediaType: 'image/png', bytes: pngBytes.length, width: 720, height: 200, name: `sample-${M.png}.png`,
  })
  const ref = (id, name, bytes) => ({ attachmentId: id, name, bytes })
  const imageRef = { attachmentId: 'att-img', mediaType: 'image/png', bytes: pngBytes.length, width: 720, height: 200, name: `sample-${M.png}.png` }

  r = await rpc('submitRequirement', {
    projectId, text: '请读取附件后回答，不要让我再粘贴',
    attachments: [
      { receiptId: 'rcpt-md', kind: 'file', name: 'W1路线图.md', bytes: mdBytes.length, fileRef: ref('att-md', 'W1路线图.md', mdBytes.length) },
      { receiptId: 'rcpt-small', kind: 'file', name: 'small.txt', bytes: smallBytes.length, fileRef: ref('att-small', 'small.txt', smallBytes.length) },
      { receiptId: 'rcpt-img', kind: 'image', name: imageRef.name, bytes: pngBytes.length, imageRef },
      { receiptId: 'rcpt-pdf', kind: 'file', name: 'sample.pdf', bytes: fixture('sample.pdf').length, fileRef: ref('att-pdf', 'sample.pdf', fixture('sample.pdf').length) },
      { receiptId: 'rcpt-docx', kind: 'file', name: 'sample.docx', bytes: fixture('sample.docx').length, fileRef: ref('att-docx', 'sample.docx', fixture('sample.docx').length) },
      { receiptId: 'rcpt-xlsx', kind: 'file', name: 'sample.xlsx', bytes: fixture('sample.xlsx').length, fileRef: ref('att-xlsx', 'sample.xlsx', fixture('sample.xlsx').length) },
      { receiptId: 'rcpt-pptx', kind: 'file', name: 'sample.pptx', bytes: fixture('sample.pptx').length, fileRef: ref('att-pptx', 'sample.pptx', fixture('sample.pptx').length) },
      { receiptId: 'rcpt-corrupt', kind: 'file', name: 'corrupt.docx', bytes: fixture('corrupt.docx').length, fileRef: ref('att-corrupt', 'corrupt.docx', fixture('corrupt.docx').length) },
      { receiptId: 'rcpt-unsupported', kind: 'file', name: 'unsupported.dwg', bytes: fixture('unsupported.dwg').length, fileRef: ref('att-unsupported', 'unsupported.dwg', fixture('unsupported.dwg').length) },
    ],
  })
  assert.equal(r.ok, true, r.error)
  const prompt = fake.prompts.at(-1)
  const promptText = prompt.content.at(-1).text
  assert.equal(prompt.content.filter(part => part.type === 'file').length, 9, 'receipts still travel as one-shot receipt blocks')
  assert.match(promptText, /随消息附件（9 个；正文按需读取/)
  // File size label depends on checkout line endings (LF vs CRLF); derive it from the fixture itself.
  assert.match(promptText, new RegExp(`\\[A1\\] W1路线图\\.md｜文件｜${(mdBytes.length / 1024).toFixed(0)}KB｜文本\\(md\\)｜可读取`))
  assert.match(promptText, /attachmentId=att-md/)
  assert.match(promptText, /\[A2\] small\.txt｜文件/)
  assert.match(promptText, /attachmentId=att-small/)
  assert.match(promptText, /\[A3\] sample-.*\.png｜图片｜6KB｜图片｜已作为多模态输入随消息提供/)
  assert.match(promptText, /attachmentId=att-img/)
  assert.match(promptText, /\[A4\] sample\.pdf｜文件.*PDF｜可读取/)
  assert.match(promptText, /\[A5\] sample\.docx｜文件.*Word\(\.docx\)｜可读取/)
  assert.match(promptText, /\[A6\] sample\.xlsx｜文件.*Excel\(\.xlsx\)｜可读取/)
  assert.match(promptText, /\[A7\] sample\.pptx｜文件.*PPT\(\.pptx\)｜可读取/)
  assert.match(promptText, /\[A8\] corrupt\.docx｜文件/)
  assert.match(promptText, /\[A9\] unsupported\.dwg｜文件.*暂不支持自动读取/)
  assert.match(promptText, /collab_read_attachment/)
  assert.match(promptText, /SMALL-INLINE-MARKER-T22/, 'small text attachment is auto-inlined into the prompt')
  assert.match(promptText, /【附件 A2 正文：small\.txt/, 'inline block labels correlate with attachment list')
  assert.equal(promptText.includes('T21-MD-MIDDLE-c91e'), false, '42KB MD exceeds inline threshold and is not injected')
  assert.equal(promptText.includes('T21-XLSX-B2-MARKER-0123'), false, 'office/PDF content is not inlined')

  // Stored message metadata carries durable fileRef/imageRef (no receipts).
  r = await rpc('state', { projectId })
  const chatMsg = r.value.project.chat.find(m => Array.isArray(m.attachments) && m.attachments.length)
  assert.equal(chatMsg.attachments.find(a => a.kind === 'file').fileRef.attachmentId, 'att-md')
  assert.equal(chatMsg.attachments.find(a => a.kind === 'image').imageRef.attachmentId, 'att-img')
  assert.equal(JSON.stringify(chatMsg).includes('rcpt-md'), false)
  assert.equal(JSON.stringify(chatMsg).includes('attachmentId'), true)

  // 1) 42KB MD: not inlined; read the middle paragraph by startLine, then page through with next until full coverage.
  const fullMd = mdBytes.toString('utf8').replace(/\r\n/g, '\n')
  const mdLine = fullMd.split('\n').findIndex(line => line.includes(M.md_middle)) + 1
  const middleRead = await callRead({ attachmentId: 'att-md', startLine: mdLine, maxChars: 2000 })
  assert.equal(middleRead.ok, true)
  assert.match(middleRead.content, new RegExp(M.md_middle))
  assert.match(middleRead.locator, new RegExp(`行 ${mdLine}-`))
  assert.match(render(middleRead)[0].text, new RegExp(M.md_middle))
  let cursor = {}
  let assembled = ''
  let chunks = 0
  let last = null
  while (true) {
    last = await callRead({ attachmentId: 'att-md', maxChars: 8000, ...cursor })
    assert.equal(last.ok, true)
    assembled += last.content
    chunks += 1
    assert.ok(chunks < 10, 'paged reading terminates')
    if (!last.next) break
    cursor = last.next
  }
  assert.ok(chunks >= 3, '22k-character MD spans multiple tool calls (threshold path)')
  assert.equal(assembled, fullMd, 'following next reconstructs the complete 42KB MD')
  assert.equal(assembled.includes(M.md_end), true)
  // After the first read the parsed model is cached on disk under DSH_HOME.
  const cacheDir = path.join(root, 'collab-workbench', 'attachment-cache')
  assert.ok(fs.existsSync(cacheDir) && fs.readdirSync(cacheDir).some(name => name.endsWith('.json')), 'parse cache persisted under DSH_HOME')

  // 2) Small text can also be read through the tool (by unique name).
  const smallByName = await callRead({ name: 'small.txt' })
  assert.equal(smallByName.ok, true)
  assert.match(smallByName.content, /SMALL-INLINE-MARKER-T22/)

  // 3) Image: multimodal image block when the route declares image input; OCR fallback for text-only routes / mode=ocr.
  const imageAuto = await callRead({ attachmentId: 'att-img' })
  assert.equal(imageAuto.ok, true)
  assert.equal(imageAuto.kind, 'image')
  assert.equal(imageAuto.image.attachmentId, 'att-img')
  assert.equal(imageAuto.image.width, 720)
  const imageRender = render(imageAuto)
  assert.equal(imageRender.at(-1).type, 'image')
  assert.equal(imageRender.at(-1).attachment.attachmentId, 'att-img')
  assert.match(imageAuto.content, /多模态/)
  const imageOcr = await callRead({ attachmentId: 'att-img', mode: 'ocr' })
  assert.equal(imageOcr.ok, true)
  assert.match(imageOcr.content, new RegExp(`FAKE-OCR-${M.png}`))
  assert.equal('image' in imageOcr, false)
  assert.ok(adapterCalls.ocrImage >= 1)
  fake.flags.imageInput = false
  const imageTextOnly = await callRead({ attachmentId: 'att-img' })
  fake.flags.imageInput = true
  assert.equal(imageTextOnly.ok, true)
  assert.match(imageTextOnly.content, new RegExp(`FAKE-OCR-${M.png}`), 'text-only model falls back to OCR')
  assert.match(imageTextOnly.note, /OCR/)
  assert.equal('image' in imageTextOnly, false)

  // 4) PDF page 2 by locator.
  const pdfPage2 = await callRead({ attachmentId: 'att-pdf', page: 2 })
  assert.equal(pdfPage2.ok, true)
  assert.equal(pdfPage2.locator, '第 2 页')
  assert.match(pdfPage2.content, new RegExp(M.pdf_p2))
  assert.equal(pdfPage2.content.includes(M.pdf_p1), false)
  assert.match(render(pdfPage2)[0].text, new RegExp(M.pdf_p2))

  // 5) Word(.docx) heading/body.
  const docx = await callRead({ attachmentId: 'att-docx' })
  assert.equal(docx.ok, true)
  assert.equal(docx.kind, 'docx')
  assert.match(docx.content, new RegExp(M.docx_heading))
  assert.match(docx.content, new RegExp(M.docx_body))

  // 6) Excel by sheet + cell range, and explicit NOT_FOUND listing sheets.
  const xlsx = await callRead({ attachmentId: 'att-xlsx', sheet: 'DataSheet', range: 'A1:B2' })
  assert.equal(xlsx.ok, true)
  assert.equal(xlsx.locator, '工作表「DataSheet」!A1:B2')
  assert.match(xlsx.content, new RegExp(M.xlsx_a1))
  assert.match(xlsx.content, new RegExp(M.xlsx_b2))
  const noSheet = await callRead({ attachmentId: 'att-xlsx', sheet: 'NoSuchSheet' })
  assert.equal(noSheet.ok, false)
  assert.equal(noSheet.errorCode, 'NOT_FOUND')
  assert.match(noSheet.errorMessage, /DataSheet/)
  assert.match(noSheet.errorMessage, /SummarySheet/)
  assert.match(render(noSheet)[0].text, /附件读取失败/)

  // 7) PPT by slide.
  const pptPage2 = await callRead({ attachmentId: 'att-pptx', page: 2 })
  assert.equal(pptPage2.ok, true)
  assert.equal(pptPage2.locator, '幻灯片 2「' + M.pptx_slide2 + '」')
  assert.match(pptPage2.content, new RegExp(M.pptx_table))

  // 8) Corrupt/unsupported files return structured, user-readable errors + project alert/readError; no throw/crash.
  const corrupt = await callRead({ attachmentId: 'att-corrupt' })
  assert.equal(corrupt.ok, false)
  assert.equal(corrupt.errorCode, 'CORRUPT')
  assert.match(corrupt.errorMessage, /损坏|ZIP|解析/)
  assert.match(render(corrupt)[0].text, /附件读取失败（CORRUPT）/)
  const unsupported = await callRead({ attachmentId: 'att-unsupported' })
  assert.equal(unsupported.ok, false)
  assert.equal(unsupported.errorCode, 'UNSUPPORTED_FORMAT')
  assert.match(unsupported.errorMessage, /暂不支持/)
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'state.json'), 'utf8'))
  const p = saved.projects.find(item => item.id === projectId)
  const alerts = p.alerts.filter(a => a.kind === 'attachment_read_failed' && !a.resolvedAt)
  assert.ok(alerts.length >= 2, 'read failures raise project alerts')
  assert.ok(alerts.some(a => a.message.includes('corrupt.docx')))
  const corruptAtt = p.userMessages.flatMap(m => m.attachments || []).find(a => a.fileRef?.attachmentId === 'att-corrupt')
  assert.equal(corruptAtt.readError.code, 'CORRUPT')

  // 9) Duplicate names require attachmentId; tool resolves by id; ambiguous name returns explicit error.
  r = await rpc('submitRequirement', {
    projectId, text: '再来一个同名文件',
    attachments: [{ receiptId: 'rcpt-small2', kind: 'file', name: 'small.txt', bytes: small2Bytes.length, fileRef: ref('att-small2', 'small.txt', small2Bytes.length) }],
  })
  assert.equal(r.ok, true, r.error)
  const ambiguous = await callRead({ name: 'small.txt' })
  assert.equal(ambiguous.ok, false)
  assert.equal(ambiguous.errorCode, 'ATTACHMENT_AMBIGUOUS_NAME')
  assert.match(ambiguous.errorMessage, /att-small/)
  assert.match(ambiguous.errorMessage, /att-small2/)
  const byId2 = await callRead({ attachmentId: 'att-small2' })
  assert.equal(byId2.ok, true)
  assert.match(byId2.content, /SECOND-SMALL-FILE-T22/)

  // 10) Permission: unknown/other sessions get a generic denial; another project's steward cannot read this project's attachment.
  fake.addSession('session-outsider', repo, 'expert-a')
  const outsider = await callRead({ attachmentId: 'att-md' }, 'session-outsider')
  assert.equal(outsider.ok, false)
  assert.equal(outsider.errorCode, 'ATTACHMENT_NOT_FOUND_OR_FORBIDDEN')
  assert.equal(outsider.content, undefined)
  const repo2 = path.join(root, 'repo2')
  fs.mkdirSync(repo2)
  r = await rpc('createProject', { name: '另一个工程', workspaceDir: repo2 })
  assert.equal(r.ok, true, r.error)
  const otherProjectId = r.value.projectId
  r = await rpc('state', { projectId: otherProjectId })
  const otherStewardId = r.value.project.stewardSessionId
  const otherTool = fake.agentTools.get(otherStewardId)?.get('collab_read_attachment') || readTool
  const cross = await otherTool.execute({ attachmentId: 'att-md' }, { agent: fake.ensureAgent(otherStewardId) })
  assert.equal(cross.ok, false)
  assert.equal(cross.errorCode, 'ATTACHMENT_NOT_FOUND_OR_FORBIDDEN')
  assert.equal(cross.content, undefined)

  // 11) Cached parse is reused: a second PDF page read returns the same content without needing a re-upload.
  const pdfPage2Again = await callRead({ attachmentId: 'att-pdf', page: 2 })
  assert.equal(pdfPage2Again.content, pdfPage2.content)
  assert.equal(pdfPage2Again.locator, '第 2 页')
})

test('T-27 host 账本工具：协作框只更新本框账本并同步 Markdown；管家读取指定/全部账本（结构+更新时间+来源），含权限与失败提示', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-ledger-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '账本宿主测试', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  const stewardId = r.value.project.stewardSessionId
  fake.addSession('session-ledger-box', repo, 'expert-a')
  fake.ensureAgent('session-ledger-box')
  r = await rpc('bindBox', { projectId, sessionId: 'session-ledger-box', name: '账本协作框', responsibilities: '负责账本功能', scopePaths: ['.'] })
  assert.equal(r.ok, true, r.error)
  const boxId = r.value.boxId
  const boxSession = 'session-ledger-box'
  const boxAgent = fake.ensureAgent(boxSession)
  const stewardAgent = fake.ensureAgent(stewardId)
  const boxTools = fake.agentTools.get(boxSession)
  const stewardTools = fake.agentTools.get(stewardId)
  assert.ok(boxTools.has('collab_update_ledger'), '协作框获得 collab_update_ledger')
  assert.ok(boxTools.has('collab_report_task'), '协作框保留 collab_report_task')
  assert.ok(stewardTools.has('collab_read_ledger'), '管家获得 collab_read_ledger')
  const updateTool = boxTools.get('collab_update_ledger')
  const readTool = stewardTools.get('collab_read_ledger')
  const reportTool = boxTools.get('collab_report_task')
  assert.ok(reportTool.parameters.properties.decisions, 'collab_report_task 支持 decisions')
  assert.ok(reportTool.parameters.properties.interfaceChanges, 'collab_report_task 支持 interfaceChanges')

  // Box updates only its own ledger through the host tool; source is derived server-side.
  const updated = await updateTool.execute({
    responsibilities: '负责账本功能与文档同步',
    decisions: ['采用结构化账本'],
    contracts: ['账本字段固定'],
    openQuestions: ['是否合并'],
    knownRisks: ['写入失败需告警'],
    completedTasks: [{
      taskId: 'T-3', title: '账本持久化', summary: '完成账本持久化',
      changedFiles: ['host/ledger.js'], interfaceChanges: ['新增 updateBoxLedger'], decisions: ['按 taskId upsert'],
    }],
    fileOwnership: [{ path: 'host/ledger.js', module: 'ledger', taskId: 'T-3' }],
    handoffPoints: [{ otherBoxId: 'BX-2', files: ['host/engine.js'], note: '对接看板' }],
  }, { agent: boxAgent })
  assert.equal(updated.ok, true)
  assert.equal(updated.boxId, boxId)
  assert.equal(updated.source, `tool:box:${boxId}`)
  assert.equal(typeof updated.updatedAt, 'string')
  assert.match(updated.note, new RegExp(boxId))
  assert.match(updateTool.output.render({}, updated)[0].text, new RegExp(boxId))
  const mdPath = path.join(repo, '.collab', 'context', `${boxId}.md`)
  assert.equal(fs.existsSync(mdPath), true, '账本 Markdown 写入项目工作区 .collab/context')
  const md = fs.readFileSync(mdPath, 'utf8')
  assert.ok(md.includes(`# 协作框交接账本 · ${boxId}「账本协作框」`))
  assert.ok(md.includes('负责账本功能与文档同步'))
  assert.ok(md.includes('### T-3 账本持久化'))
  assert.ok(md.includes('按 taskId upsert'))
  assert.ok(md.includes(`来源：tool:box:${boxId}`))
  assert.ok(md.includes(`更新时间：${updated.updatedAt}`))

  // Steward reads specified box ledger and all ledgers; structured output includes updatedAt/source.
  const one = await readTool.execute({ boxId }, { agent: stewardAgent })
  assert.equal(one.ok, true)
  assert.equal(one.count, 1)
  assert.equal(one.ledgers[0].boxId, boxId)
  assert.equal(one.ledgers[0].updatedAt, updated.updatedAt)
  assert.equal(one.ledgers[0].source, `tool:box:${boxId}`)
  assert.equal(one.ledgers[0].ledger.responsibilities, '负责账本功能与文档同步')
  assert.deepEqual(one.ledgers[0].ledger.decisions.map(d => d.text), ['采用结构化账本'])
  assert.equal(one.ledgers[0].ledger.fileOwnership[0].path, 'host/ledger.js')
  const oneText = readTool.output.render({}, one)[0].text
  assert.ok(oneText.includes('"updatedAt"'))
  assert.ok(oneText.includes(`tool:box:${boxId}`))
  assert.ok(oneText.includes('"completedTasks"'))
  const all = await readTool.execute({}, { agent: stewardAgent })
  assert.equal(all.ok, true)
  assert.equal(all.count, 1)
  assert.equal(all.ledgers[0].boxId, boxId)

  // Permissions: the steward cannot use the box update tool; the box cannot use the steward read tool.
  const stewardUpdate = await updateTool.execute({ decisions: ['越权'] }, { agent: stewardAgent })
  assert.equal(stewardUpdate.ok, false)
  assert.match(stewardUpdate.note, /更新协作框账本失败/)
  assert.match(stewardUpdate.note, /只有已绑定的协作框会话/)
  assert.match(updateTool.output.render({}, stewardUpdate)[0].text, /失败/)
  const boxRead = await readTool.execute({}, { agent: boxAgent })
  assert.equal(boxRead.ok, false)
  assert.match(boxRead.error, /只有本工程的管家会话可以读取/)
  assert.match(readTool.output.render({}, boxRead)[0].text, /读取协作框账本失败/)
  const badBox = await readTool.execute({ boxId: 'BX-999' }, { agent: stewardAgent })
  assert.equal(badBox.ok, false)
  assert.match(badBox.error, /协作框不存在/)

  // Invalid ledger patch returns a visible failure note and leaves Markdown/state unchanged.
  const badUpdate = await updateTool.execute({ completedTasks: [{ summary: '缺 taskId' }] }, { agent: boxAgent })
  assert.equal(badUpdate.ok, false)
  assert.match(badUpdate.note, /更新协作框账本失败/)
  assert.match(badUpdate.note, /taskId/)
  assert.equal(fs.readFileSync(mdPath, 'utf8'), md, 'failed update leaves Markdown unchanged')
})

test('T-42 host：collab_board_overview 默认精简 + taskId 取完整回报 + full=true 完整看板（有回报/无回报/原字段保留/工具说明）', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-board-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '看板回报工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  const stewardId = r.value.project.stewardSessionId
  fake.addSession('session-board-box', repo, 'expert-a')
  fake.ensureAgent('session-board-box')
  r = await rpc('bindBox', { projectId, sessionId: 'session-board-box', name: '看板协作框', responsibilities: '实现与测试', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('updateBox', { projectId, boxId: 'BX-1', patch: { stewardControllable: true } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('addManualTask', { projectId, title: '有回报任务', description: 'd', acceptanceCriteria: ['a'], boxId: 'BX-1', priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null })
  assert.equal(r.ok, true, r.error)
  const reportedTaskId = r.value.taskId
  r = await rpc('addManualTask', { projectId, title: '无回报任务', description: 'd', acceptanceCriteria: ['a'], boxId: 'BX-1', priority: 'P2', tags: [], dependencies: [], deadline: null, milestoneId: null })
  assert.equal(r.ok, true, r.error)
  const noReportTaskId = r.value.taskId
  const boxAgent = fake.ensureAgent('session-board-box')
  const stewardAgent = fake.ensureAgent(stewardId)
  const boxTools = fake.agentTools.get('session-board-box')
  const stewardTools = fake.agentTools.get(stewardId)
  const reportTool = boxTools.get('collab_report_task')
  const reported = await reportTool.execute({
    taskId: reportedTaskId, attempt: 1, outcome: 'done', summary: '完整回报摘要',
    changedFiles: ['host/engine.js', 'host/index.js'],
    artifacts: [{ title: '实现记录', path: 'docs/board.md' }, { title: '链接产物', url: 'https://example.test/board' }],
    decisions: ['统一返回结构', '缺省字段不污染状态'], interfaceChanges: ['toolBoardOverview.lastReport'],
  }, { agent: boxAgent })
  assert.equal(reported.duplicate, false)
  const boardTool = stewardTools.get('collab_board_overview')
  assert.ok(boardTool, '管家注册 collab_board_overview')
  for (const token of ['lastReport', 'summary', 'changedFiles', 'artifacts', 'decisions', 'taskId', 'full']) {
    assert.ok(boardTool.description.includes(token), `tool description mentions ${token}`)
  }
  assert.deepEqual(Object.keys(boardTool.parameters.properties).sort(), ['full', 'taskId'])
  // Default: concise board — no full lastReport; summary + counts only; original small fields preserved.
  const board = await boardTool.execute({}, { agent: stewardAgent })
  assert.equal(Array.isArray(board.tasks), true)
  assert.equal(board.tasks.length, 2)
  const reportedTask = board.tasks.find(task => task.id === reportedTaskId)
  const noReportTask = board.tasks.find(task => task.id === noReportTaskId)
  assert.ok(reportedTask && noReportTask)
  for (const key of ['id', 'title', 'status', 'boxId', 'priority', 'deadline', 'milestoneId', 'dependencies', 'touches', 'reworkRound', 'retryCount', 'holdReason', 'blockReason', 'question', 'hasReport', 'reportSummary', 'reportCounts']) {
    assert.equal(Object.hasOwn(reportedTask, key), true, `board task.${key} preserved`)
  }
  assert.equal(Object.hasOwn(reportedTask, 'lastReport'), false, 'default board must be concise')
  assert.equal(reportedTask.title, '有回报任务')
  assert.equal(reportedTask.status, 'review')
  assert.equal(reportedTask.boxId, 'BX-1')
  assert.equal(reportedTask.priority, 'P1')
  assert.deepEqual(reportedTask.dependencies, [])
  assert.equal(reportedTask.question, '')
  assert.equal(reportedTask.hasReport, true)
  assert.equal(reportedTask.reportSummary, '完整回报摘要')
  assert.deepEqual(reportedTask.reportCounts, { changedFiles: 2, artifacts: 2, decisions: 2 })
  assert.equal(noReportTask.hasReport, false)
  assert.equal(noReportTask.reportSummary, '')
  assert.deepEqual(noReportTask.reportCounts, { changedFiles: 0, artifacts: 0, decisions: 0 })
  assert.equal(Object.hasOwn(noReportTask, 'lastReport'), false)
  assert.equal(noReportTask.title, '无回报任务')
  assert.equal(noReportTask.boxId, 'BX-1')
  assert.equal(noReportTask.question, '')
  assert.ok(Array.isArray(noReportTask.dependencies))
  const renderedDefault = boardTool.output.render({}, board)[0].text
  assert.ok(renderedDefault.includes('reportSummary'))
  assert.ok(renderedDefault.includes('完整回报摘要'))
  assert.ok(!renderedDefault.includes('"lastReport"'))

  // full=true: full board with complete lastReport (R-10 full contract preserved).
  const fullBoard = await boardTool.execute({ full: true }, { agent: stewardAgent })
  const fullReported = fullBoard.tasks.find(task => task.id === reportedTaskId)
  const fullNoReport = fullBoard.tasks.find(task => task.id === noReportTaskId)
  assert.deepEqual(fullReported.lastReport, {
    summary: '完整回报摘要',
    changedFiles: ['host/engine.js', 'host/index.js'],
    artifacts: [
      { title: '实现记录', path: 'docs/board.md', url: '', kind: '' },
      { title: '链接产物', path: '', url: 'https://example.test/board', kind: '' },
    ],
    decisions: ['统一返回结构', '缺省字段不污染状态'],
  })
  assert.deepEqual(fullNoReport.lastReport, { summary: '', changedFiles: [], artifacts: [], decisions: [] })
  const renderedFull = boardTool.output.render({}, fullBoard)[0].text
  assert.ok(renderedFull.includes('"lastReport"'))
  assert.ok(renderedFull.includes('完整回报摘要'))
  assert.ok(renderedFull.includes('统一返回结构'))

  // taskId: retrieve one task's complete report (and reject unknown ids via the host error path).
  const one = await boardTool.execute({ taskId: reportedTaskId }, { agent: stewardAgent })
  assert.equal(one.projectId, projectId)
  assert.deepEqual(one.task.lastReport, fullReported.lastReport)
  assert.deepEqual(one.task.touches, [])
  await assert.rejects(() => boardTool.execute({ taskId: 'T-404' }, { agent: stewardAgent }), /任务不存在/)
  // Board output is a snapshot; later report updates are reflected on the next call.
  await reportTool.execute({ taskId: noReportTaskId, attempt: 1, outcome: 'needs_input', summary: '需确认字段', question: '请确认字段名' }, { agent: boxAgent })
  const board2 = await boardTool.execute({}, { agent: stewardAgent })
  const noReport2 = board2.tasks.find(task => task.id === noReportTaskId)
  assert.equal(noReport2.question, '请确认字段名')
  assert.equal(noReport2.status, 'blocked')
  assert.equal(noReport2.hasReport, true)
  assert.equal(noReport2.reportSummary, '需确认字段')
  assert.deepEqual(noReport2.reportCounts, { changedFiles: 0, artifacts: 0, decisions: 0 })
  const one2 = await boardTool.execute({ taskId: noReportTaskId }, { agent: stewardAgent })
  assert.deepEqual(one2.task.lastReport, { summary: '需确认字段', changedFiles: [], artifacts: [], decisions: [] })
})

test('T-29 host：方案 touches 工具参数透传、confirmPlan/confirmGate2 重叠校验与 RPC 开关', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-t29-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '重叠校验工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  const stewardId = r.value.project.stewardSessionId
  fake.addSession('session-t29-a', repo, 'expert-a'); fake.ensureAgent('session-t29-a')
  fake.addSession('session-t29-b', repo, 'expert-b'); fake.ensureAgent('session-t29-b')
  r = await rpc('bindBox', { projectId, sessionId: 'session-t29-a', name: '框甲', responsibilities: '实现', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('bindBox', { projectId, sessionId: 'session-t29-b', name: '框乙', responsibilities: '测试', scopePaths: ['tests'] })
  assert.equal(r.ok, true, r.error)
  for (const boxId of ['BX-1', 'BX-2']) {
    r = await rpc('updateBox', { projectId, boxId, patch: { stewardControllable: true } })
    assert.equal(r.ok, true, r.error)
  }
  r = await rpc('updateProject', { projectId, config: { gates: { startConfirmMode: 'task' } } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('submitRequirement', { projectId, text: '两个框做同一文件' })
  assert.equal(r.ok, true, r.error)
  const stewardAgent = fake.ensureAgent(stewardId)
  const proposeTool = fake.agentTools.get(stewardId).get('collab_propose_plan')
  assert.match(proposeTool.description, /touches/)
  assert.deepEqual(proposeTool.parameters.properties.tasks.items.properties.touches, { type: 'array', items: { type: 'string' }, description: '可选：影响文件/模块/接口（字符串数组，默认 []）；确认时用于重叠校验与后续派发上下文。' })
  const proposal = await proposeTool.execute({
    requirementId: 'R-1', summary: '重叠任务',
    tasks: [
      { title: '甲', description: 'd1', acceptanceCriteria: ['a1'], boxId: 'BX-1', dependencies: [], priority: 'P1', tags: [], deadline: null, milestone: null, touches: ['host/shared.js'] },
      { title: '乙', description: 'd2', acceptanceCriteria: ['a2'], boxId: 'BX-2', dependencies: [], priority: 'P1', tags: [], deadline: null, milestone: null, touches: ['host\\shared.js'] },
    ],
  }, { agent: stewardAgent })
  const planId = proposal.planId
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  const pending = r.value.project.plans.find(plan => plan.id === planId)
  assert.deepEqual(pending.tasks.map(task => task.touches), [['host/shared.js'], ['host/shared.js']])
  assert.equal(pending.overlapCheck.internal.length, 1, 'state snapshot exposes overlapCheck for confirm card')
  r = await rpc('checkPlanOverlap', { projectId, planId })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.internal.length, 1)
  assert.deepEqual(r.value.internal[0].tasks.map(task => task.label), ['#pt-1', '#pt-2'])
  r = await rpc('confirmPlan', { projectId, planId })
  assert.equal(r.ok, false)
  assert.match(r.error, /影响范围重叠/)
  assert.match(r.error, /允许重叠/)
  assert.match(r.error, /host\/shared\.js/)
  r = await rpc('state', { projectId })
  assert.equal(r.value.project.tasks.length, 0)
  r = await rpc('confirmPlan', { projectId, planId, allowOverlap: true })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.taskIds, ['T-1', 'T-2'])
  r = await rpc('taskDetail', { projectId, taskId: 'T-1' })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.task.touches, ['host/shared.js'])
  assert.equal(r.value.task.overlapReview.stage, 'plan')
  assert.equal(r.value.task.overlapReview.allowOverlap, true)
  assert.equal(r.value.task.canConfirmGate2, true)
  assert.equal(r.value.task.overlapCheck.internal.length, 1)

  r = await rpc('checkTaskOverlap', { projectId, taskId: 'T-1' })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.internal.length, 1)
  assert.deepEqual(r.value.internal[0].tasks.map(task => task.label).sort(), ['T-1', 'T-2'])
  r = await rpc('confirmGate2', { projectId, taskId: 'T-1' })
  assert.equal(r.ok, false)
  assert.match(r.error, /影响范围重叠/)
  assert.match(r.error, /允许重叠/)
  assert.match(r.error, /T-2/)
  r = await rpc('taskDetail', { projectId, taskId: 'T-1' })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.task.gate2Approved, false)
  r = await rpc('confirmGate2', { projectId, taskId: 'T-1', allowOverlap: true })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.approved, true)
  r = await rpc('taskDetail', { projectId, taskId: 'T-1' })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.task.gate2Approved, true)
  assert.equal(r.value.task.overlapReview.stage, 'gate2')
  assert.equal(r.value.task.overlapReview.allowOverlap, true)
  assert.equal(r.value.task.overlapReview.internal.length, 1)
  assert.equal(r.value.task.status, 'running')
  const boardPrompts = fake.prompts.filter(prompt => prompt.sessionId === 'session-t29-a')
  assert.equal(boardPrompts.length, 1)
})

test('T-31 host：管家工具说明含账本/任务板先查与引用规则；待确认方案对齐数据与看板一致', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-t31-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '对齐工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  const stewardId = r.value.project.stewardSessionId
  fake.addSession('session-t31-a', repo, 'expert-a'); fake.ensureAgent('session-t31-a')
  fake.addSession('session-t31-b', repo, 'expert-b'); fake.ensureAgent('session-t31-b')
  r = await rpc('bindBox', { projectId, sessionId: 'session-t31-a', name: '实现框', responsibilities: '实现', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('bindBox', { projectId, sessionId: 'session-t31-b', name: '接口框', responsibilities: '接口', scopePaths: ['api'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('updateBox', { projectId, boxId: 'BX-1', patch: { stewardControllable: true } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('submitRequirement', { projectId, text: '对照账本拆解' })
  assert.equal(r.ok, true, r.error)

  const stewardAgent = fake.ensureAgent(stewardId)
  const stewardTools = fake.agentTools.get(stewardId)
  const boardTool = stewardTools.get('collab_board_overview')
  const ledgerTool = stewardTools.get('collab_read_ledger')
  const proposeTool = stewardTools.get('collab_propose_plan')
  assert.match(boardTool.description, /拆解前必须先调用本工具查看任务板/)
  assert.match(boardTool.description, /collab_read_ledger/)
  assert.match(boardTool.description, /不能猜测其他协作框已做过什么/)
  assert.match(boardTool.description, /alignment/)
  assert.match(ledgerTool.description, /拆解前必须调用本工具查看协作框账本/)
  assert.match(ledgerTool.description, /不能猜测其他协作框已做过什么/)
  assert.match(ledgerTool.description, /可能重复，先看账本/)
  assert.match(proposeTool.description, /toolBoardOverview/)
  assert.match(proposeTool.description, /collab_read_ledger/)
  assert.match(proposeTool.description, /不能猜测其他协作框已做过什么/)
  assert.match(proposeTool.description, /引用具体任务号或账本/)

  // Other box's ledger records a related file/decision; the pending plan aligns to it without confirming.
  const boxAgentB = fake.ensureAgent('session-t31-b')
  const updateLedgerTool = fake.agentTools.get('session-t31-b').get('collab_update_ledger')
  const updated = await updateLedgerTool.execute({
    fileOwnership: [{ path: 'host/feature.js', module: 'feature', taskId: 'T-9', note: '接口归属' }],
    decisions: ['接口契约 v1 已冻结'],
  }, { agent: boxAgentB })
  assert.equal(updated.ok, true)
  const proposal = await proposeTool.execute({
    requirementId: 'R-1', summary: '对齐方案',
    tasks: [{ title: '实现集成', description: '改 host/feature.js', acceptanceCriteria: ['a1'], boxId: 'BX-1', dependencies: [], priority: 'P1', tags: [], deadline: null, milestone: null, touches: ['host/feature.js'] }],
  }, { agent: stewardAgent })
  const planId = proposal.planId
  const board = await boardTool.execute({ full: true }, { agent: stewardAgent })
  const pending = board.pendingPlans.find(plan => plan.id === planId)
  assert.ok(pending)
  assert.ok(pending.alignment, 'board pending plan exposes alignment')
  assert.ok(Array.isArray(pending.overlapCheck.external))
  const ownership = pending.alignment.fileOwnership.find(entry => entry.path === 'host/feature.js')
  assert.ok(ownership)
  assert.equal(ownership.boxId, 'BX-2')
  assert.equal(ownership.boxName, '接口框')
  assert.equal(ownership.taskId, 'T-9')
  assert.equal(ownership.note, '接口归属')
  assert.equal(ownership.ledgerRef, 'ledger:BX-2:fileOwnership:host/feature.js')
  const overlap = pending.alignment.overlaps.find(item => item.kind === 'task-ledger')
  assert.ok(overlap)
  assert.equal(overlap.boxId, 'BX-2')
  assert.equal(overlap.otherTaskId, 'T-9')
  assert.deepEqual(overlap.taskKeys, ['pt-1'])
  assert.deepEqual(overlap.files, ['host/feature.js'])
  assert.equal(overlap.requiresAck, true)
  const note = pending.alignment.dedupeNotes.find(item => item.kind === 'ledger-overlap' && item.otherTaskId === 'T-9')
  assert.ok(note)
  assert.match(note.message, /可能重复，先看账本/)
  assert.match(note.message, /BX-2/)
  assert.match(note.message, /T-9/)
  assert.match(note.message, /host\/feature\.js/)
  // Board tool snapshot aligns with state snapshot.
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.project.plans.find(plan => plan.id === planId).alignment, pending.alignment)
  const rendered = boardTool.output.render({}, board)[0].text
  assert.ok(rendered.includes('"alignment"'))
  assert.ok(rendered.includes('host/feature.js'))
})

test('T-42 host：分工/编排工作包工具说明、非必要字段可省的 propose schema 与最小工作包执行', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-t42-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '分工编排工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  const stewardId = r.value.project.stewardSessionId
  fake.addSession('session-t42-a', repo, 'expert-a'); fake.ensureAgent('session-t42-a')
  r = await rpc('bindBox', { projectId, sessionId: 'session-t42-a', name: '实现框', responsibilities: '实现', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('updateBox', { projectId, boxId: 'BX-1', patch: { stewardControllable: true } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('submitRequirement', { projectId, text: '交付一个完整工作包' })
  assert.equal(r.ok, true, r.error)

  const stewardAlways = '拆解前必须先调用 collab_board_overview（引擎 toolBoardOverview）查看任务板，并调用 collab_read_ledger 查看相关协作框账本；不能猜测其他协作框已做过什么。'
  const steward = fake.ensureAgent(stewardId)
  const stewardTools = fake.agentTools.get(stewardId)
  const boardTool = stewardTools.get('collab_board_overview')
  const proposeTool = stewardTools.get('collab_propose_plan')
  const ledgerTool = stewardTools.get('collab_read_ledger')
  // Tool descriptions carry the new division/orchestration rules, compact board usage, and R-10 rules retained.
  for (const token of ['分工/编排', 'reportSummary', 'taskId', 'full=true', '拆解前必须先调用本工具查看任务板', 'collab_read_ledger', '不能猜测其他协作框已做过什么', 'alignment']) {
    assert.ok(boardTool.description.includes(token), `board description missing ${token}`)
  }
  for (const token of ['分工/编排', '每个协作框原则上只给一个完整工作包', '不写实现子步骤', '内部实现由协作框自行规划', '非必要字段可省略', 'toolBoardOverview', 'collab_read_ledger', '不能猜测其他协作框已做过什么', '引用具体任务号或账本']) {
    assert.ok(proposeTool.description.includes(token), `propose description missing ${token}`)
  }
  assert.ok(ledgerTool.description.includes('可能重复，先看账本'))
  assert.match(proposeTool.description, /每个协作框原则上只给一个完整工作包/)
  // Non-essential fields are optional in the propose tool schema; required = title/description/acceptanceCriteria/boxId.
  assert.deepEqual(proposeTool.parameters.properties.tasks.items.required, ['title', 'description', 'acceptanceCriteria', 'boxId'])
  for (const key of ['title', 'description', 'acceptanceCriteria', 'boxId', 'dependencies', 'priority', 'tags', 'deadline', 'milestone', 'touches']) {
    assert.equal(Object.hasOwn(proposeTool.parameters.properties.tasks.items.properties, key), true, `propose item property ${key}`)
  }
  // Execute a minimal work package omitting priority/dependencies/tags/deadline/milestone/touches.
  const proposal = await proposeTool.execute({
    requirementId: 'R-1', summary: '最小工作包',
    tasks: [{ title: '最小工作包', description: '目标、范围与必要约束；不写实现子步骤', acceptanceCriteria: ['结果可验证'], boxId: 'BX-1' }],
  }, { agent: steward })
  assert.ok(proposal.planId)
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  const pending = r.value.project.plans.find(plan => plan.id === proposal.planId)
  assert.equal(pending.tasks.length, 1)
  assert.equal(pending.tasks[0].priority, 'P1')
  assert.deepEqual(pending.tasks[0].dependsOn, [])
  assert.deepEqual(pending.tasks[0].touches, [])
  assert.deepEqual(pending.tasks[0].tags, [])
  assert.equal(pending.tasks[0].deadline, null)
  assert.equal(pending.tasks[0].milestone, null)
  // Board default is concise (pending plan counts + compact tasks), full=true restores full plan detail.
  const boardCompact = await boardTool.execute({}, { agent: steward })
  const planCompact = boardCompact.pendingPlans.find(plan => plan.id === proposal.planId)
  assert.equal(Object.hasOwn(planCompact, 'alignment'), false)
  assert.equal(Object.hasOwn(planCompact, 'overlapCheck'), false)
  assert.deepEqual(planCompact.tasks[0], { key: 'pt-1', title: '最小工作包', boxId: 'BX-1', dependsOn: [], touches: [] })
  const boardFull = await boardTool.execute({ full: true }, { agent: steward })
  const planFull = boardFull.pendingPlans.find(plan => plan.id === proposal.planId)
  assert.ok(Array.isArray(planFull.tasks))
  assert.ok(planFull.overlapCheck)
  assert.equal(planFull.tasks[0].description, '目标、范围与必要约束；不写实现子步骤')
  assert.ok(planFull.tasks[0].acceptanceCriteria.includes('结果可验证'))
  // Box report tool description states one completion report per work package and keeps ledger fields.
  const reportDescription = fake.agentTools.get('session-t42-a').get('collab_report_task').description || ''
  for (const token of ['工作包', '一次回报', 'summary', 'changedFiles', 'artifacts', 'decisions']) {
    assert.ok(reportDescription.includes(token), `report tool description missing ${token}`)
  }
})

test('T-45 host：新增/编辑协作框提交自定义身份；头像上传/读取路由校验与快照引用', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-t45-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const rpcRoute = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await rpcRoute.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '身份工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  fake.addSession('session-avatar-a', repo, 'expert-a')
  fake.ensureAgent('session-avatar-a')
  fake.addSession('session-avatar-b', repo, 'expert-b')
  fake.ensureAgent('session-avatar-b')

  const uploadRoute = fake.routes.get('/api/collab-workbench/box-avatar/upload')
  const readRoute = fake.routes.get('/api/collab-workbench/box-avatar')
  assert.ok(uploadRoute, '头像上传路由已注册')
  assert.ok(readRoute, '头像只读路由已注册')
  assert.deepEqual([...uploadRoute.methods], ['POST'])
  assert.deepEqual([...readRoute.methods], ['GET', 'HEAD'])
  const upload = async (projectIdArg, bytes, contentType = 'image/png') => {
    const query = projectIdArg === undefined ? '' : `?projectId=${encodeURIComponent(projectIdArg)}`
    const response = await uploadRoute.fetch(new Request(`http://127.0.0.1:3080/api/collab-workbench/box-avatar/upload${query}`, {
      method: 'POST', headers: { 'content-type': contentType }, body: bytes,
    }))
    return { status: response.status, body: await response.json() }
  }

  // Upload valid PNG → imageRef + avatarUrl; file stored in project data dir; GET/HEAD serves it.
  const uploaded = await upload(projectId, TINY_PNG, 'image/png')
  assert.equal(uploaded.status, 200)
  assert.equal(uploaded.body.ok, true)
  assert.match(uploaded.body.imageRef.id, /^av-[a-f0-9]{24}$/)
  assert.equal(uploaded.body.imageRef.mediaType, 'image/png')
  assert.equal(uploaded.body.imageRef.bytes, TINY_PNG.length)
  assert.equal(uploaded.body.avatarUrl, `/api/collab-workbench/box-avatar?projectId=${projectId}&id=${uploaded.body.imageRef.id}`)
  assert.ok(fs.existsSync(path.join(root, 'collab-workbench', 'project-data', projectId, 'avatars', `${uploaded.body.imageRef.id}.png`)))
  const okImage = await readRoute.fetch(new Request(`http://127.0.0.1:3080${uploaded.body.avatarUrl}`))
  assert.equal(okImage.status, 200)
  assert.equal(okImage.headers.get('content-type'), 'image/png')
  assert.equal(okImage.headers.get('x-content-type-options'), 'nosniff')
  assert.deepEqual(Buffer.from(await okImage.arrayBuffer()), TINY_PNG)
  const headImage = await readRoute.fetch(new Request(`http://127.0.0.1:3080${uploaded.body.avatarUrl}`, { method: 'HEAD' }))
  assert.equal(headImage.status, 200)
  assert.equal(headImage.headers.get('content-length'), String(TINY_PNG.length))
  assert.equal((await headImage.text()).length, 0)
  assert.equal((await readRoute.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/box-avatar?projectId=P-404&id=av-x'))).status, 404)
  // JPEG upload works as well (declared content type required to match actual content).
  const uploadedJpg = await upload(projectId, TINY_JPEG, 'image/jpeg')
  assert.equal(uploadedJpg.status, 200)
  assert.equal(uploadedJpg.body.imageRef.mediaType, 'image/jpeg')

  // Upload failures: over limit, wrong type, corrupt bytes, declared mismatch, bad request.
  const tooBig = await upload(projectId, makePng(2 * 1024 * 1024 + 1), 'image/png')
  assert.equal(tooBig.status, 413)
  assert.equal(tooBig.body.ok, false)
  assert.equal(tooBig.body.code, 'AVATAR_TOO_LARGE')
  assert.match(tooBig.body.error, /2MB/)
  const wrongType = await upload(projectId, Buffer.from('GIF89a not an image'), 'image/gif')
  assert.equal(wrongType.status, 415)
  assert.equal(wrongType.body.code, 'AVATAR_UNSUPPORTED_TYPE')
  assert.match(wrongType.body.error, /仅支持 PNG\/JPG\/WebP 头像图片/)
  const textUpload = await upload(projectId, Buffer.from('plain text'), 'text/plain')
  assert.equal(textUpload.status, 415)
  assert.match(textUpload.body.error, /仅支持 PNG\/JPG\/WebP/)
  const corrupt = await upload(projectId, TINY_PNG.subarray(0, 20), 'image/png')
  assert.equal(corrupt.status, 400)
  assert.equal(corrupt.body.code, 'AVATAR_CORRUPT')
  assert.match(corrupt.body.error, /已损坏/)
  const mismatch = await upload(projectId, TINY_PNG, 'image/jpeg')
  assert.equal(mismatch.status, 400)
  assert.equal(mismatch.body.code, 'AVATAR_TYPE_MISMATCH')
  assert.match(mismatch.body.error, /类型不一致/)
  const noProject = await upload(undefined, TINY_PNG, 'image/png')
  assert.equal(noProject.status, 400)
  assert.equal(noProject.body.code, 'BAD_REQUEST')
  const missingProject = await upload('P-404', TINY_PNG, 'image/png')
  assert.equal(missingProject.status, 404)
  assert.equal(missingProject.body.code, 'PROJECT_NOT_FOUND')

  // RPC bindBox accepts identity (preset + jobTitle) and snapshot exposes identity/avatar.
  r = await rpc('bindBox', { projectId, sessionId: 'session-avatar-a', name: '预设身份框', responsibilities: '身份职责', scopePaths: ['src'], identity: { avatarKind: 'preset', presetId: 'preset-3', jobTitle: '  界面工程师  ' } })
  assert.equal(r.ok, true, r.error)
  const boxA = r.value.boxId
  r = await rpc('state', { projectId })
  assert.equal(r.ok, true, r.error)
  let viewA = r.value.project.boxes.find(box => box.id === boxA)
  assert.equal(viewA.name, '预设身份框')
  assert.equal(viewA.identity.avatarKind, 'preset')
  assert.equal(viewA.identity.presetId, 'preset-3')
  assert.equal(viewA.identity.jobTitle, '界面工程师')
  assert.equal(viewA.identity.jobTitleSource, 'custom')
  assert.deepEqual(viewA.avatar, { kind: 'preset', presetId: 'preset-3' })

  // RPC bindBox accepts uploaded imageRef + jobTitle; avatar URL returned by snapshot is directly usable.
  r = await rpc('bindBox', { projectId, sessionId: 'session-avatar-b', name: '上传身份框', responsibilities: '身份职责', scopePaths: ['src'], identity: { avatarKind: 'upload', imageRef: uploaded.body.imageRef, jobTitle: '视觉设计师' } })
  assert.equal(r.ok, true, r.error)
  const boxB = r.value.boxId
  r = await rpc('state', { projectId })
  const viewB = r.value.project.boxes.find(box => box.id === boxB)
  assert.equal(viewB.identity.avatarKind, 'upload')
  assert.equal(viewB.identity.imageRef.url, uploaded.body.avatarUrl)
  assert.deepEqual(viewB.avatar, {
    kind: 'upload', id: uploaded.body.imageRef.id, url: uploaded.body.avatarUrl,
    mediaType: 'image/png', bytes: TINY_PNG.length, sha256: uploaded.body.imageRef.sha256,
  })
  assert.equal(viewB.identity.jobTitle, '视觉设计师')
  assert.equal(viewB.identity.jobTitleSource, 'custom')
  assert.equal(viewB.name, '上传身份框')
  assert.equal(viewB.responsibilities, '身份职责')
  assert.deepEqual(viewB.scopePaths, ['src'])
  const avatarGet = await readRoute.fetch(new Request(`http://127.0.0.1:3080${viewB.avatar.url}`))
  assert.equal(avatarGet.status, 200)
  assert.deepEqual(Buffer.from(await avatarGet.arrayBuffer()), TINY_PNG)

  // Edit: jobTitle only keeps avatar; clear avatar falls back derived; invalid input returns clear errors.
  r = await rpc('updateBox', { projectId, boxId: boxA, patch: { identity: { jobTitle: '首席界面工程师' } } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  viewA = r.value.project.boxes.find(box => box.id === boxA)
  assert.equal(viewA.identity.jobTitle, '首席界面工程师')
  assert.deepEqual(viewA.avatar, { kind: 'preset', presetId: 'preset-3' })
  r = await rpc('updateBox', { projectId, boxId: boxA, patch: { identity: { avatarKind: '' } } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  viewA = r.value.project.boxes.find(box => box.id === boxA)
  assert.deepEqual(viewA.avatar, { kind: 'derived' })
  assert.equal(viewA.identity.avatarFallbackReason, 'no_custom')
  assert.equal(viewA.identity.jobTitle, '首席界面工程师')
  r = await rpc('updateBox', { projectId, boxId: boxA, patch: { identity: { jobTitle: '字'.repeat(41) } } })
  assert.equal(r.ok, false)
  assert.match(r.error, /职位名称最多 40 个字/)
  r = await rpc('updateBox', { projectId, boxId: boxB, patch: { identity: { avatarKind: 'upload', imageRef: { id: 'av-missing-upload' } } } })
  assert.equal(r.ok, false)
  assert.match(r.error, /头像图片不存在或已失效/)
  r = await rpc('updateBox', { projectId, boxId: boxB, patch: { identity: { avatarKind: 'preset', presetId: 'preset-unknown' } } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  const viewBUnknown = r.value.project.boxes.find(box => box.id === boxB)
  assert.deepEqual(viewBUnknown.avatar, { kind: 'derived' })
  assert.equal(viewBUnknown.identity.avatarFallbackReason, 'unknown_preset')
  assert.equal(viewBUnknown.identity.jobTitle, '视觉设计师')

  // Persistence: state.json contains the stored custom identity (not only the resolved snapshot view).
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'state.json'), 'utf8')).projects.find(project => project.id === projectId)
  assert.deepEqual(saved.boxes.find(box => box.id === boxA).identity, { avatarKind: '', presetId: '', imageRef: null, jobTitle: '首席界面工程师' })
  assert.deepEqual(saved.boxes.find(box => box.id === boxB).identity, { avatarKind: 'preset', presetId: 'preset-unknown', imageRef: null, jobTitle: '视觉设计师' })
})

test('T-49 host：管家工具说明含 overlapSummary 一句摘要汇报口径，保留 R-10 与分工模式规则', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-t49-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  let r = await rpc('createProject', { name: '重叠摘要工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  const stewardId = r.value.project.stewardSessionId
  fake.ensureAgent(stewardId)
  const tools = fake.agentTools.get(stewardId)
  const board = tools.get('collab_board_overview').description
  const propose = tools.get('collab_propose_plan').description
  const ledger = tools.get('collab_read_ledger').description
  // New T-49 reporting rule in all related steward tool descriptions.
  assert.match(board, /overlapSummary/)
  assert.ok(board.includes('向用户汇报影响范围重叠时只用 overlapSummary 的一句摘要'))
  assert.ok(board.includes('方案卡「影响范围校验」'))
  assert.ok(board.includes('不把文件清单或账本长明细贴进对话'))
  assert.match(propose, /overlapSummary/)
  assert.ok(propose.includes('向用户汇报影响范围重叠时只用其中一句摘要'))
  assert.ok(propose.includes('方案卡「影响范围校验」'))
  assert.ok(propose.includes('不把文件清单或账本长明细贴进对话'))
  assert.match(ledger, /overlapSummary/)
  assert.ok(ledger.includes('向用户汇报影响范围重叠时只用 overlapSummary 的一句摘要'))
  assert.ok(ledger.includes('方案卡「影响范围校验」'))
  assert.ok(ledger.includes('不把账本长明细贴进对话'))
  // R-10 rules preserved.
  for (const token of ['拆解前必须先调用本工具查看任务板', 'collab_read_ledger', '不能猜测其他协作框已做过什么', 'alignment']) {
    assert.ok(board.includes(token), `board description missing R-10 token: ${token}`)
  }
  for (const token of ['toolBoardOverview', 'collab_read_ledger', '不能猜测其他协作框已做过什么', '引用具体任务号或账本', '可能重复，先看账本']) {
    assert.ok(propose.includes(token), `propose description missing R-10 token: ${token}`)
  }
  assert.ok(ledger.includes('可能重复，先看账本'))
  assert.ok(ledger.includes('不能猜测其他协作框已做过什么'))
  // Division/orchestration mode rules preserved.
  assert.ok(propose.includes('每个协作框原则上只给一个完整工作包'))
  assert.ok(propose.includes('不写实现子步骤'))
  assert.ok(propose.includes('内部实现由协作框自行规划'))
  assert.ok(board.includes('reportSummary'))
  assert.ok(board.includes('taskId'))
  assert.ok(board.includes('full=true'))
})

test('T-50 host：里程碑 startAt/停止自主 RPC；自主范围内 approval/request 自动放行并留痕，范围外/停止后放行关闭', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-t50-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }
  const localAt = ms => {
    const d = new Date(ms)
    const p = n => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
  }
  let r = await rpc('createProject', { name: '自主工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  fake.addSession('session-t50-a', repo, 'expert-a')
  fake.ensureAgent('session-t50-a')
  fake.addSession('session-t50-unbound', repo, 'expert-b')
  fake.ensureAgent('session-t50-unbound')
  r = await rpc('bindBox', { projectId, sessionId: 'session-t50-a', name: '自主框', responsibilities: '自主测试', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  r = await rpc('updateBox', { projectId, boxId: 'BX-1', patch: { stewardControllable: true } })
  assert.equal(r.ok, true, r.error)

  // saveMilestone startAt passthrough + validation + rename preserves startAt + stopMilestoneAutonomy RPC.
  const past = localAt(Date.now() - 60_000)
  r = await rpc('saveMilestone', { projectId, name: 'M-Host', startAt: past })
  assert.equal(r.ok, true, r.error)
  const milestoneId = r.value.milestoneId
  assert.equal(r.value.startAt, past)
  r = await rpc('state', { projectId })
  let milestone = r.value.project.milestones.find(m => m.id === milestoneId)
  assert.equal(milestone.startAt, past)
  assert.equal(milestone.autonomyStatus, 'active')
  assert.equal(milestone.autonomyActive, true)
  r = await rpc('saveMilestone', { projectId, id: milestoneId, name: 'M-Host-renamed' })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  milestone = r.value.project.milestones.find(m => m.id === milestoneId)
  assert.equal(milestone.name, 'M-Host-renamed')
  assert.equal(milestone.startAt, past, 'omitted startAt preserves existing value')
  // T-3: offPeak switch passes through saveMilestone RPC, is visible in snapshot, and validates type.
  r = await rpc('saveMilestone', { projectId, name: 'M-OffHost', offPeak: true })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.offPeak, true)
  const offMilestoneId = r.value.milestoneId
  r = await rpc('state', { projectId })
  let offMilestone = r.value.project.milestones.find(m => m.id === offMilestoneId)
  assert.equal(offMilestone.offPeak, true)
  assert.equal(offMilestone.autonomyActive, r.value.offPeakWindow.active)
  assert.equal(offMilestone.autonomyStatus, r.value.offPeakWindow.active ? 'active' : 'scheduled')
  assert.equal(r.value.offPeakWindow.timezone, 'Asia/Shanghai')
  // R-8: project-level custom off-peak schedule (工程设置) passes through updateProject config; blank = DeepSeek default.
  assert.equal(r.value.project.config.offPeak.custom, '')
  assert.equal(r.value.offPeakWindow.mode, 'deepseek')
  assert.match(r.value.offPeakWindow.summary, /09:00–12:00/)
  r = await rpc('updateProject', { projectId, config: { offPeak: { custom: '22:00-08:00，12:00-14:00' } } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  assert.equal(r.value.project.config.offPeak.custom, '22:00-08:00, 12:00-14:00')
  assert.equal(r.value.offPeakWindow.mode, 'custom')
  assert.equal(r.value.offPeakWindow.custom, '22:00-08:00, 12:00-14:00')
  assert.match(r.value.offPeakWindow.windowText, /自定义闲时/)
  r = await rpc('updateProject', { projectId, config: { offPeak: { custom: '25:00-08:00' } } })
  assert.equal(r.ok, false)
  assert.match(r.error, /闲时时段格式不正确/)
  r = await rpc('updateProject', { projectId, config: { offPeak: { custom: '' } } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  assert.equal(r.value.project.config.offPeak.custom, '')
  assert.equal(r.value.offPeakWindow.mode, 'deepseek')
  r = await rpc('saveMilestone', { projectId, name: 'M-OffBad', offPeak: 'true' })
  assert.equal(r.ok, false)
  assert.match(r.error, /闲时开关必须为布尔值/)
  r = await rpc('saveMilestone', { projectId, id: milestoneId, name: 'M-Host-renamed', startAt: '2026/12/28 10:00' })
  assert.equal(r.ok, false)
  assert.match(r.error, /开始时间格式应为本地日期时间/)

  // A task under the reached autonomous milestone dispatches; approval/request handler auto-allows it once.
  r = await rpc('addManualTask', {
    projectId, title: '审批放行任务', description: '审批测试', acceptanceCriteria: ['通过'], boxId: 'BX-1',
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId, touches: ['host/approve.js'],
  })
  assert.equal(r.ok, true, r.error)
  const taskId = r.value.taskId
  r = await rpc('state', { projectId })
  let task = r.value.project.tasks.find(item => item.id === taskId)
  assert.equal(task.status, 'running')
  assert.equal(task.autonomyActive, true)
  const handlers = fake.listeners.get('approval/request') || []
  assert.ok(handlers.length >= 1, 'T-50 approval/request waterfall listener registered')
  let nextCalls = 0
  const outcome = await handlers[0](
    { agent: fake.agents.get('session-t50-a'), toolName: 'bash', callId: 'call-host-1', reason: '需要批准命令' },
    () => { nextCalls += 1; return Promise.resolve('rejected') },
  )
  assert.equal(outcome, 'allowed-once')
  assert.equal(nextCalls, 0, 'autonomy approval claims the request before falling back')
  r = await rpc('state', { projectId })
  const audit = r.value.project.autonomyAudit.find(a => a.action === 'approval_allowed')
  assert.ok(audit)
  assert.equal(audit.taskId, taskId)
  assert.equal(audit.milestoneId, milestoneId)
  assert.equal(audit.approval.toolName, 'bash')
  assert.equal(audit.approval.callId, 'call-host-1')
  task = r.value.project.tasks.find(item => item.id === taskId)
  const taskDetail = await rpc('taskDetail', { projectId, taskId })
  assert.equal(taskDetail.ok, true, taskDetail.error)
  assert.ok(taskDetail.value.events.some(e => e.type === 'autonomy_approval_allowed' && e.payload?.auto === true && e.payload?.approval?.toolName === 'bash'))

  // Out-of-scope session (not bound to the running task) falls through to next().
  const beforeDenied = r.value.project.autonomyAudit.length
  let next2 = 0
  const outOfScope = await handlers[0](
    { agent: fake.agents.get('session-t50-unbound'), toolName: 'bash', callId: 'call-host-out' },
    () => { next2 += 1; return Promise.resolve('rejected') },
  )
  assert.equal(outOfScope, 'rejected')
  assert.equal(next2, 1)

  // stopMilestoneAutonomy RPC stops subsequent auto-approval immediately (next() called); audit not extended.
  r = await rpc('stopMilestoneAutonomy', { projectId, milestoneId })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.autonomyActive, false)
  r = await rpc('state', { projectId })
  milestone = r.value.project.milestones.find(m => m.id === milestoneId)
  assert.equal(milestone.autonomyStatus, 'stopped')
  assert.ok(milestone.autonomyStoppedAt)
  assert.equal(r.value.project.autonomyAudit.length, beforeDenied)
  let next3 = 0
  const stopped = await handlers[0](
    { agent: fake.agents.get('session-t50-a'), toolName: 'bash', callId: 'call-host-stop' },
    () => { next3 += 1; return Promise.resolve('rejected') },
  )
  assert.equal(stopped, 'rejected')
  assert.equal(next3, 1)
  r = await rpc('state', { projectId })
  assert.equal(r.value.project.autonomyAudit.length, beforeDenied)
})

test('T-15 host RPC/工具接线：GitHub 绑定校验与读取、只读连接未配置状态、发布单查询、BX-3 工具注册与越权拒绝', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-host-gh-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  git(repo, 'init', '-b', 'main')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'user.email', 'test@example.com')
  fs.writeFileSync(path.join(repo, 'README.md'), '# demo\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-m', 'init')
  const fake = createFakeDsh(root)
  t.after(async () => {
    for (const dispose of fake.disposers.reverse()) { try { await dispose() } catch { /* ignore */ } }
    process.env.DSH_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  })
  apply(fake.ctx, { stateFile: path.join(root, 'state.json') })
  const route = fake.routes.get('/api/collab-workbench/rpc')
  const rpc = async (action, payload = {}) => {
    const response = await route.fetch(new Request('http://127.0.0.1:3080/api/collab-workbench/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...payload }),
    }))
    return response.json()
  }

  let r = await rpc('createProject', { name: 'GitHub 接线工程', workspaceDir: repo })
  assert.equal(r.ok, true, r.error)
  const projectId = r.value.projectId
  r = await rpc('state', { projectId })
  assert.equal(r.value.project.config.github.owner, '')
  assert.equal(r.value.project.config.github.baselineBranch, 'main')
  assert.equal(r.value.project.config.github.executorBoxId, 'BX-3')
  assert.deepEqual(r.value.project.githubSubmissions, [])

  fake.addSession('session-gh-box', repo, 'expert-a')
  fake.ensureAgent('session-gh-box')
  r = await rpc('bindBox', { projectId, sessionId: 'session-gh-box', name: 'git代码提交', responsibilities: '仅仅负责向github提交代码', scopePaths: ['src'] })
  assert.equal(r.ok, true, r.error)
  const boxTools = fake.agentTools.get('session-gh-box')
  assert.ok(boxTools.has('collab_github_submission'), '协作框应注册 GitHub 发布单工具')
  const tool = boxTools.get('collab_github_submission')
  assert.deepEqual(tool.parameters.properties.action.enum, ['list', 'get', 'claim', 'report'])
  assert.ok(tool.output.schema.properties.detail)
  // Default executor is BX-3; the first bound box is BX-1 and must be rejected by the engine.
  const denied = await tool.execute({ action: 'list' }, { agent: fake.agents.get('session-gh-box') })
  assert.equal(denied.ok, false)
  assert.match(denied.note, /仅发布执行者/)

  // RPC saves non-secret binding config; invalid GitHub URL is rejected.
  r = await rpc('updateProject', {
    projectId,
    config: { github: { repoPath: repo, owner: 'octo', repo: 'demo', baselineBranch: 'main', executorBoxId: 'BX-1', authorName: 'Bot', authorEmail: 'bot@example.com' } },
  })
  assert.equal(r.ok, true, r.error)
  r = await rpc('state', { projectId })
  assert.equal(r.value.project.config.github.repoPath, repo)
  assert.equal(r.value.project.config.github.owner, 'octo')
  assert.equal(r.value.project.config.github.repo, 'demo')
  assert.equal(r.value.project.config.github.executorBoxId, 'BX-1')
  assert.equal(JSON.stringify(r.value.project.config.github).includes('token'), false)
  r = await rpc('updateProject', { projectId, config: { github: { repoUrl: 'https://gitlab.com/x/y' } } })
  assert.equal(r.ok, false)
  assert.match(r.error, /地址不合法/)

  // Read-only connection with no configured repo path returns not_configured without calling gh/network.
  r = await rpc('updateProject', { projectId, config: { github: { repoPath: '' } } })
  assert.equal(r.ok, true, r.error)
  r = await rpc('githubConnection', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.value.status, 'not_configured')
  assert.equal(r.value.checks.ghInstalled, false)

  // Preview/submission RPCs are wired; no external-write RPC exists.
  r = await rpc('githubPreview', { projectId })
  assert.equal(r.ok, false)
  assert.match(r.error, /没有已验收|发布绑定不完整/)
  r = await rpc('githubSubmission', { projectId, submissionId: 'SUB-404' })
  assert.equal(r.ok, false)
  assert.match(r.error, /发布单不存在/)
  r = await rpc('githubRetrySubmission', { projectId, submissionId: 'SUB-404' })
  assert.equal(r.ok, false)
  r = await rpc('githubSubmissions', { projectId })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.value.submissions, [])
  r = await rpc('githubPush', { projectId })
  assert.equal(r.ok, false)
  assert.match(r.error, /未知操作/)

  // Now the bound box is the configured executor: list works through the registered tool.
  const listed = await tool.execute({ action: 'list' }, { agent: fake.agents.get('session-gh-box') })
  assert.equal(listed.ok, true)
  assert.match(listed.note, /共有 0 条发布单/)
  assert.equal(listed.detail, '[]')
})
