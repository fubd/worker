import { createPublicId } from '../db/public-ids';
import type { Env } from '../types';
import type { TaskJob, TaskPayload } from './tasks';

type QueueEnv = Pick<Env, 'ENVIRONMENT' | 'TASKS_QUEUE'>;

export async function enqueueOrRun(
  env: QueueEnv,
  payload: TaskPayload,
  fallback: (job: TaskJob) => Promise<void>,
): Promise<void> {
  const job = { ...payload, eventId: createPublicId() } as TaskJob;
  // 本地 Wrangler 的 Queue 消费时序不稳定，开发与 E2E 保持同步执行。
  if ((env.ENVIRONMENT as string) === 'development') {
    await fallback(job);
    return;
  }
  const queue = env.TASKS_QUEUE as Queue | undefined;
  if (!queue) {
    await fallback(job);
    return;
  }

  try {
    await queue.send(job, { contentType: 'json' });
  } catch (error) {
    console.error(`[tasks] queue send failed (${job.kind}, ${job.eventId})`, error);
    await fallback(job);
  }
}
