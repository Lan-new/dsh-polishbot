import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')
const timeAt = main.indexOf('const TIME_STATUS_GROUPS = [')
const boardAt = main.indexOf('// ------------------------------------------------------------------ main workbench')
const timeSource = main.slice(timeAt, boardAt)
const cssAt = styles.indexOf('.cw-time-toolbar {')
const cssEnd = styles.indexOf('.cw-approval-banner {', cssAt)
const timeCss = styles.slice(cssAt, cssEnd)

test('T-47 milestone-first grouping model: all 8 statuses map to 5 status groups, empty groups/milestones are not rendered', () => {
  assert.ok(timeAt > 0 && boardAt > timeAt)
  for (const marker of [
    "key: 'active'", "statuses: ['running', 'review']",
    "key: 'todo'", "statuses: ['todo', 'ready']",
    "key: 'attention'", "statuses: ['blocked', 'failed']",
    "key: 'done'", "statuses: ['done']",
    "key: 'cancelled'", "statuses: ['cancelled']",
    '.filter(section => section.tasks.length > 0)', '.filter(group => group.tasks.length > 0)',
    "sourceTasks.filter(t => t.milestoneId === m.id)", "name: '未归属里程碑'",
    "t => !t.milestoneId || !milestoneIds.has(t.milestoneId)",
    'const TIME_DEFAULT_COLLAPSED = new Set([\'done\', \'cancelled\'])',
  ]) assert.ok(timeSource.includes(marker), `time grouping marker missing: ${marker}`)
  assert.ok(timeSource.includes('buildGroups'), 'status groups should be built per milestone from filtered tasks')
  assert.ok(timeSource.includes("'验收通过 · 显示完成时间'"), 'done group should describe completion time')
  assert.ok(timeSource.includes("'已取消（不计入已完成）'"), 'cancelled group must stay separate from done')
})

test('T-47 collapse/expand: per status group, per milestone and all-expand/all-collapse are local UI state', () => {
  for (const marker of [
    'const [collapsedGroups, setCollapsedGroups] = useState({})',
    'const [collapsedMilestones, setCollapsedMilestones] = useState({})',
    'const isGroupCollapsed = (section, group) => {', 'const toggleGroup = (section, group) => {',
    'const isMilestoneCollapsed = section =>', 'const toggleMilestone = section =>',
    'const expandAll = () => {', 'const collapseAll = () => {',
    'onClick={expandAll}>全部展开</button>', 'onClick={collapseAll}>全部折叠</button>',
    'aria-expanded={!sectionCollapsed}', 'aria-expanded={!collapsed}',
    'data-group={group.key}', 'data-milestone={section.key}', 'data-count={group.tasks.length}',
  ]) assert.ok(timeSource.includes(marker), `time collapse marker missing: ${marker}`)
  // Default: done/cancelled collapsed, other groups expanded unless explicitly toggled.
  assert.ok(timeSource.includes('return key in collapsedGroups ? Boolean(collapsedGroups[key]) : TIME_DEFAULT_COLLAPSED.has(group.key)'))
  // All-collapse keeps milestones visible (so status group counts remain readable) and only collapses status groups.
  assert.ok(timeSource.includes('setCollapsedMilestones({})'), 'global toggle should reveal milestone headers')
  // No persistence / RPC / data model change for collapse state.
  assert.ok(!/localStorage[^\n]*(collapsedGroups|collapsedMilestones|timeView)/.test(timeSource))
  assert.ok(!timeSource.includes('rpc('), 'TimeView must not add any RPC call')
})

