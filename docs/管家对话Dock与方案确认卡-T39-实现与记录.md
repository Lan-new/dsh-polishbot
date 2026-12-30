# 管家对话 Dock 与拆解方案确认卡（A 方案）— T-39 实现与验证记录

> 需求 R-12 · 协作框 BX-4「DSH多工程AI协作工作台-UI设计」· 任务 T-39（attempt 1）
> 设计依据：[T-33 §4.2 Dock / §4.3 方案卡](./团队化工作台UI重设计方案-T33.md) · T-34 A 方案（`design/r11/screenshots/a-chat.png`、`a-plan.png`、`a-overlay.png`）· T-36 令牌/基础组件 · T-37 身份/团队组件
> 基线：T-35 commit `7970846ee653a06bdb96c201d423f0df0f991965`；T-36/T-37/T-38/T-39 改动仍在同一工作树，T-41 统一交付。
> 性质：**Dock 与方案确认卡的 A 方案落地 + R-7/R-9/R-10 行为保持**。未改 `host/`、引擎/RPC、方案数据模型、`plan-view.js`、`composer-core.js`、附件上传/发送契约、`approval-prompts.js`、扩展槽契约或槽内容；未新增后端字段/接口。

---

## 1. 改动文件（T-39 增量）

| 文件 | 变更 |
|---|---|
| `client/main.jsx` | Dock/对话/Composer/QuestionCard/PlanEditor/PlanOverviewChips 团队化：① 对话消息改「头像列 + 内容列」布局：助手消息 24px 阿衡工牌在左、署名「阿衡 · 团队管家 · 时间」+ 气泡；用户消息右对齐气泡（surface-3）；附件仍在气泡上方（文件卡/图片按钮与 lightbox 逻辑不变）；② 告警卡改「阿衡提醒 + 类型（进度提示/需要处理）+ 正文 + 操作」并去掉 `⛔/⚠` emoji（Icon 线性图标）；③ QuestionCard 改「阿衡工牌 + 阿衡想确认一件事」标题（options/自由输入/回复行为不变）；④ 方案卡：阿衡 byline「由 阿衡 · 团队管家 整理」；`PlanOverviewChips` 的协作框 chip 改为成员头像 + 昵称 + 角色；任务卡 L2 协作框标签改为成员头像 + 昵称 + 角色（title 保留 BX-id + 技术框名），缺协作框/未授权/无依赖等原语义保留；编辑态协作框下拉改为「昵称 · 角色（BX-id…）」；描述/验收折叠箭头改线性 `Icon`（文案、点击、T-19 选择器不变）；⑤ Composer：`＋` 按钮与菜单「文件」图标改线性 SVG；其他附件/校验/发送/询问进度/槽位调用保持不变；⑥ `PlanEditor` 额外接收可选 `pendingBySession`（T-39 预留，不改变行为）；⑦ 导出仍含 `Workbench`/`Overlay` 供本地组件预览 |
| `client/styles.js` | T-39 Dock/Composer/方案卡样式：`.cw-body` 补 `flex:1/min-height:0/overflow:hidden`（修复 Dock 内容变长时 Composer 被推到视口外的问题）；对话气泡、告警头/正文、QuestionCard、Composer（plus/menu/附件 rail/文件卡/按钮/hint）、方案卡（byline/summary/统计 chip/任务卡/box tag/折叠箭头/sticky 操作区不透明背景）与响应式；全部 `.cw-*`、字号 `--cw-fs-*`、颜色 `--cw-*`；未新增玻璃（仍 3 处） |
| `client/team-ui.jsx` | `Avatar` 新增可选 `showRing`（默认 `true`，既有调用不变）；方案卡/概览/计划 mini 行可用无光环的 16px 工牌 |
| `client.js` | `node scripts/build-client.mjs` 重建：**400,315 bytes** |
| `tests/dock-plan-ui.test.js`（新增） | 8 组静态/行为保持检查：Dock 身份/消息/告警、QuestionCard、R-9 附件/lightbox/上传发送管线、Composer 图标与槽位契约/顺序、R-7 方案卡层级/编辑/sticky/按钮、R-10 对齐/重叠/勾选/禁用、`.cw-body` 布局与玻璃预算、既有 rpc 直接调用白名单/动态 action 保留 |
| `scripts/verify-dock-preview.mjs`（新增） | 真实 `Workbench` + 真实 CSS 的组件级预览（esbuild + React18 + headless Edge）：仅 stub RPC/state 与 `uploadFile`；通过真实 DOM 文件输入选图/选文件、上传回执、待发送附件栏、点击图片打开 lightbox、点击 plus 菜单、槽位按钮点击、填写文本并点击发送（检查 `submitRequirement` payload）；覆盖 1920/1440/1024 与 Dock 顶部/方案卡滚动视图；16 项断言 |
| `docs/evidence/t39/` | `dock-1920/1440/1024.png`、`dock-plan-1440/1024.png`、`dock-plus-1440.png`、`dock-lightbox-1440.png`、自包含 `dock-preview.html`、`dock-preview-result.json`、`ui-preview-output.txt`、`full-tests-output.txt`、`build-output.txt`、`plan-ui-preview-regression.txt`、`plan-ui-preview-report.json`、`plan-*.png`（真实 PlanEditor 的 T-19 预览截图，含 overview/expanded/edit/overlap/alignment/stress/narrow/multi） |
| `docs/evidence/t38/*` | 因 T-39 修复 `.cw-body` 与 Dock/方案卡视觉，重跑 T-38 看板预览回归 **13/13**，截图与 HTML 更新为当前真实组件状态（断言未变） |
| 本记录 | 验收对照、截图映射、验证与边界 |

