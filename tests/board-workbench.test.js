import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = name => fs.readFileSync(new URL('../client/' + name, import.meta.url), 'utf8')
const main = read('main.jsx')
const team = read('team-ui.jsx')
const styles = read('styles.js')

test('T-38 topbar: brand / project picker / new project / steward / stats / auto chip / refresh / more-archived', () => {
  for (const marker of [
    'cw-brand-mark', 'cw-brand-name', 'cw-project-picker', 'cw-project-label', '切换工程', '新建工程',
    'cw-steward-pill', 'cw-stat-chip', '进度', '待验收', '阻塞', '自动验收',
    'cw-more-btn', 'cw-more-menu', '显示已归档', '刷新',
  ]) assert.ok(main.includes(marker), `main.jsx missing topbar marker ${marker}`)
  // R-6 chip is rendered in both states from the project config (single source with settings).
  assert.ok(main.includes("const autoApprove = Boolean(project?.config?.acceptance?.autoApprove)"))
  assert.ok(main.includes("autoApprove ? '开' : '关'"))
  assert.ok(main.includes("cw-stat-chip auto' + (autoApprove ? ' is-on' : '')"))
  // The old inline archived checkbox in the topbar is now inside the more menu.
  assert.equal((main.match(/显示已归档/g) || []).length, 1)
  // Existing refresh/topbar behavior callbacks remain wired.
  assert.ok(main.includes('onClick={load}'))
  assert.ok(main.includes("onClick={() => openModal({ type: 'newProject' })}"))
  assert.ok(main.includes("onChange={e => setProjectId(e.target.value)}"))
})

test('T-38 team strip: exported reusable component with steward + boxes, status, role, action and click-to-session', () => {
  assert.ok(team.includes('export function TeamStrip'))
  for (const marker of ['团队现在', 'cw-team-strip', 'cw-strip-chip', 'cw-strip-name', 'cw-strip-role', 'cw-strip-action', 'cw-strip-badge', 'deriveStewardIdentity', 'deriveStewardStatus', 'buildMemberStatus', 'onOpenSession?.(item.sessionId)', 'data-status={item.status}', 'data-member={item.key}']) {
    assert.ok(team.includes(marker), `team-ui.jsx TeamStrip missing ${marker}`)
  }
  assert.ok(main.includes('<TeamStrip project={project} tasks={project.tasks} pendingBySession={pendingBySession} stewardStatus={projectSummary?.stewardStatus} onOpenSession={openSession} />'))
})

test('T-38 board layout: filters / more filters / 6 columns / labels / new task / view switch / collapse dock preserved', () => {
  for (const marker of [
    'cw-search', 'cw-filter-select', '更多筛选', '清空筛选', '新建任务', 'cw-more-filters', '里程碑', '截止时间',
    'cw-seg', '看板', '里程碑 / 截止视图', '收起管家', '展开管家',
    'cw-col-dot', 'cw-col-title', 'cw-col-count', 'cw-col-empty', 'data-column={col}',
    '待确认', '待办 / 就绪', '执行中', '待验收', '已完成', '阻塞 / 失败',
    "openModal({ type: 'taskForm', data: null })", "setBoardView('columns')", "setBoardView('time')", 'setDialogOpen(v => !v)',
  ]) assert.ok(main.includes(marker), `main.jsx missing T-38 board marker ${marker}`)
  assert.ok(styles.includes('.cw-board { display: grid; grid-auto-flow: column;'))
  assert.ok(styles.includes('.cw-col-head {'))
  assert.ok(styles.includes('position: sticky;'))
  assert.ok(styles.includes('.cw-seg {'))
})

test('T-38 TaskCard: identity header, title, meta, touches, warning strips, R-10 overlap, gate2 and all original actions/fields', () => {
  for (const marker of [
    'data-task-id={task.id}', 'data-task-status={task.status}', 'cw-card-identity-row', '<IdentityChip identity={identity} status={memberStatus} size={20} compact />',
    'cw-card-title', 'cw-card-meta', 'task.deadline', 'task.milestoneName', 'task.dependencies?.length', 'task.reworkRound', 'task.retryCount', 'task.autoAccepted', 'task.tags',
    'task.touches', 'cw-plan-touches', 'cw-touch', 'cw-task-warning', 'cw-card-branch',
    'task.canConfirmGate2', 'OverlapNotice', 'onConfirmGate2', '确认开工',
  ]) assert.ok(main.includes(marker), `main.jsx TaskCard missing ${marker}`)
  // R-10 OverlapNotice keeps the original warning text / checkboxes and only renders with real data.
  for (const marker of ['影响范围重叠', '可能重复，先看账本', '允许重叠', '已核实非重复，继续确认', "if (!internal.length && !external.length) return null"]) {
    assert.ok(main.includes(marker), `OverlapNotice missing ${marker}`)
  }
  // Touches and warnings must be conditional: no empty block when tasks have no touches / no warnings.
  assert.ok(main.includes('task.touches && task.touches.length ?'))
  assert.ok(main.includes('warnings.map((warning, index) =>'))
  assert.ok(main.includes('const warnings = []'))
  assert.ok(styles.includes('.cw-task-warning {'))
  assert.ok(styles.includes('.cw-task-warning.danger {'))
  // Descriptions/acceptance criteria remain in task detail + PlanEditor (R-7 preserved by T-19 regression).
  assert.ok(main.includes('acceptanceCriteria'))
  assert.ok(main.includes('description'))
})

