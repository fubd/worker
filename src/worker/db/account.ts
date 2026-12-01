import { USER_ATTACHMENT_BYTES_LIMIT, USER_DOCUMENT_LIMIT } from '../../shared/limits';
import type { AccountUsage } from '../../shared/types';
import type { D1Queryable } from '../types';

interface DocumentUsageRow {
  active: number;
  trash: number;
}

interface AttachmentUsageRow {
  count: number;
  bytes: number;
}

export async function getAccountUsage(db: D1Queryable, ownerId: number): Promise<AccountUsage> {
  const [documentRow, attachmentRow] = await Promise.all([
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END), 0) AS active,
           COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS trash
         FROM documents
         WHERE owner_id = ?`,
      )
      .bind(ownerId)
      .first<DocumentUsageRow>(),
    db
      .prepare(
        `SELECT
           COUNT(*) AS count,
           COALESCE(SUM(size), 0) AS bytes
         FROM document_attachments
         WHERE owner_id = ?`,
      )
      .bind(ownerId)
      .first<AttachmentUsageRow>(),
  ]);

  return {
    documents: {
      active: Number(documentRow?.active ?? 0),
      trash: Number(documentRow?.trash ?? 0),
      limit: USER_DOCUMENT_LIMIT,
    },
    attachments: {
      count: Number(attachmentRow?.count ?? 0),
      bytes: Number(attachmentRow?.bytes ?? 0),
      limitBytes: USER_ATTACHMENT_BYTES_LIMIT,
    },
  };
}
