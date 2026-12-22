import { describe, expect, test } from 'bun:test';

import type { DocumentCommentAnchor } from '../../src/shared/types';
import { resolveAnchorInMap } from '../../src/client/comments/anchor';

function anchor(overrides: Partial<DocumentCommentAnchor>): DocumentCommentAnchor {
  const quote = overrides.quote ?? '需要补充发布步骤';
  const start = overrides.start ?? 0;
  return {
    quote,
    prefix: '',
    suffix: '',
    start,
    end: start + quote.length,
    ...overrides,
  };
}

describe('文中评论锚点定位', () => {
  test('优先使用原偏移，正文前面新增内容后按引用和上下文重新定位', () => {
    const original = '发布前检查：需要补充发布步骤，再通知团队。';
    const saved = anchor({
      quote: '需要补充发布步骤',
      prefix: '发布前检查：',
      suffix: '，再通知团队。',
      start: original.indexOf('需要补充发布步骤'),
    });
    expect(resolveAnchorInMap({ text: original, segments: [] }, saved)).toEqual({
      start: saved.start,
      end: saved.end,
    });

    const edited = '新增一段开场白。\n发布前检查：需要补充发布步骤，再通知团队。';
    const resolved = resolveAnchorInMap({ text: edited, segments: [] }, saved);
    expect(resolved).toEqual({
      start: edited.indexOf('需要补充发布步骤'),
      end: edited.indexOf('需要补充发布步骤') + '需要补充发布步骤'.length,
    });
  });

  test('同一句话出现多次时用前后文选择最接近原始位置的一处', () => {
    const text = '第一处：需要补充发布步骤，A。\n第二处：需要补充发布步骤，B。';
    const first = text.indexOf('需要补充发布步骤');
    const second = text.lastIndexOf('需要补充发布步骤');
    const saved = anchor({
      quote: '需要补充发布步骤',
      prefix: '第二处：',
      suffix: '，B。',
      start: second + 3,
    });
    expect(resolveAnchorInMap({ text, segments: [] }, saved)).toEqual({
      start: second,
      end: second + '需要补充发布步骤'.length,
    });
    expect(first).toBeLessThan(second);
  });

  test('引用的原文被修改后返回 null，让评论降级为无法定位而不是标错位置', () => {
    const saved = anchor({ quote: '需要补充发布步骤', start: 4 });
    expect(resolveAnchorInMap({ text: '这段文字已经全部改写了', segments: [] }, saved)).toBeNull();
  });
});
