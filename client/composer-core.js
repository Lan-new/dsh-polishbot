/**
 * Pure plain-text draft core for the steward composer.
 *
 * Mirrors the subset of the native DSH `InputActions` contract that composer
 * extensions (prompt polish, prompt/skill pickers) rely on:
 *   captureDraft() / replaceDraft(parts, {draftRev})
 *   captureInsertion() / insertText(text, {start, end, draftRev})
 * plus a monotonic revision for stale-write protection and a reason-tagged
 * change subscription for the React adapter. No DOM, no React, no DSH import.
 */

export const REASON_SET = 'set'
export const REASON_INSERT = 'insert'
export const REASON_REPLACE = 'replace'
export const REASON_RESET = 'reset'

/**
 * @param {string} [initialText]
 */
export function createComposerCore(initialText = '') {
  let text = String(initialText ?? '')
  let draftRev = 0
  let selection = { start: text.length, end: text.length }
  let locked = false
  const listeners = new Set()

  const clamp = (value, lo, hi) => {
    const n = Number(value)
    const i = Number.isFinite(n) ? Math.trunc(n) : lo
    return Math.max(lo, Math.min(i, hi))
  }
  const normalizeSelection = (start, end) => {
    const a = clamp(start, 0, text.length)
    const b = end === undefined || end === null ? a : clamp(end, a, text.length)
    return { start: a, end: b }
  }
  const notify = reason => {
    for (const listener of [...listeners]) {
      try { listener(reason) } catch { /* an extension listener must never break editing */ }
    }
  }
  const commit = (next, { caret, reason, keepSelection = false }) => {
    text = String(next ?? '')
    draftRev += 1
    if (caret !== undefined) selection = normalizeSelection(caret, caret)
    else if (keepSelection) selection = normalizeSelection(selection.start, selection.end)
    else selection = { start: text.length, end: text.length }
    notify(reason)
  }

  return {
    getText: () => text,
    getRevision: () => draftRev,
    getSelection: () => ({ ...selection }),
    setSelection(start, end) {
      selection = normalizeSelection(start, end === undefined ? start : end)
      return { ...selection }
    },
    /** Extensions are refused while a send/admission is in flight, like the native composer. */
    setLocked(value) {
      const next = Boolean(value)
      if (next !== locked) locked = next
      return locked
    },
    isLocked: () => locked,

    /** @param {(reason: string) => void} listener */
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    /** Whole-draft text write used by the owner's editor (increments the revision). */
    setText(next) {
      if (locked) return false
      commit(next, { reason: REASON_SET, keepSelection: true })
      return true
    },

    /** Owner-only clear after a successful submission; ignores the lock on purpose. */
    reset(next = '') {
      commit(next, { reason: REASON_RESET })
      return true
    },

    /** Native-compatible structured snapshot; this composer carries plain text only. */
    captureDraft() {
      return { draft: { text, references: [], quotes: [] }, draftRev }
    },

    /**
     * Replace the whole draft from structured parts when the revision matches.
     * Reference/quotes parts are flattened to their clipboard text because the
     * steward composer has no structured chip surface.
     */
    replaceDraft(parts, expected) {
      if (locked) return false
      if (!expected || expected.draftRev !== draftRev) return false
      const next = (Array.isArray(parts) ? parts : []).map(part => {
        if (!part || typeof part !== 'object') return ''
        if (part.kind === 'text') return typeof part.text === 'string' ? part.text : ''
        if (part.kind === 'reference') {
          const ref = part.reference || {}
          return typeof ref.clipboardText === 'string' && ref.clipboardText
            ? ref.clipboardText
            : (typeof ref.label === 'string' ? ref.label : '')
        }
        if (part.kind === 'quote') return part.quote && typeof part.quote.text === 'string' ? part.quote.text : ''
        return ''
      }).join('')
      commit(next, { reason: REASON_REPLACE })
      return true
    },

    /** Revision-guarded copy of the current selection (native TokenSpan shape). */
    captureInsertion() {
      return { start: selection.start, end: selection.end, draftRev }
    },

    /** Insert asynchronous text at a captured span without clobbering newer edits. */
    insertText(nextText, span) {
      if (locked) return false
      if (!span || span.draftRev !== draftRev) return false
      const start = clamp(span.start, 0, text.length)
      const end = clamp(span.end === undefined ? start : span.end, start, text.length)
      const insert = String(nextText ?? '')
      text = text.slice(0, start) + insert + text.slice(end)
      draftRev += 1
      selection = normalizeSelection(start + insert.length, start + insert.length)
      notify(REASON_INSERT)
      return true
    },
  }
}
