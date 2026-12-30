# R-19 真实 DSH 全面自主端到端核验、回归与交付说明（T-52）

- 任务：T-52「R-19 真实 DSH 全面自主端到端核验、回归与交付」（attempt 1，BX-1，P2）
- 日期：2026-12-28
- 状态：**真实 DSH 重载后端到端 24 项检查 ALL PASS；全量测试 197/197（32 个测试文件）；T-51 自主 UI 预览 11/11；测试项目/临时目录/工作树已清理；profile 临时注释已恢复；准备并已提交交付 commit（见 §7）**。
- 运行环境：真实运行中的 DSH Web `http://127.0.0.1:3080`（DSH 0.2.2-rc.5，`web` profile，未重启进程，PID 保持不变）；插件 `@local/dsh-collab-workbench` 以 `link:D:/DSH work/plugin creat/dsh-collab-workbench` 挂载；真实 LLM 会话（deepseek-flash）与真实 git/worktree/审批链路。
- 证据目录：`docs/evidence/t52/`；真实运行脚本：`scripts/verify-t52-real-dsh-e2e.mjs`。

## 1. 改动文件与范围（T-52）

T-52 本任务只新增/修改以下交付物（不修改其他任务负责的功能文件；真实核验中发现的 0 个产品缺陷，未改 host/client 逻辑）：
- 新增 `scripts/verify-t52-real-dsh-e2e.mjs`：真实 DSH Web/会话/插件 RPC 驱动的端到端验证脚本（本地浏览器 cookie 由本机 DSH 凭据推导，不输出/落盘密钥；创建隔离临时项目/工作区/真实 DSH 会话，结束后取消未完成任务、删除测试项目、清理测试工作树/临时目录/外部审批文件）。
- 新增 `docs/evidence/t52/`：
  - `real-dsh-e2e-log.txt`、`real-dsh-e2e-report.json`（24 项检查、环境/清理摘要）；
  - `p1-active-snapshot.json`（自主生效时里程碑/方案/任务视图与审计）、`p1-cleared-snapshot.json`（清空开始时间后的里程碑/范围外任务/无新增审计）；
  - `p1-autonomy-audit.json`、`p1-autonomy-events.json`、`p2-autonomy-audit.json`、`p2-snapshot-evidence.json`；
  - `box-session-evidence.json`、`box-session-approval-events.json`（真实 box 会话工具调用与 `approval/asked`/`approval/decided` 事件）、`steward-session-events.json`（真实管家会话事件摘要）；
  - `autonomy-ui-preview-output.txt`（T-51 预览回归 11/11）；
  - `real-dsh-reload-and-cleanup.json`（HMR 重载/profile 恢复/正式工程与临时数据清理核对）；
  - `tests-output.txt`（全量 197/197）。
- 新增本交付说明 `docs/R-19-真实DSH全面自主核验与交付说明-T52.md`；同步 `docs/功能清单.md` §42、`docs/需求与工作清单.md` 时间线/待办/注意事项、`README.md`。
- **当前工作树中 R-13/R-14/R-16/R-19 等既有未提交改动的处理**：全部纳入本次交付提交（见 §7）；未丢弃/覆盖任何既有产物。包括但不限于 T-42/T-43（分工/编排模式与界面文案）、T-45/T-46（协作框自定义身份后端/UI）、T-47（里程碑/截止视图）、T-49（overlapSummary 与管家汇报口径）、T-50/T-51（里程碑开始时间与全面自主引擎/UI）、T-51 回归刷新的 `docs/evidence/t36..t40/t46/t47` 预览产物、`client.js` 最新构建（510,018 bytes）。T-44/T-48 此前工作台状态已取消（无独立产物）；本任务不重复实现/不修改其范围。
- 未改：DSH 核心/宿主/跨插件接口；P-3 正式任务/里程碑/账本未被本验证脚本写入；仅真实 DSH 宿主按正常定时器巡检/插件 HMR 重载。

## 2. 真实 DSH 重载（CLIENT/HOST 改动生效）

