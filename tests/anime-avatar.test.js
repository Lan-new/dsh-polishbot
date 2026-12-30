import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ANIME_AVATAR_ROSTER, ANIME_AVATAR_KEYS, DERIVED_AVATAR_ASSIGNMENTS, DERIVED_AVATAR_FALLBACK_POOL,
  FALLBACK_IDENTITY, BOX_AVATAR_PRESET_IDS, BOX_AVATAR_PRESETS, animeAvatarKeyForIdentity, deriveBoxIdentity,
  deriveStewardIdentity, findAnimeAvatar, presetAvatarSvg,
} from '../client/identity.js'
import { AVATAR_ANIME_SOURCES } from '../client/avatar-assets.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const assetsDir = path.join(root, 'client/assets/avatars/anime')
const teamUi = fs.readFileSync(path.join(root, 'client/team-ui.jsx'), 'utf8')
const identitySrc = fs.readFileSync(path.join(root, 'client/identity.js'), 'utf8')
const styles = fs.readFileSync(path.join(root, 'client/styles.js'), 'utf8')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

test('T-7/R-12 avatar library: 16 local PNG assets exist, are 128x128 RGBA PNG, one per roster character', () => {
  assert.equal(ANIME_AVATAR_ROSTER.length, 16)
  assert.equal(ANIME_AVATAR_KEYS.length, 16)
  assert.deepEqual([...ANIME_AVATAR_KEYS], Array.from({ length: 16 }, (_, i) => `bk${i + 1}`))
  assert.equal(new Set(ANIME_AVATAR_ROSTER.map(a => a.name)).size, 16, 'names must be distinct')
  assert.equal(new Set(ANIME_AVATAR_ROSTER.map(a => a.file)).size, 16, 'files must be distinct')
  assert.equal(new Set(ANIME_AVATAR_ROSTER.map(a => a.key)).size, 16, 'keys must be distinct')
  const files = fs.readdirSync(assetsDir).filter(f => f.endsWith('.png')).sort()
  assert.deepEqual(files, ANIME_AVATAR_ROSTER.map(a => a.file).sort())
  assert.ok(fs.existsSync(path.join(assetsDir, 'README.md')))
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let total = 0
  for (const entry of ANIME_AVATAR_ROSTER) {
    const bytes = fs.readFileSync(path.join(assetsDir, entry.file))
    total += bytes.length
    assert.ok(bytes.subarray(0, 8).equals(signature), `${entry.file} must be a PNG`)
    assert.equal(bytes.readUInt32BE(16), 128, `${entry.file} width`)
    assert.equal(bytes.readUInt32BE(20), 128, `${entry.file} height`)
    assert.equal(bytes[24], 8, `${entry.file} bit depth`)
    assert.equal(bytes[25], 6, `${entry.file} RGBA`)
    assert.match(entry.name, /^[\u4e00-\u9fa5]{2}$/, 'source character name')
  }
  assert.ok(total > 500 * 1024 && total < 700 * 1024, `asset volume stays as delivered (${total} bytes)`)
  // names with a same-named built-in identity keep their source name.
  assert.equal(findAnimeAvatar('bk1').name, '阿衡')
  assert.equal(findAnimeAvatar('bk2').name, '知微')
  assert.equal(findAnimeAvatar('bk3').name, '言溪')
  assert.equal(findAnimeAvatar('bk4').name, '绘野')
  assert.equal(findAnimeAvatar('nope'), null)
})

test('T-7/R-12 embedded bundle sources: 16 data URLs exactly match the local 128px PNGs; no external absolute path or URL', () => {
  assert.equal(Object.keys(AVATAR_ANIME_SOURCES).length, 16)
  assert.deepEqual(Object.keys(AVATAR_ANIME_SOURCES).sort(), [...ANIME_AVATAR_KEYS].sort())
  for (const entry of ANIME_AVATAR_ROSTER) {
    const dataUrl = AVATAR_ANIME_SOURCES[entry.key]
    assert.ok(dataUrl.startsWith('data:image/png;base64,'), `${entry.key} must be an inline PNG data URL`)
    const embedded = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64')
    const fileBytes = fs.readFileSync(path.join(assetsDir, entry.file))
    assert.ok(embedded.equals(fileBytes), `${entry.key} embedded bytes must equal ${entry.file}`)
    assert.equal(embedded.readUInt32BE(16), 128)
    assert.equal(embedded.readUInt32BE(20), 128)
  }
  const external = /D:[\\/]|wordbuddy|file:\/\/|https?:\/\//
  assert.ok(!external.test(identitySrc), 'identity.js must not reference an external absolute path/URL')
  assert.ok(!external.test(fs.readFileSync(path.join(root, 'client/avatar-assets.js'), 'utf8')), 'avatar-assets.js must only embed data URLs')
  assert.ok(!/wordbuddy|D:[\\/]/.test(teamUi), 'team-ui.jsx must not reference the source directory')
  assert.ok(pkg.files.includes('client/assets'), 'assets travel with the package')
  assert.equal(pkg.scripts['sync:avatars'], 'node scripts/sync-avatar-assets.mjs')
})

