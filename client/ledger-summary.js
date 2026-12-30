/**
 * R-12 / T-37 — read-only presentation model for a real `box.ledger`.
 *
 * The host (T-26/T-31) owns and normalizes box.ledger. The roster only reads
 * that snapshot data; it never writes, fetches, or invents entries. When a
 * ledger has no meaningful list data (fresh boxes only carry responsibilities /
 * timestamps), `summarizeBoxLedger` returns null and the UI renders no block.
 */
function asList(value) {
  return Array.isArray(value) ? value.filter(item => item !== null && item !== undefined) : []
}

function clean(value, max = 400) {
  if (value === null || value === undefined) return ''
  return Array.from(String(value).replace(/\s+/g, ' ').trim()).slice(0, max).join('')
}

function entryText(value) {
  if (typeof value === 'string') return clean(value)
  if (!value || typeof value !== 'object') return ''
  return clean(value.text ?? value.summary ?? value.conclusion ?? value.title ?? value.note ?? '')
}

function timeValue(entry) {
  const ms = Date.parse(entry?.updatedAt || entry?.reportedAt || entry?.at || 0)
  return Number.isFinite(ms) ? ms : 0
}

function latestByTime(list) {
  return [...list].sort((a, b) => timeValue(b) - timeValue(a))[0] || null
}

function completedEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  const taskId = clean(entry.taskId ?? entry.id ?? '', 80)
  const title = clean(entry.title ?? '', 240)
  const summary = clean(entry.summary ?? entry.conclusion ?? entry.result ?? entry.text ?? '', 400)
  const changedFiles = asList(entry.changedFiles ?? entry.files).map(file => clean(file, 300)).filter(Boolean)
  if (!taskId && !title && !summary && !changedFiles.length) return null
  return { taskId, title, summary, changedFiles, updatedAt: entry.updatedAt || '', source: entry.source || '' }
}

function fileOwnershipEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  const path = clean(entry.path ?? entry.file ?? '', 300)
  const moduleName = clean(entry.module ?? entry.moduleName ?? '', 160)
  const taskId = clean(entry.taskId ?? '', 80)
  if (!path && !moduleName) return null
  return { path, module: moduleName, taskId }
}

function handoffEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  const otherBoxId = clean(entry.otherBoxId ?? entry.boxId ?? entry.toBoxId ?? '', 80)
  const files = asList(entry.files ?? entry.paths).map(file => clean(file, 300)).filter(Boolean)
  const note = clean(entry.note ?? entry.summary ?? entry.description ?? '', 300)
  if (!otherBoxId && !files.length && !note) return null
  return { otherBoxId, files, note }
}

/**
 * @param {object|null|undefined} ledger raw `box.ledger` from the host snapshot
 * @returns {null | { updatedAt: string, source: string, counts: object,
 *   latestCompleted: object|null, latestDecision: string, fileOwnership: object[],
 *   handoffPoints: object[], openQuestions: string[], knownRisks: string[] }}
 */
export function summarizeBoxLedger(ledger) {
  if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger)) return null
  const completedTasks = asList(ledger.completedTasks).map(completedEntry).filter(Boolean)
  const decisions = asList(ledger.decisions).map(entryText).filter(Boolean)
  const contracts = asList(ledger.contracts).map(entryText).filter(Boolean)
  const openQuestions = asList(ledger.openQuestions).map(entryText).filter(Boolean)
  const knownRisks = asList(ledger.knownRisks).map(entryText).filter(Boolean)
  const fileOwnership = asList(ledger.fileOwnership).map(fileOwnershipEntry).filter(Boolean)
  const handoffPoints = asList(ledger.handoffPoints).map(handoffEntry).filter(Boolean)

  const total = completedTasks.length + decisions.length + contracts.length + openQuestions.length + knownRisks.length + fileOwnership.length + handoffPoints.length
  // A freshly initialized ledger (responsibilities + timestamps only) is not data.
  if (!total) return null

  const latestCompleted = latestByTime(completedTasks)
  const latestDecision = entryText(latestByTime(asList(ledger.decisions))) || decisions[0] || ''

  return {
    updatedAt: typeof ledger.updatedAt === 'string' ? ledger.updatedAt : '',
    source: clean(ledger.source ?? '', 120),
    counts: {
      completed: completedTasks.length,
      decisions: decisions.length,
      contracts: contracts.length,
      openQuestions: openQuestions.length,
      knownRisks: knownRisks.length,
      files: fileOwnership.length,
      handoffs: handoffPoints.length,
    },
    latestCompleted,
    latestDecision,
    fileOwnership: fileOwnership.slice(0, 3),
    handoffPoints: handoffPoints.slice(0, 2),
    openQuestions: openQuestions.slice(0, 2),
    knownRisks: knownRisks.slice(0, 2),
  }
}
