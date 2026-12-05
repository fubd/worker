import { Hono } from 'hono';

import { authorizeDocument } from '../../authz/documents';
import {
  collaborationTicketExpiresAt,
  issueCollaborationTicket,
} from '../../db/collaboration-tickets';
import { canUseCollaboration } from '../../collaboration/access';
import type { AppEnv } from '../../types';
import { parsePublicId } from './helpers';

export const collaborationRoutes = new Hono<AppEnv>().post(
  '/:id/collaboration-ticket',
  async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: 'id 非法' }, 400);

    const access = await authorizeDocument(c, id, 'editor');
    if (access instanceof Response) return access;
    if (access.role !== 'owner' && access.role !== 'editor') {
      return c.json({ error: '没有实时编辑权限' }, 403);
    }
    if (!canUseCollaboration(c.env, c.get('user').id)) {
      return c.json({ error: '实时协作暂未开放', code: 'collaboration_disabled' }, 503);
    }

    const expiresAt = collaborationTicketExpiresAt();
    const ticket = await issueCollaborationTicket(c.get('db'), {
      documentId: access.id,
      userId: c.get('user').id,
      role: access.role,
      expiresAt,
    });

    return c.json({
      ...ticket,
      documentId: id,
      role: access.role,
      websocketPath: `/api/collaboration/${id}/ws`,
    });
  },
);