**未改**：`host/`、`package.json`、DSH 宿主、`client/composer-core.js`、`client/plan-view.js`、`client/approval-prompts.js`、`client/identity.js`、`client/ledger-summary.js`、`client/tokens.js`；未新增 rpc action/slot 名/后端字段；未改附件上传/发送流程或方案确认/放弃/编辑行为；T-19 证据运行后已 `git restore`（不纳入 T-39）；未提交 git。

---

## 2. 验收对照

### 验收 1 — Dock 与方案确认卡按 T-34 A 落地，工牌/昵称/角色正确
- Dock 头部：阿衡工牌 + 团队管家 + 空闲状态 + 原生会话 + 收起（对话框内收起按钮 aria-label「收起管家对话框」；顶栏另有收起/展开管家）。
- 对话：助手消息 24px 阿衡工牌在左、角色行 `阿衡 · 团队管家 · 时间`、气泡；用户消息右对齐气泡，气泡层级用 surface-2/surface-3 区分；附件文件卡/图片按钮在消息体内；空态、告警、模式 banner 保留。
- 方案卡：`由 阿衡 · 团队管家 整理` byline + 需求行/方案头/摘要/总览/任务卡；总览与每个任务 L2 协作框标签显示工牌 + 昵称 + 角色（如「阿构 · 系统工程师」「绘野 · 界面设计师」；title 悬浮保留 BX-id/技术框名）；问题卡同样带阿衡工牌/角色。
- 截图对照：T-34 `design/r11/screenshots/a-chat.png` / `a-plan.png` → 本目录 `dock-1440.png`（对话/告警/槽位/附件）、`dock-plan-1440.png`（Dock 内方案卡 + 对齐）、`plan-overview.png`（376px 方案卡总览）、`dock-1024.png`、`dock-1920.png`（完整工作台）；`dock-lightbox-1440.png`（图片 lightbox）；`dock-plus-1440.png`（＋文件菜单）。
- **布局修复**：`client/styles.js` 原缺少 `.cw-body` 的 flex 约束，导致 Dock 内容（长对话/方案卡）把 Composer 推到视口外；T-39 增加 `.cw-body { flex: 1 1 auto; min-height: 0; flex-direction: column; overflow: hidden; }`，并在预览中断言 1920/1440/1024 下 Composer 始终可见、Dock 滚动区域受约束、方案卡可滚动到目标位置。

