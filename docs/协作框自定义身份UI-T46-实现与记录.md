# 协作框自定义身份 UI（预设头像 / 上传 / 职位）— T-46 实现与记录

> 工程：DSH插件构建 · 协作框：BX-4「DSH多工程AI协作工作台-UI设计」· 任务：T-46（attempt 1）
> 依赖：T-45 已落地 `box.identity` / `box.avatar` 数据与接口（契约见 `docs/协作框自定义身份-T45-实现与验证记录.md` §2）
> 当前 HEAD：`3ea4190`；T-42/T-43/T-45/T-47/T-49 与本任务改动均未 commit；本轮未触碰 `state.json`、真实 DSH 或正式任务/审批。

---

## 1. 结论

按 T-45 §2 契约落地「新增协作框」入口与「编辑分工」入口共用的身份编辑器（A 暖石墨工牌肖像风格），并让自定义头像/职位在所有既有身份复用点生效：

1. **预设头像库**：`client/identity.js` 新增 8 款可区分工牌肖像（T-45 契约 id `preset-1`…`preset-8`：暖阳/青杉/绯樱/星屿/墨羽/金穗/青柠/澜心），每款有独立配色、发型/配饰、符号与首字，悬停 `title` 显示名称 + 说明；编辑器另有「默认派生」选项（留空回退）。选择态 = accent 边框 + `aria-pressed=true` + 勾选图标，预览同步更新。
2. **上传图片头像**：PNG/JPG/WebP、≤2MB、非空；客户端先校验类型/大小/空文件并给出明确中文提示（消息与 T-45 对齐：`仅支持 PNG/JPG/WebP 头像图片` / `头像图片不能超过 2MB` / `头像文件为空`）；通过后 `URL.createObjectURL` 本地立即预览并 `POST /api/collab-workbench/box-avatar/upload?projectId=…`（T-1 上传接口，raw body）；成功用返回的 `imageRef`（含 `avatarUrl` 用于预览）保存；服务端错误（如损坏文件 `头像文件已损坏或不是有效的 PNG/JPG/WebP 图片`）显示 `role="alert"` 错误并**恢复原头像选择**，不阻断继续改职位/换图/提交；支持更换、移除。上传中禁用保存并显示「上传中…」。
3. **职位名称**：自由输入，占位 `例如：系统工程师`，按 Unicode 码点截断到 **40**（与 T-45 `jobTitleMaxChars` 一致），显示 `n/40` 与「留空则回退派生角色「…」」；留空提交 `jobTitle:''`，快照回退派生角色。
4. **新增 / 编辑入口**：
   - 新增：`BindBoxModal` 保留全部原必填项/校验/`bindBox` 调用；新增 `<BoxIdentityEditor>`；仅当有自定义头像或职位时才附带 `identity`（旧调用方等价空身份）。
   - 编辑：`EditBoxModal` 从快照 `box.identity` / `box.avatar` 初始化同一编辑器；`updateBox` 的 `patch.identity` 提交当前草稿（含清除：`{avatarKind:'', presetId:'', imageRef:null, jobTitle:''}`）；清空后名册回退派生。
   - 两个入口复用同一组件；不新增接口/RPC/字段（仅调用 T-45 已定的 `bindBox`/`updateBox` 与上传路由）。
5. **身份解析优先级**：`deriveBoxIdentity(box)` 现在优先读取快照 `box.avatar` / `box.identity`（有效预设 id / 非空上传 url / 非空 jobTitle），否则回退既有派生（BX-1…BX-4 工牌与未知框回退）；昵称、身份色、符号仍由 T-37 派生规则生成；未知预设/失效上传自动回退派生头像但保留自定义职位（与 T-45 快照一致）。`Avatar` 渲染：预设 → `presetAvatarSvg`；上传 → `<img class="cw-avatar-img" src={url}>`；派生 → 原 `avatarSvg`；**状态环/状态标记逻辑与 `deriveMemberStatus` 完全未改**。
6. **全位置一致**：名册 `MemberCard`/`TeamStrip`/任务卡 `TaskCard`/任务详情（`taskDetail` 返回的 box）/时间视图/名册条/方案卡 `PlanEditor` 行与 `PlanOverviewChips`（新增 `projectBoxes` 解析真实 box 记录）/R-5 工作台横幅（`pendingBoxDirectory` 用当前工程 box 快照补 `identity/avatar` 并透传 `boxIdentity/boxAvatar`）/R-5 外层 Overlay（当前工程有 pending 时补读 `state` 解析当前工程 box；跨工程 Overlay 仍用 host 未改的 `boxDirectory` 回退派生——见限制）/设置页团队身份卡（自动显示自定义；文案从「只读/不新增可编辑身份」改为指向「协作框」页「编辑分工」）。
7. **设置页文案更新**：`团队与身份` 分区副标题与提示改为「由协作框身份解析 · 自定义在『协作框』页编辑」及「头像与职位在『协作框』页的『编辑分工』中修改或清除（留空回退派生）；昵称、身份色与符号仍由派生规则生成」；管家身份保持固定。

