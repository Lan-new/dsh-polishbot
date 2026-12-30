import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  BOX_AVATAR_PRESETS, BOX_AVATAR_PRESET_IDS, BOX_IDENTITY_UI_LIMITS,
  deriveBoxIdentity, deriveMemberStatus, findBoxAvatarPreset, presetAvatarSvg,
} from '../client/identity.js'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const teamUi = fs.readFileSync(new URL('../client/team-ui.jsx', import.meta.url), 'utf8')
const approval = fs.readFileSync(new URL('../client/approval-prompts.js', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')

test('T-46 preset library: exactly 8 T-45 preset ids with distinct art, names and hover descriptions', () => {
  assert.deepEqual([...BOX_AVATAR_PRESET_IDS], ['preset-1', 'preset-2', 'preset-3', 'preset-4', 'preset-5', 'preset-6', 'preset-7', 'preset-8'])
  assert.equal(BOX_AVATAR_PRESETS.length, 8)
  assert.deepEqual(BOX_AVATAR_PRESETS.map(p => p.id), [...BOX_AVATAR_PRESET_IDS])
  assert.equal(new Set(BOX_AVATAR_PRESETS.map(p => p.color)).size, 8, 'preset colors should be distinguishable')
  assert.equal(new Set(BOX_AVATAR_PRESETS.map(p => p.key)).size, 8, 'preset art keys should be distinct')
  assert.equal(new Set(BOX_AVATAR_PRESETS.map(p => p.name)).size, 8)
  for (const preset of BOX_AVATAR_PRESETS) {
    assert.ok(preset.name && preset.name.length <= 4, 'preset has short visible name')
    assert.ok(preset.description && preset.description.length >= 6, 'preset has hover description')
    assert.ok(preset.monogram && preset.symbol, 'preset has monogram + emblem')
    const svg = presetAvatarSvg(preset.id, { size: 40 })
    assert.ok(svg.startsWith('<svg') && svg.includes('cw-avatar-svg'), 'preset renders inline badge portrait SVG')
    assert.ok(svg.includes(preset.color), 'preset color is applied')
    assert.ok(svg.includes('translate(51 51)'), 'preset has emblem badge')
    assert.equal(findBoxAvatarPreset(preset.id), preset)
  }
  assert.equal(new Set(BOX_AVATAR_PRESETS.map(p => presetAvatarSvg(p.id, { size: 40 }))).size, 8, 'all 8 preset SVGs must differ')
  assert.ok(presetAvatarSvg('preset-999', { size: 40 }).includes('cw-avatar-svg'), 'unknown preset safely falls back')
  assert.equal(findBoxAvatarPreset('preset-999'), null)
})

test('T-46 deriveBoxIdentity: custom preset/upload avatar + jobTitle override; otherwise derived fallback; nickname/color/status stay derived', () => {
  const base = deriveBoxIdentity({ id: 'BX-1', name: '系统协作框' })
  assert.equal(base.role, '系统工程师')
  assert.equal(base.avatarKind, 'derived')
  assert.equal(base.nickname, '阿构')
  // preset custom
  const presetBox = {
    id: 'BX-1', name: '系统协作框',
    identity: { avatarKind: 'preset', presetId: 'preset-3', jobTitle: '  首席系统工程师  ', avatar: { kind: 'preset', presetId: 'preset-3' }, imageRef: null },
    avatar: { kind: 'preset', presetId: 'preset-3' },
  }
  const presetId = deriveBoxIdentity(presetBox)
  assert.equal(presetId.role, '首席系统工程师', 'custom jobTitle becomes the effective role')
  assert.equal(presetId.jobTitle, '首席系统工程师')
  assert.equal(presetId.jobTitleSource, 'custom')
  assert.equal(presetId.avatarKind, 'preset')
  assert.equal(presetId.presetId, 'preset-3')
  assert.equal(presetId.nickname, '阿构', 'nickname stays derived')
  assert.equal(presetId.color, base.color, 'identity color stays derived')
  // upload custom (snapshot box.avatar shape)
  const uploadBox = {
    id: 'BX-9', name: '测试协作框',
    identity: { avatarKind: 'upload', presetId: '', jobTitle: '视觉设计师', imageRef: { id: 'av-1', mediaType: 'image/png', bytes: 68, sha256: 'abc', url: '/api/collab-workbench/box-avatar?projectId=P-1&id=av-1' }, avatar: { kind: 'upload', id: 'av-1', url: '/api/collab-workbench/box-avatar?projectId=P-1&id=av-1', mediaType: 'image/png', bytes: 68, sha256: 'abc' } },
    avatar: { kind: 'upload', id: 'av-1', url: '/api/collab-workbench/box-avatar?projectId=P-1&id=av-1', mediaType: 'image/png', bytes: 68, sha256: 'abc' },
  }
  const uploadId = deriveBoxIdentity(uploadBox)
  assert.equal(uploadId.fallback, true, 'unknown box still uses fallback nickname/monogram')
  assert.equal(uploadId.nickname, '测试协作框')
  assert.equal(uploadId.role, '视觉设计师')
  assert.equal(uploadId.avatarKind, 'upload')
  assert.equal(uploadId.imageUrl, '/api/collab-workbench/box-avatar?projectId=P-1&id=av-1')
  assert.equal(uploadId.monogram, '测')
  // only identity supplied (optimistic UI) also resolves preset/upload/jobTitle
  const optimistic = deriveBoxIdentity({ id: 'BX-2', name: 'x', identity: { avatarKind: 'preset', presetId: 'preset-7', jobTitle: '提示词架构师' } })
  assert.equal(optimistic.role, '提示词架构师')
  assert.equal(optimistic.avatarKind, 'preset')
  assert.equal(optimistic.presetId, 'preset-7')
  const uploadOnly = deriveBoxIdentity({ id: 'BX-2', identity: { avatarKind: 'upload', imageRef: { id: 'av-2', url: '/api/collab-workbench/box-avatar?projectId=P-1&id=av-2' }, jobTitle: '' } })
  assert.equal(uploadOnly.avatarKind, 'upload')
  assert.equal(uploadOnly.role, '提示词调律师', 'empty jobTitle falls back to derived role')
  // empty title / empty avatar -> derived
  const cleared = deriveBoxIdentity({ id: 'BX-3', identity: { avatarKind: '', presetId: '', imageRef: null, jobTitle: '   ', avatar: { kind: 'derived' } }, avatar: { kind: 'derived' } })
  assert.equal(cleared.avatarKind, 'derived')
  assert.equal(cleared.jobTitle, '')
  assert.equal(cleared.jobTitleSource, 'derived')
  assert.equal(cleared.role, '对话设计师')
  // unknown preset / missing upload url fall back to derived avatar (role still custom)
  const unknownPreset = deriveBoxIdentity({ id: 'BX-4', identity: { avatarKind: 'preset', presetId: 'preset-unknown', jobTitle: '界面架构师' }, avatar: { kind: 'derived' } })
  assert.equal(unknownPreset.avatarKind, 'derived')
  assert.equal(unknownPreset.role, '界面架构师')
  const brokenUpload = deriveBoxIdentity({ id: 'BX-4', identity: { avatarKind: 'upload', jobTitle: '' }, avatar: { kind: 'upload' } })
  assert.equal(brokenUpload.avatarKind, 'derived')
  assert.equal(brokenUpload.role, '界面设计师')
  // 40 Unicode code points (emoji counts as one code point)
  const longTitle = '😀'.repeat(45)
  const truncated = deriveBoxIdentity({ id: 'BX-1', identity: { jobTitle: longTitle } })
  assert.equal(Array.from(truncated.jobTitle).length, BOX_IDENTITY_UI_LIMITS.jobTitleMaxChars)
  assert.equal(BOX_IDENTITY_UI_LIMITS.jobTitleMaxChars, 40)
  assert.equal(BOX_IDENTITY_UI_LIMITS.avatarMaxBytes, 2 * 1024 * 1024)
})

test('T-46 custom identity does not change status ring/mark or member-status derivation', () => {
  const box = { id: 'BX-1', status: 'running', sessionAvailable: true, identity: { jobTitle: '首席系统工程师' }, avatar: { kind: 'preset', presetId: 'preset-1' } }
  assert.equal(deriveMemberStatus({ box, tasks: [] }), 'working')
  assert.equal(deriveMemberStatus({ box: { ...box, paused: true }, tasks: [] }), 'paused')
  assert.equal(deriveMemberStatus({ box, tasks: [], pending: { kind: 'approval' } }), 'pending')
  assert.equal(deriveMemberStatus({ box, tasks: [{ status: 'blocked', boxId: 'BX-1' }] }), 'blocked')
  for (const marker of ['data-avatar-kind={customKind}', 'data-avatar-kind="upload"', 'cw-avatar-img', 'presetAvatarSvg(id.presetId', 'showRing ? <span className="cw-avatar-ring"', 'showStatusMark ? <span className="cw-avatar-mark"', 'role="img" aria-label={label}']) {
    assert.ok(teamUi.includes(marker), `team-ui custom avatar marker missing: ${marker}`)
  }
  assert.ok(styles.includes('.cw-avatar-frame .cw-avatar-img'), 'uploaded avatar image is styled inside the badge frame')
  assert.ok(styles.includes('object-fit: cover'))
})

test('T-46 new-box entry and edit-box entry share the identity editor: 8 presets + upload + job title + clear', () => {
  for (const marker of [
    'function BoxIdentityEditor(', 'BOX_AVATAR_PRESETS.map(preset =>', 'aria-label="预设头像"', 'aria-pressed={kind === \'derived\'}',
    'aria-pressed={active}', 'title={`${preset.name} · ${preset.description}`}', 'data-preset-id={preset.id}', 'cw-avatar-option-check',
    'aria-label="上传头像图片"', 'accept="image/png,image/jpeg,image/webp"', '移除头像', '更换图片', '上传中…', 'cw-form-error', 'role="alert"',
    '头像文件为空', '仅支持 PNG/JPG/WebP 头像图片', '头像图片不能超过 2MB', 'placeholder="例如：系统工程师"', 'BOX_IDENTITY_UI_LIMITS.jobTitleMaxChars',
    '留空则回退派生角色', 'cw-identity-preview', '默认派生',
  ]) assert.ok(main.includes(marker), `identity editor marker missing: ${marker}`)
  assert.ok(main.includes('function BindBoxModal(') && main.includes('function EditBoxModal('))
  const bindAt = main.indexOf('function BindBoxModal(')
  const editAt = main.indexOf('function EditBoxModal(')
  const bindSource = main.slice(bindAt, editAt)
  const editEnd = main.indexOf('function MilestoneModal(')
  const editSource = main.slice(editAt, editEnd)
  assert.ok(bindSource.includes('<BoxIdentityEditor projectId={project.id} value={identityDraft} onChange={setIdentityDraft}'), 'new box entry renders the shared editor')
  assert.ok(editSource.includes('<BoxIdentityEditor projectId={project.id} value={identityDraft} onChange={setIdentityDraft} baseBox={box}'), 'edit box entry renders the same editor')
  assert.ok(bindSource.includes('if (identity.avatarKind || identity.jobTitle) payload.identity = identity'), 'bindBox sends identity only when custom (legacy calls unchanged)')
  assert.ok(bindSource.includes('rpc(\'bindBox\', payload)'))
  assert.ok(editSource.includes('identity: boxIdentityPayload(identityDraft)'), 'updateBox patch.identity sends the current draft (including clears)')
  assert.ok(editSource.includes('boxIdentityDraftFromBox(box)'), 'edit draft initializes from snapshot box.identity/box.avatar')
  assert.ok(main.includes('BOX_IDENTITY_UI_LIMITS.avatarMimeTypes.includes(file.type)') && main.includes('file.size > BOX_IDENTITY_UI_LIMITS.avatarMaxBytes') && main.includes('!file.size'), 'client validates type/size/empty before upload')
  assert.ok(main.includes("if (d.avatarKind === 'preset' && d.presetId) return { avatarKind: 'preset', presetId: d.presetId, jobTitle }"), 'preset payload matches T-45')
  assert.ok(main.includes("return { avatarKind: 'upload', imageRef: { id: ref.id, mediaType: ref.mediaType || 'image/png', bytes: Number(ref.bytes) || 0, sha256: ref.sha256 || '' }, jobTitle }"), 'upload payload strips UI-only url/preview fields')
  assert.ok(main.includes("return { avatarKind: '', presetId: '', imageRef: null, jobTitle }"), 'clear payload clears avatar + jobTitle')
  // T-1 upload endpoint only; no new unrelated identity API.
  assert.ok(main.includes("/api/collab-workbench/box-avatar/upload?projectId="))
  assert.ok(main.includes("const res = await fetch(`/api/collab-workbench/box-avatar/upload?projectId="))
  assert.ok(!main.includes('/api/collab-workbench/box-identity'))
  assert.ok(!main.includes("rpc('bindBoxIdentity'") && !main.includes("rpc('updateBoxIdentity'"))
})

test('T-46 identity is resolved consistently in roster, task card/detail, Dock/plan, team strip and R-5 prompts', () => {
  for (const marker of [
    "identity: deriveBoxIdentity(box)", // roster entry
    "const identity = deriveBoxIdentity(identityBox)", // task card/time view
    "const boxIdentity = deriveBoxIdentity(boxRecord || { id: card.boxId, name: card.boxName })",
    "const taskBoxIdentity = deriveBoxIdentity(box || { id: task.boxId, name: task.boxName })",
    'const planIdentity = deriveBoxIdentity(planBox',
    'const boxRecord = (projectBoxes || []).find(record => record && record.id === box.boxId)',
    '<PlanOverviewChips overview={overview} projectBoxes={project.boxes} />',
    '<PlanOverviewChips overview={overview} compact projectBoxes={project.boxes} />',
    'identity: boxView.identity, avatar: boxView.avatar',
    'identity: item.boxIdentity || undefined, avatar: item.boxAvatar || undefined',
    'function TaskCard(', 'function TaskDetailModal(', 'function PlanEditor(', 'function PendingPromptBanner(',
  ]) assert.ok(main.includes(marker), `identity sync marker missing: ${marker}`)
  assert.ok(teamUi.includes('function TeamStrip('), 'TeamStrip should stay in team-ui and consume full box identity')
  assert.ok(teamUi.includes('const identity = deriveBoxIdentity(box)'), 'TeamStrip should derive custom identity from each box')
  for (const marker of ['boxIdentity: box.identity', 'boxAvatar: box.avatar']) {
    assert.ok(approval.includes(marker), `approval prompt pass-through missing: ${marker}`)
  }
  // T-43 settings copy no longer claims identity is read-only/not editable; it points to the edit entry.
  assert.ok(main.includes('由协作框身份解析 · 自定义在「协作框」页编辑'))
  assert.ok(main.includes('头像与职位在「协作框」页的「编辑分工」中修改或清除（留空回退派生）'))
  assert.ok(!main.includes('不新增可编辑身份或持久化字段'))
  assert.ok(!main.includes('自定义昵称/头像为后续可选能力'))
})

test('T-46 editor CSS is A-tokenized and usable on narrow modals', () => {
  const start = styles.indexOf('/* T-46 box identity editor')
  const end = styles.indexOf('.cw-modal-mask {', start)
  assert.ok(start > 0 && end > start)
  const css = styles.slice(start, end)
  for (const marker of ['.cw-identity-editor {', '.cw-avatar-preset-grid {', 'grid-template-columns: repeat(3, minmax(0, 1fr))', '.cw-avatar-option.active {', 'border-color: var(--cw-accent)', '.cw-avatar-option-check {', '.cw-preset-art {', '.cw-identity-upload {', '.cw-form-error {', 'var(--cw-danger-text)', 'flex-wrap: wrap', 'min-width: 0']) {
    assert.ok(css.includes(marker), `identity editor CSS marker missing: ${marker}`)
  }
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), 'T-46 editor CSS must not contain raw colors')
  assert.ok(!css.includes('backdrop-filter'), 'no new glass layer for identity editor')
})
