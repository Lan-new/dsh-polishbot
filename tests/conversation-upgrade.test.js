import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')
const tokens = fs.readFileSync(new URL('../client/tokens.js', import.meta.url), 'utf8')

test('T-13/R-16 chat scroll manager: count-driven force-scroll is replaced by a state/anchor manager that survives unmount', () => {
  assert.ok(!main.includes('chatEndRef.current.scrollTop = chatEndRef.current.scrollHeight'), 'old force-scroll effect must be gone')
  for (const marker of [
    "const LS_DIALOG_PREF = 'collab-workbench:dialog-pref-v1'",
    'const CHAT_BOTTOM_EPS = 48',
    'const chatContentRef = useRef(null)',
    'const chatScrollStateRef = useRef({ active: false, visited: false',
    'const chatAnchorRafRef = useRef(0)',
    'const chatCountsRef = useRef({ chat: 0, plans: 0, questions: 0 })',
    'const [chatAtBottom, setChatAtBottom] = useState(true)',
    'const [chatHasNew, setChatHasNew] = useState(false)',
    'const chatAnchorNodes = el =>',
    "const findChatAnchor = (el, key) =>",
    'const captureChatAnchor = (el, st) => {',
    'const chatScrollToBottom = (st = chatScrollStateRef.current) => {',
    'const restoreChatScroll = (st = chatScrollStateRef.current) => {',
    'const reanchorChatScroll = st => {',
    'const rememberChatScroll = () => {',
    'const keepChatPosition = () => {',
    'const onChatScroll = () => {',
    'st.anchorKey = chosen ? (chosen.getAttribute(\'data-chat-anchor\') || \'\') : \'\'',
    'st.anchorOffset = chosen ? (chosen.getBoundingClientRect().top - top) : 0',
    'next = nodeTopContent - st.anchorOffset',
    "const active = Boolean(project) && dialogOpen && tab === 'board'",
    'const sameProject = st.visited && st.projectId === projectKey',
    'const hasNew = sameProject && (counts.chat > st.seenChat || counts.plans > st.seenPlans || counts.questions > st.seenQuestions)',
    '} else if (hasNew || st.atBottom) {',
    'restoreChatScroll(st)',
    'if (grew) setChatHasNew(true)',
    "}, [dialogOpen, tab, project?.id, chatLength, pendingPlanCount, openQuestionCount])",
    'new ResizeObserver(schedule)',
    'new MutationObserver(schedule)',
    "el.addEventListener('load', onResize, true)",
    "window.addEventListener('resize', onResize)",
    'useEffect(() => { keepChatPosition() }, [dialogPref.wide, dialogPref.fullscreen, dialogPref.width])',
    'const pendingPlanCount = project ? (project.plans || []).filter(p => p.status === \'pending\').length : 0',
    'const openQuestionCount = project ? (project.questions || []).filter(q => q.status === \'open\').length : 0',
  ]) assert.ok(main.includes(marker), `T-13 scroll marker missing: ${marker}`)

  // Position must be remembered before the dock/scroll container is unmounted, and restored on return.
  assert.ok(main.includes('const closeDialog = () => { rememberChatScroll(); setDialogOpen(false) }'))
  assert.ok(main.includes("const toggleDialog = () => { if (dialogOpen) closeDialog(); else setDialogOpen(v => !v) }"))
  assert.ok(main.includes("const switchTab = next => { if (tab === 'board' && next !== 'board') rememberChatScroll(); setTab(next) }"))
  assert.ok(!main.includes('onClick={() => setTab('), 'board tab switches must go through switchTab (remember chat scroll)')
  // Every scrollable chat item exposes a stable anchor key (messages, alerts, plans, questions, empty/box-question hints).
  for (const marker of [
    "data-chat-anchor={'alert:' + alert.id}",
    'data-chat-anchor="empty"',
    "data-chat-anchor={'msg:' + msg.id}",
    "data-chat-anchor={'plan:' + plan.id}",
    "data-chat-anchor={'question:' + question.id}",
    'data-chat-anchor="box-questions"',
    'className="cw-dialog-content" ref={chatContentRef}',
    'className="cw-dialog-scroll" ref={chatEndRef} onScroll={onChatScroll}',
    'data-chat-jump',
    "className={'cw-chat-jump' + (chatHasNew ? ' has-new' : '')}",
    'aria-label={chatHasNew ? \'有新消息，回到底部\' : \'回到底部\'}',
    'onClick={() => chatScrollToBottom()}',
    "<Icon name=\"chevronDown\" /><span>{chatHasNew ? '有新消息' : '回到底部'}</span>",
  ]) assert.ok(main.includes(marker), `T-13 chat anchor/jump marker missing: ${marker}`)
})

