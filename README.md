# 雨燕

**让文字飞起来。**

雨燕是一个轻量的知识库，面向个人写作与多人协作：

- Google、GitHub、账号密码三种登录方式
- 账号名和密码可以直接注册，不要求先提供邮箱
- 邮箱可以稍后通过 Google/GitHub 的可信邮箱绑定
- Google、GitHub 也可以直接注册或登录独立账号
- 文档按 owner 隔离
- 多层分组、嵌套文档和文档移动
- 标题与正文全文检索，支持 `⌘K` / `Ctrl+K`
- 自动保存、版本冲突检测、历史版本与检查点恢复
- 一次性恢复码重置密码，降低无邮箱账号的锁定风险
- 文档与分组成员、四级角色权限和权限继承
- 评论、@ 提醒和通知中心
- 基于 Yjs 与 Durable Objects 的实时协作
- 只读分享、附件上传与导入导出
- 软删除、回收站、恢复和不可逆永久删除
- 文档游标分页、账号配额和写接口限流
- 未登录、会话过期和保存失败的明确状态

`deephos.com` 是公开首页，`/login` 是独立登录页，`/docs` 是登录后的私人文档工作区，`/account` 是私人账号中心。未登录访问 `/docs` 或 `/account` 会跳转到 `/login`；旧 `/todos` 会跳转到 `/docs`，`/about` 会跳转到首页。

## 技术栈

| 层次     | 技术                                             |
| -------- | ------------------------------------------------ |
| 前端     | React 19、React Router 8、Ant Design 6、TipTap 3 |
| 构建     | Bun、Rsbuild                                     |
| API      | Cloudflare Workers、Hono                         |
| 实时协作 | Yjs、y-partyserver、Cloudflare Durable Objects   |
| 异步任务 | Cloudflare Queues                                |
| 存储     | Cloudflare D1、R2                                |
| 站点     | Vercel                                           |
| 部署     | GitHub Actions、Wrangler                         |

## 本地开发

```bash
bun install
cp .dev.vars.example .dev.vars
bun run db:migrate:local
bun run dev
```

打开：

```text
http://localhost:3000/
http://localhost:3000/login
http://localhost:3000/docs
http://localhost:3000/account
```

`.dev.vars` 需要：

```dotenv
PUBLIC_ORIGIN=http://localhost:3000
GOOGLE_ID=...
GOOGLE_SECRET=...
GITHUB_ID=...
GITHUB_SECRET=...
OWNER_EMAIL=... # 可选，仅用于接管历史无主文档
```

不要把这些值写入仓库。生产环境通过 Cloudflare Secret 配置：

```bash
bunx wrangler secret put GOOGLE_ID
bunx wrangler secret put GOOGLE_SECRET
bunx wrangler secret put GITHUB_ID
bunx wrangler secret put GITHUB_SECRET
bunx wrangler secret put OWNER_EMAIL # 可选
```

OAuth 授权回调地址：

```text
http://localhost:3000/api/auth/google
https://deephos.com/api/auth/google
http://localhost:3000/api/auth/github
https://deephos.com/api/auth/github
```

## 常用命令

```bash
bun run dev                  # Rsbuild 3000 + wrangler 8787
bun run build                # 构建 Vercel 产物
bun run fmt                  # 格式化
bun run fmt:check            # 格式检查
bun run check                # 类型检查
bun run test                 # 单元测试
bun run test:e2e             # 本地快速核心 E2E
bun run test:e2e:full        # 完整 Chromium E2E，里程碑或发布前使用
bun run test:e2e:regression  # Chromium 完整回归 + WebKit 关键路径
bun run test:e2e:failed      # 只重跑上次失败的 E2E
bun run test:e2e:ui          # Playwright 交互式调试
bun run perf:budget          # JS 体积预算
bun run perf:lighthouse      # Lighthouse
bun run perf:api             # 线上 API 探针
bun run perf:search          # D1 FTS5 中文搜索基准
bun run prod:smoke           # 部署后只读生产 Smoke
bun run db:migrate:local     # 本地迁移
bun run db:migrate:remote    # 线上迁移
bun run deploy               # 构建并部署 Worker
```

