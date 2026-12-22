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
    anchor_json: null,
    parent_comment_id: null,
    parent_public_id: null,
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
    expect(comment.anchor).toBeNull();
    expect(comment.parentId).toBeNull();
    expect(comment.replies).toEqual([]);
  });

  test('maps text anchors and reply parent public IDs, hiding deleted anchors', () => {
    const anchor = {
      quote: '发布步骤',
      prefix: '需要补充',
      suffix: '',
      start: 4,
      end: 8,
    };
    const root = toDocumentComment(
      row({ anchor_json: JSON.stringify(anchor), parent_public_id: null }),
      7,
      'commenter',
    );
    expect(root.anchor).toEqual(anchor);
    expect(root.parentId).toBeNull();

    const reply = toDocumentComment(
      row({ public_id: 'Replyabcdefghijklmnopqrst' as PublicId, parent_public_id: COMMENT_ID }),
      7,
      'commenter',
    );
    expect(reply.parentId).toBe(COMMENT_ID);
    expect(reply.anchor).toBeNull();

    const deleted = toDocumentComment(
      row({ anchor_json: JSON.stringify(anchor), deleted_at: '2026-12-05 11:00:00' }),
      7,
      'owner',
    );
    expect(deleted.anchor).toBeNull();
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

  test('accepts only plain comment fields', () => {
    const plain = commentBody.safeParse({ bodyText: '普通评论' });
    expect(plain.success).toBe(true);
    if (plain.success) {
      expect(plain.data).toEqual({
        bodyText: '普通评论',
        mentionUsernames: [],
        parentId: null,
        anchor: null,
      });
    }

    const legacy = commentBody.safeParse({
      bodyText: '旧客户端提交的建议',
      kind: 'suggestion',
      quoteText: '原句片段',
    });
    expect(legacy.success).toBe(false);
    if (!legacy.success) {
      expect(legacy.error.issues[0]?.message).toBe('评论包含不支持的字段，请刷新页面后重试');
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

  test('accepts an anchored comment and a reply parent, rejecting malformed anchors', () => {
    const anchored = commentBody.safeParse({
      bodyText: '这里可以更简洁',
      anchor: {
        quote: '需要补充发布步骤',
        prefix: '',
        suffix: '',
        start: 0,
        end: 8,
      },
    });
    expect(anchored.success).toBe(true);
    if (anchored.success) {
      expect(anchored.data.anchor?.quote).toBe('需要补充发布步骤');
      expect(anchored.data.parentId).toBeNull();
    }
    const reply = commentBody.safeParse({
      bodyText: '同意',
      parentId: COMMENT_ID,
    });
    expect(reply.success).toBe(true);
    if (reply.success) expect(reply.data.parentId).toBe(COMMENT_ID);
    expect(
      commentBody.safeParse({
        bodyText: '坏锚点',
        anchor: { quote: '需要补充', prefix: '', suffix: '', start: 0, end: 3 },
      }).success,
    ).toBe(false);
  });
});
