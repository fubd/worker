import { z } from 'zod';

import { isPublicId } from '../shared/ids';
import {
  DISPLAY_NAME_MAX_LENGTH,
  DOCUMENT_TITLE_MAX_LENGTH,
  FOLDER_NAME_MAX_LENGTH,
} from '../shared/limits';

const MAX_CONTENT_LENGTH = 1_000_000;
const MAX_COMMENT_LENGTH = 2_000;
const MAX_COMMENT_QUOTE_LENGTH = 500;
const MAX_COMMENT_ANCHOR_CONTEXT = 80;
const hasControlCharacter = (value: string) =>
  Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0)!;
    return codePoint <= 0x1f || codePoint === 0x7f;
  });

const titleMessage = `标题长度需在 1~${DOCUMENT_TITLE_MAX_LENGTH} 个字符之间`;
const folderNameMessage = `分组名称需在 1~${FOLDER_NAME_MAX_LENGTH} 个字符之间`;
const displayNameMessage = `显示名称需在 1~${DISPLAY_NAME_MAX_LENGTH} 个字符之间`;

const publicIdOf = (_field: string) =>
  z.string().refine(isPublicId, '选择的内容不存在或链接已失效');
const optionalPublicIdOf = (field: string) => publicIdOf(field).nullable().optional();
const documentTitle = z
  .string()
  .trim()
  .min(1, titleMessage)
  .max(DOCUMENT_TITLE_MAX_LENGTH, titleMessage);
const documentContent = z.custom<Record<string, unknown>>(
  (value) => !!value && typeof value === 'object' && !Array.isArray(value),
  '文档内容格式不正确',
);
const tiptapContent = documentContent.refine((value) => value.type === 'doc', '文档内容格式不正确');
const requiredText = (message: string) =>
  z
    .string({ required_error: message, invalid_type_error: message })
    .max(MAX_CONTENT_LENGTH, message);
const optionalText = () =>
  z
    .string({ invalid_type_error: '文档内容格式不正确或过长' })
    .max(MAX_CONTENT_LENGTH, '文档内容格式不正确或过长')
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
      .number({ invalid_type_error: '文档版本无效，请刷新后重试' })
      .int('文档版本无效，请刷新后重试')
      .min(1, '文档版本无效，请刷新后重试'),
  ),
  title: documentTitle.optional(),
  content: documentContent.optional(),
  contentHtml: optionalText(),
  contentText: optionalText(),
  collaboration: z.boolean().optional(),
});

export const moveDocumentBody = z.object({
  folderId: publicIdOf('folderId').nullable(),
  parentId: optionalPublicIdOf('parentId'),
});

export const reorderDocumentBody = z.object({
  targetId: publicIdOf('targetId'),
  placement: z.enum(['before', 'after'], {
    required_error: '请选择文档的新位置',
    invalid_type_error: '请选择文档的新位置',
  }),
});

export const folderNameBody = z.object({
  name: z
    .string({ required_error: folderNameMessage, invalid_type_error: folderNameMessage })
    .trim()
    .min(1, folderNameMessage)
    .max(FOLDER_NAME_MAX_LENGTH, folderNameMessage),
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
    .refine((value) => !hasControlCharacter(value), '显示名称不能包含控制字符'),
});

const commentAnchor = z
  .object({
    quote: z
      .string({ required_error: '选中文字不能为空', invalid_type_error: '选中文字格式不正确' })
      .trim()
      .min(1, '选中文字不能为空')
      .max(MAX_COMMENT_QUOTE_LENGTH, `选中文字不能超过 ${MAX_COMMENT_QUOTE_LENGTH} 个字符`),
    prefix: z.string().max(MAX_COMMENT_ANCHOR_CONTEXT).default(''),
    suffix: z.string().max(MAX_COMMENT_ANCHOR_CONTEXT).default(''),
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
  })
  .strict('评论锚点包含不支持的字段')
  .refine((value) => value.end - value.start === value.quote.length, '评论锚点位置无效');

export const commentBody = z
  .object({
    bodyText: z
      .string({ required_error: '评论不能为空', invalid_type_error: '评论不能为空' })
      .trim()
      .min(1, '评论不能为空')
      .max(MAX_COMMENT_LENGTH, `评论不能超过 ${MAX_COMMENT_LENGTH} 个字符`),
    mentionUsernames: z
      .array(
        z
          .string({ invalid_type_error: '被提及的账号无效' })
          .trim()
          .min(1, '被提及的账号无效')
          .max(32, '被提及的账号无效'),
      )
      .max(20, '一条评论最多提及 20 个账号')
      .optional()
      .default([]),
    parentId: z
      .string()
      .refine(isPublicId, '回复的评论不存在或已被删除')
      .nullable()
      .optional()
      .default(null),
    anchor: commentAnchor.nullable().optional().default(null),
  })
  .strict('评论包含不支持的字段，请刷新页面后重试');

const documentMemberRole = z.enum(['editor', 'commenter', 'viewer'], {
  required_error: '请选择成员权限',
  invalid_type_error: '请选择有效的成员权限',
});

export const documentMemberBody = z.object({
  username: z
    .string({ required_error: '请输入账号名', invalid_type_error: '账号名格式不正确' })
    .trim()
    .min(1, '请输入账号名'),
  role: documentMemberRole,
});

export const documentMemberRoleBody = z.object({
  role: documentMemberRole,
});

export const notificationPreferencesBody = z.object({
  comments: z.boolean({
    required_error: '通知设置无效，请刷新后重试',
    invalid_type_error: '通知设置无效，请刷新后重试',
  }),
  mentions: z.boolean({
    required_error: '通知设置无效，请刷新后重试',
    invalid_type_error: '通知设置无效，请刷新后重试',
  }),
  memberChanges: z.boolean({
    required_error: '通知设置无效，请刷新后重试',
    invalid_type_error: '通知设置无效，请刷新后重试',
  }),
});

export function firstIssue(result: z.SafeParseError<unknown>): string {
  return result.error.issues[0]?.message ?? '提交的信息不完整，请检查后重试';
}
