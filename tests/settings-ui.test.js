import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = name => fs.readFileSync(new URL('../client/' + name, import.meta.url), 'utf8')
const main = read('main.jsx')
const styles = read('styles.js')
const team = read('team-ui.jsx')
const identity = read('identity.js')

test('T-40 settings layout: 7 nav sections / 7 cards, A nav order, sticky nav + sticky page header, 200px nav / 880 content tokens', () => {
  const sectionsAt = main.indexOf('const SETTINGS_SECTIONS = [')
  const settingsAt = main.indexOf('function SettingsView(')
  const boxesAt = main.indexOf('// ------------------------------------------------------------------ boxes view')
  assert.ok(sectionsAt > 0 && settingsAt > sectionsAt && boxesAt > settingsAt)
  const settingsSource = main.slice(settingsAt, boxesAt)
  const sectionDefs = main.slice(sectionsAt, settingsAt)
  for (const id of ['team', 'steward', 'rules', 'vcs', 'board', 'milestones', 'ops']) {
    assert.ok(sectionDefs.includes(`id: '${id}'`), `SETTINGS_SECTIONS missing ${id}`)
    assert.ok(settingsSource.includes(`data-settings-section="${id}"`), `settings section missing data attr ${id}`)
    assert.ok(settingsSource.includes(`id="cw-settings-${id}"`), `settings section missing id ${id}`)
    assert.ok(settingsSource.includes(`ref={el => { sectionRefs.current.${id} = el }}`), `settings section missing ref ${id}`)
  }
  for (const label of ['团队与身份', '管家', '运行规则', '版本与分支', '看板', '里程碑', '导出与工程操作']) {
    assert.ok(sectionDefs.includes(`label: '${label}'`), `nav label missing ${label}`)
  }
  assert.ok(settingsSource.includes('cw-settings-nav-item'))
  assert.ok(settingsSource.includes('aria-current={activeSection === section.id ? \'true\' : undefined}'))
  assert.ok(settingsSource.includes('<Icon name={section.icon} />'))
  assert.ok(settingsSource.includes('const [activeSection, setActiveSection] = useState(\'rules\')'))
  assert.ok(settingsSource.includes('const jumpToSection = id =>'))
  assert.ok(settingsSource.includes("page.addEventListener('scroll', onScroll, { passive: true })"))
  assert.ok(settingsSource.includes('const scrollOffset = () =>'))
  assert.ok(settingsSource.includes('ref={headerRef}'))
  assert.ok(settingsSource.includes('const pageRef = useRef(null)'))
  assert.ok(settingsSource.includes('const headerRef = useRef(null)'))
  assert.ok(settingsSource.includes('const sectionRefs = useRef({})'))
  // Section heads + page header content (A plan): page title, kicker, PROJECT SETTINGS, current section note.
  assert.ok(settingsSource.includes('PROJECT SETTINGS'))
  assert.ok(settingsSource.includes('工程设置 · {activeMeta.label}'))
  assert.ok(settingsSource.includes('当前分区：{activeMeta.label}'))
  assert.ok(settingsSource.includes('自动审批开关（R-6）'))
  // T-33 layout tokens used; not literal widths.
  assert.ok(styles.includes('.cw-settings {\n  display: grid; grid-template-columns: var(--cw-settings-nav-w) minmax(0, 1fr);'))
  assert.ok(styles.includes('.cw-settings-content { min-width: 0; width: 100%; max-width: 880px;'))
  assert.ok(styles.includes('position: sticky; top: 0; z-index: 6;'))
  assert.ok(styles.includes('.cw-settings-header {\n  position: sticky; top: 0; z-index: 5;'))
  assert.ok(styles.includes('@media (max-width: 900px)'))
})

