/**
 * Minimal, dependency-free OOXML readers for T-21 attachment parsing.
 *
 * ZIP: reads the central directory, enforces zip-bomb limits and inflates
 * requested entries with Node's built-in zlib.
 * DOCX/XLSX/PPTX: targeted XML extraction that preserves headings, tables,
 * worksheet/cell references, slides and notes so the steward can cite
 * locators while reading content in chunks.
 */
import zlib from 'node:zlib'
import path from 'node:path'
import { AttachmentParseError, ATTACHMENT_ERROR_CODES as E } from './attachment-errors.js'

export const ZIP_DEFAULT_LIMITS = Object.freeze({
  entries: 5000,
  uncompressedBytes: 200 * 1024 * 1024,
  entryBytes: 50 * 1024 * 1024,
  ratio: 100,
})

function corrupt(message, cause) {
  return new AttachmentParseError(E.CORRUPT, message || '文件可能损坏或不完整，无法解析；请重新导出或上传后再试。', cause ? { cause } : {})
}

function unsafe(message) {
  return new AttachmentParseError(E.UNSAFE_ARCHIVE, message || '压缩包结构异常（疑似 zip 炸弹或条目超限），已拒绝解析。')
}

function tooLarge(message) {
  return new AttachmentParseError(E.TOO_LARGE, message || '文件超过大小上限，请拆分、压缩或转换格式后再发送。')
}

