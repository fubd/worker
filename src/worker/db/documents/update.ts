import type { PublicId } from '../../../shared/ids';
import type { DocumentRecord } from '../../../shared/types';
import { captureVersion, captureVersionIfDue, getDocumentVersion } from '../document-versions';
import type { D1Queryable } from '../../types';
import { getVersionSource } from './columns';
import { getDocument } from './queries';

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

export async function updateDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  expectedVersion: number,
  input: UpdateDocumentInput,
): Promise<UpdateDocumentResult> {
  const sets: string[] = [];
  const params: unknown[] = [];

  if (typeof input.title === 'string') {
    sets.push('title = ?');
    params.push(input.title);
  }
  if (input.content) {
    sets.push('content_json = ?');
    params.push(JSON.stringify(input.content));
  }
  if (typeof input.contentHtml === 'string') {
    sets.push('content_html = ?');
    params.push(input.contentHtml);
  }
  if (typeof input.contentText === 'string') {
    sets.push('content_text = ?');
    params.push(input.contentText);
  }

  if (sets.length === 0) {
    const document = await getDocument(db, ownerId, id);
    return document ? { kind: 'updated', document } : { kind: 'not_found' };
  }

  const current = await getVersionSource(db, ownerId, id);
  if (!current) return { kind: 'not_found' };
  if (!input.skipVersionCheck && current.version !== expectedVersion) {
    return { kind: 'conflict', currentVersion: current.version };
  }

  sets.push('version = version + 1');
  if (
    input.content !== undefined ||
    typeof input.contentHtml === 'string' ||
    typeof input.contentText === 'string'
  ) {
    sets.push('content_revision = content_revision + 1');
  }
  sets.push(`updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`);

  const updated = await db
    .prepare(
      `UPDATE documents
       SET ${sets.join(', ')}
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL${
         input.skipVersionCheck ? '' : ' AND version = ?'
       }
       RETURNING public_id`,
    )
    .bind(...params, id, ownerId, ...(input.skipVersionCheck ? [] : [expectedVersion]))
    .first<{ public_id: PublicId }>();

  if (updated) {
    await captureVersionIfDue(db, current);
    const document = await getDocument(db, ownerId, updated.public_id);
    if (document) return { kind: 'updated', document };
  }

  const latest = await db
    .prepare(
      `SELECT version
       FROM documents
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL`,
    )
    .bind(id, ownerId)
    .first<{ version: number }>();

  return latest ? { kind: 'conflict', currentVersion: latest.version } : { kind: 'not_found' };
}

export async function createDocumentCheckpoint(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<number | null> {
  const current = await getVersionSource(db, ownerId, id);
  if (!current) return null;
  await captureVersion(db, current);
  return current.version;
}

export type RestoreDocumentVersionResult =
  | { kind: 'updated'; document: DocumentRecord }
  | { kind: 'not_found' }
  | { kind: 'version_not_found' }
  | { kind: 'conflict'; currentVersion: number };

export async function restoreDocumentVersion(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  version: number,
  expectedVersion: number,
): Promise<RestoreDocumentVersionResult> {
  const current = await getVersionSource(db, ownerId, id);
  if (!current) return { kind: 'not_found' };
  if (current.version !== expectedVersion) {
    return { kind: 'conflict', currentVersion: current.version };
  }

  const snapshot = await getDocumentVersion(db, ownerId, id, version);
  if (!snapshot) return { kind: 'version_not_found' };

  await captureVersion(db, current);

  const restored = await db
    .prepare(
      `UPDATE documents
       SET title = ?,
           content_json = ?,
           content_html = ?,
           content_text = ?,
           version = version + 1,
           content_revision = content_revision + 1,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL AND version = ?
       RETURNING public_id`,
    )
    .bind(
      snapshot.title,
      JSON.stringify(snapshot.content),
      snapshot.contentHtml,
      snapshot.contentText,
      id,
      ownerId,
      expectedVersion,
    )
    .first<{ public_id: PublicId }>();

  if (!restored) {
    const latest = await getVersionSource(db, ownerId, id);
    return latest ? { kind: 'conflict', currentVersion: latest.version } : { kind: 'not_found' };
  }

  const document = await getDocument(db, ownerId, restored.public_id);
  return document ? { kind: 'updated', document } : { kind: 'not_found' };
}
