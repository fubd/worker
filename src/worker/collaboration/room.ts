import { YServer } from 'y-partyserver';
import * as Y from 'yjs';
import type { Connection, ConnectionContext } from 'partyserver';

import { isPublicId } from '../../shared/ids';
import { resolveDocumentRole, roleAllows } from '../authz/documents';
import { recordCollaborationEvent } from '../db/collaboration-diagnostics';
import {
  projectCollaborationContent,
  recordCollaborationProjectionBaseline,
} from '../db/collaboration-projections';
import { canUseCollaboration } from './access';
import { projectCollaborationDocument } from './projection';
import { collaborationSeedFromContent } from './seed';

const LEGACY_SNAPSHOT_KEY = 'snapshot';
const SNAPSHOT_META_KEY = 'snapshot_meta';
const SNAPSHOT_CHUNK_PREFIX = 'snapshot_chunk:';
const PROJECTION_OUTBOX_KEY = 'projection_outbox';
const SNAPSHOT_CHUNK_SIZE = 96 * 1024;
const ACCESS_CHECK_INTERVAL_MS = 30_000;
const PROJECTION_RETRY_BASE_MS = 5_000;
const PROJECTION_RETRY_MAX_MS = 60_000;

interface CollaborationConnectionState {
  userId: number | null;
}

interface SnapshotMeta {
  generation: string;
  chunks: number;
  contentRevision?: number;
}

interface ProjectionOutbox {
  attempts: number;
  nextAttemptAt: number;
}

interface DocumentContentRow {
  content_json: string;
  content_revision: number;
}

