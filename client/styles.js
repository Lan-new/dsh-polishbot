/**
 * Component-local styles for the AI collaboration workbench panel.
 *
 * R-12 / T-36: "Warm Graphite Studio" (Direction A) tokens + base components.
 * - All design values live in client/tokens.js (single source of truth).
 * - Every selector is scoped to `.cw-*`; no DSH global/page styles are changed.
 * - Existing layout classes/behaviour are preserved (T-38..T-40 refine layout).
 */
import { TOKEN_CSS } from './tokens.js'

// Convenience re-exports for client modules that already import styles.js.
export { TOKENS, CSS_VARIABLES, FONT_STACKS } from './tokens.js'

export const CSS = `
${TOKEN_CSS}

.cw-root {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--cw-canvas-glow), var(--cw-canvas);
  color: var(--cw-text-1);
  font-family: var(--cw-font-sans);
  font-size: var(--cw-fs-body);
  font-weight: var(--cw-fw-body);
  line-height: var(--cw-lh-body);
  color-scheme: dark;
  accent-color: var(--cw-accent);
  caret-color: var(--cw-accent);
  padding-top: var(--dsh-frame-top-clearance, 0px);
  box-sizing: border-box;
  overflow: hidden;
}
.cw-root *, .cw-root *::before, .cw-root *::after,
.cw-overlay, .cw-overlay * { box-sizing: border-box; }
.cw-root ::selection { background: var(--cw-selection); color: var(--cw-text-1); }
.cw-root :where(button, a, input, select, textarea, [tabindex]):focus-visible,
.cw-overlay :where(button, a, input, select, textarea, [tabindex]):focus-visible {
  outline: 2px solid var(--cw-focus);
  outline-offset: 2px;
}
.cw-root button, .cw-root input, .cw-root select, .cw-root textarea { font-family: inherit; }

/* ------------------------------------------------------------------ atoms */
.cw-top {
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-sp-2);
  padding: var(--cw-sp-2) var(--cw-sp-4);
  border-bottom: 1px solid var(--cw-line);
  background: color-mix(in srgb, var(--cw-canvas) 78%, transparent);
  -webkit-backdrop-filter: blur(16px);
  backdrop-filter: blur(16px);
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--cw-text-1) 4%, transparent);
  flex: 0 0 auto;
  position: relative;
  z-index: 20;
}
.cw-brand {
  font-size: var(--cw-fs-section);
  line-height: var(--cw-lh-section);
  font-weight: var(--cw-fw-section);
  letter-spacing: -0.015em;
  color: var(--cw-text-1);
  margin-right: var(--cw-sp-1);
}
.cw-spacer { flex: 1 1 auto; }
.cw-row { display: flex; gap: var(--cw-sp-2); align-items: center; flex-wrap: wrap; }
.cw-row > .cw-input, .cw-row > .cw-select { flex: 1 1 90px; }
.cw-row-divider { padding: var(--cw-sp-1) 0; border-top: 1px dashed var(--cw-line); }
.cw-grow { flex: 1 1 auto; min-width: 0; }
.cw-actions { display: flex; flex-wrap: wrap; gap: var(--cw-sp-2); align-items: center; }
.cw-mono {
  font-family: var(--cw-font-mono);
  font-size: var(--cw-fs-mono);
  line-height: var(--cw-lh-mono);
  font-weight: var(--cw-fw-mono);
  word-break: break-all;
  font-variant-numeric: tabular-nums;
}
.cw-hint {
  font-size: var(--cw-fs-meta);
  color: var(--cw-text-2);
  line-height: 1.55;
}
.cw-note {
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  color: var(--cw-text-2);
}
.cw-note.warn { color: var(--cw-warn); }
.cw-note.danger { color: var(--cw-danger-text); }
.cw-note.ok { color: var(--cw-success); }
.cw-loading {
  padding: var(--cw-sp-1) var(--cw-sp-4);
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  color: var(--cw-text-2);
}

/* ------------------------------------------------------------------ chips / buttons / inputs */
.cw-chip {
  display: inline-flex; align-items: center; gap: var(--cw-sp-1);
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-pill);
  padding: 2px 9px;
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  font-weight: var(--cw-fw-meta);
  color: var(--cw-text-2);
  background: color-mix(in srgb, var(--cw-surface-2) 72%, transparent);
  white-space: nowrap;
  transition: background var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease), color var(--cw-dur-fast) var(--cw-ease);
}
.cw-chip.ok {
  color: var(--cw-success);
  border-color: color-mix(in srgb, var(--cw-success) 45%, transparent);
}
.cw-chip.warn {
  color: var(--cw-warn);
  border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent);
}
.cw-chip.danger {
  color: var(--cw-danger-text);
  border-color: color-mix(in srgb, var(--cw-danger) 45%, transparent);
}
.cw-chip.accent {
  color: var(--cw-accent-ink);
  background: var(--cw-accent);
  border-color: var(--cw-accent);
  font-weight: 600;
}
.cw-chip.muted { opacity: .65; }

.cw-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: var(--cw-sp-1);
  border: 1px solid var(--cw-line-strong);
  background: transparent;
  color: var(--cw-text-1);
  border-radius: var(--cw-radius-control);
  padding: 6px 11px;
  font-size: var(--cw-fs-btn);
  line-height: var(--cw-lh-btn);
  font-weight: var(--cw-fw-btn);
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
  transition: background var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease), color var(--cw-dur-fast) var(--cw-ease), opacity var(--cw-dur-fast) var(--cw-ease), transform var(--cw-dur-fast) var(--cw-ease);
}
.cw-btn:hover {
  border-color: var(--cw-line-strong);
  background: var(--cw-surface-3);
  color: var(--cw-text-1);
}
.cw-btn:active { transform: translateY(1px); opacity: .94; }
.cw-btn:disabled { opacity: .3; cursor: not-allowed; transform: none; }
/* General primary action (new project / send / save): warm ivory inverse. */
.cw-btn-primary {
  background: var(--cw-text-1);
  border-color: var(--cw-text-1);
  color: var(--cw-text-inverse);
  font-weight: 600;
}
.cw-btn-primary:hover {
  background: var(--cw-text-2);
  border-color: var(--cw-text-2);
  color: var(--cw-text-inverse);
}
/* Decision accent: only "it is your turn to decide" primary actions. */
.cw-btn-accent {
  background: var(--cw-accent);
  border-color: var(--cw-accent);
  color: var(--cw-accent-ink);
  font-weight: 600;
}
.cw-btn-accent:hover {
  background: var(--cw-accent-hover);
  border-color: var(--cw-accent-hover);
  color: var(--cw-accent-ink);
}
.cw-btn-danger {
  color: var(--cw-danger-text);
  border-color: color-mix(in srgb, var(--cw-danger) 55%, transparent);
}
.cw-btn-danger:hover {
  background: color-mix(in srgb, var(--cw-danger) 12%, transparent);
  border-color: color-mix(in srgb, var(--cw-danger) 70%, transparent);
  color: var(--cw-danger-text);
}
.cw-btn-ghost { border-color: transparent; background: transparent; color: var(--cw-text-2); }
.cw-btn-ghost:hover { background: var(--cw-surface-2); color: var(--cw-text-1); }
.cw-btn-sm {
  padding: 4px 8px;
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  border-radius: var(--cw-radius-s);
}

.cw-input, .cw-select, .cw-textarea {
  background: var(--cw-surface-2);
  color: var(--cw-text-1);
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-control);
  padding: 7px 10px;
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  font-family: inherit;
  min-width: 0;
  outline: none;
  transition: border-color var(--cw-dur-fast) var(--cw-ease), background var(--cw-dur-fast) var(--cw-ease), box-shadow var(--cw-dur-fast) var(--cw-ease);
}
.cw-input::placeholder, .cw-textarea::placeholder { color: var(--cw-text-3); }
.cw-input:hover, .cw-select:hover, .cw-textarea:hover { border-color: var(--cw-line-strong); background: color-mix(in srgb, var(--cw-surface-2) 86%, var(--cw-surface-3)); }
.cw-input:focus-visible, .cw-select:focus-visible, .cw-textarea:focus-visible {
  border-color: var(--cw-line-strong);
  outline: 2px solid var(--cw-focus);
  outline-offset: 2px;
}
.cw-textarea { resize: vertical; line-height: 1.55; }
.cw-select option { color: var(--cw-text-inverse); background: var(--cw-text-1); }
.cw-select-sm { padding: 3px 6px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); height: auto; }
.cw-check {
  display: inline-flex; align-items: center; gap: var(--cw-sp-1);
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  cursor: pointer;
}

/* ------------------------------------------------------------------ tabs / banners */
.cw-tabs {
  display: flex; align-items: center; gap: var(--cw-sp-1);
  padding: var(--cw-sp-2) var(--cw-sp-4) 0;
  border-bottom: 1px solid var(--cw-line);
  flex: 0 0 auto;
}
.cw-tab {
  border: none; background: transparent; color: var(--cw-text-2);
  padding: 7px 12px 9px;
  font-size: var(--cw-fs-body);
  line-height: var(--cw-lh-body);
  font-family: inherit;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: color var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease);
}
.cw-tab:hover { color: var(--cw-text-1); }
.cw-tab.active {
  color: var(--cw-text-1);
  border-bottom-color: var(--cw-accent);
  font-weight: 600;
}
.cw-banner {
  margin: var(--cw-sp-2) var(--cw-sp-4) 0;
  padding: var(--cw-sp-2) 10px;
  border-radius: var(--cw-radius-m);
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  border: 1px solid var(--cw-line);
  background: var(--cw-surface-1);
  color: var(--cw-text-2);
}
.cw-banner.error {
  color: var(--cw-danger-text);
  border-color: color-mix(in srgb, var(--cw-danger) 45%, transparent);
  background: color-mix(in srgb, var(--cw-danger) 6%, var(--cw-surface-1));
}
.cw-banner.warn {
  color: var(--cw-warn);
  border-color: color-mix(in srgb, var(--cw-warn) 40%, transparent);
  background: color-mix(in srgb, var(--cw-warn) 6%, var(--cw-surface-1));
}
.cw-approval-banner {
  margin: var(--cw-sp-2) var(--cw-sp-4) 0;
  padding: var(--cw-sp-2) 10px;
  border-radius: var(--cw-radius-m);
  border: 1px solid color-mix(in srgb, var(--cw-accent) 42%, transparent);
  border-left: 3px solid var(--cw-accent);
  background: color-mix(in srgb, var(--cw-accent) 6%, var(--cw-surface-1));
  color: var(--cw-text-1);
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  flex: 0 0 auto;
}
.cw-approval-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-sp-2); color: var(--cw-accent); }
.cw-approval-icon { font-size: var(--cw-fs-icon); line-height: 1; }
.cw-approval-sub { color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-approval-list { display: flex; flex-direction: column; gap: var(--cw-sp-2); margin-top: 6px; }
.cw-approval-row {
  display: flex; align-items: center; gap: var(--cw-sp-2);
  padding: var(--cw-sp-2);
  border-radius: var(--cw-radius-control);
  background: color-mix(in srgb, var(--cw-surface-2) 72%, transparent);
  border: 1px solid var(--cw-line);
}
.cw-approval-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cw-approval-title { font-weight: 600; word-break: break-word; }
.cw-approval-project { font-weight: 400; color: var(--cw-text-2); }
.cw-approval-detail {
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  color: var(--cw-text-2);
  word-break: break-word;
  overflow-wrap: anywhere;
}
.cw-approval-card { border-left-color: var(--cw-accent); }
.cw-approval-card-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-weight: 600; word-break: break-word; color: var(--cw-accent); }
.cw-approval-card-detail {
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  word-break: break-word;
  overflow-wrap: anywhere;
  color: var(--cw-text-2);
}

/* ------------------------------------------------------------------ board / cards */
.cw-board-wrap { flex: 1 1 auto; min-height: 0; display: flex; overflow: hidden; }
.cw-main-col { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.cw-filters {
  display: flex; flex-wrap: wrap; gap: 6px; padding: var(--cw-sp-2) var(--cw-sp-4); align-items: center;
  border-bottom: 1px solid var(--cw-line); flex: 0 0 auto;
}
.cw-board {
  flex: 1 1 auto; min-height: 0; overflow: auto;
  display: flex; gap: 10px; padding: var(--cw-sp-3) var(--cw-sp-4) 20px; align-items: flex-start;
}
.cw-col {
  flex: 0 0 var(--cw-col-w);
  min-width: var(--cw-col-w);
  max-width: 280px;
  background: color-mix(in srgb, var(--cw-surface-1) 82%, transparent);
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-m);
  padding: var(--cw-sp-2);
  display: flex; flex-direction: column; gap: 6px;
}
.cw-col-head {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  padding: 2px 2px 4px;
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  font-weight: var(--cw-fw-meta);
  color: var(--cw-text-2);
}
.cw-col-count { font-weight: 400; font-variant-numeric: tabular-nums; color: var(--cw-text-3); }
.cw-card {
  background: var(--cw-surface-2);
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-m);
  padding: var(--cw-sp-3);
  cursor: pointer;
  display: flex; flex-direction: column; gap: 6px;
  text-align: left; color: inherit; font-family: inherit; width: 100%;
  box-shadow: var(--cw-shadow-card);
  transition: border-color var(--cw-dur-fast) var(--cw-ease), background var(--cw-dur-fast) var(--cw-ease), transform var(--cw-dur-fast) var(--cw-ease);
}
.cw-card:hover {
  border-color: var(--cw-line-strong);
  background: color-mix(in srgb, var(--cw-surface-2) 86%, var(--cw-surface-3));
  transform: translateY(-1px);
}
.cw-card.running { border-left: 2px solid var(--cw-status-working); }
.cw-card.review { border-left: 2px solid var(--cw-status-review); }
.cw-card.blocked { border-left: 2px solid var(--cw-status-blocked); }
.cw-card.done { opacity: .74; }
.cw-card-title {
  font-size: var(--cw-fs-card);
  line-height: var(--cw-lh-card);
  font-weight: var(--cw-fw-card);
  letter-spacing: var(--cw-tracking-card);
  word-break: break-word;
}
.cw-card-id { font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-text-3); font-family: var(--cw-font-mono); }
.cw-card-meta {
  display: flex; flex-wrap: wrap; gap: var(--cw-sp-1); align-items: center;
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  color: var(--cw-text-2);
}
.cw-tag {
  display: inline-flex; align-items: center;
  padding: 0 5px;
  border-radius: var(--cw-radius-s);
  background: var(--cw-surface-3);
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  color: var(--cw-text-2);
}
.cw-prio {
  font-weight: 700;
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  padding: 0 5px;
  border-radius: var(--cw-radius-s);
  border: 1px solid var(--cw-line);
  font-variant-numeric: tabular-nums;
}
.cw-prio.P0 { color: var(--cw-p0); border-color: color-mix(in srgb, var(--cw-p0) 55%, transparent); }
.cw-prio.P1 { color: var(--cw-p1); border-color: color-mix(in srgb, var(--cw-p1) 55%, transparent); }
.cw-prio.P2 { color: var(--cw-p2); border-color: color-mix(in srgb, var(--cw-p2) 55%, transparent); }
.cw-prio.P3 { color: var(--cw-p3); border-color: color-mix(in srgb, var(--cw-p3) 50%, transparent); }

/* ------------------------------------------------------------------ steward dock / chat */
.cw-dialog {
  flex: 0 0 var(--cw-dock-min);
  width: var(--cw-dock-min);
  max-width: 42%;
  border-left: 1px solid var(--cw-line);
  display: flex; flex-direction: column; min-height: 0;
  background: var(--cw-surface-1);
}
.cw-dialog.closed { flex: 0 0 36px; width: 36px; max-width: 36px; }
.cw-dialog-head {
  display: flex; align-items: center; gap: 6px;
  padding: var(--cw-sp-2) 10px;
  border-bottom: 1px solid var(--cw-line);
  flex: 0 0 auto;
  font-weight: 600;
  font-size: var(--cw-fs-card);
  line-height: var(--cw-lh-card);
}
.cw-dialog-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 10px; display: flex; flex-direction: column; gap: var(--cw-sp-2); }
.cw-msg {
  max-width: 92%; padding: 8px 10px;
  border-radius: var(--cw-radius-m);
  font-size: var(--cw-fs-secondary);
  line-height: 1.55;
  white-space: pre-wrap; word-break: break-word;
  border: 1px solid var(--cw-line);
}
.cw-msg.user { align-self: flex-end; background: var(--cw-surface-3); border-color: var(--cw-line-strong); }
.cw-msg.assistant { align-self: flex-start; background: color-mix(in srgb, var(--cw-surface-2) 78%, transparent); border-color: var(--cw-line); }
.cw-msg-role { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); margin-bottom: 2px; }
.cw-dialog-input { flex: 0 0 auto; border-top: 1px solid var(--cw-line); padding: 10px; display: flex; flex-direction: column; gap: 6px; }
.cw-dialog-empty { color: var(--cw-text-2); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); padding: 10px 2px; }
.cw-alert {
  border: 1px solid color-mix(in srgb, var(--cw-warn) 30%, transparent);
  background: color-mix(in srgb, var(--cw-warn) 7%, var(--cw-surface-2));
  border-radius: var(--cw-radius-m);
  padding: 8px 9px;
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  display: flex; flex-direction: column; gap: 6px;
}
.cw-alert.error {
  border-color: color-mix(in srgb, var(--cw-danger) 35%, transparent);
  background: color-mix(in srgb, var(--cw-danger) 7%, var(--cw-surface-2));
  color: var(--cw-text-1);
}
.cw-plan {
  border: 1px solid var(--cw-line-strong);
  border-radius: var(--cw-radius-l);
  padding: var(--cw-sp-3);
  background: var(--cw-surface-1);
  display: flex; flex-direction: column; gap: 7px;
  box-shadow: var(--cw-shadow-card);
}
.cw-plan-question { border-color: color-mix(in srgb, var(--cw-warn) 45%, var(--cw-line)); }
.cw-plan-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); font-weight: 600; }
.cw-plan-task {
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-control);
  padding: 8px;
  display: flex; flex-direction: column; gap: 5px;
  background: var(--cw-surface-2);
}
.cw-field { display: flex; flex-direction: column; gap: 3px; margin-bottom: 9px; }
.cw-field > label { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-deps { display: flex; flex-wrap: wrap; gap: var(--cw-sp-1) 10px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-plan-header {
  display: flex; flex-direction: column; gap: 6px;
  padding-bottom: 6px; border-bottom: 1px dashed var(--cw-line);
}
.cw-plan-req-line { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
.cw-plan-req-id {
  display: inline-flex; align-items: center;
  padding: 1px 6px;
  border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-accent) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--cw-accent) 35%, transparent);
  color: var(--cw-accent);
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  font-weight: 600;
  white-space: nowrap;
}
.cw-plan-req-title {
  font-size: var(--cw-fs-card);
  line-height: var(--cw-lh-card);
  font-weight: 600;
  color: var(--cw-text-1);
  flex: 1 1 120px; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cw-plan-overview { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-sp-1) 6px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-plan-stat {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 1px 6px; border-radius: var(--cw-radius-pill);
  border: 1px solid var(--cw-line);
  background: var(--cw-surface-2);
  color: var(--cw-text-2);
  line-height: var(--cw-lh-meta);
  white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
}
.cw-plan-stat.warn { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent); }
.cw-plan-stat.danger { color: var(--cw-danger-text); border-color: color-mix(in srgb, var(--cw-danger) 50%, transparent); }
.cw-plan-overview.compact { font-size: var(--cw-fs-meta); gap: 3px var(--cw-sp-1); }
.cw-plan-overview.compact .cw-plan-stat { padding: 0 5px; }
.cw-plan-card-req { display: flex; align-items: center; gap: var(--cw-sp-1); min-width: 0; }
.cw-plan-card-req .cw-plan-req-title { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-plan-summary-clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.cw-plan-summary { display: flex; flex-direction: column; gap: 2px; }
.cw-plan-summary-label { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-plan-summary-text {
  font-size: var(--cw-fs-secondary);
  line-height: 1.5;
  color: var(--cw-text-1);
  white-space: pre-wrap; word-break: break-word;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.cw-plan-summary-text.muted { color: var(--cw-text-2); opacity: .7; }
.cw-plan-actions {
  position: sticky; bottom: 0; z-index: 5;
  display: flex; flex-direction: column; gap: 5px;
  padding: 8px;
  border-radius: var(--cw-radius-m);
  border: 1px solid var(--cw-line-strong);
  border-left: 3px solid var(--cw-accent);
  background: color-mix(in srgb, var(--cw-surface-1) 94%, transparent);
  color: var(--cw-text-1);
  box-shadow: var(--cw-shadow-overlay);
}
.cw-plan-actions-label {
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  font-weight: 600;
  letter-spacing: .02em;
  color: var(--cw-text-2);
}
.cw-plan-confirm { padding: 6px 14px; font-weight: 600; }
.cw-plan-taskbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cw-plan-task-overview { gap: 6px; }
.cw-plan-task-head { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
.cw-plan-seq {
  flex: 0 0 auto;
  display: inline-flex; align-items: center;
  padding: 1px 6px;
  border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-accent) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--cw-accent) 35%, transparent);
  color: var(--cw-accent);
  font-family: var(--cw-font-mono);
  font-size: var(--cw-fs-mono);
  line-height: var(--cw-lh-mono);
  font-weight: 700;
}
.cw-plan-task-title {
  flex: 1 1 auto; min-width: 0;
  font-size: var(--cw-fs-card);
  font-weight: 700;
  line-height: 1.45;
  color: var(--cw-text-1);
  word-break: break-word;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.cw-plan-l2 { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-sp-1); }
.cw-plan-l2-tag {
  display: inline-flex; align-items: center; gap: 3px;
  max-width: 100%;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--cw-line);
  background: var(--cw-surface-2);
  color: var(--cw-text-2);
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cw-plan-l2-tag.muted { opacity: .65; }
.cw-plan-l2-tag.warn { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent); }
.cw-plan-l2-tag.danger { color: var(--cw-danger-text); border-color: color-mix(in srgb, var(--cw-danger) 50%, transparent); }
.cw-plan-l2 .cw-prio { border-radius: var(--cw-radius-s); font-weight: 700; padding: 1px 6px; }
.cw-plan-l3 { display: flex; flex-direction: column; gap: 2px; }
.cw-plan-desc {
  font-size: var(--cw-fs-secondary);
  line-height: 1.5;
  color: var(--cw-text-2);
  white-space: pre-wrap; word-break: break-word;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.cw-plan-desc.open { display: block; -webkit-line-clamp: unset; overflow: visible; }
.cw-plan-desc.empty { opacity: .65; }
.cw-plan-l4 { display: flex; flex-direction: column; gap: 3px; padding-top: 3px; border-top: 1px dashed var(--cw-line); }
.cw-plan-criteria-toggle, .cw-plan-toggle {
  display: inline-flex; align-items: center; gap: var(--cw-sp-1);
  padding: 0; border: none; background: transparent;
  color: var(--cw-text-2);
  font-family: inherit;
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  cursor: pointer; text-align: left;
}
.cw-plan-criteria-toggle:hover, .cw-plan-toggle:hover { color: var(--cw-text-1); }
.cw-plan-toggle { align-self: flex-start; }
.cw-plan-caret { font-size: var(--cw-fs-meta); width: 10px; display: inline-block; }
.cw-plan-toggle-text { color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-plan-criteria-list {
  margin: 0; padding-left: 18px;
  display: flex; flex-direction: column; gap: 3px;
  font-size: var(--cw-fs-meta);
  line-height: 1.5;
  color: var(--cw-text-1);
  word-break: break-word;
}
.cw-plan-criteria-list li { white-space: pre-wrap; overflow-wrap: anywhere; }
.cw-plan-criteria-empty { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-danger-text); }
.cw-plan-touches {
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-sp-1) 6px;
  margin-top: var(--cw-sp-1);
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  color: var(--cw-text-2);
}
.cw-plan-l2-tag.cw-touch { font-family: var(--cw-font-mono); max-width: 100%; overflow-wrap: anywhere; }

/* ------------------------------------------------------------------ roster / settings pages */
.cw-page {
  flex: 1 1 auto; min-height: 0; overflow: auto;
  padding: 14px var(--cw-sp-4) 32px;
  display: flex; flex-direction: column; gap: var(--cw-sp-3);
}
.cw-section {
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-m);
  padding: var(--cw-sp-3) 14px;
  background: var(--cw-surface-1);
  box-shadow: var(--cw-shadow-card);
}
.cw-section-danger {
  border-color: color-mix(in srgb, var(--cw-danger) 45%, var(--cw-line));
  background: color-mix(in srgb, var(--cw-danger) 4%, var(--cw-surface-1));
}
.cw-section h3 {
  margin: 0 0 var(--cw-sp-2);
  font-size: var(--cw-fs-section);
  line-height: var(--cw-lh-section);
  font-weight: var(--cw-fw-section);
  letter-spacing: var(--cw-tracking-section);
  color: var(--cw-text-1);
}
.cw-section h4 {
  margin: 10px 0 var(--cw-sp-1);
  font-size: var(--cw-fs-card);
  line-height: var(--cw-lh-card);
  font-weight: var(--cw-fw-card);
  color: var(--cw-text-2);
}
.cw-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
.cw-box-card {
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-m);
  padding: var(--cw-sp-3);
  background: var(--cw-surface-2);
  display: flex; flex-direction: column; gap: 6px;
  box-shadow: var(--cw-shadow-card);
}
.cw-box-card.unbound { opacity: .6; }
.cw-box-card.pending {
  border-color: color-mix(in srgb, var(--cw-accent) 42%, transparent);
  box-shadow: inset 3px 0 0 var(--cw-accent);
}
.cw-box-title {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  font-weight: 600;
  font-size: var(--cw-fs-card);
  line-height: var(--cw-lh-card);
}
.cw-kv { display: grid; grid-template-columns: 92px 1fr; gap: var(--cw-sp-1) 10px; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-kv > div:nth-child(odd) { color: var(--cw-text-2); }
.cw-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 10px; padding: 48px 20px; text-align: center; color: var(--cw-text-2);
}
.cw-empty h2 {
  margin: 0;
  font-family: var(--cw-font-display);
  font-size: var(--cw-fs-display);
  line-height: var(--cw-lh-display);
  font-weight: var(--cw-fw-display);
  letter-spacing: var(--cw-tracking-display);
  color: var(--cw-text-1);
}
.cw-steps { text-align: left; font-size: var(--cw-fs-secondary); line-height: 1.9; margin: 0; padding-left: 18px; }
.cw-time-view { flex: 1 1 auto; min-height: 0; overflow: auto; padding: var(--cw-sp-3) var(--cw-sp-4) var(--cw-sp-6); display: flex; flex-direction: column; gap: var(--cw-sp-3); }
.cw-time-group { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); padding: 10px 12px; background: var(--cw-surface-1); }
.cw-time-group h3 { margin: 0 0 6px; font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); font-weight: var(--cw-fw-card); color: var(--cw-text-1); }
.cw-time-row {
  display: flex; gap: var(--cw-sp-2); align-items: center;
  padding: var(--cw-sp-1) 0;
  border-top: 1px dashed var(--cw-line);
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  cursor: pointer;
}
.cw-time-row:first-of-type { border-top: none; }
.cw-time-row:hover { color: var(--cw-text-1); }

/* ------------------------------------------------------------------ modal / toast / overlay */
/* T-6/R-11 pending-plan milestone dropdown (existing real milestones only) */
.cw-plan-milestone-select { flex: 1 1 230px; min-width: 180px; }
.cw-plan-milestone-note { margin: -2px 0 0; overflow-wrap: anywhere; }
.cw-plan-milestone-empty { margin: -2px 0 4px; overflow-wrap: anywhere; }

/* T-4/R-8 off-peak (DeepSeek half-price window) UI */
.cw-offpeak-panel-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; padding: 5px 8px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-2); color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-offpeak-label { display: inline-flex; align-items: center; gap: 4px; color: var(--cw-text-1); font-weight: 600; }
.cw-offpeak-label .cw-icon { width: 12px; height: 12px; }
.cw-offpeak-window { color: var(--cw-text-1); white-space: normal; overflow-wrap: anywhere; }
.cw-offpeak-phase { display: inline-flex; align-items: center; padding: 1px 7px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); white-space: nowrap; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-offpeak-phase.off { color: var(--cw-success); border-color: color-mix(in srgb, var(--cw-success) 45%, transparent); background: color-mix(in srgb, var(--cw-success) 10%, transparent); }
.cw-offpeak-phase.peak { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent); background: color-mix(in srgb, var(--cw-warn) 10%, transparent); }
.cw-offpeak-tag { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 40%, transparent); }
.cw-milestone-offpeak-field { padding: 8px 10px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-2); }
.cw-offpeak-check { align-items: flex-start; flex-wrap: wrap; gap: 4px 8px; }
.cw-offpeak-check input { margin-top: 2px; }
.cw-offpeak-range { color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); white-space: normal; overflow-wrap: anywhere; }
.cw-offpeak-window-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; margin: 2px 0; }
.cw-offpeak-window-line .cw-hint { min-width: 0; overflow-wrap: anywhere; }
.cw-time-group.tone-paused .cw-time-group-label { color: var(--cw-warn); }
.cw-time-status.st-paused { color: var(--cw-warn); }
.cw-autonomy-chip.paused { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent); background: color-mix(in srgb, var(--cw-warn) 10%, transparent); }
.cw-autonomy-tag.paused { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent); }
.cw-card.paused { border-color: color-mix(in srgb, var(--cw-warn) 48%, var(--cw-line)); }
.cw-stat-chip.paused .cw-stat-dot { background: var(--cw-warn); }
.cw-time-section.is-offpeak .cw-time-ms-start, .cw-autonomy-ms.is-offpeak .cw-autonomy-start { white-space: normal; overflow-wrap: anywhere; }
.cw-time-section.is-offpeak .cw-time-section-head-row { align-items: flex-start; }

/* T-51 milestone start time / full autonomy / automatic-operation audit */
.cw-autonomy-panel { flex: none; margin: 8px var(--cw-sp-4) 0; padding: 10px 12px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); background: var(--cw-surface-1); display: flex; flex-direction: column; gap: var(--cw-sp-2); min-width: 0; }
.cw-autonomy-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--cw-sp-2); flex-wrap: wrap; min-width: 0; }
.cw-autonomy-title { flex: 1 1 280px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-autonomy-kicker { display: inline-flex; align-items: center; gap: 5px; color: var(--cw-text-1); font-weight: 600; }
.cw-autonomy-kicker .cw-icon { width: 12px; height: 12px; }
.cw-autonomy-summary { color: var(--cw-text-2); font-weight: 600; }
.cw-autonomy-summary.active { color: var(--cw-success); }
.cw-autonomy-title .cw-hint { flex: 1 1 100%; min-width: 0; overflow-wrap: anywhere; }
.cw-autonomy-audit-toggle { flex: none; }
.cw-autonomy-ms-list { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.cw-autonomy-ms { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; padding: 5px 8px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-2); }
.cw-autonomy-ms-name { min-width: 0; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); color: var(--cw-text-1); overflow-wrap: anywhere; }
.cw-autonomy-start { flex: none; color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); white-space: nowrap; }
.cw-autonomy-ms-hint { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
.cw-autonomy-ms-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-left: auto; }
.cw-autonomy-ms-actions .cw-btn, .cw-autonomy-audit-toggle, .cw-time-ms-actions .cw-btn { min-height: 24px; padding: 3px 8px; font-size: var(--cw-fs-meta); }
.cw-autonomy-chip { display: inline-flex; align-items: center; gap: 4px; flex: none; padding: 2px 8px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); white-space: nowrap; }
.cw-autonomy-chip .cw-icon { width: 11px; height: 11px; }
.cw-autonomy-chip.active { color: var(--cw-success); border-color: color-mix(in srgb, var(--cw-success) 45%, transparent); background: color-mix(in srgb, var(--cw-success) 10%, transparent); }
.cw-autonomy-chip.scheduled { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent); background: color-mix(in srgb, var(--cw-warn) 10%, transparent); }
.cw-autonomy-chip.stopped { color: var(--cw-text-3); border-color: var(--cw-line-strong); }
.cw-autonomy-chip.invalid { color: var(--cw-danger-text); border-color: color-mix(in srgb, var(--cw-danger) 45%, transparent); }
.cw-autonomy-audit { border-top: 1px solid var(--cw-line); padding-top: var(--cw-sp-2); min-width: 0; }
.cw-autonomy-audit-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; font-size: var(--cw-fs-meta); color: var(--cw-text-2); }
.cw-autonomy-audit-head .cw-hint { flex: 1 1 100%; overflow-wrap: anywhere; }
.cw-audit-list { display: flex; flex-direction: column; gap: 6px; min-width: 0; max-height: 260px; overflow: auto; }
.cw-audit-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; padding: 6px 8px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-2); color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-auto-badge { display: inline-flex; align-items: center; gap: 3px; flex: none; color: var(--cw-success); font-weight: 600; font-size: var(--cw-fs-meta); }
.cw-auto-badge .cw-icon { width: 11px; height: 11px; }
.cw-audit-action { color: var(--cw-text-1); font-weight: 600; }
.cw-audit-time { flex: none; }
.cw-audit-basis { flex: 1 1 100%; min-width: 0; color: var(--cw-text-3); overflow-wrap: anywhere; }
.cw-time-ms-start-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.cw-time-ms-start { color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); white-space: nowrap; }
.cw-time-ms-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-left: auto; }
.cw-autonomy-tag.active { color: var(--cw-success); border-color: color-mix(in srgb, var(--cw-success) 45%, transparent); }
.cw-autonomy-tag.scheduled { color: var(--cw-warn); }
.cw-autonomy-tag.stopped { color: var(--cw-text-3); }
.cw-auto-tag { color: var(--cw-success); border-color: color-mix(in srgb, var(--cw-success) 35%, transparent); }
.cw-plan-autonomy-note { display: flex; align-items: center; gap: 6px; padding: 6px 8px; margin: 4px 0; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-2); color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: 1.5; overflow-wrap: anywhere; min-width: 0; }
.cw-plan-autonomy-note .cw-icon { flex: none; width: 12px; height: 12px; }
.cw-plan-autonomy-note.all { color: var(--cw-success); border-color: color-mix(in srgb, var(--cw-success) 45%, transparent); }
.cw-plan-autonomy-note.mixed { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent); }
.cw-task-autonomy { display: flex; flex-direction: column; gap: 6px; min-width: 0; margin: 0 0 10px; padding: 8px 10px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-2); }
.cw-task-autonomy-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-auto-details { min-width: 0; }
.cw-auto-details > summary { padding: 2px 0; color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); cursor: pointer; }
.cw-auto-details[open] > summary { color: var(--cw-text-1); }
.cw-auto-details .cw-audit-list { margin-top: 6px; }
.cw-milestone-start-field .cw-milestone-start-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.cw-milestone-start-row input { flex: 1 1 180px; min-width: 0; }
.cw-milestone-start-status { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 4px; min-width: 0; }
.cw-milestone-start-status .cw-hint { flex: 1 1 160px; min-width: 0; }
.cw-settings-milestone-autonomy { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }

/* T-46 box identity editor (new box / edit box) */
.cw-identity-editor { display: flex; flex-direction: column; gap: var(--cw-sp-3); margin: 10px 0 12px; padding: var(--cw-sp-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); background: var(--cw-surface-2); min-width: 0; }
.cw-identity-editor-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--cw-sp-3); flex-wrap: wrap; min-width: 0; }
.cw-identity-editor-copy { flex: 1 1 260px; min-width: 0; }
.cw-identity-editor-title { margin-bottom: 3px; font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); font-weight: 600; color: var(--cw-text-1); }
.cw-identity-editor-title .cw-note { margin-left: 6px; font-weight: 400; }
.cw-identity-preview { display: flex; align-items: center; gap: 8px; flex: 0 1 auto; max-width: 100%; min-width: 0; padding: 6px 8px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-1); }
.cw-identity-preview-text { display: flex; flex-direction: column; min-width: 0; }
.cw-identity-preview-text b { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); font-weight: 600; overflow-wrap: anywhere; }
.cw-identity-preview-text span { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); overflow-wrap: anywhere; }
.cw-identity-avatar-options { display: flex; gap: var(--cw-sp-3); flex-wrap: wrap; align-items: stretch; min-width: 0; }
.cw-identity-preset-col { flex: 1 1 300px; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.cw-identity-subhead { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600; color: var(--cw-text-1); }
.cw-identity-subhead .cw-note { margin-left: 5px; font-weight: 400; }
.cw-avatar-preset-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; min-width: 0; }
.cw-avatar-option { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-width: 0; padding: 8px 4px 6px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-1); color: var(--cw-text-2); font-family: inherit; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); cursor: pointer; transition: background var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease); }
.cw-avatar-option:hover { background: var(--cw-surface-3); color: var(--cw-text-1); }
.cw-avatar-option.active { border-color: var(--cw-accent); background: color-mix(in srgb, var(--cw-accent) 9%, var(--cw-surface-1)); color: var(--cw-text-1); }
.cw-avatar-option:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }
.cw-avatar-option .cw-avatar { flex: none; pointer-events: none; }
.cw-preset-art { display: inline-flex; flex: none; width: 40px; height: 40px; }
.cw-preset-art svg { display: block; width: 100%; height: 100%; }
.cw-avatar-option-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cw-avatar-option-check { position: absolute; top: 4px; right: 4px; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 50%; background: var(--cw-accent); color: var(--cw-accent-ink); }
.cw-avatar-option-check .cw-icon { width: 10px; height: 10px; }
.cw-identity-upload { flex: 1 1 200px; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px dashed var(--cw-line-strong); border-radius: var(--cw-radius-s); background: var(--cw-surface-1); }
.cw-identity-upload-row { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; min-width: 0; }
.cw-identity-upload-thumb { flex: none; display: flex; align-items: center; justify-content: center; width: 56px; height: 56px; overflow: hidden; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); background: var(--cw-surface-2); }
.cw-identity-upload-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.cw-identity-upload-copy { flex: 1 1 140px; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.cw-identity-upload-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cw-identity-file-label { position: relative; overflow: hidden; cursor: pointer; }
.cw-identity-file-label input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.cw-identity-file-label.is-disabled { opacity: .55; pointer-events: none; }
.cw-identity-file-label:focus-within { outline: 2px solid var(--cw-focus); outline-offset: 2px; }
.cw-form-error { padding: 5px 8px; border: 1px solid color-mix(in srgb, var(--cw-danger) 45%, transparent); border-radius: var(--cw-radius-s); background: color-mix(in srgb, var(--cw-danger) 10%, transparent); color: var(--cw-danger-text); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); overflow-wrap: anywhere; }

.cw-modal-mask {
  position: fixed; inset: 0; z-index: 1000;
  background: var(--cw-scrim);
  display: flex; align-items: flex-start; justify-content: center;
  padding: max(24px, 4vh) var(--cw-sp-4) var(--cw-sp-6);
  overflow: auto;
}
.cw-modal {
  width: min(var(--cw-modal-w), 96vw);
  max-height: 88vh;
  overflow: hidden;
  display: flex; flex-direction: column;
  background: color-mix(in srgb, var(--cw-surface-2) 92%, transparent);
  -webkit-backdrop-filter: blur(16px);
  backdrop-filter: blur(16px);
  color: var(--cw-text-1);
  border: 1px solid var(--cw-line-strong);
  border-radius: var(--cw-radius-l);
  box-shadow: var(--cw-shadow-overlay);
}
.cw-modal.narrow { width: min(var(--cw-modal-w-narrow), 96vw); }
.cw-modal-head {
  display: flex; align-items: center; gap: var(--cw-sp-2);
  padding: 14px var(--cw-sp-4) 10px;
  border-bottom: 1px solid var(--cw-line);
  font-weight: 600;
  font-size: var(--cw-fs-section);
  line-height: var(--cw-lh-section);
  letter-spacing: var(--cw-tracking-section);
  flex: 0 0 auto;
}
.cw-modal-body { padding: var(--cw-sp-3) var(--cw-sp-4); overflow: auto; min-height: 0; font-size: var(--cw-fs-body); line-height: var(--cw-lh-body); }
.cw-modal-foot {
  display: flex; justify-content: flex-end; gap: var(--cw-sp-2);
  padding: 10px var(--cw-sp-4) 14px;
  border-top: 1px solid var(--cw-line);
  flex: 0 0 auto; flex-wrap: wrap;
}
.cw-pre {
  white-space: pre-wrap; word-break: break-word;
  background: var(--cw-surface-3);
  border-radius: var(--cw-radius-control);
  padding: var(--cw-sp-2);
  font-size: var(--cw-fs-mono);
  line-height: var(--cw-lh-mono);
  max-height: 360px; overflow: auto; margin: 0;
}
.cw-timeline { display: flex; flex-direction: column; gap: 5px; max-height: 320px; overflow: auto; }
.cw-ev {
  display: grid; grid-template-columns: 112px 1fr; gap: var(--cw-sp-2);
  font-size: var(--cw-fs-meta);
  line-height: 1.5;
  padding: var(--cw-sp-1) 0;
  border-top: 1px dashed var(--cw-line);
}
.cw-ev:first-child { border-top: none; }
.cw-ev-time { color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); }
.cw-ev-msg { word-break: break-word; }

.cw-toast {
  position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%);
  z-index: 1200;
  max-width: min(680px, 92vw);
  padding: 9px 14px;
  border-radius: var(--cw-radius-m);
  background: var(--cw-surface-3);
  color: var(--cw-text-1);
  border: 1px solid var(--cw-line-strong);
  box-shadow: var(--cw-shadow-overlay);
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
}
.cw-toast.error { border-color: color-mix(in srgb, var(--cw-danger) 55%, transparent); color: var(--cw-danger-text); }
.cw-overlay {
  position: fixed; right: 18px; bottom: 18px; z-index: 1200;
  display: flex; flex-direction: column; gap: var(--cw-sp-2);
  pointer-events: none;
  max-width: min(380px, 90vw);
  font-family: var(--cw-font-sans);
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  color: var(--cw-text-1);
}
.cw-toast-card {
  pointer-events: auto;
  background: color-mix(in srgb, var(--cw-surface-2) 88%, transparent);
  -webkit-backdrop-filter: blur(16px);
  backdrop-filter: blur(16px);
  color: var(--cw-text-1);
  border: 1px solid var(--cw-line-strong);
  border-left: 3px solid var(--cw-accent);
  border-radius: var(--cw-radius-m);
  padding: 10px 12px;
  box-shadow: var(--cw-shadow-overlay);
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  display: flex; flex-direction: column; gap: 6px;
}
.cw-toast-card.error { border-left-color: var(--cw-danger); }
.cw-legend {
  display: flex; flex-wrap: wrap; gap: var(--cw-sp-2); align-items: center;
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  color: var(--cw-text-2);
}

/* ------------------------------------------------------------------ native-parity composer (attachments) */
.cw-composer { position: relative; display: flex; flex-direction: column; gap: 6px; }
.cw-composer-ext { min-width: 0; }
.cw-composer-suggestions { display: flex; flex-direction: column; gap: 6px; }
.cw-composer-suggestions:empty { display: none; }
.cw-composer-tools { display: inline-flex; align-items: center; gap: var(--cw-sp-1); flex-wrap: wrap; }
.cw-composer-tools:empty { display: none; }
.cw-composer-row { display: flex; align-items: flex-end; gap: 6px; }
.cw-composer-text { flex: 1 1 auto; min-width: 0; }
.cw-plus-wrap { position: relative; flex: 0 0 auto; }
.cw-plus-btn {
  width: 30px; height: 30px;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: 50%;
  border: 1px solid var(--cw-line-strong);
  background: var(--cw-surface-2);
  color: var(--cw-text-1);
  font-size: var(--cw-fs-icon);
  line-height: 1;
  cursor: pointer;
  margin-bottom: 2px;
  transition: background var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease);
}
.cw-plus-btn:hover { background: var(--cw-surface-3); border-color: var(--cw-line-strong); }
.cw-plus-btn:disabled { opacity: .3; cursor: not-allowed; }
.cw-plus-menu {
  position: absolute; left: 0; bottom: calc(100% + 6px); z-index: 40;
  min-width: 148px; padding: var(--cw-sp-1);
  border-radius: var(--cw-radius-m);
  border: 1px solid var(--cw-line-strong);
  background: var(--cw-surface-3);
  color: var(--cw-text-1);
  box-shadow: var(--cw-shadow-overlay);
  display: flex; flex-direction: column; gap: 2px;
}
.cw-plus-menu-item {
  display: flex; align-items: center; gap: 6px; width: 100%;
  padding: 6px 8px; border: none; border-radius: var(--cw-radius-s);
  background: transparent; color: inherit;
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  text-align: left; cursor: pointer;
}
.cw-plus-menu-item:hover { background: var(--cw-surface-2); }
.cw-plus-menu-item:disabled { opacity: .3; cursor: not-allowed; }
.cw-attach-rail {
  display: flex; align-items: center; gap: var(--cw-sp-2);
  overflow-x: auto; overflow-y: hidden;
  padding: 2px 2px var(--cw-sp-1); min-height: 64px;
}
.cw-attach-rail:empty { display: none; }
.cw-attach-item { position: relative; flex: 0 0 auto; border-radius: var(--cw-radius-avatar); }
.cw-attach-image-item { width: 64px; height: 64px; }
.cw-attach-image {
  width: 64px; height: 64px;
  border-radius: var(--cw-radius-m);
  object-fit: cover; display: block;
  border: 1px solid var(--cw-line);
  background: var(--cw-surface-2);
}
.cw-attach-ph { display: block; }
.cw-attach-uploading { position: absolute; inset: 0; border-radius: var(--cw-radius-m); background: var(--cw-scrim); display: flex; align-items: center; justify-content: center; }
.cw-attach-spinner {
  width: 18px; height: 18px; border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--cw-text-1) 32%, transparent);
  border-top-color: var(--cw-text-1);
  animation: cw-spin .8s linear infinite;
}
@keyframes cw-spin { to { transform: rotate(360deg); } }
.cw-attach-progress { position: absolute; left: 4px; right: 4px; bottom: 5px; height: 2px; border-radius: 2px; background: color-mix(in srgb, var(--cw-text-1) 30%, transparent); overflow: hidden; display: block; }
.cw-attach-progress > i { display: block; height: 100%; background: var(--cw-text-1); border-radius: 2px; }
.cw-attach-progress.cw-attach-progress-bar { position: static; margin-top: var(--cw-sp-1); background: var(--cw-line); }
.cw-attach-progress.cw-attach-progress-bar > i { background: var(--cw-text-2); }
.cw-attach-error {
  position: absolute; right: 4px; bottom: 4px;
  width: 20px; height: 20px; border-radius: 50%; border: none;
  background: var(--cw-danger); color: var(--cw-accent-ink);
  font-size: var(--cw-fs-meta); line-height: 1;
  font-weight: 700; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center;
}
.cw-attach-remove {
  position: absolute; top: -6px; right: -6px;
  width: 20px; height: 20px; border-radius: 50%;
  border: 1px solid var(--cw-line-strong);
  background: var(--cw-surface-3); color: var(--cw-text-1);
  font-size: var(--cw-fs-icon); line-height: 1; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center;
  opacity: 0;
  transition: opacity var(--cw-dur-fast) var(--cw-ease);
  z-index: 2;
}
.cw-attach-item:hover .cw-attach-remove, .cw-attach-item:focus-within .cw-attach-remove { opacity: 1; }
.cw-attach-file {
  width: 240px; height: 64px; padding: var(--cw-sp-2) 10px;
  box-sizing: border-box;
  display: flex; align-items: center; gap: var(--cw-sp-2);
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-avatar);
  background: var(--cw-surface-2);
}
.cw-attach-file-icon {
  flex: 0 0 auto; width: 28px; height: 28px; border-radius: 7px;
  display: inline-flex; align-items: center; justify-content: center;
  font-size: var(--cw-fs-meta);
  line-height: 1;
  font-weight: 700; letter-spacing: .02em;
  color: var(--cw-text-2);
  background: var(--cw-surface-3);
  overflow: hidden;
}
.cw-attach-file-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cw-attach-name { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); color: var(--cw-text-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cw-attach-meta { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cw-attach-retry { padding: 0; border: none; background: transparent; color: var(--cw-danger-text); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); text-align: left; cursor: pointer; text-decoration: underline; }
.cw-drop-overlay {
  position: absolute; inset: -4px; z-index: 30;
  border: 1.5px dashed var(--cw-accent);
  border-radius: var(--cw-radius-m);
  background: color-mix(in srgb, var(--cw-surface-2) 88%, transparent);
  color: var(--cw-text-1);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--cw-sp-1);
  font-size: var(--cw-fs-secondary);
  line-height: var(--cw-lh-secondary);
  pointer-events: none; text-align: center; padding: 8px;
}
.cw-drop-overlay span { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-msg-attachments { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-end; margin: var(--cw-sp-1) 0; }
.cw-msg-att-image-btn { padding: 0; border: none; background: transparent; line-height: 0; cursor: zoom-in; border-radius: var(--cw-radius-m); }
.cw-msg-att-image {
  width: 64px; height: 64px;
  border-radius: var(--cw-radius-m);
  object-fit: cover; display: block;
  border: 1px solid var(--cw-line);
}
.cw-msg-att-image.single { width: auto; height: auto; max-width: 100%; max-height: 240px; border-radius: var(--cw-radius-avatar); }
.cw-msg-att-file {
  width: 240px; max-width: 100%; height: 64px;
  padding: var(--cw-sp-2) 10px;
  box-sizing: border-box;
  display: inline-flex; align-items: center; gap: var(--cw-sp-2);
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-avatar);
  background: var(--cw-surface-2);
}
.cw-msg-text { white-space: pre-wrap; }
.cw-preview-image { max-width: 100%; border-radius: var(--cw-radius-control); border: 1px solid var(--cw-line); }
.cw-lightbox {
  position: fixed; inset: 0; z-index: 1300;
  background: var(--cw-lightbox-scrim);
  display: flex; align-items: center; justify-content: center;
  padding: 28px; cursor: zoom-out;
}
.cw-lightbox img { max-width: 92vw; max-height: 88vh; border-radius: var(--cw-radius-m); box-shadow: var(--cw-shadow-overlay); }
.cw-lightbox-close {
  position: fixed; top: 16px; right: 22px; z-index: 1301;
  border: none; background: transparent; color: var(--cw-text-1);
  font-size: var(--cw-fs-kpi); line-height: 1; cursor: pointer;
}

/* ------------------------------------------------------------------ R-7 / R-10 plan helpers */
.cw-gate2-box { margin-top: 6px; }
.cw-alignment {
  border: 1px solid var(--cw-line);
  background: color-mix(in srgb, var(--cw-surface-2) 66%, transparent);
  border-radius: var(--cw-radius-m);
  padding: var(--cw-sp-2) 10px;
  margin: 0 var(--cw-sp-3) var(--cw-sp-2);
  font-size: var(--cw-fs-secondary);
  line-height: 1.45;
}
.cw-alignment-head { font-weight: 600; margin-bottom: var(--cw-sp-1); }
.cw-alignment-section { margin-top: 5px; }
.cw-alignment-section:first-of-type { margin-top: 0; }
.cw-alignment-title { font-weight: 600; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); margin-bottom: 2px; }
.cw-alignment-list { margin: 0; padding-left: 18px; }
.cw-alignment-list li { margin: 2px 0; overflow-wrap: anywhere; }
.cw-alignment-ref { font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); font-weight: 600; }
.cw-alignment-meta { color: var(--cw-text-2); }
.cw-overlap-box {
  border: 1px solid color-mix(in srgb, var(--cw-warn) 35%, transparent);
  background: color-mix(in srgb, var(--cw-warn) 7%, var(--cw-surface-2));
  border-radius: var(--cw-radius-m);
  padding: var(--cw-sp-2) 10px;
  margin: 0 var(--cw-sp-3) var(--cw-sp-2);
  font-size: var(--cw-fs-secondary);
  line-height: 1.45;
}
.cw-overlap-box.compact { margin: 0 0 6px; padding: 6px 8px; }
.cw-overlap-title { font-weight: 600; margin-bottom: 2px; }
.cw-overlap-title.warn { color: var(--cw-warn); }
.cw-overlap-list { margin: 2px 0 var(--cw-sp-1) 18px; padding: 0; }
.cw-overlap-list li { margin: 2px 0; overflow-wrap: anywhere; }
.cw-overlap-check { display: flex; align-items: flex-start; gap: 6px; margin-top: var(--cw-sp-1); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); cursor: pointer; }

/* ------------------------------------------------------------------ team identity / roster (T-37) */
.cw-avatar {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  line-height: 0;
  border-radius: var(--cw-radius-avatar);
  vertical-align: middle;
}
.cw-avatar-frame { display: block; width: 100%; height: 100%; line-height: 0; border-radius: var(--cw-radius-avatar); overflow: hidden; }
.cw-avatar-frame .cw-avatar-svg { display: block; width: 100%; height: 100%; }
.cw-avatar-frame .cw-avatar-img { display: block; width: 100%; height: 100%; object-fit: cover; }
/* R-12 / T-7 anime employee default avatars (embedded 128×128 PNG, square, transparent rounded corners) */
.cw-avatar-frame .cw-avatar-anime-img { user-select: none; -webkit-user-drag: none; }
.cw-avatar-ring {
  position: absolute; inset: -3px; pointer-events: none;
  border-radius: var(--cw-radius-avatar-lg);
  transition: box-shadow var(--cw-dur-base) var(--cw-ease), border-color var(--cw-dur-base) var(--cw-ease), opacity var(--cw-dur-base) var(--cw-ease);
}
.cw-avatar[data-status="working"] .cw-avatar-ring { box-shadow: inset 0 0 0 2px var(--cw-id-color, var(--cw-status-working)); }
.cw-avatar[data-status="review"] .cw-avatar-ring { box-shadow: inset 0 0 0 2px var(--cw-warn); }
.cw-avatar[data-status="pending"] .cw-avatar-ring { box-shadow: inset 0 0 0 3px var(--cw-accent); }
.cw-avatar[data-status="blocked"] .cw-avatar-ring { box-shadow: inset 0 0 0 2px var(--cw-danger); }
.cw-avatar[data-status="paused"] .cw-avatar-ring { border: 2px dashed var(--cw-muted); }
.cw-avatar[data-status="offline"] .cw-avatar-ring { border: 2px dashed var(--cw-muted); opacity: .55; }
.cw-avatar[data-status="idle"] .cw-avatar-ring { box-shadow: inset 0 0 0 1px var(--cw-muted); opacity: .8; }
.cw-avatar-mark {
  position: absolute; right: max(-3px, -8%); bottom: max(-3px, -8%);
  width: clamp(10px, 36%, 16px); height: clamp(10px, 36%, 16px);
  border-radius: 50%;
  background: var(--cw-surface-2);
  border: 1px solid var(--cw-line-strong);
  color: var(--cw-text-2);
  display: inline-flex; align-items: center; justify-content: center;
  line-height: 0;
  box-shadow: 0 0 0 2px var(--cw-surface-1);
}
.cw-avatar-mark .cw-status-glyph { width: 76%; height: 76%; }
.cw-avatar[data-status="working"] .cw-avatar-mark { color: var(--cw-id-color, var(--cw-status-working)); }
.cw-avatar[data-status="review"] .cw-avatar-mark { color: var(--cw-warn); }
.cw-avatar[data-status="pending"] .cw-avatar-mark { background: var(--cw-accent); border-color: var(--cw-accent); color: var(--cw-accent-ink); }
.cw-avatar[data-status="blocked"] .cw-avatar-mark { color: var(--cw-danger-text); }
.cw-avatar[data-status="paused"] .cw-avatar-mark, .cw-avatar[data-status="offline"] .cw-avatar-mark { color: var(--cw-muted); }

.cw-status-glyph { width: 12px; height: 12px; flex: none; display: inline-block; vertical-align: -2px; }
.cw-status-badge {
  display: inline-flex; align-items: center; gap: var(--cw-sp-1);
  padding: 2px var(--cw-sp-2);
  border-radius: var(--cw-radius-pill);
  border: 1px solid var(--cw-line-strong);
  background: color-mix(in srgb, var(--cw-surface-2) 66%, transparent);
  color: var(--cw-text-2);
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  font-weight: var(--cw-fw-meta);
  white-space: nowrap;
}
.cw-status-badge[data-status="working"] {
  color: var(--cw-id-color, var(--cw-status-working));
  border-color: color-mix(in srgb, var(--cw-id-color, var(--cw-status-working)) 48%, transparent);
}
.cw-status-badge[data-status="review"] {
  color: var(--cw-warn);
  border-color: color-mix(in srgb, var(--cw-warn) 48%, transparent);
}
.cw-status-badge[data-status="pending"] {
  color: var(--cw-accent-ink);
  background: var(--cw-accent);
  border-color: var(--cw-accent);
  font-weight: 600;
}
.cw-status-badge[data-status="blocked"] {
  color: var(--cw-danger-text);
  border-color: color-mix(in srgb, var(--cw-danger) 48%, transparent);
}
.cw-status-badge[data-status="paused"], .cw-status-badge[data-status="offline"] {
  color: var(--cw-muted);
  border-style: dashed;
}
.cw-status-badge[data-status="idle"] { color: var(--cw-text-2); }

.cw-identity-chip {
  display: inline-flex; align-items: center; gap: 6px;
  min-width: 0; vertical-align: middle;
  max-width: 100%;
}
.cw-identity-text { display: flex; align-items: baseline; gap: 5px; min-width: 0; }
.cw-identity-name {
  font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); font-weight: var(--cw-fw-card);
  color: var(--cw-text-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cw-identity-role {
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta);
  color: var(--cw-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cw-identity-chip.is-compact { gap: 5px; }
.cw-identity-chip.is-compact .cw-identity-name { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-identity-chip.is-compact .cw-identity-role { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-steward-pill {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 3px var(--cw-sp-2) 3px 4px;
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-pill);
  background: color-mix(in srgb, var(--cw-surface-2) 72%, transparent);
  max-width: 100%;
}
.cw-steward-pill .cw-identity-name { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-steward-pill .cw-identity-role { color: var(--cw-text-2); }

.cw-dialog-head .cw-identity-chip { min-width: 0; }
.cw-dialog-head .cw-identity-name { font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); }
.cw-dialog-head .cw-status-badge { flex: none; }
.cw-msg-role { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.cw-msg-role .cw-identity-chip { max-width: 100%; }
.cw-msg-role .cw-identity-name { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 500; color: var(--cw-text-2); }
.cw-msg-role .cw-identity-role { color: var(--cw-text-3); }
.cw-card-identity-row { align-items: center; gap: 5px; }
.cw-card-identity-row .cw-identity-chip { flex: 0 1 auto; min-width: 0; }
.cw-card-identity-row .cw-identity-text { flex-wrap: wrap; row-gap: 0; }

.cw-roster-page { gap: var(--cw-sp-4); }
.cw-roster-head { display: flex; align-items: flex-start; gap: var(--cw-sp-3); flex-wrap: wrap; }
.cw-roster-title-block { display: flex; flex-direction: column; gap: var(--cw-sp-1); min-width: 0; flex: 1 1 380px; }
.cw-roster-kicker { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); letter-spacing: .04em; }
.cw-roster-title {
  margin: 0;
  font-family: var(--cw-font-display);
  font-size: var(--cw-fs-page); line-height: var(--cw-lh-page);
  font-weight: var(--cw-fw-page); letter-spacing: var(--cw-tracking-page);
  color: var(--cw-text-1);
}
.cw-roster-count {
  font-family: var(--cw-font-sans);
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary);
  font-weight: 400; letter-spacing: 0;
  color: var(--cw-text-3);
}
.cw-roster-sub { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); color: var(--cw-text-2); max-width: 780px; }
.cw-roster-actions { margin-left: auto; display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; }
.cw-team-head {
  display: flex; align-items: center; gap: var(--cw-sp-3);
  padding: var(--cw-sp-3) var(--cw-sp-4);
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-l);
  background: var(--cw-surface-1);
  box-shadow: var(--cw-shadow-card);
  flex-wrap: wrap;
}
.cw-team-who { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.cw-team-name-row { display: flex; align-items: baseline; gap: var(--cw-sp-2); flex-wrap: wrap; }
.cw-team-name { font-size: var(--cw-fs-section); line-height: var(--cw-lh-section); font-weight: var(--cw-fw-section); letter-spacing: var(--cw-tracking-section); color: var(--cw-text-1); }
.cw-team-role { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-id-steward); }
.cw-team-sub { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-team-stats { margin-left: auto; display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; }

.cw-roster { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--cw-sp-3); align-items: start; }
.cw-member-card {
  position: relative;
  background: var(--cw-surface-1);
  border: 1px solid var(--cw-line);
  border-radius: var(--cw-radius-l);
  padding: var(--cw-sp-4);
  display: flex; flex-direction: column; gap: 10px;
  min-width: 0; overflow: hidden;
  box-shadow: var(--cw-shadow-card);
  transition: border-color var(--cw-dur-fast) var(--cw-ease), transform var(--cw-dur-fast) var(--cw-ease);
}
.cw-member-card:hover { border-color: var(--cw-line-strong); }
.cw-member-card.is-featured { grid-column: span 2; }
.cw-member-bar { position: absolute; left: 0; top: 0; bottom: 0; width: 2px; background: var(--cw-id-color); opacity: .7; }
.cw-member-card[data-status="pending"] { border-color: color-mix(in srgb, var(--cw-accent) 32%, var(--cw-line)); }
.cw-member-card[data-status="pending"] .cw-member-bar { width: 3px; background: var(--cw-accent); opacity: 1; }
.cw-member-card[data-status="blocked"] { border-color: color-mix(in srgb, var(--cw-danger) 28%, var(--cw-line)); }
.cw-member-card[data-status="blocked"] .cw-member-bar { background: var(--cw-danger); opacity: .9; }
.cw-member-card[data-status="review"] .cw-member-bar { background: var(--cw-warn); opacity: .9; }
.cw-member-card[data-status="paused"], .cw-member-card[data-status="offline"] { opacity: .84; }
.cw-member-card[data-status="paused"] .cw-member-bar, .cw-member-card[data-status="offline"] .cw-member-bar { background: var(--cw-muted); }
.cw-member-head { display: flex; align-items: flex-start; gap: var(--cw-sp-3); min-width: 0; }
.cw-member-head .cw-avatar { margin-top: 2px; }
.cw-member-identity { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; }
.cw-member-name-row { display: flex; align-items: baseline; gap: 7px; flex-wrap: wrap; }
.cw-member-name { font-size: var(--cw-fs-section); line-height: var(--cw-lh-section); font-weight: var(--cw-fw-section); letter-spacing: var(--cw-tracking-section); color: var(--cw-text-1); }
.cw-member-role { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); color: var(--cw-id-color); font-weight: 500; }
.cw-member-boxid { font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-text-3); }
.cw-member-boxname {
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cw-member-focus {
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); color: var(--cw-text-1);
  overflow-wrap: anywhere;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.cw-member-detail {
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2);
  overflow-wrap: anywhere;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.cw-member-head .cw-status-badge { flex: none; margin-left: auto; }
.cw-member-head .cw-status-badge[data-status="working"] { color: var(--cw-id-color, var(--cw-status-working)); }
.cw-member-head .cw-status-badge[data-status="pending"] { color: var(--cw-accent-ink); }
.cw-member-kv {
  display: grid; grid-template-columns: 72px minmax(0, 1fr);
  gap: 5px var(--cw-sp-2);
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary);
  padding-top: var(--cw-sp-2); border-top: 1px dashed var(--cw-line);
}
.cw-member-kv .cw-k { color: var(--cw-text-3); }
.cw-member-kv .cw-v { color: var(--cw-text-2); min-width: 0; overflow-wrap: anywhere; display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-sp-1); }
.cw-member-kv .cw-member-responsibility { display: block; }
.cw-member-kv .cw-select { max-width: 100%; }
.cw-member-session .cw-btn { padding: 2px 6px; }
.cw-member-card > .cw-check { margin-top: 2px; }
.cw-member-card > .cw-actions { margin-top: 2px; }
.cw-ledger-box {
  border: 1px solid var(--cw-line);
  background: color-mix(in srgb, var(--cw-surface-2) 66%, transparent);
  border-radius: var(--cw-radius-m);
  padding: 9px 10px;
  display: flex; flex-direction: column; gap: 6px;
}
.cw-ledger-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cw-ledger-title { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600; color: var(--cw-text-1); }
.cw-ledger-meta { margin-left: auto; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); }
.cw-ledger-latest { display: flex; flex-direction: column; gap: 3px; }
.cw-ledger-task {
  display: flex; gap: 5px; flex-wrap: wrap; align-items: baseline;
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary);
  color: var(--cw-text-1); font-weight: 500;
}
.cw-ledger-task-id { font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-accent); }
.cw-ledger-summary {
  font-size: var(--cw-fs-meta); line-height: 1.5; color: var(--cw-text-2); overflow-wrap: anywhere;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.cw-ledger-files { display: flex; flex-wrap: wrap; gap: var(--cw-sp-1); }
.cw-ledger-file { font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.cw-ledger-more { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); align-self: center; }
.cw-ledger-counts { display: flex; flex-wrap: wrap; gap: var(--cw-sp-1) 10px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-ledger-count b { color: var(--cw-text-1); font-weight: 600; font-variant-numeric: tabular-nums; }

/* ------------------------------------------------------------------ T-38 team workbench / board */
.cw-icon { width: 14px; height: 14px; flex: none; display: inline-block; vertical-align: -2px; }
.cw-icon-btn {
  width: 30px; height: 30px; padding: 0; flex: none;
  display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid transparent; border-radius: var(--cw-radius-control);
  background: transparent; color: var(--cw-text-2); cursor: pointer;
  transition: background var(--cw-dur-fast) var(--cw-ease), color var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease);
}
.cw-icon-btn:hover { background: var(--cw-surface-3); color: var(--cw-text-1); }
.cw-icon-btn.active { background: var(--cw-surface-3); color: var(--cw-text-1); border-color: var(--cw-line); }

.cw-top { min-height: var(--cw-topbar-h); padding: 8px var(--cw-sp-4); }
.cw-brand { display: inline-flex; align-items: center; gap: var(--cw-sp-2); flex: none; }
.cw-brand-mark {
  width: 26px; height: 26px; flex: none; display: inline-flex; align-items: center; justify-content: center;
  border-radius: var(--cw-radius-control);
  border: 1px solid color-mix(in srgb, var(--cw-id-steward) 42%, transparent);
  background: color-mix(in srgb, var(--cw-id-steward) 10%, transparent);
  color: var(--cw-id-steward);
}
.cw-brand-copy { display: flex; flex-direction: column; line-height: 1.15; min-width: 0; }
.cw-brand-name { font-size: var(--cw-fs-card); font-weight: 600; letter-spacing: -.01em; color: var(--cw-text-1); white-space: nowrap; }
.cw-brand-sub { font-size: var(--cw-fs-meta); color: var(--cw-text-3); letter-spacing: .02em; white-space: nowrap; }
.cw-project-picker { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 260px; }
.cw-project-label { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); white-space: nowrap; }
.cw-project-picker .cw-select {
  background: transparent; border-color: transparent; padding: 5px 8px; max-width: 220px;
  color: var(--cw-text-1); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary);
}
.cw-project-picker .cw-select:hover { background: var(--cw-surface-2); border-color: var(--cw-line); }
.cw-stat-chip {
  display: inline-flex; align-items: center; gap: 5px; flex: none;
  padding: 3px 9px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill);
  background: color-mix(in srgb, var(--cw-surface-1) 72%, transparent);
  color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta);
  white-space: nowrap;
}
.cw-stat-chip b { color: var(--cw-text-1); font-weight: 600; font-variant-numeric: tabular-nums; }
.cw-stat-chip .cw-stat-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: .85; }
.cw-stat-chip.review.is-active { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 42%, transparent); }
.cw-stat-chip.blocked.is-active { color: var(--cw-danger-text); border-color: color-mix(in srgb, var(--cw-danger) 42%, transparent); }
.cw-stat-chip.auto.is-on { color: var(--cw-accent); border-color: color-mix(in srgb, var(--cw-accent) 46%, transparent); background: color-mix(in srgb, var(--cw-accent) 8%, transparent); }
.cw-stat-chip.auto.is-on b { color: var(--cw-accent); }
.cw-more-menu {
  position: absolute; top: calc(100% - 4px); right: var(--cw-sp-4); z-index: 40;
  min-width: 190px; padding: var(--cw-sp-2);
  display: flex; flex-direction: column; gap: var(--cw-sp-1);
  background: var(--cw-surface-2); border: 1px solid var(--cw-line-strong);
  border-radius: var(--cw-radius-m); box-shadow: var(--cw-shadow-overlay);
}
.cw-more-menu .cw-check { white-space: nowrap; padding: 4px 2px; }
.cw-more-menu .cw-btn { justify-content: flex-start; }

.cw-tabs { height: var(--cw-tabbar-h); padding: 0 var(--cw-sp-4); gap: var(--cw-sp-1); align-items: stretch; }
.cw-tab { height: 100%; padding: 0 var(--cw-sp-3); display: inline-flex; align-items: center; gap: 6px; }
.cw-seg { display: inline-flex; align-items: center; padding: 2px; gap: 2px; background: var(--cw-surface-1); border: 1px solid var(--cw-line); border-radius: var(--cw-radius-control); }
.cw-seg button {
  border: none; background: transparent; color: var(--cw-text-2); cursor: pointer;
  padding: 4px 8px; border-radius: var(--cw-radius-s);
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-family: inherit; white-space: nowrap;
  transition: background var(--cw-dur-fast) var(--cw-ease), color var(--cw-dur-fast) var(--cw-ease);
}
.cw-seg button:hover { color: var(--cw-text-1); }
.cw-seg button.active { background: var(--cw-surface-3); color: var(--cw-text-1); font-weight: 600; }

.cw-team-strip { display: flex; align-items: center; gap: var(--cw-sp-2); padding: var(--cw-sp-2) var(--cw-sp-4) 2px; flex: 0 0 auto; min-width: 0; }
.cw-strip-label { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); white-space: nowrap; flex: none; }
.cw-strip-scroll { display: flex; align-items: center; gap: 6px; overflow-x: auto; overflow-y: hidden; min-width: 0; padding: 2px 2px 4px; scrollbar-width: thin; }
.cw-strip-chip {
  display: inline-flex; align-items: center; gap: 7px; flex: 0 0 auto; max-width: 268px;
  padding: 4px 10px 4px 5px; cursor: pointer; text-align: left; color: inherit; font-family: inherit;
  border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m);
  background: color-mix(in srgb, var(--cw-surface-1) 82%, transparent);
  transition: border-color var(--cw-dur-fast) var(--cw-ease), background var(--cw-dur-fast) var(--cw-ease), transform var(--cw-dur-fast) var(--cw-ease);
}
.cw-strip-chip:hover { border-color: var(--cw-line-strong); background: var(--cw-surface-2); transform: translateY(-1px); }
.cw-strip-chip[data-status="pending"] { border-color: color-mix(in srgb, var(--cw-accent) 44%, transparent); background: color-mix(in srgb, var(--cw-accent) 5%, var(--cw-surface-1)); }
.cw-strip-chip[data-status="blocked"] { border-color: color-mix(in srgb, var(--cw-danger) 32%, transparent); }
.cw-strip-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.cw-strip-top { display: flex; align-items: baseline; gap: 5px; min-width: 0; }
.cw-strip-name { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); font-weight: 600; color: var(--cw-text-1); white-space: nowrap; }
.cw-strip-role { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cw-strip-bottom { display: flex; align-items: center; gap: 5px; min-width: 0; }
.cw-strip-badge { padding: 0 6px; gap: 3px; border-color: transparent; background: transparent; }
.cw-strip-badge .cw-status-glyph { width: 10px; height: 10px; }
.cw-strip-action { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 140px; }

.cw-search-wrap { position: relative; flex: 1 1 190px; max-width: 280px; min-width: 150px; display: flex; align-items: center; }
.cw-search-wrap .cw-icon { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); width: 13px; height: 13px; color: var(--cw-text-3); pointer-events: none; }
.cw-search { width: 100%; padding-left: 28px; background: var(--cw-surface-1); }
.cw-filter-select { background: var(--cw-surface-1); max-width: 160px; }
.cw-more-filters { flex: 1 1 100%; display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-sp-2); padding: 2px 0; }
.cw-filter-field { display: inline-flex; align-items: center; gap: 6px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); }
.cw-filter-field .cw-select { max-width: 180px; background: var(--cw-surface-1); }

.cw-board { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(208px, 1fr); gap: var(--cw-sp-2); padding: var(--cw-sp-3) var(--cw-sp-4) var(--cw-sp-5); align-items: start; overflow: auto; }
.cw-col {
  flex: initial; width: auto; min-width: 0; max-width: none; align-self: start;
  background: color-mix(in srgb, var(--cw-surface-1) 84%, transparent);
  border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); padding: 9px;
  display: flex; flex-direction: column; gap: var(--cw-sp-2);
}
.cw-col-head {
  position: sticky; top: 0; z-index: 2;
  padding: 3px 2px 5px; border-radius: var(--cw-radius-s);
  background: var(--cw-surface-1);
  border-bottom: 1px solid var(--cw-line);
}
.cw-col-title { display: inline-flex; align-items: center; gap: 6px; }
.cw-col-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--cw-text-3); }
.cw-col-dot.accent { background: var(--cw-accent); }
.cw-col-dot.working { background: var(--cw-status-working); }
.cw-col-dot.review { background: var(--cw-warn); }
.cw-col-dot.blocked { background: var(--cw-danger); }
.cw-col-dot.idle { background: var(--cw-muted); }
.cw-col-count { font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); font-weight: 400; color: var(--cw-text-3); }
.cw-col-empty { padding: var(--cw-sp-2) 2px; font-size: var(--cw-fs-meta); line-height: 1.55; color: var(--cw-text-2); }
.cw-card { min-width: 0; }
.cw-card.running { border-left: 2px solid var(--cw-id-color, var(--cw-status-working)); }
.cw-card-title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.cw-card-meta .cw-tag { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cw-card-branch { border-top: 1px dashed var(--cw-line); padding-top: 6px; }
.cw-task-warning {
  display: flex; align-items: flex-start; gap: 5px;
  padding: 5px 7px; border-left: 2px solid var(--cw-line-strong); border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-surface-3) 45%, transparent);
  color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: 1.5; overflow-wrap: anywhere;
}
.cw-task-warning .cw-icon { width: 12px; height: 12px; margin-top: 2px; }
.cw-task-warning.warn { border-left-color: var(--cw-warn); background: color-mix(in srgb, var(--cw-warn) 7%, transparent); color: var(--cw-warn); }
.cw-task-warning.review { border-left-color: var(--cw-warn); background: color-mix(in srgb, var(--cw-warn) 7%, transparent); color: var(--cw-warn); }
.cw-task-warning.danger { border-left-color: var(--cw-danger); background: color-mix(in srgb, var(--cw-danger) 7%, transparent); color: var(--cw-danger-text); }
.cw-plan-card { background: color-mix(in srgb, var(--cw-surface-2) 84%, var(--cw-accent) 4%); border-color: color-mix(in srgb, var(--cw-accent) 26%, var(--cw-line)); }
.cw-plan-card:hover { border-color: color-mix(in srgb, var(--cw-accent) 48%, var(--cw-line)); }
.cw-plan-mini { display: flex; align-items: center; gap: 5px; min-width: 0; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-plan-mini .cw-avatar { flex: none; }
.cw-plan-mini .cw-avatar-ring { display: none; }
.cw-plan-mini-name { flex: none; color: var(--cw-text-1); font-weight: 500; }
.cw-plan-mini-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cw-overlap-title { display: flex; align-items: center; gap: 5px; }
.cw-overlap-title .cw-icon { width: 12px; height: 12px; flex: none; }
.cw-card .cw-overlap-box.compact { margin: 0; padding: 6px 8px; }

.cw-time-view { overflow-x: hidden; }
.cw-time-view > * { flex: none; }
.cw-time-toolbar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; padding: 8px 10px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); background: var(--cw-surface-1); }
.cw-time-toolbar-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 220px; }
.cw-time-kicker { display: inline-flex; align-items: center; gap: 6px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600; color: var(--cw-text-1); }
.cw-time-urgent { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.cw-time-urgent-label { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); white-space: nowrap; }
.cw-time-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); background: var(--cw-surface-2); color: var(--cw-text-2); font-family: inherit; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); cursor: pointer; transition: background var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease), color var(--cw-dur-fast) var(--cw-ease); }
.cw-time-chip b { font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); font-weight: 500; font-variant-numeric: tabular-nums; }
.cw-time-chip:hover { background: var(--cw-surface-3); color: var(--cw-text-1); }
.cw-time-chip.active { border-color: var(--cw-accent); color: var(--cw-accent); }
.cw-time-chip.clear { color: var(--cw-text-3); }
.cw-time-toolbar-actions { display: flex; align-items: center; gap: 6px; margin-left: auto; }
.cw-time-section { border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); background: var(--cw-surface-1); min-width: 0; overflow: hidden; }
.cw-time-section-head-row { display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; min-width: 0; padding: 10px 12px; background: var(--cw-surface-2); }
.cw-time-section-head { flex: 1 1 220px; display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; width: auto; min-width: 0; padding: 0; border: none; background: transparent; color: var(--cw-text-1); font-family: inherit; font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); text-align: left; cursor: pointer; }
.cw-time-section-head:hover { background: transparent; }
.cw-time-caret { display: inline-flex; flex: none; color: var(--cw-text-3); }
.cw-time-caret .cw-icon { width: 12px; height: 12px; }
.cw-time-ms { min-width: 0; font-weight: 600; color: var(--cw-text-1); overflow-wrap: anywhere; }
.cw-time-section-head .cw-note { min-width: 0; overflow-wrap: anywhere; }
.cw-time-section-head .cw-time-count { flex: none; }
.cw-time-section-status { margin-left: auto; min-width: 0; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); overflow-wrap: anywhere; text-align: right; }
.cw-time-count { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; padding: 0 5px; border-radius: var(--cw-radius-pill); background: var(--cw-surface-3); color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); font-weight: 400; font-variant-numeric: tabular-nums; }
.cw-time-groups { display: flex; flex-direction: column; min-width: 0; padding: 2px 12px 10px; }
.cw-time-group { min-width: 0; padding: 4px 0 2px; border-top: 1px dashed var(--cw-line); }
.cw-time-group:first-child { border-top: none; }
.cw-time-subhead { display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; width: 100%; padding: 5px 4px; border: none; border-radius: var(--cw-radius-s); background: transparent; color: var(--cw-text-2); font-family: inherit; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); text-align: left; cursor: pointer; transition: background var(--cw-dur-fast) var(--cw-ease); }
.cw-time-subhead:hover { background: var(--cw-surface-2); }
.cw-time-group-label { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); font-weight: 600; color: var(--cw-text-1); }
.cw-time-group.tone-attention .cw-time-group-label { color: var(--cw-danger-text); }
.cw-time-group.tone-done .cw-time-group-label { color: var(--cw-success); }
.cw-time-group.tone-cancelled .cw-time-group-label { color: var(--cw-text-3); }
.cw-time-subhead .cw-hint { margin-left: auto; min-width: 0; overflow-wrap: anywhere; }
.cw-time-rows { display: flex; flex-direction: column; min-width: 0; }
.cw-time-row {
  display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap;
  width: 100%; min-width: 0; padding: 6px 4px; border: none; border-top: 1px dashed var(--cw-line);
  background: transparent; color: var(--cw-text-1); font-family: inherit;
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); text-align: left; cursor: pointer;
  border-radius: var(--cw-radius-s);
  transition: background var(--cw-dur-fast) var(--cw-ease);
}
.cw-time-rows .cw-time-row:first-child { border-top: none; }
.cw-time-row:hover { background: var(--cw-surface-2); }
.cw-time-row .cw-identity-chip { flex: 0 1 auto; min-width: 0; }
.cw-time-row .cw-identity-role { display: none; }
.cw-time-row .cw-card-id, .cw-time-row .cw-prio, .cw-time-row .cw-tag, .cw-time-due, .cw-time-done { flex: none; }
.cw-time-title { flex: 1 1 180px; min-width: 0; font-weight: 500; overflow-wrap: anywhere; }
.cw-time-status.st-blocked, .cw-time-status.st-failed { color: var(--cw-danger-text); }
.cw-time-status.st-done { color: var(--cw-success); }
.cw-time-status.st-cancelled { color: var(--cw-text-3); }
.cw-time-due { font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-text-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cw-time-due.danger { color: var(--cw-danger-text); }
.cw-time-due.warn { color: var(--cw-warn); }
.cw-time-due.normal { color: var(--cw-text-2); }
.cw-time-due.muted, .cw-time-due.none { color: var(--cw-text-3); }
.cw-time-done { color: var(--cw-success); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cw-time-empty { padding: var(--cw-sp-2) 2px; font-size: var(--cw-fs-meta); line-height: 1.55; color: var(--cw-text-2); }
.cw-time-empty-view { padding: var(--cw-sp-5) var(--cw-sp-4); border: 1px dashed var(--cw-line); border-radius: var(--cw-radius-m); color: var(--cw-text-2); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); text-align: center; }
.cw-time-row:focus-visible, .cw-time-subhead:focus-visible, .cw-time-section-head:focus-visible, .cw-time-chip:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }

.cw-approval-banner { margin: var(--cw-sp-3) var(--cw-sp-4) 0; padding: var(--cw-sp-2) 10px var(--cw-sp-2) var(--cw-sp-3); }
.cw-approval-head { display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; color: var(--cw-text-2); }
.cw-approval-kicker { display: inline-flex; align-items: center; gap: 5px; color: var(--cw-accent); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600; letter-spacing: .02em; }
.cw-approval-kicker .cw-icon { width: 13px; height: 13px; }
.cw-approval-count { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); }
.cw-approval-sub { margin-left: auto; color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-approval-row { flex-wrap: wrap; }
.cw-approval-row .cw-identity-chip { flex: 0 1 auto; min-width: 0; }
.cw-approval-row .cw-approval-text { flex: 1 1 200px; }
.cw-approval-row .cw-btn { margin-left: auto; }
.cw-approval-card-title { flex-wrap: wrap; }
.cw-approval-card-title .cw-identity-chip { flex: 0 1 auto; min-width: 0; max-width: 100%; }
.cw-approval-card-title > span:last-child { flex: 1 1 auto; min-width: 0; }

@media (min-width: 1280px) {
  .cw-dialog { flex: 0 0 var(--cw-dock-w); width: var(--cw-dock-w); max-width: 44%; }
}

/* ------------------------------------------------------------------ T-39 steward dock / chat / plan card */
.cw-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.cw-dialog-head { padding: 10px 14px; gap: 8px; }
.cw-dialog-head .cw-identity-chip { min-width: 0; }
.cw-dialog-scroll { padding: 14px; gap: 14px; }
.cw-dialog-empty {
  color: var(--cw-text-2); font-size: var(--cw-fs-secondary); line-height: 1.65;
  padding: 13px 14px; border: 1px dashed var(--cw-line); border-radius: var(--cw-radius-m);
  background: color-mix(in srgb, var(--cw-surface-2) 55%, transparent);
}
.cw-dialog-empty b { color: var(--cw-text-1); font-weight: 600; }

.cw-alert { padding: 10px 11px; gap: 7px; border-radius: var(--cw-radius-m); }
.cw-alert-head { display: flex; align-items: center; gap: 6px; color: var(--cw-warn); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-alert.error .cw-alert-head { color: var(--cw-danger-text); }
.cw-alert-head .cw-icon { width: 13px; height: 13px; flex: none; }
.cw-alert-head b { font-weight: 600; letter-spacing: .01em; }
.cw-alert-kind { margin-left: auto; color: var(--cw-text-3); font-weight: 400; white-space: nowrap; }
.cw-alert-body { color: var(--cw-text-1); font-size: var(--cw-fs-secondary); line-height: 1.55; overflow-wrap: anywhere; }
.cw-alert .cw-actions { gap: 6px; flex-wrap: wrap; }

.cw-msg {
  max-width: 100%; padding: 0; border: none; border-radius: 0;
  font-size: var(--cw-fs-secondary); line-height: 1.6; white-space: normal;
  display: flex; align-items: flex-start; gap: 8px; align-self: stretch;
}
.cw-msg.assistant, .cw-msg.user { max-width: 100%; padding: 0; border: none; background: transparent; align-self: stretch; }
.cw-msg.user { justify-content: flex-end; }
.cw-msg-avatar { flex: none; margin-top: 2px; }
.cw-msg-body { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; max-width: 90%; flex: 0 1 auto; }
.cw-msg.user .cw-msg-body { align-items: flex-end; max-width: 88%; margin-left: auto; }
.cw-msg-role { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin: 0; color: var(--cw-text-3); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-msg-author { color: var(--cw-text-1); font-weight: 600; }
.cw-msg-role-title { color: var(--cw-text-2); }
.cw-msg-time { color: var(--cw-text-3); }
.cw-msg-bubble {
  max-width: 100%; padding: 9px 11px;
  border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m);
  background: var(--cw-surface-2); color: var(--cw-text-1);
  font-size: var(--cw-fs-secondary); line-height: 1.6;
  white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
}
.cw-msg.assistant .cw-msg-bubble { border-bottom-left-radius: var(--cw-radius-s); }
.cw-msg.user .cw-msg-bubble { background: var(--cw-surface-3); border-color: var(--cw-line-strong); border-bottom-right-radius: var(--cw-radius-s); }
.cw-msg-attachments { margin: 0; max-width: 100%; }
.cw-msg.user .cw-msg-attachments { justify-content: flex-end; }
.cw-msg-att-file { background: var(--cw-surface-2); max-width: 100%; }

.cw-dialog-input { padding: 12px 14px 14px; gap: 8px; }
.cw-composer { gap: 8px; }
.cw-composer-row { gap: 8px; }
.cw-plus-btn {
  width: 32px; height: 32px; border-radius: var(--cw-radius-control);
  border: 1px solid var(--cw-line); background: var(--cw-surface-2); color: var(--cw-text-2);
  display: inline-flex; align-items: center; justify-content: center;
}
.cw-plus-btn:hover { background: var(--cw-surface-3); border-color: var(--cw-line-strong); color: var(--cw-text-1); }
.cw-plus-menu { border-color: var(--cw-line-strong); box-shadow: var(--cw-shadow-overlay); }
.cw-plus-menu-item { gap: 7px; }
.cw-plus-menu-item .cw-icon { width: 13px; height: 13px; color: var(--cw-text-2); }
.cw-attach-rail { gap: 8px; padding: 2px 0 3px; }
.cw-attach-file { background: var(--cw-surface-2); border-color: var(--cw-line); }
.cw-attach-image { border-color: var(--cw-line-strong); }
.cw-attach-remove { border-color: var(--cw-line); background: var(--cw-surface-3); color: var(--cw-text-1); }
.cw-dialog-input .cw-actions { gap: 6px; align-items: center; flex-wrap: wrap; }
.cw-dialog-input .cw-actions .cw-hint { flex: 1 1 140px; }

.cw-plan { padding: 14px; gap: 9px; border-color: var(--cw-line-strong); box-shadow: var(--cw-shadow-card); }
.cw-plan-header { gap: 7px; padding-bottom: 8px; border-bottom-color: var(--cw-line-strong); }
.cw-plan-byline { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-plan-byline b { color: var(--cw-text-1); font-weight: 600; }
.cw-plan-byline .cw-note { margin-left: auto; }
.cw-plan-mode-note {
  padding: 6px 8px; border-left: 2px solid var(--cw-line-strong); border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-surface-2) 55%, transparent);
  font-size: var(--cw-fs-meta); line-height: 1.55; color: var(--cw-text-2); overflow-wrap: anywhere;
}
.cw-plan-summary { gap: 4px; padding: 9px 10px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m); background: var(--cw-surface-2); }
.cw-plan-summary-label { color: var(--cw-text-3); letter-spacing: .02em; }
.cw-plan-stat { padding: 2px 7px; gap: 5px; }
.cw-plan-stat .cw-avatar { flex: none; }
.cw-plan-overview.compact .cw-plan-stat { padding: 1px 6px; gap: 4px; }
.cw-plan-task { padding: 10px; gap: 7px; border-radius: var(--cw-radius-m); background: var(--cw-surface-2); }
.cw-plan-task-overview { gap: 7px; }
.cw-plan-box-tag { gap: 5px; }
.cw-plan-box-tag .cw-avatar { flex: none; }
.cw-plan-l2-tag { padding: 2px 7px; gap: 4px; }
.cw-plan-l4 { padding-top: 5px; border-top-color: var(--cw-line); }
.cw-plan-criteria-toggle .cw-icon, .cw-plan-toggle .cw-icon { width: 12px; height: 12px; color: var(--cw-text-3); flex: none; }
.cw-plan-caret { width: 12px; display: inline-flex; align-items: center; justify-content: center; }
.cw-plan-actions { gap: 6px; padding: 9px; border-radius: var(--cw-radius-m); background: var(--cw-surface-1); }
.cw-plan-actions-label { letter-spacing: .03em; color: var(--cw-text-3); }
.cw-plan-actions .cw-actions { gap: 6px; }
.cw-plan-question { border-color: color-mix(in srgb, var(--cw-warn) 42%, var(--cw-line)); background: color-mix(in srgb, var(--cw-warn) 4%, var(--cw-surface-1)); }
.cw-question-head { gap: 6px; }
.cw-question-title { flex: 1 1 auto; min-width: 0; font-weight: 600; color: var(--cw-text-1); }
.cw-question-text { white-space: pre-wrap; color: var(--cw-text-1); font-size: var(--cw-fs-secondary); line-height: 1.6; overflow-wrap: anywhere; }

/* ------------------------------------------------------------------ T-40 settings page */
.cw-settings {
  display: grid; grid-template-columns: var(--cw-settings-nav-w) minmax(0, 1fr);
  gap: var(--cw-sp-6); align-items: start;
  padding: 0 var(--cw-sp-4) var(--cw-sp-8);
}
.cw-settings-nav {
  position: sticky; top: 0; align-self: start; min-width: 0;
  display: flex; flex-direction: column; gap: 2px; padding-top: 4px;
}
.cw-settings-nav-label {
  padding: 6px 10px 8px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta);
  color: var(--cw-text-3); letter-spacing: .08em; font-weight: 600;
}
.cw-settings-nav-item {
  display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0;
  padding: 8px 10px; border: none; border-left: 2px solid transparent; border-radius: var(--cw-radius-control);
  background: transparent; color: var(--cw-text-2); cursor: pointer; text-align: left;
  font-family: inherit; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary);
  transition: background var(--cw-dur-fast) var(--cw-ease), color var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease);
}
.cw-settings-nav-item .cw-icon { width: 14px; height: 14px; flex: none; color: var(--cw-text-3); }
.cw-settings-nav-item:hover { background: var(--cw-surface-2); color: var(--cw-text-1); }
.cw-settings-nav-item.active {
  background: color-mix(in srgb, var(--cw-surface-2) 82%, transparent);
  color: var(--cw-text-1); border-left-color: var(--cw-accent); font-weight: 600;
}
.cw-settings-nav-item.active .cw-icon { color: var(--cw-accent); }
.cw-settings-nav-note {
  margin-top: 10px; padding: 12px 10px 0; border-top: 1px solid var(--cw-line);
  font-size: var(--cw-fs-meta); line-height: 1.6; color: var(--cw-text-3);
}
.cw-settings-content { min-width: 0; width: 100%; max-width: 880px; display: flex; flex-direction: column; gap: var(--cw-sp-4); }
.cw-settings-header {
  position: sticky; top: 0; z-index: 5;
  display: flex; align-items: flex-end; justify-content: space-between; gap: var(--cw-sp-4); flex-wrap: wrap;
  padding: 8px 2px 10px; background: var(--cw-canvas-glow), var(--cw-canvas);
}
.cw-settings-header-main { min-width: 0; }
.cw-settings-kicker { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); letter-spacing: .02em; }
.cw-settings-eyebrow { margin-top: 6px; font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); letter-spacing: .14em; color: var(--cw-text-3); }
.cw-settings-title {
  margin: 6px 0 0; font-size: var(--cw-fs-page); line-height: var(--cw-lh-page);
  font-weight: var(--cw-fw-page); letter-spacing: var(--cw-tracking-page); color: var(--cw-text-1);
}
.cw-settings-current { font-size: var(--cw-fs-meta); line-height: 1.5; color: var(--cw-text-3); max-width: 320px; text-align: right; }
.cw-settings-section { padding: var(--cw-section-pad); scroll-margin-top: 12px; }
.cw-section-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: var(--cw-sp-3); }
.cw-section-head h3, .cw-settings-section .cw-section-head h3 { margin: 0; }
.cw-settings-section-sub { margin-left: auto; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-3); font-weight: 400; }
.cw-settings-subcard {
  display: flex; flex-direction: column; gap: 8px; min-width: 0;
  padding: var(--cw-sp-3) 14px; margin-bottom: var(--cw-sp-3);
  border: 1px solid var(--cw-line); border-radius: var(--cw-radius-m);
  background: var(--cw-surface-2);
}
.cw-settings-subcard:last-child { margin-bottom: 0; }
.cw-settings-subcard h4 {
  margin: 0; font-size: var(--cw-fs-card); line-height: var(--cw-lh-card);
  font-weight: var(--cw-fw-card); letter-spacing: -.01em; color: var(--cw-text-1);
}
.cw-settings-lead { line-height: 1.65; color: var(--cw-text-2); overflow-wrap: anywhere; }
.cw-settings-section .cw-field { margin-bottom: 8px; }
.cw-settings-section .cw-field:last-child { margin-bottom: 0; }
.cw-settings-section .cw-actions { flex-wrap: wrap; row-gap: 8px; align-items: center; }
.cw-settings-save-row { margin-top: 4px; }
.cw-settings-footnote { line-height: 1.6; margin-top: 2px; overflow-wrap: anywhere; }
.cw-settings-session-hint { line-height: 1.65; overflow-wrap: anywhere; }
.cw-settings-rebind { flex: 1 1 200px; min-width: 160px; max-width: 320px; }
.cw-settings-steward-card {
  display: flex; align-items: center; gap: var(--cw-sp-3); flex-wrap: wrap; min-width: 0;
  padding: var(--cw-sp-3) 14px; margin-bottom: var(--cw-sp-3);
  border: 1px solid color-mix(in srgb, var(--cw-id-color) 32%, var(--cw-line));
  border-radius: var(--cw-radius-m); background: color-mix(in srgb, var(--cw-id-color) 5%, var(--cw-surface-2));
}
.cw-settings-steward-card .cw-avatar, .cw-settings-id-card .cw-avatar { flex: none; }
.cw-settings-who { flex: 1 1 180px; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.cw-settings-who-name { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); font-weight: 600; color: var(--cw-text-1); overflow-wrap: anywhere; }
.cw-settings-who-name span { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 500; color: var(--cw-text-2); }
.cw-settings-who-role { font-size: var(--cw-fs-meta); line-height: 1.5; color: var(--cw-text-2); overflow-wrap: anywhere; }
.cw-settings-id-color { display: inline-flex; align-items: center; gap: 5px; flex: none; font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-text-2); white-space: nowrap; }
.cw-settings-id-color i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; border: 1px solid color-mix(in srgb, var(--cw-text-1) 20%, transparent); }
.cw-settings-id-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: var(--cw-sp-2); }
.cw-settings-id-card {
  display: flex; align-items: center; gap: var(--cw-sp-2); flex-wrap: wrap; min-width: 0;
  padding: 10px; border: 1px solid color-mix(in srgb, var(--cw-id-color) 26%, var(--cw-line));
  border-radius: var(--cw-radius-m); background: color-mix(in srgb, var(--cw-id-color) 4%, var(--cw-surface-2));
}
.cw-settings-id-card .cw-settings-who { flex: 1 1 110px; }
.cw-settings-team-actions { margin-top: var(--cw-sp-3); gap: var(--cw-sp-2); align-items: center; }
.cw-settings-team-actions .cw-hint { flex: 1 1 260px; line-height: 1.55; }

.cw-settings-auto-card { border-color: color-mix(in srgb, var(--cw-accent) 34%, var(--cw-line)); background: color-mix(in srgb, var(--cw-accent) 4%, var(--cw-surface-2)); }
.cw-settings-auto-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cw-auto-toggle { display: inline-flex; align-items: center; gap: 9px; flex: 1 1 auto; min-width: 0; color: var(--cw-text-1); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); cursor: pointer; }
.cw-auto-toggle b { font-weight: 600; overflow-wrap: anywhere; }
.cw-auto-toggle .cw-chip { flex: none; }
.cw-settings-auto-tag { flex: none; font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-accent); padding: 1px 6px; border: 1px solid color-mix(in srgb, var(--cw-accent) 32%, transparent); border-radius: var(--cw-radius-s); background: color-mix(in srgb, var(--cw-accent) 6%, transparent); }
.cw-switch {
  appearance: none; -webkit-appearance: none; flex: none; width: 30px; height: 18px; margin: 0; padding: 0;
  border: 1px solid var(--cw-line-strong); border-radius: var(--cw-radius-pill);
  background: var(--cw-surface-3); position: relative; cursor: pointer;
  transition: background var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease);
}
.cw-switch::after { content: ''; position: absolute; left: 2px; top: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--cw-text-2); transition: transform var(--cw-dur-fast) var(--cw-ease), background var(--cw-dur-fast) var(--cw-ease); }
.cw-switch:checked { background: var(--cw-accent); border-color: var(--cw-accent); }
.cw-switch:checked::after { transform: translateX(12px); background: var(--cw-accent-ink); }
.cw-switch:disabled { opacity: .4; cursor: not-allowed; }
.cw-settings-auto-hint { line-height: 1.65; color: var(--cw-text-2); overflow-wrap: anywhere; }
.cw-settings-radio-row { gap: 8px 14px; align-items: center; }
.cw-settings-board-toggles { gap: 8px 14px; align-items: center; }
.cw-settings-milestone { gap: 8px; flex-wrap: wrap; }
.cw-settings-milestone-desc { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
.cw-settings-danger {
  display: flex; flex-direction: column; gap: 8px; margin-top: var(--cw-sp-2);
  padding: var(--cw-sp-3) 14px; border: 1px solid color-mix(in srgb, var(--cw-danger) 45%, var(--cw-line));
  border-radius: var(--cw-radius-m); background: color-mix(in srgb, var(--cw-danger) 5%, var(--cw-surface-1));
}
.cw-settings-danger-head { display: flex; align-items: center; gap: 6px; color: var(--cw-danger-text); }
.cw-settings-danger-head .cw-icon { width: 14px; height: 14px; flex: none; }
.cw-settings-danger-head h4 { margin: 0; font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); font-weight: 600; color: var(--cw-danger-text); }
.cw-settings-danger .cw-hint { line-height: 1.65; overflow-wrap: anywhere; }
.cw-btn-danger-solid { background: var(--cw-danger); border-color: var(--cw-danger); color: var(--cw-text-inverse); }
.cw-btn-danger-solid:hover { background: color-mix(in srgb, var(--cw-danger) 88%, var(--cw-text-inverse)); border-color: color-mix(in srgb, var(--cw-danger) 88%, var(--cw-text-inverse)); color: var(--cw-text-inverse); }

@media (max-width: 900px) {
  .cw-settings { grid-template-columns: minmax(0, 1fr); gap: var(--cw-sp-2); padding: 0 var(--cw-sp-3) var(--cw-sp-6); }
  .cw-settings-nav {
    position: sticky; top: 0; z-index: 6; flex-direction: row; align-items: center; gap: 4px;
    height: 48px; box-sizing: border-box;
    overflow-x: auto; overflow-y: hidden; padding: 6px 0; margin: 0;
    background: var(--cw-surface-1); border-bottom: 1px solid var(--cw-line); scrollbar-width: thin;
  }
  .cw-settings-header { position: sticky; top: 48px; z-index: 5; padding: 8px 2px 10px; background: var(--cw-canvas-glow), var(--cw-canvas); }
  .cw-settings-nav-label, .cw-settings-nav-note { display: none; }
  .cw-settings-nav-item { flex: 0 0 auto; width: auto; padding: 6px 10px; border-left: none; border-bottom: 2px solid transparent; border-radius: var(--cw-radius-s); white-space: nowrap; }
  .cw-settings-nav-item.active { border-left-color: transparent; border-bottom-color: var(--cw-accent); background: var(--cw-surface-2); }
  .cw-settings-content { max-width: none; }
  .cw-settings-header { align-items: flex-start; }
  .cw-settings-current { text-align: left; max-width: none; }
}
@media (max-width: 600px) {
  .cw-settings { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-settings-section { padding: var(--cw-sp-3); }
  .cw-settings-id-grid { grid-template-columns: 1fr; }
  .cw-settings-team-actions .cw-btn { width: 100%; justify-content: center; }
  .cw-settings-auto-head { align-items: flex-start; }
  .cw-auto-toggle { align-items: flex-start; }
  .cw-settings-steward-actions .cw-btn, .cw-settings-rebind { width: 100%; max-width: none; flex: 1 1 100%; }
}

/* ------------------------------------------------------------------ reusable tooltip component */
.cw-tooltip {
  position: fixed; z-index: 1400;
  max-width: 280px;
  padding: 6px 8px;
  border-radius: var(--cw-radius-s);
  background: var(--cw-surface-3);
  color: var(--cw-text-1);
  border: 1px solid var(--cw-line-strong);
  box-shadow: var(--cw-shadow-overlay);
  font-size: var(--cw-fs-meta);
  line-height: var(--cw-lh-meta);
  pointer-events: none;
}

/* ------------------------------------------------------------------ responsive (breakpoints in tokens.js) */
@media (max-width: 1279px) {
  .cw-roster { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cw-member-card.is-featured { grid-column: span 2; }
}
@media (max-width: 920px) {
  .cw-roster { grid-template-columns: 1fr; }
  .cw-member-card.is-featured { grid-column: auto; }
  .cw-team-stats { margin-left: 0; }
  .cw-roster-actions { margin-left: 0; }
  .cw-dialog {
    position: fixed; right: 0; top: 0; bottom: 0; z-index: 900;
    width: min(var(--cw-dock-w), 94vw);
    max-width: none;
    box-shadow: var(--cw-shadow-overlay);
  }
  .cw-dialog.closed { display: none; }
}
@media (max-width: 600px) {
  .cw-top, .cw-tabs, .cw-filters { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-board { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-page { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-modal { width: 100%; max-height: 92vh; }
  .cw-modal.narrow { width: 100%; }
  .cw-toast { max-width: 94vw; }
  .cw-member-head { flex-wrap: wrap; }
  .cw-member-head .cw-status-badge { margin-left: 0; }
  .cw-member-kv { grid-template-columns: 64px minmax(0, 1fr); }
  .cw-roster-actions { width: 100%; }
}

/* ------------------------------------------------------------------ T-38 narrow / wrap */
/* T-10/R-15 compact "自主里程碑" overview: default summary row + progressive disclosure */
.cw-autonomy-panel { padding: 5px 10px; gap: 3px; margin-top: 6px; }
.cw-autonomy-head { align-items: center; gap: 4px 8px; }
.cw-autonomy-title { flex: 1 1 auto; gap: 4px 6px; }
.cw-autonomy-head-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-left: auto; }
.cw-autonomy-head-actions .cw-btn { min-height: 24px; padding: 3px 8px; font-size: var(--cw-fs-meta); }
.cw-autonomy-head-actions .cw-icon { width: 11px; height: 11px; }
.cw-autonomy-panel .cw-offpeak-panel-line { padding: 2px 7px; gap: 6px; min-height: 24px; }
.cw-offpeak-next { flex: none; white-space: nowrap; }
.cw-offpeak-mode { flex: none; white-space: nowrap; padding-left: 6px; border-left: 1px solid var(--cw-line); color: var(--cw-text-3); }
.cw-autonomy-ms-list { gap: 2px; }
.cw-autonomy-ms { padding: 2px 6px; gap: 4px 6px; }
.cw-autonomy-ms-name { flex: 0 1 auto; max-width: min(40ch, 100%); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal; }
.cw-autonomy-start { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal; }
.cw-autonomy-panel .cw-autonomy-ms.is-offpeak .cw-autonomy-start { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; overflow-wrap: normal; }
.cw-autonomy-ms-actions { flex: 0 0 auto; gap: 2px; flex-wrap: nowrap; margin-left: auto; }
.cw-autonomy-ms-actions .cw-btn { min-height: 24px; padding: 2px 7px; }
.cw-autonomy-details-toggle, .cw-autonomy-audit-toggle { flex: none; }
.cw-autonomy-details { border-top: 1px solid var(--cw-line); padding-top: 6px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cw-autonomy-details-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-autonomy-details-head .cw-hint { min-width: 0; overflow-wrap: anywhere; }
.cw-autonomy-detail-block { display: flex; flex-direction: column; gap: 3px; min-width: 0; padding: 5px 7px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-2); }
.cw-autonomy-details-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.cw-autonomy-details-line .cw-offpeak-window, .cw-autonomy-details-line .cw-hint { min-width: 0; overflow-wrap: anywhere; }
.cw-autonomy-detail-list { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.cw-autonomy-detail-row { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 4px 7px; border: 1px dashed var(--cw-line); border-radius: var(--cw-radius-s); }
.cw-autonomy-detail-title { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-autonomy-detail-title b { min-width: 0; overflow-wrap: anywhere; }
.cw-autonomy-detail-row .cw-hint { overflow-wrap: anywhere; }

@media (max-width: 920px) {
.cw-top { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-tabs { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); overflow-x: auto; }
  .cw-team-strip { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-filters { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-board { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-time-view { padding-left: var(--cw-sp-3); padding-right: var(--cw-sp-3); }
  .cw-approval-banner { margin-left: var(--cw-sp-3); margin-right: var(--cw-sp-3); }
  .cw-approval-sub { margin-left: 0; }
  .cw-time-toolbar-actions { margin-left: 0; }
  .cw-autonomy-panel { margin-left: var(--cw-sp-3); margin-right: var(--cw-sp-3); }
  .cw-autonomy-ms-actions { margin-left: 0; }
  .cw-autonomy-ms-hint { flex-basis: 100%; }
  .cw-time-ms-actions { margin-left: 0; }
  .cw-time-ms-start-wrap { flex: 1 1 100%; }
  .cw-time-section-status { margin-left: 0; text-align: left; }
  .cw-time-subhead .cw-hint { margin-left: 0; }
  .cw-more-menu { right: var(--cw-sp-3); }
}
@media (max-width: 600px) {
  .cw-brand-sub { display: none; }
  .cw-top { gap: 6px; }
  .cw-project-picker { max-width: 100%; flex: 1 1 160px; }
  .cw-project-picker .cw-select { max-width: 100%; width: 100%; }
  .cw-tabs { height: auto; min-height: var(--cw-tabbar-h); flex-wrap: wrap; padding-top: 4px; padding-bottom: 4px; }
  .cw-tab { height: auto; padding-top: 8px; padding-bottom: 8px; }
  .cw-seg { margin-left: auto; }
  .cw-team-strip { flex-wrap: wrap; }
  .cw-strip-label { width: 100%; }
  .cw-strip-chip { max-width: 100%; }
  .cw-search-wrap { max-width: none; flex-basis: 100%; }
  .cw-filters .cw-spacer { display: none; }
  .cw-filter-select { flex: 1 1 140px; max-width: none; }
  .cw-time-toolbar { padding: 8px; }
  .cw-time-urgent { flex: 1 1 100%; }
  .cw-time-row .cw-time-title { flex-basis: 100%; }
  .cw-time-row .cw-time-due { margin-left: auto; }
}

/* ------------------------------------------------------------------ reduced motion */
@media (prefers-reduced-motion: reduce) {
  .cw-root *, .cw-root *::before, .cw-root *::after,
  .cw-overlay *, .cw-overlay *::before, .cw-overlay *::after {
    animation: none !important;
    animation-duration: .01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .01ms !important;
    scroll-behavior: auto !important;
  }
}

/* ------------------------------------------------------------------ T-13/R-16 steward chat + plan confirmation upgrade */

/* --- dialog: bigger default, wide, fullscreen, drag/keyboard width (persisted in localStorage) --- */
.cw-dialog { position: relative; }
@media (min-width: 921px) and (max-width: 1279px) {
  .cw-dialog { flex: 0 0 480px; width: 480px; max-width: 48%; }
}
@media (min-width: 1280px) and (max-width: 1439px) {
  .cw-dialog { flex: 0 0 560px; width: 560px; max-width: 46%; }
}
@media (min-width: 1440px) {
  .cw-dialog { flex: 0 0 600px; width: 600px; max-width: 46%; }
}
@media (min-width: 921px) {
  .cw-dialog.has-width:not(.is-wide):not(.is-fullscreen) { flex: 0 0 var(--cw-dialog-w); width: var(--cw-dialog-w); max-width: 62%; }
}
.cw-dialog.is-wide { flex: 0 0 min(820px, 60vw); width: min(820px, 60vw); max-width: 60%; }
.cw-dialog.is-fullscreen {
  position: fixed; inset: 0; z-index: 900;
  flex: none; width: 100vw; max-width: none; height: 100vh;
  border-left: none; border-radius: 0;
  box-shadow: var(--cw-shadow-overlay);
}
.cw-dialog.is-fullscreen .cw-dialog-grip { display: none; }
.cw-dialog.is-fullscreen .cw-dialog-scroll { padding-left: max(14px, calc((100vw - 1080px) / 2)); padding-right: max(14px, calc((100vw - 1080px) / 2)); }
@media (max-width: 920px) {
  .cw-dialog { width: min(94vw, 560px); }
  .cw-dialog.is-wide { width: min(94vw, 820px); max-width: none; }
  .cw-dialog.is-fullscreen { width: 100vw; }
}
.cw-dialog-grip {
  position: absolute; left: 0; top: 0; bottom: 0; width: 9px; z-index: 6;
  cursor: col-resize; touch-action: none; background: transparent;
}
.cw-dialog-grip::after {
  content: ''; position: absolute; left: 2px; top: 50%; transform: translateY(-50%);
  width: 3px; height: 44px; border-radius: var(--cw-radius-pill);
  background: color-mix(in srgb, var(--cw-text-2) 46%, transparent);
  opacity: .6; transition: opacity var(--cw-dur-fast) var(--cw-ease), background var(--cw-dur-fast) var(--cw-ease);
}
.cw-dialog-grip:hover::after, .cw-dialog-grip:focus-visible::after { opacity: 1; background: var(--cw-focus); }
.cw-dialog-grip:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: -2px; border-radius: 2px; }
.cw-dialog-head { flex-wrap: wrap; row-gap: 6px; }
.cw-dialog-head .cw-btn { flex: 0 0 auto; }
.cw-dialog-head .cw-dialog-wide-toggle, .cw-dialog-head .cw-dialog-full-toggle { padding-inline: 8px; }

/* --- chat scroll: content wrapper + "jump to bottom / new messages" button --- */
.cw-dialog-content { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.cw-chat-jump-wrap { position: relative; height: 0; flex: 0 0 auto; z-index: 4; pointer-events: none; }
.cw-chat-jump {
  position: absolute; right: 16px; bottom: 10px; pointer-events: auto;
  display: inline-flex; align-items: center; gap: 4px;
  padding: 5px 10px; border-radius: var(--cw-radius-pill);
  border: 1px solid var(--cw-line-strong); background: var(--cw-surface-3); color: var(--cw-text-1);
  font-family: inherit; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600;
  cursor: pointer; box-shadow: var(--cw-shadow-overlay);
  transition: background var(--cw-dur-fast) var(--cw-ease), border-color var(--cw-dur-fast) var(--cw-ease), transform var(--cw-dur-fast) var(--cw-ease);
}
.cw-chat-jump:hover { background: var(--cw-surface-2); border-color: var(--cw-text-2); }
.cw-chat-jump:active { transform: translateY(1px); }
.cw-chat-jump:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }
.cw-chat-jump .cw-icon { width: 12px; height: 12px; }
.cw-chat-jump.has-new { border-color: color-mix(in srgb, var(--cw-accent) 60%, var(--cw-line)); background: color-mix(in srgb, var(--cw-accent) 13%, var(--cw-surface-3)); color: var(--cw-text-1); }
.cw-chat-jump.has-new .cw-icon { color: var(--cw-accent); }

/* --- plan confirmation: layout shell (main column + independent overlap column) --- */
.cw-plan { container-type: inline-size; }
.cw-plan-shell { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 214px); gap: 10px; align-items: start; min-width: 0; }
.cw-plan-main { min-width: 0; display: flex; flex-direction: column; gap: 8px; }
@container (max-width: 430px) {
  .cw-plan-shell { grid-template-columns: minmax(0, 1fr); }
  .cw-plan-overlap-col { position: static; }
}
.cw-plan-section-kicker {
  display: inline-flex; align-items: center; gap: 5px; min-width: 0;
  font-family: var(--cw-font-display); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta);
  font-weight: 700; letter-spacing: .06em; color: var(--cw-text-1);
}
.cw-plan-section-kicker .cw-icon { width: 12px; height: 12px; color: var(--cw-text-2); }

/* --- plan confirmation: color blocks, bands and explicit section labels --- */
.cw-plan-header {
  padding: 9px 10px 10px;
  border: 1px solid var(--cw-line);
  border-left: 3px solid color-mix(in srgb, var(--cw-text-2) 62%, transparent);
  border-radius: var(--cw-radius-m);
  background: color-mix(in srgb, var(--cw-surface-2) 84%, transparent);
  gap: 6px;
}
.cw-plan-tasks {
  display: flex; flex-direction: column; gap: 6px; min-width: 0;
  padding: 8px;
  border: 1px solid var(--cw-line);
  border-left: 3px solid var(--cw-line-strong);
  border-radius: var(--cw-radius-m);
  background: color-mix(in srgb, var(--cw-surface-2) 52%, transparent);
}
.cw-plan-tasks .cw-plan-taskbar { padding: 1px 1px 2px; }
.cw-plan-group {
  display: flex; flex-direction: column; gap: 3px; min-width: 0;
  padding: 5px 7px 6px;
  border: 1px solid var(--cw-line);
  border-left-width: 2px;
  border-left-style: solid;
  border-left-color: color-mix(in srgb, var(--cw-text-2) 50%, transparent);
  border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-surface-3) 44%, transparent);
}
.cw-plan-group-label {
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta);
  font-weight: 600; letter-spacing: .03em; color: var(--cw-text-2);
}
.cw-plan-group-l2 { border-left-color: color-mix(in srgb, var(--cw-text-2) 58%, transparent); background: color-mix(in srgb, var(--cw-surface-3) 36%, transparent); }
.cw-plan-group-l3 { border-left-color: color-mix(in srgb, var(--cw-id-bx1) 62%, transparent); background: color-mix(in srgb, var(--cw-id-bx1) 5%, var(--cw-surface-2)); }
.cw-plan-group-l4 { border-left-color: color-mix(in srgb, var(--cw-success) 58%, transparent); background: color-mix(in srgb, var(--cw-success) 5%, var(--cw-surface-2)); }
.cw-plan-group-touches { border-left-color: color-mix(in srgb, var(--cw-warn) 62%, transparent); background: color-mix(in srgb, var(--cw-warn) 5%, var(--cw-surface-2)); }
.cw-plan-task .cw-plan-l4 { border-top: none; padding-top: 0; }
.cw-plan-task .cw-plan-touches { margin-top: 0; }
.cw-plan-task .cw-plan-group-label + .cw-plan-touches .cw-note { display: none; }
.cw-plan-task-overview { gap: 5px; }

/* --- plan confirmation: independent overlap column --- */
.cw-plan-overlap-col {
  min-width: 0; max-width: 100%;
  display: flex; flex-direction: column; gap: 6px;
  padding: 8px;
  border: 1px solid color-mix(in srgb, var(--cw-warn) 42%, var(--cw-line));
  border-left: 3px solid var(--cw-warn);
  border-radius: var(--cw-radius-m);
  background: color-mix(in srgb, var(--cw-warn) 6%, var(--cw-surface-2));
  position: sticky; top: 0; align-self: start;
  box-shadow: var(--cw-shadow-card);
}
.cw-plan-overlap-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; min-width: 0; }
.cw-plan-overlap-title {
  display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0;
  font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); font-weight: 700; color: var(--cw-text-1);
}
.cw-plan-overlap-title > .cw-icon { width: 13px; height: 13px; color: var(--cw-warn); }
.cw-plan-overlap-count {
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600;
  padding: 1px 6px; border-radius: var(--cw-radius-pill);
  border: 1px solid color-mix(in srgb, var(--cw-warn) 46%, transparent);
  background: color-mix(in srgb, var(--cw-warn) 12%, transparent); color: var(--cw-text-1);
  white-space: nowrap;
}
.cw-plan-overlap-toggle { min-height: 24px; padding: 2px 6px; font-size: var(--cw-fs-meta); display: inline-flex; align-items: center; gap: 3px; }
.cw-plan-overlap-toggle .cw-icon { width: 11px; height: 11px; }
.cw-plan-overlap-summary { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-overlap-status { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; color: var(--cw-text-1); }
.cw-overlap-status.pending { color: var(--cw-warn); }
.cw-overlap-status.ok { color: var(--cw-success); }
.cw-overlap-status .cw-icon { width: 12px; height: 12px; }
.cw-overlap-ratio { color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); white-space: nowrap; }
.cw-overlap-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cw-overlap-body[hidden] { display: none; }
.cw-overlap-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
  padding: 4px 6px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-surface-1) 72%, transparent);
}
.cw-overlap-all { font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-1); font-weight: 600; }
.cw-overlap-bar-count { color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); white-space: nowrap; }
.cw-overlap-box-col { display: flex; flex-direction: column; gap: 7px; margin: 0; padding: 0; border: none; background: transparent; border-radius: 0; font-size: var(--cw-fs-secondary); line-height: 1.5; }
.cw-overlap-group { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.cw-plan-overlap-col .cw-overlap-title { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-bottom: 0; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 700; color: var(--cw-text-1); }
.cw-plan-overlap-col .cw-overlap-title .cw-icon { width: 11px; height: 11px; flex: none; color: var(--cw-warn); }
.cw-overlap-items { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.cw-overlap-item {
  display: flex; flex-direction: column; gap: 4px; min-width: 0;
  padding: 6px 7px; border: 1px solid var(--cw-line); border-left: 2px solid var(--cw-line-strong);
  border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-surface-1) 82%, transparent);
}
.cw-overlap-item[data-overlap-checked="true"] { border-color: color-mix(in srgb, var(--cw-success) 42%, var(--cw-line)); border-left-color: var(--cw-success); background: color-mix(in srgb, var(--cw-success) 6%, var(--cw-surface-1)); }
.cw-overlap-item-msg { font-size: var(--cw-fs-secondary); line-height: 1.5; color: var(--cw-text-1); overflow-wrap: anywhere; word-break: break-word; }
.cw-overlap-check { margin-top: 0; align-items: flex-start; gap: 6px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); font-weight: 500; }
.cw-overlap-check input { margin-top: 2px; flex: none; accent-color: var(--cw-accent); }
.cw-overlap-all input { flex: none; accent-color: var(--cw-accent); }
.cw-overlap-alert {
  display: flex; align-items: flex-start; gap: 5px; min-width: 0;
  padding: 5px 6px; border: 1px solid color-mix(in srgb, var(--cw-warn) 46%, var(--cw-line)); border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-warn) 9%, var(--cw-surface-2)); color: var(--cw-text-1);
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); overflow-wrap: anywhere;
}
.cw-overlap-alert .cw-icon { width: 12px; height: 12px; flex: none; color: var(--cw-warn); margin-top: 2px; }
.cw-overlap-foot { margin: 0; font-size: var(--cw-fs-meta); line-height: 1.5; color: var(--cw-text-2); overflow-wrap: anywhere; }

/* --- plan confirmation: bottom action block (accent band, readable gate hint) --- */
.cw-plan-actions {
  padding: 9px 10px 10px;
  background: color-mix(in srgb, var(--cw-accent) 7%, var(--cw-surface-1));
  border: 1px solid color-mix(in srgb, var(--cw-accent) 34%, var(--cw-line-strong));
  border-left: 3px solid var(--cw-accent);
  gap: 6px;
}
.cw-plan-actions-label { display: inline-flex; align-items: center; gap: 5px; color: var(--cw-text-1); font-weight: 700; letter-spacing: .04em; }
.cw-plan-actions-label .cw-icon { width: 12px; height: 12px; color: var(--cw-accent); }
.cw-plan-gate {
  display: flex; align-items: flex-start; gap: 5px; flex-wrap: wrap; min-width: 0;
  padding: 5px 7px; border: 1px solid color-mix(in srgb, var(--cw-warn) 44%, var(--cw-line)); border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-warn) 9%, var(--cw-surface-2)); color: var(--cw-text-1);
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta);
}
.cw-plan-gate > .cw-icon { width: 12px; height: 12px; flex: none; color: var(--cw-warn); margin-top: 2px; }
.cw-plan-gate.ok { border-color: color-mix(in srgb, var(--cw-success) 42%, var(--cw-line)); background: color-mix(in srgb, var(--cw-success) 8%, var(--cw-surface-2)); }
.cw-plan-gate.ok > .cw-icon { color: var(--cw-success); }
.cw-plan-gate-text { flex: 1 1 150px; min-width: 0; overflow-wrap: anywhere; }
.cw-plan-gate-locate { min-height: 22px; padding: 1px 6px; font-size: var(--cw-fs-meta); flex: none; }

@media (max-width: 920px) {
  .cw-plan-overlap-col { position: static; }
  .cw-overlap-all { font-size: var(--cw-fs-meta); }
  .cw-plan-actions { padding: 8px; }
}
@media (max-width: 600px) {
  .cw-plan-shell { grid-template-columns: minmax(0, 1fr); }
  .cw-plan-overlap-col { position: static; }
}

/* T-13/R-16: when the plan shell stacks the overlap column under the main column it must not stick over content. */
@container (max-width: 430px) {
.cw-plan-overlap-col { position: static; }
}

/* ------------------------------------------------------------------ T-11/R-15 task list compact density (board cards + time rows) */

/* density segmented control in the board tab bar (same visual language as the view switch) */
.cw-density-seg { margin-left: 2px; }
.cw-density-seg button { min-width: 38px; }
@media (max-width: 920px) {
  .cw-density-seg { margin-left: 0; }
}

/* board shell in compact density */
.cw-board.is-compact { gap: 6px; padding-top: 8px; }
.cw-board.is-compact .cw-col { padding: 7px; gap: 5px; background: color-mix(in srgb, var(--cw-surface-1) 88%, transparent); }
.cw-board.is-compact .cw-col-head { padding: 2px 2px 4px; }
.cw-col-head-right { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; min-width: 0; }
.cw-col-fold-btn { min-height: 20px; padding: 0 5px; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); flex: none; }
.cw-col-fold-btn:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 1px; }
.cw-col-body { display: flex; flex-direction: column; gap: var(--cw-sp-2); min-width: 0; }
.cw-col-body.is-compact { gap: 3px; }
.cw-col-folded {
  display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0;
  padding: 8px; border: 1px dashed var(--cw-line-strong); border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-surface-2) 55%, transparent);
  color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: 1.55; overflow-wrap: anywhere;
}
.cw-col-folded .cw-icon { width: 12px; height: 12px; vertical-align: -2px; margin-right: 3px; }

/* compact task row: status + id + title + priority on line 1; box/role + key badges on line 2; key warnings on their own line */
.cw-card.cw-card-compact {
  padding: 5px 6px 6px; gap: 3px; min-width: 0;
  border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-surface-2) 74%, transparent);
  box-shadow: none;
  transition: border-color var(--cw-dur-fast) var(--cw-ease), background var(--cw-dur-fast) var(--cw-ease);
}
.cw-card.cw-card-compact:hover { transform: none; background: var(--cw-surface-2); border-color: var(--cw-line-strong); }
.cw-card.cw-card-compact.done { opacity: 1; }
.cw-card.cw-card-compact.running { border-left: 2px solid var(--cw-id-color, var(--cw-status-working)); }
.cw-card.cw-card-compact.review { border-left: 2px solid var(--cw-status-review); }
.cw-card.cw-card-compact.blocked { border-left: 2px solid var(--cw-status-blocked); }
.cw-card.cw-card-compact.paused { border-color: color-mix(in srgb, var(--cw-warn) 48%, var(--cw-line)); }
.cw-card.cw-card-compact:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 1px; }

.cw-row-top { display: flex; align-items: center; gap: 4px; min-width: 0; }
.cw-row-state {
  flex: none; display: inline-flex; align-items: center;
  padding: 0 4px; border-radius: var(--cw-radius-s);
  border: 1px solid var(--cw-line); background: var(--cw-surface-1);
  color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600; white-space: nowrap;
}
.cw-row-state.st-running { color: var(--cw-status-working); border-color: color-mix(in srgb, var(--cw-status-working) 45%, transparent); }
.cw-row-state.st-done { color: var(--cw-success); border-color: color-mix(in srgb, var(--cw-success) 42%, transparent); }
.cw-row-state.st-review, .cw-row-state.st-paused { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent); }
.cw-row-state.st-blocked, .cw-row-state.st-failed { color: var(--cw-danger-text); border-color: color-mix(in srgb, var(--cw-danger) 45%, transparent); }
.cw-row-state.st-draft { color: var(--cw-accent); border-color: color-mix(in srgb, var(--cw-accent) 42%, transparent); }
.cw-row-id { flex: none; font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-text-2); }
.cw-row-title {
  flex: 1 1 auto; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); font-weight: 600; color: var(--cw-text-1);
}
.cw-row-top .cw-prio { flex: none; }
.cw-row-toggle {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; padding: 0; border: 1px solid transparent; border-radius: var(--cw-radius-s);
  background: transparent; color: var(--cw-text-2); cursor: pointer; font-family: inherit;
}
.cw-row-toggle:hover { background: var(--cw-surface-3); color: var(--cw-text-1); border-color: var(--cw-line); }
.cw-row-toggle:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 1px; }
.cw-row-toggle .cw-icon { width: 11px; height: 11px; }

.cw-row-meta { display: flex; align-items: center; gap: 3px 5px; flex-wrap: nowrap; overflow: hidden; min-width: 0; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); color: var(--cw-text-2); }
.cw-row-meta > .cw-row-state, .cw-row-meta > .cw-row-id, .cw-row-meta > .cw-prio { flex: none; }
.cw-row-box { display: inline-flex; align-items: center; gap: 3px; flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; }
.cw-row-box-name { flex: none; color: var(--cw-text-1); font-weight: 600; font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); }
.cw-row-box-role { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--cw-text-2); }

.cw-row-warns { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.cw-row-warn, .cw-row-badge {
  display: inline-flex; align-items: center; gap: 3px; align-self: flex-start;
  max-width: 100%; min-width: 0; padding: 0 4px;
  border-radius: var(--cw-radius-s); border: 1px solid var(--cw-line);
  background: color-mix(in srgb, var(--cw-surface-3) 40%, transparent);
  color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta);
}
.cw-row-warn .cw-icon, .cw-row-badge .cw-icon { width: 10px; height: 10px; flex: none; }
.cw-row-warn-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cw-row-warn.warn, .cw-row-warn.review,
.cw-row-badge.auto.scheduled, .cw-row-badge.auto.paused {
  color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 45%, transparent);
  background: color-mix(in srgb, var(--cw-warn) 7%, transparent);
}
.cw-row-warn.danger, .cw-row-badge.danger {
  color: var(--cw-danger-text); border-color: color-mix(in srgb, var(--cw-danger) 45%, transparent);
  background: color-mix(in srgb, var(--cw-danger) 7%, transparent);
}
.cw-row-badge.action {
  color: var(--cw-accent); border-color: color-mix(in srgb, var(--cw-accent) 45%, transparent);
  background: color-mix(in srgb, var(--cw-accent) 8%, transparent);
}
.cw-row-badge.auto.active {
  color: var(--cw-success); border-color: color-mix(in srgb, var(--cw-success) 45%, transparent);
  background: color-mix(in srgb, var(--cw-success) 7%, transparent);
}
.cw-row-badge.auto.stopped { color: var(--cw-text-2); }
.cw-row-badge.auto.invalid { color: var(--cw-danger-text); border-color: color-mix(in srgb, var(--cw-danger) 45%, transparent); }

/* secondary details stay in the DOM behind hidden until the row is expanded (aria-controls target always exists) */
.cw-row-more { display: flex; flex-direction: column; gap: 5px; min-width: 0; margin-top: 1px; padding-top: 4px; border-top: 1px dashed var(--cw-line); }
.cw-row-more[hidden] { display: none; }
.cw-row-more .cw-plan-touches { margin-top: 0; }
.cw-row-more .cw-gate2-box { margin: 0; }
.cw-row-more .cw-card-branch { padding-top: 4px; }

/* time / milestone list: same density pref, drop secondary due/completion text only (still in task detail) */
.cw-time-view.is-compact { gap: 8px; }
.cw-time-view.is-compact .cw-time-group { padding: 5px 8px; }
.cw-time-view.is-compact .cw-time-row { padding: 2px 0; gap: 6px; }
.cw-time-view.is-compact .cw-time-row .cw-time-due,
.cw-time-view.is-compact .cw-time-row .cw-time-done,
.cw-time-view.is-compact .cw-time-row > .cw-prio { display: none; }
.cw-density-hint { flex: 1 1 100%; min-width: 0; overflow-wrap: anywhere; }

@media (max-width: 600px) {
  .cw-col-head { flex-wrap: wrap; }
  .cw-col-head-right { margin-left: 0; }
}

/* ------------------------------------------------------------------ T-23/R-22 steward chat readability: structured Markdown + wrapping quick choices */
.cw-msg-bubble.cw-md {
  white-space: normal;
  font-size: var(--cw-fs-body);
  line-height: 1.68;
  overflow-wrap: anywhere;
  word-break: break-word;
  min-width: 0;
}
.cw-msg-bubble.cw-md > :first-child { margin-top: 0; }
.cw-msg-bubble.cw-md > :last-child { margin-bottom: 0; }
.cw-md-p { margin: 0 0 8px; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }
.cw-md-heading { color: var(--cw-text-1); font-weight: 700; letter-spacing: 0; margin: 14px 0 6px; white-space: normal; overflow-wrap: anywhere; }
.cw-md-h1 { font-size: var(--cw-fs-page); line-height: var(--cw-lh-page); letter-spacing: var(--cw-tracking-page); padding-bottom: 5px; border-bottom: 1px solid var(--cw-line-strong); }
.cw-md-h2 { font-size: var(--cw-fs-section); line-height: var(--cw-lh-section); letter-spacing: var(--cw-tracking-section); padding-bottom: 4px; border-bottom: 1px solid var(--cw-line); }
.cw-md-h3 { font-size: var(--cw-fs-card); line-height: var(--cw-lh-card); margin-top: 12px; }
.cw-md-h4, .cw-md-h5, .cw-md-h6 { font-size: var(--cw-fs-body); line-height: var(--cw-lh-body); margin-top: 10px; font-weight: 600; }
.cw-md-strong { font-weight: 700; color: var(--cw-text-1); background: color-mix(in srgb, var(--cw-text-1) 8%, transparent); border-radius: 3px; padding: 0 2px; }
.cw-md-em { font-style: italic; color: var(--cw-text-1); }
.cw-md-strike { text-decoration: line-through; color: var(--cw-text-2); }
.cw-md-code {
  font-family: var(--cw-font-mono); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary);
  padding: 1px 4px; border: 1px solid var(--cw-line); border-radius: 4px;
  background: var(--cw-surface-1); color: var(--cw-text-1);
  white-space: normal; overflow-wrap: anywhere; word-break: break-word;
}
.cw-md-link { color: var(--cw-accent); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; word-break: break-word; }
.cw-md-link:hover { color: var(--cw-accent-hover); }
.cw-md-link:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; border-radius: 2px; }
.cw-md-link-blocked { color: var(--cw-text-2); overflow-wrap: anywhere; }
.cw-md-link-blocked .cw-md-link-url { font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); color: var(--cw-text-2); }
.cw-md-list { margin: 4px 0 8px; padding-left: 20px; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.cw-md-list .cw-md-list { margin: 3px 0 2px; }
.cw-md-li { margin: 0; overflow-wrap: anywhere; word-break: break-word; }
.cw-md-li::marker { color: var(--cw-text-2); }
.cw-md-li > .cw-md-p { margin: 0 0 3px; }
.cw-md-codeblock { margin: 8px 0; min-width: 0; max-width: 100%; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-control); background: var(--cw-canvas); overflow: hidden; }
.cw-md-code-lang { padding: 3px 9px; border-bottom: 1px solid var(--cw-line); background: var(--cw-surface-2); color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); letter-spacing: .02em; }
.cw-md-pre { margin: 0; padding: 8px 10px; max-width: 100%; overflow-x: hidden; font-family: var(--cw-font-mono); font-size: var(--cw-fs-secondary); line-height: 1.7; color: var(--cw-text-1); white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; tab-size: 2; }
.cw-md-pre:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: -2px; }
.cw-md-pre code { font: inherit; padding: 0; border: none; background: transparent; color: inherit; white-space: inherit; }
.cw-md-quote { margin: 8px 0; padding: 5px 10px; border-left: 3px solid color-mix(in srgb, var(--cw-text-2) 55%, transparent); border-radius: 0 var(--cw-radius-s) var(--cw-radius-s) 0; background: color-mix(in srgb, var(--cw-surface-1) 60%, transparent); color: var(--cw-text-2); min-width: 0; overflow-wrap: anywhere; }
.cw-md-quote .cw-md-p { margin-bottom: 5px; color: var(--cw-text-2); }
.cw-md-quote > :last-child { margin-bottom: 0; }
.cw-md-hr { border: none; border-top: 1px solid var(--cw-line); margin: 10px 0; }
.cw-md-table-wrap { margin: 8px 0; max-width: 100%; overflow-x: auto; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-surface-1); }
.cw-md-table-wrap:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 1px; }
.cw-md-table { border-collapse: collapse; width: 100%; font-size: var(--cw-fs-meta); line-height: 1.5; color: var(--cw-text-1); }
.cw-md-table th { padding: 4px 8px; text-align: left; vertical-align: top; font-weight: 600; color: var(--cw-text-1); background: var(--cw-surface-3); border-bottom: 1px solid var(--cw-line-strong); overflow-wrap: anywhere; }
.cw-md-table td { padding: 4px 8px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--cw-line); overflow-wrap: anywhere; word-break: break-word; }
.cw-md-table tbody tr:last-child td { border-bottom: none; }

/* quick choices: long option text wraps inside the button; short options stay compact and share rows */
.cw-question-options { display: flex; flex-wrap: wrap; gap: 6px; align-items: stretch; min-width: 0; max-width: 100%; }
.cw-question-option {
  flex: 0 1 auto; min-width: 0; max-width: 100%;
  height: auto; min-height: 28px;
  white-space: normal; overflow-wrap: anywhere; word-break: break-word;
  text-align: left; justify-content: flex-start; align-items: flex-start;
  line-height: 1.5; padding: 5px 10px; border-radius: var(--cw-radius-control);
}
.cw-question-option:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }
/* dialogue composer extension chips/buttons (suggestions / tools) share the same long-text wrapping rules */
.cw-composer-suggestions, .cw-composer-tools { min-width: 0; max-width: 100%; }
.cw-composer-suggestions button, .cw-composer-suggestions .cw-btn,
.cw-composer-tools button, .cw-composer-tools .cw-btn {
  max-width: 100%; min-width: 0; height: auto;
  white-space: normal; overflow-wrap: anywhere; word-break: break-word;
  line-height: 1.45; text-align: left;
}
.cw-composer-suggestions button:focus-visible, .cw-composer-tools button:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }

/* ------------------------------------------------------------------ T-16/R-19 GitHub publish UI (settings, preview, submissions) */
.cw-settings-github .cw-field-wide { grid-column: 1 / -1; }
.cw-settings-github .cw-field label { overflow-wrap: anywhere; }
.cw-github-submissions-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
.cw-github-submissions-head h4 { margin: 0; }
.cw-github-submissions-head .cw-hint { margin-left: auto; }
.cw-github-connection {
  margin-top: 10px; padding: 9px 11px; min-width: 0;
  border: 1px solid var(--cw-line); border-left: 3px solid var(--cw-line-strong); border-radius: var(--cw-radius-control);
  background: var(--cw-surface-1);
}
.cw-github-connection.tone-ok { border-left-color: var(--cw-success); }
.cw-github-connection.tone-warn { border-left-color: var(--cw-warn); }
.cw-github-connection.tone-danger { border-left-color: var(--cw-danger); }
.cw-github-connection-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.cw-github-connection-head b { min-width: 0; overflow-wrap: anywhere; font-size: var(--cw-fs-body); line-height: var(--cw-lh-body); }
.cw-github-connection-guide { margin: 6px 0; color: var(--cw-text-2); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere; }
.cw-github-check-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 5px 12px; margin: 6px 0; min-width: 0; }
.cw-github-check { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; min-width: 0; }
.cw-github-k { color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); flex: none; }
.cw-github-v { min-width: 0; color: var(--cw-text-1); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere; word-break: break-word; }
.cw-github-v.tone-ok { color: var(--cw-success); }
.cw-github-v.tone-warn { color: var(--cw-warn); }
.cw-github-v.tone-danger { color: var(--cw-danger-text); }
.cw-github-list { margin: 6px 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.cw-github-list li { overflow-wrap: anywhere; word-break: break-word; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-github-list.danger li { color: var(--cw-danger-text); }
.cw-github-list.warn li { color: var(--cw-warn); }
.cw-github-preview {
  margin-top: 10px; padding: 10px 11px; min-width: 0;
  border: 1px solid var(--cw-line); border-radius: var(--cw-radius-control);
  background: var(--cw-surface-1);
}
.cw-github-preview-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 8px 14px; min-width: 0; }
.cw-github-preview-item { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.cw-github-preview-item b { color: var(--cw-text-1); font-weight: 600; overflow-wrap: anywhere; word-break: break-word; }
.cw-github-break { overflow-wrap: anywhere; word-break: break-word; min-width: 0; }
.cw-github-guardrails {
  margin: 8px 0; padding: 6px 9px; border-left: 3px solid var(--cw-accent); border-radius: 0 var(--cw-radius-s) var(--cw-radius-s) 0;
  background: color-mix(in srgb, var(--cw-accent) 6%, transparent); color: var(--cw-text-2);
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere;
}
.cw-github-section-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; margin: 10px 0 5px; font-weight: 600; color: var(--cw-text-1); min-width: 0; }
.cw-github-section-title .cw-hint { font-weight: 400; margin-left: auto; }
.cw-github-files {
  max-width: 100%; max-height: 220px; overflow: auto; min-width: 0;
  border: 1px solid var(--cw-line); border-radius: var(--cw-radius-s); background: var(--cw-canvas);
}
.cw-github-files:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }
.cw-github-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); color: var(--cw-text-1); }
.cw-github-table th { position: sticky; top: 0; z-index: 1; padding: 4px 8px; text-align: left; vertical-align: top; font-weight: 600; color: var(--cw-text-1); background: var(--cw-surface-3); border-bottom: 1px solid var(--cw-line-strong); }
.cw-github-table td { padding: 4px 8px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--cw-line); overflow-wrap: anywhere; word-break: break-word; }
.cw-github-table tbody tr:last-child td { border-bottom: none; }
.cw-github-table th:nth-child(1), .cw-github-table td:nth-child(1) { width: 58px; }
.cw-github-table th:nth-child(3), .cw-github-table td:nth-child(3) { width: 86px; }
.cw-github-table th:nth-child(4), .cw-github-table td:nth-child(4) { width: 76px; }
.cw-github-file-status { display: inline-block; padding: 0 5px; border-radius: var(--cw-radius-s); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); border: 1px solid var(--cw-line); background: var(--cw-surface-2); color: var(--cw-text-2); white-space: nowrap; }
.cw-github-file-status.st-A { color: var(--cw-success); border-color: color-mix(in srgb, var(--cw-success) 40%, transparent); }
.cw-github-file-status.st-M { color: var(--cw-warn); border-color: color-mix(in srgb, var(--cw-warn) 40%, transparent); }
.cw-github-file-status.st-D { color: var(--cw-danger-text); border-color: color-mix(in srgb, var(--cw-danger) 40%, transparent); }
.cw-github-risks { list-style: none; margin: 4px 0 6px; padding: 0; display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.cw-github-risk {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; min-width: 0;
  padding: 5px 8px; border-left: 3px solid var(--cw-warn); border-radius: 0 var(--cw-radius-s) var(--cw-radius-s) 0;
  background: color-mix(in srgb, var(--cw-warn) 5%, transparent); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary);
  overflow-wrap: anywhere; word-break: break-word;
}
.cw-github-risk.tone-danger { border-left-color: var(--cw-danger); background: color-mix(in srgb, var(--cw-danger) 7%, transparent); }
.cw-github-risk > span:last-child { min-width: 0; }
.cw-github-blocked {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 8px; padding: 7px 9px;
  border: 1px solid color-mix(in srgb, var(--cw-danger) 45%, transparent); border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-danger) 8%, var(--cw-surface-1)); color: var(--cw-danger-text);
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere;
}
.cw-github-existing {
  margin: 8px 0; padding: 6px 9px; border: 1px solid var(--cw-line-strong); border-radius: var(--cw-radius-s);
  background: var(--cw-surface-2); color: var(--cw-text-2);
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere;
}
.cw-github-existing.warn { border-color: color-mix(in srgb, var(--cw-warn) 40%, transparent); color: var(--cw-warn); background: color-mix(in srgb, var(--cw-warn) 6%, var(--cw-surface-1)); }
.cw-github-ok {
  margin: 8px 0; padding: 7px 9px; border: 1px solid color-mix(in srgb, var(--cw-success) 40%, transparent); border-radius: var(--cw-radius-s);
  background: color-mix(in srgb, var(--cw-success) 7%, var(--cw-surface-1)); color: var(--cw-success);
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere;
}
.cw-github-panel {
  margin-top: 2px; padding: 10px 11px; min-width: 0;
  border: 1px solid var(--cw-line-strong); border-radius: var(--cw-radius-control);
  background: color-mix(in srgb, var(--cw-surface-1) 82%, transparent);
}
.cw-github-panel .cw-mono, .cw-github-sub .cw-mono, .cw-github-preview .cw-mono { font-family: var(--cw-font-mono); }
.cw-github-panel-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 6px; min-width: 0; }
.cw-github-panel-head .cw-hint { min-width: 0; overflow-wrap: anywhere; }
.cw-github-form { margin-top: 8px; }
.cw-github-preview-actions, .cw-github-confirm-row { margin-top: 8px; flex-wrap: wrap; row-gap: 8px; align-items: center; }
.cw-github-confirm-row .cw-hint { min-width: 0; overflow-wrap: anywhere; }
.cw-github-sub {
  margin: 8px 0; padding: 8px 10px; min-width: 0;
  border: 1px solid var(--cw-line); border-left: 3px solid var(--cw-line-strong); border-radius: var(--cw-radius-s);
  background: var(--cw-surface-1);
}
.cw-github-sub.tone-ok { border-left-color: var(--cw-success); }
.cw-github-sub.tone-accent { border-left-color: var(--cw-accent); }
.cw-github-sub.tone-danger { border-left-color: var(--cw-danger); }
.cw-github-sub.tone-warn { border-left-color: var(--cw-warn); }
.cw-github-sub.tone-muted { border-left-color: var(--cw-line-strong); }
.cw-github-sub-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 5px; min-width: 0; }
.cw-github-sub-head .cw-hint { min-width: 0; overflow-wrap: anywhere; }
.cw-github-steps { list-style: none; display: flex; flex-wrap: wrap; gap: 4px; margin: 5px 0 7px; padding: 0; min-width: 0; }
.cw-github-steps li {
  padding: 1px 7px; border-radius: var(--cw-radius-pill); border: 1px solid var(--cw-line);
  background: var(--cw-surface-2); color: var(--cw-text-2);
  font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta);
}
.cw-github-steps li.done { color: var(--cw-text-1); border-color: color-mix(in srgb, var(--cw-success) 40%, transparent); background: color-mix(in srgb, var(--cw-success) 8%, var(--cw-surface-2)); }
.cw-github-steps li[aria-current="step"] { color: var(--cw-text-1); border-color: var(--cw-accent); }
.cw-github-sub-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 4px 12px; min-width: 0; }
.cw-github-sub-grid > div { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; min-width: 0; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-github-sub-grid .cw-github-break { flex: 0 1 auto; }
.cw-github-sub-error, .cw-github-sub-warn {
  margin: 6px 0 0; padding: 5px 8px; border-radius: var(--cw-radius-s);
  font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere; word-break: break-word;
}
.cw-github-sub-error { color: var(--cw-danger-text); border: 1px solid color-mix(in srgb, var(--cw-danger) 40%, transparent); background: color-mix(in srgb, var(--cw-danger) 7%, transparent); }
.cw-github-sub-warn { color: var(--cw-warn); border: 1px solid color-mix(in srgb, var(--cw-warn) 40%, transparent); background: color-mix(in srgb, var(--cw-warn) 6%, transparent); }
.cw-github-commit-msg { display: flex; flex-direction: column; gap: 2px; margin: 6px 0; min-width: 0; }
.cw-pre-wrap { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.cw-github-sub-details { margin-top: 6px; min-width: 0; }
.cw-github-sub-details summary { cursor: pointer; color: var(--cw-text-2); font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere; }
.cw-github-sub-details summary:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; border-radius: 2px; }
.cw-github-logs { max-height: 180px; overflow: auto; margin-top: 6px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-github-file-list { list-style: none; margin: 5px 0; padding: 0; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.cw-github-file-list li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; min-width: 0; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); overflow-wrap: anywhere; word-break: break-word; }
.cw-github-disabled { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.cw-github-disabled .cw-hint { min-width: 0; overflow-wrap: anywhere; }
.cw-github-entry { min-width: 0; }
.cw-github-task-subs { margin-top: 8px; min-width: 0; }
.cw-github-copy { flex: none; }
@media (max-width: 720px) {
  .cw-github-preview-grid, .cw-github-check-grid, .cw-github-sub-grid { grid-template-columns: 1fr; }
  .cw-github-table th:nth-child(3), .cw-github-table td:nth-child(3) { width: 70px; }
  .cw-github-table th:nth-child(4), .cw-github-table td:nth-child(4) { width: 60px; }
  .cw-github-submissions-head .cw-hint { margin-left: 0; }
}

/* ------------------------------------------------------------------ T-24/R-22 overlap fullscreen reader + bottom select-all */
.cw-plan-overlap-head-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px; min-width: 0; }
.cw-plan-overlap-head-actions .cw-btn { flex: none; }
.cw-plan-overlap-fullscreen {
  display: inline-flex; align-items: center; gap: 3px; color: var(--cw-text-1);
  border-color: color-mix(in srgb, var(--cw-accent) 55%, var(--cw-line));
  background: color-mix(in srgb, var(--cw-accent) 10%, var(--cw-surface-2));
}
.cw-plan-overlap-fullscreen .cw-icon { width: 12px; height: 12px; color: var(--cw-accent); }
.cw-plan-overlap-fullscreen:hover { border-color: var(--cw-accent); }
.cw-plan-overlap-fullscreen:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }
.cw-overlap-bar-bottom { padding: 8px 10px; border-color: var(--cw-line-strong); background: var(--cw-surface-1); }
.cw-overlap-bar-bottom .cw-overlap-all { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-overlap-reader-mask {
  position: fixed; inset: 0; z-index: 1350;
  background: var(--cw-canvas); color: var(--cw-text-1);
  display: flex; align-items: stretch; justify-content: stretch;
  overflow: hidden; overscroll-behavior: contain;
}
.cw-overlap-reader {
  display: flex; flex-direction: column; flex: 1 1 auto;
  width: 100vw; height: 100vh; height: 100dvh; min-width: 0; min-height: 0;
  background: var(--cw-canvas);
}
.cw-overlap-reader-head {
  flex: 0 0 auto; display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 20px clamp(16px, 4vw, 56px) 14px;
  border-bottom: 1px solid var(--cw-line-strong); background: var(--cw-surface-1);
}
.cw-overlap-reader-head-main { display: flex; flex-direction: column; gap: 5px; min-width: 0; flex: 1 1 320px; }
.cw-overlap-reader-kicker { display: flex; align-items: center; gap: 6px; color: var(--cw-warn); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 700; letter-spacing: .04em; }
.cw-overlap-reader-kicker .cw-icon { width: 13px; height: 13px; flex: none; }
.cw-overlap-reader-title { margin: 0; font-size: var(--cw-fs-page); line-height: var(--cw-lh-page); font-weight: 700; letter-spacing: var(--cw-tracking-page); color: var(--cw-text-1); overflow-wrap: anywhere; }
.cw-overlap-reader-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); }
.cw-overlap-reader-summary .cw-hint { flex: 1 1 260px; min-width: 0; }
.cw-overlap-reader-close { flex: none; display: inline-flex; align-items: center; gap: 3px; }
.cw-overlap-reader-close .cw-icon { width: 12px; height: 12px; transform: rotate(180deg); }
.cw-overlap-reader-close:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }
.cw-overlap-reader-body {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
  padding: 22px clamp(16px, 4vw, 56px) 28px;
}
.cw-overlap-reader-body:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: -2px; }
.cw-overlap-reader-content { width: 100%; max-width: 900px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; min-width: 0; }
.cw-overlap-reader-group { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.cw-overlap-reader-group-title { display: flex; align-items: center; gap: 6px; margin: 0; font-size: var(--cw-fs-section); line-height: var(--cw-lh-section); font-weight: 600; letter-spacing: var(--cw-tracking-section); color: var(--cw-text-1); overflow-wrap: anywhere; }
.cw-overlap-reader-group-title.warn { color: var(--cw-warn); }
.cw-overlap-reader-group-title .cw-icon { width: 14px; height: 14px; flex: none; }
.cw-overlap-reader-items { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.cw-overlap-reader-item {
  display: flex; flex-direction: column; gap: 8px; min-width: 0;
  padding: 14px 16px; border: 1px solid var(--cw-line); border-left: 3px solid var(--cw-warn);
  border-radius: var(--cw-radius-control); background: var(--cw-surface-1);
}
.cw-overlap-reader-item.external { border-left-color: var(--cw-danger); }
.cw-overlap-reader-item.checked { border-color: color-mix(in srgb, var(--cw-success) 42%, var(--cw-line)); border-left-color: var(--cw-success); background: color-mix(in srgb, var(--cw-success) 5%, var(--cw-surface-1)); }
.cw-overlap-reader-item-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.cw-overlap-reader-ordinal { color: var(--cw-text-2); font-family: var(--cw-font-mono); font-size: var(--cw-fs-mono); line-height: var(--cw-lh-mono); white-space: nowrap; }
.cw-overlap-reader-touch { max-width: 100%; overflow-wrap: anywhere; word-break: break-word; }
.cw-overlap-reader-item-title { margin: 0; font-size: var(--cw-fs-section); line-height: var(--cw-lh-section); font-weight: 600; color: var(--cw-text-1); overflow-wrap: anywhere; word-break: break-word; }
.cw-overlap-reader-label { display: block; color: var(--cw-text-2); font-size: var(--cw-fs-meta); line-height: var(--cw-lh-meta); font-weight: 600; letter-spacing: .02em; margin-bottom: 2px; }
.cw-overlap-reader-origin { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: var(--cw-fs-body); line-height: var(--cw-lh-body); overflow-wrap: anywhere; word-break: break-word; }
.cw-overlap-reader-sources { min-width: 0; }
.cw-overlap-reader-sources ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.cw-overlap-reader-sources li { color: var(--cw-text-1); font-size: var(--cw-fs-body); line-height: 1.65; overflow-wrap: anywhere; word-break: break-word; }
.cw-overlap-reader-reason { min-width: 0; }
.cw-overlap-reader-msg { margin: 0; color: var(--cw-text-1); font-size: var(--cw-fs-body); line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.cw-overlap-reader-check { margin-top: 2px; padding-top: 8px; border-top: 1px dashed var(--cw-line); font-size: var(--cw-fs-body); line-height: var(--cw-lh-body); color: var(--cw-text-1); font-weight: 500; }
.cw-overlap-reader-check input { accent-color: var(--cw-accent); flex: none; margin-top: 3px; }
.cw-overlap-reader-check input:focus-visible, .cw-overlap-reader-all input:focus-visible, .cw-overlap-bar-bottom input:focus-visible { outline: 2px solid var(--cw-focus); outline-offset: 2px; }
.cw-overlap-reader-alert { font-size: var(--cw-fs-secondary); line-height: var(--cw-lh-secondary); padding: 8px 10px; }
.cw-overlap-reader-footnote { color: var(--cw-text-2); line-height: 1.65; }
.cw-overlap-reader-foot { flex: 0 0 auto; border-top: 1px solid var(--cw-line-strong); background: var(--cw-surface-1); padding: 12px clamp(16px, 4vw, 56px); }
.cw-overlap-reader-foot-inner { max-width: 900px; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; min-width: 0; }
.cw-overlap-reader-all { display: inline-flex; align-items: center; gap: 6px; font-size: var(--cw-fs-body); line-height: var(--cw-lh-body); font-weight: 600; color: var(--cw-text-1); }
.cw-overlap-reader-foot-inner .cw-hint { flex: 1 1 240px; min-width: 0; }
@media (max-width: 720px) {
  .cw-overlap-reader-head { padding: 14px 16px 10px; }
  .cw-overlap-reader-body { padding: 14px 16px 20px; }
  .cw-overlap-reader-foot { padding: 10px 16px; }
  .cw-overlap-reader-item { padding: 11px 12px; }
  .cw-overlap-reader-title { font-size: var(--cw-fs-section); line-height: var(--cw-lh-section); }
}
`
