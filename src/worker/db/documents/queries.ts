import type { DocumentListSort, DocumentRecord, DocumentSummary } from '../../../shared/types';
import type { D1Queryable, DocumentRow } from '../../types';
import type { PublicId } from '../../../shared/ids';
import { encodeDocumentListCursor } from '../../../shared/pagination';
import type { DocumentListCursor } from '../../../shared/pagination';
import { LIST_COLUMNS, FULL_COLUMNS, toSummary, toDocument, DOCUMENT_JOINS } from './columns';
import { buildDocumentSearchClause } from './search';

interface DocumentListOptions {
  query?: string;
  favoriteOnly?: boolean;
  recentOnly?: boolean;
  sort?: DocumentListSort;
  cursor?: DocumentListCursor | null;
}

function buildDocumentListQuery(ownerId: number, options: DocumentListOptions) {
  const conditions = ['d.owner_id = ?', 'd.deleted_at IS NULL'];
  const params: unknown[] = [ownerId];

  // 普通文档树只列顶层节点，子文档按需通过 /children 或 /tree 展开。
  // 搜索、收藏、最近浏览是跨层级的扁平视图，不能丢掉嵌套文档。
  const flatView = Boolean(options.query?.trim()) || options.favoriteOnly || options.recentOnly;
  if (!flatView) conditions.push('d.parent_document_id IS NULL');

  if (options.favoriteOnly) {
    conditions.push('d.is_favorite = 1');
  }
  if (options.recentOnly) {
    conditions.push('d.last_viewed_at IS NOT NULL');
  }

  const order = options.sort ?? 'manual';
  const editedOrder = order === 'edited';
  const manualOrder = order === 'manual';
  if (options.cursor) {
    if (manualOrder) {
      const pinned = options.cursor.pinned ? 1 : 0;
      const favorite = options.cursor.favorite ? 1 : 0;
      const sortOrder = options.cursor.sortOrder ?? 0;
      // 排序为 pinned DESC, favorite DESC, sort_order ASC, updated_at DESC, id DESC；
      // 行值比较只能统一方向，这里按每一列实际方向展开。
      conditions.push(
        `(
           d.is_pinned < ?
           OR (d.is_pinned = ? AND d.is_favorite < ?)
           OR (d.is_pinned = ? AND d.is_favorite = ? AND d.sort_order > ?)
           OR (d.is_pinned = ? AND d.is_favorite = ? AND d.sort_order = ? AND d.updated_at < ?)
           OR (
             d.is_pinned = ? AND d.is_favorite = ? AND d.sort_order = ?
             AND d.updated_at = ? AND d.id < ?
           )
         )`,
      );
      params.push(
        pinned,
        pinned,
        favorite,
        pinned,
        favorite,
        sortOrder,
        pinned,
        favorite,
        sortOrder,
        options.cursor.activityAt,
        pinned,
        favorite,
        sortOrder,
        options.cursor.activityAt,
        options.cursor.id,
      );
    } else {
      conditions.push(
        editedOrder
          ? '(d.is_pinned, d.is_favorite, d.updated_at, d.id) < (?, ?, ?, ?)'
          : `(
               d.is_pinned,
               d.is_favorite,
               COALESCE(d.last_viewed_at, d.updated_at),
               d.id
             ) < (?, ?, ?, ?)`,
      );
      params.push(
        options.cursor.pinned ? 1 : 0,
        options.cursor.favorite ? 1 : 0,
        options.cursor.activityAt,
        options.cursor.id,
      );
    }
  }

  const search = buildDocumentSearchClause('d', options.query);
  if (search) {
    conditions.push(search.sql);
    params.push(...search.params);
  }

  return { conditions, params, order };
}

