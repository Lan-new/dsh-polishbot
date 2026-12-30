# GitHub 提交界面（T-16 / R-19）实现与记录

- 任务：T-16 — GitHub 提交界面：项目连接设置、提交前预览与状态/PR 反馈（前端 UI）
- 协作框：BX-2（DSH多工程AI协作工作台-UI设计）
- 实现位置：`client/github-ui.js`（新增）、`client/main.jsx`、`client/styles.js`、`client.js`（构建产物）
- 测试/预览：`tests/github-ui.test.js`（新增 7 项）、`scripts/verify-github-publish-preview.mjs`（新增）
- 基线：内层 `005d0ae`（含 T-15 GitHub 发布支撑层 `7a17d15` 与 T-23 对话可读性修复；不含 T-16）；外层基于最新集成 `9a53b97`
- 契约依据：`docs/R-19-GitHub发布-BX2接口契约.md`（T-15 公布，未修改 host/RPC/授权/分工）
- 日期：2026-12-30

## 一、目标与边界

在 T-15 已交付的 host 契约上补齐工作台 UI，满足 R-19 M1 的人工提交模式与安全默认：

- 工程设置中可编辑/保存 GitHub 发布绑定（非机密）并执行只读连接检测；**任何位置不接收、不保存、不显示 token**，认证复用 host 的 `gh` 登录态/环境变量。
- 仅已验收（`done`）任务在任务详情中显示可用的「提交到 GitHub」入口；运行中/待验收/待办等任务明确禁用并解释原因；未配置或连接不可用时给出引导。
- 点击进入提交前预览：目标仓库、冻结发布源（commit/tree）、比较基线、拟推送新分支、文件清单/diffstat、风险扫描、可编辑提交信息（默认草稿含任务/需求号）、显式安全提示（仅手动触发、由执行协作框提交、只推新分支、不 force push、不直推保护分支）。
- 存在阻断风险、连接未就绪、草稿被修改未重新预览、同一清单已有发布单时禁用确认并展示原因；取消预览不发出任何请求；确认只调用 `githubCreateSubmission` 创建/幂等返回发布单，浏览器不执行 git/GitHub 写入。
- 展示发布单六态（待执行/提交中/已推送/PR 已创建/失败/已取消）、进度、分支/commit/PR 链接（仅合法 GitHub PR URL 可点击）、可读失败原因与日志、重试/取消入口；刷新/重开后状态保持可追溯；幂等/防重复提示清晰。
- 遵循现有设计语言与令牌、色块、可访问性（键盘可达、`role=status`/`aria-live`、`aria-busy`、`role=alert`、对比度），1024/1440/1920 不溢出；不回退 T-4/T-6/T-7/T-10/T-11/T-13/T-14/T-23 既有成果。
- **未改** `host/`、RPC 契约、授权与分工；未引入任何 `githubPush`/`git push`/`child_process` 能力；无真实 GitHub 写入。

## 二、实现总览

### 1. 纯函数模块 `client/github-ui.js`（无 React/DOM/网络）

- 配置：`GITHUB_CONFIG_DEFAULTS`、`normalizeGithubConfigClient`、`githubConfigPayload`（只保留契约 12 个非机密字段，trim/默认值；即使输入混入 `token/password/secret` 也不会进入归一化结果或 payload）。
- 连接：`GITHUB_CONNECTION_LABELS`、`githubConnectionLabel/Tone/Guidance/Rows`（9 种状态：`not_configured` / `invalid_binding` / `gh_missing` / `gh_not_authenticated` / `repo_unreachable` / `no_permission` / `remote_not_configured` / `remote_unreachable` / `ready`；行数据只取白名单 checks/binding 字段，不透传响应里的任何多余字段）。
- 发布单：`GITHUB_STATUS_LABELS`、`githubSubmissionStatusLabel/Tone/Guidance`、`githubCanRetrySubmission`（仅 `failed`）、`githubCanCancelSubmission`（`pending`/`failed`）、`githubProgressIndex` / `GITHUB_PROGRESS_STEPS`（pending→executing→pushed→pr_created；failed/cancelled 不显示进度步）、`githubTaskSubmissions`（按任务过滤、新→旧）、`githubLatestActiveSubmission`（进行中/成功/失败，排除 cancelled）。
- 预览：`githubFileStatusLabel`、`githubDiffstatText`、`githubPrLink`（仅 `https://github.com/<owner>/<repo>/pull/<n>` 成为链接）、`githubRiskLevelLabel/Tone`、`githubPreviewSameManifest`、`githubPreviewOtherActive`、`githubConfirmState`（统一给出禁用原因）。
- 单测 7 项覆盖以上纯函数、接线标记与 CSS 约束。

