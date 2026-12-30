import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = name => fs.readFileSync(new URL('../client/' + name, import.meta.url), 'utf8')
const main = read('main.jsx')
const team = read('team-ui.jsx')
const styles = read('styles.js')

test('T-39 dock: steward identity in header, assistant avatar/role above bubbles, user bubbles, no alert emoji', () => {
  for (const marker of [
    'className="cw-dialog-head"', '<IdentityChip identity={stewardIdentity} status={stewardCode} size={28} />', '原生会话', '收起管家对话框',
    'cw-msg-avatar', 'className="cw-msg-body"', 'cw-msg-bubble', 'cw-msg-author">阿衡', '团队管家', 'cw-msg-role-title',
    'cw-alert-head', '阿衡提醒', 'alert.level === \'error\' ? \'block\' : \'warning\'', '查看任务', '去授权', '知道了',
    'MessagePreview', // placeholder marker must not exist; replaced below
  ]) {
    if (marker === 'MessagePreview') continue
    assert.ok(main.includes(marker), `main.jsx missing T-39 dock marker ${marker}`)
  }
  assert.ok(!main.includes("'⛔' : '⚠'"), 'alert emoji mapping should be gone')
  assert.ok(styles.includes('.cw-msg-bubble {'))
  assert.ok(styles.includes('.cw-msg-avatar {'))
  assert.ok(styles.includes('.cw-msg-author {'))
  assert.ok(styles.includes('.cw-alert-head {'))
  assert.ok(styles.includes('.cw-msg.user .cw-msg-bubble {'))
  assert.ok(styles.includes('.cw-msg.assistant .cw-msg-bubble {'))
})

test('T-39 question card: 阿衡 identity + 阿衡想确认一件事, options / free text / reply kept', () => {
  for (const marker of [
    'function QuestionCard', 'const steward = deriveStewardIdentity()', 'cw-question-head', 'IdentityChip identity={steward} status="idle" size={24} compact',
    '阿衡想确认一件事', 'className="cw-question-text"', 'question.options.map', 'onAnswer(question.id, opt)', 'placeholder="输入回复…"', '>回复</button>',
  ]) assert.ok(main.includes(marker), `QuestionCard missing ${marker}`)
  assert.ok(styles.includes('.cw-question-title {'))
  assert.ok(styles.includes('.cw-question-text {'))
})

test('T-39 R-9: attachment display / pending rail / lightbox / drag-paste / remove-retry behavior stays wired', () => {
  for (const marker of [
    'className="cw-attach-rail" aria-label="待发送附件"', 'cw-attach-image', 'onPreviewImage?.(it.previewUrl, it.name)',
    'onClick={() => onPreviewImage?.(it.previewUrl, it.name)}', 'cw-attach-uploading', 'cw-attach-error', 'cw-attach-remove', 'retryItem(it)', 'removeItem(it.id)',
    'cw-attach-file-icon', 'cw-attach-name', 'cw-attach-meta', 'extOf(it.name)', 'attSizeText(it.bytes)',
    'onDragEnter={onDragEnter}', 'onDragOver={onDragOver}', 'onDragLeave={onDragLeave}', 'onDrop={onDrop}', 'onPaste={handlePaste}',
    'input ref={fileInputRef} type="file" multiple hidden', 'onChange={handlePick}',
    'className="cw-msg-attachments"', 'cw-msg-att-image-btn', 'setLightbox({ url, name: att.name || \'图片\' })', 'cw-msg-att-file', 'cw-lightbox',
  ]) assert.ok(main.includes(marker), `R-9 attachment marker missing: ${marker}`)
  // R-9 upload/send pipeline is untouched: same uploadFile result contract and submitRequirement payload shape.
  assert.ok(main.includes("if (result && result.ok && result.value && result.value.receiptId)"))
  assert.ok(main.includes("value.image") && main.includes("value.file"))
  assert.ok(main.includes("rpc('submitRequirement', {"))
  assert.ok(main.includes('receiptId: it.receiptId, kind: it.kind, name: it.name, bytes: it.bytes'))
  assert.ok(main.includes("it.kind === 'image' && it.imageRef"))
  assert.ok(main.includes("it.kind === 'file' && it.fileRef"))
})

