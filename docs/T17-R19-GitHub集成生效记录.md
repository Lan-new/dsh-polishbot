# T-17：R-19 GitHub 提交功能集成到 DSH 实际运行代码（只读验证，不含真实写入）

- 任务：T-17「将 GitHub 提交功能集成到 DSH 实际运行代码并实机只读验证（不含真实 GitHub 写入）」
- 协作框：BX-1
- 日期：2026-12-30
- 分支：`task/t-17-github-dsh-github`（内层 worktree 位于 `C:\Users\Admin（无密码）\.dsh\worktrees\P-15\t-17-github-dsh-github\dsh-collab-workbench`）

## 1. 集成前现状

- DSH profile 插件 link/junction 指向主内层仓库 `D:\DSH work\DSH 多智能体协同工作台\dsh-collab-workbench`。
- 集成前主内层 `main = 4b2ec03`（T-12 集成提交）：含 T-2～T-14 的全部既有成果，但**没有** R-19 的 T-15 host 支撑层、T-16 GitHub UI、T-23 对话可读性修复。
- 前置交付均在各自任务分支：
  - T-15 内层 `7a17d15`（`host/github.js`、engine/index RPC/工具、契约文档、测试）
  - T-23 内层 `005d0ae`（对话可读性；随 T-16 分支基线纳入）
  - T-16 内层 `7fc3f9d`（`client/github-ui.js`、`client/main.jsx`、`client/styles.js`、`client.js`、`tests/github-ui.test.js`、`scripts/verify-github-publish-preview.mjs`）
- T-16 内层 `7fc3f9d` 的祖先链：`7fc3f9d → 005d0ae → 7a17d15 → 4b2ec03 → …`，主内层 `4b2ec03` 是其祖先，可 `--ff-only` 合入。
- 外层 `steward/integration` 的 gitlink 已指向 `7fc3f9d`，但外层 worktree 不是 DSH 加载路径（T-5 已证实），所以必须推进主内层 `main`。

## 2. 集成动作

1. fetch `task/t-16-github-pr-ui@7fc3f9d` 与 `task/t-23-ui@005d0ae` 到主内层仓库，校验祖先关系。
2. 在 T-17 worktree 的嵌套目录建立内层 worktree（分支 `task/t-17-github-dsh-github`，起点 `7fc3f9d`）。
3. 用**实际运行时**重建客户端：
   - `DSH_CHECKOUT=D:/dsh-0.4.0-rc.1 node scripts/build-client.mjs`
   - 输出 `client.js` **1,540,047 bytes**；与 T-16 提交的 `client.js` 内容完全一致（LF 归一后 SHA-256 相同：`91341d085024ad262439d87c07bb0c30e119397adc10127f47d3f515202b7eb8`）。
4. 主内层 `main` 快进：`4b2ec03 → 7fc3f9d` → 本记录/证据提交（`--ff-only`，无 reset/rebase，历史/分支保留）。
5. 外层 T-17 任务分支提交 `dsh-collab-workbench` gitlink（指向 T-17 内层提交）与 `.collab/evidence/t17/`。

## 3. 本次纳入（均已校验为主 main 祖先，未回退）

- T-2 `c1fcf19`、T-3 `9dfe812`、T-4 `bdf1692`、T-5 `ebdc513`、R-13 `fdb40ff`、T-6 `a7a3b00`、T-7 `cfb1d2d`、T-10 `5730a18`、T-13 `33e5bac`、T-14 `bf54bbb`、T-11 `6e2b482`、T-12 `8ef128f`、T-12 证据 `4b2ec03`
- **T-15 `7a17d15`**：GitHub 发布支撑层（绑定/只读连接检测/冻结预览/风险扫描/发布单状态机/BX-3 工具/契约）
- **T-23 `005d0ae`**：管家对话可读性修复（安全 Markdown 渲染 + 快捷选择换行）
- **T-16 `7fc3f9d`**：GitHub 提交 UI（工程设置「GitHub 发布」分区、只读连接检测状态、提交预览/确认门禁、发布单状态/PR 反馈/重试取消）
- 未改 host/RPC 语义（T-17 仅集成）；未改其他工程/源仓库/授权分工；未真实写入 GitHub（无 push/PR 创建，BX-3 专责）。

## 4. 构建与运行中 DSH 核查

- `client.js`（运行时重建，1,540,047 bytes）包含：
  - GitHub RPC/UI：`githubConnection`、`githubPreview`、`githubCreateSubmission`、`githubRetrySubmission`、`githubCancelSubmission`、`githubSubmission`、`githubSubmissions`、`github-ui`、`data-github`；
  - 既有功能未回退：`offPeakWindowDisplay`、`rememberChatScroll`、`compactTaskAutoLabel`、`chat-markdown` 等。
- 运行中 DSH Web 进程 PID 22832/29876（2026-12-30 08:26 启动，早于本次集成）：
  - **实际 GET `/` 后拉取含 `@local/dsh-collab-workbench/client.js` 的合并包**：HTTP 200、**11,352,203 bytes**、rev `ef131566d5c5`，包含上述全部 GitHub UI/RPC 标记（证据 `docs/evidence/t17/served-client-check.json`）。
  - **运行中 host 内存仍是旧模块**：`state(P-15).project.config.github` 为 null、无 `githubSubmissions`；RPC `githubConnection` 返回 `{ok:false,error:"未知操作：githubConnection"}`（同一证据文件）。这是进程启动早于集成所致，**必须由用户重启 DSH** 才能让 host 的 GitHub RPC/绑定/预览/发布单生效；仅 Ctrl+F5 只能加载新前端但 RPC 仍不可用。
  - 本任务按约束**未重启承载当前任务的 DSH**；未触发插件热重载（避免把运行中任务置为 blocked(recovered)）。