### 2. 工程设置 → GitHub 发布区（`SettingsView`）

- 侧栏新增「GitHub 发布」分区（`data-settings-section="github"`，滚动定位/滚动高亮沿用既有机制），位于「版本与分支」之后。
- 字段（全部非机密、受控输入）：`repoPath`、`owner`、`repo`、`repoUrl`、`baselineBranch`、`remote`、`executorBoxId`、`branchPrefix`、`baseRef`、`authorName`、`authorEmail`、`createPr` 复选框；保存调用 `updateProject { config: { github: payload } }`，错误以内联 banner + toast 展示；`createPr` 可切换。
- 「检测连接（只读）」调用 `githubConnection`，展示：
  - 状态 chip（颜色 + 文字，不只靠颜色）与 host 返回的 `message`；
  - 固定引导文案（按状态：未配置/绑定无效/未安装 gh/未登录/仓库不可达/权限不足/未配置远端/远端不可达/就绪），`gh_missing`/`gh_not_authenticated` 指引在 host 安装/登录 `gh`，提示页面不接收 token；
  - 7 项只读检查（GitHub CLI、gh 登录、目标仓库、仓库权限、远端、基线分支、当前检出），源于 `checks/binding` 白名单字段；`errors`/`warnings` 列表；检测时间；
  - `role="status" aria-live="polite"` 与 `aria-busy`；**不渲染响应里的任何 token/secret 字段**（预览用响应故意带 `token/secret` 诱饵，页面无泄露）。
- 「提交记录（发布单）」：展示 `project.githubSubmissions`（或 `githubSubmissions` RPC 刷新）新→旧列表，含六态 chip、目标/基线、分支、commit、PR 链接、失败原因、PR 错误、日志/冻结清单折叠详情；支持重试（仅失败，二次确认）、取消（仅待执行/失败，二次确认，danger）与「刷新列表」。复制按钮（分支/commit/PR 链接）使用 `navigator.clipboard` + DOM fallback，并提示结果。

### 3. 任务详情 → GitHub 发布区（`TaskDetailModal`）

- 每个任务详情新增「GitHub 发布」区块（`data-github-task-section`）：
  - `status !== 'done'`：显示禁用按钮（`disabled` + `aria-disabled="true"`）与原因「仅已验收（done）任务可提交到 GitHub；当前状态：…，请先完成验收后再提交」；无可用入口。
  - `status === 'done'`：醒目主按钮「提交到 GitHub」（强调色 + github 图标，原生 button、可聚焦）；说明仅手动触发/由执行协作框提交/只推新分支/不 force push/不直推保护分支/浏览器不执行 git push；若已有发布单，显示「该任务已有发布单：SUB-x · 状态 · 分支」（取最新进行中/成功/失败单，排除已取消）。
  - 既有发布单列表：`githubTaskSubmissions` 渲染（详情折叠摘要，`详情` 展开见日志/冻结清单），失败/待执行提供重试/取消（均打开 ConfirmDialog 二次确认）。
