/**
 * Lightweight PDF text-layer reader (no external dependency).
 *
 * Handles classic text PDFs (objects + FlateDecode content streams + Tj/TJ
 * operators) which covers the T-21 fixtures and simple exported documents.
 * Complex/object-stream PDFs and scanned PDFs are reported as "no text layer"
 * so the adapter layer (MinerU or page-image vision) can take over.
 */
import zlib from 'node:zlib'
import { AttachmentParseError, ATTACHMENT_ERROR_CODES as E } from './attachment-errors.js'

export const PDF_SCANNED_CHARS_PER_PAGE = 60

function corrupt(message, cause) {
  return new AttachmentParseError(E.CORRUPT, message || 'PDF 文件损坏或结构无法识别，无法解析；请重新导出或上传。', cause ? { cause } : {})
}

function decodeLiteral(raw) {
  let out = ''
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch !== '\\') { out += ch; continue }
    i += 1
    if (i >= raw.length) break
    const esc = raw[i]
    if (esc === 'n') out += '\n'
    else if (esc === 'r') out += '\r'
    else if (esc === 't') out += '\t'
    else if (esc === 'b') out += '\b'
    else if (esc === 'f') out += '\f'
    else if (esc === '(') out += '('
    else if (esc === ')') out += ')'
    else if (esc === '\\') out += '\\'
    else if (esc === '\r') { if (raw[i + 1] === '\n') i += 1 }
    else if (esc === '\n') { /* continuation */ }
    else if (esc >= '0' && esc <= '7') {
      let oct = esc
      for (let k = 0; k < 2 && i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7'; k += 1) {
        i += 1
        oct += raw[i]
      }
      out += String.fromCharCode(Number.parseInt(oct, 8) & 0xff)
    } else out += esc
  }
  return out
}

function decodeBytesAsText(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = ''
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1])
    return out
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    let out = ''
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8))
    return out
  }
  return Buffer.from(bytes).toString('latin1')
}

function decodeHex(hex) {
  const clean = String(hex).replace(/\s+/g, '')
  const padded = clean.length % 2 === 0 ? clean : `${clean}0`
  try { return decodeBytesAsText(Buffer.from(padded, 'hex')) } catch { return '' }
}

function extractContentText(content) {
  const tokenRe = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|BT|ET|T\*|Td|TD|Tm|Tj|TJ|'|"/g
  let out = ''
  let pending = ''
  let m
  while ((m = tokenRe.exec(content))) {
    const token = m[0]
    if (token[0] === '(') {
      pending += decodeLiteral(token.slice(1, -1))
    } else if (token[0] === '<') {
      pending += decodeHex(token.slice(1, -1))
    } else if (token === 'Tj' || token === 'TJ' || token === "'" || token === '"') {
      if (pending) out += pending
      pending = ''
    } else {
      // Text positioning / block operators become soft line breaks.
      if (pending) { out += pending; pending = '' }
      out += '\n'
    }
  }
  if (pending) out += pending
  const lines = out.split(/\r?\n/).map(line => line.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[ \t]+$/g, '').trim()).filter(Boolean)
  return lines.join('\n')
}

function decodeAsciiHex(raw) {
  const clean = raw.replace(/>.*$/s, '').replace(/\s+/g, '')
  const padded = clean.length % 2 === 0 ? clean : `${clean}0`
  try { return Buffer.from(padded, 'hex') } catch { return Buffer.alloc(0) }
}

