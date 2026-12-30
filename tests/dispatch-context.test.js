import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createEnv, createProjectWithBoxes, planTask } from './helpers.js'
import { buildDispatchPrompt } from '../host/engine.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}

function baseProject() {
  return {
    name: '上下文工程',
    workspaceDir: 'C:/workspace',
    config: { vcs: { enabled: false }, integrationBranch: 'steward/integration' },
    boxes: [
      {
        id: 'BX-1', name: '实现协作框',
        ledger: {
          responsibilities: '实现核心模块与接口',
          decisions: [{ text: '统一使用 helper' }, { text: 'host/a.js 错误码统一为 E_*' }],
          contracts: [{ text: 'buildContext 返回固定结构' }],
          openQuestions: [{ text: 'host/a.js 是否需要缓存？' }],
          knownRisks: [{ text: 'host/a.js 兼容旧调用' }],
          fileOwnership: [{ path: 'host/a.js', module: 'core', taskId: 'T-0', note: '基础实现已归属' }],
          handoffPoints: [{ otherBoxId: 'BX-2', files: ['host/a.js'], note: '实现完成后交接文档', taskId: 'T-0' }],
          completedTasks: [{ taskId: 'T-1', title: '前置基础模块', summary: '完成基础模块', changedFiles: ['host/a.js', 'host/base.js'], decisions: ['复用既有 helper'] }],
        },
      },
      {
        id: 'BX-2', name: '文档协作框',
        ledger: {
          responsibilities: '接口文档',
          decisions: [{ text: 'host/feature.js 接口冻结' }],
          contracts: [],
          openQuestions: [],
          knownRisks: [],
          fileOwnership: [],
          handoffPoints: [],
          completedTasks: [{ taskId: 'T-9', title: '接口契约', summary: '确认接口约定', changedFiles: ['host/feature.js'], decisions: ['接口保持 v1'] }],
        },
      },
      {
        id: 'BX-3', name: '无关协作框',
        ledger: {
          decisions: [{ text: '无关账本决策XYZ' }],
          fileOwnership: [{ path: 'docs/unrelated.md', module: 'unrelated', taskId: 'T-99' }],
          completedTasks: [{ taskId: 'T-98', summary: '无关完成记录', changedFiles: ['docs/unrelated.md'] }],
        },
      },
    ],
    tasks: [
      {
        id: 'T-1', title: '前置基础模块', status: 'done', boxId: 'BX-1', requirementId: 'R-1',
        lastReport: {
          summary: '完成基础模块', changedFiles: ['host/base.js', 'host/a.js'],
          decisions: ['复用现有 helper', '保持 API 稳定'], interfaceChanges: ['新增 buildContext()'],
          outcome: 'done',
        },
      },
      {
        id: 'T-2', title: '要派发的集成任务', status: 'ready', boxId: 'BX-1', requirementId: 'R-1', dependencies: ['T-1'],
        touches: ['host/feature.js', 'host/a.js'], dispatchCount: 1, priority: 'P1',
        description: '按前置任务成果实现集成', acceptanceCriteria: ['集成验证通过'],
      },
      { id: 'T-3', title: '同需求另一任务', status: 'running', boxId: 'BX-2', requirementId: 'R-1' },
      { id: 'T-4', title: '其他需求任务', status: 'done', boxId: 'BX-1', requirementId: 'R-2' },
    ],
  }
}