- 点击「提交到 GitHub」打开内嵌面板 `GithubPublishPanel`（key=task.id，按任务重置）：
  1. 打开即调用 `githubConnection`（只读检测）与 `githubSubmissions`（刷新状态）；连接面板复用 `GithubConnectionPanel`，可「重新检测」。
  2. 表单：提交信息 textarea（默认空，占位提示留空使用含任务/需求号的默认草稿；生成预览后回填 host 返回的 `commitMessage`，可编辑）、新分支名 input（可选；生成预览后回填 host 生成的 `branchName`，可编辑；提示不能是受保护分支）。
  3. 「生成预览 / 重新生成预览」调用 `githubPreview { taskIds:[task.id], commitMessage, branchName }`；只读、无写入；失败显示可读错误（如未验收/绑定错误）。
  4. 预览视图 `GithubPreviewView`（`data-github-preview-view`，`data-preview-hash`、`data-blocked`）：
     - 阻断时红色 banner（`role="alert"`）：存在阻断风险、数量、处理提示；
     - 同一清单已有发布单提示（`data-github-same-manifest`）；所选任务已有其他进行中/成功发布单提示（`data-github-related`，说明新清单仍可创建）；
     - 目标仓库（owner/repo + repoPath）、目标基线、拟推送新分支（+ 受保护分支列表）、发布源（sourceRef/sourceBranch/commit/tree）、比较基线（baseRef/commit + baseKind 中文）、执行协作框（+ 是否创建 PR、工作区是否有未提交改动）；
     - 安全提示条（仅手动触发、BX-3 提交、只推新分支、不 force push、不直推保护分支、浏览器不执行 git push）；
     - 待提交文件表（状态 A/M/D 文字 + 色、路径可折行、+增/−删/二进制、大小；sticky 表头、`role="region"` + `tabIndex=0` 可键盘滚动、`aria-label`）与 diffstat；
     - 风险扫描：每项含级别 chip（阻断/警告）、`path:line`、可读说明（不含密钥原文）；无风险时说明；阻断数量汇总；
     - warnings 列表与只读预览说明（previewHash 校验提示）。
  5. 确认门禁 `githubConfirmState`：未生成预览 / 草稿或分支已修改未重新预览 / `blocked` 或 `!canConfirm` / 同清单已有发布单 / 连接检测未就绪 / 正在创建 / 已创建 → 禁用按钮并展示明确原因；聚焦受尊重（`data-github-confirm` 为原生 button）。
  6. 「取消」关闭面板：**不发出任何请求**，不改状态、不创建发布单。
  7. 「确认并创建发布单」调用 `githubCreateSubmission { projectId, previewHash, taskIds:[task.id], sourceRef, commitMessage, branchName }`；成功后显示 `note`（幂等返回会注明未重复创建）、结果发布单卡片（SUB-x/状态/进度/分支/复制等），并调用 `onChanged` 刷新工程状态；创建后不再显示确认按钮。已存在同清单时 confirm 被禁用且提示既有单号（不会发出 create）。
  8. 面板内发布单卡片的失败重试/取消同样走 ConfirmDialog；`onChanged` 后任务详情与列表刷新。
- 面板根 `aria-busy` 反映预览中/创建中/动作中；错误 banner `role="alert"`；连接区 `role="status" aria-live="polite"`。

### 4. 发布单卡片 `GithubSubmissionCard`（任务详情与设置共用）

- 状态 chip（六态文字 + 语义色）与左侧 3px 语义色带；`data-github-submission`、`data-submission-status` 便于测试/自动化。
- 进度步（`ol[data-github-steps]`，`aria-label="发布进度"`，当前步 `aria-current="step"`）仅对 pending/executing/pushed/pr_created 显示；failed/cancelled 不显示并给出各自指引。
- 目标/基线/是否 PR；发布分支（按 `execution.branch || branchName`，带复制）；有 commit 时显示完整 SHA（复制）；PR URL 仅 `githubPrLink` 通过时渲染 `<a href target="_blank" rel="noopener noreferrer">`（否则纯文本），带复制；执行协作框、创建/开始/推送/PR 时间、attempt、retryCount。
- 失败原因（`execution.error`，`role="alert"`，`data-github-error`）；已推送但 PR 失败（`execution.prError`，`data-github-pr-error`）；取消原因；提交信息（`pre-wrap`）。
- 折叠详情：冻结清单文件列表/diffstat、风险列表、脱敏执行日志（`pre` 可聚焦、可滚动）与历史 reports；不展示 token。
- 动作按钮：仅 `failed` 显示「重试」，仅 `pending`/`failed` 显示「取消发布单」，其余状态不显示（`executing/pushed/pr_created/cancelled` 不可取消/重试），均原生 button 且支持 `disabled`。

## 三、安全与契约一致性

