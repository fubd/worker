# AGENTS.md

给 AI 助手看的项目说明。更完整的背景见 `README.md`，接口细节见 `docs/API.md`。

## 项目是什么

雨燕（deephos.com）是一个轻量知识库：公开首页、独立登录页 `/login`、登录后的私人文档工作区 `/docs`。文档按 owner 隔离，支持多层分组、嵌套文档、全文检索、版本历史、回收站、成员权限、评论通知、只读分享和 Yjs 实时协作。

## 技术栈

| 层次     | 技术                                                                       |
| -------- | -------------------------------------------------------------------------- |
| 前端     | React 19、React Router 8（Data Mode）、Ant Design 6、TipTap 3              |
| 构建     | Bun、Rsbuild                                                               |
| API      | Cloudflare Workers、Hono                                                   |
| 数据库   | Cloudflare D1（SQL 迁移在 `migrations/`）                                  |
| 存储     | Cloudflare R2（附件、头像）                                                |
| 实时协作 | Yjs、y-partyserver、Cloudflare Durable Objects                             |
| 异步任务 | Cloudflare Queues                                                          |
| 站点     | Cloudflare Workers Assets 托管静态壳，`/api/*` 由同一 Worker 处理          |
| 网络优化 | 优选 IP 子域：`www-cn`（主站+API）、`api-cn`（协作WS）、`api`（官方/回退） |
| 测试     | Bun 单元测试、Playwright E2E                                               |

## 目录

```text
src/client/            前端
  pages/DocsPage.tsx     工作区页面骨架与弹层组合
  pages/docs/            工作区首屏、主区域、提示与弹层组合
  workspace/store/       工作区状态（zustand，按域分 slice）
  components/docs/       编辑器、阅读器与协作在线状态
  components/WorkspaceSidebar.tsx、SidebarFolderTree.tsx
  components/sidebar/    侧栏区块、文档行、菜单与文件夹展开状态
  collaboration/         Yjs 协作连接与编辑会话
  preferred-ip-config.ts 主站/协作优选入口配置、优选跳转与 RUM 采样
  auth/AuthProvider.tsx  登录状态
  docs-loader.ts、route-loaders.ts  React Router loader
  api/client.ts          接口调用
  styles/               样式入口与按业务域拆分的 CSS，类名前缀 swan-
    global.css          唯一入口，按级联顺序 import 各域文件
src/worker/            API
  index.ts               入口与全局中间件
  routes/                auth、documents、folders、attachments、comments、
                         members、notifications、shares、workspace
  auth/session.ts        会话 Cookie（deephos.com 共享域 + 旧 host-only 懒迁移）
  site.ts                主站路由解析（首页/壳/静态资源/API/旧路径跳转）
  preferred-ip.ts        优选 IP 评分、DNS 同步（api-cn 与 www-cn）、RUM 熔断
  preferred-ip-config.ts 配置读取（内存+Cache API 15s 缓存）与 site host 判定
  routes/preferred-ip.ts /api/preferred-ip/* 接口（config 带 15s 缓存）
  authz/                 文档与分组角色解析及权限继承
  collaboration/         Yjs Durable Object、投影、票据与权限通知
  queues/                Cloudflare Queues 任务定义、分发与消费
  db/                    数据访问
  db/documents/          文档 SQL、搜索、版本、排序与生命周期
  quota.ts、rate-limit.ts、client-ip.ts
src/shared/            前后端共用的类型、常量（ids、limits、api-config）
migrations/            D1 迁移
scripts/               构建（build-static、build-cloudflare、verify-cloudflare-assets）、
                       preferred-ip-probe.ts（本机优选 IP 探针）、dev-home/dev-preview（本地代理，
                       转发 x-forwarded-host 供 Cookie 域名判断）
tests/unit/            Bun 单元测试
tests/e2e/             Playwright 关键流程测试
.github/workflows/     Deploy、Regression 与 Performance
```

