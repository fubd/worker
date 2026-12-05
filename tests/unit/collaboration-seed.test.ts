import { describe, expect, test } from 'bun:test';
import * as Y from 'yjs';
import { yDocToProsemirrorJSON } from 'y-prosemirror';

import { collaborationSeedFromContent } from '../../src/worker/collaboration/seed';

describe('collaboration seed', () => {
  test('converts an existing TipTap document into a Yjs room update', () => {
    const content = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: '协作标题' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '已有正文会进入首个协作房间。' }],
        },
      ],
    };
    const document = new Y.Doc();

    Y.applyUpdate(document, collaborationSeedFromContent(content));

    expect(yDocToProsemirrorJSON(document, 'default')).toEqual(content);
  });
});
