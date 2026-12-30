/**
 * T-23 / R-22 — dependency-free, safe lightweight Markdown parser for steward chat reports.
 *
 * Pure and side-effect free: returns a plain AST that the workbench renders with React
 * elements (text nodes / elements only — never innerHTML). Raw HTML in a message is
 * therefore shown as literal text and is never executed.
 *
 * Supported: ATX headings (#..######), paragraphs with line breaks, **bold** / __bold__,
 * *italic* / _italic_, ~~strike~~, inline code, fenced code blocks, ordered/unordered
 * lists (nested lists supported), blockquotes, horizontal rules, simple pipe tables and
 * [label](url) links. Only http/https/mailto URLs become anchors; any other URL
 * (javascript:, data:, vbscript:, relative paths, ...) is rendered as plain text.
 * Unknown or unclosed syntax stays as literal text (no throw, no infinite loop).
 */
const MAX_INPUT = 300000
const MAX_DEPTH = 8
const ASCII_WORD = /[A-Za-z0-9_]/

export function safeHref(raw) {
  const value = String(raw == null ? '' : raw).trim()
  if (!value || value.length > 4000) return null
  if (/[\u0000-\u001f\u007f]/.test(value)) return null
  // Ignore whitespace/control characters when checking the scheme so "java\tscript:" is rejected too.
  const probe = value.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase()
  if (!/^(https?:\/\/|mailto:)/.test(probe)) return null
  return value
}

function isAsciiWord(ch) {
  return Boolean(ch) && ASCII_WORD.test(ch)
}
function leadingSpaces(line) {
  let n = 0
  while (n < line.length && line[n] === ' ') n += 1
  return n
}

/** Parse a message body into blocks. Never throws: any unexpected shape falls back to plain text. */
export function parseChatMarkdown(raw) {
  const text = typeof raw === 'string' ? raw : ''
  if (!text) return []
  const normalized = text.replace(/\r\n?/g, '\n')
  if (normalized.length > MAX_INPUT) {
    // Extremely large message: degrade to readable plain paragraphs without inline/block scanning.
    return normalized.split(/\n{2,}/).map(chunk => ({
      type: 'paragraph',
      inlines: chunk.split('\n').flatMap((line, index) => (index ? [{ type: 'br' }, { type: 'text', text: line }] : [{ type: 'text', text: line }])),
    }))
  }
  try {
    return parseBlocks(normalized.replace(/\t/g, '    ').split('\n'), 0)
  } catch {
    return [paragraphFromLines(normalized.split('\n'))]
  }
}

function parseBlocks(lines, depth) {
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i += 1; continue }
    const fence = matchFenceOpen(line)
    if (fence) {
      const codeLines = []
      let closed = false
      i += 1
      while (i < lines.length) {
        const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(lines[i])
        if (close && close[1][0] === fence.char && close[1].length >= fence.len) { closed = true; i += 1; break }
        codeLines.push(lines[i])
        i += 1
      }
      blocks.push({ type: 'code', language: fence.info, text: codeLines.join('\n'), closed })
      continue
    }
    const heading = matchHeading(line)
    if (heading) {
      blocks.push({ type: 'heading', level: heading.level, inlines: parseInline(heading.text) })
      i += 1
      continue
    }
    if (isHr(line)) { blocks.push({ type: 'hr' }); i += 1; continue }
    if (isQuoteLine(line)) {
      const inner = []
      while (i < lines.length && isQuoteLine(lines[i])) {
        inner.push(lines[i].replace(/^\s{0,3}>\s?/, ''))
        i += 1
      }
      blocks.push({ type: 'quote', blocks: depth < MAX_DEPTH ? parseBlocks(inner, depth + 1) : [paragraphFromLines(inner)] })
      continue
    }
    if (isTableStart(lines, i)) {
      const table = parseTable(lines, i)
      blocks.push(table.block)
      i = table.next
      continue
    }
    if (matchListItem(line)) {
      const list = parseList(lines, i, depth)
      blocks.push(list.block)
      i = list.next
      continue
    }
    const paraLines = []
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) && !isTableStart(lines, i)) {
      paraLines.push(lines[i])
      i += 1
    }
    if (paraLines.length) { blocks.push(paragraphFromLines(paraLines)); continue }
    // Defensive: always make progress even if a classifier disagrees with the paragraph loop.
    blocks.push(paragraphFromLines([line]))
    i += 1
  }
  return blocks
}

function paragraphFromLines(lines) {
  const inlines = []
  lines.forEach((line, index) => {
    if (index) inlines.push({ type: 'br' })
    const trimmed = String(line || '').trim()
    if (trimmed) inlines.push(...parseInline(trimmed))
  })
  return { type: 'paragraph', inlines }
}

