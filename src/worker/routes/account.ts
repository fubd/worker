import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { requireAuth } from '../auth/session';
import { detectAvatarContentType, MAX_AVATAR_FILE_SIZE } from '../avatar';
import { getAccountUsage } from '../db/account';
import { resetUserCustomAvatar, updateUserCustomAvatar, updateUserDisplayName } from '../db/auth';
import { createPublicId } from '../db/public-ids';
import { apiWriteRateLimit, avatarUploadRateLimit } from '../rate-limit';
import type { AppEnv } from '../types';
import { accountProfileBody, firstIssue } from '../validation';

export const accountRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .use('*', apiWriteRateLimit)
  .get('/', async (c) => {
    const user = c.get('user');
    const usage = await wrapTime(c, 'db', getAccountUsage(c.get('db'), user.id));
    return c.json({ user, usage });
  })
  .post('/avatar', avatarUploadRateLimit, async (c) => {
    const form = await c.req.raw.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) return c.json({ error: '请选择头像图片' }, 400);
    if (file.size === 0) return c.json({ error: '头像图片不能为空' }, 400);
    if (file.size > MAX_AVATAR_FILE_SIZE) {
      return c.json({ error: '头像图片不能超过 512 KB' }, 413);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const contentType = detectAvatarContentType(bytes);
    if (!contentType) return c.json({ error: '头像仅支持 JPG、PNG 或 WebP' }, 415);

    const avatarId = createPublicId();
    const objectKey = `avatars/${avatarId}`;
    await c.env.ATTACHMENTS.put(objectKey, bytes, {
      httpMetadata: { contentType },
      customMetadata: {
        userId: String(c.get('user').id),
        avatarId,
      },
    });

    let result;
    try {
      result = await wrapTime(
        c,
        'db',
        updateUserCustomAvatar(
          c.get('db'),
          c.get('user').id,
          `/api/avatars/${avatarId}`,
          objectKey,
        ),
      );
    } catch (error) {
      await c.env.ATTACHMENTS.delete(objectKey).catch(() => undefined);
      throw error;
    }

    if (!result) {
      await c.env.ATTACHMENTS.delete(objectKey).catch(() => undefined);
      return c.json({ error: '账号不存在' }, 404);
    }

    if (result.previousObjectKey && result.previousObjectKey !== objectKey) {
      await c.env.ATTACHMENTS.delete(result.previousObjectKey).catch((error: unknown) => {
        console.error(
          `[account] failed to delete previous avatar ${result.previousObjectKey}`,
          error,
        );
      });
    }
    return c.json({ user: result.user });
  })
  .delete('/avatar', async (c) => {
    const result = await wrapTime(c, 'db', resetUserCustomAvatar(c.get('db'), c.get('user').id));
    if (!result) return c.json({ error: '账号不存在' }, 404);

    if (result.previousObjectKey) {
      await c.env.ATTACHMENTS.delete(result.previousObjectKey).catch((error: unknown) => {
        console.error(
          `[account] failed to delete previous avatar ${result.previousObjectKey}`,
          error,
        );
      });
    }
    return c.json({ user: result.user });
  })
  .patch('/', async (c) => {
    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody) return c.json({ error: '提交的资料格式不正确，请刷新页面后重试' }, 400);
    const parsed = accountProfileBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);

    const user = await wrapTime(
      c,
      'db',
      updateUserDisplayName(c.get('db'), c.get('user').id, parsed.data.displayName),
    );
    if (!user) return c.json({ error: '账号不存在' }, 404);
    return c.json({ user });
  });