- **无外部写入能力**：客户端只调用契约列出的 7 个 GitHub RPC（`githubConnection`、`githubPreview`、`githubCreateSubmission`、`githubRetrySubmission`、`githubCancelSubmission`、`githubSubmission`、`githubSubmissions`）；不存在 `githubPush`、`githubReport`、`git push` 执行、`child_process` 调用、直接 GitHub API 请求或 beacon；单测锁定。
- **previewHash 原样回传**：预览由 host 计算并返回 `previewHash`；确认时原样回传，不在浏览器重算；草稿被修改后强制重新预览（dirty 守卫），避免过期确认。
- **幂等/去重**：同清单已有发布单时预览提示 `SUB-x` 并禁用确认；create 返回 `idempotent:true` 时显示未重复创建；已有其他进行中/成功单给出提示；失败单可重试/取消后重新发起。
- **token 零暴露**：无 token 输入框/密码框；连接与预览响应中的多余字段不会被渲染（预览用诱饵 `token/secret` 验证页面无泄露）；指引明确认证复用 host `gh` 登录态/环境变量，不要求粘贴 token；不把 `checks.ghAuthenticated` 当作浏览器用户权限（按 host 的 status/canPush 展示）。
- **错误可读**：所有 Action 失败显示可读中文（来自 host 或本地错误），保留在面板 banner 或 toast，不吞错误；无静默失败。
- **状态与接口**：不新增/修改后端 RPC 或数据字段；发布单字段只读消费（`status/statusLabel/execution/reports/manifest/...`），不自行改写。
- **可访问性**：focus-visible（现有 `.cw-btn`/输入 + 新增 `.cw-github-files`、`.cw-github-sub-details summary` 2px 品牌色环）；`role=status`/`aria-live`/`aria-busy`/`role=alert`/`aria-label`；危险动作（重试/取消）二次确认；状态用文字+颜色，不只靠色。

## 四、视觉规范（对照高级感九律）

- **单色基底 + 唯一强调色**：无裸色/新色值，全部既有 `--cw-*` 令牌；强调色只用于主 CTA（提交到 GitHub/生成预览/确认）与焦点环；状态使用既有 success/warn/danger/danger-text 语义色。
- **软黑与表面色阶**：面板/卡片使用 `--cw-surface-1/2/3`、`--cw-canvas` + 1px 边线与 3px 左侧语义色带表达层级，无纯黑新增。
- **层级靠文字/色带/标签**：状态 chip + 左侧色带 + 可见标题/标签（不只靠颜色）；字号全来自 `--cw-fs-*` 令牌；等宽路径/哈希用 `--cw-font-mono`。
- **数据表纪律**：文件表 sticky 表头、1px 分隔线、`table-layout: fixed` + 路径 `overflow-wrap:anywhere`、可键盘聚焦滚动；支持 1024/1440/1920 不横向溢出。
- **微交互克制**：无新增动画/过渡；hover 沿用现有按钮类；focus ring 2px 品牌色。
- **毛玻璃预算**：不新增 `backdrop-filter`，仍为 3 处（单测断言）。
- **响应式**：`@media (max-width: 720px)` 网格降为单列、文件表窄列收窄；任务详情/设置区多分辨率实测无溢出。
- **对比度**：全部使用既有深色令牌组合（正文 `--cw-text-1`、次要 `--cw-text-2`、语义色 `--cw-success/--cw-warn/--cw-danger-text`）；未引入低对比 `--cw-text-3` 文案（T-13 的对比度守卫也通过）。

## 五、实测结果（真实 Workbench 组件级预览）

预览脚本：`scripts/verify-github-publish-preview.mjs`。通过 esbuild 内联真实 `client/main.jsx` Workbench + `styles.js`，React 18 来自 DSH checkout；仅 RPC/state 为内存契约 mock（复刻 T-15 返回：9 种连接状态、冻结预览、幂等 create、六态发布单、retry/cancel），在 Edge headless 中渲染、点击、输入、确认，真实 DOM/样式/事件；**不触达真实 git/GitHub/DSH 状态**。

### after（T-16 实现）

