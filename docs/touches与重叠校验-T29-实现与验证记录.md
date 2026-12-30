# 任务级 touches 字段与确认前重叠校验（T-29 实现与验证记录）

- 任务：T-29「任务级 touches 字段与确认前重叠校验（confirmPlan / confirmGate2）」（attempt 1）
- 依赖：T-27（账本/回报数据）、T-28（看板完整回报）均已完成
- 日期：2026-12-26
- 状态：**实现与自动化验证完成**（引擎专项 7/7、宿主 9/9、全量 **106/106**；真实 PlanEditor + CSS + headless Edge 组件级 UI 预览 ALL PASS）。**未改 DSH 宿主；运行中的 DSH 未重载**，新字段/RPC/界面需重载宿主插件并刷新界面后才会在真实工作台中出现（沿用“暂不重启，先交付”约定）；未触碰 P-3 正式状态。

## 1. touches 字段（模型 / 工具 / 创建接口 / 界面）

### 1.1 数据模型
- `touches` 定义：字符串数组（影响文件/模块/接口，可为空数组）。`host/engine.js` 新增导出 `normalizeTouches(value)`：
  - 数组为规范输入；字符串按行拆分容错；非字符串元素忽略；最多 200 项；
  - 每项先去空白、反斜杠转 `/`、去掉 `./`、合并冗余 `/`（复用 `normalizeLedgerPath`），再按小写去重，保留首次展示文本；
  - 例：`['host\\a.js', './host/a.js', ' Module ']` → `['host/a.js', 'Module']`。
- 方案任务（`project.plans[].tasks[]`）与正式任务（`project.tasks[]`）均保存/返回 `touches`：
  - `_normalizePlanTaskInput` 解析 `touches`；`proposePlan`、`updatePlan`/`_applyPlanEdit`、`confirmPlan` 创建任务时携带；
  - `addManualTask` 新增可选参数 `touches=[]`；`editTask` 支持 `patch.touches`；
  - `_loadSync` 迁移旧状态：任务与方案任务缺少 `touches` 时补 `[]`（不破坏旧数据，不覆盖已有值）；
  - `_taskView`、`snapshot`、`taskDetail` 返回任务 `touches`；`toolBoardOverview` 任务投影也附带 `touches`（供管家看板/后续派发使用）。
- 归一化不修改入参之外的状态；读取/快照不写回脏数据。

### 1.2 工具与提示词
- `host/index.js` 管家工具 `collab_propose_plan`：
  - 参数 `tasks.items.properties.touches` 新增（`array<string>`，可选；`required` 不变，向后兼容）；
  - `description` 说明可选填写 touches（影响文件/模块/接口），确认时用于任务/协作框重叠与历史/账本重复校验；
  - execute 直接透传 `tasks`，由引擎归一化保存。
- `host/engine.js` `buildRequirementPrompt` 的「拆解要求」补充 `touches（影响文件/模块/接口，字符串数组，可空；确认时会用于重叠校验）`。
- 未新增工具/未改管家/协作框工具清单；`toolBoardOverview` 任务新增 `touches` 字段（原字段与 `lastReport` 四字段保持）。

### 1.3 创建/编辑接口
- RPC `addManualTask` 透传 `touches`（host 原有 `a => engine.addManualTask(a)`）；`editTask` 通过 `patch.touches` 保存；`updatePlan`/`confirmPlan` 的方案任务支持 `touches`；`checkPlanOverlap`/`checkTaskOverlap`/`confirmPlan`/`confirmGate2` 新增/更新 RPC。
- 旧调用不传 touches 时等价于 `[]`，原确认/验收/派发流程不变。

