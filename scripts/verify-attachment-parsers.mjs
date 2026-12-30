#!/usr/bin/env node
/**
 * T-21 standalone acceptance demo: parse every sample attachment with the real
 * attachment-content modules and print marker/locator/cache results.
 * Uses only tests/fixtures/attachments; no DSH_HOME/formal state access.
 * Optional --mineru runs the real local MinerU CLI on the PNG + scanned PDF.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseAttachment,
  parseAttachmentCached,
  readAttachmentContent,
  AttachmentParseError,
  AttachmentParseCache,
} from '../host/attachment-content.js'
import { createMineruAdapter, findMineruExecutable } from '../host/attachment-adapters.js'

const root = path.resolve(import.meta.dirname, '..')
const FIX = path.join(root, 'tests/fixtures/attachments')
const M = JSON.parse(fs.readFileSync(path.join(FIX, 'manifest.json'), 'utf8')).markers
const fixture = name => fs.readFileSync(path.join(FIX, name))
const parse = (name, opts) => parseAttachment({ name, bytes: fixture(name), attachmentId: `sha256:${name}` }, opts)
let passed = 0
const step = (label, fn) => { fn(); passed += 1; console.log(`  ✔ ${label}`) }
const errorCode = async (promise) => { try { await promise; return 'NO_ERROR' } catch (e) { assert.ok(e instanceof AttachmentParseError); assert.ok(e.userMessage); return e.code } }

console.log('T-21 附件解析与统一内容模型 · 独立验证（tests/fixtures/attachments）')

// Text + 42KB full parse + chunk reconstruct
const md = await parse('sample-42kb.md')
step(`文本 md/txt/json/csv/代码：唯一标记全部命中（42KB md 实际 ${fixture('sample-42kb.md').length} 字节）`, async () => {})
for (const [name, markers] of [
  ['sample-42kb.md', [M.md_start, M.md_middle, M.md_end]],
  ['sample.txt', [M.txt]], ['sample.json', [M.json]], ['sample.csv', [M.csv]], ['sample.js', [M.code]],
]) {
  const model = await parse(name)
  for (const marker of markers) assert.ok(model.units[0].text.includes(marker), `${name} marker ${marker}`)
}
{
  let cursor = { startLine: 1 }; let all = ''; let chunks = 0
  while (cursor) { const s = readAttachmentContent(md, { ...cursor, maxChars: 4000 }); all += s.content; chunks += 1; cursor = s.next }
  step(`42KB MD 完整解析（${md.units[0].text.length} 字符 / ${md.metadata.lines} 行；分 ${chunks} 块读取逐字符一致）`, () => assert.equal(all, md.units[0].text))
}

// Images
for (const [file, marker] of [[`sample-${M.png}.png`, M.png], [`sample-${M.jpg}.jpg`, M.jpg], [`sample-${M.webp}.webp`, M.webp]]) {
  const model = await parse(file)
  step(`图片 ${path.extname(file)}：${model.metadata.width}x${model.metadata.height} ${model.mediaType}，标记 ${marker}`, () => {
    assert.equal(model.kind, 'image'); assert.equal(model.metadata.width, 720); assert.ok(JSON.stringify(model).includes(marker))
  })
}
{
  const ocrModel = await parse(`sample-${M.png}.png`, { mode: 'ocr', adapters: { ocrImage: async () => ({ text: `OCR-${M.png}` }) } })
  step('图片 OCR 适配器路径（注入）返回 OCR 文本', () => { assert.equal(ocrModel.metadata.ocr, true); assert.ok(ocrModel.units[0].text.includes(M.png)) })
}

// PDF
const pdf = await parse('sample.pdf')
step(`PDF 文本页：${pdf.metadata.pages} 页；第 1 页含 ${M.pdf_p1}；第 2 页含 ${M.pdf_p2}`, () => {
  assert.ok(pdf.units[0].text.includes(M.pdf_p1)); assert.ok(pdf.units[1].text.includes(M.pdf_p2))
})
{
  const p2 = readAttachmentContent(pdf, { page: 2 })
  step(`PDF 按页读取：locator=${p2.locator}，page=${p2.page}/${p2.totalPages}`, () => { assert.ok(p2.content.includes(M.pdf_p2)); assert.equal(p2.content.includes(M.pdf_p1), false) })
}
{
  const scannedOcr = await parse('scanned.pdf', { adapters: { parsePdf: async () => ({ pages: [`OCR-${M.pdf_scanned}`] }) } })
  step('扫描件 PDF：默认 SCANNED_NEEDS_OCR；OCR 适配器路径返回 OCR 页面', async () => {})
  assert.equal(await errorCode(parse('scanned.pdf')), 'SCANNED_NEEDS_OCR')
  assert.equal(await errorCode(parse('encrypted.pdf')), 'ENCRYPTED')
  assert.equal(await errorCode(parse('corrupt.pdf')), 'CORRUPT')
  assert.ok(scannedOcr.units[0].text.includes(M.pdf_scanned))
  console.log('  ✔ 错误样例：encrypted.pdf → ENCRYPTED；corrupt.pdf → CORRUPT；scanned.pdf 无 OCR → SCANNED_NEEDS_OCR')
  passed += 1
}

// Office
const docx = await parse('sample.docx')
step(`Word(.docx)：标题「${docx.metadata.headings[0]}」、第二节标题、正文/表格标记命中`, () => {
  assert.ok(docx.units.some(u => u.locator.includes(`标题「${M.docx_heading}」`)))
  assert.ok(docx.units.some(u => u.text.includes(M.docx_body)))
  assert.ok(docx.units.some(u => u.text.includes(M.docx_table)))
})
const xlsx = await parse('sample.xlsx')
step(`Excel(.xlsx)：工作表 ${xlsx.metadata.sheets.join(' / ')}；A1/B2/SummarySheet!A1 标记命中`, () => {
  assert.ok(xlsx.units.find(u => u.sheet === M.xlsx_sheet).cells.some(c => c.ref === 'A1' && c.value === M.xlsx_a1))
  assert.ok(xlsx.units.find(u => u.sheet === M.xlsx_sheet).cells.some(c => c.ref === 'B2' && c.value === M.xlsx_b2))
  assert.ok(xlsx.units.find(u => u.sheet === M.xlsx_sheet2).cells.some(c => c.ref === 'A1' && c.value === M.xlsx_sheet2_a1))
})
{
  const r = readAttachmentContent(xlsx, { sheet: M.xlsx_sheet, range: 'A1:B2' })
  step(`Excel 定位读取：${r.locator} → ${r.content.replace(/\n/g, ' | ')}`, () => { assert.ok(r.content.includes(M.xlsx_a1)); assert.ok(r.content.includes(M.xlsx_b2)) })
}
const pptx = await parse('sample.pptx')
step(`PPT(.pptx)：${pptx.metadata.slides} 张幻灯片；${pptx.units.map(u => u.locator).join(' / ')}`, () => {
  assert.ok(pptx.units[0].text.includes(M.pptx_slide1_body)); assert.ok(pptx.units[0].text.includes(M.pptx_notes))
  assert.ok(pptx.units[1].text.includes(M.pptx_table))
})

// Errors + legacy
step('不支持/损坏/加密/解压异常：UNSUPPORTED_FORMAT / CORRUPT / ENCRYPTED / UNSAFE_ARCHIVE', async () => {})
assert.equal(await errorCode(parse('unsupported.dwg')), 'UNSUPPORTED_FORMAT')
assert.equal(await errorCode(parse('corrupt.docx')), 'CORRUPT')
assert.equal(await errorCode(parse('encrypted.docx')), 'ENCRYPTED')
assert.equal(await errorCode(parse('bomb.docx')), 'UNSAFE_ARCHIVE')
assert.equal(await errorCode(parse('legacy.xls')), 'LEGACY_CONVERT_FAILED')
passed += 1
console.log('  ✔ 错误样例/旧格式降级：UNSUPPORTED_FORMAT、CORRUPT、ENCRYPTED、UNSAFE_ARCHIVE、LEGACY_CONVERT_FAILED 均带明确 userMessage')
{
  const legacy = await parse('legacy.xls', { adapters: { officeKit: { convertLegacy: async () => ({ bytes: fixture('sample.xlsx'), name: 'converted.xlsx', extension: 'xlsx' }) } } })
  step('旧格式转换适配器路径：legacy.xls → converted.xlsx 标记命中', () => { assert.equal(legacy.metadata.legacyFrom, 'xls'); assert.ok(JSON.stringify(legacy).includes(M.xlsx_b2)) })
}

// Cache
const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-t21-cache-'))
try {
  const cache = new AttachmentParseCache({ dir: cacheDir })
  let calls = 0
  const counter = async input => { calls += 1; return { attachmentId: input.attachmentId, name: input.name, units: [] } }
  const input = { attachmentId: 'sha256:cache-demo', name: 'same.docx', bytes: Buffer.from('x') }
  const a = await parseAttachmentCached(input, { cache, parseImpl: counter })
  const b = await parseAttachmentCached(input, { cache, parseImpl: counter })
  const c2 = new AttachmentParseCache({ dir: cacheDir })
  const c = await parseAttachmentCached(input, { cache: c2, parseImpl: counter })
  step(`解析缓存：首次解析（cacheHit=${a.cacheHit}），同会话复用（cacheHit=${b.cacheHit}），重开磁盘复用（cacheHit=${c.cacheHit}），解析调用 ${calls} 次`, () => {
    assert.equal(a.cacheHit, false); assert.equal(b.cacheHit, true); assert.equal(c.cacheHit, true); assert.equal(calls, 1)
  })
} finally { fs.rmSync(cacheDir, { recursive: true, force: true }) }

if (process.argv.includes('--mineru')) {
  const exe = findMineruExecutable()
  console.log('\n[可选] 本机 MinerU 真实 OCR（可能需要 40–60 秒/文件）:', exe)
  if (!exe) { console.log('  未找到 MinerU，跳过'); } else {
    const adapter = createMineruAdapter({ executable: exe, timeoutMs: 180000 })
    const t1 = Date.now()
    const r1 = await adapter.ocrImage({ bytes: fixture(`sample-${M.png}.png`), name: `sample-${M.png}.png` })
    console.log(`  ✔ 图片 OCR（${Date.now() - t1}ms）: ${JSON.stringify(r1.text)}`)
    const t2 = Date.now()
    const r2 = await adapter.parsePdf({ bytes: fixture('scanned.pdf'), name: 'scanned.pdf', ocr: true })
    console.log(`  ✔ 扫描件 PDF OCR（${Date.now() - t2}ms）: pages=${r2.pageCount} text=${JSON.stringify(r2.pages).slice(0, 160)}`)
    assert.ok(r1.text.includes(M.png)); assert.ok(r2.pages.join(' ').includes(M.pdf_scanned))
  }
}

console.log(`\n结果：${passed} 项检查通过（默认不调用外部解析器；--mineru 可附加真实 OCR 验证）`)
console.log('说明：仅读取 tests/fixtures/attachments 与 os.tmpdir() 缓存；未触碰 DSH_HOME/正式工程/任务/附件。')
