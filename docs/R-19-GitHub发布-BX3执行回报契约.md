# R-19 GitHub 发布支撑层 — BX-3 执行与回报契约（T-15）

> 唯一实际向 GitHub 写入的执行者：**BX-3**（工程配置 `github.executorBoxId`，默认 `BX-3`）。
> host 支撑层只做绑定、只读检测、冻结预览与发布单/审计；**没有也不提供** git push / PR 创建 / 分支删除 / force 的 host 执行路径或 RPC。
> 支撑层 RPC/数据字段见 `docs/R-19-GitHub发布-BX2接口契约.md`。

## 1. 如何拿到发布单

1. 用户在工作台「提交到 GitHub」预览并确认后，host 生成唯一持久发布单 `SUB-n`（状态 `pending`），`executorBoxId` 默认 `BX-3`。
2. 管家/用户把发布单号 `SUB-n` 派给 BX-3（或在 BX-3 会话中直接使用 host 工具）。
3. BX-3 会话注册有 host 工具 **`collab_github_submission`**（仅工程配置的执行者可用；其他协作框调用会被拒绝：`仅发布执行者（BX-3）可以使用 GitHub 发布单工具`）。

工具 `action`：

| action | 参数 | 返回/用途 |
|---|---|---|
| `list` | 无 | `note` 告诉你（BX-3）有多少条发布单；`detail` 是 JSON 摘要数组（id/status/branchName/taskIds/manifestHash 等）。 |
| `get` | `submissionId` | 返回该发布单完整详情（`detail` 为 JSON：冻结清单 files/diffstat/风险、sourceCommit/sourceTree/baseCommit/baseKind、branchName、commitMessage、authorName/Email、target、当前 execution/reports）。 |
| `claim` | `submissionId` | 领取发布单：`pending → executing`（`execution.attempt+1`、claimedByBoxId、startedAt）。只有配置的执行者可以领取。重复领取幂等。 |
| `report` | `submissionId, status, branch?, commitSha?, prUrl?, error?, prError?, logs?` | 回报执行证据，写入发布单与项目/任务审计事件（详见 §4）。 |

输出结构（工具严格 schema）：`{ ok, submissionId, status, note, detail }`；`note` 可读，`detail` 为 JSON 文本。失败时 `{ ok:false, submissionId, status:"", note:"…失败原因", detail:"" }`。

## 2. 执行前检查（只读，BX-3 自行完成）

- 读取 `get` 返回的 `submission`：
  - `target.repoPath`：发布仓库路径（P-15 为内层 `dsh-collab-workbench`，**不要用外层含缓存/虚拟环境的工作区根**）。
  - `sourceCommit`：冻结的源提交；`sourceTree`：该提交的树对象 SHA（`git rev-parse <sourceCommit>^{tree}`）；`baseCommit`/`baseKind`：比较基线（`baseKind === "empty"` 表示无父提交，空基线首次发布）。
  - `branchName`：**唯一允许推送的新分支**（生成或用户命名；已校验不为 `main`/`master`/`baselineBranch`）；`commitMessage`：可编辑提交信息（已含任务/需求标识）；`authorName`/`authorEmail`：提交作者身份（空则用仓库 git 配置）。
  - `manifest.files`/`diffstat`/`risks`/`manifestHash`：冻结清单。`blocked` 必须为 false 才能创建（host 已在创建时拦截）。
  - `status` 必须为 `pending`；`executorBoxId` 必须等于本框（否则拒绝）。
- 在本地仓库确认 `sourceCommit`/`sourceTree` 存在；不得修改 `main` 或其他分支，不得在脏工作区混入未冻结内容；所有写入只发生在临时目录/临时 index 与本发布单新分支上。

## 3. 执行步骤（BX-3 唯一执行；host 不执行）

> 以下命令由 BX-3 在其会话内自行执行；host 不存在这些写入命令的自动执行。命令仅作契约示例，禁止 force/删除分支/推基线。

