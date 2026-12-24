import { createPublicId } from '../db/public-ids';
import type { Env } from '../types';
import { processTask } from './consumer';
import type { TaskJob, TaskPayload } from './tasks';

export async function enqueueOrRun(env: Env, payload: TaskPayload): Promise<void> {
  const job = { ...payload, eventId: createPublicId() } as TaskJob;
  // 本地 Wrangler 的 Queue 消费时序不稳定，开发与 E2E 保持同步执行。
  // 仅大对象清理值得进队列；最近浏览、导入完成和通知都是轻量 D1 写入，
  // 直接交给 waitUntil 执行，避免每次打开工作区或文档都消耗 Queues 日额度。
  if ((env.ENVIRONMENT as string) === 'development' || job.kind !== 'cleanup.attachments') {
    await processTask(env, job);
    return;
  }
  const queue = env.TASKS_QUEUE as Queue | undefined;
  if (!queue) {
    await processTask(env, job);
    return;
  }

  try {
    await queue.send(job, { contentType: 'json' });
  } catch (error) {
    console.error(`[tasks] queue send failed (${job.kind}, ${job.eventId})`, error);
    await processTask(env, job);
  }
}