export function decodeXmlEntities(value) {
  return String(value).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (whole, name) => {
    if (name === 'amp') return '&'
    if (name === 'lt') return '<'
    if (name === 'gt') return '>'
    if (name === 'quot') return '"'
    if (name === 'apos') return "'"
    if (name.startsWith('#x') || name.startsWith('#X')) {
      const code = Number.parseInt(name.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    if (name.startsWith('#')) {
      const code = Number.parseInt(name.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return whole
  })
}

/** Parse attributes of one opening tag into a plain object (attribute names lower-cased as written). */
export function parseTagAttrs(tag) {
  const attrs = {}
  const body = String(tag).replace(/^<\s*[^\s/>]+/, '').replace(/\/?\s*>$/, '')
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m
  while ((m = re.exec(body))) attrs[m[1]] = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3])
  return attrs
}

function normalizeRelTarget(baseDir, target) {
  let cleaned = String(target || '').trim()
  if (!cleaned) return ''
  cleaned = cleaned.replace(/\\/g, '/')
  if (cleaned.startsWith('/')) return path.posix.normalize(cleaned.slice(1))
  return path.posix.normalize(path.posix.join(baseDir || '', cleaned))
}

function readU16(buf, offset) { return buf.readUInt16LE(offset) }
function readU32(buf, offset) { return buf.readUInt32LE(offset) }

/**
 * Open a ZIP byte buffer without extracting everything. Entries are inflated
 * on demand and cached per entry.
 */
export function openZip(input, limits = {}) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input)
  const lim = { ...ZIP_DEFAULT_LIMITS, ...(limits || {}) }
  if (buf.length < 22) throw corrupt('ZIP 结构不完整，无法解析；请重新导出或上传。')
  let eocd = -1
  const min = Math.max(0, buf.length - 65557)
  for (let i = buf.length - 22; i >= min; i -= 1) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) { eocd = i; break }
  }
  if (eocd < 0) throw corrupt('找不到 ZIP 目录（文件可能损坏或被截断）；请重新导出或上传。')
  const count = readU16(buf, eocd + 10)
  const cdSize = readU32(buf, eocd + 12)
  const cdOffset = readU32(buf, eocd + 16)
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw corrupt('暂不支持 ZIP64 文档（文件过大或结构特殊）；请另存为普通 .docx/.xlsx/.pptx 后重试。')
  }
  if (count > lim.entries) throw unsafe(`压缩包条目数 ${count} 超过安全上限 ${lim.entries}，已拒绝解析。`)
  if (cdOffset + cdSize > buf.length || cdOffset < 0) throw corrupt('ZIP 目录超出文件范围（文件可能损坏）；请重新导出或上传。')
  const entries = new Map()
  let p = cdOffset
  let totalUncompressed = 0
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buf.length || readU32(buf, p) !== 0x02014b50) throw corrupt('ZIP 中央目录损坏；请重新导出或上传。')
    const flags = readU16(buf, p + 8)
    const method = readU16(buf, p + 10)
    const compressedSize = readU32(buf, p + 20)
    const uncompressedSize = readU32(buf, p + 24)
    const nameLen = readU16(buf, p + 28)
    const extraLen = readU16(buf, p + 30)
    const commentLen = readU16(buf, p + 32)
    const localOffset = readU32(buf, p + 42)
    if (p + 46 + nameLen > buf.length) throw corrupt('ZIP 条目名称越界（文件可能损坏）。')
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8').replace(/\\/g, '/')
    p += 46 + nameLen + extraLen + commentLen
    if (p > buf.length) throw corrupt('ZIP 中央目录被截断；请重新导出或上传。')
    if (flags & 0x1) {
      throw new AttachmentParseError(E.ENCRYPTED, '文件已加密或受密码保护，无法读取；请解除密码或另存为未加密格式后重新发送。')
    }
    if (method !== 0 && method !== 8) throw corrupt(`不支持的 ZIP 压缩方式（method=${method}）；请重新导出为标准 Office 文件。`)
    if (uncompressedSize > lim.entryBytes) throw tooLarge(`压缩包内单个文件过大（${uncompressedSize} 字节），超过解析上限 ${lim.entryBytes} 字节；请拆分或精简文档。`)
    if (uncompressedSize > 0 && (compressedSize === 0 || uncompressedSize / Math.max(1, compressedSize) > lim.ratio)) {
      throw unsafe('压缩包解压比异常（疑似 zip 炸弹），已拒绝解析。')
    }
    totalUncompressed += uncompressedSize
    if (totalUncompressed > lim.uncompressedBytes) throw unsafe(`压缩包解压后总量超过安全上限（${lim.uncompressedBytes} 字节），已拒绝解析。`)
    entries.set(name, { name, method, compressedSize, uncompressedSize, localOffset, data: null })
  }

  function readEntry(name) {
    const meta = entries.get(name)
    if (!meta) return null
    if (meta.data) return meta.data
    if (meta.localOffset + 30 > buf.length || readU32(buf, meta.localOffset) !== 0x04034b50) throw corrupt(`ZIP 条目「${name}」本地头损坏。`)
    const nameLen = readU16(buf, meta.localOffset + 26)
    const extraLen = readU16(buf, meta.localOffset + 28)
    const start = meta.localOffset + 30 + nameLen + extraLen
    const end = start + meta.compressedSize
    if (end > buf.length) throw corrupt(`ZIP 条目「${name}」数据被截断。`)
    const compressed = buf.subarray(start, end)
    let data
    if (meta.method === 0) data = Buffer.from(compressed)
    else {
      try {
        data = zlib.inflateRawSync(compressed, { maxOutputLength: Math.min(meta.uncompressedSize + 4096, lim.entryBytes + 4096) })
      } catch (error) {
        throw corrupt(`ZIP 条目「${name}」解压失败（文件可能损坏）。`, error)
      }
    }
    if (data.length !== meta.uncompressedSize) throw corrupt(`ZIP 条目「${name}」长度与目录不一致（文件可能损坏）。`)
    meta.data = data
    return data
  }

  function readText(name) {
    const data = readEntry(name)
    return data ? data.toString('utf8') : null
  }

  return { entries, has: name => entries.has(name), read: readEntry, readText, names: () => [...entries.keys()] }
}

// ------------------------------------------------------------------ XML helpers

function xmlTextRuns(xml, tagPattern) {
  const out = []
  const re = new RegExp(`<${tagPattern}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagPattern}>`, 'g')
  let m
  while ((m = re.exec(xml))) out.push(decodeXmlEntities(m[1]))
  return out.join('')
}