test('T-13/R-16 dialog enlargement: default breakpoints, wide/restore, fullscreen, drag + keyboard width and remembered preference', () => {
  for (const marker of [
    'const [dialogPref, setDialogPref] = useState(() => {',
    'width: Number.isFinite(pref?.width) ? Math.max(0, Math.min(1400, Math.round(pref.width))) : 0,',
    'wide: pref?.wide === true,',
    'fullscreen: pref?.fullscreen === true,',
    'localStorage.setItem(LS_DIALOG_PREF, JSON.stringify(dialogPref))',
    "localStorage.getItem(LS_DIALOG_PREF)",
    "const maxDialogWidth = () => Math.max(420, Math.min(1000, (typeof window !== 'undefined' ? window.innerWidth : 1440) - 320))",
    'const beginDialogResize = event => {',
    'const startWidth = dialogRef.current ? dialogRef.current.getBoundingClientRect().width : 560',
    'const next = Math.max(380, Math.min(maxDialogWidth(), startWidth + (startX - ev.clientX)))',
    "window.addEventListener('pointermove', onMove)",
    "window.addEventListener('pointerup', onUp)",
    'const onDialogGripKey = event => {',
    "if (event.key === 'Home') { setDialogPref(prev => ({ ...prev, width: 0, wide: false })); return }",
    "(event.key === 'ArrowLeft' ? 32 : -32)",
  ]) assert.ok(main.includes(marker), `T-13 dialog-size marker missing: ${marker}`)

  for (const marker of [
    'data-dialog-size={dialogPref.fullscreen ? \'fullscreen\' : dialogPref.wide ? \'wide\' : \'normal\'}',
    "{ '--cw-dialog-w': dialogPref.width + 'px' }",
    'className="cw-dialog-grip" role="separator" aria-orientation="vertical" aria-label="拖拽或方向键调整管家对话框宽度"',
    'tabIndex={0} onPointerDown={beginDialogResize} onKeyDown={onDialogGripKey} onDoubleClick={() => setDialogPref(prev => ({ ...prev, width: 0, wide: false }))}',
    'className="cw-btn cw-btn-ghost cw-btn-sm cw-dialog-wide-toggle" aria-pressed={dialogPref.wide}',
    "{dialogPref.wide ? '还原' : '放大'}",
    'className="cw-btn cw-btn-ghost cw-btn-sm cw-dialog-full-toggle" aria-pressed={dialogPref.fullscreen}',
    "{dialogPref.fullscreen ? '退出全屏' : '全屏'}",
    'onClick={() => setDialogPref(prev => ({ ...prev, wide: !prev.wide }))}',
    'onClick={() => setDialogPref(prev => ({ ...prev, fullscreen: !prev.fullscreen }))}',
  ]) assert.ok(main.includes(marker), `T-13 dialog-size JSX marker missing: ${marker}`)

  for (const marker of [
    '@media (min-width: 921px) and (max-width: 1279px)',
    '.cw-dialog { flex: 0 0 480px; width: 480px; max-width: 48%; }',
    '.cw-dialog { flex: 0 0 560px; width: 560px; max-width: 46%; }',
    '.cw-dialog { flex: 0 0 600px; width: 600px; max-width: 46%; }',
    '.cw-dialog.has-width:not(.is-wide):not(.is-fullscreen) { flex: 0 0 var(--cw-dialog-w); width: var(--cw-dialog-w); max-width: 62%; }',
    '.cw-dialog.is-wide { flex: 0 0 min(820px, 60vw); width: min(820px, 60vw); max-width: 60%; }',
    '.cw-dialog.is-fullscreen {',
    'position: fixed; inset: 0; z-index: 900;',
    '.cw-dialog.is-fullscreen .cw-dialog-grip { display: none; }',
    '.cw-dialog-grip {',
    '.cw-dialog-grip:focus-visible',
    '.cw-chat-jump {',
    '.cw-chat-jump:focus-visible',
    '.cw-chat-jump.has-new',
    '.cw-chat-jump-wrap { position: relative; height: 0;',
    '.cw-dialog-content { display: flex; flex-direction: column; gap: 14px; min-width: 0; }',
  ]) assert.ok(styles.includes(marker), `T-13 dialog CSS marker missing: ${marker}`)

  // The old default widths (420 / 376) must be overridden by the new T-13 rules at wide breakpoints.
  const t13 = styles.slice(styles.indexOf('T-13/R-16 steward chat + plan confirmation upgrade'))
  assert.ok(t13.indexOf('.cw-dialog { flex: 0 0 600px; width: 600px; max-width: 46%; }') > 0)
})