test('T-7/R-12 mapping: named built-ins + engineering fallback + stable unknown-box pool cover all 16 assets exactly once', () => {
  assert.deepEqual({ ...DERIVED_AVATAR_ASSIGNMENTS }, { steward: 'bk1', bx1: 'bk5', bx2: 'bk2', bx3: 'bk3', bx4: 'bk4' })
  assert.deepEqual([...DERIVED_AVATAR_FALLBACK_POOL], ['bk6', 'bk7', 'bk8', 'bk9', 'bk10', 'bk11', 'bk12', 'bk13', 'bk14', 'bk15', 'bk16'])
  const all = [...Object.values(DERIVED_AVATAR_ASSIGNMENTS), ...DERIVED_AVATAR_FALLBACK_POOL]
  assert.equal(all.length, 16)
  assert.deepEqual([...new Set(all)].sort(), [...ANIME_AVATAR_KEYS].sort(), 'every one of the 16 assets is mapped once')
  assert.equal(animeAvatarKeyForIdentity(deriveStewardIdentity()), 'bk1')
  assert.equal(animeAvatarKeyForIdentity(deriveBoxIdentity({ id: 'BX-1', name: 'DSH多工程AI协作工作台' })), 'bk5')
  assert.equal(animeAvatarKeyForIdentity(deriveBoxIdentity({ id: 'BX-2', name: 'UI 设计' })), 'bk2')
  assert.equal(animeAvatarKeyForIdentity(deriveBoxIdentity({ id: 'BX-3', name: '对话框' })), 'bk3')
  assert.equal(animeAvatarKeyForIdentity(deriveBoxIdentity({ id: 'BX-4', name: '界面' })), 'bk4')
  // custom job titles do not move the (inactive) default portrait; box identity stays stable.
  const customTitle = deriveBoxIdentity({ id: 'BX-1', name: 'x', identity: { jobTitle: '首席系统工程师', avatarKind: 'preset', presetId: 'preset-3' } })
  assert.equal(animeAvatarKeyForIdentity(customTitle), 'bk5')
  // unknown boxes: FNV-1a of boxId over the remaining 11, deterministic and collision-stable.
  assert.equal(animeAvatarKeyForIdentity(deriveBoxIdentity({ id: 'BX-5', name: 'x' })), 'bk11')
  assert.equal(animeAvatarKeyForIdentity(deriveBoxIdentity({ id: 'BX-9', name: '测试协作框' })), 'bk7')
  assert.equal(animeAvatarKeyForIdentity(deriveBoxIdentity({ id: 'BX-9', name: '别的名字' })), 'bk7', 'boxId, not name, drives the hash')
  assert.equal(animeAvatarKeyForIdentity(FALLBACK_IDENTITY), 'bk11')
  assert.equal(animeAvatarKeyForIdentity(null), 'bk11')
  for (let i = 5; i <= 40; i += 1) {
    const key = animeAvatarKeyForIdentity(deriveBoxIdentity({ id: `BX-${i}`, name: `Box ${i}` }))
    assert.ok(DERIVED_AVATAR_FALLBACK_POOL.includes(key), `BX-${i} must use the fallback pool`)
  }
  const distinct = new Set()
  for (let i = 5; i <= 40; i += 1) distinct.add(animeAvatarKeyForIdentity(deriveBoxIdentity({ id: `BX-${i}`, name: `${i}` })))
  assert.ok(distinct.size >= 8, `unknown boxes should spread across the pool (got ${distinct.size})`)
})