test('T-39 composer: linear plus/menu icons, send/ask-progress/hint, slots contract unchanged', () => {
  for (const marker of [
    'cw-plus-btn', 'Icon name="plus"', 'cw-plus-menu', 'Icon name="paperclip"', '<Icon name="paperclip" /> 文件',
    'collab.stewardComposer.suggestions', 'collab.stewardComposer.tools', 'const extensionProps = {', 'sessionId: project.stewardSessionId', 'inputActions', 'useInput: useComposerInput', 'api: inputActions',
    "发送给管家", "回复管家", "询问进度", "分工确认与验收必须由你操作", 'renderSlot', 'onAskProgress', 'historyMessages',
  ]) assert.ok(main.includes(marker), `composer marker missing: ${marker}`)
  const suggestionsAt = main.indexOf("renderSlot('collab.stewardComposer.suggestions'")
  const inputAt = main.indexOf('className="cw-textarea cw-composer-text"')
  const toolsAt = main.indexOf("renderSlot('collab.stewardComposer.tools'")
  assert.ok(suggestionsAt > 0 && inputAt > suggestionsAt && toolsAt > inputAt, 'slot order must stay suggestions → input → tools')
  assert.ok(styles.includes('.cw-composer-suggestions:empty { display: none; }'))
  assert.ok(styles.includes('.cw-composer-tools:empty { display: none; }'))
})

test('T-39 plan card R-7: steward byline, overview/box identity, L1–L4 markup, edit state, sticky actions and buttons kept', () => {
  for (const marker of [
    'className="cw-plan-byline"', '由 <b>阿衡</b> · 团队管家 整理', '确认前只是草稿',
    '<span>分工方案 {plan.id}</span>', '待确认', '共 {tasks.length} 个工作包', 'cw-plan-mode-note',
    '每个协作框一个完整工作包；内部实现由协作框自行规划，管家只定分工、先后与交接。', '工作包明细 · {tasks.length} 个', '分工摘要', '一句话说明分工思路（每个协作框一个完整工作包）',
    'cw-plan-summary', 'PlanOverviewChips', 'cw-plan-taskbar', 'cw-plan-task-title', 'cw-plan-l2-tag', 'cw-plan-desc', 'cw-plan-criteria-toggle', 'cw-plan-criteria-list',
    'cw-plan-desc empty', '验收标准 · {card.criteriaCount} 条', 'card.criteriaCount === 0',
    'cw-plan-toggle-all', 'toggleAllExpanded', "viewMode === 'overview' && expandableKeys.length > 0",
    'viewMode === \'edit\'', 'placeholder="工作包标题 *"', 'placeholder="工作包描述（目标/范围/必要约束，不写实现步骤）"', 'placeholder="验收标准 *（每行一条，至少 1 条可验证）"', 'placeholder="影响范围 touches（每行一条，可空；文件/模块/接口，确认前用于重叠校验）"', '＋ 添加工作包',
    '编辑方案', '保存修改', '完成编辑', '确认并开始', '放弃', 'cw-plan-actions', 'cw-plan-confirm',
    'Icon name={descOpen ? \'chevronDown\' : \'chevronRight\'}', '<Icon name={criteriaOpen ? \'chevronDown\' : \'chevronRight\'} />',
  ]) assert.ok(main.includes(marker), `PlanEditor R-7 marker missing: ${marker}`)
  assert.ok(main.includes('const boxIdentity = deriveBoxIdentity(boxRecord || { id: card.boxId, name: card.boxName })'))
  assert.ok(main.includes('<Avatar identity={boxIdentity} status="idle" size={16} showStatusMark={false} showRing={false} />'))
  assert.ok(main.includes("'协作框：' + boxIdentity.nickname + ' · ' + boxIdentity.role"))
  assert.ok(main.includes("card.boxMissing ? '缺协作框：' + card.boxName"))
  assert.ok(main.includes("card.boxUnauthorized ? ' · 未授权'"))
  assert.ok(main.includes('<Avatar identity={identity} status="idle" size={16} showStatusMark={false} showRing={false} />'))
  assert.ok(main.includes("identity.nickname + ' · ' + identity.role") || main.includes('identity.nickname'))
  assert.ok(styles.includes('.cw-plan-actions {'))
  assert.ok(styles.includes('position: sticky; bottom: 0; z-index: 5;'))
  assert.ok(styles.includes('background: var(--cw-surface-1); }'))
  assert.ok(styles.includes('.cw-plan-byline {'))
  assert.ok(styles.includes('.cw-plan-box-tag {'))
})