---

## 2. 改动文件

**客户端**
- `client/identity.js`：新增 `BOX_AVATAR_PRESET_IDS`、`BOX_AVATAR_PRESETS`（8 款 + 名称/说明/配色/符号/首字/艺术 key）、`BOX_IDENTITY_UI_LIMITS`、`findBoxAvatarPreset`、`presetAvatarSvg`、`customBoxVisual`；`deriveBoxIdentity` 支持自定义头像/职位并保留派生昵称/色/符号；新增 p1…p8 工牌配饰与 flag/leaf/bolt 符号。
- `client/team-ui.jsx`：`Avatar` 支持预设 SVG / 上传 `<img>` / 派生三种形态，新增 `data-avatar-kind` / `data-avatar-preset`；状态环/状态标记、`IdentityChip`、`MemberCard`、`TeamStrip` 逻辑不变。
- `client/main.jsx`：新增 `BoxIdentityEditor`、`boxIdentityDraftFromBox`、`boxIdentityPayload`、`boxIdentityPreviewBox`、`uploadBoxAvatarFile`；`BindBoxModal`/`EditBoxModal` 接入；`PlanOverviewChips` 增加 `projectBoxes`；`PendingPromptBanner`/Overlay 支持自定义身份解析（Overlay 当前工程补读 `state`）；设置团队区文案更新。
- `client/styles.js`：新增 T-46 身份编辑器 CSS（预设网格 3×3、选择态/勾选、上传缩略图、错误提示、职位字段）、`.cw-avatar-img` 样式；全部 A 令牌、无裸色/无新玻璃层；响应式换行、`min-width:0`。
- `client/approval-prompts.js`：`buildPendingPromptItems` 透传 `boxIdentity`/`boxAvatar`（仅数据透传，R-5 逻辑不变）。
- `client.js`：重建 **475,511 bytes**。

**测试**
- 新增 `tests/box-identity-ui.test.js`（6 条）：8 款预设唯一性/可区分/悬停说明/未知回退；`deriveBoxIdentity` 自定义预设/上传/职位覆盖与派生回退（含未知预设、缺失上传、40 码点截断）；状态环/状态派生不受影响；新增/编辑共用编辑器与 payload/校验/清除/上传端点；全位置同步标记 + 设置文案；T-46 CSS 令牌化。
- 更新 `tests/board-workbench.test.js`（R-5 身份解析标记指向新实现）；`tests/settings-ui.test.js`（团队与身份新文案）。

**预览 / 证据**
- 新增 `scripts/verify-box-identity-preview.mjs`：真实 `Workbench` + 真实 `styles.js` + headless Edge；8 个场景（roster / bind-modal-preset / bind-modal-upload / bind / bind-upload / edit-sync / edit-upload / edit-clear），可变 mock 快照与上传/绑定/更新 RPC；9 项断言覆盖预设选择、无效类型/大小、上传预览/替换/移除/服务端错误、创建后名册、编辑同步（名册/团队条/R-5 横幅/方案总览/任务卡/任务详情）、上传编辑、清除回退、无运行时错误。
- 更新 `scripts/verify-settings-preview.mjs`（团队身份区文案断言与新入口提示）。
- 新增 `docs/evidence/t46/`：`identity-preview.html`、`identity-preview-result.json`、8 张截图（见 §3）、`identity-preview-output.txt`、`box-identity-ui-tests-output.txt`、`full-tests-output.txt`、`build-output.txt`，以及 T-36/37/38/39/40/T-19/T-47 回归输出日志（`*-preview-output.txt`；T-19 `docs/evidence/t19/` 已 `git restore` 保持基线）。
- 因回归重跑，`docs/evidence/t36/`、`t37/`、`t38/`、`t39/`、`t40/`、`t47/` 的预览产物刷新为当前 bundle 状态；`docs/evidence/t45` 未改。
- 本记录：`docs/协作框自定义身份UI-T46-实现与记录.md`。

