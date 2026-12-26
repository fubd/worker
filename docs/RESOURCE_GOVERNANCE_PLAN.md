# 统一资源额度治理方案（D1 / R2 / Workspace）

## 目标

把资源额度控制从业务路由、SQL、store、组件中的散落判断，收敛为独立治理模块：

- **控制集中**：资源、策略、优先级、冷却、错误映射统一维护；
- **接入薄**：只在基础设施边界使用适配器，业务代码不写额度判断；
- **可观测/可测试**：策略是纯数据，治理器是纯状态机，方便单测与后续接入监控；
- **保护关键写入**：后台低价值写入（最近浏览、探针采样等）不能耗尽关键操作额度。

## 资源与策略

| 操作               | 资源域    | 优先级     | 策略                                 | 超限行为             |
| ------------------ | --------- | ---------- | ------------------------------------ | -------------------- |
| `workspace.read`   | workspace | normal     | 每用户 10 秒 30 次，触发后冷却 30 秒 | 429 + Retry-After    |
| `recentView.write` | d1.write  | background | 每用户+文档 60 秒 1 次               | 静默丢弃，不影响读取 |
| `r2.download`      | r2.read   | normal     | 每主体 60 秒 600 次                  | 429 + Retry-After    |
| `r2.upload`        | r2.write  | normal     | 每主体 60 秒 120 次                  | 429 + Retry-After    |
| `r2.delete`        | r2.write  | normal     | 每主体 60 秒 240 次                  | 429 + Retry-After    |

策略表放在 `src/worker/governance/policy.ts`，后续新增资源只需注册策略并接适配器。

## 模块结构

```text
src/worker/governance/
  policy.ts       资源/操作/优先级/窗口/冷却策略表
  governor.ts     隔离级滑动窗口治理器，统一 consume/decision/指标
  errors.ts       D1 配额错误识别与 GovernanceError（429/503 映射）
  recent-view.ts  最近浏览写入治理适配器（background drop）
  http.ts         Hono 中间件：workspace 读请求治理
  r2.ts           R2Bucket 代理适配器：在 get/put/delete/list 前检查预算
```

### 1. 治理器

`governance.consume(operation, subject, cost?)` 返回：

```ts
{ allowed: true } | { allowed: false; reason: 'rate_limited' | 'cooldown'; retryAfterSeconds: number }
```

- 每个操作独立滑动窗口；
- 超限后可进入冷却期；
- 暴露 snapshot/reset 便于测试和监控；
- 内存态按 isolate 生效，服务端限流是权威保护，客户端熔断仅作为体验自保护。

### 2. D1 接入

- 最近浏览写入不再在路由里写 `shouldRecordRecentView`、不再在 SQL 里拼时间条件；
- 路由只调用 `enqueueRecentView(env, ctx, target)`，适配器内部通过 `recentView.write` 策略决定是否写入；
- 保留 D1 每日写入额度耗尽错误的统一识别，Worker onError 映射为 503 + 明确文案 + Retry-After；
- 关键业务写入（保存、删除、移动等）不由后台策略拦截，避免误伤。

### 3. R2 接入

- `governR2(bucket, subject)` 返回代理桶；
- 附件上传/下载/删除、头像读取通过统一适配器；
- 拒绝时抛 `GovernanceError`，Worker 统一转换为 429 JSON 和 `Retry-After`；
- 后续头像上传、清理任务等只需换用同一适配器，不需要再写一套计数逻辑。

### 4. Workspace 接入

- 服务端 `workspaceRoutes` 接入 `governanceMiddleware('workspace.read')`，按登录用户限流；
- 超限返回 429 + `Retry-After`，不进入 D1 查询；
- 客户端 `docs-loader` 的同查询熔断保留为异常标签页/自动化的第一层自保护，避免持续打 Worker。

## 实施步骤

1. **建立治理模块**：policy/governor/errors/recent-view/http/r2；
2. **D1 去侵入**：路由改用 `enqueueRecentView`，SQL 恢复普通 UPDATE，删除旧 `recent-views.ts` 与重复条件；
3. **Workspace 服务端限流**：workspaceRoutes 接入治理中间件；
4. **R2 接入**：附件与头像路由使用 `governR2` 代理；
5. **错误与客户端**：统一错误映射；客户端保留自保护并透出明确配额提示；
6. **测试与验证**：治理器窗口/冷却、最近浏览丢弃、R2 超限、HTTP 429、D1 配额 503、现有单测/构建。

## 验收标准

- 额度策略只在 `governance/policy.ts` 配置；
- 业务路由/SQL 不再散落最近浏览额度判断；
- Workspace 高频请求在服务端被限流，不继续消耗 D1；
- R2 操作超限返回明确 429，不静默失败；
- D1 每日写入额度耗尽返回 503 明确提示；
- 单测、类型、lint、构建通过。

## 后续可选增强

- 接入 Cloudflare Analytics/告警做账户级每日预算反馈；
- 将探针 `preferred_ip_samples` 等后台样本迁出 D1 或批量降频；
- 为治理器增加指标上报/日志采样；
- 将客户端请求熔断下沉到统一 `api/client.ts` fetch 层。

## 落地状态（本次已完成）

- 已建立 `src/worker/governance/`：`policy.ts`、`governor.ts`、`errors.ts`、`recent-view.ts`、`http.ts`、`r2.ts`；
- 最近浏览写入已迁移到 `enqueueRecentView` 后台适配器，删除路由/SQL 中散落的节流条件及旧 `recent-views.ts`；
- workspace 路由已接入 `workspace.read` 服务端治理中间件；
- 附件上传/下载/删除与头像读取已通过 `governR2` 代理接入 R2 预算；
- D1 配额错误识别、`GovernanceError` 429/503 映射已统一到治理模块；
- 客户端 docs-loader 同查询熔断保留为异常标签页的第一层自保护；
- 单测覆盖滑动窗口/冷却、后台丢弃、R2 超限、HTTP 429 错误映射；类型、lint、构建与核心 workspace E2E 通过。