## 常用命令

```bash
bun install
cp .dev.vars.example .dev.vars     # 本地环境变量，不要提交
bun run db:migrate:local
bun run dev                         # Rsbuild 3000 + wrangler 8787
bun run fmt                         # 格式化（提交前跑）
bun run fmt:check
bun run lint                        # Bun 内置 lint（0 error / 11 既有 warning）
bun run check                       # 增量类型检查（--incremental，产物已在 .gitignore）
bun run check:full                  # 全量类型检查（--force）
bun run compile:probe               # 编译优选 IP 探针为独立二进制
bun run test                        # 单元测试
PLAYWRIGHT_USE_SYSTEM_CHROME=0 bun run test:e2e # Playwright 核心 E2E，无头 Chromium、四个 worker
bun run test:e2e:full               # Playwright Chromium 完整 E2E
bun run test:e2e:webkit             # Playwright WebKit 关键路径
bun run test:e2e:regression         # Chromium 完整回归 + WebKit 关键路径
bun run test:e2e:failed             # 只重跑上次失败的 E2E
bun run test:coverage               # 单测覆盖率基线
bun run prod:smoke                  # 线上只读部署冒烟
bun run build                       # 构建 Cloudflare Workers Assets 产物
bun run perf:budget                 # JS 体积预算
```

## 浏览器使用边界（强制）

所有由 AI 助手发起的浏览器和网页操作都必须交给本机的 ego lite 浏览器，通过 `ego-browser` 完成，包括但不限于查看页面、读取线上配置、登录、调试、点击、截图、做 UI 走查或验证线上效果。无论用户是否指定了浏览器，也无论操作是否只读，都不得改用用户的 Chrome：

1. 每个浏览器任务开始前先运行 `ego-browser skill`，并遵循当次输出中的版本化用法。
2. 使用 `createTaskSpace()` / `useTaskSpace()` 管理页面；任务完成后调用 `task.finish({ keep: [] })`。
3. 用户的 Google Chrome、Chrome 窗口和 Chrome profile 是禁区。禁止控制、激活、连接、读取或复用，也不要通过 CUA、AppleScript、命令行等方式操作 Chrome。

Playwright 自动化测试只允许无头运行独立的 Chromium/WebKit，不得连接用户正在使用的 Chrome。本地运行目标 E2E 时显式设置 `PLAYWRIGHT_USE_SYSTEM_CHROME=0`，避免 Playwright 启动系统 Chrome。若测试失败后需要打开网页复现或查看页面，必须改用 ego lite，不要转去操作 Chrome。

## 本地 E2E 加速

Playwright 读取 `dist/cloudflare`，不会自动编译前端源码。修改前端后先执行 `bun run build`，再运行 E2E。

连续修改同一个页面时，只启动一次测试服务。终端 A：

```bash
bun run db:migrate:local
bun run db:reset:e2e
bun run --parallel dev:api dev:home
```

终端 B 按需运行相关用例：

```bash
PLAYWRIGHT_REUSE_SERVER=1 bunx playwright test tests/e2e/workspace-layout.spec.ts --workers=1
```

`PLAYWRIGHT_REUSE_SERVER=1` 只跳过 API 和页面服务启动；需要浏览器验证且源码变化后，重新执行一次 `bun run build`。本地只运行与改动直接相关的测试文件或用例，不再用 `bun run test:e2e` / `bun run test:e2e:full` 做日常本地验收。

`dev:api` 默认设置 `X_LOCAL_OBSERVABILITY=false`，避免本地 `.wrangler` 观测数据库随测试次数持续膨胀；不要删除这个设置。

## 提交与部署