- **23/23 断言通过**；12 张截图；结果见 `docs/evidence/t16/after/`。
- 覆盖与关键实测：
  - 设置：表单 12 字段可编辑并保存，`updateProject.config.github` 载荷字段齐全、trim、`createPr=false`、无 token/password 键；保存按钮键盘聚焦为原生 button。
  - 连接：9 种状态全部渲染「状态 chip + host message + 引导 + 7 项检查 + errors/warnings」，ready 为 ok、未配置/绑定无效为 warn、其余为 danger；`gh_missing` 引导含安装 gh/`gh auth login`/不接收 token；响应中诱饵 `token/secret` 未出现在页面任何位置。
  - 设置记录：六态发布单新→旧展示，状态 chip 文字/颜色正确；重试/取消按钮仅在 failed / pending 出现；失败原因、已推送但 PR 失败、PR 链接（`rel="noopener noreferrer" target="_blank"`）、执行记录折叠可查看。
  - 记录动作：设置记录中点重试（确认框）→ failed SUB-5 变 pending（retryCount+1）；取消 pending SUB-1（确认框）→ cancelled；刷新列表 RPC 被调用；复制分支写入 clipboard 且与显示值一致；状态持久化。
  - 任务入口：已验收 T-101 启用「提交到 GitHub」，点击打开面板并完成只读连接；运行中/待验收/待办（T-103/T-104/T-105）均为禁用按钮 + 原因（含「仅已验收（done）任务可提交到 GitHub」「当前状态：…」），无可用 open 按钮；面板打开即检测连接。
  - 预览：完整展示目标 `octo/demo`、发布源 `task/t-16-github-pr-ui` + 40 位 commit/树、比较基线 `refs/remotes/origin/main`、拟推送新分支 `publish/...`、5 个文件（含 A/M/D、二进制、超长无空格路径）、diffstat `5 个文件 · +314 / −4 · 1 个二进制`、警告 1 项与阻断 0、guardrails 文案（仅手动触发 / BX-3 提交 / 只推新分支 / 不会 force push / 不直推保护分支 / 浏览器不执行 git push）；提交信息默认含 `Tasks: T-101`、`Requirements: R-19`；分支名可编辑。
  - 门禁：修改提交信息后确认按钮禁用且原因「提交信息或分支名已修改，请重新生成预览」；点击重新生成后 hash 变化、确认恢复可用；「取消」关闭面板且不产生额外 RPC / 不创建发布单。
  - 确认：`githubCreateSubmission` 仅调用 1 次，payload 带正确 `previewHash`、`taskIds:['T-101']`、提交信息/分支名；结果卡显示「已创建发布单 SUB-101」、状态待执行与进度步；浏览器无 git push 调用；`onChanged` 后任务入口显示已有发布单 SUB-101 且任务发布单列表出现该单。
  - 幂等：完成后面板再次「提交到 GitHub」→ 生成预览，出现「同一清单已有发布单 SUB-101（待执行），不会重复创建」，确认禁用且原因含 SUB-101，`githubCreateSubmission` 次数保持 1。
  - 阻断：blocked 预览顶部红色阻断 banner（数量 2），风险列表 2 阻断（`env_file` .env、`suspected_secret` client/config.js:12）+1 警告；确认禁用且原因含「阻断风险」；0 次 create。
  - 连接未就绪：`gh_missing` 时仍可生成预览，但确认禁用原因为「连接检测未通过，请先修复连接并重新检测」；0 次 create；引导含 gh 安装/登录与不接收 token。
  - 关联/幂等 fixture：已有 pr_created SUB-8（不同 manifest）→ 显示已有发布单 + related 提示，确认仍可用（新清单）；已有 pending SUB-7（同 manifestHash）→ same-manifest 提示，确认禁用，0 次 create。
  - 发布单六态（任务详情）：待执行/提交中/已推送/PR 已创建/失败/已取消 全部展示；pushed 显示 `已推送但未创建 PR：PR 创建失败…`；failed 显示 `失败原因：推送失败…`（`role=alert`）与日志；pr_created 的 PR 链接指向 `https://github.com/octo/demo/pull/42` 且带安全 rel/target；进度步数/当前步/已完成步正确（pr_created 4 步、pushed 3 步 done）。
  - 重试/取消（任务详情）：failed SUB-5 点击重试 → 确认框 → pending（retryCount+1，可取消）；pending SUB-1 点击取消 → 确认框 → cancelled（cancelReason）；仅各 1 次对应 RPC；其他状态无按钮。
  - 持久化：关闭再打开 T-101，SUB-5 pending / SUB-1 cancelled 仍在；切到工程设置，发布单记录同步为 pending/cancelled，刷新列表 RPC 被调用；复制 commit SHA 与显示值一致。
  - 响应式/溢出：settings（1024/1440/1920）、entry（1024/1440/1920）、entry-disabled、preview（1024/1440/1920）、blocked、notready、related、idempotent、statuses（1024/1440/1920）均无文档/设置区/弹窗/预览/文件表/表格/卡片横向溢出；`.cw-github-files` 内部横向溢出为 false。
