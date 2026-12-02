# AGENTS.md

给 AI 助手看的项目说明。更完整的背景见 `README.md`，接口细节见 `docs/API.md`。

## 项目是什么

雨燕（deephos.com）是一个轻量知识库：公开首页、独立登录页 `/login`、登录后的私人文档工作区 `/docs`。文档按 owner 隔离，支持多层分组、嵌套文档、全文检索、自动保存与版本冲突检测、回收站。

## 技术栈

| 层次   | 技术                                                          |
| ------ | ------------------------------------------------------------- |
| 前端   | React 19、React Router 8（Data Mode）、Ant Design 6、TipTap 3 |
| 构建   | Bun、Rsbuild                                                  |
| API    | Cloudflare Workers、Hono                                      |
| 数据库 | Cloudflare D1（SQL 迁移在 `migrations/`）                     |
| 站点   | Vercel 托管静态壳，`/api/*` rewrite 到 `api.deephos.com`      |
| 测试   | Bun 单元测试、Playwright E2E                                  |

## 目录

```text
src/client/            前端
  pages/DocsPage.tsx     工作区页面骨架与弹层组合
  workspace/store.ts     工作区状态入口（zustand；store/ 下按域分 slice）
  components/docs/       编辑器展示组件
  components/WorkspaceSidebar.tsx、SidebarFolderTree.tsx
  components/sidebar/    侧栏区块、文档行、菜单与文件夹展开状态
  auth/AuthProvider.tsx  登录状态
  docs-loader.ts、route-loaders.ts  React Router loader
  api/client.ts          接口调用
  styles/global.css      工作区样式，类名前缀 swan-
src/worker/            API
  index.ts               入口与全局中间件
  routes/                auth、documents、folders、attachments、shares、workspace
  auth/session.ts        会话 Cookie
  db/                    数据访问
  quota.ts、rate-limit.ts、client-ip.ts
src/shared/            前后端共用的类型、常量（ids、limits、api-config）
migrations/            D1 迁移
scripts/               构建（build-static、build-vercel）、本地首页与预览服务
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
bun run check                       # 类型检查
bun run test                        # 单元测试
bun run test:e2e                    # Playwright 核心 E2E，默认用系统 Chrome、四个 worker
bun run test:e2e:full               # Playwright Chromium 完整 E2E
bun run test:e2e:webkit             # Playwright WebKit 关键路径
bun run test:e2e:regression         # Chromium 完整回归 + WebKit 关键路径
bun run test:e2e:failed             # 只重跑上次失败的 E2E
bun run test:coverage               # 单测覆盖率基线
bun run prod:smoke                  # 线上只读部署冒烟
bun run build                       # 构建 Vercel 产物
bun run perf:budget                 # JS 体积预算
```

## 本地 E2E 加速

Playwright 读取 `dist/vercel`，不会自动编译前端源码。修改前端后先执行 `bun run build`，再运行 E2E。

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

`PLAYWRIGHT_REUSE_SERVER=1` 只跳过 API 和页面服务启动；源码变化后仍要重新执行 `bun run build`。一次性验证或推送前验证可直接运行 `bun run test:e2e` / `bun run test:e2e:full`，由 Playwright 自动启动和关闭服务。

`dev:api` 默认设置 `X_LOCAL_OBSERVABILITY=false`，避免本地 `.wrangler` 观测数据库随测试次数持续膨胀；不要删除这个设置。

## 提交与部署

- 提交说明用简体中文，格式 `type: 一句话`（`fix:`、`feat:`、`refactor:`、`test:`、`chore:`、`perf:`）。修复类提交要写清原因和复现方式。
- 推到 `main` 会触发 Deploy：格式 → 类型 → 单测 → 构建 → Smoke E2E → 体积预算 → D1 迁移 → Worker 部署 → Vercel 部署 → 只读生产 Smoke → 可用性探测。任何一步失败都会让任务失败。
- PR 运行快速门禁与 Smoke；完整 Chromium + WebKit 只在每日定时任务、里程碑验收和手动触发时运行。
- 纯文档提交（`**/*.md`、`docs/**`）不触发 Deploy；确需在 CI 跳过 E2E 时，在提交信息里单独一行写 `[skip-e2e]`（整行匹配，正文提到该词不会触发），CI 会校验本次推送只含文档/测试/CI 文件，否则直接失败。
- 本机若全局配置了 `hooksPath`，仓库自带的提交检查不会触发，提交前手动跑 `fmt:check`、`check`、`test`。
- 不要提交 `.dev.vars`、密钥或一次性分析文档。新增迁移文件按编号追加，不改已有迁移。

## 约定

- 代码注释和用户可见文案用中文。
- 所有文档、分组、附件的读写都要按 `owner_id` 校验归属；公开 ID 用 `src/shared/ids.ts` 的格式，不暴露自增主键。
- 前端拿到的 IP 可能来自 Vercel 反代：取访客 IP 用 `src/worker/client-ip.ts`，不要直接读 `cf-connecting-ip`。
- 写接口有配额和限流（`quota.ts`、`rate-limit.ts`），新增写接口要沿用现有的中间件。
- 样式写在 `global.css`，用 `swan-` 前缀的类名；先看有没有现成的类和 Ant Design token，再新增。
- E2E 用例之间靠随机 `x-real-ip` / `cf-connecting-ip` 请求头隔离限流。用例点击后要等跳转或等接口返回再读状态，不要点击后立刻读地址栏。

## 测试与验证策略（何时必须本地跑 E2E）

本地 E2E 只用于「浏览器里才会暴露」的风险；其余场景用静态检查与接口冒烟。PR 和部署依赖 Smoke 兜底，完整回归由夜间任务、里程碑验收和手动触发兜底。

**必须先在本地跑 E2E：**

- 前端运行时行为变化：React 组件 / 状态管理（store、hooks）、路由与 loader、编辑器（TipTap）、登录态与 Cookie、首页水合与静态壳。
- 路由或中间件注册方式变化、API 路径 / 参数 / 响应契约变化，尤其是客户端与服务端同批改动。
- 升级 React / Router / antd / TipTap / zustand 等运行时依赖。
- 修复只有真实交互才能复现的问题：竞态、拖拽、移动端触控、布局与样式。
- 改动无法被单测或接口冒烟覆盖，且横跨多个公共模块。

**可以不跑本地 E2E（PR 会跑 Smoke，完整用例由夜间任务或手动触发）：**

- 纯文档、注释、README / AGENTS、CI 配置、体积预算数值。
- 测试文件自身的重构，不改变产品代码。
- 纯后端逻辑且已有单测或接口冒烟覆盖；删除死代码、类型与导入整理。
- 补丁级依赖升级，且 `check` / `build` 通过、确认无运行时行为变化。

**无论是否跑 E2E，本地最低门槛：**

- `bun run fmt:check`、`bun run check`、`bun run test`、`bun run build`、`bun run perf:budget`。
- 改了 Worker 路由或中间件时，额外做一次接口冒烟：启动 `wrangler dev`，覆盖注册、登录态、列表、保存、未登录 401 等关键路径。
- 体积预算至少为当前 CI brotli 基线保留约 10% 余量；低于余量时优先拆包或懒加载，确认属于合理功能增长后再调整对应预算。

拿不准时按「要跑」处理。交付里写明是否本地跑过 E2E；未跑则明确写「依赖 PR Smoke 或夜间完整回归」。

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
