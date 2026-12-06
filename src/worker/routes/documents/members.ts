import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { normalizeUsername, validateUsername } from '../../auth/password';
import { authorizeDocument } from '../../authz/documents';
import { notifyCollaborationAccessChanged } from '../../collaboration/notify';
import * as members from '../../db/document-members';
import * as notifications from '../../db/notifications';
import { enqueueOrRun } from '../../queues/dispatch';
import { documentMemberBody, documentMemberRoleBody, firstIssue } from '../../validation';
import type { AppEnv } from '../../types';
import { parsePublicId } from './helpers';

function memberUsername(value: string): string | null {
  const username = normalizeUsername(value);
  return validateUsername(username) ? null : username;
}

export const memberRoutes = new Hono<AppEnv>()
  .get('/:id/mentions', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'viewer');
    if (access instanceof Response) return access;

    const items = await wrapTime(
      c,
      'db',
      members.listDocumentMentionCandidates(c.get('db'), access.id, access.ownerId),
    );
    return c.json({ items });
  })
  .get('/:id/members', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const items = await wrapTime(
      c,
      'db',
      members.listDocumentMembers(c.get('db'), access.id, access.ownerId),
    );
    return c.json({ items });
  })
  .post('/:id/members', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    const parsed = documentMemberBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const username = memberUsername(parsed.data.username);
    if (!username) return c.json({ error: '账号名格式不正确' }, 400);

    const result = await wrapTime(
      c,
      'db',
      members.addDocumentMember(
        c.get('db'),
        access.id,
        access.ownerId,
        username,
        parsed.data.role,
        c.get('user').id,
      ),
    );
    if (result.kind === 'user_not_found') return c.json({ error: '账号不存在' }, 404);
    if (result.kind === 'owner') return c.json({ error: '文档所有者不需要添加' }, 409);
    if (result.kind === 'conflict') return c.json({ error: '该账号已经是文档成员' }, 409);
    c.executionCtx.waitUntil(
      enqueueOrRun(
        c.env,
        {
          kind: 'notification.document-member',
          input: {
            documentId: access.id,
            ownerId: access.ownerId,
            actorUserId: c.get('user').id,
            username,
            type: 'invite',
            role: result.member.role as 'editor' | 'commenter' | 'viewer',
          },
        },
        (job) =>
          job.kind === 'notification.document-member'
            ? notifications.createMemberNotification(c.get('db'), {
                ...job.input,
                eventId: job.eventId,
              })
            : Promise.resolve(),
      ),
    );
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, [id]));
    return c.json(result.member, 201);
  })
  .patch('/:id/members/:username', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const username = memberUsername(c.req.param('username'));
    if (!username) return c.json({ error: '账号名格式不正确' }, 400);
    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    const parsed = documentMemberRoleBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);

    const member = await wrapTime(
      c,
      'db',
      members.updateDocumentMemberRole(c.get('db'), access.id, username, parsed.data.role),
    );
    if (!member) return c.json({ error: '成员不存在' }, 404);
    c.executionCtx.waitUntil(
      enqueueOrRun(
        c.env,
        {
          kind: 'notification.document-member',
          input: {
            documentId: access.id,
            ownerId: access.ownerId,
            actorUserId: c.get('user').id,
            username,
            type: 'role_changed',
            role: parsed.data.role,
          },
        },
        (job) =>
          job.kind === 'notification.document-member'
            ? notifications.createMemberNotification(c.get('db'), {
                ...job.input,
                eventId: job.eventId,
              })
            : Promise.resolve(),
      ),
    );
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, [id]));
    return c.json(member);
  })
  .delete('/:id/members/:username', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const username = memberUsername(c.req.param('username'));
    if (!username) return c.json({ error: '账号名格式不正确' }, 400);
    const removed = await wrapTime(
      c,
      'db',
      members.removeDocumentMember(c.get('db'), access.id, username),
    );
    if (!removed) return c.json({ error: '成员不存在' }, 404);
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, [id]));
    return c.json({ ok: true, username });
  });
