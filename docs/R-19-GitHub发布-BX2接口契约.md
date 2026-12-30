# R-19 GitHub 发布支撑层 — BX-2 前端接口契约（T-15）

> 对应代码：`host/github.js`、`host/engine.js`（T-15 方法）、`host/index.js`（RPC actions）
> 适用：BX-2 的 T-16「GitHub 提交界面」；本契约只做前端展示与调用，**不包含任何 git push / GitHub 外部写入 RPC**。
> 真实外部写入只能由 BX-3 执行，见 `docs/R-19-GitHub发布-BX3执行回报契约.md`。

## 1. 项目级非机密绑定（工程设置）

保存：`updateProject` RPC，payload `{ projectId, config: { github: { ...patch } } }`（与现有设置保存一致）。
读取：`state` RPC → `value.project.config.github`；`state` 还会返回 `value.project.githubSubmissions`（发布单列表）。

`config.github` 字段（全部非机密；**不接受也不存储任何 token/密码**，未知字段被忽略）：

| 字段 | 类型 | 默认 | 说明 / 校验 |
|---|---|---|---|
| `repoPath` | string | `''` | 发布仓库路径（绝对路径，或相对工程 `workspaceDir`）。P-15 应填内层 `D:/DSH work/DSH 多智能体协作工作台/dsh-collab-workbench`，**不要填含缓存/虚拟环境的外层工作区根**。预览/连接时校验存在且是 Git 仓库。 |
| `owner` | string | `''` | GitHub owner（与 `repo` 同时填写）；`[A-Za-z0-9][A-Za-z0-9_.-]{0,98}[A-Za-z0-9]`。 |
| `repo` | string | `''` | GitHub 仓库名（与 `owner` 同时填写）。 |
| `repoUrl` | string | `''` | 可选：`https://github.com/owner/repo(.git)` 或 `git@github.com:owner/repo.git`；若 `owner`/`repo` 同时存在必须一致；**不得含用户信息/凭据**。owner/repo 为空时可由 `repoUrl` 或仓库 origin 推导。 |
| `baselineBranch` | string | `main` | 目标基线分支（PR base / 默认比较基线）；只允许安全分支名，不能以 `-` 开头/含 `..`、空格、控制字符等。 |
| `remote` | string | `origin` | Git 远端名。 |
| `createPr` | boolean | `true` | 是否由 BX-3 在推送成功后尝试创建 PR。 |
| `authorName` | string | `''` | 提交作者名（可配置；空则 BX-3 使用仓库 git 配置）。 |
| `authorEmail` | string | `''` | 提交作者邮箱（可配置；空则用仓库 git 配置；有值时校验基本邮箱格式）。 |
| `executorBoxId` | string | `BX-3` | 唯一允许实际执行发布的协作框 ID（默认 BX-3）；`[A-Za-z0-9_-]{1,32}`。 |
| `branchPrefix` | string | `publish` | 默认发布分支前缀；`[A-Za-z0-9][A-Za-z0-9._-]{0,30}`。 |
| `baseRef` | string | `''` | 可选：显式比较基线（分支/commit/`HEAD~1` 等安全 ref）。为空时按：远端跟踪 `refs/remotes/<remote>/<baselineBranch>` → 本地 `refs/heads/<baselineBranch>` → 空基线（首次发布全量树）。 |

保存校验失败时 `updateProject` 返回 `{ ok:false, error }`，可读中文错误（前端展示即可）。
工程设置 UI 不应要求用户输入 GitHub token；认证复用 host 的 `gh` 登录态或 host 环境变量。

## 2. RPC 一览

所有 RPC 走既有 `/api/collab-workbench/rpc`，返回 `{ ok:true, value }` 或 `{ ok:false, error }`。

