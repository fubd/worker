import { useEffect, useState } from 'react';

import type { PublicId } from '@/shared/ids';
import type { AuthStatus } from '../auth/AuthProvider';
import { loadDocsRouteData, readDocsRouteGeneration, type DocsRouteData } from '../docs-loader';
import { errorMessage } from '../errors';
import { resetWorkspace, useWorkspaceStore } from './store';

interface WorkspaceLoaderEffectsOptions {
  hydrateUser: (user: NonNullable<DocsRouteData['user']>) => void;
  loaderData: DocsRouteData | undefined;
  markUnauthenticated: () => void;
  refresh: () => Promise<void>;
  status: AuthStatus;
  urlActiveId: PublicId | null;
}

export function useWorkspaceLoaderEffects({
  hydrateUser,
  loaderData,
  markUnauthenticated,
  refresh,
  status,
  urlActiveId,
}: WorkspaceLoaderEffectsOptions): void {
  useEffect(() => {
    if (loaderData?.user) {
      hydrateUser(loaderData.user);
      return;
    }
    if (loaderData?.unauthorized) {
      markUnauthenticated();
      return;
    }
    if (loaderData?.error && status === 'loading') void refresh();
  }, [hydrateUser, loaderData, markUnauthenticated, refresh, status]);

  const initialLoaderData = loaderData?.initialPlaceholder ? undefined : loaderData;
  useState(() => {
    if (typeof window === 'undefined') return;
    resetWorkspace(initialLoaderData, urlActiveId);
  });

  // 地址栏是当前文档的最终事实：前进 / 后退、外部链接进入时以它为准。
  useEffect(() => {
    if (useWorkspaceStore.getState().activeId !== urlActiveId) {
      useWorkspaceStore.setState({ activeId: urlActiveId });
    }
  }, [urlActiveId]);

  useEffect(() => {
    if (!loaderData || loaderData.initialPlaceholder) return;
    if (loaderData.unauthorized) return;
    if (loaderData.user && loaderData.user.id !== window.__swanActiveUserId) return;
    useWorkspaceStore.getState().applyLoaderData(loaderData);
  }, [loaderData]);

  useEffect(() => {
    if (!loaderData?.initialPlaceholder) return;
    let cancelled = false;
    const generation = readDocsRouteGeneration();
    useWorkspaceStore.setState({
      documents: [],
      folders: [],
      nextCursor: null,
      listLoading: true,
      loadError: null,
    });

    void loadDocsRouteData(new Request(window.location.href))
      .then((data) => {
        if (cancelled || generation !== readDocsRouteGeneration()) return;
        if (data.unauthorized) {
          markUnauthenticated();
          return;
        }
        if (data.user) hydrateUser(data.user);
        if (data.error) void refresh();
        const store = useWorkspaceStore.getState();
        store.applyLoaderData(data);
        if (data.document?.id === store.activeId) store.applyDocument(data.document);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        useWorkspaceStore.setState({
          listLoading: false,
          loadError: errorMessage(error, '文档列表加载失败'),
        });
        void refresh();
      });

    return () => {
      cancelled = true;
    };
  }, [hydrateUser, loaderData, markUnauthenticated, refresh]);
}
