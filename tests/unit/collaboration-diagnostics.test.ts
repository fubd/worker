import { describe, expect, test } from 'bun:test';

import { recordCollaborationEvent } from '../../src/worker/db/collaboration-diagnostics';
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
});