| action | payload | 说明 |
|---|---|---|
| `githubConnection` | `{ projectId }` | 只读连接/权限检测（无副作用）。 |
| `githubPreview` | `{ projectId, taskIds?, sourceRef?, baseRef?, commitMessage?, branchName? }` | 生成冻结预览（无状态写入、无外部写入）。 |
| `githubCreateSubmission` | `{ projectId, previewHash, taskIds?, sourceRef?, baseRef?, commitMessage?, branchName? }` | 用户确认后创建/幂等返回发布单（pending）。 |
| `githubRetrySubmission` | `{ projectId, submissionId }` | 失败发布单重试（failed→pending；重新校验冻结清单仍一致）。 |
| `githubCancelSubmission` | `{ projectId, submissionId, reason? }` | 取消 pending/failed 发布单。 |
| `githubSubmission` | `{ projectId, submissionId }` | 读取单条（含 status/execution/reports/manifest）。 |
| `githubSubmissions` | `{ projectId }` | 列表（新→旧）。`state` 里 `project.githubSubmissions` 也可直接渲染。 |

**没有** `githubPush`/`githubReport` 等外部写入 RPC；前端不得也不存在直接执行 git push 的接口。报告 `/未知操作/`。

## 3. `githubConnection` 返回

```json
{
  "ok": false,
  "status": "gh_missing",
  "code": "gh_missing",
  "ready": false,
  "message": "可读中文状态说明",
  "checks": {
    "ghInstalled": false, "ghAuthenticated": false, "account": "",
    "authSource": "", "tokenSource": "",
    "repoAccessible": false, "viewerPermission": "", "canPush": false, "canCreatePr": false,
    "remoteConfigured": false, "remoteReachable": false, "remoteEmpty": false,
    "baselineBranchExists": false, "localBaselineSha": "", "remoteBaselineSha": "",
    "diverged": false, "headShort": "", "remoteUrl": ""
  },
  "binding": { "repoPath": "", "owner": "", "repo": "", "repoUrl": "", "remote": "origin", "baselineBranch": "main", "createPr": true, "originUrl": "", "executorBoxId": "BX-3" },
  "errors": ["可读错误（已脱敏）"],
  "warnings": ["可读提醒（如本地/远端基线不一致、远端为空）"],
  "checkedAt": "ISO"
}
```

`status` 取值与前端引导：

| status | 含义 | UI 指引 |
|---|---|---|
| `not_configured` | `repoPath` 为空 | 引导到工程设置填写发布仓库路径与 owner/repo |
| `invalid_binding` | 路径不存在/不是 Git 仓库/owner-repo 缺失或不匹配/URL 不合法 | 展示 `errors`，引导修正绑定 |
| `gh_missing` | `gh --version` 失败 | 提示在 host 安装 GitHub CLI 并登录；或由 host 配置环境变量凭据 |
| `gh_not_authenticated` | `gh auth status` 失败 | 提示 host 执行 `gh auth login`；不要在页面输入 token |
| `repo_unreachable` | `gh repo view` 失败（非权限） | 引导检查 owner/repo、网络、账号可见性 |
| `no_permission` | `viewerPermission` 为 READ/TRIAGE/未知，或 403 | 提示需要 WRITE 及以上权限；不允许创建发布单 |
| `remote_not_configured` | 发布仓库无 `remote` | 提示配置 origin（或 remote）指向 GitHub 仓库 |
| `remote_unreachable` | `git ls-remote` 失败 | 提示检查远端/网络/登录状态 |
| `ready` | 全部通过 | 允许预览/确认；若 `checks.diverged` 或 `checks.remoteEmpty` 展示 `warnings` |

注意：
- `ok` 仅 `ready` 时为 true。
- 只读检测**不返回**任何 token/完整凭证；`errors`/`warnings`/`remoteUrl`/`originUrl` 已脱敏。前端不得要求用户粘贴 token。
- `checks.ghAuthenticated` 只表示 host 的 gh 登录态/环境变量可用；**不能**由此推断当前浏览器用户有 GitHub 权限。
- `githubConnection` 可随时调用；预览本身不依赖连接成功（但推荐连接为 `ready` 且 `canConfirm` 才允许确认）。