### 1.4 界面（client/main.jsx、plan-view.js、styles.js、client.js）
- `client/plan-view.js`：`planTaskCard` 新增 `touches`（数组/按行字符串均可解析）；空值为 `[]`。
- 方案确认卡片 `PlanEditor`：
  - 概览模式：有 touches 的任务在二级信息下展示「影响范围：」+ 等宽标签；**无值时不渲染该行（无空占位）**；
  - 编辑模式：新增 touches 多行输入（每行一条，可空）；`toDraft`/`serialize`/新增任务均携带 `touches`；
  - 新增 `OverlapNotice` 区块：内部重叠显示「⚠ 影响范围重叠（N 项）」+ 涉及任务/协作框/文件 + 「允许重叠」勾选框；历史/账本重复显示「⚠ 可能重复，先看账本（N 项）」+ 引用 + 「已核实非重复，继续确认」勾选框；
  - 确认按钮在已有校验要求未勾选时禁用（`title` 提示），确认点击时总是先调用 `checkPlanOverlap`（携带当前编辑器序列化 tasks，覆盖未保存修改）再按需调用 `confirmPlan`（携带 `allowOverlap`/`allowDuplicate`）；后端仍强制校验。
- 任务卡 `TaskCard` / 任务详情 `TaskDetailModal`：
  - 有 touches 时显示影响范围标签（无值不显示）；无值不显示空占位；
  - 逐任务开工确认（`canConfirmGate2`）场景显示 `task.overlapCheck` 的 `OverlapNotice` 与勾选框；未勾选前确认按钮禁用；确认时传 `allowOverlap`/`allowDuplicate` 给 `confirmGate2`（RPC/engine 二次强制）。
- 手工任务表单 `TaskFormModal`：新增 touches 多行输入并随创建/编辑提交；`TaskDetailModal` 任务信息增加影响范围行（仅非空）。
- `styles.js` 追加 `.cw-plan-touches`、`.cw-plan-l2-tag.cw-touch`（长路径自动换行）、`.cw-gate2-box`、`.cw-overlap-*` 样式；重新构建 `client.js`（281380 bytes）。

## 2. 引擎层重叠校验（confirmPlan / confirmGate2 强制）

### 2.1 校验数据来源
- **内部重叠（强制允许）**：相同规范 touch（忽略大小写与路径写法差异）被 ≥2 个任务/协作框同时影响。
  - 方案确认 `_computePlanOverlap`：方案内各任务之间，以及方案任务与工程中现有非终态任务（非 done/cancelled）之间；按 touch 聚合，要求组内含方案任务；每组给出涉及 ref（方案任务 `#pt-N`、现有任务 `T-x`，含标题/框编号/框名）与 `message`（含「均影响 …」「存在任务/协作框影响范围重叠」）；两个任务同框或跨框重叠均判定。
  - 开工确认 `_computeTaskOverlap`：当前任务 + 其他非终态任务；组内必须含当前任务；ref 为 `T-x` 标题/框名。
- **外部重复风险（可勾选继续）**：
  - 历史已合入文件：`project.tasks` 中状态 `done` 的任务，取其 `lastReport.changedFiles` 与该框账本 `completedTasks[taskId].changedFiles` 的并集；任一与当前 touch 规范相等即命中；引用含 `taskId/title/boxId/boxName/file`，message 含「可能重复，先看账本」及历史任务号/名称。
  - 其他协作框账本：遍历 `box.id !== 目标任务所在框` 的账本，匹配 `fileOwnership[].path` / `fileOwnership[].module`，以及 `completedTasks[].changedFiles`（若同一已完成任务/文件已由历史来源命中则跳过，避免重复条目）；引用 `{refType:'fileOwnership'|'completedTask', boxId, boxName, taskId, path, module, note, source, updatedAt}`，message 含「可能重复，先看账本」、协作框编号/名称、任务号与文件/模块。
  - 同框账本归属不判为外部风险（只检查其他协作框）；同框历史已完成任务的文件仍属于历史已合入文件风险。
- 引擎只读检查不修改状态/Markdown；不改动 `host/ledger.js` 数据结构。