test('T-13/R-16 overlap column: independent aside, per-item checkboxes, select-all with indeterminate, collapse summary, gate derived from the checked map', () => {
  for (const marker of [
    'function planOverlapItemsOf(check) {',
    "items.push({ id: 'internal:' + index, kind: 'internal', index, message, raw: group })",
    "items.push({ id: 'external:' + index, kind: 'external', index, message, raw: entry })",
    'function PlanOverlapColumn({ planId, items, checked, collapsed, onToggleCollapsed, onToggleItem, onToggleAll, allChecked, someChecked, checkedCount, total, alert }) {',
    'className="cw-plan-overlap-col" id={\'cw-overlap-col-\' + planId} aria-label="重叠校验（独立列）"',
    'aria-expanded={!collapsed} aria-controls={bodyId}',
    'className="cw-overlap-body" id={bodyId} hidden={collapsed}',
    'if (el) el.indeterminate = someChecked && !allChecked',
    "aria-checked={someChecked && !allChecked ? 'mixed' : (allChecked ? 'true' : 'false')}",
    "className={'cw-overlap-item ' + item.kind}",
    "data-overlap-item={item.id} data-overlap-kind={item.kind} data-overlap-checked={checked[item.id] === true ? 'true' : 'false'}",
    'className="cw-check cw-overlap-check"',
    "{item.kind === 'internal' ? '允许重叠（我已确认本项影响范围重叠）' : '已核实非重复，继续确认'}",
    'data-overlap-kind="internal"',
    'data-overlap-kind="external"',
    '影响范围重叠（{internalItems.length} 项）',
    '可能重复，先看账本（{externalItems.length} 项）',
    "allChecked ? '全部已确认' : '待确认 ' + (total - checkedCount) + ' 项'",
    '已选 {checkedCount}/{total}',
    "allChecked ? '取消全选' : '一键全选'",
    '逐项核对并勾选后才允许确认；取消任意一项都会重新阻止。一键全选只勾选复选框，不会自动确认方案，也不会改变重叠检测结果。',
    'const [overlapChecked, setOverlapChecked] = useState({})',
    'const [overlapCollapsed, setOverlapCollapsed] = useState(false)',
    "const [overlapAlert, setOverlapAlert] = useState('')",
    'const overlapCheckedCount = overlapItems.filter(item => overlapChecked[item.id] === true).length',
    'const overlapAllChecked = overlapItems.length > 0 && overlapCheckedCount === overlapItems.length',
    'const overlapBlocked = overlapItems.length > 0 && !overlapAllChecked',
    'const overlapAckFor = (bag, items) => ({',
    "allowOverlap: items.some(item => item.kind === 'internal') && items.filter(item => item.kind === 'internal').every(item => bag[item.id] === true),",
    "allowDuplicate: items.some(item => item.kind === 'external') && items.filter(item => item.kind === 'external').every(item => bag[item.id] === true),",
    'const setOverlapAck = (id, next) => {',
    'const toggleOverlapAll = () => {',
    'const locateOverlap = itemId => {',
    "root.querySelector('[data-overlap-item=\"' + id + '\"] input[type=\"checkbox\"]')",
    "data-overlap-gate={overlapBlocked ? 'blocked' : 'ready'}",
    '已选 ${overlapCheckedCount}/${overlapItems.length} · 尚有 ${overlapItems.length - overlapCheckedCount} 项重叠提示未勾选，请先核对「重叠校验」列。',
    '定位重叠校验',
    "await run('confirmPlan', { planId: plan.id, tasks: serialized, allowOverlap, allowDuplicate }, { label: '确认并开始' })",
    'const sameSet = freshSignature === overlapSignature',
    'const remaining = fresh.items.filter(item => !isAcked(item))',
    'setErr(`重叠校验：尚有 ${remaining.length} 项重叠提示未勾选',
    'useEffect(() => { setOverlapChecked({}); setOverlapAlert(\'\') }, [plan.id, plan.updatedAt, overlapSignature])',
    "setOverlapChecked({}); setOverlapCollapsed(false); setOverlapAlert(''); setViewMode('overview')",
    "{overlapItems.length ? (",
    '<PlanOverlapColumn planId={plan.id} items={overlapItems} checked={overlapChecked} collapsed={overlapCollapsed}',
  ]) assert.ok(main.includes(marker), `T-13 overlap-column marker missing: ${marker}`)

  // Acknowledgment handlers only flip checkbox state: they must never call run()/confirmPlan/checkPlanOverlap or mutate overlap results.
  const ackStart = main.indexOf('const setOverlapAck = (id, next) => {')
  const ackEnd = main.indexOf('const confirm = async () => {', ackStart)
  assert.ok(ackStart > 0 && ackEnd > ackStart)
  const gateBlock = main.slice(ackStart, ackEnd)
  assert.ok(gateBlock.includes('const toggleOverlapAll = () => {'))
  assert.ok(!gateBlock.includes("run('confirmPlan'"), 'acknowledgment/select-all must never confirm the plan')
  assert.ok(!gateBlock.includes("run('checkPlanOverlap'"), 'acknowledgment/select-all must never re-check or alter overlap results')
  assert.ok(!gateBlock.includes('setOverlapCheck('), 'acknowledgment UI must not mutate overlap detection results')
  assert.ok(!gateBlock.includes('setAllowOverlap(') && !gateBlock.includes('setAllowDuplicate('), 'no auto-allow path')
  // confirm must re-check and refuse when any item is still unchecked
  const confirmBlock = main.slice(ackEnd, main.indexOf('const discard = async () => {', ackEnd))
  assert.ok(confirmBlock.includes("const checked = await run('checkPlanOverlap'"))
  assert.ok(confirmBlock.includes('if (fresh.items.length && remaining.length) {'))
  assert.ok(confirmBlock.indexOf("if (fresh.items.length && remaining.length) {") < confirmBlock.indexOf("await run('confirmPlan'"), 'unacknowledged items must return before confirmPlan')
  assert.ok(confirmBlock.indexOf('return', confirmBlock.indexOf("if (fresh.items.length && remaining.length) {")) < confirmBlock.indexOf("await run('confirmPlan'"), 'the gate branch must return before confirmPlan')
  assert.ok(confirmBlock.indexOf("await run('confirmPlan'") > confirmBlock.indexOf('const remaining = fresh.items.filter'))
  // The pending-plan editor must no longer render the old aggregate overlap box mixed into the main body.
  const editor = main.slice(main.indexOf('function PlanEditor('), main.indexOf('function planOverlapItemsOf('))
  assert.ok(!editor.includes('<OverlapNotice check={effectiveOverlap}'), 'PlanEditor must use the standalone column, not the old inline aggregate box')
  assert.ok(!editor.includes('setAllowOverlap') && !editor.includes('setAllowDuplicate'), 'PlanEditor ack state is the per-item checked map, not aggregate booleans')
  // Task-level gate (OverlapNotice) stays intact for TaskCard/TaskDetail.
  assert.ok(main.includes('function OverlapNotice({ check, allowOverlap = false, setAllowOverlap, allowDuplicate = false, setAllowDuplicate, compact = false }) {'))
  assert.ok(main.includes('允许重叠（我已确认这些任务/协作框影响同一文件/模块）'))
})

