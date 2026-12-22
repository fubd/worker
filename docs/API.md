# 雨燕 API

浏览器通过 `https://deephos.com/api/*` 同源访问 API（主域本身走优选 IP），
均由同一个 Cloudflare Worker 直接提供，与静态站点、D1、R2、Durable Objects 同属一套部署。
`https://api.deephos.com/api/*` 与 `https://api-cn.deephos.com/api/*` 仍保留为 API/协作的直连与回退入口。
优选 IP 相关契约见文末「优选 IP」章节。请求和响应类型以 `src/shared/types.ts` 为准。

## 通用约定

- 除健康检查、认证入口、公开头像和只读分享外，接口都要求有效的 `yuyan_session` Cookie。
- 请求和响应默认使用 JSON；附件和头像上传使用 `multipart/form-data`。
- 错误响应统一为 `{ "error": "可读错误信息" }`。版本冲突返回 `409` 和 `currentVersion`；
  限流返回 `429`、`retryAfter` 和 `Retry-After` 响应头。
- 文档、分组、评论、通知和附件 ID 都是 24 位不透明字符串。格式错误返回 `400`，
  不存在或无权访问统一返回 `404`。
- 未认证返回 `401`。资源归属或角色不足时，优先按“不存在”处理，避免泄露其他用户数据。
- 写请求受每用户限流；公开分享和用户查找按客户端 IP 限流。
- `Server-Timing` 会记录 D1 等关键阶段耗时。

### 角色与权限继承

角色从高到低为 `owner`、`editor`、`commenter`、`viewer`：

| 角色        | 读取 | 评论 | 编辑正文与标题 | 成员和分享管理 |
| ----------- | ---- | ---- | -------------- | -------------- |
| `owner`     | 是   | 是   | 是             | 是             |
| `editor`    | 是   | 是   | 是             | 否             |
| `commenter` | 是   | 是   | 否             | 否             |
| `viewer`    | 是   | 否   | 否             | 否             |

分组成员权限会继承到分组下的文档。文档或分组的显式成员权限优先于继承权限；
所有者始终拥有最高权限。成员管理接口只允许所有者调用。

### 分页约定

- 文档列表和回收站使用稳定游标：请求传 `cursor`，响应返回 `nextCursor`。
- 评论、共享给我和通知列表使用数值分页：请求传 `offset`，响应返回 `nextOffset`。

游标或偏移量只能用于同一查询条件；切换分组、搜索词、排序或筛选后应重新加载。

## 健康检查

| 方法  | 路径             | 说明                           |
| ----- | ---------------- | ------------------------------ |
| `GET` | `/api/health`    | Worker 存活、运行环境和时间    |
| `GET` | `/api/health/db` | 执行 `SELECT 1` 验证 D1 可用性 |

## 认证

| 方法   | 路径                       | 说明                                      |
| ------ | -------------------------- | ----------------------------------------- |
| `GET`  | `/api/auth/google`         | Google OAuth 登录；`?bind=1` 绑定当前账号 |
| `GET`  | `/api/auth/github`         | GitHub OAuth 登录；`?bind=1` 绑定当前账号 |
| `GET`  | `/api/auth/me`             | 当前会话和已绑定登录方式                  |
| `POST` | `/api/auth/register`       | 账号名和密码注册                          |
| `POST` | `/api/auth/password/login` | 账号名或已验证邮箱登录                    |
| `POST` | `/api/auth/recover`        | 使用一次性恢复码重置密码并登录            |
| `PUT`  | `/api/auth/password`       | 设置或修改密码                            |
| `POST` | `/api/auth/logout`         | 注销当前会话                              |

注册请求：

```json
{
  "username": "yuyan_writer",
  "password": "at-least-10-characters"
}
```

密码登录请求：

```json
{
  "identifier": "yuyan_writer",
  "password": "at-least-10-characters"
}
```

修改已有密码时，`PUT /api/auth/password` 需要同时提供 `currentPassword` 和新 `password`；
首次设置密码只需提供 `password`。修改成功后撤销该账号的其他会话。

忘记密码时，可以使用账号设置中生成的一次性恢复码调用 `POST /api/auth/recover`：

```json
{
  "username": "yuyan_writer",
  "recoveryCode": "ABCDE-FGHIJ",
  "password": "new-at-least-10-characters"
}
```

