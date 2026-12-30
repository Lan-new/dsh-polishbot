# 动漫风员工头像素材（R-12 / T-7）

- 来源：`员工头像-动漫风-16枚` 素材库（16 名员工，日系动漫风；原图 512×512 RGBA PNG，其中 128×128 版本用于工作台内置头像）。
- 本目录只收录 **128×128 RGBA PNG** 版本（16 枚，约 590KB），按角色英文名命名；外部源目录只作交付来源，**运行时不得引用外部绝对路径**。
- 构建期由 `scripts/sync-avatar-assets.mjs` 读入并生成 `client/avatar-assets.js`（data URL，随 `client.js` 单文件打包）；修改图片后请重新运行 `npm run sync:avatars` 再 `npm run build:client`。

| key | 文件 | 角色 | 工作台内置默认映射 |
| --- | --- | --- | --- |
| bk1 | `bk1-aheng.png` | 阿衡 · 系统工程师 | 管家「阿衡」默认头像（同名） |
| bk2 | `bk2-zhiwei.png` | 知微 · 提示词工程师 | BX-2「知微」默认头像（同名） |
| bk3 | `bk3-yanxi.png` | 言溪 · 对话设计师 | BX-3「言溪」默认头像（同名） |
| bk4 | `bk4-huiye.png` | 绘野 · 界面设计师 | BX-4「绘野」默认头像（同名） |
| bk5 | `bk5-yanzhou.png` | 砚舟 · 全栈工程师 | BX-1「阿构」默认头像（无同名素材，取工程序列 BK-5；昵称/角色不变） |
| bk6–bk16 | `bk6-qinghe.png` … `bk16-zhaoye.png` | 清和、明澈、素问、砺锋、云岫、栖迟、星阑、归尘、鹿鸣、沉璧、照夜 | 未知/回退协作框（如 BX-5+）按 `boxId` 的 FNV-1a 稳定哈希从 11 枚中固定取一枚 |

说明：

- 仅 **未选择自定义头像** 的协作框/管家走以上默认映射；用户已上传头像或已选 `preset-1..8` 自定义预设的头像**保持原样**。
- `avatarSvg` 旧 SVG 工牌仅作为图片加载失败时的回退（`data-avatar-fallback="svg"`）。
- 名单/映射的代码事实源：`client/identity.js` 的 `ANIME_AVATAR_ROSTER`、`DERIVED_AVATAR_ASSIGNMENTS`、`DERIVED_AVATAR_FALLBACK_POOL`。
