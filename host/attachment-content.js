/**
 * T-21 attachment content parser and unified content model.
 *
 * Public API:
 *   classifyAttachment(name, mediaType?)          → format/support metadata
 *   parseAttachment(input, options?)              → ContentModel (async)
 *   parseAttachmentCached(input, options?)        → { model, cacheHit }
 *   readAttachmentContent(model, options?)        → slice by page/sheet/range/startLine
 *
 * No network calls, no third-party dependencies. Optional adapters (MinerU
 * CLI for PDF/OCR, DSH officeKit for legacy Office conversion) are injected
 * through `options.adapters` so core parsing stays deterministic/testable.
 */
import crypto from 'node:crypto'
import path from 'node:path'
import {
  AttachmentParseError,
  ATTACHMENT_ERROR_CODES as E,
  isAttachmentParseError,
} from './attachment-errors.js'
import {
  openZip,
  extractDocx,
  extractXlsx,
  extractPptx,
  parseA1Range,
} from './attachment-ooxml.js'
import { parsePdfBasic, PDF_SCANNED_CHARS_PER_PAGE } from './attachment-pdf.js'

export { AttachmentParseError, ATTACHMENT_ERROR_CODES } from './attachment-errors.js'
export { AttachmentParseCache, ATTACHMENT_CACHE_DEFAULTS } from './attachment-cache.js'

export const ATTACHMENT_PARSER_VERSION = 't21-1'

export const ATTACHMENT_LIMITS = Object.freeze({
  textBytes: 10 * 1024 * 1024,
  imageBytes: 50 * 1024 * 1024,
  pdfBytes: 100 * 1024 * 1024,
  pdfPages: 500,
  officeBytes: 50 * 1024 * 1024,
  zip: Object.freeze({
    entries: 5000,
    uncompressedBytes: 200 * 1024 * 1024,
    entryBytes: 50 * 1024 * 1024,
    ratio: 100,
  }),
  xlsxSheets: 100,
  xlsxCells: 200000,
  pptxSlides: 500,
  parsedTextChars: 2_000_000,
  inlinePerAttachmentChars: 8000,
  inlineTotalChars: 16000,
  defaultMaxChars: 12000,
  maxChars: 24000,
  timeoutMs: 120000,
})

const TEXT_EXTENSIONS = new Set([
  'md', 'markdown', 'txt', 'text', 'log', 'json', 'jsonl', 'csv', 'tsv', 'yaml', 'yml', 'xml', 'ini', 'conf', 'cfg',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'java', 'go', 'rs', 'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'php', 'rb',
  'sh', 'bash', 'zsh', 'ps1', 'sql', 'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'kt', 'kts',
  'swift', 'scala', 'lua', 'r', 'm', 'gradle', 'properties', 'toml', 'dockerfile',
])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif'])
const LEGACY_EXTENSIONS = new Set(['doc', 'xls', 'ppt'])
const MODERN_OFFICE = new Set(['docx', 'xlsx', 'pptx'])
const CFB_MAGIC = Buffer.from('d0cf11e0a1b11ae1', 'hex')
const SUPPORTED_SUMMARY = '文本类（md/txt/json/csv/代码等）、图片（png/jpg/webp；gif 尽力）、PDF、Word(.docx)、Excel(.xlsx)、PPT(.pptx)；旧格式 .doc/.xls/.ppt 需先转换'

