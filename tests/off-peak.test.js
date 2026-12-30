import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { Workbench, OFF_PEAK_SCHEDULE, CN_STATUTORY_HOLIDAYS, getOffPeakState, normalizeOffPeakCustom, localDateTimeToMs } from '../host/engine.js'

const cleanup = env => () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
const bj = text => Date.parse(text + '+08:00')
const PEAK_FRI = bj('2026-12-25T10:00:00') // Friday 10:00, peak 09:00–12:00
const OFF_FRI = bj('2026-12-25T18:00:00') // Friday 18:00, off-peak (env default clock)
const MON_PEAK = bj('2026-12-28T09:00:00') // Monday 09:00, peak starts
const MON_OFF = bj('2026-12-28T12:00:00') // Monday 12:00, off-peak (lunch)
const OFF_TUE = bj('2026-12-29T12:00:00') // Tuesday 12:00, off-peak (lunch)
const PEAK_TUE = bj('2026-12-29T14:00:00') // Tuesday 14:00, peak starts
const NEXT_OFF_TUE = bj('2026-12-29T18:00:00') // Tuesday 18:00, off-peak
const moveTo = (env, ms) => env.advance(ms - env.now())
const snapshot = (engine, projectId) => engine.snapshot({ projectId }).then(snap => snap.project)

async function addTask(env, projectId, boxId, overrides = {}) {
  const { taskId } = await env.engine.addManualTask({
    projectId, title: overrides.title || '闲时任务', description: overrides.description || '描述', acceptanceCriteria: overrides.acceptanceCriteria || ['通过'],
    boxId, priority: 'P1', tags: [], dependencies: [], deadline: null, milestoneId: overrides.milestoneId || null, touches: overrides.touches || [],
  })
  return taskId
}
async function saveMilestone(env, projectId, milestoneId, name, extra = {}) {
  const input = { projectId, id: milestoneId, name, ...extra }
  return env.engine.saveMilestone(input)
}

