/**
 * R-12 / T-37 — client-side derived identities for the team.
 *
 * v1 identities are DISPLAY-ONLY and derived deterministically from existing
 * data (steward / box id / box name / tasks / pending R-5 items). No backend
 * fields, APIs or persistence are added; the host remains the source of truth
 * for box/task state. Every unknown or new box gets a deterministic fallback
 * (neutral color, first-character monogram, generic role) so nothing renders
 * blank or throws.
 *
 * This module is pure (no React / DOM / host imports) and is shared by the
 * reusable team components and tests.
 */
import { TOKENS } from './tokens.js'

export const MEMBER_STATUS_ORDER = ['idle', 'working', 'review', 'pending', 'blocked', 'paused']
export const ALL_STATUS_ORDER = [...MEMBER_STATUS_ORDER, 'offline']

export const STATUS_META = Object.freeze({
  idle: { label: '空闲', copy: '本轮空闲，可接新任务' },
  working: { label: '工作中', copy: '正在执行任务' },
  review: { label: '待验收', copy: '已交付，等你验收' },
  pending: { label: '待确认', copy: '等你确认审批 / 回答' },
  blocked: { label: '阻塞', copy: '任务阻塞或失败，需要你处理' },
  paused: { label: '暂停', copy: '暂停派发，不接新任务' },
  offline: { label: '离线', copy: '会话不可用 / 离线' },
})

/** 管家 identity is fixed for the project (stewardSessionId); not a BX box. */
export const STEWARD_IDENTITY = Object.freeze({
  key: 'steward',
  kind: 'steward',
  id: 'steward',
  boxId: '',
  boxName: '管家',
  nickname: '阿衡',
  role: '团队管家',
  color: TOKENS.identity.steward,
  monogram: '衡',
  symbol: 'compass',
  fallback: false,
})

/** Default v1 identities for BX-1..BX-4 (T-33 §3.3). */
export const BOX_IDENTITY_PRESETS = Object.freeze({
  'BX-1': { key: 'bx1', nickname: '阿构', role: '系统工程师', color: TOKENS.identity.bx1, monogram: '构', symbol: 'blocks' },
  'BX-2': { key: 'bx2', nickname: '知微', role: '提示词调律师', color: TOKENS.identity.bx2, monogram: '微', symbol: 'spark' },
  'BX-3': { key: 'bx3', nickname: '言溪', role: '对话设计师', color: TOKENS.identity.bx3, monogram: '溪', symbol: 'bubble' },
  'BX-4': { key: 'bx4', nickname: '绘野', role: '界面设计师', color: TOKENS.identity.bx4, monogram: '野', symbol: 'pen' },
})

/**
 * T-46 — selectable badge-portrait presets (T-45 contract: preset-1..preset-8).
 * T-45 only stores the id; the visual mapping + names/descriptions live here.
 * Each preset has a distinct palette, hairstyle/accessory, symbol and monogram.
 */
export const BOX_AVATAR_PRESET_IDS = Object.freeze(['preset-1', 'preset-2', 'preset-3', 'preset-4', 'preset-5', 'preset-6', 'preset-7', 'preset-8'])

export const BOX_AVATAR_PRESETS = Object.freeze([
  Object.freeze({ id: 'preset-1', key: 'p1', name: '暖阳', description: '暖橘工牌 · 圆眼镜与侧分短发', color: '#E0A15A', monogram: '阳', symbol: 'compass' }),
  Object.freeze({ id: 'preset-2', key: 'p2', name: '青杉', description: '青绿工牌 · 耳麦与利落短发', color: '#4FB3A5', monogram: '杉', symbol: 'blocks' }),
  Object.freeze({ id: 'preset-3', key: 'p3', name: '绯樱', description: '珊瑚工牌 · 齐肩短发与星形发夹', color: '#E18D8D', monogram: '樱', symbol: 'spark' }),
  Object.freeze({ id: 'preset-4', key: 'p4', name: '星屿', description: '靛蓝工牌 · 长卷发与耳坠', color: '#7F9CF5', monogram: '屿', symbol: 'bubble' }),
  Object.freeze({ id: 'preset-5', key: 'p5', name: '墨羽', description: '紫罗兰工牌 · 贝雷帽与画笔', color: '#A78BFA', monogram: '羽', symbol: 'pen' }),
  Object.freeze({ id: 'preset-6', key: 'p6', name: '金穗', description: '琥珀工牌 · 丸子头与细框眼镜', color: '#D8B36A', monogram: '穗', symbol: 'flag' }),
  Object.freeze({ id: 'preset-7', key: 'p7', name: '青柠', description: '橄榄绿工牌 · 棒球帽与叶片', color: '#93C56B', monogram: '柠', symbol: 'leaf' }),
  Object.freeze({ id: 'preset-8', key: 'p8', name: '澜心', description: '湖蓝工牌 · 马尾与耳麦', color: '#5CA8D8', monogram: '澜', symbol: 'bolt' }),
])

