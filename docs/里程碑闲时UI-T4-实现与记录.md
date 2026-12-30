# 里程碑闲时自主调度 UI（闲时勾选 / 状态 / 峰值暂停展示）— T-4 / R-8 实现与记录

> **后续修正（2026-12-29）**：本文件记录 T-4 初始实现；其中默认时段「00:30–08:30」与对应说明文案已过时。现行默认时段为 DeepSeek API 官方口径（北京时间周一至周五不含中国法定节假日 09:00–12:00、14:00–18:00 为高峰，其余含周末及法定节假日全天为闲时），并新增工程设置自定义；详见 `docs/R-8-闲时口径修正与工程自定义时段.md`。

> 工程：DSH 插件构建 · 任务：T-4（R-8 里程碑自主时间「闲时」勾选与状态展示，前端 UI，attempt 1）
> 依赖：T-3 已落地 `OFF_PEAK_SCHEDULE`、`offPeak` 里程碑字段、`paused` 任务状态与审计动作（契约见 `docs/里程碑闲时自主调度-T3-实现与契约.md`）
> 范围：仅本任务 worktree 内的 `dsh-collab-workbench` 客户端 UI；未触碰工程目录、T-3 宿主代码、`state.json` 与真实 DSH。仅消费 T-3 既有 RPC 字段，**未新增任何后端接口/字段**。
> 验证口径：组件级 headless 预览（真实 `Workbench` 组件 + 真实 `styles.js`，仅桩 RPC/快照），未做真实 DSH 重载与实机验证（见 §5）。

---

## 1. 结论

在 A「暖石墨工作室」设计语言下，为 T-3 的闲时自主调度补齐可见、可操作的界面：

1. **闲时勾选（里程碑新增/编辑）**：`MilestoneModal` 新增「闲时（DeepSeek 半价时段）」复选框，`aria-label="闲时（DeepSeek 半价时段）"`；旁列窗口 `北京时间（UTC+8）00:30–08:30`（优先取 `snapshot.offPeakWindow`，缺失时按本地墙上时间回退）、当前时段（当前闲时/当前峰值）与下一闲时/闲时结束时间；注明左闭右开与「以 DeepSeek 官方现行半价时段为准」；说明可直接勾选（无需开始时间）也可与上方「开始时间」组合为双门，取消勾选并保存即不再按闲时调度。打开时由 `milestone.offPeak === true` 回显；保存走既有 `saveMilestone` 并附带严格布尔的 `offPeak`；保存失败以 `role="alert"` 显示可读错误（`rpc` 对非 2xx 响应优先读取 JSON `error`）。仅改 `offPeak`/`startAt` 时清停止标记、相同值保存保留停止标记的语义由 T-3 后端负责，UI 文案已说明。
2. **状态展示**：`milestoneAutonomyInfo` / `taskAutonomyInfo` 消费 T-3 快照字段（`autonomyStatus/Active/Reached/Reason`、`offPeakActive/Phase/NextStartAt/NextEndAt/PausedTaskCount`、任务 `status:paused` 与 `offPeakPaused*`），区分：
   - 闲时运行中（窗口内且门满足，`active`）；
   - 等待闲时（峰值暂停）（`scheduled` + `outside_off_peak`）；
   - 计划开始（闲时）（`scheduled` + `not_reached`，含 startAt 的双门）；
   - 峰值暂停（任务 `paused`）；
   - 自主进行中 / 计划开始 / 自主已停 / 开始时间无效（原有手动/自定义规则保持不变）。
   里程碑头、自主面板、任务卡、任务详情、设置里程碑行、方案卡自主范围提示均使用同一套 helper 与 `offPeakWindow` 时区格式。
3. **一键关闭/停止**：里程碑头、自主面板、里程碑弹窗提供「关闭闲时」（`saveMilestone` 传 `offPeak:false`，保留原 `startAt`，toast 说明是否仍按自定义时间）、「停止自主」（`stopMilestoneAutonomy`，纯闲时里程碑亦可停止）、「清除开始」（仅当有 `startAt`，说明闲时勾选保持不变）；编辑按钮在 offPeak-only 时显示「编辑闲时」，有 `startAt` 显示「编辑开始」，无设置显示「设置开始」。已发生的审计记录不撤销。
4. **暂停任务展示**：任务卡 `paused` 警告条显示「峰值暂停：保留原 attempt/分支/worktree/进度，等待下一闲时 MM-DD HH:mm 自动恢复；可手动取消任务」，状态/自主 tag 为「峰值暂停」；任务详情显示暂停 chip、峰值暂停 banner 与可手动「取消任务」；顶部统计在 `counts.paused > 0` 时出现「暂停」chip。
5. **看板与时间视图**：看板保持 6 列，`running` 列同时容纳 `running` 与 `paused`（暂停卡显示暂停状态/警告，不新增列）；`TIME_STATUS_GROUPS` 新增「暂停」组（`paused`，空组自动隐藏）；时间视图里程碑头显示闲时窗口与当前时段，并带 `data-offpeak`。
6. **自主面板与审计**：`AutonomyPanel` 把含 `offPeak` 的里程碑纳入追踪，新增闲时摘要行（label/窗口/当前时段/下一闲时）；审计新增动作标签 `峰值自动暂停`（`task_paused_off_peak`）、`下一闲时自动恢复`（`task_resumed_off_peak`）与「闲时」tag，说明文字补充关闭闲时。
7. **无回归**：非 offPeak 的 T-51 手动词条/标签/操作保持原样；未改 T-47 分组、折叠与筛选；未新增第 7 列；styles 新增 24 行全部 A 令牌（无裸色值/无新增玻璃层/无 `backdrop-filter`）。

