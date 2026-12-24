import { describe, expect, spyOn, test } from 'bun:test';

import { createPublicId } from '../../src/worker/db/public-ids';
import { processTask } from '../../src/worker/queues/consumer';
import { enqueueOrRun } from '../../src/worker/queues/dispatch';
import { parseTaskJob } from '../../src/worker/queues/tasks';
import type { Env } from '../../src/worker/types';

describe('queue tasks', () => {
  test('sends a typed job to the queue', async () => {
    const sent: unknown[] = [];
    const env = {
      TASKS_QUEUE: {
        send: async (body: unknown) => {
          sent.push(body);
        },
      },
    } as unknown as Env;

    await enqueueOrRun(env, {
      kind: 'cleanup.attachments',
      objectKeys: ['documents/1/a'],
    });

    expect(sent).toHaveLength(1);
    expect(parseTaskJob(sent[0])).toMatchObject({
      kind: 'cleanup.attachments',
      objectKeys: ['documents/1/a'],
    });
  });

  test('runs lightweight tasks directly without consuming queue operations', async () => {
    let markedViewed = false;
    let queueCalls = 0;
    const env = {
      TASKS_QUEUE: {
        send: async () => {
          queueCalls += 1;
        },
      },
      DB: {
        prepare: () => ({
          bind: () => ({
            run: async () => {
              markedViewed = true;
              return {};
            },
          }),
        }),
      },
    } as unknown as Env;

    await enqueueOrRun(env, {
      kind: 'index.recent',
      ownerId: 1,
      documentId: createPublicId(),
      viewedAt: new Date().toISOString(),
    });

    expect(markedViewed).toBe(true);
    expect(queueCalls).toBe(0);
  });

  test('runs attachment cleanup when queue delivery fails', async () => {
    const errorLog = spyOn(console, 'error').mockImplementation(() => {});
    const deleted: string[][] = [];
    const env = {
      TASKS_QUEUE: {
        send: async () => {
          throw new Error('queue unavailable');
        },
      },
      ATTACHMENTS: {
        delete: async (keys: string[]) => {
          deleted.push(keys);
        },
      },
    } as unknown as Env;

    try {
      await enqueueOrRun(env, {
        kind: 'cleanup.attachments',
        objectKeys: ['documents/1/a'],
      });

      expect(deleted).toEqual([['documents/1/a']]);
    } finally {
      errorLog.mockRestore();
    }
  });

  test('rejects malformed queue messages', () => {
    expect(() => parseTaskJob({ kind: 'unknown' })).toThrow();
  });

  test('chunks attachment cleanup into R2-safe batches', async () => {
    const deleted: number[] = [];
    const objectKeys = Array.from({ length: 1_001 }, (_, index) => `documents/1/${index}`);
    const env = {
      ATTACHMENTS: {
        delete: async (keys: string[]) => {
          deleted.push(keys.length);
        },
      },
    } as unknown as Env;

    await processTask(env, {
      kind: 'cleanup.attachments',
      eventId: createPublicId(),
      objectKeys,
    });

    expect(deleted).toEqual([500, 500, 1]);
  });
});