test('T-40 all existing steward fields/actions preserved', () => {
  for (const marker of [
    '模型与权限', '管家模型', '权限预设', '跟随 DSH 默认模型', 'modelOptions.map', 'permissionPresets',
    '管家人设（工程专属补充，追加在内置管家人设之后）', 'placeholder="例如：优先保证方案审核系统的合规性；涉及部署的任务先收集环境信息。"',
    '允许管家直接写工程文件（默认关闭；风险变更留痕）', '开启「管家可直接写工程文件」',
    '风险提示：开启后管家工具将获得直接写入工程目录文件的能力（仅限工程目录内），每次写入都会记录审计事件。默认关闭，仅在明确需要时开启。',
    'confirmLabel: \'开启并保存\', danger: true',
    '管家会话：', '（原生侧边栏可见）。每个工程有且仅有一个管家；默认只挂协作工具，不含文件写入工具。',
    '保存管家配置', 'saveSteward', '选择工作区内已有会话…', 'workspaceSessions.map',
    '更换管家会话', 'run(\'rebindSteward\', { sessionId: rebindId }', '重建管家会话', 'run(\'rebindSteward\', {}',
    'setRebindId(e.target.value)', 'const workspaceSessions = (snap?.workspaceSessions || []).filter(s => s.sessionId !== project.stewardSessionId && !s.bound)',
  ]) assert.ok(main.includes(marker), `steward setting marker missing: ${marker}`)
})

test('T-40 all existing rules/gates/scheduling fields + R-6 switch copy/dialog/immediate-save kept', () => {
  for (const marker of [
    'function SettingsView({ project, snap, offPeakWindow, run, openModal, askConfirm, showToast, onOpenBoxes, pendingBySession, stewardStatus })',
    'const [autoBusy, setAutoBusy] = useState(false)', 'const [gates, setGates] = useState', 'const [vcs, setVcs] = useState',
    'const toggleAutoApprove = async () =>', 'const current = project.config.acceptance?.autoApprove === true',
    "const value = await run('updateProject', { config: { acceptance: { autoApprove: next } } }, { label: next ? '开启自动审批' : '关闭自动审批' })",
    'const count = Array.isArray(value?.autoAcceptedTaskIds) ? value.autoAcceptedTaskIds.length : 0',
    "showToast?.(next ? (count ? `已开启自动审批，并自动验收 ${count} 个待验收任务` : '已开启自动审批') : '已关闭自动审批', 'ok')",
    "if (current) { await apply(false); return }", // turning OFF stays immediate, no confirm
    "title: '开启自动审批'",
    '开启后，本工程当前所有待验收任务将立即自动通过验收（等价于你点击「通过验收」）；之后协作框回报完成进入待验收的任务也会自动验收。校验命令与合并仍照常执行，失败会阻塞并保留分支/worktree；分工方案确认、需求关闭规则、协作框授权与分工不变。',
    "confirmLabel: '开启自动审批'", 'onConfirm: async () => { await apply(true) }',
    '自动通过任务验收（自动审批）', "autoApprove ? '已开启' : '默认关闭'", 'cw-auto-approve', 'cw-auto-chip', 'cw-switch',
    '默认关闭。开启后，本工程的待验收任务将自动通过验收（等价于你点击「通过验收」）：仍会执行校验命令、合并回集成分支并按 PR 策略创建 PR；校验或合并失败时照常转为阻塞。仅对待验收任务生效，不会自动确认分工方案、不会改变需求关闭规则或协作框授权与分工。开启后立即处理当前工程的待验收任务；关闭后立即停止自动验收（已在执行的一次不回收）。',
    '开工确认（闸门 2）', "['batch', '按需求批次确认一次（默认）']", "['task', '逐任务确认']", "['off', '关闭（确认分工后自动派发）']",
    '失败重试上限（次）', '巡检间隔（秒）', '停滞阈值（分钟）', '最大并行任务数（0 = 不限，仅受协作框数量约束）', '调度排序',
    '<option value="priority">优先级 → 截止时间 → 创建时间</option>', '<option value="deadline">截止时间 → 优先级 → 创建时间</option>',
    '保存闸门与调度', 'saveGates', 'retry: { max: Number(gates.retryMax) }', 'patrol: { intervalSec: Number(gates.patrolSec) }', 'stall: { timeoutMin: Number(gates.stallMin) }', 'parallel: { max: Number(gates.parallelMax) }', 'board: { sortBy: gates.sortBy }',
    '闸门 1（分工确认）始终必须由用户操作，不可关闭；闸门 2（开工确认）按下方选择；闸门 3（验收确认）默认必须由用户操作，仅当开启「自动通过任务验收（自动审批）」时，待验收任务由系统按既有验收流程自动通过；重试与打回不重复确认开工。',
  ]) assert.ok(main.includes(marker), `R-6/gates marker missing: ${marker}`)
  // R-6 card is first inside 运行规则, before the gate-2 radios (T-33 "开工与验收顶部开关").
  const autoAt = main.indexOf('cw-settings-auto-card')
  const gateAt = main.indexOf('开工确认（闸门 2）')
  assert.ok(autoAt > 0 && gateAt > autoAt, 'auto approval card should be before gate-2 radios in 运行规则')
  // No new defaults/semantics: autoApprove still read from config.acceptance, default false if absent.
  assert.ok(main.includes("const autoApprove = project.config.acceptance?.autoApprove === true"))
  assert.ok(main.includes("if (current) { await apply(false); return }"))
})