### 2.2 校验 API 与快照
- `engine.checkPlanOverlap({projectId, planId, tasks?})`：返回 `{planId, checkedAt, internal, external, needsAllowOverlap, needsAllowDuplicate}`；传 `tasks` 时按 `_normalizePlanTaskInput` 归一化后做**临时草稿校验**，不写回方案、不产生脏数据，用于界面“未保存编辑”和确认前重查。
- `engine.checkTaskOverlap({projectId, taskId, touches?})`：返回 `{taskId, checkedAt, internal, external, needsAllowOverlap, needsAllowDuplicate}`；可选 `touches` 仅覆盖临时校验，不写回状态。
- 快照与详情：
  - `snapshot.project.plans` 中待确认方案附加 `overlapCheck`（当前方案与工程历史/账本/活动任务计算结果）；已确认/已作废方案保留其持久化的 `overlapReview`；
  - `_taskView` 对 `canConfirmGate2 === true` 的任务附加 `overlapCheck`；`snapshot` 与 `taskDetail` 均通过 `_taskView` 提供，用于任务卡/详情勾选提示；
  - `overlapCheck` 包含 `checkedAt/internal/external/needsAllowOverlap/needsAllowDuplicate`，不写入存储。
- Host RPC 新增：`checkPlanOverlap`、`checkTaskOverlap`；`confirmPlan` 透传 `allowOverlap`/`allowDuplicate`；`confirmGate2` 透传 `allowOverlap`/`allowDuplicate`。

### 2.3 确认时强制校验、参数与失败提示
- `confirmPlan({projectId, planId, tasks?, allowOverlap=false, allowDuplicate=false})`：
  - 先基于草稿校验方案与重叠，全部通过后才把 tasks 编辑写回方案并创建任务；**被拒绝的确认不修改存储方案、不创建任务、不写 overlapReview**（`checkPlanOverlap` 与拒绝路径均无状态污染；测试覆盖）；
  - 内部重叠且 `allowOverlap !== true` → 抛错：`任务/协作框影响范围重叠校验未通过：<各组 message>。请先确认是否允许重叠，并勾选「允许重叠」后再确认。`
  - 外部风险且 `allowDuplicate !== true && allowOverlap !== true` → 抛错：`可能重复，先看账本：<各条 message>。请先查看相关任务/协作框账本，确认可继续后勾选「已核实重复，继续确认」再确认。`
  - 语义：`allowOverlap=true` 同时视为知悉外部重复（便于单一「允许重叠」动作；界面在同时有外部风险时仍提供单独的「已核实非重复，继续确认」勾选）；`allowDuplicate=true` 仅放行外部风险，不能放行内部重叠。
- `confirmGate2({projectId, taskId, allowOverlap=false, allowDuplicate=false})`：
  - 仅 `ready/failed` 且开启逐任务开工确认时校验；未确认前 `gate2Approved` 不变、不派发；
  - 内部重叠需 `allowOverlap=true`；外部风险需 `allowDuplicate=true`（或 `allowOverlap=true`）；失败提示同上；已 `gate2Approved` 的幂等返回保持原行为。
- 留痕：
  - 方案确认：`plan.overlapReview = {stage:'confirmPlan', checkedAt, allowOverlap, allowDuplicate, internal, external}`；新建任务 `task.overlapReview = {stage:'plan', checkedAt, allowOverlap, allowDuplicate, internal: 该任务相关组, external: 该任务相关条}`（即使无重叠也记录空数组/布尔值，作为“已校验”凭证）；`task.touches` 保存；`task_created` 事件 payload 带 `touches`；`plan_confirmed` payload 带重叠计数与用户选择；存在任何重叠时追加工程事件 `overlap_acknowledged`（含 planId、用户选择、完整 internal/external）。
  - 开工确认：`task.overlapReview = {stage:'gate2', checkedAt, allowOverlap, allowDuplicate, internal, external}`（覆盖该任务 plan 阶段记录，方案侧保留 plan 记录）；`gate2_confirmed` 事件 payload 含 `allowOverlap/allowDuplicate/overlapInternal/overlapExternal`；有重叠时追加工程事件 `overlap_acknowledged`（含 taskId、选择、完整记录）。
  - 无重叠的既有确认流程：正常确认并记录空 review；原 `confirmPlan`/`confirmGate2` 回归测试全部通过。

