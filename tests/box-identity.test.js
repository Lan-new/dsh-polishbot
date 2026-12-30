import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createEnv, createProjectWithBoxes } from './helpers.js'
import { Workbench, BOX_AVATAR_PRESET_IDS, BOX_AVATAR_PRESETS, BOX_IDENTITY_LIMITS } from '../host/engine.js'
import { TINY_PNG, TINY_JPEG, TINY_WEBP, makePng, makeJpeg } from './avatar-fixtures.js'

function cleanup(env) {
  return () => { try { fs.rmSync(env.root, { recursive: true, force: true }) } catch { /* ignore */ } }
}
function addSession(env, id) {
  env.sessions.set(id, { cwd: env.workspaceDir, preset: 'expert-identity' })
  return id
}
function avatarDir(env, projectId) {
  return path.join(env.root, 'project-data', projectId, 'avatars')
}

test('T-45 协作框自定义身份：创建（预设头像+职位）/快照/编辑/清除/校验/回退', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B'])
  // Preset library contract for front-end (T-46).
  assert.equal(BOX_AVATAR_PRESET_IDS.length, 8)
  assert.deepEqual(BOX_AVATAR_PRESETS.map(item => item.id), [...BOX_AVATAR_PRESET_IDS])
  assert.equal(BOX_IDENTITY_LIMITS.jobTitleMaxChars, 40)
  assert.equal(BOX_IDENTITY_LIMITS.presetIdMaxChars, 40)
  assert.equal(BOX_IDENTITY_LIMITS.avatarMaxBytes, 2 * 1024 * 1024)

  const { boxId } = await env.engine.bindBox({
    projectId, sessionId: addSession(env, 'session-id-preset'), name: '身份预设框', responsibilities: '身份测试', scopePaths: ['src'],
    identity: { avatarKind: 'preset', presetId: '  preset-3  ', jobTitle: '  产品设计负责人  ' },
  })
  let project = env.engine.getProject(projectId)
  let box = project.boxes.find(item => item.id === boxId)
  assert.deepEqual(box.identity, { avatarKind: 'preset', presetId: 'preset-3', imageRef: null, jobTitle: '产品设计负责人' })
  // Existing bindBox return shape and box fields stay compatible.
  for (const key of ['id', 'name', 'responsibilities', 'scopePaths', 'sessionId', 'stewardControllable', 'paused', 'unboundAt']) {
    assert.equal(Object.hasOwn(box, key), true, `existing box field ${key}`)
  }
  let snap = await env.engine.snapshot({ projectId })
  let view = snap.project.boxes.find(item => item.id === boxId)
  assert.deepEqual(view.identity, {
    avatarKind: 'preset',
    presetId: 'preset-3',
    imageRef: null,
    jobTitle: '产品设计负责人',
    jobTitleSource: 'custom',
    hasCustomAvatar: true,
    hasCustomJobTitle: true,
    avatarFallbackReason: '',
    avatar: { kind: 'preset', presetId: 'preset-3' },
  })
  assert.deepEqual(view.avatar, { kind: 'preset', presetId: 'preset-3' })
  assert.equal(view.name, '身份预设框')
  assert.equal(view.responsibilities, '身份测试')

  // Update only jobTitle → avatar preserved; whitespace trimmed.
  await env.engine.updateBox({ projectId, boxId, patch: { identity: { jobTitle: '  首席体验官  ' } } })
  view = (await env.engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.equal(view.identity.jobTitle, '首席体验官')
  assert.equal(view.identity.jobTitleSource, 'custom')
  assert.deepEqual(view.avatar, { kind: 'preset', presetId: 'preset-3' })
  // Blank/whitespace jobTitle clears it and falls back to derived role.
  await env.engine.updateBox({ projectId, boxId, patch: { identity: { jobTitle: '   ' } } })
  view = (await env.engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.equal(view.identity.jobTitle, '')
  assert.equal(view.identity.jobTitleSource, 'derived')
  assert.equal(view.identity.hasCustomJobTitle, false)
  assert.deepEqual(view.avatar, { kind: 'preset', presetId: 'preset-3' })

  // Max-length jobTitle accepted; over limit rejected without mutation.
  const title40 = '角'.repeat(40)
  await env.engine.updateBox({ projectId, boxId, patch: { identity: { jobTitle: title40 } } })
  assert.equal((await env.engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId).identity.jobTitle, title40)
  const beforeInvalid = JSON.stringify(env.engine.getProject(projectId).boxes.find(item => item.id === boxId).identity)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { identity: { jobTitle: '角'.repeat(41) } } }), /职位名称最多 40 个字/)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { identity: { jobTitle: 123 } } }), /职位名称必须为文本/)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { identity: [] } }), /identity 必须为对象/)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'bogus' } } }), /头像类型只能为 preset、upload、none 或空/)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'preset', presetId: '   ' } } }), /预设头像 id 不能为空/)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'preset', presetId: 'p'.repeat(41) } } }), /预设头像 id 最多 40 个字符/)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'preset', presetId: 'preset-1', imageRef: { id: 'av-x' } } } }), /头像只能二选一/)
  await assert.rejects(() => env.engine.updateBox({ projectId, boxId, patch: { identity: { presetId: 'preset-1', imageRef: { id: 'av-x' } } } }), /头像只能二选一/)
  assert.equal(JSON.stringify(env.engine.getProject(projectId).boxes.find(item => item.id === boxId).identity), beforeInvalid)

  // Clearing avatar keeps jobTitle and falls back to derived avatar.
  await env.engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: '' } } })
  view = (await env.engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.deepEqual(view.avatar, { kind: 'derived' })
  assert.equal(view.identity.avatarKind, '')
  assert.equal(view.identity.presetId, '')
  assert.equal(view.identity.imageRef, null)
  assert.equal(view.identity.hasCustomAvatar, false)
  assert.equal(view.identity.avatarFallbackReason, 'no_custom')
  assert.equal(view.identity.jobTitle, title40)
  assert.equal(view.identity.jobTitleSource, 'custom')
  // identity:null clears both avatar and job title.
  await env.engine.updateBox({ projectId, boxId, patch: { identity: null } })
  view = (await env.engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.equal(view.identity.jobTitle, '')
  assert.equal(view.identity.jobTitleSource, 'derived')
  assert.deepEqual(view.avatar, { kind: 'derived' })
  assert.equal(view.identity.hasCustomAvatar, false)

  // Unknown preset id is accepted by format validation but snapshot falls back to derived identity.
  await env.engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'preset', presetId: 'preset-unknown', jobTitle: '资深顾问' } } })
  project = env.engine.getProject(projectId)
  box = project.boxes.find(item => item.id === boxId)
  assert.equal(box.identity.avatarKind, 'preset')
  assert.equal(box.identity.presetId, 'preset-unknown')
  view = (await env.engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.deepEqual(view.avatar, { kind: 'derived' })
  assert.equal(view.identity.avatarKind, '')
  assert.equal(view.identity.presetId, '')
  assert.equal(view.identity.imageRef, null)
  assert.equal(view.identity.hasCustomAvatar, false)
  assert.equal(view.identity.avatarFallbackReason, 'unknown_preset')
  assert.equal(view.identity.jobTitle, '资深顾问')
  assert.equal(view.identity.jobTitleSource, 'custom')

  // Bind without identity (or presetId-only shorthand) keeps compatibility.
  const { boxId: plainBox } = await env.engine.bindBox({ projectId, sessionId: addSession(env, 'session-id-plain'), name: '无身份框', responsibilities: '普通职责', scopePaths: ['src'] })
  view = (await env.engine.snapshot({ projectId })).project.boxes.find(item => item.id === plainBox)
  assert.deepEqual(view.avatar, { kind: 'derived' })
  assert.equal(view.identity.hasCustomAvatar, false)
  assert.equal(view.identity.avatarFallbackReason, 'no_custom')
  const { boxId: shorthandBox } = await env.engine.bindBox({ projectId, sessionId: addSession(env, 'session-id-short'), name: '简写框', responsibilities: '普通职责', scopePaths: ['src'], identity: { presetId: 'preset-2' } })
  view = (await env.engine.snapshot({ projectId })).project.boxes.find(item => item.id === shorthandBox)
  assert.deepEqual(view.avatar, { kind: 'preset', presetId: 'preset-2' })
  assert.equal(view.identity.presetId, 'preset-2')
  // Reject invalid identity on bind without creating a box.
  const countBefore = env.engine.getProject(projectId).boxes.length
  await assert.rejects(() => env.engine.bindBox({ projectId, sessionId: addSession(env, 'session-id-bad'), name: '坏身份框', responsibilities: '普通职责', scopePaths: ['src'], identity: { jobTitle: 'x'.repeat(41) } }), /职位名称最多 40/)
  await assert.rejects(() => env.engine.bindBox({ projectId, sessionId: addSession(env, 'session-id-bad2'), name: '坏身份框2', responsibilities: '普通职责', scopePaths: ['src'], identity: { avatarKind: 'upload', imageRef: { id: 'av-missing' } } }), /头像图片不存在或已失效/)
  assert.equal(env.engine.getProject(projectId).boxes.length, countBefore)
  assert.equal(boxes.length, 2)
})

