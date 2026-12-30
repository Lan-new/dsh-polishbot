import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  STEWARD_IDENTITY, BOX_IDENTITY_PRESETS, STATUS_META, ALL_STATUS_ORDER,
  avatarSvg, buildMemberStatus, deriveBoxIdentity, deriveFallbackIdentity,
  deriveMemberStatus, deriveStewardIdentity, deriveStewardStatus, normalizeBoxId,
} from '../client/identity.js'
import { summarizeBoxLedger } from '../client/ledger-summary.js'
import { TOKENS } from '../client/tokens.js'

const read = name => fs.readFileSync(new URL('../client/' + name, import.meta.url), 'utf8')

test('T-37 known identities: steward + BX-1..BX-4 match T-33 §3.3 (nickname / role / color / monogram / symbol)', () => {
  const steward = deriveStewardIdentity()
  assert.equal(steward.nickname, '阿衡')
  assert.equal(steward.role, '团队管家')
  assert.equal(steward.color, '#CBB38B')
  assert.equal(steward.monogram, '衡')
  assert.equal(steward.symbol, 'compass')
  assert.equal(steward.fallback, false)
  assert.equal(steward.kind, 'steward')

  const expected = {
    'BX-1': ['阿构', '系统工程师', '#4FB3A5', '构', 'blocks', 'bx1'],
    'BX-2': ['知微', '提示词调律师', '#E18D8D', '微', 'spark', 'bx2'],
    'BX-3': ['言溪', '对话设计师', '#7F9CF5', '溪', 'bubble', 'bx3'],
    'BX-4': ['绘野', '界面设计师', '#A78BFA', '野', 'pen', 'bx4'],
  }
  for (const [id, [nickname, role, color, monogram, symbol, key]] of Object.entries(expected)) {
    const identity = deriveBoxIdentity({ id, name: '任意技术名称（不覆盖昵称）', responsibilities: '职责' })
    assert.equal(identity.key, key)
    assert.equal(identity.nickname, nickname, `${id} nickname`)
    assert.equal(identity.role, role, `${id} role`)
    assert.equal(identity.color, color, `${id} color`)
    assert.equal(identity.color, TOKENS.identity[key], `${id} token`)
    assert.equal(identity.monogram, monogram, `${id} monogram`)
    assert.equal(identity.symbol, symbol, `${id} symbol`)
    assert.equal(identity.fallback, false)
    assert.equal(identity.boxName, '任意技术名称（不覆盖昵称）')
  }
  // Lowercase / whitespace box ids still resolve to the same preset.
  assert.equal(deriveBoxIdentity({ id: ' bx-3 ', name: 'x' }).nickname, '言溪')
  assert.equal(normalizeBoxId(' bx-1 '), 'BX-1')
  assert.equal(deriveBoxIdentity(null).nickname, '成员')
  assert.equal(deriveBoxIdentity({ kind: 'steward' }).nickname, '阿衡')
})

