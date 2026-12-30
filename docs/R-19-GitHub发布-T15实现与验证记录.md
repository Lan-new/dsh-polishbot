# R-19 GitHub 发布支撑层 — T-15 实现与验证记录

> 任务：T-15「GitHub 提交功能支撑层：绑定/只读检测/发布单预览与审计（host/契约/测试）」
> 分支：`task/t-15-github-host`（内层 worktree `C:\Users\Admin（无密码）\.dsh\worktrees\P-15\t-15-github-host\dsh-collab-workbench`）
> 范围：`host/github.js`（新增）、`host/engine.js`、`host/index.js`、`tests/github-publish.test.js`（新增）、`tests/host.test.js`、`docs/`。

## 1. 实现概要

- **项目级绑定**：`project.config.github`（`repoPath`/`owner`/`repo`/`repoUrl`/`baselineBranch`/`remote`/`createPr`/`authorName`/`authorEmail`/`executorBoxId`/`branchPrefix`/`baseRef`），由 `mergeProjectConfig` 校验并持久化；无 token 字段；旧工程加载自动补默认；P-15 应绑定内层 `dsh-collab-workbench`。
- **只读连接检测**（`createGithubOps().checkConnection`）：`gh --version`、`gh auth status`、`gh repo view --json viewerPermission`、`git remote get-url`、`git ls-remote --heads`（只读）；区分 `not_configured / invalid_binding / gh_missing / gh_not_authenticated / repo_unreachable / no_permission / remote_not_configured / remote_unreachable / ready`，返回结构化 `checks/errors/warnings`；错误/URL 全部 `redactSecrets`，不返回 token。
- **冻结预览**（`preview`）：只读 `rev-parse/diff/ls-tree/grep/status`，生成 `sourceCommit/sourceTree/baseCommit/baseKind`、文件清单（status/additions/deletions/binary/size/sha）、diffstat、可编辑提交信息默认草稿（任务/需求号）、拟推送新分支名、风险扫描与 `manifestHash`；仅 `done` 任务可入选（运行中/未验收拒绝）；工作区未提交改动不进入清单；不写状态、不改 refs、不访问外部写入。
- **风险扫描**：疑似密钥/凭据（私钥头/AKIA/ghp_/github_pat_/sk-/xox?-/AIza 等及引号内凭据赋值）、`.env*`/私钥/凭据文件、`node_modules/.venv/__pycache__/.cache` 等本地环境缓存、大文件（>10MiB block，>2MiB warn）、dist/build/coverage/*.log/*.map/*.min 生成物；block 风险使 `blocked=true`/`canConfirm=false` 且创建被拒；风险/日志绝不回显密钥原文。
- **发布单模型/状态机**：持久化 `project.githubSubmissions`（counter `githubSubmission`，ID `SUB-n`）；状态 `pending/executing/pushed/pr_created/failed/cancelled`；`create` 校验 `previewHash` 并做 `manifestHash` 幂等（非 cancelled 同清单返回既有单；cancelled 才允许新单）；`claim` 仅 executor 且 pending→executing；`report` 校验 executor/分支/SHA/PR URL/状态迁移并写项目+任务审计事件；`failed→pending` 重试（重算预览验证清单未变、retryCount+1）；`pending/failed→cancelled`；重启从 state.json 恢复。
- **唯一外部写入者**：`host/github.js` 不包含 push/PR 创建/删除分支/force 代码；host RPC 不暴露 push/report 写外网动作；新增 BX-3 会话工具 `collab_github_submission`（list/get/claim/report），仅 `config.github.executorBoxId`（默认 BX-3）可调用，其他协作框/其他操作被拒绝；真实 push/PR 只能由 BX-3 在收到发布单后自行执行并回报。
- **契约文档**：`docs/R-19-GitHub发布-BX2接口契约.md`、`docs/R-19-GitHub发布-BX3执行回报契约.md`。

## 2. 新增 RPC / 工具

- RPC：`githubConnection`、`githubPreview`、`githubCreateSubmission`、`githubRetrySubmission`、`githubCancelSubmission`、`githubSubmission`、`githubSubmissions`。
- BX-3 工具：`collab_github_submission`（action `list/get/claim/report`）。
- `state` 快照：`project.config.github`、`project.githubSubmissions`（含 manifest/execution/reports）。
- 无新增外部写入 RPC；`githubPush` 等为未知操作。

## 3. 自动化测试（本地裸仓库 + 模拟 gh + 真实只读 git）

- 新增 `tests/github-publish.test.js`（5 项）：
  1. 绑定配置校验/URL 解析/分支与引用护栏/凭据脱敏；
  2. 只读连接检测：gh 未安装、未登录、无权限、仓库不可达、403、远端未配置、远端不可达、远端为空、ready、未配置/非法路径；断言所有响应不含 token；
  3. 提交预览：只选 done 任务、运行中任务拒绝、冻结清单/diffstat/哈希、重复预览一致、状态文件/refs/远端无副作用、可编辑提交信息/分支、受保护分支与 `--all`/注入字符串拒绝、脏工作区不进入清单、无变更阻断、空基线首次发布；
  4. 风险扫描：`.env`/疑似密钥/缓存/大文件阻断且不泄露内容、创建被拒、无状态副作用；
  5. 发布单状态机：唯一持久/幂等、非 executor 拒绝、claim/重复 claim、非法分支/SHA/PR URL/顺序拒绝、pushed/pr_created 回报与重复幂等、失败/脱敏/重试/再次 claim、取消、幂等/取消后重建、重启持久化、BX-3 工具 claim/report、非 executor 工具拒绝；断言未调用任何 git push/gh pr create/--force/删除分支且远端/refs 未变。
- `tests/host.test.js` 新增 1 项：host RPC 绑定保存/读取、URL 非法拒绝、`githubConnection` 未配置状态、预览/查询/重试/列表 RPC 接线、未知 `githubPush` 拒绝、BX-3 工具注册（`collab_github_submission`）与越权拒绝。
- 全量测试（主内层 `4b2ec03` + T-15 改动）：`node --test "tests/*.test.js"` → **242/242 通过**（`tests/github-publish.test.js` 5/5、`tests/host.test.js` 15/15）。测试输出见 `docs/evidence/t15/tests-output.txt`。

## 4. P-15 内层仓库只读实测（2026-12-30）

- 主内层 `dsh-collab-workbench`：`main = 4b2ec030c1ae2390ec75033cb73ff3c39da0047f`，Git 仓库正常，`git remote -v` 为空（无远端）；host 上 `gh` 未安装。
- 直接只读探测（未修改任何 P-15 配置/状态）：
  - `repoPath` 为空 → `not_configured`；
  - 指向 P-15 内层仓库 + 示例 owner/repo（仅探测）→ **`gh_missing`**，同时报告 `remote_not_configured`（无 origin），`checks.ghInstalled=false`。
- 真实只读预览（实际内层仓库 `HEAD~1..HEAD`，T-12 证据提交）：5 个文件、+154/-0、2 个二进制、风险为空、`blocked=false`、`sourceTree=07e78818bcd2…`、`manifestHash=bba4b729a63e…`、拟分支 `publish/4b2ec030-13b42e`。
- 证据：`docs/evidence/t15/real-p15-connection.json`（无 token）。
- 未安装 gh/未配置远端是**真实环境前置条件**：T-18 需用户提供 GitHub 仓库地址、安装并登录 gh、具备写权限后才能真实写入；T-16/T-17 只能做到只读状态/预览/发布单，不得伪造已登录/已推送。

## 5. 已知限制 / 后续

- 本包**未**真实向 GitHub 写入、未创建 PR/T-18 提交；`gh` 未安装，除 `gh_missing` 外的连接状态（未登录/无权限/仓库不可达/远端不可达/ready/远端为空）由可注入 `exec` 的本地测试覆盖。
- 未改前端 UI（由 T-16 按契约实现）；未改既有 VCS/PR 行为；未改其他任务分支；未集成到 DSH 运行 main（由 T-17 按 T-5/T-12/T-14 流程合入并重建 client）。
- 远端已有基线但本地没有对应 commit：预览只使用本地 refs，需先在 host `git fetch` 或设置 `config.github.baseRef`/传入 `baseRef`（不自动 fetch，保持预览无副作用）。
- 发布分支本地/远端已存在且指向不同提交：host 不自动覆盖；BX-3 必须按契约拒绝强推并回报失败。