test('T-38 R-5 / R-6: pending banner + overlay use team identity and keep behavior; auto chip reflects settings config', () => {
  assert.ok(main.includes('function PendingPromptBanner'))
  assert.ok(main.includes('identity={deriveBoxIdentity({ id: item.boxId, name: item.boxName, identity: item.boxIdentity || undefined, avatar: item.boxAvatar || undefined })} status="pending"'))
  assert.ok(main.includes('const overlayBoxRecord = item =>'))
  assert.ok(main.includes('identity={deriveBoxIdentity(overlayBoxRecord(item))} status="pending"'))
  assert.ok(main.includes('cw-approval-banner'))
  assert.ok(main.includes('role="alert" aria-live="assertive"'))
  assert.ok(main.includes('去确认'))
  assert.ok(main.includes('onOpen?.(item.sessionId)'))
  assert.ok(main.includes('openSession?.(item.sessionId)'))
  assert.ok(main.includes('cw-approval-kicker'))
  assert.ok(main.includes('cw-approval-card-title'))
  assert.ok(main.includes('className="cw-overlay"'))
  assert.ok(styles.includes('.cw-approval-banner {'))
  assert.ok(styles.includes('border-left: 3px solid var(--cw-accent)'))
  // Overlay tokens remain scoped to the plugin's own overlay host (no DSH global changes).
  assert.ok(styles.includes('.cw-overlay :where(button, a, input, select, textarea, [tabindex]):focus-visible'))
})

test('T-38/T-47 time / milestone view: milestone sections + status groups, filtered tasks, identity rows, real task status/deadline, click/keyboard opens task', () => {
  for (const marker of ['<TimeView project={project} tasks={visibleTasks} offPeakWindow={snap?.offPeakWindow} onOpen={openTask} pendingBySession={pendingBySession} deadlineFilter={filter.deadline} onDeadlineFilter={value => setFilter({ deadline: value })} onEditMilestone={editMilestone} onStopAutonomy={stopMilestoneAutonomy} onClearStart={clearMilestoneStart} onClearOffPeak={clearMilestoneOffPeak} density={density} />', 'TIME_STATUS_GROUPS', "'进行中'", "'待办'", "'需处理'", "'已完成'", "'已取消'", '未归属里程碑', '近期待截止', '全部展开', '全部折叠', 'cw-time-section', 'cw-time-toolbar', 'cw-time-group', 'cw-time-row', 'cw-time-title', 'data-group={group.key}', 'data-status={t.status}', '完成时间未知', '逾期 ', '临近 ', 'aria-expanded', 'onKeyDown={event => { if (event.key === \'Enter\' || event.key === \' \')', 'IdentityChip identity={identity} status={memberStatus} size={20} compact', 'onOpen(t.id)']) {
    assert.ok(main.includes(marker), `TimeView missing ${marker}`)
  }
  assert.ok(styles.includes('.cw-time-toolbar {'))
  assert.ok(styles.includes('.cw-time-section {'))
  assert.ok(styles.includes('.cw-time-group {'))
  assert.ok(styles.includes('.cw-time-row {'))
  assert.ok(styles.includes('.cw-time-title {'))
  assert.ok(styles.includes('.cw-time-due.danger'))
  assert.ok(styles.includes('.cw-time-done {'))
  assert.ok(!main.includes('noDeadline'), 'old four-group noDeadline grouping removed')
})

test('T-38 responsive / dock: wide dock 420, 920-1279 dock 376, narrow rules; no new glass; tokenized CSS', () => {
  assert.ok(styles.includes('@media (min-width: 1280px)'))
  assert.ok(styles.includes('.cw-dialog { flex: 0 0 var(--cw-dock-w); width: var(--cw-dock-w); max-width: 44%; }'))
  assert.ok(styles.includes('--cw-dock-min'))
  assert.ok(styles.includes('@media (max-width: 920px)'))
  assert.ok(styles.includes('@media (max-width: 600px)'))
  assert.ok(styles.includes('.cw-team-strip {'))
  assert.ok(styles.includes('.cw-search-wrap {'))
  assert.ok(styles.includes('.cw-more-menu {'))
  assert.ok(styles.includes('.cw-plan-mini {'))
  // T-36's glass budget remains 3 (topbar / modal / global overlay card).
  assert.equal((styles.match(/^\s*backdrop-filter:/gm) || []).length, 3)
  // All font sizes remain tokenized; no raw colors in styles.js (T-36 invariant).
  const fontSizes = [...styles.matchAll(/font-size:\s*([^;]+);/g)].map(m => m[1].trim())
  assert.ok(fontSizes.length > 50 && fontSizes.every(v => v.startsWith('var(--cw-fs-')))
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(styles))
  assert.ok(!/rgba?\(/.test(styles))
})

test('T-38 behavior preservation: existing handlers / entries remain in main.jsx', () => {
  for (const marker of [
    'pendingItems.length ? <PendingPromptBanner', 'openTask', 'openPlanEditor', 'doConfirmGate2', 'run(\'ackAlert\'',
    'updateBox', 'setBoxExpert', 'toggleMcp', 'unbindBox', 'openSession?.(project.stewardSessionId)',
    'acceptTask', 'rejectTask', 'cancelTask', 'confirmGate2', 'askConfirm', 'StewardComposer', 'PlanEditor', 'SettingsView', 'BoxesView',
    'attach', 'renderSlot', 'CwErrorBoundary',
  ]) {
    // Some markers are tested via the literal code shape that survives in main.jsx.
    if (marker === 'attach') { assert.ok(main.includes('attachment') || main.includes('attach'), 'attachment flow should remain'); continue }
    assert.ok(main.includes(marker), `existing behavior marker missing: ${marker}`)
  }
})
