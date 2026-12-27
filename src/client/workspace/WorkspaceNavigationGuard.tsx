import { useEffect, useRef } from 'react';
import { useBeforeUnload, useBlocker, type Blocker } from 'react-router';

import { useWorkspaceStore, workspaceRuntime } from './store';

type BlockedNavigation = Extract<Blocker, { state: 'blocked' }>;

function hasPendingChanges(): boolean {
  const state = useWorkspaceStore.getState();
  return (
    state.revision > state.savedRevision ||
    state.saveQueued ||
    state.saveState === 'saving' ||
    workspaceRuntime.savePromise !== null
  );
}

/**
 * 工作区导航屏障：离开当前文档前先等待未保存内容提交。
 * 搜索、视图切换、通知、账号页和浏览器前进后退都经过同一入口。
 */
export function WorkspaceNavigationGuard() {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search) &&
      hasPendingChanges(),
  );
  const blockedRef = useRef<BlockedNavigation | null>(null);
  if (blocker.state === 'blocked') blockedRef.current = blocker;

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    const pending = blockedRef.current;
    if (!pending) return;
    blockedRef.current = null;
    let active = true;
    void useWorkspaceStore
      .getState()
      .savePendingChanges()
      .then((saved) => {
        if (!active) return;
        if (saved) pending.proceed();
        else pending.reset();
      });
    return () => {
      active = false;
    };
  }, [blocker.state]);

  useBeforeUnload((event) => {
    if (!hasPendingChanges()) return;
    event.preventDefault();
    event.returnValue = '';
  });

  return null;
}
