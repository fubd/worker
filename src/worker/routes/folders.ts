import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { normalizeUsername, validateUsername } from '../auth/password';
import { requireAuth } from '../auth/session';
import { authorizeFolder } from '../authz/folders';
import { notifyCollaborationAccessChanged } from '../collaboration/notify';
import { apiWriteRateLimit } from '../rate-limit';
import * as members from '../db/folder-members';
import * as notifications from '../db/notifications';
import * as repo from '../db/folders';
import { enqueueOrRun } from '../queues/dispatch';
import { isPublicId, type PublicId } from '../../shared/ids';
import type { AppEnv } from '../types';
import {
  createFolderBody,
  documentMemberBody,
  documentMemberRoleBody,
  firstIssue,
  folderNameBody,
  moveFolderBody,
} from '../validation';

function parseId(value: string): PublicId | null {
  return isPublicId(value) ? value : null;
}

function memberUsername(value: string): string | null {
  const username = normalizeUsername(value);
  return validateUsername(username) ? null : username;
}

export const folderRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .use('*', apiWriteRateLimit)
  .get('/', async (c) => {
    const result = await wrapTime(c, 'db', repo.listFolders(c.get('db'), c.get('user').id));
    return c.json(result);
  })
  .get('/shared-with-me', async (c) => {
    const items = await wrapTime(c, 'db', members.listSharedFolders(c.get('db'), c.get('user').id));
    return c.json({ items });
  })
  .get('/:id/members', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: '分组不存在或链接已失效' }, 400);
    const access = await authorizeFolder(c, id, 'owner');
    if (access instanceof Response) return access;
    const items = await wrapTime(
      c,
      'db',
      members.listFolderMembers(c.get('db'), access.id, access.ownerId),
    );
    return c.json({ items });
  })
  .post('/:id/members', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: '分组不存在或链接已失效' }, 400);
    const access = await authorizeFolder(c, id, 'owner');
    if (access instanceof Response) return access;

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    const parsed = documentMemberBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const username = memberUsername(parsed.data.username);
    if (!username) return c.json({ error: '账号名格式不正确' }, 400);

    const result = await wrapTime(
      c,
      'db',
      members.addFolderMember(
        c.get('db'),
        access.id,
        access.ownerId,
        username,
        parsed.data.role,
        c.get('user').id,
      ),
    );
    if (result.kind === 'user_not_found') return c.json({ error: '账号不存在' }, 404);
    if (result.kind === 'owner') return c.json({ error: '分组所有者不需要添加' }, 409);
    if (result.kind === 'conflict') return c.json({ error: '该账号已经是分组成员' }, 409);
    c.executionCtx.waitUntil(
      enqueueOrRun(
        c.env,
        {
          kind: 'notification.folder-member',
          input: {
            folderId: access.id,
            actorUserId: c.get('user').id,
            username: result.member.user.username,
            type: 'invite',
            role: parsed.data.role,
          },
        },
        (job) =>
          job.kind === 'notification.folder-member'
            ? notifications.createFolderMemberNotification(c.get('db'), {
                ...job.input,
                eventId: job.eventId,
              })
            : Promise.resolve(),
      ),
    );
    const documentIds = await members.listDocumentPublicIdsUnderFolder(c.get('db'), id);
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, documentIds));
    return c.json(result.member, 201);
  })
  .patch('/:id/members/:username', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: '分组不存在或链接已失效' }, 400);
    const access = await authorizeFolder(c, id, 'owner');
    if (access instanceof Response) return access;

    const username = memberUsername(c.req.param('username'));
    if (!username) return c.json({ error: '账号名格式不正确' }, 400);
    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    const parsed = documentMemberRoleBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);

    const member = await wrapTime(
      c,
      'db',
      members.updateFolderMemberRole(c.get('db'), access.id, username, parsed.data.role),
    );
    if (!member) return c.json({ error: '成员不存在' }, 404);
    c.executionCtx.waitUntil(
      enqueueOrRun(
        c.env,
        {
          kind: 'notification.folder-member',
          input: {
            folderId: access.id,
            actorUserId: c.get('user').id,
            username: member.user.username,
            type: 'role_changed',
            role: parsed.data.role,
          },
        },
        (job) =>
          job.kind === 'notification.folder-member'
            ? notifications.createFolderMemberNotification(c.get('db'), {
                ...job.input,
                eventId: job.eventId,
              })
            : Promise.resolve(),
      ),
    );
    const documentIds = await members.listDocumentPublicIdsUnderFolder(c.get('db'), id);
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, documentIds));
    return c.json(member);
  })
  .delete('/:id/members/:username', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: '分组不存在或链接已失效' }, 400);
    const access = await authorizeFolder(c, id, 'owner');
    if (access instanceof Response) return access;

    const username = memberUsername(c.req.param('username'));
    if (!username) return c.json({ error: '账号名格式不正确' }, 400);
    const removed = await wrapTime(
      c,
      'db',
      members.removeFolderMember(c.get('db'), access.id, username),
    );
    if (!removed) return c.json({ error: '成员不存在' }, 404);
    c.executionCtx.waitUntil(
      enqueueOrRun(
        c.env,
        {
          kind: 'notification.folder-member',
          input: {
            folderId: access.id,
            actorUserId: c.get('user').id,
            username,
            type: 'role_changed',
            removed: true,
          },
        },
        (job) =>
          job.kind === 'notification.folder-member'
            ? notifications.createFolderMemberNotification(c.get('db'), {
                ...job.input,
                eventId: job.eventId,
              })
            : Promise.resolve(),
      ),
    );
    const documentIds = await members.listDocumentPublicIdsUnderFolder(c.get('db'), id);
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, documentIds));
    return c.json({ ok: true, username });
  })
  .post('/', async (c) => {
    const rawBody = (await c.req.json().catch(() => ({}))) as unknown;
    const parsed = createFolderBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const { name } = parsed.data;
    const parentId = parsed.data.parentId ?? null;
    let ownerId = c.get('user').id;
    let accessRole: 'owner' | 'editor' | undefined;
    if (parentId) {
      const parentAccess = await authorizeFolder(c, parentId, 'editor');
      if (parentAccess instanceof Response) return parentAccess;
      ownerId = parentAccess.ownerId;
      accessRole = parentAccess.role === 'owner' ? 'owner' : 'editor';
    }

    const result = await wrapTime(c, 'db', repo.createFolder(c.get('db'), ownerId, name, parentId));
    if (result.kind === 'parent_not_found') return c.json({ error: '父分组不存在' }, 404);
    if (result.kind === 'too_deep') {
      return c.json({ error: `分组最多支持 ${repo.MAX_FOLDER_DEPTH} 层` }, 400);
    }
    if (result.kind === 'conflict') return c.json({ error: '同一目录下已有同名分组' }, 409);
    return c.json({ ...result.folder, accessRole: accessRole ?? result.folder.accessRole }, 201);
  })
  .patch('/:id', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: '分组不存在或链接已失效' }, 400);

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
    if (!id) return c.json({ error: '分组不存在或链接已失效' }, 400);

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody || typeof rawBody !== 'object' || !Object.hasOwn(rawBody, 'parentId')) {
      return c.json({ error: '请选择上级分组' }, 400);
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
    const documentIds = await members.listDocumentPublicIdsUnderFolder(c.get('db'), id);
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, documentIds));
    return c.json(result.folder);
  })
  .delete('/:id', async (c) => {
    const id = parseId(c.req.param('id'));
    if (!id) return c.json({ error: '分组不存在或链接已失效' }, 400);

    const documentIds = await members.listDocumentPublicIdsUnderFolder(c.get('db'), id);
    const result = await wrapTime(c, 'db', repo.deleteFolder(c.get('db'), c.get('user').id, id));
    if (!result.deleted) return c.json({ error: '分组不存在' }, 404);
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, documentIds));
    return c.json({ ok: true, id, ...result });
  });
