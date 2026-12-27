import type { PublicId } from '../../shared/ids';
import type { D1Queryable } from '../types';
import { captureVersionIfDue } from './document-versions';
import { getVersionSource } from './documents/columns';
import type { ProjectedCollaborationContent } from '../collaboration/projection';

interface ProjectionTarget {
  id: number;
  owner_id: number;
  content_revision: number;
  content_hash: string | null;
}

type ProjectionResult =
  | { kind: 'updated'; contentRevision: number }
  | { kind: 'unchanged'; contentRevision: number }
  | { kind: 'missing' }
  | { kind: 'conflict'; contentRevision: number };

export async function recordCollaborationProjectionBaseline(
  db: D1Queryable,
  publicId: PublicId,
  projection: ProjectedCollaborationContent,
  expectedContentRevision: number,
): Promise<boolean> {
  const recorded = await db
    .prepare(
      `INSERT INTO document_collaboration_projections (
         document_id, content_hash, projected_version, projected_at
       )
       SELECT id, ?, version, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       FROM documents
       WHERE public_id = ? AND content_revision = ? AND deleted_at IS NULL
       ON CONFLICT(document_id) DO UPDATE SET
         content_hash = excluded.content_hash,
         projected_version = excluded.projected_version,
         projected_at = excluded.projected_at`,
    )
    .bind(projection.contentHash, publicId, expectedContentRevision)
    .run();
  return (recorded.meta.changes ?? 0) > 0;
}

export async function projectCollaborationContent(
  db: D1Queryable,
  publicId: PublicId,
  projection: ProjectedCollaborationContent,
  expectedContentRevision: number,
): Promise<ProjectionResult> {
  const target = await db
    .prepare(
      `SELECT d.id, d.owner_id, d.content_revision, p.content_hash
       FROM documents d
       LEFT JOIN document_collaboration_projections p ON p.document_id = d.id
       WHERE d.public_id = ? AND d.deleted_at IS NULL`,
    )
    .bind(publicId)
    .first<ProjectionTarget>();
  if (!target) return { kind: 'missing' };
  if (target.content_hash === projection.contentHash) {
    return { kind: 'unchanged', contentRevision: target.content_revision };
  }
  if (target.content_revision !== expectedContentRevision) {
    return { kind: 'conflict', contentRevision: target.content_revision };
  }

  const updated = await db
    .prepare(
      `UPDATE documents
       SET content_json = ?,
           content_html = ?,
           content_text = ?,
           version = version + 1,
           content_revision = content_revision + 1,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ? AND deleted_at IS NULL AND content_revision = ?`,
    )
    .bind(
      projection.contentJson,
      projection.contentHtml,
      projection.contentText,
      target.id,
      expectedContentRevision,
    )
    .run();

  if ((updated.meta.changes ?? 0) === 0) {
    const latest = await db
      .prepare(
        `SELECT content_revision
         FROM documents
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(target.id)
      .first<{ content_revision: number }>();
    return latest
      ? { kind: 'conflict', contentRevision: latest.content_revision }
      : { kind: 'missing' };
  }

  // 只有本次正文更新成功后，才把投影记录推进到新修订号；避免并发写入污染 content_hash。
  const projected = await db
    .prepare(
      `INSERT INTO document_collaboration_projections (
         document_id, content_hash, projected_version, projected_at
       )
       SELECT id, ?, version, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       FROM documents
       WHERE id = ? AND deleted_at IS NULL AND content_revision = ?
       ON CONFLICT(document_id) DO UPDATE SET
         content_hash = excluded.content_hash,
         projected_version = excluded.projected_version,
         projected_at = excluded.projected_at`,
    )
    .bind(projection.contentHash, target.id, expectedContentRevision + 1)
    .run();
  if ((projected.meta.changes ?? 0) === 0) {
    const latest = await db
      .prepare(
        `SELECT content_revision
         FROM documents
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(target.id)
      .first<{ content_revision: number }>();
    return latest
      ? { kind: 'conflict', contentRevision: latest.content_revision }
      : { kind: 'missing' };
  }

  const current = await getVersionSource(db, target.owner_id, publicId);
  if (current) await captureVersionIfDue(db, current);
  return {
    kind: 'updated',
    contentRevision: current?.content_revision ?? expectedContentRevision + 1,
  };
}
