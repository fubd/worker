import { useEffect, useState } from 'react';

import type { AuthUser } from '@/shared/types';
import type { CollaborationSession } from './session';

export type { CollaborationSession, CollaborationStatus, CollaborationUser } from './session';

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
  documentId: string,
  enabled: boolean,
  currentUser: AuthUser | null,
): CollaborationSession {
  const [session, setSession] = useState<CollaborationSession>(() =>
    initialSession(enabled, currentUser),
  );

  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};

    void import('./session')
      .then((collaboration) => {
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
  }, [currentUser, documentId, enabled]);

  return session;
}