test('T-37 fallback: unknown / new / malformed boxes get deterministic neutral first-character identity, never blank', () => {
  const unknown = deriveBoxIdentity({ id: 'BX-9', name: '测试协作框', responsibilities: '负责新模块' })
  assert.equal(unknown.fallback, true)
  assert.equal(unknown.nickname, '测试协作框')
  assert.equal(unknown.role, '协作框')
  assert.equal(unknown.color, '#8F9AAB')
  assert.equal(unknown.color, TOKENS.identity.fallback)
  assert.equal(unknown.monogram, '测')
  assert.deepEqual(deriveBoxIdentity({ id: 'BX-9', name: '测试协作框' }), deriveBoxIdentity({ id: 'BX-9', name: '测试协作框' }), 'fallback must be deterministic')

  const longName = deriveBoxIdentity({ id: 'BX-10', name: '这是一个很长的新协作框名称' })
  assert.equal(longName.nickname, '这是一个很长的新…')
  assert.equal(longName.role, '协作框')
  assert.equal(longName.fallback, true)

  const idOnly = deriveBoxIdentity({ id: 'BX-10' })
  assert.equal(idOnly.nickname, '成员 BX-10')
  assert.equal(idOnly.monogram, 'B')
  assert.equal(idOnly.color, TOKENS.identity.fallback)

  const empty = deriveBoxIdentity({})
  assert.equal(empty.nickname, '成员')
  assert.equal(empty.role, '协作框')
  assert.equal(empty.monogram, '协')
  assert.equal(empty.color, TOKENS.identity.fallback)
  assert.equal(deriveFallbackIdentity(null).nickname, '成员')
  assert.equal(deriveFallbackIdentity(undefined).color, TOKENS.identity.fallback)

  const svg = avatarSvg(unknown, { size: 40 })
  assert.match(svg, /^<svg /)
  assert.match(svg, /width="40" height="40"/)
  assert.ok(svg.includes('测试协作框') === false, 'svg should not dump arbitrary long names')
  assert.ok(svg.includes('>测</text>'), 'fallback keeps first-character monogram')
  assert.ok(!svg.includes('undefined') && !svg.includes('NaN'), 'svg must not contain undefined/NaN')
  assert.match(avatarSvg(unknown, { size: 20 }), /width="20" height="20"/)
  assert.ok(!avatarSvg(unknown, { size: 20 }).includes('>测</text>'), 'small avatar drops the monogram like the badge preset')

  // Escaping: a first character that is an XML special char cannot break the SVG.
  const weird = avatarSvg(deriveBoxIdentity({ id: 'BX-X', name: '<img src=x>' }), { size: 40 })
  assert.ok(weird.includes('&lt;'), 'monogram is XML-escaped')
  assert.ok(!weird.includes('<img'), 'markup from names is never injected')
})

test('T-37 avatar SVG: five known identities render distinct inline badge portraits consistently', () => {
  const ids = ['BX-1', 'BX-2', 'BX-3', 'BX-4']
  const svgs = ids.map(id => avatarSvg(deriveBoxIdentity({ id, name: id }), { size: 40 }))
  const stewardSvg = avatarSvg(STEWARD_IDENTITY, { size: 40 })
  assert.equal(new Set(svgs).size, ids.length, 'each known box uses a distinct portrait')
  assert.ok(!svgs.includes(stewardSvg) && !svgs.includes(stewardSvg), 'steward portrait differs')
  for (const [index, id] of ids.entries()) {
    const identity = deriveBoxIdentity({ id })
    assert.ok(svgs[index].includes(identity.color), `${id} uses its identity color`)
    assert.ok(svgs[index].includes(`>${identity.monogram}</text>`), `${id} keeps its monogram`)
    assert.ok(svgs[index].includes('aria-hidden="true"'), 'portrait is decorative; wrapper supplies aria label')
    assert.ok(!svgs[index].includes('http://') && !svgs[index].includes('https://'), 'no external asset links')
  }
  assert.ok(stewardSvg.includes('>衡</text>'))
  assert.ok(stewardSvg.includes('#CBB38B'))
  assert.deepEqual(Object.keys(BOX_IDENTITY_PRESETS), ['BX-1', 'BX-2', 'BX-3', 'BX-4'])
})

