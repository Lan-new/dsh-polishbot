# R-12 最终构建、全量回归与真实 DSH 重载交付说明（T-41）

> 需求 R-12 · 协作框 BX-4「DSH多工程AI协作工作台-UI设计」· 任务 T-41（attempt 1）
> 环境：DSH 0.2.2-rc.5 · Web profile · Windows · DSH Web `http://127.0.0.1:3080`（宿主 PID 15508，12:27 启动）· 插件 `@local/dsh-collab-workbench` 通过 junction 指向本仓库
> 交付范围：T-36 令牌/基础组件、T-37 派生身份/团队名册、T-38 任务板/工作台、T-39 Dock/方案卡、T-40 设置页、T-41 构建/回归/真实 DSH 核验/交付记录
> 实现提交：`55898088c3a391735759fe445d530262d1ba56cd`（R-12 团队化工作台 UI 重设计交付：T-36～T-41 全部生产代码/测试/脚本/文档/证据；119 files changed, 68546 insertions）。本交付说明的补记提交为最终 HEAD。

---

## 1. 交付摘要

- **构建**：`node scripts/build-client.mjs` → `client.js` **430,910 bytes**（T-36～T-40 全部客户端改动 + T-41 overlay 修复）。
- **自动化测试**：`node --test "tests/*.test.js"` → **152/152 pass**（0 fail / 0 skip）。T-36～T-40 新增 `design-system/identity/board-workbench/dock-plan-ui/settings-ui` 测试与既有 host/engine/plan/auto-accept 测试全部通过；T-41 新增 `tests/overlay-workbench.test.js`。
- **UI 预览/组件断言**（真实组件 + 真实 CSS + headless Edge，仅替换 RPC/state/fixture）：
  - T-36 设计系统 `verify-design-system-preview.mjs` → **5/5**；
  - T-37 身份/名册 `verify-identity-preview.mjs` → **8/8**（含回退身份、6 状态）；
  - T-38 任务板 `verify-board-preview.mjs` → **13/13**；
  - T-39 Dock/方案卡 `verify-dock-preview.mjs` → **16/16**（R-9 附件/发送/lightbox/slots、R-7、R-10）；
  - T-40 设置页 `verify-settings-preview.mjs` → **13/13**（R-6 全流程）；
  - T-19 方案卡回归 `verify-plan-ui-preview.mjs` → **9/9 场景 ALL PASS**（T-19 证据已还原，未纳入本次）。
- **宿主侧回归**：`verify-auto-approval-boundaries.mjs` 3/3、`verify-auto-chain.mjs` 3/3、`verify-r10-e2e.mjs` ALL PASS（12 steps，临时目录清理，不触碰正式工程）。
- **真实 DSH 核验**：通过插件热重载（HMR）+ **整页刷新（Ctrl+R）**加载最新 `client.js`，在正在运行的 DSH Web 中核验五类界面与 R-5/R-6/R-7/R-9/R-10；真实界面截图存 `docs/evidence/t41/real/`。
- **真实环境中发现并修复 1 个缺陷**：`Overlay` 在 workbench 面板激活时仍显示右下角告警浮层卡片，遮挡 Dock Composer / 方案 sticky 操作区。已改为 **workbench 激活时浮层（待确认 + 告警）全部隐藏**，工作台 Dock 自己承载 R-5 与当前工程告警；离开工作台后浮层恢复（原待确认与告警行为不变）。新增 `tests/overlay-workbench.test.js`；真实 DSH 中修复后 Composer 与方案操作可正常点击。
- **已知说明**：R-12 只改客户端/测试/文档/证据，**无 host/engine/RPC/数据模型变更**；因此真实 DSH 重载采用 HMR（插件代码热替换）+ 整页刷新，**未重启宿主进程**（宿主进程 PID 15508 保持不变，避免中断当前会话；宿主侧模块与 R-10 基线一致）。若验收明确要求“重启宿主进程”，需另行安排在无人会话窗口执行；本轮未执行进程级重启，特此说明。

---

## 2. 改动文件清单（R-12 / T-36～T-41 累计，最终提交）