### 2.4 顺带稳健性修复（测试中发现）
- `engine.persist()` 在 Windows 上 `rename(tmp, stateFile)` 偶发 `EPERM/EBUSY`（临时目录扫描/占用）；增加最多 8 次、递增 20ms 的短暂重试（仅 Windows 的 EPERM/EBUSY/EACCES），最终失败清理临时文件并抛出。用于消除全量测试偶发抖动；不改变持久化格式与失败语义。

## 3. 验收对照（T-29）

| 验收标准 | 实现/证据 |
|---|---|
| 1. 管家提交方案工具、任务模型、创建任务接口与方案确认卡片均支持并展示 touches（无值时不显示空占位） | 工具：`collab_propose_plan` 参数/描述含 touches（host 测试断言 schema）；模型：方案任务、正式任务、addManualTask/editTask/load 迁移均归一化保存且 snapshot/taskDetail/toolBoardOverview 返回；创建接口：addManualTask/editTask/updatePlan/confirmPlan/RPC；界面：PlanEditor 概览显示影响范围标签且无值不渲染该行、编辑模式可填；TaskForm 可填；TaskCard/TaskDetail 非空显示；`client/plan-view.js` 单测 + headless Edge 组件级预览断言（overview 第一任务 touches 显示、第二任务无 touches 时行数为 0）；`client.js` 已重建 |
| 2. confirmPlan 与 confirmGate2 前自动执行重叠校验：两任务/两框重叠提示涉及任务与文件/模块，提供「允许重叠」勾选，未勾选不可确认 | 引擎：`_computePlanOverlap`/`_computeTaskOverlap` 内部重叠聚合（同框/跨框、方案任务 vs 活动任务、gate2 当前任务 vs 其他活动任务）；`confirmPlan`/`confirmGate2` 强制 `allowOverlap` 并在未勾选时拒绝（含涉及任务标题/序号、文件/模块、框名、`允许重叠`）；失败不创建任务、不改 gate2Approved、不改存储方案；UI：`OverlapNotice` 内部区域 + 「允许重叠」勾选，未勾选时 `确认并开始`/`确认开工` 禁用，勾选后可确认且 RPC 带 `allowOverlap`；headless Edge 断言按钮 disabled→勾选后 enabled→确认调用载荷/提示；引擎/宿主测试覆盖两任务同框、两框不同框、允许重叠后成功并留痕 |
| 3. 与历史已合入文件或其他框账本文件重叠时显示「可能重复，先看账本」提示（附任务号/账本引用），用户可选择继续 | 引擎：历史 done 任务改动文件（lastReport+账本）与其他框账本 fileOwnership path/module/completedTasks 文件匹配；每条 external 含 `kind`（history/ledger）、`reference`（taskId/boxId/boxName/path/module/taskId/refType 等）与 `message`（「可能重复，先看账本」+ 引用）；`confirmPlan`/`confirmGate2` 未确认（allowDuplicate/allowOverlap 均为 false）时拒绝并抛出带引用的错误；`allowDuplicate=true` 后继续成功；UI：external 区域标题「⚠ 可能重复，先看账本」+ 详情 + 「已核实非重复，继续确认」勾选；引擎测试覆盖历史重叠（附历史任务号/标题/框）、其他框账本文件与模块重叠（附 BX-2/T-9 引用）、同框不误报、gate2 历史+账本重叠、用户选择留痕 |
| 4. 自动化测试覆盖无重叠、两任务重叠、两框重叠、允许重叠、历史/账本重叠等场景并通过；相关确认流程回归正常 | `tests/plan-overlap.test.js` 7/7：无重叠（含 touches 模型/创建/编辑/提示词/空 review）＋两框/两任务同框重叠阻止与允许后留痕＋历史已合入重叠＋账本文件/模块与同框不误报＋未保存 tasks 校验不污染/拒绝确认不污染＋gate2 内部重叠＋gate2 历史/账本重叠；`tests/host.test.js` 9/9（新增 T-29 宿主 RPC/工具透传）；全量 **106/106**（原 98+8；0 fail/0 skipped）；T-19 Plan UI preview 8 场景（overview/expanded/stress/narrow/multi/edit/**overlap**/interaction）ALL PASS（真实 PlanEditor + styles + React 18 + headless Edge，组件级非真实工作台）；原确认流程/自动审批/边界/返工/合并等既有测试全部通过 |