/** PDF ASCII85Decode (b'!'..b'u', z for 4 zero bytes, ~> terminator). */
function decodeAscii85(raw) {
  const bytes = Buffer.from(raw, 'latin1')
  const out = []
  let group = []
  for (let i = 0; i < bytes.length; i += 1) {
    const value = bytes[i]
    if (value === 0x7e) break // ~> terminator
    if (value === 0x20 || (value >= 0x09 && value <= 0x0d)) continue
    if (value === 0x7a && group.length === 0) { out.push(0, 0, 0, 0); continue }
    if (value < 0x21 || value > 0x75) continue
    group.push(value - 33)
    if (group.length === 5) {
      let n = 0
      for (const digit of group) n = n * 85 + digit
      out.push((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff)
      group = []
    }
  }
  if (group.length > 1) {
    const count = group.length
    while (group.length < 5) group.push(84)
    let n = 0
    for (const digit of group) n = n * 85 + digit
    const produced = [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
    out.push(...produced.slice(0, count - 1))
  }
  return Buffer.from(out)
}

function parseFilterNames(dict) {
  const names = []
  const arr = dict.match(/\/Filter\s*\[([^\]]*)\]/)
  if (arr) {
    const re = /\/([A-Za-z0-9]+)/g
    let m
    while ((m = re.exec(arr[1]))) names.push(m[1])
  } else {
    const single = dict.match(/\/Filter\s*\/([A-Za-z0-9]+)/)
    if (single) names.push(single[1])
  }
  return names
}

/** Apply PDF stream filters in order; returns latin1 string or null when a codec is unsupported. */
function applyStreamFilters(raw, dict) {
  let data = raw
  for (const name of parseFilterNames(dict)) {
    if (name === 'ASCII85Decode') data = decodeAscii85(data)
    else if (name === 'ASCIIHexDecode') data = decodeAsciiHex(data)
    else if (name === 'FlateDecode') {
      try { data = zlib.inflateSync(data, { maxOutputLength: 50 * 1024 * 1024 }) } catch { return null }
    } else if (name === 'Crypt') {
      // Identity crypt is harmless; other crypt filters are unsupported here.
      continue
    } else return null
  }
  return data.toString('latin1')
}

export function parsePdfBasic(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input)
  const head = buf.subarray(0, Math.min(buf.length, 1024)).toString('latin1')
  if (!head.includes('%PDF-')) throw corrupt('不是有效的 PDF 文件（缺少 %PDF 文件头）。')
  const text = buf.toString('latin1')
  if (/\/Encrypt\b/.test(text)) {
    throw new AttachmentParseError(E.ENCRYPTED, 'PDF 已加密或受密码保护，无法读取；请解除密码后重新发送。')
  }
  const objects = new Map()
  const objRe = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)endobj/g
  let m
  while ((m = objRe.exec(text))) {
    const num = m[1]
    const raw = m[3]
    let dict = raw
    let content = null
    const streamPos = raw.indexOf('stream')
    if (streamPos >= 0) {
      dict = raw.slice(0, streamPos)
      let start = streamPos + 6
      if (raw[start] === '\r') { start += 1; if (raw[start] === '\n') start += 1 }
      else if (raw[start] === '\n') start += 1
      let end = raw.lastIndexOf('endstream')
      if (end < start) end = raw.length
      let rawStream = raw.slice(start, end)
      if (rawStream.endsWith('\r\n')) rawStream = rawStream.slice(0, -2)
      else if (rawStream.endsWith('\n') || rawStream.endsWith('\r')) rawStream = rawStream.slice(0, -1)
      const bytes = Buffer.from(rawStream, 'latin1')
      if (/\/Filter\b/.test(dict)) {
        const decoded = applyStreamFilters(bytes, dict)
        content = decoded === null ? '' : decoded
      } else {
        content = rawStream
      }
    }
    objects.set(num, { num, raw, dict, content })
  }
  const pageObjs = [...objects.values()]
    .filter(obj => /\/Type\s*\/Page\b/.test(obj.dict) && !/\/Type\s*\/Pages\b/.test(obj.dict))
    .sort((a, b) => Number(a.num) - Number(b.num))
  const validStructure = /startxref/.test(text) && /%%EOF/.test(text)
  if (!pageObjs.length) {
    if (!validStructure) throw corrupt('PDF 结构损坏或缺少可识别的页面对象，无法解析；请重新导出或上传。')
    return { pageCount: 0, pages: [], totalChars: 0, scanned: true, structureUnsupported: true }
  }
  const pages = []
  for (const page of pageObjs) {
    const refs = []
    const single = page.dict.match(/\/Contents\s+(\d+)\s+\d+\s+R/)
    if (single) refs.push(single[1])
    else {
      const arr = page.dict.match(/\/Contents\s*\[([\s\S]*?)\]/)
      if (arr) {
        const refRe = /(\d+)\s+\d+\s+R/g
        let rm
        while ((rm = refRe.exec(arr[1]))) refs.push(rm[1])
      }
    }
    let content = ''
    for (const ref of refs) {
      const obj = objects.get(ref)
      if (!obj || obj.content === null) continue
      content += `${obj.content}\n`
    }
    pages.push(extractContentText(content))
  }
  const totalChars = pages.reduce((sum, page) => sum + page.length, 0)
  const scanned = !pages.length || (totalChars / Math.max(1, pages.length)) < PDF_SCANNED_CHARS_PER_PAGE
  return { pageCount: pages.length, pages, totalChars, scanned: scanned || !totalChars, structureUnsupported: false }
}