function relationTargets(xml) {
  const map = new Map()
  if (!xml) return map
  const re = /<Relationship\b[^>]*>/g
  let m
  while ((m = re.exec(xml))) {
    const attrs = parseTagAttrs(m[0])
    if (attrs.Id && attrs.Target) map.set(attrs.Id, { target: attrs.Target, type: attrs.Type || '' })
  }
  return map
}

// ------------------------------------------------------------------ DOCX

function extractDocxSections(archive) {
  const xml = archive.readText('word/document.xml')
  if (!xml) throw corrupt('不是有效的 Word(.docx) 文档：缺少 word/document.xml。')
  const bodyMatch = xml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body>/)
  const body = bodyMatch ? bodyMatch[1] : xml
  const blockRe = /<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[\s\S]*?<\/w:p>/g
  const blocks = body.match(blockRe) || []
  const sections = []
  let current = null
  let paragraphCount = 0
  let tableCount = 0
  const ensure = () => {
    if (!current) { current = { title: '', paragraphs: [], tables: [] }; sections.push(current) }
    return current
  }
  const blockText = block => xmlTextRuns(block, 'w:t')
  for (const block of blocks) {
    if (/^<w:tbl\b/.test(block)) {
      const rows = []
      const rowRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g
      let rm
      while ((rm = rowRe.exec(block))) {
        const cells = []
        const cellRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g
        let cm
        while ((cm = cellRe.exec(rm[1]))) {
          const paras = []
          const pRe = /<w:p\b[^>]*\/>|<w:p\b[\s\S]*?<\/w:p>/g
          let pm
          while ((pm = pRe.exec(cm[1]))) {
            const text = blockText(pm[0]).trim()
            if (text) paras.push(text)
          }
          cells.push(paras.join(' '))
        }
        if (cells.some(cell => cell.trim())) rows.push(cells.join('\t'))
      }
      if (rows.length) {
        ensure().tables.push(rows.join('\n'))
        tableCount += 1
      }
      continue
    }
    const text = blockText(block).trim()
    const styleMatch = block.match(/<w:pStyle\b[^>]*w:val="([^"]*)"/)
    const style = styleMatch ? decodeXmlEntities(styleMatch[1]) : ''
    const isHeading = /^Heading\d+$/i.test(style) || /^标题/.test(style) || /^Title$/i.test(style)
    if (isHeading && text) {
      current = { title: text, paragraphs: [], tables: [] }
      sections.push(current)
    } else if (text) {
      ensure().paragraphs.push(text)
      paragraphCount += 1
    }
  }
  return { sections, paragraphCount, tableCount }
}

export function extractDocx(archive) {
  const { sections, paragraphCount, tableCount } = extractDocxSections(archive)
  const units = []
  const headings = []
  let charCount = 0
  for (const section of sections) {
    const parts = []
    if (section.title) { parts.push(section.title); headings.push(section.title) }
    parts.push(...section.paragraphs, ...section.tables)
    const text = parts.join('\n').trim()
    if (!text) continue
    const unit = {
      index: units.length,
      type: 'section',
      locator: section.title ? `标题「${section.title}」` : '正文',
      text,
      charCount: text.length,
    }
    if (section.title) unit.title = section.title
    if (section.tables.length) unit.tables = section.tables.length
    units.push(unit)
    charCount += text.length
  }
  if (!units.length) throw new AttachmentParseError(E.NO_TEXT, 'Word 文档没有可提取的文本内容（可能为空文档或纯图片）；请提供文字版或转换后重试。')
  return {
    format: 'docx',
    units,
    metadata: { headings, paragraphs: paragraphCount, tables: tableCount, sections: units.length, charCount },
    warnings: [],
  }
}

// ------------------------------------------------------------------ XLSX

function parseSharedStrings(xml) {
  if (!xml) return []
  const strings = []
  const siRe = /<si\b[^>]*\/>|<si\b[\s\S]*?<\/si>/g
  let m
  while ((m = siRe.exec(xml))) {
    if (/^<si\b[^>]*\/>/.test(m[0])) { strings.push(''); continue }
    strings.push(xmlTextRuns(m[0], 't'))
  }
  return strings
}

