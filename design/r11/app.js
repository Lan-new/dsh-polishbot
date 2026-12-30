/* R-11 Team Workbench — interactive static prototype (T-34)
 * No backend, no external dependencies, no production code imports.
 * Review controls: screen, overall style (A/B), avatar style (auto/badge/stamp), overlay demo.
 */
(() => {
  'use strict'

  const params = new URLSearchParams(location.search)
  const allowedScreens = ['board', 'chat', 'plan', 'roster', 'settings']
  const allowedAvatar = ['auto', 'badge', 'stamp']
  const state = {
    screen: allowedScreens.includes(params.get('screen')) ? params.get('screen') : 'board',
    style: params.get('style') === 'b' ? 'b' : 'a',
    avatarMode: allowedAvatar.includes(params.get('avatar')) ? params.get('avatar') : 'auto',
    chrome: params.get('chrome') !== '0',
    overlay: params.get('overlay') === '1',
    autoApprove: params.get('auto') === '1',
    moreMenu: false,
    moreFilters: false,
    dockOpen: true,
    boardView: 'columns',
    settingsSection: ['team', 'steward', 'rules', 'vcs', 'board', 'milestones', 'ops'].includes(params.get('section')) ? params.get('section') : 'rules',
    planView: 'overview',
    modal: null,
    toast: null,
    lightbox: null,
    allowOverlap: false,
    planSummary: '把 R-11 团队化视觉拆成身份数据层、设计系统、工作台/名册、对话与文案四条线：先定身份与令牌，再铺界面，最后回归 R-5/R-6/R-7/R-9 全部既有入口。',
    expanded: {},
    planTasks: [],
    settings: {
      model: 'deepseek-official::deepseek-flash',
      permission: 'workspace-write',
      persona: '优先保证工作台说明与实际行为一致；遇到风险或信息不足时先向用户确认，不要自行假设。',
      canWrite: false,
      gateMode: 'batch',
      retryMax: '3',
      patrolSec: '60',
      stallMin: '30',
      parallelMax: '0',
      sortBy: 'priority',
      vcsEnabled: true,
      integrationBranch: 'steward/integration',
      prStrategy: 'perRequirement',
      prTarget: 'main',
      worktreeCleanup: 'keep',
      worktreeBaseDir: '',
      verifyCommand: 'node --test "tests/*.test.js"',
      hiddenColumns: {},
      rebindSession: '',
    },
  }

  // ------------------------------------------------------------------ data
  const MEMBERS = {
    steward: {
      key: 'steward', boxId: '', nickname: '阿衡', role: '团队管家', color: '#CBB38B',
      symbol: 'compass', monogram: '衡', name: '管家', status: 'idle', statusText: '空闲',
      focus: '正在看进度', focusShort: '正在看进度',
      responsibilities: '先澄清再拆解，按协作框分工派发任务，跟踪阻塞并如实汇报；不代替用户验收，不修改授权与分工。',
      scopes: ['拆解', '协调', '提醒'], expert: 'deepseek-flash', sessionTitle: '管家 · DSH插件构建', sessionId: 'session-dad1892d…', paused: false,
    },
    bx1: {
      key: 'bx1', boxId: 'BX-1', nickname: '阿构', role: '系统工程师', color: '#4FB3A5',
      symbol: 'blocks', monogram: '构', name: 'DSH多工程AI协作工作台', status: 'working', statusText: '工作中',
      focus: '正在做 T-27 · 账本接入会话与验收流程', focusShort: 'T-27 · 账本接入',
      focusSub: '回报同步 / 验收后自动写回 / 管家可读',
      queue: ['T-29'], paused: false,
      responsibilities: '负责工作台宿主与引擎：账本衔接、回报同步、重叠校验与数据一致性。',
      scopes: ['host/engine.js', 'host/index.js', 'tests/'],
      expert: 'standard · 系统工程师', sessionTitle: 'DSH多工程AI协作工作台', sessionId: 'session-8f907eaa…',
      ledger: { updatedAt: '12:02', source: 'tool:box:BX-1', latestTask: 'T-26 · 协作框交接账本', latestSummary: '完成 box.ledger 模型、读写接口与 .collab/context/BX-*.md 同步。', files: ['host/ledger.js', 'host/engine.js'], openQuestions: 1, risks: 0 },
    },
    bx2: {
      key: 'bx2', boxId: 'BX-2', nickname: '知微', role: '提示词调律师', color: '#E18D8D',
      symbol: 'spark', monogram: '微', name: '提示词优化', status: 'review', statusText: '待验收',
      focus: '已交付 T-30，等你验收', focusShort: 'T-30 待验收',
      focusSub: '派发上下文增强：同伴摘要、改动文件与重复/冲突指引',
      queue: [], paused: false,
      responsibilities: '负责管家 / 协作框提示词的调优、模板与回归用例。',
      scopes: ['prompt-presets/', 'docs/'], expert: 'standard · 提示词专家', sessionTitle: '提示词优化', sessionId: 'session-a390c9c9…',
      ledger: { updatedAt: '11:47', source: 'report:T-30', latestTask: 'T-30 · 派发上下文增强', latestSummary: '补齐同伴上下文与 needs_input/blocked 重复冲突指引。', files: ['host/engine.js', 'tests/engine.test.js'], openQuestions: 0, risks: 1 },
    },
    bx3: {
      key: 'bx3', boxId: 'BX-3', nickname: '言溪', role: '对话设计师', color: '#7F9CF5',
      symbol: 'bubble', monogram: '溪', name: '对话框提示词', status: 'pending', statusText: '待确认',
      focus: '等你确认审批 · 执行工具', focusShort: '等你确认审批',
      focusSub: 'T-31 · 固定管家规则与方案卡片账本对齐留痕',
      queue: ['T-31'], paused: false,
      pendingDetail: '审批：collab_ask_user · 请确认是否继续派发 T-31',
      responsibilities: '负责对话框文案、管家提示词与澄清提问的调性与一致性。',
      scopes: ['client/main.jsx', 'docs/', 'prompt-presets/'], expert: 'standard · 对话设计', sessionTitle: '对话框提示词', sessionId: 'session-77118fdc…',
      ledger: { updatedAt: '11:52', source: 'tool:box:BX-3', latestTask: 'T-31 · 管家规则与方案卡对齐', latestSummary: '草拟管家规则与方案卡对齐文案，等待审批后继续。', files: ['client/main.jsx', 'prompt-presets/'], openQuestions: 1, risks: 0 },
    },
    bx4: {
      key: 'bx4', boxId: 'BX-4', nickname: '绘野', role: '界面设计师', color: '#A78BFA',
      symbol: 'pen', monogram: '野', name: 'DSH多工程AI协作工作台-UI设计', status: 'blocked', statusText: '阻塞',
      focus: '阻塞：合并冲突（client/main.jsx）', focusShort: '合并冲突待处理',
      focusSub: 'T-35 · 团队化 UI 视觉回归与截图归档（预览评审后）',
      queue: [], paused: false,
      responsibilities: '负责工作台 UI 设计、设计系统与高保真预览；方案确认前不改生产代码。',
      scopes: ['design/r11/', 'docs/'], expert: 'premium-ui-designer', sessionTitle: 'DSH多工程AI协作工作台-UI设计', sessionId: 'session-5e0639a9…',
      ledger: { updatedAt: '12:08', source: 'report:T-33', latestTask: 'T-33 · 团队化 UI 重设计方案', latestSummary: '完成改前现状、身份系统、状态语法、设计令牌与 32 项功能映射。', files: ['docs/团队化工作台UI重设计方案-T33.md'], openQuestions: 1, risks: 1 },
    },
  }

  const TASKS = [
    { id: 'T-27', title: '账本接入会话与验收流程：回报同步、验收/合并后自动写回、管家可读', boxKey: 'bx1', priority: 'P0', status: 'running', deadline: '2026-12-26', milestone: 'v0.3', deps: ['T-26'], tags: ['账本', '回报'], branch: 'task/t-27-ledger' },
    { id: 'T-29', title: '任务级 touches 字段与确认前重叠校验（confirmPlan / confirmGate2）', boxKey: 'bx1', priority: 'P1', status: 'todo', deadline: '2026-12-28', milestone: 'v0.3', deps: ['T-27'], tags: ['touches', '校验'] },
    { id: 'T-31', title: '固定管家规则与方案确认卡片的账本对齐留痕', boxKey: 'bx3', priority: 'P1', status: 'running', deadline: '2026-12-27', milestone: 'v0.3', deps: ['T-27'], tags: ['管家规则', '方案卡'], warn: { kind: 'accent', text: '等你确认审批：collab_ask_user · 继续派发前需要你确认' }, branch: 'task/t-31-steward-rules' },
    { id: 'T-30', title: '派发上下文增强：同伴上下文与重复/冲突回报指引', boxKey: 'bx2', priority: 'P1', status: 'review', deadline: '2026-12-26', milestone: 'v0.3', deps: ['T-27'], tags: ['提示词', '上下文'], warn: { kind: 'warn', text: '已交付，等你验收：补齐同伴摘要与重复/冲突指引' }, branch: 'task/t-30-context' },
    { id: 'T-35', title: '团队化 UI 视觉回归与截图归档（预览评审后）', boxKey: 'bx4', priority: 'P1', status: 'blocked', blockReason: 'merge_conflict', deadline: '2026-12-28', milestone: 'v0.4', deps: ['T-33'], tags: ['UI', '视觉回归'], warn: { kind: 'danger', text: '合并冲突：client/main.jsx 在集成分支有未合并改动；分支与 worktree 已保留' }, branch: 'task/t-35-ui-regression' },
    { id: 'T-33', title: '调研现有工作台界面并产出团队化 UI 重设计方案', boxKey: 'bx4', priority: 'P1', status: 'done', deadline: '2026-12-26', milestone: 'v0.4', deps: [], tags: ['设计'], autoAccepted: true, branch: 'task/t-33-ui-design' },
    { id: 'T-26', title: '实现协作框交接账本的数据模型、持久化与仓库文档同步', boxKey: 'bx1', priority: 'P0', status: 'done', deadline: '2026-12-26', milestone: 'v0.3', deps: [], tags: ['账本', '数据模型'], autoAccepted: true, branch: 'task/t-26-ledger' },
  ]

  const PLAN = {
    id: 'PL-10',
    requirementId: 'R-11',
    requirementTitle: '重新设计AI工作台的UI界面，我希望它更像是一个团队而不是流水线，每个协作框给它头像啊，名字啥的，把氛围营造起来！！1',
    updatedAt: '2026-12-26 12:25',
    summary: '',
    tasks: [
      {
        key: 'pt-1', title: '身份模型与快照字段（可编辑昵称/头像列为后续可选）',
        description: '为 box 与管家提供稳定身份读取与可选覆盖字段，快照带出；默认身份派生不依赖新数据。',
        criteria: ['身份默认值稳定，未知成员有回退', '快照包含身份且旧状态兼容', '不改变既有任务 / 回报数据结构'],
        boxId: 'BX-1', priority: 'P0', tags: ['身份', '数据'], deadline: '2026-12-28', milestone: 'v0.4', dependsOn: [],
        touches: ['host/engine.js', 'host/index.js', 'tests/engine.test.js'],
      },
      {
        key: 'pt-2', title: '设计令牌与头像/工牌组件（工牌肖像 + 角色印章）',
        description: '落地 T-33 的颜色 / 字体 / 间距 / 动效令牌与两套内联 SVG 头像；支持 24–64px 尺寸与状态外环。',
        criteria: ['令牌全部落在 .cw-root 作用域', '两套头像 5 个身份在 20 / 40 / 56px 可辨', '不引入外部图片或字体依赖'],
        boxId: 'BX-4', priority: 'P0', tags: ['设计系统', '组件'], deadline: '2026-12-29', milestone: 'v0.4', dependsOn: [],
        touches: ['client/styles.js', 'client/identity.js'],
      },
      {
        key: 'pt-3', title: '团队工作台与名册视图改造（保留全部现有入口）',
        description: '任务板顶部名册、「等你确认」、6 列看板、任务卡与协作框名册 Bento 按 T-33 落地；保留筛选 / 视图 / 操作。',
        criteria: ['R-5 / R-6 / R-7 / R-9 全部入口可到达', '376px 方案卡与窄屏不溢出', 'R-10 账本摘要只读展示'],
        boxId: 'BX-4', priority: 'P1', tags: ['任务板', '名册'], deadline: '2026-12-30', milestone: 'v0.4', dependsOn: ['pt-2'],
        touches: ['client/main.jsx', 'client/styles.js'],
      },
      {
        key: 'pt-4', title: '管家对话、方案确认卡与 Composer 视觉改造',
        description: '阿衡身份、消息 / 附件 / 方案卡 / 输入框换皮；保留 R-7 L1–L4、编辑态、提示词扩展 slot 与附件行为。',
        criteria: ['方案卡层级与 376px 可用性保持', '附件上传 / 展示 / lightbox 无回归', '两处 Composer slot 位置与 props 保持'],
        boxId: 'BX-4', priority: 'P1', tags: ['对话', '方案卡'], deadline: '2026-12-30', milestone: 'v0.4', dependsOn: ['pt-2'],
        touches: ['client/main.jsx', 'client/plan-view.js', 'client/styles.js'],
      },
      {
        key: 'pt-5', title: '对话文案与管家规则调性回归',
        description: '统一阿衡 / 成员称谓与第二人称文案，核对管家提示词的人设与既有规则冲突。',
        criteria: ['关键文案通过评审清单', '管家既有规则与工具说明不被删除'],
        boxId: 'BX-3', priority: 'P2', tags: ['文案', '管家规则'], deadline: '2026-12-31', milestone: 'v0.4', dependsOn: ['pt-2', 'pt-4'],
        touches: ['client/main.jsx', 'prompt-presets/'],
      },
      {
        key: 'pt-6', title: '提示词润色 / 技能入口在新 dock 的位置回归',
        description: '确保 BX-2 / BX-3 的提示词润色与提示词技能入口在改造后的 Composer 中仍可用且位置稳定。',
        criteria: ['两个 slot 的点击 / 输入回调回归', '窄 dock 下不遮挡文本域'],
        boxId: 'BX-2', priority: 'P2', tags: ['提示词', '回归'], deadline: '2026-12-31', milestone: 'v0.4', dependsOn: ['pt-4'],
        touches: ['client/main.jsx', 'tests/composer-core.test.js'],
      },
    ],
    alignment: {
      ledgerMatches: [
        { boxKey: 'bx1', taskId: 'T-26', summary: '已完成协作框交接账本（box.ledger + .collab/context/BX-*.md）', files: ['host/engine.js', 'host/ledger.js'] },
        { boxKey: 'bx1', taskId: 'T-27', summary: '账本接入会话与验收流程（进行中），会继续改 host/engine.js', files: ['host/engine.js', 'host/index.js'] },
      ],
      overlaps: [
        { kind: 'task-ledger', taskKeys: ['pt-1'], files: ['host/engine.js'], message: 'pt-1 与历史任务 T-26 / T-27 都涉及 host/engine.js —— 可能重复，先看账本', ref: 'BX-1 · T-26 / T-27' },
        { kind: 'task-task', taskKeys: ['pt-2', 'pt-3', 'pt-4'], files: ['client/styles.js'], message: 'pt-2、pt-3、pt-4 都涉及 client/styles.js（同一协作框 BX-4）', requiresAck: true },
        { kind: 'task-task', taskKeys: ['pt-3', 'pt-4'], files: ['client/main.jsx'], message: 'pt-3 与 pt-4 都涉及 client/main.jsx，请确认改动边界', requiresAck: true },
      ],
    },
  }
  state.planTasks = JSON.parse(JSON.stringify(PLAN.tasks))
  state.planSummary = PLAN.summary || '把 R-11 团队化视觉拆成身份数据层、设计系统、工作台/名册、对话与文案四条线：先定身份与令牌，再铺界面，最后回归 R-5/R-6/R-7/R-9 全部既有入口。'

  // ------------------------------------------------------------------ icons / helpers
  const ICONS = {
    compass: '<circle cx="8" cy="8" r="5.7"/><path d="m10.4 5.6-1.7 3.1-3.1 1.7 1.7-3.1z"/>',
    search: '<circle cx="7" cy="7" r="4.3"/><path d="m10.2 10.2 3.1 3.1"/>',
    plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
    refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.5"/><path d="M13 2.8v2.7h-2.7"/>',
    more: '<circle cx="3.5" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="12.5" cy="8" r="1" fill="currentColor" stroke="none"/>',
    warning: '<path d="M8 2.2 14 13H2z"/><path d="M8 6v3.5"/><circle cx="8" cy="11.3" r=".6" fill="currentColor" stroke="none"/>',
    check: '<path d="m3 8.4 3.2 3.2L13.2 4.4"/>',
    chevronRight: '<path d="m6 3.5 4.5 4.5L6 12.5"/>',
    chevronDown: '<path d="m3.5 6 4.5 4.5L12.5 6"/>',
    arrowRight: '<path d="M3 8h10M9.2 4.2 13 8l-3.8 3.8"/>',
    arrowLeft: '<path d="M13 8H3M6.8 4.2 3 8l3.8 3.8"/>',
    clock: '<circle cx="8" cy="8" r="5.6"/><path d="M8 4.8V8l2.2 1.3"/>',
    block: '<rect x="4" y="4" width="8" height="8" rx="1.5"/>',
    pause: '<path d="M6 3.5v9M10 3.5v9"/>',
    shield: '<path d="M8 1.8 13 3.7v4.1c0 3-2 5.2-5 6.4-3-1.2-5-3.4-5-6.4V3.7z"/><path d="m5.8 8 1.5 1.5 3-3"/>',
    monitor: '<rect x="2" y="3" width="12" height="8" rx="1.3"/><path d="M6 13.2h4M8 11v2.2"/>',
    edit: '<path d="m10.8 2.8 2.4 2.4L5.4 13H3v-2.4z"/>',
    external: '<path d="M9 2.5h4.5V7M13.5 2.5 7 9"/><path d="M12 9v3.2a1.3 1.3 0 0 1-1.3 1.3H3.3A1.3 1.3 0 0 1 2 12.2V4.8a1.3 1.3 0 0 1 1.3-1.3H7"/>',
    close: '<path d="m3.5 3.5 9 9M12.5 3.5l-9 9"/>',
    file: '<path d="M4 1.8h5l3 3v9.4H4z"/><path d="M9 1.8v3h3"/>',
    ledger: '<path d="M3 2.5h10v11H3z"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>',
    spark: '<path d="M8 1.8 9.5 6.5 14.2 8 9.5 9.5 8 14.2 6.5 9.5 1.8 8 6.5 6.5z"/>',
    message: '<path d="M2.5 3h11v8h-6l-3 2.4V11h-2z"/>',
    sliders: '<path d="M3 4h10M3 8h10M3 12h10"/><circle cx="6" cy="4" r="1.4" fill="var(--cw-surface-1)"/><circle cx="10" cy="8" r="1.4" fill="var(--cw-surface-1)"/><circle cx="5" cy="12" r="1.4" fill="var(--cw-surface-1)"/>',
    flag: '<path d="M4 14V2.5M4 3.2c2.5-1.4 5.3 1.2 8 0v5.6c-2.7 1.2-5.5-1.4-8 0"/>',
    folder: '<path d="M2 4.3h4l1.3 1.5H14v7.4H2z"/>',
    download: '<path d="M8 2v8M4.8 7 8 10.2 11.2 7M2.8 13h10.4"/>',
    trash: '<path d="M3 4.5h10M6 4.5V2.8h4v1.7M4.4 4.5l.7 9h5.8l.7-9M6.7 7v4M9.3 7v4"/>',
    archive: '<rect x="2" y="2.8" width="12" height="3" rx=".8"/><path d="M3.2 5.8v7.4h9.6V5.8M6.2 8.5h3.6"/>',
    send: '<path d="M14 2 2 6.8l4.3 1.7L8 13z"/><path d="M6.3 8.5 14 2"/>',
    paperclip: '<path d="m6 8.8 5.2-5.2a2 2 0 0 1 2.8 2.8L6.8 13.6a3 3 0 0 1-4.2-4.2L9 3"/>',
    lock: '<rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/>',
    eye: '<path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4S1.8 8 1.8 8z"/><circle cx="8" cy="8" r="1.6"/>',
    grid: '<rect x="2.2" y="2.2" width="4.6" height="4.6" rx=".8"/><rect x="9.2" y="2.2" width="4.6" height="4.6" rx=".8"/><rect x="2.2" y="9.2" width="4.6" height="4.6" rx=".8"/><rect x="9.2" y="9.2" width="4.6" height="4.6" rx=".8"/>',
    user: '<circle cx="8" cy="5.4" r="2.7"/><path d="M2.8 13.5c.7-2.7 2.7-4 5.2-4s4.5 1.3 5.2 4"/>',
  }
  const EMBLEMS = {
    compass: '<circle cx="0" cy="0" r="3.9"/><path d="m-2.1 2.1 1.5-3.5 2.7-1.8-1.5 3.5z" fill="currentColor" stroke="none"/>',
    blocks: '<rect x="-3.8" y="-3.2" width="3" height="3" rx=".5"/><rect x=".5" y="-3.2" width="3" height="3" rx=".5"/><rect x="-3.8" y=".8" width="3" height="3" rx=".5"/>',
    spark: '<path d="M0-4.3 1-1 4.3 0 1 1 0 4.3-1 1-4.3 0-1-1z" fill="currentColor" stroke="none"/>',
    bubble: '<path d="M-4-3.1h8v5.1h-4.2l-2.2 1.9V2H-4z"/>',
    pen: '<path d="M-3.6 3.6 1.2-3.2l2 2-4.8 4.8z"/><path d="M-3.6 3.6-1 2.9"/>',
  }
  const esc = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
  const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.file}</svg>`
  const memberForBox = boxId => Object.values(MEMBERS).find(m => m.boxId === boxId) || MEMBERS.bx1
  const statusColor = m => m.status === 'working' ? m.color : m.status === 'review' ? 'var(--cw-warn)' : m.status === 'pending' ? 'var(--cw-accent)' : m.status === 'blocked' ? 'var(--cw-danger)' : 'var(--cw-muted)'

  // ------------------------------------------------------------------ avatars (inline SVG)
  function emblemSvg(kind, cx, cy, scale, color) {
    const body = EMBLEMS[kind] || EMBLEMS.spark
    return `<g transform="translate(${cx} ${cy}) scale(${scale})" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" color="${color}">${body}</g>`
  }
  function svgText(txt, x, y, size, fill) {
    return `<text x="${x}" y="${y}" text-anchor="middle" font-family="-apple-system,'PingFang SC','Microsoft YaHei',sans-serif" font-size="${size}" font-weight="700" fill="${fill}">${esc(txt)}</text>`
  }
  function badgeSvg(m, size) {
    const c = m.color
    const small = size <= 28
    const extras = {
      steward: `<path d="M20 25c0-8 5-12.5 12-12.5S44 17 44 25" fill="${c}" fill-opacity=".38"/>
        <circle cx="26.6" cy="27" r="4.1" fill="none" stroke="${c}" stroke-width="1.3"/><circle cx="37.4" cy="27" r="4.1" fill="none" stroke="${c}" stroke-width="1.3"/><path d="M30.7 27h2.6" stroke="${c}" stroke-width="1.1"/>`,
      bx1: `<path d="M20 26c0-8 5-13.5 12-13.5S44 18 44 26c-3-3-7-4.5-12-4.5S23 23 20 26z" fill="${c}" fill-opacity=".5"/>
        <rect x="22.4" y="23" width="8.4" height="7" rx="1.4" fill="none" stroke="${c}" stroke-width="1.3"/><rect x="33.2" y="23" width="8.4" height="7" rx="1.4" fill="none" stroke="${c}" stroke-width="1.3"/><path d="M30.8 26.5h2.4" stroke="${c}" stroke-width="1.1"/>`,
      bx2: `<circle cx="44" cy="14" r="5" fill="${c}" fill-opacity=".55"/>
        <path d="M20 26c0-8 5-13 12-13s12 5 12 13c-4-3-7-5-12-5s-8 2-12 5z" fill="${c}" fill-opacity=".45"/>
        <path d="M22 13.5l1.1 2.4 2.4 1.1-2.4 1.1L22 20.5l-1.1-2.4-2.4-1.1 2.4-1.1z" fill="${c}"/>`,
      bx3: `<path d="M19.5 28c0-9 5-16 12.5-16S44.5 19 44.5 28" fill="none" stroke="${c}" stroke-width="1.8"/>
        <rect x="16.5" y="25.5" width="5" height="9" rx="2.2" fill="${c}" fill-opacity=".6"/><rect x="42.5" y="25.5" width="5" height="9" rx="2.2" fill="${c}" fill-opacity=".6"/>
        <path d="M21 26c0-8 5-13 11-13s11 5 11 13c-3-2.5-7-3.5-11-3.5S24 23.5 21 26z" fill="${c}" fill-opacity=".4"/>`,
      bx4: `<path d="M17.5 24.5c1.5-8 8.3-13 15-13 6 0 12 3.7 14.5 9.5-6.2-2.2-12.6-2.3-18.5-.6-4 1.2-7.4 2.6-11 4.1z" fill="${c}" fill-opacity=".72"/>
        <path d="M32 11.5c.2-1.6 1.3-2.4 2.8-2.5" fill="none" stroke="${c}" stroke-width="1.2"/>
        <path d="M21 27c1-4 5-6.5 11-6.5s10 2.5 11 6.5c-3-1-6.5-1.5-11-1.5s-8 .5-11 1.5z" fill="${c}" fill-opacity=".35"/>`,
    }
    const badge = small
      ? `<circle cx="51" cy="51" r="12.5" fill="#12141a" stroke="${c}" stroke-opacity=".8" stroke-width="1.3"/>${emblemSvg(m.symbol, 51, 51, 1.05, '#f4f1eb')}`
      : `<circle cx="51" cy="51" r="10.2" fill="#12141a" stroke="${c}" stroke-opacity=".8" stroke-width="1.2"/>${emblemSvg(m.symbol, 51, 51, .85, '#f4f1eb')}${svgText(m.monogram, 13, 57.5, 9.5, c)}`
    return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-hidden="true" class="avatar-svg">
      <rect x="1" y="1" width="62" height="62" rx="15" fill="${c}" fill-opacity=".11" stroke="${c}" stroke-opacity=".42" stroke-width="1.4"/>
      <path d="M11 58c1-12 10-17 21-17s20 5 21 17z" fill="${c}" fill-opacity=".42" stroke="${c}" stroke-opacity=".65" stroke-width="1.2"/>
      <circle cx="32" cy="26.5" r="11.6" fill="#efe4d2" stroke="${c}" stroke-opacity=".55" stroke-width="1.1"/>
      ${extras[m.key] || ''}
      ${badge}
    </svg>`
  }
  function stampSvg(m, size) {
    const c = m.color
    const small = size <= 28
    return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-hidden="true" class="avatar-svg">
      <circle cx="32" cy="32" r="28" fill="${c}" fill-opacity=".11" stroke="${c}" stroke-opacity=".72" stroke-width="1.5"/>
      <circle cx="32" cy="32" r="23.4" fill="none" stroke="${c}" stroke-opacity=".42" stroke-width="1" stroke-dasharray="2 3"/>
      ${small ? emblemSvg(m.symbol, 32, 32, 1.85, c) : `${emblemSvg(m.symbol, 32, 25, 1.55, c)}${svgText(m.monogram, 32, 53, 15, c)}`}
    </svg>`
  }
  function effectiveAvatarStyle() {
    return state.avatarMode === 'auto' ? (state.style === 'b' ? 'stamp' : 'badge') : state.avatarMode
  }
  function avatar(member, opts = {}) {
    const size = opts.size || 40
    const status = opts.status || member.status || 'idle'
    const style = opts.avatarStyle || effectiveAvatarStyle()
    const svg = style === 'stamp' ? stampSvg(member, size) : badgeSvg(member, size)
    const ring = opts.ring === false ? '' : '<i class="avatar-ring"></i>'
    const dot = opts.dot === false ? '' : ' dot'
    return `<span class="avatar-wrap${dot}" data-status="${status}" style="--id-color:${member.color}" title="${esc(member.nickname)} · ${esc(member.role)}" aria-label="${esc(member.nickname + ' · ' + member.role)}">${svg}${ring}</span>`
  }

  // ------------------------------------------------------------------ utilities
  function activeButton(action, value, current, label) {
    return `<button type="button" class="review-btn${current === value ? ' active' : ''}" data-action="${action}" data-value="${value}">${label}</button>`
  }
  function showToast(text, kind = '') { state.toast = { text, kind }; render(); window.clearTimeout(showToast.t); showToast.t = window.setTimeout(() => { state.toast = null; render() }, 3200) }
  function requiresOverlapAck() { return PLAN.alignment.overlaps.some(o => o.requiresAck) }
  function allExpanded() {
    const expandable = state.planTasks.filter(t => t.title || t.description || (t.criteria || []).length)
    return expandable.length > 0 && expandable.every(t => state.expanded[t.key]?.description && state.expanded[t.key]?.criteria)
  }
  function fmtShortDate(date) {
    if (!date) return ''
    const m = String(date).match(/^(\d{4})-(\d{2})-(\d{2})$/)
    return m ? `${m[2]}-${m[3]}` : String(date)
  }

  // ------------------------------------------------------------------ review bar
  function renderReviewBar() {
    const screens = [['board', '任务板'], ['chat', '管家对话'], ['plan', '方案确认'], ['roster', '协作框名册'], ['settings', '工程设置']]
    return `<div class="review-bar" role="region" aria-label="设计预览审阅工具条">
      <div class="review-brand"><span class="review-brand-mark">${icon('compass')}</span><div><b>R-11 团队化工作台 · 高保真预览</b><span>纯静态原型 · 不接后端 · 审阅工具条（截图时隐藏）</span></div></div>
      <div class="review-group"><span class="review-label">界面</span>${screens.map(([key, label]) => `<button type="button" class="review-btn${state.screen === key ? ' active' : ''}" data-action="screen" data-screen="${key}">${label}</button>`).join('')}</div>
      <div class="review-group"><span class="review-label">整体</span>${activeButton('style', 'a', state.style, 'A · 暖石墨工作室')}${activeButton('style', 'b', state.style, 'B · 编辑部墨水')}</div>
      <div class="review-group"><span class="review-label">头像</span>${activeButton('avatar', 'auto', state.avatarMode, '自动')}${activeButton('avatar', 'badge', state.avatarMode, '工牌肖像')}${activeButton('avatar', 'stamp', state.avatarMode, '角色印章')}</div>
      <div class="review-group"><button type="button" class="review-btn${state.overlay ? ' active' : ''}" data-action="toggle-overlay" title="展示非工作台页面的全局浮层提醒">浮层提醒</button><a class="review-link" href="compare.html" target="_blank" rel="noopener">方案对比 ↗</a></div>
      <span class="review-note">使用右侧工具条切换界面 / 整体方向 / 头像风格；截图入口见 README</span>
    </div>`
  }

  // ------------------------------------------------------------------ shared chrome
  function renderTopbar(activeTab) {
    const autoOn = state.autoApprove
    return `<header class="topbar">
      <div class="brand"><span class="brand-mark">${icon('compass')}</span><span><span class="brand-name display">AI 协作工作台</span><span class="brand-sub">团队工作室</span></span></div>
      <label class="project-picker"><span>工程</span><select class="select" aria-label="切换工程"><option>DSH插件构建（P-3）</option><option>示例工程 · 提示词优化</option></select></label>
      <button type="button" class="btn btn-inverse btn-sm" data-action="new-project">＋ 新建工程</button>
      <span class="topbar-spacer"></span>
      <button type="button" class="steward-pill" data-action="open-steward" title="打开管家会话（阿衡 · 团队管家）">${avatar(MEMBERS.steward, { size: 24, dot: false, ring: false })}<span>阿衡</span><span class="role">团队管家 · 空闲</span></button>
      <span class="stat-chip" title="已完成 / 进行中任务">进度 <b>2/7</b></span>
      <span class="stat-chip warn" title="等待你验收的任务"><span class="dot"></span>待验收 <b>1</b></span>
      <span class="stat-chip danger" title="阻塞或失败的任务"><span class="dot"></span>阻塞 <b>1</b></span>
      <span class="stat-chip ${autoOn ? 'accent' : 'idle'}" title="工程设置 → 运行规则 → 自动通过任务验收（自动审批）">自动验收 ${autoOn ? '开' : '关'}</span>
      <button type="button" class="icon-btn" data-action="refresh" title="刷新" aria-label="刷新">${icon('refresh')}</button>
      <button type="button" class="icon-btn" data-action="toggle-more" title="更多" aria-label="更多" aria-expanded="${state.moreMenu}">${icon('more')}</button>
      ${state.moreMenu ? `<div class="more-popover" role="menu">
        <div class="row"><label class="check"><input type="checkbox" data-setting="showArchived">显示已归档</label></div>
        <div class="row"><button type="button" class="btn btn-ghost btn-sm" data-action="refresh">${icon('refresh')} 刷新</button></div>
      </div>` : ''}
    </header>`
  }
  function renderTabs(active) {
    const boardRight = state.screen === 'board'
      ? `<div class="tabs-right"><div class="seg" role="group" aria-label="看板视图"><button type="button" class="${state.boardView === 'columns' ? 'active' : ''}" data-action="board-view" data-view="columns">看板</button><button type="button" class="${state.boardView === 'time' ? 'active' : ''}" data-action="board-view" data-view="time">里程碑 / 截止视图</button></div><button type="button" class="btn btn-ghost btn-sm" data-action="toggle-dock">${state.dockOpen ? '收起管家' : '展开管家'}</button></div>`
      : ''
    return `<nav class="tabs" aria-label="工作台标签">
      <button type="button" class="tab${active === 'board' ? ' active' : ''}" data-action="screen" data-screen="board">任务板</button>
      <button type="button" class="tab${active === 'boxes' ? ' active' : ''}" data-action="screen" data-screen="roster">协作框 <span class="count">4</span></button>
      <button type="button" class="tab${active === 'settings' ? ' active' : ''}" data-action="screen" data-screen="settings">工程设置</button>
      ${boardRight}
    </nav>`
  }
  function renderPendingCallout() {
    return `<section class="pending-callout" aria-label="需要你确认">
      <div class="pending-head"><span class="pending-kicker">${icon('warning')} 等你确认</span><span class="pending-count">1 项待处理</span><span class="pending-sub">审批在 DSH 原生会话里完成；这里只负责提醒与带你去</span></div>
      <div class="pending-row">
        ${avatar(MEMBERS.bx3, { size: 32 })}
        <div class="pending-copy">
          <div class="pending-title"><span class="who">言溪</span><span class="role">对话设计师 · BX-3</span> 等你确认审批</div>
          <div class="pending-detail"><span class="mono">collab_ask_user</span> · 需要你确认是否继续派发 T-31「固定管家规则与方案卡对齐」</div>
        </div>
        <button type="button" class="btn btn-accent btn-sm" data-action="go-confirm">去确认</button>
      </div>
    </section>`
  }
  function renderTeamStrip() {
    const list = [MEMBERS.bx1, MEMBERS.bx2, MEMBERS.bx3, MEMBERS.bx4, MEMBERS.steward]
    return `<div class="team-strip" role="region" aria-label="团队现在">
      <span class="strip-label">${icon('user')} 团队现在</span>
      ${list.map(m => `<button type="button" class="member-chip" data-state="${m.status}" data-action="open-member" data-key="${m.key}" title="${esc(m.nickname + ' · ' + m.role + ' · ' + m.focus)}">
        ${avatar(m, { size: 24, dot: false })}
        <span class="nm">${m.nickname}</span>
        <span class="st"><span style="width:6px;height:6px;border-radius:50%;background:${statusColor(m)};display:inline-block"></span>${m.statusText}</span>
        <span class="todo">${esc(m.status === 'idle' ? '正在看进度' : m.status === 'pending' ? '等你确认审批' : m.status === 'review' ? 'T-30 待验收' : m.status === 'blocked' ? '合并冲突待处理' : 'T-27 · 账本接入')}</span>
      </button>`).join('')}
    </div>`
  }
  function renderFilters() {
    const moreCount = 0
    return `<div class="filters">
      <label class="search">${icon('search')}<input class="input" type="search" placeholder="搜索标题 / 描述 / 编号" aria-label="搜索任务" /></label>
      <select class="select" aria-label="按协作框筛选"><option>全部协作框</option><option>阿构 · BX-1</option><option>知微 · BX-2</option><option>言溪 · BX-3</option><option>绘野 · BX-4</option></select>
      <select class="select compact" aria-label="按优先级筛选"><option>全部优先级</option><option>P0</option><option>P1</option><option>P2</option></select>
      <select class="select compact" aria-label="按标签筛选"><option>全部标签</option><option>账本</option><option>UI</option><option>提示词</option></select>
      <button type="button" class="btn btn-ghost btn-sm more-btn" data-action="toggle-filters" aria-expanded="${state.moreFilters}">更多筛选${moreCount ? `<span class="n">${moreCount}</span>` : ''} ${icon('chevronDown')}</button>
      <button type="button" class="btn btn-ghost btn-sm" data-action="clear-filters">清空筛选</button>
      <span class="grow"></span>
      <button type="button" class="btn btn-secondary btn-sm" data-action="new-task">${icon('plus')} 新建任务</button>
      ${state.moreFilters ? `<div class="more-filters">
        <select class="select compact" aria-label="按里程碑筛选"><option>全部里程碑</option><option>v0.3</option><option>v0.4</option></select>
        <select class="select compact" aria-label="按截止时间筛选"><option>全部截止时间</option><option>已逾期</option><option>7 天内到期</option><option>无截止时间</option></select>
        <button type="button" class="btn btn-ghost btn-sm" data-action="clear-filters">清空</button>
      </div>` : ''}
    </div>`
  }

  // ------------------------------------------------------------------ tasks / board
  function renderTaskCard(task) {
    const m = memberForBox(task.boxKey)
    const cls = ['task-card', `bx-${task.boxKey.slice(-1)}`]
    if (task.status === 'running') cls.push('is-running')
    if (task.status === 'review') cls.push('is-review')
    if (task.status === 'blocked') cls.push('is-blocked')
    if (task.status === 'done') cls.push('is-done')
    const priority = task.priority
    const isPendingBox = m.status === 'pending' && task.status === 'running'
    return `<button type="button" class="${cls.join(' ')}" data-action="task-open" data-task="${task.id}">
      <div class="task-head">
        ${avatar(m, { size: 20, dot: false, ring: false })}
        <span class="who"><b>${m.nickname}</b><span class="role">${m.role}</span></span>
        <span class="prio ${priority}">${priority}</span>
        <span class="task-id">${task.id}</span>
      </div>
      <div class="task-title">${esc(task.title)}</div>
      <div class="task-meta">
        ${task.deadline ? `<span class="tag">截止 ${fmtShortDate(task.deadline)}</span>` : ''}
        ${task.milestone ? `<span class="tag">◆ ${esc(task.milestone)}</span>` : ''}
        ${task.deps && task.deps.length ? `<span class="tag">依赖 ${esc(task.deps.join('、'))}</span>` : ''}
        ${task.autoAccepted ? `<span class="tag">自动验收</span>` : ''}
        ${(task.tags || []).map(t => `<span class="tag">#${esc(t)}</span>`).join('')}
      </div>
      ${task.warn ? `<div class="task-warn ${task.warn.kind}">${icon(task.warn.kind === 'danger' ? 'block' : 'warning')}<div>${esc(task.warn.text)}</div></div>` : ''}
      ${task.report ? `<div class="task-warn warn">${icon('check')}<div><b>${esc(task.report.summary.split('，')[0])}</b> · ${esc(task.report.files.join('、'))}</div></div>` : ''}
      ${isPendingBox ? '' : ''}
      ${task.branch ? `<div class="task-foot"><span class="branch">${esc(task.branch)}</span>${task.prUrl ? '<span class="tag">PR</span>' : ''}</div>` : ''}
      ${task.status === 'review' ? `<div class="task-foot"><span class="branch">通过验收后合并回集成分支</span><span class="btn btn-accent btn-xs" data-action="go-accept" data-task="${task.id}">去验收</span></div>` : ''}
    </button>`
  }
  function renderPlanMiniCard() {
    const tasks = state.planTasks
    const p0 = tasks.filter(t => t.priority === 'P0').length
    const p1 = tasks.filter(t => t.priority === 'P1').length
    const p2 = tasks.filter(t => t.priority === 'P2').length
    const boxCounts = {}
    for (const t of tasks) boxCounts[t.boxId] = (boxCounts[t.boxId] || 0) + 1
    return `<button type="button" class="plan-card" data-action="screen" data-screen="plan">
      <div class="headline"><span class="mono">${PLAN.id}</span><span class="tag accent">待确认</span><span class="tag">${tasks.length} 条</span><span class="req" style="margin-left:auto"><b>${PLAN.requirementId}</b> · 团队化 UI 实施</span></div>
      <div class="summary">${esc(state.planSummary)}</div>
      <div class="overview">
        ${p0 ? `<span class="ov">P0 <b>×${p0}</b></span>` : ''}${p1 ? `<span class="ov">P1 <b>×${p1}</b></span>` : ''}${p2 ? `<span class="ov">P2 <b>×${p2}</b></span>` : ''}
        ${Object.entries(boxCounts).map(([boxId, n]) => {
          const m = memberForBox(boxId)
          return `<span class="ov" title="${esc(m.nickname + ' · ' + m.role)}">${avatar(m, { size: 16, dot: false, ring: false })} ${m.nickname} <b>×${n}</b></span>`
        }).join('')}
        <span class="ov">◆ v0.4</span><span class="ov">截止 12-28 ~ 12-31</span>
      </div>
      <div class="mini-tasks">
        ${tasks.slice(0, 4).map(t => `<div class="row">${avatar(memberForBox(t.boxId), { size: 16, dot: false, ring: false })}<span class="mono">${t.key}</span><span>${esc(t.title)}</span></div>`).join('')}
        ${tasks.length > 4 ? `<div class="row muted" style="font-size:10.5px">… 共 ${tasks.length} 条</div>` : ''}
      </div>
      <div class="task-foot"><span class="branch">确认前不创建任务；可编辑后「确认并开始」</span><span class="btn btn-ghost btn-xs">查看 / 编辑 ${icon('arrowRight')}</span></div>
    </button>`
  }
  function renderBoardColumns() {
    if (state.boardView === 'time') return renderTimeView()
    const cols = [
      { key: 'draft', label: '待确认', dot: 'accent', count: `1 个方案`, body: renderPlanMiniCard(), empty: '暂无待确认拆解。在右侧告诉阿衡你的需求。' },
      { key: 'todo', label: '待办 / 就绪', dot: '', list: TASKS.filter(t => t.status === 'todo'), empty: '暂无待办任务' },
      { key: 'running', label: '执行中', dot: 'id', list: TASKS.filter(t => t.status === 'running'), empty: '现在没有人正在执行' },
      { key: 'review', label: '待验收', dot: 'warn', list: TASKS.filter(t => t.status === 'review'), empty: '暂无待验收任务' },
      { key: 'done', label: '已完成', dot: '', list: TASKS.filter(t => t.status === 'done'), empty: '还没有完成的任务' },
      { key: 'blocked', label: '阻塞 / 失败', dot: 'danger', list: TASKS.filter(t => t.status === 'blocked' || t.status === 'failed'), empty: '没有阻塞或失败的任务' },
    ]
    return `<div class="board-cols">${cols.map(c => `<section class="board-col" aria-label="${c.label}">
      <div class="col-head"><span class="left"><span class="dot ${c.dot}"></span>${c.label}</span><span class="col-count">${c.count || (c.list ? c.list.length : 0)}</span></div>
      ${c.key === 'draft' ? c.body : ((c.list && c.list.length) ? c.list.map(renderTaskCard).join('') : `<div class="col-empty">${c.empty}</div>`)}
    </section>`).join('')}</div>`
  }
  function renderTimeView() {
    const active = TASKS.filter(t => !['done', 'cancelled'].includes(t.status))
    const overdue = active.filter(t => t.deadline && Date.parse(t.deadline) < Date.parse('2026-12-27'))
    const soon = active.filter(t => t.deadline && !overdue.includes(t))
    const groups = [['已逾期', overdue], ['7 天内到期 / 进行中', soon]]
    const row = t => {
      const m = memberForBox(t.boxKey)
      return `<button type="button" class="task-card" data-action="task-open" data-task="${t.id}" style="flex-direction:row;align-items:center;gap:8px;padding:8px 10px">
        ${avatar(m, { size: 20, dot: false, ring: false })}<span class="mono">${t.id}</span><span class="tag">${t.priority}</span><span class="grow" style="font-size:12px;font-weight:500">${esc(t.title)}</span><span class="tag">${esc(t.status === 'running' ? '执行中' : t.status === 'review' ? '待验收' : t.status === 'blocked' ? '阻塞' : '待办')}</span><span class="hint">${t.deadline ? fmtShortDate(t.deadline) : '无截止'}</span>
      </button>`
    }
    return `<div class="plan-wrap" style="padding:8px 0 0;display:flex;flex-direction:column;gap:14px">
      <div class="legend-head" style="font-size:12px">里程碑 / 截止视图<span class="hint">保留原视图分组；行首为协作框成员身份</span></div>
      ${groups.map(([label, list]) => `<div style="display:flex;flex-direction:column;gap:6px"><div class="plan-taskbar" style="border-top:none;padding-top:0"><span class="label">${label} · ${list.length}</span></div>${list.length ? list.map(row).join('') : '<div class="empty-note">没有任务。</div>'}</div>`).join('')}
      <div style="display:flex;flex-direction:column;gap:6px"><div class="plan-taskbar" style="border-top:none;padding-top:0"><span class="label">里程碑 v0.3 · v0.4</span></div><div class="hint">◆ v0.3（12-26）2 项　　◆ v0.4（12-31）3 项</div></div>
    </div>`
  }
  function renderBoardDock() {
    return `<aside class="dock paper-scope" aria-label="管家对话">
      ${renderDockHead()}
      <div class="dock-scroll">
        <div class="alert-card"><div class="alert-head">${icon('warning')} 阿衡提醒</div><div>T-35「团队化 UI 视觉回归」合并冲突：client/main.jsx 在集成分支有未合并改动，分支与 worktree 已保留。</div><div class="alert-actions"><button type="button" class="btn btn-sm" data-action="task-open" data-task="T-35">查看任务</button><button type="button" class="btn btn-ghost btn-sm" data-action="ack-alert">知道了</button></div></div>
        <div class="msg user"><div class="msg-role"><b>你</b> · 12:19</div><div class="bubble">把 R-11 的团队化改版拆一下，参照账本看看有没有和 T-26/T-27 重复的地方。</div></div>
        <div class="msg assistant"><div class="msg-role"><b>阿衡</b> · 团队管家 · 12:20</div><div class="bubble">收到。我看过 T-26 / T-27 的账本了：host/engine.js 已有账本与回报改动，拆解里会标出「可能重复」和「允许重叠」。草稿放在「待确认」列，你可以先看总览。</div></div>
        <div class="msg assistant"><div class="msg-role"><b>阿衡</b> · 团队管家 · 12:20</div><div class="bubble">方案涉及 4 位成员、6 条任务，会先动身份数据层与设计令牌，再铺工作台和对话。需要我展开方案吗？<div style="margin-top:6px"><button type="button" class="btn btn-secondary btn-sm" data-action="screen" data-screen="plan">查看方案 PL-10 ${icon('arrowRight')}</button></div></div></div>
      </div>
      ${renderComposer({ rich: false })}
    </aside>`
  }
  function renderDockHead() {
    return `<div class="dock-head">
      ${avatar(MEMBERS.steward, { size: 28 })}
      <div class="who"><div><div class="name display">阿衡 <span class="role">· 团队管家</span></div><div class="role">空闲 · 统筹中</div></div></div>
      <span class="spacer"></span>
      <button type="button" class="btn btn-ghost btn-sm" data-action="open-native" title="在 DSH 原生会话中打开">原生会话</button>
      <button type="button" class="icon-btn" data-action="toggle-dock" title="收起管家" aria-label="收起管家">${icon('chevronRight')}</button>
    </div>`
  }
  function renderComposer({ rich = false } = {}) {
    return `<div class="composer">
      ${rich ? `<div class="composer-ext">
        <span class="slot-chip" data-action="slot" title="BX-2 / BX-3 扩展位，保留在输入区上方">${icon('spark')} 提示词润色</span>
        <span class="slot-chip" data-action="slot" title="BX-2 / BX-3 扩展位，保留在工具行">${icon('message')} 提示词技能</span>
        <span class="slot-hint">扩展位 · 由 BX-2 / BX-3 提供</span>
      </div>` : ''}
      ${rich ? `<div class="attach-rail" aria-label="待发送附件">
        <span class="attach-item"><img src="assets/attachment-plan-preview.png" alt="方案卡预览缩略图" /><span class="att-meta"><span class="name">方案卡预览.png</span><span class="size">82KB · 图片</span></span><button type="button" class="x" data-action="attach-remove" aria-label="移除附件">${icon('close')}</button></span>
        <span class="attach-item"><span class="att-ext">MD</span><span class="att-meta"><span class="name">R-11-设计要点.md</span><span class="size">Markdown · 6KB</span></span><button type="button" class="x" data-action="attach-remove" aria-label="移除附件">${icon('close')}</button></span>
      </div>` : ''}
      <div class="composer-row">
        <button type="button" class="plus-btn" data-action="add-file" title="添加文件" aria-label="添加文件">${icon('plus')}</button>
        <textarea class="composer-text" rows="${rich ? 3 : 2}" placeholder="输入需求或回复阿衡…（Ctrl+Enter 发送；可粘贴或拖入文件 / 图片）" aria-label="给管家发消息"></textarea>
      </div>
      <div class="composer-actions">
        ${rich ? '' : `<span class="hidden"></span>`}
        <button type="button" class="btn btn-inverse btn-sm" data-action="send-message">${icon('send')} 发送给管家</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="ask-progress">询问进度</button>
        <span class="hint">拆解确认与验收必须由你操作<span class="kbd" style="margin-left:5px">Ctrl ↵</span></span>
      </div>
    </div>`
  }

  // ------------------------------------------------------------------ plan card (R-7 + R-10 placeholder)
  function planOverviewData() {
    const tasks = state.planTasks
    const prio = ['P0', 'P1', 'P2', 'P3'].map(p => ({ p, n: tasks.filter(t => t.priority === p).length })).filter(x => x.n)
    const boxMap = new Map()
    for (const t of tasks) boxMap.set(t.boxId, (boxMap.get(t.boxId) || 0) + 1)
    const milestones = [...new Set(tasks.map(t => t.milestone).filter(Boolean))]
    return { prio, boxes: [...boxMap.entries()], milestones }
  }
  function renderAlignBox() {
    const a = PLAN.alignment
    const overlapNeedsAck = a.overlaps.some(o => o.requiresAck)
    return `<div class="align-box" aria-label="开工前对齐（R-10 占位）">
      <div class="align-head">${icon('ledger')} 开工前对齐 <span class="hint" style="font-weight:400">账本匹配与重叠提示</span><span class="placeholder-mark">R-10 占位 · T-29/T-31 接入后显示真实数据</span></div>
      ${a.ledgerMatches.map(x => {
        const m = memberForBox(MEMBERS[x.boxKey]?.boxId || '')
        return `<div class="align-row">${icon('check')}<div><span class="label">已有工作</span> ${m.nickname}（${m.role}）已完成 <b>${esc(x.taskId)}</b> · ${esc(x.summary)} <span class="mono">${esc(x.files.join(' · '))}</span></div></div>`
      }).join('')}
      ${a.overlaps.map(o => `<div class="align-row ${o.kind === 'task-ledger' ? '' : 'danger'}">${icon(o.kind === 'task-ledger' ? 'ledger' : 'warning')}<div><span class="label">${o.kind === 'task-ledger' ? '可能重复，先看账本' : '重叠校验'}</span> ${esc(o.message)}${o.files?.length ? ` <span class="mono">${esc(o.files.join(' · '))}</span>` : ''}${o.ref ? ` <span class="mono">（${esc(o.ref)}）</span>` : ''}</div></div>`).join('')}
      ${overlapNeedsAck ? `<div class="align-ack"><label class="check"><input type="checkbox" data-action="toggle-overlap" ${state.allowOverlap ? 'checked' : ''} /> 允许重叠（勾选后才能确认；未勾选时「确认并开始」禁用）</label></div>` : ''}
    </div>`
  }
  function renderPlanCard() {
    const tasks = state.planTasks
    const ov = planOverviewData()
    const editing = state.planView === 'edit'
    const needsAck = requiresOverlapAck()
    const confirmDisabled = (needsAck && !state.allowOverlap) ? 'disabled' : ''
    const summary = editing
      ? `<div class="field"><label for="plan-summary-input">拆解摘要</label><input id="plan-summary-input" class="input" data-plan-summary value="${esc(state.planSummary)}" placeholder="一句话说明拆解思路" /></div>`
      : `<div class="plan-summary"><div class="label">拆解摘要</div><div class="text${state.planSummary ? '' : ' empty'}">${esc(state.planSummary || '（未填写摘要）')}</div></div>`
    const taskHtml = tasks.map((t, index) => {
      const m = memberForBox(t.boxId)
      if (editing) {
        const criteriaText = (t.criteria || []).join('\n')
        return `<div class="plan-task" data-task-key="${t.key}">
          <div class="plan-task-head"><span class="plan-seq">#${esc(t.key)}</span><input class="input grow" data-plan-field="title" data-index="${index}" value="${esc(t.title)}" placeholder="任务标题 *" /></div>
          <textarea class="textarea" rows="2" data-plan-field="description" data-index="${index}" placeholder="任务描述">${esc(t.description || '')}</textarea>
          <textarea class="textarea" rows="2" data-plan-field="criteria" data-index="${index}" placeholder="验收标准 *（每行一条，至少 1 条可验证）">${esc(criteriaText)}</textarea>
          <div class="edit-row">
            <select class="select" data-plan-field="boxId" data-index="${index}">${Object.values(MEMBERS).filter(x => x.boxId).map(b => `<option value="${b.boxId}" ${b.boxId === t.boxId ? 'selected' : ''}>${esc(b.nickname)} · ${esc(b.role)}（${b.boxId}）</option>`).join('')}</select>
            <select class="select" data-plan-field="priority" data-index="${index}">${['P0', 'P1', 'P2', 'P3'].map(p => `<option ${p === t.priority ? 'selected' : ''}>${p}</option>`).join('')}</select>
            <input class="input" type="date" data-plan-field="deadline" data-index="${index}" value="${esc(t.deadline || '')}" style="flex:1 1 140px;min-width:120px" />
            <input class="input" data-plan-field="milestone" data-index="${index}" value="${esc(t.milestone || '')}" placeholder="里程碑（可空）" style="flex:0 1 140px" />
          </div>
          <div class="edit-row"><input class="input grow" data-plan-field="tags" data-index="${index}" value="${esc((t.tags || []).join(', '))}" placeholder="标签（逗号分隔）" /></div>
          <div class="deps">${tasks.filter(x => x.key !== t.key).map(x => `<label class="check"><input type="checkbox" data-plan-dep data-index="${index}" data-dep="${x.key}" ${(t.dependsOn || []).includes(x.key) ? 'checked' : ''} /> #${esc(x.key)} ${esc(x.title || '(未命名)')}</label>`).join('')}</div>
          <div class="edit-row" style="justify-content:space-between"><span class="hint">R-10 touches 占位：${esc((t.touches || []).join(' · ') || '（无）')}</span><button type="button" class="btn btn-ghost btn-danger btn-xs" data-action="plan-remove-task" data-index="${index}">${icon('close')} 删除任务</button></div>
        </div>`
      }
      const exp = state.expanded[t.key] || {}
      const descOpen = exp.description === true
      const criteriaOpen = exp.criteria === true
      const criteria = t.criteria || []
      return `<div class="plan-task">
        <div class="plan-task-head"><span class="plan-seq">#${esc(t.key)}</span><div class="plan-task-title">${esc(t.title || '（未命名任务）')}</div></div>
        <div class="plan-l2">
          <span class="pill" title="优先级"><span class="prio ${t.priority}">${t.priority}</span></span>
          <span class="pill" title="${esc(m.nickname + ' · ' + m.role + ' · ' + m.boxId)}">${avatar(m, { size: 16, dot: false, ring: false })} 协作框：${m.nickname} · ${m.role}</span>
          ${(t.dependsOn && t.dependsOn.length) ? t.dependsOn.map(dep => {
            const dt = tasks.find(x => x.key === dep)
            return `<span class="pill" title="依赖 #${esc(dep)} ${esc(dt ? dt.title : '缺失')}">依赖 #${esc(dep)} ${esc(dt ? (dt.title.split('：')[0].slice(0, 16) + (dt.title.length > 16 ? '…' : '')) : '（缺失）')}</span>`
          }).join('') : `<span class="pill muted">无依赖</span>`}
          ${t.milestone ? `<span class="pill">◆ ${esc(t.milestone)}</span>` : ''}
          ${t.deadline ? `<span class="pill">截止 ${esc(t.deadline)}</span>` : ''}
          ${(t.tags || []).map(tag => `<span class="pill">#${esc(tag)}</span>`).join('')}
          ${(t.touches || []).length ? `<span class="pill" title="R-10 touches（T-29 接入后来自真实字段）"><span class="light-label" style="border:none;padding:0">改动</span>${t.touches.map(f => `<span class="tag touch">${esc(f)}</span>`).join('')}</span>` : ''}
        </div>
        <div class="plan-l3">
          ${t.description ? `<div class="plan-desc${descOpen ? ' open' : ''}">${esc(t.description)}</div><button type="button" class="link-btn" data-action="plan-desc" data-key="${esc(t.key)}">${descOpen ? '收起描述' : '展开描述'}</button>` : '<div class="plan-desc empty">（无描述）</div>'}
        </div>
        <div class="plan-l4">
          ${criteria.length === 0 ? `<div class="plan-warning danger">${icon('warning')} 验收标准 · 0 条（缺少，无法确认）</div>` : `<button type="button" class="criteria-toggle" data-action="plan-criteria" data-key="${esc(t.key)}" aria-expanded="${criteriaOpen}">${icon(criteriaOpen ? 'chevronDown' : 'chevronRight')} 验收标准 · ${criteria.length} 条 <span class="muted">${criteriaOpen ? '收起' : '展开'}</span></button>${criteriaOpen ? `<ol class="criteria-list">${criteria.map(c => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}`}
        </div>
      </div>`
    }).join('')
    return `<div class="plan-wrap"><section class="plan-card-large" id="plan-PL-10" data-plan-id="${PLAN.id}" aria-label="拆解方案 ${PLAN.id}">
      <div class="req-line"><span class="req-chip">需求 ${PLAN.requirementId}</span><span class="req-title" title="${esc(PLAN.requirementTitle)}">${esc(PLAN.requirementTitle)}</span><span class="req-time">更新于 ${PLAN.updatedAt}</span></div>
      <div class="plan-title-row"><span class="name display">拆解方案 ${PLAN.id}</span><span class="tag accent">待确认</span><span class="hint">共 ${tasks.length} 条任务</span><span class="grow"></span><span class="hint">由阿衡 · 团队管家整理</span></div>
      ${summary}
      <div class="overview">
        ${ov.prio.map(x => `<span class="ov"><span class="prio ${x.p}">${x.p}</span> <b>×${x.n}</b></span>`).join('')}
        ${ov.boxes.map(([boxId, n]) => { const m = memberForBox(boxId); return `<span class="ov" title="${esc(m.nickname + ' · ' + m.role)}">${avatar(m, { size: 16, dot: false, ring: false })} ${esc(m.nickname)} <b>×${n}</b></span>` }).join('')}
        ${ov.milestones.map(ms => `<span class="ov">◆ ${esc(ms)}</span>`).join('')}
        <span class="ov">截止 12-28 ~ 12-31</span>
      </div>
      ${editing ? '' : renderAlignBox()}
      <div class="plan-taskbar"><span class="label">任务明细 · ${tasks.length} 条</span><span class="grow"></span>${editing ? `<span class="hint">编辑模式：修改后可「保存修改」或直接「确认并开始」</span>` : `<button type="button" class="btn btn-ghost btn-sm" data-action="plan-expand-all">${allExpanded() ? '全部折叠' : '全部展开'}</button>`}</div>
      ${taskHtml}
      <div class="plan-hint">确认前只是草稿，不会创建任务或派发。「确认并开始」将创建正式任务并自动按依赖、优先级、截止时间与协作框空闲派发；重试与打回不会重复确认开工（当前开工确认模式：按需求批次确认）。</div>
      ${needsAck && !state.allowOverlap ? `<div class="plan-warning">${icon('warning')} 检测到需要确认的重叠：请先勾选「允许重叠」，否则「确认并开始」不可用。</div>` : ''}
      <div class="plan-actions" role="group" aria-label="方案操作">
        <div class="label">方案操作 · ${editing ? '编辑中' : '方案总览'}</div>
        <div class="row">
          ${editing
            ? `<button type="button" class="btn btn-sm" data-action="plan-add-task">${icon('plus')} 添加任务</button><button type="button" class="btn btn-sm" data-action="plan-save">保存修改</button><button type="button" class="btn btn-ghost btn-sm" data-action="plan-done-edit">完成编辑</button>`
            : `<button type="button" class="btn btn-sm" data-action="plan-edit">编辑方案</button>`}
          <span class="spacer"></span>
          <button type="button" class="btn btn-accent btn-sm" data-action="plan-confirm" ${confirmDisabled}>确认并开始</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="plan-discard">放弃</button>
        </div>
      </div>
    </section></div>`
  }

  // ------------------------------------------------------------------ chat screen
  function renderChatScreen() {
    return `${renderTopbar('board')}${renderTabs('board')}
      <div class="focus-header"><span>任务板 · 管家对话（聚焦审阅）</span><span class="light-label">实际位置：右侧固定 dock / 420px（最小 376px）</span><button type="button" class="btn btn-ghost btn-sm" data-action="screen" data-screen="board">${icon('arrowLeft')} 返回任务板</button></div>
      <div class="focus-layout">
        <aside class="context-col" aria-label="团队上下文">
          <div class="kicker">TEAM NOW</div><h3 class="display">团队现在</h3>
          <div class="context-note">阿衡在右侧，4 位协作框此刻的状态与当前任务：</div>
          <div class="mini-roster">
            ${[MEMBERS.bx1, MEMBERS.bx3, MEMBERS.bx2, MEMBERS.bx4].map(m => `<div class="mini-row">${avatar(m, { size: 28 })}<div class="who"><b>${m.nickname} <span style="font-weight:400;color:var(--cw-text-3);font-size:10px">${m.role}</span></b><span>${esc(m.focusShort)}</span></div><span class="status-mini" style="color:${statusColor(m)}">${m.statusText}</span></div>`).join('')}
          </div>
          <div class="pending-row" style="margin-top:2px">
            ${avatar(MEMBERS.bx3, { size: 28 })}
            <div class="pending-copy"><div class="pending-title" style="font-size:11.5px"><span class="who">言溪</span> 等你确认审批</div><div class="pending-detail" style="font-size:10.5px">审批 · collab_ask_user</div></div>
            <button type="button" class="btn btn-accent btn-xs" data-action="go-confirm">去确认</button>
          </div>
          <div class="divider"></div>
          <div class="kicker">R-9 附件</div>
          <div class="context-note">图片以缩略图进入消息流，可点开 lightbox；文件以扩展名卡片展示；输入区仍保留附件栏、拖拽/粘贴与上传重试入口。</div>
          <div class="kicker" style="margin-top:4px">R-7 / R-10</div>
          <div class="context-note">方案卡仍由「查看方案 PL-10」展开；R-10 的账本对齐 / 重叠校验在方案卡内占位（T-29/T-31 接入）。</div>
        </aside>
        <section class="dock paper-scope focus-dock" aria-label="管家对话">
          ${renderDockHead()}
          <div class="dock-scroll">
            <div class="alert-card"><div class="alert-head">${icon('warning')} 阿衡提醒</div><div>T-35「团队化 UI 视觉回归」合并冲突：client/main.jsx 有未合并改动，分支与 worktree 已保留。</div><div class="alert-actions"><button type="button" class="btn btn-sm" data-action="task-open" data-task="T-35">查看任务</button><button type="button" class="btn btn-ghost btn-sm" data-action="ack-alert">知道了</button></div></div>
            <div class="msg user">
              <div class="msg-role"><b>你</b> · 12:19</div>
              <div class="msg-attachments">
                <button type="button" class="att-image-btn" data-action="lightbox" data-src="assets/attachment-plan-preview.png" data-name="方案卡预览.png" title="点击查看大图"><img src="assets/attachment-plan-preview.png" alt="方案卡预览附件" /></button>
                <span class="att-file"><span class="att-ext">MD</span><span class="att-meta"><span class="name">R-11-设计要点.md</span><span class="size">Markdown · 6KB</span></span></span>
              </div>
              <div class="bubble">先看这两份：方案卡预览和设计要点。把 R-11 的团队化改版拆一下，参照账本看看有没有和 T-26 / T-27 重复的地方。</div>
            </div>
            <div class="msg assistant"><div class="msg-role"><b>阿衡</b> · 团队管家 · 12:20</div><div class="bubble">收到。我看过 T-26 / T-27 的账本了：host/engine.js 已有账本与回报改动，所以 pt-1 会标「可能重复，先看账本」；client/styles.js、client/main.jsx 也有任务间重叠，需要你确认「允许重叠」。</div></div>
            <div class="msg assistant"><div class="msg-role"><b>阿衡</b> · 团队管家 · 12:20</div><div class="bubble">拆成 6 条任务，涉及阿构、知微、言溪和我。方案放在「待确认」列；你确认前不会创建任务或派发。</div></div>
            <div class="question-card">
              <div class="q-head">${icon('spark')} 阿衡想确认一件事</div>
              <div class="q-body">评审先用哪套整体方向作为主方案？确认后 T-34 的预览会按你的选择继续细化。</div>
              <div class="q-options">
                <button type="button" class="btn btn-sm ${state.style === 'a' ? 'btn-accent' : 'btn-secondary'}" data-action="question-style" data-style="a">A · 暖石墨工作室</button>
                <button type="button" class="btn btn-sm ${state.style === 'b' ? 'btn-accent' : 'btn-secondary'}" data-action="question-style" data-style="b">B · 编辑部墨水</button>
              </div>
              <div class="hint">问答卡在真实流程中会把回复作为答案送回管家；这里点击只切换审阅风格。</div>
            </div>
          </div>
          ${renderComposer({ rich: true })}
        </section>
      </div>`
  }

  // ------------------------------------------------------------------ plan screen
  function renderPlanScreen() {
    return `${renderTopbar('board')}${renderTabs('board')}
      <div class="focus-header"><span>拆解方案确认 · ${PLAN.id}（宽屏展开审阅视图）</span><span class="light-label">实际位置：管家 dock 内；保留 376px 可用</span><button type="button" class="btn btn-ghost btn-sm" data-action="screen" data-screen="board">${icon('arrowLeft')} 返回任务板</button></div>
      <div class="focus-layout">
        <aside class="context-col" aria-label="方案上下文">
          <div class="kicker">OPENING ALIGNMENT</div><h3 class="display">开工前对齐</h3>
          <div class="context-note">${esc(PLAN.requirementTitle)}</div>
          <div class="mini-row" style="padding:8px 9px">${avatar(MEMBERS.steward, { size: 28 })}<div class="who"><b>阿衡 · 团队管家</b><span>整理方案 ${PLAN.id} · 6 条任务</span></div></div>
          <div class="divider"></div>
          <div class="kicker">团队成员</div>
          <div class="mini-roster">
            ${[MEMBERS.bx1, MEMBERS.bx2, MEMBERS.bx3, MEMBERS.bx4].map(m => `<div class="mini-row">${avatar(m, { size: 24 })}<div class="who"><b>${m.nickname} <span style="font-weight:400;color:var(--cw-text-3);font-size:10px">${m.role}</span></b><span>${esc(m.statusText)}</span></div></div>`).join('')}
          </div>
          <div class="divider"></div>
          <div class="kicker">R-10 · 开工前看账本</div>
          <div class="context-note">「开工前对齐」只在真实匹配到账本 / 历史任务或任务重叠时出现；无匹配时不显示空区块。此处为 <b>占位示意</b>，字段由 T-29 / T-31 最终确定。</div>
          <div class="context-note" style="margin-top:2px">R-7 既有层级全部保留：需求头、方案头、摘要、总览、L1–L4、全部展开/折叠、编辑态、sticky 操作区。</div>
          <span class="grow"></span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="screen" data-screen="chat">${icon('message')} 看管家对话</button>
        </aside>
        <section class="plan-panel paper-scope" aria-label="方案确认卡片">${renderPlanCard()}</section>
      </div>`
  }

  // ------------------------------------------------------------------ roster screen
  function renderMemberCard(m, { featured = false } = {}) {
    const cls = ['member-card']
    if (featured) cls.push('featured')
    cls.push(`is-${m.status}`)
    const statusLine = m.status === 'pending'
      ? `<div class="task-warn accent">${icon('warning')}<div><b>等你确认审批</b> · collab_ask_user · 请确认是否继续派发 T-31</div></div>`
      : m.status === 'blocked'
        ? `<div class="task-warn danger">${icon('block')}<div><b>合并冲突</b> · client/main.jsx 有未合并改动；分支与 worktree 已保留</div></div>`
        : m.status === 'review'
          ? `<div class="task-warn warn">${icon('check')}<div><b>T-30 已交付，等你验收</b> · 改动 host/engine.js · tests/engine.test.js</div></div>`
          : ''
    const queue = m.queue && m.queue.length ? `<div class="queue-line">${icon('clock')} 队列：<span class="mono">${m.queue.join('、')}</span></div>` : ''
    const l = m.ledger
    return `<article class="${cls.join(' ')}" style="--id-color:${m.color}" aria-label="${esc(m.nickname + ' · ' + m.role)}">
      <span class="side-bar"></span>
      <div class="member-top">
        ${avatar(m, { size: featured ? 64 : 56 })}
        <div class="member-identity">
          <div class="member-name-row"><span class="nickname display">${m.nickname}</span><span class="role-title">${m.role}</span><span class="box-id">${m.boxId}</span></div>
          <div class="focus-line">${icon(m.status === 'blocked' ? 'block' : m.status === 'review' ? 'check' : m.status === 'pending' ? 'warning' : 'clock')}<span>${esc(m.focus)}</span></div>
        </div>
        <span class="member-status ${m.status}"><span class="dot"></span>${m.statusText}</span>
      </div>
      <div class="focus-sub">${esc(m.focusSub)}</div>
      ${queue}
      ${statusLine}
      <div class="kv-list">
        <div class="k">职责说明</div><div class="v">${esc(m.responsibilities)}</div>
        <div class="k">负责范围</div><div class="v"><div class="scope-chips">${m.scopes.map(s => `<span class="tag">${esc(s)}</span>`).join('')}</div></div>
        <div class="k">专家</div><div class="v">${esc(m.expert)} <span class="muted">⌄</span></div>
        <div class="k">会话</div><div class="v">${esc(m.sessionTitle)} <span class="mono">(${esc(m.sessionId)})</span> <button type="button" class="link-btn" data-action="roster-action">打开 ${icon('external')}</button></div>
      </div>
      <div class="ledger-box">
        <div class="ledger-head">${icon('ledger')} 交接账本 <span class="meta">更新于 ${l.updatedAt} · 来源 ${esc(l.source)}</span></div>
        <div class="ledger-body">
          <div class="line">${icon('check')}<span><b>${esc(l.latestTask)}</b> — ${esc(l.latestSummary)}</span></div>
          <div class="line">${icon('folder')}<span class="mono">${esc(l.files.join(' · '))}</span></div>
          <div class="line">${icon('message')}<span>未决问题 ${l.openQuestions} · 已知风险 ${l.risks}${m.key === 'bx4' ? ' · 交接：T-34 预览待评审' : ''}</span></div>
        </div>
      </div>
      <div class="permission-row">
        <label class="check"><input type="checkbox" checked /> 允许管家操控（已授权）</label>
        <div class="hint">取消授权后不再向其派发新任务；已在执行的任务不会自动取消，由你决定继续、改派或中止。</div>
        <label class="check"><input type="checkbox" /> AI 控制电脑（未开启）</label>
        <div class="hint">仅对当前协作框会话生效；不持久化，DSH 重启后需重新勾选。</div>
      </div>
      <div class="member-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-action="roster-action">打开会话</button>
        <button type="button" class="btn btn-sm" data-action="roster-action">编辑分工</button>
        <button type="button" class="btn btn-sm" data-action="roster-action">暂停派发</button>
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost btn-danger btn-sm" data-action="roster-action">解绑</button>
      </div>
    </article>`
  }
  function renderStewardCard() {
    const m = MEMBERS.steward
    return `<article class="steward-card" aria-label="阿衡 · 团队管家">
      <div class="member-top">
        ${avatar(m, { size: 56 })}
        <div class="member-identity">
          <div class="member-name-row"><span class="nickname display">${m.nickname}</span><span class="role-title" style="color:var(--cw-id-steward)">${m.role}</span><span class="box-id">STEWARD</span></div>
          <div class="focus-line">${icon('compass')}<span>正在看进度 · 1 项等你确认</span></div>
        </div>
        <span class="member-status idle"><span class="dot"></span>空闲</span>
      </div>
      <div class="focus-sub">统筹拆解、派发与汇报；不代替你验收。</div>
      <div class="kv-list">
        <div class="k">会话</div><div class="v">管家 · DSH插件构建 <span class="mono">(session-dad1892d…)</span> <button type="button" class="link-btn" data-action="roster-action">打开 ${icon('external')}</button></div>
        <div class="k">职责</div><div class="v">先澄清再拆解；按协作框分工派发；跟踪阻塞并如实汇报。</div>
      </div>
      <div class="member-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-action="open-steward">打开管家会话</button>
        <button type="button" class="btn btn-sm" data-action="screen" data-screen="plan">查看方案 PL-10</button>
      </div>
    </article>`
  }
  function renderRosterScreen() {
    const legend = [
      ['idle', '空闲', MEMBERS.bx1, '本轮空闲，可接新任务'],
      ['working', '工作中', MEMBERS.bx1, '正在做 T-27 · 账本接入'],
      ['review', '待验收', MEMBERS.bx2, 'T-30 已交付，等你验收'],
      ['pending', '待确认', MEMBERS.bx3, '等你确认审批 / 回答'],
      ['blocked', '阻塞', MEMBERS.bx4, '合并冲突 / 校验失败'],
      ['paused', '暂停', MEMBERS.bx1, '暂停派发，不接新任务'],
    ]
    return `${renderTopbar('boxes')}${renderTabs('boxes')}
      <div class="page">
        <div class="page-head">
          <div class="page-title-block">
            <div class="page-kicker">TEAM · 团队名册</div>
            <h1 class="page-title display">团队 <span style="font-weight:400;font-size:12px;color:var(--cw-text-3);letter-spacing:0">· 协作框（4）</span></h1>
            <div class="page-sub">会话必须先由用户用 DSH 原生功能在工程工作区创建；插件不提供代建会话入口。授权默认全部不勾选，需逐框勾选「允许管家操控」。</div>
          </div>
          <div class="page-actions"><button type="button" class="btn btn-inverse" data-action="roster-action">${icon('plus')} 新增协作框（绑定已有会话）</button></div>
        </div>
        <div class="team-head">
          ${avatar(MEMBERS.steward, { size: 48 })}
          <div class="who"><div><span class="name display">阿衡</span> <span class="role">团队管家</span></div><div class="sub">统筹 4 位协作框 · 原生会话 session-dad1892d… · 身份由团队名册自动派生（v1）</div></div>
          <div class="meta"><span class="stat-chip">团队 4 位</span><span class="stat-chip accent">待你确认 1</span><button type="button" class="btn btn-sm" data-action="open-steward">打开管家会话</button></div>
        </div>
        <div class="bento">
          ${renderMemberCard(MEMBERS.bx3, { featured: true })}
          ${renderMemberCard(MEMBERS.bx1)}
          ${renderMemberCard(MEMBERS.bx2)}
          ${renderMemberCard(MEMBERS.bx4)}
          ${renderStewardCard()}
        </div>
        <div class="state-legend" aria-label="状态语言示例">
          <div class="legend-head">${icon('spark')} 状态语言 <span class="hint">设计规范示例（实际成员状态以上方卡片为准；不靠颜色单独传意）</span></div>
          <div class="legend-grid">
            ${legend.map(([key, label, m, copy]) => `<div class="legend-item">${avatar(m, { size: 28, status: key })}<div class="lg-top"><span class="lg-name">${label}</span></div><div class="lg-copy">${copy}</div></div>`).join('')}
          </div>
        </div>
        <div class="hint" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span>已解绑（0） · 解绑不会删除原会话；仅当该协作框没有未结束任务时可解绑。</span><span class="grow"></span><span class="light-label">R-10 账本摘要为只读展示（box.ledger，T-26）</span></div>
      </div>`
  }

  // ------------------------------------------------------------------ settings screen
  function settingsNavItems() {
    return [
      ['team', '团队与身份', 'compass'],
      ['steward', '管家', 'message'],
      ['rules', '运行规则', 'sliders'],
      ['vcs', '版本与分支', 'folder'],
      ['board', '看板', 'grid'],
      ['milestones', '里程碑', 'flag'],
      ['ops', '导出与工程操作', 'download'],
    ]
  }
  function settingField(label, key, type = 'text', extra = '') {
    const val = state.settings[key] ?? ''
    return `<div class="field"><label>${label}</label><input class="input" type="${type}" data-setting="${key}" value="${esc(val)}" ${extra} /></div>`
  }
  function identityPill(m) {
    return `<span class="identity-pill">${avatar(m, { size: 28, dot: false, ring: false })}<span><b>${m.nickname}</b> <span class="role">${m.role}</span></span></span>`
  }
  function renderSettingsSection(key) {
    const s = state.settings
    if (key === 'team') {
      return `<div class="page-title-block" style="margin-bottom:2px"><div class="page-kicker">PROJECT SETTINGS</div><h1 class="page-title display">团队与身份</h1><div class="page-sub">身份由工作台根据协作框与管家自动派生；昵称、称号、头像风格自定义为后续可选能力（不在本次静态预览中假装可编辑）。</div></div>
        <section class="section-card"><div class="section-head"><div><div class="t">团队名册</div><div class="sub">T-33 默认身份示例；头像在预览工具条可切换「工牌肖像 / 角色印章」。</div></div></div><div class="identity-strip">${identityPill(MEMBERS.steward)}${[MEMBERS.bx1, MEMBERS.bx2, MEMBERS.bx3, MEMBERS.bx4].map(identityPill).join('')}</div><div class="hint">v1 默认身份无需新增持久化数据；可编辑身份（box.identity / steward identity）的数据模型、API 与归属见 T-33 设计文档 §6.4，待评审后另立任务。</div><div class="save-row"><button type="button" class="btn btn-secondary btn-sm" data-action="screen" data-screen="roster">查看团队名册 ${icon('arrowRight')}</button></div></section>
        <section class="section-card"><div class="section-head"><div><div class="t">头像风格备选</div><div class="sub">两套内联 SVG 头像，共用状态外环；可在顶部审阅工具条独立切换对比。</div></div></div>
          <div class="form-grid">
            <div class="subcard"><div class="subcard-title">A · 工牌肖像（主推，方向 A 默认）</div><div class="identity-strip" style="margin-top:6px">${avatar(MEMBERS.steward, { size: 40, dot: false })}${avatar(MEMBERS.bx1, { size: 40, dot: false })}${avatar(MEMBERS.bx2, { size: 40, dot: false })}${avatar(MEMBERS.bx3, { size: 40, dot: false })}${avatar(MEMBERS.bx4, { size: 40, dot: false })}</div><div class="hint" style="margin-top:7px">几何半身像 + 角色徽章 + 首字；20–64px 可辨；离线 SVG。</div></div>
            <div class="subcard"><div class="subcard-title">B · 角色印章（方向 B 默认）</div><div class="identity-strip" style="margin-top:6px">${[MEMBERS.steward, MEMBERS.bx1, MEMBERS.bx2, MEMBERS.bx3, MEMBERS.bx4].map(m => avatar(m, { size: 40, dot: false, avatarStyle: 'stamp' })).join('')}</div><div class="hint" style="margin-top:7px">套色印章 + 角色符号 + 首字；编辑感更强，需与称号同时出现。</div></div>
          </div>
          <div class="hint">切换顶部审阅工具条的「整体 / 头像」可实时对比两套风格；方案 B 默认把对话与方案卡换成暖纸面。</div>
        </section>`
    }
    if (key === 'steward') {
      const models = [['deepseek-official::deepseek-flash', 'deepseek-official / DeepSeek Flash'], ['deepseek-official::deepseek-reasoner', 'deepseek-official / DeepSeek Reasoner']]
      return `<div class="page-title-block"><div class="page-kicker">PROJECT SETTINGS</div><h1 class="page-title display">工程设置</h1></div>
        <section class="section-card">
          <div class="section-head"><div><div class="t">管家</div><div class="sub">每个工程有且仅有一个管家；默认只挂协作工具，不含文件写入工具。</div></div></div>
          <div class="identity-pill" style="align-self:flex-start">${avatar(MEMBERS.steward, { size: 32 })}<span><b>阿衡</b> <span class="role">团队管家</span></span></div>
          <div class="form-grid">
            <div class="field"><label>管家模型</label><select class="select" data-setting="model">${models.map(([v, l]) => `<option value="${v}" ${s.model === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field"><label>权限预设</label><select class="select" data-setting="permission"><option value="workspace-write" ${s.permission === 'workspace-write' ? 'selected' : ''}>工作区写入</option><option value="" ${s.permission === '' ? 'selected' : ''}>跟随 DSH 默认</option></select></div>
          </div>
          <div class="field"><label>管家人设（工程专属补充，追加在内置人设之后）</label><textarea class="textarea" rows="3" data-setting="persona">${esc(s.persona)}</textarea></div>
          <div class="subcard"><label class="check"><input type="checkbox" data-action="toggle-write" ${s.canWrite ? 'checked' : ''} /> 允许管家直接写工程文件（默认关闭；风险变更留痕）</label><div class="hint">开启后管家工具将获得直接写入工程目录文件的能力（仅限工程目录内），每次写入都会记录审计事件；预览中点击会先弹出风险确认。</div></div>
          <div class="save-row"><button type="button" class="btn btn-inverse btn-sm" data-action="save-settings">保存管家配置</button><span class="grow"></span><select class="select" style="max-width:210px" aria-label="选择工作区内已有会话"><option>选择工作区内已有会话…</option><option>新会话 · DSH插件构建</option></select><button type="button" class="btn btn-sm" data-action="roster-action">更换管家会话</button><button type="button" class="btn btn-sm" data-action="roster-action">重建管家会话</button></div>
          <div class="hint">管家会话：<span class="mono">session-dad1892d-131e-4330-9d24-3fd8f3094aa1</span>（原生侧边栏可见；更换/重建保留原会话，不删除历史）。</div>
        </section>`
    }
    if (key === 'rules') {
      return `<div class="page-title-block"><div class="page-kicker">PROJECT SETTINGS</div><h1 class="page-title display">工程设置</h1></div>
        <section class="section-card">
          <div class="section-head"><div><div class="t">运行规则</div><div class="sub">闸门 1（拆解确认）始终人工；闸门 2（开工确认）按下方选择；闸门 3（验收确认）默认人工，仅当自动审批开启时由系统按既有验收流程自动通过。</div></div></div>
          <div class="subcard">
            <div class="subcard-title">开工与验收</div>
            <div class="field"><label>开工确认（闸门 2）</label>
              <div class="radio-row">
                <label class="check"><input type="radio" name="gate2" data-setting="gateMode" value="batch" ${s.gateMode === 'batch' ? 'checked' : ''} />按需求批次确认一次（默认）</label>
                <label class="check"><input type="radio" name="gate2" data-setting="gateMode" value="task" ${s.gateMode === 'task' ? 'checked' : ''} />逐任务确认</label>
                <label class="check"><input type="radio" name="gate2" data-setting="gateMode" value="off" ${s.gateMode === 'off' ? 'checked' : ''} />关闭（确认拆解后自动派发）</label>
              </div>
            </div>
            <div class="switch-row">
              <button type="button" class="switch ${state.autoApprove ? 'on' : ''}" data-action="toggle-auto" role="switch" aria-checked="${state.autoApprove}" aria-label="自动通过任务验收（自动审批）"></button>
              <div class="switch-copy">
                <div class="title-line">自动通过任务验收（自动审批） <span class="tag ${state.autoApprove ? 'accent' : ''}">${state.autoApprove ? '已开启' : '默认关闭'}</span></div>
                <div class="desc">默认关闭。开启后，本工程的待验收任务将自动通过验收（等价于你点击「通过验收」）：仍会执行校验命令、合并回集成分支并按 PR 策略创建 PR；校验或合并失败时照常转为阻塞。仅对待验收任务生效，不会自动确认拆解方案、不会改变需求关闭规则或协作框授权与分工。开启后立即处理当前工程的待验收任务；关闭后立即停止自动验收（已在执行的一次不回收）。</div>
              </div>
            </div>
            <div class="hint" style="border-top:1px dashed var(--cw-line);padding-top:7px">开启前会弹出二次确认（预览中可点击开关体验：确认后顶栏「自动验收」状态与开关同步变化）。</div>
          </div>
          <div class="subcard">
            <div class="subcard-title">调度与重试</div>
            <div class="form-grid three">
              <div class="field"><label>失败重试上限（次）</label><input class="input" type="number" min="0" max="20" data-setting="retryMax" value="${esc(s.retryMax)}" /></div>
              <div class="field"><label>巡检间隔（秒）</label><input class="input" type="number" min="5" max="3600" data-setting="patrolSec" value="${esc(s.patrolSec)}" /></div>
              <div class="field"><label>停滞阈值（分钟）</label><input class="input" type="number" min="1" max="1440" data-setting="stallMin" value="${esc(s.stallMin)}" /></div>
              <div class="field"><label>最大并行任务数（0 = 不限）</label><input class="input" type="number" min="0" max="100" data-setting="parallelMax" value="${esc(s.parallelMax)}" /></div>
              <div class="field"><label>调度排序</label><select class="select" data-setting="sortBy"><option value="priority" ${s.sortBy === 'priority' ? 'selected' : ''}>优先级 → 截止时间 → 创建时间</option><option value="deadline" ${s.sortBy === 'deadline' ? 'selected' : ''}>截止时间 → 优先级 → 创建时间</option></select></div>
            </div>
          </div>
          <div class="save-row"><button type="button" class="btn btn-inverse btn-sm" data-action="save-settings">保存闸门与调度</button><span class="hint">预览中保存只会显示确认 toast，不写任何数据。</span></div>
        </section>`
    }
    if (key === 'vcs') {
      return `<div class="page-title-block"><div class="page-kicker">PROJECT SETTINGS</div><h1 class="page-title display">工程设置</h1></div>
        <section class="section-card">
          <div class="section-head"><div><div class="t">版本与分支</div><div class="sub">仓库根目录：<span class="mono">D:/DSH work/plugin creat/dsh-collab-workbench</span>；任务 worktree 默认存放在 DSH_HOME/worktrees/&lt;projectId&gt;/&lt;taskId&gt;-&lt;slug&gt;，集成分支使用独立 worktree，不碰主工作区。</div></div></div>
          <label class="check"><input type="checkbox" data-setting="vcsEnabled" ${s.vcsEnabled ? 'checked' : ''} /> 启用版本管理（worktree / 分支 / 合并 / PR）</label>
          <div class="form-grid">
            <div class="field"><label>集成分支</label><input class="input" data-setting="integrationBranch" value="${esc(s.integrationBranch)}" /></div>
            <div class="field"><label>PR 策略</label><select class="select" data-setting="prStrategy"><option value="perRequirement" ${s.prStrategy === 'perRequirement' ? 'selected' : ''}>按需求提 PR（默认，从集成分支到目标分支）</option><option value="perTask" ${s.prStrategy === 'perTask' ? 'selected' : ''}>按任务提 PR（任务分支到目标分支）</option><option value="none" ${s.prStrategy === 'none' ? 'selected' : ''}>不提 PR</option></select></div>
            <div class="field"><label>PR 目标分支（留空 = 仓库默认分支）</label><input class="input" data-setting="prTarget" value="${esc(s.prTarget)}" placeholder="例如 main" /></div>
            <div class="field"><label>worktree 清理策略（只清理 worktree，不删除分支）</label><select class="select" data-setting="worktreeCleanup"><option value="keep" ${s.worktreeCleanup === 'keep' ? 'selected' : ''}>保留（默认）</option><option value="onComplete" ${s.worktreeCleanup === 'onComplete' ? 'selected' : ''}>完成后清理</option><option value="onCancel" ${s.worktreeCleanup === 'onCancel' ? 'selected' : ''}>取消后清理</option></select></div>
            <div class="field"><label>worktree 存放目录（留空 = DSH_HOME/worktrees/&lt;projectId&gt;）</label><input class="input" data-setting="worktreeBaseDir" value="${esc(s.worktreeBaseDir)}" /></div>
          </div>
          <div class="field"><label>合并前校验命令（在任务 worktree 中执行，留空 = 不校验；失败则阻塞并保留分支）</label><textarea class="textarea" rows="2" data-setting="verifyCommand">${esc(s.verifyCommand)}</textarea></div>
          <div class="save-row"><button type="button" class="btn btn-inverse btn-sm" data-action="save-settings">保存版本配置</button></div>
          <div class="hint">禁止强制推送、禁止丢弃未合并提交；合并冲突或校验失败时任务转为阻塞并升级提醒。PR 创建依赖 GitHub CLI（gh）与 origin 远端，不可用时保留分支并记录失败提示。</div>
        </section>`
    }
    if (key === 'board') {
      const cols = [['draft', '待确认'], ['todo', '待办 / 就绪'], ['running', '执行中'], ['review', '待验收'], ['done', '已完成'], ['blocked', '阻塞 / 失败']]
      return `<div class="page-title-block"><div class="page-kicker">PROJECT SETTINGS</div><h1 class="page-title display">工程设置</h1></div>
        <section class="section-card"><div class="section-head"><div><div class="t">看板列显示</div><div class="sub">隐藏的列仍保留数据与入口，可在本页重新显示；排序规则在「运行规则 → 调度与重试」中设置。</div></div></div><div class="radio-row">${cols.map(([key, label]) => `<label class="check"><input type="checkbox" ${s.hiddenColumns?.[key] ? '' : 'checked'} data-col="${key}" /> 显示「${label}」</label>`).join('')}</div></section>`
    }
    if (key === 'milestones') {
      return `<div class="page-title-block"><div class="page-kicker">PROJECT SETTINGS</div><h1 class="page-title display">工程设置</h1></div>
        <section class="section-card"><div class="section-head"><div><div class="t">里程碑</div><div class="sub">任务可以关联里程碑；截止视图按里程碑分组展示。</div></div></div>
          <div class="milestone-row"><span class="tag">MS-1</span><b>v0.3 · 账本与上下文对齐</b><span class="hint">R-10 账本、回报、重叠校验</span><span class="grow"></span><span class="hint">截止 2026-12-31</span><button type="button" class="btn btn-sm" data-action="roster-action">编辑</button><button type="button" class="btn btn-danger btn-sm" data-action="roster-action">删除</button></div>
          <div class="milestone-row"><span class="tag">MS-2</span><b>v0.4 · 团队化 UI 评审与落地</b><span class="hint">R-11 设计、预览与实施</span><span class="grow"></span><span class="hint">截止 2026-12-31</span><button type="button" class="btn btn-sm" data-action="roster-action">编辑</button><button type="button" class="btn btn-danger btn-sm" data-action="roster-action">删除</button></div>
          <div class="save-row"><button type="button" class="btn btn-secondary btn-sm" data-action="roster-action">${icon('plus')} 新增里程碑</button></div>
        </section>`
    }
    return `<div class="page-title-block"><div class="page-kicker">PROJECT SETTINGS</div><h1 class="page-title display">工程设置</h1></div>
      <section class="section-card"><div class="section-head"><div><div class="t">导出与工程操作</div><div class="sub">归档仅隐藏工程，不删除数据；删除只移除插件侧数据（工程、任务、协作框绑定、配置、记录），不会删除工作区文件或 DSH 会话。</div></div></div>
        <div class="save-row"><button type="button" class="btn btn-secondary btn-sm" data-action="save-settings">${icon('download')} 导出任务清单与验收记录（Markdown）</button><button type="button" class="btn btn-secondary btn-sm" data-action="save-settings">${icon('download')} 导出 JSON</button><span class="grow"></span><button type="button" class="btn btn-sm" data-action="roster-action">${icon('archive')} 归档工程</button></div>
      </section>
      <section class="section-card danger-zone"><div class="section-head"><div><div class="t">删除工程（仅插件数据）</div><div class="sub">此操作不可恢复，需要二次确认。删除不会删除工作区文件，也不会删除 DSH 会话。</div></div></div><div class="save-row"><button type="button" class="btn btn-danger btn-sm" data-action="roster-action">${icon('trash')} 删除工程</button></div></section>`
  }
  function renderSettingsScreen() {
    const labels = { team: '团队与身份', steward: '管家', rules: '运行规则', vcs: '版本与分支', board: '看板', milestones: '里程碑', ops: '导出与工程操作' }
    return `${renderTopbar('settings')}${renderTabs('settings')}
      <div class="settings-layout">
        <aside class="settings-nav" aria-label="工程设置分区">
          <div class="nav-kicker">工程设置</div>
          ${settingsNavItems().map(([key, label, ic]) => `<button type="button" class="nav-item${state.settingsSection === key ? ' active' : ''}" data-action="settings-nav" data-value="${key}">${icon(ic)} ${label}</button>`).join('')}
        </aside>
        <main class="settings-main">
          <div class="settings-main-inner">
            <div class="legend-head" style="font-size:11px;color:var(--cw-text-3);font-weight:400"><span>${labels[state.settingsSection]}${state.settingsSection === 'rules' ? ' · 自动审批开关（R-6）' : state.settingsSection === 'team' ? ' · 只读身份' : ''}</span><span class="hint">当前分区：${labels[state.settingsSection]} · 点击左侧切换全部设置入口</span></div>
            ${renderSettingsSection(state.settingsSection)}
          </div>
        </main>
      </div>`
  }

  // ------------------------------------------------------------------ modal / toast / overlay / lightbox
  function renderModal() {
    if (!state.modal) return ''
    const m = state.modal
    const buttons = m.kind === 'auto-approve'
      ? `<button type="button" class="btn btn-ghost btn-sm" data-action="modal-close">取消</button><button type="button" class="btn btn-accent btn-sm" data-action="modal-confirm">开启自动审批</button>`
      : m.kind === 'write-files'
        ? `<button type="button" class="btn btn-ghost btn-sm" data-action="modal-close">取消</button><button type="button" class="btn btn-danger btn-sm" data-action="modal-confirm">开启并保存</button>`
        : `<button type="button" class="btn btn-accent btn-sm" data-action="modal-close">知道了</button>`
    return `<div class="cw-modal-scrim" role="dialog" aria-modal="true"><div class="cw-modal-card"><div class="cw-modal-head">${esc(m.title)}<button type="button" class="icon-btn" data-action="modal-close" aria-label="关闭">${icon('close')}</button></div><div class="cw-modal-body">${esc(m.body)}</div><div class="cw-modal-actions">${buttons}</div></div></div>`
  }
  function renderOverlay() {
    if (!state.overlay) return ''
    return `<div class="cw-global-overlay" role="region" aria-label="全局待确认提醒预览"><div class="cw-overlay-card"><div class="ov-head">${avatar(MEMBERS.bx3, { size: 24, dot: false, ring: false })} 言溪 · 对话设计师 等你确认审批</div><div class="ov-copy"><span class="mono">collab_ask_user</span> · 需要你确认是否继续派发 T-31；在工作台外也可见，点击打开原生会话确认。</div><div class="ov-actions"><button type="button" class="btn btn-accent btn-sm" data-action="go-confirm">去确认</button><button type="button" class="btn btn-ghost btn-sm" data-action="toast-ack">知道了</button></div></div></div>`
  }
  function render() {
    document.documentElement.dataset.style = state.style
    document.body.classList.toggle('chrome-off', !state.chrome)
    const review = state.chrome ? renderReviewBar() : ''
    let app = ''
    if (state.screen === 'board') app = `${renderTopbar('board')}${renderTabs('board')}${renderPendingCallout()}${renderTeamStrip()}${renderFilters()}<div class="board-wrap"><div class="board-main">${renderBoardColumns()}</div>${state.dockOpen ? renderBoardDock() : `<div class="collapse-rail"><button type="button" class="btn btn-ghost btn-sm" data-action="toggle-dock" title="展开管家">⟩ 展开管家</button></div>`}</div>`
    else if (state.screen === 'chat') app = renderChatScreen()
    else if (state.screen === 'plan') app = renderPlanScreen()
    else if (state.screen === 'roster') app = renderRosterScreen()
    else app = renderSettingsScreen()
    document.getElementById('reviewBar').innerHTML = review
    document.getElementById('app').innerHTML = `<div class="cw-root" data-style="${state.style}">${app}${renderOverlay()}${state.toast ? `<div class="toast ${state.toast.kind || ''}" role="status">${esc(state.toast.text)}</div>` : ''}${renderModal()}${state.lightbox ? `<div class="cw-lightbox" data-action="lightbox-close" role="dialog" aria-label="图片预览"><img src="${esc(state.lightbox.src)}" alt="${esc(state.lightbox.name || '附件预览')}" /></div>` : ''}</div>`
  }

  // ------------------------------------------------------------------ events
  function setStyle(value) {
    state.style = value === 'b' ? 'b' : 'a'
    render()
  }
  function openModal(kind, payload = {}) {
    if (kind === 'auto-approve') state.modal = { kind, title: '开启自动审批', body: '开启后，本工程当前所有待验收任务将立即自动通过验收（等价于你点击「通过验收」）；之后协作框回报完成进入待验收的任务也会自动验收。校验命令与合并仍照常执行，失败会阻塞并保留分支/worktree；拆解方案确认、需求关闭规则、协作框授权与分工不变。' }
    else if (kind === 'write-files') state.modal = { kind, title: '开启「管家可直接写工程文件」', body: '风险提示：开启后管家工具将获得直接写入工程目录文件的能力（仅限工程目录内），每次写入都会记录审计事件。默认关闭，仅在明确需要时开启。' }
    else if (kind === 'go-confirm') state.modal = { kind, title: '去确认 · 打开 DSH 原生会话', body: '将打开协作框「言溪（BX-3）」的 DSH 原生会话，在审批卡片中允许或拒绝。\n\n本页面是静态预览：不会真实跳转，也不会修改任何任务或会话。' + (payload.detail ? '\n\n' + payload.detail : '') }
    else if (kind === 'overlap') state.modal = { kind, title: '需要确认的重叠', body: '检测到需要勾选「允许重叠」的重叠项。请在方案卡的「开工前对齐」区勾选后才可「确认并开始」。\n\n本页面为静态预览，不会写入真实数据。' }
    else if (kind === 'task') state.modal = { kind, title: payload.title || '任务详情', body: payload.body || '' }
    else state.modal = { kind: 'info', title: payload.title || '提示', body: payload.body || '' }
  }
  document.addEventListener('click', event => {
    const target = event.target.closest('[data-action]')
    if (!target) return
    const action = target.dataset.action
    if (action === 'screen') { state.screen = target.dataset.screen; state.moreMenu = false; state.lightbox = null; state.modal = null; render(); return }
    if (action === 'tab') { state.screen = target.dataset.screen; render(); return }
    if (action === 'style') { setStyle(target.dataset.value); return }
    if (action === 'avatar') { state.avatarMode = target.dataset.value; render(); return }
    if (action === 'settings-nav') { state.settingsSection = target.dataset.value; render(); return }
    if (action === 'toggle-overlay') { state.overlay = !state.overlay; render(); return }
    if (action === 'toggle-more') { state.moreMenu = !state.moreMenu; render(); return }
    if (action === 'toggle-filters') { state.moreFilters = !state.moreFilters; render(); return }
    if (action === 'board-view') { state.boardView = target.dataset.view; render(); return }
    if (action === 'toggle-dock') { state.dockOpen = !state.dockOpen; render(); return }
    if (action === 'toggle-auto') {
      if (state.autoApprove) { state.autoApprove = false; state.settings.autoApprove = false; showToast('已关闭自动审批（预览演示）'); }
      else { openModal('auto-approve'); render() }
      return
    }
    if (action === 'modal-confirm') {
      const kind = state.modal?.kind
      if (kind === 'auto-approve') { state.autoApprove = true; state.settings.autoApprove = true; state.modal = null; render(); showToast('已开启自动审批（预览演示，未写任何数据）'); return }
      if (kind === 'write-files') { state.settings.canWrite = true; state.modal = null; render(); showToast('已开启「管家可直接写工程文件」（预览演示）'); return }
      state.modal = null; render(); return
    }
    if (action === 'modal-close') { state.modal = null; render(); return }
    if (action === 'go-confirm') { openModal('go-confirm'); render(); return }
    if (action === 'toast-ack' || action === 'ack-alert') { showToast('已确认（预览演示）'); return }
    if (action === 'refresh' || action === 'clear-filters') { state.moreMenu = false; state.moreFilters = false; render(); showToast(action === 'refresh' ? '已刷新预览状态' : '已清空筛选'); return }
    if (action === 'new-project' || action === 'new-task' || action === 'add-file' || action === 'slot' || action === 'ask-progress' || action === 'open-native' || action === 'open-steward' || action === 'roster-action' || action === 'attach-remove' || action === 'save-settings' || action === 'task-open' || action === 'go-accept') {
      const notes = {
        'new-project': '新建工程（预览演示：真实功能保留入口）',
        'new-task': '新建任务（预览演示：真实功能保留入口）',
        'add-file': '添加文件 / 拖拽 / 粘贴（预览演示：真实附件入口保留）',
        slot: '提示词扩展位：由 BX-2 / BX-3 提供（预览占位）',
        'ask-progress': '询问进度（预览演示）',
        'open-native': '将打开 DSH 原生会话（静态预览不跳转）',
        'open-steward': '将打开管家会话（静态预览不跳转）',
        'roster-action': '协作框动作（预览演示：真实功能保留入口）',
        'attach-remove': '移除待发送附件（预览演示）',
        'save-settings': '设置已保存（预览演示，不写任何数据）',
        'task-open': '任务详情（预览演示：真实详情入口保留）',
        'go-accept': '通过验收 / 打回（预览演示：真实验收流程保留）',
      }
      showToast(notes[action] || '预览演示'); return
    }
    if (action === 'toggle-write') {
      if (state.settings.canWrite) { state.settings.canWrite = false; showToast('已关闭「管家可直接写工程文件」'); render() }
      else { openModal('write-files'); render() }
      return
    }
    if (action === 'question-style') { setStyle(target.dataset.style); showToast('已切换审阅风格：' + (target.dataset.style === 'b' ? 'B · 编辑部墨水' : 'A · 暖石墨工作室')); return }
    if (action === 'lightbox') { state.lightbox = { src: target.dataset.src, name: target.dataset.name }; render(); return }
    if (action === 'lightbox-close') { state.lightbox = null; render(); return }
    if (action === 'plan-edit') { state.planView = 'edit'; render(); return }
    if (action === 'plan-done-edit') { state.planView = 'overview'; render(); return }
    if (action === 'plan-desc') { const k = target.dataset.key; state.expanded[k] = { ...(state.expanded[k] || {}), description: !state.expanded[k]?.description }; render(); return }
    if (action === 'plan-criteria') { const k = target.dataset.key; state.expanded[k] = { ...(state.expanded[k] || {}), criteria: !state.expanded[k]?.criteria }; render(); return }
    if (action === 'plan-expand-all') {
      if (allExpanded()) state.expanded = {}
      else { state.expanded = {}; state.planTasks.forEach(t => { state.expanded[t.key] = { description: true, criteria: true } }) }
      render(); return
    }
    if (action === 'plan-add-task') {
      const nums = state.planTasks.map(t => Number(String(t.key).replace(/^pt-/, '')) || 0)
      const key = `pt-${Math.max(0, ...nums) + 1}`
      state.planTasks.push({ key, title: '', description: '', criteria: [], boxId: 'BX-4', priority: 'P1', tags: [], deadline: '', milestone: 'v0.4', dependsOn: [], touches: [] })
      render(); return
    }
    if (action === 'plan-remove-task') { const i = Number(target.dataset.index); state.planTasks.splice(i, 1); state.planTasks.forEach(t => { t.dependsOn = (t.dependsOn || []).filter(k => state.planTasks.some(x => x.key === k)) }); render(); return }
    if (action === 'plan-save') {
      const bad = state.planTasks.find(t => !t.title.trim() || !(t.criteria || []).length)
      if (bad) { showToast(`请补全 ${bad.key} 的标题与至少 1 条验收标准`, 'error'); return }
      state.planSummary = state.planSummary.trim(); state.planView = 'overview'; PLAN.tasks = JSON.parse(JSON.stringify(state.planTasks)); render(); showToast('方案已保存（预览演示）'); return
    }
    if (action === 'plan-confirm') {
      if (requiresOverlapAck() && !state.allowOverlap) { showToast('请先勾选「允许重叠」', 'error'); return }
      showToast('已确认并开始（预览演示：正式环境会创建任务并按规则派发）'); return
    }
    if (action === 'plan-discard') { showToast('已放弃方案（预览演示）'); return }
  })
  document.addEventListener('change', event => {
    const el = event.target
    if (el.matches('[data-action="toggle-overlap"]')) { state.allowOverlap = el.checked; render(); return }
    if (el.matches('[data-plan-dep]')) {
      const t = state.planTasks[Number(el.dataset.index)]; if (!t) return
      const dep = el.dataset.dep; const set = new Set(t.dependsOn || [])
      if (el.checked) set.add(dep); else set.delete(dep)
      t.dependsOn = [...set]; return
    }
    if (el.matches('[data-plan-field]')) {
      const t = state.planTasks[Number(el.dataset.index)]; if (!t) return
      const f = el.dataset.planField
      if (f === 'criteria') t.criteria = el.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      else if (f === 'tags') t.tags = el.value.split(/[,，]/).map(s => s.trim()).filter(Boolean)
      else t[f] = el.value
      return
    }
    if (el.matches('[data-setting]')) {
      const key = el.dataset.setting
      state.settings[key] = el.type === 'checkbox' ? el.checked : el.value
      if (key === 'gateMode' || key === 'sortBy') state.settings[key] = el.value
      return
    }
    if (el.matches('[data-col]')) { state.settings.hiddenColumns[el.dataset.col] = !el.checked; return }
  })
  document.addEventListener('input', event => {
    const el = event.target
    if (el.matches('[data-plan-summary]')) { state.planSummary = el.value; return }
    if (el.matches('[data-plan-field]')) {
      const t = state.planTasks[Number(el.dataset.index)]; if (!t) return
      const f = el.dataset.planField
      if (f === 'criteria') t.criteria = el.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      else if (f === 'tags') t.tags = el.value.split(/[,，]/).map(s => s.trim()).filter(Boolean)
      else t[f] = el.value
      return
    }
    if (el.matches('[data-setting]')) { state.settings[el.dataset.setting] = el.value; return }
  })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (state.lightbox) { state.lightbox = null; render() }
      else if (state.modal) { state.modal = null; render() }
      else if (state.moreMenu) { state.moreMenu = false; render() }
    }
  })

  try {
    render()
  } catch (error) {
    console.error('[R-11 preview] render failed', error)
    document.getElementById('app').innerHTML = `<pre style="margin:24px;padding:18px;white-space:pre-wrap;color:#ffb4a8;background:#15171c;border:1px solid #5a2c24;border-radius:10px;font:12px/1.6 ui-monospace,Consolas,monospace">预览渲染错误：\n${esc(error && error.stack ? error.stack : error)}</pre>`
  }
})()
