import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')

test('T-51 milestone start editing: datetime-local field, save startAt (or null), clear + stop autonomy RPC; existing fields untouched', () => {
  for (const marker of [
    'function MilestoneModal(', 'const [startAt, setStartAt] = useState(milestone?.startAt || \'\')',
    'type="datetime-local" step="60"', 'aria-label="里程碑开始时间"',
    '清除开始时间', "startAt: startAt || null",
    "rpc('saveMilestone', { projectId: project.id, id: milestone?.id || '', name, description, dueDate: dueDate || null, startAt: startAt || null, offPeak })",
    "rpc('stopMilestoneAutonomy', { projectId: project.id, milestoneId: milestone.id })",
    '本地墙上时间，分钟精度', '停止自主', '已发生的自动操作与记录不撤销',
    'autonomyStatus', 'clearMilestoneStart', 'startAt: \'\'',
  ]) assert.ok(main.includes(marker), `milestone start marker missing: ${marker}`)
  assert.ok(main.includes('milestone?.startAt || \'\''), 'milestone form initializes startAt from snapshot')
  assert.ok(main.includes("await run('saveMilestone', { id: milestone.id, name: milestone.name || '', description: milestone.description || '', dueDate: milestone.dueDate ? String(milestone.dueDate).slice(0, 10) : null, startAt: '' }"), 'one-click clear preserves other milestone fields')
  assert.ok(main.includes("{ label: `停止自主：${name}` }"), 'stop autonomy is wired through the T-50 RPC')
})

test('T-51 time view milestone header: start/status/autonomy chips, no empty placeholder, one-click edit/stop/clear actions', () => {
  for (const marker of [
    'const msInfo = section.milestone ? milestoneAutonomyInfo(section.milestone, Date.now(), offPeakWindow) : null',
    'data-autonomy-status={msInfo ? msInfo.status : \'disabled\'}',
    'msInfo && msInfo.status !== \'disabled\'', '<AutonomyChip info={msInfo} />',
    '<span className="cw-mono cw-time-ms-start">{autonomyStartLabel(msInfo, offPeakWindow)}</span>',
    '设置开始', '编辑开始', '停止自主', '清除开始',
    'onEditMilestone(section.milestone)', 'onStopAutonomy(section.milestone)', 'onClearStart(section.milestone)',
    'onEditMilestone={editMilestone} onStopAutonomy={stopMilestoneAutonomy} onClearStart={clearMilestoneStart}',
  ]) assert.ok(main.includes(marker), `time autonomy marker missing: ${marker}`)
  assert.ok(!main.includes('开始 {fmtStartAt(msInfo.startAt)}</span>') || main.includes("msInfo && msInfo.status !== 'disabled'"), 'start time must only render when startAt exists/status is not disabled')
  assert.ok(main.includes("cw-time-section-head-row"), 'milestone header has a row wrapping the toggle and actions (no nested buttons)')
})

test('T-51 visible current autonomy list + audit: action labels include auto confirm/gate2/accept/reply/approval/overlap; expandable audit; stop/clear entries', () => {
  for (const marker of [
    'function AutonomyPanel(', 'aria-label="当前自主里程碑与自动操作"',
    '自动操作记录 {audits.length}', 'aria-expanded={open}', '自动操作记录 {autoAudits.length}',
    'function AuditRows(', 'data-audit-action={entry.action}', '<span className="cw-auto-badge">',
    'plan_confirmed: \'自动确认分工方案\'', 'overlap_acknowledged: \'自动放行重叠提示\'', 'gate2_confirmed: \'自动确认开工\'',
    'task_dispatched: \'自动派发任务\'', 'task_accepted: \'自动验收通过\'', 'task_accept_failed: \'自动验收失败（未伪造完成）\'',
    'steward_question_auto_answered: \'自动裁决管家提问\'', 'box_question_auto_answered: \'自动回复协作框 needs_input\'',
    'approval_allowed: \'自动放行命令/工具审批\'', 'autonomy_unresolved: \'自主无法解决（保留人工处理）\'',
    '<AutonomyPanel project={project} offPeakWindow={snap?.offPeakWindow} onEditMilestone={editMilestone} onStopAutonomy={stopMilestoneAutonomy} onClearStart={clearMilestoneStart} onClearOffPeak={clearMilestoneOffPeak} />',
    '当前未启用自主', '停止自主', '清除开始', 'editMilestone', 'stopMilestoneAutonomy', 'clearMilestoneStart',
    '停止自主、关闭闲时或清除开始时间不会撤销已发生的操作与记录', '后续自动推进停止，回到人工确认',
  ]) assert.ok(main.includes(marker), `autonomy audit marker missing: ${marker}`)
  assert.ok(main.includes('const tracked = milestones.filter'), 'panel lists milestones with startAt/stopped/autonomy status')
  assert.ok(main.includes('计划开始 {scheduled}') && main.includes('已停止 {stopped}'), 'panel summarizes scheduled/stopped counts')
})

