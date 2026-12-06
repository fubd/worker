import { describe, expect, test } from 'bun:test';

import {
  getCollaborationDiagnostics,
  recordCollaborationEvent,
} from '../../src/worker/db/collaboration-diagnostics';
import type { PublicId } from '../../src/shared/ids';
import type { D1Queryable } from '../../src/worker/types';

describe('collaboration diagnostics', () => {
  test('does not break collaboration when the metrics write fails', async () => {
    const originalError = console.error;
    console.error = () => {};
    const unavailableDb = {
      prepare() {
        throw new Error('D1 unavailable');
      },
      async batch() {
        return [];
      },
    } as unknown as D1Queryable;

    try {
      await expect(
        recordCollaborationEvent(unavailableDb, {
          documentId: 'AbCdEfGhIjKlMnOpQrStUvWx' as PublicId,
          type: 'connection_open',
          userId: 1,
        }),
      ).resolves.toBeUndefined();
    } finally {
      console.error = originalError;
    }
  });

  test('counts abnormal websocket closes and resolves event actors', async () => {
    const db = {
      prepare(sql: string) {
        const statement = {
          bind() {
            return statement;
          },
          async all() {
            if (sql.includes('GROUP BY event_type')) {
              return {
                results: [
                  { event_type: 'connection_close', count: 2 },
                  { event_type: 'projection_failed', count: 1 },
                ],
              };
            }
            if (sql.includes('FROM collaboration_events e')) {
              return {
                results: [
                  {
                    id: 1,
                    event_type: 'connection_close',
                    user_id: 7,
                    actor_name: '林舟',
                    actor_username: 'linzhou',
                    details_json: JSON.stringify({
                      code: 1006,
                      clean: false,
                      reason: 'network disconnected',
                    }),
                    created_at: '2026-12-06T03:00:00.000Z',
                  },
                ],
              };
            }
            return { results: [] };
          },
          async first() {
            if (sql.includes('json_extract')) return { count: 2 };
            return null;
          },
        };
        return statement;
      },
      async batch() {
        return [];
      },
    } as unknown as D1Queryable;

    const diagnostics = await getCollaborationDiagnostics(
      db,
      'AbCdEfGhIjKlMnOpQrStUvWx' as PublicId,
      24,
    );

    expect(diagnostics.summary.failures).toBe(3);
    expect(diagnostics.events[0]).toMatchObject({
      actor: 'user',
      actorName: '林舟',
      actorUsername: 'linzhou',
      type: 'connection_close',
    });
  });
});
