import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')

test('T-4/R-8 milestone modal: one-click 闲时 checkbox, DeepSeek half-price window + timezone, save offPeak, uncheck + save disables, persisted回显, readable errors', () => {
  for (const marker of [
    'function MilestoneModal({ project, milestone, offPeakWindow, onClose, onDone, toast })',
    'const [offPeak, setOffPeak] = useState(milestone?.offPeak === true)',
    "const win = offPeakWindowDisplay(offPeakWindow)",
    'type="checkbox" checked={offPeak} onChange={e => setOffPeak(e.target.checked)} aria-label="闲时（DeepSeek 半价时段）"',
    '<b>闲时（DeepSeek 半价时段）</b>', '<span className="cw-offpeak-range">{win.windowText}</span>',
    "{win.mode === 'custom' ? '自定义闲时按每日（北京时间）重复，左闭右开；可在工程设置 → 运行规则 → 闲时时段修改' : '默认按 DeepSeek API 官方口径（周末及中国法定节假日全天闲时）；可在工程设置 → 运行规则 → 闲时时段自定义'}",
    '可直接勾选（无需开始时间），也可与上方开始时间组合为双门（需已到开始时间且在闲时）',
    '取消勾选并保存后不再按闲时调度；未勾选时保持原手动/自定义自主时间规则',
    "rpc('saveMilestone', { projectId: project.id, id: milestone?.id || '', name, description, dueDate: dueDate || null, startAt: startAt || null, offPeak })",
    "offPeak ? '里程碑已保存（已启用闲时，按闲时窗口自动开始/恢复、峰值暂停）' : '里程碑已保存'",
    'catch (error) { setErr(errMsg(error)) }', 'role="alert">{err}</div>',
    'milestone && (milestone.startAt || milestone.offPeak)', 'milestone && (milestone.startAt || milestone.offPeak) && info',
    '已停止：保留${startAt ? \'开始时间与\' : \'\'}闲时设置',
  ]) assert.ok(main.includes(marker), `off-peak modal marker missing: ${marker}`)
  // The checkbox state is initialized from the snapshot (offPeak) so a refresh/reopen reflects persisted state.
  assert.ok(main.includes('useState(milestone?.offPeak === true)'), 'checkbox must initialize from milestone.offPeak')
  assert.ok(main.includes("offPeak: false }, { label: `关闭闲时：${name}` })"), 'one-click disable path preserves startAt and sends offPeak:false')
})

test('T-4/R-8 off-peak window display: snapshot.offPeakWindow first, DeepSeek official default fallback, clear phase/next-window text', () => {
  for (const marker of [
    'timezone: \'Asia/Shanghai\', utcOffsetMinutes: 480, mode: \'deepseek\', custom: \'\'',
    "label: '闲时（DeepSeek 半价时段）'",
    "summary: '周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时'",
    'note: \'默认按 DeepSeek API 官方口径；可在「工程设置 → 运行规则 → 闲时时段」自定义（留空 = 默认）\'',
    'function offPeakWindowDisplay(win)', 'const base = { ...OFF_PEAK_FALLBACK, ...source }',
    'function fmtOffPeakAt(iso, utcOffsetMinutes)', "return d.toISOString().slice(5, 16).replace('T', ' ')",
    "const custom = String(base.custom || '').trim()",
    "const mode = base.mode === 'custom' || custom ? 'custom' : 'deepseek'",
    "const phaseLabel = active ? '当前闲时' : '当前峰值'",
    'nextLabel = `闲时结束 ${fmtOffPeakAt(base.nextOffPeakEndAt, offset)}`',
    'nextLabel = `下一闲时 ${fmtOffPeakAt(base.nextOffPeakStartAt, offset)}`',
    'const windowText = base.windowText || (mode === \'custom\'',
    'function autonomyStartLabel(info, offPeakWindow)',
    'return `闲时 ${win.windowText}${info.startAt ? ` · 开始 ${fmtStartAt(info.startAt)}` : \'\'}`',
    '!startAt && !offPeak', 'function milestoneAutonomyInfo(milestone, now = Date.now(), offPeakWindow)',
  ]) assert.ok(main.includes(marker), `off-peak window marker missing: ${marker}`)
  // Snapshot fields used (phase/active/next boundaries) and host remains the source of truth.
  assert.ok(main.includes("const active = typeof base.active === 'boolean' ? base.active : false"))
  assert.ok(main.includes('base.nextOffPeakStartAt') && main.includes('base.nextOffPeakEndAt'))
})