test('R-8 闲时默认口径：北京时间工作日 09:00–12:00、14:00–18:00 为高峰，其余（含周末及法定节假日全天）为闲时；自定义时段与校验', () => {
  assert.equal(OFF_PEAK_SCHEDULE.timezone, 'Asia/Shanghai')
  assert.equal(OFF_PEAK_SCHEDULE.utcOffsetMinutes, 480)
  assert.equal(OFF_PEAK_SCHEDULE.mode, 'deepseek')
  assert.match(OFF_PEAK_SCHEDULE.summary, /09:00–12:00/)
  assert.match(OFF_PEAK_SCHEDULE.summary, /14:00–18:00/)
  assert.match(OFF_PEAK_SCHEDULE.summary, /周末/)
  assert.match(OFF_PEAK_SCHEDULE.summary, /中国法定节假日全天/)
  assert.ok(CN_STATUTORY_HOLIDAYS.includes('2026-10-01'))
  assert.ok(CN_STATUTORY_HOLIDAYS.includes('2027-06-09'))

  // Friday 2026-12-25: off-peak ends at 09:00 (exclusive), peak starts 09:00.
  const before = getOffPeakState(bj('2026-12-25T08:59:59'))
  assert.equal(before.active, true)
  assert.equal(before.phase, 'off_peak')
  assert.equal(before.windowEndMs, bj('2026-12-25T09:00:00'))
  const peakStart = getOffPeakState(bj('2026-12-25T09:00:00'))
  assert.equal(peakStart.active, false)
  assert.equal(peakStart.phase, 'peak')
  assert.equal(peakStart.nextOffPeakStartMs, bj('2026-12-25T12:00:00'))
  assert.equal(peakStart.nextOffPeakEndMs, bj('2026-12-25T14:00:00'))
  assert.equal(getOffPeakState(bj('2026-12-25T11:59:59')).active, false)
  // Lunch off-peak 12:00–14:00.
  const noon = getOffPeakState(bj('2026-12-25T12:00:00'))
  assert.equal(noon.active, true)
  assert.equal(noon.windowStartMs, bj('2026-12-25T12:00:00'))
  assert.equal(noon.windowEndMs, bj('2026-12-25T14:00:00'))
  assert.equal(noon.nextOffPeakStartMs, bj('2026-12-25T18:00:00'))
  // Afternoon peak 14:00–18:00, then off-peak through the weekend to Monday 09:00.
  const afternoon = getOffPeakState(bj('2026-12-25T14:00:00'))
  assert.equal(afternoon.active, false)
  assert.equal(afternoon.nextOffPeakStartMs, bj('2026-12-25T18:00:00'))
  assert.equal(afternoon.nextOffPeakEndMs, bj('2026-12-28T09:00:00'))
  assert.equal(getOffPeakState(bj('2026-12-25T17:59:59')).active, false)
  const evening = getOffPeakState(bj('2026-12-25T18:00:00'))
  assert.equal(evening.active, true)
  assert.equal(evening.windowStartMs, bj('2026-12-25T18:00:00'))
  assert.equal(evening.windowEndMs, bj('2026-12-28T09:00:00'))
  assert.equal(evening.nextOffPeakStartMs, bj('2026-12-28T12:00:00'))
  // Weekend all-day off-peak; Monday morning is peak again.
  assert.equal(getOffPeakState(bj('2026-12-26T10:00:00')).active, true)
  assert.equal(getOffPeakState(bj('2026-12-27T10:00:00')).active, true)
  assert.equal(getOffPeakState(bj('2026-12-28T09:00:00')).active, false)
  assert.equal(getOffPeakState(bj('2026-12-28T12:00:00')).active, true)
  // Chinese statutory holidays are all-day off-peak (2026 National Day, 2027 Dragon Boat).
  assert.equal(getOffPeakState(bj('2026-10-01T10:00:00')).active, true)
  assert.equal(getOffPeakState(bj('2026-10-08T09:00:00')).active, false)
  assert.equal(getOffPeakState(bj('2027-06-09T10:00:00')).active, true)
  assert.equal(getOffPeakState(bj('2027-06-10T09:00:00')).active, false)
  // Adjusted working weekends are still weekends → off-peak (2026-10-10 is a 调休上班 Saturday).
  assert.equal(getOffPeakState(bj('2026-10-10T10:00:00')).active, true)

  // Custom schedule parsing / canonical text / validation / daily-region semantics.
  assert.equal(normalizeOffPeakCustom('  '), '')
  assert.equal(normalizeOffPeakCustom('22:00-08:00，12:00-14:00'), '22:00-08:00, 12:00-14:00')
  const night = getOffPeakState(bj('2026-12-25T23:00:00'), '22:00-08:00')
  assert.equal(night.active, true)
  assert.equal(night.mode, 'custom')
  assert.equal(night.custom, '22:00-08:00')
  assert.match(night.windowText, /自定义闲时/)
  assert.equal(night.windowStartMs, bj('2026-12-25T22:00:00'))
  assert.equal(night.windowEndMs, bj('2026-12-26T08:00:00'))
  assert.equal(night.nextOffPeakStartMs, bj('2026-12-26T22:00:00'))
  assert.equal(getOffPeakState(bj('2026-12-26T07:59:59'), '22:00-08:00').active, true)
  assert.equal(getOffPeakState(bj('2026-12-26T08:00:00'), '22:00-08:00').active, false)
  assert.equal(getOffPeakState(bj('2026-12-26T21:59:59'), '22:00-08:00').active, false)
  assert.equal(getOffPeakState(bj('2026-12-26T22:00:00'), '22:00-08:00').active, true)
  const lunch = getOffPeakState(bj('2026-12-26T12:00:00'), '12:00-14:00')
  assert.equal(lunch.active, true, 'custom ranges repeat daily, including weekends')
  assert.equal(lunch.windowEndMs, bj('2026-12-26T14:00:00'))
  assert.equal(getOffPeakState(bj('2026-12-26T14:00:00'), '12:00-14:00').active, false)
  // Custom overrides the DeepSeek default: Saturday 10:00 is off-peak by default but peak under 12:00-14:00.
  assert.equal(getOffPeakState(bj('2026-12-26T10:00:00')).active, true)
  assert.equal(getOffPeakState(bj('2026-12-26T10:00:00'), '12:00-14:00').active, false)
  assert.equal(getOffPeakState(bj('2026-12-26T10:00:00'), '00:00-24:00').active, true)
  for (const bad of ['25:00-08:00', '22:00', '22:00-22:00', 'abc', '24:30-01:00']) {
    assert.throws(() => normalizeOffPeakCustom(bad), /闲时时段格式不正确/)
  }

  // Host timezone never affects the Beijing schedule.
  const oldTz = process.env.TZ
  try {
    process.env.TZ = 'America/New_York'
    assert.deepEqual(getOffPeakState(bj('2026-12-25T09:00:00')), peakStart, 'New York host TZ must not change Beijing schedule')
    process.env.TZ = 'Europe/London'
    assert.deepEqual(getOffPeakState(bj('2026-12-25T09:00:00')), peakStart, 'London host TZ must not change Beijing schedule')
  } finally {
    if (oldTz === undefined) delete process.env.TZ
    else process.env.TZ = oldTz
  }
})

