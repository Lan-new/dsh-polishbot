import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { planOverview, planRequirement, planTaskCard, planAlignmentModel } from '../client/plan-view.js'

const boxes = [
  { id: 'BX-1', name: '工程实现协作框', stewardControllable: true },
  { id: 'BX-2', name: '文档协作框', stewardControllable: true },
  { id: 'BX-3', name: '未授权协作框', stewardControllable: false },
  { id: 'BX-4', name: '已解绑协作框', stewardControllable: true, unboundAt: '2026-12-20T00:00:00.000Z' },
]

test('planRequirement: 需求编号与标题仅取关联需求', () => {
  assert.deepEqual(planRequirement({ requirementId: 'R-1' }, [{ id: 'R-1', title: '  任务板信息层级  ' }, { id: 'R-2', title: '别的' }]), { id: 'R-1', title: '任务板信息层级' })
  assert.deepEqual(planRequirement({ requirementId: 'R-9' }, [{ id: 'R-1', title: 'x' }]), { id: 'R-9', title: '' })
  assert.deepEqual(planRequirement({ requirementId: 'R-1' }, [{ id: 'R-1' }]), { id: 'R-1', title: '' })
  assert.deepEqual(planRequirement({ requirementId: '  R-1  ' }, null), { id: 'R-1', title: '' })
  assert.deepEqual(planRequirement({}, [{ id: 'R-1', title: 'x' }]), { id: '', title: '' })
  assert.deepEqual(planRequirement(null, []), { id: '', title: '' })
})

test('planOverview: 任务总数与优先级分布（P0→P3，仅显示非零，缺失/非法优先级不计入分布）', () => {
  const overview = planOverview({
    tasks: [
      { key: 'pt-1', priority: 'P1', boxId: 'BX-1' },
      { key: 'pt-2', priority: 'P0', boxId: 'BX-1' },
      { key: 'pt-3', priority: 'P1', boxId: 'BX-2' },
      { key: 'pt-4', priority: 'P2', boxId: 'BX-1' },
      { key: 'pt-5', boxId: 'BX-1' },
      { key: 'pt-6', priority: 'PX', boxId: 'BX-1' },
    ],
    boxes,
  })
  assert.equal(overview.taskCount, 6)
  assert.deepEqual(overview.priorities, [
    { priority: 'P0', count: 1 },
    { priority: 'P1', count: 2 },
    { priority: 'P2', count: 1 },
  ])
  assert.equal(overview.priorities.some(p => p.priority === 'P3'), false, '为 0 的优先级不显示')
})

test('planOverview: 协作框聚合（名称/数量/缺失/解绑/未授权，按首次出现顺序）', () => {
  const overview = planOverview({
    tasks: [
      { priority: 'P1', boxId: 'BX-2' },
      { priority: 'P1', boxId: 'BX-1' },
      { priority: 'P1', boxId: 'BX-2' },
      { priority: 'P1', boxId: 'BX-3' },
      { priority: 'P1', boxId: 'BX-4' },
      { priority: 'P1', boxId: 'BX-404' },
      { priority: 'P1', boxId: '' },
    ],
    boxes,
  })
  assert.deepEqual(overview.boxes, [
    { boxId: 'BX-2', name: '文档协作框', count: 2, missing: false, unauthorized: false },
    { boxId: 'BX-1', name: '工程实现协作框', count: 1, missing: false, unauthorized: false },
    { boxId: 'BX-3', name: '未授权协作框', count: 1, missing: false, unauthorized: true },
    { boxId: 'BX-4', name: '已解绑协作框', count: 1, missing: true, unauthorized: false },
    { boxId: 'BX-404', name: 'BX-404', count: 1, missing: true, unauthorized: false },
  ])
})