---

## 2. 改动文件

- `client/main.jsx`：
  - 新增 `OFF_PEAK_FALLBACK`、`fmtOffPeakAt`、`offPeakWindowDisplay`、`autonomyStartLabel`；扩展 `AUTONOMY_STATUS_META`（`paused`）、`AUTONOMY_ACTION_LABEL`（2 个新动作）、`STATUS_LABEL`（`paused`）；
  - `milestoneAutonomyInfo` / `taskAutonomyInfo` / `planAutonomyScope` 增加 `offPeakWindow` 参数并处理 offPeak-only、双门、峰值等待、not_reached、stopped、invalid、paused；
  - `MilestoneModal`：`offPeak` state/复选框/窗口与时段说明/保存附带 `offPeak`/toast/错误 `role="alert"`；
  - `TimeView`：`offPeakWindow`/`onClearOffPeak`，`is-offpeak` + `data-offpeak`，开始标签、编辑/停止/关闭闲时/清除开始按钮；
  - `AutonomyPanel`：`offPeakWindow`/`onClearOffPeak`、追踪 `offPeak`、闲时摘要行、行内操作与审计标签；
  - `TaskCard` / `TaskDetailModal`：`offPeakWindow`，paused 警告/banner/chip、新自主标签与说明、手动取消入口；
  - `SettingsView` / `PlanEditor` / 看板方案卡：`offPeakWindow` 传递与里程碑行/范围提示；
  - `WorkbenchInner`：`clearMilestoneOffPeak` 回调；`byColumn.running` 含 `paused`；顶部「暂停」chip；向各组件传 `snap?.offPeakWindow` 与 `onClearOffPeak`；`rpc` 非 2xx 读取 JSON error。
- `client/styles.js`：新增 `/* T-4/R-8 off-peak ... */` 区块 24 行（面板闲时行、模态畴字段、暂停组/状态/chip/tag/卡片、统计点、窄屏换行），全部 `--cw-*` 令牌。
- `client.js`：重建 **533,338 bytes**。
- `tests/off-peak-ui.test.js`（新增，5 条）：模态闲时复选框/窗口/保存/回显/错误；offPeakWindow 回退与时段文案；状态标签（含双门与 stopped/invalid/paused）；视图/面板/审计/暂停卡与关闭闲时操作；CSS 令牌化/无新接口。
- `tests/autonomy-ui.test.js`、`tests/board-workbench.test.js`、`tests/settings-ui.test.js`：T-51 既有静态 marker 适配新签名/新文案（语义不变）。
- `tests/dock-plan-ui.test.js`、`tests/time-milestone-view.test.js`：仅统一 LF 行尾，无内容改动。
- `scripts/verify-offpeak-ui-preview.mjs`（新增）：真实组件 + 可变 mock 快照（复刻 T-3 状态转换与 `saveMilestone` 校验/失败模拟/重开回显），8 个场景 10 项断言 8 张截图。
- `docs/evidence/t4/`（新增）：预览 HTML/结果 JSON、8 张截图、构建日志、测试日志、回归日志与 `regression-summary.txt`。
- 本记录：`docs/里程碑闲时UI-T4-实现与记录.md`。

**未改**：`host/` 全部、`client/tokens.js`、`client/identity.js`、`client/team-ui.jsx`、`client/plan-view.js`、`client/composer-core.js`、`design/`、其他 T-* 证据目录（预览回归后已还原到 HEAD）。

---

## 3. 验证命令与结果

均在 worktree 内层 `dsh-collab-workbench` 下执行（Node + 本机 Edge headless）：

| 命令 | 结果 |
| --- | --- |
| `node scripts/build-client.mjs` | `client.js written (533338 bytes)` |
| `node --test tests/off-peak-ui.test.js` | 5/5 通过 |
| `node --test "tests/*.test.js"` | **210/210 通过**（10.5s） |
| `node scripts/verify-offpeak-ui-preview.mjs` | **10/10 通过**，8 张截图 |
| `node scripts/verify-autonomy-ui-preview.mjs` | 12/12 通过 |
| `node scripts/verify-milestone-time-preview.mjs` | 15/15 通过 |
| `node scripts/verify-board-preview.mjs` | 13/13 通过 |
| `node scripts/verify-settings-preview.mjs` | 13/13 通过 |
| `node scripts/verify-box-identity-preview.mjs` | 9/9 通过 |
| `node scripts/verify-plan-ui-preview.mjs` | ALL PASS |
| `node scripts/verify-dock-preview.mjs` | 16/16 通过 |
| `node scripts/verify-design-system-preview.mjs` | 5 项全部通过 |