test('T-30 派发提示：前置回报/同需求任务/相关账本上下文与重复冲突回报指引', () => {
  const project = baseProject()
  const task = project.tasks.find(item => item.id === 'T-2')
  const prompt = buildDispatchPrompt({ project, task, box: project.boxes[0], isRetry: false, isRework: false })

  // Original structure preserved using the T-42 work-package framing.
  for (const expected of ['【AI 协作工作台 · 任务派发】', '任务编号：T-2', '本次派发序号（attempt）：1', '工作包标题：要派发的集成任务', '所属工程：上下文工程（C:/workspace）', '协作框：实现协作框（BX-1）', '优先级：P1', '影响范围（touches）：host/feature.js、host/a.js', '交付目标与范围：', '按前置任务成果实现集成', '必要约束：', '验收口径：', '1. 集成验证通过', '依赖与必要上下文：', '协作方式与回报：', 'collab_report_task']) {
    assert.ok(prompt.includes(expected), `prompt missing work-package line: ${expected}`)
  }
  // T-42 work-package semantics: box plans its own implementation; one completion report; keep ledger/report fields.
  assert.ok(prompt.includes('内部实现由协作框自行规划，不要求按管家步骤执行；完成后一次回报（遇阻塞/需确认除外）'))
  assert.ok(prompt.includes('保留 summary/changedFiles/artifacts/decisions（及 tests/question）供账本与验收'))
  assert.ok(prompt.includes('范围与配置约束：'))
  assert.ok(!prompt.includes('执行要求：'), 'old task-step framing heading is replaced')
  assert.ok(!prompt.includes('任务描述：'), 'old task description heading is replaced by delivery goal/scope')

  // 1) Prerequisite report context (title/status + summary/changedFiles/decisions/interfaceChanges).
  assert.ok(prompt.includes('前置依赖：'))
  assert.ok(prompt.includes('- T-1「前置基础模块」（done）'))
  assert.ok(prompt.includes('  - 回报结论：完成基础模块'))
  assert.ok(prompt.includes('  - 改动文件：host/base.js、host/a.js'))
  assert.ok(prompt.includes('  - 关键决策：复用现有 helper；保持 API 稳定'))
  assert.ok(prompt.includes('  - 接口变更：新增 buildContext()'))

  // 2) Same-requirement sibling tasks: box + title + status; unrelated requirement excluded.
  assert.ok(prompt.includes('同需求其他任务：'))
  assert.ok(prompt.includes('- T-1「前置基础模块」（协作框：BX-1「实现协作框」）状态：done'))
  assert.ok(prompt.includes('- T-3「同需求另一任务」（协作框：BX-2「文档协作框」）状态：running'))
  assert.ok(!prompt.includes('其他需求任务'))

  // 3) Related ledger summary (touches = host/feature.js, host/a.js): ownership/handoff/completed + matched box context; unrelated box omitted.
  assert.ok(prompt.includes('相关账本摘要（与任务 touches 相关）：'))
  assert.ok(prompt.includes('- 文件归属：host/a.js（模块 core） — 协作框 BX-1「实现协作框」，任务 T-0，备注：基础实现已归属'))
  assert.ok(prompt.includes('- 交接点：host/a.js — 协作框 BX-1「实现协作框」交接给 BX-2（任务 T-0），备注：实现完成后交接文档'))
  assert.ok(prompt.includes('- 已完成任务：T-1「前置基础模块」 — 协作框 BX-1「实现协作框」，结论：完成基础模块，决策：复用既有 helper'))
  assert.ok(prompt.includes('- 已完成任务：T-9「接口契约」 — 协作框 BX-2「文档协作框」，结论：确认接口约定，决策：接口保持 v1'))
  assert.ok(prompt.includes('- 职责：实现核心模块与接口 — 协作框 BX-1「实现协作框」'))
  assert.ok(prompt.includes('- 决策：统一使用 helper — 协作框 BX-1「实现协作框」'))
  assert.ok(prompt.includes('- 决策：host/feature.js 接口冻结 — 协作框 BX-2「文档协作框」'))
  assert.ok(prompt.includes('- 未决问题：host/a.js 是否需要缓存？ — 协作框 BX-1「实现协作框」'))
  assert.ok(!prompt.includes('无关账本决策XYZ'))
  assert.ok(!prompt.includes('docs/unrelated.md'))

  // 4) Duplicate/conflict guidance uses existing outcome values only and asks for object + evidence.
  assert.match(prompt, /重复\/冲突|重复或冲突/)
  assert.match(prompt, /不要默默重复做/)
  assert.match(prompt, /outcome="needs_input" 或 "blocked"/)
  assert.match(prompt, /重复\/冲突对象/)
  assert.match(prompt, /依据/)
  assert.ok(prompt.includes('outcome="done" | "failed" | "blocked" | "needs_input"'), 'existing outcome list unchanged')
  assert.ok(!prompt.includes('outcome="duplicate"'), 'no new outcome value')

  // No accidental empty paragraph introduced by context sections.
  assert.equal(prompt.includes('\n\n\n'), false, 'prompt must not contain empty paragraphs')
})

