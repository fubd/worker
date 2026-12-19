import { Hono } from 'hono';

import { authorizeDocument } from '../../authz/documents';
import {
  collaborationTicketExpiresAt,
  issueCollaborationTicket,
} from '../../db/collaboration-tickets';
import { canUseCollaboration } from '../../collaboration/access';
import {
  getCollaborationDiagnostics,
  recordCollaborationEvent,
} from '../../db/collaboration-diagnostics';
import { parsePublicId } from '../../../shared/ids';
import type { AppEnv } from '../../types';

export const collaborationRoutes = new Hono<AppEnv>()
  .get('/:id/collaboration-diagnostics', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;
    const windowHours = Math.min(Math.max(Number(c.req.query('hours') ?? 24) || 24, 1), 24 * 7);
    return c.json(await getCollaborationDiagnostics(c.get('db'), id, windowHours));
  })
  .post('/:id/collaboration-ticket', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);

    const access = await authorizeDocument(c, id, 'editor');
    if (access instanceof Response) {
      c.executionCtx.waitUntil(
        recordCollaborationEvent(c.get('db'), {
          documentId: id,
          userId: c.get('user').id,
          type: 'ticket_rejected',
          details: { reason: 'forbidden' },
        }),
      );
      return access;
    }
    if (access.role !== 'owner' && access.role !== 'editor') {
      c.executionCtx.waitUntil(
        recordCollaborationEvent(c.get('db'), {
          documentId: id,
          userId: c.get('user').id,
          type: 'ticket_rejected',
          details: { reason: 'role_not_editable', role: access.role },
        }),
      );
      return c.json({ error: '没有实时编辑权限' }, 403);
    }
    if (!canUseCollaboration(c.env, c.get('user').id)) {
      c.executionCtx.waitUntil(
        recordCollaborationEvent(c.get('db'), {
          documentId: id,
          userId: c.get('user').id,
          type: 'ticket_rejected',
          details: { reason: 'collaboration_disabled' },
        }),
      );
      return c.json({ error: '实时协作暂未开放', code: 'collaboration_disabled' }, 503);
    }

    const expiresAt = collaborationTicketExpiresAt();
    const ticket = await issueCollaborationTicket(c.get('db'), {
      documentId: access.id,
      userId: c.get('user').id,
      role: access.role,
      expiresAt,
    });
    c.executionCtx.waitUntil(
      recordCollaborationEvent(c.get('db'), {
        documentId: id,
        userId: c.get('user').id,
        type: 'ticket_issued',
        details: { role: access.role },
      }),
    );

    return c.json({
      token: ticket.token,
      documentId: id,
      role: access.role,
      expiresAt: ticket.expiresAt,
    });
  });
