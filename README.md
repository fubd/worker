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
| 站点     | Cloudflare Workers Assets（与 API 同一 Worker）  |
| 网络优化 | 优选 IP 子域 www-cn / api-cn，D1 探针与 RUM 评分 |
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
bun run build                # 构建 Cloudflare Workers Assets 产物
bun run fmt                  # 格式化
bun run fmt:check            # 格式检查
bun run check                # 类型检查
bun run test                 # 单元测试
bun run test:e2e             # 本地快速核心 E2E
bun run test:e2e:full        # 完整 Chromium E2E，里程碑或发布前使用
bun run test:e2e:regression  # Chromium 完整回归 + WebKit 关键路径
bun run test:e2e:failed      # 只重跑上次失败的 E2E
bun run test:e2e:ui          # Playwright 交互式调试
bun run compile:probe        # 编译优选 IP 探针二进制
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
本地 E2E 读取 `dist/cloudflare`，修改前端源码后先运行 `bun run build`。已有本地服务时
设置 `PLAYWRIGHT_REUSE_SERVER=1`，可以跳过每次启动 API 和页面服务。

PR 和主分支部署运行快速门禁与 Smoke；Cloudflare Worker 发布后再执行首页、登录页、API
完整 Chromium + WebKit 在每日定时任务、
里程碑验收和手动触发时运行。Lighthouse 在每周定时任务和手动触发时运行。

## 架构

```text
Browser
  ├─ https://deephos.com/<SPA 路径>  ──(前端配置检测)──▶ https://www-cn.deephos.com/<同路径>
  └─ https://www-cn.deephos.com（Cloudflare Worker route，A 记录=优选 IP active 集合）
       ├─ /                  → Workers Assets（Worker 按 Cookie 返回 visitor/member 静态首页）
       ├─ /login、/docs/*等  → Workers Assets 站点壳（/login /docs /account /trash /share/:id）
       ├─ /static/*          → Workers Assets 静态 JS/CSS（1 年 immutable）
       ├─ /api/*             → 同一个 Cloudflare Worker（Hono，同源，无跨域）
       │                         ├─ D1：账号、文档、权限、评论、通知
       │                         ├─ R2：附件、头像
       │                         ├─ Durable Objects：Yjs 实时协作房间
       │                         └─ Queues：通知、异步投影、附件清理
       └─ 协作 WebSocket     → wss://api-cn.deephos.com/api/collaboration/:id/ws

Cloudflare DNS（同一 zone deephos.com）
  ├─ deephos.com         → DNS only A = active 优选 IP（Worker route deephos.com/*，PREFERRED_IP_APEX_HOST=1）
  ├─ www-cn.deephos.com  → DNS only A = active 优选 IP（Worker route www-cn.deephos.com/*）
  ├─ api-cn.deephos.com  → DNS only A = active 优选 IP（Worker route api-cn.deephos.com/*）
  ├─ api.deephos.com     → Cloudflare Worker 自定义域名（官方/回退入口，cron 探针也走这里）
  └─ c-<ip>.deephos.com  → DNS only A 指向单个候选 IP（RUM 采样子域）

优选 IP 调度（Worker + D1，cron 每 5 分钟）
  本机探针（scripts/preferred-ip-probe.ts，LaunchAgent 每 5 分钟）→ /api/preferred-ip/probe
  → D1 preferred_ip_samples / preferred_ip_client_reports → /evaluate 评分
  → 同步 api-cn 与 www-cn 的 A 记录（syncDnsRecord）→ /config 返回 activeIps/siteHost
```

### 网络链路与当前决策