### 验收 2 — R-7 信息层级与操作完整（T-19 9/9）
- 总览 chips（优先级/协作框/里程碑/截止范围/隐藏计数）保留，协作框 chip 增加工牌+昵称+角色；`需求 R-7` / `拆解方案 PL-9` 头文本与 T-19 断言完全一致。
- 任务卡 L1 序号 + 标题（2 行截断）→ L2 优先级/协作框/依赖/里程碑/截止/标签（P0–P3 颜色、依赖 `#pt-1 标题`、缺失/未授权、无依赖标签保留）→ L3 描述默认 2 行限行 + 展开/收起 → L4 验收标准默认折叠 + 展开/收起 + 全部展开/折叠；折叠箭头改线性 Icon，`criteriaText`/点击/无障碍属性不变。
- 编辑态：标题/描述/验收标准/touches/依赖/截止/优先级/协作框下拉（label 改为团队身份，value/id 与 payload 不变）；`保存修改`/`完成编辑`/`添加任务`/`删除`/`确认并开始`/`放弃` 全部保留；`updatePlan` payload 键集与 T-19 断言一致。
- sticky 操作区：`.cw-plan-actions` 保留 `position: sticky; bottom: 0; z-index: 5`，按钮文本与顺序仍为 `编辑方案 | 确认并开始 | 放弃`（编辑态：添加任务/保存修改/完成编辑 + 确认/放弃）；T-39 将操作区背景改为不透明 surface-1，避免长内容滚动到其下方时文字透出。
- 确认/放弃/编辑行为未改（`confirmPlan`、`discardPlan`、`updatePlan`、`checkPlanOverlap`、`allowOverlap/allowDuplicate` 触发与 payload 由 T-19 interaction 场景回归）；计划没有新增「驳回」按钮（T-19 按钮集合约束）；任务级「打回/驳回」仍走任务详情原行为。
- T-19 回归：**9/9 场景 ALL PASS**（overview/expanded/stress/narrow/multi/edit/overlap/alignment/interaction；真实 `PlanEditor` + 最新 styles/main；日志 `plan-ui-preview-regression.txt`；截图 `plan-*.png`）。

### 验收 3 — R-9 附件展示与发送 / 润色与提示词技能 / 建议卡
- 消息附件：文件卡（ext 图标 + 文件名 + 类型/大小）与图片缩略图按钮（点击 `setLightbox`）保留；图片 URL 仍走原 `/api/collab-workbench/image` 路由。
- 待发送附件栏：`cw-attach-rail aria-label="待发送附件"`；测试通过真实 file input 选入 1 张 PNG（canvas 生成）+ 1 个 Markdown；mock `uploadFile` 返回真实回执形状 `{ok:true,value:{receiptId,image/file}}`；`startUpload` 状态机（uploading→ready/error）、移除/重试、粘贴/拖拽、上传限制逻辑均未改；预览中断言 2 项 ready、无 error、图片 src 为 blob:。
- 图片 lightbox：点击待发送图片缩略图 → `.cw-lightbox` 打开，img alt/文件名正确，× 可关闭（`dock-lightbox-1440.png` + DOM 断言）。
- ＋菜单：线性 `Icon plus`；菜单项「文件」用线性 `Icon paperclip`，点击行为仍为 `fileInputRef.click()`（原 emoji 替换为线性图标）。
- 发送：预览模拟填写文本并点击发送，`submitRequirement` 收到 `projectId`、文本、2 个附件（image 带 `imageRef`、file 带 `fileRef`，均带 `receiptId/kind/name/bytes`）；发送后 Composer 清空、待发送 rail 移除（DOM 断言与 `dock-preview-result.json` 的 `sendCall`）；附件上传/发送契约未改。
- 扩展槽：`collab.stewardComposer.suggestions` 仍在输入框上方、`collab.stewardComposer.tools` 仍在底部工具行；`extensionProps` 仍为 `{sessionId, inputActions, useInput, api}`（`useInput === useComposerInput`、`api === inputActions`）；槽位空时不占高度；预览用 host 风格 stub 内容验证可渲染、可点击（建议按钮/润色/提示词·技能按钮点击计数），**槽名/契约/内容来源均未改**；生产中的润色与提示词/技能内容仍由对应宿主插件通过原槽位提供。
- 说明：预览的插槽按钮内容为测试 stub，不是生产里润色/技能的真实实现；本任务只验证槽位契约、位置与可操作性，未改槽内容/插件。

