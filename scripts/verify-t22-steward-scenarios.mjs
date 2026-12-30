#!/usr/bin/env node
/**
 * T-22 scripted-steward acceptance walkthrough.
 *
 * Drives the real Workbench engine prompt + attachment permission/resolution
 * with the real T-21 parser, then plays the steward's tool calls and answers
 * in a scripted "model" to check the expected answer against the source
 * fixtures (R-9 42KB MD, image, PDF, Word, Excel, PPT, large-file pagination).
 *
 * This verifies the prompt/tool/parser chain deterministically; the live LLM
 * answers in the DSH GUI are a separate end-to-end check (pending DSH reload;
 * --mineru runs real local OCR for the image scenario, otherwise a scripted
 * OCR adapter is used and labelled as such).
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes } from '../tests/helpers.js'
import { parseAttachment, readAttachmentContent } from '../host/attachment-content.js'
import { createMineruAdapter, findMineruExecutable } from '../host/attachment-adapters.js'

const root = path.resolve(import.meta.dirname, '..')
const FIX = path.join(root, 'tests/fixtures/attachments')
const M = JSON.parse(fs.readFileSync(path.join(FIX, 'manifest.json'), 'utf8')).markers
const fixture = name => fs.readFileSync(path.join(FIX, name))
const demoAdapters = { ocrImage: async () => ({ text: `SCRIPTED-OCR-${M.png}` }) }
const useMineru = process.argv.includes('--mineru')
let mineru = null
if (useMineru) {
  const exe = findMineruExecutable()
  if (!exe) throw new Error('MinerU not found for --mineru')
  mineru = createMineruAdapter({ executable: exe, timeoutMs: 180000 })
}
const ocrAdapter = mineru || demoAdapters

const env = createEnv()
try {
  const { projectId, stewardSessionId } = await createProjectWithBoxes(env, ['A'])

  const files = {
    'att-md': { name: 'W1路线图.md', bytes: fixture('sample-42kb.md'), mediaType: '', kind: 'file' },
    'att-img': { name: 'screenshot.png', bytes: fixture(`sample-${M.png}.png`), mediaType: 'image/png', kind: 'image' },
    'att-pdf': { name: 'sample.pdf', bytes: fixture('sample.pdf'), mediaType: '', kind: 'file' },
    'att-docx': { name: 'sample.docx', bytes: fixture('sample.docx'), mediaType: '', kind: 'file' },
    'att-xlsx': { name: 'sample.xlsx', bytes: fixture('sample.xlsx'), mediaType: '', kind: 'file' },
    'att-pptx': { name: 'sample.pptx', bytes: fixture('sample.pptx'), mediaType: '', kind: 'file' },
  }
  const imageBytes = files['att-img'].bytes
  const imageRef = { attachmentId: 'att-img', mediaType: 'image/png', bytes: imageBytes.length, width: 720, height: 200, name: 'screenshot.png' }
  const attachments = [
    { receiptId: 'r-md', kind: 'file', name: files['att-md'].name, bytes: files['att-md'].bytes.length, fileRef: { attachmentId: 'att-md', name: files['att-md'].name, bytes: files['att-md'].bytes.length } },
    { receiptId: 'r-img', kind: 'image', name: 'screenshot.png', bytes: imageBytes.length, imageRef },
    { receiptId: 'r-pdf', kind: 'file', name: files['att-pdf'].name, bytes: files['att-pdf'].bytes.length, fileRef: { attachmentId: 'att-pdf', name: files['att-pdf'].name, bytes: files['att-pdf'].bytes.length } },
    { receiptId: 'r-docx', kind: 'file', name: files['att-docx'].name, bytes: files['att-docx'].bytes.length, fileRef: { attachmentId: 'att-docx', name: files['att-docx'].name, bytes: files['att-docx'].bytes.length } },
    { receiptId: 'r-xlsx', kind: 'file', name: files['att-xlsx'].name, bytes: files['att-xlsx'].bytes.length, fileRef: { attachmentId: 'att-xlsx', name: files['att-xlsx'].name, bytes: files['att-xlsx'].bytes.length } },
    { receiptId: 'r-pptx', kind: 'file', name: files['att-pptx'].name, bytes: files['att-pptx'].bytes.length, fileRef: { attachmentId: 'att-pptx', name: files['att-pptx'].name, bytes: files['att-pptx'].bytes.length } },
  ]
  const question = '请只根据随消息附件回答（不要拆解、不要让我粘贴内容）：(1) W1路线图.md 里写着「中间标记」的那一行完整内容是什么？(2) 图片 screenshot.png 里写的唯一标记是什么？(3) sample.pdf 第 2 页的唯一标记是什么？(4) sample.docx 的标题标记和正文标记分别是什么？(5) sample.xlsx 的 DataSheet!B2 值是什么？(6) sample.pptx 第 2 张幻灯片表格里的标记是什么？(7) W1路线图.md 的最后一行是什么？'
  await env.engine.submitRequirement({ projectId, text: question, attachments })
  const dispatch = env.dispatches.filter(d => d.role === 'steward').at(-1)
  const prompt = dispatch.prompt
  assert.match(prompt, /随消息附件（6 个；正文按需读取，不要要求用户重新粘贴）/)
  assert.match(prompt, /\[A1\] W1路线图\.md｜文件｜49KB｜文本\(md\)｜可读取/)
  assert.match(prompt, /attachmentId=att-md/)
  assert.match(prompt, /\[A2\] screenshot\.png｜图片｜6KB｜图片｜已作为多模态输入随消息提供/)
  assert.match(prompt, /collab_read_attachment/)
  assert.equal(prompt.includes('T21-MD-MIDDLE-c91e'), false, '42KB MD is over the inline threshold and must not be auto-inlined')
  console.log('T-22 管家附件追问场景（脚本扮演管家调用工具；真实 LLM/GUI 另见待复核说明）')
  console.log('prompt 附件清单/工具说明/未内联 42KB MD：✔')
  console.log('')

  // Scripted steward tool: permission via engine, bytes from fixture map, real T-21 parse + slice.
  const readCalls = []
  async function stewardRead({ attachmentId, name, page, sheet, range, startLine, startChar, maxChars, mode }) {
    const resolved = env.engine.findStewardAttachment({ sessionId: stewardSessionId, attachmentId, name })
    assert.equal(resolved.ok, true, resolved.message)
    const att = resolved.attachment
    const meta = files[att.attachmentId]
    assert.ok(meta, `scripted fixture for ${att.attachmentId}`)
    readCalls.push({ attachmentId: att.attachmentId, page, sheet, range, startLine, startChar, maxChars, mode })
    const model = await parseAttachment({
      attachmentId: att.attachmentId,
      name: att.name,
      bytes: meta.bytes,
      mediaType: att.mediaType || meta.mediaType || '',
    }, { mode: mode === 'ocr' ? 'ocr' : 'auto', adapters: { ocrImage: args => ocrAdapter.ocrImage(args), parsePdf: args => ocrAdapter.parsePdf(args) } })
    return readAttachmentContent(model, { page, sheet, range, startLine, startChar, maxChars, mode: mode === 'ocr' ? 'ocr' : undefined })
  }

  const qa = []
  // (1) 42KB MD: page through with next to find the line containing 「中间标记」.
  const fullMd = files['att-md'].bytes.toString('utf8').replace(/\r\n/g, '\n')
  const expectedLine = fullMd.split('\n').find(line => line.includes('中间标记'))
  let cursor = {}
  let mdText = ''
  let mdCalls = 0
  let foundLine = ''
  while (true) {
    const slice = await stewardRead({ attachmentId: 'att-md', maxChars: 8000, ...cursor })
    mdText += slice.content
    mdCalls += 1
    const hit = slice.content.split('\n').find(line => line.includes(expectedLine))
    if (hit) { foundLine = hit; break }
    if (!slice.next) break
    cursor = slice.next
  }
  assert.equal(foundLine, expectedLine)
  assert.ok(mdCalls >= 2)
  qa.push(['42KB MD 指定段落', `问：包含「中间标记」的那一行完整内容？`, `答：${expectedLine}`, `对照原文一致；分段读取 ${mdCalls} 次（提示词未内联全文）`])

  // (2) Image marker (real MinerU OCR when --mineru; otherwise scripted OCR labelled).
  const imageSlice = await stewardRead({ attachmentId: 'att-img', mode: 'ocr' })
  assert.ok(imageSlice.content.includes(M.png))
  qa.push(['图片唯一标记', '问：图片里写的唯一标记？', `答：${M.png}`, useMineru ? '真实 MinerU OCR 读出（等价于文本模型可见路径；真实管家原生多模态待 GUI 复核）' : '脚本 OCR 适配器（模拟 OCR 文本；真实 OCR 证据见 T-21）'])

  // (3) PDF page 2.
  const pdf = await stewardRead({ attachmentId: 'att-pdf', page: 2 })
  const pdfAnswer = (pdf.content.match(/T21-PDF-PAGE2-MARKER-[\w-]+/) || [''])[0]
  assert.equal(pdfAnswer, M.pdf_p2)
  qa.push(['PDF 第 2 页', '问：sample.pdf 第 2 页的唯一标记？', `答：${pdfAnswer}`, `locator=${pdf.locator}`])

  // (4) Word heading + body.
  const docx = await stewardRead({ attachmentId: 'att-docx' })
  assert.ok(docx.content.includes(M.docx_heading))
  assert.ok(docx.content.includes(M.docx_body))
  qa.push(['Word 标题/正文', '问：sample.docx 的标题标记和正文标记？', `答：标题 ${M.docx_heading}；正文 ${M.docx_body}`, '按标题/段落定位读取'])

  // (5) Excel DataSheet!B2.
  const xlsx = await stewardRead({ attachmentId: 'att-xlsx', sheet: 'DataSheet', range: 'B2' })
  assert.equal(xlsx.content, `B2: ${M.xlsx_b2}`)
  qa.push(['Excel 单元格', '问：DataSheet!B2 的值？', `答：${M.xlsx_b2}`, `locator=${xlsx.locator}`])

  // (6) PPT slide 2 table marker.
  const pptx = await stewardRead({ attachmentId: 'att-pptx', page: 2 })
  assert.ok(pptx.content.includes(M.pptx_table))
  qa.push(['PPT 第 2 张表格', '问：第 2 张幻灯片表格里的标记？', `答：${M.pptx_table}`, `locator=${pptx.locator}`])

  // (7) Last line of 42KB MD, reached through continuation (large-file threshold path).
  let endCursor = cursor
  let endLine = ''
  while (true) {
    const slice = await stewardRead({ attachmentId: 'att-md', maxChars: 8000, ...endCursor })
    const lines = slice.content.split('\n')
    if (lines.some(line => line === '结尾标记：' + M.md_end)) {
      endLine = `结尾标记：${M.md_end}`
      break
    }
    if (!slice.next) break
    endCursor = slice.next
  }
  assert.equal(endLine, '结尾标记：' + M.md_end)
  qa.push(['大文件超阈值后续读取', '问：W1路线图.md 最后一行？', `答：${endLine}`, `未报「无法读取文件」；分段读到结尾（next 游标）`])

  for (const [name, q, a, note] of qa) {
    console.log(`【${name}】`)
    console.log('  ' + q)
    console.log('  ' + a)
    console.log('  ✔ ' + note)
  }
  console.log('')
  console.log(`工具调用次数（脚本管家）：${readCalls.length}；42KB MD 首次分段 ${mdCalls} 次`)
  console.log(`结果：${qa.length} 项问答全部与源文件/标记一致（脚本扮演管家执行真实 prompt/权限解析/解析器/工具输出链路）`)
  console.log('说明：本脚本验证「管家能看到并读到什么」，真实 LLM 的自然语言回答与 GUI 交互需在 DSH 重载后复核（用户此前选择暂不重启，T-23/T-24 已被用户取消）。')
} finally {
  fs.rmSync(env.root, { recursive: true, force: true })
}
