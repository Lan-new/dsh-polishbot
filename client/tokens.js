/**
 * R-12 / T-36 — "Warm Graphite Studio" (Direction A) design tokens.
 *
 * Single source of truth for the workbench plugin's visual language.
 * - `TOKENS` is importable from client modules (identity, roster, plan UI, ...).
 * - `TOKEN_CSS` is embedded by client/styles.js inside the `.cw-root` scope.
 *
 * Values follow docs/团队化工作台UI重设计方案-T33.md §5 and the T-34 A preview.
 * Nothing here touches DSH native pages, global selectors or host theme variables.
 */
export const TOKENS = {
  color: {
    // soft black canvas + three surface steps + hairlines
    canvas: '#0B0C10',
    surface1: '#12141A',
    surface2: '#181B22',
    surface3: '#20242D',
    line: 'rgba(255,255,255,.08)',
    lineStrong: 'rgba(255,255,255,.16)',
    // warm ivory text ramp
    text1: '#F4F1EB',
    text2: '#B7B3A9',
    text3: '#8A857C',
    textInverse: '#17130F',
    // single action accent: only "it is your turn to decide" + focus
    accent: '#FF6B3D',
    accentHover: '#FF835E',
    accentInk: '#170C07',
    focus: '#FF6B3D',
    // semantic states
    success: '#3DBB7D',
    warn: '#E5B45B',
    danger: '#E5484D',
    dangerText: '#F06A6F', // accessible small-text variant of danger on dark surfaces
    muted: '#8A8F98',
    // scrims / selection
    scrim: 'rgba(5,6,8,.72)',
    lightboxScrim: 'rgba(0,0,0,.86)',
    selection: 'rgba(255,107,61,.35)',
  },
  identity: {
    steward: '#CBB38B',
    bx1: '#4FB3A5',
    bx2: '#E18D8D',
    bx3: '#7F9CF5',
    bx4: '#A78BFA',
    fallback: '#8F9AAB',
  },
  priority: {
    P0: '#E5484D',
    P1: '#E5B45B',
    P2: '#7F9CF5',
    P3: '#8A8F98',
  },
  // Client-side derived member statuses (T-33 §3.4). "working" falls back to the
  // member identity color in member components; other states are semantic.
  status: {
    idle: '#8A8F98',
    working: '#4FB3A5',
    review: '#E5B45B',
    pending: '#FF6B3D',
    blocked: '#E5484D',
    paused: '#8A8F98',
    offline: '#8A8F98',
  },
  font: {
    sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    display: '"Inter Tight", "SF Pro Display", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    editorial: '"Songti SC", "Noto Serif SC", "Source Han Serif SC", SimSun, Georgia, serif',
  },
  type: {
    display: { size: '28px', lineHeight: '34px', weight: 700, tracking: '-0.03em' },
    page: { size: '20px', lineHeight: '28px', weight: 600, tracking: '-0.02em' },
    section: { size: '15px', lineHeight: '22px', weight: 600, tracking: '-0.015em' },
    card: { size: '13px', lineHeight: '19px', weight: 600, tracking: '-0.01em' },
    body: { size: '13px', lineHeight: '20px', weight: 400, tracking: '0' },
    secondary: { size: '12px', lineHeight: '18px', weight: 400, tracking: '0' },
    meta: { size: '11px', lineHeight: '16px', weight: 500, tracking: '0.02em' },
    mono: { size: '11px', lineHeight: '16px', weight: 500, tracking: '0' },
    kpi: { size: '24px', lineHeight: '28px', weight: 600, tracking: '-0.02em' },
    button: { size: '12px', lineHeight: '16px', weight: 600, tracking: '0' },
    icon: { size: '15px', lineHeight: '1', weight: 400, tracking: '0' },
  },
  space: {
    1: '4px', 2: '8px', 3: '12px', 4: '16px', 5: '20px', 6: '24px', 8: '32px', 12: '48px',
  },
  radius: {
    s: '6px', control: '8px', m: '10px', l: '14px', pill: '999px', avatar: '12px', avatarLarge: '16px',
  },
  layout: {
    pagePad: '24px',
    sectionPad: '24px',
    cardPad: '16px',
    topbarH: '56px',
    tabbarH: '44px',
    dockW: '420px',
    dockMin: '376px',
    colW: '248px',
    avatarS: '24px',
    avatarM: '40px',
    avatarL: '56px',
    avatarXL: '64px',
    modalW: '720px',
    modalWNarrow: '480px',
    settingsNavW: '200px',
    contentMax: '880px',
  },
  motion: {
    fast: '120ms',
    base: '160ms',
    panel: '200ms',
    ease: 'cubic-bezier(.2,.7,.2,1)',
  },
  breakpoints: {
    wide: 1280, // >=1280: 420 dock, 3-col Bento
    medium: 960, // 960-1279: 376 dock, 2-col Bento
    compact: 920, // <=920: dock drawer / board full width
    mobile: 600, // <=600: single column
  },
  shadow: {
    overlay: '0 16px 48px rgba(0,0,0,.48)',
    card: '0 1px 0 rgba(255,255,255,.03) inset',
  },
  glow: 'radial-gradient(720px 300px at 88% -10%, rgba(255,107,61,.06), transparent 68%), radial-gradient(520px 260px at 8% 110%, rgba(203,179,139,.04), transparent 70%)',
}

