#!/usr/bin/env node
/**
 * R-12 / T-36 — component-level preview for the Direction A design foundation.
 *
 * Renders a static gallery using the REAL client/styles.js (and its imported
 * client/tokens.js) in headless Edge. It is a component preview, NOT the
 * running DSH workbench; it touches no DSH state.
 *
 * Outputs:
 *   docs/evidence/t36/design-system-preview.html
 *   docs/evidence/t36/design-system-preview.png
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { CSS } from '../client/styles.js'
import { TOKENS } from '../client/tokens.js'

const root = path.resolve(import.meta.dirname, '..')
const evidenceDir = path.join(root, 'docs/evidence/t36')
fs.mkdirSync(evidenceDir, { recursive: true })
const htmlPath = path.join(evidenceDir, 'design-system-preview.html')
const shotPath = path.join(evidenceDir, 'design-system-preview.png')

const edgePath = process.env.EDGE_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find(p => fs.existsSync(p))
if (!edgePath) {
  console.error('msedge.exe not found; set EDGE_PATH')
  process.exit(1)
}

const T = TOKENS
const esc = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
const sw = (label, value) => `<div class="sw"><i style="background:${esc(value)}"></i><b>${esc(label)}</b><span>${esc(value)}</span></div>`
const group = (title, items) => `<div class="sw-group"><h3>${esc(title)}</h3><div class="sw-grid">${items.join('')}</div></div>`

const colorSwatches = [
  sw('canvas', T.color.canvas), sw('surface-1', T.color.surface1), sw('surface-2', T.color.surface2), sw('surface-3', T.color.surface3),
  sw('text-1', T.color.text1), sw('text-2', T.color.text2), sw('text-3', T.color.text3), sw('text-inverse', T.color.textInverse),
  sw('accent', T.color.accent), sw('accent-hover', T.color.accentHover), sw('accent-ink', T.color.accentInk), sw('focus', T.color.focus),
  sw('success', T.color.success), sw('warn', T.color.warn), sw('danger', T.color.danger), sw('danger-text', T.color.dangerText), sw('muted', T.color.muted),
]
const identitySwatches = Object.entries(T.identity).map(([key, value]) => sw(`id-${key}`, value))
const prioritySwatches = Object.entries(T.priority).map(([key, value]) => sw(key, value))
const statusSwatches = Object.entries(T.status).map(([key, value]) => sw(`status-${key}`, value))

const buttonRow = `
  <button type="button" class="cw-btn">默认按钮</button>
  <button type="button" class="cw-btn cw-btn-primary">暖白反色主操作</button>
  <button type="button" class="cw-btn cw-btn-accent">去确认 / 拍板</button>
  <button type="button" class="cw-btn cw-btn-danger">危险操作</button>
  <button type="button" class="cw-btn cw-btn-ghost">Ghost</button>
  <button type="button" class="cw-btn cw-btn-sm">小按钮</button>
  <button type="button" class="cw-btn cw-btn-sm cw-btn-primary">小主操作</button>
  <button type="button" class="cw-btn" disabled>禁用</button>
`

const chipRow = `
  <span class="cw-chip">默认 chip</span>
  <span class="cw-chip ok">自动验收</span>
  <span class="cw-chip warn">待验收</span>
  <span class="cw-chip danger">阻塞</span>
  <span class="cw-chip accent">待确认</span>
  <span class="cw-chip muted">已归档</span>
  <span class="cw-tag">#标签</span>
  <span class="cw-prio P0">P0</span><span class="cw-prio P1">P1</span><span class="cw-prio P2">P2</span><span class="cw-prio P3">P3</span>
`

const cardGrid = `
  <button type="button" class="cw-card running" style="cursor:default">
    <div class="cw-card-meta"><span class="cw-prio P0">P0</span><span class="cw-card-id">T-27</span></div>
    <div class="cw-card-title">账本接入会话与验收流程：回报同步、验收后自动写回、管家可读</div>
    <div class="cw-card-meta"><span class="cw-tag">#账本</span><span class="cw-tag">#回报</span><span class="cw-note">执行中</span></div>
  </button>
  <button type="button" class="cw-card review" style="cursor:default">
    <div class="cw-card-meta"><span class="cw-prio P1">P1</span><span class="cw-card-id">T-30</span></div>
    <div class="cw-card-title">派发上下文增强：同伴上下文与重复 / 冲突回报指引</div>
    <div class="cw-card-meta"><span class="cw-tag">#提示词</span><span class="cw-note">已交付，等你验收</span></div>
  </button>
  <button type="button" class="cw-card blocked" style="cursor:default">
    <div class="cw-card-meta"><span class="cw-prio P1">P1</span><span class="cw-card-id">T-35</span></div>
    <div class="cw-card-title">团队化 UI 视觉回归与截图归档（预览评审后）</div>
    <div class="cw-card-meta"><span class="cw-tag">#UI</span><span class="cw-note danger">合并冲突</span></div>
  </button>
  <button type="button" class="cw-card done" style="cursor:default">
    <div class="cw-card-meta"><span class="cw-prio P0">P0</span><span class="cw-card-id">T-26</span></div>
    <div class="cw-card-title">实现协作框交接账本的数据模型、持久化与仓库文档同步</div>
    <div class="cw-card-meta"><span class="cw-tag">#账本</span><span class="cw-note ok">自动验收</span></div>
  </button>
`

const planPreview = `
  <div class="cw-plan">
    <div class="cw-plan-header">
      <div class="cw-plan-req-line">
        <span class="cw-plan-req-id">需求 R-11</span>
        <span class="cw-plan-req-title">团队化工作台 UI 重设计方案</span>
      </div>
      <div class="cw-plan-head"><span>分工方案 PL-10</span><span class="cw-chip accent">待确认</span><span class="cw-note">共 6 个工作包</span></div>
    </div>
    <div class="cw-plan-summary">
      <div class="cw-plan-summary-label">分工摘要</div>
      <div class="cw-plan-summary-text">先定身份与设计令牌，再铺工作台与名册，最后回归 R-5 / R-6 / R-7 / R-9 全部既有入口。</div>
    </div>
    <div class="cw-plan-task">
      <div class="cw-plan-task-head"><span class="cw-plan-seq">#pt-1</span><div class="cw-plan-task-title">身份模型与快照字段（可编辑昵称 / 头像列为后续可选）</div></div>
      <div class="cw-plan-l2">
        <span class="cw-plan-l2-tag"><span class="cw-prio P0">P0</span></span>
        <span class="cw-plan-l2-tag">协作框：阿衡 · 团队管家</span>
        <span class="cw-plan-l2-tag">◆ v0.4</span>
        <span class="cw-plan-l2-tag">截止 2026-12-28</span>
        <span class="cw-plan-l2-tag cw-touch">host/engine.js</span>
      </div>
      <div class="cw-plan-l3"><div class="cw-plan-desc">默认身份派生不依赖新数据；未知成员有回退。</div></div>
      <div class="cw-plan-l4"><button type="button" class="cw-plan-criteria-toggle">▸ 验收标准 · 3 条 <span class="cw-plan-toggle-text">展开</span></button></div>
    </div>
    <div class="cw-plan-actions">
      <div class="cw-plan-actions-label">方案操作 · 方案总览</div>
      <div class="cw-actions">
        <button type="button" class="cw-btn cw-btn-sm">编辑方案</button>
        <span class="cw-spacer"></span>
        <button type="button" class="cw-btn cw-btn-accent cw-plan-confirm">确认并开始</button>
        <button type="button" class="cw-btn cw-btn-ghost cw-btn-sm">放弃</button>
      </div>
    </div>
  </div>
`

const previewCss = `
html, body { margin: 0; padding: 0; background: ${T.color.canvas}; }
.cw-root.preview-root { height: auto; min-height: 100vh; overflow: visible; padding-top: 0; }
.preview-stage { max-width: 1320px; margin: 0 auto; padding: 32px 32px 48px; display: flex; flex-direction: column; gap: 22px; }
.preview-head { display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap; border-bottom: 1px solid var(--cw-line); padding-bottom: 16px; }
.preview-kicker { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); letter-spacing: .06em; color: var(--cw-text-3); }
.preview-title { margin: 3px 0 4px; font-family: var(--cw-font-display); font-size: var(--cw-fs-page); line-height: var(--cw-lh-page); font-weight: var(--cw-fw-page); letter-spacing: var(--cw-tracking-page); }
.preview-sub { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); color: var(--cw-text-2); max-width: 760px; }
.preview-meta { margin-left: auto; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); text-align: right; }
.panel { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-l); background: var(--cw-surface-1); padding: 18px; display: flex; flex-direction: column; gap: 14px; }
.panel-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.panel-title { font-size: var(--cw-fs-section); line-height: var(--cw-lh-section); font-weight: var(--cw-fw-section); letter-spacing: var(--cw-tracking-section); }
.panel-note { margin-left: auto; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); }
.sw-group h3 { margin: 0 0 8px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: var(--cw-fw-meta); color: var(--cw-text-2); }
.sw-grid { display: flex; flex-wrap: wrap; gap: 8px 10px; }
.sw { display: flex; flex-direction: column; gap: 3px; width: 92px; min-width: 0; }
.sw i { display: block; height: 24px; border-radius: var(--cw-radius-s); border: 1px solid var(--cw-line); }
.sw b { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600; color: var(--cw-text-1); overflow-wrap: anywhere; }
.sw span { font-family: var(--cw-font-mono); font-size: 9px; line-height: 1.3; color: var(--cw-text-3); overflow-wrap: anywhere; user-select: all; }
.demo-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.demo-label { width: 92px; flex: none; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); }
.demo-block { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.demo-grid-2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.demo-grid-2 > * { min-width: 0; }
.cw-card-preview-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.preview-inline-mask { position: static; inset: auto; display: block; padding: 0; background: transparent; overflow: visible; }
.preview-inline-mask .cw-modal { width: 100%; max-height: none; }
.preview-inline-toast { position: static; left: auto; bottom: auto; transform: none; max-width: none; align-self: flex-start; display: inline-flex; }
.preview-inline-overlay { position: static; right: auto; bottom: auto; max-width: 420px; pointer-events: auto; }
.preview-inline-tooltip { position: static; display: inline-block; }
.preview-foot { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); border-top: 1px solid var(--cw-line); padding-top: 12px; }
@media (max-width: 900px) { .demo-grid-2, .cw-card-preview-grid { grid-template-columns: 1fr; } .preview-meta { margin-left: 0; text-align: left; } }
`

const html = `<!doctype html>
<html lang="zh-CN" data-style="a">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>暖石墨工作室 · 设计令牌与基础组件预览（T-36）</title>
  <style>${CSS}${previewCss}</style>
</head>
<body>
  <div class="cw-root preview-root">
    <div class="preview-stage">
      <div class="preview-head">
        <div>
          <div class="preview-kicker">R-12 · T-36 · DIRECTION A</div>
          <div class="preview-title">暖石墨工作室 · 设计令牌与基础组件</div>
          <div class="preview-sub">由真实的 <code>client/tokens.js</code> 与 <code>client/styles.js</code> 渲染的组件级预览（headless Edge 静态截图）。仅覆盖设计基础；身份系统、任务板/名册/对话/设置布局由 T-37～T-40 继续落地，当前工作台功能与入口未改变。</div>
        </div>
        <div class="preview-meta">A · Warm Graphite Studio<br>软黑暖石墨 / 暖象牙 / 唯一动作强调朱砂橙<br>零外部依赖 · .cw-* 作用域</div>
      </div>

      <section class="panel">
        <div class="panel-head"><span class="panel-title">01 · 颜色令牌</span><span class="panel-note">颜色值全部来自 TOKENS.color；仅 .cw-root 作用域内生效</span></div>
        ${group('基底与文字 / 动作强调 / 语义状态', colorSwatches)}
        ${group('身份色（仅头像 / 名牌 / 身份条）', identitySwatches)}
        ${group('优先级色（P0–P3）', prioritySwatches)}
        ${group('成员状态派生色（6 态 + 离线）', statusSwatches)}
      </section>

      <section class="panel">
        <div class="panel-head"><span class="panel-title">02 · 按钮、Chip、标签</span><span class="panel-note">暖白反色 = 一般主操作；朱砂橙实底 = 轮到你拍板；每屏橙底主按钮 ≤1–2 个</span></div>
        <div class="demo-row"><span class="demo-label">按钮</span><div class="demo-row">${buttonRow}</div></div>
        <div class="demo-row"><span class="demo-label">Chip / 标签</span><div class="demo-row">${chipRow}</div></div>
        <div class="demo-row"><span class="demo-label">R-5 待确认横幅</span>
          <div class="cw-approval-banner" style="margin:0;flex:1 1 420px">
            <div class="cw-approval-head"><span class="cw-approval-icon" aria-hidden="true">⚠</span><b>1 个协作框等待你确认</b><span class="cw-approval-sub">点击「去确认」打开对应协作框会话，在审批卡片中允许或拒绝</span></div>
            <div class="cw-approval-list"><div class="cw-approval-row"><div class="cw-approval-text"><div class="cw-approval-title">言溪 · 对话设计师 等你确认审批</div><div class="cw-approval-detail">审批：collab_ask_user · 请确认是否继续派发 T-31</div></div><button type="button" class="cw-btn cw-btn-accent cw-btn-sm">去确认</button></div></div>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span class="panel-title">03 · 输入与提示</span><span class="panel-note">surface-2 输入底 + 1px 线；focus-visible 为 2px 朱砂橙环 + 2px 偏移</span></div>
        <div class="demo-grid-2">
          <div class="demo-block">
            <div class="cw-field"><label>文本框（Input）</label><input class="cw-input" placeholder="搜索标题 / 描述 / 编号" aria-label="预览输入框" /></div>
            <div class="cw-field"><label>下拉框（Select）</label><select class="cw-select" aria-label="预览下拉框"><option>全部协作框</option><option>阿衡 · 团队管家</option></select></div>
            <div class="cw-field"><label>多行文本（Textarea）</label><textarea class="cw-textarea" rows="2" placeholder="输入需求或回复阿衡…" aria-label="预览多行输入"></textarea></div>
            <label class="cw-check"><input type="checkbox" defaultChecked /> 允许重叠（勾选后才能确认）</label>
          </div>
          <div class="demo-block">
            <div class="cw-banner warn" style="margin:0">warn：检测到需要确认的重叠，请先勾选「允许重叠」。</div>
            <div class="cw-banner error" style="margin:0">error：合并冲突 / 校验失败时任务转为阻塞并保留分支与 worktree。</div>
            <div class="cw-banner" style="margin:0">默认提示：确认前只是草稿，不会创建任务或派发。</div>
            <div class="cw-alert"><b>阿衡提醒</b><span>T-35「团队化 UI 视觉回归」合并冲突：client/main.jsx 在集成分支有未合并改动。</span></div>
            <div class="demo-row"><span class="cw-note warn">warn 文字</span><span class="cw-note danger">danger 文字</span><span class="cw-note ok">success 文字</span><span class="cw-hint">hint 文字</span></div>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span class="panel-title">04 · 卡片与方案片段</span><span class="panel-note">任务卡 / 方案卡使用 surface-1 / surface-2；1px 线 + 左侧语义条；内容卡不透明</span></div>
        <div class="cw-card-preview-grid">${cardGrid}</div>
        <div class="demo-grid-2">
          <div class="cw-box-card pending">
            <div class="cw-box-title"><span class="cw-chip accent">待确认</span> 言溪 · 对话设计师 <span class="cw-note">BX-3</span></div>
            <div class="cw-note">等你确认审批 · 审批：collab_ask_user · 请确认是否继续派发 T-31</div>
            <div class="cw-actions"><button type="button" class="cw-btn cw-btn-accent cw-btn-sm">去确认</button><button type="button" class="cw-btn cw-btn-sm">打开会话</button></div>
          </div>
          <div class="cw-section" style="padding:14px">
            <h3>团队名册（卡片基础）</h3>
            <div class="cw-kv"><div>职责说明</div><div>负责工作台宿主与引擎：账本衔接、回报同步、重叠校验与数据一致性。</div><div>负责范围</div><div><span class="cw-tag">host/engine.js</span> <span class="cw-tag">tests/</span></div><div>专家</div><div>standard · 系统工程师</div></div>
          </div>
        </div>
        ${planPreview}
      </section>

      <section class="panel">
        <div class="panel-head"><span class="panel-title">05 · Modal / Toast / Tooltip</span><span class="panel-note">玻璃仅用于层级：顶栏 / Modal / 全局浮层卡；普通卡片与 dock 保持不透明</span></div>
        <div class="demo-grid-2">
          <div class="cw-modal-mask preview-inline-mask">
            <div class="cw-modal" role="dialog" aria-label="预览弹窗">
              <div class="cw-modal-head">确认并开始</div>
              <div class="cw-modal-body">确认后将创建正式任务并按依赖、优先级、截止时间与协作框空闲自动派发；重试与打回不会重复确认开工。</div>
              <div class="cw-modal-foot"><button type="button" class="cw-btn cw-btn-ghost">取消</button><button type="button" class="cw-btn cw-btn-accent">确认并开始</button></div>
            </div>
          </div>
          <div class="demo-block">
            <div class="cw-toast preview-inline-toast">已保存（组件预览，不写数据）</div>
            <div class="cw-toast error preview-inline-toast">保存失败：请检查工程配置</div>
            <div class="cw-overlay preview-inline-overlay">
              <div class="cw-toast-card"><div class="cw-approval-card-title"><span aria-hidden="true">⚠</span> 言溪 · 对话设计师 等你确认审批</div><div class="cw-approval-card-detail">审批：collab_ask_user · 需要你确认是否继续派发 T-31</div><div class="cw-actions"><button type="button" class="cw-btn cw-btn-accent cw-btn-sm">去确认</button></div></div>
            </div>
            <div><span class="cw-tooltip preview-inline-tooltip">Tooltip：编号、分支、会话短 id 等元信息可悬停查看</span></div>
          </div>
        </div>
      </section>

      <div class="preview-foot">R-12 · T-36 组件级 UI 预览（真实 styles.js + tokens.js，headless Edge 渲染）· 不含 T-37 身份系统 / T-38 任务板 / T-39 对话 / T-40 设置布局 · 不接后端、不改 P-3 状态 · 重新生成：node scripts/verify-design-system-preview.mjs</div>
    </div>
  </div>
</body>
</html>`

fs.writeFileSync(htmlPath, html, 'utf8')

function run(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t36-preview-'))
  try {
    return spawnSync(edgePath, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-sandbox',
      `--user-data-dir=${profile}`, ...args,
    ], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

const shotRes = run(['--window-size=1440,2600', '--virtual-time-budget=3000', `--screenshot=${shotPath}`, pathToFileURL(htmlPath).href])
if (shotRes.error || !fs.existsSync(shotPath)) {
  console.error('screenshot failed:', shotRes.error?.message || shotRes.stderr?.slice(-400) || 'missing output')
  process.exit(1)
}
const domRes = run(['--window-size=1440,2600', '--virtual-time-budget=2500', '--dump-dom', pathToFileURL(htmlPath).href])
const dom = domRes.stdout || ''
const checks = [
  ['style tokens embedded', html.includes('--cw-canvas: #0B0C10;') && html.includes('--cw-status-pending: #FF6B3D;')],
  ['token swatches rendered', (dom.match(/class="sw"/g) || []).length >= 33],
  ['base components rendered', ['cw-btn-primary', 'cw-btn-accent', 'cw-chip', 'cw-card', 'cw-input', 'cw-modal', 'cw-toast', 'cw-tooltip', 'cw-plan'].every(c => dom.includes(c))],
  ['no external resource links', !/https?:\/\//.test(html) && !/<script[^>]+src=/.test(html)],
  ['screenshot written', fs.statSync(shotPath).size > 50 * 1024],
]
let fail = 0
for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  if (!ok) fail += 1
}
console.log(`\n输出：${path.relative(root, htmlPath)}（${Math.round(fs.statSync(htmlPath).size / 1024)}KB）`)
console.log(`截图：${path.relative(root, shotPath)}（${Math.round(fs.statSync(shotPath).size / 1024)}KB，1440×2600）`)
console.log(fail ? `结果：${fail} 项失败` : '结果：5 项全部通过（组件级预览，非运行中 DSH 工作台）')
process.exit(fail ? 1 : 0)