export function extractXlsx(archive, limits = {}) {
  const lim = { sheets: 100, cells: 200000, ...(limits || {}) }
  const wbXml = archive.readText('xl/workbook.xml')
  if (!wbXml) throw corrupt('不是有效的 Excel(.xlsx) 文档：缺少 xl/workbook.xml。')
  const rels = relationTargets(archive.readText('xl/_rels/workbook.xml.rels'))
  const shared = parseSharedStrings(archive.readText('xl/sharedStrings.xml'))
  const sheetDefs = []
  const sheetRe = /<sheet\b[^>]*\/?>/g
  let sm
  while ((sm = sheetRe.exec(wbXml))) {
    const attrs = parseTagAttrs(sm[0])
    if (!attrs.name) continue
    const rid = attrs['r:id'] || attrs.id
    const rel = rid ? rels.get(rid) : null
    const target = rel ? normalizeRelTarget('xl', rel.target) : ''
    sheetDefs.push({ name: attrs.name, sheetId: attrs.sheetId || '', target })
  }
  if (!sheetDefs.length) throw corrupt('Excel 文档缺少工作表定义。')
  if (sheetDefs.length > lim.sheets) throw tooLarge(`Excel 工作表数量 ${sheetDefs.length} 超过上限 ${lim.sheets}，请拆分工作簿后再试。`)
  const units = []
  let nonEmptyCells = 0
  for (let si = 0; si < sheetDefs.length; si += 1) {
    const def = sheetDefs[si]
    let xml = def.target && archive.has(def.target) ? archive.readText(def.target) : null
    if (!xml) {
      // Fallback: worksheets/sheetN.xml in workbook order.
      const guess = `xl/worksheets/sheet${si + 1}.xml`
      xml = archive.has(guess) ? archive.readText(guess) : null
    }
    if (!xml) throw corrupt(`Excel 工作表「${def.name}」的数据缺失（文件可能损坏）。`)
    const cells = []
    const rows = []
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g
    let rm
    while ((rm = rowRe.exec(xml))) {
      const rowInner = rm[1] || ''
      const rowCells = []
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
      let cm
      while ((cm = cellRe.exec(rowInner))) {
        const attrs = parseTagAttrs(`<c ${cm[1]}>`)
        const ref = attrs.r || ''
        if (!ref) continue
        const type = attrs.t || ''
        const inner = cm[2] || ''
        let value = ''
        if (type === 'inlineStr') {
          value = xmlTextRuns(inner, 't')
        } else {
          const vm = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)
          const raw = vm ? decodeXmlEntities(vm[1]) : ''
          if (type === 's') {
            const idx = Number.parseInt(raw, 10)
            value = Number.isFinite(idx) ? (shared[idx] ?? '') : ''
          } else if (type === 'b') value = raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : raw
          else if (type === 'str' || type === 'e') value = raw
          else if (raw !== '') value = raw
          else {
            const fm = inner.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)
            if (fm && decodeXmlEntities(fm[1]).trim()) value = `=${decodeXmlEntities(fm[1]).trim()}`
          }
        }
        if (value === '') continue
        nonEmptyCells += 1
        if (nonEmptyCells > lim.cells) throw tooLarge(`Excel 非空单元格数量超过上限 ${lim.cells}，请拆分或改用文本/CSV 后发送。`)
        cells.push({ ref, value: String(value) })
        rowCells.push({ ref, value: String(value) })
      }
      if (rowCells.length) {
        // Preserve cell order inside the row for a readable TSV approximation.
        rowCells.sort((a, b) => cellColumnIndex(a.ref) - cellColumnIndex(b.ref))
        rows.push(rowCells.map(cell => `${cell.ref}: ${cell.value}`).join('\t'))
      }
    }
    cells.sort((a, b) => compareCellRef(a.ref, b.ref))
    const text = rows.join('\n')
    units.push({
      index: units.length,
      type: 'sheet',
      sheet: def.name,
      sheetId: def.sheetId,
      locator: `工作表「${def.name}」`,
      cells,
      text,
      charCount: text.length,
    })
  }
  return {
    format: 'xlsx',
    units,
    metadata: {
      sheets: sheetDefs.map(def => def.name),
      sheetsCount: sheetDefs.length,
      cellCount: nonEmptyCells,
      charCount: units.reduce((sum, unit) => sum + unit.charCount, 0),
    },
    warnings: [],
  }
}

