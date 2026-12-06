import { describe, expect, spyOn, test } from 'bun:test';

import { createPublicId } from '../../src/worker/db/public-ids';
import { processTask } from '../../src/worker/queues/consumer';
import { enqueueOrRun } from '../../src/worker/queues/dispatch';
import { parseTaskJob } from '../../src/worker/queues/tasks';
import type { Env } from '../../src/worker/types';

describe('queue tasks', () => {
  test('sends a typed job to the queue', async () => {
    const sent: unknown[] = [];
    let fallbackRan = false;
    const env = {
      TASKS_QUEUE: {
        send: async (body: unknown) => {
          sent.push(body);
        },
      },
    } as unknown as Pick<Env, 'TASKS_QUEUE'>;

    await enqueueOrRun(
      env,
      {
        kind: 'cleanup.attachments',
        objectKeys: ['documents/1/a'],
      },
      async () => {
        fallbackRan = true;
      },
    );

    expect(sent).toHaveLength(1);
    expect(parseTaskJob(sent[0])).toMatchObject({
      kind: 'cleanup.attachments',
      objectKeys: ['documents/1/a'],
    });
    expect(fallbackRan).toBe(false);
  });

  test('runs the fallback when queue delivery fails', async () => {
    const errorLog = spyOn(console, 'error').mockImplementation(() => {});
    const env = {
      TASKS_QUEUE: {
        send: async () => {
          throw new Error('queue unavailable');
        },
      },
    } as unknown as Pick<Env, 'TASKS_QUEUE'>;
    let fallbackJob: unknown = null;

    try {
      await enqueueOrRun(
        env,
        {
          kind: 'index.recent',
          ownerId: 1,
          documentId: createPublicId(),
          viewedAt: new Date().toISOString(),
        },
        async (job) => {
          fallbackJob = job;
        },
      );

      expect(fallbackJob).toMatchObject({ kind: 'index.recent', ownerId: 1 });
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