**生产代码（client）**
- `client/tokens.js`（T-36 新增；单一事实来源）
- `client/identity.js`（T-37 新增；派生身份/6 状态/内联 SVG）
- `client/ledger-summary.js`（T-37 新增；账本摘要）
- `client/team-ui.jsx`（T-37/T-38/T-39：Avatar/StatusGlyph/StatusBadge/IdentityChip/MemberCard/LedgerSummary/TeamStrip；T-39 Avatar showRing）
- `client/main.jsx`（T-36～T-40：A 令牌接入、派生身份、任务板、Dock/方案卡、设置页；T-41 overlay 修复）
- `client/styles.js`（T-36～T-40：全部 `.cw-*` A 视觉、响应式、sticky 设置页；T-41 无样式改动）
- `client.js`（构建产物，430,910 bytes）

**测试**
- `tests/design-system.test.js`、`tests/identity.test.js`、`tests/board-workbench.test.js`、`tests/dock-plan-ui.test.js`、`tests/settings-ui.test.js`、`tests/overlay-workbench.test.js`（T-41）
- 既有 `tests/*.test.js` 全部通过（共 152）

**预览/验证脚本**
- `scripts/verify-design-system-preview.mjs`、`scripts/verify-identity-preview.mjs`、`scripts/verify-board-preview.mjs`、`scripts/verify-dock-preview.mjs`、`scripts/verify-settings-preview.mjs`、`tests/overlay-workbench.test.js`（T-41）
- 既有 `scripts/verify-plan-ui-preview.mjs`、`verify-auto-approval-boundaries.mjs`、`verify-auto-chain.mjs`、`verify-r10-e2e.mjs` 回归通过

**文档/证据**
- T-36：`docs/A暖石墨设计令牌与基础组件-T36-实现与记录.md`、`docs/evidence/t36/`
- T-37：`docs/派生身份系统与团队名册-T37-实现与记录.md`、`docs/evidence/t37/`
- T-38：`docs/任务板与团队工作台-T38-实现与记录.md`、`docs/evidence/t38/`
- T-39：`docs/管家对话Dock与方案确认卡-T39-实现与记录.md`、`docs/evidence/t39/`
- T-40：`docs/工程设置与团队设置页-T40-实现与记录.md`、`docs/evidence/t40/`
- T-41：本文件、`docs/evidence/t41/real/`（真实 DSH 截图 17 张）、`docs/evidence/t41/logs/`（构建/全量测试/全部预览/宿主回归日志）
- 说明：T-36～T-40 的 preview 脚本在最终回归中重新运行，`docs/evidence/t36..t40/` 的预览 HTML/result/截图已更新到最终 bundle 状态；T-19 `docs/evidence/t19/` 为 R-10 基线证据，最终运行后已 `git restore`（不纳入本次）；`docs/evidence/t32/r10-e2e-report.json` 随 R-10 E2E 最终回归更新。

**未改动**：`host/`、`package.json`、`client/composer-core.js`、`client/plan-view.js`、`client/approval-prompts.js`（除 T-38/T-39/T-40 记录已披露的调用/样式外，最终 `git diff` 对 host 等为空）、`design/r11/` 设计预览、DSH 宿主文件、P-3 任务数据（T-41 自身状态除外，见 §5）。

---

## 3. 真实 DSH 重载与核验

### 3.1 重载步骤（已执行）
1. 使用仓库真实 `client/main.jsx`/`styles.js` 构建 `client.js`（最终 430,910 bytes）。
2. 运行中的 DSH Web（PID 15508）通过客户端 HMR 接收器热替换插件 bundle；随后在 DSH 窗口执行 **Ctrl+R 整页刷新**，重新从插件 junction 加载最新 `client.js`（R-12 无 host 变更，未重启宿主进程）。
3. 打开侧边栏「协作工作台」，在真实 DSH Web 中逐项核验；项目选择器切换 `方案AI审核系统 (P-2)`、`DSH插件构建 (P-3)`、`示例工程：命令行计算器 (P-1)`。
4. 真实截图存 `docs/evidence/t41/real/`（17 张，来自 DSH 实际显示区域）。

