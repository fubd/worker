import type { PublicId } from '../../shared/ids';
import type { D1Queryable } from '../types';
import { captureVersionIfDue } from './document-versions';
import { getVersionSource } from './documents/columns';
import type { ProjectedCollaborationContent } from '../collaboration/projection';

interface ProjectionTarget {
  id: number;
  owner_id: number;
  content_hash: string | null;
}

export type ProjectionResult = 'updated' | 'unchanged' | 'missing';

export async function projectCollaborationContent(
  db: D1Queryable,
  publicId: PublicId,
  projection: ProjectedCollaborationContent,
): Promise<ProjectionResult> {
  const target = await db
    .prepare(
      `SELECT d.id, d.owner_id, p.content_hash
       FROM documents d
       LEFT JOIN document_collaboration_projections p ON p.document_id = d.id
       WHERE d.public_id = ? AND d.deleted_at IS NULL`,
    )
    .bind(publicId)
    .first<ProjectionTarget>();
  if (!target) return 'missing';
  if (target.content_hash === projection.contentHash) return 'unchanged';

  await db.batch([
    db
      .prepare(
        `UPDATE documents
         SET content_json = ?,
             content_html = ?,
             content_text = ?,
             version = version + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND deleted_at IS NULL`,
      )
      .bind(projection.contentJson, projection.contentHtml, projection.contentText, target.id),
    db
      .prepare(
        `INSERT INTO document_collaboration_projections (
           document_id, content_hash, projected_version, projected_at
         )
         SELECT id, ?, version, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         FROM documents
         WHERE id = ? AND deleted_at IS NULL
         ON CONFLICT(document_id) DO UPDATE SET
           content_hash = excluded.content_hash,
           projected_version = excluded.projected_version,
           projected_at = excluded.projected_at`,
      )
      .bind(projection.contentHash, target.id),
  ]);

  const current = await getVersionSource(db, target.owner_id, publicId);
  if (current) await captureVersionIfDue(db, current);
  return 'updated';
}
