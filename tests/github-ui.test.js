import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  GITHUB_CONFIG_DEFAULTS, GITHUB_PROGRESS_STEPS, githubCanCancelSubmission, githubCanRetrySubmission,
  githubConfigPayload, githubConfirmState, githubConnectionGuidance, githubConnectionLabel, githubConnectionRows,
  githubConnectionTone, githubDiffstatText, githubFileStatusLabel, githubLatestActiveSubmission,
  githubPreviewOtherActive, githubPreviewSameManifest, githubPrLink, githubProgressIndex, githubRiskLevelLabel,
  githubRiskTone, githubSubmissionGuidance, githubSubmissionStatusLabel, githubSubmissionTone, githubTaskSubmissions,
  normalizeGithubConfigClient,
} from '../client/github-ui.js'

const main = fs.readFileSync(new URL('../client/main.jsx', import.meta.url), 'utf8')
const styles = fs.readFileSync(new URL('../client/styles.js', import.meta.url), 'utf8')
const tokens = fs.readFileSync(new URL('../client/tokens.js', import.meta.url), 'utf8')
const t16 = styles.slice(styles.indexOf('T-16/R-19 GitHub publish UI'))

test('T-16/R-19 config: defaults, normalization and non-secret payload', () => {
  const defaults = normalizeGithubConfigClient(null)
  for (const key of Object.keys(GITHUB_CONFIG_DEFAULTS)) assert.ok(key in defaults, `missing default ${key}`)
  assert.equal(defaults.baselineBranch, 'main')
  assert.equal(defaults.remote, 'origin')
  assert.equal(defaults.createPr, true)
  assert.equal(defaults.executorBoxId, 'BX-3')
  assert.equal(defaults.branchPrefix, 'publish')

  const dirty = { repoPath: '  D:/repo  ', owner: ' octo ', repo: ' demo ', createPr: false, token: 'ghp_should_not_leak', password: 'secret', accessToken: 'x', unknown: 'field' }
  const normalized = normalizeGithubConfigClient(dirty)
  assert.equal(normalized.repoPath, '  D:/repo  ')
  assert.equal(normalized.owner, ' octo ')
  for (const secretKey of ['token', 'password', 'accessToken', 'unknown']) assert.ok(!(secretKey in normalized), `${secretKey} must not be part of github config`)

  const payload = githubConfigPayload(dirty)
  assert.equal(payload.repoPath, 'D:/repo')
  assert.equal(payload.owner, 'octo')
  assert.equal(payload.repo, 'demo')
  assert.equal(payload.createPr, false)
  assert.equal(payload.baselineBranch, 'main')
  assert.equal(payload.remote, 'origin')
  assert.deepEqual(Object.keys(payload).sort(), ['authorEmail', 'authorName', 'baseRef', 'baselineBranch', 'branchPrefix', 'createPr', 'executorBoxId', 'owner', 'remote', 'repo', 'repoPath', 'repoUrl'])
  assert.ok(!JSON.stringify(payload).match(/token|password|ghp_/i), 'payload must never contain secrets')
})

test('T-16/R-19 connection: every contract status has readable label, tone and guidance; panel rows stay token-free', () => {
  const expected = {
    not_configured: 'warn', invalid_binding: 'warn', gh_missing: 'danger', gh_not_authenticated: 'danger',
    repo_unreachable: 'danger', no_permission: 'danger', remote_not_configured: 'danger', remote_unreachable: 'danger', ready: 'ok',
  }
  for (const [status, tone] of Object.entries(expected)) {
    assert.equal(githubConnectionTone(status), tone, `tone for ${status}`)
    assert.ok(githubConnectionLabel(status) && githubConnectionLabel(status) !== '未知状态', `label for ${status}`)
    assert.ok(githubConnectionGuidance(status).length > 8, `guidance for ${status}`)
  }
  assert.match(githubConnectionGuidance('gh_missing'), /gh/)
  assert.match(githubConnectionGuidance('gh_missing'), /不接收.*token/)
  assert.match(githubConnectionGuidance('gh_not_authenticated'), /gh auth login/)
  assert.match(githubConnectionGuidance('no_permission'), /WRITE/)
  assert.match(githubConnectionGuidance('not_configured'), /仓库路径/)
  assert.match(githubConnectionGuidance('remote_not_configured'), /origin/)
  assert.match(githubConnectionGuidance('ready'), /预览/)

  const connection = {
    status: 'ready', message: 'ok', token: 'ghp_secret', checks: {
      ghInstalled: true, ghAuthenticated: true, account: 'octo-bot', authSource: 'gh', tokenSource: 'gh',
      repoAccessible: true, viewerPermission: 'WRITE', canPush: true, canCreatePr: true,
      remoteConfigured: true, remoteReachable: true, remoteEmpty: false, baselineBranchExists: true,
      headShort: 'abc1234', remoteUrl: 'https://github.com/octo/demo.git',
    }, binding: { owner: 'octo', repo: 'demo', remote: 'origin', baselineBranch: 'main', createPr: true, executorBoxId: 'BX-3' },
  }
  const rows = githubConnectionRows(connection)
  assert.equal(rows.length, 7)
  const text = JSON.stringify(rows)
  assert.ok(!text.includes('ghp_'), 'rows must not expose tokens')
  assert.ok(!rows.some(row => /token|secret/i.test(row.label)), 'no token/secret row')
  assert.ok(rows.find(row => row.key === 'auth').value.includes('octo-bot'))
  assert.ok(rows.find(row => row.key === 'repo').value === 'octo/demo')
  assert.ok(rows.find(row => row.key === 'permission').value.includes('可推送'))
  assert.ok(rows.every(row => ['ok', 'warn', 'danger'].includes(row.tone)))
})

