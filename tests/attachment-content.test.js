import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseAttachment,
  parseAttachmentCached,
  readAttachmentContent,
  classifyAttachment,
  AttachmentParseError,
  ATTACHMENT_ERROR_CODES as E,
  ATTACHMENT_PARSER_VERSION,
  AttachmentParseCache,
  ATTACHMENT_LIMITS,
} from '../host/attachment-content.js'
import { createMineruAdapter, createOfficeKitAdapter, findMineruExecutable } from '../host/attachment-adapters.js'

const FIX = path.resolve(import.meta.dirname, 'fixtures/attachments')
const manifest = JSON.parse(fs.readFileSync(path.join(FIX, 'manifest.json'), 'utf8'))
const M = manifest.markers
const IMG_PNG = `sample-${M.png}.png`
const IMG_JPG = `sample-${M.jpg}.jpg`
const IMG_WEBP = `sample-${M.webp}.webp`
const fixture = name => fs.readFileSync(path.join(FIX, name))
const parseFixture = (name, options) => parseAttachment({ name, bytes: fixture(name), attachmentId: `sha256:${name}` }, options)
async function expectError(promise, code, pattern) {
  await assert.rejects(promise, error => {
    assert.ok(error instanceof AttachmentParseError, `expected AttachmentParseError, got ${error?.name}: ${error?.message}`)
    assert.equal(error.code, code)
    assert.equal(typeof error.userMessage, 'string')
    assert.ok(error.userMessage.length > 0)
    if (pattern) assert.match(error.userMessage, pattern)
    return true
  })
}

test('T-21 文本类：md/txt/json/csv/代码 均解析出唯一标记；42KB MD 完整解析', async () => {
  const cases = [
    ['sample-42kb.md', M.md_start, M.md_middle, M.md_end],
    ['sample.txt', M.txt],
    ['sample.json', M.json],
    ['sample.csv', M.csv],
    ['sample.js', M.code],
  ]
  for (const [name, ...markers] of cases) {
    const bytes = fixture(name)
    const model = await parseFixture(name)
    assert.equal(model.kind, 'text', name)
    assert.equal(model.parserVersion, ATTACHMENT_PARSER_VERSION)
    assert.equal(model.name, name)
    assert.equal(model.size, bytes.length)
    assert.equal(model.units.length, 1)
    assert.equal(model.units[0].type, 'text')
    for (const marker of markers) assert.ok(model.units[0].text.includes(marker), `${name} missing ${marker}`)
    assert.equal(model.units[0].text.length, model.metadata.chars)
    assert.equal(model.metadata.lines, model.units[0].text.split('\n').length)
  }
  const mdBytes = fixture('sample-42kb.md')
  assert.ok(mdBytes.length >= 42000, `42KB md fixture is ${mdBytes.length} bytes`)
  const md = await parseFixture('sample-42kb.md')
  assert.ok(md.units[0].text.length > 20000, '42KB md content not truncated')
  assert.equal(md.units[0].text.includes(M.md_start), true)
  assert.equal(md.units[0].text.includes(M.md_middle), true)
  assert.equal(md.units[0].text.includes(M.md_end), true)
  assert.equal(md.units[0].charCount, md.units[0].text.length)

  // Full chunked read reconstructs the exact 42KB text (no dropped newline at chunk boundaries).
  let cursor = { startLine: 1 }
  let assembled = ''
  let calls = 0
  while (cursor) {
    const slice = readAttachmentContent(md, { ...cursor, maxChars: 4000 })
    assembled += slice.content
    calls += 1
    assert.ok(slice.content.length <= 4000)
    cursor = slice.next
    assert.ok(calls < 50)
  }
  assert.equal(assembled, md.units[0].text, 'chunked reads must cover the full MD text')
  assert.ok(calls >= 5)
  // A specific middle line can be located via startLine.
  const lineNo = md.units[0].text.split('\n').findIndex(line => line.includes(M.md_middle)) + 1
  const mid = readAttachmentContent(md, { startLine: lineNo, maxChars: 500 })
  assert.ok(mid.content.includes(M.md_middle))
  assert.match(mid.locator, new RegExp(`行 ${lineNo}-`))

  // UTF-16LE BOM text decodes too; binary disguised as .txt is rejected with a clear error.
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`T21-UTF16-MARKER-${M.txt}`, 'utf16le')])
  const decoded = await parseAttachment({ name: 'utf16.txt', bytes: utf16 })
  assert.equal(decoded.metadata.encoding, 'utf-16le')
  assert.ok(decoded.units[0].text.includes(M.txt))
  await expectError(parseAttachment({ name: 'fake.txt', bytes: fixture(IMG_PNG) }), E.DECODE_FAILED, /二进制|编码/)
  await expectError(parseAttachment({ name: 'empty.txt', bytes: Buffer.alloc(0) }), E.EMPTY_FILE, /为空/)
  await expectError(parseFixture('sample-42kb.md', { limits: { textBytes: 1024 } }), E.TOO_LARGE, /上限/)
})