日志：`docs/evidence/t4/build-output.txt`、`full-tests-output.txt`、`off-peak-ui-tests-output.txt`、`offpeak-preview-output.txt`、`regression-*.txt`、`regression-summary.txt`。

预览注意：脚本的 `DSH_CHECKOUT` 默认指向 `D:/dsh-0.2.2-rc.5`（React 18 成对）；`D:/dsh-0.4.0-rc.1` 的 pnpm 只有 react-dom@19，会触发 React #525/#527。预览中 `window.__t4Phase` 用于切换峰值/闲时，mock 只复制 T-3 状态转换，非真实调度器。

---

## 4. 预览场景与截图（`docs/evidence/t4/`）

| 场景 | 断言要点 | 截图 |
| --- | --- | --- |
| 峰值时看板 | 闲时光窗行（label/时区/当前峰值/下一闲时）；M-1「等待闲时（峰值暂停）」、M-2「计划开始（闲时）」、M-3 手动「自主进行中」不变、M-4 不显示 | `offpeak-board-peak-1440.png` |
| 暂停任务卡 | T-1 暂停/峰值暂停/下一闲时警告；T-2 就绪「闲时运行中」；M-2 任务「计划开始（闲时）」；手动 T-4「自主中」；M-4 任务无标签 | 同上 |
| 审计 | 新动作「峰值自动暂停」「下一闲时自动恢复」带「闲时」tag；原有 T-50 标签保留 | 同上 |
| 暂停任务详情 | 顶部「暂停」chip、峰值暂停 banner（下一闲时/窗口/保留进度/可手动取消）、手动取消按钮、审计行 | `offpeak-task-paused-1440.png` |
| 闲时时时间视图 | M-1「闲时运行中」+ 窗口、M-2「计划开始（闲时）」+ 窗口+开始、M-3 手动不变、M-4 无 chip；关闭闲时/停止自主/清除开始操作 | `offpeak-time-off-1440.png` |
| 峰值时时间视图（1440/1024/760） | M-1「等待闲时（峰值暂停）」、M-2「计划开始（闲时）」、M-3 不变；「暂停」组含 T-1；窄屏无行/区块/视图/文档溢出 | `offpeak-time-peak-1440.png`、`-1024.png`、`-760.png` |
| 里程碑弹窗 | 勾选闲时（复选框已选 + 北京时间窗口 + 当前峰值/下一闲时）→ 保存 `offPeak:true` → 重开已选（回显）→ 保存失败显示可读错误且仍可编辑 → 取消勾选保存 `offPeak:false` → 重开未选；M-1 已选 + 等待闲时（峰值暂停）+ 停止自主按钮 | `offpeak-modal-1440.png` |
| 关闭闲时 | 闲时阶段 M-1 运行中 → 点击「关闭闲时」→ `saveMilestone offPeak:false` → M-1 disabled/无 chip/无开始、T-1 失去「闲时运行中」tag、审计历史保留 | `offpeak-disable-1440.png` |

截图已逐张目视复核：文案、状态、窗口显示、暂停组与操作按钮均正常，无裁切/横向溢出。

---

## 5. 限制与交接说明

- **真实 DSH 重载未验证**：本次新增的 `client.js` 与 T-3 的宿主调度逻辑都需要刷新/重载 DSH 后才在真实工作台生效；本次只做了组件级 headless 预览，不声称真机已验证。T-3 宿主定时器/调度/状态持久化由 T-3 的宿主测试覆盖。
- **数据来源**：界面状态与操作完全由真实快照字段驱动（`offPeak`、`autonomyStatus/Reason`、`offPeakWindow`、`paused`、`offPeakPaused*/Resume*`），预览 mock 仅复制这些状态转换。
- **契约边界**：未新增 RPC/字段；「关闭闲时」复用 `saveMilestone(offPeak:false)` 并保留原 `startAt`；「停止自主」在有 `startAt` 或 `offPeak=true` 时可用（T-3 契约）。
- **预览脚本环境**：需 `D:/dsh-0.2.2-rc.5`（或 `DSH_CHECKOUT` 指向 React/react-dom 同版本成对可用的 checkout），并需本机 Edge；`EDGE_PATH` 可覆盖。
- **回归证据**：`docs/evidence/t4/regression-*.txt` 记录了 8 个既有预览的输出；脚本运行时会改写 `docs/evidence/t19/t36/t38/t39/t40/t46/t47/t51/`，本次已 `git checkout HEAD --` 还原，不在提交中。
