# 里程碑开始时间与全面自主 UI（设置/视图/自动标记/停止自主）— T-51 实现与记录

> 工程：DSH插件构建 · 协作框：BX-4「DSH多工程AI协作工作台-UI设计」· 任务：T-51（attempt 1）
> 依赖：T-50 已落地里程碑 `startAt` / 自主状态 / `autonomyAudit` / 自动标记 / `stopMilestoneAutonomy` 与 `approval/request` 放行（契约见 `docs/里程碑开始时间与全面自主-T50-实现与验证记录.md` §2）
> 当前 HEAD：`3ea4190`；本任务改动未 commit；未触碰 `state.json`、真实 DSH 或正式任务/审批。

---

## 1. 结论

在 A「暖石墨工作室」风格下，为 T-50 的里程碑开始时间调度与全面自主补齐可见可操作界面：

1. **工程设置 → 里程碑新增/编辑**（`MilestoneModal`）：新增可选「开始时间（本地时区）」`input[type=datetime-local]`（`step=60`，分钟精度），可从快照回填；保存时 `saveMilestone` 传 `startAt`（空 → `null` 清除）；有值时可点「清除开始时间」清空输入后再保存；已有开始时间的里程碑显示状态 chip（`自主进行中` / `计划开始` / `自主已停止`）、`开始 YYYY-MM-DD HH:mm`、「停止自主」按钮（仅到点或计划中可点；立即调用 `stopMilestoneAutonomy`，保留开始时间）及完整说明（本地墙上时间、未到不派发、到点自动确认/开工/验收/回答/审批与重叠放行；清除=恢复无时间门/无自主；停止=保留时间但停止后续自动推进、回到人工确认；已发生操作与记录不撤销）。其余字段（名称/说明/截止日）与排序规则未改。
2. **T-47 里程碑 / 截止视图**：里程碑头保留原折叠/展开按钮（`.cw-time-section-head`），同一行新增开始信息与操作：有 `startAt` 时显示状态 chip + `开始 YYYY-MM-DD HH:mm`；`disabled`（未设置开始时间）**不渲染空占位**，只显示「设置开始」入口；每个里程碑提供「编辑开始 / 设置开始」按钮（打开 `MilestoneModal`），到点或计划中可点「停止自主」，有开始时间可点「清除开始」；未归属里程碑不带这些操作。状态来自 T-50 快照 `autonomyStatus/Active/Reached`，缺失时用本地墙上时间兜底（仅旧数据/预览 fixture）。
3. **任务卡 / 任务详情**：
   - 任务卡：属于有开始时间里程碑的任务显示 `自主中`（active）/ `计划开始 MM-DD HH:mm`（scheduled）/ `自主已停`（stopped）tag（无开始时间不显示）；任务有 `feedbackAuto`/`autonomyNeedsInputAutoAnswers` 显示「自动回复」；任务有 `autonomyAudit` 条目显示「自动 N」（title 指向任务详情的自动审计）；既有 `自动验收` tag 保留。
   - 任务详情：新增「自主与自动操作」区块：里程碑/开始/状态 chip；自动回复次数；可展开的 `<details>`「自动操作记录 N 条（点击展开审计）」，渲染 T-50 审计条目（动作、任务/方案、时间、里程碑、basis、审批工具/原因）；并按状态给出说明（全面自主进行中 / 计划开始未到不派发 / 已停止回到人工确认）；无开始时间/无审计时区块不渲染（不出现空占位）。