test('T-21 图片：png/jpg/webp 元数据与标记；OCR（注入适配器）返回文本；无 OCR 明确降级', async () => {
  for (const [name, marker] of [[IMG_PNG, M.png], [IMG_JPG, M.jpg], [IMG_WEBP, M.webp]]) {
    const model = await parseFixture(name)
    assert.equal(model.kind, 'image')
    assert.equal(model.units[0].type, 'image')
    assert.equal(model.metadata.width, 720)
    assert.equal(model.metadata.height, 200)
    assert.equal(model.metadata.ocr, false)
    assert.ok(model.name.includes(marker) || JSON.stringify(model).includes(marker), `${name} marker present`)
    const slice = readAttachmentContent(model)
    assert.equal(slice.content, '')
    assert.equal(slice.kind, 'image')
    assert.equal(slice.image.mediaType.startsWith('image/'), true)
    assert.equal(slice.image.width, 720)
  }
  // OCR only runs when requested, via the injected adapter port (MinerU in host wiring).
  const ocrCalls = []
  const ocrAdapters = { ocrImage: async ({ name, mediaType }) => { ocrCalls.push({ name, mediaType }); return { text: `OCR-TEXT-${M.png}` } } }
  const ocrModel = await parseFixture(IMG_PNG, { mode: 'ocr', adapters: ocrAdapters })
  assert.equal(ocrCalls.length, 1)
  assert.equal(ocrCalls[0].mediaType, 'image/png')
  assert.equal(ocrModel.metadata.ocr, true)
  assert.equal(ocrModel.units[0].type, 'text')
  assert.equal(ocrModel.units[0].text, `OCR-TEXT-${M.png}`)
  const ocrSlice = readAttachmentContent(ocrModel, { mode: 'ocr' })
  assert.match(ocrSlice.content, /T21-PNG-MARKER-55ee/)
  assert.equal(ocrSlice.kind, 'image')
  assert.equal(ocrSlice.ocr, true)

  await expectError(parseFixture(IMG_PNG, { mode: 'ocr' }), E.OCR_UNAVAILABLE, /OCR/)
  await expectError(parseAttachment({ name: 'bad.png', bytes: Buffer.from('not an image') }), E.CORRUPT, /图片/)
  await expectError(parseFixture(IMG_PNG, { limits: { imageBytes: 100 } }), E.TOO_LARGE, /图片过大/)
})

