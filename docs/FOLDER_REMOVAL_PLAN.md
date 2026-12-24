# 移除文件夹概念、统一为文档树 — 详细迁移计划

## 1. 目标与结论

去掉独立的“文件夹”实体，让每篇文档都可以像语雀一样拥有子文档，所有节点共用：

- `parent_document_id`：唯一层级关系；
- `sort_order`：同一父节点下的手动顺序；
- `is_pinned` / `is_favorite`：仍按现有产品语义优先分组；
- 文档权限：直接成员 + 祖先文档角色继承。

最终形态：

```text
文档 A
  ├─ 文档 B（可继续作为父节点）
  │    └─ 文档 C
  └─ 文档 D
文档 E
```

不再存在独立的文件夹表、文件夹 API、文件夹菜单、文件夹视图或 `?folder=` 参数。

### 已确认的迁移决策

1. 现有文件夹转成普通文档节点，标题沿用文件夹名，正文为空。
2. 文件夹内文档成为该文档节点的子文档；嵌套文件夹递归转换。
3. 空文件夹也保留为普通空文档。
4. 文件夹成员迁移到转换后文档的 `document_members`，子文档继承祖先文档角色，多个来源取最高权限。
5. 统一采用文档的级联软删除语义；不再有“删除文件夹但保留其中文档”的旧行为。
6. 旧 `/api/folders` 接口移除；旧 `?folder=` 视图参数不再支持，后续可做重定向。
7. 迁移不可逆，执行线上迁移前必须备份 D1，并先在本地/副本完整演练。

---

## 2. 当前状态与问题

- `folders` 独立表（最多 5 层），`documents.folder_id` 指向文件夹；
- 文档本身又支持 `parent_document_id`，形成两套层级；
- 根文档与根文件夹分区渲染，文件夹按名称字母排序，无法手动排序；
- 文件夹共享走 `folder_members`，文档共享走 `document_members`；
- 通知、拖拽、移动目标、回收站、搜索和多个测试都同时处理两套概念。

这是“文件夹拖不到文档上方”的根本原因，不是单个拖拽事件问题。

---

## 3. 数据库迁移（Migration 0044）

### 3.1 转换步骤

1. **创建临时映射表** `folder_doc_map(folder_id, doc_id, name, parent_folder_id)`。
2. **文件夹转文档节点**：
   - 为每个文件夹插入一条 `documents` 记录；
   - 复用文件夹 `public_id`（文档 public_id 唯一索引保持有效）；
   - `owner_id`、`title`、`created_at`、`updated_at` 沿用文件夹；
   - 正文写入 `EMPTY_CONTENT_JSON`（`{"type":"doc","content":[{"type":"paragraph"}]}`），`content_html='<p></p>'`、`content_text=''`；
   - 初始 `parent_document_id` 置空，随后按父文件夹映射回填。
3. **原文档挂到文件夹节点下**：
   - 仅对 `folder_id IS NOT NULL AND parent_document_id IS NULL` 的文档，把 `parent_document_id` 设为对应转换后的文件夹文档 id；
   - 原本已有 `parent_document_id` 的文档保持原父文档不变；
   - 嵌套文件夹的 `parent_document_id` 指向父文件夹转换后的文档 id。
4. **成员迁移**：
   - `folder_members` → `document_members`，`document_id` 取 `folder_doc_map.doc_id`；
   - 同一用户冲突时 `INSERT OR IGNORE`，保留已有直接文档成员角色。
5. **通知迁移**：
   - 重建 `notifications` 表，移除 `folder_id` 和旧双目标 CHECK；
   - 文件夹通知的 `folder_id` 映射为转换后文档的 `document_id`；
   - 新表 `document_id NOT NULL`，保留原有 type CHECK、唯一约束和索引；
   - 新建 `idx_notifications_document`，删除 `idx_notifications_folder`。
6. **统一排序**：
   - 每个 `(owner_id, parent_document_id, is_pinned, is_favorite)` 作用域重新编号 `sort_order = row_number * 1024`；
   - 普通文档排在转换后的文件夹文档之前，保持现有根文档/文件夹分区视觉顺序；
   - 文件夹节点之间按原名称字母序；
   - 原有文档之间保持原 `sort_order` 顺序。
