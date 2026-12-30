import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseChatMarkdown, safeHref } from '../client/chat-markdown.js'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')
const parser = fs.readFileSync(new URL('../client/chat-markdown.js', import.meta.url), 'utf8')
const tokens = fs.readFileSync(new URL('../client/tokens.js', import.meta.url), 'utf8')
const BT = String.fromCharCode(96)

const find = (blocks, type) => {
  const out = []
  const walk = list => {
    for (const b of list || []) {
      if (!b) continue
      if (b.type === type) out.push(b)
      if (Array.isArray(b.blocks)) walk(b.blocks)
      if (Array.isArray(b.items)) for (const item of b.items) walk(item.blocks)
      if (Array.isArray(b.rows)) for (const row of b.rows) for (const cell of row) walkInline(cell)
      if (Array.isArray(b.headers)) for (const cell of b.headers) walkInline(cell)
      if (Array.isArray(b.inlines)) walkInline(b.inlines)
    }
  }
  const walkInline = list => {
    for (const tok of list || []) {
      if (!tok) continue
      if (tok.type === type) out.push(tok)
      if (Array.isArray(tok.children)) walkInline(tok.children)
    }
  }
  walk(blocks)
  return out
}
const textOf = blocks => JSON.stringify(blocks)

test('T-23/R-22 parser: headings, paragraphs with line breaks, bold/italic/strike, inline code, fenced code blocks, ordered/unordered nested lists, quotes, horizontal rules, tables and safe links', () => {
  const src = [
    '# 一级标题',
    '## 二级标题',
    '### 三级标题',
    '',
    '已完成 **加粗**、*斜体*、_下划线斜体_、~~删除~~ 与 ' + BT + 'client/chat-markdown.js' + BT + ' 的解析；snake_case_name、client/*.js、src/**/*.js 与公式 a<b && c>d 保持原样。',
    '第二行：**加粗** 后紧跟普通文本。',
    '',
    '- 无序一',
    '- 无序二',
    '  - 嵌套无序 A',
    '  - 嵌套无序 B',
    '',
    '1. 有序一',
    '2. 有序二',
    '   1. 嵌套有序 A',
    '   2. 嵌套有序 B',
    '',
    '> 引用块：**注意** 风险',
    '',
    '---',
    '',
    '| 项目 | 状态 | 说明 |',
    '| --- | --- | --- |',
    '| 解析器 | 完成 | 长文本折行 |',
    '| 预览 | 通过 | **14/14** |',
    '',
    BT + BT + BT + 'js',
    'const x = 1 // **not bold**',
    BT + BT + BT,
    '',
    '链接：[报告](https://example.com/report?a=1&b=2) 与 [邮箱](mailto:a@example.com)。',
  ].join('\n')
  const ast = parseChatMarkdown(src)
  const types = ast.map(b => b.type)
  assert.ok(types.includes('heading') && types.includes('paragraph') && types.includes('list') && types.includes('quote') && types.includes('code') && types.includes('hr') && types.includes('table'))
  const headings = find(ast, 'heading')
  assert.deepEqual(headings.map(h => h.level), [1, 2, 3])
  assert.equal(headings[0].inlines[0].text, '一级标题')
  const strong = find(ast, 'strong')
  assert.ok(strong.some(s => s.children[0].text === '加粗'))
  assert.ok(find(ast, 'em').some(s => s.children[0].text === '斜体'))
  assert.ok(find(ast, 'em').some(s => s.children[0].text === '下划线斜体'))
  assert.ok(find(ast, 'strike').some(s => s.children[0].text === '删除'))
  const code = find(ast, 'code')
  assert.ok(code.some(c => c.text === 'client/chat-markdown.js'))
  const lists = find(ast, 'list')
  assert.ok(lists.some(l => !l.ordered && l.items.length >= 2))
  assert.ok(lists.some(l => l.ordered && l.items.length >= 2))
  assert.ok(lists.some(l => !l.ordered && l.items.some(it => it.blocks.some(b => b.type === 'list' && !b.ordered))))
  assert.ok(lists.some(l => l.ordered && l.items.some(it => it.blocks.some(b => b.type === 'list' && b.ordered))))
  assert.deepEqual(find(ast, 'quote')[0].blocks[0].inlines.map(i => i.type), ['text', 'strong', 'text'])
  assert.equal(find(ast, 'hr').length, 1)
  const tables = find(ast, 'table')
  assert.equal(tables.length, 1)
  assert.deepEqual(tables[0].headers[0].map(t => t.text), ['项目'])
  assert.equal(tables[0].rows.length, 2)
  assert.equal(tables[0].rows[1][2].filter(t => t.type === 'strong')[0].children[0].text, '14/14')
  const codeBlock = ast.find(b => b.type === 'code')
  assert.equal(codeBlock.language, 'js')
  assert.equal(codeBlock.closed, true)
  assert.ok(codeBlock.text.includes('**not bold**'))
  // paragraphs keep line breaks
  const paraWithBreak = ast.find(b => b.type === 'paragraph' && JSON.stringify(b.inlines).includes('第二行'))
  assert.ok(paraWithBreak && paraWithBreak.inlines.some(i => i.type === 'br'))
  // paths/identifiers are not mis-parsed as emphasis
  const allText = textOf(ast)
  for (const literal of ['snake_case_name', 'client/*.js', 'src/**/*.js', 'a<b && c>d']) assert.ok(allText.includes(literal), `literal must stay intact: ${literal}`)
  // links only via AST tokens, with safe hrefs
  const links = find(ast, 'link')
  assert.equal(links.length, 2)
  assert.equal(links[0].href, 'https://example.com/report?a=1&b=2')
  assert.equal(links[1].href, 'mailto:a@example.com')
  assert.equal(find(ast, 'blockedLink').length, 0)
})

