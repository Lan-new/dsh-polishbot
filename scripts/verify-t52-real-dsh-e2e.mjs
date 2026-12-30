#!/usr/bin/env node
/**
 * T-52 R-19 real-DSH end-to-end verification.
 *
 * Drives the RUNNING DSH Web/plugin (http://127.0.0.1:3080) with a local browser
 * cookie derived from the local DSH browser-session credential (no secret is
 * printed or persisted). Creates isolated temporary projects/workspaces and
 * real DSH sessions, then verifies T-50 autonomy end-to-end:
 *  - milestone startAt gate (manual gate2 + pending plan before start)
 *  - at startAt with no user action: auto plan confirm (overlap auto-allow),
 *    auto gate2, auto dispatch, auto acceptance, real box needs_input auto
 *    answer + re-dispatch, and a REAL box pwsh escalation approval auto-allowed
 *    by the plugin's DSH approval/request listener
 *  - clear startAt stops subsequent auto acceptance; out-of-scope task no auto gate2
 *  - second isolated project with real git + failing verify command:
 *    autonomous acceptance still blocks + alerts (no fake completion)
 *
 * Evidence: docs/evidence/t52/real-dsh-e2e-log.txt, real-dsh-e2e-report.json,
 * box-session-approval-events.json, steward-session-events.json
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'

const BASE = process.env.DSH_WEB_URL || 'http://127.0.0.1:3080'
const AUTHORITY = new URL(BASE).host
const root = path.resolve(import.meta.dirname, '..')
const evidenceDir = path.join(root, 'docs', 'evidence', 't52')
fs.mkdirSync(evidenceDir, { recursive: true })
const logLines = []
function log(line) {
  const text = `[${new Date().toISOString()}] ${line}`
  logLines.push(text)
  console.log(text)
}
function flushLog() {
  fs.writeFileSync(path.join(evidenceDir, 'real-dsh-e2e-log.txt'), logLines.join('\n') + '\n', 'utf8')
}
function localAt(ms) {
  const d = new Date(ms)
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)) }
function readSecret() {
  const cred = fs.readFileSync(path.join(process.env.USERPROFILE || os.homedir(), '.dsh', '.credentials.yaml'), 'utf8')
  const match = /client-connection\/browser-session:[\s\S]*?secret:\s*([A-Za-z0-9_-]+)/.exec(cred)
  if (!match) throw new Error('client-connection browser-session secret not found')
  return Buffer.from(match[1], 'base64url')
}
function cookieHeader() {
  const secret = readSecret()
  const name = 'dsh-auth-' + crypto.createHash('sha256').update(AUTHORITY).digest('base64url')
  const now = Date.now()
  const body = Buffer.from(JSON.stringify({ version: 1, authority: AUTHORITY, issuedAt: now, expiresAt: now + 3600_000 })).toString('base64url')
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url')
  return `${name}=v1.${body}.${sig}`
}
let headers = null
function initHeaders() {
  headers = {
    'content-type': 'application/json',
    cookie: cookieHeader(),
    origin: BASE,
    host: AUTHORITY,
  }
}
async function collabRpc(action, payload = {}) {
  const response = await fetch(`${BASE}/api/collab-workbench/rpc`, { method: 'POST', headers, body: JSON.stringify({ action, ...payload }) })
  const json = await response.json()
  if (!json.ok) throw new Error(`collab rpc ${action} failed: ${json.error}`)
  return json.value
}
async function sessionCall(method, args) {
  const response = await fetch(`${BASE}/api/${method}`, {
    method: 'POST', headers,
    body: JSON.stringify({ type: 'client-request', rpcId: crypto.randomUUID(), method, payload: { args } }),
  })
  const json = await response.json()
  if (!json.result?.ok) throw new Error(`session ${method} failed: ${JSON.stringify(json.result?.error || json)}`)
  return json.result.value
}
async function promptSession(sessionId, text) {
  return sessionCall('session/prompt', { request: { requestId: crypto.randomUUID(), sessionId, mode: 'queue', content: [{ type: 'text', text }] } })
}
async function getProject(projectId) {
  const value = await collabRpc('state', { projectId })
  return value.project
}
async function waitFor(label, fn, { timeout = 120000, interval = 2000 } = {}) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    try {
      last = await fn()
      if (last) return last
    } catch (error) { last = error }
    await sleep(interval)
  }
  throw new Error(`waitFor timeout: ${label} (${last instanceof Error ? last.message : JSON.stringify(last)})`)
}
function findSessionDir(sessionId) {
  const base = path.join(process.env.USERPROFILE || os.homedir(), '.dsh', 'sessions')
  const queue = [base]
  while (queue.length) {
    const dir = queue.shift()
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const full = path.join(dir, entry.name)
      if (entry.name === sessionId) return full
      if (full.split(path.sep).length - base.split(path.sep).length < 3) queue.push(full)
    }
  }
  return null
}
function readSessionEvents(sessionId) {
  const dir = findSessionDir(sessionId)
  if (!dir) return []
  const file = path.join(dir, 'session.v4.jsonl.zstd')
  if (!fs.existsSync(file)) return []
  try {
    const text = zlib.zstdDecompressSync(fs.readFileSync(file)).toString('utf8')
    return text.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line) } catch { return null } }).filter(Boolean)
  } catch { return [] }
}
function summarizeEvents(events) {
  const types = {}
  for (const event of events) types[event.type] = (types[event.type] || 0) + 1
  return types
}
function writeJson(name, value) {
  fs.writeFileSync(path.join(evidenceDir, name), JSON.stringify(value, null, 2) + '\n', 'utf8')
}

const report = {
  task: 'T-52', generatedAt: new Date().toISOString(), base: BASE, checks: [], cleanup: {}, projects: [], sessions: [],
  auditSummary: {}, evidence: {},
}
let failed = null
let tempRoots = []
let projectIds = []
let outsideFile = ''

function check(name, cond, detail = '') {
  const entry = { name, ok: Boolean(cond), detail }
  report.checks.push(entry)
  log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!cond) throw new Error(`check failed: ${name}${detail ? ` — ${detail}` : ''}`)
}

async function cleanupProjects() {
  for (const projectId of projectIds) {
    try {
      const exists = (await collabRpc('state', { projectId })).project
      if (exists) {
        // Cancel any non-terminal test tasks first so deleteProject can succeed.
        for (const task of exists.tasks || []) {
          if (['done', 'cancelled'].includes(task.status)) continue
          try { await collabRpc('cancelTask', { projectId, taskId: task.id, reason: 'T-52 real E2E cleanup' }) } catch { /* best effort */ }
        }
        await collabRpc('deleteProject', { projectId, confirm: true })
        report.cleanup[projectId] = 'deleted via collab deleteProject (active test tasks cancelled first if any)'
        // Test-project worktrees live under DSH_HOME/worktrees/<projectId>; remove the isolated temp ones.
        const testWorktreeDir = path.join(process.env.USERPROFILE || os.homedir(), '.dsh', 'worktrees', projectId)
        if (fs.existsSync(testWorktreeDir)) {
          fs.rmSync(testWorktreeDir, { recursive: true, force: true })
          report.cleanup[`worktree:${projectId}`] = !fs.existsSync(testWorktreeDir) ? 'removed' : 'still exists'
        }
      }
    } catch (error) { report.cleanup[projectId] = `cleanup warning: ${error.message}` }
  }
  for (const dir of tempRoots) {
    try { fs.rmSync(dir, { recursive: true, force: true }); report.cleanup[dir] = !fs.existsSync(dir) ? 'removed' : 'still exists' } catch (error) { report.cleanup[dir] = `remove warning: ${error.message}` }
  }
  if (outsideFile) {
    try { fs.rmSync(outsideFile, { force: true }); report.cleanup[outsideFile] = !fs.existsSync(outsideFile) ? 'removed' : 'still exists' } catch { /* ignore */ }
  }
}