test('planOverview: 里程碑去重与截止日范围（仅已有数据；无数据为 null/空）', () => {
  const overview = planOverview({
    tasks: [
      { priority: 'P1', boxId: 'BX-1', milestone: '  v0.1 ', deadline: '2026-12-30' },
      { priority: 'P1', boxId: 'BX-1', milestone: 'v0.2', deadline: '2026-12-28T08:00:00.000Z' },
      { priority: 'P1', boxId: 'BX-1', milestone: 'v0.1', deadline: '2026-12-31' },
      { priority: 'P1', boxId: 'BX-1', milestone: '', deadline: 'bad-date' },
      { priority: 'P1', boxId: 'BX-1' },
    ],
    boxes,
  })
  assert.deepEqual(overview.milestones, ['v0.1', 'v0.2'])
  assert.deepEqual(overview.deadlineRange, { from: '2026-12-28', to: '2026-12-31' })

  const single = planOverview({ tasks: [{ priority: 'P1', boxId: 'BX-1', deadline: '2026-12-30' }], boxes })
  assert.deepEqual(single.deadlineRange, { from: '2026-12-30', to: '2026-12-30' })

  const none = planOverview({ tasks: [{ priority: 'P1', boxId: 'BX-1' }], boxes })
  assert.deepEqual(none.milestones, [])
  assert.equal(none.deadlineRange, null)
})

test('planOverview: 空/畸形输入不发明数据，且不修改入参', () => {
  assert.deepEqual(planOverview(), { taskCount: 0, priorities: [], boxes: [], milestones: [], deadlineRange: null })
  assert.deepEqual(planOverview({ tasks: null, boxes: null }), { taskCount: 0, priorities: [], boxes: [], milestones: [], deadlineRange: null })
  assert.deepEqual(planOverview({ tasks: [null, 1, 'x'], boxes }), { taskCount: 3, priorities: [], boxes: [], milestones: [], deadlineRange: null })

  const tasks = [{ key: 'pt-1', priority: 'P0', boxId: 'BX-1', milestone: 'v1', deadline: '2026-12-30', title: 't' }]
  const snapshot = JSON.stringify(tasks)
  planOverview({ tasks, boxes })
  assert.equal(JSON.stringify(tasks), snapshot, '派生统计不修改 plan/task 入参')
})

test('planTaskCard: 一级序号/标题与二级字面值（优先级/协作框/里程碑/截止日/标签）', () => {
  const tasks = [
    { key: 'pt-1', title: ' 实现计算器模块  ', description: '  在 src/calculator.js 实现 add/multiply  ', boxId: 'BX-1', priority: 'P0', milestone: ' v0.1 ', deadline: '2026-12-31T00:00:00.000Z', tags: '代码，测试', dependsOn: [], criteria: '' },
    { key: 'pt-2', title: '更新 README', boxId: 'BX-3', priority: 'P3', tags: ['文档'], dependsOn: [], criteria: '' },
    { key: 'pt-3', title: '缺框任务', boxId: 'BX-404', priority: 'P2', tags: [], dependsOn: [], criteria: '' },
    { key: 'pt-4', title: '解绑框任务', boxId: 'BX-4', priority: 'P1', tags: [], dependsOn: [], criteria: '' },
  ]
  const card = planTaskCard({ task: tasks[0], tasks, boxes })
  assert.equal(card.key, 'pt-1')
  assert.equal(card.seq, '#pt-1')
  assert.equal(card.title, '实现计算器模块')
  assert.equal(card.priority, 'P0')
  assert.equal(card.boxId, 'BX-1')
  assert.equal(card.boxName, '工程实现协作框')
  assert.equal(card.boxMissing, false)
  assert.equal(card.boxUnauthorized, false)
  assert.equal(card.milestone, 'v0.1')
  assert.equal(card.deadline, '2026-12-31')
  assert.deepEqual(card.tags, ['代码', '测试'])
  assert.equal(card.description, '在 src/calculator.js 实现 add/multiply')
  assert.deepEqual(card.criteria, [])
  assert.equal(card.criteriaCount, 0)

  const unauthorized = planTaskCard({ task: tasks[1], tasks, boxes })
  assert.equal(unauthorized.boxName, '未授权协作框')
  assert.equal(unauthorized.boxUnauthorized, true)
  assert.deepEqual(unauthorized.tags, ['文档'])

  const missing = planTaskCard({ task: tasks[2], tasks, boxes })
  assert.equal(missing.boxMissing, true)
  assert.equal(missing.boxName, 'BX-404')

  const unbound = planTaskCard({ task: tasks[3], tasks, boxes })
  assert.equal(unbound.boxMissing, true)
  assert.equal(unbound.boxUnauthorized, false)
})