function documentListOrder(order: DocumentListSort): string {
  if (order === 'manual') {
    return `d.is_pinned DESC,
      d.is_favorite DESC,
      d.sort_order ASC,
      d.updated_at DESC,
      d.id DESC`;
  }
  return `d.is_pinned DESC,
    d.is_favorite DESC,
    ${order === 'edited' ? 'd.updated_at DESC' : 'COALESCE(d.last_viewed_at, d.updated_at) DESC'},
    d.id DESC`;
}

/**
 * 批量读取文档的父级标题链（根 → 直接父文档）。D1 单次绑定参数有限，
 * 因此按 80 个文档一组查询，避免一页 200 条文档超过参数上限。
 */
export async function loadDocumentAncestorTitles(
  db: D1Queryable,
  documentIds: number[],
): Promise<Map<number, string[]>> {
  const titlesByDocument = new Map<number, string[]>();
  const uniqueIds = [...new Set(documentIds)];
  for (let start = 0; start < uniqueIds.length; start += 80) {
    const chunk = uniqueIds.slice(start, start + 80);
    const placeholders = chunk.map(() => '?').join(', ');
    const result = await db
      .prepare(
        `WITH RECURSIVE ancestors(start_id, owner_id, parent_document_id, title, depth) AS (
           SELECT child.id, child.owner_id, parent.parent_document_id, parent.title, 0
           FROM documents child
           JOIN documents parent
             ON parent.id = child.parent_document_id
            AND parent.owner_id = child.owner_id
            AND parent.deleted_at IS NULL
           WHERE child.id IN (${placeholders})
           UNION ALL
           SELECT ancestors.start_id,
                  ancestors.owner_id,
                  parent.parent_document_id,
                  parent.title,
                  ancestors.depth + 1
           FROM ancestors
           JOIN documents parent
             ON parent.id = ancestors.parent_document_id
            AND parent.owner_id = ancestors.owner_id
            AND parent.deleted_at IS NULL
         )
         SELECT start_id, title
         FROM ancestors
         ORDER BY start_id ASC, depth DESC`,
      )
      .bind(...chunk)
      .all<{ start_id: number; title: string }>();
    for (const row of result.results ?? []) {
      const titles = titlesByDocument.get(row.start_id) ?? [];
      titles.push(row.title);
      titlesByDocument.set(row.start_id, titles);
    }
  }
  return titlesByDocument;
}

function withAncestorTitles(
  row: DocumentRow,
  titlesByDocument: ReadonlyMap<number, string[]>,
): DocumentSummary {
  const summary = toSummary(row);
  const ancestorTitles = titlesByDocument.get(row.id);
  return ancestorTitles?.length ? { ...summary, ancestorTitles } : summary;
}

export async function listDocuments(
  db: D1Queryable,
  ownerId: number,
  options: DocumentListOptions & { limit?: number; offset?: number } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);
  const { conditions, params, order } = buildDocumentListQuery(ownerId, options);
  const result = await db
    .prepare(
      `SELECT ${LIST_COLUMNS}
       FROM documents d
       ${DOCUMENT_JOINS}
       WHERE ${conditions.join(' AND ')}
       ORDER BY ${documentListOrder(order)}
       LIMIT ? OFFSET ?`,
    )
    .bind(...params, limit + 1, offset)
    .all<DocumentRow>();

  const rows = result.results ?? [];
  const pageRows = rows.slice(0, limit);
  const last = pageRows.at(-1);
  const titlesByDocument = await loadDocumentAncestorTitles(
    db,
    pageRows.filter((row) => row.parent_document_public_id !== null).map((row) => row.id),
  );
  return {
    items: pageRows.map((row) => withAncestorTitles(row, titlesByDocument)),
    nextCursor:
      rows.length > limit && last
        ? encodeDocumentListCursor(
            {
              pinned: last.is_pinned === 1,
              favorite: last.is_favorite === 1,
              activityAt:
                order === 'activity' ? (last.last_viewed_at ?? last.updated_at) : last.updated_at,
              id: last.id,
              ...(order === 'manual' ? { sortOrder: last.sort_order } : {}),
            },
            order === 'manual' ? 'sortOrder' : order === 'edited' ? 'updatedAt' : 'activityAt',
          )
        : null,
  };
}

