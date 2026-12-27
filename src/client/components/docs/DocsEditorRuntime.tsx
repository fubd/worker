import { useEffect, useLayoutEffect, useRef } from 'react';
import { Button, Dropdown } from 'antd';
import {
  Bold,
  CodeXml,
  Heading1,
  Heading2,
  Italic,
  List,
  ListOrdered,
  MoreVertical,
  Paperclip,
  Quote,
  Redo2,
  Undo2,
} from 'lucide-react';
import CharacterCount from '@tiptap/extension-character-count';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Placeholder from '@tiptap/extension-placeholder';
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

import type { DocumentRecord } from '@/shared/types';
import type { CollaborationSession } from '../../collaboration/session';
import { markPerformance } from '../../performance';
import { formatUpdatedAt, type DocumentMode } from '../../workspace-utils';
import { DocumentLoading } from '../LoadingSkeletons';
import { DocumentTitleInput } from './DocsEditor';
import { DocumentOutline, type DocumentOutlineHeading } from './DocumentOutline';
import { EditorInsertMenu } from './EditorInsertMenu';

const EMPTY_CONTENT: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

type DocsEditorRuntimeProps = {
  activeDocument: DocumentRecord;
  autoFocusTitle: boolean;
  collaboration: CollaborationSession;
  content: JSONContent | null;
  documentMode: DocumentMode;
  editorTitle: string;
  onEditorReady: (editor: Editor | null, runtimeId: symbol) => void;
  onOpenAttachments: () => void;
  onSaveDocument: () => Promise<boolean>;
  onTitleChange: (value: string) => void;
  onUpdate: () => void;
};

export default function DocsEditorRuntime({
  activeDocument,
  autoFocusTitle,
  collaboration,
  content,
  documentMode,
  editorTitle,
  onEditorReady,
  onOpenAttachments,
  onSaveDocument,
  onTitleChange,
  onUpdate,
}: DocsEditorRuntimeProps) {
  const runtimeIdRef = useRef(Symbol('docs-editor-runtime'));
  const editorRef = useRef<Editor | null>(null);
  const latestContentRef = useRef<JSONContent | null>(null);
  const previousCollaborativeRef = useRef<boolean>(false);
  const onEditorReadyRef = useRef(onEditorReady);
  const onSaveDocumentRef = useRef(onSaveDocument);
  const onUpdateRef = useRef(onUpdate);
  const collaborative = collaboration.status === 'active';
  const preservedCollaborativeContent =
    !collaborative &&
    editorRef.current &&
    !editorRef.current.isDestroyed &&
    editorRef.current.storage?.collaboration
      ? (editorRef.current.getJSON() as JSONContent)
      : latestContentRef.current;

  useEffect(() => {
    onEditorReadyRef.current = onEditorReady;
  }, [onEditorReady]);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    onSaveDocumentRef.current = onSaveDocument;
  }, [onSaveDocument]);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          undoRedo: collaborative ? false : undefined,
        }),
        CharacterCount,
        Placeholder.configure({
          placeholder: '开始写点什么，内容会自动保存。',
        }),
        ...(collaborative && collaboration.document
          ? [
              Collaboration.configure({
                document: collaboration.document,
                field: 'default',
                provider: collaboration.provider,
              }),
              CollaborationCaret.configure({
                provider: collaboration.provider,
                user: collaboration.user ?? { name: '协作者', color: '#2f6fe8' },
              }),
            ]
          : []),
      ],
      // 挂载时优先使用待注入内容；pendingContent 已被消费或切换视图后为空时，
      // 用当前文档的持久化正文兜底，避免编辑器以空段落挂载后一直空白。
      content: collaborative
        ? undefined
        : (preservedCollaborativeContent ??
          content ??
          (activeDocument.content as JSONContent | undefined) ??
          EMPTY_CONTENT),
      immediatelyRender: true,
      onCreate: ({ editor: currentEditor }) =>
        onEditorReadyRef.current(currentEditor, runtimeIdRef.current),
      onDestroy: () => onEditorReadyRef.current(null, runtimeIdRef.current),
      shouldRerenderOnTransaction: false,
      editorProps: {
        attributes: {
          class: 'swan-prosemirror',
          role: 'textbox',
          'aria-label': '文档正文',
          spellcheck: 'false',
        },
      },
      onUpdate: ({ editor: currentEditor }) => {
        latestContentRef.current = currentEditor.getJSON() as JSONContent;
        if (collaborative) return;
        onUpdateRef.current();
      },
    },
    [collaborative, collaboration.document, collaboration.provider],
  );

  useLayoutEffect(() => {
    editorRef.current = editor;
    if (editor && !editor.isDestroyed) {
      latestContentRef.current = editor.getJSON() as JSONContent;
    }
  }, [editor]);

  useEffect(() => {
    const wasCollaborative = previousCollaborativeRef.current;
    previousCollaborativeRef.current = collaborative;
    if (!wasCollaborative || collaborative) return;
    onUpdateRef.current();
    void onSaveDocumentRef.current();
  }, [collaborative]);

  useLayoutEffect(() => {
    if (!editor) return;
    if (collaborative) markPerformance('editor.collaborative-ready', activeDocument.id);
  }, [activeDocument.id, collaborative, editor]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(documentMode === 'edit', false);
    editor.view.dom.setAttribute('aria-readonly', String(documentMode !== 'edit'));
  }, [documentMode, editor]);

  if (!editor) return <DocumentLoading label="正在准备编辑器" />;

  return (
    <div className="swan-editor-stage">
      <article className={`swan-editor-page is-${documentMode}-mode`}>
        <DocumentTitleInput
          value={editorTitle}
          mode={documentMode}
          autoFocus={autoFocusTitle}
          onChange={onTitleChange}
        />
        <div className="swan-editor-submeta">
          <span>
            {documentMode === 'edit' ? '最近保存' : '最近更新'}{' '}
            {formatUpdatedAt(activeDocument.updatedAt)}
          </span>
          <i aria-hidden="true">·</i>
          <span>第 {activeDocument.version} 版</span>
          <i aria-hidden="true">·</i>
          <span>
            <EditorCharacterCount editor={editor} /> 字
          </span>
        </div>

        {documentMode === 'edit' && (
          <EditorToolbar editor={editor} onOpenAttachments={onOpenAttachments} />
        )}
        <div className="swan-tiptap">
          <EditorContent editor={editor} />
        </div>
      </article>

      <EditorOutline editor={editor} />
    </div>
  );
}