const subsFixture = [
  { id: 'SUB-1', status: 'pr_created', statusLabel: 'PR 已创建', taskIds: ['T-1'], createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'SUB-2', status: 'failed', statusLabel: '失败', taskIds: ['T-1'], createdAt: '2026-01-02T00:00:00.000Z' },
  { id: 'SUB-3', status: 'cancelled', statusLabel: '已取消', taskIds: ['T-1'], createdAt: '2026-01-03T00:00:00.000Z' },
  { id: 'SUB-4', status: 'pending', statusLabel: '待执行', taskIds: ['T-2'], createdAt: '2026-01-04T00:00:00.000Z' },
]

test('T-16/R-19 submissions: six contract statuses, progress, retry/cancel rules, task filtering and sorting', () => {
  for (const status of ['pending', 'executing', 'pushed', 'pr_created', 'failed', 'cancelled']) {
    assert.ok(githubSubmissionStatusLabel(status), `label ${status}`)
    assert.ok(githubSubmissionGuidance(status).length > 8, `guidance ${status}`)
    assert.ok(['ok', 'warn', 'danger', 'accent', 'muted'].includes(githubSubmissionTone(status)), `tone ${status}`)
  }
  assert.equal(githubCanRetrySubmission('failed'), true)
  for (const status of ['pending', 'executing', 'pushed', 'pr_created', 'cancelled']) assert.equal(githubCanRetrySubmission(status), false)
  assert.equal(githubCanCancelSubmission('pending'), true)
  assert.equal(githubCanCancelSubmission('failed'), true)
  for (const status of ['executing', 'pushed', 'pr_created', 'cancelled']) assert.equal(githubCanCancelSubmission(status), false)
  assert.equal(githubProgressIndex('pending'), 0)
  assert.equal(githubProgressIndex('executing'), 1)
  assert.equal(githubProgressIndex('pushed'), 2)
  assert.equal(githubProgressIndex('pr_created'), 3)
  assert.equal(githubProgressIndex('failed'), -1)
  assert.equal(githubProgressIndex('cancelled'), -1)
  assert.deepEqual(GITHUB_PROGRESS_STEPS.map(step => step.status), ['pending', 'executing', 'pushed', 'pr_created'])

  const taskSubs = githubTaskSubmissions(subsFixture, 'T-1')
  assert.deepEqual(taskSubs.map(sub => sub.id), ['SUB-3', 'SUB-2', 'SUB-1'], 'newest first')
  assert.equal(githubTaskSubmissions(subsFixture, 'T-9').length, 0)
  assert.equal(githubLatestActiveSubmission(subsFixture, 'T-1').id, 'SUB-2', 'failed is active/success; cancelled excluded')
  assert.equal(githubLatestActiveSubmission([{ id: 'SUB-9', status: 'cancelled', taskIds: ['T-9'], createdAt: '2026-01-01' }], 'T-9'), null)
})

test('T-16/R-19 preview display helpers: diffstat, file labels, risk labels, PR link allow-list', () => {
  assert.equal(githubFileStatusLabel('A'), '新增')
  assert.equal(githubFileStatusLabel('M'), '修改')
  assert.equal(githubFileStatusLabel('D'), '删除')
  assert.equal(githubDiffstatText({ filesChanged: 3, additions: 12, deletions: 2, binaryFiles: 0 }), '3 个文件 · +12 / −2')
  assert.ok(githubDiffstatText({ filesChanged: 1, additions: 0, deletions: 0, binaryFiles: 1 }).includes('1 个二进制'))
  assert.equal(githubRiskLevelLabel('block'), '阻断')
  assert.equal(githubRiskLevelLabel('warn'), '警告')
  assert.equal(githubRiskTone('block'), 'danger')
  assert.equal(githubRiskTone('warn'), 'warn')
  assert.equal(githubPrLink('https://github.com/octo/demo/pull/12'), 'https://github.com/octo/demo/pull/12')
  assert.equal(githubPrLink('https://github.com/octo/demo/pull/12/'), 'https://github.com/octo/demo/pull/12/')
  for (const bad of ['javascript:alert(1)', 'http://github.com/octo/demo/pull/12', 'https://evil.example/octo/demo/pull/12', 'https://github.com/octo/demo/pull/12?x=1', 'https://github.com/octo/demo/pull/abc', '', null, 'data:text/html,x']) {
    assert.equal(githubPrLink(bad), '', `link must be rejected: ${String(bad)}`)
  }
})