test('T-40 version/branch + board + milestones + export/danger operations preserved', () => {
  for (const marker of [
    '版本管理未启用：工程目录不是 Git 仓库（非 Git 工程降级，任务直接在工程目录执行，不产生分支与 PR）。',
    '启用版本管理（worktree / 分支 / 合并 / PR）', '集成分支', 'PR 策略', '按需求提 PR（默认，从集成分支到目标分支）', '按任务提 PR（任务分支到目标分支）', '不提 PR',
    'PR 目标分支（留空 = 仓库默认分支）', 'worktree 清理策略（只清理 worktree，不删除分支）', 'worktree 存放目录（留空 = DSH_HOME/worktrees/&lt;projectId&gt;）',
    '合并前校验命令（在任务 worktree 中执行，留空 = 不校验；失败则阻塞并保留分支）', '保存版本配置', 'saveVcs',
    '禁止强制推送、禁止丢弃未合并提交；合并冲突或校验失败时任务转为阻塞并升级提醒。PR 创建依赖 GitHub CLI（gh）与 origin 远端，不可用时保留分支并记录失败提示。',
    'cw-settings-board-toggles', '显示「{label}」',
    'Object.entries(COLUMN_LABEL).map', 'toggleColumn',
    'project.milestones.length ? project.milestones.map', 'openModal({ type: \'milestone\', data: m })', '删除里程碑', '将清空相关任务的里程碑字段（任务本身保留）', '＋ 新增里程碑',
    '导出任务清单与验收记录（Markdown）', "exportProject('md')", '导出 JSON', "exportProject('json')",
    '归档仅隐藏工程（不删除数据、不删除会话与文件），归档期间不巡检、不派发。', 'run(\'archiveProject\', { archived: !project.archivedAt }',
    '删除只移除插件侧数据（工程、任务、协作框绑定、配置、记录），不会删除工作区文件，也不会删除 DSH 会话。此操作不可恢复，需要二次确认。',
    '确认删除工程', "run('deleteProject', { confirm: true }", 'localStorage.removeItem(LS_PROJECT)', 'window.location.reload()',
    'cw-settings-danger', 'cw-btn-danger-solid', '删除工程（仅插件数据）',
  ]) {
    assert.ok(main.includes(marker), `settings field/action marker missing: ${marker}`)
  }
  for (const label of ['待确认', '待办 / 就绪', '执行中', '待验收', '已完成', '阻塞 / 失败']) {
    assert.ok(main.includes(`'${label}'`), `COLUMN_LABEL value missing: ${label}`)
  }
  assert.ok(main.includes('openModal({ type: \'milestone\', data: null })'))
  assert.ok(main.includes('window.location.reload()'))
  assert.ok(main.includes('askConfirm({ title: project.archivedAt ? \'取消归档\' : \'归档工程\''))
  assert.ok(main.includes('askConfirm({ title: \'删除工程\''))
})

