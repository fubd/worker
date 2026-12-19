import YProvider from 'y-partyserver/provider';
import * as Y from 'yjs';

import { API_UPSTREAM_ORIGIN } from '@/shared/api-config';
import type { PublicId } from '@/shared/ids';
import type { AuthUser } from '@/shared/types';
import { api, ApiError } from '../api/client';
import { errorMessage } from '../errors';
import { markPerformance } from '../performance';
import {
  cacheCollaborationTicket,
  forgetCollaborationTicket,
  getCachedCollaborationTicket,
} from './ticket-cache';
import {
  getPreferredCollaborationHost,
  prefetchPreferredIpConfig,
  reportPreferredIpResult,
} from '../preferred-ip-config';

type CollaborationStatus = 'connecting' | 'active' | 'fallback' | 'disabled';

export interface CollaborationSession {
  status: CollaborationStatus;
  provider: YProvider | null;
  document: Y.Doc | null;
  user: CollaborationUser | null;
  error: string | null;
}

interface CollaborationUser {
  id: number;
  name: string;
  username: string;
  color: string;
}

const USER_COLORS = [
  '#2f6fe8',
  '#0f9f8f',
  '#d97706',
  '#7c5ce5',
  '#db4b74',
  '#2f8f4e',
  '#be5b20',
  '#3976a8',
] as const;
const CONNECTION_TIMEOUT_MS = 12_000;
const SYNC_TIMEOUT_MS = 6_000;

type CollaborationListener = (session: CollaborationSession) => void;

interface ActiveCollaboration {
  key: string;
  documentId: PublicId;
  session: CollaborationSession;
  listeners: Set<CollaborationListener>;
  dispose: () => void;
}

let activeCollaboration: ActiveCollaboration | null = null;

function defaultCollaborationHost(): string {
  if (typeof window === 'undefined') return new URL(API_UPSTREAM_ORIGIN).host;
  if (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname.startsWith('192.168.')
  ) {
    return `${window.location.hostname}:8787`;
  }
  return new URL(API_UPSTREAM_ORIGIN).host;
}

export async function ensureCollaborationHost(): Promise<void> {
  await prefetchPreferredIpConfig();
}

function collaborationHost(): string {
  return getPreferredCollaborationHost() ?? defaultCollaborationHost();
}

function collaborationUser(user: AuthUser): CollaborationUser {
  const seed = [...user.name].reduce((total, character) => total + character.codePointAt(0)!, 0);
  return {
    id: user.id,
    name: user.name,
    username: user.username ?? '',
    color: USER_COLORS[seed % USER_COLORS.length] ?? USER_COLORS[0],
  };
}

function collaborationKey(documentId: string, user: AuthUser): string {
  return `${user.id}:${documentId}`;
}

function disabledSession(currentUser: AuthUser | null): CollaborationSession {
  return {
    status: 'disabled',
    provider: null,
    document: null,
    user: currentUser ? collaborationUser(currentUser) : null,
    error: null,
  };
}

function pendingSession(currentUser: AuthUser): CollaborationSession {
  return {
    status: 'connecting',
    provider: null,
    document: null,
    user: collaborationUser(currentUser),
    error: null,
  };
}

function publish(record: ActiveCollaboration, session: CollaborationSession): void {
  if (activeCollaboration !== record) return;
  record.session = session;
  for (const listener of record.listeners) listener(session);
}

export function cancelCollaborationSession(documentId?: PublicId): void {
  if (!activeCollaboration) return;
  if (documentId && activeCollaboration.documentId !== documentId) return;
  const record = activeCollaboration;
  activeCollaboration = null;
  record.listeners.clear();
  record.dispose();
}