恢复码只能使用一次；重置成功后旧密码失效，该账号的其他会话全部撤销，并签发新会话。

账号恢复限制：

- 账号名和密码没有邮件验证码或邮件重置入口。
- 可以在账号设置中生成一次性恢复码；忘记密码时使用恢复码重置密码，恢复码使用后立即失效。
- 已绑定 Google 或 GitHub 时，使用可信服务商重新登录。
- 既没有保存恢复码、也没有绑定可信身份时，无法自动证明账号所有权。

## 账号与头像

| 方法     | 路径                          | 说明                     |
| -------- | ----------------------------- | ------------------------ |
| `GET`    | `/api/account`                | 当前账号资料与数据用量   |
| `PATCH`  | `/api/account`                | 修改当前账号显示名称     |
| `POST`   | `/api/account/avatar`         | 上传或替换自定义头像     |
| `DELETE` | `/api/account/avatar`         | 恢复 OAuth 头像或首字母  |
| `GET`    | `/api/account/recovery-codes` | 读取可用恢复码数量       |
| `POST`   | `/api/account/recovery-codes` | 生成一组新的恢复码       |
| `GET`    | `/api/avatars/:id`            | 读取公开的不可变头像变体 |

`PATCH /api/account` 请求：

```json
{
  "displayName": "雨燕作者"
}
```

显示名称去除首尾空白后长度为 1–30 个字符，不能包含控制字符。账号名和已验证邮箱是登录身份键，
当前版本不开放修改。

头像上传使用 `multipart/form-data`，支持 `file` 或按尺寸命名的 `avatar-256` 等字段。
服务端只接受 JPG、PNG、WebP 内容，单个变体最大 512 KB，并使用不可变 URL 缓存。
`GET /api/avatars/:id?size=64` 支持头像尺寸变体，缺失时回退到 256px。

## 工作区初始化

`GET /api/workspace`

查询参数：

| 参数         | 说明                                   |
| ------------ | -------------------------------------- |
| `activeId`   | 当前打开的文档公开 ID                  |
| `folder`     | 分组公开 ID；`unfiled` 表示未归档      |
| `q`          | 标题和正文搜索，最多 100 个字符        |
| `favorite=1` | 只返回收藏                             |
| `recent=1`   | 只返回最近浏览                         |
| `sort`       | `manual`（默认）、`activity`、`edited` |
| `trash=1`    | 返回回收站视图                         |

响应包含 `user`、`folders`、首批 `documents`、`activeDocument` 和 `documentChildren`。
首批最多 24 篇文档，后续通过 `GET /api/documents` 的游标加载。打开当前文档时会异步更新最近浏览时间。
普通文档树只返回顶层节点，子文档通过 `/children` 或 `/tree` 按需展开；带 `q` 搜索，
或收藏（`favorite=1`）、最近浏览（`recent=1`）这类扁平视图会同时返回匹配的嵌套文档。

## 文档列表

| 方法  | 路径                            | 说明                             |
| ----- | ------------------------------- | -------------------------------- |
| `GET` | `/api/documents`                | 当前账号的文档列表               |
| `GET` | `/api/documents/move-targets`   | 当前账号全部活跃文档作为移动目标 |
| `GET` | `/api/documents/trash`          | 回收站列表                       |
| `GET` | `/api/documents/shared-with-me` | 其他账号共享给当前用户的文档     |

`GET /api/documents` 查询参数：

| 参数         | 说明                                   |
| ------------ | -------------------------------------- |
| `folder`     | 分组公开 ID；`unfiled` 表示未归档      |
| `q`          | 标题和正文搜索，最多 100 个字符        |
| `favorite=1` | 只返回收藏                             |
| `recent=1`   | 只返回最近浏览                         |
| `sort`       | `manual`（默认）、`activity`、`edited` |
| `limit`      | 每页数量，默认 50，最大 100            |
| `offset`     | 兼容偏移量；正常翻页优先使用 `cursor`  |
| `cursor`     | 上一页返回的 `nextCursor`              |

响应结构：

```json
{
  "items": [],
  "nextCursor": null
}
```

`GET /api/documents/trash` 使用相同的稳定游标分页结构。回收站文档仍占用账号文档配额。