test('T-13/R-16 planOverlapItemsOf: stable ids, engine messages preserved, fallbacks derived, internal/external separated, input untouched', () => {
  const start = main.indexOf('function planOverlapItemsOf(check) {')
  const end = main.indexOf('/** T-13/R-16 — standalone', start)
  assert.ok(start > 0 && end > start, 'planOverlapItemsOf must stay a pure top-level helper')
  const planOverlapItemsOf = new Function(`${main.slice(start, end)}; return planOverlapItemsOf`)()
  const check = {
    internal: [
      { touch: 'a.js', message: 'internal msg' },
      { touch: 'b.js', tasks: [{ label: '#pt-1', title: 'A' }, { label: '#pt-2' }] },
    ],
    external: [
      { touch: 'c.js', kind: 'history', reference: { taskId: 'T-8' } },
      { touch: 'd.js', kind: 'ledger', reference: { boxId: 'BX-1', boxName: 'ui' }, message: 'ext msg' },
    ],
  }
  const out = planOverlapItemsOf(check)
  assert.equal(out.internal.length, 2)
  assert.equal(out.external.length, 2)
  assert.deepEqual(out.items.map(item => item.id), ['internal:0', 'internal:1', 'external:0', 'external:1'])
  assert.deepEqual(out.items.map(item => item.kind), ['internal', 'internal', 'external', 'external'])
  assert.equal(out.items[0].message, 'internal msg')
  assert.equal(out.items[1].message, '#pt-1「A」、#pt-2「未命名任务」 均影响 b.js')
  assert.ok(out.items[2].message.includes('历史任务 T-8'))
  assert.ok(out.items[2].message.includes('c.js'))
  assert.equal(out.items[3].message, 'ext msg')
  assert.deepEqual(planOverlapItemsOf(null).items, [])
  assert.deepEqual(planOverlapItemsOf({}).items, [])
  assert.deepEqual(planOverlapItemsOf({ internal: 'x', external: 3 }).items, [])
  assert.equal(check.internal.length, 2, 'normalization must not mutate the engine overlap check')
  assert.equal(check.external.length, 2)
})