- 提交说明用简体中文，格式 `type: 一句话`（`fix:`、`feat:`、`refactor:`、`test:`、`chore:`、`perf:`）。修复类提交要写清原因和复现方式。
- 推到 `main` 会触发 Deploy：格式 → Lint → 类型 → 单测 → 构建 → Smoke E2E → 体积预算 → D1 迁移 → Worker 部署（含 Workers Assets 静态壳）→ 只读生产 Smoke → 可用性探测。任何一步失败都会让任务失败。
- PR 运行快速门禁与 Smoke；完整 Chromium + WebKit 只在每日定时任务、里程碑验收和手动触发时运行。
- 纯文档提交（`**/*.md`、`docs/**`）不触发 Deploy；确需在 CI 跳过 E2E 时，在提交信息里单独一行写 `[skip-e2e]`（整行匹配，正文提到该词不会触发），CI 会校验本次推送只含文档/测试/CI 文件，否则直接失败。
- 本机若全局配置了 `hooksPath`，仓库自带的提交检查不会触发；提交前至少手动跑 `fmt:check`、`check`。
- 不要提交 `.dev.vars`、密钥或一次性分析文档。新增迁移文件按编号追加，不改已有迁移。

## 约定

- 代码注释和用户可见文案用中文。
- 所有文档、分组、附件的读写都要按 `owner_id` 校验归属；公开 ID 用 `src/shared/ids.ts` 的格式，不暴露自增主键。
- 站点与 API 均由 Cloudflare Worker 直接提供：取访客 IP 用 `src/worker/client-ip.ts`（只信任 Cloudflare 写入的 `cf-connecting-ip`，不再读旧的 x-real-ip/x-forwarded-for，防止伪造限流）。
- 会话 Cookie 写入 `Domain=deephos.com`，`deephos.com` 与 `www-cn.deephos.com` 共享登录态；OAuth state Cookie 也走共享域。本地 dev-home/dev-preview 代理会转发原始 `x-forwarded-host`，`requestHostname()` 依赖它还原真实域名，本地 localhost 不会拿到 Domain=deephos.com。
- `deephos.com` 的首页 `/` 与 SPA 页面（/docs、/login、/account、/trash、/share/*）在 Worker 入口直接 302 跳到 `www-cn.deephos.com`（`preferred-ip-config.ts` 的 `resolvePreferredSiteHost` + `site.ts` 的 `preferredSiteRedirectTarget`，读取内存+Cache API 缓存的 config）；只对 HTML 导航（Accept 含 text/html/\*\*、sec-fetch-dest=document）生效，API/json/静态资源不跳；带 `deephos_site_fallback=1` Cookie 的用户不再自动跳转，避免死循环。前端 `maybeRedirectToPreferredSiteHost` 只保留为非 Worker 兜底。
- `/api/preferred-ip/config` 缓存顺序：isolate 内存 15s → `caches.default`（key `https://deephos.com/__cache/preferred-ip-config`，15s）→ D1；`preferred-ip-config.ts` 是配置读取的单一入口（路由与 Worker 入口共用）。
- 优选 IP 相关：`api-cn.deephos.com` 给协作 WebSocket（`src/client/collaboration/session.ts` 的 host 选择与回退），`www-cn.deephos.com` 给主站+同源 API；两域名 A 记录都由 Worker 每 5 分钟 cron 按评分同步。探针也可用 `bun scripts/preferred-ip-probe.ts --evaluate` 手动触发。`deephos.com` apex 的 DNS-only A 记录也由同一评估进程同步为 active 优选 IP（`PREFERRED_IP_APEX_HOST=1`，Worker route 继续接管，关闭时只同步 www-cn/api-cn）；因此不要再认为 apex 一定走 Cloudflare 默认 anycast。
- 探针集成 Globalping：`scripts/preferred-ip-probe.ts` 默认启用（`GLOBALPING_PROBE=0` 可关闭），对每个候选的 `c-<ip>.deephos.com` 发起 Globalping HTTP 测量（中国节点，limit 2），按 `globalping-<国家>-<城市>-<ASN>` 作为独立 probeId 上报；失败自动跳过。Globalping 只是辅助信号，匿名限流与抽样不可控，不要作为评分唯一来源。
- 工作区文档树缓存：`applyLoaderData` 和 `refreshWorkspace` 必须用服务端返回的 `documentChildren` 覆盖旧缓存（包括空数组），删除文档时同步清理 `documentChildren`/`expandedDocumentIds` 并递减父文档 `childCount`；`invalidateDocsRouteCache` 同时清掉进行中的 `routeCacheLoads` 防止旧响应写回。手动排序的 `sort_order` 创建时需按 owner 全部文档（含回收站）取 MAX，避免删除后重建和恢复时同序并列导致列表顺序变化；0038 迁移做了一次去重重排。
- 写接口有配额和限流（`quota.ts`、`rate-limit.ts`），新增写接口要沿用现有的中间件。
- 样式位于 `src/client/styles/`：`global.css` 只作为按顺序 import 的唯一入口，具体样式按业务域放到对应文件。`global.css` 的 import 顺序就是最终级联顺序，不要随意调整；新增样式优先放进对应域文件，跨域通用样式才放 `base.css`、`shared-controls.css` 或 `utilities.css`。类名继续使用 `swan-` 前缀，先看有没有现成的类和 Ant Design token，再新增。
- E2E 用例之间靠随机 `cf-connecting-ip` 请求头隔离限流。用例点击后要等跳转或等接口返回再读状态，不要点击后立刻读地址栏。

## 架构与 LLM 可维护性

这份代码主要由 AI 助手持续修改。结构的目标是让调用链可以直接从 import 看出来，避免为了“分层完整”增加空转发。

- 后端保持两段式调用链：`routes/*` 负责参数解析、鉴权、事务编排和响应；`db/*` 负责具体 SQL 与数据映射。不要新增 service/repository 包装层，除非同一业务规则确实有多个入口复用。
- 前端保持：页面/路由 → loader 或 workspace store → `api/client.ts`。API 调用集中在 `api/client.ts`，共享状态集中在 `workspace/store/`；不要在组件里再包一层通用请求器。
- `src/shared/types.ts` 是前后端 API 契约的唯一来源。`src/worker/types.ts` 只放 Worker 运行时和数据库行类型，不再转发共享类型。
- 实时协作以每篇文档一个 Yjs Durable Object 为编辑期状态源，D1 是供搜索、摘要和版本历史使用的异步投影。`documents.content_revision` 只在正文变化时推进，用于拒绝陈旧快照覆盖 D1；普通保存走 `updateDocument` 的 `version` 乐观锁，协作投影走 `projectCollaborationContent` 的条件更新。不要绕过这两条路径直接写正文。
- 内部依赖使用具名 import，并指向实际负责的领域文件；不要在内部使用 `import * as repo`，也不要为已经按领域拆分的目录再增加 `index.ts` 转发。
- 只有跨文件使用的符号才 `export`。同文件辅助函数保持私有，避免把实现细节变成事实上的公共 API。
- 抽象至少要有两个真实消费者。只有一个调用方时，优先直接写在该领域文件里；不要预先创建 `helpers`、`services`、`adapters`。
- API 字段必须同时有生产端和消费端。没有客户端读取、测试断言或明确外部契约的字段不要继续放在 DTO 中。
- 文件按职责拆分，不按行数机械拆分。路由、SQL、状态变更和复杂 UI 出现明显不同职责时才拆文件。

## 测试与验证策略

本地验证的目标是尽快发现本次改动自身的错误，完整质量门禁由 CI 承担。不要在本地重复执行 CI 已经覆盖的全量单测、Smoke、构建矩阵、体积预算或完整 Regression。

| 改动类型                                | 本地只跑                         | 交给 CI                                      |
| --------------------------------------- | -------------------------------- | -------------------------------------------- |
| 文档、注释、文案、独立图标              | `fmt:check`、`check`             | Deploy / Regression                          |
| 单个页面或组件，无接口与共享状态变化    | `check` + 一个对应测试文件或用例 | 单测、构建、Smoke、体积预算                  |
| 首屏、hydration、路由、全局布局、静态壳 | `check` + 一个能复现问题的 E2E   | 其余 Smoke 与完整回归                        |
| Worker 业务逻辑                         | `check` + 对应单测文件           | 全量单测、构建、Smoke                        |
| API 契约、鉴权、数据库、构建或部署配置  | `check` + 最小相关测试           | 全量单测、Smoke、完整 Regression、线上 Smoke |

执行规则：

- 默认先跑 `bun run fmt:check && bun run check`。
- 只有静态检查无法证明行为正确时，才增加一个最相关的测试文件或 `--grep` 用例。
- 一次改动只运行一次目标测试；失败修复后再重跑，不在验证通过后重复跑同一组命令。
- 不把 `bun run test`、`bun run test:e2e`、`bun run build`、`bun run perf:budget` 当作每次提交前的固定组合。
- 构建只在改动影响构建产物、或目标 E2E 必须读取新 `dist/cloudflare` 时运行一次。
- 完整 Regression 只在里程碑验收、发布前或明确的系统级改动时通过 CI 手动触发，本地不跑。
- 无法确定本地测试范围时，选择最小且能复现本次问题的一项检查，其余交给 CI。

交付时只报告实际执行过的验证；未执行的 CI 项目直接写「由 CI 验证」，不要为了追求完整性在本地重复执行。

## 任务执行节奏

- 收到较大的 UI 或架构改动时，先用设计稿或需求整理一份最小改动清单（涉及文件、状态流、样式断点和验证用例），再开始改代码。
- 可独立完成的文件阅读和现状调研尽量并行进行，必要时交给 subagent；主 agent 保留决策和集成。
- 本地只跑 `fmt:check`、`check` 和一个最相关的测试文件或用例（布局改动跑 `workspace-layout.spec.ts`，协作改动跑 `collaboration.spec.ts`）；不要跑全量 Chromium/WebKit，全量交给 CI。
- 一次改动只构建一次；推送后直接交付，不必等待 Deploy/Regression 跑完再回复（除非用户明确要求等待部署结果）。

## React useEffect 使用规范（react-useeffect）

React 函数组件中应优先使用「事件回调驱动」而非 useEffect 管理数据流与副作用。

### 适用范围

本规则仅约束**新增代码**。存量代码中已有的 useEffect 不要求顺手重构——除非用户明确要求重构，否则改动存量组件时保持原有写法，避免改动范围失控。

### 核心原则

1. 尽可能避免使用 useEffect；状态更新与副作用应优先在事件回调（onClick、onChange、onSuccess 等）中触发。
2. 若回调中需要获取「最新的 state」，应通过给回调函数传递参数的方式解决（直接使用事件参数或调用处已知的最新值），而非依赖 useEffect 监听 state 变化再执行逻辑。
3. 禁止用 useEffect 来「响应 state 变化做派生计算」——派生数据应在渲染期间直接由已有 state 计算得出，不要用 effect 串联状态。

### 仅允许使用 useEffect / useLayoutEffect 的场景

- 订阅 / 取消订阅外部数据源（WebSocket、EventSource、resize/scroll 等浏览器原生事件监听），且必须在 cleanup 函数中清理。
- 与非 React 的命令式第三方库集成（如初始化图表实例、调用 imperative API）。
- 需要读取或测量真实 DOM 后同步执行布局计算（此时用 useLayoutEffect，避免视觉抖动）。
- 无法用事件回调表达的真正「副作用」：持久化数据到 localStorage / IndexedDB、同步到服务端等。
- 受控弹层（Modal / Drawer）打开时同步初始化内部 state（如 open 变化时 form.setFieldsValue）：优先用 afterOpenChange 回调或 key 重挂载重置，两者都无法满足时允许用 useEffect 监听 open。
