import { createSessionToken, hashSessionToken } from '../auth/session';
import type { PublicId } from '../../shared/ids';
import type { D1Queryable } from '../types';

export const COLLABORATION_TICKET_TTL_SECONDS = 90;

export interface CollaborationTicketRecord {
  documentId: number;
  userId: number;
  role: 'owner' | 'editor';
  expiresAt: string;
}

export interface IssuedCollaborationTicket {
  token: string;
  expiresAt: string;
}

export function collaborationTicketExpiresAt(
  now = Date.now(),
  ttlSeconds = COLLABORATION_TICKET_TTL_SECONDS,
): string {
  return new Date(now + ttlSeconds * 1000).toISOString();
}

export async function issueCollaborationTicket(
  db: D1Queryable,
  record: CollaborationTicketRecord,
): Promise<IssuedCollaborationTicket> {
  const token = createSessionToken();
  const tokenHash = await hashSessionToken(token);

  await db
    .prepare(
      `INSERT INTO collaboration_tickets
         (token_hash, document_id, user_id, role, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(tokenHash, record.documentId, record.userId, record.role, record.expiresAt)
    .run();

  return { token, expiresAt: record.expiresAt };
}

interface ConsumedTicketRow {
  document_id: number;
  user_id: number;
  role: string;
  expires_at: string;
}

export interface ConsumedCollaborationTicket {
  documentId: number;
  userId: number;
  role: 'owner' | 'editor';
  expiresAt: string;
}

export async function consumeCollaborationTicket(
  db: D1Queryable,
  token: string,
  documentPublicId: PublicId,
): Promise<ConsumedCollaborationTicket | null> {
  const tokenHash = await hashSessionToken(token);
  const row = await db
    .prepare(
      `DELETE FROM collaboration_tickets
       WHERE token_hash = ?
         AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         AND document_id = (
           SELECT id FROM documents
           WHERE public_id = ? AND deleted_at IS NULL
         )
       RETURNING document_id, user_id, role, expires_at`,
    )
    .bind(tokenHash, documentPublicId)
    .first<ConsumedTicketRow>();

  if (!row || (row.role !== 'owner' && row.role !== 'editor')) return null;
  return {
    documentId: row.document_id,
    userId: row.user_id,
    role: row.role,
    expiresAt: row.expires_at,
  };
}
