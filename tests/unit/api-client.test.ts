import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { api, ApiError } from '../../src/client/api/client';

const originalFetch = globalThis.fetch;

let requests: Array<{ url: URL; init: RequestInit | undefined }> = [];
let responseBody: unknown = {};
let responseStatus = 200;

beforeEach(() => {
  requests = [];
  responseBody = {};
  responseStatus = 200;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      'http://localhost',
    );
    requests.push({ url, init });
    return new Response(JSON.stringify(responseBody), {
      status: responseStatus,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('API 客户端', () => {
  test('文档列表发送排序和游标参数', async () => {
    responseBody = { items: [], nextCursor: null };

    await api.listDocuments({
      query: '雨燕',
      favoriteOnly: true,
      sort: 'activity',
      cursor: 'cursor-1',
    });

    expect(requests).toHaveLength(1);
    const request = requests[0]!;
    expect(request.url.pathname).toBe('/api/documents');
    expect(request.url.searchParams.get('q')).toBe('雨燕');
    expect(request.url.searchParams.get('favorite')).toBe('1');
    expect(request.url.searchParams.get('sort')).toBe('activity');
    expect(request.url.searchParams.get('cursor')).toBe('cursor-1');
  });

  test('共享文档和通知使用 offset 分页', async () => {
    responseBody = { items: [], nextOffset: 30 };
    const shared = await api.listSharedDocuments({ offset: 30, query: ' 笔记 ' });
    expect(shared.nextOffset).toBe(30);

    responseBody = { items: [], nextOffset: 20, unreadCount: 2 };
    const notifications = await api.listNotifications({
      offset: 20,
      unreadOnly: true,
      type: 'mentions',
    });
    expect(notifications.nextOffset).toBe(20);

    expect(requests[0]!.url.pathname).toBe('/api/documents/shared-with-me');
    expect(requests[0]!.url.searchParams.get('offset')).toBe('30');
    expect(requests[0]!.url.searchParams.get('q')).toBe('笔记');
    expect(requests[1]!.url.pathname).toBe('/api/notifications');
    expect(requests[1]!.url.searchParams.get('offset')).toBe('20');
    expect(requests[1]!.url.searchParams.get('unread')).toBe('1');
    expect(requests[1]!.url.searchParams.get('type')).toBe('mentions');
  });

  test('保留服务端 4xx 文案，5xx 使用统一提示', async () => {
    responseStatus = 400;
    responseBody = { error: '分组不存在' };
    const clientError = await api.listDocuments().catch((error: unknown) => error);
    expect(clientError).toBeInstanceOf(ApiError);
    expect((clientError as ApiError).message).toBe('分组不存在');

    responseStatus = 500;
    responseBody = { error: 'SQLITE_ERROR: no such table' };
    const serverError = await api.listDocuments().catch((error: unknown) => error);
    expect((serverError as ApiError).message).toBe('雨燕暂时不可用，请稍后重试');

    responseStatus = 503;
    responseBody = {
      error:
        '今日云端数据库写入额度已用完，请在每日 08:00（北京时间）后重试，或升级 Cloudflare D1 套餐',
    };
    const quotaError = await api.listDocuments().catch((error: unknown) => error);
    expect((quotaError as ApiError).message).toBe(
      '今日云端数据库写入额度已用完，请在每日 08:00（北京时间）后重试，或升级 Cloudflare D1 套餐',
    );
  });
});
