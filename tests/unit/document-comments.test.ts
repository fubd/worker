import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import { buildCommentBodyJson, toDocumentComment } from '../../src/worker/db/comments';
import { commentBody } from '../../src/worker/validation';

const COMMENT_ID = 'Abcdefghijklmnopqrstuvwx' as PublicId;

function row(overrides: Partial<Parameters<typeof toDocumentComment>[0]> = {}) {
  return {
    id: 9,
    public_id: COMMENT_ID,
    author_id: 7,
    body_json: buildCommentBodyJson('需要补充发布步骤'),
    body_text: '需要补充发布步骤',
    kind: 'comment' as const,
    quote_text: null,
    status: 'open' as const,
    created_at: '2026-12-05 10:00:00',
    updated_at: '2026-12-05 10:00:00',
    deleted_at: null,
    username: 'writer',
    display_name: '作者',
    avatar_url: '',
    ...overrides,
  };
}

describe('document comments', () => {
  test('allows the author to edit and delete their own comment', () => {
    const comment = toDocumentComment(row(), 7, 'commenter');

    expect(comment.canEdit).toBe(true);
    expect(comment.canDelete).toBe(true);
    expect(comment.author).toEqual({
      username: 'writer',
      name: '作者',
      avatarUrl: '',
    });
  });

  test('allows the owner to delete another member comment without edit access', () => {
    const comment = toDocumentComment(row(), 8, 'owner');

    expect(comment.canEdit).toBe(false);
    expect(comment.canDelete).toBe(true);
  });

  test('hides deleted comment content and actions', () => {
    const comment = toDocumentComment(row({ deleted_at: '2026-12-05 11:00:00' }), 7, 'owner');

    expect(comment.deleted).toBe(true);
    expect(comment.bodyText).toBe('');
    expect(comment.canEdit).toBe(false);
    expect(comment.canDelete).toBe(false);
  });

  test('keeps explicit mention usernames in structured comment content', () => {
    const comment = toDocumentComment(
      row({
        body_json: buildCommentBodyJson('请 @reviewer 看一下', ['reviewer']),
      }),
      7,
      'commenter',
    );

    expect(comment.mentionUsernames).toEqual(['reviewer']);
  });

  test('maps suggestion metadata and clears quote for deleted comments', () => {
    const suggestion = toDocumentComment(
      row({ kind: 'suggestion', quote_text: '原句片段' }),
      7,
      'commenter',
    );
    expect(suggestion.kind).toBe('suggestion');
    expect(suggestion.quoteText).toBe('原句片段');

    const deleted = toDocumentComment(
      row({ kind: 'suggestion', quote_text: '原句片段', deleted_at: '2026-12-05 11:00:00' }),
      7,
      'owner',
    );
    expect(deleted.quoteText).toBeNull();
    expect(deleted.deleted).toBe(true);
  });
});

describe('comment validation', () => {
  test('trims a valid comment', () => {
    const result = commentBody.safeParse({ bodyText: '  继续完善  ' });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.bodyText).toBe('继续完善');
  });

  test('rejects blank and overlong comments', () => {
    expect(commentBody.safeParse({ bodyText: '   ' }).success).toBe(false);
    expect(commentBody.safeParse({ bodyText: 'x'.repeat(2001) }).success).toBe(false);
  });

  test('accepts suggestion kind with quote and defaults ordinary comments', () => {
    const plain = commentBody.safeParse({ bodyText: '普通评论' });
    expect(plain.success).toBe(true);
    if (plain.success) {
      expect(plain.data.kind).toBe('comment');
      expect(plain.data.quoteText).toBeNull();
    }

    const suggestion = commentBody.safeParse({
      bodyText: '建议把这段改得更简洁',
      kind: 'suggestion',
      quoteText: '原句片段',
    });
    expect(suggestion.success).toBe(true);
    if (suggestion.success) {
      expect(suggestion.data.kind).toBe('suggestion');
      expect(suggestion.data.quoteText).toBe('原句片段');
    }
    expect(commentBody.safeParse({ bodyText: 'x', quoteText: 'y'.repeat(501) }).success).toBe(
      false,
    );
  });

  test('limits structured mentions and defaults to an empty list', () => {
    const result = commentBody.safeParse({ bodyText: '继续完善' });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.mentionUsernames).toEqual([]);
    expect(
      commentBody.safeParse({
        bodyText: '继续完善',
        mentionUsernames: Array.from({ length: 21 }, (_, index) => `user${index}`),
      }).success,
    ).toBe(false);
  });
});