`GET /api/documents/move-targets` 返回 `{ items }`，包含全部活跃文档（不受侧栏分页或展开状态
限制），供“移动到”菜单选择未展开的深层父节点；每项带 `ancestorTitles` 路径。搜索、收藏、
最近浏览和共享列表中的嵌套文档同样返回可访问的 `ancestorTitles`，不泄露未共享父级标题。

`GET /api/documents/shared-with-me` 支持 `q`、`limit`（默认 30，最大 100）和 `offset`，
返回 `{ items, nextOffset }`。

## 文档 CRUD 与整理

| 方法     | 路径                           | 所需角色 | 说明                         |
| -------- | ------------------------------ | -------- | ---------------------------- |
| `GET`    | `/api/documents/:id`           | `viewer` | 读取完整文档                 |
| `POST`   | `/api/documents`               | `editor` | 新建文档或子文档             |
| `POST`   | `/api/documents/import`        | `editor` | 导入完整正文                 |
| `PATCH`  | `/api/documents/:id`           | `editor` | 保存标题或正文               |
| `DELETE` | `/api/documents/:id`           | `owner`  | 移入回收站（父文档级联后代） |
| `POST`   | `/api/documents/:id/restore`   | `owner`  | 从回收站恢复（同批恢复）     |
| `DELETE` | `/api/documents/:id/permanent` | `owner`  | 永久删除回收站文档           |
| `POST`   | `/api/documents/:id/duplicate` | `owner`  | 创建副本                     |
| `GET`    | `/api/documents/:id/children`  | `owner`  | 读取直属子文档               |
| `GET`    | `/api/documents/:id/tree`      | `owner`  | 读取全部后代文档             |
| `PATCH`  | `/api/documents/:id/folder`    | `owner`  | 移动到分组或其他父文档下     |
| `PATCH`  | `/api/documents/:id/order`     | `owner`  | 在同级文档前后排序           |
| `PATCH`  | `/api/documents/:id/favorite`  | `owner`  | 设置收藏                     |
| `PATCH`  | `/api/documents/:id/pin`       | `owner`  | 设置置顶                     |
| `PATCH`  | `/api/documents/:id/share`     | `owner`  | 开启或关闭只读分享           |

新建文档请求：

```json
{
  "title": "无标题文档",
  "folderId": null,
  "parentId": null
}
```

普通保存必须携带当前版本：

```json
{
  "version": 7,
  "title": "新的标题",
  "content": { "type": "doc", "content": [] },
  "contentHtml": "<p></p>",
  "contentText": ""
}
```

`version` 不一致时返回 `409` 和 `currentVersion`。实时协作编辑期间保存标题可传
`"collaboration": true` 跳过版本检查，但不能同时提交 `content`、`contentHtml` 或
`contentText`。

创建副本会复制正文和所在分组，并保留原文档的父文档，因此副本与原文档同级；副本不会复制
子文档。新建、导入或副本的排序位置都在所属同级范围的最前面。

移动文档时同时接受 `folderId` 和可选 `parentId`；`parentId: null` 表示移动到分组的当前层级。
子文档必须和父文档位于同一分组，不能移动到自身或自己的子文档中。同级排序请求为
`{ targetId, placement }`，其中 `placement` 为 `before` 或 `after`。目标文档定义目的地：
源文档会移动到目标文档所在分组和父文档下，并排在目标前后；跨分组或跨父文档拖拽时，源文档
的整棵子树会一起移动。源和目标必须具有相同的置顶和收藏状态，不能排到自身或自己的后代旁。
移动父文档（包括修改分组和拖拽排序）时，它下面仍在回收站里的后代也会同步到目标分组。

移入回收站会级联软删除该文档下所有未删除的后代（同一批共享 `deleted_at`），响应返回
`{ ok, id, deletedIds }`；单独删除子文档不影响父文档。恢复时若文档随父文档一起被级联删除，
会连同同一批删除的祖先与后代一起恢复（更早被单独删除的子文档不复活）；若父级已被永久删除，
或仍单独留在回收站，文档会脱离该父级按自身恢复为根文档。恢复响应在文档记录外返回
`restoredIds`（本次实际恢复的全部文档 ID）。永久删除只接受回收站文档，会连同其下仍在回收站
的后代一起永久删除，不会删除仍活跃的后代；响应返回 `deletedIds`，清理历史版本、附件元数据
并异步删除 R2 对象。