export async function getFirstDocument(
  db: D1Queryable,
  ownerId: number,
  options: DocumentListOptions = {},
): Promise<DocumentRecord | null> {
  const { conditions, params, order } = buildDocumentListQuery(ownerId, options);
  const row = await db
    .prepare(
      `SELECT ${FULL_COLUMNS}
       FROM documents d
       ${DOCUMENT_JOINS}
       WHERE ${conditions.join(' AND ')}
       ORDER BY ${documentListOrder(order)}
       LIMIT 1`,
    )
    .bind(...params)
    .first<DocumentRow>();
  return row ? toDocument(row) : null;
}

export async function listDeletedDocuments(
  db: D1Queryable,
  ownerId: number,
  options: { limit?: number; offset?: number; cursor?: DocumentListCursor | null } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);

  const conditions = ['d.owner_id = ?', 'd.deleted_at IS NOT NULL'];
  const params: unknown[] = [ownerId];
  if (options.cursor) {
    conditions.push('(d.deleted_at, d.id) < (?, ?)');
    params.push(options.cursor.activityAt, options.cursor.id);
  }

  const result = await db
    .prepare(
      `SELECT ${LIST_COLUMNS}
       FROM documents d
       ${DOCUMENT_JOINS}
       WHERE ${conditions.join(' AND ')}
       ORDER BY d.deleted_at DESC, d.id DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(...params, limit + 1, offset)
    .all<DocumentRow>();

  const rows = result.results ?? [];
  const pageRows = rows.slice(0, limit);
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(toSummary),
    nextCursor:
      rows.length > limit && last?.deleted_at
        ? encodeDocumentListCursor({
            pinned: false,
            favorite: false,
            activityAt: last.deleted_at,
            id: last.id,
          })
        : null,
  };
}

export async function countDeletedDocuments(
  db: D1Queryable,
  ownerId: number,
  dayStart: string,
): Promise<{ today: number; earlier: number }> {
  const row = await db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN deleted_at >= ? THEN 1 ELSE 0 END), 0) AS today,
         COALESCE(SUM(CASE WHEN deleted_at < ? THEN 1 ELSE 0 END), 0) AS earlier
       FROM documents
       WHERE owner_id = ? AND deleted_at IS NOT NULL`,
    )
    .bind(dayStart, dayStart, ownerId)
    .first<{ today: number; earlier: number }>();
  return {
    today: Number(row?.today ?? 0),
    earlier: Number(row?.earlier ?? 0),
  };
}

function documentSelect(db: D1Queryable, ownerId: number, id: PublicId): D1PreparedStatement {
  return db
    .prepare(
      `SELECT ${FULL_COLUMNS}
       FROM documents d
       ${DOCUMENT_JOINS}
       WHERE d.public_id = ? AND d.owner_id = ? AND d.deleted_at IS NULL`,
    )
    .bind(id, ownerId);
}

export async function getDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<DocumentRecord | null> {
  const row = await documentSelect(db, ownerId, id).first<DocumentRow>();
  return row ? toDocument(row) : null;
}

/** 同一篇文档短时间内重复打开/刷新不必反复写 last_viewed_at，减少无意义的 D1 行写入。 */
export const RECENT_VIEW_WRITE_INTERVAL_MS = 60_000;

export function shouldRecordRecentView(lastViewedAt: string | null, now = Date.now()): boolean {
  if (!lastViewedAt) return true;
  const viewedAt = Date.parse(lastViewedAt);
  return !Number.isFinite(viewedAt) || now - viewedAt >= RECENT_VIEW_WRITE_INTERVAL_MS;
}