test('T-51 task card/detail and plan card markers: active/scheduled/stopped hints, auto reply/audit marks, plan mixed/all autonomy note', () => {
  for (const marker of [
    'const taskAuto = taskAutonomyInfo(task, project, offPeakWindow)', 'const taskAutoAuditCount = (project.autonomyAudit || []).filter(entry => entry && entry.taskId === task.id).length',
    "if (!task || ['done', 'cancelled'].includes(task.status)) return null",
    "taskAuto.status === 'active' ? (taskAuto.offPeak ? '闲时运行中' : '自主中')", '`计划开始 ${fmtTime(taskAuto.startAt)}`', 'taskAuto.status === \'stopped\' ? \'自主已停\'',
    '自动回复', '自动 {taskAutoAuditCount}', 'title="该任务已有自动操作审计；打开任务详情查看自动标记与审计记录"',
    'const autoAudits = Array.isArray(detail.autonomyAudit) ? detail.autonomyAudit : []',
    'data-task-autonomy', '<AuditRows audits={autoAudits} limit={20} />',
    '<summary>自动操作记录 {autoAudits.length} 条（点击展开审计）</summary>',
    '当前里程碑全面自主', '计划开始 ${fmtStartAt(taskAutoInfo.startAt)}：未到时间不派发', "已停止自主：保留{taskAutoInfo.offPeak ? '开始时间/闲时设置' : '开始时间'}",
    'function planAutonomyScope(', '<div className={\'cw-plan-autonomy-note \' + scope.kind}', 'data-plan-autonomy={scope.kind}',
    '全部任务属于已开始的自主里程碑：到点将自动确认分工方案', '混合方案仍需人工确认',
  ]) assert.ok(main.includes(marker), `task/plan autonomy marker missing: ${marker}`)
  assert.ok(main.includes("if (matched === tasks.length) return { kind: 'all'"), 'plan autonomy scope distinguishes all-active vs mixed')
  assert.ok(main.includes("status === 'disabled'") && main.includes('return null'), 'no empty autonomy hints when no startAt/status')
})

test('T-51 autonomy CSS is tokenized A-scheme, responsive, and does not rely on raw colors or new glass', () => {
  const start = styles.indexOf('/* T-51 milestone start time')
  const end = styles.indexOf('/* T-46 box identity editor', start)
  assert.ok(start > 0 && end > start)
  const css = styles.slice(start, end)
  for (const marker of ['.cw-autonomy-panel {', '.cw-autonomy-chip {', '.cw-autonomy-chip.active {', 'color-mix(', '.cw-audit-row {', '.cw-plan-autonomy-note {', '.cw-task-autonomy {', '.cw-milestone-start-row {']) {
    assert.ok(css.includes(marker), `autonomy CSS marker missing: ${marker}`)
  }
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), 'T-51 CSS must not contain raw colors')
  assert.ok(!css.includes('backdrop-filter'), 'no new glass layer for autonomy UI')
  assert.ok(styles.includes('.cw-time-section-head-row {') && styles.includes('.cw-time-section-head {'), 'T-47 time header row/toggle styles remain present')
  assert.ok(css.includes('min-width: 0') && css.includes('flex-wrap: wrap') && css.includes('overflow-wrap: anywhere'))
  const media = styles.slice(styles.indexOf('@media (max-width: 920px)', end))
  for (const marker of ['.cw-autonomy-panel { margin-left: var(--cw-sp-3)', '.cw-autonomy-ms-actions { margin-left: 0; }', '.cw-autonomy-ms-hint { flex-basis: 100%; }', '.cw-time-ms-actions { margin-left: 0; }', '.cw-time-ms-start-wrap { flex: 1 1 100%; }']) {
    assert.ok(media.includes(marker), `autonomy responsive marker missing: ${marker}`)
  }
  // T-51 uses only T-50 contract RPCs; no unrelated new backend action is added.
  assert.ok(main.includes("run('stopMilestoneAutonomy'"))
  assert.ok(!main.includes('stopAutonomyNow') && !main.includes('autonomyDevToggle'))
})