test('T-37 status derivation: precedence pending > offline > paused > blocked > working > review > idle matches real data', () => {
  assert.deepEqual(ALL_STATUS_ORDER, ['idle', 'working', 'review', 'pending', 'blocked', 'paused', 'offline'])
  const base = { id: 'BX-1', sessionAvailable: true, paused: false, status: 'idle' }
  const pending = { kind: 'approval', detail: '审批：collab_ask_user' }
  const tasks = [
    { id: 'T-1', boxId: 'BX-1', status: 'review', title: '待验收任务', updatedAt: '2026-12-26T05:00:00.000Z' },
    { id: 'T-2', boxId: 'BX-1', status: 'blocked', blockReason: 'merge_conflict', title: '阻塞任务', updatedAt: '2026-12-26T06:00:00.000Z' },
    { id: 'T-3', boxId: 'BX-1', status: 'running', title: '执行中任务', updatedAt: '2026-12-26T07:00:00.000Z' },
  ]
  // Highest: pending, even when other states also apply.
  assert.equal(deriveMemberStatus({ box: { ...base, unboundAt: 'x', sessionAvailable: false, paused: true, status: 'blocked' }, tasks, pending }), 'pending')
  // offline (unbound / session unavailable / status offline) beats paused/blocked.
  assert.equal(deriveMemberStatus({ box: { ...base, unboundAt: '2026-12-26T00:00:00.000Z', paused: true, status: 'blocked' }, tasks }), 'offline')
  assert.equal(deriveMemberStatus({ box: { ...base, sessionAvailable: false, status: 'running', currentTaskId: 'T-3' }, tasks }), 'offline')
  assert.equal(deriveMemberStatus({ box: { ...base, status: 'offline' }, tasks }), 'offline')
  // paused beats blocked.
  assert.equal(deriveMemberStatus({ box: { ...base, paused: true }, tasks }), 'paused')
  assert.equal(deriveMemberStatus({ box: { ...base, status: 'paused' }, tasks }), 'paused')
  // blocked from box status or a blocked/failed task.
  assert.equal(deriveMemberStatus({ box: { ...base, status: 'blocked', currentTaskId: 'T-3' }, tasks }), 'blocked')
  assert.equal(deriveMemberStatus({ box: base, tasks: [{ id: 'T-9', boxId: 'BX-1', status: 'failed' }] }), 'blocked')
  // working from box status, currentTaskId, or a running task; beats review.
  assert.equal(deriveMemberStatus({ box: { ...base, status: 'running' }, tasks: [{ id: 'T-1', boxId: 'BX-1', status: 'review' }] }), 'working')
  assert.equal(deriveMemberStatus({ box: { ...base, currentTaskId: 'T-3', status: 'idle' }, tasks: [{ id: 'T-1', boxId: 'BX-1', status: 'review' }] }), 'working')
  assert.equal(deriveMemberStatus({ box: base, tasks: [{ id: 'T-3', boxId: 'BX-1', status: 'running' }] }), 'working')
  // review from a review task.
  assert.equal(deriveMemberStatus({ box: base, tasks: [{ id: 'T-1', boxId: 'BX-1', status: 'review' }] }), 'review')
  // idle is the fallthrough; missing box is offline rather than crashing.
  assert.equal(deriveMemberStatus({ box: base, tasks: [] }), 'idle')
  assert.equal(deriveMemberStatus({ box: null, tasks }), 'offline')
  // Tasks belonging to other boxes do not affect this member.
  assert.equal(deriveMemberStatus({ box: base, tasks: tasks.map(t => ({ ...t, boxId: 'BX-2' })) }), 'idle')
})