test('T-7/R-12 rendering: default (derived) avatars use anime <img>, custom preset/upload stay unchanged, load error falls back to SVG', () => {
  for (const marker of [
    "import { AVATAR_ANIME_SOURCES } from './avatar-assets.js'",
    'animeAvatarKeyForIdentity',
    "const animeKey = customKind === 'derived' ? animeAvatarKeyForIdentity(id) : ''",
    'const animeSrc = animeKey ? (AVATAR_ANIME_SOURCES[animeKey] || \'\') : \'\'',
    'const [failedAnime, setFailedAnime] = React.useState(\'\')',
    'const animeOk = Boolean(animeSrc) && failedAnime !== animeKey',
    "data-avatar-anime={customKind === 'derived' ? animeKey : undefined}",
    "data-avatar-default={customKind === 'derived' ? (animeOk ? 'anime' : 'svg-fallback') : undefined}",
    'data-avatar-kind="derived" data-avatar-anime={animeKey}',
    'className="cw-avatar-img cw-avatar-anime-img" src={animeSrc} alt="" draggable={false} onError={() => setFailedAnime(animeKey)}',
    "data-avatar-fallback={customKind === 'derived' ? 'svg' : undefined}",
    'const customKind = id.avatarKind === \'preset\' && id.presetId ? \'preset\' : (id.avatarKind === \'upload\' && id.imageUrl ? \'upload\' : \'derived\')',
    '<span className="cw-avatar-frame" data-avatar-kind="upload"><img className="cw-avatar-img" src={id.imageUrl} alt="" draggable={false} /></span>',
    "const artHtml = customKind === 'preset' ? presetAvatarSvg(id.presetId, { size: numericSize }) : avatarSvg(id, { size: numericSize })",
    'role="img" aria-label={label} title={title}',
    'data-avatar-key={id.key || \'fallback\'}',
  ]) assert.ok(teamUi.includes(marker), `team-ui avatar marker missing: ${marker}`)
  // the anime branch only renders for derived (no custom) identities, before the fallback SVG branch.
  const animeAt = teamUi.indexOf("customKind === 'derived' && animeOk")
  const uploadAt = teamUi.indexOf("customKind === 'upload'")
  const fallbackAt = teamUi.indexOf('data-avatar-fallback={customKind === \'derived\' ? \'svg\' : undefined}')
  assert.ok(uploadAt > 0 && animeAt > uploadAt && fallbackAt > animeAt, 'custom upload stays first, anime default second, SVG fallback last')
  // custom presets remain untouched (8 SVG presets, same ids/names) so existing user choices keep working.
  assert.deepEqual([...BOX_AVATAR_PRESET_IDS], ['preset-1', 'preset-2', 'preset-3', 'preset-4', 'preset-5', 'preset-6', 'preset-7', 'preset-8'])
  assert.equal(BOX_AVATAR_PRESETS.length, 8)
  assert.ok(presetAvatarSvg('preset-3', { size: 40 }).includes('cw-avatar-svg'))
  assert.ok(styles.includes('.cw-avatar-frame .cw-avatar-anime-img { user-select: none; -webkit-user-drag: none; }'))
  assert.ok(styles.includes('.cw-avatar-frame .cw-avatar-img { display: block; width: 100%; height: 100%; object-fit: cover; }'), 'existing square/cover container still applies to the anime images')
  assert.ok(styles.includes('border-radius: var(--cw-radius-avatar); overflow: hidden;'), 'frame keeps its rounded clip for the transparent-corner PNGs')
  // no old derived-SVG-only rendering remains: the old direct avatars are only reached through the fallback branch.
  const occurrences = (teamUi.match(/dangerouslySetInnerHTML=\{\{ __html: artHtml \}\}/g) || []).length
  assert.equal(occurrences, 1, 'a single SVG frame branch remains (preset + fallback)')
})

test('T-7/R-12 sync script + assets wiring: generator validates 128px RGBA and is reproducible from repo assets only', () => {
  const gen = fs.readFileSync(path.join(root, 'scripts/sync-avatar-assets.mjs'), 'utf8')
  for (const marker of [
    'client/assets/avatars/anime', 'client/avatar-assets.js', 'ANIME_AVATAR_ROSTER',
    'expected 128x128', 'expected 8-bit RGBA PNG', 'unexpected file in', 'missing avatar asset',
    'data:image/png;base64,', 'AVATAR_ANIME_SOURCES',
  ]) assert.ok(gen.includes(marker), `sync script marker missing: ${marker}`)
  assert.ok(!/wordbuddy/i.test(gen), 'generator must only read repo-local assets')
})