export const FONT_STACKS = TOKENS.font

/** CSS custom properties exposed on every `.cw-root` (and only there). */
export const CSS_VARIABLES = Object.freeze({
  // color — surfaces / lines
  '--cw-canvas': TOKENS.color.canvas,
  '--cw-surface-1': TOKENS.color.surface1,
  '--cw-surface-2': TOKENS.color.surface2,
  '--cw-surface-3': TOKENS.color.surface3,
  '--cw-line': TOKENS.color.line,
  '--cw-line-strong': TOKENS.color.lineStrong,
  // color — text
  '--cw-text-1': TOKENS.color.text1,
  '--cw-text-2': TOKENS.color.text2,
  '--cw-text-3': TOKENS.color.text3,
  '--cw-text-inverse': TOKENS.color.textInverse,
  // color — single action accent + focus
  '--cw-accent': TOKENS.color.accent,
  '--cw-accent-hover': TOKENS.color.accentHover,
  '--cw-accent-ink': TOKENS.color.accentInk,
  '--cw-focus': TOKENS.color.focus,
  // color — semantic states
  '--cw-success': TOKENS.color.success,
  '--cw-warn': TOKENS.color.warn,
  '--cw-danger': TOKENS.color.danger,
  '--cw-danger-text': TOKENS.color.dangerText,
  '--cw-muted': TOKENS.color.muted,
  // color — identity
  '--cw-id-steward': TOKENS.identity.steward,
  '--cw-id-bx1': TOKENS.identity.bx1,
  '--cw-id-bx2': TOKENS.identity.bx2,
  '--cw-id-bx3': TOKENS.identity.bx3,
  '--cw-id-bx4': TOKENS.identity.bx4,
  '--cw-id-fallback': TOKENS.identity.fallback,
  // color — priorities
  '--cw-p0': TOKENS.priority.P0,
  '--cw-p1': TOKENS.priority.P1,
  '--cw-p2': TOKENS.priority.P2,
  '--cw-p3': TOKENS.priority.P3,
  // color — statuses (derived on the client; no new backend state machine)
  '--cw-status-idle': TOKENS.status.idle,
  '--cw-status-working': TOKENS.status.working,
  '--cw-status-review': TOKENS.status.review,
  '--cw-status-pending': TOKENS.status.pending,
  '--cw-status-blocked': TOKENS.status.blocked,
  '--cw-status-paused': TOKENS.status.paused,
  '--cw-status-offline': TOKENS.status.offline,
  // atmosphere / overlays
  '--cw-canvas-glow': TOKENS.glow,
  '--cw-scrim': TOKENS.color.scrim,
  '--cw-lightbox-scrim': TOKENS.color.lightboxScrim,
  '--cw-selection': TOKENS.color.selection,
  '--cw-shadow-overlay': TOKENS.shadow.overlay,
  '--cw-shadow-card': TOKENS.shadow.card,
  // typography
  '--cw-font-sans': TOKENS.font.sans,
  '--cw-font-display': TOKENS.font.display,
  '--cw-font-mono': TOKENS.font.mono,
  '--cw-font-editorial': TOKENS.font.editorial,
  '--cw-fs-display': TOKENS.type.display.size,
  '--cw-lh-display': TOKENS.type.display.lineHeight,
  '--cw-fw-display': TOKENS.type.display.weight,
  '--cw-tracking-display': TOKENS.type.display.tracking,
  '--cw-fs-page': TOKENS.type.page.size,
  '--cw-lh-page': TOKENS.type.page.lineHeight,
  '--cw-fw-page': TOKENS.type.page.weight,
  '--cw-tracking-page': TOKENS.type.page.tracking,
  '--cw-fs-section': TOKENS.type.section.size,
  '--cw-lh-section': TOKENS.type.section.lineHeight,
  '--cw-fw-section': TOKENS.type.section.weight,
  '--cw-tracking-section': TOKENS.type.section.tracking,
  '--cw-fs-card': TOKENS.type.card.size,
  '--cw-lh-card': TOKENS.type.card.lineHeight,
  '--cw-fw-card': TOKENS.type.card.weight,
  '--cw-tracking-card': TOKENS.type.card.tracking,
  '--cw-fs-body': TOKENS.type.body.size,
  '--cw-lh-body': TOKENS.type.body.lineHeight,
  '--cw-fw-body': TOKENS.type.body.weight,
  '--cw-tracking-body': TOKENS.type.body.tracking,
  '--cw-fs-secondary': TOKENS.type.secondary.size,
  '--cw-lh-secondary': TOKENS.type.secondary.lineHeight,
  '--cw-fw-secondary': TOKENS.type.secondary.weight,
  '--cw-fs-meta': TOKENS.type.meta.size,
  '--cw-lh-meta': TOKENS.type.meta.lineHeight,
  '--cw-fw-meta': TOKENS.type.meta.weight,
  '--cw-tracking-meta': TOKENS.type.meta.tracking,
  '--cw-fs-mono': TOKENS.type.mono.size,
  '--cw-lh-mono': TOKENS.type.mono.lineHeight,
  '--cw-fw-mono': TOKENS.type.mono.weight,
  '--cw-fs-kpi': TOKENS.type.kpi.size,
  '--cw-lh-kpi': TOKENS.type.kpi.lineHeight,
  '--cw-fw-kpi': TOKENS.type.kpi.weight,
  '--cw-tracking-kpi': TOKENS.type.kpi.tracking,
  '--cw-fs-btn': TOKENS.type.button.size,
  '--cw-lh-btn': TOKENS.type.button.lineHeight,
  '--cw-fw-btn': TOKENS.type.button.weight,
  '--cw-fs-icon': TOKENS.type.icon.size,
  // spacing / radius / sizes
  '--cw-sp-1': TOKENS.space[1],
  '--cw-sp-2': TOKENS.space[2],
  '--cw-sp-3': TOKENS.space[3],
  '--cw-sp-4': TOKENS.space[4],
  '--cw-sp-5': TOKENS.space[5],
  '--cw-sp-6': TOKENS.space[6],
  '--cw-sp-8': TOKENS.space[8],
  '--cw-sp-12': TOKENS.space[12],
  '--cw-radius-s': TOKENS.radius.s,
  '--cw-radius-control': TOKENS.radius.control,
  '--cw-radius-m': TOKENS.radius.m,
  '--cw-radius-l': TOKENS.radius.l,
  '--cw-radius-pill': TOKENS.radius.pill,
  '--cw-radius-avatar': TOKENS.radius.avatar,
  '--cw-radius-avatar-lg': TOKENS.radius.avatarLarge,
  '--cw-page-pad': TOKENS.layout.pagePad,
  '--cw-section-pad': TOKENS.layout.sectionPad,
  '--cw-card-pad': TOKENS.layout.cardPad,
  '--cw-topbar-h': TOKENS.layout.topbarH,
  '--cw-tabbar-h': TOKENS.layout.tabbarH,
  '--cw-dock-w': TOKENS.layout.dockW,
  '--cw-dock-min': TOKENS.layout.dockMin,
  '--cw-col-w': TOKENS.layout.colW,
  '--cw-avatar-s': TOKENS.layout.avatarS,
  '--cw-avatar-m': TOKENS.layout.avatarM,
  '--cw-avatar-l': TOKENS.layout.avatarL,
  '--cw-avatar-xl': TOKENS.layout.avatarXL,
  '--cw-modal-w': TOKENS.layout.modalW,
  '--cw-modal-w-narrow': TOKENS.layout.modalWNarrow,
  '--cw-settings-nav-w': TOKENS.layout.settingsNavW,
  '--cw-content-max': TOKENS.layout.contentMax,
  // motion
  '--cw-dur-fast': TOKENS.motion.fast,
  '--cw-dur-base': TOKENS.motion.base,
  '--cw-dur-panel': TOKENS.motion.panel,
  '--cw-ease': TOKENS.motion.ease,
})

/**
 * Plugin root token block, embedded by client/styles.js.
 * `.cw-overlay` is the plugin's separate overlay host (outside the workbench
 * panel) and needs the same tokens for R-5 reminder cards.
 */
export const TOKEN_CSS = `.cw-root, .cw-overlay {
${Object.entries(CSS_VARIABLES).map(([name, value]) => `  ${name}: ${value};`).join('\n')}
}`