## 4. `githubPreview` 返回（冻结预览）

请求参数：
- `taskIds`：字符串或数组；**省略/空数组 = 全部 `done` 任务**。任何非 `done` 任务（running/review/blocked/failed/cancelled/ready/todo）都会让预览报错：`任务 T-x 尚未验收（当前状态：…），不能提交到 GitHub`。
- `sourceRef`：默认 `HEAD`；必须是安全 ref/commit；若指向未验收任务的任务分支会被拒绝。
- `baseRef`：可选，覆盖 `config.github.baseRef`；必须是安全 ref/commit。
- `commitMessage`：可编辑提交信息；为空用默认草稿；最长 8000 字符；token 形态会脱敏。
- `branchName`：可选自定义新分支名；必须安全且不能是受保护分支（`main`/`master`/`baselineBranch`）；省略则生成 `publish/<sourceCommit 前 8 位>-<任务哈希 6 位>`。

返回主要字段：

```json
{
  "previewHash": "manifestHash（同一内容稳定；确认时必须原样回传）",
  "manifestHash": "同上",
  "blocked": false,
  "canConfirm": true,
  "target": { "repoPath": "...", "owner": "octo", "repo": "demo", "repoUrl": "", "remote": "origin", "baselineBranch": "main", "createPr": true, "authorName": "", "authorEmail": "", "executorBoxId": "BX-3" },
  "sourceRef": "HEAD", "sourceCommit": "40位SHA", "sourceTree": "树SHA", "sourceBranch": "main",
  "baseRef": "refs/remotes/origin/main", "baseCommit": "40位SHA", "baseKind": "remote_tracking|local_branch|explicit|empty",
  "branchName": "publish/xxxxxxxx-yyyyyy", "proposedBranch": "publish/xxxxxxxx-yyyyyy",
  "protectedBranches": ["baselineBranch", "main", "master"],
  "taskIds": ["T-1"], "requirementIds": ["R-1"],
  "selectedTasks": [{ "id": "T-1", "title": "...", "status": "done", "requirementId": "R-1", "branch": "..." }],
  "commitMessage": "最终/可编辑提交信息", "defaultCommitMessage": "默认草稿（含任务号/需求号）",
  "diffstat": { "filesChanged": 3, "additions": 12, "deletions": 2, "binaryFiles": 0 },
  "files": [{ "path": "src/a.js", "status": "A|M|D", "additions": 3, "deletions": 0, "binary": false, "size": 100, "sha": "blobSHA" }],
  "risks": [{ "level": "block|warn", "code": "env_file|local_cache|large_file|suspected_secret|...", "path": "...", "line": 1, "message": "可读说明（不含密钥原文）" }],
  "blockingRisks": [],
  "warnings": ["工作区未提交改动不会进入发布单", "按空基线计算首次发布全量清单", "本地/远端基线不一致"],
  "workingTreeDirty": false,
  "guardrails": { "writeCapable": false, "externalWritesAllowed": false, "executorBoxId": "BX-3", "newBranchOnly": true, "forcePushAllowed": false, "branchDeletionAllowed": false, "directBaselinePushAllowed": false },
  "relatedSubmissions": [{ "id": "SUB-1", "status": "pr_created", "statusLabel": "PR 已创建", "branchName": "...", "manifestHash": "...", "sameManifest": false }],
  "hasActiveOrSuccessfulSubmission": true
}
```

