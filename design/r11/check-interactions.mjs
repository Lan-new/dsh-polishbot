#!/usr/bin/env node
/**
 * T-34 interaction smoke check (optional dev tool).
 * Launches headless Edge with CDP and verifies key prototype interactions:
 * R-6 auto-approval confirm modal + state, R-10 overlap ack gating confirm button,
 * R-7 expand / edit mode, R-5 confirm modal, image lightbox, chat style question.
 * No npm dependency (Node >=22 built-in WebSocket + fetch).
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = import.meta.dirname
const edge = process.env.EDGE_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p))
if (!edge) { console.error('Edge not found'); process.exit(1) }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'r11-cdp-'))
const port = 9410 + Math.floor(Math.random() * 400)
const urlBase = pathToFileURL(path.join(dir, 'index.html')).href
const child = spawn(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore', windowsHide: true })
let ws
let nextId = 1
const pending = new Map()
let pass = 0
let fail = 0
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ok = (name, extra = '') => { pass += 1; console.log(`PASS  ${name}${extra ? ' · ' + extra : ''}`) }
const bad = (name, detail) => { fail += 1; console.log(`FAIL  ${name}: ${detail}`) }

async function waitFor(fn, timeout = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try { if (await fn()) return true } catch { /* retry */ }
    await sleep(120)
  }
  return false
}
async function evaluate(expression) {
  const id = nextId++
  const promise = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
  const msg = await promise
  if (msg.error) throw new Error(msg.error.message)
  if (msg.result?.exceptionDetails) throw new Error(msg.result.exceptionDetails.exception?.description || 'evaluate exception')
  return msg.result?.result?.value
}
async function navigate(query) {
  const id = nextId++
  const promise = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
  ws.send(JSON.stringify({ id, method: 'Page.navigate', params: { url: `${urlBase}?${query}` } }))
  await promise
  await waitFor(async () => (await evaluate('document.readyState')) === 'complete' && (await evaluate('Boolean(document.querySelector(".cw-root"))')))
  await sleep(150)
}
async function click(selector) {
  const found = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true })()`)
  if (!found) throw new Error(`selector not found: ${selector}`)
  await sleep(120)
}
async function text(selector) {
  return evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.textContent.trim() : "" })()`)
}
async function count(selector) { return evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`) }

try {
  const ready = await waitFor(async () => {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`)
    const list = await res.json()
    const page = list.find(t => t.type === 'page')
    if (!page) return false
    ws = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }) })
    ws.addEventListener('message', event => {
      const msg = JSON.parse(event.data)
      if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); p.resolve(msg) }
    })
    return true
  })
  if (!ready) throw new Error('CDP not ready')
  for (let i = 0; i < 40; i += 1) {
    const id = nextId++
    ws.send(JSON.stringify({ id, method: 'Page.enable' })); break
  }
  await sleep(350)

  // R-6: auto approval switch -> confirm modal -> state + topbar chip
  await navigate('chrome=1&style=a&screen=settings')
  const before = await text('.cw-root .stat-chip.accent')
  await click('[data-action="toggle-auto"]')
  const modalTitle = await text('.cw-modal-head')
  if (modalTitle.includes('开启自动审批')) ok('R-6 点击自动审批开关弹出确认弹窗', modalTitle.replace(/\s+/g, ' ')); else bad('R-6 自动审批确认弹窗', modalTitle)
  await click('[data-action="modal-confirm"]')
  const after = await text('.cw-root .stat-chip.accent')
  const switchOn = await count('.switch.on')
  if (after.includes('开') && !after.includes('关') && switchOn === 1) ok('R-6 确认后开关与顶栏「自动验收」同步开启', after.replace(/\s+/g, ' ')); else bad('R-6 自动审批开启状态', `${after} / switchOn=${switchOn}`)
  await click('[data-action="toggle-auto"]')
  const afterOff = await text('.cw-root .stat-chip.accent')
  if (afterOff === '') ok('R-6 再次点击可关闭自动审批（chip 取消高亮）'); else bad('R-6 关闭自动审批', afterOff)

  // R-10: overlap checkbox gates confirm button
  await navigate('chrome=0&style=a&screen=plan')
  const disabledBefore = await evaluate('document.querySelector(\'[data-action="plan-confirm"]\').disabled')
  if (disabledBefore === true) ok('R-10 未勾选「允许重叠」时「确认并开始」禁用'); else bad('R-10 初始确认按钮状态', String(disabledBefore))
  await click('[data-action="toggle-overlap"]')
  const disabledAfter = await evaluate('document.querySelector(\'[data-action="plan-confirm"]\').disabled')
  if (disabledAfter === false) ok('R-10 勾选「允许重叠」后「确认并开始」启用'); else bad('R-10 勾选后确认按钮状态', String(disabledAfter))

  // R-7: expand all + edit mode + add/remove task
  const criteriaBefore = await count('.criteria-list')
  await click('[data-action="plan-expand-all"]')
  const criteriaAfter = await count('.criteria-list')
  if (criteriaBefore === 0 && criteriaAfter > 0) ok('R-7 全部展开显示验收标准列表', `${criteriaAfter} 个列表`); else bad('R-7 全部展开', `${criteriaBefore} -> ${criteriaAfter}`)
  await click('[data-action="plan-edit"]')
  const editInputs = await count('[data-plan-field="title"]')
  if (editInputs === 6) ok('R-7 编辑方案进入编辑态（6 个任务标题输入）'); else bad('R-7 编辑态', `title inputs=${editInputs}`)
  const tasksBefore = await count('.plan-task')
  await click('[data-action="plan-add-task"]')
  const tasksAfter = await count('.plan-task')
  if (tasksAfter === tasksBefore + 1) ok('R-7 编辑态可添加任务', `${tasksBefore} -> ${tasksAfter}`); else bad('R-7 添加任务', `${tasksBefore} -> ${tasksAfter}`)

  // R-5: go confirm opens native-session guidance modal
  await navigate('chrome=0&style=a&screen=board')
  await click('[data-action="go-confirm"]')
  const confirmTitle = await text('.cw-modal-head')
  if (confirmTitle.includes('去确认')) ok('R-5「去确认」弹窗说明跳转 DSH 原生会话', confirmTitle.replace(/\s+/g, ' ')); else bad('R-5 去确认弹窗', confirmTitle)
  await click('[data-action="modal-close"]')

  // R-9: image lightbox
  await navigate('chrome=0&style=a&screen=chat')
  await click('[data-action="lightbox"]')
  const lightbox = await count('.cw-lightbox')
  if (lightbox === 1) ok('R-9 点击图片附件打开 lightbox'); else bad('R-9 lightbox', String(lightbox))
  await click('[data-action="lightbox-close"]')

  // Chat question switches overall style to B
  await click('[data-action="question-style"][data-style="b"]')
  const style = await evaluate('document.documentElement.dataset.style')
  if (style === 'b') ok('问答卡选项切换整体方向 A → B'); else bad('问答卡切换风格', String(style))

  // review bar screen/style/avatar toggles
  await navigate('chrome=1&style=a&screen=board')
  await click('[data-action="style"][data-value="b"]')
  const style2 = await evaluate('document.documentElement.dataset.style')
  await click('[data-action="screen"][data-screen="roster"]')
  const rosterVisible = await count('.member-card')
  if (style2 === 'b' && rosterVisible >= 4) ok('审阅工具条可切换风格与界面（B / 协作框名册）'); else bad('审阅工具条切换', `${style2} / member-cards=${rosterVisible}`)
} catch (error) {
  bad('交互检查运行', error.message)
} finally {
  try { ws?.close() } catch { /* ignore */ }
  try { child.kill() } catch { /* ignore */ }
  await sleep(300)
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ }
  console.log(`\n结果：${pass} 项通过${fail ? `，${fail} 项失败` : '，全部通过'}`)
  process.exit(fail ? 1 : 0)
}