test('R-8 里程碑闲时契约与工程自定义时段：offPeak 保存/校验/停止/快照/重启保留；自定义可覆盖默认', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId } = await createProjectWithBoxes(env, ['A', 'B'])
  moveTo(env, PEAK_FRI)
  const { milestoneId } = await env.engine.saveMilestone({ projectId, name: 'M-Off', offPeak: true })
  let fullSnap = await env.engine.snapshot({ projectId })
  let snap = fullSnap.project
  let m = snap.milestones.find(item => item.id === milestoneId)
  assert.equal(m.offPeak, true)
  assert.equal(m.startAt, null)
  assert.equal(m.autonomyActive, false, 'Friday 10:00 is peak under DeepSeek default')
  assert.equal(m.autonomyStatus, 'scheduled')
  assert.equal(m.autonomyReason, 'outside_off_peak')
  assert.equal(m.offPeakActive, false)
  assert.equal(m.offPeakPhase, 'peak')
  assert.ok(m.offPeakNextStartAt)
  assert.equal(typeof m.offPeakPausedTaskCount, 'number')
  assert.equal(fullSnap.offPeakWindow.timezone, 'Asia/Shanghai')
  assert.equal(fullSnap.offPeakWindow.utcOffsetMinutes, 480)
  assert.equal(fullSnap.offPeakWindow.mode, 'deepseek')
  assert.equal(fullSnap.offPeakWindow.active, false)
  assert.equal(fullSnap.offPeakWindow.phase, 'peak')
  assert.match(fullSnap.offPeakWindow.summary, /09:00–12:00/)
  assert.match(fullSnap.offPeakWindow.windowText, /DeepSeek/)
  assert.equal(snap.config.offPeak.custom, '')

  // Omitted offPeak preserves the switch; invalid type is rejected.
  await saveMilestone(env, projectId, milestoneId, 'M-Off', { startAt: undefined })
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.offPeak, true)
  await assert.rejects(() => env.engine.saveMilestone({ projectId, id: milestoneId, name: 'M-Off', offPeak: 'true' }), /闲时开关必须为布尔值/)

  // Off-peak window (Friday 18:00): offPeak alone is active (no startAt required).
  moveTo(env, OFF_FRI)
  await env.engine.patrol()
  fullSnap = await env.engine.snapshot({ projectId })
  snap = fullSnap.project
  m = snap.milestones.find(item => item.id === milestoneId)
  assert.equal(m.autonomyStatus, 'active')
  assert.equal(m.autonomyActive, true)
  assert.equal(m.autonomyReached, true)
  assert.equal(m.autonomyReason, '')
  assert.equal(m.offPeakActive, true)
  assert.equal(fullSnap.offPeakWindow.active, true)

  // Stop works for an offPeak-only milestone; same switch preserves stop; changing switch clears stop.
  await env.engine.stopMilestoneAutonomy({ projectId, milestoneId })
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.autonomyStatus, 'stopped')
  assert.equal(m.offPeak, true)
  assert.ok(m.autonomyStoppedAt)
  await saveMilestone(env, projectId, milestoneId, 'M-Off')
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.autonomyStatus, 'stopped')
  await saveMilestone(env, projectId, milestoneId, 'M-Off', { offPeak: false })
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.offPeak, false)
  assert.equal(m.autonomyStatus, 'disabled')
  assert.equal(m.autonomyStoppedAt, null)
  await assert.rejects(() => env.engine.stopMilestoneAutonomy({ projectId, milestoneId }), /未设置开始时间/)
  await saveMilestone(env, projectId, milestoneId, 'M-Off', { offPeak: true })
  await env.engine.stopMilestoneAutonomy({ projectId, milestoneId })

  // Reload persists offPeak and the stop marker; legacy milestone without offPeak loads as false.
  const saved = JSON.parse(fs.readFileSync(env.stateFile, 'utf8')).projects.find(item => item.id === projectId)
  const savedMilestone = saved.milestones.find(item => item.id === milestoneId)
  assert.equal(savedMilestone.offPeak, true)
  assert.ok(savedMilestone.autonomyStoppedAt)
  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  m = (await snapshot(engine2, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.offPeak, true)
  assert.equal(m.autonomyStatus, 'stopped')
  const raw = JSON.parse(fs.readFileSync(env.stateFile, 'utf8'))
  const rawMilestone = raw.projects.find(item => item.id === projectId).milestones.find(item => item.id === milestoneId)
  rawMilestone.startAt = '2026-12-24T00:00'
  delete rawMilestone.offPeak
  fs.writeFileSync(env.stateFile, JSON.stringify(raw, null, 2), 'utf8')
  const engine3 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine3.init()
  m = (await snapshot(engine3, projectId)).milestones.find(item => item.id === milestoneId)
  assert.equal(m.offPeak, false)
  assert.equal(m.startAt, '2026-12-24T00:00')
  assert.equal(m.autonomyStatus, 'stopped', 'legacy missing offPeak must not erase startAt/stop data')

  // Project-level custom off-peak (工程设置): stored normalized, overrides default, blank restores default.
  await env.engine.updateProject({ projectId, patch: { config: { offPeak: { custom: '22:00-08:00，12:00-14:00' } } } })
  fullSnap = await env.engine.snapshot({ projectId })
  assert.equal(fullSnap.project.config.offPeak.custom, '22:00-08:00, 12:00-14:00')
  assert.equal(fullSnap.offPeakWindow.mode, 'custom')
  assert.equal(fullSnap.offPeakWindow.custom, '22:00-08:00, 12:00-14:00')
  assert.match(fullSnap.offPeakWindow.windowText, /自定义闲时/)
  const engine4 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine4.init()
  assert.equal(engine4.getProject(projectId).config.offPeak.custom, '22:00-08:00, 12:00-14:00', 'custom schedule persists/reloads')
  await assert.rejects(() => env.engine.updateProject({ projectId, patch: { config: { offPeak: { custom: '25:00-08:00' } } } }), /闲时时段格式不正确/)
  await assert.rejects(() => env.engine.updateProject({ projectId, patch: { config: { offPeak: { custom: 123 } } } }), /闲时时段必须是文本/)
  // Saturday 10:00: default is off-peak, custom 22:00-08:00 is peak.
  const { milestoneId: customId } = await env.engine.saveMilestone({ projectId, name: 'M-Custom', offPeak: true })
  moveTo(env, bj('2026-12-26T10:00:00'))
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === customId)
  assert.equal(m.autonomyStatus, 'scheduled')
  assert.equal(m.offPeakPhase, 'peak')
  moveTo(env, bj('2026-12-26T23:00:00'))
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === customId)
  assert.equal(m.autonomyStatus, 'active')
  assert.equal(m.offPeakActive, true)
  // Clear custom → DeepSeek default: Saturday 10:00 is off-peak and the milestone is active again.
  await env.engine.updateProject({ projectId, patch: { config: { offPeak: { custom: '' } } } })
  fullSnap = await env.engine.snapshot({ projectId })
  assert.equal(fullSnap.project.config.offPeak.custom, '')
  assert.equal(fullSnap.offPeakWindow.mode, 'deepseek')
  moveTo(env, bj('2026-12-26T10:00:00'))
  m = (await snapshot(env.engine, projectId)).milestones.find(item => item.id === customId)
  assert.equal(m.autonomyStatus, 'active')
  assert.equal(m.offPeakActive, true)

  // offPeak + startAt: both gates must be open. At peak it stays scheduled even after startAt.
  const tmp = createEnv({ vcs: false }); t.after(cleanup(tmp))
  const p2 = await createProjectWithBoxes(tmp, ['A'])
  moveTo(tmp, PEAK_FRI)
  const startAt = '2026-12-24T00:00' // always in the past for host local time; start gate already reached
  const { milestoneId: bothId } = await tmp.engine.saveMilestone({ projectId: p2.projectId, name: 'M-Both', startAt, offPeak: true })
  let both = (await snapshot(tmp.engine, p2.projectId)).milestones.find(item => item.id === bothId)
  assert.equal(both.autonomyStatus, 'scheduled')
  assert.equal(both.autonomyReason, 'outside_off_peak')
  assert.equal(both.autonomyReached, true)
  moveTo(tmp, OFF_FRI)
  both = (await snapshot(tmp.engine, p2.projectId)).milestones.find(item => item.id === bothId)
  assert.equal(both.autonomyStatus, 'active')
  assert.equal(both.autonomyActive, true)
})