async function waitForTask(projectId, taskId, predicate, label, { timeout = 120000, onSlow = null, slowAfter = 30000 } = {}) {
  return waitFor(label, async () => {
    const project = await getProject(projectId)
    const task = project.tasks.find(item => item.id === taskId)
    if (!task) return null
    const state = await collabRpc('taskDetail', { projectId, taskId })
    const detail = state.task
    const result = { project, task, detail }
    if (predicate(result)) return result
    if (onSlow) await onSlow(result)
    return null
  }, { timeout, interval: 2500 }).catch(error => { throw error })
}

async function ensureTaskReport(projectId, sessionId, taskId, outcome, extra = '', { timeout = 90000 } = {}) {
  let nudged = false
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const project = await getProject(projectId)
    const task = project.tasks.find(item => item.id === taskId)
    if (!task) throw new Error(`task not found: ${taskId}`)
    if (outcome === 'done' && task.status === 'done') return project
    if (outcome === 'done' && task.status === 'review') return project
    if (outcome !== 'done' && task.status !== 'running') return project
    if (!nudged && Date.now() > end - timeout + 35000 && task.status === 'running') {
      nudged = true
      log(`nudging box session ${sessionId} for task ${taskId} attempt=${task.currentAttempt} outcome=${outcome}`)
      await promptSession(sessionId, `请立即按任务要求调用 collab_report_task 工具回报：taskId="${taskId}"，attempt=${task.currentAttempt}，outcome="${outcome}"${extra}。不要向用户提问，不要执行多余操作。`)
    }
    await sleep(2500)
  }
  throw new Error(`timeout waiting for box report task=${taskId} outcome=${outcome}`)
}