test('T-21 PDF：按页定位/读取；扫描件与 OCR 适配器；加密/损坏/上限明确报错', async () => {
  const pdf = await parseFixture('sample.pdf')
  assert.equal(pdf.kind, 'pdf')
  assert.equal(pdf.metadata.pages, 2)
  assert.equal(pdf.metadata.scanned, false)
  assert.equal(pdf.units.length, 2)
  assert.equal(pdf.units[0].locator, '第 1 页')
  assert.equal(pdf.units[1].locator, '第 2 页')
  assert.ok(pdf.units[0].text.includes(M.pdf_p1))
  assert.equal(pdf.units[0].text.includes(M.pdf_p2), false)
  assert.ok(pdf.units[1].text.includes(M.pdf_p2))
  const page2 = readAttachmentContent(pdf, { page: 2 })
  assert.equal(page2.locator, '第 2 页')
  assert.equal(page2.page, 2)
  assert.equal(page2.totalPages, 2)
  assert.ok(page2.content.includes(M.pdf_p2))
  assert.equal(page2.content.includes(M.pdf_p1), false)
  assert.equal(page2.truncated, false)
  const page1 = readAttachmentContent(pdf, { page: 1 })
  assert.ok(page1.content.includes(M.pdf_p1))
  await expectError(Promise.resolve().then(() => readAttachmentContent(pdf, { page: 9 })), E.NOT_FOUND, /第 9 页.*共 2 页/)

  // Scanned / image-only PDF: no text layer → explicit error without OCR; OCR adapter is used when injected.
  await expectError(parseFixture('scanned.pdf'), E.SCANNED_NEEDS_OCR, /OCR|扫描件/)
  const ocrCalls = []
  const ocrAdapters = {
    parsePdf: async ({ name, ocr }) => {
      ocrCalls.push({ name, ocr })
      return { pages: [`OCR-PDF-PAGE-1-${M.pdf_scanned}`, `OCR-PDF-PAGE-2-${M.pdf_scanned}`], method: 'ocr' }
    },
  }
  const scanned = await parseFixture('scanned.pdf', { adapters: ocrAdapters })
  assert.equal(ocrCalls.length, 1)
  assert.equal(ocrCalls[0].ocr, true)
  assert.equal(scanned.kind, 'pdf')
  assert.equal(scanned.metadata.scanned, true)
  assert.equal(scanned.metadata.method, 'ocr')
  assert.equal(scanned.metadata.pages, 2)
  assert.ok(scanned.units[0].text.includes(M.pdf_scanned))
  const ocrPage2 = readAttachmentContent(scanned, { page: 2 })
  assert.ok(ocrPage2.content.includes(`PAGE-2-${M.pdf_scanned}`))
  assert.match(ocrPage2.locator, /第 2 页/)
  // Explicit OCR mode without an OCR adapter is an explicit degrade, not a silent text extraction.
  await expectError(parseFixture('sample.pdf', { mode: 'ocr' }), E.OCR_UNAVAILABLE, /OCR/)

  await expectError(parseFixture('encrypted.pdf'), E.ENCRYPTED, /加密/)
  await expectError(parseFixture('corrupt.pdf'), E.CORRUPT, /损坏|PDF/)
  await expectError(parseFixture('sample.pdf', { limits: { pdfPages: 1 } }), E.TOO_LARGE, /页数/)
  await expectError(parseFixture('sample.pdf', { limits: { pdfBytes: 100 } }), E.TOO_LARGE, /PDF 过大/)
  // OCR adapter failure propagates as a clear, user-readable error (not a crash).
  const failingAdapter = { parsePdf: async () => { throw new Error('boom') } }
  await expectError(parseFixture('scanned.pdf', { adapters: failingAdapter }), E.OCR_UNAVAILABLE, /OCR.*失败|boom/)
})

