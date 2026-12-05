import { describe, expect, test } from 'bun:test';
import * as Y from 'yjs';

import { projectCollaborationDocument } from '../../src/worker/collaboration/projection';
import { collaborationSeedFromContent } from '../../src/worker/collaboration/seed';

function createDocument(content: Record<string, unknown>): Y.Doc {
  const document = new Y.Doc();
  Y.applyUpdate(document, collaborationSeedFromContent(content));
  return document;
}

describe('collaboration projection', () => {
  test('生成 D1 需要的 JSON、HTML、纯文本和稳定哈希', async () => {
    const document = createDocument({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: '发布计划' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '先完成', marks: [{ type: 'bold' }] },
            { type: 'text', text: '验证' },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: '检查投影' }] }],
            },
          ],
        },
      ],
    });

    const first = await projectCollaborationDocument(document);
    const second = await projectCollaborationDocument(document);

    expect(first.contentHash).toBe(second.contentHash);
    expect(first.contentHash).toHaveLength(64);
    expect(first.contentText).toBe('发布计划\n先完成验证\n检查投影');
    expect(first.contentHtml).toContain('<h2>发布计划</h2>');
    expect(first.contentHtml).toContain('<strong>先完成</strong>验证');
    expect(first.contentHtml).toContain('<ul><li><p>检查投影</p></li></ul>');
  });

  test('转义正文中的 HTML', async () => {
    const document = createDocument({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '<script>alert("x")</script>' }],
        },
      ],
    });

    const projection = await projectCollaborationDocument(document);
    expect(projection.contentHtml).toBe('<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>');
  });
});