test('R-8 闲时自动开始/峰值暂停/下一闲时恢复：任务保留 attempt 与进度，不重复派发，边界准确', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B', 'C', 'D'], { gates: { startConfirmMode: 'batch' }, acceptance: { autoApprove: false }, stall: { timeoutMin: 1440 } })
  moveTo(env, OFF_TUE) // Tuesday 12:00 off-peak (avoid crossing the stall threshold)
  const { milestoneId } = await env.engine.saveMilestone({ projectId, name: 'M-Off', offPeak: true })
  const taskId = await addTask(env, projectId, boxes[0].boxId, { title: '闲时运行任务', milestoneId })
  const otherTaskId = await addTask(env, projectId, boxes[2].boxId, { title: '无关任务' })
  let project = env.engine.getProject(projectId)
  let task = project.tasks.find(item => item.id === taskId)
  assert.equal(task.status, 'running', 'off-peak window dispatches automatically')
  assert.notEqual(project.tasks.find(item => item.id === otherTaskId).status, 'paused')
  assert.equal(task.dispatchCount, 1)
  assert.equal(task.currentAttempt, 1)
  assert.equal(env.dispatches.filter(d => d.role === 'box' && d.prompt.includes(`任务编号：${taskId}`)).length, 1)
  const dispatchEvt = task.events.find(e => e.type === 'task_dispatched')
  assert.equal(dispatchEvt.payload.auto, true)
  assert.equal(dispatchEvt.payload.autonomy.offPeak, true)
  let audit = project.autonomyAudit.filter(a => a.action === 'task_dispatched' && a.taskId === taskId)
  assert.equal(audit.length, 1)
  assert.ok(audit[0].basis.includes('闲时'))
  // Keep some progress fields to prove pause does not lose them.
  task.worktreePath = 'C:/tmp/t3-worktree'
  task.branch = 'task/t-3-test'
  task.lastReport = { outcome: 'done', summary: 'progress kept', reportedAt: '2026-12-26T00:00:00.000Z', changedFiles: ['host/a.js'] }

  // Peak starts at Tuesday 14:00: pause running task, no new model call, keep progress.
  moveTo(env, PEAK_TUE)
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  task = project.tasks.find(item => item.id === taskId)
  assert.equal(task.status, 'paused')
  assert.equal(task.offPeakResumeAt, new Date(NEXT_OFF_TUE).toISOString())
  assert.ok(task.offPeakPausedAt)
  assert.equal(task.dispatchCount, 1, 'pause does not redispatch')
  assert.equal(task.currentAttempt, 1)
  assert.equal(task.worktreePath, 'C:/tmp/t3-worktree')
  assert.equal(task.branch, 'task/t-3-test')
  assert.equal(task.lastReport.summary, 'progress kept')
  assert.ok(env.cancelled.includes(boxes[0].sessionId), 'running box agent is cancelled at peak')
  assert.equal(env.dispatches.filter(d => d.role === 'box' && d.prompt.includes(`任务编号：${taskId}`)).length, 1, 'no model call after peak pause')
  const pauseEvt = task.events.find(e => e.type === 'task_paused_off_peak')
  assert.equal(pauseEvt.actor, 'system')
  assert.equal(pauseEvt.payload.auto, true)
  assert.equal(pauseEvt.payload.autoPause, true)
  assert.equal(pauseEvt.payload.reason, 'peak_hour')
  assert.ok(project.autonomyAudit.some(a => a.action === 'task_paused_off_peak' && a.taskId === taskId && a.auto === true && a.offPeak === true))
  // Unrelated task without off-peak milestone keeps running.
  assert.equal(project.tasks.find(item => item.id === otherTaskId).status, 'running')

  // At peak, a new task under the off-peak milestone is held by the off-peak gate (no dispatch).
  const peakTaskId = await addTask(env, projectId, boxes[3].boxId, { title: '峰值等待任务', milestoneId })
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(item => item.id === peakTaskId).status, 'ready')
  assert.match(project.tasks.find(item => item.id === peakTaskId).holdReason || '', /等待闲时时段/)
  assert.equal(env.dispatches.some(d => d.role === 'box' && d.prompt.includes(`任务编号：${peakTaskId}`)), false)
  // Patrol during peak is idempotent (paused task stays paused, no duplicate pause/audit).
  await env.engine.patrol()
  assert.equal(env.engine.getProject(projectId).tasks.find(item => item.id === taskId).status, 'paused')
  assert.equal(env.engine.getProject(projectId).autonomyAudit.filter(a => a.action === 'task_paused_off_peak' && a.taskId === taskId).length, 1)

  // Next off-peak (Tuesday 18:00): resume once with the same attempt, peak-ready task now dispatches.
  moveTo(env, NEXT_OFF_TUE)
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  task = project.tasks.find(item => item.id === taskId)
  assert.equal(task.status, 'running')
  assert.equal(task.currentAttempt, 1)
  assert.equal(task.dispatchCount, 1, 'resume is not a new dispatch/attempt')
  assert.equal(task.offPeakResumeCount, 1)
  assert.equal(task.offPeakPausedAt, null)
  assert.equal(task.offPeakResumeAt, null)
  assert.equal(task.worktreePath, 'C:/tmp/t3-worktree')
  assert.equal(task.lastReport.summary, 'progress kept')
  const resumeDispatches = env.dispatches.filter(d => d.role === 'box' && d.prompt.includes(`任务编号：${taskId}`))
  assert.equal(resumeDispatches.length, 2, 'initial dispatch + one resume dispatch')
  assert.match(resumeDispatches[1].prompt, /闲时恢复/)
  assert.match(resumeDispatches[1].prompt, /本次派发序号（attempt）：1/)
  assert.match(resumeDispatches[1].prompt, /09:00–12:00/)
  assert.equal(task.events.filter(e => e.type === 'task_resumed_off_peak').length, 1)
  assert.equal(task.events.find(e => e.type === 'task_resumed_off_peak').payload.autoResume, true)
  assert.ok(project.autonomyAudit.some(a => a.action === 'task_resumed_off_peak' && a.taskId === taskId && a.offPeak === true))
  assert.equal(project.tasks.find(item => item.id === peakTaskId).status, 'running', 'peak-held ready task auto starts at next off-peak')
  assert.equal(project.tasks.find(item => item.id === peakTaskId).dispatchCount, 1)
  // No duplicate resume on repeated ticks inside the same off-peak window.
  await env.engine.patrol()
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  task = project.tasks.find(item => item.id === taskId)
  assert.equal(task.offPeakResumeCount, 1)
  assert.equal(env.dispatches.filter(d => d.role === 'box' && d.prompt.includes(`任务编号：${taskId}`)).length, 2)

})