test('T-23/R-22 safety: raw HTML stays inert text tokens, dangerous protocols are blocked (never link tokens), only http/https/mailto pass safeHref', () => {
  const html = '<script>window.__xss=1</script><img src=x onerror="window.__xss=2"><a href="javascript:window.__xss=3">click</a><div onclick="window.__xss=4">x</div>'
  const ast = parseChatMarkdown(html)
  assert.equal(find(ast, 'link').length, 0)
  assert.equal(find(ast, 'blockedLink').length, 0)
  assert.ok(textOf(ast).includes('<script>window.__xss=1</script>'))
  assert.ok(ast.every(b => ['paragraph', 'heading', 'list', 'code', 'quote', 'hr', 'table'].includes(b.type)))
  const links = parseChatMarkdown('[a](javascript:alert(1)) [b](data:text/html,<script>x</script>) [c](vbscript:msgbox(1)) [d](file:///etc/passwd) [e](/relative/path) [ok](https://example.com) [mail](mailto:x@y.z) [up](HTTPS://EXAMPLE.COM/A)')
  assert.equal(find(links, 'link').length, 3)
  assert.deepEqual(find(links, 'link').map(l => l.href), ['https://example.com', 'mailto:x@y.z', 'HTTPS://EXAMPLE.COM/A'])
  const blocked = find(links, 'blockedLink')
  assert.equal(blocked.length, 5)
  assert.ok(blocked.map(b => b.url).includes('javascript:alert(1)'))
  assert.ok(blocked.map(b => b.url).includes('data:text/html,<script>x</script>'))
  assert.ok(blocked.map(b => b.url).includes('/relative/path'))
  assert.equal(safeHref('https://example.com/a?b=c'), 'https://example.com/a?b=c')
  assert.equal(safeHref('http://example.com'), 'http://example.com')
  assert.equal(safeHref('mailto:a@b.c'), 'mailto:a@b.c')
  assert.equal(safeHref('javascript:alert(1)'), null)
  assert.equal(safeHref(' java\tscript:alert(1)'), null)
  assert.equal(safeHref('java\nscript:alert(1)'), null)
  assert.equal(safeHref('data:text/html,x'), null)
  assert.equal(safeHref('vbscript:msgbox(1)'), null)
  assert.equal(safeHref('file:///etc/passwd'), null)
  assert.equal(safeHref('//evil.example/x'), null)
  assert.equal(safeHref('/relative'), null)
  assert.equal(safeHref(''), null)
  assert.equal(safeHref(null), null)
  assert.equal(safeHref('https://example.com/' + 'a'.repeat(5000)), null)
  // parser module never builds HTML strings / DOM
  assert.ok(!/dangerouslySetInnerHTML\s*=/.test(parser))
  assert.ok(!/\.innerHTML\s*=/.test(parser), 'parser must not assign innerHTML')
  assert.ok(!/innerHTML\s*=/.test(parser.replace(/\/\*[\s\S]*?\*\//g, '')), 'parser code must not assign innerHTML')
  assert.ok(!parser.includes('document.createElement'))
  // T-23 markdown renderer region (ChatMarkdown + inline/block renderers) never uses innerHTML/dangerouslySetInnerHTML
  const t23Start = main.indexOf('T-23/R-22 chat readability: safe structured rendering')
  const t23End = main.indexOf('function QuestionCard', t23Start)
  assert.ok(t23Start > 0 && t23End > t23Start, 'T-23 renderer region must exist in main.jsx')
  const t23Main = main.slice(t23Start, t23End)
  assert.ok(t23Main.includes('function ChatMarkdown({ text }) {'), 'renderer region must include ChatMarkdown')
  assert.ok(!/dangerouslySetInnerHTML\s*=/.test(t23Main), 'T-23 renderer must not use dangerouslySetInnerHTML')
  assert.ok(!/\.innerHTML\s*=/.test(t23Main), 'T-23 renderer must not assign innerHTML')
  // the only remaining dangerouslySetInnerHTML in main.jsx is the pre-existing, T-23-untouched preset avatar SVG
  const dsi = main.match(/dangerouslySetInnerHTML\s*=/g) || []
  assert.equal(dsi.length, 1, 'no new dangerouslySetInnerHTML usage may be introduced')
  assert.ok(main.includes('<span className="cw-preset-art" dangerouslySetInnerHTML={{ __html: presetAvatarSvg(preset.id, { size: 40 }) }} />'))
})

test('T-23/R-22 malformed / long input: unclosed markers degrade to readable text, unclosed fences still render as a code block, parser never throws and handles long inputs in linear-ish time', () => {
  for (const input of [null, undefined, 123, '', '   ', '\n\n', '**', '***', '#nospace', '[x](', '`code', BT + BT + BT, '> ', '| a |\n| - |', '---', '- ', '1. ', '\u0000\u0001']) {
    assert.doesNotThrow(() => parseChatMarkdown(input))
    assert.ok(Array.isArray(parseChatMarkdown(input)))
  }
  assert.deepEqual(parseChatMarkdown(null), [])
  assert.deepEqual(parseChatMarkdown(''), [])
  const malformed = parseChatMarkdown('未闭合 **加粗 与 ' + BT + 'code 与 [坏链接](')
  assert.equal(find(malformed, 'strong').length, 0)
  assert.equal(find(malformed, 'code').length, 0)
  assert.equal(find(malformed, 'link').length, 0)
  const mtext = textOf(malformed)
  assert.ok(mtext.includes('**加粗'))
  assert.ok(mtext.includes('`code'))
  assert.ok(mtext.includes('[坏链接]('))
  const unclosed = parseChatMarkdown('开头\n' + BT + BT + BT + 'js\nconst a = 1\n**not bold**')
  const codeBlock = unclosed.find(b => b.type === 'code')
  assert.ok(codeBlock)
  assert.equal(codeBlock.closed, false)
  assert.equal(codeBlock.language, 'js')
  assert.ok(codeBlock.text.includes('const a = 1'))
  assert.ok(codeBlock.text.includes('**not bold**'))
  assert.equal(find(unclosed, 'paragraph').length, 1)
  // # without following space is not a heading
  assert.equal(find(parseChatMarkdown('#hashtag 不是标题'), 'heading').length, 0)
  // performance: ~80k chars of rich Markdown and ~50k chars of malformed markers stay fast
  const big = ('# 标题\n\n' + '这是一段 **加粗** 文本，包含 ' + BT + 'code' + BT + ' 和 https://example.com/link，内容内容内容内容内容内容内容内容。\n\n- 列表 **项**\n- 第二项 ' + BT + 'client/*.js' + BT + '\n\n').repeat(600)
  const t0 = performance.now()
  const bigAst = parseChatMarkdown(big)
  const ms = performance.now() - t0
  assert.ok(big.length > 60000 && bigAst.length > 1000)
  assert.ok(ms < 1500, `80k markdown took ${ms}ms`)
  const bad = ('**未闭合 *斜体 _下划线 ' + BT + 'code [x](' + BT + '|').repeat(3000)
  const t1 = performance.now()
  const badAst = parseChatMarkdown(bad)
  const badMs = performance.now() - t1
  assert.ok(bad.length > 50000 && Array.isArray(badAst))
  assert.ok(badMs < 1500, `malformed markdown took ${badMs}ms`)
  // an absurdly large message falls back to plain paragraphs instead of pathological parsing
  const huge = '# h\n\n**b**\n\n'.repeat(30000)
  const t2 = performance.now()
  const hugeAst = parseChatMarkdown(huge)
  assert.ok(performance.now() - t2 < 2000)
  assert.ok(hugeAst.length >= 1 && hugeAst.every(b => b.type === 'paragraph'))
})

test('T-23/R-22 wiring: only steward (assistant) chat messages use ChatMarkdown; user messages and other cards keep the original bubble; source text is rendered via React elements only and never edited', () => {
  for (const marker of [
    "import { parseChatMarkdown } from './chat-markdown.js'",
    'function MarkdownInline({ tokens }) {',
    'function MarkdownBlocks({ blocks }) {',
    'function ChatMarkdown({ text }) {',
    'const blocks = useMemo(() => parseChatMarkdown(text), [text])',
    'className="cw-msg-bubble cw-md" data-chat-markdown="steward"',
    "if (token.type === 'link') {",
    "const external = /^https?:/i.test(token.href || '')",
    "{...(external ? { target: '_blank' } : {})} rel=\"noopener noreferrer nofollow\"",
    "if (token.type === 'blockedLink') {",
    '不安全的链接已被拦截，仅显示文本',
    'if (block.type === \'heading\') {',
    "const Tag = 'h' + level",
    "if (block.type === 'list') {",
    "const Tag = block.ordered ? 'ol' : 'ul'",
    "if (block.type === 'code') {",
    '<pre className="cw-md-pre" tabIndex={0} aria-label={block.language ? `代码块（${block.language}）` : \'代码块\'}><code>{block.text}</code></pre>',
    "if (block.type === 'quote') return <blockquote key={index} className=\"cw-md-quote\">",
    "if (block.type === 'hr') return <hr key={index} className=\"cw-md-hr\" />",
    "if (block.type === 'table') {",
    'className="cw-md-table-wrap" tabIndex={0} role="region" aria-label="消息中的表格（可横向滚动）"',
    'assistant ? <ChatMarkdown text={msg.text} /> : <div className="cw-msg-bubble">{msg.text}</div>',
    "data-chat-anchor={'msg:' + msg.id}",
    'className="cw-actions cw-question-options"',
    'className="cw-btn cw-btn-sm cw-question-option" disabled={busy} onClick={() => onAnswer(question.id, opt)}>{opt}</button>',
  ]) assert.ok(main.includes(marker), `T-23 wiring marker missing: ${marker}`)
  // user messages and assistant messages stay distinct; only assistant path renders markdown
  assert.ok(main.includes("const assistant = msg.role === 'assistant'"))
  assert.ok(main.includes("const roleLine = assistant ? ("))
  assert.ok(!main.includes('msg.text = '))
  assert.ok(!main.includes('task.title = '))
  // option values are passed through unchanged
  assert.ok(main.includes('question.options.map(opt => ('))
  assert.ok(main.includes('onAnswer(question.id, opt)'))
  assert.ok(!main.includes('onAnswer(question.id, opt.trim())'))
  assert.ok(!main.includes('onAnswer(question.id, opt.slice'))
})

test('T-23/R-22 CSS: structured Markdown hierarchy uses existing tokens only (no literal font-size/raw colors/new glass), long options & composer buttons wrap (white-space normal + overflow-wrap anywhere), focus-visible retained', () => {
  for (const marker of [
    '.cw-msg-bubble.cw-md {',
    'white-space: normal;',
    'font-size: var(--cw-fs-body);',
    '.cw-md-p { margin: 0 0 8px;',
    '.cw-md-heading {',
    '.cw-md-h1 { font-size: var(--cw-fs-page);',
    '.cw-md-h2 { font-size: var(--cw-fs-section);',
    '.cw-md-h3 { font-size: var(--cw-fs-card);',
    '.cw-md-strong {',
    '.cw-md-em {',
    '.cw-md-strike {',
    '.cw-md-code {',
    'font-family: var(--cw-font-mono); font-size: var(--cw-fs-secondary);',
    '.cw-md-link { color: var(--cw-accent);',
    '.cw-md-link:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px;',
    '.cw-md-link-blocked {',
    '.cw-md-list { margin: 4px 0 8px; padding-left: 20px;',
    '.cw-md-li::marker { color: var(--cw-text-2); }',
    '.cw-md-codeblock {',
    'background: var(--cw-canvas);',
    '.cw-md-code-lang {',
    '.cw-md-pre { margin: 0; padding: 8px 10px; max-width: 100%; overflow-x: hidden;',
    'white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word;',
    '.cw-md-quote {',
    'border-left: 3px solid color-mix(in srgb, var(--cw-text-2) 55%, transparent);',
    '.cw-md-hr {',
    '.cw-md-table-wrap {',
    '.cw-md-table {',
    '.cw-md-table th {',
    '.cw-md-table td {',
    '.cw-question-options { display: flex; flex-wrap: wrap; gap: 6px; align-items: stretch; min-width: 0; max-width: 100%; }',
    '.cw-question-option {',
    'flex: 0 1 auto; min-width: 0; max-width: 100%;',
    'white-space: normal; overflow-wrap: anywhere; word-break: break-word;',
    '.cw-question-option:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }',
    '.cw-composer-suggestions button, .cw-composer-suggestions .cw-btn,',
    '.cw-composer-tools button, .cw-composer-tools .cw-btn {',
    'max-width: 100%; min-width: 0; height: auto;',
    '.cw-composer-suggestions button:focus-visible, .cw-composer-tools button:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }',
  ]) assert.ok(styles.includes(marker), `T-23 CSS marker missing: ${marker}`)

  const t23 = styles.slice(styles.indexOf('T-23/R-22 steward chat readability'))
  assert.ok(t23.length > 2000, 'T-23 CSS block must exist')
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(t23), 'T-23 CSS must not contain raw hex colors')
  assert.ok(!/rgba?\(/.test(t23), 'T-23 CSS must not contain raw rgb()/rgba() colors')
  assert.ok(!t23.includes('backdrop-filter'), 'T-23 must not add glass surfaces')
  assert.equal(styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:')).length, 3, 'glass budget must stay 3')
  assert.ok([...t23.matchAll(/font-size:\s*([^;]+)/g)].every(m => m[1].trim().startsWith('var(--cw-fs-')), 'T-23 font sizes must all come from var(--cw-fs-*) tokens')
  assert.ok(!/transition:[^;]*\b[3-9]\d\dms/.test(t23), 'T-23 transitions must stay short (<=200ms)')
  // existing dock bubble CSS markers stay (T-39 tests rely on them)
  assert.ok(styles.includes('.cw-msg-bubble {'))
  assert.ok(styles.includes('.cw-msg.user .cw-msg-bubble {'))
  assert.ok(styles.includes('.cw-msg.assistant .cw-msg-bubble {'))
  // contrast (WCAG 2.1) for the new text/background pairs on the warm-graphite tokens
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  const lum = rgb => {
    const f = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
  }
  const ratio = (a, b) => { const l1 = lum(hex(a)), l2 = lum(hex(b)); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) }
  for (const [fg, bg, label] of [
    ['#F4F1EB', '#181B22', 'report body (text-1 on surface-2)'],
    ['#F4F1EB', '#12141A', 'inline code / code block (text-1 on surface-1/canvas)'],
    ['#B7B3A9', '#15171c', 'quote text (text-2 on surface-1 mix)'],
    ['#FF6B3D', '#181B22', 'links (accent on surface-2)'],
    ['#F4F1EB', '#20242D', 'table header (text-1 on surface-3)'],
    ['#F4F1EB', '#0B0C10', 'code block text (text-1 on canvas)'],
  ]) assert.ok(ratio(fg, bg) >= 4.5, `${label} must pass AA: ${ratio(fg, bg).toFixed(2)}`)
  for (const token of ['--cw-fs-body', '--cw-fs-page', '--cw-fs-section', '--cw-fs-card', '--cw-fs-secondary', '--cw-fs-meta', '--cw-font-mono', '--cw-canvas', '--cw-surface-1', '--cw-surface-2', '--cw-surface-3', '--cw-text-1', '--cw-text-2', '--cw-accent', '--cw-focus', '--cw-line-strong']) {
    assert.ok(tokens.includes(token), `token ${token} must be defined`)
    assert.ok(t23.includes(token), `T-23 should rely on ${token}`)
  }
})
