import type { D1Queryable, DocumentRecord, SharedDocument } from '../../types';
import type { PublicId } from '../../../shared/ids';
import { createPublicId } from '../public-ids';
import { toIso } from './columns';
import { getDocument } from './queries';

export async function setDocumentSharing(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  shared: boolean,
): Promise<DocumentRecord | null> {
  const shareId = shared ? createPublicId() : null;
  const updated = await db
    .prepare(
      `UPDATE documents
       SET share_id = CASE
             WHEN ? = 1 THEN COALESCE(share_id, ?)
             ELSE NULL
           END,
           shared_at = CASE
             WHEN ? = 1 THEN COALESCE(shared_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             ELSE NULL
           END
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL
       RETURNING public_id`,
    )
    .bind(shared ? 1 : 0, shareId, shared ? 1 : 0, id, ownerId)
    .first<{ public_id: PublicId }>();

  return updated ? getDocument(db, ownerId, updated.public_id) : null;
}

export async function setDocumentPinned(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  pinned: boolean,
): Promise<DocumentRecord | null> {
  const updated = await db
    .prepare(
      `UPDATE documents
       SET is_pinned = ?
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL
       RETURNING public_id`,
    )
    .bind(pinned ? 1 : 0, id, ownerId)
    .first<{ public_id: PublicId }>();

  return updated ? getDocument(db, ownerId, updated.public_id) : null;
}

export async function getSharedDocument(
  db: D1Queryable,
  shareId: PublicId,
): Promise<SharedDocument | null> {
  const row = await db
    .prepare(
      `SELECT title, content_html, content_text, updated_at
       FROM documents
       WHERE share_id = ? AND deleted_at IS NULL`,
    )
    .bind(shareId)
    .first<{
      title: string;
      content_html: string;
      content_text: string;
      updated_at: string;
    }>();

  if (!row) return null;
  return {
    title: row.title,
    contentHtml: row.content_html,
    contentText: row.content_text,
    updatedAt: toIso(row.updated_at),
  };
}

export interface UpdateDocumentInput {
  title?: string;
  content?: Record<string, unknown>;
  contentHtml?: string;
  contentText?: string;
  skipVersionCheck?: boolean;
}

export type UpdateDocumentResult =
  | { kind: 'updated'; document: DocumentRecord }
  | { kind: 'not_found' }
  | { kind: 'conflict'; currentVersion: number };