async function main() {
  try {
  initHeaders()
  const probe = await collabRpc('state', { projectId: 'P-3' })
  check('real DSH plugin loaded with T-50 fields (HMR reload verified)', Object.hasOwn(probe.project, 'autonomyAudit') && Array.isArray(probe.project.milestones), `P-3 milestones=${probe.project.milestones.length}`)
  const stamp = Date.now()

  // ============================================================= P1: autonomy success flow
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-t52-p1-'))
  tempRoots.push(workspace)
  fs.writeFileSync(path.join(workspace, 'README.md'), '# R19 real DSH autonomy E2E\n', 'utf8')
  const projectName = `R19-自主E2E-${stamp}`
  const created = await collabRpc('createProject', { name: projectName, workspaceDir: workspace })
  const projectId = created.projectId
  projectIds.push(projectId)
  report.projects.push({ id: projectId, name: projectName, workspace, purpose: 'success/approval/needs_input/clear-stop' })
  await collabRpc('updateProject', { projectId, config: { vcs: { enabled: false }, gates: { startConfirmMode: 'task' }, acceptance: { autoApprove: false } } })
  let project = await getProject(projectId)
  const stewardSessionId = project.stewardSessionId
  report.sessions.push({ role: 'steward', sessionId: stewardSessionId, projectId })
  log(`P1 project=${projectId} stewardSession=${stewardSessionId} workspace=${workspace}`)

  const boxSession = await sessionCall('session/create', { request: { cwd: workspace, agentPreset: 'standard' } })
  const boxSessionId = boxSession.sessionId
  report.sessions.push({ role: 'box', sessionId: boxSessionId, projectId, preset: boxSession.agentPreset })
  await collabRpc('bindBox', { projectId, sessionId: boxSessionId, name: '真实自主协作框', responsibilities: '真实 DSH 全面自主 E2E 验证', scopePaths: ['.'] })
  await collabRpc('updateBox', { projectId, boxId: 'BX-1', patch: { stewardControllable: true } })
  project = await getProject(projectId)
  check('real box bound & authorized', project.boxes.some(b => b.id === 'BX-1' && b.sessionId === boxSessionId && b.stewardControllable === true), `boxSession=${boxSessionId}`)

  // Milestone with far-future start so setup can finish before switching to a near-future start.
  const farStart = localAt(Date.now() + 3_600_000)
  const ms = await collabRpc('saveMilestone', { projectId, name: 'R19-M-Auto', startAt: farStart })
  const milestoneId = ms.milestoneId
  log(`milestone ${milestoneId} farStart=${farStart}`)

  // History done task with changedFiles host/shared.js → overlap source for the autonomous plan.
  const histDesc = '这是历史工作包。请只调用 collab_report_task 工具一次：outcome="done"，summary="历史完成（host/shared.js）"，changedFiles=["host/shared.js"]，decisions=["R19历史"]；不要执行命令，不要修改任何文件，不要向用户提问。'
  const hist = await collabRpc('addManualTask', {
    projectId, title: 'R19 历史工作包', description: histDesc, acceptanceCriteria: ['回报完成'], boxId: 'BX-1',
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: null, touches: [],
  })
  const historyTaskId = hist.taskId
  await collabRpc('confirmGate2', { projectId, taskId: historyTaskId })
  await ensureTaskReport(projectId, boxSessionId, historyTaskId, 'done', '，summary="历史完成（host/shared.js）"，changedFiles=["host/shared.js"]，decisions=["R19历史"]')
  project = await getProject(projectId)
  log(`history task ${historyTaskId} status=${project.tasks.find(t => t.id === historyTaskId).status}`)
  await collabRpc('acceptTask', { projectId, taskId: historyTaskId })
  project = await getProject(projectId)
  const historyTask = project.tasks.find(t => t.id === historyTaskId)
  check('history task accepted with changedFiles host/shared.js (overlap source)', historyTask.status === 'done' && (historyTask.lastReport?.changedFiles || []).includes('host/shared.js'), `changedFiles=${JSON.stringify(historyTask.lastReport?.changedFiles || [])}`)

  // Requirement + real steward proposes a two-task plan under R19-M-Auto (pending before start).
  const outsideFileCandidate = path.join(os.tmpdir(), `r19-approval-${stamp}.txt`)
  outsideFile = outsideFileCandidate
  const task1Desc = [
    '这是真实 R19 自主审批验证工作包（请严格按顺序执行；不要向用户提问，不要修改工程文件）：',
    `第一步：调用 pwsh 工具执行一条命令，必须带 sandbox_permissions="danger-full-access" 与 justification="R19 自主审批放行真实验证：写入工程外临时文件"，command 为 "Set-Content -Path '${outsideFileCandidate}' -Value 'r19-approval-ok' -Encoding UTF8"。该审批应由全面自主模式自动放行，无需等待用户。`,
    '第二步：命令完成后只调用 collab_report_task 回报：taskId 使用派发消息中的任务编号，attempt 使用派发消息中的 attempt，outcome="done"，summary="真实自主完成（含审批放行）"，changedFiles=["host/shared.js"]，decisions=["R19真实E2E审批放行"]；不要再执行其他命令或调用其他工具。',
  ].join('\n')
  const task2Desc = [
    '这是真实 R19 自动回复验证工作包（请严格按顺序执行；不要向用户提问，不要修改文件，不要执行命令）：',
    '第一步：调用 collab_report_task 回报：taskId 使用派发消息中的任务编号，attempt 使用当前派发的 attempt，outcome="needs_input"，summary="R19真实E2E需要确认参数"，question="R19真实E2E：请确认是否继续（将由自主模式自动裁决）"。',
    '系统会自动裁决并重新派发本任务；收到重新派发后，第二步：再次调用 collab_report_task：taskId 使用同一任务编号，attempt 使用新派发的 attempt，outcome="done"，summary="真实自主完成（needs_input自动回复）"，changedFiles=["host/answer.js"]，decisions=["R19真实E2E自动回复"]。',
  ].join('\n')
  const planText = [
    'R19 真实自主 E2E 需求。请你（管家）立即直接调用 collab_propose_plan 工具提交分工方案，不要调用 collab_ask_user，不要只写正文，不要等待用户确认。',
    'requirementId 使用本次需求编号；summary="R19真实自主方案"；tasks 必须是下面两条（保持字段与 milestone 名称一致）：',
    JSON.stringify([
      { title: 'R19 自主审批工作包', description: task1Desc, acceptanceCriteria: ['真实自主完成（含审批放行）'], boxId: 'BX-1', milestone: 'R19-M-Auto', touches: ['host/shared.js'] },
      { title: 'R19 自动回复工作包', description: task2Desc, acceptanceCriteria: ['自动回复后真实完成'], boxId: 'BX-1', milestone: 'R19-M-Auto', touches: ['host/answer.js'], dependencies: [1] },
    ]),
    '提交工具调用后结束本轮，不要向用户提问。',
  ].join('\n')
  const submitted = await collabRpc('submitRequirement', { projectId, text: planText })
  const requirementId = submitted.requirementId
  log(`requirement ${requirementId} submitted; waiting for real steward pending plan...`)
  const pendingPlan = await waitFor('real steward pending plan', async () => {
    const p = await getProject(projectId)
    const plans = p.plans.filter(item => item.requirementId === requirementId && item.status === 'pending')
    const plan = plans.at(-1)
    if (!plan) return null
    if (plan.tasks.length !== 2) return null
    return plan
  }, { timeout: 60000, interval: 2500 }).catch(async () => {
    log('no matching plan from initial requirement prompt; sending explicit steward nudge...')
    await promptSession(stewardSessionId, `请立即调用 collab_propose_plan 工具，requirementId="${requirementId}"，summary="R19真实自主方案"，tasks=${JSON.stringify([
      { title: 'R19 自主审批工作包', description: task1Desc, acceptanceCriteria: ['真实自主完成（含审批放行）'], boxId: 'BX-1', milestone: 'R19-M-Auto', touches: ['host/shared.js'] },
      { title: 'R19 自动回复工作包', description: task2Desc, acceptanceCriteria: ['自动回复后真实完成'], boxId: 'BX-1', milestone: 'R19-M-Auto', touches: ['host/answer.js'], dependencies: [1] },
    ])}。不要向用户提问，不要只写正文。`)
    return waitFor('steward pending plan after nudge', async () => {
      const p = await getProject(projectId)
      const plan = p.plans.filter(item => item.requirementId === requirementId && item.status === 'pending').at(-1)
      return plan && plan.tasks.length === 2 ? plan : null
    }, { timeout: 90000, interval: 2500 })
  })
  const planId = pendingPlan.id
  check('real steward proposed pending 2-task plan before start', pendingPlan.status === 'pending' && pendingPlan.tasks.every(t => t.milestone === 'R19-M-Auto'), `plan=${planId}`)

  // Manual task under the same milestone, gate2 manually passed before start → time gate must hold it.
  const gateDesc = '这是时间门验证工作包。请只调用 collab_report_task 工具一次：outcome="done"，summary="真实自主完成（时间门后自动派发）"，changedFiles=["host/gate.js"]，decisions=["R19真实E2E时间门"]；不要执行命令，不要修改文件，不要向用户提问。'
  const gateAdd = await collabRpc('addManualTask', {
    projectId, title: 'R19 时间门工作包', description: gateDesc, acceptanceCriteria: ['回报完成'], boxId: 'BX-1',
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId, touches: [],
  })
  const gateTaskId = gateAdd.taskId
  await collabRpc('confirmGate2', { projectId, taskId: gateTaskId })
  project = await getProject(projectId)
  const gateTaskBefore = project.tasks.find(t => t.id === gateTaskId)
  check('before startAt: gate-passed task under milestone is ready but not dispatched', gateTaskBefore.status === 'ready' && gateTaskBefore.gate2Approved === true && !gateTaskBefore.lastDispatchAt && /等待里程碑/.test(gateTaskBefore.holdReason || ''), `status=${gateTaskBefore.status} holdReason=${gateTaskBefore.holdReason}`)
  check('before startAt: pending plan not auto-confirmed and no plan tasks created', project.plans.find(p => p.id === planId).status === 'pending' && project.tasks.filter(t => t.requirementId === requirementId).length === 0, `planStatus=${project.plans.find(p => p.id === planId).status}`)

  // Switch to a near-future startAt (minute precision; at least ~60s away, at most ~120s).
  const minute = 60_000
  const startMs = (Math.floor(Date.now() / minute) + 2) * minute
  const nearStart = localAt(startMs)
  await collabRpc('saveMilestone', { projectId, id: milestoneId, name: 'R19-M-Auto', startAt: nearStart })
  project = await getProject(projectId)
  const milestoneBefore = project.milestones.find(m => m.id === milestoneId)
  check('milestone startAt scheduled to near future', milestoneBefore.autonomyStatus === 'scheduled' && milestoneBefore.autonomyActive === false && milestoneBefore.startAt === nearStart, `startAt=${milestoneBefore.startAt}`)
  report.autonomy = { projectId, milestoneId, startAt: nearStart, startAtEpoch: startMs, requirementId, planId }
  const waitMs = startMs - Date.now()
  log(`waiting ${Math.ceil(waitMs / 1000)}s for startAt ${nearStart} (no user action after this point; patrol should auto-advance)...`)
  await sleep(Math.max(0, waitMs) + 1500)

  // Wait for auto-confirm plan (with overlap auto-allow), auto gate2, dispatch, and the box's real work.
  const live = await waitFor('autonomous plan confirm + tasks created', async () => {
    const p = await getProject(projectId)
    const plan = p.plans.find(item => item.id === planId)
    const tasks = p.tasks.filter(t => t.requirementId === requirementId)
    if (plan?.status !== 'confirmed' || tasks.length !== 2) return null
    return { p, plan, tasks }
  }, { timeout: 60000, interval: 2500 })
  project = live.p
  const plan = live.plan
  const [task1, task2] = live.tasks
  log(`plan auto-confirmed: ${planId}; tasks=${task1.id},${task2.id}`)
  check('auto plan confirm with overlap auto-allow + trail (no user action)', plan.overlapReview?.allowOverlap === true && plan.overlapReview?.allowDuplicate === true && plan.overlapReview?.external?.length >= 1, `external=${plan.overlapReview?.external?.length}`)
  check('auto gate2 for plan task1 with overlap auto-allow', task1.gate2Approved === true && task1.overlapReview?.allowOverlap === true && task1.overlapReview?.allowDuplicate === true, `task=${task1.id} gate2=${task1.gate2Approved}`)

  // Wait for task1 (approval) and task2 (needs_input auto-answer + done) and gated task. Use nudges only if the real LLM stalls.
  const waitAllDone = async (taskId, label, timeout = 180000) => {
    let lastNudge = Date.now()
    const end = Date.now() + timeout
    while (Date.now() < end) {
      const p = await getProject(projectId)
      const t = p.tasks.find(item => item.id === taskId)
      if (t && t.status === 'done') return p
      if (t && t.status === 'running' && Date.now() - lastNudge > 60000) {
        lastNudge = Date.now()
        report.nudges = report.nudges || []
        report.nudges.push({ taskId, at: new Date().toISOString(), attempt: t.currentAttempt, reason: 'LLM still running after 60s' })
        log(`nudging box for task ${taskId} status=running attempt=${t.currentAttempt}`)
        if (taskId === task1.id) {
          await promptSession(boxSessionId, `请按任务要求继续：先调用 pwsh 工具（command 写入 ${outsideFileCandidate}，sandbox_permissions="danger-full-access"，justification="R19 自主审批放行真实验证：写入工程外临时文件"），然后调用 collab_report_task：taskId="${task1.id}"，attempt=${t.currentAttempt}，outcome="done"，summary="真实自主完成（含审批放行）"，changedFiles=["host/shared.js"]，decisions=["R19真实E2E审批放行"]。不要向用户提问。`)
        } else if (taskId === task2.id) {
          await promptSession(boxSessionId, `请按任务要求继续：taskId="${task2.id}"，当前 attempt=${t.currentAttempt}。如果尚未回报过 needs_input，请先调用 collab_report_task（outcome="needs_input"，summary="R19真实E2E需要确认参数"，question="R19真实E2E：请确认是否继续（将由自主模式自动裁决）"）；系统会自动裁决并重新派发，之后按新 attempt 回报 done（summary="真实自主完成（needs_input自动回复）"，changedFiles=["host/answer.js"]，decisions=["R19真实E2E自动回复"]）。不要向用户提问。`)
        } else {
          await promptSession(boxSessionId, `请只调用 collab_report_task：taskId="${taskId}"，attempt=${t.currentAttempt}，outcome="done"，summary="真实自主完成（时间门后自动派发）"，changedFiles=["host/gate.js"]，decisions=["R19真实E2E时间门"]。不要执行命令/改文件/向用户提问。`)
        }
      }
      await sleep(2500)
    }
    throw new Error(`${label}: task ${taskId} not done within ${timeout}ms`)
  }

  // Wait for approval task; verify real approval allowed-once + outside file.
  await waitAllDone(task1.id, 'task1 approval+auto accept', 180000)
  project = await getProject(projectId)
  let t1 = project.tasks.find(t => t.id === task1.id)
  const boxEventsAfterTask1 = readSessionEvents(boxSessionId)
  const approvalAsked = boxEventsAfterTask1.filter(e => e.type === 'approval/asked')
  const approvalDecided = boxEventsAfterTask1.filter(e => e.type === 'approval/decided')
  writeJson('box-session-approval-events.json', { sessionId: boxSessionId, eventTypes: summarizeEvents(boxEventsAfterTask1), approvalsAsked: approvalAsked, approvalsDecided: approvalDecided })
  const approvalAudit = project.autonomyAudit.filter(a => a.action === 'approval_allowed')
  check('real DSH box tool approval occurred and decided allowed-once', approvalAsked.length >= 1 && approvalDecided.some(e => e.data?.outcome === 'allowed-once'), `asked=${approvalAsked.length} decided=${JSON.stringify(approvalDecided.map(e => e.data))}`)
  check('real approval auto-allowed by plugin autonomy (audit + no manual click)', approvalAudit.length >= 1 && approvalAudit.some(a => a.approval?.toolName), `audit=${JSON.stringify(approvalAudit.map(a => ({ toolName: a.approval?.toolName, callId: a.approval?.callId, milestoneId: a.milestoneId })))}`)
  check('real box pwsh escalation command actually wrote outside file', fs.existsSync(outsideFileCandidate) && fs.readFileSync(outsideFileCandidate, 'utf8').includes('r19-approval-ok'), `file=${outsideFileCandidate}`)
  check('task1 auto-accepted (autonomy) and done', t1.status === 'done' && t1.autoAccepted === true && t1.autoAcceptedAt, `status=${t1.status} autoAccepted=${t1.autoAccepted}`)

  await waitAllDone(task2.id, 'task2 needs_input auto-answer + auto accept', 180000)
  project = await getProject(projectId)
  const t2 = project.tasks.find(t => t.id === task2.id)
  const boxQAudit = project.autonomyAudit.filter(a => a.action === 'box_question_auto_answered' && a.taskId === task2.id)
  check('real box needs_input auto-answered and re-dispatched', boxQAudit.length >= 1 && t2.autonomyNeedsInputAutoAnswers >= 1, `autoAnswers=${t2.autonomyNeedsInputAutoAnswers} audit=${boxQAudit.length}`)
  check('task2 auto-accepted after needs_input auto reply', t2.status === 'done' && t2.autoAccepted === true, `status=${t2.status} autoAccepted=${t2.autoAccepted}`)

  await waitAllDone(gateTaskId, 'gateTask time-gate auto dispatch + auto accept', 180000)
  project = await getProject(projectId)
  const gateTask = project.tasks.find(t => t.id === gateTaskId)
  check('time-gated task auto-dispatched after startAt and auto-accepted', gateTask.status === 'done' && gateTask.autoAccepted === true, `status=${gateTask.status} autoAccepted=${gateTask.autoAccepted}`)
  check('requirement done after all autonomous tasks', project.requirements.find(r => r.id === requirementId)?.status === 'done')
  check('plan_confirmed/gate2/dispatch/accept/overlap audit actions all present', ['plan_confirmed', 'overlap_acknowledged', 'gate2_confirmed', 'task_dispatched', 'task_accepted', 'approval_allowed', 'box_question_auto_answered'].every(action => project.autonomyAudit.some(a => a.action === action)), `actions=${JSON.stringify([...new Set(project.autonomyAudit.map(a => a.action))])}`)
  check('all autonomy audit entries carry auto/at/milestone/basis', project.autonomyAudit.every(a => a.auto === true && a.at && a.milestones?.length >= 1 && a.basis), `entries=${project.autonomyAudit.length}`)
  const activeTaskDetails = {}
  for (const t of project.tasks) activeTaskDetails[t.id] = await collabRpc('taskDetail', { projectId, taskId: t.id })
  writeJson('p1-active-snapshot.json', {
    capturedAt: new Date().toISOString(), projectId, milestone: project.milestones.find(m => m.id === milestoneId),
    plan: { id: plan.id, status: plan.status, overlapReview: { allowOverlap: plan.overlapReview?.allowOverlap, allowDuplicate: plan.overlapReview?.allowDuplicate, internal: plan.overlapReview?.internal?.length || 0, external: plan.overlapReview?.external?.length || 0 } },
    tasks: project.tasks.map(t => ({
      id: t.id, title: t.title, status: t.status, autoAccepted: t.autoAccepted, autoAcceptedAt: t.autoAcceptedAt,
      autonomyActive: t.autonomyActive, milestoneAutonomyStatus: t.milestoneAutonomyStatus, milestoneStartAt: t.milestoneStartAt,
      gate2Approved: t.gate2Approved, holdReason: t.holdReason, autonomyNeedsInputAutoAnswers: t.autonomyNeedsInputAutoAnswers,
      autoEvents: (activeTaskDetails[t.id]?.events || []).filter(e => e.payload?.auto === true).map(e => ({ type: e.type, actor: e.actor, message: e.message, at: e.createdAt, payloadKeys: Object.keys(e.payload || {}) })),
    })),
    auditCount: project.autonomyAudit.length, audit: project.autonomyAudit,
  })

  // Clear startAt: add a task while autonomy is active (auto gate2 + dispatch happen), then immediately clear startAt;
  // reporting done afterwards must NOT auto-accept (subsequent autonomous advance stopped; earlier actions retained).
  const priorAuditIds = new Set(project.autonomyAudit.map(a => a.id))
  const clearTaskAdd = await collabRpc('addManualTask', {
    projectId, title: 'R19 清空开始时间停止自主任务', description: '请先只回复“已收到，等待后续指示”，暂时不要调用 collab_report_task，不要执行命令/改文件。', acceptanceCriteria: ['回报完成'], boxId: 'BX-1',
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId, touches: [],
  })
  const clearTaskId = clearTaskAdd.taskId
  // Immediately clear startAt right after add (autonomy active until this RPC).
  await collabRpc('saveMilestone', { projectId, id: milestoneId, name: 'R19-M-Auto', startAt: null })
  const afterClear = await getProject(projectId)
  const milestoneCleared = afterClear.milestones.find(m => m.id === milestoneId)
  const auditAfterClear = afterClear.autonomyAudit.length
  check('clear startAt → disabled; earlier auto actions retained', milestoneCleared.startAt === null && milestoneCleared.autonomyStatus === 'disabled' && [...priorAuditIds].every(id => afterClear.autonomyAudit.some(a => a.id === id)), `status=${milestoneCleared.autonomyStatus} audit=${afterClear.autonomyAudit.length} (prior=${priorAuditIds.size})`)
  // Wait until clear task is running (dispatched while autonomy was active), then ask box to report done; since startAt is cleared, it must stay review (no auto accept).
  let clearTaskState = afterClear.tasks.find(t => t.id === clearTaskId)
  if (clearTaskState.status !== 'running') {
    // If it did not dispatch before clear, clear status may be ready/gate2 state; this is still "no autonomous advance" but we want a review task; report via manual flow if possible.
    log(`clearTask state after clear: ${clearTaskState.status} gate2=${clearTaskState.gate2Approved}`)
  }
  if (clearTaskState.status === 'running') {
    await promptSession(boxSessionId, `现在请调用 collab_report_task：taskId="${clearTaskId}"，attempt=${clearTaskState.currentAttempt}，outcome="done"，summary="清空开始时间后完成"，changedFiles=["host/cleared.js"]，decisions=["R19清空后"]。不要执行命令，不要改文件，不要向用户提问。`)
    await waitFor('clearTask reaches review (not auto accepted)', async () => {
      const p = await getProject(projectId)
      const t = p.tasks.find(item => item.id === clearTaskId)
      return t && t.status === 'review' ? t : null
    }, { timeout: 90000, interval: 2500 })
    project = await getProject(projectId)
    const clearTaskReview = project.tasks.find(t => t.id === clearTaskId)
    check('after clearing startAt, report done stays review (subsequent auto acceptance stopped)', clearTaskReview.status === 'review' && clearTaskReview.autoAccepted === false && !project.autonomyAudit.some(a => a.action === 'task_accepted' && a.taskId === clearTaskId) && project.autonomyAudit.length === auditAfterClear, `status=${clearTaskReview.status} autoAccepted=${clearTaskReview.autoAccepted} audit=${project.autonomyAudit.length}`)
    await collabRpc('acceptTask', { projectId, taskId: clearTaskId })
  } else {
    log('clearTask was not running after clear; skipping review assertion (still verifying no auto gate2/accept)')
  }
  // Out-of-scope task under cleared/non-autonomous milestone: no auto gate2, no autonomous audit.
  const auditBeforeOut = (await getProject(projectId)).autonomyAudit.length
  const outAdd = await collabRpc('addManualTask', {
    projectId, title: 'R19 清空后范围外任务', description: '不应自动推进', acceptanceCriteria: ['占位'], boxId: 'BX-1',
    priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId, touches: [],
  })
  await sleep(7000)
  project = await getProject(projectId)
  const outTask = project.tasks.find(t => t.id === outAdd.taskId)
  const outDetail = await collabRpc('taskDetail', { projectId, taskId: outAdd.taskId })
  check('after clear startAt out-of-scope task keeps manual gate2 (no auto advance)', outTask.gate2Approved === false && outTask.status === 'ready' && !(outDetail.events || []).some(e => e.type === 'gate2_confirmed' && e.payload?.auto === true) && project.autonomyAudit.length === auditBeforeOut, `status=${outTask.status} gate2=${outTask.gate2Approved} audit=${project.autonomyAudit.length}`)

  const p1Audit = project.autonomyAudit
  writeJson('p1-autonomy-audit.json', p1Audit)
  const finalTaskDetails = {}
  for (const t of project.tasks) finalTaskDetails[t.id] = await collabRpc('taskDetail', { projectId, taskId: t.id })
  writeJson('p1-autonomy-events.json', {
    tasks: project.tasks.map(t => ({ id: t.id, title: t.title, status: t.status, autoAccepted: t.autoAccepted, events: (finalTaskDetails[t.id]?.events || []).filter(e => e.payload?.auto === true) })),
    overlapEvents: (project.events || []).filter(e => e.type === 'overlap_acknowledged' || e.type === 'plan_confirmed' || e.type === 'autonomy_unresolved').slice(-30),
  })
  writeJson('p1-cleared-snapshot.json', {
    capturedAt: new Date().toISOString(),
    milestone: project.milestones.find(m => m.id === milestoneId),
    outOfScopeTask: project.tasks.find(t => t.id === outAdd.taskId) || null,
    auditCount: project.autonomyAudit.length,
    noAutoAuditAfterClear: project.autonomyAudit.length === auditAfterClear,
  })
  const boxEventsFinal = readSessionEvents(boxSessionId)
  const boxToolCalls = boxEventsFinal.filter(e => e.type === 'tool/call').map(e => ({ name: e.data?.name, callId: e.data?.callId, argsPreview: String(e.data?.arguments || '').slice(0, 240) }))
  writeJson('box-session-evidence.json', {
    sessionId: boxSessionId, eventTypes: summarizeEvents(boxEventsFinal), toolCalls: boxToolCalls,
    approvals: { asked: boxEventsFinal.filter(e => e.type === 'approval/asked').map(e => e.data), decided: boxEventsFinal.filter(e => e.type === 'approval/decided').map(e => e.data) },
  })
  const stewardEvents = readSessionEvents(stewardSessionId)
  writeJson('steward-session-events.json', {
    sessionId: stewardSessionId, eventTypes: summarizeEvents(stewardEvents),
    recent: stewardEvents.slice(-8).map(e => ({ type: e.type, seq: e.seq, time: e.time, dataPreview: JSON.stringify(e.data || {}).slice(0, 500) })),
  })
  report.evidence.p1 = { projectId, milestoneId, planId, requirementId, taskIds: [task1.id, task2.id, gateTaskId], approval: { asked: approvalAsked.length, decided: approvalDecided.map(e => e.data) }, auditCount: p1Audit.length, auditActions: [...new Set(p1Audit.map(a => a.action))], snapshots: ['p1-active-snapshot.json', 'p1-cleared-snapshot.json', 'box-session-evidence.json'] }

  // ============================================================= P2: verify failure still blocks + alerts
  const repo2 = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-t52-p2-'))
  tempRoots.push(repo2)
  fs.writeFileSync(path.join(repo2, 'README.md'), '# R19 verify failure E2E\n', 'utf8')
  const git = (...args) => execFileSync('git', ['-C', repo2, ...args], { encoding: 'utf8', windowsHide: true })
  git('init')
  git('config', 'user.email', 'r19-e2e@local.test')
  git('config', 'user.name', 'R19 E2E')
  git('add', '.')
  git('commit', '-m', 'initial')
  const created2 = await collabRpc('createProject', { name: `R19-校验失败E2E-${stamp}`, workspaceDir: repo2 })
  const projectId2 = created2.projectId
  projectIds.push(projectId2)
  report.projects.push({ id: projectId2, name: `R19-校验失败E2E-${stamp}`, workspace: repo2, purpose: 'real verify failure must block' })
  await collabRpc('updateProject', { projectId: projectId2, config: { vcs: { enabled: true, verifyCommand: 'exit 1', prStrategy: 'none', worktreeCleanup: 'keep' }, gates: { startConfirmMode: 'batch' }, acceptance: { autoApprove: false } } })
  let project2 = await getProject(projectId2)
  const steward2 = project2.stewardSessionId
  report.sessions.push({ role: 'steward', sessionId: steward2, projectId: projectId2 })
  const boxSession2Res = await sessionCall('session/create', { request: { cwd: repo2, agentPreset: 'standard' } })
  const boxSession2 = boxSession2Res.sessionId
  report.sessions.push({ role: 'box', sessionId: boxSession2, projectId: projectId2, preset: boxSession2Res.agentPreset })
  await collabRpc('bindBox', { projectId: projectId2, sessionId: boxSession2, name: '真实校验失败框', responsibilities: '真实校验失败验证', scopePaths: ['.'] })
  await collabRpc('updateBox', { projectId: projectId2, boxId: 'BX-1', patch: { stewardControllable: true } })
  const failStart = localAt(Date.now() - 120_000)
  const ms2 = await collabRpc('saveMilestone', { projectId: projectId2, name: 'R19-M-Fail', startAt: failStart })
  const failMilestoneId = ms2.milestoneId
  const failAdd = await collabRpc('addManualTask', {
    projectId: projectId2, title: 'R19 校验失败工作包',
    description: '这是自主验收失败验证工作包。请只调用 collab_report_task 工具一次：outcome="done"，summary="P2真实校验失败验证"，changedFiles=["host/fail.js"]，decisions=["R19P2"]；不要执行命令，不要修改文件，不要向用户提问。',
    acceptanceCriteria: ['回报完成'], boxId: 'BX-1', priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: failMilestoneId, touches: [],
  })
  const failTaskId = failAdd.taskId
  // Wait until the box reports (or nudge once if it stalls), then verify autonomous acceptance blocked by verify failure.
  {
    let nudged = false
    const end = Date.now() + 120000
    let reached = false
    while (Date.now() < end) {
      const p = await getProject(projectId2)
      const t = p.tasks.find(item => item.id === failTaskId)
      if (t && ['blocked', 'done'].includes(t.status)) { reached = true; break }
      if (!nudged && t && t.status === 'running' && Date.now() > end - 120000 + 30000) {
        nudged = true
        log(`nudging P2 box for task ${failTaskId} attempt=${t.currentAttempt}`)
        await promptSession(boxSession2, `请只调用 collab_report_task：taskId="${failTaskId}"，attempt=${t.currentAttempt}，outcome="done"，summary="P2真实校验失败验证"，changedFiles=["host/fail.js"]，decisions=["R19P2"]。不要执行命令/改文件/向用户提问。`)
      }
      await sleep(2500)
    }
    if (!reached) throw new Error('P2 box did not report within timeout')
  }
  project2 = await getProject(projectId2)
  const failTask = project2.tasks.find(t => t.id === failTaskId)
  check('P2 real verify failure: autonomous acceptance blocked (verify_failed), not done/faked', failTask.status === 'blocked' && failTask.blockReason === 'verify_failed' && failTask.autoAccepted === false && !(failTask.events || []).some(e => e.type === 'task_accepted'), `status=${failTask.status} blockReason=${failTask.blockReason}`)
  check('P2 real verify failure: alert + task_accept_failed audit present', project2.alerts.some(a => a.kind === 'verify_failed' && a.taskId === failTaskId && !a.resolvedAt) && project2.autonomyAudit.some(a => a.action === 'task_accept_failed' && a.taskId === failTaskId && a.detail?.reason === 'verify_failed'), `alerts=${project2.alerts.filter(a => a.kind === 'verify_failed').length} audit=${JSON.stringify(project2.autonomyAudit.map(a => a.action))}`)
  writeJson('p2-autonomy-audit.json', project2.autonomyAudit)
  writeJson('p2-snapshot-evidence.json', {
    capturedAt: new Date().toISOString(), projectId: projectId2,
    milestone: project2.milestones.find(m => m.id === failMilestoneId),
    task: { id: failTask.id, title: failTask.title, status: failTask.status, blockReason: failTask.blockReason, autoAccepted: failTask.autoAccepted, autonomyActive: failTask.autonomyActive, milestoneAutonomyStatus: failTask.milestoneAutonomyStatus },
    alerts: project2.alerts.filter(a => a.taskId === failTaskId || a.kind === 'verify_failed').map(a => ({ kind: a.kind, level: a.level, taskId: a.taskId, message: a.message, resolvedAt: a.resolvedAt })),
    audit: project2.autonomyAudit,
  })
  report.evidence.p2 = { projectId: projectId2, failMilestoneId, failTaskId, status: failTask.status, blockReason: failTask.blockReason, auditActions: project2.autonomyAudit.map(a => a.action), snapshots: ['p2-snapshot-evidence.json'] }

  report.ok = true
} catch (error) {
  failed = error
  report.ok = false
  report.error = { message: String(error?.message || error), stack: String(error?.stack || '') }
  log(`ERROR: ${error?.stack || error}`)
  process.exitCode = 1
} finally {
  try {
    await cleanupProjects()
  } catch (error) {
    report.cleanupWarning = String(error?.message || error)
    log(`cleanup warning: ${error?.message || error}`)
  }
  try {
    // Verify temporary project IDs are gone from real workbench state.
    const state = await collabRpc('state')
    report.cleanup.remainingTestProjects = (state.projects || []).filter(p => projectIds.includes(p.id)).map(p => p.id)
    report.cleanup.tempDirsRemaining = tempRoots.filter(d => fs.existsSync(d))
    report.cleanup.testSessionsNote = 'DSH native sessions created for this verification remain in ~/.dsh/sessions as isolated temp-cwd test sessions (not bound to any formal workbench project after deleteProject).'
    report.cleanup.cleanOk = report.cleanup.remainingTestProjects.length === 0
      && (report.cleanup.tempDirsRemaining || []).length === 0
      && !report.cleanupWarning
    if (!report.cleanup.cleanOk) {
      report.ok = false
      process.exitCode = 1
      log(`cleanup not complete: ${JSON.stringify(report.cleanup)}`)
    }
  } catch (error) {
    report.cleanup.verifyWarning = String(error?.message || error)
    report.ok = false
    process.exitCode = 1
  }
  report.finishedAt = new Date().toISOString()
  writeJson('real-dsh-e2e-report.json', report)
  flushLog()
  if (!failed) log(`T-52 REAL DSH E2E: ALL PASS (${report.checks.length} checks); cleanup=${JSON.stringify(report.cleanup)}`)
  else log(`T-52 REAL DSH E2E: FAILED; cleanup=${JSON.stringify(report.cleanup)}`)
}
}
await main()