- 目视复核截图：`settings-1440`（GitHub 设置与连接检测）、`settings-missing-1440`、`records-1440`（六态提交记录）、`entry-1440`、`entry-disabled-1440`（未验收禁用与原因）、`preview-fresh-1440`（预览目标/冻结版本/分支/文件/风险/提醒）、`preview-blocked-1440`（阻断 banner+2 阻断+1 警告）、`preview-notready-1440`、`preview-related-1440`、`preview-idempotent-1440`、`preview-1440`（确认后同清单幂等）、`statuses-1440`（六态与进度）。

### before（基线 `005d0ae`，临时克隆运行）

- `docs/evidence/t16/before/verify-output.txt`：`baseline-settings-1440 settingsGithub=false`、`baseline-task-1440 settingsGithub=false taskGithub=false modal=true`。
- 说明：基线版本设置页无「GitHub 发布」分区/表单/连接检测/提交记录；打开已验收任务详情后无 GitHub 发布区/提交入口；测试均按预期不存在。

## 六、验证命令与结果

```powershell
# 在 T-16 内层仓库根目录
node scripts/build-client.mjs
node --test "tests/*.test.js"                          # 254/254 通过
node scripts/verify-github-publish-preview.mjs          # 23/23 通过
```

- 全量测试：**254/254** 通过（基线 247 + 新增 `tests/github-ui.test.js` 7 项）。为接纳 T-15 契约新增的 4 个直接 RPC（`githubConnection`/`githubPreview`/`githubCreateSubmission`/`githubSubmissions`），对 4 个既有测试的直接 RPC 白名单做最小扩展（`tests/autonomy-compact.test.js`、`tests/dock-plan-ui.test.js`、`tests/plan-milestone-select.test.js`、`tests/settings-ui.test.js`），其余既有断言未改。
- 新增预览：`node scripts/verify-github-publish-preview.mjs` **23/23** 通过；`T16_ONLY=<名称片段>` 可过滤。
- 改造前基线复现（在 `005d0ae` 临时克隆中复制预览脚本后）：

```powershell
$env:T16_EVIDENCE_DIR = '<T-16 仓库>/docs/evidence/t16/before'
node scripts/verify-github-publish-preview.mjs before
```

- 既有预览回归：见第八节。

## 七、兼容性与后续衔接

- **T-15（GitHub 发布支撑层）**：只读消费其 host 契约（`config.github`、`githubConnection`/`githubPreview`/`githubCreateSubmission`/`githubRetrySubmission`/`githubCancelSubmission`/`githubSubmissions` 等），未改 host/契约/测试；RPC 载荷与返回字段严格按 `docs/R-19-GitHub发布-BX2接口契约.md`。
- **T-23（对话可读性）**：同一份 `client/main.jsx`/`styles.js` 上继续，未回退 `ChatMarkdown`/`.cw-md-*`/快捷选择折行；`verify-chat-readability-preview` 回归通过（见第八节）。
- **T-13（对话与方案确认升级）**：滚动锚点、对话框尺寸/偏好、重叠列、色块均未改；TaskDetailModal 仅新增 GitHub 发布区，既有结构/文案保留；`verify-conversation-plan-upgrade-preview` 通过。
- **T-4 / T-6 / T-7 / T-10 / T-11 / T-14**：既有设置/看板/时间视图/里程碑/头像/身份等未改语义；相关预览回归见第八节。
- **T-36 / T-38（设计令牌与响应式）**：字号全令牌化、无新色值/新玻璃/新全局选择器；全量测试覆盖。
- **T-17（集成到 DSH 实际运行代码并实机只读验证）**：本任务只交付任务分支与构建产物 `client.js`，组件级 headless 预览通过；**未在 DSH 实机运行环境重载复核**；T-17 需把本提交的 `client`/`client.js` 集成到运行工作台，并准备真实仓库/gh 登录环境以实机验证连接检测（P-15 当前真实环境 gh 未安装、无远端，按 T-15 记录只实测到 `not_configured`/`gh_missing`；真实写入由 BX-3/T-18 负责）。
- **T-18（BX-3 首次真实提交）**：UI 只创建/移交发布单，由执行协作框（默认 BX-3）领取执行；需 T-17 集成完成后由 BX-3 实机执行。
- **T-16 合并顺序**：内层提交父为 `005d0ae`（含 T-15、T-23）；外层父为最新集成 `9a53b97`，gitlink 指向 T-16 内层提交；后续 T-17/T-24/T-16 相关改动以合并后的内层为基线。

## 八、既有预览回归结果