7. **清理旧结构**：
   - 删除索引 `idx_documents_owner_folder_active_updated`、`idx_folder_members_*`、`idx_folders_*`、`idx_notifications_folder`；
   - 删除 `folder_members`、`folders` 表；
   - `ALTER TABLE documents DROP COLUMN folder_id`（先确认 D1 SQLite 版本支持；不支持则重建 documents 表并重放索引/触发器）；
   - 删除临时映射表。

### 3.2 需要复核的约束/触发器

- `documents_search_after_insert/update/delete` 触发器必须保持；
- `documents_release_children_before_delete` 触发器保持；
- `idx_documents_owner_manual_order`、`idx_documents_owner_parent_document_updated` 等保持；
- `document_search_fts` 插入转换后的文件夹文档后同步；
- 所有转换脚本先在备份副本执行，核对数量与层级不丢失。

### 3.3 回滚策略

- 迁移前导出/快照生产 D1；
- 迁移脚本一次性执行，失败时从备份恢复；
- 本地/预发用生产副本跑两遍：迁移前后对比文档数、根节点数、成员数、通知数、层级深度和排序。

---

## 4. 后端改造

### 4.1 数据访问

- 删除 `src/worker/db/folders.ts`、`src/worker/db/folder-members.ts`、`src/worker/authz/folders.ts`；
- `documents` 查询移除 `folder_id`、`folders` JOIN、`folder_public_id` 字段；
- `listDocuments` 移除 `folderId` 过滤；
- `listDescendantDocuments`、`listDocumentMoveTargets` 只基于文档树；
- `createDocument` / `createImportedDocument` / `duplicateDocument` 只接收 `parentId`；
- `moveDocument` 只改 `parent_document_id`，带环路/自身/深度保护；
- `reorderDocument` 作用域只按 `owner_id + parent_document_id + is_pinned + is_favorite`；
- `resolveDocumentRole`：
  - 所有者 → owner；
  - 直接成员、祖先文档成员、历史文件夹成员合并取最高角色；
  - 文件夹下线后移除 `resolveDocumentFolderRole` 分支。

### 4.2 API 契约

- 移除 `/api/folders*` 全部路由及文件夹成员接口；
- `GET /api/workspace` 响应移除 `folders`，移除 `folder` 查询参数；
- `GET /api/documents` 移除 `folder` 查询参数；
- `POST /api/documents` / `/import` 移除 `folderId`；
- `PATCH /api/documents/:id/folder` 替换为 `PATCH /api/documents/:id/move`，body 仅 `{ parentId }`；
- `PATCH /api/documents/:id/order` 保留，统一处理文档/带子文档节点的 `before/after/inside`；
- 通知 DTO 移除 folder 目标分支，只保留 document 目标；
- 队列任务移除 `notification.folder-member`，历史消息兼容解析后可忽略或映射为文档通知。

### 4.3 权限与共享

- 新增祖先文档角色继承（**第一阶段已实现**）；
- `GET /api/documents/shared-with-me` 改为查询直接或祖先成员共享的文档；
- 文档成员弹窗展示直接成员，继承角色在权限说明中明确；
- 删除文件夹共享通知/权限缓存失效逻辑。

---

## 5. 前端改造

### 5.1 侧栏与数据

- 删除 `SidebarFolderTree.tsx`、`FolderDialog.tsx`、`useSidebarFolders.ts`、`folder-utils.ts`；
- `sidebar-data.ts` 只产出文档树：`rootDocuments`、`documentChildren`；
- `WorkspaceSidebar` 统一渲染文档树，不再有 `folders` / `folderScope`；
- `WorkspaceSidebarRail`、`WorkspaceTopbar` 移除分组导航与分组面包屑；
- 命令面板移除“新建分组”“移动到分组”等入口；
- 文档创建入口统一为“新建文档 / 新建子文档”。

### 5.2 文档行与拖拽

- 所有节点统一用 `SidebarDocumentRows` 递归渲染；
- 折叠箭头列、图标列、标题列统一；
- 拖拽统一为 `before / after / inside`：
  - 拖到文档上方/下方 → 同级手动排序；
  - 拖到带子节点文档中间 → 成为其子文档；
  - 根文档与曾为文件夹的文档共用一套手动顺序；