- **重载方式**：未重启运行中的 DSH Web 进程（避免中断会话）；通过修改 profile `cordis.patch.yml` 内容（临时追加一行注释）触发 DSH `dsh-hmr` 的 profile reconcile：watcher 重新读取 profile patch → 比较已加载模块文件 → 停止并重新加载已变化的 `collab-workbench` 插件模块（host `host/engine.js`、`host/index.js` 及关联模块）；随后浏览器/测试通过真实插件 HTTP RPC 验证新代码生效。`client.js` 先由 `node scripts/build-client.mjs` 重新构建为最新 510,018 bytes（与 `client/main.jsx`、`client/styles.js` 一致）。
- **重载前后证据**：重载前真实 `state(P-3)` 中 `project` 无 `autonomyAudit`、milestone 无 `startAt/autonomyStatus`；重载后 `state(P-3)` 返回 `autonomyAudit` 且 milestone 带 `startAt/autonomyStoppedAt/autonomyStatus/autonomyActive/autonomyReached`（`real-dsh-e2e-log.txt` 第 1 条检查通过）。
- **恢复**：验证结束后将 profile `cordis.patch.yml` 恢复为验证前内容（临时注释已移除）；恢复触发再次 HMR reconcile，随后再次确认 `P-3` 仍加载 T-50 字段、`autonomyAudit` 存在、正规工程仍为 P-2/P-3/P-4/P-5（`real-dsh-reload-and-cleanup.json`：`profilePatchRestoredNoT52Comment:true`、`p3HasT50Fields:true`）。未修改任何权限预设/审批策略/凭据/DSH 核心文件；无需恢复的临时权限（本次未调整权限设置）。
- **真实 GUI 截图说明**：本次真实核验证据为运行中 DSH 的真实 RPC/状态快照、真实会话事件日志与自主审计 JSON（验收口径 1 明确「真实截图或日志证据」；口径 2「界面或记录」）。真实 DSH GUI 的自主界面展示由 T-51 组件级预览 11/11 与截图覆盖（`docs/evidence/t51/autonomy-*.png`，见 T-51 记录）；未额外对真实临时项目做 GUI 截屏（测试项目已按清理要求删除）。

## 3. 真实 DSH 端到端场景与结果（`scripts/verify-t52-real-dsh-e2e.mjs`，最终运行 24/24 PASS）

最终运行记录（2026-12-28T04:47:33Z–04:49:45Z，即本地 12:47–12:49；见 `real-dsh-e2e-log.txt` / `real-dsh-e2e-report.json`）：

### P1 成功/审批/自动回答/清空停止（临时工程 `P-13`，真实 steward + 真实 box 会话，deepseek-flash）