Playwright 使用无头运行、独立安装的 Chromium/WebKit。首次运行先执行
`bun run test:e2e:install`，本地运行目标测试时设置 `PLAYWRIGHT_USE_SYSTEM_CHROME=0`，
不要连接日常使用的 Chrome。
E2E 默认使用四个 worker。日常开发先运行相关测试文件；`bun run test:e2e`
只覆盖注册、文档树和编辑主链路，完整回归使用 `bun run test:e2e:full`。
本地 E2E 读取 `dist/vercel`，修改前端源码后先运行 `bun run build`。已有本地服务时
设置 `PLAYWRIGHT_REUSE_SERVER=1`，可以跳过每次启动 API 和页面服务。

PR 和主分支部署运行快速门禁与 Smoke；Vercel 发布后再执行首页、登录页、API
健康和未登录 401 的只读生产 Smoke。完整 Chromium + WebKit 在每日定时任务、
里程碑验收和手动触发时运行。Lighthouse 在每周定时任务和手动触发时运行。

## 架构

```text
Browser
  ├─ /                   → Vercel 公开首页
  ├─ /login              → Vercel 登录页
  ├─ /docs               → Vercel 私有工作区壳（登录后）
  ├─ /account            → Vercel 私有账号中心壳（登录后）
  └─ /api/*              → Vercel rewrite → api.deephos.com
                               └─ Cloudflare Worker
                                    ├─ D1：账号、文档、权限、评论与通知
                                    ├─ R2：附件与头像
                                    ├─ Durable Objects：Yjs 实时协作房间
                                    └─ Queues：通知、最近浏览索引与附件清理

Cloudflare DNS
  ├─ deephos.com         → 两条 Vercel A 记录，DNS only
  └─ api.deephos.com     → Cloudflare 代理 → Cloudflare Worker
```

### 网络链路与当前决策

浏览器始终使用 `https://deephos.com/api/*`。这样静态页面、JavaScript、CSS 和 API
共享同一个 Origin，可以复用现有连接，并让 host-only 的 `yuyan_session` Cookie 自动
参与请求。`api.deephos.com` 是 Worker 的上游入口，不作为浏览器默认 API 地址。

2026-12-06 使用 Globalping 的上海、北京、广州节点，对新连接做过两轮对比。健康
接口和 D1 接口各 26 个样本，`/docs` 静态入口各 14 个样本：

| 请求                                                   |        P50 |        P90 |
| ------------------------------------------------------ | ---------: | ---------: |
| `deephos.com/api/health` → Vercel → Worker             | **429 ms** | **951 ms** |
| `api.deephos.com/api/health` → Cloudflare 直连         |     870 ms |   6,027 ms |
| `deephos.com/api/health/db` → Vercel → Worker → D1     | **356 ms** | **937 ms** |
| `api.deephos.com/api/health/db` → Cloudflare 直连 → D1 |   1,292 ms |   6,456 ms |
| `deephos.com/docs` → Vercel                            | **382 ms** | **897 ms** |
| `api.deephos.com/docs` → Cloudflare Worker             |     777 ms |   2,628 ms |

同源请求大多进入新加坡、香港或东京边缘节点；Cloudflare 直连从大陆更容易落到
洛杉矶、阿姆斯特丹或伦敦，连接建立和 TLS 握手的尾部延迟明显更长。Vercel CNAME
返回的另一组 IP 也在三地重复测过，没有稳定优势。因此当前决策是：

- 站点、静态资源和浏览器 API 保持在 `deephos.com`。
- `/api/*` 继续由 Vercel rewrite 到 Worker，不切换到 `api.deephos.com` 直连。
- Worker 保留 Smart Placement，D1 继续使用 APAC 主库和 Sessions API。
- 不为了理论收益把静态资源迁到 R2，也不把 `deephos.com` 改成 Cloudflare 代理。
- 浏览器切到跨域 Worker 需要共享域 Cookie、CORS credentials 和 Cookie 迁移；只有
  新的大陆重复测试和真实用户数据证明有明确收益时才重新评估。