## 4. 测试与证据（2026-12-26 最终执行）

| 命令 | 结果 | 证据 |
|---|---|---|
| `node --test tests/plan-overlap.test.js` | **7/7 通过** | `docs/evidence/t29/plan-overlap-tests-output.txt` |
| `node --test tests/host.test.js` | **9/9 通过** | `docs/evidence/t29/host-tests-output.txt` |
| `node --test "tests/*.test.js"` | **106/106 通过**（0 fail/0 skipped） | `docs/evidence/t29/tests-output.txt` |
| `node scripts/verify-plan-ui-preview.mjs` | **8 场景 ALL PASS**（含新增 overlap 场景与 touches 展示断言） | `docs/evidence/t29/ui-preview-output.txt`、`docs/evidence/t29/ui-overlap-scenario.json`；重生成 `docs/evidence/t19/ui-preview-report.json` 与 `docs/evidence/t19/raw/*.png` |
| `node scripts/build-client.mjs` | `client.js written (281380 bytes)` | — |
| `node --check host/engine.js`、`host/index.js` | 语法通过 | — |

专项测试清单（`tests/plan-overlap.test.js`）：① touches 归一化/工具提示词/方案任务/手动任务创建编辑/snapshot；② 两框跨框与同框两任务重叠：校验输出、确认拒绝、允许重叠后确认并留痕任务/方案与 `overlap_acknowledged`；③ 历史已合入文件重叠：external 引用/提示、拒绝、`allowDuplicate` 继续并留痕；④ 其他框账本 fileOwnership path/module 匹配与引用、同框不误报、确认拒绝与继续；⑤ 未保存编辑 tasks 只读校验不污染、拒绝确认不污染、允许后保存并创建；⑥ confirmGate2 内部重叠：snapshot/checkTaskOverlap、拒绝、允许后批准/派发/事件/任务留痕；⑦ confirmGate2 历史+账本重叠：external 引用、拒绝、允许后批准/任务留痕/工程事件。

host 新增测试（`tests/host.test.js` 第 9 条）：真实插件作用域下 `collab_propose_plan` schema/description 含 touches 并透传；`state` 中 pending plan 有 `overlapCheck`；RPC `checkPlanOverlap` 返回内部重叠引用；`confirmPlan` 不带勾选返回 `{ok:false,error}`（含重叠/允许重叠/文件）；带 `allowOverlap` 成功创建任务且 `taskDetail` 显示 touches/plan 阶段 overlapReview/overlapCheck；RPC `checkTaskOverlap`、`confirmGate2` 无勾选拒绝、带 `allowOverlap` 批准并派发且 gate2 阶段留痕。

## 5. 改动文件