### 验收 4 — R-10 真实数据接入与空态
- 方案卡 `touches`：仅当 `card.touches.length` 时渲染（T-19 alignment 场景中空 touches 行不出现）；预览任务含 `client/styles.js`/`client/main.jsx` 等真实字段。
- 开工前账本对齐：`PlanAlignment` 原逻辑保留，仅基于真实 `ledgerMatches/fileOwnership/dedupeNotes` 渲染，空/缺省直接返回 null；T-19 alignment 场景（已有工作/文件归属/去重说明、同框/历史/账本引用）与预览方案 fixture 均通过；头部「开工前账本对齐」等文案未改。
- 重叠校验：`OverlapNotice` 在方案卡与任务卡共用；内部影响范围重叠 / 历史或账本可能重复、`允许重叠` 与 `已核实非重复，继续确认` 勾选、`确认并开始` 禁用逻辑保留；预览断言初始 disabled=true、勾选两项后=false，`confirmPlan` 的 `allowOverlap/allowDuplicate` 仍由折叠态传入（T-19 interaction/overlap 回归）；无重叠/对齐数据时无空块。
- 预览方案 fixture 中 `plan.alignment` / `plan.overlapCheck` 使用真实字段形状（与 T-19 host 返回一致），用于让组件在 Dock 内展示 R-10；生产仍由 host 返回真实数据，客户端未新增任何字段或推导。

---

## 3. 截图与证据（`docs/evidence/t39/`）

| 文件 | 内容 |
|---|---|
| `dock-1920.png` / `dock-1440.png` / `dock-1024.png` | 真实 Workbench 1920/1440/1024：告警、阿衡对话（头像/昵称/角色/文件卡/气泡）、QuestionCard、Composer（建议槽/待发送图片+文件/plus 菜单入口/润色技能槽/发送/询问进度）；Composer 始终固定可见 |
| `dock-plan-1440.png` / `dock-plan-1024.png` | Dock 滚动到方案卡：需求/阿衡整理 byline/方案头/摘要/概览工牌/账本对齐/任务卡/重叠/勾选后的确认按钮/sticky 操作区（透明背景已修为不透明） |
| `dock-plus-1440.png` | ＋ 菜单线性图标「文件」 |
| `dock-lightbox-1440.png` | 点击待发送图片缩略图打开的 lightbox |
| `plan-overview.png` / `plan-overview-expanded.png` / `plan-edit.png` / `plan-overlap.png` / `plan-alignment.png` / `plan-stress.png` / `plan-narrow.png` / `plan-multi.png` | 真实 `PlanEditor` 的 T-19 回归截图（376px 等），展示 R-7 L1–L4、编辑态、R-10 对齐/重叠；team 视觉已更新 |
| `dock-preview.html` | 自包含真实 Workbench 预览（fixture 替换 RPC/state/uploadFile；可离线打开） |
| `dock-preview-result.json` / `ui-preview-output.txt` | 16 项断言明细与 8 个 case 的 DOM 测量（含 send payload、槽位契约/顺序、尺寸/溢出） |
| `plan-ui-preview-report.json` / `plan-ui-preview-regression.txt` | T-19 9/9 回归报告 |
| `build-output.txt` / `full-tests-output.txt` | 构建与全量测试日志 |

预览截图是**真实生产组件 + 真实 CSS** 的组件级预览（fixture 仅替换 RPC/state/uploadFile），不是运行中的 DSH 截图；真实 DSH 重载与实拍由 T-41 执行。Dock/方案卡截图所用对话、附件（验收截图/验收记录）、方案 fixture 为预览数据；真实槽内容由宿主提供。

---

## 4. 验证结果

| 检查 | 结果 | 证据 |
|---|---|---|
| `node --test "tests/*.test.js"` | **143/143 pass**（原 135 + 新增 `tests/dock-plan-ui.test.js` 8 组；0 fail / 0 skip） | `full-tests-output.txt` |
| `node --test tests/dock-plan-ui.test.js` | **8/8 pass** | 全量输出已含 |
| `node scripts/build-client.mjs` | 成功，`client.js` **400,315 bytes** | `build-output.txt` |
| `node scripts/verify-dock-preview.mjs` | **16/16 pass**；7 张截图 + send case；断言覆盖 Dock 头/消息/告警、R-9 文件卡/图片缩略图/lightbox/plus 菜单/附件上传/发送 payload、槽位契约与顺序、QuestionCard、R-7 byline/工牌/总览/按钮/sticky/折叠、R-10 touches/对齐/重叠/勾选禁用、Composer 固定可见、无文档/方案/Composer/消息溢出、无运行错误 | `ui-preview-output.txt`、`dock-preview-result.json`、`dock-*.png` |
| `node scripts/verify-plan-ui-preview.mjs`（T-19，真实 PlanEditor + 最新 main/styles） | **9/9 场景 ALL PASS** | `plan-ui-preview-regression.txt`、`plan-*.png`；运行产生的 `docs/evidence/t19` 临时输出已 `git restore` |
| `node scripts/verify-board-preview.mjs`（T-38 回归，真实 Workbench + 最新 main/styles） | **13/13 pass**；`docs/evidence/t38` 截图/HTML 更新为当前状态（含修好的 `.cw-body` 与 Composer 固定） | `docs/evidence/t38/ui-preview-output.txt` |
| 范围核对 | `git diff --stat -- host package.json client/composer-core.js client/plan-view.js client/approval-prompts.js client/identity.js client/ledger-summary.js client/tokens.js` 为空；`git status -- docs/evidence/t19` 为空 | 命令输出 |