test('T-16/R-19 confirm gate: blocked risk, stale draft, missing connection, same manifest and in-flight all explain why disabled', () => {
  const preview = {
    previewHash: 'abc', canConfirm: true, blocked: false, relatedSubmissions: [],
  }
  assert.equal(githubConfirmState({ preview: null }).disabled, true)
  assert.match(githubConfirmState({ preview: null }).reason, /生成预览/)
  assert.equal(githubConfirmState({ preview, connectionReady: true, dirty: true, creating: false }).disabled, true)
  assert.match(githubConfirmState({ preview, connectionReady: true, dirty: true, creating: false }).reason, /重新生成预览/)
  const blocked = { ...preview, blocked: true, canConfirm: false, blockingRisks: [{ level: 'block', message: 'x' }] }
  assert.equal(githubConfirmState({ preview: blocked, connectionReady: true, dirty: false, creating: false }).disabled, true)
  assert.match(githubConfirmState({ preview: blocked, connectionReady: true, dirty: false, creating: false }).reason, /阻断风险/)
  assert.equal(githubConfirmState({ preview, connectionReady: false, dirty: false, creating: false }).disabled, true)
  assert.match(githubConfirmState({ preview, connectionReady: false, dirty: false, creating: false }).reason, /连接检测未通过/)
  assert.equal(githubConfirmState({ preview, connectionReady: true, dirty: false, creating: true }).disabled, true)
  assert.equal(githubConfirmState({ preview, connectionReady: true, dirty: false, creating: false, creatingDone: true }).disabled, true)
  const same = { id: 'SUB-7', status: 'pending', statusLabel: '待执行' }
  const sameState = githubConfirmState({ preview, connectionReady: true, dirty: false, creating: false, existingSameManifest: same })
  assert.equal(sameState.disabled, true)
  assert.ok(sameState.reason.includes('SUB-7'))
  const ok = githubConfirmState({ preview, connectionReady: true, dirty: false, creating: false, existingSameManifest: null })
  assert.deepEqual(ok, { disabled: false, reason: '' })

  const related = [
    { id: 'SUB-1', status: 'pending', sameManifest: true },
    { id: 'SUB-2', status: 'cancelled', sameManifest: true },
    { id: 'SUB-3', status: 'pr_created', sameManifest: false },
    { id: 'SUB-4', status: 'cancelled', sameManifest: false },
  ]
  assert.equal(githubPreviewSameManifest({ relatedSubmissions: related }).id, 'SUB-1')
  assert.equal(githubPreviewSameManifest({ relatedSubmissions: [related[1]] }), null)
  assert.deepEqual(githubPreviewOtherActive({ relatedSubmissions: related }).map(sub => sub.id), ['SUB-3'])
})