这不是说网络层绝对没有优化空间，而是当前免费架构下继续改链路的收益已经很小。
剩余可观察项主要是真实用户 TTFB、Workspace API 的 P75/P90 尾延迟和 D1 查询计划。
要推翻上述决策，应先在上海、北京、广州重复测出稳定的 P50/P90 差异，再在预览环境
做可回退的 A/B；不能依据单次结果、本机网络或 Hobby 计划的聚合分数修改生产链路。

复测命令：

```bash
dig +short NS deephos.com
dig +short A deephos.com
curl -sSI https://deephos.com/api/health \
  | grep -Ei 'server|x-vercel-id|cf-placement|x-vercel-cache'
curl -sSI https://api.deephos.com/api/health \
  | grep -Ei 'server|cf-ray|cf-placement|cache-control'

API_BASE_URL=https://deephos.com bun run perf:api --runs 30
API_BASE_URL=https://api.deephos.com bun run perf:api --runs 30
```

关键文件：

```text
src/client/auth/AuthProvider.tsx    前端登录状态
src/client/pages/HomePage.tsx       公开首页
src/client/pages/LoginPage.tsx      独立登录页
src/client/pages/AccountPage.tsx    账号资料、登录方式、用量与恢复边界
src/client/pages/DocsPage.tsx       工作区页面骨架与弹层组合
src/client/pages/docs/              工作区首屏、主区域与弹层组合
src/client/workspace/store/         工作区状态（zustand，按域分 slice）
src/client/docs-loader.ts           React Router Data Mode loader
src/client/components/docs/         编辑器、阅读器与协作在线状态
src/client/components/sidebar/      侧栏区块、文档行、菜单与展开状态
src/client/collaboration/           Yjs 协作连接与编辑会话
src/worker/routes/auth/             OAuth、密码与会话接口
src/worker/routes/documents/        文档、版本、评论、成员与协作接口
src/worker/routes/collaboration.ts  协作票据校验与 WebSocket 转发
src/worker/routes/folders.ts        分组与分组成员接口
src/worker/routes/notifications.ts  通知中心接口
src/worker/collaboration/room.ts    每篇文档一个 Yjs Durable Object
src/worker/queues/                  异步任务分发与消费
src/worker/authz/                   文档与分组角色解析
src/worker/db/documents/            文档 SQL、搜索、版本与排序
src/worker/db/folders.ts            分组与文档计数
src/worker/db/document-members.ts   文档成员与共享文档查询
src/worker/db/folder-members.ts     分组成员与共享分组查询
src/worker/db/comments.ts           评论数据访问
src/worker/db/notifications.ts      通知与偏好设置
src/worker/quota.ts                 文档与附件配额
src/worker/rate-limit.ts            普通 API、认证与公开接口限流
migrations/0004_auth_and_document_safety.sql
migrations/0005_multi_provider_auth.sql
migrations/0006_password_auth.sql
migrations/0007_username_accounts.sql
migrations/0008_folders.sql
migrations/0009_document_favorites.sql
migrations/0010_public_resource_ids.sql
migrations/0011_opaque_public_ids.sql
migrations/0032_document_content_revision.sql
tests/unit/                         Bun 单元测试
tests/e2e/                          Playwright 关键流程测试
docs/API.md                         API、分页、配额与恢复限制
```

## 数据安全