function unsupported(name, extension) {
  return new AttachmentParseError(
    E.UNSUPPORTED_FORMAT,
    `暂不支持读取 ${name || '该文件'}${extension ? `（.${extension}）` : ''}；支持格式：${SUPPORTED_SUMMARY}。请转换为支持格式或直接粘贴关键内容。`,
  )
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) return Buffer.from(value)
  if (typeof value === 'string') return Buffer.from(value, 'utf8')
  throw new AttachmentParseError(E.BAD_REQUEST, '附件内容必须是 Buffer/Uint8Array/字符串。')
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)}KB`
  return `${bytes}B`
}

/**
 * Classify an attachment by extension (primary) and mediaType (for images).
 * Extension is authoritative for text/code/office; magic-byte validation is
 * done inside each parser so a mislabeled binary returns a clear error.
 */
export function classifyAttachment(name, mediaType = '') {
  const base = path.basename(String(name || 'attachment'))
  const ext = (path.extname(base).replace(/^\./, '') || '').toLowerCase()
  const kind = /^image\//i.test(String(mediaType || '')) ? 'image' : 'file'
  if (TEXT_EXTENSIONS.has(ext)) return { format: 'text', subtype: ext || 'text', kind: 'file', extension: ext, supported: true, readable: 'text' }
  if (IMAGE_EXTENSIONS.has(ext)) return { format: 'image', subtype: ext, kind: 'image', extension: ext, supported: true, readable: 'image' }
  if (ext === 'pdf') return { format: 'pdf', subtype: 'pdf', kind: 'file', extension: 'pdf', supported: true, readable: 'pdf' }
  if (MODERN_OFFICE.has(ext)) return { format: ext, subtype: ext, kind: 'file', extension: ext, supported: true, readable: 'office' }
  if (LEGACY_EXTENSIONS.has(ext)) return { format: 'legacy', subtype: ext, kind: 'file', extension: ext, supported: true, readable: 'legacy' }
  // No extension, but an image mediaType from the upload receipt is still usable.
  if (!ext && kind === 'image') return { format: 'image', subtype: 'image', kind: 'image', extension: '', supported: true, readable: 'image' }
  return { format: 'unsupported', subtype: ext || 'bin', kind, extension: ext, supported: false, readable: 'unsupported' }
}

// ------------------------------------------------------------------ text

function decodeText(bytes) {
  if (bytes.length === 0) throw new AttachmentParseError(E.EMPTY_FILE, '文件为空，没有可读取的内容。')
  let text
  let encoding
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(3))
    encoding = 'utf-8-bom'
  } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    text = new TextDecoder('utf-16le', { fatal: true }).decode(bytes.subarray(2))
    encoding = 'utf-16le'
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    text = new TextDecoder('utf-16be', { fatal: true }).decode(bytes.subarray(2))
    encoding = 'utf-16be'
  } else {
    const sample = bytes.subarray(0, Math.min(bytes.length, 8192))
    let nuls = 0
    let controls = 0
    for (const value of sample) {
      if (value === 0) nuls += 1
      else if (value < 0x09 || (value > 0x0d && value < 0x20)) controls += 1
    }
    if (nuls > 0 || controls / Math.max(1, sample.length) > 0.1) {
      throw new AttachmentParseError(E.DECODE_FAILED, '文件看起来是二进制内容或无法识别的编码，不能按文本读取；请转换为支持的格式或粘贴关键内容。')
    }
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      encoding = 'utf-8'
    } catch {
      try {
        text = new TextDecoder('gb18030', { fatal: true }).decode(bytes)
        encoding = 'gb18030'
      } catch {
        throw new AttachmentParseError(E.DECODE_FAILED, '无法识别文本编码（已尝试 UTF-8/GB18030）；请另存为 UTF-8 后重试。')
      }
    }
  }
  return { text: text.replace(/\r\n/g, '\n').replace(/\r/g, '\n'), encoding }
}

function parseText(bytes, name, subtype, limits) {
  if (bytes.length > limits.textBytes) {
    throw new AttachmentParseError(E.TOO_LARGE, `文本文件过大（${formatSize(bytes.length)}），超过 ${formatSize(limits.textBytes)} 解析上限；请拆分或截取后重新发送。`)
  }
  const { text, encoding } = decodeText(bytes)
  if (!text.trim()) throw new AttachmentParseError(E.EMPTY_FILE, '文本文件没有可读取的内容（全为空白）。')
  const lines = text.split('\n')
  const unit = {
    index: 0,
    type: 'text',
    locator: '全文',
    text,
    lineStart: 1,
    lineEnd: lines.length,
    charCount: text.length,
  }
  return {
    kind: 'text',
    format: subtype || 'txt',
    encoding,
    units: [unit],
    metadata: { encoding, lines: lines.length, chars: text.length },
    warnings: [],
  }
}

// ------------------------------------------------------------------ image

function sniffImage(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    if (bytes.length >= 24) {
      return { mediaType: 'image/png', type: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
    }
    return { mediaType: 'image/png', type: 'png' }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const dims = jpegDimensions(bytes)
    return { mediaType: 'image/jpeg', type: 'jpeg', ...dims }
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    const dims = webpDimensions(bytes)
    return { mediaType: 'image/webp', type: 'webp', ...dims }
  }
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii'))) {
    const dims = bytes.length >= 10 ? { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) } : {}
    return { mediaType: 'image/gif', type: 'gif', ...dims }
  }
  return null
}

function jpegDimensions(bytes) {
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue }
    const marker = bytes[offset + 1]
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue }
    if (marker === 0xda || marker === 0xd9) break
    const length = bytes.readUInt16BE(offset + 2)
    if (length < 2) break
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) }
    }
    offset += 2 + length
  }
  return {}
}

function webpDimensions(bytes) {
  try {
    const chunk = bytes.subarray(12, 16).toString('ascii')
    if (chunk === 'VP8X' && bytes.length >= 30) {
      const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16))
      const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16))
      return { width: w, height: h }
    }
    if (chunk === 'VP8 ' && bytes.length >= 30) {
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
    }
    if (chunk === 'VP8L' && bytes.length >= 25) {
      const bits = bytes.readUInt32LE(21)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
  } catch { /* ignore */ }
  return {}
}

async function parseImage(bytes, name, subtype, options, limits) {
  if (bytes.length > limits.imageBytes) {
    throw new AttachmentParseError(E.TOO_LARGE, `图片过大（${formatSize(bytes.length)}），超过 ${formatSize(limits.imageBytes)} 解析上限；请压缩或缩小后重新发送。`)
  }
  const sniffed = sniffImage(bytes)
  if (!sniffed) {
    throw new AttachmentParseError(E.CORRUPT, '图片文件格式无效或已损坏（文件头不符合 PNG/JPEG/WebP/GIF）；请重新导出或上传。')
  }
  const mode = String(options.mode || 'auto').toLowerCase()
  if (mode === 'ocr') {
    const ocr = options.adapters?.ocrImage || options.adapters?.mineru?.ocrImage
    if (typeof ocr !== 'function') {
      throw new AttachmentParseError(E.OCR_UNAVAILABLE, '当前环境未配置 OCR 解析器（需本机 MinerU）；无法从图片中提取文字，请切换支持图片的视觉模型或粘贴文字内容。')
    }
    let result
    try {
      result = await ocr({ bytes, name, mediaType: sniffed.mediaType })
    } catch (error) {
      if (isAttachmentParseError(error)) throw error
      throw new AttachmentParseError(E.OCR_UNAVAILABLE, `图片 OCR 解析失败：${error?.message || String(error)}；请稍后重试或粘贴文字内容。`, { cause: error })
    }
    const text = String(result?.text || '').trim()
    if (!text) throw new AttachmentParseError(E.OCR_UNAVAILABLE, 'OCR 未从图片中识别出文字；请提供更清晰的图片或直接粘贴文字。')
    return {
      kind: 'image',
      format: subtype || sniffed.type,
      mediaType: sniffed.mediaType,
      units: [{ index: 0, type: 'text', locator: 'OCR 文本', text, charCount: text.length }],
      metadata: { mediaType: sniffed.mediaType, width: sniffed.width || null, height: sniffed.height || null, ocr: true, chars: text.length },
      warnings: [],
    }
  }
  return {
    kind: 'image',
    format: subtype || sniffed.type,
    mediaType: sniffed.mediaType,
    units: [{ index: 0, type: 'image', locator: '图片', name, mediaType: sniffed.mediaType, width: sniffed.width || null, height: sniffed.height || null }],
    metadata: { mediaType: sniffed.mediaType, width: sniffed.width || null, height: sniffed.height || null, ocr: false },
    warnings: [],
  }
}

// ------------------------------------------------------------------ PDF

function buildPdfModel(pages, extra, limits) {
  const capped = []
  const warnings = []
  let total = 0
  let truncated = false
  for (let i = 0; i < pages.length; i += 1) {
    let text = String(pages[i] || '').trim()
    if (total + text.length > limits.parsedTextChars) {
      const room = Math.max(0, limits.parsedTextChars - total)
      text = text.slice(0, room)
      truncated = true
    }
    total += text.length
    capped.push({ index: capped.length, type: 'page', page: i + 1, locator: `第 ${i + 1} 页`, text, charCount: text.length })
    if (truncated) break
  }
  if (truncated) warnings.push({ code: 'TRUNCATED', message: `PDF 解析文本超过 ${limits.parsedTextChars} 字符上限，后续内容已截断；请按页读取。` })
  return {
    kind: 'pdf',
    format: 'pdf',
    units: capped,
    metadata: {
      pages: pages.length,
      charCount: total,
      scanned: Boolean(extra.scanned),
      method: extra.method || 'text',
      adapter: extra.adapter || 'builtin',
      ...(extra.warnings ? {} : {}),
    },
    warnings: [...warnings, ...(extra.warnings || [])],
  }
}

async function parsePdf(bytes, name, options, limits) {
  if (bytes.length > limits.pdfBytes) {
    throw new AttachmentParseError(E.TOO_LARGE, `PDF 过大（${formatSize(bytes.length)}），超过 ${formatSize(limits.pdfBytes)} 解析上限；请拆分或仅发送关键页。`)
  }
  const ocrAdapter = options.adapters?.parsePdf || options.adapters?.mineru?.parsePdf
  if (String(options.mode || '').toLowerCase() === 'ocr') {
    if (typeof ocrAdapter !== 'function') {
      throw new AttachmentParseError(E.OCR_UNAVAILABLE, '当前环境未配置 PDF OCR 解析器（MinerU）；无法执行 OCR，请配置 OCR 适配器或改用文本提取/视觉模型。')
    }
    const result = await ocrAdapter({ bytes, name, ocr: true })
    const pages = Array.isArray(result?.pages) ? result.pages.map(text => String(text ?? '').trim()) : [String(result?.text || '').trim()]
    if (!pages.some(Boolean)) throw new AttachmentParseError(E.SCANNED_NEEDS_OCR, 'PDF OCR 未识别出文字；请提供更清晰的 PDF 或文字版。')
    return buildPdfModel(pages, { scanned: true, method: 'ocr', adapter: 'mineru' }, limits)
  }
  let basic
  try {
    basic = parsePdfBasic(bytes)
  } catch (error) {
    if (isAttachmentParseError(error)) throw error
    throw new AttachmentParseError(E.CORRUPT, 'PDF 解析失败（文件可能损坏）；请重新导出或上传。', { cause: error })
  }
  const hasText = basic.pages.some(page => String(page || '').trim().length > 0) && !basic.scanned
  if (!hasText) {
    if (typeof ocrAdapter === 'function') {
      let result
      try {
        result = await ocrAdapter({ bytes, name, ocr: true })
      } catch (error) {
        if (isAttachmentParseError(error)) throw error
        throw new AttachmentParseError(E.OCR_UNAVAILABLE, `PDF OCR 解析失败：${error?.message || String(error)}；请稍后重试或提供文字版。`, { cause: error })
      }
      const pages = Array.isArray(result?.pages) ? result.pages.map(text => String(text ?? '').trim()) : [String(result?.text || '').trim()]
      if (!pages.some(Boolean)) throw new AttachmentParseError(E.SCANNED_NEEDS_OCR, 'PDF 未提取到文本（可能为扫描件）；OCR 也未返回内容，请提供文字版或包含清晰文字页面的文件。')
      return buildPdfModel(pages, { scanned: true, method: 'ocr', adapter: 'mineru' }, limits)
    }
    throw new AttachmentParseError(
      E.SCANNED_NEEDS_OCR,
      'PDF 未检测到可提取文本（可能是扫描件或纯图片 PDF）；请启用本机 OCR 解析器（MinerU），或切换视觉模型按页读取，或提供文字版后重试。',
    )
  }
  if (basic.pageCount > limits.pdfPages) {
    throw new AttachmentParseError(E.TOO_LARGE, `PDF 页数（${basic.pageCount}）超过上限 ${limits.pdfPages}；请拆分文件后重新发送。`)
  }
  return buildPdfModel(basic.pages, { scanned: false, method: 'text', adapter: 'builtin' }, limits)
}

// ------------------------------------------------------------------ Office

function capModelText(body, limits) {
  let total = 0
  let truncated = false
  for (const unit of body.units || []) {
    if (typeof unit.text !== 'string') continue
    if (total + unit.text.length > limits.parsedTextChars) {
      const room = Math.max(0, limits.parsedTextChars - total)
      unit.text = unit.text.slice(0, room)
      unit.charCount = unit.text.length
      truncated = true
      total += unit.text.length
      break
    }
    total += unit.text.length
  }
  if (truncated) {
    body.warnings = [...(body.warnings || []), { code: 'TRUNCATED', message: `解析文本超过 ${limits.parsedTextChars} 字符上限，后续内容已截断；请按章节/页/工作表分块读取。` }]
  }
  return body
}

function parseOffice(bytes, classification, limits) {
  const format = classification.format
  if (bytes.length > limits.officeBytes) {
    throw new AttachmentParseError(E.TOO_LARGE, `Office 文件过大（${formatSize(bytes.length)}），超过 ${formatSize(limits.officeBytes)} 解析上限；请拆分或精简后重新发送。`)
  }
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(CFB_MAGIC)) {
    throw new AttachmentParseError(E.ENCRYPTED, `.${classification.extension} 文件已加密、受密码保护或为旧版容器格式，无法直接读取；请解除密码或另存为未加密的 .${classification.extension} 后重新发送。`)
  }
  const zip = openZip(bytes, limits.zip)
  let body
  if (format === 'docx') body = extractDocx(zip)
  else if (format === 'xlsx') body = extractXlsx(zip, { sheets: limits.xlsxSheets, cells: limits.xlsxCells })
  else body = extractPptx(zip, { slides: limits.pptxSlides })
  body = capModelText(body, limits)
  return {
    kind: format,
    format,
    units: body.units,
    metadata: { ...body.metadata, ...(body.metadata?.sheets ? { sheets: body.metadata.sheets } : {}) },
    warnings: body.warnings || [],
  }
}

const LEGACY_TARGET = { doc: 'docx', xls: 'xlsx', ppt: 'pptx' }

async function parseLegacy(bytes, name, classification, options, limits) {
  const ext = classification.extension
  const target = LEGACY_TARGET[ext]
  const converter = options.adapters?.officeKit?.convertLegacy || options.adapters?.convertLegacy
  if (typeof converter !== 'function') {
    throw new AttachmentParseError(
      E.LEGACY_CONVERT_FAILED,
      `旧格式 .${ext} 需要本机办公转换器（DSH officeKit）转换为 .${target} 后才能读取；当前环境无法转换，请另存为 .${target} 后重新发送。`,
    )
  }
  let converted
  try {
    converted = await converter({ bytes, name, extension: ext })
  } catch (error) {
    if (isAttachmentParseError(error)) throw error
    throw new AttachmentParseError(E.LEGACY_CONVERT_FAILED, `旧格式 .${ext} 转换失败（当前环境无法转换、文件受保护或已损坏）；请另存为 .${target} 后重新发送。`, { cause: error })
  }
  if (!converted || !converted.bytes) {
    throw new AttachmentParseError(E.LEGACY_CONVERT_FAILED, `旧格式 .${ext} 转换未返回内容；请另存为 .${target} 后重新发送。`)
  }
  const nextName = converted.name || `converted.${target}`
  const nextClass = classifyAttachment(nextName, '')
  if (!MODERN_OFFICE.has(nextClass.format)) {
    throw new AttachmentParseError(E.LEGACY_CONVERT_FAILED, `旧格式 .${ext} 转换结果不是可识别的 .${target} 文档；请另存为 .${target} 后重新发送。`)
  }
  const body = parseOffice(toBuffer(converted.bytes), nextClass, limits)
  body.metadata = { ...body.metadata, legacyFrom: ext, legacyConverted: true }
  return body
}

// ------------------------------------------------------------------ public parse

/**
 * Parse one attachment into the unified ContentModel.
 *
 * @param {{ attachmentId?: string|null, name: string, bytes: Uint8Array|Buffer|string, mediaType?: string }} input
 * @param {{ limits?: object, mode?: 'auto'|'ocr', adapters?: object }} [options]
 */
export async function parseAttachment(input, options = {}) {
  const limits = {
    ...ATTACHMENT_LIMITS,
    ...(options.limits || {}),
    zip: { ...ATTACHMENT_LIMITS.zip, ...(options.limits?.zip || {}) },
  }
  const name = String(input?.name || 'attachment.bin')
  const bytes = toBuffer(input?.bytes)
  if (!bytes || bytes.length === 0) throw new AttachmentParseError(E.EMPTY_FILE, '文件为空，没有可读取的内容。')
  const attachmentId = input?.attachmentId ? String(input.attachmentId) : null
  const cls = classifyAttachment(name, input?.mediaType || '')
  if (!cls.supported) throw unsupported(name, cls.extension || cls.subtype)
  let body
  if (cls.format === 'text') body = parseText(bytes, name, cls.subtype, limits)
  else if (cls.format === 'image') body = await parseImage(bytes, name, cls.subtype, options, limits)
  else if (cls.format === 'pdf') body = await parsePdf(bytes, name, options, limits)
  else if (MODERN_OFFICE.has(cls.format)) body = parseOffice(bytes, cls, limits)
  else if (cls.format === 'legacy') body = await parseLegacy(bytes, name, cls, options, limits)
  else throw unsupported(name, cls.extension)
  const model = {
    attachmentId,
    name,
    size: bytes.length,
    parserVersion: ATTACHMENT_PARSER_VERSION,
    sourceExtension: cls.extension || cls.subtype || '',
    ...body,
  }
  if (!model.attachmentId) {
    model.attachmentId = `local:${crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`
  }
  if (model.kind !== 'text' && model.kind !== 'image') {
    model.warnings = model.warnings || []
  }
  return model
}

/**
 * Parse with an AttachmentParseCache keyed by attachmentId. On a cache hit the
 * parser is not invoked again (permission/resolution happens before this call
 * in the tool layer).
 */
export async function parseAttachmentCached(input, options = {}) {
  const cache = options.cache || null
  const id = input?.attachmentId ? String(input.attachmentId) : ''
  if (cache && id) {
    const hit = cache.get(id)
    if (hit) return { model: hit, cacheHit: true }
  }
  const parse = typeof options.parseImpl === 'function' ? options.parseImpl : parseAttachment
  const model = await parse(input, options)
  if (cache && id) {
    try { cache.set(id, model) } catch { /* cache is best-effort */ }
  }
  return { model, cacheHit: false }
}

// ------------------------------------------------------------------ slicing

function sliceText(text, { startLine = 1, startChar = 0, maxChars = 12000 } = {}) {
  const source = String(text ?? '')
  const lines = source.split('\n')
  const starts = []
  let offset = 0
  for (const line of lines) { starts.push(offset); offset += line.length + 1 }
  const totalLines = lines.length
  const limit = Math.max(1, Math.floor(Number(maxChars) || 12000))
  let li = Math.max(1, Math.floor(Number(startLine) || 1))
  let col = Math.max(0, Math.floor(Number(startChar) || 0))
  while (li <= totalLines && col > lines[li - 1].length) { li += 1; col = 0 }
  if (li > totalLines) return { content: '', startLine: li, endLine: li, totalLines, truncated: false, next: null }
  const startOffset = starts[li - 1] + col
  const endOffset = Math.min(source.length, startOffset + limit)
  const content = source.slice(startOffset, endOffset)
  let truncated = false
  let next = null
  if (endOffset < source.length) {
    truncated = true
    let idx = li - 1
    while (idx + 1 < totalLines && starts[idx + 1] <= endOffset) idx += 1
    const nextLine = idx + 1
    const nextCol = endOffset - starts[idx]
    next = { startLine: nextLine }
    if (nextCol > 0) next.startChar = nextCol
  }
  const endLine = Math.min(totalLines, li + (content.match(/\n/g) || []).length)
  return { content, startLine: li, endLine: Math.max(li, endLine), totalLines, truncated, next }
}

function colLetters(index) {
  let n = Math.max(1, Math.floor(index))
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function sliceSheet(unit, options, maxChars) {
  const cellsMap = new Map((unit.cells || []).map(cell => [cell.ref, cell.value]))
  let lines = []
  let locator = unit.locator
  let range = null
  if (options.range) {
    range = parseA1Range(options.range)
    locator = `工作表「${unit.sheet}」!${options.range}`
    for (let row = range.from.row; row <= range.to.row; row += 1) {
      for (let col = range.from.col; col <= range.to.col; col += 1) {
        const ref = `${colLetters(col)}${row}`
        const value = cellsMap.get(ref)
        if (value !== undefined && value !== '') lines.push(`${ref}: ${value}`)
      }
    }
    if (!lines.length) lines = []
  } else {
    lines = (unit.cells || []).map(cell => `${cell.ref}: ${cell.value}`)
  }
  // Row-based pagination for huge sheets; startLine is the 1-based row within this selection.
  const rows = []
  const rowMap = new Map()
  for (const line of lines) {
    const ref = line.split(':')[0]
    const rowNo = Number((ref.match(/\d+$/) || [0])[0])
    if (!rowMap.has(rowNo)) { rowMap.set(rowNo, []); rows.push(rowNo) }
    rowMap.get(rowNo).push(line)
  }
  const startRow = Math.max(1, Math.floor(Number(options.startLine) || 1))
  let out = ''
  let lastRowIndex = startRow - 2
  let singleRowCut = false
  for (let i = startRow - 1; i < rows.length; i += 1) {
    const rowLines = rowMap.get(rows[i]) || []
    const flat = rowLines.join('\n')
    const candidate = out ? `${out}\n${flat}` : flat
    if (candidate.length > maxChars) {
      if (!out) {
        out = flat.slice(0, maxChars)
        lastRowIndex = i
        singleRowCut = true
        break
      }
      break
    }
    out = candidate
    lastRowIndex = i
  }
  const consumedThrough = lastRowIndex + 1
  const truncated = singleRowCut || consumedThrough < rows.length
  let next = null
  if (truncated) {
    next = { sheet: unit.sheet, startLine: lastRowIndex + 2 }
    if (singleRowCut) next.startLine = lastRowIndex + 2
    if (options.range) next.range = options.range
  }
  return { content: out, locator, sheet: unit.sheet, truncated, next, cells: options.range ? undefined : unit.cells }
}

/**
 * Slice a parsed ContentModel for the steward tool (T-22 will wrap this).
 * Supports page (PDF/PPT), sheet/range (XLSX), startLine/startChar + maxChars
 * for text-ish content; returns `{ content, locator, truncated, next }`.
 */
export function readAttachmentContent(model, options = {}) {
  if (!model || typeof model !== 'object' || !Array.isArray(model.units)) {
    throw new AttachmentParseError(E.BAD_REQUEST, '附件内容模型无效，无法读取。')
  }
  const maxChars = Math.min(ATTACHMENT_LIMITS.maxChars, Math.max(1, Math.floor(Number(options.maxChars) || ATTACHMENT_LIMITS.defaultMaxChars)))
  if (model.kind === 'image') {
    const unit = model.units.find(item => item.type === 'image') || model.units[0]
    const textUnit = model.units.find(item => item.type === 'text')
    if (options.mode === 'ocr' && textUnit) {
      const sliced = sliceText(textUnit.text, { startLine: options.startLine, startChar: options.startChar, maxChars })
      return { content: sliced.content, locator: textUnit.locator || 'OCR 文本', truncated: sliced.truncated, next: sliced.next, kind: 'image', ocr: true }
    }
    return {
      content: '',
      locator: unit?.locator || '图片',
      image: {
        attachmentId: model.attachmentId,
        name: model.name,
        mediaType: model.mediaType || model.metadata?.mediaType || unit?.mediaType || '',
        width: model.metadata?.width ?? unit?.width ?? null,
        height: model.metadata?.height ?? unit?.height ?? null,
      },
      truncated: false,
      next: null,
      kind: 'image',
      note: '图片以多模态或 OCR 方式读取',
    }
  }
  if (model.kind === 'text') {
    const unit = model.units[0]
    const sliced = sliceText(unit?.text || '', { startLine: options.startLine, startChar: options.startChar, maxChars })
    return {
      content: sliced.content,
      locator: `行 ${sliced.startLine}-${sliced.endLine} / 共 ${sliced.totalLines} 行`,
      truncated: sliced.truncated,
      next: sliced.next,
      kind: 'text',
    }
  }
  if (model.kind === 'xlsx') {
    const sheetName = String(options.sheet || '').trim()
    const unit = sheetName ? model.units.find(item => item.type === 'sheet' && item.sheet === sheetName) : model.units[0]
    if (!unit) {
      const available = model.units.map(item => item.sheet).filter(Boolean)
      throw new AttachmentParseError(E.NOT_FOUND, `未找到工作表「${sheetName}」；可用工作表：${available.join('、') || '（无）'}。`)
    }
    const sliced = sliceSheet(unit, options, maxChars)
    return { ...sliced, kind: 'xlsx' }
  }
  if (model.kind === 'pdf') {
    const pageNo = Math.max(1, Math.floor(Number(options.page) || 1))
    const unit = model.units.find(item => item.type === 'page' && item.page === pageNo)
    if (!unit) throw new AttachmentParseError(E.NOT_FOUND, `未找到第 ${pageNo} 页；该 PDF 共 ${model.metadata?.pages ?? model.units.length} 页。`)
    const sliced = sliceText(unit.text, { startLine: options.startLine, startChar: options.startChar, maxChars })
    const next = sliced.next ? { ...sliced.next, page: unit.page } : null
    return { content: sliced.content, locator: unit.locator, page: unit.page, totalPages: model.metadata?.pages ?? model.units.length, truncated: sliced.truncated, next, kind: 'pdf' }
  }
  if (model.kind === 'pptx') {
    const pageNo = Math.max(1, Math.floor(Number(options.page) || 1))
    const unit = model.units.find(item => item.type === 'slide' && item.slide === pageNo)
    if (!unit) throw new AttachmentParseError(E.NOT_FOUND, `未找到第 ${pageNo} 张幻灯片；该 PPT 共 ${model.metadata?.slides ?? model.units.length} 张。`)
    const sliced = sliceText(unit.text, { startLine: options.startLine, startChar: options.startChar, maxChars })
    const next = sliced.next ? { ...sliced.next, page: unit.slide } : null
    return { content: sliced.content, locator: unit.locator, page: unit.slide, totalPages: model.metadata?.slides ?? model.units.length, truncated: sliced.truncated, next, kind: 'pptx' }
  }
  if (model.kind === 'docx') {
    if (options.page) throw new AttachmentParseError(E.BAD_REQUEST, 'Word(.docx) 不支持按页码读取（可读取全文或按标题/段落定位）；请使用 startLine/maxChars 分块读取。')
    const combined = model.units.map(unit => `【${unit.locator}】\n${unit.text}`).join('\n\n')
    const sliced = sliceText(combined, { startLine: options.startLine, startChar: options.startChar, maxChars })
    return { content: sliced.content, locator: `文档全文（${model.units.length} 个标题/段落块）`, truncated: sliced.truncated, next: sliced.next, kind: 'docx' }
  }
  // Fallback for any future document kind: flatten unit texts.
  const combined = model.units.map(unit => (unit.text ? `【${unit.locator}】\n${unit.text}` : '')).filter(Boolean).join('\n\n')
  const sliced = sliceText(combined, { startLine: options.startLine, startChar: options.startChar, maxChars })
  return { content: sliced.content, locator: '全文', truncated: sliced.truncated, next: sliced.next, kind: model.kind }
}

export { PDF_SCANNED_CHARS_PER_PAGE }
