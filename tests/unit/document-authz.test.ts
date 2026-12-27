import { beforeEach, describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import {
  clearDocumentAccessCache,
  resolveDocumentRole,
  roleAllows,
  withDocumentAccess,
} from '../../src/worker/authz/documents';
import type { DocumentRecord } from '../../src/shared/types';
import type { D1Queryable } from '../../src/worker/types';

const DOCUMENT_ID = 'VkErq0SWezxelboOgIQq80kt' as PublicId;

function fakeDatabase(
  row: {
    id: number;
    public_id: PublicId;
    owner_id: number | null;
    deleted_at: string | null;
    owner_username?: string | null;
    owner_name?: string | null;
    owner_avatar_url?: string | null;
  } | null,
  member: { role: string } | null = null,
  folderRole: { role: string } | null = null,
  ancestorRole: { role: string } | null = null,
): D1Queryable {
  return {
    prepare: (sql: string) => ({
      bind: () => ({
        first: async () =>
          sql.includes('JOIN folder_members')
            ? folderRole
            : sql.includes('WITH RECURSIVE ancestors')
              ? ancestorRole
              : sql.includes('FROM document_members')
                ? member
                : row,
      }),
    }),
  } as unknown as D1Queryable;
}

beforeEach(() => clearDocumentAccessCache());

describe('document authorization roles', () => {
  test('orders owner above editor, commenter, and viewer', () => {
    expect(roleAllows('owner', 'viewer')).toBe(true);
    expect(roleAllows('editor', 'commenter')).toBe(true);
    expect(roleAllows('commenter', 'editor')).toBe(false);
    expect(roleAllows('viewer', 'commenter')).toBe(false);
  });

  test('resolves the current owner as an owner', async () => {
    const access = await resolveDocumentRole(
      fakeDatabase({
        id: 12,
        public_id: DOCUMENT_ID,
        owner_id: 7,
        deleted_at: null,
        owner_username: 'owner',
        owner_name: '所有者',
        owner_avatar_url: '',
      }),
      7,
      DOCUMENT_ID,
    );

    expect(access).toEqual({
      id: 12,
      publicId: DOCUMENT_ID,
      ownerId: 7,
      role: 'owner',
      deletedAt: null,
      owner: {
        username: 'owner',
        name: '所有者',
        avatarUrl: '',
      },
    });
  });

  test('does not grant access to another account', async () => {
    const access = await resolveDocumentRole(
      fakeDatabase({
        id: 12,
        public_id: DOCUMENT_ID,
        owner_id: 7,
        deleted_at: null,
      }),
      8,
      DOCUMENT_ID,
    );

    expect(access).toBeNull();
  });

  test('resolves an explicit document member role', async () => {
    const access = await resolveDocumentRole(
      fakeDatabase(
        {
          id: 12,
          public_id: DOCUMENT_ID,
          owner_id: 7,
          deleted_at: null,
        },
        { role: 'commenter' },
      ),
      8,
      DOCUMENT_ID,
    );

    expect(access).toMatchObject({
      ownerId: 7,
      role: 'commenter',
    });
  });

  test('ignores an invalid member role', async () => {
    const access = await resolveDocumentRole(
      fakeDatabase(
        {
          id: 12,
          public_id: DOCUMENT_ID,
          owner_id: 7,
          deleted_at: null,
        },
        { role: 'admin' },
      ),
      8,
      DOCUMENT_ID,
    );

    expect(access).toBeNull();
  });

  test('inherits the highest role from parent document membership', async () => {
    const access = await resolveDocumentRole(
      fakeDatabase(
        {
          id: 12,
          public_id: DOCUMENT_ID,
          owner_id: 7,
          deleted_at: null,
        },
        null,
        null,
        { role: 'commenter' },
      ),
      8,
      DOCUMENT_ID,
    );
    expect(access).toMatchObject({ ownerId: 7, role: 'commenter' });
  });

  test('uses the highest role when direct, ancestor and folder roles differ', async () => {
    const access = await resolveDocumentRole(
      fakeDatabase(
        {
          id: 12,
          public_id: DOCUMENT_ID,
          owner_id: 7,
          deleted_at: null,
        },
        { role: 'viewer' },
        { role: 'commenter' },
        { role: 'editor' },
      ),
      8,
      DOCUMENT_ID,
    );
    expect(access).toMatchObject({ ownerId: 7, role: 'editor' });
  });

  test('does not expose a missing or ownerless document', async () => {
    expect(await resolveDocumentRole(fakeDatabase(null), 7, DOCUMENT_ID)).toBeNull();
    expect(
      await resolveDocumentRole(
        fakeDatabase({
          id: 12,
          public_id: DOCUMENT_ID,
          owner_id: null,
          deleted_at: null,
        }),
        7,
        DOCUMENT_ID,
      ),
    ).toBeNull();
  });
});

describe('document role short cache', () => {
  test('reuses resolved role until cache is invalidated', async () => {
    let calls = 0;
    const db = {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () => {
            calls += 1;
            return sql.includes('FROM document_members')
              ? { role: 'editor' }
              : { id: 12, public_id: DOCUMENT_ID, owner_id: 7, deleted_at: null };
          },
        }),
      }),
    } as unknown as D1Queryable;
    clearDocumentAccessCache();
    const first = await resolveDocumentRole(db, 8, DOCUMENT_ID);
    const second = await resolveDocumentRole(db, 8, DOCUMENT_ID);
    expect(first?.role).toBe('editor');
    expect(second?.role).toBe('editor');
    expect(calls).toBe(3); // 首次：文档 + 直接成员 + 祖先成员并行查询
    clearDocumentAccessCache();
    await resolveDocumentRole(db, 8, DOCUMENT_ID);
    expect(calls).toBe(6); // 清除后重新查询
  });
});

describe('document response access shaping', () => {
  const document = {
    id: DOCUMENT_ID,
    title: '文档',
    excerpt: '',
    parentId: null,
    childCount: 0,
    favorite: false,
    pinned: false,
    sortOrder: 0,
    lastViewedAt: null,
    shareId: 'ShareAAAAAAAAAAAAAAAAAAA',
    version: 1,
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    deletedAt: null,
    content: {},
    contentHtml: '',
    contentText: '',
  } satisfies DocumentRecord;

  test('共享成员拿不到所有者的公开分享 token', () => {
    const access = {
      id: 12,
      publicId: DOCUMENT_ID,
      ownerId: 7,
      role: 'editor' as const,
      deletedAt: null,
      owner: { username: 'owner', name: '所有者', avatarUrl: '' },
    };
    expect(withDocumentAccess(document, access).shareId).toBeNull();
  });

  test('所有者仍能看到自己的分享 token', () => {
    const access = {
      id: 12,
      publicId: DOCUMENT_ID,
      ownerId: 7,
      role: 'owner' as const,
      deletedAt: null,
      owner: { username: 'owner', name: '所有者', avatarUrl: '' },
    };
    expect(withDocumentAccess(document, access).shareId).toBe(document.shareId);
  });
});
