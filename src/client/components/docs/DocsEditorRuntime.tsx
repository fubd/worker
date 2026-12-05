import { useEffect, useRef, useState } from 'react';
import { Button, Dropdown } from 'antd';
import {
  Bold,
  ChevronRight,
  CodeXml,
  Folder,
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
import { formatUpdatedAt, type DocumentMode } from '../../workspace-utils';
import { DocumentLoading } from '../LoadingSkeletons';
import { OverflowText } from '../OverflowText';
import { DocumentTitleInput } from './DocsEditor';

const EMPTY_CONTENT: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

type DocsEditorRuntimeProps = {
  activeDocument: DocumentRecord;
  activeFolderName: string;
  autoFocusTitle: boolean;
  content: JSONContent | null;
  documentMode: DocumentMode;
  documentPending: boolean;
  editorTitle: string;
  reloadingActiveDocument: boolean;
  onEditorReady: (editor: Editor | null, runtimeId: symbol) => void;
  onOpenAttachments: () => void;
  onTitleChange: (value: string) => void;
  onUpdate: () => void;
};

export default function DocsEditorRuntime({
  activeDocument,
  activeFolderName,
  autoFocusTitle,
  content,
  documentMode,
  documentPending,
  editorTitle,
  reloadingActiveDocument,
  onEditorReady,
  onOpenAttachments,
  onTitleChange,
  onUpdate,
}: DocsEditorRuntimeProps) {
  const runtimeIdRef = useRef(Symbol('docs-editor-runtime'));
  const onEditorReadyRef = useRef(onEditorReady);
  const onUpdateRef = useRef(onUpdate);

  useEffect(() => {
    onEditorReadyRef.current = onEditorReady;
  }, [onEditorReady]);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  const editor = useEditor({
    extensions: [
      StarterKit,
      CharacterCount,
      Placeholder.configure({
        placeholder: '开始写点什么，内容会自动保存。',
      }),
    ],
    content: content ?? EMPTY_CONTENT,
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
    onUpdate: () => onUpdateRef.current(),
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(documentMode === 'edit', false);
    editor.view.dom.setAttribute('aria-readonly', String(documentMode !== 'edit'));
  }, [documentMode, editor]);

  if (!editor) return <DocumentLoading label="正在准备编辑器" />;

  return (
    <div
      className={
        documentPending || reloadingActiveDocument
          ? 'swan-editor-canvas is-document-switching'
          : 'swan-editor-canvas'
      }
      aria-busy={documentPending || reloadingActiveDocument || undefined}
    >
      <div className="swan-editor-stage">
        <aside className="swan-editor-margin">
          <span>DOCUMENT</span>
          <span>{formatUpdatedAt(activeDocument.updatedAt)}</span>
          <span>第 {activeDocument.version} 版</span>
          <span>
            <EditorCharacterCount editor={editor} /> 字
          </span>
        </aside>

        <article className={`swan-editor-page is-${documentMode}-mode`}>
          <span className="swan-editor-kicker">私人笔记 · 写作</span>
          <DocumentTitleInput
            value={editorTitle}
            mode={documentMode}
            autoFocus={autoFocusTitle}
            onChange={onTitleChange}
          />
          <div className="swan-editor-submeta">
            <span>{documentMode === 'edit' ? '更改会自动保存' : '最近更新'}</span>
            <span>
              {documentMode === 'edit' ? '最近保存 ' : ''}
              {formatUpdatedAt(activeDocument.updatedAt)}
            </span>
            <span className="swan-doc-folder">
              <Folder aria-hidden="true" size={13} strokeWidth={1.8} />
              <span className="swan-doc-folder-value">
                <OverflowText text={activeFolderName} className="swan-doc-folder-label" />
              </span>
            </span>
          </div>

          {documentMode === 'edit' && (
            <EditorToolbar editor={editor} onOpenAttachments={onOpenAttachments} />
          )}
          <div className="swan-tiptap">
            <EditorContent editor={editor} />
          </div>
          <div className="swan-editor-meta">
            <span>
              <EditorCharacterCount editor={editor} /> 字
            </span>
            <span>V{activeDocument.version}</span>
          </div>
        </article>

        <DocumentOutline editor={editor} />
      </div>
    </div>
  );
}

function EditorCharacterCount({ editor }: { editor: Editor }) {
  return useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => currentEditor.storage.characterCount.characters(),
  });
}

function DocumentOutline({ editor }: { editor: Editor }) {
  const [collapsed, setCollapsed] = useState(false);
  const headings = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => {
      const items: Array<{ level: number; pos: number; text: string }> = [];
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

  if (headings.length === 0) {
    return <aside className="swan-editor-margin is-right" aria-hidden="true" />;
  }

  const jumpToHeading = (pos: number) => {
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

  return (
    <aside className="swan-editor-margin is-right swan-document-outline" aria-label="文档大纲">
      <div className="swan-document-outline-head">
        {!collapsed && <span>大纲</span>}
        <button
          type="button"
          aria-label={collapsed ? '展开文档大纲' : '收起文档大纲'}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronRight
            className={collapsed ? 'swan-icon-tone-slate' : 'is-expanded swan-icon-tone-slate'}
            aria-hidden="true"
            size={14}
            strokeWidth={1.8}
          />
        </button>
      </div>
      {!collapsed && (
        <nav className="swan-document-outline-list">
          {headings.map((heading) => (
            <button
              type="button"
              className={`swan-document-outline-item is-h${heading.level}`}
              key={`${heading.pos}-${heading.text}`}
              title={heading.text}
              onClick={() => jumpToHeading(heading.pos)}
            >
              {heading.text}
            </button>
          ))}
        </nav>
      )}
    </aside>
  );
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
