import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')

function compactHelpers() {
  const start = main.indexOf('function offPeakModeHint')
  const end = main.indexOf('/** Host-local wall-clock')
  assert.ok(start > 0 && end > start, 'compact helpers must exist between autonomyStartLabel and fmtStartAt')
  const fmt = value => (value ? String(value).replace('T', ' ') : '')
  return new Function('fmtStartAt', `${main.slice(start, end)}; return { offPeakModeHint, compactAutonomyLabel }`)(fmt)
}

test('T-10/R-15 compact panel: default state keeps only title/counts/phase/next/key row text; long rules & hints live in on-demand 规则与详情', () => {
  for (const marker of [
    'function offPeakModeHint(win)',
    'function compactAutonomyLabel(info, offPeakWindow)',
    'const [detailsOpen, setDetailsOpen] = useState(false)',
    "const detailsId = 'cw-autonomy-details-' + String((project && project.id) || 'project').replace(/[^a-zA-Z0-9_-]/g, '-')",
    'className="cw-autonomy-head-actions"',
    'className="cw-btn cw-btn-ghost cw-btn-sm cw-autonomy-details-toggle" aria-expanded={detailsOpen} aria-controls={detailsId}',
    'title="查看完整峰谷规则、口径说明与每个里程碑的自动推进/恢复详情"',
    '规则与详情 {detailsOpen ? \'收起\' : \'展开\'}',
    'className="cw-hint cw-offpeak-next">{win.nextLabel}</span>',
    'className="cw-note cw-offpeak-mode" title={win.windowText}>{offPeakModeHint(win)}</span>',
    'compactAutonomyLabel(info, offPeakWindow)',
    'title={info.hint}',
    'data-milestone={m.id}',
    'className="cw-autonomy-details" id={detailsId} role="region" aria-label="规则与详情"',
    'aria-label="收起规则与详情"',
    '<span className="cw-mono cw-offpeak-window">{win.windowText}</span>',
    '{win.note}',
    '（闲时时段可在工程设置 → 运行规则 → 闲时时段自定义；留空按 DeepSeek 官方口径）',
    '到点且未停止（或闲时窗口内）时，系统自动确认分工/开工/验收、自动回答并放行审批与重叠提示。',
    'className="cw-autonomy-detail-block"',
    'data-detail-milestone={m.id}',
    'className="cw-mono cw-autonomy-detail-start">{autonomyStartLabel(info, offPeakWindow)}</span>',
  ]) assert.ok(main.includes(marker), `compact panel marker missing: ${marker}`)
  const panel = main.slice(main.indexOf('function AutonomyPanel('), main.indexOf('function splitLines('))
  // Default row: no long hint element, compact label in visible span, full label only in title.
  assert.ok(!panel.includes('cw-autonomy-ms-hint'), 'default row long hint element must be removed from the panel')
  const rowStart = panel.indexOf('{infos.map(({ m, info }) => (')
  const rowEnd = panel.indexOf(') : <div className="cw-hint cw-autonomy-empty">')
  const rowBlock = panel.slice(rowStart, rowEnd)
  assert.ok(!rowBlock.includes('>{info.hint}<'), 'per-row long hint must not render in the default row')
  assert.ok(rowBlock.includes('title={autonomyStartLabel(info, offPeakWindow)}>{compactAutonomyLabel(info, offPeakWindow)}</span>'), 'row shows compact label with full text in title')
  // Header: general auto-run hint moved to details; global default line: no full window text / custom hint.
  const head = panel.slice(0, panel.indexOf('{hasOffPeak ?'))
  assert.ok(!head.includes('到点且未停止'), 'general auto-run hint must live in details, not the header')
  const defaultLine = panel.slice(panel.indexOf('className="cw-offpeak-panel-line"'), panel.indexOf('{tracked.length ?'))
  assert.ok(!defaultLine.includes('cw-offpeak-window') && !defaultLine.includes('>{win.windowText}<'), 'full window rule must not render visibly in the default global line (title tooltip is allowed)')
  assert.ok(!defaultLine.includes('闲时时段可在工程设置'), 'R-13 custom hint must live in details, not the default line')
  assert.ok(defaultLine.includes('offPeakModeHint(win)'), 'default global line shows only the short mode hint')
  // Original actions/toggles/empty state/audit text remain.
  for (const marker of ['编辑闲时', '编辑开始', '停止自主', '关闭闲时', '清除开始', '自动操作记录 {audits.length} {open ? \'收起\' : \'展开\'}', 'aria-expanded={open}', '当前工程没有启用中的自主里程碑；可在「工程设置 → 里程碑」或「里程碑 / 截止视图」设置开始时间或勾选闲时。', 'aria-label="当前自主里程碑与自动操作"', '当前未启用自主', '停止自主、关闭闲时或清除开始时间不会撤销已发生的操作与记录']) assert.ok(panel.includes(marker) || main.includes(marker), `preserved marker missing: ${marker}`)
})