test('T-37 status copy: all six states + offline have distinct labels and non-color-only glyph/copy data', () => {
  const base = { id: 'BX-1', sessionAvailable: true, paused: false, status: 'idle' }
  const view = (over = {}, tasks = [], pending = null) => buildMemberStatus({ box: { ...base, ...over }, tasks, pending })
  for (const code of ['idle', 'working', 'review', 'pending', 'blocked', 'paused', 'offline']) {
    assert.ok(STATUS_META[code], `STATUS_META.${code}`)
    assert.ok(STATUS_META[code].label && STATUS_META[code].copy)
  }
  const idle = view()
  assert.equal(idle.code, 'idle'); assert.equal(idle.label, '空闲'); assert.match(idle.primary, /可接新任务/)
  const working = view({ status: 'running', currentTaskId: 'T-3', currentTaskTitle: '执行中任务' })
  assert.equal(working.code, 'working'); assert.equal(working.label, '工作中'); assert.match(working.primary, /T-3/); assert.match(working.primary, /执行中任务/)
  const review = view({}, [{ id: 'T-1', boxId: 'BX-1', status: 'review', title: '等待验收' }])
  assert.equal(review.code, 'review'); assert.equal(review.label, '待验收'); assert.equal(review.primary, 'T-1 已交付，等你验收'); assert.equal(review.detail, '等待验收')
  const pendingView = view({}, [], { kind: 'question', detail: '请确认是否继续', title: '等你回答' })
  assert.equal(pendingView.code, 'pending'); assert.equal(pendingView.label, '待确认'); assert.equal(pendingView.primary, '等你回答'); assert.equal(pendingView.detail, '请确认是否继续')
  const approvalView = view({}, [], { kind: 'approval', detail: '审批：执行工具', title: '审批' })
  assert.equal(approvalView.primary, '等你确认审批'); assert.equal(approvalView.detail, '审批：执行工具')
  const blocked = view({}, [{ id: 'T-2', boxId: 'BX-1', status: 'blocked', blockReason: 'merge_conflict', title: '合并任务' }])
  assert.equal(blocked.code, 'blocked'); assert.equal(blocked.label, '阻塞'); assert.equal(blocked.primary, '阻塞：合并冲突'); assert.equal(blocked.detail, 'T-2 合并任务')
  const paused = view({ paused: true, holdReason: '用户暂停' })
  assert.equal(paused.code, 'paused'); assert.equal(paused.label, '暂停'); assert.equal(paused.primary, '暂停派发'); assert.equal(paused.detail, '用户暂停')
  const offline = view({ sessionAvailable: false, holdReason: '会话不可用' })
  assert.equal(offline.code, 'offline'); assert.equal(offline.label, '离线'); assert.equal(offline.primary, '会话不可用'); assert.equal(offline.detail, '会话不可用')
  assert.equal(deriveStewardStatus('running'), 'working')
  assert.equal(deriveStewardStatus('missing'), 'offline')
  assert.equal(deriveStewardStatus('idle'), 'idle')
  assert.equal(deriveStewardStatus(undefined), 'idle')
})

test('T-37 ledger summary: reads real box.ledger fields; empty/fresh ledgers return null (no empty block)', () => {
  assert.equal(summarizeBoxLedger(null), null)
  assert.equal(summarizeBoxLedger(undefined), null)
  assert.equal(summarizeBoxLedger({}), null)
  assert.equal(summarizeBoxLedger({ responsibilities: '职责', updatedAt: '2026-12-26T00:00:00.000Z', source: 'init', completedTasks: [], decisions: [], contracts: [], openQuestions: [], knownRisks: [], fileOwnership: [], handoffPoints: [] }), null)

  const raw = {
    schemaVersion: 1,
    responsibilities: '职责',
    updatedAt: '2026-12-26T06:00:00.000Z',
    source: 'tool:box:BX-4',
    completedTasks: [
      { taskId: 'T-33', title: '设计', summary: '完成团队化设计方案', changedFiles: ['docs/design.md', 'client/styles.js'], updatedAt: '2026-12-26T05:00:00.000Z' },
      { taskId: 'T-34', title: '预览', summary: '完成高保真预览', changedFiles: ['design/r11/index.html'], updatedAt: '2026-12-26T06:00:00.000Z' },
    ],
    decisions: [{ text: '采用暖石墨方向', taskId: 'T-33', updatedAt: '2026-12-26T05:00:00.000Z' }],
    contracts: [{ text: '身份为前端派生' }],
    openQuestions: [{ text: '是否支持自定义昵称？' }],
    knownRisks: [{ text: '自定义昵称无持久化' }],
    fileOwnership: [{ path: 'client/styles.js', module: 'ui', taskId: 'T-33' }, { path: 'client/identity.js', module: 'identity', taskId: 'T-37' }],
    handoffPoints: [{ otherBoxId: 'BX-1', files: ['host/engine.js'], note: '宿主字段待接入' }],
  }
  const snapshot = JSON.stringify(raw)
  const model = summarizeBoxLedger(raw)
  assert.ok(model)
  assert.equal(JSON.stringify(raw), snapshot, 'summarizer must not mutate the ledger')
  assert.equal(model.updatedAt, '2026-12-26T06:00:00.000Z')
  assert.equal(model.source, 'tool:box:BX-4')
  assert.deepEqual(model.counts, { completed: 2, decisions: 1, contracts: 1, openQuestions: 1, knownRisks: 1, files: 2, handoffs: 1 })
  assert.equal(model.latestCompleted.taskId, 'T-34', 'latest completed entry selected by updatedAt')
  assert.equal(model.latestCompleted.title, '预览')
  assert.deepEqual(model.latestCompleted.changedFiles, ['design/r11/index.html'])
  assert.equal(model.latestDecision, '采用暖石墨方向')
  assert.equal(model.fileOwnership.length, 2)
  assert.equal(model.handoffPoints[0].otherBoxId, 'BX-1')

  // A ledger with only one real field still yields a compact summary.
  const filesOnly = summarizeBoxLedger({ fileOwnership: [{ path: 'host/engine.js', module: 'engine', taskId: 'T-27' }] })
  assert.ok(filesOnly)
  assert.equal(filesOnly.counts.files, 1)
  assert.equal(filesOnly.latestCompleted, null)
  const decisionsOnly = summarizeBoxLedger({ decisions: [{ text: '只有决策' }] })
  assert.ok(decisionsOnly)
  assert.equal(decisionsOnly.latestDecision, '只有决策')
  assert.equal(decisionsOnly.counts.decisions, 1)
  // Malformed entries are skipped, not rendered as empty blocks.
  assert.equal(summarizeBoxLedger({ completedTasks: [null, {}, { summary: '' }], openQuestions: ['', null], fileOwnership: [{}, null] }), null)
})