test('T-13/R-16 color blocks & contrast: distinct section tints + 3px/2px left bands, visible kicker/group labels (not color-only), tokenized CSS only', () => {
  for (const marker of [
    'className="cw-plan-shell"',
    'className="cw-plan-main"',
    'className="cw-plan-section-kicker"><Icon name="grid" /><span>方案概览 · 来源</span>',
    'className="cw-plan-section-kicker"><Icon name="branch" /><span>工作包分工</span>',
    'className="cw-plan-tasks" aria-label="工作包分工列表"',
    'className="cw-plan-group cw-plan-group-l2"',
    'className="cw-plan-group cw-plan-group-l3"',
    'className="cw-plan-group cw-plan-group-l4"',
    'className="cw-plan-group cw-plan-group-touches"',
    'className="cw-plan-group-label">分工与依赖</div>',
    'className="cw-plan-group-label">目标与范围</div>',
    'className="cw-plan-group-label">验收标准</div>',
    'className="cw-plan-group-label">影响范围 touches</div>',
    'className="cw-plan-group cw-plan-group-deps"',
    'className="cw-plan-group cw-plan-group-tags"',
    'className="cw-plan-group cw-plan-group-l1"',
    'className="cw-plan-actions-label"><Icon name="flag" /><span>方案操作',
    'role="status" aria-live="polite" data-overlap-gate',
  ]) assert.ok(main.includes(marker), `T-13 color-block marker missing: ${marker}`)

  for (const marker of [
    '.cw-plan { container-type: inline-size; }',
    '.cw-plan-shell { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 214px);',
    '@container (max-width: 430px) {',
    '.cw-plan-overlap-col { position: static; }',
    '.cw-plan-section-kicker {',
    '.cw-plan-header {\n  padding: 9px 10px 10px;',
    'border-left: 3px solid color-mix(in srgb, var(--cw-text-2) 62%, transparent);',
    '.cw-plan-tasks {\n  display: flex; flex-direction: column; gap: 6px; min-width: 0;',
    '.cw-plan-group {',
    'border-left-width: 2px;',
    '.cw-plan-group-label {',
    '.cw-plan-group-l2 {',
    '.cw-plan-group-l3 {',
    '.cw-plan-group-l4 {',
    '.cw-plan-group-touches {',
    '.cw-plan-overlap-col {',
    'border-left: 3px solid var(--cw-warn);',
    'position: sticky; top: 0; align-self: start;',
    '.cw-overlap-body[hidden] { display: none; }',
    '.cw-overlap-item[data-overlap-checked="true"] {',
    '.cw-overlap-all {',
    '.cw-overlap-alert {',
    '.cw-overlap-foot {',
    '.cw-plan-actions {\n  padding: 9px 10px 10px;',
    'background: color-mix(in srgb, var(--cw-accent) 7%, var(--cw-surface-1));',
    'border-left: 3px solid var(--cw-accent);',
    '.cw-plan-actions-label { display: inline-flex; align-items: center; gap: 5px; color: var(--cw-text-1); font-weight: 700;',
    '.cw-plan-gate {',
    '.cw-plan-gate.ok {',
    '.cw-plan-gate-locate {',
  ]) assert.ok(styles.includes(marker), `T-13 color-block CSS marker missing: ${marker}`)

  // T-13 block must stay token-based: no raw hex/rgba, no new glass, no long motion, no low-contrast label color.
  const t13 = styles.slice(styles.indexOf('T-13/R-16 steward chat + plan confirmation upgrade'))
  assert.ok(t13.length > 3000, 'T-13 CSS block must exist')
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(t13), 'T-13 CSS must not contain raw hex colors')
  assert.ok(!/rgba?\(/.test(t13), 'T-13 CSS must not contain raw rgb()/rgba() colors')
  assert.ok(!t13.includes('backdrop-filter'), 'T-13 must not add glass surfaces (budget stays 3)')
  assert.equal(styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:')).length, 3, 'glass budget must stay 3')
  assert.ok(!t13.includes('color: var(--cw-text-3)'), 'T-13 readable labels must not use low-contrast text-3')
  assert.ok(!/transition:[^;]*\b[3-9]\d\dms/.test(t13), 'T-13 transitions must stay short (≤200ms)')
  // Design tokens used for the blocks: surfaces, warn/success/accent, identity teal, line/line-strong.
  for (const token of ['--cw-surface-1', '--cw-surface-2', '--cw-surface-3', '--cw-warn', '--cw-success', '--cw-accent', '--cw-id-bx1', '--cw-line-strong', '--cw-text-1', '--cw-text-2']) {
    assert.ok(tokens.includes(token), `token ${token} must be defined in tokens.js`)
    assert.ok(styles.includes(token), `T-13 should rely on ${token}`)
  }
  // Contrast rationale (computed against the real warm-graphite tokens, WCAG 2.1 relative luminance).
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  const lum = rgb => {
    const f = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
  }
  const ratio = (a, b) => { const l1 = lum(hex(a)), l2 = lum(hex(b)); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) }
  // Worst case among the T-13 text/background pairs: text-2 on the teal/success/warn-tinted surface-2 blocks (5% tint) and text-2 on surface-3.
  assert.ok(ratio('#B7B3A9', '#181B22') >= 4.5, 'text-2 on surface-2 must pass AA')
  assert.ok(ratio('#F4F1EB', '#181B22') >= 4.5, 'text-1 on surface-2 must pass AA')
  assert.ok(ratio('#B7B3A9', '#20242D') >= 4.5, 'text-2 on surface-3 must pass AA')
  assert.ok(ratio('#FF6B3D', '#20242D') >= 4.5, 'accent text/icon on surface-3 must pass AA')
  assert.ok(ratio('#E5B45B', '#242425') >= 4.5, 'warn status on warn-tinted surface must pass AA')
})