test('T-4/R-8 status labels: 闲时运行中 / 等待闲时（峰值暂停） / 计划开始（闲时） / 峰值暂停 / stopped/invalid; offPeak-only and dual-gate handled', () => {
  for (const marker of [
    "label: '闲时运行中', short: '闲时运行中'", '闲时窗口 ${win.windowText} · 当前闲时',
    "label: '等待闲时（峰值暂停）', short: '等待闲时'",
    '峰值已自动停止，等待${win.nextLabel || \'下一闲时\'}自动恢复',
    "label: '计划开始（闲时）', short: '计划开始'",
    '到开始时间 ${fmtStartAt(startAt)} 且处于闲时后才自动开始',
    'paused: { label: \'峰值暂停\', short: \'峰值暂停\', icon: \'clock\'',
    '峰值已自动暂停：保留 attempt/分支/worktree/进度，等待下一闲时自动恢复',
    "reason === 'not_reached'", "reason: 'outside_off_peak'", 'offPeakPausedTaskCount',
    'const offPeak = Boolean(milestone && milestone.offPeak)',
    'const offPeak = task.milestoneOffPeak === true || Boolean(milestone && milestone.offPeak)',
    "if (task.status === 'paused' || task.offPeakPaused)",
    "taskAuto.status === 'paused' ? '峰值暂停' : taskAuto.status === 'active' ? (taskAuto.offPeak ? '闲时运行中' : '自主中')",
    "taskAuto.status === 'scheduled' ? (taskAuto.offPeak ? (taskAuto.reason === 'not_reached' ? '计划开始（闲时）' : '等待闲时')",
  ]) assert.ok(main.includes(marker), `off-peak status marker missing: ${marker}`)
  // Off-peak disabled does not affect custom startAt / manual milestones.
  assert.ok(main.includes('if (offPeak && status === \'active\')') && main.includes('const hint = offPeak && status === \'stopped\''))
  assert.ok(main.includes('if (!startAt && !offPeak) return') && main.includes('status = milestoneInfo ? milestoneInfo.status : (offPeak && !win.active ? \'scheduled\' : \'active\')'))
  // inactive offPeak no longer gates task tags: disabled only when both absent.
  assert.ok(main.includes("if (!startAt && !offPeak && task.status !== 'paused') return null"))
})

test('T-4/R-8 time view, autonomy panel, audit and pause cards render off-peak status + window + close/halt actions', () => {
  for (const marker of [
    'function TimeView({ project, tasks, offPeakWindow, onOpen,',
    'milestoneAutonomyInfo(section.milestone, Date.now(), offPeakWindow)',
    "data-offpeak={section.milestone && section.milestone.offPeak ? 'true' : 'false'}",
    "section.milestone.offPeak && onClearOffPeak", '关闭闲时',
    '{autonomyStartLabel(msInfo, offPeakWindow)}',
    "{ key: 'paused', label: '暂停', hint: '峰值暂停 · 等待下一闲时自动恢复', statuses: ['paused'], tone: 'paused' }",
    "const [collapsedGroups, setCollapsedGroups] = useState({})",
    'function AutonomyPanel({ project, offPeakWindow, onEditMilestone, onStopAutonomy, onClearStart, onClearOffPeak })',
    'const hasOffPeak = tracked.some(m => m.offPeak) || audits.some(a => a && a.offPeak)',
    'className="cw-offpeak-panel-line"', 'data-offpeak-phase={win.active ? \'off_peak\' : \'peak\'}',
    '<span className="cw-mono cw-offpeak-window">{win.windowText}</span>',
    '<span className={\'cw-offpeak-phase \' + (win.active ? \'off\' : \'peak\')}>{win.phaseLabel}</span>',
    'win.nextLabel', '闲时时段可在工程设置 → 运行规则 → 闲时时段自定义',
    'm.offPeak && onClearOffPeak', '关闭闲时', 'is-offpeak',
    "task_paused_off_peak: '峰值自动暂停'", "task_resumed_off_peak: '下一闲时自动恢复'",
    'entry.offPeak ? <span className="cw-tag cw-offpeak-tag"', '闲时（DeepSeek 半价时段）内的自动操作',
    'function TaskCard({ task, project, offPeakWindow,',
    "if (task.status === 'paused')", '峰值暂停：保留原 attempt/分支/worktree/进度，等待',
    "paused: '暂停'", "['running', 'paused'].includes(t.status)",
    "projectSummary?.counts?.paused", "cw-stat-chip paused is-active",
    'function TaskDetailModal({ project, taskId, offPeakWindow,',
    'data-task-paused', '峰值暂停（闲时调度）', '下一闲时 ${fmtOffPeakAt(task.offPeakResumeAt, offPeakWin.utcOffsetMinutes)} 自动恢复',
    "task.status === 'paused' ?", "task.status === 'running' || task.status === 'paused' || task.status === 'blocked'",
    'nextLabel.replace(/^下一闲时\\s*/, \'\')',
  ]) assert.ok(main.includes(marker), `off-peak render marker missing: ${marker}`)
  // Workbench wires the host snapshot window and the one-click close callback everywhere.
  for (const marker of [
    'const clearMilestoneOffPeak = useCallback(async milestone =>',
    "offPeak: false }, { label: `关闭闲时：${name}` })",
    'onClearOffPeak={clearMilestoneOffPeak}', 'offPeakWindow={snap?.offPeakWindow}',
    '<SettingsView project={project} snap={snap} offPeakWindow={snap?.offPeakWindow}',
    'planAutonomyScope(project, plan, offPeakWindow)', 'planAutonomyScope(project, plan, snap?.offPeakWindow)',
  ]) assert.ok(main.includes(marker), `off-peak wiring marker missing: ${marker}`)
})

