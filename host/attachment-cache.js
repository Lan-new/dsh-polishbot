/**
 * Parse-result cache for T-21 attachments.
 *
 * Attachment ids are content-addressed (immutable), so a cached parse can be
 * reused across later turns and after refresh/reopen. Entries are kept in a
 * bounded in-memory LRU and optionally persisted as JSON under
 * DSH_HOME/collab-workbench/attachment-cache/ (permission checks happen before
 * any cache access in the caller; this module only stores already-parsed
 * models, never raw bytes).
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const ATTACHMENT_CACHE_DEFAULTS = Object.freeze({
  maxEntries: 200,
  maxBytes: 200 * 1024 * 1024,
  version: '1',
})

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

function safeKey(attachmentId) {
  return crypto.createHash('sha256').update(String(attachmentId)).digest('hex')
}

export class AttachmentParseCache {
  /**
   * @param {{ dir?: string, maxEntries?: number, maxBytes?: number, version?: string }} [options]
   */
  constructor(options = {}) {
    this.dir = options.dir ? String(options.dir) : ''
    this.maxEntries = Number.isFinite(Number(options.maxEntries)) ? Math.max(1, Math.floor(Number(options.maxEntries))) : ATTACHMENT_CACHE_DEFAULTS.maxEntries
    this.maxBytes = Number.isFinite(Number(options.maxBytes)) ? Math.max(1024, Math.floor(Number(options.maxBytes))) : ATTACHMENT_CACHE_DEFAULTS.maxBytes
    this.version = String(options.version || ATTACHMENT_CACHE_DEFAULTS.version)
    /** @type {Map<string, { model: any, bytes: number }>} */
    this.memory = new Map()
    this.totalBytes = 0
    this.hits = 0
    this.misses = 0
    this.writes = 0
  }

  filePath(attachmentId) {
    if (!this.dir) return ''
    return path.join(this.dir, `${safeKey(attachmentId)}.v${this.version}.json`)
  }

  _cloneForReturn(entry) {
    return entry ? cloneJson(entry.model) : null
  }

  /**
   * Look up a parsed model. Memory first, then (when configured) disk. Returns
   * a defensive deep clone so callers cannot mutate cached entries.
   */
  get(attachmentId) {
    const id = String(attachmentId || '')
    if (!id) return null
    const mem = this.memory.get(id)
    if (mem) {
      this.memory.delete(id)
      this.memory.set(id, mem)
      this.hits += 1
      return this._cloneForReturn(mem)
    }
    const file = this.filePath(id)
    if (file && fs.existsSync(file)) {
      try {
        const raw = fs.readFileSync(file, 'utf8')
        const parsed = JSON.parse(raw)
        if (parsed && parsed.version === this.version && parsed.attachmentId === id && parsed.model && typeof parsed.model === 'object') {
          const bytes = Buffer.byteLength(raw, 'utf8')
          this._remember(id, parsed.model, bytes)
          this.hits += 1
          return cloneJson(parsed.model)
        }
      } catch { /* corrupt cache entry: treat as miss */ }
    }
    this.misses += 1
    return null
  }

  _remember(id, model, bytes) {
    const existing = this.memory.get(id)
    if (existing) this.totalBytes -= existing.bytes
    this.memory.delete(id)
    this.memory.set(id, { model: cloneJson(model), bytes })
    this.totalBytes += bytes
    while (this.memory.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.memory.keys().next().value
      if (oldestKey === undefined) break
      const oldest = this.memory.get(oldestKey)
      this.memory.delete(oldestKey)
      this.totalBytes -= oldest ? oldest.bytes : 0
      try {
        const file = this.filePath(oldestKey)
        if (file) fs.rmSync(file, { force: true })
      } catch { /* ignore */ }
    }
  }

  /** Persist one successful parse model (memory + optional disk). */
  set(attachmentId, model) {
    const id = String(attachmentId || '')
    if (!id || !model || typeof model !== 'object') return false
    const envelope = { version: this.version, attachmentId: id, savedAt: new Date().toISOString(), model }
    const raw = JSON.stringify(envelope)
    const bytes = Buffer.byteLength(raw, 'utf8')
    if (bytes > this.maxBytes) return false
    this._remember(id, model, bytes)
    const file = this.filePath(id)
    if (file) {
      try {
        fs.mkdirSync(this.dir, { recursive: true })
        const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
        fs.writeFileSync(temp, raw, 'utf8')
        fs.renameSync(temp, file)
      } catch { /* disk cache is best-effort; memory still works */ }
    }
    this.writes += 1
    return true
  }

  delete(attachmentId) {
    const id = String(attachmentId || '')
    const existing = this.memory.get(id)
    if (existing) {
      this.memory.delete(id)
      this.totalBytes -= existing.bytes
    }
    try {
      const file = this.filePath(id)
      if (file) fs.rmSync(file, { force: true })
    } catch { /* ignore */ }
  }

  clear() {
    this.memory.clear()
    this.totalBytes = 0
    if (this.dir) {
      try {
        for (const name of fs.readdirSync(this.dir)) {
          if (name.endsWith(`.v${this.version}.json`)) fs.rmSync(path.join(this.dir, name), { force: true })
        }
      } catch { /* ignore */ }
    }
  }

  stats() {
    return { entries: this.memory.size, bytes: this.totalBytes, hits: this.hits, misses: this.misses, writes: this.writes, dir: this.dir || null, version: this.version }
  }
}