// ------------------------------------------------------------------ PPTX

function aParagraphTexts(xml) {
  const out = []
  const pRe = /<a:p\b[^>]*\/>|<a:p\b[\s\S]*?<\/a:p>/g
  let m
  while ((m = pRe.exec(xml))) {
    const text = xmlTextRuns(m[0], 'a:t').trim()
    if (text) out.push(text)
  }
  return out
}

function slideTables(xml) {
  const tables = []
  const tblRe = /<a:tbl\b[\s\S]*?<\/a:tbl>/g
  let tm
  while ((tm = tblRe.exec(xml))) {
    const rows = []
    const trRe = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g
    let rm
    while ((rm = trRe.exec(tm[0]))) {
      const cells = []
      const tcRe = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g
      let cm
      while ((cm = tcRe.exec(rm[1]))) cells.push(aParagraphTexts(cm[1] || '').join(' '))
      if (cells.length) rows.push(cells.join('\t'))
    }
    if (rows.length) tables.push(rows.join('\n'))
  }
  return tables
}

export function extractPptx(archive, limits = {}) {
  const lim = { slides: 500, ...(limits || {}) }
  const presXml = archive.readText('ppt/presentation.xml')
  if (!presXml) throw corrupt('不是有效的 PowerPoint(.pptx) 文档：缺少 ppt/presentation.xml。')
  const rels = relationTargets(archive.readText('ppt/_rels/presentation.xml.rels'))
  const slidePaths = []
  const lstMatch = presXml.match(/<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/)
  if (lstMatch) {
    const idRe = /<p:sldId\b[^>]*\/?>/g
    let m
    while ((m = idRe.exec(lstMatch[1]))) {
      const attrs = parseTagAttrs(m[0])
      const rid = attrs['r:id'] || attrs.id
      const rel = rid ? rels.get(rid) : null
      if (rel?.target) slidePaths.push(normalizeRelTarget('ppt', rel.target))
    }
  }
  if (!slidePaths.length) {
    const names = archive.names().filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort((a, b) => {
      const na = Number((a.match(/slide(\d+)\.xml$/) || [])[1] || 0)
      const nb = Number((b.match(/slide(\d+)\.xml$/) || [])[1] || 0)
      return na - nb
    })
    slidePaths.push(...names)
  }
  if (!slidePaths.length) throw corrupt('PowerPoint 文档缺少幻灯片数据。')
  if (slidePaths.length > lim.slides) throw tooLarge(`PowerPoint 幻灯片数量 ${slidePaths.length} 超过上限 ${lim.slides}，请拆分后重试。`)
  const units = []
  const titles = []
  let notesCount = 0
  let tableCount = 0
  for (let i = 0; i < slidePaths.length; i += 1) {
    const slidePath = slidePaths[i]
    const xml = archive.has(slidePath) ? archive.readText(slidePath) : null
    if (!xml) throw corrupt(`幻灯片 ${i + 1} 数据缺失（文件可能损坏）。`)
    const bodyParas = []
    let title = ''
    const spRe = /<p:sp\b[\s\S]*?<\/p:sp>/g
    let spm
    while ((spm = spRe.exec(xml))) {
      const sp = spm[0]
      const phMatch = sp.match(/<p:ph\b[^>]*\/?>/)
      const phType = phMatch ? (parseTagAttrs(phMatch[0]).type || '') : ''
      const paras = aParagraphTexts(sp)
      if (!paras.length) continue
      if (phType === 'title' || phType === 'ctrTitle') {
        if (!title) title = paras.join(' ')
      } else {
        bodyParas.push(...paras)
      }
    }
    const tables = slideTables(xml)
    tableCount += tables.length
    // Notes slide (via slide rels), optional.
    let notes = ''
    const slideDir = path.posix.dirname(slidePath)
    const slideBase = path.posix.basename(slidePath)
    const slideRelsPath = path.posix.join(slideDir, '_rels', `${slideBase}.rels`)
    if (archive.has(slideRelsPath)) {
      const srels = relationTargets(archive.readText(slideRelsPath))
      for (const rel of srels.values()) {
        if (!/notesSlide$/i.test(rel.type)) continue
        const notesPath = normalizeRelTarget(slideDir, rel.target)
        if (archive.has(notesPath)) {
          const nx = archive.readText(notesPath) || ''
          const paras = aParagraphTexts(nx)
          if (paras.length) {
            notes = paras.join('\n')
            notesCount += 1
          }
        }
        break
      }
    }
    const parts = []
    if (title) parts.push(title)
    parts.push(...bodyParas)
    parts.push(...tables)
    if (notes) parts.push(`[备注] ${notes}`)
    const text = parts.join('\n').trim()
    if (title) titles.push(title)
    const unit = {
      index: units.length,
      type: 'slide',
      slide: i + 1,
      locator: title ? `幻灯片 ${i + 1}「${title}」` : `幻灯片 ${i + 1}`,
      text,
      charCount: text.length,
    }
    if (title) unit.title = title
    if (notes) unit.notes = notes
    if (tables.length) unit.tables = tables.length
    units.push(unit)
  }
  if (!units.some(unit => unit.text.trim())) {
    throw new AttachmentParseError(E.NO_TEXT, 'PowerPoint 文档没有可提取的文本内容（可能为纯图片幻灯片）；可尝试按页渲染/OCR 或提供文字版。')
  }
  return {
    format: 'pptx',
    units,
    metadata: { slides: units.length, titles, notesSlides: notesCount, tables: tableCount, charCount: units.reduce((sum, unit) => sum + unit.charCount, 0) },
    warnings: [],
  }
}