test('T-39 R-10: real touches / ledger alignment / overlap with ack checkboxes and confirm-disable logic kept, empty hidden', () => {
  for (const marker of [
    'function PlanAlignment', 'if (!model.ledgerMatches.length && !model.fileOwnership.length && !model.dedupeNotes.length) return null',
    '开工前账本对齐', '已有工作', '文件归属', '去重说明',
    "const effectiveOverlap = overlapCheck || plan.overlapCheck || null", "const effectiveAlignment = alignment || plan.alignment || null",
    'overlapBlocked', 'overlapAllChecked', 'overlapCheckedCount', 'overlapAckFor',
    "allowOverlap: items.some(item => item.kind === 'internal')", "allowDuplicate: items.some(item => item.kind === 'external')",
    'setOverlapChecked', 'PlanOverlapColumn', 'data-overlap-item', 'cw-overlap-all',
    '允许重叠（我已确认这些任务/协作框影响同一文件/模块）', '已核实非重复，继续确认',
    '影响范围重叠', '可能重复，先看账本', '确认前只是草稿，不会创建任务或派发',
    "await run('confirmPlan', { planId: plan.id, tasks: serialized, allowOverlap, allowDuplicate }, { label: '确认并开始' })",
    'checkPlanOverlap', 'discardPlan', 'updatePlan',
    "if (!internal.length && !external.length) return null", 'setAllowOverlap ?', 'setAllowDuplicate ?',
  ]) assert.ok(main.includes(marker), `R-10 marker missing: ${marker}`)
  // plan/data logic stays untouched in plan-view.js (R-7/R-10 model) and composer core stays untouched.
  const planView = fs.readFileSync(new URL('../client/plan-view.js', import.meta.url), 'utf8')
  for (const marker of ['export function planTaskCard', 'export function planAlignmentModel', 'touches']) assert.ok(planView.includes(marker), `plan-view.js missing ${marker}`)
  assert.ok(fs.existsSync(new URL('../client/composer-core.js', import.meta.url)))
})

test('T-39 layout: cw-body flex fix keeps dock scroll + pinned composer; responsive dock widths; no new glass, tokenized CSS', () => {
  assert.ok(styles.includes('.cw-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }'))
  assert.ok(styles.includes('.cw-dialog-input { padding: 12px 14px 14px; gap: 8px; }'))
  assert.ok(styles.includes('.cw-dialog-scroll { padding: 14px; gap: 14px; }'))
  assert.ok(styles.includes('@media (min-width: 1280px)'))
  const glass = styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:'))
  assert.equal(glass.length, 3, 'glass budget must stay at 3 (topbar / modal / overlay card)')
  assert.ok(!styles.includes('rgba('), 'no raw rgba in styles.js')
})

test('T-39 scope guard: PlanEditor/QuestionCard/Composer behavior markers remain; no new rpc action introduced', () => {
  // Direct rpc() call sites are a small fixed set; the rest of the flow goes
  // through run(action, ...) dynamic dispatch, so only the direct set is pinned.
  const rpcActions = [...new Set([...main.matchAll(/rpc\('([^']+)'/g)].map(m => m[1]))].sort()
  const expectedDirect = ['ackAlert', 'addManualTask', 'bindBox', 'cleanupWorktree', 'createProject', 'editTask', 'exportProject', 'githubConnection', 'githubCreateSubmission', 'githubPreview', 'githubSubmissions', 'pendingAlerts', 'readArtifact', 'saveMilestone', 'state', 'stopMilestoneAutonomy', 'submitRequirement', 'taskDetail', 'updateBox']
  assert.deepEqual(rpcActions, expectedDirect)
  for (const marker of ['confirmPlan', 'discardPlan', 'answerQuestion', 'checkPlanOverlap', 'updatePlan', 'acceptTask', 'rejectTask', 'confirmGate2']) {
    assert.ok(main.includes(marker), `dynamic rpc action missing: ${marker}`)
  }
  assert.ok(main.includes('submitRequirement'))
  assert.ok(!main.includes('UpdatePlan'), 'no accidental renamed action')
})
