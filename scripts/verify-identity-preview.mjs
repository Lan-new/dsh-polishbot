#!/usr/bin/env node
/**
 * R-12 / T-37 — component-level preview for the derived identity system + roster.
 *
 * Uses the REAL client/team-ui.jsx + identity.js + ledger-summary.js + styles.js
 * bundled with React 18 / ReactDOM 18 from the DSH checkout and rendered in
 * headless Edge. It is a component preview, NOT the running DSH workbench.
 *
 * Outputs:
 *   docs/evidence/t37/identity-preview.html
 *   docs/evidence/t37/identity-preview.png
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
const edgePath = process.env.EDGE_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p))
if (!edgePath) { console.error('msedge.exe not found; set EDGE_PATH'); process.exit(1) }
const evidenceDir = path.join(root, 'docs/evidence/t37')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'identity-preview.html')
const shotPath = path.join(evidenceDir, 'identity-preview.png')

async function loadEsbuild() {
  const candidates = []
  if (process.env.ESBUILD_MODULE) candidates.push(process.env.ESBUILD_MODULE)
  try { candidates.push(require.resolve('esbuild')) } catch { /* not local */ }
  candidates.push(path.join(dshRoot, 'node_modules/esbuild/lib/main.js'))
  const pnpm = path.join(dshRoot, 'node_modules/.pnpm')
  if (fs.existsSync(pnpm)) for (const name of fs.readdirSync(pnpm).filter(n => n.startsWith('esbuild@'))) candidates.push(path.join(pnpm, name, 'node_modules/esbuild/lib/main.js'))
  for (const candidate of candidates) {
    try {
      const mod = await import(pathToFileURL(candidate).href)
      const build = mod.build ? mod : mod.default
      if (build && typeof build.build === 'function') return build
    } catch { /* try next */ }
  }
  throw new Error('esbuild not found (set ESBUILD_MODULE)')
}
function findPnpmPackage(prefix) {
  const pnpm = path.join(dshRoot, 'node_modules/.pnpm')
  for (const name of fs.readdirSync(pnpm).filter(n => n.startsWith(prefix))) {
    const pkg = path.join(pnpm, name, 'node_modules', prefix.replace(/@.*$/, ''))
    if (fs.existsSync(pkg)) return pkg
  }
  throw new Error(`package ${prefix} not found under ${pnpm}`)
}