function matchFenceOpen(line) {
  const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
  if (!m) return null
  const info = m[2].trim()
  if (m[1][0] === '`' && info.includes('`')) return null
  return { char: m[1][0], len: m[1].length, info: info.split(/\s+/)[0].slice(0, 24) }
}
function matchHeading(line) {
  const m = /^\s{0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/.exec(line)
  if (!m) return null
  return { level: m[1].length, text: m[2].trim() }
}
function isHr(line) {
  const s = line.trim()
  if (!s || s.length < 3) return false
  return /^(?:-\s*){3,}$/.test(s) || /^(?:\*\s*){3,}$/.test(s) || /^(?:_\s*){3,}$/.test(s)
}
function isQuoteLine(line) {
  return /^\s{0,3}>/.test(line)
}
function matchListItem(line) {
  const m = /^(\s*)([-+*]|\d{1,9}[.)])\s+(.*)$/.exec(line)
  if (!m) return null
  const indent = m[1].length
  const ordered = /\d/.test(m[2])
  const marker = m[2]
  return { indent, ordered, start: ordered ? (parseInt(marker, 10) || 1) : 1, marker, content: m[3], contentIndent: indent + marker.length + 1 }
}
function isBlockStart(line) {
  return Boolean(matchFenceOpen(line) || matchHeading(line) || isHr(line) || isQuoteLine(line) || matchListItem(line))
}

function parseList(lines, start, depth) {
  const first = matchListItem(lines[start])
  const baseIndent = first.indent
  const ordered = first.ordered
  const items = []
  let i = start
  while (i < lines.length) {
    const m = matchListItem(lines[i])
    if (!m || m.indent !== baseIndent || m.ordered !== ordered) break
    const itemLines = [m.content]
    const contentIndent = m.contentIndent
    i += 1
    while (i < lines.length) {
      const line = lines[i]
      if (!line.trim()) {
        let j = i + 1
        while (j < lines.length && !lines[j].trim()) j += 1
        if (j >= lines.length) { i = j; break }
        const nextIndent = leadingSpaces(lines[j])
        const nextItem = matchListItem(lines[j])
        if (nextIndent > baseIndent || (nextItem && nextItem.indent > baseIndent)) { itemLines.push(''); i += 1; continue }
        i = j
        break
      }
      const nextItem = matchListItem(line)
      if (nextItem && nextItem.indent <= baseIndent) break
      const lead = leadingSpaces(line)
      if (lead > baseIndent) {
        itemLines.push(line.slice(Math.min(lead, contentIndent)))
        i += 1
        continue
      }
      if (!isBlockStart(line)) { itemLines.push(line.trim()); i += 1; continue }
      break
    }
    const blocks = depth < MAX_DEPTH ? parseBlocks(itemLines, depth + 1) : [paragraphFromLines(itemLines)]
    items.push({ blocks })
  }
  return { block: { type: 'list', ordered, start: first.start, items }, next: i }
}

function splitTableRow(line) {
  let s = String(line || '').trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells = []
  let cur = ''
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i += 1; continue }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue }
    cur += s[i]
  }
  cells.push(cur.trim())
  return cells
}
function isTableStart(lines, index) {
  if (index + 1 >= lines.length) return false
  const head = lines[index]
  const sep = lines[index + 1]
  if (!head.includes('|') || !sep.includes('-')) return false
  if (!/^\s{0,3}\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(sep)) return false
  const headCells = splitTableRow(head)
  const sepCells = splitTableRow(sep)
  if (!headCells.length || sepCells.length !== headCells.length) return false
  return sepCells.every(cell => /^:?-{2,}:?$/.test(cell))
}
function parseTable(lines, start) {
  const headers = splitTableRow(lines[start]).map(cell => parseInline(cell))
  const rows = []
  let i = start + 2
  while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !matchFenceOpen(lines[i]) && !matchListItem(lines[i])) {
    const cells = splitTableRow(lines[i])
    rows.push(headers.map((_, index) => parseInline(cells[index] != null ? cells[index] : '')))
    i += 1
  }
  return { block: { type: 'table', headers, rows }, next: i }
}

// ---------------------------------------------------------------- inline parsing

function findBacktickClose(text, from, run) {
  let j = from
  while (j < text.length) {
    if (text[j] === '`') {
      let r = 0
      while (text[j + r] === '`') r += 1
      if (r === run) return j
      j += r
      continue
    }
    j += 1
  }
  return -1
}

function canOpenEmphasis(text, i, ch, count) {
  const prev = i > 0 ? text[i - 1] : ''
  const next = text[i + count] || ''
  if (!next || /\s/.test(next)) return false
  if (count === 1 && next === ch) return false
  if (count === 2 && next === ch) return false
  if (ch === '_') {
    if (prev && isAsciiWord(prev)) return false
  } else if (ch === '*') {
    if (prev && (isAsciiWord(prev) || prev === '/' || prev === '*' || prev === '\\')) return false
  } else if (ch === '~') {
    if (prev && (isAsciiWord(prev) || prev === '~')) return false
  }
  return true
}