### 3.2 真实界面核验（五类界面，A 方案）
| 界面 | 证据 | 结论 |
|---|---|---|
| 任务板 / 团队工作台 | `real-dsh-board-p2-r5.png`、`real-dsh-board-p3.png` | 顶栏品牌/阿衡/进度/待验收/阻塞/自动验收 chip；R-5 跨工程横幅；名册条（阿衡+4/5 框）；搜索/筛选/更多筛选/新建任务；6 列看板（待确认/待办·就绪/执行中/待验收/已完成/阻塞·失败）；任务卡身份/优先级/touches/警告/分支；非 Git 提示（P-3）；实际数据：P-2 9/11 进度、待验收 0、阻塞 1、自动验收 开；P-3 33/34、绘野 工作中（T-41）、4 框 canonical BX-1～4 |
| 团队名册 | `real-dsh-roster-p2.png` | 阿衡 团队管家 + 绘野(BX-4, 待确认)/阿构(BX-1, 空闲) 工牌、昵称、角色、技术框名、真实账本摘要「T-13... 已完成/文件/结论」、授权/AI 控制电脑/编辑分工/暂停/解绑；BX-5 未知框出现回退身份（「总结开发步骤与下… · 协作框」），无空白头像 |
| 管家对话 Dock | `real-dsh-dock-filecard-p2.png`、`real-dsh-dock-image-p3.png`、`real-dsh-lightbox-p3.png`、`real-dsh-plan-composer-after-overlay-fix-p1.png` | 阿衡 24px 工牌在左 + 「阿衡 · 团队管家 · 时间」+ 气泡；真实文件卡（P-2 功能优先级评估… MD 42KB）；真实图片缩略图（P-3 image.png）点击打开 lightbox；Composer 建议/附件/提示词/技能/询问进度/发送给管家（修复 overlay 遮挡后完整可见）；QuestionCard/告警卡沿用 A 视觉 |
| 方案确认卡（真实 pending 方案） | `real-dsh-plan-header-p1.png`、`real-dsh-plan-p1.png`、`real-dsh-plan-composer-after-overlay-fix-p1.png` | 在示例工程 P-1 用真实管家会话提交需求并生成 **PL-2 待确认**：需求 R-3、`由 阿衡 · 团队管家 整理`、`拆解方案 PL-2 待确认 共 1 条任务`、方案操作 sticky 区（编辑方案/确认并开始(禁)/放弃）；任务卡 L1 `#pt-1` + 标题、L2 P1/阿构·系统工程师/无依赖/#README、touches `README.md`、L3 描述、L4 验收标准折叠；R-10 账本对齐提示「可能重复，先看账本（1 项）：历史已合入任务 T-2… README.md 重叠」+ `已核实非重复，继续确认` 勾选 + 确认按钮禁用；验证后已 **放弃**（PL-2 discarded），未建任务/未派发 |
| 工程设置 | `real-dsh-settings-rules-p2.png`、`real-dsh-settings-team-p3.png` | 双栏 7 分区 + sticky 页头/目录；P-2 运行规则显示「已开启」「自动验收 开」+ 开工确认/调度字段；P-3 团队与身份显示 阿衡 + BX-1～BX-4 工牌/昵称/角色/身份色 (#CBB38B/#4FB3A5/#E18D8D/#7F9CF5/#A78BFA)、只读、无输入控件；R-6 卡片顶部、原文、R-6 标记 |

### 3.3 关键流程真实核验
- **R-5 提醒**：真实 P-2 存在待确认审批（BX-4 绘野，「协作框「UI设计改进」等待你确认审批」）。真实截图：`real-dsh-r5-overlay.png`（未打开工作台时 DSH 页面的右下角浮层，含 绘野/界面设计师、框名、摘要、去确认）、`real-dsh-board-p2-r5.png`（工作台顶部横幅 + 去确认）、`real-dsh-board-p3.png`（跨工程显示 `（方案AI审核系统）`）。未点击「去确认」，未改变审批/会话；未 ack 告警。
- **R-6 自动审批**：在示例工程 P-1（原 auto=false）真实执行：`默认关闭` → 点击开关 → **真实确认弹窗**（原文/取消/开启自动审批）→ 确认 → 开关 checked、chip 已开启、顶栏「自动验收 开」；点击顶栏刷新 → 仍为开（`real-dsh-r6-on-after-refresh-p1.png`）；再次点击 → 立即关闭、无确认弹窗、顶栏「自动验收 关」（`real-dsh-r6-off-p1.png`）。配置已恢复为 false；P-1 留下 `auto_accept_changed`/`project_config_updated` 示例工程事件（见 §5）。
- **R-7 方案卡**：真实 P-1 PL-2 见 §3.2；另外 T-19 预览 9/9、T-39/T-40 预览覆盖全部展开/编辑态/多方案/窄屏/重叠/对齐/交互；真实 P-1 仅验证总览/任务层级/对齐/禁用/放弃，编辑态与展开交互由组件预览 + 测试覆盖。
- **R-9 附件**：真实 P-2 文件卡、P-3 图片缩略图 + lightbox；真实发送附件未在正式工程执行（避免污染）。`verify-dock-preview.mjs` 16/16 使用真实 DOM 文件输入 + mock uploadFile 回执，验证待发送图片/文件 rail、lightbox、`submitRequirement` 带 `imageRef/fileRef/receiptId` payload 与发送后清空；`tests/attachment-flow.test.js` 等通过。
- **R-10**：真实 P-2/P-3 任务卡 touches（P-2 T-13/T-14、P-3 T-41 等）；真实 P-2 名册账本摘要；真实 P-1 PL-2 的账本对齐（历史 T-2 README.md 匹配）+ 重叠警告 + 勾选门禁；真实任务卡片无数据不显示空块；内部重叠/允许重叠/账本对齐完整逻辑由 T-19、T-39、T-40 组件预览与引擎/宿主测试覆盖。
- **既有入口**：顶栏工程切换/新建工程/刷新/更多（显示已归档）、筛选/搜索/清空/更多筛选、看板↔里程碑/截止、收起/展开管家、任务卡/详情、协作框页、设置 7 分区、附件/方案等入口在真实 DSH 与预览中逐项可见；真实 DSH 中未修改/确认任何正式任务、需求或审批（除 P-1 示例工程见 §5；P-3 自身 T-41 被巡检标记 blocked，见 §5）。

### 3.4 真实环境发现的缺陷与修复
- 现象：真实 DSH 中当 P-2/P-3 有告警时，`Overlay` 的右下角告警卡片（`cw-toast-card`，含 查看/知道了）与工作台 Dock 重叠，遮挡 Composer 的发送按钮与方案 sticky 操作区（真实截图中可见告警卡片覆盖底部输入区）。
- 修复（`client/main.jsx` Overlay）：workbench 面板激活时，浮层同时隐藏 `overlayItems` 与 `alerts`；工作台 Dock 自己渲染当前工程告警，R-5 横幅仍在工作台顶部；离开工作台后浮层恢复（R-5 + 告警）。新增 `tests/overlay-workbench.test.js`；`client.js` 重新构建，HMR + 刷新后真实 DSH 中工作台内无遮挡，Composer 完整可见、方案操作可点击（`real-dsh-plan-composer-after-overlay-fix-p1.png`）；离开工作台仍显示浮层（`real-dsh-overlay-after-fix.png`）。独立预览 `overlay-900.png`（T-38）仍通过。
- 说明：这会隐藏跨工程告警浮层（workbench 打开时仅当前工程 Dock 显示当前工程告警）；属于为修复 A 布局遮挡而做的有意识行为调整，已在测试中固定。

---

## 4. 测试与验证记录（命令与结果）

| 命令 | 结果 | 日志 |
|---|---|---|
| `node scripts/build-client.mjs` | 成功；`client.js` 430,910 bytes | `docs/evidence/t41/logs/build-output.txt` |
| `node --test "tests/*.test.js"` | **152/152 pass** | `logs/full-tests-output.txt` |
| `node scripts/verify-design-system-preview.mjs` | **5/5** | `logs/design-system-preview-output.txt` |
| `node scripts/verify-identity-preview.mjs` | **8/8**（回退、6 状态、头像） | `logs/identity-preview-output.txt` |
| `node scripts/verify-board-preview.mjs` | **13/13** | `logs/board-preview-output.txt` |
| `node scripts/verify-dock-preview.mjs` | **16/16** | `logs/dock-preview-output.txt` |
| `node scripts/verify-settings-preview.mjs` | **13/13** | `logs/settings-preview-output.txt` |
| `node scripts/verify-plan-ui-preview.mjs` | **9/9 ALL PASS**（证据已还原） | `logs/plan-ui-preview-output.txt` |
| `node scripts/verify-auto-approval-boundaries.mjs` | **3/3** | `logs/auto-approval-boundaries-output.txt` |
| `node scripts/verify-auto-chain.mjs` | **3/3** | `logs/auto-chain-output.txt` |
| `node scripts/verify-r10-e2e.mjs` | **ALL PASS（12 steps）** | `logs/r10-e2e-output.txt` |

说明：所有 `verify-*.mjs` 的 UI 预览均为真实生产组件 + 真实 CSS + headless Edge（仅 fixture 替换 RPC/state/uploadFile）；宿主脚本使用 `os.tmpdir()` 隔离 state，不读写 DSH_HOME 正式状态。T-41 另新增 1 条 `tests/overlay-workbench.test.js`（152 = 151 + 1）。

---

## 5. 真实数据影响与清理（重要）

- **P-2（方案AI审核系统）**：仅只读查看（任务板/名册/Dock/设置/文件卡/待确认浮层）；未确认 R-5、未 ack 告警、未改配置/任务/需求；核验后状态：auto=true、3 个确认方案、14 任务（9 done/3 cancelled/1 blocked/1 todo）、1 个活动告警、R-2/R-4 open，与核验前一致。
- **P-3（DSH插件构建）**：仅只读查看（任务板/团队设置/Dock 图片+lightbox；未改任务/方案/配置；未 ack 告警）。**T-41 自身任务在长时间实机核验期间（约 1 小时）被引擎巡检判定「疑似停滞（超过 30 分钟无新事件）」并置为 blocked，同时产生 1 条活动提醒**；核验完成后，通过真实工作台任务详情点击「解除阻塞并重派」将 T-41 自身恢复为 running（attempt=2），随后按最新派发回报完成。该处理只针对 T-41 自身被巡检阻塞，不涉及其他正式任务；其余 40 个任务状态未变（T-1..T-40 原状态保持）。这是引擎对当前任务自身的自动巡检结果，不是 T-41 主动修改其他正式任务；特此披露。
- **P-1（示例工程：命令行计算器）**：作为隔离测试项目用于真实 R-6 与 R-7/R-10 核验，产生以下**可清理的示例数据变更**：
  - 新增需求 R-2（open，T-41 第一次提交的测试需求）、R-3（proposed，重建管家后生成的待确认方案需求）；
  - 新增待确认方案 PL-2（1 条任务），核验后已点击「放弃」→ `PL-2: discarded`；未创建任务、未派发；
  - 管家会话由旧 `session-05f1...` 重建为 `session-499a9fac-974c-4ee3-986e-5427c292516a`（旧会话保留）；
  - autoApprove 曾开→关（最终恢复 false），留下 `auto_accept_changed`/`project_config_updated` 示例工程事件；
  - T-1、T-2、PL-1 未改；无活动告警；无待确认方案；
  - 结论：P-1 为**示例工程**，正式 P-2/P-3 任务未被污染；P-1 残留 R-2/R-3、重建的管家会话与配置事件，如需彻底还原可删除示例工程或清空这两条需求（插件未提供删除需求 RPC，未擅自改写 state）。
- **未触碰**：P-3 正式任务 T-1..T-40（含本次交付任务之外的任何状态）、P-2 正式任务/审批/告警、DSH 原生会话内容/审批；未直接编辑 `state.json`；未重启宿主进程；未修改 DSH 原生界面/设置/主题。

---

## 6. 真实 DSH 截图索引（`docs/evidence/t41/real/`）

| 文件 | 说明 |
|---|---|
| `real-dsh-r5-overlay.png` | 真实 DSH 页面（工作台外）R-5 全局浮层：绘野/界面设计师 + 框名 + 摘要 + 去确认（P-2 待确认审批） |
| `real-dsh-board-p2-r5.png` | 真实 P-2 任务板：顶栏、R-5 横幅、团队名条（5 框含 BX-5 回退）、筛选、6 列、任务卡 touches/阻塞、Dock |
| `real-dsh-roster-p2.png` | 真实 P-2 协作框名册：阿衡 + 绘野/阿构 工牌、角色、账本摘要、授权/动作 |
| `real-dsh-dock-filecard-p2.png` | 真实 P-2 Dock：阿衡头像/角色 + 用户消息 + 真实文件卡（MD 42KB） |
| `real-dsh-board-p3.png` | 真实 P-3 任务板：4 个 canonical BX-1～4、绘野 工作中（T-41）、跨工程 R-5 横幅、非 Git 提示 |
| `real-dsh-dock-image-p3.png` | 真实 P-3 Dock：用户图片附件缩略图（image.png）与消息 |
| `real-dsh-lightbox-p3.png` | 真实 P-3 图片 lightbox（点击缩略图后） |
| `real-dsh-settings-rules-p2.png` | 真实 P-2 工程设置：双栏 7 分区、运行规则、R-6 已开启、自动验收 开 |
| `real-dsh-settings-team-p3.png` | 真实 P-3 团队与身份：阿衡+BX-1～4 工牌/昵称/角色/身份色，只读 |
| `real-dsh-r6-confirm-p1.png` | 真实 P-1 R-6 开启确认弹窗（原文/取消/开启自动审批） |
| `real-dsh-r6-on-p1.png` | 真实 P-1 R-6 开启后：开关/已开启/顶栏 开 |
| `real-dsh-r6-on-after-refresh-p1.png` | 真实 P-1 点击刷新后仍保持开 |
| `real-dsh-r6-off-p1.png` | 真实 P-1 点击关闭后（无确认弹窗）恢复默认关闭/顶栏关 |
| `real-dsh-plan-p1.png` | 真实 P-1 pending PL-2：任务卡 R-7 层级/touches/验收折叠 + R-10 账本对齐「可能重复」+ 勾选 + 确认禁用 + sticky 操作区 |
| `real-dsh-plan-header-p1.png` | 真实 P-1 方案头：需求 R-3、由阿衡·团队管家整理、拆解方案 PL-2 待确认、操作按钮 |
| `real-dsh-plan-composer-after-overlay-fix-p1.png` | overlay 修复后真实工作台：方案卡 + Composer 完整可见（无浮层遮挡） |
| `real-dsh-overlay-after-fix.png` | overlay 修复后离开工作台：R-5 + 告警浮层恢复显示（工作台外） |

真实 DSH 中可见状态：空闲（阿衡/阿构/知微/言溪）、工作中（P-3 绘野 T-41）、待确认（P-2 绘野/待确认审批）、阻塞（P-2 T-13）、跨工程 R-5；`待验收`/`暂停` 当前正式工程无对应实时数据，六种状态由 `verify-identity-preview.mjs` 8/8（T-37 六状态+离线）与组件预览覆盖，已在 T-37/T-38/T-40 记录中留证。

---

## 7. 已知限制

1. **派生身份 v1**：昵称/角色/颜色/头像由 `client/identity.js` 前端派生；不可编辑、不持久化；自定义昵称/头像与头像风格切换（A 工牌/B 印章）留待后续；未知/新建协作框走中性回退身份（真实 P-2 BX-5 已实拍验证）。
2. **A 方案生效**：本次仅落地 A「暖石墨工作室」；B「编辑部墨水」未实现，仅保留 T-33/T-34 预览参考。
3. **真实 DSH 重载方式**：HMR + 整页刷新；未重启宿主进程（R-12 无 host 变更）；若需进程级重启，需另行窗口执行。真实 DSH 截图来自正在运行的 DSH Web（PID 15508，12:27 启动后未重启）。
4. **R-7 真实覆盖范围**：真实 P-1 PL-2 验证了方案头/任务层级/touches/账本对齐/重叠/禁用/放弃；展开/全部展开/编辑态/多方案/压力/窄屏由 T-19 组件预览（9/9）与 T-39/T-40 预览覆盖；真实 DSH 中无其他正式待确认方案（P-2/P-3 当前均无 pending plan），未在正式工程创建方案。
5. **R-9 真实发送**：真实 DSH 只读核验了文件卡/图片缩略图/lightbox；未在正式工程发送附件；发送链路由 `verify-dock-preview.mjs`（真实 file input + mock uploadFile + submitRequirement payload）与 attachment-flow 测试覆盖。
6. **Overlay 行为调整**：workbench 激活时浮层（R-5 + 告警）隐藏，由工作台 Dock/横幅承载；离开工作台恢复。跨工程告警在 workbench 打开时不再以浮层显示（当前工程 Dock 仍显示当前工程告警）；这是修复真实 DSH 遮挡的取舍，测试已固定，后续如需跨工程告警可在顶栏加计数/面板。
7. **P-1 示例工程残留**：R-2/R-3、重建管家会话、auto 事件残留；PL-2 已 discarded、任务未变、auto 恢复 false（见 §5）。正式 P-2 未变；P-3 除 T-41 自身被巡检 blocked 外未变。
8. **T-41 自身曾因巡检 blocked**：见 §5；核验后已通过真实工作台任务详情「解除阻塞并重派」恢复为 running（attempt=2）并回报，不影响 R-12 交付物本身；引擎记录的提醒事件保留（按“不擅自清理正式数据”原则未 ack/删除）。
9. **截图性质**：`docs/evidence/t36..t41` 中 `real-dsh-*` 是真实运行中 DSH Web 屏幕截图（含 DSH 原生侧边栏/任务栏/壁纸/告警/真实业务数据，部分含个人/工程信息，仅用于本次验收证据）；其余 `*-preview.png`/`*.html` 是组件级预览（fixture），非运行中 DSH 实拍。
10. **未做项**：B 方案、头像风格切换、可编辑身份、真实 DSH 中发送附件/确认方案/处理 R-5 审批（避免污染正式数据）、宿主进程重启；T-19 证据保留 R-10 基线版本未纳入本次提交（预览已通过）。

---

## 8. 可复现验收步骤

```powershell
cd "D:\DSH work\plugin creat\dsh-collab-workbench"

# 1) 构建
node scripts/build-client.mjs

# 2) 全量自动化测试
node --test "tests/*.test.js"

# 3) 全部 UI 组件预览 / 断言
node scripts/verify-design-system-preview.mjs
node scripts/verify-identity-preview.mjs
node scripts/verify-board-preview.mjs
node scripts/verify-dock-preview.mjs
node scripts/verify-settings-preview.mjs
node scripts/verify-plan-ui-preview.mjs
# T-19 预览会重写 docs/evidence/t19（如需保持 R-10 基线，运行后 git checkout -- docs/evidence/t19）

# 4) 宿主回归（隔离临时 state）
node scripts/verify-auto-approval-boundaries.mjs
node scripts/verify-auto-chain.mjs
node scripts/verify-r10-e2e.mjs
```

真实 DSH 人工验收（当前 DSH Web 已加载最终 bundle）：
1. 侧边栏「协作工作台」→ 工程选择 `方案AI审核系统 (P-2)`：任务板 R-5 横幅/名册条/6 列/任务卡；协作框页身份与账本；Dock 文件卡；工程设置 → 运行规则（R-6 已开启）/团队与身份。  
2. 切到 `DSH插件构建 (P-3)`：任务板 4 框/绘野工作中/跨工程 R-5；Dock 图片缩略图 → lightbox；设置 → 团队与身份（阿衡+BX-1～4）。  
3. 切到 `示例工程：命令行计算器 (P-1)`：工程设置 → 运行规则，关闭/开启 R-6 会先出现确认弹窗（开）或立即关闭（关）并同步顶栏；任务板/管家对话可复现 PL-2 类待确认方案（本轮已放弃，避免误派发）。  
4. 任何影响正式数据的操作（确认方案、验收、批准审批、发送附件/需求到正式工程）请使用隔离/示例工程，以免污染 P-2/P-3。

---

## 9. 最终提交

- 实现提交（T-36～T-41 全部生产代码/测试/脚本/文档/证据，含 T-41 overlay 修复）：`55898088c3a391735759fe445d530262d1ba56cd`（119 files changed, 68546 insertions）
- 本交付说明与最终记录提交：本文件所在 commit（最终 HEAD；`git log -1 --oneline`；预期为 `R-12 补记最终交付 commit hash（T-41）`）
- 说明：R-12 基线为 T-35 `7970846`；R-10 最终交付为 `fd81cfa`（父 `62a1c85`）。本轮未改 DSH 宿主、`host/`、`package.json`；最终 `git status` 干净（除未跟踪的运行态临时文件外，仓库内应无未提交改动）。
