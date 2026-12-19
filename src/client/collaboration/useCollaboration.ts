import { useEffect, useState } from 'react';

import type { PublicId } from '@/shared/ids';
import type { AuthUser } from '@/shared/types';
import type { CollaborationSession } from './session';
import { api } from '../api/client';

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
  return {
    status: 'connecting',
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
          let shouldConnect = true;
          try {
            const presence = await api.getCollaborationPresence(documentId, {
              signal: AbortSignal.timeout(5_000),
            });
            shouldConnect = presence.hasCollaborators || presence.onlineCount > 1;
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