function findClosingEmphasis(text, from, ch, count) {
  let j = from
  while (j < text.length) {
    const c = text[j]
    if (c === '\\') { j += 2; continue }
    if (c === '`') {
      let run = 0
      while (text[j + run] === '`') run += 1
      const close = findBacktickClose(text, j + run, run)
      if (close >= 0) { j = close + run; continue }
      j += run
      continue
    }
    if (c === ch) {
      let run = 0
      while (text[j + run] === ch) run += 1
      if (run >= count) {
        const before = text[j - 1]
        const after = text[j + count] || ''
        if (before && !/\s/.test(before)) {
          if (count === 1 && run > 1) { j += run; continue }
          if (ch === '_' && after && isAsciiWord(after)) { j += run; continue }
          if (ch === '*' && count === 1 && after === '*') { j += run; continue }
          return j
        }
      }
      j += run
      continue
    }
    j += 1
  }
  return -1
}

function parseLinkAt(text, start) {
  let depth = 0
  let j = start + 1
  let closeLabel = -1
  while (j < text.length) {
    const c = text[j]
    if (c === '\\') { j += 2; continue }
    if (c === '[') depth += 1
    else if (c === ']') {
      if (depth === 0) { closeLabel = j; break }
      depth -= 1
    }
    j += 1
  }
  if (closeLabel < 0 || text[closeLabel + 1] !== '(') return null
  let pdepth = 0
  let k = closeLabel + 2
  let closeUrl = -1
  while (k < text.length) {
    const c = text[k]
    if (c === '\\') { k += 2; continue }
    if (c === '(') pdepth += 1
    else if (c === ')') {
      if (pdepth === 0) { closeUrl = k; break }
      pdepth -= 1
    }
    k += 1
  }
  if (closeUrl < 0) return null
  const label = text.slice(start + 1, closeLabel)
  let rawUrl = text.slice(closeLabel + 2, closeUrl).trim()
  if (/\s/.test(rawUrl)) {
    const titled = /^(\S+)(?:\s+["'][^"']*["'])?$/.exec(rawUrl)
    if (titled) rawUrl = titled[1]
  }
  const href = safeHref(rawUrl)
  if (href) return { href, label, next: closeUrl + 1 }
  return { blocked: true, url: rawUrl, label, next: closeUrl + 1 }
}

function parseInline(src, depth = 0) {
  const text = typeof src === 'string' ? src : ''
  if (!text) return []
  if (depth > 6) return [{ type: 'text', text }]
  const tokens = []
  let buf = ''
  let i = 0
  const noClose = new Set()
  const flush = () => { if (buf) { tokens.push({ type: 'text', text: buf }); buf = '' } }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!|~>]/.test(text[i + 1])) {
      buf += text[i + 1]
      i += 2
      continue
    }
    if (ch === '`') {
      let run = 0
      while (text[i + run] === '`') run += 1
      const close = findBacktickClose(text, i + run, run)
      if (close >= 0) {
        flush()
        let code = text.slice(i + run, close)
        if (code.length > 1 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1)
        tokens.push({ type: 'code', text: code })
        i = close + run
        continue
      }
      buf += text.slice(i, i + run)
      i += run
      continue
    }
    if (ch === '[' && text[i - 1] !== '!') {
      const link = parseLinkAt(text, i)
      if (link) {
        flush()
        const children = parseInline(link.label, depth + 1)
        tokens.push(link.blocked
          ? { type: 'blockedLink', children, url: link.url }
          : { type: 'link', href: link.href, children })
        i = link.next
        continue
      }
      buf += ch
      i += 1
      continue
    }
    if (ch === '*' || ch === '_' || ch === '~') {
      let run = 0
      while (text[i + run] === ch) run += 1
      let matched = false
      const counts = ch === '~' ? [2] : [2, 1]
      for (const count of counts) {
        if (run < count) continue
        const key = ch + ':' + count
        if (noClose.has(key)) continue
        if (!canOpenEmphasis(text, i, ch, count)) continue
        const close = findClosingEmphasis(text, i + count, ch, count)
        if (close > i + count) {
          flush()
          const inner = text.slice(i + count, close)
          tokens.push({ type: count === 2 ? (ch === '~' ? 'strike' : 'strong') : 'em', children: parseInline(inner, depth + 1) })
          i = close + count
          matched = true
          break
        }
        noClose.add(key)
      }
      if (matched) continue
      buf += text.slice(i, i + run)
      i += run
      continue
    }
    buf += ch
    i += 1
  }
  flush()
  return tokens
}