function EditorCharacterCount({ editor }: { editor: Editor }) {
  return useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => currentEditor.storage.characterCount.characters(),
  });
}

function EditorOutline({ editor }: { editor: Editor }) {
  const headings = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => {
      const items: Array<DocumentOutlineHeading & { pos: number }> = [];
      currentEditor.state.doc.descendants((node, pos) => {
        if (node.type.name !== 'heading') return;
        const level = Number(node.attrs.level);
        const text = node.textContent.trim();
        if (level >= 1 && level <= 3 && text) {
          items.push({ level, pos, text });
        }
      });
      return items;
    },
  });

  const jumpToHeading = (index: number) => {
    const heading = headings[index];
    if (!heading) return;
    const { pos } = heading;
    const node = editor.view.nodeDOM(pos);
    if (!(node instanceof HTMLElement)) return;

    node.scrollIntoView({ behavior: 'auto', block: 'center' });
    if (editor.isEditable) {
      editor
        .chain()
        .setTextSelection(pos + 1)
        .focus()
        .run();
    }
  };

  return <DocumentOutline headings={headings} onJump={jumpToHeading} />;
}

function EditorToolbar({
  editor,
  onOpenAttachments,
}: {
  editor: Editor;
  onOpenAttachments: () => void;
}) {
  const activeFormats = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      h1: currentEditor.isActive('heading', { level: 1 }),
      h2: currentEditor.isActive('heading', { level: 2 }),
      bold: currentEditor.isActive('bold'),
      italic: currentEditor.isActive('italic'),
      bulletList: currentEditor.isActive('bulletList'),
      orderedList: currentEditor.isActive('orderedList'),
      blockquote: currentEditor.isActive('blockquote'),
      codeBlock: currentEditor.isActive('codeBlock'),
      canUndo: currentEditor.can().undo(),
      canRedo: currentEditor.can().redo(),
    }),
  });

  return (
    <div className="swan-editor-toolbar" role="toolbar" aria-label="文档格式">
      <Button
        className="swan-format-secondary"
        size="small"
        type={activeFormats.h1 ? 'primary' : 'text'}
        onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
      >
        H1
      </Button>
      <Button
        className="swan-format-secondary"
        size="small"
        type={activeFormats.h2 ? 'primary' : 'text'}
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
      >
        H2
      </Button>
      <Button
        size="small"
        type={activeFormats.bold ? 'primary' : 'text'}
        icon={<Bold aria-hidden="true" size={16} strokeWidth={1.8} />}
        aria-label="粗体"
        onClick={() => editor.chain().focus().toggleBold().run()}
      />
      <Button
        size="small"
        type={activeFormats.italic ? 'primary' : 'text'}
        icon={<Italic aria-hidden="true" size={16} strokeWidth={1.8} />}
        aria-label="斜体"
        onClick={() => editor.chain().focus().toggleItalic().run()}
      />
      <Button
        size="small"
        type={activeFormats.bulletList ? 'primary' : 'text'}
        icon={<List aria-hidden="true" size={16} strokeWidth={1.8} />}
        aria-label="无序列表"
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      />
      <Button
        size="small"
        type={activeFormats.orderedList ? 'primary' : 'text'}
        icon={<ListOrdered aria-hidden="true" size={16} strokeWidth={1.8} />}
        aria-label="有序列表"
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      />
      <Button
        className="swan-format-secondary"
        size="small"
        type={activeFormats.blockquote ? 'primary' : 'text'}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
      >
        引用
      </Button>
      <Button
        className="swan-format-secondary"
        size="small"
        type={activeFormats.codeBlock ? 'primary' : 'text'}
        icon={<CodeXml aria-hidden="true" size={16} strokeWidth={1.8} />}
        aria-label="代码块"
        onClick={() => editor.chain().focus().toggleCodeBlock().run()}
      />
      <Button
        size="small"
        type="text"
        icon={<Paperclip aria-hidden="true" size={16} strokeWidth={1.8} />}
        aria-label="附件"
        onClick={onOpenAttachments}
      />
      <Dropdown
        trigger={['click']}
        placement="bottomLeft"
        menu={{
          items: [
            {
              key: 'h1',
              label: '一级标题',
              icon: (
                <Heading1
                  className="swan-icon-tone-blue"
                  aria-hidden="true"
                  size={15}
                  strokeWidth={1.8}
                />
              ),
            },
            {
              key: 'h2',
              label: '二级标题',
              icon: (
                <Heading2
                  className="swan-icon-tone-blue"
                  aria-hidden="true"
                  size={15}
                  strokeWidth={1.8}
                />
              ),
            },
            {
              key: 'quote',
              label: '引用',
              icon: (
                <Quote
                  className="swan-icon-tone-violet"
                  aria-hidden="true"
                  size={15}
                  strokeWidth={1.8}
                />
              ),
            },
            {
              key: 'code',
              label: '代码块',
              icon: (
                <CodeXml
                  className="swan-icon-tone-teal"
                  aria-hidden="true"
                  size={15}
                  strokeWidth={1.8}
                />
              ),
            },
          ],
          onClick: ({ key }) => {
            if (key === 'h1') editor.chain().focus().toggleHeading({ level: 1 }).run();
            if (key === 'h2') editor.chain().focus().toggleHeading({ level: 2 }).run();
            if (key === 'quote') editor.chain().focus().toggleBlockquote().run();
            if (key === 'code') editor.chain().focus().toggleCodeBlock().run();
          },
        }}
      >
        <Button
          className="swan-format-more"
          size="small"
          type="text"
          icon={
            <MoreVertical
              className="swan-icon-tone-slate"
              aria-hidden="true"
              size={18}
              strokeWidth={1.8}
            />
          }
          aria-label="更多格式"
        />
      </Dropdown>
      <EditorInsertMenu editor={editor} />
      <span className="swan-editor-toolbar-spacer" />
      <Button
        size="small"
        type="text"
        icon={<Undo2 aria-hidden="true" size={16} strokeWidth={1.8} />}
        aria-label="撤销"
        disabled={!activeFormats.canUndo}
        onClick={() => editor.chain().focus().undo().run()}
      />
      <Button
        size="small"
        type="text"
        icon={<Redo2 aria-hidden="true" size={16} strokeWidth={1.8} />}
        aria-label="重做"
        disabled={!activeFormats.canRedo}
        onClick={() => editor.chain().focus().redo().run()}
      />
    </div>
  );
}