文档摘要含 `sortOrder` 字段（手动排序位置）。列表 manual 顺序为
`pinned DESC, favorite DESC, sortOrder ASC, updatedAt DESC, id DESC`；新建/导入/副本取
`MIN(sortOrder) - 1024`（含回收站文档）排在同级最前，与前端即时插入顺序一致。

## 文档版本

| 方法   | 路径                                           | 所需角色 | 说明         |
| ------ | ---------------------------------------------- | -------- | ------------ |
| `GET`  | `/api/documents/:id/versions`                  | `viewer` | 历史版本列表 |
| `GET`  | `/api/documents/:id/versions/:version`         | `viewer` | 单个历史版本 |
| `POST` | `/api/documents/:id/versions`                  | `editor` | 创建检查点   |
| `POST` | `/api/documents/:id/versions/:version/restore` | `owner`  | 恢复历史版本 |

恢复请求为 `{ "expectedVersion": 7 }`。当前版本不一致时返回 `409` 和 `currentVersion`。

## 文档评论

| 方法     | 路径                                     | 所需角色    | 说明           |
| -------- | ---------------------------------------- | ----------- | -------------- |
| `GET`    | `/api/documents/:id/comments`            | `viewer`    | 评论列表       |
| `POST`   | `/api/documents/:id/comments`            | `commenter` | 创建评论       |
| `PATCH`  | `/api/documents/:id/comments/:commentId` | `commenter` | 编辑自己的评论 |
| `DELETE` | `/api/documents/:id/comments/:commentId` | `commenter` | 删除自己的评论 |

评论列表支持 `limit`（默认 30，最大 100）和数值 `offset`，按根评论分页；每条根评论带
`replies` 数组，按时间正序返回该线程下的回复。响应返回 `items`、`nextOffset`、`canComment`。
创建和编辑请求：

```json
{
  "bodyText": "这里需要补充来源",
  "mentionUsernames": ["yuyan_writer"],
  "parentId": null,
  "anchor": {
    "quote": "这里需要补充来源",
    "prefix": "发布前检查：",
    "suffix": "，再通知团队。",
    "start": 6,
    "end": 14
  }
}
```

评论最长 2,000 个字符，一条评论最多提及 20 个账号。`parentId` 指向根评论时创建回复，
回复不保存独立锚点，继承所在线程的文中位置。`anchor` 仅用于根评论：`quote` 是最多 500 字的
选中文字，`prefix`/`suffix` 最多 80 字，`start`/`end` 是创建时的规范文本偏移；原文发生修改后
按引用和前后文重新定位。评论仅支持普通评论，不区分修改建议、解决状态或点赞；旧评论数据与
相关通知已在迁移 `0042` 中清空，锚点与回复字段由迁移 `0043` 添加。

## 文档成员与提及候选

| 方法     | 路径                                   | 所需角色 | 说明           |
| -------- | -------------------------------------- | -------- | -------------- |
| `GET`    | `/api/documents/:id/mentions`          | `viewer` | 可提及成员候选 |
| `GET`    | `/api/documents/:id/members`           | `owner`  | 文档成员列表   |
| `POST`   | `/api/documents/:id/members`           | `owner`  | 添加成员       |
| `PATCH`  | `/api/documents/:id/members/:username` | `owner`  | 修改成员角色   |
| `DELETE` | `/api/documents/:id/members/:username` | `owner`  | 移除成员       |

添加成员请求：

```json
{
  "username": "yuyan_writer",
  "role": "editor"
}
```

可分配角色为 `editor`、`commenter`、`viewer`。不能把所有者添加为成员；重复添加返回 `409`。
成员变更会异步创建通知，并通知该文档的协作房间重新校验在线连接权限。

## 协作与实时编辑

| 方法   | 路径                                           | 所需角色 | 说明                     |
| ------ | ---------------------------------------------- | -------- | ------------------------ |
| `POST` | `/api/documents/:id/collaboration-ticket`      | `editor` | 签发一次性协作票据       |
| `GET`  | `/api/documents/:id/collaboration-diagnostics` | `owner`  | 读取协作诊断事件         |
| `GET`  | `/api/collaboration/:id/ws?ticket=...`         | `editor` | WebSocket 升级并转发房间 |

