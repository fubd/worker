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

  test('returns only plain comment fields without suggestion or resolution metadata', () => {
    const comment = toDocumentComment(row(), 7, 'commenter');

    expect(comment.bodyText).toBe('需要补充发布步骤');
    expect(comment).not.toHaveProperty('kind');
    expect(comment).not.toHaveProperty('quoteText');
    expect(comment).not.toHaveProperty('status');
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

  test('accepts only plain comments and strips legacy suggestion fields', () => {
    const plain = commentBody.safeParse({ bodyText: '普通评论' });
    expect(plain.success).toBe(true);
    if (plain.success) expect(plain.data).toEqual({ bodyText: '普通评论', mentionUsernames: [] });

    const legacy = commentBody.safeParse({
      bodyText: '旧客户端提交的建议',
      kind: 'suggestion',
      quoteText: '原句片段',
    });
    expect(legacy.success).toBe(true);
    if (legacy.success) {
      expect(legacy.data).toEqual({ bodyText: '旧客户端提交的建议', mentionUsernames: [] });
      expect(legacy.data).not.toHaveProperty('kind');
      expect(legacy.data).not.toHaveProperty('quoteText');
    }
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
