import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';

import { D1_BOOKMARK_HEADER } from '../../src/shared/d1-bookmark';
import { d1Session } from '../../src/worker/db/session';
import type { AppEnv } from '../../src/worker/types';

function testApp() {
  return new Hono<AppEnv>().use('*', d1Session).get('/', (c) => {
    c.get('db').prepare('SELECT 1');
    return c.json({ ok: true });
  });
}

function fakeEnv() {
  const constraints: string[] = [];
  const db = {
    withSession(constraint: string) {
      constraints.push(constraint);
      return {
        prepare: () => ({}),
        batch: async () => [],
        getBookmark: () => 'next-bookmark',
      };
    },
  } as unknown as D1Database;
  return {
    env: { DB: db } as unknown as Cloudflare.Env,
    constraints,
  };
}

describe('D1 request session', () => {
  test('anchors a new session at the primary and returns its bookmark', async () => {
    const { env, constraints } = fakeEnv();
    const response = await testApp().request('/', {}, env);

    expect(constraints).toEqual(['first-primary']);
    expect(response.headers.get(D1_BOOKMARK_HEADER)).toBe('next-bookmark');
  });

  test('continues from the bookmark supplied by the browser', async () => {
    const { env, constraints } = fakeEnv();
    const response = await testApp().request(
      '/',
      { headers: { [D1_BOOKMARK_HEADER]: 'previous-bookmark' } },
      env,
    );

    expect(constraints).toEqual(['previous-bookmark']);
    expect(response.headers.get(D1_BOOKMARK_HEADER)).toBe('next-bookmark');
  });

  test('ignores malformed bookmarks', async () => {
    const { env, constraints } = fakeEnv();
    await testApp().request(
      '/',
      { headers: { [D1_BOOKMARK_HEADER]: 'not a valid bookmark' } },
      env,
    );

    expect(constraints).toEqual(['first-primary']);
  });
});