1. **准备**：临时工作区 `dsh-t52-p1-EeTkSk`；创建工程 `R19-自主E2E-…`（真实 steward 会话由 createProject 创建）；配置 `vcs.enabled=false`、`gates.startConfirmMode='task'`、`acceptance.autoApprove=false`；创建真实 box 会话（standard preset，真实 agent）并绑定 BX-1、授权管家操控。
2. **历史重叠来源**：真实 box 会话通过 `collab_report_task` 回报 `T-1` 完成 `changedFiles=["host/shared.js"]`；人工 `acceptTask` 标记 done（RPC），账本/历史带 `host/shared.js`。
3. **里程碑**：`M-1「R19-M-Auto」` 先设远未来开始时间；随后等待真实管家提出方案。
4. **真实管家**：通过真实引擎 `submitRequirement` 提交带明确工具参数的需求；真实 steward 会话调用 `collab_propose_plan` 生成 **PL-1 待确认 2 条任务**（均在 `R19-M-Auto` 下，touch `host/shared.js` 与 `host/answer.js`，第二条依赖第一条）——在开始时间前保持 pending、未创建任务。
5. **开始时间前时间门**：同里程碑下手工任务 `T-2`（时间门工作包）通过 RPC `addManualTask` 创建并人工 `confirmGate2`；状态 `ready`、`gate2Approved=true`、`holdReason=等待里程碑「R19-M-Auto」开始时间（…）到达后再派发`，未派发；PL-1 仍 pending、无方案任务创建（检查通过）。
6. **切换到近未来开始时间**：`saveMilestone` 将 `startAt` 改为 `2026-12-28T12:49`（最近可达分钟；脚本等待约 71s）。**此后脚本不再向任何会话发送提示/不点击任何审批/确认按钮，仅轮询真实状态。**
7. **到点自动推进（无用户操作）**：
   - 真实引擎 5s 巡检触发 `_autonomyTick` → **自动确认 PL-1**；`overlapReview.external=1`（历史 `host/shared.js`），`allowOverlap=true`/`allowDuplicate=true` 自动放行并保留 `overlap_acknowledged` 事件/`autonomyAudit`；创建任务 `T-3`（审批工作包）、`T-4`（自动回复工作包）；`T-2` 仍在队列。
   - **自动 gate2**：`T-3` 自动 `gate2Approved=true`，其任务级 `overlapReview` 同样自动放行并留痕。
   - **真实命令/工具审批自动放行**：`T-3` 在真实 box 会话中调用 `pwsh` 工具，以 `sandbox_permissions="danger-full-access"` 写工程外临时文件；真实 DSH 发出 `approval/request`（`approval/asked` 记录 toolName=`pwsh`、callId、reason=`escalate sandbox to danger-full-access: …`）；**插件在 `approval/request` waterfall prepend 监听中自动返回 `'allowed-once'`，无任何人工点击**；会话日志 `approval/decided` = `allowed-once`（1 asked / 1 decided）；引擎 `autonomyAudit` 新增 `approval_allowed`（toolName=`pwsh`、callId、milestoneId=`M-1`、basis），并写任务事件 `autonomy_approval_allowed`；工程外临时文件实际写入内容 `r19-approval-ok`；随后 box 通过真实 `collab_report_task` 回报 `done`，**自动验收通过**（`autoAccepted=true`、audit `task_accepted`），`T-3` done。
   - **真实 needs_input 自动回复/裁决**：`T-4` 由真实 box 会话通过 `collab_report_task` 回报 `outcome="needs_input"`，engine 自动裁决（`box_question_auto_answered` 审计、`autonomyNeedsInputAutoAnswers=1`）并重派；真实 box 收到携带「自主模式自动裁决」的派发后再次回报 `done`，**自动验收通过**（`T-4` done、autoAccepted=true）。
   - **时间门任务自动派发/验收**：`T-2` 在前序任务完成后自动派发，真实 box 回报 done，**自动验收通过**（`T-2` done、autoAccepted=true）。
   - **需求完成**：`R-1` 状态 `done`；T-52 检查确认 `autonomyAudit` 包含 `plan_confirmed`、`overlap_acknowledged`、`gate2_confirmed`、`task_dispatched`、`task_accepted`、`approval_allowed`、`box_question_auto_answered`，且全部条目满足 `auto===true`、`at`、`milestone`、`basis`。
8. **清空开始时间停止后续自主**：再次在自主生效状态下加入 `T-5`（立即自动 gate2/dispatch），紧接着 RPC `saveMilestone(startAt=null)` → `autonomyStatus='disabled'`、`autonomyActive=false`；先前 14 条自动审计 + 本次加任务产生的 2 条自动审计（共 16）均保留/可见，先前已验收任务不撤销。随后 box 对 `T-5` 回报 `done`（脚本仅在清空后发送该完成指令以制造后续验收场景）：任务保持 `review`、`autoAccepted=false`、无新增审计（长度仍 16），**证明清空开始时间后不再自动验收**；人工 `acceptTask` 才进入 done。再加一个同里程碑的 `T-6`：等待 7s 后仍 `ready`、`gate2Approved=false`、审计长度仍 16（范围外/失活里程碑不自动 gate2/不自动推进）。
9. **清理**：取消未完成任务（若有）→ RPC `deleteProject(P-13)`；删除临时工作区 `dsh-t52-p1-EeTkSk`、工程外审批文件 `r19-approval-…txt`；核对正式工程仍为 P-2/P-3/P-4/P-5，P-13 不存在。