test('T-30 派发提示：无前置/无同需求/无相关账本及缺省字段不出现空段落或空标签', () => {
  const project = {
    name: '缺省工程', workspaceDir: 'C:/p', config: { vcs: { enabled: false }, integrationBranch: 'steward/integration' },
    boxes: [{ id: 'BX-1', name: '实现框', responsibilities: '实现', ledger: { responsibilities: '实现', decisions: [{ text: '无关决策' }], fileOwnership: [{ path: 'other/file.js' }], completedTasks: [] } }],
    tasks: [{ id: 'T-1', title: '独立任务', status: 'running', boxId: 'BX-1', requirementId: 'R-1', dependencies: [], touches: [], description: 'd', acceptanceCriteria: ['a'] }],
  }
  const prompt = buildDispatchPrompt({ project, task: project.tasks[0], box: project.boxes[0] })
  assert.ok(prompt.includes('任务编号：T-1'))
  assert.ok(prompt.includes('交付目标与范围：'))
  assert.ok(prompt.includes('必要约束：'))
  assert.ok(prompt.includes('验收口径：'))
  assert.ok(prompt.includes('协作方式与回报：'))
  assert.ok(!prompt.includes('依赖与必要上下文：'))
  assert.ok(!prompt.includes('前置依赖：'))
  assert.ok(!prompt.includes('同需求其他任务：'))
  assert.ok(!prompt.includes('相关账本摘要'))
  assert.ok(!prompt.includes('回报结论：'))
  assert.ok(!prompt.includes('改动文件：'))
  assert.ok(!prompt.includes('关键决策：'))
  assert.ok(!prompt.includes('接口变更：'))
  assert.equal(prompt.includes('\n\n\n'), false, 'missing sections must not leave empty paragraphs')
  assert.match(prompt, /重复\/冲突|重复或冲突/)
  assert.match(prompt, /outcome="needs_input" 或 "blocked"/)

  // Pre-dependency without report/ledger output: keep title+status line only, no empty context labels.
  const withDep = {
    ...project,
    tasks: [
      { id: 'T-1', title: '前置无回报', status: 'running', boxId: 'BX-1', requirementId: 'R-1' },
      { id: 'T-2', title: '依赖任务', status: 'ready', boxId: 'BX-1', requirementId: 'R-1', dependencies: ['T-1'], touches: [], description: 'd', acceptanceCriteria: ['a'] },
    ],
  }
  const prompt2 = buildDispatchPrompt({ project: withDep, task: withDep.tasks[1], box: project.boxes[0] })
  assert.ok(prompt2.includes('- T-1「前置无回报」（running）'))
  assert.ok(!prompt2.includes('回报结论：'))
  assert.ok(!prompt2.includes('改动文件：'))
  assert.ok(!prompt2.includes('关键决策：'))
  assert.ok(!prompt2.includes('接口变更：'))
  assert.equal(prompt2.includes('\n\n\n'), false)

  // Touches present but no matching ledger entry and no siblings -> no ledger/sibling section.
  const withTouches = {
    ...project,
    tasks: [{ id: 'T-1', title: '独立任务', status: 'running', boxId: 'BX-1', requirementId: 'R-1', dependencies: [], touches: ['host/a.js'], description: 'd', acceptanceCriteria: ['a'] }],
  }
  const prompt3 = buildDispatchPrompt({ project: withTouches, task: withTouches.tasks[0], box: project.boxes[0] })
  assert.ok(!prompt3.includes('相关账本摘要'))
  assert.ok(!prompt3.includes('无关决策'))
  assert.equal(prompt3.includes('\n\n\n'), false)

  // Partial prerequisite report: emit only available fields (no empty field labels).
  const partial = {
    ...project,
    tasks: [
      { id: 'T-1', title: '仅部分回报', status: 'done', boxId: 'BX-1', requirementId: 'R-1', lastReport: { summary: '只有摘要和决策', decisions: ['D1'], changedFiles: [], interfaceChanges: [] } },
      { id: 'T-2', title: '依赖任务', status: 'ready', boxId: 'BX-1', requirementId: 'R-1', dependencies: ['T-1'], touches: [], description: 'd', acceptanceCriteria: ['a'] },
    ],
  }
  const prompt4 = buildDispatchPrompt({ project: partial, task: partial.tasks[1], box: project.boxes[0] })
  assert.ok(prompt4.includes('  - 回报结论：只有摘要和决策'))
  assert.ok(prompt4.includes('  - 关键决策：D1'))
  assert.ok(!prompt4.includes('改动文件：'))
  assert.ok(!prompt4.includes('接口变更：'))
  assert.equal(prompt4.includes('\n\n\n'), false)

  // Minimal project/task (legacy helper call without boxes/requirement/touches) must not crash.
  const minimal = buildDispatchPrompt({
    project: { name: 'P', workspaceDir: 'C:/p', config: { vcs: { enabled: true }, integrationBranch: 'steward/integration' }, tasks: [] },
    task: { id: 'T-1', title: '最小任务', dispatchCount: 1, priority: 'P0', description: 'd', acceptanceCriteria: ['a'], dependencies: [] },
    box: { id: 'BX-1', name: '框' },
  })
  assert.ok(minimal.includes('交付目标与范围：'))
  assert.ok(minimal.includes('协作方式与回报：'))
  assert.ok(!minimal.includes('依赖与必要上下文：'))
  assert.ok(!minimal.includes('前置依赖：'))
  assert.equal(minimal.includes('\n\n\n'), false)
})

