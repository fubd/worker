import { useEffect, useState } from 'react';
import YProvider from 'y-partyserver/provider';
import * as Y from 'yjs';

import { API_UPSTREAM_ORIGIN } from '@/shared/api-config';
import type { AuthUser } from '@/shared/types';
import { api, ApiError } from '../api/client';

export type CollaborationStatus = 'connecting' | 'active' | 'fallback' | 'disabled';

export interface CollaborationSession {
  status: CollaborationStatus;
  provider: YProvider | null;
  document: Y.Doc | null;
  user: CollaborationUser | null;
  error: string | null;
}

export interface CollaborationUser {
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

function collaborationHost(): string {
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

export function collaborationUser(user: AuthUser): CollaborationUser {
  const seed = [...user.name].reduce((total, character) => total + character.codePointAt(0)!, 0);
  return {
    id: user.id,
    name: user.name,
    username: user.username ?? '',
    color: USER_COLORS[seed % USER_COLORS.length] ?? USER_COLORS[0],
  };
}

export function useCollaboration(
  documentId: string,
  enabled: boolean,
  currentUser: AuthUser | null,
): CollaborationSession {
  const [session, setSession] = useState<CollaborationSession>({
    status: enabled ? 'connecting' : 'disabled',
    provider: null,
    document: null,
    user: currentUser ? collaborationUser(currentUser) : null,
    error: null,
  });

  useEffect(() => {
    if (!enabled || !currentUser) {
      setSession({
        status: 'disabled',
        provider: null,
        document: null,
        user: currentUser ? collaborationUser(currentUser) : null,
        error: null,
      });
      return;
    }

    let disposed = false;
    let initialSyncSettled = false;
    let failed = false;
    const document = new Y.Doc();
    const user = collaborationUser(currentUser);
    const provider = new YProvider(collaborationHost(), documentId, document, {
      connect: false,
      prefix: `/api/collaboration/${documentId}/ws`,
      params: async () => ({
        ticket: (await api.getCollaborationTicket(documentId as never)).token,
      }),
      maxBackoffTime: 5_000,
    });
    provider.awareness.setLocalStateField('user', user);

    const fallback = (error: unknown) => {
      if (disposed || failed) return;
      failed = true;
      initialSyncSettled = true;
      provider.destroy();
      setSession({
        status: 'fallback',
        provider: null,
        document: null,
        user,
        error: error instanceof Error ? error.message : '实时协作连接失败',
      });
    };
    let connectionTimeout: number | null = window.setTimeout(
      () => fallback(new Error('实时协作连接超时')),
      CONNECTION_TIMEOUT_MS,
    );
    let syncTimeout: number | null = null;
    const clearTimeouts = () => {
      if (connectionTimeout !== null) window.clearTimeout(connectionTimeout);
      if (syncTimeout !== null) window.clearTimeout(syncTimeout);
      connectionTimeout = null;
      syncTimeout = null;
    };
    const handleStatus = ({ status }: { status?: string }) => {
      if (status !== 'connected' || disposed || initialSyncSettled) return;
      if (connectionTimeout !== null) {
        window.clearTimeout(connectionTimeout);
        connectionTimeout = null;
      }
      if (syncTimeout !== null) return;
      syncTimeout = window.setTimeout(
        () => fallback(new Error('实时协作同步超时')),
        SYNC_TIMEOUT_MS,
      );
    };
    const handleSync = (synced: boolean) => {
      if (!synced || disposed || initialSyncSettled) return;
      initialSyncSettled = true;
      clearTimeouts();
      setSession({ status: 'active', provider, document, user, error: null });
    };
    const handleCustomMessage = (message: string) => {
      try {
        const payload = JSON.parse(message) as { type?: unknown; message?: unknown };
        if (payload.type === 'access-revoked') {
          fallback(
            new Error(typeof payload.message === 'string' ? payload.message : '实时编辑权限已失效'),
          );
        }
      } catch {
        // 其他协作扩展消息由对应功能处理。
      }
    };
    const handleConnectionClose = (event: CloseEvent) => {
      if (event.code === 4003) {
        fallback(new Error(event.reason || '实时编辑权限已失效'));
        return;
      }
      if (!initialSyncSettled || disposed || failed) return;

      // 握手失败时浏览器不会暴露 HTTP 状态。连接断开后重新申请票据：
      // 403/404 表示访问权限已被撤销；网络错误则保留连接，等待 provider 自动重连。
      window.setTimeout(() => {
        if (disposed || failed) return;
        void api.getCollaborationTicket(documentId as never).catch((error: unknown) => {
          if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
            fallback(error);
          }
        });
      }, 250);
    };

    provider.on('status', handleStatus);
    provider.on('sync', handleSync);
    provider.on('custom-message', handleCustomMessage);
    provider.on('connection-close', handleConnectionClose);
    setSession({ status: 'connecting', provider, document, user, error: null });
    void provider.connect().catch(fallback);

    return () => {
      disposed = true;
      clearTimeouts();
      provider.off('status', handleStatus);
      provider.off('sync', handleSync);
      provider.off('custom-message', handleCustomMessage);
      provider.off('connection-close', handleConnectionClose);
      provider.destroy();
      document.destroy();
    };
  }, [currentUser, documentId, enabled]);

  return session;
}