test('T-4/R-8 CSS is A-tokenized, responsive, and adds no raw colors/glass; no new backend interface is introduced', () => {
  const start = styles.indexOf('/* T-4/R-8 off-peak')
  const end = styles.indexOf('/* T-51 milestone start time', start)
  assert.ok(start > 0 && end > start)
  const css = styles.slice(start, end)
  for (const marker of ['.cw-offpeak-panel-line {', '.cw-offpeak-phase.off {', '.cw-offpeak-phase.peak {', '.cw-milestone-offpeak-field {', '.cw-offpeak-check {', '.cw-offpeak-window-line {', '.cw-time-group.tone-paused .cw-time-group-label', '.cw-autonomy-chip.paused {', '.cw-card.paused {', '.cw-stat-chip.paused .cw-stat-dot', 'min-width: 0', 'flex-wrap: wrap', 'overflow-wrap: anywhere', 'white-space: normal']) {
    assert.ok(css.includes(marker), `off-peak CSS marker missing: ${marker}`)
  }
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), 'T-4 CSS must not contain raw colors')
  assert.ok(!css.includes('backdrop-filter'), 'no new glass layer for off-peak UI')
  // Only T-3 contract endpoints are used: saveMilestone (offPeak) + stopMilestoneAutonomy; no new off-peak RPC.
  assert.ok(main.includes("offPeak: false }, { label: `关闭闲时：${name}` })") && main.includes('stopMilestoneAutonomy'))
  assert.ok(!main.includes("rpc('setOffPeak'") && !main.includes("rpc('toggleOffPeak'") && !main.includes("run('setOffPeak'") && !main.includes("run('toggleOffPeak'"))
  assert.ok(main.includes('offPeakWindowDisplay(offPeakWindow)') && main.includes('offPeakWindowDisplay(offPeak2)') === false)
})

test('R-8 工程设置：闲时时段留空默认 DeepSeek，自定义可保存并展示当前生效时段', () => {
  for (const marker of [
    'data-settings-offpeak="true"',
    '<h4>闲时时段（DeepSeek 半价）</h4>',
    '自定义闲时时段（北京时间 UTC+8；留空 = DeepSeek 默认）',
    'placeholder="留空使用 DeepSeek 默认；例如 22:00-08:00 或 12:00-14:00, 22:00-08:00"',
    "const [offPeakCustom, setOffPeakCustom] = useState(() => config.offPeak?.custom || '')",
    "setOffPeakCustom(c.offPeak?.custom || '')",
    'const saveOffPeak = async () => {',
    "await run('updateProject', { config: { offPeak: { custom: offPeakCustom } } }, { label: '保存闲时时段' })",
    "showToast?.(offPeakCustom.trim() ? '闲时时段已保存（自定义）' : '闲时时段已保存（留空，使用 DeepSeek 默认闲时）', 'ok')",
    '保存闲时时段', '清空（用默认）', '当前生效：{offPeakWin.windowText}',
    '留空时按 DeepSeek API 官方口径：北京时间周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时。',
  ]) assert.ok(main.includes(marker), `off-peak settings marker missing: ${marker}`)
  const engine = fs.readFileSync(new URL('../host/engine.js', import.meta.url), 'utf8')
  assert.ok(engine.includes("offPeak: { custom: '' }"), 'default config must keep custom empty (= DeepSeek default)')
  assert.ok(engine.includes('周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰'))
  assert.ok(main.includes('周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰'))
})
