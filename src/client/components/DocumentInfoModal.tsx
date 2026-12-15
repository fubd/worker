import { Modal } from 'antd';
import { CalendarClock, CalendarPlus, Folder, GitBranch, Hash, Pilcrow, Type } from 'lucide-react';
import { useEditorState } from '@tiptap/react';

import { formatDate } from '../format';
import { displayTitle } from '../workspace/document-utils';
import { useWorkspaceStore } from '../workspace/store';
import { documentWordCount } from '../workspace-utils';
import type { Editor } from '@tiptap/react';
import type { DocumentRecord } from '@/shared/types';

const DOCUMENT_DATE_FORMAT: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
};

export function DocumentInfoModal({
  activeDocument,
  activeFolderName,
  editor,
}: {
  activeDocument: DocumentRecord;
  activeFolderName: string;
  editor: Editor | null;
}) {
  const open = useWorkspaceStore((state) => state.documentInfoOpen);
  const editorTitle = useWorkspaceStore((state) => state.editorTitle);
  const patch = useWorkspaceStore((state) => state.patch);

  return (
    <Modal
      open={open}
      title="文档信息"
      width={480}
      centered
      footer={null}
      className="swan-safe-modal swan-document-info-modal"
      onCancel={() => patch({ documentInfoOpen: false })}
    >
      <dl className="swan-document-info-list">
        <div>
          <dt>
            <Type className="swan-icon-tone-blue" aria-hidden="true" size={14} strokeWidth={1.8} />
            标题
          </dt>
          <dd>{displayTitle(editorTitle, activeDocument.title)}</dd>
        </div>
        <div>
          <dt>
            <Hash
              className="swan-icon-tone-violet"
              aria-hidden="true"
              size={14}
              strokeWidth={1.8}
            />
            文档编号
          </dt>
          <dd>
            <code>{activeDocument.id}</code>
          </dd>
        </div>
        <div>
          <dt>
            <Folder
              className="swan-icon-tone-amber"
              aria-hidden="true"
              size={14}
              strokeWidth={1.8}
            />
            所在位置
          </dt>
          <dd>{activeFolderName}</dd>
        </div>
        <div>
          <dt>
            <CalendarPlus
              className="swan-icon-tone-teal"
              aria-hidden="true"
              size={14}
              strokeWidth={1.8}
            />
            创建时间
          </dt>
          <dd>{formatDate(activeDocument.createdAt, DOCUMENT_DATE_FORMAT, '未知')}</dd>
        </div>
        <div>
          <dt>
            <CalendarClock
              className="swan-icon-tone-teal"
              aria-hidden="true"
              size={14}
              strokeWidth={1.8}
            />
            最后更新
          </dt>
          <dd>{formatDate(activeDocument.updatedAt, DOCUMENT_DATE_FORMAT, '未知')}</dd>
        </div>
        <div>
          <dt>
            <GitBranch
              className="swan-icon-tone-blue"
              aria-hidden="true"
              size={14}
              strokeWidth={1.8}
            />
            当前版本
          </dt>
          <dd>第 {activeDocument.version} 版</dd>
        </div>
        <div>
          <dt>
            <Pilcrow
              className="swan-icon-tone-slate"
              aria-hidden="true"
              size={14}
              strokeWidth={1.8}
            />
            字数
          </dt>
          <dd>
            <DocumentInfoWordCount editor={editor} contentText={activeDocument.contentText} /> 字
          </dd>
        </div>
      </dl>
    </Modal>
  );
}

function DocumentInfoWordCount({
  editor,
  contentText,
}: {
  editor: Editor | null;
  contentText: string;
}) {
  if (!editor) return <>{documentWordCount(contentText)}</>;
  return <EditorWordCount editor={editor} />;
}

function EditorWordCount({ editor }: { editor: Editor }) {
  const count = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => currentEditor.storage.characterCount.characters(),
  });
  return <>{count}</>;
}