const esbuild = await loadEsbuild()
const reactDir = path.dirname(findPnpmPackage('react@'))
const reactDomDir = path.dirname(findPnpmPackage('react-dom@'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t37-preview-'))

const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { CSS } from ${JSON.stringify(path.join(root, 'client/styles.js').replace(/\\/g, '/'))}
import { Avatar, StatusBadge, IdentityChip } from ${JSON.stringify(path.join(root, 'client/team-ui.jsx').replace(/\\/g, '/'))}
import { BoxesView, TaskCard } from ${JSON.stringify(path.join(root, 'client/main.jsx').replace(/\\/g, '/'))}
import { ALL_STATUS_ORDER, STATUS_META, deriveBoxIdentity, deriveStewardIdentity } from ${JSON.stringify(path.join(root, 'client/identity.js').replace(/\\/g, '/'))}

const steward = deriveStewardIdentity()
const identityRows = [
  { identity: steward, status: 'idle', boxId: 'STEWARD' },
  { identity: deriveBoxIdentity({ id: 'BX-1', name: 'DSH多工程AI协作工作台' }), status: 'working', boxId: 'BX-1' },
  { identity: deriveBoxIdentity({ id: 'BX-2', name: '提示词优化' }), status: 'review', boxId: 'BX-2' },
  { identity: deriveBoxIdentity({ id: 'BX-3', name: '对话框提示词' }), status: 'pending', boxId: 'BX-3' },
  { identity: deriveBoxIdentity({ id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计' }), status: 'blocked', boxId: 'BX-4' },
]
const fallbackRows = [
  deriveBoxIdentity({ id: 'BX-9', name: '测试协作框' }),
  deriveBoxIdentity({ id: 'BX-10' }),
]
const tasks = [
  { id: 'T-27', boxId: 'BX-1', status: 'running', title: '账本接入会话与验收流程', priority: 'P0', updatedAt: '2026-12-26T05:00:00.000Z' },
  { id: 'T-29', boxId: 'BX-1', status: 'todo', title: '任务级 touches 与重叠校验', priority: 'P1' },
  { id: 'T-30', boxId: 'BX-2', status: 'review', title: '派发上下文增强：同伴上下文与重复/冲突回报指引', priority: 'P1', updatedAt: '2026-12-26T05:10:00.000Z' },
  { id: 'T-31', boxId: 'BX-3', status: 'todo', title: '固定管家规则与方案确认卡片的账本对齐留痕', priority: 'P1' },
  { id: 'T-35', boxId: 'BX-4', status: 'blocked', blockReason: 'merge_conflict', title: '团队化 UI 视觉回归与截图归档', priority: 'P1', updatedAt: '2026-12-26T05:20:00.000Z' },
]
const pending3 = { kind: 'approval', detail: '审批：collab_ask_user · 请确认是否继续派发 T-31' }
const boxes = [
  {
    id: 'BX-1', name: 'DSH多工程AI协作工作台', sessionId: 's-bx1', expertId: 'standard', status: 'running', currentTaskId: 'T-27', currentTaskTitle: '账本接入会话与验收流程', queue: ['T-29'],
    responsibilities: '负责工作台宿主与引擎：账本衔接、回报同步、重叠校验与数据一致性。', scopePaths: ['host/engine.js', 'host/index.js', 'tests/'],
    paused: false, sessionAvailable: true, stewardControllable: true,
    ledger: { schemaVersion: 1, responsibilities: '负责工作台宿主与引擎', updatedAt: '2026-12-26T05:00:00.000Z', source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] },
  },
  {
    id: 'BX-2', name: '提示词优化', sessionId: 's-bx2', expertId: 'prompt', status: 'idle', currentTaskId: null, currentTaskTitle: '', queue: [],
    responsibilities: '负责管家 / 协作框提示词的调优、模板与回归用例。', scopePaths: ['prompt-presets/', 'docs/'],
    paused: false, sessionAvailable: true, stewardControllable: true,
    ledger: { schemaVersion: 1, responsibilities: '负责提示词调优', updatedAt: '2026-12-26T05:10:00.000Z', source: 'tool:box:BX-2', fileOwnership: [{ path: 'host/engine.js', module: 'engine', taskId: 'T-30' }], decisions: [{ text: '提示词模板统一使用昵称 · 称号' }], completedTasks: [], contracts: [], openQuestions: [], knownRisks: [], handoffPoints: [] },
  },
  {
    id: 'BX-3', name: '对话框提示词', sessionId: 's-bx3', expertId: 'dialogue', status: 'idle', currentTaskId: null, currentTaskTitle: '', queue: ['T-31'],
    responsibilities: '负责对话框文案、管家提示词与澄清提问的调性与一致性。', scopePaths: ['client/main.jsx', 'prompt-presets/'],
    paused: false, sessionAvailable: true, stewardControllable: true,
    ledger: {
      schemaVersion: 1, responsibilities: '负责对话文案与管家规则', updatedAt: '2026-12-26T05:30:00.000Z', source: 'tool:box:BX-3',
      completedTasks: [
        { taskId: 'T-30', title: '派发上下文增强', summary: '补齐同伴摘要、改动文件与重复/冲突指引。', changedFiles: ['host/engine.js', 'tests/engine.test.js'], updatedAt: '2026-12-26T05:00:00.000Z' },
        { taskId: 'T-31', title: '管家规则与方案卡对齐', summary: '整理管家规则与方案确认卡的对齐留痕文案。', changedFiles: ['client/main.jsx'], updatedAt: '2026-12-26T05:25:00.000Z' },
      ],
      decisions: [{ text: '身份在客户端派生，不新增持久化字段' }],
      contracts: [{ text: '管家人设追加工程专属补充' }],
      openQuestions: [{ text: '是否支持自定义昵称？' }],
      knownRisks: [{ text: '长技术名称需退到副标题 / 悬停提示' }],
      fileOwnership: [{ path: 'client/main.jsx', module: 'ui', taskId: 'T-31' }, { path: 'prompt-presets/', module: 'prompt', taskId: 'T-31' }],
      handoffPoints: [{ otherBoxId: 'BX-4', files: ['client/styles.js'], note: 'T-37 身份组件交接' }],
    },
  },
  {
    id: 'BX-4', name: 'DSH多工程AI协作工作台-UI设计', sessionId: 's-bx4', expertId: 'ui', status: 'idle', currentTaskId: null, currentTaskTitle: '', queue: [],
    responsibilities: '负责工作台 UI 设计、设计系统与高保真预览；方案确认前不改生产代码。', scopePaths: ['design/r11/', 'docs/'],
    paused: false, sessionAvailable: true, stewardControllable: true,
    ledger: { schemaVersion: 1, responsibilities: '负责 UI 设计', updatedAt: '2026-12-26T05:20:00.000Z', source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] },
  },
]
const boxNames = { 'BX-1': 'DSH多工程AI协作工作台', 'BX-2': '提示词优化', 'BX-3': '对话框提示词', 'BX-4': 'DSH多工程AI协作工作台-UI设计', 'BX-9': '测试协作框' }
const fallbackTask = { id: 'T-99', boxId: 'BX-9', status: 'todo', priority: 'P2', title: '新协作框的待办任务（回退身份）', boxName: '测试协作框' }
const allTasks = [...tasks, fallbackTask].map(task => ({ ...task, boxName: task.boxName || boxNames[task.boxId] || task.boxId, dependencies: [], tags: [], createdAt: '2026-12-26T00:00:00.000Z' }))
const titleById = Object.fromEntries(allTasks.map(t => [t.id, t.title]))
const taskTitle = id => titleById[id] || id
const project = { id: 'P-3', name: 'DSH插件构建', stewardSessionId: 's-steward', boxes, tasks: allTasks, requirements: [], milestones: [], config: {} }
const snap = {
  workspaceSessions: [
    { sessionId: 's-steward', title: '管家 · DSH插件构建' },
    { sessionId: 's-bx1', title: 'DSH多工程AI协作工作台' },
    { sessionId: 's-bx2', title: '提示词优化' },
    { sessionId: 's-bx3', title: '对话框提示词' },
    { sessionId: 's-bx4', title: 'DSH多工程AI协作工作台-UI设计' },
  ],
  experts: {
    available: true,
    items: [
      { id: 'standard', displayName: 'standard · 系统工程师' },
      { id: 'prompt', displayName: 'standard · 提示词专家' },
      { id: 'dialogue', displayName: 'standard · 对话设计' },
      { id: 'ui', displayName: 'premium-ui-designer' },
    ],
  },
  project,
}
const previewCss = \`
html, body { margin: 0; padding: 0; background: \${'#0B0C10'}; }
.cw-root.preview-root { height: auto; min-height: 100vh; overflow: visible; padding-top: 0; }
.g-stage { max-width: 1360px; margin: 0 auto; padding: 32px 32px 48px; display: flex; flex-direction: column; gap: 22px; }
.g-head { display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap; border-bottom: 1px solid var(--cw-line); padding-bottom: 16px; }
.g-kicker { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); letter-spacing: .06em; color: var(--cw-text-3); }
.g-title { margin: 3px 0 4px; font-size: var(--cw-fs-page); line-height: var(--cw-lh-page); font-weight: var(--cw-fw-page); letter-spacing: var(--cw-tracking-page); }
.g-sub { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); color: var(--cw-text-2); max-width: 820px; }
.g-meta { margin-left: auto; text-align: right; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); }
.g-section { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-l); background: var(--cw-surface-1); padding: 18px; display: flex; flex-direction: column; gap: 14px; }
.g-sec-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.g-sec-title { font-size: var(--cw-fs-section); line-height: var(--cw-lh-section); font-weight: var(--cw-fw-section); letter-spacing: var(--cw-tracking-section); }
.g-sec-note { margin-left: auto; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); }
.g-id-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.g-fallback-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.g-id { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); background: var(--cw-surface-2); padding: 12px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; }
.g-id-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.g-id-copy b { font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); font-weight: var(--cw-fw-card); color: var(--cw-text-1); }
.g-id-copy span { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.g-id-copy .g-role { color: var(--cw-id-color, var(--cw-text-2)); }
.g-id-copy .cw-mono { font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-text-3); }
.g-id-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.g-status-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.g-status { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); background: var(--cw-surface-2); padding: 10px; display: flex; align-items: center; gap: 10px; min-width: 0; }
.g-status-copy { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.g-status-copy span { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); overflow-wrap: anywhere; }
.g-task-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.g-task-grid .cw-card { cursor: default; }
.g-real-roster { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-l); background: var(--cw-canvas-glow), var(--cw-canvas); overflow: hidden; }
.g-real-roster .cw-page { padding: 18px; overflow: visible; min-height: 0; }
.g-foot { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); border-top: 1px solid var(--cw-line); padding-top: 12px; }
@media (max-width: 1100px) { .g-id-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } .g-status-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 900px) { .g-id-grid, .g-fallback-grid, .g-task-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .g-meta { margin-left: 0; text-align: left; } }
\`

function App() {
  return (
    <div className="cw-root preview-root">
      <style>{CSS}</style>
      <style>{previewCss}</style>
      <div className="g-stage">
        <div className="g-head">
          <div>
            <div className="g-kicker">R-12 · T-37 · DERIVED IDENTITY / TEAM ROSTER</div>
            <div className="g-title">阿衡与他的团队 · 工牌肖像与协作框名册</div>
            <div className="g-sub">真实 client/team-ui.jsx + identity.js + ledger-summary.js + styles.js 的组件级预览（headless Edge 静态截图）。身份由既有协作框/任务/待确认数据在客户端派生；无新增后端字段或接口；名册里的账本读取真实 box.ledger 结构，空账本不显示空块。</div>
          </div>
          <div className="g-meta">A · Warm Graphite Studio<br />工牌肖像 / 状态环+形状+文案<br />零外部依赖 · .cw-* 作用域</div>
        </div>

        <section className="g-section">
          <div className="g-sec-head"><span className="g-sec-title">01 · 五个固定身份（管家 + BX-1～BX-4）</span><span className="g-sec-note">昵称 / 角色称号 / 身份色 / 工牌肖像与状态徽标</span></div>
          <div className="g-id-grid">
            {identityRows.map(row => (
              <div className="g-id" key={row.boxId} style={{ '--cw-id-color': row.identity.color }}>
                <div className="g-id-row"><Avatar identity={row.identity} status={row.status} size={56} /></div>
                <div className="g-id-copy">
                  <b>{row.identity.nickname}</b>
                  <span className="g-role">{row.identity.role}</span>
                  <span className="cw-mono">{row.identity.color}</span>
                </div>
                <StatusBadge status={row.status} />
              </div>
            ))}
          </div>
        </section>

        <section className="g-section">
          <div className="g-sec-head"><span className="g-sec-title">02 · 未知 / 新增协作框的回退身份</span><span className="g-sec-note">中性色 + 首字头像 + 通用角色「协作框」；确定性、不空白</span></div>
          <div className="g-fallback-grid">
            {fallbackRows.map(identity => (
              <div className="g-id" key={identity.boxId} style={{ '--cw-id-color': identity.color }}>
                <div className="g-id-row"><Avatar identity={identity} status="idle" size={56} /><div className="g-id-copy"><b>{identity.nickname}</b><span className="g-role">{identity.role}</span><span className="cw-mono">{identity.boxId} · {identity.color}</span></div></div>
                <StatusBadge status="idle" />
              </div>
            ))}
          </div>
        </section>

        <section className="g-section">
          <div className="g-sec-head"><span className="g-sec-title">03 · 状态语言（6 态 + 离线）</span><span className="g-sec-note">环 / 徽标形状 / 文案；不靠颜色单独传意</span></div>
          <div className="g-status-grid">
            {ALL_STATUS_ORDER.map(code => (
              <div className="g-status" key={code}>
                <Avatar identity={deriveBoxIdentity({ id: 'BX-1', name: 'DSH多工程AI协作工作台' })} status={code} size={40} />
                <div className="g-status-copy"><StatusBadge status={code} /><span>{STATUS_META[code].copy}</span></div>
              </div>
            ))}
          </div>
        </section>

        <section className="g-section">
          <div className="g-sec-head"><span className="g-sec-title">04 · 团队名册（真实 BoxesView）</span><span className="g-sec-note">真实任务 / 待确认派生状态；交接账本来自真实 box.ledger（空则不渲染）；保留原字段与控制入口</span></div>
          <div className="g-real-roster">
            <BoxesView project={project} snap={snap} run={async () => {}} openModal={() => {}} askConfirm={() => {}} showToast={() => {}} openSession={() => {}} pendingBySession={{ 's-bx3': pending3 }} stewardStatus="idle" />
          </div>
        </section>

        <section className="g-section">
          <div className="g-sec-head"><span className="g-sec-title">05 · 任务卡复用同一身份（真实 TaskCard）</span><span className="g-sec-note">任务卡只换身份头：IdentityChip 头像 + 昵称；技术名称退到 title/悬停与名册</span></div>
          <div className="g-task-grid">
            {[allTasks[0], allTasks[2], allTasks[allTasks.length - 1]].map(task => (
              <TaskCard key={task.id} task={task} project={project} onOpen={() => {}} onConfirmGate2={() => {}} run={async () => {}} showToast={() => {}} pendingBySession={{ 's-bx3': pending3 }} />
            ))}
          </div>
        </section>

        <div className="g-foot">R-12 · T-37 组件级 UI 预览（真实 team-ui.jsx + identity.js + ledger-summary.js + styles.js，React 18 + headless Edge）· 身份为前端派生、无新增后端接口/持久化字段 · 不接真实后端、不改 P-3 状态 · 重新生成：node scripts/verify-identity-preview.mjs</div>
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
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
const bundleCode = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
fs.writeFileSync(htmlPath, `<!doctype html><html lang="zh-CN" data-style="a"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>R-12 T-37 身份系统与团队名册 · 组件级预览</title></head><body><div id="root"></div><script>${bundleCode}</script></body></html>`, 'utf8')
const staleBundle = path.join(evidenceDir, 'identity-preview.bundle.js')
if (fs.existsSync(staleBundle)) fs.rmSync(staleBundle, { force: true })

function run(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t37-edge-'))
  try {
    return spawnSync(edgePath, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox',
      `--user-data-dir=${profile}`, ...args,
    ], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 })
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

const shotRes = run(['--window-size=1440,2620', '--virtual-time-budget=3500', `--screenshot=${shotPath}`, pathToFileURL(htmlPath).href])
if (shotRes.error || !fs.existsSync(shotPath)) {
  console.error('screenshot failed:', shotRes.error?.message || shotRes.stderr?.slice(-500) || 'missing output')
  process.exit(1)
}
const domRes = run(['--window-size=1440,2620', '--virtual-time-budget=3000', '--dump-dom', pathToFileURL(htmlPath).href])
const dom = domRes.stdout || ''
const renderedDom = dom.split('<script')[0]
const count = re => (dom.match(re) || []).length
const checks = [
  ['five fixed identities rendered', ['阿衡', '团队管家', '阿构', '系统工程师', '知微', '提示词调律师', '言溪', '对话设计师', '绘野', '界面设计师'].every(s => dom.includes(s))],
  ['fallback identities rendered (BX-9 / BX-10) with bundled anime default avatars (no old derived SVG)', dom.includes('测试协作框') && dom.includes('成员 BX-10') && /data-avatar-key="fallback"/.test(renderedDom) && (renderedDom.match(/data-avatar-key="fallback"/g) || []).length >= 2 && (renderedDom.match(/data-avatar-default="anime"/g) || []).length >= 12 && (renderedDom.match(/cw-avatar-anime-img/g) || []).length >= 12 && !/<svg[^>]*class="cw-avatar-svg"/.test(renderedDom)],
  ['seven statuses with label + shape glyph', ['空闲', '工作中', '待验收', '待确认', '阻塞', '暂停', '离线'].every(s => dom.includes(s)) && ['idle', 'working', 'review', 'pending', 'blocked', 'paused', 'offline'].every(s => dom.includes('data-status="' + s + '"'))],
  ['roster cards use Bento + real ledger only when present', count(/class="cw-member-card/g) >= 4 && dom.includes('is-featured') && count(/data-box-id="BX-3"[^>]*data-has-ledger="true"/g) === 1 && count(/data-box-id="BX-1"[^>]*data-has-ledger="false"/g) === 1 && count(/data-box-id="BX-4"[^>]*data-has-ledger="false"/g) === 1 && count(/class="cw-ledger-box"/g) === 2],
  ['roster keeps original info + controls', ['职责说明', '负责范围', '专家', '当前任务', '队列', '会话', '允许管家操控', 'AI 控制电脑', '编辑分工', '暂停派发', '解绑'].every(s => dom.includes(s))],
  ['task cards reuse identity chip', count(/cw-identity-chip/g) >= 3 && dom.includes('cw-card-identity-row')],
  ['no runtime error marker', !renderedDom.includes('undefined') && !renderedDom.includes('NaN') && !dom.includes('预览渲染错误')],
  ['preview artifacts written', fs.statSync(htmlPath).size > 20 * 1024 && fs.statSync(shotPath).size > 30 * 1024],
]
let fail = 0
for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  if (!ok) fail += 1
}
console.log(`\n输出：${path.relative(root, htmlPath)}（${Math.round(fs.statSync(htmlPath).size / 1024)}KB）`)
console.log(`截图：${path.relative(root, shotPath)}（${Math.round(fs.statSync(shotPath).size / 1024)}KB，1440×2620）`)
console.log(fail ? `结果：${fail} 项失败` : '结果：8 项全部通过（组件级预览，非运行中 DSH 工作台）')
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
process.exit(fail ? 1 : 0)
