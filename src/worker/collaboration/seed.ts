import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { prosemirrorJSONToYDoc } from 'y-prosemirror';
import * as Y from 'yjs';

const schema = getSchema([StarterKit]);

export function collaborationSeedFromContent(content: Record<string, unknown>): Uint8Array {
  const seed = prosemirrorJSONToYDoc(schema, content, 'default');
  return Y.encodeStateAsUpdate(seed);
}