test('T-30 派发提示：前置回报缺 decisions/interfaceChanges 时回退账本完成条目；账本摘要按 touches 过滤', () => {
  const project = baseProject()
  project.tasks[0].lastReport = { summary: '只有摘要', changedFiles: ['host/base.js'], outcome: 'done' }
  project.tasks[1].touches = ['host/feature.js']
  const prompt = buildDispatchPrompt({ project, task: project.tasks[1], box: project.boxes[0] })
  // lastReport has summary/changedFiles; decisions/interfaceChanges fall back to the box ledger completed entry.
  assert.ok(prompt.includes('  - 回报结论：只有摘要'))
  assert.ok(prompt.includes('  - 改动文件：host/base.js'))
  assert.ok(prompt.includes('  - 关键决策：复用既有 helper'), 'decisions fallback from ledger completed entry')
  assert.ok(prompt.includes('  - 接口变更：') === false, 'ledger completed entry has no interfaceChanges so label is omitted')
  // Only host/feature.js-related ledger lines remain; host/a.js-only entries are filtered out.
  assert.ok(prompt.includes('相关账本摘要（与任务 touches 相关）：'))
  assert.ok(prompt.includes('- 已完成任务：T-9「接口契约」 — 协作框 BX-2「文档协作框」'))
  assert.ok(prompt.includes('- 决策：host/feature.js 接口冻结 — 协作框 BX-2「文档协作框」'))
  assert.ok(!prompt.includes('文件归属：host/a.js'))
  assert.ok(!prompt.includes('交接点：host/a.js'))
  assert.ok(!prompt.includes('已完成任务：T-1「前置基础模块」'))
})