- 浏览器只持有随机会话令牌；D1 只保存令牌的 SHA-256 摘要。
- Cookie 使用 `HttpOnly`、`SameSite=Lax`，线上启用 `Secure`。
- Google OAuth 使用 state、PKCE、ID Token 和 UserInfo subject 校验。
- GitHub OAuth 使用 state、PKCE、GitHub 用户 ID 和已验证邮箱校验。
- 账号名由用户注册时设置，密码凭证直接绑定到该用户 ID。
- 用户可以在账号设置中生成一次性恢复码；恢复码只保存 SHA-256 摘要，使用后立即失效，重置密码时撤销该账号其他会话。
- 用户可以在登录后的账号菜单分别绑定尚未关联的 Google 或 GitHub，并同步其已验证邮箱。
- 显示名称优先使用 Google 或 GitHub 返回的姓名；没有姓名时使用账号名、GitHub 用户名或邮箱。
- 密码使用 PBKDF2-HMAC-SHA256、10 万次迭代和每个密码独立的 16 字节随机盐；这是当前 Cloudflare Workers WebCrypto 支持的上限。
- 密码凭证按 `user_id` 绑定到现有账号，三种登录方式签发相同结构的服务端会话。
- 修改已有密码时必须验证当前密码，成功后撤销该账号的其他会话。
- 密码登录失败按客户端 IP 和账号双重限流，错误响应不会暴露账号是否存在。
- 普通写、文档创建、附件上传和公开分享都有独立限流。
- 文档的读取、更新、删除和恢复都同时匹配公开 ID、`owner_id` 和软删除状态；文档与分组共用 24 位不透明公开 ID，内部整数主键不对外暴露。
- 文档列表使用稳定游标分页，默认每页 50 条，最大 100 条。
- 分组的创建、改名、删除和文档移动都按 `owner_id` 隔离。
- 删除分组只把文档移回“未归档”，不会删除文档。
- 自动保存使用 `version` 条件更新，版本不一致返回 `409`。
- 其他用户的文档统一返回 `404`。
- 永久删除只接受回收站文档，并清理历史版本、附件元数据和 R2 对象。
- 迁移前已有文档的 `owner_id` 为空，由 `OWNER_EMAIL` 对应的历史所有者首次登录时接管。

## 免费多用户策略

- 公开注册使用账号名和密码，不产生邮件或短信发送费用。
- 账号名和密码是公开注册的默认入口，不需要发送验证邮件。
- 邮箱是后续恢复和跨设备登录的可信身份，OAuth 提供的邮箱必须经过服务商验证。
- 同一邮箱通过不同登录方式进入同一个账号，文档始终按用户 ID 隔离。
- 账号名和密码没有邮件验证码或邮件重置入口；可以通过账号设置生成的一次性恢复码重置密码，或绑定 Google / GitHub 后使用可信服务商重新登录。
- 未保存恢复码且未绑定可信身份的账号，忘记密码后仍无法自动证明所有权。
- 邮箱验证码属于可选能力，只能在第三方邮件服务的免费额度内启用；额度耗尽时关闭验证码入口，不允许自动升级或产生账单。
- 后续如需启用验证码，使用 Resend 免费额度并配置邮箱、IP、每日发送上限和 Cloudflare Turnstile。
- 每用户最多 1,000 篇文档、200 MB 附件；每篇文档最多 20 个附件。回收站文档仍占用文档配额。

## 构建与部署

`bun run build` 会：

1. 构建浏览器和 Node 静态渲染产物。
2. 用 React Router 生成 `/`、`/login`、`/docs`、`/account` 静态入口壳。
3. 组装 `dist/vercel/`，包含同源 API rewrite 和旧路径跳转。
4. 校验本地静态引用和禁止使用外部静态源。

公共首页的登录态和按钮跳转由 `/api/auth/me` 决定。

GitHub Actions 在推送到 `main` 后执行格式、类型、单元测试、Playwright、构建和体积预算，然后按以下顺序发布：

1. 应用远端 D1 迁移。
2. 部署 Worker。
3. 部署 Vercel 页面。
4. 对线上 API 和 D1 健康接口执行探针。

这个顺序保证数据库规则先于新页面和 API 生效。

## 里程碑

M1 已完成，验收结果如下：

- 生产账号分别通过 Google 和 GitHub 登录，均进入同一个 `users.id`；`/api/auth/me` 返回两种已绑定身份，并打开同一篇文档。
- 本地 Worker 与 D1 验证账号名和邮箱两种密码登录入口签发同一用户会话，并与已绑定的 Google、GitHub 身份共存。
- 本地真实 API 验证两个独立账号的文档列表、读取、保存、删除和恢复均按 owner 隔离。
- 浏览器双标签页保存返回 `409`，界面显示冲突并支持重新加载。
- 浏览器清除会话后访问 `/docs` 会跳转到 `/login`。

M1 已完成，后续能力在各自里程碑中逐步补齐。

M2 是“可整理、可找到”，范围如下：

