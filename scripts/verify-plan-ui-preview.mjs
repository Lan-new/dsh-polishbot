#!/usr/bin/env node
/**
 * T-19 UI regression for the pending-plan editor, using the real PlanEditor
 * component from client/main.jsx and the real client/styles.js CSS, bundled
 * with esbuild and rendered by headless Edge (component-level preview; NOT the
 * running DSH workbench).
 *
 * Verifies in a real browser DOM:
 *  - long titles / empty optional fields / many deps / many tasks / narrow width
 *    have no horizontal overflow, clipping or overlapping task cards;
 *  - multiple pending plans are distinguishable and do not overlap;
 *  - edit/save/add/confirm/discard callbacks receive the same actions and
 *    payload shape as before; expand-all toggles do not call the backend.
 *
 * Prerequisites (this machine): DSH checkout with React 18 / react-dom 18 in
 * node_modules/.pnpm (DSH_CHECKOUT, default D:/dsh-0.2.2-rc.5) and msedge.exe.
 * Set EDGE_PATH / DSH_CHECKOUT / ESBUILD_MODULE to override.
 * Output: prints PASS/FAIL lines, writes docs/evidence/t19/ui-preview-report.json
 * and raw screenshots under docs/evidence/t19/raw/.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = path.resolve(import.meta.dirname, '..')
const require = createRequire(import.meta.url)
const dshRoot = process.env.DSH_CHECKOUT || 'D:/dsh-0.2.2-rc.5'
const edgePath = process.env.EDGE_PATH || (fs.existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe') ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : 'C:/Program Files/Microsoft/Edge/Application/msedge.exe')
const evidenceDir = path.join(root, 'docs/evidence/t19')
const rawDir = path.join(evidenceDir, 'raw')
fs.mkdirSync(rawDir, { recursive: true })

function fail(message) { console.error(`FAIL: ${message}`); process.exitCode = 1 }

async function loadEsbuild() {
  const candidates = []
  if (process.env.ESBUILD_MODULE) candidates.push(process.env.ESBUILD_MODULE)
  try { candidates.push(require.resolve('esbuild')) } catch { /* not local */ }
  candidates.push(path.join(dshRoot, 'node_modules/esbuild/lib/main.js'))
  const pnpm = path.join(dshRoot, 'node_modules/.pnpm')
  if (fs.existsSync(pnpm)) {
    for (const name of fs.readdirSync(pnpm).filter(n => n.startsWith('esbuild@'))) candidates.push(path.join(pnpm, name, 'node_modules/esbuild/lib/main.js'))
  }
  for (const candidate of candidates) {
    try {
      const mod = await import(pathToFileURL(candidate).href)
      const build = mod.build ? mod : mod.default
      if (build && typeof build.build === 'function') return build
    } catch { /* try next */ }
  }
  throw new Error('esbuild not found (set ESBUILD_MODULE)')
}

function findPnpmPackage(prefix, predicate = () => true) {
  const pnpm = path.join(dshRoot, 'node_modules/.pnpm')
  for (const name of fs.readdirSync(pnpm).filter(n => n.startsWith(prefix) && predicate(n))) {
    const pkg = path.join(pnpm, name, 'node_modules', prefix.replace(/@.*$/, ''))
    if (fs.existsSync(pkg)) return pkg
  }
  throw new Error(`package ${prefix} not found under ${pnpm}`)
}

const esbuild = await loadEsbuild()
const reactDir = path.dirname(findPnpmPackage('react@'))
const reactDomPkg = path.join(findPnpmPackage('react-dom@'), '')
const reactDomDir = path.dirname(reactDomPkg)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t19-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { PlanEditor } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}
import { CSS } from ${JSON.stringify(path.join(root, 'client/styles.js').replace(/\\/g, '/'))}