4. **方案卡与自动确认**：`planAutonomyScope(project, plan)` 按 T-50 口径（方案任务 `milestone` 名称匹配 active 里程碑）在 `PlanEditor`（方案头下）与看板方案卡（`PlanSummary` 上方）显示：全部任务在 active 自主范围 → `全部任务属于已开始的自主里程碑：到点将自动确认分工方案（重叠/重复提示自动放行）`；部分匹配 → `N/M 项任务属于已开始的自主里程碑：混合方案仍需人工确认`；无匹配不显示。已自动确认/放行的方案记录通过「自动操作记录」面板（`plan_confirmed` / `overlap_acknowledged` / `steward_question_auto_answered`）可查。
5. **当前自主里程碑状态/列表**（`AutonomyPanel`，任务板顶部，看板/时间视图均可见）：汇总 `N 个自主进行中 / 计划开始 N / 已停止 N`；逐条列出有开始时间/停止/自主状态的里程碑：状态 chip、名称、开始时间、状态说明、操作（编辑开始 / 停止自主 / 清除开始）；顶部「自动操作记录 N 展开/收起」按钮展开可审计列表。审计动作标签覆盖 T-50 全部 10 种：`自动确认分工方案`、`自动放行重叠提示`、`自动确认开工`、`自动派发任务`、`自动验收通过`、`自动验收失败（未伪造完成）`、`自动裁决管家提问`、`自动回复协作框 needs_input`、`自动放行命令/工具审批`、`自主无法解决（保留人工处理）`；每条显示「自动」徽标、任务/方案标签、时间/里程碑、依据、审批工具/原因；说明「停止/清除不撤销已发生操作与记录」。当工程没有任何自主里程碑与审计时面板不渲染（不占空间）。
6. **停止自主 / 清除开始一键生效**：`stopMilestoneAutonomy` 与 `saveMilestone(startAt:'')` 经既有 Workbench `run` 调用 → reload `state`；界面立即更新（任务卡/里程碑头/面板/设置行）；清除后任务视图 `milestoneStartAt=null`、autonomy status disabled，任务卡不再显示自主 tag；审计与已发生自动操作保留。保留「回到人工确认」的 toast 与面板/视图/模态说明。
7. **键盘可达/窄屏**：所有新操作均为原生 `<button>`，有 `title`/`aria-expanded`/`aria-label`（datetime-local 有 `aria-label="里程碑开始时间"`）；里程碑头拆为 `.cw-time-section-head-row`（折叠 button + 开始信息 + 操作），避免按钮嵌套；头部/面板/任务卡/详情均 `flex-wrap`、`min-width:0`、`overflow-wrap:anywhere`；1024/760 预览无行/区块/视图/文档横向溢出。未改变 T-47 的分组、折叠、默认收起、近期待截止入口与筛选。

---

## 2. 改动文件

- `client/main.jsx`：
  - 新增 `AUTONOMY_STATUS_META`、`AUTONOMY_ACTION_LABEL`、`auditActionLabel`、`fmtStartAt`、`milestoneAutonomyInfo`、`taskAutonomyInfo`、`planAutonomyScope`；
  - 新增 `AutonomyChip`、`AuditRows`、`AutonomyPanel` 组件；
  - `MilestoneModal` 增加 `startAt` state、datetime-local 输入、清除按钮、状态 chip、`stopMilestoneAutonomy` 按钮、`saveMilestone` 传 `startAt`；保留原字段；
  - `TimeView` 行为里程碑头新增开始/状态/操作（`onEditMilestone`/`onStopAutonomy`/`onClearStart`），sections 带原始 `milestone`；
  - `TaskCard` 增加自主 tag、自动回复 tag、自动审计计数 tag；`TaskDetailModal` 增加「自主与自动操作」区块 + 可展开审计；`PlanEditor` / 看板方案卡加 `planAutonomyScope` 提示；设置里程碑行显示开始/状态；
  - Workbench 新增 `editMilestone`、`stopMilestoneAutonomy`、`clearMilestoneStart` 回调，渲染 `AutonomyPanel`，并把回调传给 `TimeView`。