协作票据响应：

```json
{
  "token": "一次性票据",
  "documentId": "文档公开 ID",
  "role": "owner"
}
```

票据默认 90 秒过期，只能消费一次。建立 WebSocket 时会再次检查当前有效角色；协作关闭时返回
`503` 和 `code: "collaboration_disabled"`。诊断接口支持 `hours` 参数，范围为 1–168 小时。

正文写入约束：

- 实时编辑期间，每篇文档对应一个 Yjs Durable Object，房间快照是编辑期的协作状态源。
- Durable Object 异步把 Yjs 文档投影到 D1 的正文、HTML、纯文本和搜索字段，供搜索、摘要和版本历史使用。
- `documents.content_revision` 只在正文相关字段变化时推进，标题保存不推进。
- 房间快照记录投影时的基准修订号；发现 D1 修订号更新时会丢弃陈旧快照并从 D1 重建，
  投影条件更新冲突时也不会覆盖 D1。
- 普通保存必须经过 `updateDocument`，协作投影必须经过 `projectCollaborationContent`；
  不要新增绕过修订号或版本检查的正文写路径。

## 分组

| 方法     | 路径                                 | 所需角色 | 说明                         |
| -------- | ------------------------------------ | -------- | ---------------------------- |
| `GET`    | `/api/folders`                       | 登录     | 当前账号的分组树和文档计数   |
| `GET`    | `/api/folders/shared-with-me`        | 登录     | 其他账号共享给当前用户的分组 |
| `POST`   | `/api/folders`                       | `editor` | 新建分组或子分组             |
| `PATCH`  | `/api/folders/:id`                   | `owner`  | 分组改名                     |
| `PATCH`  | `/api/folders/:id/move`              | `owner`  | 移动分组                     |
| `DELETE` | `/api/folders/:id`                   | `owner`  | 递归删除分组，文档移到未归档 |
| `GET`    | `/api/folders/:id/members`           | `owner`  | 分组成员列表                 |
| `POST`   | `/api/folders/:id/members`           | `owner`  | 添加分组成员                 |
| `PATCH`  | `/api/folders/:id/members/:username` | `owner`  | 修改分组成员角色             |
| `DELETE` | `/api/folders/:id/members/:username` | `owner`  | 移除分组成员                 |

分组最多五层，同一目录下不允许同名分组，也不能移动到自身或下属分组中。删除分组只删除分组结构，
其中的文档回到未归档，不会删除文档。分组成员权限继承到分组下全部文档。

## 附件

| 方法     | 路径                                                    | 所需角色 | 说明     |
| -------- | ------------------------------------------------------- | -------- | -------- |
| `GET`    | `/api/documents/:id/attachments`                        | `viewer` | 附件列表 |
| `POST`   | `/api/documents/:id/attachments`                        | `editor` | 上传附件 |
| `GET`    | `/api/documents/:id/attachments/:attachmentId/download` | `viewer` | 下载附件 |
| `DELETE` | `/api/documents/:id/attachments/:attachmentId`          | `editor` | 删除附件 |

上传使用 `multipart/form-data` 的 `file` 字段。单个附件最大 10 MB；每篇文档最多 20 个附件；
每个账号附件总容量上限 200 MB。

## 通知

| 方法    | 路径                              | 说明               |
| ------- | --------------------------------- | ------------------ |
| `GET`   | `/api/notifications`              | 通知列表           |
| `GET`   | `/api/notifications/unread-count` | 未读数量           |
| `GET`   | `/api/notifications/preferences`  | 通知偏好           |
| `PATCH` | `/api/notifications/preferences`  | 更新通知偏好       |
| `POST`  | `/api/notifications/read-all`     | 全部标记为已读     |
| `PATCH` | `/api/notifications/:id/read`     | 标记单条通知为已读 |

通知列表支持 `limit`（默认 20，最大 100）、`offset`、`unread=1` 和
`type=all|membership|comments|mentions`，响应返回 `items`、`nextOffset` 和 `unreadCount`。

通知偏好请求：

```json
{
  "comments": true,
  "mentions": true,
  "memberChanges": true
}
```

## 只读分享与用户查找

