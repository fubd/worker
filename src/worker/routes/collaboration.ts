import { getServerByName } from 'partyserver';
import { Hono } from 'hono';

import { resolveDocumentRole, roleAllows } from '../authz/documents';
import { canUseCollaboration } from '../collaboration/access';
import { recordCollaborationEvent } from '../db/collaboration-diagnostics';
import { consumeCollaborationTicket } from '../db/collaboration-tickets';
import { collaborationRateLimit } from '../rate-limit';
import { parsePublicId } from '../../shared/ids';
import type { AppEnv } from '../types';

export const collaborationRoutes = new Hono<AppEnv>()
  .use('*', collaborationRateLimit)
  .get('/:id/ws', async (c) => {
    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') {
      return c.json({ error: '无法建立实时协作连接' }, 426);
    }

    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const token = c.req.query('ticket');
    if (!token) {
      await recordCollaborationEvent(c.get('db'), {
        documentId: id,
        type: 'ticket_rejected',
        details: { reason: 'missing_ticket' },
      });
      return c.json({ error: '实时协作验证已失效，请刷新页面后重试' }, 401);
    }

    const ticket = await consumeCollaborationTicket(c.env.DB, token, id);
    if (!ticket) {
      await recordCollaborationEvent(c.get('db'), {
        documentId: id,
        type: 'ticket_rejected',
        details: { reason: 'invalid_or_expired_ticket' },
      });
      return c.json({ error: '实时协作验证已失效，请刷新页面后重试' }, 401);
    }
    if (!canUseCollaboration(c.env, ticket.userId)) {
      await recordCollaborationEvent(c.get('db'), {
        documentId: id,
        userId: ticket.userId,
        type: 'ticket_rejected',
        details: { reason: 'collaboration_disabled' },
      });
      return c.json({ error: '实时协作暂未开放', code: 'collaboration_disabled' }, 503);
    }

    // 票据签发后权限可能被撤销，建立连接时再检查一次当前有效角色。
    const access = await resolveDocumentRole(c.env.DB, ticket.userId, id);
    if (!access || !roleAllows(access.role, 'editor')) {
      await recordCollaborationEvent(c.get('db'), {
        documentId: id,
        userId: ticket.userId,
        type: 'ticket_rejected',
        details: { reason: 'permission_revoked' },
      });
      return c.json({ error: '没有实时编辑权限' }, 403);
    }

    const stub = await getServerByName(c.env.COLLABORATION_ROOMS, id, {
      locationHint: 'apac',
    });
    const url = new URL(c.req.url);
    url.searchParams.delete('ticket');
    const headers = new Headers(c.req.raw.headers);
    headers.set('x-yuyan-collaboration-user-id', String(ticket.userId));
    headers.set('x-yuyan-collaboration-role', access.role);
    return stub.fetch(
      new Request(url, {
        method: c.req.raw.method,
        headers,
        redirect: c.req.raw.redirect,
      }),
    );
  });