1. `claim` 发布单（工具 action=claim）→ 状态进入 `executing`，记录 attempt。
2. 在 `target.repoPath` 构造冻结提交（**不切换/污染主工作区**；可使用临时 index/worktree）：
   - 树 = `sourceTree`；父 = `baseCommit`（仅 `baseKind !== "empty"` 时；`empty` 时无父提交，root commit）。
   - 提交信息 = `submission.commitMessage`（原样；可含多行，用临时文件/参数传递，禁止 shell 拼接注入）。
   - 作者/提交者 = `submission.authorName`/`submission.authorEmail`（非空时覆盖；否则用仓库 git 配置）。
   - 示例（PowerShell/普通命令用参数数组，不把用户输入拼进 shell）：
     ```text
     git -C <repoPath> commit-tree <sourceTree> [-p <baseCommit>] -F <commit-message-file>
       （环境变量 GIT_AUTHOR_NAME / GIT_AUTHOR_EMAIL / GIT_COMMITTER_NAME / GIT_COMMITTER_EMAIL）
     ```
   - 核验：新提交的树必须等于 `sourceTree`；父提交必须等于 `baseCommit`（`empty` 时无父）。若不一致，不要推送，回报 `failed`。
3. 只创建/更新本发布单的新分支引用（不得删除/覆盖基线，不得 force）：
   - `branchName` 已存在于本地/远端且指向不同提交 → **不得强推**；回报 `failed`（说明分支已存在）。
   - 新分支指向步骤 2 的新提交；`refs/heads/<branchName>` 仅允许该新分支。
4. 推送新分支（**只允许新分支**；禁止 `--force`/`-f`/`--force-with-lease`、禁止推送 `main`/`master`/`baselineBranch`、禁止删除远端分支）：
   - `git -C <repoPath> push <target.remote> refs/heads/<branchName>:refs/heads/<branchName>`（不加 force；若远端拒收/保护分支/权限失败/网络失败，保留本地提交并回报 `failed`）。
   - 推送后用只读方式核验远端分支 SHA 与新提交 SHA 一致（`git ls-remote`/`gh api` 等）。
5. 回报 `pushed`：
   - 工具 `report`：`{ submissionId, status: "pushed", branch: <branchName>, commitSha: <新提交完整 SHA>, logs: <脱敏后的命令/校验日志>, prError?: <若已推送但无法创建 PR 的原因> }`。
   - `branch` 必须等于发布单 `branchName`；`commitSha` 必须为 7–64 位十六进制（建议完整 40 位）；host 会校验并写入 `execution.branch/commitSha/pushedAt`，写项目与任务审计事件。
6. 如 `target.createPr === true` 且远端基线分支存在，尝试创建 PR（由 BX-3 执行）：
   - 目标仓库 `owner/repo`、base = `baselineBranch`、head = `branchName`；标题/正文可引用发布单任务号与需求号。
   - 成功后回报 `report`：`{ submissionId, status: "pr_created", branch, commitSha, prUrl: "https://github.com/<owner>/<repo>/pull/<n>", logs }`。
   - 若远端为空/无基线/PR 创建失败，**保留已推送分支与提交**，回报 `status:"pushed"` 并在 `prError` 写清原因（不要伪造 PR URL）。
7. 失败时回报 `report`：`{ submissionId, status: "failed", error: "<可读失败原因>", logs: <已脱敏日志>, branch?: <若已推>, commitSha?: <若已产生> , prError? }`。
   - host 将状态置 `failed`、保存错误/日志（脱敏、限长）与审计；本地分支/提交保留。
   - 用户在工作台点「重试」后 `failed → pending`（`retryCount+1`），BX-3 需重新 `claim`（attempt 再次 +1）。
8. 始终使用只读方式核验结果；**不得**把本地提交或伪造链接报成远端成功。

## 4. 回报状态机（host 强制）

