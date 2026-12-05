import { z } from 'zod';

import { isPublicId } from '../shared/ids';
import { DISPLAY_NAME_MAX_LENGTH, DOCUMENT_TITLE_MAX_LENGTH } from '../shared/limits';

export const MAX_CONTENT_LENGTH = 1_000_000;
export const MAX_BATCH_DOCUMENTS = 200;
export const MAX_COMMENT_LENGTH = 2_000;

const titleMessage = `title 长度需在 1~${DOCUMENT_TITLE_MAX_LENGTH} 之间`;
const folderNameMessage = '分组名称需在 1~30 个字符之间';
const displayNameMessage = `显示名称需在 1~${DISPLAY_NAME_MAX_LENGTH} 个字符之间`;

const publicIdOf = (field: string) => z.string().refine(isPublicId, `${field} 非法`);
const optionalPublicIdOf = (field: string) => publicIdOf(field).nullable().optional();
const documentTitle = z
  .string()
  .trim()
  .min(1, titleMessage)
  .max(DOCUMENT_TITLE_MAX_LENGTH, titleMessage);
const documentContent = z.custom<Record<string, unknown>>(
  (value) => !!value && typeof value === 'object' && !Array.isArray(value),
  'content 必须是 JSON 对象',
);
const tiptapContent = documentContent.refine(
  (value) => value.type === 'doc',
  'content 必须是有效的 Tiptap 文档',
);
const requiredText = (message: string) =>
  z
    .string({ required_error: message, invalid_type_error: message })
    .max(MAX_CONTENT_LENGTH, message);
const optionalText = (field: string) =>
  z
    .string({ invalid_type_error: `${field} 非法或过长` })
    .max(MAX_CONTENT_LENGTH, `${field} 非法或过长`)
    .optional();

export const createDocumentBody = z.object({
  title: documentTitle.optional(),
  folderId: optionalPublicIdOf('folderId'),
  parentId: optionalPublicIdOf('parentId'),
});

export const importDocumentBody = z.object({
  title: documentTitle,
  content: tiptapContent,
  contentHtml: requiredText('导入内容为空或超过 1 MB 限制'),
  contentText: requiredText('导入内容为空或超过 1 MB 限制'),
  folderId: optionalPublicIdOf('folderId'),
});

export const updateDocumentBody = z.object({
  version: z.preprocess(
    (value) => (typeof value === 'string' ? Number(value) : value),
    z
      .number({ invalid_type_error: 'version 必须是正整数' })
      .int('version 必须是正整数')
      .min(1, 'version 必须是正整数'),
  ),
  title: documentTitle.optional(),
  content: documentContent.optional(),
  contentHtml: optionalText('contentHtml'),
  contentText: optionalText('contentText'),
  collaboration: z.boolean().optional(),
});

export const moveDocumentBody = z.object({
  folderId: publicIdOf('folderId').nullable(),
  parentId: optionalPublicIdOf('parentId'),
});

export const batchDocumentBody = z.object({
  ids: z
    .array(publicIdOf('ID'), {
      required_error: 'ids 必须是非空数组',
      invalid_type_error: 'ids 必须是非空数组',
    })
    .min(1, 'ids 必须是非空数组'),
  action: z
    .string()
    .refine(
      (value) => ['move', 'favorite', 'delete', 'restore'].includes(value),
      '不支持的批量操作',
    ),
  folderId: optionalPublicIdOf('folderId'),
  favorite: z
    .boolean({
      required_error: 'favorite 必须是布尔值',
      invalid_type_error: 'favorite 必须是布尔值',
    })
    .optional(),
});

export const folderNameBody = z.object({
  name: z
    .string({ required_error: folderNameMessage, invalid_type_error: folderNameMessage })
    .trim()
    .min(1, folderNameMessage)
    .max(30, folderNameMessage),
});

export const createFolderBody = folderNameBody.extend({
  parentId: optionalPublicIdOf('parentId'),
});

export const moveFolderBody = z.object({
  parentId: publicIdOf('parentId').nullable(),
});

export const accountProfileBody = z.object({
  displayName: z
    .string({ required_error: displayNameMessage, invalid_type_error: displayNameMessage })
    .trim()
    .min(1, displayNameMessage)
    .max(DISPLAY_NAME_MAX_LENGTH, displayNameMessage)
    .refine((value) => !/[\u0000-\u001f\u007f]/u.test(value), '显示名称不能包含控制字符'),
});

export const commentBody = z.object({
  bodyText: z
    .string({ required_error: '评论不能为空', invalid_type_error: '评论不能为空' })
    .trim()
    .min(1, '评论不能为空')
    .max(MAX_COMMENT_LENGTH, `评论不能超过 ${MAX_COMMENT_LENGTH} 个字符`),
  mentionUsernames: z
    .array(
      z
        .string({ invalid_type_error: '被提及账号非法' })
        .trim()
        .min(1, '被提及账号非法')
        .max(32, '被提及账号非法'),
    )
    .max(20, '一条评论最多提及 20 个账号')
    .optional()
    .default([]),
});

export const documentMemberRole = z.enum(['editor', 'commenter', 'viewer'], {
  required_error: '请选择成员权限',
  invalid_type_error: '成员权限非法',
});

export const documentMemberBody = z.object({
  username: z
    .string({ required_error: '请输入账号名', invalid_type_error: '账号名非法' })
    .trim()
    .min(1, '请输入账号名'),
  role: documentMemberRole,
});

export const documentMemberRoleBody = z.object({
  role: documentMemberRole,
});

export const notificationPreferencesBody = z.object({
  comments: z.boolean({
    required_error: 'comments 必须是布尔值',
    invalid_type_error: 'comments 必须是布尔值',
  }),
  mentions: z.boolean({
    required_error: 'mentions 必须是布尔值',
    invalid_type_error: 'mentions 必须是布尔值',
  }),
  memberChanges: z.boolean({
    required_error: 'memberChanges 必须是布尔值',
    invalid_type_error: 'memberChanges 必须是布尔值',
  }),
});

export function firstIssue(result: z.SafeParseError<unknown>): string {
  return result.error.issues[0]?.message ?? '请求参数不合法';
}
