import { useEffect, useState } from 'react';

import type { PublicId } from '@/shared/ids';
import type { AuthUser } from '@/shared/types';
import type { CollaborationSession } from './session';
import { api } from '../api/client';
import type { CollaborationPresenceResponse } from '@/shared/types';

// presence 短时去重：同一用户/文档在 3 秒内重复挂载复用结果，避免新建/切换时重复请求。
// 成员变化会通过 presenceVersion 依赖重新执行，不复用旧结果。
const PRESENCE_CACHE_TTL_MS = 3_000;
const presenceCache = new Map<string, { value: CollaborationPresenceResponse; at: number }>();
const presenceInFlight = new Map<string, Promise<CollaborationPresenceResponse>>();

function presenceKey(documentId: PublicId, userId: number): string {
  return `${userId}:${documentId}`;
}

async function loadPresence(
  documentId: PublicId,
  userId: number,
  force: boolean,
): Promise<CollaborationPresenceResponse> {
  const key = presenceKey(documentId, userId);
  const cached = presenceCache.get(key);
  if (!force && cached && Date.now() - cached.at < PRESENCE_CACHE_TTL_MS) return cached.value;
  const pending = presenceInFlight.get(key);
  if (pending) return pending;
  const request = api
    .getCollaborationPresence(documentId, { signal: AbortSignal.timeout(5_000) })
    .then((value) => {
      presenceCache.set(key, { value, at: Date.now() });
      return value;
    })
    .finally(() => {
      if (presenceInFlight.get(key) === request) presenceInFlight.delete(key);
    });
  presenceInFlight.set(key, request);
  return request;
}

function initialSession(enabled: boolean, currentUser: AuthUser | null): CollaborationSession {
  if (!enabled || !currentUser) {
    return {
      status: 'disabled',
      provider: null,
      document: null,
      user: null,
      error: null,
    };
  }
  // 连接前先保持安静的 disabled 状态：presence 查询期间不向用户显示
  // “正在连接协作”这类技术过程提示；确认有协作者/在线人数后才进入 connecting。
  return {
    status: 'disabled',
    provider: null,
    document: null,
    user: null,
    error: null,
  };
}

export function useCollaboration(
  documentId: PublicId,
  enabled: boolean,
  currentUser: AuthUser | null,
  presenceVersion = 0,
): CollaborationSession {
  const [session, setSession] = useState<CollaborationSession>(() =>
    initialSession(enabled, currentUser),
  );

  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};

    void import('./session')
      .then(async (collaboration) => {
        if (cancelled) return;
        if (enabled && currentUser) {
          // 阶段二：先查轻量在线状态（不签 ticket、不连 WS）。单人文档默认走 REST 自动保存，
          // 只有存在其他协作者或已有在线连接时才按需建立实时协作连接。
          let shouldConnect: boolean;
          try {
            const presence = await loadPresence(documentId, currentUser.id, presenceVersion > 0);
            shouldConnect = presence.hasCollaborators || presence.connectionCount > 1;
          } catch {
            // 状态查询失败时保守回退为连接协作，保证多人场景正常。
            shouldConnect = true;
          }
          if (cancelled) return;
          if (!shouldConnect) {
            collaboration.cancelCollaborationSession(documentId);
            setSession({
              status: 'disabled',
              provider: null,
              document: null,
              user: null,
              error: null,
            });
            return;
          }
        }
        if (cancelled) return;
        setSession({
          status: 'connecting',
          provider: null,
          document: null,
          user: null,
          error: null,
        });
        await collaboration.ensureCollaborationHost();
        if (cancelled) return;
        const prepared = collaboration.prepareCollaborationSession(
          documentId,
          enabled,
          currentUser,
        );
        setSession(prepared);
        if (enabled && currentUser) {
          unsubscribe = collaboration.subscribeCollaborationSession(
            documentId,
            currentUser,
            setSession,
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSession({
          status: 'fallback',
          provider: null,
          document: null,
          user: null,
          error: '实时协作暂时不可用，内容仍会保存',
        });
      });

    return () => {
      cancelled = true;
      unsubscribe();
      void import('./session')
        .then(({ cancelCollaborationSession }) => {
          cancelCollaborationSession(documentId);
        })
        .catch(() => {});
    };
  }, [currentUser, documentId, enabled, presenceVersion]);

  return session;
}