| 方法  | 路径                   | 认证 | 说明                         |
| ----- | ---------------------- | ---- | ---------------------------- |
| `GET` | `/api/shares/:shareId` | 否   | 读取已开启分享的只读正文     |
| `GET` | `/api/users/lookup`    | 是   | 按账号名查找可添加的公开用户 |

`GET /api/shares/:shareId` 不要求登录，按客户端 IP 限流。`GET /api/users/lookup?username=...`
只返回公开资料（账号名、显示名称、头像），用于成员添加界面。

## 配额与限流

| 项目                | 上限                   |
| ------------------- | ---------------------- |
| 每用户文档总数      | 1,000 篇               |
| 单篇文档标题        | 30 个字符              |
| 单篇文档正文文本    | 1 MB                   |
| 每文档附件数        | 20 个                  |
| 单附件大小          | 10 MB                  |
| 每用户附件容量      | 200 MB                 |
| 评论长度 / 提及数量 | 2,000 字符 / 20 个账号 |
| 分组最大层级        | 5 层                   |
| 协作票据有效期      | 90 秒                  |

| 接口类别             | 限流                       |
| -------------------- | -------------------------- |
| 普通写请求           | 每用户每分钟 120 次        |
| 新建、导入、复制文档 | 每用户每分钟 60 次         |
| 附件上传             | 每用户每分钟 20 次         |
| 头像上传             | 每用户每分钟 5 次          |
| 公开分享读取         | 每 IP 每分钟 120 次        |
| 用户查找             | 每 IP 每分钟 120 次        |
| 注册、密码登录、改密 | 独立的每 IP / 账号失败限流 |

回收站中的文档仍占用文档配额，永久删除后释放。生产环境优先使用 Cloudflare Rate Limiting
绑定，未启用或未命中时回退到 D1 计数。

## 优选 IP

| 方法 | 路径                           | 认证                             | 说明                                                                                                                                                      |
| ---- | ------------------------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET  | `/api/preferred-ip/config`     | 无                               | 返回 `enabled`、`primaryHost`(api-cn)、`fallbackHost`(api)、`activeIps`、`candidates`、`circuitOpen`；15 秒内存缓存 + `Cache-Control: public, max-age=15` |
| GET  | `/api/preferred-ip/candidates` | 无                               | 启用的候选 IP 列表                                                                                                                                        |
| POST | `/api/preferred-ip/report`     | 无（按 IP 限流）                 | 前端 RUM 上报：`host`、`ip`(可选候选)、`ok`、`wsOpenMs`、`syncMs`、`ttfbMs`、`error`                                                                      |
| GET  | `/api/preferred-ip/state`      | `x-probe-token`                  | 当前 active IP、pending、最近评估时间等                                                                                                                   |
| GET  | `/api/preferred-ip/rum`        | `x-probe-token`                  | RUM 汇总                                                                                                                                                  |
| POST | `/api/preferred-ip/probe`      | `x-probe-token`                  | 本机/远程探针批量上报样本                                                                                                                                 |
| GET  | `/api/preferred-ip/ws-probe`   | `x-probe-token` + WebSocket 升级 | Worker 侧 WS 探测端点                                                                                                                                     |
| POST | `/api/preferred-ip/evaluate`   | `x-probe-token`                  | 立即执行一次评分、更新 deephos.com apex 与 api-cn 的 A 记录                                                                                               |

说明：

- 主站只有 `deephos.com`：apex A 记录由评估进程同步为 active 优选 IP（DNS-only，Worker route 继续接管），直接提供页面/API，无任何主站域名跳转。
- `/api/preferred-ip/config` 读路径：Worker 进程内 15 秒缓存 → Cloudflare Cache API（按 colo，15 秒）→ D1；缓存命中不查 D1。
- DNS 同步：`syncPreferredApexDns` 在 `PREFERRED_IP_APEX_HOST=1` 时把 `deephos.com` apex 的 A 记录设为 active 优选 IP（DNS only，Worker route 仍然生效）。
- 真实用户通过候选子域 `c-<ip>.deephos.com` 采样 RUM，仅做观测与熔断，不直接改写评分。
- 认证 Cookie 为 `yuyan_session`，写入 `Domain=deephos.com`；旧 host-only Cookie 首次鉴权时懒迁移。