### P2 自主验收校验失败仍阻塞告警（临时 git 仓库工程 `P-14`）

1. 临时目录 `dsh-t52-p2-8rOkZS` 初始化真实 git 仓库并提交初始 commit；创建工程 `R19-校验失败E2E-…`（真实 steward 会话），配置 `vcs.enabled=true`、`vcs.verifyCommand='exit 1'`（Windows 下命令执行稳定失败；说明：最初尝试 `node -e "process.exit(1)"` 在真实 `cmd.exe /d /s /c` 包装下意外返回 0，已改为 `exit 1` 并复验失败）、`gates.startConfirmMode='batch'`、`acceptance.autoApprove=false`；创建真实 box 会话并绑定/授权。
2. 激活自主里程碑（开始时间在过去），加手工任务 `T-1`（校验失败工作包）；真实 box 会话通过真实 `collab_report_task` 回报 done；引擎自主验收执行真实 `git.verify` 失败 → 任务 **`blocked`、`blockReason='verify_failed'`、`autoAccepted=false`、无 `task_accepted` 事件**；产生 `verify_failed` 告警；`autonomyAudit` 记录 `task_dispatched` + `task_accept_failed`（detail.reason=verify_failed）；**未伪造完成、未合并**。
3. 清理：取消/删除测试项目 P-14；移除测试工作树 `~/.dsh/worktrees/P-14` 与临时仓库目录；正式工作树目录仅剩 P-2。

### 清理与正式数据核对（`real-dsh-reload-and-cleanup.json`）

- 正式 workbench 工程列表：`P-2 方案AI审核系统`、`P-3 DSH插件构建`、`P-4 高企课题结题资料审核系统`、`P-5 智养通`；**所有测试工程（P-6～P-14，含早期调试运行的项目）均已删除**；`remainingTestProjects=[]`、`tempDirsRemaining=[]`、`cleanOk=true`。
- `~/.dsh/worktrees` 仅剩正式 `P-2`（测试 P-9/P-14 工作树已清理）。
- `~/.dsh/worktrees/P-9` 曾因早期失败运行的 P2 残留，已手动删除；后续脚本自动清理。
- **DSH 原生测试会话**：真实验证创建了若干真实 DSH 会话（steward/box，临时 cwd）；删除测试工程后这些会话已不再绑定任何正式工程/任务，但仍保留在 `~/.dsh/sessions` 中作为隔离的临时 cwd 会话（DSH 无删除会话 API/未手改运行中会话存储）；不影响任何正式工程/任务。正式 P-3 任务/里程碑/账本未被验证脚本写入（仅插件 HMR 重载与正常巡检）。
- 临时 profile `cordis.patch.yml` 注释已恢复；未调整任何权限预设/审批策略/凭据；无残留审批文件/临时目录。
- 真实 DSH 进程未重启（同一 Web 进程；HMR 重载）。

## 4. 真实自主标记/审计证据（对应验收 2）

