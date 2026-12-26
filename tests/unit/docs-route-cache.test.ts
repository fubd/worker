import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import type { AuthUser, WorkspaceBootstrapResponse } from '../../src/shared/types';
import { api } from '../../src/client/api/client';
import {
  fetchDocsRouteData,
  invalidateDocsRouteCache,
  loadDocsRouteData,
  prefetchDocsRouteData,
  readCachedDocsRouteData,
} from '../../src/client/docs-loader';

const user: AuthUser = {
  id: 1,
  username: 'owner',
  email: null,
  name: '旧名字',
  avatarUrl: '',
  avatarSource: 'none',
  hasPassword: true,
  linkedProviders: [],
};

function workspace(name: string): WorkspaceBootstrapResponse {
  return {
    user: { ...user, name },
    folders: [],
    documents: { items: [], nextCursor: null },
    activeDocument: null,
    documentChildren: {},
  };
}

const request = new Request('http://localhost/docs');
const g = globalThis as {
  window?: { __swanActiveUserId?: number | null; location?: { origin: string } };
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  mock.restore();
  delete g.window;
  invalidateDocsRouteCache();
});

test('账号资料写入后，旧路由缓存和写入前仍在飞的响应都不能覆盖新资料', async () => {
  g.window = { __swanActiveUserId: user.id, location: { origin: 'http://localhost' } };
  let releaseFirst!: (value: WorkspaceBootstrapResponse) => void;
  const first = new Promise<WorkspaceBootstrapResponse>((resolve) => {
    releaseFirst = resolve;
  });
  const prefetch = deferred<WorkspaceBootstrapResponse>();
  let signalFirst!: () => void;
  const firstStarted = new Promise<void>((resolve) => {
    signalFirst = resolve;
  });
  let call = 0;
  const getWorkspace = spyOn(api, 'getWorkspace').mockImplementation(() => {
    const current = call++;
    if (current === 0) {
      signalFirst();
      return first;
    }
    if (current === 1) return prefetch;
    return Promise.resolve(workspace('新名字'));
  });
  const stale = loadDocsRouteData(request);
  await firstStarted;
  const prefetched = loadDocsRouteData(request);
  invalidateDocsRouteCache();
  releaseFirst(workspace('旧名字'));
  expect((await stale).user?.name).toBe('新名字');
  prefetch.resolve(workspace('仍在请求的旧快照'));
  expect((await prefetched).user?.name).toBe('新名字');
  expect(readCachedDocsRouteData(request)?.user?.name).toBe('新名字');

  const fresh = await loadDocsRouteData(request);
  expect(fresh.user?.name).toBe('新名字');
  expect(getWorkspace).toHaveBeenCalledTimes(3);
  prefetchDocsRouteData('/docs');
  expect((await loadDocsRouteData(request)).user?.name).toBe('新名字');
  expect(getWorkspace).toHaveBeenCalledTimes(3);
});

test('退出后迟到的账号响应不会进入新登录用户的路由缓存', async () => {
  g.window = { __swanActiveUserId: user.id };
  let release!: (value: WorkspaceBootstrapResponse) => void;
  const pending = new Promise<WorkspaceBootstrapResponse>((resolve) => {
    release = resolve;
  });
  spyOn(api, 'getWorkspace')
    .mockImplementationOnce(() => pending)
    .mockResolvedValueOnce({ ...workspace('另一个用户'), user: { ...user, id: 2 } });

  const stale = loadDocsRouteData(request);
  await new Promise((resolve) => setTimeout(resolve, 0));
  g.window.__swanActiveUserId = 2;
  invalidateDocsRouteCache();
  release(workspace('旧名字'));
  await stale;
  expect(readCachedDocsRouteData(request)).toBeNull();
  expect((await loadDocsRouteData(request)).user?.id).toBe(2);
});

test('同一 workspace 请求短时间暴增时触发客户端熔断，冷却期内复用上次数据不再请求接口', async () => {
  g.window = { __swanActiveUserId: user.id };
  const getWorkspace = spyOn(api, 'getWorkspace').mockResolvedValue(workspace('正常响应'));
  const query = { activeId: null, searchQuery: '__breaker_test__', view: 'documents' as const };
  for (let index = 0; index < 8; index += 1) {
    const data = await fetchDocsRouteData(query);
    expect(data.user?.name).toBe('正常响应');
  }
  expect(getWorkspace).toHaveBeenCalledTimes(8);
  const cooled = await fetchDocsRouteData(query);
  expect(cooled.user?.name).toBe('正常响应');
  expect(getWorkspace).toHaveBeenCalledTimes(8);
});