const boxes = [
  { id: 'BX-1', name: '工程实现协作框', stewardControllable: true },
  { id: 'BX-2', name: '文档与验收材料整理协作框（名称较长用于验证标签换行与省略）', stewardControllable: true },
  { id: 'BX-3', name: '未授权协作框', stewardControllable: false },
  { id: 'BX-4', name: '已解绑协作框', stewardControllable: true, unboundAt: '2026-12-20T00:00:00.000Z' },
]
const requirements = [
  { id: 'R-7', title: '任务板任务信息层级优化（待确认方案的任务卡更易扫读）' },
  { id: 'R-8', title: '超长需求标题：用于验证待确认方案头部在窄窗口与长标题下不遮挡、不串行的界面信息层级回归测试需求（第二版）' },
]
const longTitle1 = '实现超长标题任务：在任务 worktree 中完成核心计算、边界输入校验、错误提示、日志记录与单元测试覆盖，并补充可复现的验收说明文档'
const normalPlan = {
  id: 'PL-9', requirementId: 'R-7', status: 'pending',
  summary: '分工为四个工作包：每个协作框一个完整工作包——先定核心实现、文档、界面联调与发布前回归的分工与交接顺序；内部实现由各协作框自行规划，确认前只是草稿。',
  updatedAt: '2026-12-25T11:50:00.000Z',
  tasks: [
    { key: 'pt-1', title: '实现计算器核心模块与单元测试', description: '在任务 worktree 的 src/calculator.js 中以 CommonJS 导出 add 与 multiply 两个函数；在 test/calculator.test.js 中补充边界用例（0、负数、小数、超大数）并确保 node --test 全部通过。这里特意写一段很长的描述用于验证三级信息默认两行限行、可点击展开与收起的效果。', acceptanceCriteria: ['src/calculator.js 通过 CommonJS（module.exports）导出 add 与 multiply 两个函数', 'test/calculator.test.js 覆盖 0、负数、小数与超大数输入', 'node --test 全部通过且无跳过用例', '无新增运行时依赖'], boxId: 'BX-1', priority: 'P0', dependsOn: [], tags: ['代码', '测试'], touches: ['src/calculator.js', 'test/calculator.test.js'], deadline: '2026-12-28', milestone: 'v0.1' },
    { key: 'pt-2', title: '补充 README 使用说明与示例', description: '在任务 worktree 的 README.md 中补充计算器模块的使用说明，包含 add 与 multiply 的引入方式、参数与返回值说明，并给出至少一个可运行的示例。', acceptanceCriteria: ['README.md 包含 add 与 multiply 的引入方式、参数与返回值说明', '附带至少一个可运行示例'], boxId: 'BX-2', priority: 'P1', dependsOn: ['pt-1'], tags: ['文档'], deadline: '2026-12-30', milestone: 'v0.1' },
    { key: 'pt-3', title: '界面联调与交互验证（含长标题以验证两行截断与边界清晰度）', description: '联调命令行入口并验证交互提示、错误处理与退出码。', acceptanceCriteria: ['命令行入口可运行并输出正确结果', '非法输入返回非零退出码并给出清晰提示', '交互流程无阻塞'], boxId: 'BX-3', priority: 'P2', dependsOn: ['pt-1', 'pt-2'], tags: ['前端'], deadline: '2027-01-05', milestone: 'v0.2' },
    { key: 'pt-4', title: '发布前回归与验收材料整理', description: '', acceptanceCriteria: ['回归记录与验收材料归档'], boxId: 'BX-1', priority: 'P3', dependsOn: ['pt-3'], tags: [], deadline: '2027-01-08', milestone: '' },
  ],
}
const secondPlan = {
  id: 'PL-8', requirementId: 'R-8', status: 'pending',
  summary: '第二条待确认方案：为演示多个待确认方案并列区分（需求编号/标题/任务数/摘要/总览各自独立）而生成。',
  updatedAt: '2026-12-25T11:52:00.000Z',
  tasks: [
    { key: 'pt-1', title: '第二个需求的任务一：准备测试数据与可清理环境', description: '确保回归验证使用临时工程/可清理数据，不影响正式任务。', acceptanceCriteria: ['使用独立临时工程或可清理测试数据', '正式任务不被修改'], boxId: 'BX-1', priority: 'P1', dependsOn: [], tags: ['测试'], deadline: '2026-12-29', milestone: 'M-回归' },
    { key: 'pt-2', title: '第二个需求的任务二：整理验收步骤与截图', description: '', acceptanceCriteria: ['验收步骤可复现', '截图留档'], boxId: 'BX-2', priority: 'P2', dependsOn: ['pt-1'], tags: [], deadline: null, milestone: null },
  ],
}
const overlapPlan = {
  id: 'PL-11', requirementId: 'R-7', status: 'pending',
  summary: '重叠校验界面：内部影响范围重叠 + 历史/账本可能重复；勾选允许后方可确认。',
  updatedAt: '2026-12-26T04:20:00.000Z',
  overlapCheck: {
    internal: [{
      touch: 'host/shared.js',
      tasks: [
        { kind: 'plan', key: 'pt-1', label: '#pt-1', title: '任务甲', boxId: 'BX-1', boxName: '工程实现协作框' },
        { kind: 'plan', key: 'pt-2', label: '#pt-2', title: '任务乙', boxId: 'BX-2', boxName: '文档与验收材料整理协作框' },
      ],
      message: '#pt-1「任务甲」（BX-1「工程实现协作框」）与 #pt-2「任务乙」（BX-2「文档与验收材料整理协作框」）均影响 host/shared.js，存在任务/协作框影响范围重叠',
    }],
    external: [{
      touch: 'host/history.js', kind: 'history',
      task: { kind: 'plan', key: 'pt-1', label: '#pt-1', title: '任务甲', boxId: 'BX-1', boxName: '工程实现协作框' },
      reference: { taskId: 'T-2', title: '历史已合入任务', boxId: 'BX-1', boxName: '工程实现协作框', file: 'host/history.js' },
      message: '可能重复，先看账本：#pt-1「任务甲」影响 host/history.js，与历史已合入任务 T-2「历史已合入任务」（BX-1「工程实现协作框」）的改动文件 host/history.js 重叠',
    }],
    needsAllowOverlap: true,
    needsAllowDuplicate: true,
  },
  tasks: [
    { key: 'pt-1', title: '任务甲', description: '改共享模块', acceptanceCriteria: ['a1'], boxId: 'BX-1', priority: 'P1', dependsOn: [], tags: [], touches: ['host/shared.js', 'host/history.js'], deadline: null, milestone: null },
    { key: 'pt-2', title: '任务乙', description: '也改共享模块', acceptanceCriteria: ['a2'], boxId: 'BX-2', priority: 'P1', dependsOn: [], tags: [], touches: ['host/shared.js'], deadline: null, milestone: null },
  ],
}
const alignmentPlan = {
  id: 'PL-12', requirementId: 'R-7', status: 'pending',
  summary: '开工前账本对齐：展示已有工作、文件归属、去重说明与重叠提示，全部来自真实匹配数据。',
  updatedAt: '2026-12-26T04:40:00.000Z',
  alignment: {
    ledgerMatches: [
      { kind: 'history', taskId: 'T-1', title: '历史基础任务', summary: '完成历史基础任务', boxId: 'BX-1', boxName: '工程实现协作框', files: ['host/a.js'], ledgerRef: 'history:T-1' },
      { kind: 'ledger', taskId: 'T-7', title: '接口实现', summary: '接口已完成', boxId: 'BX-2', boxName: '文档与验收材料整理协作框（名称较长用于验证标签换行与省略）', files: ['host/feature.js'], ledgerRef: 'ledger:BX-2:completedTasks:T-7' },
    ],
    fileOwnership: [
      { boxId: 'BX-2', boxName: '文档与验收材料整理协作框（名称较长用于验证标签换行与省略）', taskId: 'T-9', path: 'host/feature.js', module: 'feature', files: ['host/feature.js'], note: '接口归属', ledgerRef: 'ledger:BX-2:fileOwnership:host/feature.js' },
      { boxId: 'BX-1', boxName: '工程实现协作框', taskId: 'T-0', path: 'host/own.js', module: 'own', files: ['host/own.js'], note: '本框归属', ledgerRef: 'ledger:BX-1:fileOwnership:host/own.js' },
    ],
    dedupeNotes: [
      { kind: 'history-overlap', requiresAck: true, message: '可能重复，先看账本：#pt-1「实现功能」影响 host/a.js，与历史已合入任务 T-1「历史基础任务」的改动文件 host/a.js 重叠', ledgerRef: 'history:T-1:host/a.js' },
      { kind: 'same-box-ledger', requiresAck: false, message: '#pt-1「实现功能」影响 host/own.js，与同框协作框 BX-1「工程实现协作框」账本中登记的文件 host/own.js（任务 T-0）相同；请先查看账本确认是否重复', ledgerRef: 'ledger:BX-1:fileOwnership:host/own.js' },
    ],
    overlaps: [
      { kind: 'task-history', files: ['host/a.js'], taskKeys: ['pt-1'], taskLabels: ['#pt-1'], otherTaskId: 'T-1', boxId: 'BX-1', ledgerRef: 'history:T-1:host/a.js', message: '可能重复，先看账本：T-1 host/a.js', requiresAck: true },
      { kind: 'task-ledger', files: ['host/feature.js'], taskKeys: ['pt-1'], taskLabels: ['#pt-1'], otherTaskId: 'T-9', boxId: 'BX-2', ledgerRef: 'ledger:BX-2:fileOwnership:host/feature.js:T-9', message: '可能重复，先看账本：BX-2 T-9 host/feature.js', requiresAck: true },
    ],
  },
  overlapCheck: {
    internal: [],
    external: [{
      touch: 'host/a.js', kind: 'history',
      task: { kind: 'plan', key: 'pt-1', label: '#pt-1', title: '实现功能', boxId: 'BX-1', boxName: '工程实现协作框' },
      reference: { taskId: 'T-1', title: '历史基础任务', boxId: 'BX-1', boxName: '工程实现协作框', file: 'host/a.js' },
      message: '可能重复，先看账本：#pt-1「实现功能」影响 host/a.js，与历史已合入任务 T-1「历史基础任务」（BX-1「工程实现协作框」）的改动文件 host/a.js 重叠',
    }],
    needsAllowOverlap: false,
    needsAllowDuplicate: true,
  },
  tasks: [
    { key: 'pt-1', title: '实现功能', description: '改共享文件', acceptanceCriteria: ['a1'], boxId: 'BX-1', priority: 'P1', dependsOn: [], tags: [], touches: ['host/feature.js', 'host/a.js', 'host/own.js'], deadline: null, milestone: null },
    { key: 'pt-2', title: '写文档', description: '只改文档', acceptanceCriteria: ['a2'], boxId: 'BX-2', priority: 'P2', dependsOn: [], tags: [], touches: [], deadline: null, milestone: null },
  ],
}
const stressTasks = [
  { key: 'pt-1', title: longTitle1, description: '超长描述：' + '在任务 worktree 中完成核心计算、边界输入校验、错误提示、日志记录与单元测试覆盖并补充可复现的验收说明文档。'.repeat(4) + '无空格链接 https://example.test/very/long/path/without/any/spaces/' + 'x'.repeat(80), acceptanceCriteria: ['验收标准一：' + '很长很长的验收标准用于验证多条验收标准展开后逐条换行且不横向溢出'.repeat(2), '第二条：覆盖 0、负数、小数与超大数输入', '第三条：node --test 全部通过且无跳过用例', '第四条：无新增运行时依赖'], boxId: 'BX-1', priority: 'P0', dependsOn: [], tags: ['核心', '需要较长的标签名称校验', 'test'], deadline: '2026-12-28', milestone: 'v0.1-里程碑名称很长用于验证换行与省略' },
  { key: 'pt-2', title: '更新 README 使用说明与可复现示例（无截止日、无里程碑、无标签）', description: '', acceptanceCriteria: ['README 含 add 与 multiply 的示例与参数说明', '示例可直接运行'], boxId: 'BX-2', priority: 'P1', dependsOn: ['pt-1'], tags: [], deadline: null, milestone: null },
  { key: 'pt-3', title: 'title_without_spaces_' + 'x'.repeat(70), description: '超长无空格字符串：' + 'A'.repeat(140), acceptanceCriteria: [], boxId: 'BX-404', priority: 'P2', dependsOn: ['pt-1', 'pt-2'], tags: [], deadline: null, milestone: null },
  { key: 'pt-4', title: '未授权协作框任务（空描述、无截止日/里程碑/标签）', description: '', acceptanceCriteria: ['界面联调通过'], boxId: 'BX-3', priority: 'P3', dependsOn: ['pt-1', 'pt-2', 'pt-3'], tags: [], deadline: null, milestone: null },
  { key: 'pt-5', title: '多依赖任务五（依赖 1-4）', description: '依赖较多用于验证二级标签自动换行与不遮挡。', acceptanceCriteria: ['依赖标签完整显示', '无横向溢出'], boxId: 'BX-1', priority: 'P1', dependsOn: ['pt-1', 'pt-2', 'pt-3', 'pt-4'], tags: ['集成'], deadline: '2027-01-05', milestone: 'v0.2' },
  { key: 'pt-6', title: '多依赖任务六（依赖 1-5）', description: '', acceptanceCriteria: ['任务六验收一', '任务六验收二'], boxId: 'BX-2', priority: 'P2', dependsOn: ['pt-1', 'pt-2', 'pt-3', 'pt-4', 'pt-5'], tags: [], deadline: null, milestone: null },
  { key: 'pt-7', title: '多依赖任务七（依赖 1-6）', description: '第七个任务的长描述：' + '用于验证长任务列表下任务卡之间边界清晰、可扫读且无重叠。'.repeat(3), acceptanceCriteria: ['任务七验收一'], boxId: 'BX-1', priority: 'P0', dependsOn: ['pt-1', 'pt-2', 'pt-3', 'pt-4', 'pt-5', 'pt-6'], tags: ['回归'], deadline: '2027-01-10', milestone: 'v0.3' },
  { key: 'pt-8', title: '多依赖任务八（依赖 1-7）', description: '', acceptanceCriteria: [], boxId: 'BX-2', priority: 'P1', dependsOn: ['pt-1', 'pt-2', 'pt-3', 'pt-4', 'pt-5', 'pt-6', 'pt-7'], tags: [], deadline: null, milestone: null },
  { key: 'pt-9', title: '多依赖任务九（依赖 1-8）', description: '任务九描述。', acceptanceCriteria: ['任务九验收一', '任务九验收二'], boxId: 'BX-4', priority: 'P2', dependsOn: ['pt-1', 'pt-2', 'pt-3', 'pt-4', 'pt-5', 'pt-6', 'pt-7', 'pt-8'], tags: [], deadline: null, milestone: null },
  { key: 'pt-10', title: '多依赖任务十（依赖 1-9，空可选字段）', description: '', acceptanceCriteria: ['最终验收归档'], boxId: 'BX-2', priority: 'P3', dependsOn: ['pt-1', 'pt-2', 'pt-3', 'pt-4', 'pt-5', 'pt-6', 'pt-7', 'pt-8', 'pt-9'], tags: [], deadline: null, milestone: null },
]
const stressPlan = { id: 'PL-10', requirementId: 'R-8', status: 'pending', summary: '分工为十个工作包：覆盖超长标题、长英文无空格串、空截止日/里程碑/标签、零条验收标准、缺失与未授权协作框、单任务多依赖（最多 9 个依赖）与长依赖标题等边界；每个协作框一个完整工作包，请确认后开始。', updatedAt: '2026-12-25T11:55:00.000Z', tasks: stressTasks }
const milestones = [
  { id: 'M-1', name: 'v0.1', description: '', dueDate: null, startAt: null, autonomyStoppedAt: null, offPeak: false },
  { id: 'M-2', name: 'v0.2', description: '', dueDate: null, startAt: null, autonomyStoppedAt: null, offPeak: false },
  { id: 'M-3', name: 'v0.3', description: '', dueDate: null, startAt: null, autonomyStoppedAt: null, offPeak: false },
  { id: 'M-4', name: 'v0.1-里程碑名称很长用于验证换行与省略', description: '', dueDate: null, startAt: null, autonomyStoppedAt: null, offPeak: false },
  { id: 'M-5', name: 'M-回归', description: '', dueDate: null, startAt: null, autonomyStoppedAt: null, offPeak: false },
]
const project = { id: 'P-9', name: '示例工程', boxes, requirements, milestones, config: { gates: { startConfirmMode: 'batch' } } }
const params = new URLSearchParams(location.search)
const mode = params.get('mode') || 'overview'
const width = mode === 'narrow' ? 300 : 376
const calls = []
const toasts = []
const run = async (action, payload, opts) => {
  calls.push({ action, payload, label: opts?.label || '' })
  if (mode === 'overlap' && action === 'checkPlanOverlap') return overlapPlan.overlapCheck
  return { ok: true }
}
const showToast = (message, kind) => { toasts.push({ message, kind: kind || '' }) }
window.__t19 = { mode, width, calls, toasts }
function Plans() {
  if (mode === 'multi') return React.createElement(React.Fragment, null,
    React.createElement(PlanEditor, { plan: secondPlan, project, run, showToast }),
    React.createElement(PlanEditor, { plan: normalPlan, project, run, showToast }),
  )
  const plan = mode === 'alignment' ? alignmentPlan : mode === 'overlap' ? overlapPlan : (mode === 'stress' || mode === 'narrow') ? stressPlan : normalPlan
  return React.createElement(PlanEditor, { plan, project, run, showToast })
}
function App() {
  return React.createElement('div', { id: 't19-wrap', style: { padding: 14, width: width + 28, boxSizing: 'border-box', background: '#111317', color: '#e6e6e6' } },
    React.createElement('style', null, 'html,body{margin:0;padding:0;background:#111317;color:#e6e6e6;font-family:"Microsoft YaHei",system-ui,sans-serif}.cw-root{font-family:"Microsoft YaHei",system-ui,sans-serif}'),
    React.createElement('style', null, CSS),
    React.createElement('div', { className: 'cw-dialog', style: { width, height: 'auto', maxWidth: 'none', flex: 'none', borderLeft: 'none', background: 'transparent', position: 'static' } },
      React.createElement('div', { className: 'cw-dialog-scroll', style: { overflow: 'visible', padding: 0 } },
        React.createElement('div', { className: 'cw-root', style: { height: 'auto', overflow: 'visible', background: '#1b1d21', color: '#e6e6e6' } },
          React.createElement(Plans),
        ),
      ),
    ),
  )
}
createRoot(document.getElementById('root')).render(React.createElement(App))
`
fs.writeFileSync(path.join(tmp, 'entry.jsx'), entry, 'utf8')
const built = await esbuild.build({
  entryPoints: [path.join(tmp, 'entry.jsx')],
  absWorkingDir: tmp,
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths: [reactDir, reactDomDir],
  logLevel: 'silent',
})
fs.writeFileSync(path.join(tmp, 'bundle.js'), built.outputFiles[0].text, 'utf8')

const pageScript = `
const params = new URLSearchParams(location.search)
const mode = params.get('mode') || 'overview'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const setNative = (el, value) => {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
  setter.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
const buttonByText = (scope, text) => [...scope.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g, ' ').trim().includes(text))
const measure = () => {
  const out = { docScrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, plans: [], actionsOverlap: [] }
  for (const plan of document.querySelectorAll('.cw-plan')) {
    const pr = plan.getBoundingClientRect()
    const overflow = []
    for (const el of plan.querySelectorAll('*')) {
      if (el.tagName === 'STYLE' || el.closest('style')) continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) continue
      if (r.left < pr.left - 1 || r.right > pr.right + 1) overflow.push({ tag: el.tagName, cls: String(el.className || '').slice(0, 48), left: Math.round(r.left - pr.left), right: Math.round(r.right - pr.left) })
    }
    const cards = [...plan.querySelectorAll('.cw-plan-task-overview')].map(card => {
      const r = card.getBoundingClientRect()
      const titleEl = card.querySelector('.cw-plan-task-title')
      const descEl = card.querySelector('.cw-plan-desc')
      return {
        top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right),
        seq: card.querySelector('.cw-plan-seq')?.textContent || '',
        title: titleEl?.textContent || '',
        titleAttr: titleEl?.getAttribute('title') || '',
        titleLines: titleEl ? Math.round(titleEl.getBoundingClientRect().height / (parseFloat(getComputedStyle(titleEl).lineHeight) || 19)) : 0,
        descText: descEl?.textContent || '',
        descOpen: Boolean(descEl?.classList.contains('open')),
        criteriaText: card.querySelector('.cw-plan-criteria-toggle, .cw-plan-criteria-empty')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
        criteriaItems: card.querySelectorAll('.cw-plan-criteria-list li').length,
        l2: [...card.querySelectorAll('.cw-plan-l2-tag')].map(x => ({ text: x.textContent.trim(), title: x.getAttribute('title') || '', cls: x.className })),
        touches: [...card.querySelectorAll('.cw-plan-touches .cw-touch')].map(x => x.textContent.trim()),
        touchRows: card.querySelectorAll('.cw-plan-touches').length,
      }
    })
    const overlaps = []
    for (let i = 1; i < cards.length; i += 1) if (cards[i].top < cards[i - 1].bottom - 1) overlaps.push([i - 1, i])
    const action = plan.querySelector('.cw-plan-actions')
    const ar = action?.getBoundingClientRect()
    out.plans.push({
      id: plan.id || plan.getAttribute('data-plan-id') || '',
      req: plan.querySelector('.cw-plan-req-id')?.textContent?.trim() || '',
      reqTitle: plan.querySelector('.cw-plan-req-title')?.textContent || '',
      planHead: [...plan.querySelectorAll('.cw-plan-head > *')].map(x => x.textContent.trim()).join(' '),
      width: Math.round(pr.width), height: Math.round(pr.height), scrollWidth: plan.scrollWidth, clientWidth: plan.clientWidth,
      top: Math.round(pr.top), bottom: Math.round(pr.bottom),
      overflow, overlaps, cards,
      actionInside: ar ? ar.left >= pr.left - 1 && ar.right <= pr.right + 1 : null,
      actionOverflow: action ? action.scrollWidth > action.clientWidth + 1 : null,
      buttons: action ? [...action.querySelectorAll('button')].map(b => b.textContent.trim()) : [],
      inputs: plan.querySelectorAll('input, textarea, select').length,
      alignmentBox: Boolean(plan.querySelector('.cw-alignment')),
    })
  }
  const bars = [...document.querySelectorAll('.cw-plan-actions')].map(x => x.getBoundingClientRect())
  for (let i = 1; i < bars.length; i += 1) {
    if (bars[i].top < bars[i - 1].bottom - 1 && bars[i].left < bars[i - 1].right - 1 && bars[i].right > bars[i - 1].left + 1) out.actionsOverlap.push([i - 1, i])
  }
  return out
}
async function run() {
  const result = { mode, width: window.__t19.width }
  if (mode === 'interaction') {
    const planEl = document.querySelector('.cw-plan')
    const toggleAll = planEl.querySelector('.cw-plan-toggle-all')
    result.toggleBefore = { descOpen: planEl.querySelectorAll('.cw-plan-desc.open').length, criteriaLists: planEl.querySelectorAll('.cw-plan-criteria-list').length }
    if (toggleAll) toggleAll.click(); await sleep(120)
    result.toggleExpanded = { descOpen: planEl.querySelectorAll('.cw-plan-desc.open').length, criteriaLists: planEl.querySelectorAll('.cw-plan-criteria-list').length, allBtn: planEl.querySelector('.cw-plan-toggle-all')?.textContent?.trim() }
    if (planEl.querySelector('.cw-plan-toggle-all')) planEl.querySelector('.cw-plan-toggle-all').click(); await sleep(120)
    result.toggleCollapsed = { descOpen: planEl.querySelectorAll('.cw-plan-desc.open').length, criteriaLists: planEl.querySelectorAll('.cw-plan-criteria-list').length }
    const firstCriteria = planEl.querySelector('.cw-plan-criteria-toggle')
    if (firstCriteria) firstCriteria.click(); await sleep(100)
    result.singleExpand = { criteriaLists: planEl.querySelectorAll('.cw-plan-criteria-list').length, items: planEl.querySelectorAll('.cw-plan-criteria-list li').length }
    result.callsAfterToggles = window.__t19.calls.length

    buttonByText(planEl.querySelector('.cw-plan-actions'), '编辑方案')?.click(); await sleep(150)
    result.edit = { inputs: planEl.querySelectorAll('input, textarea, select').length, buttons: [...planEl.querySelectorAll('.cw-plan-actions button')].map(b => b.textContent.trim()) }
    const summaryInput = planEl.querySelector('.cw-plan-header input.cw-input')
    setNative(summaryInput, '已修改的分工摘要（交互回归）')
    const titleInput = planEl.querySelector('.cw-plan-task input[placeholder="工作包标题 *"]')
    setNative(titleInput, '已修改的任务标题（交互回归）')
    const criteriaArea = planEl.querySelector('.cw-plan-task textarea[placeholder^="验收标准"]')
    setNative(criteriaArea, criteriaArea.value + '\\n交互新增验收标准')
    await sleep(80)
    buttonByText(planEl.querySelector('.cw-plan-actions'), '保存修改')?.click(); await sleep(180)
    result.callsAfterSave = window.__t19.calls.length
    buttonByText(planEl.querySelector('.cw-plan-actions'), '添加工作包')?.click(); await sleep(120)
    result.taskCountAfterAdd = planEl.querySelectorAll('.cw-plan-task').length
    buttonByText(planEl.querySelector('.cw-plan-actions'), '确认并开始')?.click(); await sleep(180)
    result.callsAfterConfirm = window.__t19.calls.length
    buttonByText(planEl.querySelector('.cw-plan-actions'), '放弃')?.click(); await sleep(180)
    result.callsAfterDiscard = window.__t19.calls.length
    result.calls = window.__t19.calls
    result.toasts = window.__t19.toasts
  } else if (mode === 'edit') {
    buttonByText(document.querySelector('.cw-plan-actions'), '编辑方案')?.click(); await sleep(200)
    const m = measure()
    m.edit = { inputs: document.querySelectorAll('.cw-plan input, .cw-plan textarea, .cw-plan select').length, dateWidths: [...document.querySelectorAll('.cw-plan input[type="date"]')].map(el => Math.round(el.getBoundingClientRect().width)), buttons: [...document.querySelectorAll('.cw-plan-actions button')].map(b => b.textContent.trim()) }
    result.layout = m
  } else if (mode === 'alignment') {
    const box = document.querySelector('.cw-alignment')
    result.alignment = {
      present: Boolean(box),
      head: document.querySelector('.cw-alignment-head')?.textContent?.trim() || '',
      titles: [...document.querySelectorAll('.cw-alignment-title')].map(x => x.textContent.trim()),
      text: box?.textContent?.replace(/\\s+/g, ' ').trim() || '',
      items: [...document.querySelectorAll('.cw-alignment-list li')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()),
      touchCount: document.querySelectorAll('.cw-plan-touches .cw-touch').length,
      overlapBox: Boolean(document.querySelector('.cw-overlap-box')),
      overlapText: document.querySelector('.cw-overlap-box')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
    }
    result.layout = measure()
  } else if (mode === 'overlap') {
    const box = document.querySelector('.cw-overlap-box')
    const confirmBtn = buttonByText(document.querySelector('.cw-plan-actions'), '确认并开始')
    const boxes = [...(box?.querySelectorAll('input[type="checkbox"]') || [])]
    const before = {
      present: Boolean(box), text: box?.textContent?.replace(/\\s+/g, ' ').trim() || '',
      titles: [...document.querySelectorAll('.cw-overlap-title')].map(x => x.textContent.trim()),
      checkLabels: boxes.map(cb => cb.parentElement?.textContent?.replace(/\\s+/g, ' ').trim() || ''),
      disabled: confirmBtn?.disabled === true,
    }
    for (const cb of boxes) { cb.click(); await sleep(80) }
    const after = { disabled: confirmBtn?.disabled === true }
    confirmBtn?.click(); await sleep(220)
    result.overlap = { before, after, calls: window.__t19.calls, toasts: window.__t19.toasts }
    result.layout = measure()
  } else {
    if (params.get('expand') === 'all') { document.querySelector('.cw-plan-toggle-all')?.click(); await sleep(180) }
    result.layout = measure()
  }
  const pre = document.getElementById('t19-result')
  pre.textContent = JSON.stringify(result)
  document.title = 'T19_DONE'
}
window.addEventListener('load', () => setTimeout(() => { run().catch(error => { const pre = document.getElementById('t19-result'); if (pre) pre.textContent = JSON.stringify({ error: String(error && error.stack || error) }); document.title = 'T19_DONE' }) }, 350))
`
fs.writeFileSync(path.join(tmp, 'page.js'), pageScript, 'utf8')

function htmlFor(query, title) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title></head><body><div id="root"></div><pre id="t19-result" style="display:none"></pre><script src="bundle.js"></script><script>${pageScript}</script></body></html>`
}