test('T-21 Word(.docx)：标题/正文/表格标记与等价定位；分块读取；损坏/加密/解压异常报错', async () => {
  const docx = await parseFixture('sample.docx')
  assert.equal(docx.kind, 'docx')
  assert.equal(docx.metadata.headings.length, 2)
  assert.ok(docx.metadata.headings[0].includes(M.docx_heading))
  assert.equal(docx.metadata.tables, 1)
  const locators = docx.units.map(unit => unit.locator)
  assert.ok(locators.some(locator => locator.includes(`标题「${M.docx_heading}」`)))
  assert.ok(locators.some(locator => locator.includes('第二节：表格与空字段')))
  assert.ok(docx.units[0].text.includes(M.docx_body))
  assert.ok(docx.units.some(unit => unit.text.includes(M.docx_table)), 'table cell marker present')
  assert.ok(docx.units[1].text.includes(M.docx_table) && docx.units[1].text.includes('列A\t列B'))
  // Equivalent locator by heading can be found from metadata/units.
  const section = docx.units.find(unit => unit.title?.includes(M.docx_heading))
  assert.ok(section && section.locator.includes(M.docx_heading))
  // Chunked read covers body + table markers via startLine/next cursor.
  let cursor = { startLine: 1 }
  let all = ''
  while (cursor) {
    const slice = readAttachmentContent(docx, { ...cursor, maxChars: 60 })
    all += slice.content
    cursor = slice.next
  }
  assert.ok(all.includes(M.docx_body))
  assert.ok(all.includes(M.docx_table))
  await expectError(parseFixture('corrupt.docx'), E.CORRUPT, /ZIP|损坏/)
  await expectError(parseFixture('encrypted.docx'), E.ENCRYPTED, /加密|密码/)
  await expectError(parseFixture('bomb.docx'), E.UNSAFE_ARCHIVE, /zip 炸弹|解压比/)
  await expectError(parseFixture('sample.docx', { limits: { officeBytes: 1000 } }), E.TOO_LARGE, /Office 文件过大/)
})

test('T-21 Excel(.xlsx)：工作表/单元格标记、sheet+range 读取、未知工作表提示；损坏/加密报错', async () => {
  const xlsx = await parseFixture('sample.xlsx')
  assert.equal(xlsx.kind, 'xlsx')
  assert.deepEqual(xlsx.metadata.sheets, [M.xlsx_sheet, M.xlsx_sheet2])
  const dataSheet = xlsx.units.find(unit => unit.sheet === M.xlsx_sheet)
  assert.ok(dataSheet)
  assert.equal(dataSheet.locator, `工作表「${M.xlsx_sheet}」`)
  assert.deepEqual(dataSheet.cells, [
    { ref: 'A1', value: M.xlsx_a1 },
    { ref: 'B2', value: M.xlsx_b2 },
    { ref: 'C3', value: '42' },
  ])
  const summary = xlsx.units.find(unit => unit.sheet === M.xlsx_sheet2)
  assert.equal(summary.cells[0].value, M.xlsx_sheet2_a1)
  // Locate by sheet + range: only cells inside the range, with cell refs.
  const range = readAttachmentContent(xlsx, { sheet: M.xlsx_sheet, range: 'A1:B2' })
  assert.equal(range.locator, `工作表「${M.xlsx_sheet}」!A1:B2`)
  assert.equal(range.sheet, M.xlsx_sheet)
  assert.ok(range.content.includes(`A1: ${M.xlsx_a1}`))
  assert.ok(range.content.includes(`B2: ${M.xlsx_b2}`))
  assert.equal(range.content.includes('C3'), false)
  assert.equal(range.truncated, false)
  const cellA1 = readAttachmentContent(xlsx, { sheet: M.xlsx_sheet, range: 'A1' })
  assert.equal(cellA1.content, `A1: ${M.xlsx_a1}`)
  // Second sheet selection + marker.
  const sheet2Slice = readAttachmentContent(xlsx, { sheet: M.xlsx_sheet2 })
  assert.ok(sheet2Slice.content.includes(M.xlsx_sheet2_a1))
  assert.equal(sheet2Slice.locator, `工作表「${M.xlsx_sheet2}」`)
  await expectError(Promise.resolve().then(() => readAttachmentContent(xlsx, { sheet: 'NoSuchSheet' })), E.NOT_FOUND, /未找到工作表.*DataSheet.*SummarySheet/)
  // Row pagination with a small maxChars yields a next cursor and continues.
  const first = readAttachmentContent(xlsx, { sheet: M.xlsx_sheet, maxChars: 42 })
  assert.equal(first.truncated, true)
  assert.ok(first.next && first.next.sheet === M.xlsx_sheet)
  const rest = readAttachmentContent(xlsx, { sheet: M.xlsx_sheet, ...first.next, maxChars: 200 })
  assert.ok(`${first.content}\n${rest.content}`.includes(`B2: ${M.xlsx_b2}`))
  await expectError(parseFixture('corrupt.docx'), E.CORRUPT)
  await expectError(parseFixture('encrypted.docx'), E.ENCRYPTED)
})

