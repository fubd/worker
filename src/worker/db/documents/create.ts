import type { DocumentImportInput, DocumentRecord } from '../../../shared/types';
import type { D1Queryable } from '../../types';
import type { PublicId } from '../../../shared/ids';
import { createPublicId } from '../public-ids';
import { EMPTY_CONTENT_JSON } from './columns';
import { getDocument } from './queries';

export async function createDocument(
  db: D1Queryable,
  ownerId: number,
  title: string,
  folderId: PublicId | null = null,
  parentId: PublicId | null = null,
): Promise<DocumentRecord> {
  const publicId = createPublicId();
  await db
    .prepare(
      `INSERT INTO documents (
         public_id, owner_id, folder_id, parent_document_id,
         title, content_json, content_html, content_text, sort_order
       )
       VALUES (
         ?, ?, (
           SELECT id FROM folders WHERE owner_id = ? AND public_id = ?
         ), (
           SELECT id FROM documents
           WHERE owner_id = ? AND public_id = ? AND deleted_at IS NULL
         ), ?, ?, '<p></p>', '',
         COALESCE((
           SELECT MAX(sort_order) + 1024
           FROM documents
           WHERE owner_id = ? AND deleted_at IS NULL
         ), 1024)
       )`,
    )
    .bind(
      publicId,
      ownerId,
      ownerId,
      folderId,
      ownerId,
      parentId,
      title,
      EMPTY_CONTENT_JSON,
      ownerId,
    )
    .run();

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
  await db
    .prepare(
      `INSERT INTO documents (
         public_id, owner_id, folder_id, title,
         content_json, content_html, content_text, sort_order
       )
       VALUES (
         ?, ?, (
           SELECT id FROM folders WHERE owner_id = ? AND public_id = ?
         ), ?, ?, ?, ?,
         COALESCE((
           SELECT MAX(sort_order) + 1024
           FROM documents
           WHERE owner_id = ? AND deleted_at IS NULL
         ), 1024)
       )`,
    )
    .bind(
      publicId,
      ownerId,
      ownerId,
      input.folderId,
      input.title,
      JSON.stringify(input.content),
      input.contentHtml,
      input.contentText,
      ownerId,
    )
    .run();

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
  await db
    .prepare(
      `INSERT INTO documents (
         public_id, owner_id, folder_id, title,
         content_json, content_html, content_text, sort_order
       )
       SELECT
         ?,
         source.owner_id,
         source.folder_id,
         ?,
         source.content_json,
         source.content_html,
         source.content_text,
         COALESCE((
           SELECT MAX(existing.sort_order) + 1024
           FROM documents existing
           WHERE existing.owner_id = source.owner_id
             AND existing.deleted_at IS NULL
         ), 1024)
       FROM documents source
       WHERE source.public_id = ? AND source.owner_id = ? AND source.deleted_at IS NULL`,
    )
    .bind(publicId, title, id, ownerId)
    .run();

  return getDocument(db, ownerId, publicId);
}
