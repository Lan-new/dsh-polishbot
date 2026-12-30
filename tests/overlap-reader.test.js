import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { overlapItemDetail, overlapItemKindLabel, overlapItemOrdinal, overlapReaderSummary, overlapSelectAllState } from '../client/overlap-view.js'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')
const tokens = fs.readFileSync(new URL('../client/tokens.js', import.meta.url), 'utf8')
const buildScript = fs.readFileSync(new URL('../scripts/build-client.mjs', import.meta.url), 'utf8')

const T24_START = 'T-24/R-22 overlap fullscreen reader + bottom select-all'
const t24Css = styles.slice(styles.indexOf(T24_START))
const colStart = main.indexOf('function PlanOverlapColumn({')
const readerStart = main.indexOf('function PlanOverlapReader({', colStart)
const t23Start = main.indexOf('// ------------------------------------------------------------------ T-23/R-22 chat readability', colStart)
const columnBlock = main.slice(colStart, readerStart)
const readerBlock = main.slice(readerStart, t23Start)
const overlapBlock = main.slice(colStart, t23Start)
const LONG_TAIL = 'END_OF_LONG_OVERLAP_DESCRIPTION_' + 'a'.repeat(260) + '_' + '中文长说明'.repeat(40)

test('T-24/R-22 overlapItemDetail: internal impact-overlap keeps full titles, source tasks/boxes, touch and long message (no truncation)', () => {
  const message = '#pt-1「修复长标题一」与 #pt-2「重做长标题二（含全屏阅读与底部全选）」均影响 client/styles.js，存在任务影响范围重叠；' + LONG_TAIL
  const item = {
    id: 'internal:0', kind: 'internal', index: 0, message,
    raw: {
      touch: 'client/styles.js',
      tasks: [
        { label: '#pt-1', title: '修复长标题一', boxId: 'BX-4', boxName: 'DSH多工程AI协作工作台-UI设计' },
        { label: '#pt-2', title: '重做长标题二（含全屏阅读与底部全选）', boxId: 'BX-2', boxName: '提示词优化' },
      ],
    },
  }
  const detail = overlapItemDetail(item)
  assert.equal(detail.ordinal, 1)
  assert.equal(detail.kind, 'internal')
  assert.equal(detail.kindLabel, '影响范围重叠')
  assert.equal(detail.touch, 'client/styles.js')
  assert.ok(detail.headline.includes('#pt-1「修复长标题一」'))
  assert.ok(detail.headline.includes('#pt-2「重做长标题二（含全屏阅读与底部全选）」'))
  assert.ok(detail.origin.includes('client/styles.js'))
  assert.equal(detail.sources.length, 2)
  assert.ok(detail.sources[0].includes('#pt-1「修复长标题一」'))
  assert.ok(detail.sources[0].includes('BX-4「DSH多工程AI协作工作台-UI设计」'))
  assert.equal(detail.message, message, 'message must not be truncated')
  assert.ok(detail.message.endsWith(LONG_TAIL))
  assert.equal(detail.checkLabel, '允许重叠（我已确认本项影响范围重叠）')
  assert.equal(detail.hasLongText, true)
})

