import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const readSource = name => fs.readFileSync(new URL('../client/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const main = readSource('main.jsx')
const styles = readSource('styles.js')
const tokens = readSource('tokens.js')

test('T-11/R-15 density preference: 完整/精简 segmented control with aria-pressed, current mode visible, localStorage persistence (density + doneCollapsed), no RPC', () => {
  for (const marker of [
    "const LS_TASK_LIST_PREF = 'collab-workbench:task-list-pref-v1'",
    'const [taskListPref, setTaskListPref] = useState(() => {',
    "density: pref?.density === 'compact' ? 'compact' : 'full', doneCollapsed: pref?.doneCollapsed === true",
    "useEffect(() => { try { localStorage.setItem(LS_TASK_LIST_PREF, JSON.stringify(taskListPref)) } catch { /* ignore */ } }, [taskListPref])",
    "const density = taskListPref.density === 'compact' ? 'compact' : 'full'",
    "const isCompactDensity = density === 'compact'",
    "const setDensity = next => setTaskListPref(prev => ({ ...prev, density: next === 'compact' ? 'compact' : 'full' }))",
    'const toggleDoneCollapsed = () => setTaskListPref(prev => ({ ...prev, doneCollapsed: !prev.doneCollapsed }))',
    'className="cw-seg cw-density-seg" role="group" aria-label="任务列表视图密度"',
    "className={density === 'full' ? 'active' : ''} aria-pressed={density === 'full'} onClick={() => setDensity('full')}",
    "className={density === 'compact' ? 'active' : ''} aria-pressed={density === 'compact'} onClick={() => setDensity('compact')}",
    '完整视图：显示完整任务卡（头像、标签、影响范围与全部提示）',
    '精简视图：每个任务一行紧凑显示，已完成可收起；次要信息点行内箭头展开',
    ">完整</button>",
    ">精简</button>",
    "{'cw-board' + (isCompactDensity ? ' is-compact' : '')} data-density={density}",
    "className={'cw-col' + (isCompactDensity ? ' is-compact' : '')}",
    "data-density={col === 'draft' ? 'plans' : density}",
    "data-column={col}",
    "const list = col === 'draft' ? activePlans : sortTasks(byColumn[col])",
    'cw-col-count',
  ]) assert.ok(main.includes(marker), `T-11 density marker missing: ${marker}`)

  // opening / toggling density must not call any RPC: the handlers and the preference effect stay pure state/localStorage.
  const prefAt = main.indexOf('const [taskListPref, setTaskListPref] = useState(() => {')
  const prefEnd = main.indexOf('const [moreOpen, setMoreOpen] = useState(false)', prefAt)
  const prefBlock = main.slice(prefAt, prefEnd)
  assert.ok(prefBlock.length > 100 && !prefBlock.includes('rpc(') && !prefBlock.includes('run('), 'preference state must not call RPC')
  const setAt = main.indexOf("const setDensity = next => setTaskListPref")
  const setEnd = main.indexOf('const openPlanEditor', setAt)
  const setterBlock = main.slice(setAt, setEnd)
  assert.ok(setterBlock.includes('const toggleDoneCollapsed = () =>'))
  assert.ok(!setterBlock.includes('rpc(') && !setterBlock.includes('run('), 'density/collapse toggles must not call RPC or mutate task data')
})

test('T-11/R-15 compact task row: status / id / title (full-width first line) / box·role / priority, key warning badges visible, secondary details behind an in-row toggle', () => {
  for (const marker of [
    'function compactTaskAutoLabel(auto) {',
    'function TaskCard({ task, project, offPeakWindow, onOpen, onConfirmGate2, run, showToast, pendingBySession, dense = false }) {',
    'const [rowExpanded, setRowExpanded] = useState(false)',
    'if (dense) {',
    "className={'cw-card cw-card-compact ' + task.status + (rowExpanded ? ' is-expanded' : '')}",
    'data-task-id={task.id} data-task-status={task.status} data-density="compact" data-row-expanded={rowExpanded ? \'true\' : \'false\'}',
    "onKeyDown={event => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(task.id) } }}",
    'className="cw-row-top"',
    'className="cw-row-title" title={task.title}>{task.title}</span>',
    'className="cw-row-toggle" aria-expanded={rowExpanded} aria-controls={\'cw-row-more-\' + task.id}',
    "aria-label={(rowExpanded ? '收起任务 ' : '展开任务 ') + task.id + ' 的次要信息'}",
    'onClick={event => { event.stopPropagation(); setRowExpanded(v => !v) }}',
    'onKeyDown={event => event.stopPropagation()}',
    'className="cw-row-meta"',
    "className={'cw-row-state st-' + task.status}>{STATUS_LABEL[task.status] || task.status}</span>",
    'className="cw-row-id">{task.id}</span>',
    'className="cw-row-box"',
    'className="cw-row-box-name">{identity.nickname}</span>',
    'className="cw-row-box-role">· {identity.role}</span>',
    "className={'cw-prio ' + task.priority} title={'优先级 ' + task.priority}",
    'className="cw-row-warns"',
    "className={'cw-row-warn ' + warning.kind} key={warning.kind + ':' + index} title={warning.text}",
    '{warning.short || warning.text}',
    'className="cw-row-badge danger"',
    "className={'cw-row-badge auto ' + autoTone} title={taskAuto.hint || autoLabel}",
    'className="cw-row-badge action"',
    '待确认开工',
    'className="cw-row-more" id={\'cw-row-more-\' + task.id} hidden={!rowExpanded}',
    'const hasMore = Boolean(',
    '{hasMore ? (',
    'cw-row-more[hidden]',
  ].filter(marker => marker !== 'cw-row-more[hidden]')) assert.ok(main.includes(marker), `T-11 compact-row marker missing: ${marker}`)
  assert.ok(styles.includes('.cw-row-more[hidden] { display: none; }'))

  // key warnings keep short visible labels with full text in the title; the full card benefits from the same text/title data.
  for (const marker of [
    "short: '疑似停滞'", "short: '重启恢复'", "short: '合并冲突'", "short: '校验失败'", "short: '失败待重试'", "short: '待验收'",
    "short: '重试超限'", "short: '派发失败'", "short: '会话不可用'", "short: '停滞'", "short: '暂不可派发'", "short: '峰值暂停'",
  ]) assert.ok(main.includes(marker), `T-11 warning short label missing: ${marker}`)
  // compact details preserve access to secondary info + gate2 confirm (OverlapNotice, confirm button, branch, tags, touches)
  for (const marker of [
    "className=\"cw-row-more\"",
    'className="cw-card-meta"',
    'className="cw-plan-touches"',
    'className={`cw-task-warning ${warning.kind}`}',
    'OverlapNotice check={overlapCheck} allowOverlap={allowOverlap} setAllowOverlap={setAllowOverlap} allowDuplicate={allowDuplicate} setAllowDuplicate={setAllowDuplicate} compact',
    "onClick={() => onConfirmGate2(task.id, { allowOverlap, allowDuplicate })}>确认开工</button>",
    'task.touches && task.touches.length ?',
    'task.branch ?',
    'task.canConfirmGate2 ?',
  ]) assert.ok(main.includes(marker), `T-11 compact-details marker missing: ${marker}`)
  // full card path stays intact (original classes/copy/behavior)
  const cardAt = main.indexOf('function TaskCard(')
  const fullReturn = main.slice(cardAt, main.indexOf('// ------------------------------------------------------------------ project modal', cardAt))
  for (const marker of ["className={'cw-card ' + task.status}", 'cw-card-identity-row', '<IdentityChip identity={identity} status={memberStatus} size={20} compact />', 'cw-card-title', 'cw-card-meta', 'cw-task-warning', 'cw-card-branch', 'cw-gate2-box']) {
    assert.ok(fullReturn.includes(marker) || main.slice(cardAt, main.indexOf('if (dense) {', cardAt)).includes(marker), `full TaskCard path lost ${marker}`)
  }
  assert.ok(main.includes('cw-card cw-card-compact'), 'compact cards are marked separately from full cards')
})

test('T-11/R-15 completed accumulation: compact rows for all tasks by default; 已完成 column gets a user-triggered collapse (default expanded, count kept, nothing deleted or status-changed); 1024/1440/1920-safe CSS', () => {
  for (const marker of [
    'const doneFolded = isCompactDensity && col === \'done\' && list.length > 0 && taskListPref.doneCollapsed',
    "const terminalDone = list.filter(t => t.status === 'done').length",
    "const terminalCancelled = list.filter(t => t.status === 'cancelled').length",
    'className="cw-col-head-right"',
    'className="cw-btn cw-btn-ghost cw-btn-sm cw-col-fold-btn" aria-expanded={!taskListPref.doneCollapsed} aria-controls={\'cw-col-body-\' + col}',
    'aria-label={taskListPref.doneCollapsed ? `展开已完成 ${list.length} 项` : `收起已完成 ${list.length} 项`}',
    'onClick={toggleDoneCollapsed}>{taskListPref.doneCollapsed ? \'展开\' : \'收起\'}</button>',
    'className="cw-col-folded" role="status"',
    '已完成 {terminalDone} 项{terminalCancelled ? `、已取消 ${terminalCancelled} 项` : \'\'}已收起；完成状态未改变，展开后可逐项打开详情。',
    '>展开全部</button>',
    "className={'cw-col-body' + (isCompactDensity ? ' is-compact' : '')} id={'cw-col-body-' + col}",
    'dense={isCompactDensity}',
    'doneCollapsed: false',
  ]) assert.ok(main.includes(marker), `T-11 已完成 marker missing: ${marker}`)

  // default is expanded (no default hiding of tasks): doneFolded requires user pref doneCollapsed; compact branch still maps every task when not folded.
  assert.ok(main.includes('const doneFolded = isCompactDensity && col === \'done\' && list.length > 0 && taskListPref.doneCollapsed'))
  assert.ok(main.includes('{list.map(task => (\n                                      <TaskCard key={task.id} task={task} project={project} offPeakWindow={snap?.offPeakWindow} onOpen={openTask} onConfirmGate2={doConfirmGate2} run={run} showToast={showToast} pendingBySession={pendingBySession} dense={isCompactDensity} />\n                                    ))}'))
  // no task mutation / completion-status change from the density UI
  const listSlice = main.slice(main.indexOf('const doneFolded = isCompactDensity'), main.indexOf('</section>', main.indexOf('const doneFolded = isCompactDensity')))
  assert.ok(listSlice.includes('onClick={toggleDoneCollapsed}'))
  assert.ok(!listSlice.includes('setTasks(') && !listSlice.includes("run('") && !listSlice.includes('rpc('), 'density/collapse UI must not mutate task data or call RPC')
  assert.ok(main.includes("  const visibleTasks = project ? project.tasks.filter(matchesFilter) : []") || main.includes('const visibleTasks = project ? project.tasks.filter(matchesFilter) : []'), 'filtering pipeline unchanged')
  assert.ok(main.includes('const byColumn = {'))

  for (const marker of [
    '.cw-board.is-compact { gap: 6px; padding-top: 8px; }',
    '.cw-board.is-compact .cw-col { padding: 7px; gap: 5px;',
    '.cw-col-head-right { display: inline-flex; align-items: center; gap: 4px; margin-left: auto;',
    '.cw-col-fold-btn { min-height: 20px; padding: 0 5px;',
    '.cw-col-fold-btn:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 1px; }',
    '.cw-col-body { display: flex; flex-direction: column; gap: var(--cw-sp-2); min-width: 0; }',
    '.cw-col-body.is-compact { gap: 3px; }',
    '.cw-col-folded {',
    '.cw-card.cw-card-compact {',
    '.cw-card.cw-card-compact:hover { transform: none;',
    '.cw-card.cw-card-compact.done { opacity: 1; }',
    '.cw-card.cw-card-compact:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 1px; }',
    '.cw-row-top { display: flex; align-items: center; gap: 4px; min-width: 0; }',
    '.cw-row-title {',
    '.cw-row-toggle {',
    '.cw-row-toggle:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 1px; }',
    '.cw-row-meta { display: flex; align-items: center; gap: 3px 5px; flex-wrap: nowrap; overflow: hidden;',
    '.cw-row-box { display: inline-flex; align-items: center; gap: 3px; flex: 0 1 auto; min-width: 0; max-width: 100%;',
    '.cw-row-state.st-running { color: var(--cw-status-working);',
    '.cw-row-state.st-done { color: var(--cw-success);',
    '.cw-row-state.st-review, .cw-row-state.st-paused { color: var(--cw-warn);',
    '.cw-row-state.st-blocked, .cw-row-state.st-failed { color: var(--cw-danger-text);',
    '.cw-row-state.st-draft { color: var(--cw-accent);',
    '.cw-row-warn, .cw-row-badge {',
    '.cw-row-warn.danger, .cw-row-badge.danger {',
    '.cw-row-badge.action {',
    '.cw-row-more { display: flex; flex-direction: column; gap: 5px;',
    '.cw-row-more[hidden] { display: none; }',
    '.cw-time-view.is-compact { gap: 8px; }',
    '.cw-time-view.is-compact .cw-time-row { padding: 2px 0; gap: 6px; }',
    '.cw-time-view.is-compact .cw-time-row .cw-time-due,',
    '.cw-time-view.is-compact .cw-time-row .cw-time-done,',
    '.cw-time-view.is-compact .cw-time-row > .cw-prio { display: none; }',
    '.cw-density-hint { flex: 1 1 100%; min-width: 0; overflow-wrap: anywhere; }',
    '@media (max-width: 600px) {',
  ]) assert.ok(styles.includes(marker), `T-11 CSS marker missing: ${marker}`)
})

test('T-11/R-15 time / milestone list view uses the same density preference without touching its persisted collapse state or adding RPC', () => {
  for (const marker of [
    'function TimeView({ project, tasks, offPeakWindow, onOpen, pendingBySession, deadlineFilter, onDeadlineFilter, onEditMilestone, onStopAutonomy, onClearStart, onClearOffPeak, density }) {',
    "const compactDensity = density === 'compact'",
    "className={'cw-time-view' + (compactDensity ? ' is-compact' : '')} data-density={compactDensity ? 'compact' : 'full'}",
    '{compactDensity ? <span className="cw-hint cw-density-hint">精简视图：仅保留状态、编号、标题与负责协作框；截止/完成时间等次要信息可在任务详情查看。</span> : null}',
    'density={density} />',
  ]) assert.ok(main.includes(marker), `T-11 TimeView marker missing: ${marker}`)
  // TimeView stays free of localStorage / RPC; its collapse state is untouched and row markup keeps the T-47 markers.
  const viewAt = main.indexOf('function TimeView(')
  const viewEnd = main.indexOf('function StewardComposer(', viewAt)
  const viewSrc = main.slice(viewAt, viewEnd)
  assert.ok(!/localStorage[^\n]*(collapsedGroups|collapsedMilestones|timeView|density)/.test(viewSrc), 'TimeView must not persist state itself')
  assert.ok(!viewSrc.includes('rpc('), 'TimeView must not add RPC')
  for (const marker of ['className="cw-time-row"', 'data-task-id={t.id}', 'data-status={t.status}', 'cw-time-title', 'cw-prio ', "t.status === 'done' ? <span className=\"cw-time-done\"", 'const TIME_DEFAULT_COLLAPSED = new Set([\'done\', \'cancelled\'])']) {
    assert.ok(main.includes(marker), `TimeView T-47 marker missing: ${marker}`)
  }
})

test('T-11/R-15 compactTaskAutoLabel: pure mapping from existing task autonomy info only (no status calculation changes)', () => {
  const start = main.indexOf('function compactTaskAutoLabel(auto) {')
  const end = main.indexOf('function TaskCard(', start)
  assert.ok(start > 0 && end > start)
  const compactTaskAutoLabel = new Function('fmtTime', `${main.slice(start, end)}; return compactTaskAutoLabel`)(v => 'MM-DD HH:mm')
  assert.equal(compactTaskAutoLabel(null), '')
  assert.equal(compactTaskAutoLabel({ status: 'paused' }), '峰值暂停')
  assert.equal(compactTaskAutoLabel({ status: 'active', offPeak: false }), '自主中')
  assert.equal(compactTaskAutoLabel({ status: 'active', offPeak: true }), '闲时运行中')
  assert.equal(compactTaskAutoLabel({ status: 'scheduled', offPeak: true, reason: 'not_reached' }), '计划开始（闲时）')
  assert.equal(compactTaskAutoLabel({ status: 'scheduled', offPeak: true, reason: 'outside_off_peak' }), '等待闲时')
  assert.equal(compactTaskAutoLabel({ status: 'scheduled', offPeak: false, startAt: '2027-01-01T10:30' }), '计划开始 MM-DD HH:mm')
  assert.equal(compactTaskAutoLabel({ status: 'stopped' }), '自主已停')
  assert.equal(compactTaskAutoLabel({ status: 'invalid', label: '已失效' }), '已失效')
})

test('T-11/R-15 CSS stays tokenized, adds no glass/long motion, and compact-row text/background pairs pass AA', () => {
  const t11 = styles.slice(styles.indexOf('T-11/R-15 task list compact density'))
  assert.ok(t11.length > 2500, 'T-11 CSS block must exist')
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(t11), 'T-11 CSS must not contain raw hex colors')
  assert.ok(!/rgba?\(/.test(t11), 'T-11 CSS must not contain raw rgb()/rgba() colors')
  assert.ok(!t11.includes('backdrop-filter'), 'T-11 must not add glass surfaces')
  assert.equal(styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:')).length, 3, 'glass budget must stay 3')
  assert.ok(!/transition:[^;]*\b[3-9]\d\dms/.test(t11), 'T-11 transitions must stay short (≤200ms)')
  for (const token of ['--cw-surface-1', '--cw-surface-2', '--cw-surface-3', '--cw-text-1', '--cw-text-2', '--cw-warn', '--cw-danger-text', '--cw-success', '--cw-accent', '--cw-focus', '--cw-line', '--cw-line-strong', '--cw-status-working']) {
    assert.ok(tokens.includes(token), `token ${token} must be defined in tokens.js`)
    assert.ok(t11.includes(token), `T-11 should rely on ${token}`)
  }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  const lum = rgb => {
    const f = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
  }
  const ratio = (a, b) => { const l1 = lum(hex(a)), l2 = lum(hex(b)); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) }
  for (const [fg, bg, label] of [
    ['#F4F1EB', '#181B22', 'compact row title (text-1 on surface-2)'],
    ['#B7B3A9', '#181B22', 'compact row meta / warning text (text-2 on surface-2)'],
    ['#4FB3A5', '#12141A', '执行中 status (status-working on surface-1)'],
    ['#3DBB7D', '#12141A', '已完成 status (success on surface-1)'],
    ['#E5B45B', '#12141A', '待验收/暂停 status (warn on surface-1)'],
    ['#F06A6F', '#12141A', '阻塞/失败 status (danger-text on surface-1)'],
    ['#FF6B3D', '#12141A', '待确认开工 badge (accent on surface-1)'],
    ['#7F9CF5', '#181B22', 'P2 priority on surface-2'],
    ['#E5B45B', '#22211f', 'warn badge on warn-tinted surface'],
    ['#F06A6F', '#211a1d', 'danger badge on danger-tinted surface'],
  ]) assert.ok(ratio(fg, bg) >= 4.5, `${label} must pass AA: ${ratio(fg, bg).toFixed(2)}`)
})