test('T-47 task rows keep identity, priority, status, deadline/overdue/soon hints, completion time and click+keyboard access', () => {
  for (const marker of [
    'className="cw-time-row"', 'data-task-id={t.id}', 'data-status={t.status}', 'title={t.title}',
    '<IdentityChip identity={identity} status={memberStatus} size={20} compact />',
    '<span className="cw-card-id">{t.id}</span>', "<span className={'cw-prio ' + t.priority}>{t.priority}</span>",
    '<span className="cw-time-title">{t.title}</span>', 'cw-time-status st-',
    "className={'cw-time-due ' + dueInfo.tone}", '逾期 ', '临近 ', '无截止', '截止 ',
    "t.status === 'done' ? <span className=\"cw-time-done\"", "'完成 ' + fmtTime(t.completedAt)", "完成时间未知",
    'onClick={() => onOpen(t.id)}',
    "onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(t.id) } }}",
    'focus-visible', 'tabIndex', 'aria-label={section.name}',
  ]) {
    if (marker === 'focus-visible') { assert.ok(styles.includes('.cw-time-row:focus-visible') && timeCss.includes('.cw-time-row:focus-visible')); continue }
    if (marker === 'tabIndex') { assert.ok(timeSource.includes('type="button"')); continue }
    assert.ok(timeSource.includes(marker), `time row marker missing: ${marker}`)
  }
  assert.ok(timeSource.includes("if (task.status === 'done' || task.status === 'cancelled') return { tone: 'muted'"), 'terminal rows should not show overdue danger')
  assert.ok(timeSource.includes('t.status === \'done\' ?') && timeSource.indexOf("t.status === 'done' ?") > timeSource.indexOf("group.statuses.includes(t.status)"), 'done completion time rendered in rows')
})

test('T-47 uses existing filter results and a non-replacing urgent entry (deadline filter reused; no new mode/filter state)', () => {
  for (const marker of [
    'const sourceTasks = Array.isArray(tasks) ? tasks : project.tasks',
    'const activeTasks = sourceTasks.filter(t => ![\'done\', \'cancelled\'].includes(t.status))',
    'const urgentOverdue = activeTasks.filter(', 'const urgentSoon = activeTasks.filter(',
    "aria-label=\"近期待截止\"", 'setDeadlineFilter(\'overdue\')', 'setDeadlineFilter(\'soon\')',
    'aria-pressed={activeDeadlineFilter === \'overdue\'}', "onClick={() => { if (typeof onDeadlineFilter === 'function') onDeadlineFilter('') }}>全部截止",
    'onDeadlineFilter(activeDeadlineFilter === value ? \'\' : value)',
  ]) assert.ok(timeSource.includes(marker), `time filter marker missing: ${marker}`)
  assert.ok(main.includes('tasks={visibleTasks}'), 'TimeView must receive already-filtered tasks')
  assert.ok(main.includes('deadlineFilter={filter.deadline} onDeadlineFilter={value => setFilter({ deadline: value })}'), 'quick deadline chips must reuse the existing filter.deadline state')
  // Existing top-level 已逾期/7 天内到期 task groups are replaced by milestone sections; only a compact urgent entry remains.
  assert.ok(!timeSource.includes('aria-label="已逾期"'), 'old top-level overdue task group should be removed')
  assert.ok(!timeSource.includes('aria-label="7 天内到期"'), 'old top-level soon task group should be removed')
  assert.ok(!timeSource.includes('cw-time-subgroup'), 'old milestone-within-milestone nesting removed')
})

test('T-47 responsive / long-title CSS: warp, min-width 0, overflow-wrap anywhere, tokenized A CSS, narrow rules, no new glass', () => {
  for (const marker of [
    '.cw-time-toolbar {', 'display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap;',
    '.cw-time-section {', '.cw-time-section-head {', '.cw-time-section-head-row {', 'flex: 1 1 220px; display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; width: auto; min-width: 0;',
    '.cw-time-group {', '.cw-time-subhead {', '.cw-time-row {', 'min-width: 0;', 'flex-wrap: wrap;',
    '.cw-time-title {', 'overflow-wrap: anywhere;', '.cw-time-due.danger {', '.cw-time-done {',
    '.cw-time-row:focus-visible', '.cw-time-group-label {', '.cw-time-section-status {',
  ]) assert.ok(timeCss.includes(marker), `time CSS marker missing: ${marker}`)
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(timeCss), 'new TimeView CSS must be tokenized, no raw colors')
  assert.ok(!timeCss.includes('backdrop-filter'), 'no new glass layer for time view')
  const responsive = styles.slice(cssEnd)
  assert.ok(responsive.includes('.cw-time-toolbar-actions { margin-left: 0; }'))
  assert.ok(responsive.includes('.cw-time-section-status { margin-left: 0; text-align: left; }'))
  assert.ok(responsive.includes('.cw-time-row .cw-time-title { flex-basis: 100%; }'))
  assert.ok(responsive.includes('.cw-time-row .cw-time-due { margin-left: auto; }'))
  assert.ok(responsive.includes('.cw-time-toolbar { padding: 8px; }'))
})