test('T-21 PPT(.pptx)：幻灯片顺序/标题/正文/备注/表格标记与按页定位', async () => {
  const pptx = await parseFixture('sample.pptx')
  assert.equal(pptx.kind, 'pptx')
  assert.equal(pptx.metadata.slides, 2)
  assert.deepEqual(pptx.metadata.titles, [M.pptx_slide1, M.pptx_slide2])
  assert.equal(pptx.units.length, 2)
  assert.equal(pptx.units[0].slide, 1)
  assert.equal(pptx.units[0].locator, `幻灯片 1「${M.pptx_slide1}」`)
  assert.ok(pptx.units[0].text.includes(M.pptx_slide1_body))
  assert.ok(pptx.units[0].notes.includes(M.pptx_notes))
  assert.ok(pptx.units[0].text.includes(M.pptx_notes))
  assert.equal(pptx.units[1].locator, `幻灯片 2「${M.pptx_slide2}」`)
  assert.ok(pptx.units[1].text.includes(M.pptx_table))
  assert.ok(pptx.units[1].text.includes('键\t值'))
  const slide2 = readAttachmentContent(pptx, { page: 2 })
  assert.equal(slide2.locator, `幻灯片 2「${M.pptx_slide2}」`)
  assert.equal(slide2.page, 2)
  assert.equal(slide2.totalPages, 2)
  assert.ok(slide2.content.includes(M.pptx_table))
  assert.equal(slide2.content.includes(M.pptx_slide1_body), false)
  await expectError(Promise.resolve().then(() => readAttachmentContent(pptx, { page: 5 })), E.NOT_FOUND, /第 5 张幻灯片.*共 2 张/)
})

test('T-21 旧格式：无转换器时明确降级；officeKit 适配器转换后按现代格式解析', async () => {
  for (const name of ['legacy.doc', 'legacy.xls', 'legacy.ppt']) {
    await expectError(parseFixture(name), E.LEGACY_CONVERT_FAILED, /旧格式.*转换器/)
  }
  const converted = []
  const adapters = {
    officeKit: {
      async convertLegacy({ bytes, name, extension }) {
        converted.push({ name, extension, size: bytes.length })
        return extension === 'xls'
          ? { bytes: fixture('sample.xlsx'), name: 'converted.xlsx', extension: 'xlsx' }
          : extension === 'doc'
            ? { bytes: fixture('sample.docx'), name: 'converted.docx', extension: 'docx' }
            : { bytes: fixture('sample.pptx'), name: 'converted.pptx', extension: 'pptx' }
      },
    },
  }
  const xls = await parseFixture('legacy.xls', { adapters })
  assert.equal(xls.kind, 'xlsx')
  assert.equal(xls.metadata.legacyFrom, 'xls')
  assert.ok(JSON.stringify(xls.units).includes(M.xlsx_b2))
  const doc = await parseFixture('legacy.doc', { adapters })
  assert.equal(doc.kind, 'docx')
  assert.equal(doc.metadata.legacyFrom, 'doc')
  assert.ok(doc.units.some(unit => unit.text.includes(M.docx_heading)))
  const ppt = await parseFixture('legacy.ppt', { adapters })
  assert.equal(ppt.kind, 'pptx')
  assert.equal(ppt.metadata.legacyFrom, 'ppt')
  assert.ok(ppt.units[1].text.includes(M.pptx_table))
  assert.equal(converted.length, 3)

  const failingAdapter = { convertLegacy: async () => { throw new Error('office kit missing') } }
  await expectError(parseFixture('legacy.xls', { adapters: failingAdapter }), E.LEGACY_CONVERT_FAILED, /转换失败/)
})