export function prepareCollaborationSession(
  documentId: PublicId,
  enabled: boolean,
  currentUser: AuthUser | null,
  hostOverride?: string,
): CollaborationSession {
  if (!enabled || !currentUser) {
    cancelCollaborationSession();
    return disabledSession(currentUser);
  }

  const key = collaborationKey(documentId, currentUser);
  if (activeCollaboration?.key === key) return activeCollaboration.session;

  cancelCollaborationSession();
  if (typeof window === 'undefined') return pendingSession(currentUser);
  markPerformance('collaboration.prepare.start', documentId);

  let disposed = false;
  let initialSyncSettled = false;
  let failed = false;
  let retriedWithOfficialHost = false;
  let reported = false;
  let connectedAt = 0;
  let wsStartedAt = 0;
  let connectionTimeout: number | null = null;
  let syncTimeout: number | null = null;
  const preferredHost = getPreferredCollaborationHost();
  const usingPreferredHost = hostOverride === undefined && preferredHost !== null;
  const host = hostOverride ?? collaborationHost();
  const document = new Y.Doc();
  const user = collaborationUser(currentUser);
  const provider = new YProvider(host, documentId, document, {
    connect: false,
    prefix: `/api/collaboration/${documentId}/ws`,
    params: async () => {
      // 阶段二：同一用户/文档在短窗口内复用已签发票据，减少重复 D1 写与请求延迟；
      // 票据期满或被消费后仍由服务端校验并拒绝，失败时重新申请。
      const cached = getCachedCollaborationTicket(documentId, currentUser!.id);
      if (cached) return { ticket: cached };
      const ticket = await api.getCollaborationTicket(documentId);
      if (disposed || activeCollaboration !== record) {
        throw new Error('实时协作请求已取消');
      }
      if (currentUser) {
        if (ticket.expiresAt) {
          cacheCollaborationTicket(documentId, currentUser.id, ticket.token, ticket.expiresAt);
        }
      }
      markPerformance('collaboration.ticket.end', documentId);
      return { ticket: ticket.token };
    },
    maxBackoffTime: 5_000,
  });
  provider.awareness.setLocalStateField('user', user);

  const record: ActiveCollaboration = {
    key,
    documentId,
    session: {
      status: 'connecting',
      provider,
      document,
      user,
      error: null,
    },
    listeners: new Set(),
    dispose: () => {},
  };
  activeCollaboration = record;

  const clearTimeouts = () => {
    if (connectionTimeout !== null) window.clearTimeout(connectionTimeout);
    if (syncTimeout !== null) window.clearTimeout(syncTimeout);
    connectionTimeout = null;
    syncTimeout = null;
  };

  const stopProvider = () => {
    if (disposed) return;
    disposed = true;
    clearTimeouts();
    provider.off('status', handleStatus);
    provider.off('sync', handleSync);
    provider.off('custom-message', handleCustomMessage);
    provider.off('connection-close', handleConnectionClose);
    provider.destroy();
    document.destroy();
  };
  record.dispose = stopProvider;

  const reportResult = (ok: boolean, error?: string) => {
    if (reported) return;
    reported = true;
    reportPreferredIpResult({
      host,
      ok,
      wsOpenMs: connectedAt ? Math.round((connectedAt - wsStartedAt) * 10) / 10 : null,
      syncMs: connectedAt ? Math.round((performance.now() - connectedAt) * 10) / 10 : null,
      error: error ?? null,
    });
  };

  const fallback = (error: unknown, retryable = true) => {
    if (disposed || failed) return;
    failed = true;
    initialSyncSettled = true;
    stopProvider();
    publish(record, {
      status: 'fallback',
      provider: null,
      document: null,
      user,
      error: errorMessage(error, '实时协作暂时不可用'),
    });
    reportResult(false, errorMessage(error, '实时协作暂时不可用'));

    if (usingPreferredHost && retryable && !retriedWithOfficialHost) {
      retriedWithOfficialHost = true;
      const listeners = [...record.listeners];
      window.setTimeout(() => {
        if (activeCollaboration !== record) return;
        cancelCollaborationSession(documentId);
        const next = prepareCollaborationSession(
          documentId,
          enabled,
          currentUser,
          defaultCollaborationHost(),
        );
        const nextRecord = activeCollaboration;
        if (!nextRecord) return;
        for (const listener of listeners) {
          nextRecord.listeners.add(listener);
          listener(next);
        }
      }, 250);
    }
  };

  const handleStatus = ({ status }: { status?: string }) => {
    if (status !== 'connected' || disposed || initialSyncSettled) return;
    connectedAt = performance.now();
    markPerformance('collaboration.connected', documentId);
    if (connectionTimeout !== null) {
      window.clearTimeout(connectionTimeout);
      connectionTimeout = null;
    }
    if (syncTimeout !== null) return;
    syncTimeout = window.setTimeout(
      () => fallback(new Error('实时协作同步超时，内容仍会保存')),
      SYNC_TIMEOUT_MS,
    );
  };

  const handleSync = (synced: boolean) => {
    if (!synced || disposed || initialSyncSettled) return;
    initialSyncSettled = true;
    clearTimeouts();
    markPerformance('collaboration.synced', documentId);
    reportResult(true);
    publish(record, { status: 'active', provider, document, user, error: null });
  };

  const handleCustomMessage = (message: string) => {
    try {
      const payload = JSON.parse(message) as { type?: unknown; message?: unknown };
      if (payload.type === 'access-revoked') {
        fallback(
          new Error(typeof payload.message === 'string' ? payload.message : '实时编辑权限已失效'),
          false,
        );
      }
    } catch {
      // 其他协作扩展消息由对应功能处理。
    }
  };

  const handleConnectionClose = (event: CloseEvent) => {
    if (event.code === 4003) {
      fallback(new Error(event.reason || '实时编辑权限已失效'), false);
      return;
    }
    if (disposed || failed) return;

    // 握手失败时浏览器不会暴露 HTTP 状态。连接断开后重新申请票据：
    // 403/404 表示访问权限已被撤销；网络错误则保留连接，等待 provider 自动重连。
    if (currentUser) forgetCollaborationTicket(documentId, currentUser.id);
    window.setTimeout(() => {
      if (disposed || failed) return;
      void api.getCollaborationTicket(documentId).catch((error: unknown) => {
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
          fallback(error, false);
        }
      });
    }, 250);
  };

  provider.on('status', handleStatus);
  provider.on('sync', handleSync);
  provider.on('custom-message', handleCustomMessage);
  provider.on('connection-close', handleConnectionClose);
  connectionTimeout = window.setTimeout(
    () => fallback(new Error('实时协作响应超时，内容仍会保存')),
    CONNECTION_TIMEOUT_MS,
  );
  wsStartedAt = performance.now();
  void provider.connect().catch(fallback);

  return record.session;
}

export function subscribeCollaborationSession(
  documentId: string,
  currentUser: AuthUser,
  listener: CollaborationListener,
): () => void {
  if (activeCollaboration?.key !== collaborationKey(documentId, currentUser)) {
    return () => {};
  }
  const record = activeCollaboration;
  record.listeners.add(listener);
  return () => record.listeners.delete(listener);
}