- 用户最小步骤：
  1. 重启 DSH Web 进程（关闭/重新启动承载 DSH 的服务），等待 `http://127.0.0.1:3080` 可用。
  2. 浏览器 Ctrl+F5 强制刷新。
  3. 打开 P-15 → 工程设置 → 「GitHub 发布」分区：默认应是未配置状态（`not_configured`）且无 token 输入；如需绑定，填写发布仓库路径为内层 `D:/DSH work/DSH 多智能体协作工作台/dsh-collab-workbench`、GitHub owner/repo 或 URL、基线分支（默认 main）、PR 开关等并保存；点「检测连接（只读）」。
  4. **真实前置条件**（截至本任务实测）：host 上 `gh` 未安装、内层仓库无远端、用户尚未提供 GitHub 仓库地址。因此在安装并登录 `gh`（`gh auth login`，具备目标仓库 WRITE 及以上权限）、配置/确认远端与 owner/repo 之前，检测会返回 `gh_missing` / `remote_not_configured` / `invalid_binding` 等可读状态；不得伪造已登录或已可达。
  5. 已验收（done）任务详情 →「提交到 GitHub」→ 预览（选择 done 任务、检查文件/diffstat/风险/分支/提交信息）→ 确认生成待执行发布单；刷新/重开可见状态；真实推送/PR 由 BX-3 按 `docs/R-19-GitHub发布-BX3执行回报契约.md` 执行（T-18）。

## 5. 测试

- T-17 worktree（`7fc3f9d` 代码）：`node --test "tests/*.test.js"` → **254/254 通过**（`docs/evidence/t17/tests-output.txt`）。
- 主内层运行目录（`main@7fc3f9d`）：`node --test "tests/*.test.js"` → **254/254 通过**（`docs/evidence/t17/main-tests-output.txt`）。
- 测试前临时把 `client/styles.js` 换行归一为 LF 以匹配既有 T-40 设置页断言，运行后 `git checkout -- client/styles.js` 恢复，未提交换行改动。
- 新增/相关测试：`tests/github-publish.test.js` 5/5（T-15 host）、`tests/github-ui.test.js` 7/7（T-16 UI）、`tests/host.test.js` 15/15（含 GitHub RPC/工具接线）、`tests/chat-readability.test.js`（T-23）等全部通过。
- T-16 自带真实 Workbench 组件 + 真实样式 + Edge headless 预览（`docs/evidence/t16/after/verify-output.txt`）：**23/23 PASS**（设置保存/9 种连接状态/无 token 输入与诱饵不渲染/仅 done 入口/预览/blocked 阻断/连接未 ready 禁用/幂等与重复提示/六态状态与 PR 链接/失败重试取消/持久化/1024-1920 无溢出）。

## 6. 已验证 / 未验证 & 证据

已验证：
- 主内层 `main` 已含 T-15+T-23+T-16，全部既有成果保留（祖先校验通过）。
- 运行时 `client.js` 与 T-16 提交产物一致，运行中 DSH 实际下发的客户包包含全部 GitHub UI/RPC 标记与既有功能标记。
- 全量自动化测试 254/254（任务 worktree 与主目录均通过）；T-16 真实组件预览 23/23；T-15 真实 P-15 只读探测证据（`docs/evidence/t15/real-p15-connection.json`：gh 未安装/无远端/未配置）。

未验证（需用户重启 DSH 后）：
- 运行中 DSH 的新 host 模块实际执行 `githubConnection`/`githubPreview`/`githubCreateSubmission` 等 RPC（当前运行进程仍是旧模块，返回未知操作；新 host 代码已在主内层 `main`，重启后加载）。
- 真实浏览器中用户点击 GitHub 设置/预览/确认/状态回显（本任务未人工点击真实页面；组件级真实预览 + 服务包标记 + 集成测试为证据）。
- 真实 GitHub 连接/权限状态：本机 `gh` 未安装、内层仓库无远端，因此只能返回 `gh_missing`/`remote_not_configured` 等真实状态，不能宣称 ready；未进行任何真实 push/PR（BX-3 职责，T-18 需用户补充仓库地址并完成 gh 安装登录/写权限）。

证据文件：
- `docs/evidence/t17/build-check.json`：运行时重建字节数/SHA-256 与提交一致性、功能标记
- `docs/evidence/t17/tests-output.txt`：任务 worktree 全量 254/254
- `docs/evidence/t17/main-tests-output.txt`：主目录全量 254/254
- `docs/evidence/t17/served-client-check.json`：运行中 DSH 实际下发 client 标记 + 旧 host RPC 状态（需重启）
- `docs/evidence/t15/real-p15-connection.json`：T-15 P-15 只读探测（gh 未安装、无远端）
- `docs/evidence/t16/after/verify-output.txt`、`github-publish-result.json` 及截图：T-16 真实组件预览 23/23

外层任务分支 `.collab/evidence/t17/` 同步保存 T-17 证据（build-check、tests-output、main-tests-output、served-client-check）。