- 单层分组、未归档和分组文档计数。
- 创建、改名、删除分组；删除后文档自动回到未归档。
- 新建文档继承当前分组，已有文档可从编辑器移动到其他分组。
- 搜索同时匹配标题和正文，结果沿用当前分组范围。
- 三字及以上的正文查询使用 D1 FTS5 trigram 索引；两字以内的中文查询保留子串匹配。
- 搜索、分组和文档 API 全部按 `owner_id` 隔离。

M2 范围不包含分享、附件、导入导出和实时协作。

M3 是“多层整理”，当前进度如下：

- P0 已完成：最多五层分组、展开状态持久化、分组与文档拖拽移动、循环移动保护、递归删除和完整路径展示。
- P1 已完成：分组操作菜单中的跨设备移动入口，以及可点击的层级面包屑。
- 批量选择、批量操作和删除撤销入口已从当前界面移除，后端批量接口同步下线；后续如需恢复，需要重新设计批量交互。
- 分组列表只展示直属文档；计数会同时标明直属分组数和直属文档数。

M3 已完成。桌面端和移动端都可以完成多层整理，操作后列表、分组计数、当前文档和路由会保持同步。
文档也可以直接在另一篇文档下创建子文档，或移动到另一篇文档下；侧栏按需读取直属子文档，不会把整个文档树塞进首页首屏请求。

M4 是“内容进出”，当前进度如下：

- P0 已完成：导入 Markdown、HTML、JSON 和纯文本，保留标题与可编辑的 Tiptap 正文；单篇文档可导出 Markdown、HTML 和 JSON。
- P1 已完成：文档附件使用 Cloudflare R2 存储，支持上传、列表、下载和删除；单个文件最大 10 MB，所有操作按文档 owner 隔离。
- 批量导出入口已从当前界面移除，当前只保留单篇文档导出。
- 导入解析器、附件面板均按需加载，不进入 `/docs` 首屏关键路径。

M4 已完成。实时协作由后续 M8 实现，不把版本冲突保护等同于实时协作。

M5 是“稳定性与公开 Beta 准备”，当前进度如下：

- P0 已完成：移动端顶部栏、主要触控区域和格式工具栏完成触控适配。
- P1 已完成：文档稳定游标分页、每用户文档配额、附件配额、写接口限流和公开分享限流。
- P1 已完成：Playwright 覆盖注册、保存、刷新、分页、限流、所有权隔离、移动端触控和永久删除；D1 健康探针进入部署流水线。
- P1 已完成：`DocsPage` 的编辑器展示组件已拆分，私有工作区数据由 React Router Data Mode loader 和 revalidation 统一加载。
- P1 已完成：回收站永久删除会清理历史版本、附件元数据和 R2 对象。
- P1 已完成：登录页明确说明账号恢复边界，完整接口与配额说明见 `docs/API.md`。

M6 是“账号与身份”，首轮范围如下：

- P0 已完成：`/account` 账号中心，支持修改显示名称和自定义头像，展示账号名、已验证邮箱和三种登录方式。
- P0 已完成：账号中心展示文档、回收站和附件用量，并明确回收站仍占用文档配额。
- P0 已完成：回收站从主导航移到侧栏底部工具区，用户卡片升级为账号面板入口。
- P0 已完成：OAuth 后续登录不再覆盖用户主动修改的显示名称。
- P0 已完成：账号设置支持生成一次性恢复码，登录页支持使用恢复码重置密码。
- 暂不开放账号名或邮箱修改；这些能力需要额外身份验证和冲突处理。
- 暂不开放第三方登录解绑；避免用户在没有其他可信登录方式时把自己锁在账号外。

M8 已完成核心协作范围：

- 文档与分组成员，支持 `owner / editor / commenter / viewer` 四级角色和权限继承。
- 评论、解决状态、@ 提醒和通知中心。
- 基于 Yjs、y-partyserver 与 Durable Objects 的实时协作，D1 异步接收正文投影。
- 协作票据、在线状态、权限回收与协作诊断事件。
- 文档只读分享与分享开关。

M7 知识组织与检索仍为后续方向：标签、筛选、收藏夹、相关文档、反向链接和统一搜索。

后续里程碑：

- M9 内容生命周期：更多模板、批量迁入、附件治理、回收站保留策略和完整备份恢复。
- M10 公开 Beta：新手引导、反馈、产品事件、配额提示、管理后台和容量观测。
