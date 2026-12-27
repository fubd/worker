import { Hono } from 'hono';

import { authorizeDocument } from '../authz/documents';
import { countDocumentCollaborators } from '../db/document-members';
import { parsePublicId } from '../../shared/ids';
import type { CollaborationPresenceResponse } from '../../shared/types';
import type { AppEnv } from '../types';

/**
 * 轻量协作状态查询：不签发 ticket、不建立 WebSocket。
 * 前端默认先用 REST 保存；只有存在协作者或其他在线连接时才按需连接协作。
 */
export const collaborationPresenceRoutes = new Hono<AppEnv>().get(
  '/:id/collaboration-presence',
  async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'viewer');
    if (access instanceof Response) return access;

    const collaboratorCount = await countDocumentCollaborators(
      c.get('db'),
      access.id,
      access.ownerId,
      c.get('user').id,
    );

    // 在线状态从房间 DO 读取（只读，不消费票据，不触发房间创建也可以：stub 会按需唤醒）。
    let onlineCount = 0;
    let connectionCount = 0;
    try {
      const { getServerByName } = await import('partyserver');
      const stub = await getServerByName(c.env.COLLABORATION_ROOMS, id, {
        locationHint: 'apac',
      });
      const response = await stub.fetch('https://collaboration.internal/__presence', {
        method: 'GET',
      });
      if (response.ok) {
        const payload = (await response.json()) as {
          onlineCount?: unknown;
          connectionCount?: unknown;
        };
        onlineCount = typeof payload.onlineCount === 'number' ? payload.onlineCount : 0;
        connectionCount = typeof payload.connectionCount === 'number' ? payload.connectionCount : 0;
      }
    } catch {
      // 房间查询失败时按 0 处理，不影响 REST 编辑。
    }

    return c.json<CollaborationPresenceResponse>({
      hasCollaborators: collaboratorCount > 0 || connectionCount > 1,
      collaboratorCount,
      onlineCount,
      connectionCount,
    });
  },
);
