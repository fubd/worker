import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import {
  COLLABORATION_TICKET_TTL_SECONDS,
  collaborationTicketExpiresAt,
  consumeCollaborationTicket,
  issueCollaborationTicket,
} from '../../src/worker/db/collaboration-tickets';
import type { D1Queryable } from '../../src/worker/types';

const DOCUMENT_ID = 'VkErq0SWezxelboOgIQq80kt' as PublicId;

describe('collaboration tickets', () => {
  test('uses a short fixed lifetime', () => {
    const now = Date.parse('2026-12-05T10:00:00.000Z');
    expect(COLLABORATION_TICKET_TTL_SECONDS).toBe(90);
    expect(collaborationTicketExpiresAt(now)).toBe('2026-12-05T10:01:30.000Z');
  });

  test('stores only a hash of the issued ticket', async () => {
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          run: async () => {
            statements.push({ sql, values });
            return { success: true };
          },
        }),
      }),
    } as unknown as D1Queryable;

    const expiresAt = '2026-12-05T10:01:30.000Z';
    const ticket = await issueCollaborationTicket(db, {
      documentId: 12,
      userId: 7,
      role: 'editor',
      expiresAt,
    });

    expect(ticket.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(ticket.expiresAt).toBe(expiresAt);
    expect(statements).toHaveLength(1);
    expect(statements[0]?.sql).toContain('INSERT INTO collaboration_tickets');
    expect(statements[0]?.values).toEqual([
      expect.not.stringContaining(ticket.token),
      12,
      7,
      'editor',
      expiresAt,
    ]);
  });

  test('consumes a ticket for the requested document', async () => {
    const calls: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          first: async () => {
            calls.push([sql, ...values]);
            return {
              document_id: 12,
              user_id: 7,
              role: 'editor',
              expires_at: '2026-12-05T10:01:30.000Z',
            };
          },
        }),
      }),
    } as unknown as D1Queryable;

    const ticket = await consumeCollaborationTicket(db, 'ticket-token', DOCUMENT_ID);

    expect(ticket).toEqual({
      documentId: 12,
      userId: 7,
      role: 'editor',
      expiresAt: '2026-12-05T10:01:30.000Z',
    });
    expect(String(calls[0]?.[0])).toContain('DELETE FROM collaboration_tickets');
    expect(calls[0]?.at(-1)).toBe(DOCUMENT_ID);
  });

  test('rejects a consumed ticket with an invalid role', async () => {
    const db = {
      prepare: () => ({
        bind: () => ({
          first: async () => ({
            document_id: 12,
            user_id: 7,
            role: 'viewer',
            expires_at: '2026-12-05T10:01:30.000Z',
          }),
        }),
      }),
    } as unknown as D1Queryable;

    expect(await consumeCollaborationTicket(db, 'ticket-token', DOCUMENT_ID)).toBeNull();
  });
});
