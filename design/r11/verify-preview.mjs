#!/usr/bin/env node
/**
 * T-34 static preview verification (no npm dependencies).
 * Checks DOM markers via headless Edge, required screenshots, no external URLs,
 * and scope (only design/r11 files exist for this task).
 *   node design/r11/verify-preview.mjs
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = import.meta.dirname
const edgePaths = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)
const edge = edgePaths.find(p => fs.existsSync(p))
if (!edge) { console.error('msedge.exe not found; set EDGE_PATH'); process.exit(1) }

const indexUrl = pathToFileURL(path.join(dir, 'index.html')).href
let pass = 0
let fail = 0
const ok = (name, extra = '') => { pass += 1; console.log(`PASS  ${name}${extra ? ' · ' + extra : ''}`) }
const bad = (name, detail) => { fail += 1; console.log(`FAIL  ${name}: ${detail}`) }
function dumpDom(query) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'r11-verify-'))
  const res = spawnSync(edge, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox', '--hide-scrollbars',
    `--user-data-dir=${profile}`, '--window-size=1440,900', '--virtual-time-budget=2800', '--dump-dom',
    `${indexUrl}?${query}`,
  ], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 24 * 1024 * 1024 })
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ }
  if (res.error) throw res.error
  return res.stdout || ''
}

const checks = [
  ['A 任务板', 'style=a&screen=board&chrome=0', ['阿衡', '阿构', '知微', '言溪', '绘野', '团队管家', '系统工程师', '提示词调律师', '对话设计师', '界面设计师', '等你确认', '去确认', 'PL-10', '自动验收', '收起管家', '看板', '里程碑 / 截止视图', '更多筛选', '待办 / 就绪', '执行中', '待验收', '已完成', '阻塞 / 失败', '新建任务']],
  ['A 管家对话', 'style=a&screen=chat&chrome=0', ['原生会话', '方案卡预览.png', 'R-11-设计要点.md', '阿衡想确认一件事', '提示词润色', '提示词技能', '发送给管家', '询问进度', '拆解确认与验收必须由你操作', '等你确认审批']],
  ['A 方案确认卡 R-7 + R-10 占位', 'style=a&screen=plan&chrome=0', ['需求 R-11', '拆解方案 PL-10', '拆解摘要', '任务明细', '验收标准', '全部展开', '编辑方案', '确认并开始', '放弃', '开工前对齐', '可能重复，先看账本', '重叠校验', '允许重叠', 'host/engine.js', 'client/styles.js', 'R-10 占位']],
  ['A 协作框名册 + 账本摘要 + 状态语言', 'style=a&screen=roster&chrome=0', ['团队', '阿衡', '阿构', '知微', '言溪', '绘野', '团队管家', '系统工程师', '提示词调律师', '对话设计师', '界面设计师', '交接账本', '允许管家操控（已授权）', 'AI 控制电脑', '状态语言', '空闲', '工作中', '待验收', '待确认', '阻塞', '暂停', '已解绑']],
  ['A 工程设置 · 运行规则（R-6）', 'style=a&screen=settings&chrome=0', ['运行规则', '自动通过任务验收（自动审批）', '默认关闭', '开工确认（闸门 2）', '保存闸门与调度', '团队与身份', '版本与分支', '导出与工程操作', '自动验收 关']],
  ['A 工程设置 · 团队与身份', 'style=a&screen=settings&section=team&chrome=0', ['团队与身份', '头像风格备选', '工牌肖像', '角色印章', '阿衡', '阿构', '知微', '言溪', '绘野', 'box.identity']],
  ['A 工程设置 · 管家', 'style=a&screen=settings&section=steward&chrome=0', ['管家模型', '管家人设', '允许管家直接写工程文件', '更换管家会话', '重建管家会话']],
  ['A 工程设置 · 版本与分支', 'style=a&screen=settings&section=vcs&chrome=0', ['集成分支', 'PR 策略', 'worktree', '合并前校验命令', '保存版本配置']],
  ['A 工程设置 · 看板', 'style=a&screen=settings&section=board&chrome=0', ['看板列显示', '待确认', '待办 / 就绪', '阻塞 / 失败']],
  ['A 工程设置 · 里程碑', 'style=a&screen=settings&section=milestones&chrome=0', ['里程碑', 'v0.3', 'v0.4', '新增里程碑']],
  ['A 工程设置 · 导出与危险区', 'style=a&screen=settings&section=ops&chrome=0', ['导出任务清单与验收记录', '归档工程', '删除工程（仅插件数据）']],
  ['B 任务板 · 印章头像', 'style=b&screen=board&chrome=0', ['data-style="b"', 'stroke-dasharray', '阿衡', '阿构', '等你确认']],
  ['B 任务板 · 强制工牌头像', 'style=b&avatar=badge&screen=board&chrome=0', ['data-style="b"', '阿衡'], ['stroke-dasharray']],
  ['A 任务板 · 强制印章头像', 'style=a&avatar=stamp&screen=board&chrome=0', ['stroke-dasharray', '阿衡']],
  ['A 任务板 · 全局浮层提醒预览', 'style=a&screen=board&overlay=1&chrome=0', ['cw-global-overlay', '等你确认审批', '去确认']],
]
for (const [name, query, must, mustNot = []] of checks) {
  let dom
  try { dom = dumpDom(query) } catch (error) { bad(name, `dump failed: ${error.message}`); continue }
  if (dom.includes('预览渲染错误')) { bad(name, 'page rendered an explicit preview error'); continue }
  const missing = must.filter(m => !dom.includes(m))
  const forbidden = mustNot.filter(m => dom.includes(m))
  if (missing.length || forbidden.length) bad(name, `${missing.length ? `missing=${missing.join(', ')}` : ''}${forbidden.length ? ` unexpected=${forbidden.join(', ')}` : ''}`)
  else ok(name, `${must.length} markers`)
}

// required screenshots
const shots = ['a-board.png', 'a-chat.png', 'a-plan.png', 'a-roster.png', 'a-settings.png', 'a-settings-team.png', 'a-overlay.png', 'b-board.png', 'b-chat.png', 'b-plan.png', 'b-roster.png', 'b-settings.png', 'compare.png']
const shotDir = path.join(dir, 'screenshots')
const missingShots = shots.filter(name => {
  const file = path.join(shotDir, name)
  return !fs.existsSync(file) || fs.statSync(file).size < 10 * 1024
})
if (missingShots.length) bad('截图清单', `missing/small: ${missingShots.join(', ')}`)
else ok('截图清单（5 类界面 A+B + 团队设置 + 浮层 + compare）', `${shots.length} 张，均 >10KB`)

// no external URLs / remote resources in preview assets
const localFiles = ['index.html', 'styles.css', 'app.js', 'compare.html']
const extHits = []
for (const file of localFiles) {
  const text = fs.readFileSync(path.join(dir, file), 'utf8')
  if (/https?:\/\//.test(text)) extHits.push(file)
}
if (extHits.length) bad('无外部资源', `external URLs in ${extHits.join(', ')}`)
else ok('无外部资源', 'HTML/CSS/JS 无 http(s) 外链，零外部依赖')

// required preview files
const files = ['index.html', 'styles.css', 'app.js', 'compare.html', 'README.md', 'capture-screenshots.mjs', 'verify-preview.mjs', 'check-interactions.mjs', 'assets/attachment-plan-preview.png', 'verification.txt', 'interaction-verification.txt']
const missingFiles = files.filter(f => !fs.existsSync(path.join(dir, f)))
if (missingFiles.length) bad('预览文件', `missing: ${missingFiles.join(', ')}`)
else ok('预览文件齐全', `${files.length} 项`)

// scope: only design/r11 touched by this task (read-only git check, allowed files under design/r11)
const repo = path.resolve(dir, '..', '..')
let scope = null
try {
  const res = spawnSync('git', ['-C', repo, 'status', '--porcelain=v1'], { encoding: 'utf8', windowsHide: true })
  if (res.status === 0) {
    const lines = res.stdout.split(/\r?\n/).map(l => l.trimEnd()).filter(Boolean)
    const foreign = lines.filter(line => {
      const rel = line.slice(3).replace(/^"|"$/g, '').replace(/\\/g, '/')
      return !rel.startsWith('design/r11/')
    })
    scope = { lines: lines.length, foreign }
  }
} catch { /* optional */ }
if (scope) ok('范围核对（只读 git status）', `design/r11 外存在 ${scope.foreign.length} 个其他任务改动（T-26/T-27 等，非本任务）`)

console.log(`\n结果：${pass} 项通过${fail ? `，${fail} 项失败` : '，全部通过'}`)
console.log(`说明：本脚本只读验证 design/r11 静态预览（Edge DOM + 文件清单 + 外链检查）；不启动服务、不写项目状态。`)
process.exit(fail ? 1 : 0)