- `client/styles.js`：新增 T-51 自主面板/状态 chip/审计行/任务卡 tag/任务详情区块/方案卡提示/里程碑头开始与操作/里程碑模态字段样式，全部 A 令牌（无裸色值、无新玻璃层）；`.cw-time-section-head-row` 拆分，窄屏 920 断点换行与 0 边距规则；`min-width:0`/`overflow-wrap:anywhere`。
- `client.js`：重建 **510,018 bytes**。
- `tests/autonomy-ui.test.js`（新增，5 条）：里程碑开始编辑/清除/停止 RPC 与字段保留；T-47 里程碑头开始/状态/无空占位/操作；自主列表面板 + 全 10 种审计动作 + 可展开；任务卡/详情/方案卡/计划提示标记；T-51 CSS 令牌化/响应式/无新玻璃/无无关新接口。
- `tests/time-milestone-view.test.js`：T-47 CSS 标记适配新的 header row + toggle 结构（`.cw-time-section-head-row`，`width:auto`）。
- `tests/board-workbench.test.js`：T-47 `TimeView` 调用标记补 `onEditMilestone/onStopAutonomy/onClearStart`。
- `tests/dock-plan-ui.test.js`、`tests/settings-ui.test.js`：客户端直接 RPC 清单加入 T-50 既有 `stopMilestoneAutonomy`（T-51 首次在 UI 使用，非新接口）。
- `scripts/verify-autonomy-ui-preview.mjs`（新增）：真实 `Workbench` + 真实 `styles.js` + headless Edge；可变 mock 快照（复刻 T-50 的 `saveMilestone`/`stopMilestoneAutonomy` 状态变化）；7 个场景、11 项断言、7 张截图（见 §3）。
- `docs/evidence/t51/`（新增）：`autonomy-preview.html`、`autonomy-preview-result.json`、截图 `autonomy-board-1440.png`、`autonomy-task-detail-1440.png`、`autonomy-time-1440.png`、`autonomy-time-1024.png`、`autonomy-time-760.png`、`autonomy-stop-clear-1440.png`、`autonomy-modal-1440.png`；日志 `build-output.txt`、`autonomy-ui-tests-output.txt`、`full-tests-output.txt`、`autonomy-preview-output.txt`，以及 T-36/37/38/39/40/T-46/T-47/T-19 回归输出日志。
- 回归重跑刷新：`docs/evidence/t36/`、`t37/`、`t38/`、`t39/`、`t40/`、`t46/`、`t47/` 的预览产物为当前 bundle 状态；`docs/evidence/t19/` 运行 T-19 后已 `git restore` 保持 R-10 基线。
- 本记录：`docs/里程碑开始时间与全面自主UI-T51-实现与记录.md`。

**未改**：`host/engine.js`、`host/index.js`、`client/tokens.js`、`client/identity.js`、`client/team-ui.jsx`、`client/plan-view.js`、`client/composer-core.js`、`design/`、DSH 宿主、真实 `state.json`；T-50 及并行任务文件未改动（除必要测试标记更新）。

---

## 3. 验证与证据

| 命令 | 结果 | 日志/产物 |
|---|---|---|
| `node scripts/build-client.mjs` | 成功；`client.js` **510,018 bytes** | `docs/evidence/t51/build-output.txt` |
| `node --test tests/autonomy-ui.test.js` | **5/5 pass** | `docs/evidence/t51/autonomy-ui-tests-output.txt` |
| `node --test "tests/*.test.js"` | **197/197 pass**（0 fail / 0 skip；含 T-50 及其并行测试） | `docs/evidence/t51/full-tests-output.txt` |
| `node scripts/verify-autonomy-ui-preview.mjs` | **11/11 通过** | `docs/evidence/t51/autonomy-preview-output.txt` |
| 既有预览回归：T-36 5/5、T-37 8/8、T-38 13/13、T-39 16/16、T-40 13/13、T-46 9/9、T-47 15/15、T-19 9/9 ALL PASS | 全通过（T-19 证据已还原） | `docs/evidence/t51/*-preview-output.txt` |

