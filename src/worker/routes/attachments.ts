import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { authorizeDocument } from '../authz/documents';
import {
  createAttachment,
  deleteAttachment,
  getAttachment,
  listAttachments,
} from '../db/attachments';
import { createPublicId } from '../db/public-ids';
import {
  ATTACHMENT_FILE_BYTES_LIMIT,
  DOCUMENT_ATTACHMENT_LIMIT,
  USER_ATTACHMENT_BYTES_LIMIT,
} from '../../shared/limits';
import { AttachmentQuotaExceededError, checkAttachmentQuota } from '../quota';
import { attachmentUploadRateLimit } from '../rate-limit';
import { parsePublicId } from '../../shared/ids';
import { governR2 } from '../governance/r2';
import type { AppEnv } from '../types';

export function safeFileName(value: string): string {
  // 去除 ASCII 控制字符（含 DEL），保留正常的 Unicode 文件名。
  let name = '';
  for (const character of value) {
    const codePoint = character.codePointAt(0)!;
    if (codePoint > 0x1f && codePoint !== 0x7f) name += character;
  }
  name = name.trim().slice(0, 180);
  return name || '附件';
}

function contentDisposition(fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'attachment';
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export const attachmentRoutes = new Hono<AppEnv>()
  .get('/:id/attachments', async (c) => {
    const documentId = parsePublicId(c.req.param('id'));
    if (!documentId) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, documentId, 'viewer');
    if (access instanceof Response) return access;

    const items = await wrapTime(c, 'db', listAttachments(c.get('db'), access.ownerId, documentId));
    return c.json({ items });
  })

  .post('/:id/attachments', attachmentUploadRateLimit, async (c) => {
    const documentId = parsePublicId(c.req.param('id'));
    if (!documentId) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, documentId, 'editor');
    if (access instanceof Response) return access;

    const ownerId = access.ownerId;
    const attachments = governR2(c.env.ATTACHMENTS, `user:${c.get('user').id}`);
    const form = await c.req.raw.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) return c.json({ error: '请选择要上传的文件' }, 400);
    if (file.size === 0) return c.json({ error: '不能上传空文件' }, 400);
    if (file.size > ATTACHMENT_FILE_BYTES_LIMIT) {
      return c.json({ error: '单个附件不能超过 10 MB' }, 413);
    }

    const quota = await wrapTime(
      c,
      'db',
      checkAttachmentQuota(c.get('db'), ownerId, documentId, file.size),
    );
    if (!quota.allowed) {
      return c.json(
        {
          error:
            quota.limit === USER_ATTACHMENT_BYTES_LIMIT
              ? '附件总容量已达到 200 MB，请先删除不再需要的附件'
              : `每篇文档最多保存 ${DOCUMENT_ATTACHMENT_LIMIT} 个附件`,
          used: quota.used,
          limit: quota.limit,
        },
        413,
      );
    }

    const attachmentId = createPublicId();
    const objectKey = `documents/${ownerId}/${documentId}/${attachmentId}`;
    const contentType = file.type.trim().slice(0, 127) || 'application/octet-stream';
    await attachments.put(objectKey, file.stream(), {
      httpMetadata: { contentType },
      customMetadata: {
        ownerId: String(ownerId),
        documentId,
        attachmentId,
      },
    });

    let attachment;
    try {
      attachment = await wrapTime(
        c,
        'db',
        createAttachment(c.get('db'), ownerId, documentId, {
          publicId: attachmentId,
          objectKey,
          fileName: safeFileName(file.name),
          contentType,
          size: file.size,
        }),
      );
    } catch (error) {
      await attachments.delete(objectKey).catch(() => undefined);
      if (error instanceof AttachmentQuotaExceededError) {
        return c.json({ error: '附件数量或总容量已达到上限，请先删除不再需要的附件' }, 413);
      }
      throw error;
    }

    if (!attachment) {
      await attachments.delete(objectKey);
      return c.json({ error: '文档不存在' }, 404);
    }
    return c.json(attachment, 201);
  })

  .get('/:id/attachments/:attachmentId/download', async (c) => {
    const documentId = parsePublicId(c.req.param('id'));
    const attachmentId = parsePublicId(c.req.param('attachmentId'));
    if (!documentId || !attachmentId) {
      return c.json({ error: '附件不存在或已被删除' }, 400);
    }
    const access = await authorizeDocument(c, documentId, 'viewer');
    if (access instanceof Response) return access;

    const row = await wrapTime(
      c,
      'db',
      getAttachment(c.get('db'), access.ownerId, documentId, attachmentId),
    );
    if (!row) return c.json({ error: '附件不存在' }, 404);

    const object = await governR2(c.env.ATTACHMENTS, `user:${c.get('user').id}`).get(
      row.object_key,
    );
    if (!object) return c.json({ error: '附件文件不存在' }, 404);

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('content-type', row.content_type);
    headers.set('content-length', String(row.size));
    headers.set('content-disposition', contentDisposition(row.file_name));
    headers.set('etag', object.httpEtag);
    headers.set('cache-control', 'private, max-age=3600');
    return new Response(object.body, { headers });
  })

  .delete('/:id/attachments/:attachmentId', async (c) => {
    const documentId = parsePublicId(c.req.param('id'));
    const attachmentId = parsePublicId(c.req.param('attachmentId'));
    if (!documentId || !attachmentId) {
      return c.json({ error: '附件不存在或已被删除' }, 400);
    }
    const access = await authorizeDocument(c, documentId, 'editor');
    if (access instanceof Response) return access;

    const row = await wrapTime(
      c,
      'db',
      deleteAttachment(c.get('db'), access.ownerId, documentId, attachmentId),
    );
    if (!row) return c.json({ error: '附件不存在' }, 404);

    await governR2(c.env.ATTACHMENTS, `user:${c.get('user').id}`)
      .delete(row.object_key)
      .catch((error: unknown) => {
        console.error(`[attachments] failed to delete R2 object ${row.object_key}`, error);
      });
    return c.json({ ok: true, id: attachmentId });
  });
