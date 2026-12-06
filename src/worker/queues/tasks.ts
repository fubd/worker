import { z } from 'zod';

import { isPublicId } from '../../shared/ids';

const publicId = z.string().refine(isPublicId, '公开 ID 格式无效');
const role = z.enum(['editor', 'commenter', 'viewer']);

const commentNotification = z.object({
  kind: z.literal('notification.comment'),
  eventId: publicId,
  input: z.object({
    documentId: z.number().int().positive(),
    ownerId: z.number().int().positive(),
    actorUserId: z.number().int().positive(),
    commentPublicId: publicId,
    bodyText: z.string().max(2_000),
    mentionUsernames: z.array(z.string()).max(20),
  }),
});

const documentMemberNotification = z.object({
  kind: z.literal('notification.document-member'),
  eventId: publicId,
  input: z.object({
    documentId: z.number().int().positive(),
    ownerId: z.number().int().positive(),
    actorUserId: z.number().int().positive(),
    username: z.string(),
    type: z.enum(['invite', 'role_changed']),
    role,
  }),
});

const folderMemberNotification = z.object({
  kind: z.literal('notification.folder-member'),
  eventId: publicId,
  input: z.object({
    folderId: z.number().int().positive(),
    actorUserId: z.number().int().positive(),
    username: z.string(),
    type: z.enum(['invite', 'role_changed']),
    role: role.optional(),
    removed: z.boolean().optional(),
  }),
});

const recentIndex = z.object({
  kind: z.literal('index.recent'),
  eventId: publicId,
  ownerId: z.number().int().positive(),
  documentId: publicId,
  viewedAt: z.string().datetime(),
});

const importedDocument = z.object({
  kind: z.literal('import.completed'),
  eventId: publicId,
  ownerId: z.number().int().positive(),
  documentId: publicId,
  viewedAt: z.string().datetime(),
});

const attachmentCleanup = z.object({
  kind: z.literal('cleanup.attachments'),
  eventId: publicId,
  objectKeys: z.array(z.string().min(1)).max(5_000),
});

const taskJobSchema = z.discriminatedUnion('kind', [
  commentNotification,
  documentMemberNotification,
  folderMemberNotification,
  recentIndex,
  importedDocument,
  attachmentCleanup,
]);

export type TaskJob = z.infer<typeof taskJobSchema>;
export type TaskPayload = TaskJob extends infer Job
  ? Job extends TaskJob
    ? Omit<Job, 'eventId'>
    : never
  : never;

export function parseTaskJob(value: unknown): TaskJob {
  return taskJobSchema.parse(value);
}