- 占位让位、空隙保持、立即乐观落位和浮层淡出动画沿用现有实现，但只维护一棵树；
- 拖拽目标不再出现“根文件夹区/文件夹树”分区。

### 5.3 权限与通知 UI

- `DocumentMembersModal` 只管理文档成员；
- 通知中心只渲染文档通知；
- 移除 `FolderMember*`、`SharedFolderListResponse` 等 DTO 与组件。

### 5.4 路由/回收站/搜索

- 路由移除 `?folder=` 与 folderScope；
- 回收站移除分组显示/分组筛选；
- 文档导入、模板、复制移除 `folderId`；
- 文档位置提示 `ancestorTitles` 继续用于扁平视图。

---

## 6. 测试计划

### 6.1 数据库迁移测试

- 迁移脚本在包含以下数据的副本上执行：
  - 多层嵌套文件夹；
  - 空文件夹；
  - 文件夹内普通文档、嵌套子文档；
  - 文件夹成员与直接文档成员冲突；
  - 文件夹邀请/角色通知；
  - 置顶/收藏/回收站文档。
- 断言：
  - 转换后节点数 = 原文档数 + 原文件夹数；
  - 层级深度和父子关系正确；
  - 成员角色取最高权限；
  - 通知全部有 document_id；
  - `folders`/`folder_members`/`documents.folder_id` 已不存在；
  - 搜索仍可命中转换后的文档。

### 6.2 单元测试

- 删除/重写 folder-utils、document-move-targets、sidebar-data 测试；
- 更新 document-organization-db、document-authz、document-pagination-db、workspace-store、notifications-db 等；
- 新增祖先文档角色继承、统一排序、移动目标、循环检测测试。

### 6.3 E2E

- 核心链路：
  - 新建根文档 / 新建子文档 / 拖拽 before、after、inside；
  - 根层文档统一手动排序，包括转换后的文件夹节点；
  - 共享父文档后子文档可访问；
  - 回收站级联删除与恢复；
  - 评论、通知、协作、导入、导出、分享。
- 删除过时的 folder-members、folder 菜单、folder 树拖拽用例。

---

## 7. 分阶段落地顺序（已完成）

> 测试阶段经确认无需兼容旧数据，阶段 2 简化为直接删除旧结构并清空旧通知，不做文件夹→文档转换。

| 阶段 | 内容                                                                                                                       | 状态                       |
| ---- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| 0    | 输出本计划，冻结新文件夹功能                                                                                               | 已完成                     |
| 1    | 文档权限支持祖先角色继承，取直接/祖先最高角色                                                                              | 已完成                     |
| 2    | Migration 0044：删除 folder_id/folders/folder_members，重建仅文档目标的 notifications；本地 D1 迁移成功                    | 已完成                     |
| 3    | 后端移除 /api/folders、folder 权限/通知/队列，文档创建、导入、复制、移动、排序、shared-with-me 统一基于 parent_document_id | 已完成                     |
| 4    | 前端移除文件夹树、分组弹窗、分组状态、菜单和 API；侧栏统一单棵文档树与 before/after/inside 拖拽                            | 已完成                     |
| 5    | 删除过时文件夹测试，重写统一文档树核心 E2E 与相关单测                                                                      | 已完成（核心用例本地通过） |
| 6    | 提交推送后由 Deploy 执行远程 D1 迁移、构建与 Smoke；旧数据按确认直接丢弃                                                   | 由 CI/Deploy 验证          |

### 实际验证

- 本地 D1 `0044_remove_folders.sql` 迁移成功；
- `bun run check`、`bun run lint`、`bun run build`、`bun run perf:budget` 通过；
- 178 个单元测试通过；
- Chromium 核心 E2E：`workspace-tree.spec.ts`、`sidebar-row-actions.spec.ts` 通过。

## 8. 验收标准

- 代码中不存在文件夹表、接口、菜单、路由参数和独立文件夹渲染树；
- 任意根文档可拖到任意其他根文档前后，手动顺序持久化且刷新后不跳；
- 任意文档可拖入/拖出父文档，形成多层树；
- 文件夹迁移后的节点保留标题、位置、成员权限与通知；
- 共享父文档后成员可访问全部子文档；
- 全量单元测试、Chromium E2E 与构建/预算通过。