test('T-45 头像上传/读取校验：PNG/JPG/WebP、≤2MB、真实类型与结构校验、失效回退', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId } = await createProjectWithBoxes(env, ['A', 'B'])
  const engine = env.engine
  const dir = avatarDir(env, projectId)

  const storedPng = await engine.storeBoxAvatar({ projectId, data: TINY_PNG, mediaType: 'image/png' })
  assert.match(storedPng.imageRef.id, /^av-[a-f0-9]{24}$/)
  assert.equal(storedPng.imageRef.mediaType, 'image/png')
  assert.equal(storedPng.imageRef.bytes, TINY_PNG.length)
  assert.match(storedPng.imageRef.sha256, /^[a-f0-9]{64}$/)
  assert.ok(fs.existsSync(path.join(dir, `${storedPng.imageRef.id}.png`)))
  const readPng = await engine.readBoxAvatar({ projectId, id: storedPng.imageRef.id })
  assert.equal(readPng.mediaType, 'image/png')
  assert.deepEqual(readPng.data, TINY_PNG)
  // JPEG and WebP are accepted too.
  const storedJpg = await engine.storeBoxAvatar({ projectId, data: TINY_JPEG, mediaType: 'image/jpeg' })
  assert.equal(storedJpg.imageRef.mediaType, 'image/jpeg')
  assert.ok(fs.existsSync(path.join(dir, `${storedJpg.imageRef.id}.jpg`)))
  const readJpg = await engine.readBoxAvatar({ projectId, id: storedJpg.imageRef.id })
  assert.equal(readJpg.mediaType, 'image/jpeg')
  const storedWebp = await engine.storeBoxAvatar({ projectId, data: TINY_WEBP })
  assert.equal(storedWebp.imageRef.mediaType, 'image/webp')
  assert.ok(fs.existsSync(path.join(dir, `${storedWebp.imageRef.id}.webp`)))
  // Declared MIME is optional; image/jpg alias normalizes to image/jpeg.
  const storedJpgAlias = await engine.storeBoxAvatar({ projectId, data: makeJpeg(), mediaType: 'image/jpg' })
  assert.equal(storedJpgAlias.imageRef.mediaType, 'image/jpeg')

  // Size limit: exactly 2MB accepted, >2MB rejected.
  const maxPng = makePng(BOX_IDENTITY_LIMITS.avatarMaxBytes)
  assert.equal(maxPng.length, BOX_IDENTITY_LIMITS.avatarMaxBytes)
  const storedMax = await engine.storeBoxAvatar({ projectId, data: maxPng, mediaType: 'image/png' })
  assert.equal(storedMax.imageRef.bytes, BOX_IDENTITY_LIMITS.avatarMaxBytes)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: makePng(BOX_IDENTITY_LIMITS.avatarMaxBytes + 1), mediaType: 'image/png' }), /头像图片不能超过 2MB/)

  // Validation failures: empty / wrong type / corrupt / declared type mismatch.
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: Buffer.alloc(0) }), /头像文件为空/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: Buffer.from('GIF89a not allowed') }), /仅支持 PNG\/JPG\/WebP 头像图片/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: Buffer.from('plain text') }), /仅支持 PNG\/JPG\/WebP 头像图片/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: Buffer.from('GIF89a not allowed'), mediaType: 'image/gif' }), /仅支持 PNG\/JPG\/WebP 头像图片/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: TINY_PNG, mediaType: 'text/plain' }), /仅支持 PNG\/JPG\/WebP 头像图片/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: TINY_PNG.subarray(0, 20), mediaType: 'image/png' }), /头像文件已损坏或不是有效的 PNG\/JPG\/WebP 图片/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: TINY_JPEG.subarray(0, TINY_JPEG.length - 2), mediaType: 'image/jpeg' }), /头像文件已损坏/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: TINY_WEBP.subarray(0, 16), mediaType: 'image/webp' }), /头像文件已损坏/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId, data: TINY_PNG, mediaType: 'image/jpeg' }), /头像文件类型不一致：声明为 image\/jpeg，实际为 image\/png/)
  await assert.rejects(() => engine.storeBoxAvatar({ projectId: 'P-404', data: TINY_PNG }), /工程不存在/)
  assert.equal((await engine.readBoxAvatar({ projectId, id: 'av-unknown' }).catch(error => error.message)), '头像图片不存在')

  // Create a box referencing an uploaded image; snapshot exposes direct URL/ref.
  const { boxId } = await engine.bindBox({
    projectId, sessionId: addSession(env, 'session-id-upload'), name: '上传头像框', responsibilities: '上传测试', scopePaths: ['src'],
    identity: { avatarKind: 'upload', imageRef: storedPng.imageRef, jobTitle: '视觉设计师' },
  })
  let project = engine.getProject(projectId)
  const storedBox = project.boxes.find(item => item.id === boxId)
  assert.deepEqual(storedBox.identity, {
    avatarKind: 'upload', presetId: '', imageRef: { id: storedPng.imageRef.id, mediaType: 'image/png', bytes: TINY_PNG.length, sha256: storedPng.imageRef.sha256 }, jobTitle: '视觉设计师',
  })
  let view = (await engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  const expectedUrl = `/api/collab-workbench/box-avatar?projectId=${encodeURIComponent(projectId)}&id=${encodeURIComponent(storedPng.imageRef.id)}`
  assert.equal(view.identity.avatarKind, 'upload')
  assert.equal(view.identity.presetId, '')
  assert.equal(view.identity.imageRef.url, expectedUrl)
  assert.deepEqual(view.identity.imageRef, { id: storedPng.imageRef.id, mediaType: 'image/png', bytes: TINY_PNG.length, sha256: storedPng.imageRef.sha256, url: expectedUrl })
  assert.deepEqual(view.avatar, { kind: 'upload', id: storedPng.imageRef.id, url: expectedUrl, mediaType: 'image/png', bytes: TINY_PNG.length, sha256: storedPng.imageRef.sha256 })
  assert.equal(view.identity.jobTitle, '视觉设计师')
  assert.equal(view.identity.hasCustomAvatar, true)
  assert.equal(view.identity.avatarFallbackReason, '')

  // Invalid/stale imageRef rejected on bind/update without changing existing identity.
  await assert.rejects(() => engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'upload', imageRef: { id: 'av-deadbeef' } } } }), /头像图片不存在或已失效/)
  await assert.rejects(() => engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'upload', imageRef: { ...storedPng.imageRef, mediaType: 'image/jpeg' } } } }), /头像图片类型与引用不一致/)
  await engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'upload' } } })
  view = (await engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.equal(view.identity.avatarKind, 'upload', 'kind=upload without new imageRef keeps existing valid upload')

  // Delete the stored file → snapshot falls back to derived identity (jobTitle stays custom).
  fs.rmSync(path.join(dir, `${storedPng.imageRef.id}.png`))
  view = (await engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.deepEqual(view.avatar, { kind: 'derived' })
  assert.equal(view.identity.avatarKind, '')
  assert.equal(view.identity.imageRef, null)
  assert.equal(view.identity.hasCustomAvatar, false)
  assert.equal(view.identity.avatarFallbackReason, 'missing_image')
  assert.equal(view.identity.jobTitle, '视觉设计师')
  assert.equal(view.identity.jobTitleSource, 'custom')
  // Uploading and binding a new image revives a custom avatar; corrupt file also falls back.
  const storedNew = await engine.storeBoxAvatar({ projectId, data: TINY_JPEG, mediaType: 'image/jpeg' })
  await engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: 'upload', imageRef: storedNew.imageRef } } })
  view = (await engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.equal(view.avatar.kind, 'upload')
  assert.equal(view.avatar.mediaType, 'image/jpeg')
  fs.writeFileSync(path.join(dir, `${storedNew.imageRef.id}.jpg`), 'corrupted same-ish file')
  view = (await engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.deepEqual(view.avatar, { kind: 'derived' })
  assert.equal(view.identity.avatarFallbackReason, 'invalid_image')
  // Clear avatar → clean derived fallback; jobTitle still custom until cleared.
  await engine.updateBox({ projectId, boxId, patch: { identity: { avatarKind: '' } } })
  view = (await engine.snapshot({ projectId })).project.boxes.find(item => item.id === boxId)
  assert.equal(view.identity.avatarFallbackReason, 'no_custom')
  assert.equal(view.identity.jobTitle, '视觉设计师')
})