test('T-24/R-22 overlapItemDetail: external history / ledger duplicates expose source task, counterpart task/box/ledger/file/note and keep long message', () => {
  const historyMessage = '可能重复，先看账本：#pt-1「长工作包」影响 client/main.jsx，与历史已合入任务 T-8「历史任务标题」的改动文件 client/main.jsx 重叠；' + LONG_TAIL
  const history = overlapItemDetail({
    id: 'external:0', kind: 'external', index: 0, message: historyMessage,
    raw: {
      touch: 'client/main.jsx', kind: 'history',
      task: { label: '#pt-1', title: '长工作包', boxId: 'BX-4', boxName: 'UI设计' },
      reference: { taskId: 'T-8', title: '历史任务标题', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', file: 'client/main.jsx' },
    },
  })
  assert.equal(history.ordinal, 1, 'external ordinal is derived from its own index group')
  assert.equal(history.kindLabel, '可能重复，先看账本')
  assert.ok(history.headline.includes('#pt-1'))
  assert.ok(history.headline.includes('长工作包'))
  assert.equal(history.sources.length, 1)
  assert.ok(history.sources[0].includes('历史已合入任务 T-8「历史任务标题」'))
  assert.ok(history.sources[0].includes('BX-1「DSH多工程AI协作工作台」'))
  assert.ok(history.sources[0].includes('改动文件 client/main.jsx'))
  assert.equal(history.message, historyMessage)
  assert.ok(history.message.endsWith(LONG_TAIL))

  const ledger = overlapItemDetail({
    id: 'external:1', kind: 'external', index: 1, message: '可能重复，先看账本：…',
    raw: {
      touch: 'host/engine.js', kind: 'ledger',
      task: { label: '#pt-3', title: '引擎改造', boxId: 'BX-4', boxName: 'UI设计' },
      reference: { refType: 'fileOwnership', boxId: 'BX-1', boxName: 'DSH多工程AI协作工作台', path: 'host/engine.js', taskId: 'T-3', note: '历史归属备注' },
    },
  })
  assert.equal(ledger.ordinal, 2)
  assert.ok(ledger.sources[0].includes('协作框 BX-1「DSH多工程AI协作工作台」账本（文件归属）'))
  assert.ok(ledger.sources[0].includes('文件 host/engine.js'))
  assert.ok(ledger.sources[0].includes('任务 T-3'))
  assert.ok(ledger.sources[0].includes('备注 历史归属备注'))

  const fallback = overlapItemDetail({ id: 'external:9', kind: 'external', message: '仅有原始说明的长文本 ' + LONG_TAIL })
  assert.equal(fallback.ordinal, 10)
  assert.equal(fallback.headline, '可能重复，先看账本')
  assert.equal(fallback.sources.length, 0)
  assert.equal(fallback.message, '仅有原始说明的长文本 ' + LONG_TAIL)
  assert.equal(overlapItemKindLabel('internal'), '影响范围重叠')
  assert.equal(overlapItemKindLabel('external'), '可能重复，先看账本')
  assert.equal(overlapItemOrdinal({ id: 'internal:4' }), 5)
  assert.equal(overlapItemOrdinal({ index: 2 }), 3)
})

test('T-24/R-22 reader summary & select-all state: totals, 已选 x/y, all/partial/none and label (一键全选/取消全选)', () => {
  const items = [{ id: 'internal:0' }, { id: 'external:0' }, { id: 'external:1' }]
  const none = overlapReaderSummary({ items, checked: {} })
  assert.deepEqual({ total: none.total, checkedCount: none.checkedCount, remaining: none.remaining, all: none.allChecked, some: none.someChecked }, { total: 3, checkedCount: 0, remaining: 3, all: false, some: false })
  assert.equal(none.statusText, '待确认 3 项')
  assert.equal(none.ratioText, '已选 0/3')
  assert.equal(none.allLabel, '一键全选')
  const partial = overlapReaderSummary({ items, checked: { 'internal:0': true } })
  assert.equal(partial.checkedCount, 1)
  assert.equal(partial.remaining, 2)
  assert.equal(partial.someChecked, true)
  assert.equal(partial.allChecked, false)
  assert.equal(partial.statusText, '待确认 2 项')
  assert.equal(partial.ratioText, '已选 1/3')
  assert.equal(partial.allLabel, '一键全选')
  const full = overlapReaderSummary({ items, checked: { 'internal:0': true, 'external:0': true, 'external:1': true } })
  assert.equal(full.allChecked, true)
  assert.equal(full.someChecked, false)
  assert.equal(full.statusText, '全部已确认')
  assert.equal(full.ratioText, '已选 3/3')
  assert.equal(full.allLabel, '取消全选')
  const empty = overlapReaderSummary({ items: [], checked: {} })
  assert.equal(empty.total, 0)
  assert.equal(empty.allChecked, false)
  assert.equal(empty.statusText, '待确认 0 项')
  assert.deepEqual(overlapSelectAllState(3, 0), { allChecked: false, someChecked: false })
  assert.deepEqual(overlapSelectAllState(3, 1), { allChecked: false, someChecked: true })
  assert.deepEqual(overlapSelectAllState(3, 3), { allChecked: true, someChecked: false })
  assert.deepEqual(overlapSelectAllState(0, 0), { allChecked: false, someChecked: false })
})

test('T-24/R-22 wiring: fullscreen entry in column header; select-all moved to list bottom in column & reader; same checked map; no RPC/auto-confirm', () => {
  for (const marker of [
    "import { createPortal } from 'react-dom'",
    "import { overlapItemDetail, overlapReaderSummary } from './overlap-view.js'",
    'function PlanOverlapColumn({ planId, items, checked, collapsed, onToggleCollapsed, onToggleItem, onToggleAll, allChecked, someChecked, checkedCount, total, alert }) {',
    'const [readerOpen, setReaderOpen] = useState(false)',
    'const readerTriggerRef = useRef(null)',
    'data-overlap-fullscreen',
    'aria-label={`全屏阅读全部 ${total} 项重叠提示`}',
    'ref={readerTriggerRef}',
    'function PlanOverlapReader({ planId, items, checked, summary, alert, onToggleItem, onToggleAll, onClose, triggerRef }) {',
    'role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descId}',
    'data-overlap-reader data-overlap-reader-plan={planId}',
    'data-overlap-reader-close',
    'data-overlap-reader-body',
    'data-overlap-reader-item={item.id}',
    'data-overlap-reader-input={item.id}',
    'data-overlap-reader-all',
    'data-overlap-reader-ratio',
    'data-overlap-reader-foot-ratio',
    'aria-label="关闭全屏阅读并返回待确认方案"',
    'onToggleItem(item.id, event.target.checked)',
    'onChange={onToggleAll} data-overlap-reader-all',
    'onChange={onToggleAll} />',
    "if (event.key === 'Escape')",
    'closeRef.current?.()',
    "if (event.key !== 'Tab') return",
    'event.preventDefault(); first.focus()',
    'event.preventDefault(); last.focus()',
    'closeBtnRef.current?.focus()',
    "node.setAttribute('inert', '')",
    "document.body.style.overflow = 'hidden'",
    'document.body.style.overflow = prevOverflow',
    'target.focus()',
    'createPortal(',
    "document.querySelector('.cw-root') || document.body,",
  ]) assert.ok(main.includes(marker), `T-24 wiring marker missing: ${marker}`)

  // Column header: fullscreen entry only; no select-all at the top.
  const headStart = columnBlock.indexOf('cw-plan-overlap-head')
  const summaryStart = columnBlock.indexOf('cw-plan-overlap-summary', headStart)
  const headerBlock = columnBlock.slice(headStart, summaryStart)
  assert.ok(headerBlock.includes('data-overlap-fullscreen'), 'fullscreen entry must be in the column header')
  assert.ok(headerBlock.includes('cw-plan-overlap-toggle'), 'collapse toggle must remain')
  assert.ok(!headerBlock.includes('cw-overlap-all'), 'select-all must not be in the column header/top')
  assert.ok(!headerBlock.includes('一键全选'), 'select-all label must not be at the top')
  // Column DOM order: items box → alert/hint → bottom select-all bar last.
  const boxAt = columnBlock.indexOf('cw-overlap-box cw-overlap-box-col')
  const bottomBarAt = columnBlock.indexOf('cw-overlap-bar cw-overlap-bar-bottom')
  const footAt = columnBlock.indexOf('cw-overlap-foot')
  assert.ok(boxAt > 0 && bottomBarAt > boxAt, 'column select-all bar must come after the items box')
  assert.ok(footAt > boxAt && bottomBarAt > footAt, 'bottom bar is the last block after the hint')
  assert.ok(columnBlock.slice(0, boxAt).indexOf('cw-overlap-all') === -1, 'no select-all rendered before the items box')
  // Reader: children/items scroll body first, footer select-all after the body.
  const readerBodyAt = readerBlock.indexOf('cw-overlap-reader-body')
  const readerFootAt = readerBlock.indexOf('cw-overlap-reader-foot')
  const readerAllAt = readerBlock.indexOf('data-overlap-reader-all')
  assert.ok(readerBodyAt > 0 && readerFootAt > readerBodyAt && readerAllAt > readerFootAt, 'reader select-all must be in the footer below the scrollable list')
  assert.ok(!readerBlock.slice(0, readerFootAt).includes('data-overlap-reader-all'), 'reader must not render select-all above the list')
  // Both surfaces share the same checked map / callbacks (no duplicate acknowledgement state).
  assert.ok(readerBlock.includes('checked={isChecked}'))
  assert.ok(readerBlock.includes('checked={summary.allChecked}'))
  assert.ok(!columnBlock.includes('useState({})') && !/setChecked|setOverlapChecked/.test(readerBlock), 'reader must not own a separate checked map')
  // Selecting all or checking items never confirms/rechecks or calls an RPC.
  assert.ok(!overlapBlock.includes('rpc(') && !overlapBlock.includes('run('), 'overlap reader/column must not call RPC or run actions')
  assert.ok(!overlapBlock.includes("'confirmPlan'") && !overlapBlock.includes('checkPlanOverlap'), 'no auto-confirm/recheck path')
  assert.ok(!overlapBlock.includes('fetch(') && !overlapBlock.includes('localStorage'), 'no network/storage side effects')
  // PlanEditor still owns the gate and passes the same props (signature preserved).
  assert.ok(main.includes('<PlanOverlapColumn planId={plan.id} items={overlapItems} checked={overlapChecked} collapsed={overlapCollapsed}'))
  assert.ok(main.includes('onToggleCollapsed={() => setOverlapCollapsed(v => !v)} onToggleItem={setOverlapAck} onToggleAll={toggleOverlapAll}'))
  assert.ok(main.includes('data-overlap-gate={overlapBlocked ? \'blocked\' : \'ready\'}'))
  // react-dom must stay external for the DSH module table (not bundled).
  assert.ok(buildScript.includes("external: ['react', 'react-dom']"))
})

test('T-24/R-22 CSS: fullscreen fixed reading layer, long-form column, bottom bar, focus-visible, responsive, tokenized and no truncation', () => {
  assert.ok(t24Css.length > 2500, 'T-24 CSS block must exist')
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(t24Css), 'T-24 CSS must not contain raw hex colors')
  assert.ok(!/rgba?\(/.test(t24Css), 'T-24 CSS must not contain raw rgb()/rgba() colors')
  assert.ok(!t24Css.includes('backdrop-filter'), 'T-24 CSS must not add glass surfaces')
  assert.equal(styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:')).length, 3, 'glass budget must stay 3')
  assert.ok(!t24Css.includes('color: var(--cw-text-3)'), 'T-24 readable labels must not use low-contrast text-3')
  assert.ok([...t24Css.matchAll(/font-size:\s*([^;]+)/g)].every(m => m[1].trim().startsWith('var(--cw-fs-')), 'T-24 font sizes must all come from var(--cw-fs-*) tokens')
  assert.ok(!t24Css.includes('text-overflow: ellipsis') && !t24Css.includes('line-clamp'), 'long overlap text must not be truncated')
  for (const token of ['--cw-canvas', '--cw-surface-1', '--cw-surface-2', '--cw-text-1', '--cw-text-2', '--cw-line', '--cw-line-strong', '--cw-accent', '--cw-focus', '--cw-warn', '--cw-danger', '--cw-success', '--cw-font-mono', '--cw-fs-page', '--cw-fs-section', '--cw-fs-body', '--cw-fs-secondary', '--cw-fs-meta', '--cw-fs-mono']) {
    assert.ok(tokens.includes(token), `token ${token} must be defined`)
    assert.ok(t24Css.includes(token), `T-24 CSS should rely on ${token}`)
  }
  for (const marker of [
    '.cw-plan-overlap-fullscreen', '.cw-overlap-bar-bottom', '.cw-overlap-reader-mask', 'position: fixed; inset: 0; z-index: 1350;',
    '.cw-overlap-reader {', 'width: 100vw; height: 100vh; height: 100dvh;', '.cw-overlap-reader-head', '.cw-overlap-reader-body',
    'overflow-y: auto; overflow-x: hidden;', 'max-width: 900px;', '.cw-overlap-reader-item', 'border-left: 3px solid var(--cw-warn)',
    '.cw-overlap-reader-msg', 'line-height: 1.75;', 'white-space: pre-wrap;', 'overflow-wrap: anywhere;', 'word-break: break-word;',
    '.cw-overlap-reader-foot', '.cw-overlap-reader-foot-inner', '.cw-overlap-reader-all', 'focus-visible', '@media (max-width: 720px)',
    '.cw-overlap-reader-close', '.cw-overlap-reader-touch', '.cw-overlap-reader-sources li',
  ]) assert.ok(t24Css.includes(marker), `T-24 CSS marker missing: ${marker}`)
  // Existing T-13 overlap column markers / T-23 chat markdown remain.
  assert.ok(styles.includes('.cw-overlap-item[data-overlap-checked="true"] {'))
  assert.ok(styles.includes('.cw-msg-bubble.cw-md {'))
})