function parseDocumentContent(value: string): Record<string, unknown> | null {
  try {
    const content = JSON.parse(value) as unknown;
    return content && typeof content === 'object' && !Array.isArray(content)
      ? (content as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * 每篇文档对应一个 Yjs Durable Object。
 * Yjs 快照保存在 DO 中，并异步、幂等地投影到 D1 供搜索、摘要和版本历史使用。
 */
export class CollaborationRoom extends YServer {
  private contentRevision: number | null = null;
  private projectionFlush: Promise<void> | null = null;
  private projectionFlushRequested = false;
  private projectionEpoch = 0;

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
    const documentId = this.name;
    if (!isPublicId(documentId)) return;
    this.ctx.waitUntil(
      recordCollaborationEvent(this.env.DB, {
        documentId,
        userId: connection.state?.userId,
        type: 'connection_open',
      }),
    );
    this.ctx.waitUntil(this.scheduleAlarm(Date.now() + ACCESS_CHECK_INTERVAL_MS));
  }

  async onClose(
    connection: Connection<CollaborationConnectionState>,
    code: number,
    reason: string,
    wasClean: boolean,
  ): Promise<void> {
    await super.onClose(connection, code, reason, wasClean);
    const documentId = this.name;
    if (!isPublicId(documentId)) return;
    await recordCollaborationEvent(this.env.DB, {
      documentId,
      userId: connection.state?.userId,
      type: 'connection_close',
      details: { code, clean: wasClean, reason: reason.slice(0, 120) },
    });
  }

  async onAlarm(): Promise<void> {
    await this.flushProjection();
    await this.revalidateConnections();

    const pending = await this.ctx.storage.get<ProjectionOutbox>(PROJECTION_OUTBOX_KEY);
    const hasConnections = [...this.getConnections()].length > 0;
    const nextAt = Math.min(
      pending?.nextAttemptAt ?? Number.POSITIVE_INFINITY,
      hasConnections ? Date.now() + ACCESS_CHECK_INTERVAL_MS : Number.POSITIVE_INFINITY,
    );
    if (Number.isFinite(nextAt)) await this.scheduleAlarm(nextAt);
  }

  async revalidateAccess(): Promise<void> {
    await this.revalidateConnections();
  }

  async onRequest(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    if (request.method === 'POST' && pathname === '/revalidate') {
      await this.revalidateConnections();
      return new Response(null, { status: 204 });
    }
    if (request.method === 'POST' && pathname === '/reset-from-database') {
      await this.resetFromDatabase(this.name);
      return new Response(null, { status: 204 });
    }
    if (request.method === 'GET' && pathname === '/__presence') {
      // 只读在线状态：不签发票据、不建立 WebSocket。
      const connections = [...this.getConnections()] as Array<
        Connection<CollaborationConnectionState>
      >;
      return Response.json({
        connectionCount: connections.length,
      });
    }
    return new Response('Not Found', { status: 404 });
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
          this.ctx.waitUntil(
            recordCollaborationEvent(this.env.DB, {
              documentId,
              userId,
              type: 'access_check_failed',
              details: { error: error instanceof Error ? error.name : 'unknown' },
            }),
          );
        }
      }),
    );

    for (const connection of connections) {
      const userId = connection.state?.userId;
      if (typeof userId !== 'number' || accessByUser.get(userId) === false) {
        this.ctx.waitUntil(
          recordCollaborationEvent(this.env.DB, {
            documentId,
            userId: typeof userId === 'number' ? userId : null,
            type: 'access_revoked',
          }),
        );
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
    const documentId = this.name;
    if (!isPublicId(documentId)) return;
    const [row, snapshot] = await Promise.all([
      this.loadDocumentRow(documentId),
      this.loadSnapshot(),
    ]);
    if (!row) return;
    if (
      snapshot &&
      (snapshot.meta?.contentRevision === undefined ||
        snapshot.meta.contentRevision === row.content_revision)
    ) {
      Y.applyUpdate(this.document, snapshot.update);
      this.contentRevision = snapshot.meta?.contentRevision ?? row.content_revision;
      if (snapshot.meta && snapshot.meta.contentRevision === undefined) {
        await this.ctx.storage.put(SNAPSHOT_META_KEY, {
          ...snapshot.meta,
          contentRevision: row.content_revision,
        } satisfies SnapshotMeta);
      }
      return;
    }

    if (snapshot) {
      // D1 正文修订号已经变化，说明 REST 降级保存或版本恢复发生了外部写入。
      // 删除旧快照与投影队列，以 D1 为准重新建立房间，避免旧 Yjs 状态反向覆盖。
      await this.clearSnapshotAndOutbox();
    }
    await this.seedFromRow(row);
  }

  async onSave(): Promise<void> {
    const epoch = this.projectionEpoch;
    if (this.contentRevision === null) {
      const row = await this.loadDocumentRow(this.name);
      if (!row) return;
      this.contentRevision = row.content_revision;
    }
    if (epoch !== this.projectionEpoch) return;
    const snapshot = Y.encodeStateAsUpdate(this.document);
    await this.saveSnapshot(snapshot, this.contentRevision);
    if (epoch !== this.projectionEpoch) return;
    await this.ctx.storage.put(PROJECTION_OUTBOX_KEY, {
      attempts: 0,
      nextAttemptAt: Date.now(),
    } satisfies ProjectionOutbox);
    await this.scheduleAlarm(Date.now());
    await this.flushProjection();
  }

  private flushProjection(): Promise<void> {
    if (this.projectionFlush) {
      this.projectionFlushRequested = true;
      return this.projectionFlush;
    }
    const run = async () => {
      do {
        this.projectionFlushRequested = false;
        await this.flushProjectionOnce();
      } while (this.projectionFlushRequested);
    };
    const promise = run();
    this.projectionFlush = promise;
    void promise.then(
      () => {
        if (this.projectionFlush === promise) this.projectionFlush = null;
      },
      () => {
        if (this.projectionFlush === promise) this.projectionFlush = null;
      },
    );
    return promise;
  }

  private async flushProjectionOnce(): Promise<void> {
    const pending = await this.ctx.storage.get<ProjectionOutbox>(PROJECTION_OUTBOX_KEY);
    if (!pending) return;
    const epoch = this.projectionEpoch;
    const documentId = this.name;
    if (!isPublicId(documentId)) {
      await this.ctx.storage.delete(PROJECTION_OUTBOX_KEY);
      return;
    }

    if (this.contentRevision === null) {
      const row = await this.loadDocumentRow(documentId);
      if (!row) {
        await this.clearSnapshotAndOutbox();
        return;
      }
      if (epoch !== this.projectionEpoch) return;
      this.contentRevision = row.content_revision;
    }

    try {
      const projection = await projectCollaborationDocument(this.document);
      if (epoch !== this.projectionEpoch) return;
      const result = await projectCollaborationContent(
        this.env.DB,
        documentId,
        projection,
        this.contentRevision,
      );
      if (epoch !== this.projectionEpoch) return;
      if (result.kind === 'missing') {
        await this.clearSnapshotAndOutbox();
        return;
      }
      if (result.kind === 'conflict') {
        await recordCollaborationEvent(this.env.DB, {
          documentId,
          type: 'projection_failed',
          details: {
            reason: 'content_revision_conflict',
            expectedContentRevision: this.contentRevision,
            actualContentRevision: result.contentRevision,
          },
        });
        await this.resetFromDatabase(documentId);
        return;
      }

      this.contentRevision = result.contentRevision;
      await this.updateSnapshotRevision(result.contentRevision);
      if (!this.projectionFlushRequested) {
        await this.ctx.storage.delete(PROJECTION_OUTBOX_KEY);
      }
      if (pending.attempts > 0) {
        await recordCollaborationEvent(this.env.DB, {
          documentId,
          type: 'projection_recovered',
          details: { attempts: pending.attempts },
        });
      }
    } catch (error) {
      if (epoch !== this.projectionEpoch) return;
      const attempts = pending.attempts + 1;
      const delay = Math.min(
        PROJECTION_RETRY_BASE_MS * 2 ** Math.min(attempts - 1, 4),
        PROJECTION_RETRY_MAX_MS,
      );
      const retry = {
        attempts,
        nextAttemptAt: Date.now() + delay,
      } satisfies ProjectionOutbox;
      await this.ctx.storage.put(PROJECTION_OUTBOX_KEY, retry);
      await this.scheduleAlarm(retry.nextAttemptAt);
      console.error(`[collaboration] failed to project room ${documentId}:`, error);
      await recordCollaborationEvent(this.env.DB, {
        documentId,
        type: 'projection_failed',
        details: {
          attempts,
          error: error instanceof Error ? error.name : 'unknown',
        },
      });
    }
  }

  private async loadDocumentRow(documentId: string): Promise<DocumentContentRow | null> {
    if (!isPublicId(documentId)) return null;
    return this.env.DB.prepare(
      `SELECT content_json, content_revision
       FROM documents
       WHERE public_id = ? AND deleted_at IS NULL`,
    )
      .bind(documentId)
      .first<DocumentContentRow>();
  }

  private async seedFromRow(row: DocumentContentRow): Promise<void> {
    const documentId = this.name;
    if (!isPublicId(documentId)) return;
    const content = parseDocumentContent(row.content_json);
    if (!content) return;
    try {
      Y.applyUpdate(this.document, collaborationSeedFromContent(content));
      this.contentRevision = row.content_revision;
    } catch (error) {
      console.error(`[collaboration] failed to seed room ${this.name}:`, error);
      this.ctx.waitUntil(
        recordCollaborationEvent(this.env.DB, {
          documentId,
          type: 'seed_failed',
          details: { error: error instanceof Error ? error.name : 'unknown' },
        }),
      );
    }
  }

  private async resetFromDatabase(documentId: string): Promise<void> {
    if (!isPublicId(documentId)) return;
    const epoch = ++this.projectionEpoch;
    this.projectionFlushRequested = false;
    const row = await this.loadDocumentRow(documentId);
    if (!row) {
      await this.clearSnapshotAndOutbox();
      return;
    }
    const content = parseDocumentContent(row.content_json);
    if (!content) {
      await this.clearSnapshotAndOutbox();
      return;
    }
    const baselineDocument = new Y.Doc();
    try {
      const seed = collaborationSeedFromContent(content);
      Y.applyUpdate(baselineDocument, seed);
      const projection = await projectCollaborationDocument(baselineDocument);
      const recorded = await recordCollaborationProjectionBaseline(
        this.env.DB,
        documentId,
        projection,
        row.content_revision,
      );
      if (epoch !== this.projectionEpoch || !recorded) return;
      this.unstable_replaceDocument(seed, () => 'XmlFragment');
      this.contentRevision = row.content_revision;
    } catch (error) {
      console.error(`[collaboration] failed to reset room ${documentId}:`, error);
    } finally {
      baselineDocument.destroy();
    }
    await this.clearSnapshotAndOutbox();
  }

  private async loadSnapshot(): Promise<{ update: Uint8Array; meta: SnapshotMeta | null } | null> {
    const documentId = this.name;
    if (!isPublicId(documentId)) return null;
    const meta = await this.ctx.storage.get<SnapshotMeta>(SNAPSHOT_META_KEY);
    if (meta?.chunks) {
      const keys = Array.from(
        { length: meta.chunks },
        (_, index) => `${SNAPSHOT_CHUNK_PREFIX}${meta.generation}:${index}`,
      );
      const values = await this.ctx.storage.get<ArrayBuffer>(keys);
      const chunks = keys.map((key) => values.get(key));
      if (chunks.some((chunk) => !chunk)) {
        console.error(`[collaboration] snapshot for ${this.name} is incomplete`);
        this.ctx.waitUntil(
          recordCollaborationEvent(this.env.DB, {
            documentId,
            type: 'snapshot_incomplete',
          }),
        );
        return null;
      }
      const size = chunks.reduce((total, chunk) => total + (chunk?.byteLength ?? 0), 0);
      const merged = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        if (!chunk) continue;
        merged.set(new Uint8Array(chunk), offset);
        offset += chunk.byteLength;
      }
      return { update: merged, meta };
    }

    const legacy = await this.ctx.storage.get<ArrayBuffer>(LEGACY_SNAPSHOT_KEY);
    return legacy ? { update: new Uint8Array(legacy), meta: null } : null;
  }

  private async saveSnapshot(snapshot: Uint8Array, contentRevision: number): Promise<void> {
    const previous = await this.ctx.storage.get<SnapshotMeta>(SNAPSHOT_META_KEY);
    const generation = crypto.randomUUID();
    const chunks: ArrayBuffer[] = [];
    for (let offset = 0; offset < snapshot.byteLength; offset += SNAPSHOT_CHUNK_SIZE) {
      chunks.push(snapshot.slice(offset, offset + SNAPSHOT_CHUNK_SIZE).buffer as ArrayBuffer);
    }
    await Promise.all(
      chunks.map((chunk, index) =>
        this.ctx.storage.put(`${SNAPSHOT_CHUNK_PREFIX}${generation}:${index}`, chunk),
      ),
    );
    await this.ctx.storage.put(SNAPSHOT_META_KEY, {
      generation,
      chunks: chunks.length,
      contentRevision,
    } satisfies SnapshotMeta);

    const staleKeys: string[] = [LEGACY_SNAPSHOT_KEY];
    if (previous) {
      staleKeys.push(
        ...Array.from(
          { length: previous.chunks },
          (_, index) => `${SNAPSHOT_CHUNK_PREFIX}${previous.generation}:${index}`,
        ),
      );
    }
    await this.ctx.storage.delete(staleKeys);
  }

  private async updateSnapshotRevision(contentRevision: number): Promise<void> {
    const meta = await this.ctx.storage.get<SnapshotMeta>(SNAPSHOT_META_KEY);
    if (!meta) return;
    await this.ctx.storage.put(SNAPSHOT_META_KEY, {
      ...meta,
      contentRevision,
    } satisfies SnapshotMeta);
  }

  private async clearSnapshotAndOutbox(): Promise<void> {
    const meta = await this.ctx.storage.get<SnapshotMeta>(SNAPSHOT_META_KEY);
    const staleKeys: string[] = [LEGACY_SNAPSHOT_KEY, SNAPSHOT_META_KEY, PROJECTION_OUTBOX_KEY];
    if (meta) {
      staleKeys.push(
        ...Array.from(
          { length: meta.chunks },
          (_, index) => `${SNAPSHOT_CHUNK_PREFIX}${meta.generation}:${index}`,
        ),
      );
    }
    await this.ctx.storage.delete(staleKeys);
  }
}