test('T-40 team identity section: steward + BX-1..BX-4 derived read-only identities with color; no editable identity / persistence', () => {
  const settingsAt = main.indexOf('function SettingsView(')
  const boxesAt = main.indexOf('// ------------------------------------------------------------------ boxes view')
  const settingsSource = main.slice(settingsAt, boxesAt)
  const teamAt = settingsSource.indexOf('data-settings-section="team"')
  const stewardAt = settingsSource.indexOf('data-settings-section="steward"')
  assert.ok(teamAt > 0 && stewardAt > teamAt)
  const teamSource = settingsSource.slice(teamAt, stewardAt)
  for (const marker of [
    'const stewardIdentity = deriveStewardIdentity()', 'const stewardCode = deriveStewardStatus(stewardStatus)',
    'const identityBoxes = project.boxes.filter(box => !box.unboundAt).map(box => ({', 'identity: deriveBoxIdentity(box)', 'deriveMemberStatus({ box, tasks: project.tasks, pending: pendingBySession?.[box.sessionId] || null })',
    '管家身份固定（阿衡 · 团队管家）；协作框的头像与职位可在「协作框」页的「编辑分工」中自定义。', '头像与职位在「协作框」页的「编辑分工」中修改或清除（留空回退派生）', '由协作框身份解析 · 自定义在「协作框」页编辑',
    'data-identity-id="steward"', 'data-identity-color={stewardIdentity.color}', '<Avatar identity={stewardIdentity}', '查看团队名册', 'onOpenBoxes?.()',
    'cw-settings-id-card', 'data-identity-id={box.id}', 'data-identity-color={identity.color}', 'identity.nickname', 'identity.role', 'identity.color',
    '{box.id} · {box.name}', 'cw-settings-id-color',
  ]) assert.ok(teamSource.includes(marker) || main.includes(marker), `team identity marker missing: ${marker}`)
  // Read-only: the team section contains no editable inputs / textareas / selects.
  assert.ok(!teamSource.includes('<input'), 'team section must not render inputs')
  assert.ok(!teamSource.includes('<textarea'), 'team section must not render textareas')
  assert.ok(!teamSource.includes('<select'), 'team section must not render selects')
  // Team section has exactly the roster navigation button; no fake edit controls.
  assert.ok(teamSource.includes('onOpenBoxes?.()'))
  assert.ok(!teamSource.includes('保存身份'))
  assert.ok(!teamSource.includes('contentEditable'))
  assert.equal((teamSource.match(/<button/g) || []).length, 1, 'team section should only contain the roster link button')
  // Derived identity data is reused, never persisted: no new config keys / RPC for identity.
  assert.ok(settingsSource.includes('deriveBoxIdentity') && identity.includes('export function deriveBoxIdentity'))
  assert.ok(!main.includes('updateIdentity') && !main.includes('saveIdentity'))
  assert.ok(!main.includes('identityBoxColors'))
  // Roster link wired from Workbench to 协作框 tab.
  assert.ok(main.includes('onOpenBoxes={() => setTab(\'boxes\')}'))
  assert.ok(main.includes('stewardStatus={projectSummary?.stewardStatus}'))
  assert.ok(team.includes('showRing = true'))
})

