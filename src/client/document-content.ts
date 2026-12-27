import type { JSONContent } from '@tiptap/react';

export const EMPTY_DOCUMENT_CONTENT: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};
