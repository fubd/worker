import { markDocumentViewed } from '../db/documents/queries';
import {
  createCommentNotifications,
  createFolderMemberNotification,
  createMemberNotification,
} from '../db/notifications';
import type { Env } from '../types';
import { parseTaskJob, type TaskJob } from './tasks';

async function deleteObjects(env: Env, objectKeys: string[]): Promise<void> {
  for (let offset = 0; offset < objectKeys.length; offset += 500) {
    await env.ATTACHMENTS.delete(objectKeys.slice(offset, offset + 500));
  }
}

export async function processTask(env: Env, rawJob: unknown): Promise<void> {
  const job = parseTaskJob(rawJob);
  switch (job.kind) {
    case 'notification.comment':
      await createCommentNotifications(env.DB, job.input);
      return;
    case 'notification.document-member':
      await createMemberNotification(env.DB, {
        ...job.input,
        eventId: job.eventId,
      });
      return;
    case 'notification.folder-member':
      await createFolderMemberNotification(env.DB, {
        ...job.input,
        eventId: job.eventId,
      });
      return;
    case 'index.recent':
    case 'import.completed':
      await markDocumentViewed(env.DB, job.ownerId, job.documentId, job.viewedAt);
      return;
    case 'cleanup.attachments':
      await deleteObjects(env, job.objectKeys);
      return;
  }
}

async function consumeTaskBatch(batch: MessageBatch<TaskJob>, env: Env): Promise<void> {
  await Promise.all(
    batch.messages.map(async (message) => {
      try {
        await processTask(env, message.body);
        message.ack();
      } catch (error) {
        console.error(
          `[tasks] task failed (${message.body?.kind ?? 'unknown'}, attempt ${message.attempts})`,
          error,
        );
        message.retry({ delaySeconds: Math.min(60, 2 ** Math.max(message.attempts, 1)) });
      }
    }),
  );
}

export async function queue(batch: MessageBatch<TaskJob>, env: Env): Promise<void> {
  await consumeTaskBatch(batch, env);
}