test('T-40 danger confirmations kept: write-file risk, archive/unarchive, delete project, milestone delete; danger styling', () => {
  for (const marker of [
    "askConfirm({ title: project.archivedAt ? '取消归档' : '归档工程', body: project.archivedAt ? '取消归档后工程重新显示在列表并可继续调度。' : '归档仅隐藏工程（不删除数据、不删除会话与文件），归档期间不巡检、不派发。'",
    "askConfirm({ title: '删除工程', body: '删除只移除插件侧数据（工程、任务、协作框绑定、配置、记录），不会删除工作区文件，也不会删除 DSH 会话。此操作不可恢复，需要二次确认。', confirmLabel: '确认删除工程', danger: true",
    "askConfirm({ title: '开启「管家可直接写工程文件」', body: '风险提示：开启后管家工具将获得直接写入工程目录文件的能力（仅限工程目录内），每次写入都会记录审计事件。默认关闭，仅在明确需要时开启。', confirmLabel: '开启并保存', danger: true",
    "askConfirm({ title: '删除里程碑', body: `删除里程碑「${m.name}」将清空相关任务的里程碑字段（任务本身保留）。`, confirmLabel: '删除', danger: true",
    "askConfirm({ title: '更换管家会话', body: '将绑定所选会话作为本工程管家；历史任务与记录保留原工程归属。原管家会话不被删除。'",
    "askConfirm({ title: '重建管家会话', body: '将新创建一个「协作管家」会话并绑定为本工程管家；原管家会话保留在原生侧边栏。'",
  ]) assert.ok(main.includes(marker), `danger/confirm marker missing: ${marker}`)
  assert.ok(styles.includes('.cw-settings-danger '))
  assert.ok(styles.includes('.cw-btn-danger-solid {'))
  assert.ok(styles.includes('background: var(--cw-danger);'))
  // Existing danger button semantic color test still holds (T-36).
  assert.ok(styles.includes('.cw-btn-danger {'))
})

test('T-40 CSS: A nav/active/header/setting cards, switch, danger; responsive 900/760; glass budget stays 3; no raw rgba', () => {
  for (const marker of [
    '.cw-settings {', '.cw-settings-nav {', '.cw-settings-nav-item {', '.cw-settings-nav-item.active {', 'border-left-color: var(--cw-accent);',
    '.cw-settings-content {', '.cw-settings-header {', '.cw-settings-title {', '.cw-settings-section {', '.cw-settings-subcard {', '.cw-settings-subcard h4 {',
    '.cw-settings-steward-card {', '.cw-settings-id-grid {', '.cw-settings-id-card {', '.cw-settings-who {', '.cw-settings-id-color {',
    '.cw-settings-auto-card {', '.cw-auto-toggle {', '.cw-settings-auto-tag {', '.cw-switch {', '.cw-switch:checked {', '.cw-switch::after {',
    '.cw-settings-board-toggles {', '.cw-settings-milestone {', '.cw-settings-danger {', '.cw-btn-danger-solid {',
    '@media (max-width: 900px)', '.cw-settings-nav-item { flex: 0 0 auto;', '.cw-settings-header { position: sticky; top: 48px;',
  ]) assert.ok(styles.includes(marker), `settings CSS marker missing: ${marker}`)
  assert.equal(styles.split('\n').filter(line => line.trim().startsWith('backdrop-filter:')).length, 3, 'glass budget stays 3')
  assert.ok(!styles.includes('rgba('), 'no raw rgba in styles.js')
  assert.ok(!main.includes('fontSize'), 'no inline fontSize in main.jsx')
})

test('T-40 scope guard: no new RPC actions / no changes to R-6 host contract or settings data shape', () => {
  const direct = [...new Set([...main.matchAll(/rpc\('([^']+)'/g)].map(m => m[1]))].sort()
assert.deepEqual(direct, ['ackAlert', 'addManualTask', 'bindBox', 'cleanupWorktree', 'createProject', 'editTask', 'exportProject', 'githubConnection', 'githubCreateSubmission', 'githubPreview', 'githubSubmissions', 'pendingAlerts', 'readArtifact', 'saveMilestone', 'state', 'stopMilestoneAutonomy', 'submitRequirement', 'taskDetail', 'updateBox'])
  // R-6 still writes only { acceptance: { autoApprove } } through updateProject and nothing else.
  assert.ok(main.includes("{ config: { acceptance: { autoApprove: next } } }"))
  assert.ok(!main.includes('autoApprove: !'))
  assert.ok(!main.includes('autoAcceptedTaskIds.push'))
  // No new storage keys / persistence fields for settings or identity.
  assert.ok(!main.includes("localStorage.setItem('collab-workbench:identity"))
  assert.ok(!main.includes('collab-workbench:identity'))
  assert.ok(main.includes("const LS_PROJECT = 'collab-workbench:project'"))
  assert.ok(main.includes("const LS_FILTERS = 'collab-workbench:filters'"))
})