test('T-16/R-19 wiring: settings section, done-only entry, preview/confirm flow, no token input and no client push', () => {
  for (const marker of [
    "{ id: 'github', label: 'GitHub 发布', icon: 'github' }",
    'data-settings-section="github"',
    'data-github-field="repoPath"', 'data-github-field="owner"', 'data-github-field="repo"', 'data-github-field="repoUrl"',
    'data-github-field="baselineBranch"', 'data-github-field="createPr"', 'data-github-field="executorBoxId"',
    'data-github-no-token', 'data-github-save', 'data-github-check', 'data-github-connection=',
    'data-github-submissions', 'data-github-refresh-settings',
    'data-github-task-section', 'data-github-disabled', 'data-github-open', 'data-github-panel',
    'data-github-preview', 'data-github-preview-view', 'data-github-confirm', 'data-github-blocked', 'data-github-same-manifest',
    'data-github-submission=', 'data-github-submission={submission.id}', 'data-github-pr-link', 'data-github-retry', 'data-github-cancel',
    'data-github-commit-input', 'data-github-branch-input', 'data-github-confirm-reason',
    "rpc('githubConnection', { projectId: project.id })",
    "rpc('githubSubmissions', { projectId: project.id })",
    "rpc('githubCreateSubmission', {",
    'previewHash: preview.previewHash',
    "action === 'githubCancelSubmission'",
    "'githubRetrySubmission'", "'githubCancelSubmission'",
    'githubConfirmState({', 'githubTaskSubmissions(project.githubSubmissions || [], task.id)',
    'githubLatestActiveSubmission(project.githubSubmissions || [], task.id)',
    'normalizeGithubConfigClient(project.config?.github)',
    'GithubConnectionPanel', 'GithubSubmissionCard', 'GithubPublishPanel',
    "task.status !== 'done'", '仅已验收（done）任务可提交到 GitHub',
    'role="alert"', 'role="status" aria-live="polite"',
  ]) assert.ok(main.includes(marker), `T-16 wiring marker missing: ${marker}`)

  // No token/password input in the GitHub UI; credentials stay on the host side.
  assert.ok(!/data-github-field="(token|password|secret|accessToken)"/i.test(main))
  assert.ok(!/placeholder="[^"]*(token|ghp_)/i.test(main.slice(main.indexOf('cw-settings-github'), main.indexOf('cw-settings-board'))), 'no token placeholder/file input')
  // The browser only creates a pending submission; it never performs git/GitHub writes.
  assert.ok(!main.includes('githubPush'), 'no githubPush RPC in client')
  assert.ok(!main.includes('child_process'), 'client must not spawn processes')
  assert.ok(!main.includes('githubReport'), 'no client report/push RPC')
  assert.ok(!/exec\(['"]git/.test(main), 'client must not exec git')
  assert.ok(!/fetch\([^)]*github\.com/.test(main), 'client must not call GitHub APIs directly')
  assert.ok(!main.includes('sendBeacon'), 'client must not beacon external writes')
  // previewHash must be the one returned by the preview (not recomputed in the browser).
  assert.ok(main.includes("const value = await rpc('githubPreview', {"))
  assert.ok(main.includes("const value = await rpc('githubCreateSubmission', {"))
  assert.ok(main.includes('setPreviewInputs({ commitMessage: value.commitMessage'), 'draft tracked for dirty detection')
})

test('T-16/R-19 CSS: tokenized, no raw colors/glass/long motion, wraps long text, focus-visible and responsive', () => {
  assert.ok(t16.length > 3000, 'T-16 CSS block must exist')
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(t16), 'T-16 CSS must not contain raw hex colors')
  assert.ok(!/rgba?\(/.test(t16), 'T-16 CSS must not contain raw rgb()/rgba() colors')
  assert.ok(!t16.includes('backdrop-filter'), 'T-16 must not add glass surfaces')
  assert.equal(styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:')).length, 3, 'glass budget must stay 3')
  assert.ok(!t16.includes('color: var(--cw-text-3)'), 'T-16 readable labels must not use low-contrast text-3')
  assert.ok([...t16.matchAll(/font-size:\s*([^;]+)/g)].every(m => m[1].trim().startsWith('var(--cw-fs-')), 'T-16 font sizes must all come from var(--cw-fs-*) tokens')
  for (const token of ['--cw-surface-1', '--cw-surface-2', '--cw-surface-3', '--cw-canvas', '--cw-text-1', '--cw-text-2', '--cw-success', '--cw-warn', '--cw-danger', '--cw-danger-text', '--cw-accent', '--cw-focus', '--cw-line', '--cw-line-strong', '--cw-font-mono']) {
    assert.ok(tokens.includes(token), `token ${token} must be defined`)
    assert.ok(t16.includes(token), `T-16 CSS should rely on ${token}`)
  }
  for (const marker of [
    '.cw-github-preview-grid', 'grid-template-columns: repeat(auto-fit, minmax(', '.cw-github-break', 'overflow-wrap: anywhere', 'word-break: break-word',
    '.cw-github-guardrails', '.cw-github-blocked', '.cw-github-risks', '.cw-github-files', 'overflow: auto', '.cw-github-table th { position: sticky',
    '.cw-github-steps', '.cw-github-sub-error', '.cw-github-copy', '.cw-github-disabled', '.cw-github-files:focus-visible', '.cw-github-sub-details summary:focus-visible',
    '@media (max-width: 720px)', '.cw-github-connection.tone-ok', '.cw-github-connection.tone-danger', '.cw-github-sub.tone-danger',
  ]) assert.ok(t16.includes(marker), `T-16 CSS marker missing: ${marker}`)
  assert.ok(!/transition:[^;]*\b[3-9]\d\dms/.test(t16), 'T-16 transitions must stay short (<=200ms)')
  // Existing T-23 chat markdown / T-13 dialog styles must stay intact.
  assert.ok(styles.includes('.cw-msg-bubble.cw-md {'))
  assert.ok(styles.includes('.cw-question-options { display: flex; flex-wrap: wrap;'))
})
