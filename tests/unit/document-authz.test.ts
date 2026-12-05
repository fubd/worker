import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import { resolveDocumentRole, roleAllows } from '../../src/worker/authz/documents';
import type { D1Queryable } from '../../src/worker/types';

const DOCUMENT_ID = 'VkErq0SWezxelboOgIQq80kt' as PublicId;

function fakeDatabase(
  row: {
    id: number;
    public_id: PublicId;
    owner_id: number | null;
    deleted_at: string | null;
  } | null,
): D1Queryable {
  return {
    prepare: () => ({
      bind: () => ({
        first: async () => row,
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