test('T-37 wiring: roster / task cards / dialog / approval reuse the shared components and real ledger; no new backend', () => {
  const main = read('main.jsx')
  const team = read('team-ui.jsx')
  const identity = read('identity.js')
  for (const marker of [
    "from './identity.js'", "from './team-ui.jsx'",
    '<Avatar', '<IdentityChip', '<StatusBadge', '<MemberCard',
    'buildMemberStatus', 'deriveBoxIdentity', 'deriveStewardIdentity', 'deriveStewardStatus',
    'stewardStatus={projectSummary?.stewardStatus}', 'pendingBySession={pendingBySession}',
    '新增协作框（绑定已有会话）', '允许管家操控', 'AI 控制电脑', '编辑分工', '暂停派发', '解绑', '已解绑',
  ]) {
    assert.ok(main.includes(marker), `main.jsx missing T-37 marker ${marker}`)
  }
  for (const marker of [
    'export function Avatar', 'export function StatusBadge', 'export function IdentityChip',
    'export function MemberCard', 'export function LedgerSummary', 'export function StatusGlyph',
    'STATUS_GLYPHS', 'avatarSvg', 'summarizeBoxLedger', 'cw-avatar', 'cw-status-badge', 'cw-member-card', 'cw-ledger-box', 'box?.ledger',
  ]) {
    assert.ok(team.includes(marker), `team-ui.jsx missing ${marker}`)
  }
  // Six states + offline each have their own shape glyph; status is never color-only.
  for (const code of ['idle', 'working', 'review', 'pending', 'blocked', 'paused', 'offline']) {
    assert.ok(team.includes(`${code}:`) || team.includes(`'${code}'`), `team-ui missing status glyph/status mapping ${code}`)
  }
  assert.ok(!/fetch\s*\(|rpc\s*\(|XMLHttpRequest/.test(team), 'team-ui must be presentational (no network/RPC)')
  assert.ok(!/host\//.test(identity), 'identity.js must stay client-only (no host imports)')
  // Known identity presets appear only as constants; names/roles match T-33.
  for (const value of ['阿衡', '团队管家', '阿构', '系统工程师', '知微', '提示词调律师', '言溪', '对话设计师', '绘野', '界面设计师']) {
    assert.ok(identity.includes(value), `identity.js missing ${value}`)
  }
})
