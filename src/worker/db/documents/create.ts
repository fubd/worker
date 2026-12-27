import type { DocumentImportInput, DocumentRecord } from '../../../shared/types';
import type { D1Queryable } from '../../types';
import type { PublicId } from '../../../shared/ids';
import { USER_DOCUMENT_LIMIT } from '../../../shared/limits';
import { createPublicId } from '../public-ids';
import { DocumentQuotaExceededError } from '../../quota';
import { EMPTY_CONTENT_JSON } from './columns';
import { getDocument } from './queries';

export async function createDocument(
  db: D1Queryable,
  ownerId: number,
  title: string,
  parentId: PublicId | null = null,
): Promise<DocumentRecord> {
  const publicId = createPublicId();
  const inserted = await db
    .prepare(
      `INSERT INTO documents (
         public_id, owner_id, parent_document_id,
         title, content_json, content_html, content_text, sort_order,
         created_at, updated_at
       )
       SELECT ?, ?, (
           SELECT id FROM documents
           WHERE owner_id = ? AND public_id = ? AND deleted_at IS NULL
         ), ?, ?, '<p></p>', '',
         COALESCE((
           SELECT MIN(sort_order) - 1024
           FROM documents
           WHERE owner_id = ?
         ), 1024),
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE (SELECT COUNT(*) FROM documents WHERE owner_id = ?) < ?`,
    )
    .bind(
      publicId,
      ownerId,
      ownerId,
      parentId,
      title,
      EMPTY_CONTENT_JSON,
      ownerId,
      ownerId,
      USER_DOCUMENT_LIMIT,
    )
    .run();
  if ((inserted.meta.changes ?? 0) === 0) throw new DocumentQuotaExceededError();

  const document = await getDocument(db, ownerId, publicId);
  if (!document) {
    throw new Error('Failed to create document');
  }

  return document;
}

export async function createImportedDocument(
  db: D1Queryable,
  ownerId: number,
  input: DocumentImportInput,
): Promise<DocumentRecord> {
  const publicId = createPublicId();
  const inserted = await db
    .prepare(
      `INSERT INTO documents (
         public_id, owner_id, parent_document_id, title,
         content_json, content_html, content_text, sort_order,
         created_at, updated_at
       )
       SELECT ?, ?, (
           SELECT id FROM documents
           WHERE owner_id = ? AND public_id = ? AND deleted_at IS NULL
         ), ?, ?, ?, ?,
         COALESCE((
           SELECT MIN(sort_order) - 1024
           FROM documents
           WHERE owner_id = ?
         ), 1024),
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE (SELECT COUNT(*) FROM documents WHERE owner_id = ?) < ?`,
    )
    .bind(
      publicId,
      ownerId,
      ownerId,
      input.parentId ?? null,
      input.title,
      JSON.stringify(input.content),
      input.contentHtml,
      input.contentText,
      ownerId,
      ownerId,
      USER_DOCUMENT_LIMIT,
    )
    .run();
  if ((inserted.meta.changes ?? 0) === 0) throw new DocumentQuotaExceededError();

  const document = await getDocument(db, ownerId, publicId);
  if (!document) {
    throw new Error('Failed to create imported document');
  }
  return document;
}

export async function duplicateDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<DocumentRecord | null> {
  const source = await getDocument(db, ownerId, id);
  if (!source) return null;

  const suffix = ' 副本';
  const title = `${source.title.slice(0, 30 - suffix.length).trimEnd()}${suffix}`;
  const publicId = createPublicId();
  const inserted = await db
    .prepare(
      `INSERT INTO documents (
         public_id, owner_id, parent_document_id, title,
         content_json, content_html, content_text, sort_order,
         created_at, updated_at
       )
       SELECT
         ?,
         source.owner_id,
         source.parent_document_id,
         ?,
         source.content_json,
         source.content_html,
         source.content_text,
         COALESCE((
           SELECT MIN(existing.sort_order) - 1024
           FROM documents existing
           WHERE existing.owner_id = source.owner_id
         ), 1024),
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       FROM documents source
       WHERE source.public_id = ? AND source.owner_id = ? AND source.deleted_at IS NULL
         AND (
           SELECT COUNT(*)
           FROM documents existing
           WHERE existing.owner_id = source.owner_id
         ) < ?`,
    )
    .bind(publicId, title, id, ownerId, USER_DOCUMENT_LIMIT)
    .run();
  if ((inserted.meta.changes ?? 0) === 0) {
    if (await getDocument(db, ownerId, id)) throw new DocumentQuotaExceededError();
    return null;
  }

  return getDocument(db, ownerId, publicId);
}