test('planTaskCard: 依赖映射为「#序号 标题」而非裸序号；缺失依赖有标记', () => {
  const tasks = [
    { key: 'pt-1', title: '实现计算器模块与单元测试', boxId: 'BX-1', priority: 'P0', dependsOn: [] },
    { key: 'pt-2', title: '更新 README 记录计算器使用方法', boxId: 'BX-2', priority: 'P1', dependsOn: ['pt-1'] },
    { key: 'pt-3', title: '依赖多个', boxId: 'BX-1', priority: 'P2', dependsOn: ['pt-1', 'pt-2', 'pt-9'] },
  ]
  const card2 = planTaskCard({ task: tasks[1], tasks, boxes })
  assert.equal(card2.dependencies.length, 1)
  assert.deepEqual(card2.dependencies[0], {
    key: 'pt-1',
    title: '实现计算器模块与单元测试',
    missing: false,
    label: '#pt-1 实现计算器模块与单元测试',
  })
  const card3 = planTaskCard({ task: tasks[2], tasks, boxes })
  assert.deepEqual(card3.dependencies.map(dep => dep.label), [
    '#pt-1 实现计算器模块与单元测试',
    '#pt-2 更新 README 记录计算器使用方法',
    '#pt-9（缺失）',
  ])
  assert.deepEqual(card3.dependencies.map(dep => dep.missing), [false, false, true])
  // 未命名依赖任务也带标题位置提示，不显示裸序号。
  const nameless = planTaskCard({ task: tasks[2], tasks: [...tasks, { key: 'pt-9', title: '' }], boxes })
  assert.equal(nameless.dependencies[2].label, '#pt-9 （未命名任务）')
})

test('planTaskCard: 描述与验收标准（限行/折叠展示所需数据；数组与字符串均可；不修改入参）', () => {
  const task = {
    key: 'pt-1',
    title: '任务',
    description: '第一行描述\n第二行描述',
    criteria: '验收一\n\n 验收二 \n  验收三  ',
    boxId: 'BX-1',
    priority: 'P1',
    dependsOn: [],
  }
  const allTasks = [task]
  const snapshot = JSON.stringify(allTasks)
  const card = planTaskCard({ task, tasks: allTasks, boxes })
  assert.equal(card.description, '第一行描述\n第二行描述')
  assert.deepEqual(card.criteria, ['验收一', '验收二', '验收三'])
  assert.equal(card.criteriaCount, 3)
  assert.equal(JSON.stringify(allTasks), snapshot, '不修改入参')

  const fromArrays = planTaskCard({
    task: { key: 'pt-2', title: 't', boxId: 'BX-1', priority: 'P1', dependsOn: [], acceptanceCriteria: ['标准 A', ' ', '标准 B'], description: 'd', tags: ['x', ' y '] },
    tasks: [],
    boxes,
  })
  assert.deepEqual(fromArrays.criteria, ['标准 A', '标准 B'])
  assert.deepEqual(fromArrays.tags, ['x', 'y'])
  assert.deepEqual(planTaskCard(), { key: '', seq: '', title: '', priority: '', boxId: '', boxName: '', boxMissing: true, boxUnauthorized: false, dependencies: [], milestone: '', deadline: '', tags: [], touches: [], description: '', criteria: [], criteriaCount: 0 })
  const withTouches = planTaskCard({
    task: { key: 'pt-3', title: 't', boxId: 'BX-1', priority: 'P1', dependsOn: [], touches: ' host/a.js \nhost/b.js\n' },
    tasks: [],
    boxes,
  })
  assert.deepEqual(withTouches.touches, ['host/a.js', 'host/b.js'])
  const arrayTouches = planTaskCard({ task: { key: 'pt-4', touches: ['host/a.js', ' host/b.js ', ''] }, tasks: [], boxes })
  assert.deepEqual(arrayTouches.touches, ['host/a.js', 'host/b.js'])
})

