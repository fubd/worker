import type { PublicId } from '../../../shared/ids';
import type { D1Queryable, DocumentRecord, DocumentRow, DocumentSummary } from '../../types';

export const LIST_COLUMNS = `
  d.id, d.public_id, d.owner_id, d.title, substr(d.content_text, 1, 140) AS content_text,
  d.folder_id, f.public_id AS folder_public_id,
  d.parent_document_id, parent.public_id AS parent_document_public_id,
  (SELECT COUNT(id) FROM documents child
   WHERE child.owner_id = d.owner_id
     AND child.parent_document_id = d.id
     AND child.deleted_at IS NULL) AS child_count,
  d.is_favorite, d.is_pinned, d.sort_order, d.last_viewed_at, d.share_id, d.shared_at,
  d.version, d.created_at, d.updated_at, d.deleted_at
`;

export const FULL_COLUMNS = `
  d.id, d.public_id, d.owner_id, d.title, d.content_json, d.content_html, d.content_text,
  d.folder_id, f.public_id AS folder_public_id,
  d.parent_document_id, parent.public_id AS parent_document_public_id,
  (SELECT COUNT(id) FROM documents child
   WHERE child.owner_id = d.owner_id
     AND child.parent_document_id = d.id
     AND child.deleted_at IS NULL) AS child_count,
  d.is_favorite, d.is_pinned, d.sort_order, d.last_viewed_at, d.share_id, d.shared_at,
  d.version, d.created_at, d.updated_at, d.deleted_at
`;

export const EMPTY_CONTENT_JSON = JSON.stringify({
  type: 'doc',
  content: [{ type: 'paragraph' }],
});

export interface VersionSourceRow {
  id: number;
  owner_id: number;
  version: number;
  title: string;
  content_json: string;
  content_html: string;
  content_text: string;
  created_at: string;
  updated_at: string;
}

export function toIso(value: string): string {
  if (value.includes('T')) return value;
  return /\.\d{3}$/.test(value) ? `${value.replace(' ', 'T')}Z` : `${value.replace(' ', 'T')}.000Z`;
}

export function parseContent(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function toSummary(row: DocumentRow): DocumentSummary {
  return {
    id: row.public_id,
    title: row.title,
    excerpt: row.content_text.trim(),
    folderId: row.folder_public_id,
    parentId: row.parent_document_public_id,
    childCount: Number(row.child_count ?? 0),
    favorite: row.is_favorite === 1,
    pinned: row.is_pinned === 1,
    lastViewedAt: row.last_viewed_at ? toIso(row.last_viewed_at) : null,
    shareId: row.share_id,
    sharedAt: row.shared_at ? toIso(row.shared_at) : null,
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    deletedAt: row.deleted_at ? toIso(row.deleted_at) : null,
  };
}

export function toDocument(row: DocumentRow): DocumentRecord {
  return {
    ...toSummary(row),
    content: parseContent(row.content_json),
    contentHtml: row.content_html,
    contentText: row.content_text,
  };
}

export const DOCUMENT_JOINS = `
  LEFT JOIN folders f
    ON f.id = d.folder_id
   AND f.owner_id = d.owner_id
  LEFT JOIN documents parent
    ON parent.id = d.parent_document_id
   AND parent.owner_id = d.owner_id
   AND parent.deleted_at IS NULL
`;

export async function getVersionSource(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<VersionSourceRow | null> {
  return db
    .prepare(
      `SELECT
         id, owner_id, version, title,
         content_json, content_html, content_text, created_at, updated_at
       FROM documents
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL`,
    )
    .bind(id, ownerId)
    .first<VersionSourceRow>();
}