- **当前自主里程碑状态**：`p1-active-snapshot.json` 中 `M-1` 显示 `startAt="2026-12-28T12:49"`、`autonomyStatus="active"`、`autonomyActive=true`、`autonomyReached=true`；任务 `T-2/T-3/T-4` 视图含 `autonomyActive=true`、`milestoneAutonomyStatus="active"`、`milestoneStartAt`，`autoAccepted=true/autoAcceptedAt`；`p1-cleared-snapshot.json` 中清空后 `M-1` 为 `autonomyStatus="disabled"`、`autonomyActive=false`、`startAt=null`，`noAutoAuditAfterClear=true`，范围外任务 `ready/gate2Approved=false`。
- **自动操作记录**：`p1-autonomy-audit.json` 16 条（其中自动操作 14+2 条来自清空前，清空后无新增），字段 `auto/autonomous/at/action/milestoneId/milestoneName/startAt/milestones/taskId/planId/questionId/approval/basis/detail` 完整；`p1-autonomy-events.json` 含任务事件 `gate2_confirmed`、`task_dispatched`、`acceptance_started`、`task_accepted`、`unlock...` 等 `payload.auto=true` + `payload.autonomy`；`box-session-evidence.json`/`box-session-approval-events.json` 含真实 box 会话 `tool/call`（`pwsh`、`collab_report_task`）与 `approval/asked`/`approval/decided`（outcome `allowed-once`）。
- **UI/契约**：T-51 自主 UI 预览 11/11（`autonomy-ui-preview-output.txt`；真实 `client/styles.js`/`main.jsx` + headless Edge，含“自主中/计划开始/自主已停/无开始不显示占位”、停止自主、清除开始时间、审计历史保留、方案范围提示、任务详情审计等）；T-50 记录 §2 为字段契约。真实 DSH 记录与 T-1 契约一致（`auto/autonomy/milestone/basis`）。
- 真实界面截屏未额外采集（见 §2 说明）；T-51 组件级预览截图在 `docs/evidence/t51/`（`autonomy-board-1440.png`、`autonomy-task-detail-1440.png`、`autonomy-time-1440.png`、`autonomy-stop-clear-1440.png`、`autonomy-modal-1440.png` 等）。

## 5. 回归测试

| 命令 | 结果 | 证据 |
|---|---|---|
| `node scripts/verify-t52-real-dsh-e2e.mjs` | **24/24 检查 PASS**，`report.ok=true`，`cleanup.cleanOk=true` | `docs/evidence/t52/real-dsh-e2e-log.txt`、`real-dsh-e2e-report.json`、`box-session-*.json`、`p1-*.json`、`p2-*.json` |
| `node --test "tests/*.test.js"` | **197/197 通过**（32 个测试文件；0 fail/0 skipped；含 R-5/R-6/R-7/R-9/R-10/R-12/R-13/R-14/R-16/R-19 既有回归、T-42/T-45/T-46/T-47/T-49/T-50/T-51 测试） | `docs/evidence/t52/tests-output.txt` |
| `node scripts/verify-autonomy-ui-preview.mjs` | **11/11 通过**（T-51 自主 UI 预览/交互/截图回归） | `docs/evidence/t52/autonomy-ui-preview-output.txt`（同时刷新 `docs/evidence/t51/`） |
| `node scripts/build-client.mjs` | 成功，`client.js` 510,018 bytes（真实重载前构建） | 交付记录 |
| `node --check scripts/verify-t52-real-dsh-e2e.mjs` / host 语法 | 通过 | — |

## 6. 可复现验收步骤

1. 构建最新客户端：`cd "D:\DSH work\plugin creat\dsh-collab-workbench"; node scripts/build-client.mjs`（应输出 510018 bytes）。
2. 让运行中 DSH 重载 host/client：在 profile `C:\Users\Admin（无密码）\.dsh\profiles\web\cordis.patch.yml` 末尾临时追加一行注释（或等效触发配置重载/插件启停），等待约 8–10 秒让 `dsh-hmr` reconcile；用真实 `collab-workbench` `state(P-3)` 确认 `autonomyAudit` 与 milestone `autonomyStatus` 字段存在；之后恢复该注释（并确认字段仍在）。**不要重启 DSH 进程**。
3. 运行真实端到端验证（需要真实运行中的 DSH Web、本机 `.dsh/.credentials.yaml` 的 browser-session 凭据、默认模型可用）：
   ```powershell
   cd "D:\DSH work\plugin creat\dsh-collab-workbench"
   node scripts/verify-t52-real-dsh-e2e.mjs
   ```
   脚本会创建隔离临时项目/真实会话（真实 LLM 调用）、把开始时间设为下一个可达分钟并等待约 1–2 分钟；期间不发送任何用户操作；结束后自动取消测试任务、删除测试项目/临时目录/工作树/外部审批文件。预期输出 `ALL PASS (24 checks)`、`cleanOk=true`；查看 `docs/evidence/t52/real-dsh-e2e-report.json`。