function runEdge(htmlFile, { dump = false, screenshot = '', windowSize = '560,2000', budget = 8000, query = '' } = {}) {
  const profile = path.join(tmp, `profile-${Math.random().toString(36).slice(2)}`)
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox', `--user-data-dir=${profile}`, `--window-size=${windowSize}`, `--virtual-time-budget=${budget}`]
  if (dump) args.push('--dump-dom')
  if (screenshot) args.push(`--screenshot=${screenshot}`)
  args.push(pathToFileURL(htmlFile).href + (query || ''))
  const res = spawnSync(edgePath, args, { encoding: 'utf8', timeout: 90000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  return res
}

function parseResultFromDom(dom) {
  const m = dom.match(/<pre id="t19-result"[^>]*>([\s\S]*?)<\/pre>/)
  if (!m) throw new Error('t19-result not found in DOM')
  const text = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  return JSON.parse(text)
}

const report = { generatedAt: new Date().toISOString(), note: 'component-level preview (real PlanEditor + real CSS + React 18 + headless Edge), NOT the running DSH workbench', scenarios: {} }

async function scenario(name, query, { shotHeight = 2000, expect = () => {} } = {}) {
  const htmlFile = path.join(tmp, `${name}.html`)
  fs.writeFileSync(htmlFile, htmlFor(query, `T19 ${name}`), 'utf8')
  const domRes = runEdge(htmlFile, { dump: true, windowSize: '1200,900', budget: 9000, query })
  if (domRes.error) throw domRes.error
  const result = parseResultFromDom(domRes.stdout || '')
  if (result.error) throw new Error(`${name}: page error ${result.error}`)
  report.scenarios[name] = result
  expect(result, name)
  process.stdout.write(`  ✔ ${name}: DOM assertions passed\n`)
  if (shotHeight) {
    const raw = path.join(rawDir, `${name}.png`)
    const shotRes = runEdge(htmlFile, { dump: false, screenshot: raw, windowSize: `560,${shotHeight}`, budget: 8000, query })
    if (shotRes.error) throw shotRes.error
    if (!fs.existsSync(raw)) fail(`${name}: screenshot was not created`)
  }
}

function assertPlanLayout(layout, name, { cardCount, widthMax = 376 } = {}) {
  if (layout.docScrollWidth > layout.innerWidth + 1) fail(`${name}: document horizontal overflow ${layout.docScrollWidth} > ${layout.innerWidth}`)
  for (const plan of layout.plans) {
    if (plan.width > widthMax + 1) fail(`${name}: plan width ${plan.width} > ${widthMax}`)
    if (plan.scrollWidth > plan.clientWidth + 1) fail(`${name}: plan horizontal overflow ${plan.scrollWidth} > ${plan.clientWidth}`)
    if (plan.overflow.length) fail(`${name}: ${plan.overflow.length} element(s) overflow plan horizontally: ${JSON.stringify(plan.overflow.slice(0, 3))}`)
    if (plan.overlaps.length) fail(`${name}: overlapping task cards ${JSON.stringify(plan.overlaps)}`)
    if (plan.actionInside !== true) fail(`${name}: action bar exceeds plan width`)
    if (plan.actionOverflow) fail(`${name}: action bar content overflows horizontally`)
    if (cardCount !== undefined && plan.cards.length !== cardCount) fail(`${name}: task card count ${plan.cards.length} != ${cardCount}`)
  }
  if (layout.actionsOverlap.length) fail(`${name}: action bars overlap ${JSON.stringify(layout.actionsOverlap)}`)
}

console.log('T-19 确认流程界面预览回归（真实 PlanEditor + 真实 styles.js + React 18 + headless Edge）')

// 1) normal 376px overview: collapsed + expanded
await scenario('overview', '?mode=overview', {
  shotHeight: 1300,
  expect: result => {
    const layout = result.layout
    assertPlanLayout(layout, 'overview-376', { cardCount: 4, widthMax: 376 })
    const plan = layout.plans[0]
    if (plan.req !== '需求 R-7') fail(`overview: req header ${plan.req}`)
    if (!plan.reqTitle.includes('任务板任务信息层级优化')) fail('overview: requirement title missing')
    if (plan.planHead !== '分工方案 PL-9 待确认 共 4 个工作包') fail(`overview: plan head ${plan.planHead}`)
    for (const card of plan.cards) {
      if (!card.titleLines || card.titleLines > 2.05) fail(`overview: title should clamp to <=2 lines (${card.titleLines})`)
      if (card.descOpen) fail('overview: descriptions should be collapsed by default')
      if (card.criteriaItems !== 0) fail('overview: criteria should be collapsed by default')
      if (!/验收标准 · \d+ 条/.test(card.criteriaText)) fail(`overview: criteria count text missing (${card.criteriaText})`)
    }
    if (!plan.cards[0].l2.some(t => t.text === 'P0') || !plan.cards[3].l2.some(t => t.text === 'P3')) fail('overview: P0/P3 tags missing')
    if (!plan.cards[1].l2.some(t => t.text === '依赖 #pt-1 实现计算器核心模块与单元测试')) fail('overview: dependency title mapping missing')
    if (JSON.stringify(plan.cards[0].touches) !== JSON.stringify(['src/calculator.js', 'test/calculator.test.js'])) fail(`overview: touches display wrong ${JSON.stringify(plan.cards[0].touches)}`)
    if (plan.cards[1].touchRows !== 0 || plan.cards[1].touches.length !== 0) fail('overview: task without touches must not render an empty placeholder')
    if (plan.alignmentBox !== false) fail('overview: plan without ledger matches must not render alignment block')
    if (plan.buttons.join('|') !== '编辑方案|确认并开始|放弃') fail(`overview: overview buttons ${plan.buttons.join('|')}`)
  },
})
await scenario('overview-expanded', '?mode=overview&expand=all', {
  shotHeight: 1700,
  expect: result => {
    const layout = result.layout
    assertPlanLayout(layout, 'overview-expanded-376', { cardCount: 4, widthMax: 376 })
    const plan = layout.plans[0]
    if (plan.cards.some(c => !c.descOpen && c.descText !== '（无描述）')) fail('expanded: description not open where expected')
    if (plan.cards[0].criteriaItems !== 4 || plan.cards[1].criteriaItems !== 2 || plan.cards[2].criteriaItems !== 3 || plan.cards[3].criteriaItems !== 1) fail('expanded: criteria items count mismatch')
    const allBtn = layout.plans[0].buttons.join('|')
    if (!allBtn.includes('编辑方案|确认并开始|放弃')) fail('expanded: action buttons changed')
  },
})

// 2) stress: long titles / empty optional fields / many deps / many tasks at 376px
await scenario('stress', '?mode=stress', {
  shotHeight: 4300,
  expect: result => {
    const layout = result.layout
    assertPlanLayout(layout, 'stress-376', { cardCount: 10, widthMax: 376 })
    const plan = layout.plans[0]
    if (plan.reqTitle.indexOf('超长需求标题') !== 0) fail('stress: long requirement title missing')
    const cards = plan.cards
    const byTitle = title => cards.find(c => c.title.includes(title))
    const c2 = byTitle('更新 README 使用说明与可复现示例')
    if (!c2) fail('stress: empty-optional task missing')
    if (c2.l2.some(t => t.text.startsWith('截止') || t.text.startsWith('◆') || t.text.startsWith('#'))) fail(`stress: empty optional fields should not render tags: ${JSON.stringify(c2.l2.map(t => t.text))}`)
    if (c2.descText !== '（无描述）') fail(`stress: empty description placeholder missing (${c2.descText})`)
    if (c2.l2.some(t => t.text === '无依赖')) fail('stress: task 2 has a dependency; should not render 无依赖')
    if (!c2.l2.some(t => /^依赖 #pt-1 /.test(t.text))) fail('stress: dependency label missing mapped title')
    const c3 = cards[2]
    if (c3.titleAttr.indexOf('x'.repeat(70)) < 0) fail('stress: long unbroken title full value missing in title attr')
    if (!/验收标准 · 0 条/.test(c3.criteriaText)) fail(`stress: zero criteria warning missing (${c3.criteriaText})`)
    if (!c3.l2.some(t => t.text.includes('缺协作框'))) fail('stress: missing box warning missing')
    const c10 = cards[9]
    if (c10.l2.filter(t => t.text.startsWith('依赖 ')).length !== 9) fail(`stress: expected 9 dependency chips, got ${c10.l2.filter(t => t.text.startsWith('依赖 ')).length}`)
    if (!c10.l2.some(t => t.text.startsWith('依赖 #pt-1 ') && t.title.includes('实现超长标题任务：在任务 worktree 中完成核心计算'))) fail('stress: long dependency full title missing from title attr')
    if (c10.l2.some(t => t.text.startsWith('截止') || t.text.startsWith('◆') || t.text.startsWith('#'))) fail('stress: task 10 empty optional fields should be omitted')
    if (cards.some(c => c.l2.some(t => /未授权/.test(t.text))) !== true) fail('stress: unauthorized box warning missing')
    const maxLine = Math.max(...cards.map(c => c.titleLines))
    if (maxLine > 2.05) fail(`stress: title lines exceed 2 (${maxLine})`)
  },
})

// 3) narrow 300px content (≈ narrow overlay drawer)
await scenario('narrow', '?mode=narrow', {
  shotHeight: 4300,
  expect: result => {
    const layout = result.layout
    assertPlanLayout(layout, 'narrow-300', { cardCount: 10, widthMax: 300 })
    const plan = layout.plans[0]
    if (plan.width > 301) fail(`narrow: plan width ${plan.width}`)
    if (!plan.cards[3].l2.some(t => /未授权/.test(t.text))) fail('narrow: unauthorized tag missing')
    if (plan.cards[9].l2.filter(t => t.text.startsWith('依赖 ')).length !== 9) fail('narrow: dependency chips not all rendered (wrap expected)')
  },
})

// 4) multiple pending plans stacked
await scenario('multi', '?mode=multi', {
  shotHeight: 2400,
  expect: result => {
    const layout = result.layout
    assertPlanLayout(layout, 'multi-376', { widthMax: 376 })
    if (layout.plans.length !== 2) fail(`multi: expected 2 plans, got ${layout.plans.length}`)
    const [a, b] = layout.plans
    if (a.id !== 'cw-plan-PL-8' || b.id !== 'cw-plan-PL-9') fail(`multi: plan ids ${a.id},${b.id}`)
    if (a.req !== '需求 R-8' || !a.reqTitle.includes('超长需求标题')) fail(`multi: first plan requirement ${a.req}/${a.reqTitle}`)
    if (b.req !== '需求 R-7' || !b.reqTitle.includes('任务板任务信息层级优化')) fail(`multi: second plan requirement ${b.req}/${b.reqTitle}`)
    if (!a.planHead.includes('共 2 个工作包') || !b.planHead.includes('共 4 个工作包')) fail('multi: task counts per plan wrong')
    if (a.bottom > b.top + 1) fail(`multi: plans overlap (${a.bottom} > ${b.top})`)
    if (a.cards.length !== 2 || b.cards.length !== 4) fail('multi: card counts per plan wrong')
  },
})

// 5) edit mode layout
await scenario('edit', '?mode=edit', {
  shotHeight: 1900,
  expect: result => {
    const layout = result.layout
    if (layout.docScrollWidth > layout.innerWidth + 1) fail('edit: document horizontal overflow')
    for (const plan of layout.plans) {
      if (plan.width > 377) fail(`edit: plan width ${plan.width}`)
      if (plan.scrollWidth > plan.clientWidth + 1) fail(`edit: plan horizontal overflow ${plan.scrollWidth} > ${plan.clientWidth}`)
      if (plan.overflow.length) fail(`edit: ${plan.overflow.length} element(s) overflow plan horizontally: ${JSON.stringify(plan.overflow.slice(0, 3))}`)
      if (plan.actionInside !== true) fail('edit: action bar exceeds plan width')
    }
    if (layout.edit.inputs < 20) fail(`edit: expected edit controls, got ${layout.edit.inputs}`)
    if (!layout.edit.dateWidths || layout.edit.dateWidths.some(w => w < 115)) fail(`edit: date input too narrow / date text clipped (${JSON.stringify(layout.edit.dateWidths)})`)
    if (!layout.edit.buttons.some(b => b.includes('保存修改')) || !layout.edit.buttons.some(b => b.includes('完成编辑'))) fail(`edit: buttons missing: ${layout.edit.buttons.join('|')}`)
  },
})

// 5b) T-29 overlaps: warnings, allow checkboxes, disabled confirm until acknowledged, flags sent
await scenario('overlap', '?mode=overlap', {
  shotHeight: 1500,
  expect: result => {
    assertPlanLayout(result.layout, 'overlap-376', { cardCount: 2, widthMax: 376 })
    const info = result.overlap
    if (!info.before.present) fail('overlap: warning box missing')
    if (!info.before.titles.some(t => t.includes('影响范围重叠'))) fail(`overlap: internal title missing ${info.before.titles.join('|')}`)
    if (!info.before.titles.some(t => t.includes('可能重复，先看账本'))) fail(`overlap: external title missing ${info.before.titles.join('|')}`)
    if (!info.before.text.includes('host/shared.js') || !info.before.text.includes('T-2')) fail('overlap: file / history task reference missing')
    if (!info.before.checkLabels.some(t => t.includes('允许重叠')) || !info.before.checkLabels.some(t => t.includes('已核实非重复，继续确认'))) fail(`overlap: checkboxes missing ${info.before.checkLabels.join('|')}`)
    if (!info.before.disabled) fail('overlap: confirm must be disabled before checking allow-overlap')
    if (info.after.disabled) fail('overlap: confirm should enable after checking allow-overlap')
    const checkCall = info.calls.find(call => call.action === 'checkPlanOverlap')
    const confirmCall = info.calls.find(call => call.action === 'confirmPlan')
    if (!checkCall || !confirmCall) fail(`overlap: expected check+confirm calls, got ${info.calls.map(c => c.action).join(',')}`)
    if (confirmCall.payload.allowOverlap !== true || confirmCall.payload.allowDuplicate !== true) fail('overlap: acknowledgment flags not sent')
    if (!info.calls.some(call => call.action === 'checkPlanOverlap' && call.payload.tasks[0].touches.length === 2)) fail('overlap: touches missing from check payload')
    if (!info.toasts.some(toast => toast.message.includes('已确认分工'))) fail('overlap: confirm toast missing')
  },
})

// 5c) T-31 alignment: real ledger/history matches render 已有工作/文件归属/去重说明; overlaps remain actionable; no-match plan hides block
await scenario('alignment', '?mode=alignment', {
  shotHeight: 1700,
  expect: result => {
    assertPlanLayout(result.layout, 'alignment-376', { cardCount: 2, widthMax: 376 })
    const info = result.alignment
    if (!info.present) fail('alignment: block missing')
    if (info.head !== '开工前账本对齐') fail(`alignment: head ${info.head}`)
    for (const title of ['已有工作', '文件归属', '去重说明']) {
      if (!info.titles.includes(title)) fail(`alignment: section ${title} missing (${info.titles.join('|')})`)
    }
    if (!info.text.includes('T-1「历史基础任务」') || !info.text.includes('完成历史基础任务') || !info.text.includes('host/a.js')) fail('alignment: history existing work missing')
    if (!info.text.includes('T-7「接口实现」') || !info.text.includes('接口已完成') || !info.text.includes('host/feature.js')) fail('alignment: ledger completed work missing')
    if (!info.text.includes('T-9') || !info.text.includes('接口归属')) fail('alignment: ownership reference missing')
    if (!info.text.includes('可能重复，先看账本') || !info.text.includes('T-1')) fail('alignment: dedupe history note missing')
    if (!info.text.includes('同框协作框 BX-1') || !info.text.includes('T-0')) fail('alignment: same-box dedupe note missing')
    if (!info.items.some(item => item.includes('history:T-1:host/a.js'))) fail('alignment: dedupe ledger ref missing')
    if (info.touchCount !== 3) fail(`alignment: touches pills expected 3, got ${info.touchCount}`)
    if (result.layout.plans[0].cards[1].touchRows !== 0) fail('alignment: empty touches row must not render')
    if (!info.overlapBox || !info.overlapText.includes('可能重复，先看账本')) fail('alignment: overlap warning missing')
    if (result.layout.plans[0].alignmentBox !== true) fail('alignment: layout did not detect alignment block')
  },
})

// 6) interaction regression: expand toggles + edit/save/add/confirm/discard
await scenario('interaction', '?mode=interaction', {
  shotHeight: 0,
  expect: result => {
    if (result.toggleBefore.criteriaLists !== 0) fail('interaction: criteria lists should start collapsed')
    if (result.toggleExpanded.criteriaLists !== 4 || result.toggleExpanded.descOpen !== 3) fail(`interaction: expand-all failed ${JSON.stringify(result.toggleExpanded)}`)
    if (result.toggleExpanded.allBtn !== '全部折叠') fail('interaction: expand-all button label not 全部折叠')
    if (result.toggleCollapsed.criteriaLists !== 0 || result.toggleCollapsed.descOpen !== 0) fail('interaction: collapse-all failed')
    if (result.singleExpand.criteriaLists !== 1 || result.singleExpand.items !== 4) fail(`interaction: single criteria expand failed ${JSON.stringify(result.singleExpand)}`)
    if (result.callsAfterToggles !== 0) fail('interaction: expand/collapse must not call backend')
    if (!result.edit || result.edit.inputs < 20) fail('interaction: edit mode did not open')
    if (!result.edit.buttons.some(b => b.includes('保存修改')) || !result.edit.buttons.some(b => b.includes('完成编辑'))) fail('interaction: edit buttons missing')
    if (result.callsAfterSave !== 1) fail(`interaction: save calls ${result.callsAfterSave}`)
    if (result.taskCountAfterAdd !== 5) fail(`interaction: add task count ${result.taskCountAfterAdd}`)
    if (result.callsAfterConfirm !== 3) fail(`interaction: confirm calls ${result.callsAfterConfirm}`)
    if (result.callsAfterDiscard !== 4) fail(`interaction: discard calls ${result.callsAfterDiscard}`)
    const saveCall = result.calls.find(call => call.action === 'updatePlan')
    const checkCall = result.calls.find(call => call.action === 'checkPlanOverlap')
    const confirmCall = result.calls.find(call => call.action === 'confirmPlan')
    const discardCall = result.calls.find(call => call.action === 'discardPlan')
    if (saveCall.action !== 'updatePlan' || saveCall.label !== '保存分工方案') fail('interaction: save action/label wrong')
    if (saveCall.payload.planId !== 'PL-9' || saveCall.payload.summary !== '已修改的分工摘要（交互回归）') fail('interaction: save summary payload wrong')
    if (saveCall.payload.tasks.length !== 4) fail('interaction: save task count wrong')
    if (saveCall.payload.tasks[0].title !== '已修改的任务标题（交互回归）') fail('interaction: save title payload wrong')
    if (!saveCall.payload.tasks[0].acceptanceCriteria.includes('交互新增验收标准')) fail('interaction: save criteria payload missing new line')
    if (Object.keys(saveCall.payload).sort().join(',') !== 'planId,summary,tasks') fail(`interaction: save payload keys ${Object.keys(saveCall.payload).join(',')}`)
    if (Object.keys(saveCall.payload.tasks[0]).sort().join(',') !== 'acceptanceCriteria,boxId,deadline,dependsOn,description,key,milestone,milestoneId,priority,tags,title,touches') fail(`interaction: task payload keys ${Object.keys(saveCall.payload.tasks[0]).join(',')}`)
    if (!Array.isArray(saveCall.payload.tasks[0].touches) || saveCall.payload.tasks[0].touches[0] !== 'src/calculator.js') fail('interaction: save touches payload wrong')
    if (!checkCall || checkCall.label !== '校验重叠' || checkCall.payload.planId !== 'PL-9' || checkCall.payload.tasks.length !== 5) fail('interaction: checkPlanOverlap pre-confirm call wrong')
    if (confirmCall.action !== 'confirmPlan' || confirmCall.label !== '确认并开始') fail('interaction: confirm action/label wrong')
    if (confirmCall.payload.planId !== 'PL-9' || confirmCall.payload.tasks.length !== 5) fail('interaction: confirm payload wrong')
    if (confirmCall.payload.tasks[0].title !== '已修改的任务标题（交互回归）') fail('interaction: confirm did not carry edited draft')
    if (Object.keys(confirmCall.payload).sort().join(',') !== 'allowDuplicate,allowOverlap,planId,tasks') fail('interaction: confirm payload keys wrong')
    if (confirmCall.payload.allowOverlap !== false || confirmCall.payload.allowDuplicate !== false) fail('interaction: no-overlap confirm flags should be false')
    if (discardCall.action !== 'discardPlan' || discardCall.label !== '放弃分工方案') fail('interaction: discard action/label wrong')
    if (discardCall.payload.planId !== 'PL-9' || Object.keys(discardCall.payload).join(',') !== 'planId') fail('interaction: discard payload wrong')
    const toastMessages = result.toasts.map(t => t.message)
    if (!toastMessages.includes('分工方案已保存')) fail('interaction: save toast missing')
    if (!toastMessages.includes('已确认分工：工作包入板并开始自动派发')) fail('interaction: confirm toast missing')
    if (!toastMessages.includes('已放弃该分工方案')) fail('interaction: discard toast missing')
  },
})

report.ok = process.exitCode !== 1
fs.writeFileSync(path.join(evidenceDir, 'ui-preview-report.json'), JSON.stringify(report, null, 2), 'utf8')
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
if (process.exitCode === 1) { console.error('T-19 UI preview regression: FAILED'); process.exit(1) }
console.log('T-19 UI preview regression: ALL PASS (component-level preview)')
console.log('report: docs/evidence/t19/ui-preview-report.json; raw screenshots: docs/evidence/t19/raw/')