**未改**：`host/engine.js`、`host/index.js`（T-45 契约原样使用）、`client/tokens.js`、`client/ledger-summary.js`、`client/plan-view.js`、`client/composer-core.js`、`design/`、DSH 宿主、真实 `state.json`；T-42/T-43/T-45/T-47/T-49 的其他文件未改动。

---

## 3. 预览/测试结果

| 命令 | 结果 | 日志/产物 |
|---|---|---|
| `node scripts/build-client.mjs` | 成功；`client.js` **475,511 bytes** | `docs/evidence/t46/build-output.txt` |
| `node --test tests/box-identity-ui.test.js` | **6/6 pass** | `docs/evidence/t46/box-identity-ui-tests-output.txt` |
| `node --test "tests/*.test.js"` | **181/181 pass**（0 fail/0 skip；当前工作区含 T-45/T-47 等并行测试） | `docs/evidence/t46/full-tests-output.txt` |
| `node scripts/verify-box-identity-preview.mjs` | **9/9 通过**（8 场景） | `docs/evidence/t46/identity-preview-output.txt` |
| `node scripts/verify-settings-preview.mjs` | **13/13**（新团队文案与全部设置项） | `docs/evidence/t46/settings-preview-output.txt` |
| `node scripts/verify-board-preview.mjs` | **13/13**（任务板/任务卡/筛选/R-5/R-6/overlay + 时间视图） | `docs/evidence/t46/board-preview-output.txt` |
| `node scripts/verify-dock-preview.mjs` | **16/16**（Dock/方案卡/R-7/R-9/R-10） | `docs/evidence/t46/dock-preview-output.txt` |
| `node scripts/verify-design-system-preview.mjs` | **5/5** | `docs/evidence/t46/design-system-preview-output.txt` |
| `node scripts/verify-identity-preview.mjs` | **8/8**（身份派生/回退/6 状态） | `docs/evidence/t46/identity-preview-output.txt` |
| `node scripts/verify-plan-ui-preview.mjs` | **9/9 ALL PASS**（T-19，证据已还原） | `docs/evidence/t46/plan-preview-output.txt` |
| `node scripts/verify-milestone-time-preview.mjs` | **15/15**（T-47 回归） | `docs/evidence/t46/milestone-preview-output.txt` |

**9 项预览断言摘要**：① 初始 fixture 中 BX-2 自定义预设头像 + 职位、BX-4 上传头像 + 职位、BX-1 派生身份在名册/团队条/方案总览可见；② 新增弹窗预设选择器 = 默认派生 + 8 预设、单选中、`aria-pressed`/勾选/悬停名称与说明、职位输入/计数/预览；③ 上传弹窗本地预览、无错误、上传调用一次；④ 创建（预设）：gif/2MB+1 明确错误且不上传、不阻断，`bindBox` payload `identity {preset-3, 界面视觉工程师}`，名册立即出现 BX-5 预设头像 + 自定义职位；⑤ 创建（上传）：损坏文件服务端错误 → 有效图预览 → 替换 → 移除 → 重新上传，`bindBox` payload 为 upload + imageRef，名册显示上传头像 + 职位；⑥ 编辑 BX-1（preset-6 + 平台系统架构师）：`updateBox` payload 正确，名册、团队条、R-5 横幅、方案总览、任务卡、任务详情全部同步；⑦ 编辑 BX-1 上传头像：payload upload + 职位保留，名册显示上传图 + 职位；⑧ 编辑 BX-2 清除头像与职位：payload 清空，名册/团队条回退派生（提示词调律师 + 派生头像）；⑨ 无运行时错误/截图写入。

**改后截图（`docs/evidence/t46/`，均已图像复核）**：
- `identity-bind-modal-preset-1440.png`：新增弹窗；9 个选项 3×3、绯樱选中边框 + 勾选、顶部身份预览显示自定义头像与职位；名册在弹窗后。
- `identity-bind-modal-upload-1440.png`：上传图本地预览（渐变头像）、更换/移除按钮、无错误。
- `identity-roster-initial-1440.png`：名册中 知微用预设-2 工牌 + 提示词架构师、绘野用上传头像 + 首席界面设计师、阿构派生；其余成员派生不变。
- `identity-roster-after-create-preset-1440.png` / `identity-roster-after-create-upload-1440.png`：新增后 协作框（5），BX-5 显示预设/上传头像与自定义职位。
- `identity-edit-sync-board-1440.png`：编辑后任务板顶栏 R-5 横幅、团队条、任务卡 T-1、方案卡与 Dock 方案总览均显示「平台系统架构师」+ 预设-6 头像；绘野上传头像仍在方案卡中。
- `identity-roster-after-edit-upload-1440.png`：编辑为上传头像后名册显示上传图 + 接口体验工程师。
- `identity-roster-after-clear-1440.png`：清除后知微回退提示词调律师 + 派生头像；其余自定义不受影响。

