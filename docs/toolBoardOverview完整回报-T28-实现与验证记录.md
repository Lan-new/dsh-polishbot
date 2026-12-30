# toolBoardOverview 返回完整回报（T-28 实现与验证记录）

- 任务：T-28「toolBoardOverview 返回完整回报（summary/changedFiles/artifacts/decisions）」（attempt 1）
- 依赖：T-27 已把 `decisions[]`/`interfaceChanges[]` 纳入 `task.lastReport`（`docs/协作框交接账本-T27-接入与验证记录.md`）
- 日期：2026-12-26
- 状态：**实现与自动化验证完成**（专项 3/3、宿主 8/8、全量 98/98）；未改 DSH 宿主；真实运行中的 DSH 未重载，新字段需重载后才能在管家真实会话中看到（沿用暂不重启约定）。

## 1. 改动

### 1.1 `host/engine.js`
- 新增导出纯函数 `boardLastReport(report)`：
  ```js
  {
    summary: '',          // 非字符串/缺省 → ''
    changedFiles: [],     // 非数组/缺省 → []（只保留字符串）
    artifacts: [],        // 非数组/缺省 → []；每个元素归一化为 {title,path,url,kind}（缺省补 ''/标题默认'产物'）
    decisions: [],        // 非数组/缺省 → []（只保留字符串）
  }
  ```
  始终返回四个键、全新对象/数组（防御性拷贝），**不读取/不修改存储中的 `task.lastReport`**，不产生脏数据。
- `toolBoardOverview` 的任务映射新增 `lastReport: boardLastReport(t.lastReport)`，并保留原全部字段：`id/title/status/boxId/priority/deadline/milestoneId/dependencies/reworkRound/retryCount/holdReason/blockReason/question`（`question` 仍取 `t.lastReport?.question || ''`）。`boxes/pendingPlans/openQuestions/alerts/requirements` 等原看板字段不变。
- `buildProgressPrompt` 未改（进度询问仍调用 `collab_board_overview`）。

### 1.2 `host/index.js`
- 更新管家工具 `collab_board_overview` 的 `description`：明确任务包含最近一次回报的 `lastReport`（`summary` 结论、`changedFiles` 改动文件、`artifacts` 产物、`decisions` 关键决策；无回报/字段缺省时统一为空字符串/空数组）与 `question`，管家据此查看各协作框做过什么；仍为只读。
- 未改工具参数/输出 schema（继续用 `stringOutput()`：`render` 为 JSON 文本，含 `lastReport` 全部字段）；未注册新工具。

### 1.3 测试
- 新增 `tests/board-report.test.js`（3 条，引擎级）：
  1. 有回报任务四字段与 `engine.report`/`task.lastReport` 一致（含两个 artifacts：path 型与 url 型归一化为四键对象、decisions 数组、changedFiles 路径数组）；原字段全部存在且值正确（title/status/boxId/priority/dependencies/question 等）；无回报任务 `lastReport` 为确定的空结构、`question=''`，且 **读取看板后存储任务仍无 lastReport（null/未新增）**；blocked/needs_input 的 `question` 顶部字段保留、lastReport 暴露 summary 与空数组默认。
  2. Legacy/缺字段/畸形字段：`lastReport={summary:'旧版只有摘要',question:'旧问题',changedFiles:'not-an-array',artifacts:[{title:'仅标题'}],decisions:null}` 与 `lastReport=null` → 返回统一结构且不报错；读取前后存储状态 JSON 完全不变（不把修复后的结构写回）；修改返回值不影响状态与下一次调用；仅用 report summary 回报后同样返回统一结构。
  3. 多框/多任务各自最新回报字段均正确（A/B 的 summary/changedFiles/artifacts/decisions、boxId），原看板 `boxes/requirements/alerts/openQuestions/project` 结构仍在。
- `tests/host.test.js` 新增第 8 条：通过真实 host 工具 `collab_report_task` 提交带 artifacts/decisions/interfaceChanges 的回报后，调用管家 `collab_board_overview.execute` 验证 `board.tasks[].lastReport` 四字段、原任务字段、无回报任务空结构、工具 description 含 `lastReport/summary/changedFiles/artifacts/decisions`、render JSON 含摘要/决策；随后回报 `needs_input` 带 `question`，下一次调用看到 `question/status/lastReport` 更新；工具权限/派发/既有测试均回归。
- 全量既有测试保持通过：**98/98**（原 94 + 3 + 1）。

## 2. 验收对照（T-28）