test('T-10/R-15 compact labels derive from existing status info only (pure helpers; no semantic change)', () => {
  const { compactAutonomyLabel, offPeakModeHint } = compactHelpers()
  assert.equal(offPeakModeHint({ mode: 'deepseek', custom: '' }), '默认口径')
  assert.equal(offPeakModeHint({ mode: 'custom', custom: '22:00-08:00' }), '自定义 22:00-08:00')
  assert.equal(offPeakModeHint({ mode: 'custom', custom: '' }), '自定义 每日时段')
  assert.equal(offPeakModeHint(null), '')
  const base = { offPeak: false, startAt: '2026-12-28T09:00', status: 'active', nextLabel: '', pausedCount: 0 }
  assert.equal(compactAutonomyLabel(base), '开始 2026-12-28 09:00')
  assert.equal(compactAutonomyLabel({ ...base, startAt: '2027-01-01T10:30', status: 'scheduled' }), '开始 2027-01-01 10:30')
  assert.equal(compactAutonomyLabel({ ...base, status: 'disabled' }), '')
  assert.equal(compactAutonomyLabel({ ...base, status: 'invalid' }), '')
  const offBase = { ...base, offPeak: true, startAt: '', status: 'scheduled', reason: 'outside_off_peak', nextLabel: '下一闲时 12-29 19:00', pausedCount: 2 }
  assert.equal(compactAutonomyLabel({ ...offBase, startAt: '2027-01-01T10:30', reason: 'not_reached' }), '开始 2027-01-01 10:30 · 下一闲时 12-29 19:00')
  assert.equal(compactAutonomyLabel(offBase), '等待闲时 · 下一闲时 12-29 19:00 · 暂停 2')
  assert.equal(compactAutonomyLabel({ ...offBase, pausedCount: 0 }), '等待闲时 · 下一闲时 12-29 19:00')
  assert.equal(compactAutonomyLabel({ ...offBase, status: 'active', nextLabel: '闲时结束 12-29 19:00', pausedCount: 0 }), '闲时结束 12-29 19:00')
  assert.equal(compactAutonomyLabel({ ...offBase, status: 'active', nextLabel: '', pausedCount: 0 }), '闲时窗口内')
  assert.equal(compactAutonomyLabel({ ...offBase, status: 'active', startAt: '2026-12-28T09:00', nextLabel: '闲时结束 12-29 19:00' }), '闲时结束 12-29 19:00 · 开始 2026-12-28 09:00')
  assert.equal(compactAutonomyLabel({ ...offBase, status: 'stopped', startAt: '2026-12-28T09:00' }), '开始 2026-12-28 09:00')
  assert.equal(compactAutonomyLabel({ ...offBase, status: 'stopped', startAt: '' }), '闲时设置保留')
  assert.equal(compactAutonomyLabel(null), '')
  // Existing semantic helpers stay intact for TimeView / settings / task detail.
  for (const marker of ['function autonomyStartLabel(', 'function milestoneAutonomyInfo(', 'function offPeakWindowDisplay(', 'function taskAutonomyInfo(', 'function planAutonomyScope(', 'function AutonomyChip(']) assert.ok(main.includes(marker), `existing helper missing: ${marker}`)
})

