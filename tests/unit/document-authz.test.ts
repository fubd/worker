import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import {
  authorizeOwnedDocuments,
  resolveDocumentRole,
  roleAllows,
} from '../../src/worker/authz/documents';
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
): D1Queryable {
  return {
    prepare: (sql: string) => ({
      bind: () => ({
        first: async () =>
          sql.includes('FROM document_members')
            ? member
            : sql.includes('JOIN folder_members')
              ? folderRole
              : row,
      }),
    }),
  } as unknown as D1Queryable;
}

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

  test('inherits the nearest folder member role when there is no direct document member', async () => {
    const access = await resolveDocumentRole(
      fakeDatabase(
        {
          id: 12,
          public_id: DOCUMENT_ID,
          owner_id: 7,
          deleted_at: null,
        },
        null,
        { role: 'editor' },
      ),
      8,
      DOCUMENT_ID,
    );

    expect(access).toMatchObject({
      ownerId: 7,
      role: 'editor',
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

  test('authorizes a batch of owned documents with one lookup', async () => {
    const secondId = '8mGJmH5mW4wLh2u6bKfD2Q7p' as PublicId;
    let queries = 0;
    const db = {
      prepare: () => {
        queries += 1;
        return {
          bind: () => ({
            all: async () => ({
              results: [
                { public_id: DOCUMENT_ID, owner_id: 7, deleted_at: null },
                { public_id: secondId, owner_id: 7, deleted_at: null },
              ],
            }),
          }),
        };
      },
    } as unknown as D1Queryable;

    expect(await authorizeOwnedDocuments(db, 7, [DOCUMENT_ID, secondId])).toBeNull();
    expect(queries).toBe(1);
  });

  test('rejects a batch containing a missing, deleted, or foreign document', async () => {
    const secondId = '8mGJmH5mW4wLh2u6bKfD2Q7p' as PublicId;
    const db = {
      prepare: () => ({
        bind: () => ({
          all: async () => ({
            results: [
              { public_id: DOCUMENT_ID, owner_id: 7, deleted_at: '2026-01-01T00:00:00.000Z' },
              { public_id: secondId, owner_id: 8, deleted_at: null },
            ],
          }),
        }),
      }),
    } as unknown as D1Queryable;

    expect(await authorizeOwnedDocuments(db, 7, [DOCUMENT_ID])).toEqual({
      status: 404,
      error: '文档不存在',
    });
    expect(
      await authorizeOwnedDocuments(db, 7, [DOCUMENT_ID], { includeDeleted: true }),
    ).toBeNull();
    expect(await authorizeOwnedDocuments(db, 7, [secondId])).toEqual({
      status: 403,
      error: '没有权限执行此操作',
    });
    expect(await authorizeOwnedDocuments(db, 7, ['VkErq0SWezxelboOgIQq80k1' as PublicId])).toEqual({
      status: 404,
      error: '文档不存在',
    });
  });
});
