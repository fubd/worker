import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { authorizeDocument } from '../../authz/documents';
import * as versions from '../../db/document-versions';
import { getDocument } from '../../db/documents/queries';
import { createDocumentCheckpoint, restoreDocumentVersion } from '../../db/documents/update';

import type { AppEnv } from '../../types';

import { parsePublicId, parseVersion } from './helpers';

export const versionsRoutes = new Hono<AppEnv>()
  .get('/:id/versions', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'viewer');
    if (access instanceof Response) return access;

    const document = await wrapTime(c, 'db', getDocument(c.get('db'), access.ownerId, id));
    if (!document) return c.json({ error: '文档不存在' }, 404);

    const items = await wrapTime(
      c,
      'db',
      versions.listDocumentVersions(c.get('db'), access.ownerId, id),
    );
    return c.json({ items });
  })
  .get('/:id/versions/:version', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const version = parseVersion(c.req.param('version'));
    if (!version) return c.json({ error: '文档版本无效，请刷新后重试' }, 400);
    const access = await authorizeDocument(c, id, 'viewer');
    if (access instanceof Response) return access;

    const snapshot = await wrapTime(
      c,
      'db',
      versions.getDocumentVersion(c.get('db'), access.ownerId, id, version),
    );
    if (!snapshot) return c.json({ error: '版本不存在' }, 404);
    return c.json(snapshot);
  })
  .post('/:id/versions', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'editor');
    if (access instanceof Response) return access;

    const version = await wrapTime(
      c,
      'db',
      createDocumentCheckpoint(c.get('db'), access.ownerId, id),
    );
    if (version === null) return c.json({ error: '文档不存在' }, 404);
    return c.json({ version }, 201);
  })
  .post('/:id/versions/:version/restore', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const version = parseVersion(c.req.param('version'));
    if (!version) return c.json({ error: '文档版本无效，请刷新后重试' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const body = (await c.req.json().catch(() => null)) as {
      expectedVersion?: unknown;
    } | null;
    const expectedVersion = Number(body?.expectedVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      return c.json({ error: '当前文档版本无效，请刷新后重试' }, 400);
    }

    const result = await wrapTime(
      c,
      'db',
      restoreDocumentVersion(c.get('db'), access.ownerId, id, version, expectedVersion),
    );
    if (result.kind === 'not_found') return c.json({ error: '文档不存在' }, 404);
    if (result.kind === 'version_not_found') return c.json({ error: '版本不存在' }, 404);
    if (result.kind === 'conflict') {
      return c.json(
        {
          error: '文档已在其他页面更新，请重新加载后再恢复',
          currentVersion: result.currentVersion,
        },
        409,
      );
    }
    return c.json(result.document);
  });