- **全量 Cloudflare**：站点、API、协作、数据库、静态资源都在 Cloudflare；已删除 Vercel 项目/令牌/域名残留，CI 只执行 `wrangler deploy`。
- **主站入口**：`deephos.com` 自身 A 记录也通过 `PREFERRED_IP_APEX_HOST=1` 同步为 active 优选 IP（DNS only，Worker route 继续接管），因此 apex 的 `/api/*` 和首页不再经过默认 anycast；首页 `/` 和 SPA 页面（/docs、/login 等）在 Worker 入口按 `/api/preferred-ip/config`（内存+Cache API 15s 缓存）直接 302 到 `www-cn.deephos.com`，只对浏览器 HTML 导航生效（API、静态资源、JSON 请求不跳）；带 `deephos_site_fallback=1` Cookie 的用户不会再次跳转。
- **同源语义**：`www-cn.deephos.com` 上页面、静态资源和 `/api/*` 全部同源；会话 Cookie 写在 `Domain=deephos.com`，旧 host-only Cookie 会在首次鉴权时懒迁移成共享 Cookie，OAuth state Cookie 同样用共享域。`yuyan_session` 是 host-only 时代的遗留，现在由 Worker 统一管理域名。
- **回退**：协作 WebSocket 的 `api-cn` 连接失败/超时或同步超时，会一次回退 `api.deephos.com`；`www-cn` 跳转带 sessionStorage 防循环标记，健康检查失败不会跳转。
- **优选 IP 评分**：30 分钟窗口，WS 握手样本 ≥3 时优先用 WS 中位数，否则用 TTFB 中位数，失败罚 2000ms；保留 2 个 active，至少 3 样本且成功率 ≥80%，切换需要连续 2 次确认、对比当前最弱 IP 提升 ≥10%；active 不足 2 个时健康候选经 2 次确认补位；RUM 熔断（10 分钟内 ≥5 个 host 样本且成功率 <50% 时关闭优选开关）只影响前端 `enabled`，不会自动换 IP。
- **Worker 配置**：`/api/preferred-ip/config` 有 15 秒 Worker 内存缓存 + `Cache-Control: public, max-age=15`；其余 `/api/*` 响应保持 `no-store`。`/api/preferred-ip/*` 的 probe/evaluate/ws-probe 需要 `x-probe-token`。
- **探针**：本机浙江联通主探针（`mac-zhejiang-unicom`）通过 `~/Library/LaunchAgents/com.deephos.preferred-ip-probe.plist` 每 5 分钟运行编译后的 `~/.deephos/preferred-ip-probe`；同时通过 **Globalping API 免费中国节点**（`GLOBALPING_PROBE=1`，默认开启，`0` 关闭）对每个候选的 `c-<ip>.deephos.com` 子域做 HTTP 辅助采样，节点按 `globalping-<国家>-<城市>-<ASN>` 上报为独立 `probeId`。Globalping 是第三方公共探测网，匿名调用有限流、节点随机抽样；单次 poll 超时被捕获并继续轮询，整个 Globalping 阶段异常只记 `[globalping] skipped`，不影响本机主探针和最终 `/evaluate`。候选之间间隔 300ms 缓和匿名限流。手动执行：`PREFERRED_IP_PROBE_TOKEN=... bun scripts/preferred-ip-probe.ts --evaluate`。
- **IP 提取**：直接信任 Cloudflare 写入的 `cf-connecting-ip`，不信任 `x-real-ip`/`x-forwarded-for`。
- **Smoke/复测**：

```bash
curl -sS https://www-cn.deephos.com/api/preferred-ip/config
curl -sSI https://www-cn.deephos.com/docs | grep -Ei 'server|cf-ray|cache-control'
curl -sSI https://api-cn.deephos.com/api/health | grep -Ei 'server|cf-ray'
```

## 构建与部署

`bun run build` 会：

1. 构建浏览器和 Node 静态渲染产物。
2. 用 React Router 生成 `/`、`/login`、`/docs`、`/account` 静态入口壳。
3. 组装 `dist/cloudflare/`（Workers Assets 静态壳，含首页、各页面壳和 404）。
4. 校验本地静态引用和禁止使用外部静态源。

公共首页 `/` 是纯静态 HTML（服务端按 Cookie 返回 visitor/member 版本，无 JS）；SPA 页面在应用启动时获取 `/api/auth/me` 与优选配置。

GitHub Actions 在推送到 `main` 后执行格式、lint、类型、单元测试、Playwright、构建和体积预算，然后按以下顺序发布：

1. 应用远端 D1 迁移。
2. 部署 Worker（含 Workers Assets 静态壳、`deephos.com/*` / `www-cn/*` / `api-cn/*` route）。
3. 对线上 API 和 D1 健康接口执行探针。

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
