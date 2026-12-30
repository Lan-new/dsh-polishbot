import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const approval = fs.readFileSync(new URL('../client/approval-prompts.js', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')

test('T-43 plan confirmation/editor copy matches the division-of-labor work-package mode', () => {
  for (const marker of [
    '<span>分工方案 {plan.id}</span>', '共 {tasks.length} 个工作包', 'cw-plan-mode-note',
    '每个协作框一个完整工作包；内部实现由协作框自行规划，管家只定分工、先后与交接。',
    '分工摘要', '一句话说明分工思路（每个协作框一个完整工作包）', '工作包明细 · {tasks.length} 个',
    'placeholder="工作包标题 *"', 'placeholder="工作包描述（目标/范围/必要约束，不写实现步骤）"', '＋ 添加工作包', 'title="删除该工作包"',
    "{ label: '保存分工方案' }", '分工方案已保存',
    "已确认分工：工作包入板并开始自动派发", '确认分工方案后自动派发、验收并合并',
  ]) assert.ok(main.includes(marker), `division-mode plan marker missing: ${marker}`)
  assert.ok(main.includes("label: '放弃分工方案'"), 'discard op label should use 分工方案')
  assert.ok(main.includes("已放弃该分工方案"), 'discard toast should use 分工方案')
  assert.ok(main.includes('暂无待确认分工方案。在右侧管家对话框提交需求。'), 'draft empty column copy')
  assert.ok(main.includes('再给出可编辑的分工方案（每个协作框一个完整工作包，内部实现由协作框自行规划）'), 'empty dialog guidance should explain work packages')
  assert.ok(styles.includes('.cw-plan-mode-note {'), 'work-package note style should exist')
  assert.ok(styles.includes('border-left: 2px solid var(--cw-line-strong)') && styles.includes('font-size: var(--cw-fs-meta)'), 'note must use A-scheme tokens')
})

test('T-43 no contradictory 拆解 copy remains in the workbench UI or pending-prompt labels; related hints are synchronized', () => {
  assert.ok(!main.includes('拆解'), 'client/main.jsx must not contain the old 拆解 terminology')
  assert.ok(!approval.includes('拆解'), 'client/approval-prompts.js must not contain the old 拆解 terminology')
  for (const marker of ['有待确认的分工方案', '请打开该会话确认或调整分工方案']) {
    assert.ok(approval.includes(marker), `synchronized prompt copy missing: ${marker}`)
  }
  for (const marker of [
    '分工确认与验收必须由你操作',
    '闸门 1（分工确认）', '关闭（确认分工后自动派发）', '不会自动确认分工方案',
    '分工方案确认、需求关闭规则、协作框授权与分工不变',
  ]) {
    assert.ok(main.includes(marker), `synchronized copy missing: ${marker}`)
  }
  // Data/entity terminology stays intact: this is not a site-wide terminology replacement.
  for (const entity of ['任务板', '新建任务', '任务卡', '待验收', '导出任务清单与验收记录（Markdown）']) {
    assert.ok(main.includes(entity), `board/task entity terminology should remain: ${entity}`)
  }
  for (const column of ['待确认', '待办 / 就绪', '执行中', '待验收', '已完成', '阻塞 / 失败']) {
    assert.ok(main.includes(column), `board column label should remain: ${column}`)
  }
})

test('T-43 R-7 operations and R-10 alignment/overlap/allow-overlap are preserved', () => {
  for (const marker of [
    '编辑方案', '保存修改', '完成编辑', '确认并开始', '放弃', 'cw-plan-actions', 'cw-plan-confirm',
    'updatePlan', 'checkPlanOverlap', 'confirmPlan', 'discardPlan',
    'cw-alignment', 'cw-overlap-box', '可能重复，先看账本', '已核实非重复，继续确认',
    'allowOverlap', 'allowDuplicate', 'checkPlanOverlap',
    "viewMode === 'edit'", 'cw-plan-criteria-toggle', 'cw-plan-desc', 'PlanOverviewChips',
  ]) assert.ok(main.includes(marker), `R-7/R-10 marker missing: ${marker}`)
})

test('T-43 R-5/R-6/R-9 behavior markers stay intact and no division-mode switch/config field is introduced', () => {
  for (const marker of ['pendingAlerts', 'autoApprove', 'fileRef', 'imageRef', 'lightbox']) {
    assert.ok(main.includes(marker), `existing behavior marker missing: ${marker}`)
  }
  // Workbench only displays mode-specific copy; there is no new switch, config key or persisted client flag.
  for (const forbidden of ['分工模式开关', '编排模式开关', 'modeSwitch', 'divisionMode', 'workMode', 'orchestrationMode', "ls.setItem('cw-mode", "localStorage.setItem('cw-mode"]) {
    assert.ok(!main.includes(forbidden), `no new mode switch/config expected: ${forbidden}`)
  }
  assert.ok(!/setConfig\([^)]*mode/i.test(main), 'no config mode write should be added')
})