test('T-45 持久化/重启与旧工程兼容：自定义身份保留；无 identity/未知预设/失效图片回退派生', async t => {
  const env = createEnv({ vcs: false }); t.after(cleanup(env))
  const { projectId, boxes } = await createProjectWithBoxes(env, ['A', 'B', 'C'])
  const engine = env.engine
  const { boxId: customBoxId } = await engine.bindBox({
    projectId, sessionId: addSession(env, 'session-id-restart'), name: '重启保留框', responsibilities: '持久化测试', scopePaths: ['src'],
    identity: { avatarKind: 'preset', presetId: 'preset-5', jobTitle: '持久化职位' },
  })
  // Make box identities absent/unknown/stale before reload to simulate legacy + bad data in one state file.
  const stateRaw = JSON.parse(fs.readFileSync(env.stateFile, 'utf8'))
  const savedProject = stateRaw.projects.find(item => item.id === projectId)
  const legacyBox = savedProject.boxes.find(item => item.id === boxes[0].boxId)
  delete legacyBox.identity
  const unknownBox = savedProject.boxes.find(item => item.id === boxes[1].boxId)
  unknownBox.identity = { avatarKind: 'preset', presetId: 'preset-unknown', jobTitle: '  旧职位  ' }
  const staleUploadBox = savedProject.boxes.find(item => item.id === boxes[2].boxId)
  staleUploadBox.identity = { avatarKind: 'upload', imageRef: { id: 'av-missing123', mediaType: 'image/png', bytes: 12, sha256: '' }, jobTitle: '旧图片职位' }
  fs.writeFileSync(env.stateFile, JSON.stringify(stateRaw, null, 2), 'utf8')

  const reloaded = new Workbench({ deps: env.deps, stateFile: env.stateFile })
  await reloaded.init()
  const snap = await reloaded.snapshot({ projectId })
  // Existing custom identity survives restart with exact stored fields.
  const custom = snap.project.boxes.find(item => item.id === customBoxId)
  assert.equal(custom.identity.avatarKind, 'preset')
  assert.equal(custom.identity.presetId, 'preset-5')
  assert.equal(custom.identity.jobTitle, '持久化职位')
  assert.equal(custom.identity.jobTitleSource, 'custom')
  assert.deepEqual(custom.avatar, { kind: 'preset', presetId: 'preset-5' })
  assert.equal(custom.name, '重启保留框')
  // Legacy box without identity loads cleanly and falls back to derived identity.
  const legacy = snap.project.boxes.find(item => item.id === boxes[0].boxId)
  assert.equal(legacy.name, 'A')
  assert.equal(legacy.responsibilities?.length > 0, true)
  assert.deepEqual(legacy.avatar, { kind: 'derived' })
  assert.equal(legacy.identity.avatarFallbackReason, 'no_custom')
  assert.equal(legacy.identity.jobTitle, '')
  assert.equal(legacy.identity.jobTitleSource, 'derived')
  // Unknown preset falls back to derived avatar; jobTitle still custom (trimmed on load).
  const unknown = snap.project.boxes.find(item => item.id === boxes[1].boxId)
  assert.deepEqual(unknown.avatar, { kind: 'derived' })
  assert.equal(unknown.identity.avatarFallbackReason, 'unknown_preset')
  assert.equal(unknown.identity.presetId, '')
  assert.equal(unknown.identity.jobTitle, '旧职位')
  assert.equal(unknown.identity.jobTitleSource, 'custom')
  // Stale upload reference falls back to derived avatar; jobTitle custom.
  const stale = snap.project.boxes.find(item => item.id === boxes[2].boxId)
  assert.deepEqual(stale.avatar, { kind: 'derived' })
  assert.equal(stale.identity.avatarFallbackReason, 'missing_image')
  assert.equal(stale.identity.imageRef, null)
  assert.equal(stale.identity.jobTitle, '旧图片职位')
  // Loaded boxes remain editable; updates persist to the same file.
  await reloaded.updateBox({ projectId, boxId: boxes[0].boxId, patch: { identity: { avatarKind: 'preset', presetId: 'preset-1', jobTitle: '新职位' } } })
  const savedAgain = JSON.parse(fs.readFileSync(env.stateFile, 'utf8')).projects.find(item => item.id === projectId).boxes.find(item => item.id === boxes[0].boxId)
  assert.deepEqual(savedAgain.identity, { avatarKind: 'preset', presetId: 'preset-1', imageRef: null, jobTitle: '新职位' })
  const snapAgain = await reloaded.snapshot({ projectId })
  assert.deepEqual(snapAgain.project.boxes.find(item => item.id === boxes[0].boxId).avatar, { kind: 'preset', presetId: 'preset-1' })
  assert.equal(snapAgain.project.boxes.find(item => item.id === customBoxId).identity.jobTitle, '持久化职位')
})
