import { describe, expect, test } from 'bun:test';

import { workspaceRequestPath } from '../../src/client/workspace-request';

describe('page bootstrap', () => {
  test('builds the exact workspace request used by the docs loader', () => {
    expect(
      workspaceRequestPath({
        activeId: 'Abcdefghijklmnopqrstuvwx',
        folderId: 'Bcdefghijklmnopqrstuvwxy',
        query: '  雨燕  ',
        sort: 'edited',
      }),
    ).toBe(
      '/api/workspace?activeId=Abcdefghijklmnopqrstuvwx&folder=Bcdefghijklmnopqrstuvwxy&q=%E9%9B%A8%E7%87%95&sort=edited',
    );
  });

  test('encodes special workspace views in the prefetch request', () => {
    expect(
      workspaceRequestPath({
        favoriteOnly: true,
        sort: 'edited',
      }),
    ).toBe('/api/workspace?favorite=1&sort=edited');
  });
});