test('planAlignmentModel: 账本对齐展示模型只保留真实匹配；空/缺省隐藏且不修改入参', () => {
  assert.deepEqual(planAlignmentModel(), { ledgerMatches: [], fileOwnership: [], dedupeNotes: [], overlaps: [], hasData: false })
  assert.deepEqual(planAlignmentModel({}), { ledgerMatches: [], fileOwnership: [], dedupeNotes: [], overlaps: [], hasData: false })
  assert.deepEqual(planAlignmentModel({ ledgerMatches: [null, 1, {}], fileOwnership: [{}, null], dedupeNotes: [{}, '  '], overlaps: [null, {}] }), { ledgerMatches: [], fileOwnership: [], dedupeNotes: [], overlaps: [], hasData: false })
  const alignment = {
    ledgerMatches: [{
      kind: 'history', taskId: 'T-1', title: '基础模块', summary: '完成基础', boxId: 'BX-1', boxName: '实现框',
      files: ['host/a.js', ' host/b.js ', ''], decisions: ['决策1', ''], ledgerRef: 'history:T-1',
      matches: [{ taskKey: 'pt-1', taskLabel: '#pt-1', touch: 'host/a.js', file: 'host/a.js' }],
    }, { taskId: '' }, null],
    fileOwnership: [{
      boxId: 'BX-2', boxName: '文档框', taskId: 'T-9', path: 'host/feature.js', module: 'feature', files: 'host/feature.js\nfeature',
      note: '接口归属', source: 'test', ledgerRef: 'ledger:BX-2:fileOwnership:host/feature.js',
      matches: [{ taskKey: 'pt-1', taskLabel: '#pt-1', touch: 'host/feature.js', file: 'host/feature.js' }],
    }, { boxId: 'BX-3' }],
    dedupeNotes: [{ kind: 'history-overlap', taskKey: 'pt-1', taskLabel: '#pt-1', files: ['host/a.js'], otherTaskId: 'T-1', boxId: 'BX-1', boxName: '实现框', ledgerRef: 'history:T-1:host/a.js', message: '可能重复，先看账本：T-1', requiresAck: true }, { message: '' }, null],
    overlaps: [{ kind: 'task-history', touch: 'host/a.js', files: ['host/a.js'], taskKeys: ['pt-1'], taskLabels: ['#pt-1'], otherTaskId: 'T-1', boxId: 'BX-1', boxName: '实现框', ledgerRef: 'history:T-1:host/a.js', message: '可能重叠', requiresAck: true }, { message: '' }],
  }
  const snapshot = JSON.stringify(alignment)
  const model = planAlignmentModel(alignment)
  assert.equal(model.hasData, true)
  assert.equal(model.ledgerMatches.length, 1)
  assert.deepEqual(model.ledgerMatches[0].files, ['host/a.js', 'host/b.js'])
  assert.equal(model.ledgerMatches[0].taskId, 'T-1')
  assert.equal(model.ledgerMatches[0].boxName, '实现框')
  assert.equal(model.fileOwnership.length, 1)
  assert.deepEqual(model.fileOwnership[0].files, ['host/feature.js', 'feature'])
  assert.equal(model.fileOwnership[0].note, '接口归属')
  assert.equal(model.fileOwnership[0].matches[0].taskKey, 'pt-1')
  assert.equal(model.dedupeNotes.length, 1)
  assert.equal(model.dedupeNotes[0].requiresAck, true)
  assert.match(model.dedupeNotes[0].message, /可能重复，先看账本/)
  assert.equal(model.overlaps.length, 1)
  assert.equal(model.overlaps[0].kind, 'task-history')
  assert.equal(JSON.stringify(alignment), snapshot, '不修改入参')
  // Only overlaps (no ledger matches) -> hasData true but UI hides ledger block (checked by component/test).
  const onlyOverlaps = planAlignmentModel({ overlaps: [{ kind: 'task-task', files: ['x'], message: '重叠' }] })
  assert.equal(onlyOverlaps.hasData, true)
  assert.equal(onlyOverlaps.ledgerMatches.length + onlyOverlaps.fileOwnership.length + onlyOverlaps.dedupeNotes.length, 0)
})

test('styles: P0–P3 四种优先级颜色各不相同，且优先级标签与二级普通标签样式区分', () => {
  const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')
  const colors = {}
  for (const priority of ['P0', 'P1', 'P2', 'P3']) {
    const match = styles.match(new RegExp('\\.cw-prio\\.' + priority + '\\s*\\{[^}]*?color:\\s*([^;]+);'))
    assert.ok(match, `缺少 .cw-prio.${priority} 的颜色定义`)
    colors[priority] = match[1].trim()
  }
  assert.equal(new Set(Object.values(colors)).size, 4, `P0–P3 颜色必须互不相同：${JSON.stringify(colors)}`)
  assert.match(styles, /\.cw-plan-l2 \.cw-prio\s*\{[^}]*font-weight:\s*700/)
  assert.match(styles, /\.cw-plan-l2-tag\s*\{[^}]*border-radius:\s*999px/)
})