| 验收标准 | 实现/证据 |
|---|---|
| 1. 有回报任务包含 `lastReport.summary/changedFiles/artifacts/decisions` 且与 `collab_report_task` 提交一致；原字段（标题/状态/框/依赖/question 等）不缺失 | `boardLastReport` 读取 `task.lastReport`（即 `collab_report_task`/`engine.report` 规范化保存的同一对象）：summary/changedFiles/decisions 原值、artifacts 归一化四键与存储的 `lastReport.artifacts` 一致；`toolBoardOverview` 映射保留全部原字段；引擎测试断言 `t1.lastReport` 与 `taskBefore.lastReport`/回报内容一致且字段清单完整；host 测试从真实 `collab_report_task` 提交后经 `collab_board_overview` 读取一致结果 |
| 2. 无回报或字段缺省时返回确定结构（空数组/空字符串），不报错、不产生脏数据 | 无回报（任务初始化 `lastReport:null`）→ `{summary:'',changedFiles:[],artifacts:[],decisions:[]}`；legacy 部分字段/`null`/非数组字段→统一结构并过滤非法元素；`boardLastReport` 永远新建对象/数组，读取不写回存储；测试断言读取前后 `lastReport` JSON 不变、修改返回值不污染状态；`question` 独立保护为 `''` |
| 3. 自动化测试覆盖有回报/无回报/缺字段三种场景并通过；管家调用该工具可看到各框结论/改动文件/产物/决策 | `tests/board-report.test.js` 3/3（有回报、无回报、legacy/缺字段/畸形、多框最新回报）；`tests/host.test.js` 8/8（含 T-28 宿主工具执行、工具说明与 render）；全量 **98/98**；证据 `docs/evidence/t28/` |

## 3. 测试记录（2026-12-26 本次执行）

| 命令 | 结果 | 证据 |
|---|---|---|
| `node --test tests/board-report.test.js` | **3/3 通过** | `docs/evidence/t28/board-report-tests-output.txt` |
| `node --test tests/host.test.js` | **8/8 通过** | `docs/evidence/t28/host-tests-output.txt` |
| `node --test "tests/*.test.js"` | **98/98 通过**（0 fail/0 skipped） | `docs/evidence/t28/tests-output.txt` |
| `node --check host/engine.js`、`host/index.js` | 语法通过 | — |

## 4. 改动文件

- 修改：`host/engine.js`（`boardLastReport` 导出 + `toolBoardOverview` 任务映射 `lastReport`）、`host/index.js`（`collab_board_overview` description）、`tests/host.test.js`（新增 T-28 宿主测试）
- 新增：`tests/board-report.test.js`、`docs/evidence/t28/{board-report-tests-output.txt,host-tests-output.txt,tests-output.txt}`、本记录
- 文档同步：`docs/功能清单.md`（§34）、`docs/需求与工作清单.md`（模块 AA/时间线/待办/注意事项）、`README.md`
- 未改：DSH 宿主、`host/ledger.js`、`host/attachment-*`、`client/*`、`client.js`、`host/git.js`、其他任务负责文件；未触碰 P-3 正式状态
- Git：基线 `c87bb0313b313c2bfebb00da73a3bbfa9d5f4b20`；**T-26/T-27/T-28 改动均未 commit**（留待 R-10 后续/T-32 最终 commit；如需按任务提交请告知）

## 5. 已知边界与后续

1. `lastReport` 只包含 T-28 指定的四个字段（`summary/changedFiles/artifacts/decisions`）；`outcome`/`tests`/`reportedAt`/`interfaceChanges` 仍在 `task.lastReport` 状态中（T-27 已有）但本工具的任务 `lastReport` 未额外输出；`question` 保持原顶层字段。若后续需要完整 `outcome/tests/interfaceChanges` 可扩展（需同步测试/文档）。
2. artifacts 统一为 `{title,path,url,kind}` 四键对象（缺省 ''，无标题则 `'产物'`）；与 `collab_report_task` 提交的字段内容一致，形状为引擎存储的规范化后形状。
3. 旧数据（无 `decisions` 字段的回报、`lastReport:null`、畸形字段）只做展示层面的统一补齐，不把补齐结果写回状态（不产生脏数据）；下次回报会以新结构落库。
4. 工具仍为只读，不含账本/方案/派发上下文的展示（T-29~T-31 各自负责）；真实 DSH 未重载，`collab_board_overview` 新字段需重载后在真实管家会话生效。
5. 性能：看板 tasks 仅增加四字段的小型投影（artifacts/changedFiles/decisions 原大小）；每次调用新建副本；未对超大回报做截断（后续如需分页/截断另行设计）。