// ------------------------------------------------------------------ cell refs

export function columnLettersToIndex(letters) {
  let n = 0
  for (const ch of String(letters || '').toUpperCase()) {
    if (ch < 'A' || ch > 'Z') continue
    n = n * 26 + (ch.charCodeAt(0) - 64)
  }
  return n || Number.MAX_SAFE_INTEGER
}

export function cellColumnIndex(ref) {
  const m = String(ref || '').match(/^([A-Za-z]+)(\d+)$/)
  if (!m) return Number.MAX_SAFE_INTEGER
  return columnLettersToIndex(m[1])
}

export function cellRowIndex(ref) {
  const m = String(ref || '').match(/^([A-Za-z]+)(\d+)$/)
  return m ? Number(m[2]) : Number.MAX_SAFE_INTEGER
}

function compareCellRef(a, b) {
  const ra = cellRowIndex(a)
  const rb = cellRowIndex(b)
  if (ra !== rb) return ra - rb
  return cellColumnIndex(a) - cellColumnIndex(b)
}

export function parseCellRef(ref) {
  const m = String(ref || '').trim().match(/^([A-Za-z]+)(\d+)$/)
  if (!m) throw new AttachmentParseError(E.BAD_REQUEST, `无效的单元格引用：${String(ref)}（示例：A1）`)
  const letters = m[1].toUpperCase()
  return { col: columnLettersToIndex(letters), row: Number(m[2]), letters }
}

export function parseA1Range(range) {
  const text = String(range || '').trim()
  if (!text) return null
  const parts = text.split(':')
  if (parts.length > 2) throw new AttachmentParseError(E.BAD_REQUEST, `无效的单元格区域：${text}（示例：A1:C3）`)
  const start = parseCellRef(parts[0])
  const end = parseCellRef(parts[1] || parts[0])
  return {
    start,
    end,
    from: { row: Math.min(start.row, end.row), col: Math.min(start.col, end.col) },
    to: { row: Math.max(start.row, end.row), col: Math.max(start.col, end.col) },
  }
}