4. 全量回归：`node --test "tests/*.test.js"`（预期 197/197）；UI 预览：`node scripts/verify-autonomy-ui-preview.mjs`（11/11）。
5. 清理核对：`state` 只应有正式工程 P-2..P-5；`~/.dsh/worktrees` 仅正式工程；profile 注释已恢复；临时目录无 `dsh-t52-*`/`r19-approval-*`。

## 7. 提交范围与未提交改动处理

本次交付提交（`main` 分支，本地仓库，无远端）包含工作树中全部累计未提交改动及 T-52 产物：
- **R-13**：T-42 分工/编排模式引擎/提示/工具/看板精简（`host/engine.js`、`host/index.js`、`tests/workpackage-mode.test.js`、`tests/board-report.test.js`、`tests/dispatch-context.test.js`、`tests/plan-alignment.test.js`、`tests/host.test.js`、`scripts/measure-t42-context.mjs`、`scripts/verify-t42-workpackage-e2e.mjs`、`scripts/verify-r10-e2e.mjs`、`docs/evidence/t42/`、`docs/分工编排模式-T42-实现与验证记录.md` 等）；T-43 界面文案适配（`client/main.jsx`、`client/approval-prompts.js`、`client/styles.js`、`client.js`、`tests/division-mode-ui.test.js`、`scripts/verify-plan-ui-preview.mjs`、`docs/分工模式界面文案适配-T43-实现与记录.md`、`docs/evidence/t43/` 等）。
- **R-14**：T-45 协作框自定义身份后端（`host/engine.js`、`host/index.js`、`tests/box-identity.test.js`、`tests/avatar-fixtures.js`、`tests/host.test.js`、`scripts/verify-box-identity-preview.mjs`、`docs/evidence/t45/`、记录）；T-46 身份 UI（`client/*`、`tests/box-identity-ui.test.js`、`docs/evidence/t46/`、记录）；T-47 里程碑/截止视图（`client/main.jsx`、`styles.js`、`tests/time-milestone-view.test.js`、`scripts/verify-milestone-time-preview.mjs`、`docs/evidence/t47/`、记录）。
- **R-16 等**：T-49 紧凑 overlapSummary 与管家汇报口径（`host/engine.js`、`host/index.js`、`tests/overlap-summary.test.js`、`tests/host.test.js`、`docs/evidence/t49/`、记录）。
- **R-19**：T-50 里程碑开始时间与全面自主引擎（`host/engine.js`、`host/index.js`、`tests/autonomy.test.js`、`tests/host.test.js`、`docs/evidence/t50/`、记录）；T-51 自主 UI（`client/*`、`client.js` 510,018 bytes、`tests/autonomy-ui.test.js`、`tests/time-milestone-view.test.js`、`tests/board-workbench.test.js`、`tests/dock-plan-ui.test.js`、`tests/settings-ui.test.js`、`scripts/verify-autonomy-ui-preview.mjs`、`docs/evidence/t51/`、记录；并刷新 `docs/evidence/t36..t40/t46/t47` 预览产物）；T-52 本任务（`scripts/verify-t52-real-dsh-e2e.mjs`、`docs/evidence/t52/`、本交付说明）。
- **T-44/T-48**：此前工作台状态为 cancelled，无独立产物；T-42/T-45/T-49/T-50 的引擎/测试/文档及 T-43/T-46/T-47/T-51 的 UI 均已包含在上述交付提交中；未提交改动全部纳入，不遗漏、不覆盖。
- 提交前 `git status` 清理：仅提交仓库内交付物；不提交 `state.json`/凭据/临时目录/测试会话（真实 DSH 状态与隔离会话在 DSH home 外部，不在仓库）。
- **交付提交**：见 §7.1 补记（本说明所在提交的 hash 与交付内容提交 hash）；本地仓库无远端，未 push。

