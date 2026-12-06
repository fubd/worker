import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { authorizeDocument } from '../../authz/documents';
import * as comments from '../../db/comments';
import * as notifications from '../../db/notifications';
import { enqueueOrRun } from '../../queues/dispatch';
import { commentBody, firstIssue } from '../../validation';
import type { AppEnv } from '../../types';
import { parsePublicId } from './helpers';

function parseStatus(value: unknown): 'open' | 'resolved' | null {
  return value === 'open' || value === 'resolved' ? value : null;
}

export const commentRoutes = new Hono<AppEnv>()
  .get('/:id/comments', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'viewer');
    if (access instanceof Response) return access;

    const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 30) || 30, 1), 100);
    const offset = Math.max(Number(c.req.query('offset') ?? 0) || 0, 0);
    const result = await wrapTime(
      c,
      'db',
      comments.listDocumentComments(c.get('db'), access.id, c.get('user').id, access.role, {
        limit,
        offset,
      }),
    );
    return c.json(result);
  })
  .post('/:id/comments', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'commenter');
    if (access instanceof Response) return access;

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    const parsed = commentBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);

    const comment = await wrapTime(
      c,
      'db',
      comments.createDocumentComment(
        c.get('db'),
        access.id,
        c.get('user').id,
        access.role,
        parsed.data.bodyText,
        parsed.data.mentionUsernames,
      ),
    );
    c.executionCtx.waitUntil(
      enqueueOrRun(
        c.env,
        {
          kind: 'notification.comment',
          input: {
            documentId: access.id,
            ownerId: access.ownerId,
            actorUserId: c.get('user').id,
            commentPublicId: comment.id,
            bodyText: parsed.data.bodyText,
            mentionUsernames: comment.mentionUsernames,
          },
        },
        (job) =>
          job.kind === 'notification.comment'
            ? notifications.createCommentNotifications(c.get('db'), job.input)
            : Promise.resolve(),
      ),
    );
    return c.json(comment, 201);
  })
  .patch('/:id/comments/:commentId', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    const commentId = parsePublicId(c.req.param('commentId'));
    if (!id || !commentId) return c.json({ error: '评论不存在或已被删除' }, 400);
    const access = await authorizeDocument(c, id, 'commenter');
    if (access instanceof Response) return access;

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    const parsed = commentBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);

    const comment = await wrapTime(
      c,
      'db',
      comments.updateDocumentComment(
        c.get('db'),
        access.id,
        commentId,
        c.get('user').id,
        access.role,
        parsed.data.bodyText,
        parsed.data.mentionUsernames,
      ),
    );
    if (!comment) return c.json({ error: '评论不存在或不能编辑' }, 404);
    return c.json(comment);
  })
  .patch('/:id/comments/:commentId/status', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    const commentId = parsePublicId(c.req.param('commentId'));
    if (!id || !commentId) return c.json({ error: '评论不存在或已被删除' }, 400);
    const access = await authorizeDocument(c, id, 'editor');
    if (access instanceof Response) return access;

    const rawBody = (await c.req.json().catch(() => null)) as { status?: unknown } | null;
    const status = parseStatus(rawBody?.status);
    if (!status) return c.json({ error: '评论状态无效，请刷新后重试' }, 400);

    const comment = await wrapTime(
      c,
      'db',
      comments.setDocumentCommentStatus(
        c.get('db'),
        access.id,
        commentId,
        c.get('user').id,
        access.role,
        status,
      ),
    );
    if (!comment) return c.json({ error: '评论不存在' }, 404);
    return c.json(comment);
  })
  .delete('/:id/comments/:commentId', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    const commentId = parsePublicId(c.req.param('commentId'));
    if (!id || !commentId) return c.json({ error: '评论不存在或已被删除' }, 400);
    const access = await authorizeDocument(c, id, 'commenter');
    if (access instanceof Response) return access;

    const deleted = await wrapTime(
      c,
      'db',
      comments.deleteDocumentComment(
        c.get('db'),
        access.id,
        commentId,
        c.get('user').id,
        access.role === 'owner',
      ),
    );
    if (!deleted) return c.json({ error: '评论不存在或不能删除' }, 404);
    return c.json({ ok: true, id: commentId });
  });