test('T-21 不支持/空/损坏等错误统一为 AttachmentParseError 且不影响后续解析', async () => {
  await expectError(parseFixture('unsupported.dwg'), E.UNSUPPORTED_FORMAT, /暂不支持.*支持格式/)
  await expectError(parseAttachment({ name: 'noext', bytes: Buffer.from('hello') }), E.UNSUPPORTED_FORMAT)
  await expectError(parseAttachment({ name: 'blank.txt', bytes: Buffer.from('   \n\t') }), E.EMPTY_FILE)
  await expectError(parseAttachment({ name: 'x.md', bytes: null }), E.BAD_REQUEST)
  const cls = classifyAttachment('report.PDF')
  assert.deepEqual({ format: cls.format, supported: cls.supported, readable: cls.readable }, { format: 'pdf', supported: true, readable: 'pdf' })
  assert.equal(classifyAttachment('photo.webp', 'image/webp').kind, 'image')
  assert.equal(classifyAttachment('data.xyz').supported, false)
  // A fresh parse after errors still works (no shared state / crashed service).
  const ok = await parseFixture('sample.txt')
  assert.ok(ok.units[0].text.includes(M.txt))
})

test('T-21 解析缓存：同一 attachmentId 后续轮次不重复解析；内存/磁盘复用；失败不缓存；LRU 上限', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-att-cache-'))
  try {
    const cache = new AttachmentParseCache({ dir, maxEntries: 2, maxBytes: 1024 * 1024, version: '1' })
    let parseCalls = 0
    const fakeParse = async input => { parseCalls += 1; return { attachmentId: input.attachmentId, name: input.name, marker: `PARSED-${parseCalls}`, units: [] } }
    const input = { attachmentId: 'sha256:abc123', name: 'same.docx', bytes: Buffer.from('x') }
    const first = await parseAttachmentCached(input, { cache, parseImpl: fakeParse })
    assert.equal(first.cacheHit, false)
    assert.equal(first.model.marker, 'PARSED-1')
    const second = await parseAttachmentCached(input, { cache, parseImpl: fakeParse })
    assert.equal(second.cacheHit, true)
    assert.equal(second.model.marker, 'PARSED-1')
    assert.equal(parseCalls, 1, 'same attachmentId reuses cached parse result')
    // Returned models are defensive clones.
    second.model.marker = 'MUTATED'
    const third = await parseAttachmentCached(input, { cache, parseImpl: fakeParse })
    assert.equal(third.model.marker, 'PARSED-1')
    assert.equal(cache.stats().hits, 2)

    // Disk persistence: a new cache instance (refresh/reopen) reads from disk without re-parsing.
    const cache2 = new AttachmentParseCache({ dir, version: '1' })
    const fromDisk = await parseAttachmentCached(input, { cache: cache2, parseImpl: fakeParse })
    assert.equal(fromDisk.cacheHit, true)
    assert.equal(fromDisk.model.marker, 'PARSED-1')
    assert.equal(parseCalls, 1)
    // Different parser version does not hit the old cache.
    const cacheV2 = new AttachmentParseCache({ dir, version: '2' })
    const v2 = await parseAttachmentCached(input, { cache: cacheV2, parseImpl: fakeParse })
    assert.equal(v2.cacheHit, false)
    assert.equal(parseCalls, 2)

    // Errors are not cached: a retry invokes the parser again.
    const failing = async () => { parseCalls += 1; throw new AttachmentParseError(E.CORRUPT, '解析失败（测试）') }
    const errInput = { attachmentId: 'sha256:err999', name: 'bad.docx', bytes: Buffer.from('x') }
    await expectError(parseAttachmentCached(errInput, { cache: cache, parseImpl: failing }), E.CORRUPT)
    await expectError(parseAttachmentCached(errInput, { cache: cache, parseImpl: failing }), E.CORRUPT)
    assert.equal(parseCalls, 4)

    // LRU cap: two entries max; adding a third evicts the least-recently used.
    cache.set('sha256:e1', { name: 'e1', units: [] })
    cache.set('sha256:e2', { name: 'e2', units: [] })
    cache.get('sha256:e1') // e2 is now oldest
    cache.set('sha256:e3', { name: 'e3', units: [] })
    assert.equal(cache.stats().entries, 2)
    assert.ok(cache.get('sha256:e1'))
    assert.equal(cache.get('sha256:e2'), null)
    assert.ok(cache.get('sha256:e3'))

    // Real parser through cache: second call returns an equal model and does not re-parse bytes.
    const realInput = { attachmentId: 'sha256:real-xlsx', name: 'sample.xlsx', bytes: fixture('sample.xlsx') }
    const realCache = new AttachmentParseCache({ dir: path.join(dir, 'real') })
    const r1 = await parseAttachmentCached(realInput, { cache: realCache })
    assert.equal(r1.cacheHit, false)
    assert.equal(r1.model.kind, 'xlsx')
    const r2 = await parseAttachmentCached(realInput, { cache: realCache })
    assert.equal(r2.cacheHit, true)
    assert.deepEqual(r2.model, r1.model)
    assert.ok(JSON.stringify(r2.model).includes(M.xlsx_b2))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('T-21 适配器：MinerU 命令适配器（注入命令）与 officeKit 转换适配器（可缺失/失败降级）', async () => {
  // MinerU adapter with an injected command: writes markdown + content_list.json into -o dir.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-mineru-fake-'))
  try {
    const runCommand = async (exe, args, opts) => {
      assert.equal(exe, 'fake-mineru')
      const input = args[args.indexOf('-p') + 1]
      const outDir = args[args.indexOf('-o') + 1]
      const method = args[args.indexOf('-m') + 1]
      assert.ok(fs.existsSync(input))
      assert.ok(fs.existsSync(outDir))
      const base = path.basename(input).replace(/\.[^.]+$/, '')
      const dir = path.join(outDir, base, 'pipeline')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, `${base}.md`), `# ${base}\nMINERU-MOCK-${method}-${path.extname(input)}`)
      fs.writeFileSync(path.join(dir, '_content_list.json'), JSON.stringify([
        { page_idx: 0, text: 'MINERU-PAGE-1-MARKER' },
        { page_idx: 1, text: 'MINERU-PAGE-2-MARKER' },
      ]))
      return { code: 0, stdout: 'ok', stderr: '' }
    }
    const adapter = createMineruAdapter({ executable: 'fake-mineru', runCommand, tmpRoot: tmp })
    assert.equal(adapter.available, true)
    const pdfResult = await adapter.parsePdf({ bytes: fixture('sample.pdf'), name: 'sample.pdf', ocr: false })
    assert.equal(pdfResult.pageCount, 2)
    assert.deepEqual(pdfResult.pages, ['MINERU-PAGE-1-MARKER', 'MINERU-PAGE-2-MARKER'])
    assert.equal(pdfResult.method, 'auto')
    const ocrResult = await adapter.ocrImage({ bytes: fixture(IMG_PNG), name: IMG_PNG })
    assert.match(ocrResult.text, /MINERU-MOCK-ocr/)
    assert.equal(ocrResult.method, 'ocr')

    const failing = createMineruAdapter({ executable: 'fake-mineru', runCommand: async () => ({ code: 2, stdout: '', stderr: 'model not found' }), tmpRoot: tmp })
    await expectError(failing.parsePdf({ bytes: fixture('sample.pdf'), name: 'sample.pdf' }), E.OCR_UNAVAILABLE, /MinerU 解析失败/)
    const missing = createMineruAdapter({ executable: null, tmpRoot: tmp })
    assert.equal(missing.available, false)
    await expectError(missing.ocrImage({ bytes: fixture(IMG_PNG), name: IMG_PNG }), E.OCR_UNAVAILABLE, /MinerU/)
    // TIMEOUT propagates as a clear error when runCommand rejects with it.
    const timingOut = createMineruAdapter({
      executable: 'fake-mineru',
      runCommand: async () => { throw new AttachmentParseError(E.TIMEOUT, '解析超时（测试）') },
      tmpRoot: tmp,
    })
    await expectError(timingOut.parsePdf({ bytes: fixture('sample.pdf'), name: 'sample.pdf' }), E.TIMEOUT, /超时/)

    // findMineruExecutable honours env override.
    const fakeExe = path.join(tmp, 'mineru.exe')
    fs.writeFileSync(fakeExe, 'stub')
    assert.equal(findMineruExecutable({ env: { MINERU_PATH: fakeExe, PATH: '' } }), fakeExe)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }

  // officeKit adapter: uses convertTo + reads the saved path; missing/failing service degrades clearly.
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-officekit-fake-'))
  try {
    const calls = []
    const officeKit = {
      async convertTo(request) {
        calls.push(request)
        const outPath = path.join(outRoot, request.output.name)
        fs.writeFileSync(outPath, fixture('sample.xlsx'))
        return { path: outPath, bytes: fixture('sample.xlsx').length, missingFonts: [] }
      },
    }
    const adapter = createOfficeKitAdapter(officeKit, { owner: 'P-test' })
    assert.equal(adapter.available, true)
    const converted = await adapter.convertLegacy({ bytes: fixture('legacy.xls'), name: 'legacy.xls', extension: 'xls' })
    assert.equal(converted.extension, 'xlsx')
    assert.equal(converted.name, 'legacy.xlsx')
    assert.ok(converted.bytes.equals(fixture('sample.xlsx')))
    assert.equal(calls[0].extension, 'xls')
    assert.equal(calls[0].format, 'xlsx')
    assert.equal(calls[0].output.owner, 'P-test')
    assert.equal(typeof calls[0].source.read, 'function')
    const read = await calls[0].source.read()
    assert.ok(Buffer.from(read.bytes).equals(fixture('legacy.xls')))

    const noService = createOfficeKitAdapter(null)
    assert.equal(noService.available, false)
    await expectError(noService.convertLegacy({ bytes: fixture('legacy.xls'), name: 'legacy.xls', extension: 'xls' }), E.LEGACY_CONVERT_FAILED, /officeKit|转换器/)
    const broken = createOfficeKitAdapter({ async convertTo() { throw new Error('engine unavailable') } })
    await expectError(broken.convertLegacy({ bytes: fixture('legacy.xls'), name: 'legacy.xls', extension: 'xls' }), E.LEGACY_CONVERT_FAILED, /转换失败/)
  } finally {
    fs.rmSync(outRoot, { recursive: true, force: true })
  }
})

test('T-21 限制常量与默认阈值：内联/分块默认值符合方案', () => {
  assert.equal(ATTACHMENT_LIMITS.inlinePerAttachmentChars, 8000)
  assert.equal(ATTACHMENT_LIMITS.inlineTotalChars, 16000)
  assert.equal(ATTACHMENT_LIMITS.defaultMaxChars, 12000)
  assert.equal(ATTACHMENT_LIMITS.maxChars, 24000)
  assert.equal(ATTACHMENT_LIMITS.textBytes, 10 * 1024 * 1024)
  assert.equal(ATTACHMENT_LIMITS.pdfPages, 500)
  assert.equal(ATTACHMENT_LIMITS.officeBytes, 50 * 1024 * 1024)
})