**T-51 预览 11 项断言摘要**（真实 `Workbench` + 真实 `styles.js`，headless Edge；fixture：M-1 `active`、M-2 `scheduled`、M-3 `stopped`、M-4 无开始时间 + 无里程碑任务；7 个任务/10 条审计/1 个混合待确认方案）：
1. 自主面板可见 + 展开后 10 条审计记录覆盖 T-50 全 10 种动作标签（自动确认分工/自动放行重叠/自动确认开工/自动派发/自动验收通过/自动验收失败/自动裁决管家提问/自动回复协作框/自动放行审批/自主无法解决）；
2. 任务卡：T-1 `自主中` + 自动标；T-2 `计划开始` + 时间；T-3 `自主已停`；T-4 无自主 tag；T-7 `自动验收`；T-1 `自动 2`；
3. 待确认方案卡显示混合自主范围提示（部分任务属于 active 自主里程碑 → 仍需人工确认）；
4. 任务详情「自主与自动操作」区块：自主 chip + 里程碑/开始 + 可展开自动审计 2 条（gate2/overlap）；
5. 独立 detail 场景再次验证审计展开与 `自动放行` 等标记；
6. 时间视图头：M-1 `自主进行中` + 开始；M-2 `计划开始` + 开始；M-3 `自主已停止` + 开始；M-4 无 chip/无开始占位、仅「设置开始」；M-1/M-2 有 编辑开始/停止自主/清除开始，M-3 有 编辑开始/清除开始（无停止自主）；
7. 1024/760：里程碑头/操作/开始 chip 换行，行/区块/视图/文档均无横向溢出；
8. 点击「停止自主」：调用 `stopMilestoneAutonomy {milestoneId:M-1}`，M-1 立即变 `自主已停止`、保留开始时间、停止按钮消失、审计记录仍在；
9. 点击「清除开始」：调用 `saveMilestone {id:M-1,startAt:''}`，M-1 变 `disabled`、无 chip/无开始、任务卡 T-1 失去自主 tag、审计历史保留、面板显示计划/停止计数与「自动操作记录 10」；
10. 里程碑编辑模态：`datetime-local` 初始为空 → 设置 `2026-12-30T09:30` 保存（payload `startAt`）→ 重开值回填 → 清除按钮 + 保存（payload `startAt:null`）→ 打开 M-1 模态显示 `自主进行中` chip、停止自主按钮、开始时间、清除按钮；
11. 无运行时错误、全部截图写入成功。

**改后截图（均已图像复核）**：
- `autonomy-board-1440.png`：任务板顶部自主面板（`自主里程碑`、`1 个自主进行中 / 计划开始 1 / 已停止 1`、展开的自动操作记录 10 条），下方团队条/看板/方案卡。
- `autonomy-time-1440.png`：T-47 里程碑视图；M-1 头显示 `自主进行中` + 开始 + 编辑/停止/清除；M-2 `计划开始`；M-3 `自主已停止`；M-4 无开始占位（仅设置开始）。
- `autonomy-time-1024.png` / `autonomy-time-760.png`：窄屏换行无溢出。
- `autonomy-task-detail-1440.png`：任务 T-1 详情顶部「自主与自动操作 / 自主进行中 / ◆ v1 自主启动 · 开始 2026-12-27 09:00」+ 展开的 2 条自动审计 + 全面自主说明。
- `autonomy-stop-clear-1440.png`：停止自主后清除开始，M-1 回到无开始/disabled；M-2 计划开始、M-3 已停止仍在；审计历史保留。
- `autonomy-modal-1440.png`：编辑里程碑 M-1 模态；datetime-local `2026-12-27 09:00`、清除开始时间、`自主进行中` chip、`停止自主` 按钮、完整说明；名称/说明/截止日/保存取消保留。

---

## 4. 已知限制与说明