### 7.1 提交记录
- **主交付提交**：`5a8c65bf02987f517eb30f242f396a604547dcd0`（`R-13/R-14/R-16/R-19 交付：分工编排、自定义身份、里程碑视图、overlapSummary 与全面自主（T-42..T-52）`；共 187 个文件变更，含工作树全部累计未提交改动与 T-52 产物；本地 `main`，无远端、未 push）。
- **本说明补记提交**：紧随主交付提交的 hash 记录提交（当前 `HEAD`，`git log -1 -- docs/R-19-真实DSH全面自主核验与交付说明-T52.md`），仅补记主交付提交 hash、将本文件 §7.1 占位替换为实际 hash；不改变任何产品/证据文件。
- 提交后 `git status --short` 为空；工作树 clean。

## 8. 风险与已知限制

1. **真实 GUI 截屏未采集**：真实 DSH 证据为真实 RPC/状态快照、真实会话事件日志、自主审计 JSON 与真实审批/命令执行结果；UI 展示由 T-51 组件级预览（真实 `client/styles.js`/`main.jsx` + headless Edge，11/11）及截图覆盖；如需真实 DSH 临时项目的 GUI 实拍，可在验收时用保留测试项目的方式另拍（会延长测试数据保留时间）。
2. **真实失败场景**：真实 DSH 端到端覆盖了真实 `verifyCommand` 校验失败阻塞+告警+审计（P2）；合并冲突（merge_conflict）由 engine 自动验收测试覆盖（`tests/autonomy.test.js` 第 7 条），未在真实 DSH 构造 git 合并冲突（避免更复杂的临时仓库/分支污染）；两者共用 `_finalizeTask` 阻塞/告警路径。
3. **自动回答为确定性策略**：真实 box 在自主模式下对 needs_input 的回复来自引擎策略指令（`AUTONOMY_ANSWERS.box`）并由真实 box 重新执行后自动完成；真实管家提问自动裁决路径由引擎/UI 测试覆盖，P1 真实场景用的是“协作框 needs_input 自动回复”（验收允许二者之一）；旧未决管家提问自动裁决有测试（`tests/autonomy.test.js` 第 8 条）但未在真实 LLM 会话触发（需要真实管家主动 ask_user，存在 LLM 不确定性）。
4. **真实审批放行**：真实触发的是 box 会话 `pwsh` 沙箱升级审批（`approval/request` → `allowed-once`），等价于用户点允许；已验证无需人工点击且命令真实执行（工程外文件内容校验）。未遍历所有工具/命令类型；`approval/policy='never'` 时 DSH 在 waterfall 前直接拒绝（既有策略，不覆盖）。DSH 事件 API 若未来变化需复验。
5. **DSH 原生测试会话残留**：临时测试会话（steward/box）仍在 `~/.dsh/sessions`（隔离临时 cwd，不绑定正式工程/任务）；DSH 当前无删除会话 API，未手改运行中会话存储；正式工程/任务无污染。测试项目/临时工作区/工作树/外部审批文件已全部清理（`cleanup.cleanOk=true`）。
6. **Profile 临时改动已恢复**：为触发 HMR 追加的 profile `cordis.patch.yml` 注释已移除并复核；未改权限预设/审批策略/凭据；若未来需要完全重启进程级重载，可由用户另行重启 DSH；本次使用 HMR 热重载（未重启进程）。
7. **真实 E2E 运行时间/模型**：P1 等待开始时间约 71s（真实本地时钟，不能加速）；真实 LLM 调用有提供商延迟/费用；若模型行为变化可能使极少数自然语言步骤需要脚本的 60s 后一次性提示（本次最终运行未触发任何 nudge，`report.nudges` 不存在/为空）。
8. **既有语义**：R-6 工程级自动验收、R-10 重叠校验/R-13 分工模式语义未改；T-50 记录 §6 的停止/清空后普通调度/重启恢复/自动回答策略等限制同样适用。
9. **提交说明**：本次提交为累计交付（R-13/R-14/R-16/R-19 等未提交改动一并纳入），不是单一 R-19 的最小 diff；`docs/evidence/t36..t40/t46/t47` 等预览产物因 T-51 回归重跑被刷新；所有改动均来自本工程协作框工作产物，未包含外部临时数据。