export function markDocumentViewed(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  viewedAt = new Date().toISOString(),
): Promise<D1Result> {
  const viewedAtMs = Date.parse(viewedAt);
  const cutoff = new Date(
    (Number.isFinite(viewedAtMs) ? viewedAtMs : Date.now()) - RECENT_VIEW_WRITE_INTERVAL_MS,
  ).toISOString();
  return db
    .prepare(
      `UPDATE documents
       SET last_viewed_at = ?
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL
         AND (last_viewed_at IS NULL OR last_viewed_at < ?)`,
    )
    .bind(viewedAt, id, ownerId, cutoff)
    .run();
}

export async function listDocumentChildren(
  db: D1Queryable,
  ownerId: number,
  parentId: PublicId,
): Promise<{ items: DocumentSummary[] } | null> {
  const parent = await db
    .prepare(
      `SELECT id FROM documents
       WHERE owner_id = ? AND public_id = ? AND deleted_at IS NULL`,
    )
    .bind(ownerId, parentId)
    .first<{ id: number }>();
  if (!parent) return null;

  const result = await db
    .prepare(
      `SELECT ${LIST_COLUMNS}
       FROM documents d
       ${DOCUMENT_JOINS}
       WHERE d.owner_id = ? AND d.deleted_at IS NULL
         AND d.parent_document_id = ?
       ORDER BY d.is_pinned DESC,
                d.is_favorite DESC,
                d.sort_order ASC,
                d.updated_at DESC,
                d.id DESC`,
    )
    .bind(ownerId, parent.id)
    .all<DocumentRow>();
  return { items: (result.results ?? []).map(toSummary) };
}

export async function listDescendantDocuments(
  db: D1Queryable,
  ownerId: number,
  rootId: PublicId,
): Promise<{ items: DocumentSummary[] } | null> {
  const result = await db
    .prepare(
      `WITH RECURSIVE document_tree(id, depth) AS (
         SELECT id, 0 FROM documents
         WHERE owner_id = ? AND public_id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT child.id, parent.depth + 1
         FROM document_tree parent
         CROSS JOIN documents child INDEXED BY idx_documents_owner_parent_document_updated
           ON child.parent_document_id = parent.id
         WHERE child.owner_id = ? AND child.deleted_at IS NULL
       )
       SELECT ${LIST_COLUMNS}, document_tree.depth AS tree_depth
       FROM document_tree
       CROSS JOIN documents d ON d.id = document_tree.id
       ${DOCUMENT_JOINS}
       WHERE d.owner_id = ? AND d.deleted_at IS NULL
       ORDER BY d.is_pinned DESC,
                d.is_favorite DESC,
                d.sort_order ASC,
                d.updated_at DESC,
                d.id DESC`,
    )
    .bind(ownerId, rootId, ownerId, ownerId)
    .all<DocumentRow & { tree_depth: number }>();

  const rows = result.results ?? [];
  if (rows.length === 0) return null;
  return {
    items: rows.filter((row) => row.tree_depth > 0).map(toSummary),
  };
}

/** 移动到菜单需要全部活跃文档作为可选父节点，不受侧栏分页和展开缓存限制。 */
export async function listDocumentMoveTargets(
  db: D1Queryable,
  ownerId: number,
): Promise<{ items: DocumentSummary[] }> {
  const result = await db
    .prepare(
      `SELECT ${LIST_COLUMNS}
       FROM documents d
       ${DOCUMENT_JOINS}
       WHERE d.owner_id = ? AND d.deleted_at IS NULL
       ORDER BY d.is_pinned DESC,
                d.is_favorite DESC,
                d.sort_order ASC,
                d.updated_at DESC,
                d.id DESC`,
    )
    .bind(ownerId)
    .all<DocumentRow>();
  const rows = result.results ?? [];
  const titlesByDocument = await loadDocumentAncestorTitles(
    db,
    rows.filter((row) => row.parent_document_public_id !== null).map((row) => row.id),
  );
  return { items: rows.map((row) => withAncestorTitles(row, titlesByDocument)) };
}
