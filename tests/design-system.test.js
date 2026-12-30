import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { TOKENS, TOKEN_CSS, CSS_VARIABLES } from '../client/tokens.js'
import { CSS } from '../client/styles.js'

const stylesSource = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')
const mainSource = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')

function rgb(hex) {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? value.split('').map(c => c + c).join('') : value
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255)
}
function luminance(hex) {
  const [r, g, b] = rgb(hex).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
  const l1 = luminance(a)
  const l2 = luminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

test('T-36 tokens: Direction A values match T-33 §5 / T-34 A preview', () => {
  const c = TOKENS.color
  assert.equal(c.canvas, '#0B0C10')
  assert.equal(c.surface1, '#12141A')
  assert.equal(c.surface2, '#181B22')
  assert.equal(c.surface3, '#20242D')
  assert.equal(c.line, 'rgba(255,255,255,.08)')
  assert.equal(c.lineStrong, 'rgba(255,255,255,.16)')
  assert.equal(c.text1, '#F4F1EB')
  assert.equal(c.text2, '#B7B3A9')
  assert.equal(c.text3, '#8A857C')
  assert.equal(c.textInverse, '#17130F')
  assert.equal(c.accent, '#FF6B3D')
  assert.equal(c.accentHover, '#FF835E')
  assert.equal(c.accentInk, '#170C07')
  assert.equal(c.focus, '#FF6B3D')
  assert.equal(c.success, '#3DBB7D')
  assert.equal(c.warn, '#E5B45B')
  assert.equal(c.danger, '#E5484D')
  assert.equal(c.muted, '#8A8F98')
  assert.equal(c.scrim, 'rgba(5,6,8,.72)')

  assert.deepEqual(TOKENS.identity, {
    steward: '#CBB38B', bx1: '#4FB3A5', bx2: '#E18D8D', bx3: '#7F9CF5', bx4: '#A78BFA', fallback: '#8F9AAB',
  })
  assert.deepEqual(TOKENS.priority, { P0: '#E5484D', P1: '#E5B45B', P2: '#7F9CF5', P3: '#8A8F98' })

  // Six member states + offline fallback are first-class tokens.
  assert.equal(TOKENS.status.idle, '#8A8F98')
  assert.equal(TOKENS.status.working, '#4FB3A5')
  assert.equal(TOKENS.status.review, '#E5B45B')
  assert.equal(TOKENS.status.pending, '#FF6B3D')
  assert.equal(TOKENS.status.blocked, '#E5484D')
  assert.equal(TOKENS.status.paused, '#8A8F98')
  assert.equal(TOKENS.status.offline, '#8A8F98')

  assert.equal(TOKENS.font.sans, '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif')
  assert.match(TOKENS.font.display, /Inter Tight/)
  assert.match(TOKENS.font.mono, /ui-monospace/)
  assert.match(TOKENS.font.editorial, /Songti SC/)
  assert.deepEqual(TOKENS.type.display, { size: '28px', lineHeight: '34px', weight: 700, tracking: '-0.03em' })
  assert.deepEqual(TOKENS.type.page, { size: '20px', lineHeight: '28px', weight: 600, tracking: '-0.02em' })
  assert.deepEqual(TOKENS.type.section, { size: '15px', lineHeight: '22px', weight: 600, tracking: '-0.015em' })
  assert.deepEqual(TOKENS.type.card, { size: '13px', lineHeight: '19px', weight: 600, tracking: '-0.01em' })
  assert.deepEqual(TOKENS.type.body, { size: '13px', lineHeight: '20px', weight: 400, tracking: '0' })
  assert.deepEqual(TOKENS.type.secondary, { size: '12px', lineHeight: '18px', weight: 400, tracking: '0' })
  assert.deepEqual(TOKENS.type.meta, { size: '11px', lineHeight: '16px', weight: 500, tracking: '0.02em' })
  assert.deepEqual(TOKENS.type.mono, { size: '11px', lineHeight: '16px', weight: 500, tracking: '0' })
  assert.deepEqual(TOKENS.type.kpi, { size: '24px', lineHeight: '28px', weight: 600, tracking: '-0.02em' })
  assert.deepEqual(TOKENS.type.button, { size: '12px', lineHeight: '16px', weight: 600, tracking: '0' })

  assert.deepEqual(TOKENS.space, { 1: '4px', 2: '8px', 3: '12px', 4: '16px', 5: '20px', 6: '24px', 8: '32px', 12: '48px' })
  assert.deepEqual(TOKENS.radius, { s: '6px', control: '8px', m: '10px', l: '14px', pill: '999px', avatar: '12px', avatarLarge: '16px' })
  assert.equal(TOKENS.layout.topbarH, '56px')
  assert.equal(TOKENS.layout.tabbarH, '44px')
  assert.equal(TOKENS.layout.dockW, '420px')
  assert.equal(TOKENS.layout.dockMin, '376px')
  assert.equal(TOKENS.layout.colW, '248px')
  assert.equal(TOKENS.layout.modalW, '720px')
  assert.equal(TOKENS.layout.modalWNarrow, '480px')
  assert.equal(TOKENS.layout.contentMax, '880px')
  assert.equal(TOKENS.layout.settingsNavW, '200px')
  assert.equal(TOKENS.layout.pagePad, '24px')
  assert.deepEqual(TOKENS.motion, { fast: '120ms', base: '160ms', panel: '200ms', ease: 'cubic-bezier(.2,.7,.2,1)' })
  assert.deepEqual(TOKENS.breakpoints, { wide: 1280, medium: 960, compact: 920, mobile: 600 })
  assert.equal(TOKENS.shadow.overlay, '0 16px 48px rgba(0,0,0,.48)')
  assert.match(TOKENS.glow, /radial-gradient\(720px 300px/)
})

test('T-36 tokens: centralized CSS variables are emitted on .cw-root and reusable from JS', () => {
  assert.match(TOKEN_CSS, /^\.cw-root, \.cw-overlay \{/)
  for (const [name, value] of Object.entries(CSS_VARIABLES)) {
    assert.ok(TOKEN_CSS.includes(`  ${name}: ${value};`), `TOKEN_CSS missing ${name}`)
    assert.ok(CSS.includes(`  ${name}: ${value};`), `CSS missing ${name}`)
  }
  // JS modules can use the same values without duplicating them.
  assert.equal(CSS_VARIABLES['--cw-id-bx3'], TOKENS.identity.bx3)
  assert.equal(CSS_VARIABLES['--cw-status-pending'], TOKENS.status.pending)
  assert.equal(CSS_VARIABLES['--cw-p2'], TOKENS.priority.P2)
  assert.equal(CSS_VARIABLES['--cw-dock-min'], '376px')
  assert.equal(CSS_VARIABLES['--cw-dur-base'], '160ms')
  assert.ok(TOKEN_CSS.includes('--cw-status-working: #4FB3A5;'))
  assert.ok(TOKEN_CSS.includes('--cw-p0: #E5484D;'))
})

test('T-36 styles: legacy blue primary / DSH fallbacks and literal font sizes are gone; no global selectors', () => {
  for (const legacy of ['#2f6fed', '#3b7bf5', '#3b82f6', '#2e9e5b', '#c98a12', '#d64545', '#d64646']) {
    assert.ok(!stylesSource.toLowerCase().includes(legacy), `styles.js still has legacy color ${legacy}`)
    assert.ok(!mainSource.toLowerCase().includes(legacy), `main.jsx still has legacy color ${legacy}`)
  }
  assert.ok(!stylesSource.includes('--dsw-alias'), 'styles.js must not depend on DSH theme aliases')
  assert.ok(!mainSource.includes('--dsw-alias'), 'main.jsx inline styles must not depend on DSH theme aliases')
  const fontSizes = [...stylesSource.matchAll(/font-size:\s*([^;]+);/g)].map(m => m[1].trim())
  assert.ok(fontSizes.length > 20, 'expected tokenized font-size declarations')
  assert.ok(fontSizes.every(value => value.startsWith('var(--cw-fs-')), `styles.js has literal font-size: ${fontSizes.filter(v => !v.startsWith('var(--cw-fs-')).join(', ')}`)
  assert.ok(!/fontSize\s*:/.test(mainSource), 'main.jsx has inline fontSize (use token/class instead)')
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(stylesSource), 'styles.js has a literal hex color (use --cw-* tokens)')
  assert.ok(!/rgba?\(/.test(stylesSource), 'styles.js has a literal rgb(a) color (use --cw-* tokens)')

  // Every rule in the plugin CSS lives under a .cw-* selector (or @media/keyframes wrapping one).
  assert.ok(!/(^|[\s,}])(body|html|:root)(?=[\s,{.:#\[])/m.test(CSS), 'CSS must not target DSH/global page selectors')
  assert.ok(CSS.includes('var(--dsh-frame-top-clearance, 0px)'), 'host top-clearance layout var should be preserved')
  assert.ok(stylesSource.includes('.cw-root'))
  for (const selector of ['.cw-box-card', '.cw-approval-banner', '.cw-card', '.cw-input', '.cw-btn', '.cw-tag', '.cw-dialog', '.cw-plan']) {
    assert.ok(stylesSource.includes(selector), `styles.js missing existing selector ${selector}`)
  }
})

test('T-36 base components: buttons / chips / cards / inputs / modal / toast / tooltip use A tokens', () => {
  const must = [
    '.cw-btn', '.cw-btn-primary', '.cw-btn-accent', '.cw-btn-danger', '.cw-btn-ghost', '.cw-btn-sm',
    '.cw-chip', '.cw-chip.ok', '.cw-chip.warn', '.cw-chip.danger', '.cw-chip.accent',
    '.cw-card', '.cw-tag', '.cw-prio.P0', '.cw-prio.P1', '.cw-prio.P2', '.cw-prio.P3',
    '.cw-input', '.cw-select', '.cw-textarea', '.cw-modal', '.cw-modal.narrow', '.cw-toast', '.cw-toast-card',
    '.cw-tooltip', '.cw-approval-banner', '.cw-plan-question', '.cw-section-danger', '.cw-row-divider', '.cw-preview-image',
  ]
  for (const selector of must) assert.ok(CSS.includes(selector), `CSS missing base component selector ${selector}`)

  assert.match(stylesSource, /\.cw-btn-primary\s*\{[^}]*background:\s*var\(--cw-text-1\)[^}]*color:\s*var\(--cw-text-inverse\)/s)
  assert.match(stylesSource, /\.cw-btn-accent\s*\{[^}]*background:\s*var\(--cw-accent\)[^}]*color:\s*var\(--cw-accent-ink\)/s)
  assert.match(stylesSource, /\.cw-btn-danger\s*\{[^}]*color:\s*var\(--cw-danger-text\)/s)
  assert.match(stylesSource, /\.cw-approval-banner\s*\{[^}]*border-left:\s*3px solid var\(--cw-accent\)/s)

  const prios = {}
  for (const p of ['P0', 'P1', 'P2', 'P3']) {
    const m = stylesSource.match(new RegExp(`\\.cw-prio\\.${p}\\s*\\{[^}]*?color:\\s*([^;]+);`))
    assert.ok(m, `missing .cw-prio.${p} color`)
    prios[p] = m[1].trim()
    assert.equal(prios[p], `var(--cw-${p.toLowerCase()})`)
  }
  assert.equal(new Set(Object.values(prios)).size, 4, 'P0–P3 must resolve to four distinct tokens')
  assert.match(stylesSource, /\.cw-plan-l2 \.cw-prio\s*\{[^}]*font-weight:\s*700/)
  assert.match(stylesSource, /\.cw-plan-l2-tag\s*\{[^}]*border-radius:\s*999px/)

  // Glass is only used for hierarchy: topbar, modal, global overlay card (<=3 places).
  const glass = stylesSource.match(/^\s*backdrop-filter:/gm) || []
  assert.equal(glass.length, 3, `expected 3 backdrop-filter usage places, got ${glass.length}`)
  assert.match(stylesSource, /\.cw-top\s*\{[^}]*backdrop-filter:/s)
  assert.match(stylesSource, /\.cw-modal\s*\{[^}]*backdrop-filter:/s)
  assert.match(stylesSource, /\.cw-toast-card\s*\{[^}]*backdrop-filter:/s)
  assert.ok(!/\.cw-dialog\s*\{[^}]*backdrop-filter:/s.test(stylesSource), 'content dock must stay opaque')
  assert.ok(!/\.cw-card\s*\{[^}]*backdrop-filter:/s.test(stylesSource), 'content cards must stay opaque')

  // Focus-visible is global inside .cw-root (2px accent ring + 2px offset) and reduced motion is handled.
  assert.match(CSS, /\.cw-root :where\(button, a, input, select, textarea, \[tabindex\]\):focus-visible,\s*\.cw-overlay :where\(button, a, input, select, textarea, \[tabindex\]\):focus-visible\s*\{[^}]*outline:\s*2px solid var\(--cw-focus\)[^}]*outline-offset:\s*2px/s)
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.cw-root \*[\s\S]*?animation:\s*none !important[\s\S]*?transition-duration:\s*\.01ms !important/s)
  for (const ms of [TOKENS.motion.fast, TOKENS.motion.base, TOKENS.motion.panel]) {
    assert.ok(Number.parseInt(ms, 10) <= 200, `motion token ${ms} exceeds 200ms`)
  }
})

test('T-36 accessibility: key text/surface contrast meets T-33 targets', () => {
  const c = TOKENS.color
  const pairs = [
    ['text-1 on canvas', c.text1, c.canvas, 10],
    ['text-1 on surface-1', c.text1, c.surface1, 10],
    ['text-1 on surface-2', c.text1, c.surface2, 10],
    ['text-2 on surface-1', c.text2, c.surface1, 7],
    ['text-2 on surface-2', c.text2, c.surface2, 7],
    ['text-3 on canvas', c.text3, c.canvas, 4.5],
    ['text-3 on surface-1', c.text3, c.surface1, 4.5],
    ['text-3 on surface-2', c.text3, c.surface2, 4.5],
    ['accent on surface-1', c.accent, c.surface1, 4.5],
    ['accent on surface-2', c.accent, c.surface2, 4.5],
    ['success on surface-2', c.success, c.surface2, 4.5],
    ['warn on surface-2', c.warn, c.surface2, 4.5],
    ['danger-text on surface-1', c.dangerText, c.surface1, 4.5],
    ['danger-text on surface-2', c.dangerText, c.surface2, 4.5],
    ['danger-text on surface-3', c.dangerText, c.surface3, 4.5],
    ['accent-ink on accent', c.accentInk, c.accent, 4.5],
    ['text-inverse on text-1', c.textInverse, c.text1, 10],
  ]
  for (const [name, fg, bg, min] of pairs) {
    const ratio = contrast(fg, bg)
    assert.ok(ratio >= min, `${name}: contrast ${ratio.toFixed(2)} < ${min}`)
  }
  // Danger token itself is for indicators/borders; small danger text uses the accessible derived token.
  assert.ok(contrast(c.dangerText, c.surface2) > contrast(c.danger, c.surface2))
})