- 修改：`host/engine.js`（touches 归一化/迁移/模型/工具投影/提示词；重叠计算与强制校验；checkPlanOverlap/checkTaskOverlap；confirmPlan/confirmGate2/addManualTask/editTask；snapshot/taskView/planView；persist 重试）、`host/index.js`（propose 工具 touches 参数与描述；RPC 新增/透传 flags）
- 修改（前端）：`client/main.jsx`（OverlapNotice、PlanEditor touches/重叠提示/勾选/确认前重查、TaskCard/TaskForm/TaskDetail 的 touches 与 gate2 勾选）、`client/plan-view.js`（touches 解析）、`client/styles.js`（touches/overlap/gate2 样式）、`client.js`（构建产物重建）
- 测试/脚本：新增 `tests/plan-overlap.test.js`；修改 `tests/host.test.js`（+T-29 宿主测试）、`tests/plan-view.test.js`（touches 期望与用例）；修改 `scripts/verify-plan-ui-preview.mjs`（适配新增 checkPlanOverlap 调用/touches 载荷，新增 touches 展示断言与 overlap 界面场景）
- 证据/文档：新增 `docs/evidence/t29/{plan-overlap-tests-output.txt,host-tests-output.txt,tests-output.txt,ui-preview-output.txt,ui-overlap-scenario.json}`；重新生成 `docs/evidence/t19/ui-preview-report.json`、`docs/evidence/t19/raw/*.png`；新增本记录；同步 `docs/功能清单.md`（§35）、`docs/需求与工作清单.md`（模块 AB/时间线/待办/注意事项）、`README.md`
- 未改：DSH 宿主、`host/ledger.js`、`host/attachment-*`、`host/git.js`、其他任务负责文件、P-3 正式状态/配置；`host/engine.js` 中 persist 重试为测试暴露的 Windows 偶发 EPERM 稳健性修复（非业务语义变更）
- Git：基线 `c87bb0313b313c2bfebb00da73a3bbfa9d5f4b20`；**T-26/T-27/T-28/T-29 改动均未 commit**（留待 R-10 后续/T-32 最终 commit；如需按任务提交请告知）

## 6. 已知边界与后续

1. **规则口径**：内部重叠要求至少 2 个不同任务/协作框影响同一规范 touch（同框两任务也算；单任务自身重复项已去重不触发）；方案校验同时对比工程内非终态任务；历史/账本对比只针对状态 `done` 的任务与**其他**协作框账本（同框账本不报外部风险）；历史任务取其 `lastReport.changedFiles` 与账本 completedTasks 的并集；账本 completedTasks 与历史命中重复时去重。
2. **用户选择必须显式**：外部风险默认也阻止直接确认，必须 `allowDuplicate=true`（或 `allowOverlap=true`）才会继续；UI 提供单独勾选「已核实非重复，继续确认」。`allowOverlap=true` 同时放行外部风险（记录中 `allowDuplicate` 也会记为 true）；`allowDuplicate=true` 不放行内部重叠。
3. **留痕字段**：方案侧 `plan.overlapReview`（stage confirmPlan）与任务侧 `task.overlapReview`（创建时 stage plan，开工确认时 stage gate2 覆盖）；任务 plan 阶段历史只在方案记录中保留；两处均有 `checkedAt/allowOverlap/allowDuplicate/internal/external`；有重叠时还有 `overlap_acknowledged` 工程事件；无重叠时同样记录空 review 但不加额外事件。
4. **界面**：组件级 UI 验证使用真实 `PlanEditor`/`styles.js`/React 18/headless Edge（`scripts/verify-plan-ui-preview.mjs`），**不是运行中的 DSH 工作台**；运行中的 DSH 未重载，新 UI/RPC/工具（`client.js` 重建后）需重载插件并刷新界面后方可在真实工作台看到；T-19 预览证据已随新场景重生成（脚本适配新增 checkPlanOverlap 调用与 touches 载荷）。
5. **工具/看板**：`collab_board_overview` 任务现在同时带 `touches`（T-29 附加，原 T-28 lastReport 四字段及原字段保留）；`toolBoardOverview` 未返回 `overlapCheck`（仅方案/任务详情快照返回），管家如需重叠信息仍走 UI/API；未新增管家重叠读取工具（T-30/T-31 可复用 check 方法/账本）。
6. **性能/规模**：每次快照会为待确认方案与可开工任务计算重叠（遍历活动任务/历史 done 任务改动文件/其他框账本 fileOwnership/completedTasks）；touches 每任务上限 200 项、历史/账本条目大小按现有数据；未做缓存/分页；超大账本或大量历史任务时快照开销上升，后续如需要可缓存/摘要。
7. **后续**：T-30 派发上下文（前置回报/同需求任务/相关账本）、T-31 管家规则与方案展示（账本匹配/重叠提示/touches 展示）、T-32 端到端与最终 commit（包含 T-26~T-29 未提交改动）待推进；真实 DSH 重载与真实会话/界面验证仍未执行。