1. **未做真实 DSH 重载/实机核验**：T-51 验收为前端测试与无头预览；预览为真实 `Workbench`/`MilestoneModal`/`TimeView`/`TaskCard`/`TaskDetailModal` + 真实 `styles.js` + 可变 mock 数据（复刻 T-50 的 `saveMilestone`/`stopMilestoneAutonomy` 状态转换），**不是运行中 DSH 工作台**；真实宿主自动调度/审批放行已由 T-50 引擎与 host 测试验证（`tests/autonomy.test.js` 10/10、`tests/host.test.js` 14/14）。`client.js` 已重建，待下次 DSH 刷新加载；真实 DSH 端到端由 T-52 负责。
2. **停止/清除即时生效**：UI 调用 T-50 既有 `stopMilestoneAutonomy` / `saveMilestone(startAt:'')` 并在 `run` 后 `load()` 重新拉取快照；实际调度是否立即停止由宿主 T-50 实现保证（T-50 测试已验证 stop/clear/改时间生效）；UI 不在前端维护第二套调度状态。
3. **本地时间显示**：`startAt` 按 T-50 的本地墙上时间 `YYYY-MM-DDTHH:mm` 原样显示（不转换时区）；datetime-local 值直接提交；跨时区/多设备场景以宿主时区为准。
4. **自主面板显示条件**：仅当工程存在带开始时间/停止状态/自主状态的里程碑或存在 `autonomyAudit` 时渲染（避免无自主工程占位）；无自主设置时可在 T-47 每个里程碑头点「设置开始」或到工程设置新增。旧数据/旧 fixture 缺 `autonomyStatus` 时按本地开始时间/停止标记兜底（仅预览/兼容；T-50 快照始终带状态）。
5. **方案卡 all-active 提示**：`planAutonomyScope` 在全部任务匹配 active 里程碑时显示「到点将自动确认…」；实际 T-50 在方案提交/巡检时已自动确认，因此该提示主要出现在自动确认尚未执行/失败或混合方案的短暂窗口；已自动确认/放行的历史以「自动操作记录」面板的 `plan_confirmed`/`overlap_acknowledged` 为准。`mixed` 提示用于仍需人工确认的混合方案。
6. **审计字段**：UI 读取 `project.autonomyAudit` / `taskDetail.autonomyAudit` 的 `action/at/auto/milestoneName/taskId/planId/basis/approval/detail`；任务详情审计按 `taskId` 过滤（T-50 契约），方案级审计（`planId` 且无 taskId）在任务板「自动操作记录」面板查看。审计列表上限 UI 显示 20/40 条（T-50 持久化上限 300）。
7. **T-47 兼容**：里程碑头拆分为 `.cw-time-section-head-row`（折叠按钮 + 开始信息 + 操作），保留 `.cw-time-section-head`/`.cw-time-ms`/计数/摘要选择器与原有折叠、默认收起、全部展开/折叠、近期待截止筛选；T-47 预览 15/15 通过（截图已重生成）。新增「设置开始」按钮出现在未设置开始时间的里程碑头（不是开始时间占位）。
8. **未提交/并行**：当前工作区含 T-42/T-43/T-45/T-46/T-47/T-49/T-50 等未提交改动；本任务未改 `host/` 或其他任务负责文件（测试仅更新 T-51 使用既有 RPC 的清单与 T-47 标记）。全量测试 197/197；HEAD 仍 `3ea4190`；未 commit。

---

## 5. 可复现验证

```powershell
cd "D:\DSH work\plugin creat\dsh-collab-workbench"
node scripts/build-client.mjs                      # client.js 510,018 bytes
node --test tests/autonomy-ui.test.js              # 5/5
node --test "tests/*.test.js"                      # 197/197 pass
node scripts/verify-autonomy-ui-preview.mjs        # 11/11；输出 docs/evidence/t51/
node scripts/verify-milestone-time-preview.mjs     # T-47 15/15
node scripts/verify-board-preview.mjs              # T-38 13/13
node scripts/verify-settings-preview.mjs           # T-40 13/13
node scripts/verify-box-identity-preview.mjs       # T-46 9/9
node scripts/verify-plan-ui-preview.mjs            # T-19 9/9（运行后 git checkout -- docs/evidence/t19）
```

人工查看：`docs/evidence/t51/autonomy-board-1440.png`、`autonomy-time-1440.png`、`autonomy-time-1024.png`、`autonomy-time-760.png`、`autonomy-task-detail-1440.png`、`autonomy-stop-clear-1440.png`、`autonomy-modal-1440.png`；或打开 `docs/evidence/t51/autonomy-preview.html`（自包含组件预览，非运行中 DSH）。