test('T-30 派发流程：真实 dispatch 的 T-2 提示包含前置回报、同需求其他任务、相关账本摘要与重复/冲突指引', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes, stewardSessionId } = await createProjectWithBoxes(env, ['A', 'B', 'C'])
  await env.engine.submitRequirement({ projectId, text: '派发上下文集成测试' })
  const { planId } = await env.engine.proposePlan({
    sessionId: stewardSessionId, requirementId: 'R-1', summary: '上下文派发方案',
    tasks: [
      planTask({ title: '基础模块', boxId: boxes[0].boxId, touches: ['host/base.js'] }),
      planTask({ title: '集成功能', boxId: boxes[1].boxId, dependencies: [1], touches: ['host/feature.js'] }),
      planTask({ title: '文档整理', boxId: boxes[2].boxId, touches: ['docs/readme.md'] }),
    ],
  })
  await env.engine.confirmPlan({ projectId, planId })
  let project = env.engine.getProject(projectId)
  // T-1 (box A) and T-3 (box C) dispatch immediately; T-2 (box B) waits for T-1.
  assert.equal(project.tasks.find(task => task.id === 'T-1').status, 'running')
  assert.equal(project.tasks.find(task => task.id === 'T-3').status, 'running')
  assert.equal(project.tasks.find(task => task.id === 'T-2').status, 'todo')

  // Put a touch-related ledger entry in another box after plan confirmation (so T-29 confirm gate is not involved).
  await env.engine.updateBoxLedger({
    projectId, boxId: boxes[2].boxId, source: 'test',
    patch: {
      fileOwnership: [{ path: 'host/feature.js', module: 'feature', taskId: 'T-9', note: '接口契约归属' }],
      decisions: [{ text: '接口契约 v1 已冻结' }],
    },
  })
  await env.engine.report({
    sessionId: boxes[0].sessionId, taskId: 'T-1', attempt: 1, outcome: 'done',
    summary: '基础模块完成', changedFiles: ['host/base.js'], decisions: ['复用现有 helper'], interfaceChanges: ['导出基础接口'],
  })
  await env.engine.acceptTask({ projectId, taskId: 'T-1' })
  project = env.engine.getProject(projectId)
  assert.equal(project.tasks.find(task => task.id === 'T-2').status, 'running', 'T-1 验收后 T-2 自动派发')

  const dispatch = env.dispatches.filter(entry => entry.role === 'box' && entry.sessionId === boxes[1].sessionId && entry.prompt.includes('任务编号：T-2'))
  assert.equal(dispatch.length, 1, 'T-2 dispatched exactly once to box B')
  const prompt = dispatch[0].prompt
  // Original structure and new context are both delivered by the real dispatch path.
  assert.ok(prompt.includes('【AI 协作工作台 · 任务派发】'))
  assert.ok(prompt.includes('任务编号：T-2'))
  assert.ok(prompt.includes('协作框：B（BX-2）'))
  assert.ok(prompt.includes('- T-1「基础模块」（done）'))
  assert.ok(prompt.includes('  - 回报结论：基础模块完成'))
  assert.ok(prompt.includes('  - 改动文件：host/base.js'))
  assert.ok(prompt.includes('  - 关键决策：复用现有 helper'))
  assert.ok(prompt.includes('  - 接口变更：导出基础接口'))
  assert.ok(prompt.includes('同需求其他任务：'))
  assert.ok(prompt.includes('- T-1「基础模块」（协作框：BX-1「A」）状态：done'))
  assert.ok(prompt.includes('- T-3「文档整理」（协作框：BX-3「C」）状态：running'))
  assert.ok(prompt.includes('相关账本摘要（与任务 touches 相关）：'))
  assert.ok(prompt.includes('- 文件归属：host/feature.js（模块 feature） — 协作框 BX-3「C」，任务 T-9，备注：接口契约归属'))
  assert.ok(prompt.includes('- 决策：接口契约 v1 已冻结 — 协作框 BX-3「C」'))
  assert.match(prompt, /不要默默重复做/)
  assert.match(prompt, /outcome="needs_input" 或 "blocked"/)
  assert.match(prompt, /重复\/冲突对象/)
  assert.match(prompt, /依据/)
  assert.ok(prompt.includes('collab_report_task'))
})
