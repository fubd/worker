import { YServer } from 'y-partyserver';
import * as Y from 'yjs';
import type { Connection, ConnectionContext } from 'partyserver';

import { isPublicId } from '../../shared/ids';
import { resolveDocumentRole, roleAllows } from '../authz/documents';
import { canUseCollaboration } from './access';
import { collaborationSeedFromContent } from './seed';

const SNAPSHOT_KEY = 'snapshot';
const ACCESS_CHECK_INTERVAL_MS = 30_000;

interface CollaborationConnectionState {
  userId: number | null;
}

/**
 * 每篇文档对应一个 Yjs Durable Object。
 * 第一阶段先使用 DO 自带持久化；后续再把最终状态幂等投影到 D1。
 */
export class CollaborationRoom extends YServer {
  static options = {
    hibernate: true,
  };

  static callbackOptions = {
    debounceWait: 1_000,
    debounceMaxWait: 5_000,
    timeout: 5_000,
  };

  async onConnect(
    connection: Connection<CollaborationConnectionState>,
    context: ConnectionContext,
  ) {
    super.onConnect(connection, context);
    const userId = Number(context.request.headers.get('x-yuyan-collaboration-user-id'));
    connection.setState({
      userId: Number.isSafeInteger(userId) && userId > 0 ? userId : null,
    });
    await this.scheduleAlarm(Date.now() + ACCESS_CHECK_INTERVAL_MS);
  }

  async onAlarm(): Promise<void> {
    await this.revalidateConnections();
    if ([...this.getConnections()].length === 0) return;
    await this.scheduleAlarm(Date.now() + ACCESS_CHECK_INTERVAL_MS);
  }

  async revalidateAccess(): Promise<void> {
    await this.revalidateConnections();
  }

  private async revalidateConnections(): Promise<void> {
    const connections = [...this.getConnections()] as Array<
      Connection<CollaborationConnectionState>
    >;
    if (connections.length === 0) return;
    const documentId = this.name;
    if (!isPublicId(documentId)) return;

    const userIds = [
      ...new Set(
        connections
          .map((connection) => connection.state?.userId)
          .filter((userId): userId is number => typeof userId === 'number'),
      ),
    ];
    const accessByUser = new Map<number, boolean>();
    await Promise.all(
      userIds.map(async (userId) => {
        try {
          const access = canUseCollaboration(this.env, userId)
            ? await resolveDocumentRole(this.env.DB, userId, documentId)
            : null;
          accessByUser.set(userId, Boolean(access && roleAllows(access.role, 'editor')));
        } catch (error) {
          // 数据库短暂不可用时保留现有连接，等待下一轮检查。
          console.error(`[collaboration] failed to revalidate user ${userId}:`, error);
        }
      }),
    );

    for (const connection of connections) {
      const userId = connection.state?.userId;
      if (typeof userId !== 'number' || accessByUser.get(userId) === false) {
        this.sendCustomMessage(
          connection,
          JSON.stringify({
            type: 'access-revoked',
            message: '实时编辑权限已失效',
          }),
        );
        connection.close(4003, '实时编辑权限已失效');
      }
    }
  }

  private async scheduleAlarm(timestamp: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || timestamp < current) {
      await this.ctx.storage.setAlarm(timestamp);
    }
  }

  async onLoad(): Promise<void> {
    const snapshot = await this.ctx.storage.get<ArrayBuffer>(SNAPSHOT_KEY);
    if (snapshot) {
      Y.applyUpdate(this.document, new Uint8Array(snapshot));
      return;
    }

    const row = await this.env.DB.prepare(
      `SELECT content_json
       FROM documents
       WHERE public_id = ? AND deleted_at IS NULL`,
    )
      .bind(this.name)
      .first<{ content_json: string }>();
    if (!row) return;

    try {
      const content = JSON.parse(row.content_json) as unknown;
      if (!content || typeof content !== 'object' || Array.isArray(content)) return;
      Y.applyUpdate(
        this.document,
        collaborationSeedFromContent(content as Record<string, unknown>),
      );
    } catch (error) {
      console.error(`[collaboration] failed to seed room ${this.name}:`, error);
    }
  }

  async onSave(): Promise<void> {
    await this.ctx.storage.put(SNAPSHOT_KEY, Y.encodeStateAsUpdate(this.document));
  }
}