test('R-8 待确认方案在闲时自动确认并派发；范围外/未授权不绕过；人工取消与正常任务不受影响', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B', 'C'], { gates: { startConfirmMode: 'task' }, acceptance: { autoApprove: false }, stall: { timeoutMin: 1440 } })
  moveTo(env, PEAK_FRI)
  const { milestoneId } = await env.engine.saveMilestone({ projectId, name: 'M-OffPlan', offPeak: true })
  assert.equal(env.engine.getProject(projectId).milestones.find(m => m.id === milestoneId).offPeak, true)
  // At peak: pending plan stays pending while outside off-peak.
  await env.engine.submitRequirement({ projectId, text: '闲时方案' })
  const requirementId = env.engine.getProject(projectId).requirements.at(-1).id
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId, summary: '闲时方案',
    tasks: [planTask({ title: '闲时工作包', boxId: boxes[0].boxId, milestone: 'M-OffPlan' })],
  })
  let project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === planId).status, 'pending', 'peak does not auto-confirm')
  assert.equal(env.dispatches.filter(d => d.role === 'box').length, 0)
  moveTo(env, OFF_FRI)
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  assert.equal(project.plans.find(p => p.id === planId).status, 'confirmed')
  const planTaskNow = project.tasks.find(t => t.title === '闲时工作包')
  assert.ok(planTaskNow)
  assert.equal(planTaskNow.gate2Approved, true)
  assert.equal(planTaskNow.status, 'running')
  assert.equal(planTaskNow.attempt || planTaskNow.currentAttempt, 1)
  assert.ok(project.autonomyAudit.some(a => a.action === 'plan_confirmed' && a.planId === planId && a.offPeak === true))
  assert.ok(project.autonomyAudit.some(a => a.action === 'task_dispatched' && a.taskId === planTaskNow.id && a.offPeak === true))
  const planTaskId = planTaskNow.id

  // Unauthorized box is not bypassed even in off-peak: task remains ready/unauthorized and is not dispatched.
  const boxB = boxes[1]
  await env.engine.updateBox({ projectId, boxId: boxB.boxId, patch: { stewardControllable: false } })
  const unauthId = await addTask(env, projectId, boxB.boxId, { title: '未授权任务', milestoneId })
  project = env.engine.getProject(projectId)
  const unauth = project.tasks.find(t => t.id === unauthId)
  assert.equal(unauth.status, 'ready')
  assert.match(unauth.holdReason || '', /未授权/)
  assert.equal(env.dispatches.some(d => d.role === 'box' && d.prompt.includes(`任务编号：${unauthId}`)), false)

  // Manual cancel still works for a peak-paused task and must not be resumed later.
  const cancelId = await addTask(env, projectId, boxes[2].boxId, { title: '将被人工取消', milestoneId })
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === cancelId).status, 'running', 'off-peak dispatches the third box task')
  moveTo(env, MON_PEAK)
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === cancelId).status, 'paused')
  await env.engine.cancelTask({ projectId, taskId: cancelId, reason: '用户手动取消' })
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === cancelId).status, 'cancelled')
  // Manual box pause is respected during off-peak resume: task stays paused until the box is resumed.
  await env.engine.updateBox({ projectId, boxId: boxes[0].boxId, patch: { paused: true } })
  moveTo(env, MON_OFF)
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(t => t.id === cancelId).status, 'cancelled', 'manual cancel is not revived by off-peak resume')
  assert.equal(project.tasks.find(t => t.id === unauthId).status, 'ready')
  let held = project.tasks.find(t => t.id === planTaskId)
  assert.equal(held.status, 'paused', 'paused box holds auto-resume')
  assert.match(held.holdReason || '', /协作框已暂停派发/)
  assert.equal(env.dispatches.filter(d => d.role === 'box' && d.prompt.includes(`任务编号：${planTaskId}`)).length, 1)
  await env.engine.updateBox({ projectId, boxId: boxes[0].boxId, patch: { paused: false } })
  await env.engine.patrol()
  project = env.engine.getProject(projectId)
  held = project.tasks.find(t => t.id === planTaskId)
  assert.equal(held.status, 'running', 'resume after manual box pause is applied once')
  assert.equal(held.offPeakResumeCount, 1)
  assert.equal(env.dispatches.filter(d => d.role === 'box' && d.prompt.includes(`任务编号：${planTaskId}`)).length, 2)
})