T-39 预览 16 项检查摘要：① Dock 头/工牌/角色/状态/原生会话/收起/宽度 420/376；② 消息头像/角色行/气泡层级/用户右对齐；③ 告警保留线性图标/标题/正文/操作且无 emoji；④ 消息文件卡；⑤ 待发送图片缩略图+文件卡 ready；⑥ lightbox 打开/alt/关闭；⑦ plus 线性图标+文件菜单、发送/询问进度/hint；⑧ 发送 `submitRequirement` payload（文本+2 附件+imageRef/fileRef）与清空/rail 移除；⑨ 槽位顺序/名称/契约/可点击；⑩ QuestionCard；⑪ R-7 byline/工牌/总览/按钮/sticky；⑫ 默认折叠与全部展开；⑬ Composer 固定可见 + Dock 滚动；⑭ R-10 对齐/重叠/勾选禁用；⑮ 无页面/方案/Composer/消息溢出（1920/1440/1024）；⑯ 无运行错误。全部通过。

---

## 5. 边界与后续

- **T-39 范围**：管家 Dock（对话/告警/问题卡/Composer/扩展槽位置与视觉）、方案确认卡（团队化 + R-7/R-10 展示与操作保持）、R-9 附件展示/发送/lightbox；**未重排**工程设置/团队设置页（T-40）、未做真实 DSH 重载与实拍（T-41）。
- **R-7 按钮语义**：方案卡保留 `编辑方案 / 确认并开始 / 放弃` 与编辑态 `添加任务 / 保存修改 / 完成编辑`；「驳回」在方案层对应既有「放弃/打回」行为，按 T-19 按钮集合约束未新增按钮；任务详情中打回/驳回/验收等原入口未改。
- **R-9 槽内容**：本任务未改润色、提示词/技能、建议卡的实际实现/数据；只保证槽名、extensionProps 契约、位置（suggestions 在输入上方、tools 在底部工具行）、空态不占高度与渲染可点击。预览里的槽内容为主机风格 stub，仅用于验证契约/布局/可交互。
- **图片消息**：消息图片缩略图仍走原 `/api/collab-workbench/image` 路由与 lightbox；预览用待发送图片缩略图验证 lightbox（消息图片 URL 在离线 file:// 预览不可加载，未伪造/替换生产路由）。
- **R-10 数据**：预览 fixture 使用与 host/T-19 相同的字段形状；生产数据仍由 host 返回的 `touches/alignment/overlapCheck` 驱动；未改 `plan-view.js`、`engine`、`approval-prompts.js` 或任何 host/任务/附件数据。
- **.cw-body 修复**：是 T-39 阶段发现并修复的布局缺陷（本应属于 T-36/T-38 布局范围），影响共享工作台高度约束；已用 T-39 预览的 Composer 固定可见/Dock 滚动断言与 T-38 看板回归验证；T-38 证据已同步重跑。
- **未提交 git**：T-36/T-37/T-38/T-39 改动均在 T-35 基线 `7970846` 之上，由 T-41 统一交付；T-19 证据未纳入本次（已还原）；T-38 证据因回归更新仍位于 `docs/evidence/t38/`。
- **真实 DSH 未重载**：沿用暂不重启约定；T-41 负责构建、全量回归、真实 DSH 重载核验与最终交付。

---

## 6. 复现命令

```powershell
cd "D:\DSH work\plugin creat\dsh-collab-workbench"

node scripts/build-client.mjs
node --test tests/dock-plan-ui.test.js
node --test "tests/*.test.js"
node scripts/verify-dock-preview.mjs
node scripts/verify-board-preview.mjs
# 可选：T-19 方案卡 376px 回归（会重写 docs/evidence/t19，运行后按需还原）
node scripts/verify-plan-ui-preview.mjs
```