风险码（`level`）：
- `block`：`env_file`（`.env*` 除 example/sample/template）、`private_key_file`、`credential_file`、`local_cache`/`local_cache_file`（node_modules/.venv/__pycache__/.cache 等）、`large_file`（>10 MiB）、`suspected_secret`（私钥头/AKIA/ghp_/github_pat_/sk-/xox?-/AIza 等）、`no_changes`、`secret_scan_failed`。
- `warn`：`generated_path`（dist/build/coverage）、`generated_file`（*.log/*.map/*.min.* 等）、`large_file`（>2 MiB）、`suspected_credential_pattern`（引号内 token/password/secret 赋值）、`secret_scan_truncated`。
- **`blocked`/`canConfirm`**：存在任何 `block` 风险时 `blocked:true`、`canConfirm:false`；`githubCreateSubmission` 会拒绝。
- 风险输出**绝不包含**密钥/凭据原文；只包含路径、行号与静态说明。

预览行为：
- 只读 git 操作（rev-parse/status/diff/ls-tree/grep），**不写状态文件、不修改仓库 refs、不访问 GitHub 写入**；同一输入与同一提交可重复得到相同 `manifestHash`。
- 工作区未提交改动不进入发布清单（冻结的是 `sourceCommit` 的树 `sourceTree`）；仅以 `workingTreeDirty/warnings` 提示。
- 无远端/无本地不同基线时按空基线（`baseKind: "empty"`）给出全量树清单并警告；已有远端基线时默认比较远端跟踪分支。若远端已有基线但本地没有对应 commit，请在 host `git fetch` 或配置 `baseRef`/commit SHA 后重新预览。

## 5. `githubCreateSubmission`

- 必须回传预览的 `previewHash`（否则报 `缺少 previewHash`；与重新计算的预览不一致报 `发布预览已过期（仓库或内容已变化），请重新预览后再确认`）。
- `blocked`/`!canConfirm` 时拒绝：`发布预览存在阻断风险，无法创建发布单：…`。
- 生成唯一发布单 `SUB-n`：
  - 状态 `pending`（待执行），`executorBoxId` 默认为 `BX-3`，任务/需求/冻结清单/`manifestHash`/`branchName`/`sourceCommit`/`sourceTree`/`baseCommit`/`commitMessage`/作者身份全部持久化；
  - 写项目事件与每个所选任务的 `github_submission_created` 审计；
  - **幂等**：相同 `manifestHash` 且已有非 cancelled 发布单（pending/executing/pushed/pr_created/failed）时返回该单 `{ idempotent:true, created:false, submission }`，不新增记录/事件；`failed` 时带 `canRetry:true`。前端应提示既有单号/状态，不要重复确认。
  - 只有既有单为 `cancelled` 时才允许为同一清单创建新单（新 `SUB-n`）。
- 返回 `{ submission, idempotent, created, canRetry?, note }`；`submission` 结构见 §6。

## 6. 发布单字段（`submission`）

```json
{
  "id": "SUB-1", "projectId": "P-15", "kind": "github_publish", "schemaVersion": 1,
  "status": "pending|executing|pushed|pr_created|failed|cancelled",
  "statusLabel": "待执行|提交中|已推送|PR 已创建|失败|已取消",
  "createdAt": "ISO", "updatedAt": "ISO", "createdBy": "user",
  "executorBoxId": "BX-3", "executorBoxName": "git代码提交-DSH多工程AI协作工作台",
  "target": { "repoPath": "...", "owner": "octo", "repo": "demo", "repoUrl": "", "remote": "origin", "baselineBranch": "main", "createPr": true, "authorName": "", "authorEmail": "", "executorBoxId": "BX-3" },
  "sourceRef": "HEAD", "sourceCommit": "SHA", "sourceTree": "treeSHA", "sourceBranch": "main",
  "baseRef": "...", "baseCommit": "SHA/空树哈希", "baseKind": "remote_tracking|local_branch|explicit|empty",
  "branchName": "publish/xxxxxxxx-yyyyyy", "proposedBranch": "publish/xxxxxxxx-yyyyyy",
  "taskIds": ["T-1"], "requirementIds": ["R-1"], "selectedTasks": [],
  "commitMessage": "...", "defaultCommitMessage": "...", "authorName": "", "authorEmail": "",
  "manifest": { "files": [], "diffstat": {}, "risks": [], "warnings": [], "protectedBranches": [], "guardrails": {}, "previewedAt": "ISO" },
  "manifestHash": "...", "previewHash": "...", "risks": [], "blocked": false, "canConfirm": true,
  "inputs": { "taskIds": [], "sourceRef": "", "baseRef": "", "commitMessage": "...", "branchName": "..." },
  "execution": {
    "attempt": 0, "claimedByBoxId": "", "startedAt": null,
    "branch": "", "commitSha": "", "prUrl": "", "pushedAt": null, "prCreatedAt": null,
    "finishedAt": null, "error": "", "prError": "", "logs": []
  },
  "reports": [{ "at": "ISO", "status": "pushed", "branch": "...", "commitSha": "...", "prUrl": "...", "error": "", "prError": "", "logs": [], "boxId": "BX-3" }],
  "retryCount": 0, "cancelledAt": null, "cancelReason": ""
}
```

状态/前端展示：
- `pending` 待执行：显示发布单号、冻结清单/哈希、目标分支、等待 BX-3（executorBoxId）领取；不可取消后再重复创建。
- `executing` 提交中：已领取；显示 attempt/开始时间；不可取消（外部动作可能进行中）。
- `pushed` 已推送：显示 `execution.branch`、`execution.commitSha`、推送时间；若 `execution.prError` 非空显示「已推送但未创建 PR：原因」；可继续等待 `pr_created`。
- `pr_created` PR 已创建：显示 `execution.prUrl`（仅 https://github.com/<owner>/<repo>/pull/<n>）与复制/打开按钮；终态。
- `failed` 失败：显示 `execution.error`（已脱敏）、`logs`（已脱敏）、可读原因；可按契约「重试」（`githubRetrySubmission`）或取消；重试成功后回到 pending。
- `cancelled` 已取消：显示取消原因；不可领取/重试；可重新预览创建新单。
- `execution.logs`/`reports[].logs` 已脱敏、限长（最多 100 行 × 2000 字符）；不展示原始 token。

## 7. `githubRetrySubmission` / `githubCancelSubmission` / `githubSubmission` / `githubSubmissions`

- 重试：仅 `failed` 可重试。host 会重新计算冻结预览并校验 `manifestHash` 不变；若仓库/基线/内容已变化，报错 `发布内容已变化（原预览已过期），请重新预览并创建新的发布单`。成功后 `status:pending`、`retryCount+1`、`execution` 清空（保留 `reports` 历史），需 BX-3 重新 claim。
- 取消：仅 `pending`/`failed` 可取消；`executing`/`pushed`/`pr_created` 报错。取消写 `github_submission_cancelled` 审计；已取消重复取消幂等。
- 查询：返回 `{ submission }`；`githubSubmissions` 返回 `{ submissions }`（按 createdAt 倒序）。
- 所有动作错误均为可读中文，不返回 token/凭据；凭据/日志均脱敏。

## 8. 前端限制与验收提示

- 仅 `status === 'done'` 的任务展示可用「提交到 GitHub」入口；running/review/blocked/failed/cancelled/ready/todo 禁用并说明原因。`githubPreview` 会对传入的非 done 任务报错。
- 建议：`githubConnection` 非 `ready`、`preview.blocked` 或 `!preview.canConfirm` 时禁用确认按钮；展示阻断风险而不是绕过。
- 确认后仅调用 `githubCreateSubmission` 并展示返回的 `submission`；**不得**在浏览器/前端调用 git push 或自行构造外部写入。
- 重复确认同一预览 → 幂等返回既有发布单；已有 `relatedSubmissions` 时显示「已有进行中/成功提交单 SUB-x」提示（`hasActiveOrSuccessfulSubmission`）。
- `state` 刷新后 `project.githubSubmissions` 仍在（重启/刷新不丢）；连接检测结果不持久化，按需重新调用。