/** T-45 limits mirrored on the client for validation/counters (Unicode code points). */
export const BOX_IDENTITY_UI_LIMITS = Object.freeze({
  jobTitleMaxChars: 40,
  avatarMaxBytes: 2 * 1024 * 1024,
  avatarMimeTypes: Object.freeze(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']),
})

const AVATAR_PRESET_BY_ID = new Map(BOX_AVATAR_PRESETS.map(preset => [preset.id, preset]))

export function findBoxAvatarPreset(presetId) {
  return AVATAR_PRESET_BY_ID.get(String(presetId || '')) || null
}

export const FALLBACK_IDENTITY = Object.freeze({
  key: 'fallback',
  kind: 'box',
  boxId: '',
  boxName: '',
  nickname: '成员',
  role: '协作框',
  color: TOKENS.identity.fallback,
  monogram: '协',
  symbol: 'fallback',
  fallback: true,
})

/**
 * R-12 / T-7 — anime-style employee avatar library (16 portraits).
 * Built-in DEFAULT (derived) avatars use these bundled images; user-uploaded and
 * preset-1..8 custom avatars are not touched. Files are 128×128 RGBA PNGs copied
 * into client/assets/avatars/anime/ and embedded into the client bundle by
 * scripts/sync-avatar-assets.mjs — no runtime dependency on an external path.
 */
export const ANIME_AVATAR_ROSTER = Object.freeze([
  Object.freeze({ key: 'bk1', file: 'bk1-aheng.png', name: '阿衡', role: '系统工程师' }),
  Object.freeze({ key: 'bk2', file: 'bk2-zhiwei.png', name: '知微', role: '提示词工程师' }),
  Object.freeze({ key: 'bk3', file: 'bk3-yanxi.png', name: '言溪', role: '对话设计师' }),
  Object.freeze({ key: 'bk4', file: 'bk4-huiye.png', name: '绘野', role: '界面设计师' }),
  Object.freeze({ key: 'bk5', file: 'bk5-yanzhou.png', name: '砚舟', role: '全栈工程师' }),
  Object.freeze({ key: 'bk6', file: 'bk6-qinghe.png', name: '清和', role: '数据分析师' }),
  Object.freeze({ key: 'bk7', file: 'bk7-mingche.png', name: '明澈', role: '测试工程师' }),
  Object.freeze({ key: 'bk8', file: 'bk8-suwen.png', name: '素问', role: '知识库管理员' }),
  Object.freeze({ key: 'bk9', file: 'bk9-lifeng.png', name: '砺锋', role: '安全审计员' }),
  Object.freeze({ key: 'bk10', file: 'bk10-yunxiu.png', name: '云岫', role: '部署运维' }),
  Object.freeze({ key: 'bk11', file: 'bk11-qichi.png', name: '栖迟', role: '文档撰写' }),
  Object.freeze({ key: 'bk12', file: 'bk12-xinglan.png', name: '星阑', role: '创意策划' }),
  Object.freeze({ key: 'bk13', file: 'bk13-guichen.png', name: '归尘', role: '版本管理员' }),
  Object.freeze({ key: 'bk14', file: 'bk14-luming.png', name: '鹿鸣', role: '用户研究' }),
  Object.freeze({ key: 'bk15', file: 'bk15-chenbi.png', name: '沉璧', role: '质检复核' }),
  Object.freeze({ key: 'bk16', file: 'bk16-zhaoye.png', name: '照夜', role: '项目协调' }),
])

export const ANIME_AVATAR_KEYS = Object.freeze(ANIME_AVATAR_ROSTER.map(entry => entry.key))

const ANIME_AVATAR_BY_KEY = new Map(ANIME_AVATAR_ROSTER.map(entry => [entry.key, entry]))

export function findAnimeAvatar(key) {
  return ANIME_AVATAR_BY_KEY.get(String(key || '')) || null
}

/**
 * Deterministic built-in default avatar mapping (only used while a box has no
 * custom upload/preset avatar):
 *   steward 阿衡 → BK-1 (same name); bx2 知微 → BK-2; bx3 言溪 → BK-3; bx4 绘野 → BK-4;
 *   bx1 阿构 (no same-name asset) → BK-5 砚舟 (engineering-series portrait).
 */
export const DERIVED_AVATAR_ASSIGNMENTS = Object.freeze({
  steward: 'bk1',
  bx1: 'bk5',
  bx2: 'bk2',
  bx3: 'bk3',
  bx4: 'bk4',
})

/** Unknown/fallback boxes share the remaining 11 portraits by a stable hash of boxId. */
export const DERIVED_AVATAR_FALLBACK_POOL = Object.freeze(['bk6', 'bk7', 'bk8', 'bk9', 'bk10', 'bk11', 'bk12', 'bk13', 'bk14', 'bk15', 'bk16'])

/** FNV-1a 32-bit over UTF-8; deterministic across runs and platforms. */
function stableAvatarHash(value) {
  let hash = 0x811c9dc5
  for (const byte of new TextEncoder().encode(String(value ?? ''))) {
    hash ^= byte
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/** Built-in DEFAULT avatar key for a derived identity (never used for custom upload/preset avatars). */
export function animeAvatarKeyForIdentity(identity) {
  const m = identity || FALLBACK_IDENTITY
  const assigned = m && m.key ? DERIVED_AVATAR_ASSIGNMENTS[m.key] : ''
  if (assigned) return assigned
  const seed = normalizeBoxId(m?.id ?? m?.boxId) || text(m?.boxName, 80) || (m && m.key) || ''
  return DERIVED_AVATAR_FALLBACK_POOL[stableAvatarHash(seed) % DERIVED_AVATAR_FALLBACK_POOL.length]
}

export const BLOCK_REASON_LABEL = Object.freeze({
  merge_conflict: '合并冲突',
  verify_failed: '合并前校验失败',
  merge_failed: '合并失败',
  stalled: '疑似停滞',
  retry_exhausted: '重试超限',
  box_unavailable: '协作框会话不可用',
  dispatch_failed: '派发失败',
  recovered: '等待选择重派 / 继续 / 取消',
})

const MAX_TEXT = 400

function text(value, max = MAX_TEXT) {
  if (value === null || value === undefined) return ''
  return Array.from(String(value).replace(/\s+/g, ' ').trim()).slice(0, max).join('')
}

function firstChar(value, fallback = '协') {
  const chars = Array.from(text(value))
  return chars.length ? chars[0].toUpperCase() : fallback
}

/** Normalize BX ids for lookup (" bx-1 " → "BX-1"); never throws on odd values. */
export function normalizeBoxId(value) {
  if (value === null || value === undefined) return ''
  return String(value).trim().toUpperCase()
}

/** First-character monogram used by fallback avatars (e.g. "测试协作框" → "测"). */
export function monogramFor(value, fallback = '协') {
  return firstChar(value, fallback)
}

/** Deterministic short nickname for an unknown box (name truncation; never blank). */
export function fallbackNickname(box) {
  const name = text(box?.name ?? box?.boxName, 80)
  if (name) {
    const chars = Array.from(name)
    return chars.length > 8 ? `${chars.slice(0, 8).join('')}…` : name
  }
  const id = normalizeBoxId(box?.id ?? box?.boxId)
  return id ? `成员 ${id}` : '成员'
}

/** Unknown/new box: neutral color, first-character monogram, generic role. */
export function deriveFallbackIdentity(box) {
  const id = normalizeBoxId(box?.id ?? box?.boxId)
  const rawName = text(box?.name ?? box?.boxName, 80)
  return {
    key: 'fallback',
    kind: 'box',
    id,
    boxId: id,
    boxName: rawName,
    nickname: fallbackNickname(box),
    role: '协作框',
    color: TOKENS.identity.fallback,
    monogram: firstChar(rawName || id, '协'),
    symbol: 'fallback',
    fallback: true,
  }
}

/** Fixed steward identity (阿衡 · 团队管家). */
export function deriveStewardIdentity() {
  return { ...STEWARD_IDENTITY }
}

/**
 * Derive a box identity: known BX-1..BX-4 → fixed T-33 defaults; anything else
 * (new/unbound/unknown/malformed) → deterministic fallback. `name` is kept as
 * boxName/secondary metadata and never replaces the known nickname.
 */
/**
 * T-45/T-46 custom identity overlay: prefer snapshot `box.avatar` / `box.identity`
 * (server-resolved and already fallen back to `{kind:'derived'}` for invalid or
 * missing values). Only valid preset ids / non-empty upload URLs are used; the
 * job title is free text (max 40 Unicode code points) and falls back to the
 * derived role when empty. Nickname, identity color and symbol stay derived.
 */
function customBoxVisual(box) {
  const idn = box && typeof box.identity === 'object' && box.identity ? box.identity : null
  const av = box && typeof box.avatar === 'object' && box.avatar ? box.avatar : null
  const rawTitle = idn && typeof idn.jobTitle === 'string' ? idn.jobTitle : ''
  const jobTitle = Array.from(rawTitle.trim()).slice(0, BOX_IDENTITY_UI_LIMITS.jobTitleMaxChars).join('')
  let avatarKind = 'derived'
  let presetId = ''
  let imageUrl = ''
  const considerPreset = candidate => {
    if (avatarKind !== 'derived') return
    if (candidate && typeof candidate === 'object' && candidate.kind === 'preset' && findBoxAvatarPreset(candidate.presetId)) {
      avatarKind = 'preset'
      presetId = String(candidate.presetId)
    }
  }
  const considerUpload = candidate => {
    if (avatarKind !== 'derived') return
    if (candidate && typeof candidate === 'object' && candidate.kind === 'upload' && typeof candidate.url === 'string' && candidate.url.trim()) {
      avatarKind = 'upload'
      imageUrl = candidate.url.trim()
    }
  }
  if (av) {
    considerPreset(av)
    considerUpload(av)
  }
  // `box.identity` carries the same resolved avatar shape in snapshots and is
  // also accepted directly for optimistic/preview callers without box.avatar.
  if (avatarKind === 'derived' && idn) {
    considerPreset(idn.avatar)
    considerUpload(idn.avatar)
    if (avatarKind === 'derived' && idn.avatarKind === 'preset' && findBoxAvatarPreset(idn.presetId)) {
      avatarKind = 'preset'
      presetId = String(idn.presetId)
    }
    if (avatarKind === 'derived' && idn.avatarKind === 'upload' && idn.imageRef && typeof idn.imageRef.url === 'string' && idn.imageRef.url.trim()) {
      avatarKind = 'upload'
      imageUrl = idn.imageRef.url.trim()
    }
  }
  return { jobTitle, avatarKind, presetId, imageUrl }
}

export function deriveBoxIdentity(box) {
  if (box?.kind === 'steward' || box?.id === 'steward') return deriveStewardIdentity()
  const id = normalizeBoxId(box?.id ?? box?.boxId)
  const preset = BOX_IDENTITY_PRESETS[id]
  const rawName = text(box?.name ?? box?.boxName, 80)
  const base = preset
    ? {
        key: preset.key, kind: 'box', id, boxId: id, boxName: rawName,
        nickname: preset.nickname, role: preset.role, color: preset.color,
        monogram: preset.monogram, symbol: preset.symbol, fallback: false,
      }
    : deriveFallbackIdentity(box)
  const custom = customBoxVisual(box)
  return {
    ...base,
    role: custom.jobTitle || base.role,
    derivedRole: base.role,
    jobTitle: custom.jobTitle,
    jobTitleSource: custom.jobTitle ? 'custom' : 'derived',
    hasCustomJobTitle: Boolean(custom.jobTitle),
    avatarKind: custom.avatarKind,
    presetId: custom.presetId,
    imageUrl: custom.imageUrl,
    hasCustomAvatar: custom.avatarKind !== 'derived',
  }
}

/** Map host steward status (running / idle / missing) onto the shared status set. */
export function deriveStewardStatus(stewardStatus) {
  const raw = String(stewardStatus || '').toLowerCase()
  if (raw === 'running') return 'working'
  if (raw === 'missing') return 'offline'
  return 'idle'
}

function boxTasks(box, tasks) {
  const id = box?.id
  if (!id || !Array.isArray(tasks)) return []
  return tasks.filter(task => task && task.boxId === id)
}

function latestTask(list) {
  return [...list].sort((a, b) => {
    const at = Date.parse(a?.updatedAt || a?.reportedAt || a?.createdAt || 0) || 0
    const bt = Date.parse(b?.updatedAt || b?.reportedAt || b?.createdAt || 0) || 0
    return bt - at
  })[0] || null
}

/**
 * Derive the member status from existing data (T-33 §3.4 precedence):
 * pending → offline → paused → blocked → working → review → idle.
 * Task statuses are read as-is; no new backend state machine is introduced.
 */
export function deriveMemberStatus({ box, tasks = [], pending = null } = {}) {
  if (!box || typeof box !== 'object') return 'offline'
  const list = boxTasks(box, tasks)
  // Highest priority: R-5 approval/question/plan prompt waiting for the user.
  if (pending) return 'pending'
  if (box.unboundAt || box.sessionAvailable === false || box.status === 'offline') return 'offline'
  if (box.paused || box.status === 'paused') return 'paused'
  if (box.status === 'blocked' || list.some(task => task.status === 'blocked' || task.status === 'failed')) return 'blocked'
  if (box.status === 'running' || box.currentTaskId || list.some(task => task.status === 'running')) return 'working'
  if (box.status === 'review' || list.some(task => task.status === 'review')) return 'review'
  return 'idle'
}

/**
 * Build the status badge label + focus copy (primary/detail) for a member.
 * Copy is derived from the real box/task/pending data; never invents a state.
 */
export function buildMemberStatus({ box, tasks = [], pending = null } = {}) {
  const code = deriveMemberStatus({ box, tasks, pending })
  const label = STATUS_META[code]?.label || code
  const list = boxTasks(box, tasks)
  if (code === 'pending') {
    const primary = pending?.kind === 'question' ? '等你回答' : '等你确认审批'
    const detail = text(pending?.detail, 180) || text(pending?.title, 180) || '需要你确认或回答'
    return { code, label, primary, detail }
  }
  if (code === 'offline') {
    const primary = box?.unboundAt ? '已解绑' : '会话不可用'
    const detail = text(box?.holdReason, 180) || '打开或换绑会话后恢复；仍可查看与解绑'
    return { code, label, primary, detail }
  }
  if (code === 'paused') {
    return { code, label, primary: '暂停派发', detail: text(box?.holdReason, 180) || '暂停接新任务；恢复后可继续派发' }
  }
  if (code === 'blocked') {
    const blocked = latestTask(list.filter(task => task.status === 'blocked' || task.status === 'failed'))
    const reason = blocked?.blockReason ? (BLOCK_REASON_LABEL[blocked.blockReason] || '需要你处理') : '需要你处理'
    const primary = blocked ? `阻塞：${reason}` : '阻塞'
    const detail = blocked
      ? [blocked.id, blocked.title].filter(Boolean).join(' ')
      : (text(box?.holdReason, 180) || '需要你处理')
    return { code, label, primary, detail }
  }
  if (code === 'working') {
    const running = list.find(task => task.id === box?.currentTaskId) || latestTask(list.filter(task => task.status === 'running'))
    const taskId = box?.currentTaskId || running?.id || ''
    const taskTitle = text(box?.currentTaskTitle || running?.title, 140)
    const primary = taskId ? `正在做 ${taskId}${taskTitle ? ` · ${taskTitle}` : ''}` : '正在做任务'
    return { code, label, primary, detail: '' }
  }
  if (code === 'review') {
    const review = latestTask(list.filter(task => task.status === 'review'))
    const primary = review?.id ? `${review.id} 已交付，等你验收` : '已交付，等你验收'
    const detail = text(review?.title, 140) || ''
    return { code, label, primary, detail }
  }
  return {
    code,
    label,
    primary: '本轮空闲，可接新任务',
    detail: text(box?.holdReason, 180) || '',
  }
}

// ------------------------------------------------------------------ inline SVG badge portrait

const EMBLEM_PATHS = {
  compass: '<circle cx="0" cy="0" r="3.9"/><path d="m-2.1 2.1 1.5-3.5 2.7-1.8-1.5 3.5z" fill="currentColor" stroke="none"/>',
  blocks: '<rect x="-3.8" y="-3.2" width="3" height="3" rx=".5"/><rect x=".5" y="-3.2" width="3" height="3" rx=".5"/><rect x="-3.8" y=".8" width="3" height="3" rx=".5"/>',
  spark: '<path d="M0-4.3 1-1 4.3 0 1 1 0 4.3-1 1-4.3 0-1-1z" fill="currentColor" stroke="none"/>',
  bubble: '<path d="M-4-3.1h8v5.1h-4.2l-2.2 1.9V2H-4z"/>',
  pen: '<path d="M-3.6 3.6 1.2-3.2l2 2-4.8 4.8z"/><path d="M-3.6 3.6-1 2.9"/>',
  fallback: '<circle cx="0" cy="-1.8" r="1.9"/><path d="M-3.4 3.4c.5-2.2 1.8-3.3 3.4-3.3s2.9 1.1 3.4 3.3"/>',
  flag: '<path d="M-4-4v8"/><path d="M-4-4h7l-1.8 2L3 0h-7"/>',
  leaf: '<path d="M-4 4C-4-2 0-4 4-4c0 4-2 8-8 8z"/><path d="M-4 4l4-4"/>',
  bolt: '<path d="M.6-4.5-3 0h3l-1 4.5L3.6-1h-3z" fill="currentColor" stroke="none"/>',
}

const ACCESSORY_EXTRAS = {
  steward: (c) => `<path d="M20 25c0-8 5-12.5 12-12.5S44 17 44 25" fill="${c}" fill-opacity=".38"/>
    <circle cx="26.6" cy="27" r="4.1" fill="none" stroke="${c}" stroke-width="1.3"/><circle cx="37.4" cy="27" r="4.1" fill="none" stroke="${c}" stroke-width="1.3"/><path d="M30.7 27h2.6" stroke="${c}" stroke-width="1.1"/>`,
  bx1: (c) => `<path d="M20 26c0-8 5-13.5 12-13.5S44 18 44 26c-3-3-7-4.5-12-4.5S23 23 20 26z" fill="${c}" fill-opacity=".5"/>
    <rect x="22.4" y="23" width="8.4" height="7" rx="1.4" fill="none" stroke="${c}" stroke-width="1.3"/><rect x="33.2" y="23" width="8.4" height="7" rx="1.4" fill="none" stroke="${c}" stroke-width="1.3"/><path d="M30.8 26.5h2.4" stroke="${c}" stroke-width="1.1"/>`,
  bx2: (c) => `<circle cx="44" cy="14" r="5" fill="${c}" fill-opacity=".55"/>
    <path d="M20 26c0-8 5-13 12-13s12 5 12 13c-4-3-7-5-12-5s-8 2-12 5z" fill="${c}" fill-opacity=".45"/>
    <path d="M22 13.5l1.1 2.4 2.4 1.1-2.4 1.1L22 20.5l-1.1-2.4-2.4-1.1 2.4-1.1z" fill="${c}"/>`,
  bx3: (c) => `<path d="M19.5 28c0-9 5-16 12.5-16S44.5 19 44.5 28" fill="none" stroke="${c}" stroke-width="1.8"/>
    <rect x="16.5" y="25.5" width="5" height="9" rx="2.2" fill="${c}" fill-opacity=".6"/><rect x="42.5" y="25.5" width="5" height="9" rx="2.2" fill="${c}" fill-opacity=".6"/>
    <path d="M21 26c0-8 5-13 11-13s11 5 11 13c-3-2.5-7-3.5-11-3.5S24 23.5 21 26z" fill="${c}" fill-opacity=".4"/>`,
  bx4: (c) => `<path d="M17.5 24.5c1.5-8 8.3-13 15-13 6 0 12 3.7 14.5 9.5-6.2-2.2-12.6-2.3-18.5-.6-4 1.2-7.4 2.6-11 4.1z" fill="${c}" fill-opacity=".72"/>
    <path d="M32 11.5c.2-1.6 1.3-2.4 2.8-2.5" fill="none" stroke="${c}" stroke-width="1.2"/>
    <path d="M21 27c1-4 5-6.5 11-6.5s10 2.5 11 6.5c-3-1-6.5-1.5-11-1.5s-8 .5-11 1.5z" fill="${c}" fill-opacity=".35"/>`,
  p1: (c) => `<path d="M19.5 27c0-9 5.5-14.5 12.5-14.5S44.5 18 44.5 27c-3-3.5-7-5.5-12.5-5.5-4.5 0-8.5 2-12.5 5.5z" fill="${c}" fill-opacity=".55"/>
    <circle cx="26.6" cy="27" r="3.9" fill="none" stroke="${c}" stroke-width="1.3"/><circle cx="37.4" cy="27" r="3.9" fill="none" stroke="${c}" stroke-width="1.3"/><path d="M30.5 27h2.9" stroke="${c}" stroke-width="1.1"/>`,
  p2: (c) => `<path d="M20.5 25.5c0-8 4.8-13 11.5-13s11.5 5 11.5 13c-3-2.8-7-4.2-11.5-4.2S23.5 22.7 20.5 25.5z" fill="${c}" fill-opacity=".55"/>
    <path d="M16.5 27.5c0-9 6.3-16.5 15.5-16.5S47.5 18.5 47.5 27.5" fill="none" stroke="${c}" stroke-width="1.7"/><rect x="13.2" y="23.5" width="4.6" height="9" rx="2.2" fill="${c}" fill-opacity=".65"/><rect x="46.2" y="23.5" width="4.6" height="9" rx="2.2" fill="${c}" fill-opacity=".65"/>`,
  p3: (c) => `<path d="M18 29c0-10 5.8-17 14-17s14 7 14 17v6c-2.2-1-3.4-3-3.8-5.6-2 .9-4.2 1.3-6.6 1.3h-7.2c-2.4 0-4.6-.4-6.6-1.3C21.4 32 20.2 34 18 35z" fill="${c}" fill-opacity=".55"/>
    <path d="m38.2 13 1.5-3 1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5z" fill="${c}"/>`,
  p4: (c) => `<path d="M18 27c0-9 5.8-15 14-15s14 6 14 15c0 5.2-1 9.5-3 12.5-2.2-4.2-2.2-8.4-2.2-11.5-3 1.2-6 1.8-8.8 1.8s-5.8-.6-8.8-1.8c0 3.1 0 7.3-2.2 11.5-2-3-3-7.3-3-12.5z" fill="${c}" fill-opacity=".55"/>
    <circle cx="16.8" cy="34.5" r="2.2" fill="${c}" fill-opacity=".85"/><circle cx="47.2" cy="34.5" r="2.2" fill="${c}" fill-opacity=".85"/>`,
  p5: (c) => `<path d="M16 23.5c2-8.2 8-12 16-12s14 3.8 16 12c-4 1.8-8 2.8-12 2.8h-8c-4 0-8-1-12-2.8z" fill="${c}" fill-opacity=".65"/>
    <path d="M31.5 11.8c.3-1.8 1.2-2.8 2.8-3" fill="none" stroke="${c}" stroke-width="1.3"/><path d="M21 25.5c2-4 6-6 11-6s9 2 11 6c-3-.9-7-1.4-11-1.4s-8 .5-11 1.4z" fill="${c}" fill-opacity=".35"/>`,
  p6: (c) => `<circle cx="42" cy="12" r="5" fill="${c}" fill-opacity=".65"/><path d="M20 26c0-8 5-13 12-13s12 5 12 13c-3-3-7-4.2-12-4.2S23 22.8 20 26z" fill="${c}" fill-opacity=".5"/>
    <circle cx="26.4" cy="27" r="3.4" fill="none" stroke="${c}" stroke-width="1.2"/><circle cx="37.6" cy="27" r="3.4" fill="none" stroke="${c}" stroke-width="1.2"/><path d="M29.9 27h4.2" stroke="${c}" stroke-width="1.1"/>`,
  p7: (c) => `<path d="M18 21c2-7 8-11 14-11s12 4 14 11c-3-1.6-7-2.6-11-2.6h-6c-4 0-8 1-11 2.6z" fill="${c}" fill-opacity=".6"/>
    <path d="M44 20c3 .5 5.2 1.6 7 3.2-2 1-4.2 1.5-6.8 1.5" fill="${c}" fill-opacity=".55"/><path d="M21 26c2-3 6-5 11-5s9 2 11 5c-3-.8-7-1.2-11-1.2S24 25.2 21 26z" fill="${c}" fill-opacity=".35"/>`,
  p8: (c) => `<path d="M21 25c0-8 5-13 11-13s11 5 11 13c-2.5-3-5.5-4.5-9.5-4.5-1.2 3-4 4.8-8 5.3-2 .3-3.5.2-4.5-.8z" fill="${c}" fill-opacity=".55"/>
    <path d="M43.5 16c5 2.2 8 7.2 8 12.8 0 3-1 5.3-2.2 7.2-1.8-4-2.8-7.6-5.8-10.8" fill="${c}" fill-opacity=".5"/><path d="M18.5 28c0-9.5 6-16.5 14-16.5S46.5 18.5 46.5 28" fill="none" stroke="${c}" stroke-width="1.5" opacity=".75"/>`,
}

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}

function safeColor(value) {
  return /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? String(value) : TOKENS.identity.fallback
}

function emblemSvg(kind, cx, cy, scale, color) {
  const body = EMBLEM_PATHS[kind] || EMBLEM_PATHS.fallback
  return `<g transform="translate(${cx} ${cy}) scale(${scale})" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" color="${color}">${body}</g>`
}

/**
 * Inline SVG "工牌肖像" (Badge Portrait) for an identity. Pure string, no
 * external assets/ids; small sizes drop the monogram and keep the bust + emblem.
 * The wrapper component supplies the status ring/mark and aria-label.
 */
export function avatarSvg(identity, { size = 40 } = {}) {
  const m = identity || FALLBACK_IDENTITY
  const color = safeColor(m.color)
  const numericSize = Number.isFinite(Number(size)) ? Math.max(16, Math.min(96, Math.round(Number(size)))) : 40
  const small = numericSize <= 28
  const key = m.fallback ? 'fallback' : m.key
  const extras = !m.fallback && typeof ACCESSORY_EXTRAS[key] === 'function' ? ACCESSORY_EXTRAS[key](color) : ''
  const monogram = firstChar(m.monogram || m.nickname, '协')
  const badge = small
    ? `<circle cx="51" cy="51" r="12.5" fill="#12141A" stroke="${color}" stroke-opacity=".8" stroke-width="1.3"/>${emblemSvg(m.symbol, 51, 51, 1.05, '#F4F1EB')}`
    : `<circle cx="51" cy="51" r="10.2" fill="#12141A" stroke="${color}" stroke-opacity=".8" stroke-width="1.2"/>${emblemSvg(m.symbol, 51, 51, .85, '#F4F1EB')}<text x="13" y="57.5" text-anchor="middle" font-family="-apple-system,'PingFang SC','Microsoft YaHei',sans-serif" font-size="9.5" font-weight="700" fill="${color}">${escapeXml(monogram)}</text>`
  return `<svg width="${numericSize}" height="${numericSize}" viewBox="0 0 64 64" class="cw-avatar-svg" aria-hidden="true" focusable="false">
    <rect x="1" y="1" width="62" height="62" rx="15" fill="${color}" fill-opacity=".11" stroke="${color}" stroke-opacity=".42" stroke-width="1.4"/>
    <path d="M11 58c1-12 10-17 21-17s20 5 21 17z" fill="${color}" fill-opacity=".42" stroke="${color}" stroke-opacity=".65" stroke-width="1.2"/>
    <circle cx="32" cy="26.5" r="11.6" fill="#EFE4D2" stroke="${color}" stroke-opacity=".55" stroke-width="1.1"/>
    ${extras}
    ${badge}
  </svg>`
}

/** T-46 preset badge portrait (inline SVG, no external assets). Unknown ids fall back. */
export function presetAvatarSvg(presetId, { size = 40 } = {}) {
  const preset = findBoxAvatarPreset(presetId)
  if (!preset) return avatarSvg(FALLBACK_IDENTITY, { size })
  return avatarSvg({ key: preset.key, color: preset.color, monogram: preset.monogram, symbol: preset.symbol, fallback: false }, { size })
}
