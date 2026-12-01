import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { requireAuth } from '../auth/session';
import { apiWriteRateLimit } from '../rate-limit';
import * as repo from '../db/folders';
import { isPublicId, type PublicId } from '../../shared/ids';
import type { AppEnv } from '../types';
import { createFolderBody, firstIssue, folderNameBody, moveFolderBody } from '../validation';

function parseId(value: string): PublicId | null {
  return isPublicId(value) ? value : null;
}

export const folderRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .use('*', apiWriteRateLimit)
  .get('/', async (c) => {
    const result = await wrapTime(c, 'db', repo.listFolders(c.get('db'), c.get('user').id));
    return c.json(result);
  })
  .post('/', async (c) => {
    const rawBody = (await c.req.json().catch(() => ({}))) as unknown;
    const parsed = createFolderBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const { name } = parsed.data;
    const parentId = parsed.data.parentId ?? null;

    const result = await wrapTime(
      c,
      'db',
      repo.createFolder(c.get('db'), c.get('user').id, name, parentId),
    );
    if (result.kind === 'parent_not_found') return c.json({ error: '父分组不存在' }, 404);
    if (result.kind === 'too_deep') {
      return c.json({ error: `分组最多支持 ${repo.MAX_FOLDER_DEPTH} 层` }, 400);
    }
    if (result.kind === 'conflict') return c.json({ error: '同一目录下已有同名分组' }, 409);
    return c.json(result.folder, 201);
  })
  .patch('/:id', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: 'id 非法' }, 400);

    const rawBody = (await c.req.json().catch(() => ({}))) as unknown;
    const parsed = folderNameBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const { name } = parsed.data;

    const result = await wrapTime(
      c,
      'db',
      repo.renameFolder(c.get('db'), c.get('user').id, id, name),
    );
    if (result.kind === 'not_found') return c.json({ error: '分组不存在' }, 404);
    if (result.kind === 'conflict') return c.json({ error: '同一目录下已有同名分组' }, 409);
    return c.json(result.folder);
  })
  .patch('/:id/move', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: 'id 非法' }, 400);

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody || typeof rawBody !== 'object' || !Object.hasOwn(rawBody, 'parentId')) {
      return c.json({ error: '请求体必须包含 parentId' }, 400);
    }
    const parsed = moveFolderBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const { parentId } = parsed.data;

    const result = await wrapTime(
      c,
      'db',
      repo.moveFolder(c.get('db'), c.get('user').id, id, parentId),
    );
    if (result.kind === 'not_found') return c.json({ error: '分组不存在' }, 404);
    if (result.kind === 'parent_not_found') return c.json({ error: '目标分组不存在' }, 404);
    if (result.kind === 'cycle') return c.json({ error: '不能移动到自身或下属分组中' }, 409);
    if (result.kind === 'too_deep') {
      return c.json({ error: `分组最多支持 ${repo.MAX_FOLDER_DEPTH} 层` }, 400);
    }
    if (result.kind === 'conflict') return c.json({ error: '目标目录下已有同名分组' }, 409);
    return c.json(result.folder);
  })
  .delete('/:id', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: 'id 非法' }, 400);

    const result = await wrapTime(c, 'db', repo.deleteFolder(c.get('db'), c.get('user').id, id));
    if (!result.deleted) return c.json({ error: '分组不存在' }, 404);
    return c.json({ ok: true, id, ...result });
  });