test('R-8 重启/插件重载持久化：offPeak 与暂停状态保留；峰值重载仍暂停，下一闲时只恢复一次', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A'], { gates: { startConfirmMode: 'batch' }, acceptance: { autoApprove: false }, stall: { timeoutMin: 1440 } })
  moveTo(env, OFF_FRI)
  const { milestoneId } = await env.engine.saveMilestone({ projectId, name: 'M-Restart', offPeak: true })
  const taskId = await addTask(env, projectId, boxes[0].boxId, { title: '跨重启任务', milestoneId })
  moveTo(env, MON_PEAK)
  await env.engine.patrol()
  let project = env.engine.getProject(projectId)
  let task = project.tasks.find(t => t.id === taskId)
  assert.equal(task.status, 'paused')
  assert.equal(task.offPeakResumeCount, 0)
  const dispatchCountBefore = task.dispatchCount
  const attemptBefore = task.currentAttempt

  const engine2 = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await engine2.init()
  project = engine2.getProject(projectId)
  task = project.tasks.find(t => t.id === taskId)
  assert.equal(project.milestones.find(m => m.id === milestoneId).offPeak, true)
  assert.equal(task.status, 'paused', 'reload at peak keeps paused task; _recover must not block it')
  assert.equal(task.offPeakResumeCount, 0)
  assert.equal(task.offPeakPausedAt !== null, true)
  assert.equal(task.offPeakResumeAt, new Date(MON_OFF).toISOString())
  let view = (await snapshot(engine2, projectId)).milestones.find(m => m.id === milestoneId)
  assert.equal(view.offPeakActive, false)
  assert.equal(view.autonomyStatus, 'scheduled')
  assert.equal(view.autonomyReason, 'outside_off_peak')
  assert.equal(view.offPeakPausedTaskCount, 1)
  let taskView = (await snapshot(engine2, projectId)).tasks.find(x => x.id === taskId)
  assert.equal(taskView.status, 'paused')
  assert.equal(taskView.offPeakPaused, true)
  assert.equal(taskView.milestoneOffPeak, true)
  assert.equal(taskView.offPeakResumeAt, new Date(MON_OFF).toISOString())

  moveTo(env, MON_OFF)
  await engine2.patrol()
  project = engine2.getProject(projectId)
  task = project.tasks.find(t => t.id === taskId)
  assert.equal(task.status, 'running')
  assert.equal(task.dispatchCount, dispatchCountBefore, 'resume after reload keeps dispatch/attempt')
  assert.equal(task.currentAttempt, attemptBefore)
  assert.equal(task.offPeakResumeCount, 1)
  assert.equal(task.offPeakPausedAt, null)
  assert.equal(env.dispatches.filter(d => d.role === 'box' && d.prompt.includes(`任务编号：${taskId}`)).length, 2)
  await engine2.patrol()
  assert.equal(engine2.getProject(projectId).tasks.find(t => t.id === taskId).offPeakResumeCount, 1)
})
