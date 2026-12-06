import type { PublicId } from '../../shared/ids';
import type {
  CollaborationDiagnosticEvent,
  CollaborationDiagnostics,
  CollaborationEventType,
} from '../../shared/types';
import type { D1Queryable } from '../types';
import { toIso } from './documents/columns';

interface EventRow {
  id: number;
  event_type: CollaborationEventType;
  user_id: number | null;
  actor_name: string | null;
  actor_username: string | null;
  details_json: string;
  created_at: string;
}

function parseDetails(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function recordCollaborationEvent(
  db: D1Queryable,
  input: {
    documentId: PublicId;
    userId?: number | null;
    type: CollaborationEventType;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO collaboration_events
           (document_public_id, user_id, event_type, details_json)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(input.documentId, input.userId ?? null, input.type, JSON.stringify(input.details ?? {}))
      .run();
  } catch (error) {
    // 诊断写入不能影响实时协作主链路。
    console.error(`[collaboration] failed to record ${input.type}:`, error);
  }
}

export async function getCollaborationDiagnostics(
  db: D1Queryable,
  documentId: PublicId,
  windowHours: number,
): Promise<CollaborationDiagnostics> {
  const since = new Date(Date.now() - windowHours * 3_600_000).toISOString();
  const [counts, abnormalCloses, recent, projection] = await Promise.all([
    db
      .prepare(
        `SELECT event_type, COUNT(*) AS count
         FROM collaboration_events
         WHERE document_public_id = ? AND created_at >= ?
         GROUP BY event_type`,
      )
      .bind(documentId, since)
      .all<{ event_type: CollaborationEventType; count: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM collaboration_events
         WHERE document_public_id = ?
           AND created_at >= ?
           AND event_type = 'connection_close'
           AND (
             json_extract(details_json, '$.clean') = 0
             OR json_extract(details_json, '$.code') = 1006
           )`,
      )
      .bind(documentId, since)
      .first<{ count: number }>(),
    db
      .prepare(
        `SELECT
           e.id,
           e.event_type,
           e.user_id,
           u.display_name AS actor_name,
           u.username AS actor_username,
           e.details_json,
           e.created_at
         FROM collaboration_events e
         LEFT JOIN users u ON u.id = e.user_id
         WHERE e.document_public_id = ? AND e.created_at >= ?
         ORDER BY e.created_at DESC, e.id DESC
         LIMIT 50`,
      )
      .bind(documentId, since)
      .all<EventRow>(),
    db
      .prepare(
        `SELECT p.content_hash, p.projected_version, p.projected_at
         FROM documents d
         JOIN document_collaboration_projections p ON p.document_id = d.id
         WHERE d.public_id = ? AND d.deleted_at IS NULL`,
      )
      .bind(documentId)
      .first<{
        content_hash: string;
        projected_version: number;
        projected_at: string;
      }>(),
  ]);

  const byType = new Map(
    (counts.results ?? []).map((row) => [row.event_type, Number(row.count ?? 0)]),
  );
  const events: CollaborationDiagnosticEvent[] = (recent.results ?? []).map((row) => ({
    id: row.id,
    type: row.event_type,
    actor: row.user_id ? 'user' : 'system',
    actorName: row.actor_name,
    actorUsername: row.actor_username,
    details: parseDetails(row.details_json),
    createdAt: toIso(row.created_at),
  }));
  return {
    documentId,
    windowHours,
    summary: {
      ticketIssued: byType.get('ticket_issued') ?? 0,
      ticketRejected: byType.get('ticket_rejected') ?? 0,
      connectionOpens: byType.get('connection_open') ?? 0,
      connectionCloses: byType.get('connection_close') ?? 0,
      accessRevoked: byType.get('access_revoked') ?? 0,
      failures:
        (byType.get('access_check_failed') ?? 0) +
        (byType.get('projection_failed') ?? 0) +
        (byType.get('snapshot_incomplete') ?? 0) +
        (byType.get('seed_failed') ?? 0) +
        Number(abnormalCloses?.count ?? 0),
    },
    projection: projection
      ? {
          contentHash: projection.content_hash,
          projectedVersion: Number(projection.projected_version),
          projectedAt: toIso(projection.projected_at),
        }
      : null,
    events,
  };
}
