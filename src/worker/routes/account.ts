import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { clearSessionUserCache, requireAuth } from '../auth/session';
import {
  avatarObjectKey,
  avatarObjectKeys,
  avatarObjectKeysFromCanonicalKey,
  detectAvatarContentType,
  MAX_AVATAR_FILE_SIZE,
} from '../avatar';
import { getAccountUsage } from '../db/account';
import { resetUserCustomAvatar, updateUserCustomAvatar, updateUserDisplayName } from '../db/auth';
import { createPublicId } from '../db/public-ids';
import { countUnusedRecoveryCodes, replaceRecoveryCodes } from '../db/recovery-codes';
import { generateRecoveryCodes, hashRecoveryCode } from '../auth/password';
import { apiWriteRateLimit, avatarUploadRateLimit } from '../rate-limit';
import type { AppEnv, Env } from '../types';
import { accountProfileBody, firstIssue } from '../validation';
import { AVATAR_VARIANT_SIZES, type AvatarVariantSize } from '../../shared/avatar';

interface PreparedAvatarVariant {
  size: AvatarVariantSize;
  bytes: Uint8Array;
  contentType: string;
  objectKey: string;
}

type PreparedAvatarVariantResult =
  | { ok: true; variant: PreparedAvatarVariant }
  | { ok: false; status: 400 | 413 | 415; error: string };

async function deleteAvatarObjects(
  bucket: Env['ATTACHMENTS'],
  canonicalObjectKey: string,
): Promise<void> {
  await bucket.delete(avatarObjectKeysFromCanonicalKey(canonicalObjectKey));
}

export const accountRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .use('*', apiWriteRateLimit)
  .get('/', async (c) => {
    const user = c.get('user');
    const usage = await wrapTime(c, 'db', getAccountUsage(c.get('db'), user.id));
    return c.json({ user, usage });
  })
  .get('/recovery-codes', async (c) => {
    const remaining = await wrapTime(
      c,
      'db',
      countUnusedRecoveryCodes(c.get('db'), c.get('user').id),
    );
    return c.json({ remaining });
  })
  .post('/recovery-codes', async (c) => {
    const codes = generateRecoveryCodes();
    const hashes = await Promise.all(codes.map((code) => hashRecoveryCode(code)));
    await wrapTime(c, 'db', replaceRecoveryCodes(c.get('db'), c.get('user').id, hashes));
    return c.json({ codes, remaining: codes.length }, 201);
  })
  .post('/avatar', avatarUploadRateLimit, async (c) => {
    const form = await c.req.raw.formData().catch(() => null);
    const avatarId = createPublicId();
    const variants = await Promise.all(
      AVATAR_VARIANT_SIZES.map(async (size): Promise<PreparedAvatarVariantResult | null> => {
        const file = form?.get(`avatar-${size}`) ?? (size === 256 ? form?.get('file') : null);
        if (!(file instanceof File)) return null;
        if (file.size === 0) {
          return { ok: false, status: 400, error: `头像 ${size}px 变体不能为空` };
        }
        if (file.size > MAX_AVATAR_FILE_SIZE) {
          return { ok: false, status: 413, error: '头像图片不能超过 512 KB' };
        }

        const bytes = new Uint8Array(await file.arrayBuffer());
        const contentType = detectAvatarContentType(bytes);
        if (!contentType) {
          return { ok: false, status: 415, error: '头像仅支持 JPG、PNG 或 WebP' };
        }
        return {
          ok: true,
          variant: {
            size,
            bytes,
            contentType,
            objectKey: avatarObjectKey(avatarId, size),
          },
        };
      }),
    );
    const invalidVariant = variants.find(
      (variant): variant is Extract<PreparedAvatarVariantResult, { ok: false }> =>
        variant !== null && !variant.ok,
    );
    if (invalidVariant) {
      return c.json({ error: invalidVariant.error }, invalidVariant.status);
    }
    const prepared = variants
      .filter(
        (variant): variant is Extract<PreparedAvatarVariantResult, { ok: true }> =>
          variant !== null && variant.ok,
      )
      .map((result) => result.variant);
    const canonicalVariant = prepared.find((variant) => variant.size === 256);
    if (!canonicalVariant) return c.json({ error: '请选择头像图片' }, 400);

    const uploadResults = await Promise.allSettled(
      prepared.map((variant) =>
        c.env.ATTACHMENTS.put(variant.objectKey, variant.bytes, {
          httpMetadata: { contentType: variant.contentType },
          customMetadata: {
            userId: String(c.get('user').id),
            avatarId,
            variantSize: String(variant.size),
          },
        }),
      ),
    );
    const failedUpload = uploadResults.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failedUpload) {
      await c.env.ATTACHMENTS.delete(avatarObjectKeys(avatarId)).catch(() => undefined);
      throw failedUpload.reason;
    }

    let result;
    try {
      result = await wrapTime(
        c,
        'db',
        updateUserCustomAvatar(
          c.get('db'),
          c.get('user').id,
          `/api/avatars/${avatarId}`,
          canonicalVariant.objectKey,
        ),
      );
    } catch (error) {
      await c.env.ATTACHMENTS.delete(avatarObjectKeys(avatarId)).catch(() => undefined);
      throw error;
    }

    if (!result) {
      await c.env.ATTACHMENTS.delete(avatarObjectKeys(avatarId)).catch(() => undefined);
      return c.json({ error: '账号不存在' }, 404);
    }

    if (result.previousObjectKey && result.previousObjectKey !== canonicalVariant.objectKey) {
      await deleteAvatarObjects(c.env.ATTACHMENTS, result.previousObjectKey).catch(
        (error: unknown) => {
          console.error(
            `[account] failed to delete previous avatar ${result.previousObjectKey}`,
            error,
          );
        },
      );
    }
    clearSessionUserCache();
    return c.json({ user: result.user });
  })
  .delete('/avatar', async (c) => {
    const result = await wrapTime(c, 'db', resetUserCustomAvatar(c.get('db'), c.get('user').id));
    if (!result) return c.json({ error: '账号不存在' }, 404);

    if (result.previousObjectKey) {
      await deleteAvatarObjects(c.env.ATTACHMENTS, result.previousObjectKey).catch(
        (error: unknown) => {
          console.error(
            `[account] failed to delete previous avatar ${result.previousObjectKey}`,
            error,
          );
        },
      );
    }
    clearSessionUserCache();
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
    clearSessionUserCache();
    return c.json({ user });
  });