| 当前 | 动作/回报 | 下一状态 | 说明 |
|---|---|---|---|
| `pending` | `claim` | `executing` | 仅 executor；attempt+1 |
| `executing` | `report executing` | `executing` | 可追加进度日志/错误；重复且无变化幂等 |
| `executing` | `report pushed` | `pushed` | 必须带 `branch`（= branchName）与 `commitSha` |
| `pushed` | `report pr_created` | `pr_created` | 必须 `createPr:true`、带 branch/commitSha/prUrl；URL 必须是目标仓库 `https://github.com/<owner>/<repo>/pull/<n>` |
| `executing`/`pushed` | `report failed` | `failed` | 必须带 `error`；branch/commitSha 若带必须与记录一致；日志脱敏 |
| `failed` | `githubRetrySubmission`（用户） | `pending` | 重新校验冻结清单仍一致；清空 execution、保留 reports；重试次数+1 |
| `pending`/`failed` | `githubCancelSubmission`（用户） | `cancelled` | 取消后不可领取/重试 |
| `pr_created` | — | 终态 | 不允许再报告 |

规则要点：
- 非 `executing` 不能报告 `pushed`；非 `pushed` 不能报告 `pr_created`；`pending` 不能直接报告失败/推送（必须先 claim）。
- `branch` 永远只能是发布单 `branchName`；任何 `main`/`master`/基线分支都会被拒绝。
- `commitSha` 已记录后不能改成其他 SHA；`prUrl` 已记录后不能改成其他 URL。
- 重复相同终态报告幂等（不重复写事件/日志）；内容冲突返回可读错误。
- host 持久化 `reports[]`（最多 50 条）、`execution.logs`（最多 100 行×2000 字符，全部脱敏）；任何 token/凭据不会进入状态/响应/审计。

## 5. 安全护栏（必须遵守，host 也强制）

- **仅新分支**：发布分支不能等于 `main`/`master`/`baselineBranch`；分支名不得以 `-` 开头、含 `..`/`//`/`@{`/空格/控制字符/`.lock` 结尾。
- **禁止 force push / 删除分支 / 推主线**：host 代码中没有这些命令；BX-3 也不得执行。若远端拒绝/保护分支/非快进 → 保留本地提交，回报失败。
- **禁止命令注入**：分支、SHA、PR URL、日志/错误均经校验/脱敏；BX-3 执行 git/gh 时使用参数数组，不把发布单字段拼进 shell 字符串。
- **凭据**：只复用 host 的 `gh` 登录态或环境变量；绝不请求/打印/持久化 token；回报日志若含敏感值会被 host 脱敏，但 BX-3 也不应主动打印。
- **不伪造成功**：必须用远端只读核验确认 branch/SHA/PR；本地提交不等于远端成功。
- **不改业务代码/不修实现 bug**：BX-3 只执行发布；发现问题回报阻塞由 BX-1 处理。
- **其他协作框**：调用发布单工具会被拒绝；BX-3 是唯一外部写入者。host 的 RPC 也不提供任何 push/PR 创建动作。

## 6. P-15 当前真实前置条件（T-15 实测，2026-12-30）

- `gh` 在 host 上**未安装**（只读检测 `gh_missing`）；发布仓库（内层 `dsh-collab-workbench`）**没有配置远端**；owner/repo 尚未由用户提供。
- 因此 T-18 在用户提供 GitHub 仓库地址（owner/repo 或 URL）、`gh` 完成安装并登录（且账号具备 WRITE 权限、远端可达）之前，应如实回报阻塞，不得猜测仓库或向未知远端写入。
- host 支撑层只读探测证据见 `docs/evidence/t15/real-p15-connection.json`。

## 7. BX-3 交付证据清单（回报 T-18 时）

1. 工具 `get` 的发布单号、`manifestHash`、`branchName`、`sourceCommit`/`sourceTree`/`baseCommit`。
2. 新提交 SHA、`git rev-parse <newCommit>^{tree}`（应等于 `sourceTree`）、父提交（应等于 `baseCommit`；空基线为无父）。
3. 推送命令（脱敏）、远端 `ls-remote`/`gh api` 核验出的分支 SHA（应等于新提交 SHA）。
4. PR URL（若有）；若未创建 PR，写明 `prError` 原因（远端为空/无基线/权限/网络等）并保留已推送分支/提交。
5. 失败时：可读失败原因与脱敏日志、已保留的本地分支/提交、当前发布单状态（host 已落库）。