在 T-16 内层（`005d0ae` + T-16 改动）逐个运行，证据只保留在临时日志中；运行后被改写的其他任务 `docs/evidence/**` 已 `git checkout -- docs/evidence` 还原，未纳入 T-16 提交。

| 预览脚本 | 结果 | 说明 |
| --- | --- | --- |
| `verify-chat-readability-preview`（T-23） | 10/10 通过 | 对话可读性/长选项/滚动锚点未回退 |
| `verify-settings-preview` | 13/13 通过 | 原断言写死「7 分区」，T-16 合法新增第 8 个「GitHub 发布」分区后，最小更新期望为 8 分区并加入 GitHub 标签；其余设置断言不变 |
| `verify-task-density-preview`（T-11） | 13/13 通过 | 任务列表精简/已完成折叠/时间视图 |
| `verify-conversation-plan-upgrade-preview`（T-13） | 22/22 通过 | 对话滚动/锚点、对话框尺寸、重叠列、方案色块 |
| `verify-dock-preview` | 16/16 通过 | 管家 Dock、方案确认卡、附件、composer |
| `verify-board-preview` | 13/13 通过 | 看板 6 列、多分辨率无溢出 |
| `verify-offpeak-ui-preview` | 11/11 通过 | 闲时里程碑 UI |
| `verify-autonomy-ui-preview` | **11/12，既有失败** | 失败项为 T-51 里程碑弹窗 `datetime-local` 断言；在 `005d0ae` 基线克隆上复跑结果完全相同（11/12，同一断言），与 T-16 无关，未改动该界面/测试 |
| `verify-autonomy-compact-preview` | 14/14 通过 | 自主里程碑紧凑布局 |
| `verify-plan-ui-preview` | ALL PASS | T-19 UI 预览回归 |
| `verify-plan-milestone-preview` | 12/12 通过 | 待确认方案里程碑下拉 |
| `verify-design-system-preview` | 5 项全部通过 | 设计令牌与基础组件 |
| `verify-anime-avatar-preview` | 9/9 通过 | 动漫头像与回退 |
| `verify-box-identity-preview` | 9/9 通过 | 协作框身份编辑 |
| `verify-identity-preview` | 8 项全部通过 | 身份 chip 与任务卡复用 |
| `verify-milestone-time-preview` | 15/15 通过 | 里程碑/截止时间视图交互 |

结论：**15/16 通过**；唯一失败项已用基线（`005d0ae`）复跑证明为既有失败，T-16 未改其相关代码路径。

## 附：对既有测试/预览的最小适配清单

- `tests/autonomy-compact.test.js`、`tests/dock-plan-ui.test.js`、`tests/plan-milestone-select.test.js`、`tests/settings-ui.test.js`：直接 `rpc('...')` 白名单新增 T-15 契约的 4 个动作（`githubConnection`、`githubPreview`、`githubCreateSubmission`、`githubSubmissions`）；未放宽其他断言。
- `scripts/verify-settings-preview.mjs`：期望分区数 7→8，并加入 `github` / 「GitHub 发布」；仅适配新增的 GitHub 设置分区。

## 九、证据清单

- 改后结果：`docs/evidence/t16/after/verify-output.txt`、`github-publish-result.json`、`github-publish-preview.html`
- 改后截图（12 张）：`settings-1440.png`、`settings-missing-1440.png`、`records-1440.png`、`entry-1440.png`、`entry-disabled-1440.png`、`preview-1440.png`、`preview-fresh-1440.png`、`preview-blocked-1440.png`、`preview-notready-1440.png`、`preview-related-1440.png`、`preview-idempotent-1440.png`、`statuses-1440.png`
- 改前结果：`docs/evidence/t16/before/verify-output.txt`、`github-publish-result.json`、`github-publish-preview.html`、`baseline-settings-1440.png`、`baseline-task-1440.png`
- 变更文件：`client/github-ui.js`（新增）、`client/main.jsx`、`client/styles.js`、`client.js`、`tests/github-ui.test.js`（新增）、`tests/autonomy-compact.test.js`、`tests/dock-plan-ui.test.js`、`tests/plan-milestone-select.test.js`、`tests/settings-ui.test.js`、`scripts/verify-github-publish-preview.mjs`（新增）、`docs/GitHub提交界面-T16-实现与记录.md`（新增）、`docs/evidence/t16/**`（新增）