---

## 4. 已知限制与说明

1. **未做真实 DSH 重载/实机核验**：T-46 验收为前端测试与无头预览；预览是真实 `Workbench`/`Avatar`/`BoxIdentityEditor` + 真实 `styles.js` + 可变 mock 快照/上传/RPC（非运行中 DSH 工作台，不写真实工程）；T-48 已 cancelled。`client.js` 已重建，待下次 DSH 刷新加载生效；真实上传/持久化由 T-45 宿主测试（隔离引擎）覆盖。
2. **R-5 跨工程 Overlay**：工作台内 R-5 横幅（当前工程）已用自定义头像/职位；外层 Overlay 在当前工程有 pending 时通过补读 `state` 解析当前工程 box，但跨工程 pending 项（如当前在 P-3 看到 P-2 的审批）仍使用 host 未改的 `boxDirectory`（仅 id/name），因此回退派生身份；未改 host `collectBoxDirectory`（属 T-45/BX-1 边界）。如需跨工程自定义，需要 host 在 boxDirectory 带 identity/avatar 或提供按工程取 box 的接口，另立任务。
3. **上传校验双端**：前端对类型/大小/空文件先拦截；服务器端（T-45）再做真实魔数/结构/一致性校验；本地预览使用 `URL.createObjectURL`，成功后切换为服务端 `avatarUrl`；上传失败的本地 blob 会释放并恢复原选择。预览用 mock 上传返回 `data:image/png` 作为头像 URL（真实 DSH 为 `/api/collab-workbench/box-avatar?...`）。
4. **身份色/昵称/符号**：按 T-45 契约仍由客户端派生；自定义只覆盖头像与职位；管家阿衡身份固定；设置页仍不提供内联编辑控件（编辑入口在「协作框」页「编辑分工」，通过现有 `openModal('editBox')`）。
5. **预设 id 范围**：UI 仅提供 `preset-1..preset-8`；host 仍宽兼容未知 id（会回退）；本任务未改 T-45 数据层。
6. **未提交/并行**：当前工作区含 T-42/T-43/T-45/T-47/T-49 未提交改动；本任务未修改其负责文件（仅对 R-5 标记测试/设置断言做 T-46 必要更新）。最终全量测试 181/181 通过；所有改动未 commit，HEAD 仍 `3ea4190`。
7. **T-46 未触碰**：`state.json`、真实 DSH、P-3 任务/审批；本轮仅使用 headless Edge 组件预览。

---

## 5. 可复现验证

```powershell
cd "D:\DSH work\plugin creat\dsh-collab-workbench"

node scripts/build-client.mjs                      # client.js 475,511 bytes
node --test tests/box-identity-ui.test.js          # 6/6
node --test "tests/*.test.js"                      # 181/181 pass

node scripts/verify-box-identity-preview.mjs       # 9/9；输出 docs/evidence/t46/
node scripts/verify-settings-preview.mjs           # 13/13
node scripts/verify-board-preview.mjs              # 13/13
node scripts/verify-dock-preview.mjs               # 16/16
node scripts/verify-design-system-preview.mjs      # 5/5
node scripts/verify-identity-preview.mjs           # 8/8
node scripts/verify-plan-ui-preview.mjs            # 9/9；运行后 git checkout -- docs/evidence/t19
node scripts/verify-milestone-time-preview.mjs     # 15/15
```

人工查看：`docs/evidence/t46/identity-bind-modal-preset-1440.png`、`identity-bind-modal-upload-1440.png`、`identity-roster-initial-1440.png`、`identity-roster-after-create-preset-1440.png`、`identity-roster-after-create-upload-1440.png`、`identity-edit-sync-board-1440.png`、`identity-roster-after-edit-upload-1440.png`、`identity-roster-after-clear-1440.png`；或打开 `docs/evidence/t46/identity-preview.html`（自包含组件预览，非运行中 DSH）。