test('T-10/R-15 preserves R-13 rule/custom schedule UI and leaves no old rule text', () => {
  for (const marker of [
    "summary: '周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时'",
    "windowText: '北京时间（UTC+8）默认闲时（DeepSeek）：周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为高峰；其余时段（含周末及中国法定节假日全天）为闲时'",
    "note: '默认按 DeepSeek API 官方口径；可在「工程设置 → 运行规则 → 闲时时段」自定义（留空 = 默认）'",
    "const mode = base.mode === 'custom' || custom ? 'custom' : 'deepseek'",
    '闲时时段（DeepSeek 半价）', 'saveOffPeak', '自定义闲时时段（北京时间 UTC+8；留空 = DeepSeek 默认）', 'offPeakWin.windowText',
  ]) assert.ok(main.includes(marker), `R-13 rule/custom UI marker missing: ${marker}`)
  for (const oldText of ['以 DeepSeek 官方现行半价时段为准', '官方时段调整后随宿主配置更新', '闲时说明以 BX-1']) assert.ok(!main.includes(oldText), `old off-peak rule text must not remain: ${oldText}`)
  // The compact panel consumes the R-13 display model (win.windowText/note) instead of re-deriving old start/end text.
  const panel = main.slice(main.indexOf('function AutonomyPanel('), main.indexOf('function splitLines('))
  assert.ok(panel.includes('{win.note}') && panel.includes('{win.windowText}') && !panel.includes('00:30–08:30'))
})

test('T-10/R-15 CSS: compact block is tokenized, truncation/wrapping safe, no raw colors/new glass; no new RPC', () => {
  const start = styles.indexOf('/* T-10/R-15 compact "自主里程碑" overview')
  const end = styles.indexOf('@media (max-width: 920px) {', start)
  assert.ok(start > 0 && end > start, 'T-10 CSS block must exist before the 920px media query')
  const css = styles.slice(start, end)
  for (const marker of [
    '.cw-autonomy-panel { padding: 5px 10px; gap: 3px; margin-top: 6px; }',
    '.cw-autonomy-head { align-items: center; gap: 4px 8px; }',
    '.cw-autonomy-head-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-left: auto; }',
    '.cw-autonomy-panel .cw-offpeak-panel-line { padding: 2px 7px; gap: 6px; min-height: 24px; }',
    '.cw-offpeak-next { flex: none; white-space: nowrap; }',
    '.cw-offpeak-mode { flex: none; white-space: nowrap; padding-left: 6px; border-left: 1px solid var(--cw-line); color: var(--cw-text-3); }',
    '.cw-autonomy-ms-list { gap: 2px; }',
    '.cw-autonomy-ms { padding: 2px 6px; gap: 4px 6px; }',
    '.cw-autonomy-ms-name { flex: 0 1 auto; max-width: min(40ch, 100%); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal; }',
    '.cw-autonomy-panel .cw-autonomy-ms.is-offpeak .cw-autonomy-start { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; overflow-wrap: normal; }',
    '.cw-autonomy-ms-actions { flex: 0 0 auto; gap: 2px; flex-wrap: nowrap; margin-left: auto; }',
    '.cw-autonomy-ms-actions .cw-btn { min-height: 24px; padding: 2px 7px; }',
    '.cw-autonomy-details { border-top: 1px solid var(--cw-line);',
    '.cw-autonomy-details-head {', '.cw-autonomy-detail-block {', '.cw-autonomy-details-line {', '.cw-autonomy-detail-row {', '.cw-autonomy-detail-title {',
    'min-width: 0', 'overflow-wrap: anywhere',
  ]) assert.ok(css.includes(marker), `T-10 CSS marker missing: ${marker}`)
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsl\(/.test(css), 'T-10 CSS must not introduce raw colors')
  assert.ok(!css.includes('backdrop-filter'), 'no new glass layer')
  const glass = styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:'))
  assert.equal(glass.length, 3, 'glass budget stays at 3')
  // Existing responsive rules + T-4/T-6/T-7 CSS remain.
  for (const marker of ['.cw-autonomy-ms-hint { flex-basis: 100%; }', '.cw-autonomy-panel { margin-left: var(--cw-sp-3); margin-right: var(--cw-sp-3); }', '.cw-autonomy-chip.paused {', '.cw-plan-milestone-select {', '.cw-avatar-frame .cw-avatar-anime-img {']) assert.ok(styles.includes(marker), `existing CSS marker missing: ${marker}`)
  const rpcActions = [...new Set([...main.matchAll(/rpc\('([^']+)'/g)].map(m => m[1]))].sort()
assert.deepEqual(rpcActions, ['ackAlert', 'addManualTask', 'bindBox', 'cleanupWorktree', 'createProject', 'editTask', 'exportProject', 'githubConnection', 'githubCreateSubmission', 'githubPreview', 'githubSubmissions', 'pendingAlerts', 'readArtifact', 'saveMilestone', 'state', 'stopMilestoneAutonomy', 'submitRequirement', 'taskDetail', 'updateBox'])
  assert.ok(!main.includes("rpc('compactAutonomy'"), 'no new compact-panel RPC')
})
