import { Hono } from 'hono';

import { authorizeDocument } from '../authz/documents';
import { listDocumentMembers } from '../db/document-members';
import { parsePublicId } from '../../shared/ids';
import type { AppEnv } from '../types';

export interface CollaborationPresenceResponse {
  /** 文档是否有除自己之外的协作者（成员列表 / 分享关系），用于决定是否按需建立协作连接 */
  hasCollaborators: boolean;
  /** 协作者总数（含所有者，不含当前用户自己），用于前端提示 */
  collaboratorCount: number;
  /** 当前协作房间的在线连接数（不建立 WebSocket 连接即可查询） */
  onlineCount: number;
}

/**
 * 轻量协作状态查询：不签发 ticket、不建立 WebSocket。
 * 前端默认先用 REST 保存；只有 hasCollaborators 或 onlineCount>1 时才按需连接协作。
 */
export const collaborationPresenceRoutes = new Hono<AppEnv>().get(
  '/:id/collaboration-presence',
  async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'viewer');
    if (access instanceof Response) return access;

    const members = await listDocumentMembers(c.get('db'), access.id, access.ownerId);
    const currentUsername = c.get('user').username ?? '';
    const collaboratorCount = members.filter(
      (member) => member.user.username !== currentUsername && member.user.username !== '',
    ).length;

    // 在线数从房间 DO 读取（只读，不消费票据，不触发房间创建也可以：stub 会按需唤醒）。
    let onlineCount = 0;
    try {
      const { getServerByName } = await import('partyserver');
      const stub = await getServerByName(c.env.COLLABORATION_ROOMS, id, {
        locationHint: 'apac',
      });
      const response = await stub.fetch('https://collaboration.internal/__presence', {
        method: 'GET',
      });
      if (response.ok) {
        const payload = (await response.json()) as { onlineCount?: unknown };
        onlineCount = typeof payload.onlineCount === 'number' ? payload.onlineCount : 0;
      }
    } catch {
      // 房间查询失败时按 0 处理，不影响 REST 编辑。
    }

    return c.json<CollaborationPresenceResponse>({
      hasCollaborators: collaboratorCount > 0 || onlineCount > 1,
      collaboratorCount,
      onlineCount,
    });
  },
);
