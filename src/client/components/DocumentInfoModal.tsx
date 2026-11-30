import { Modal } from 'antd';

import { displayTitle, formatDocumentDate } from '../workspace/document-utils';
import { useWorkspaceStore } from '../workspace/store';
import type { Editor } from '@tiptap/react';
import type { DocumentRecord } from '@/shared/types';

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

  if (!editor) return null;

  return (
    <Modal
      open={open}
      title="文档信息"
      width={480}
      centered
      footer={null}
      className="swan-document-info-modal"
      onCancel={() => patch({ documentInfoOpen: false })}
    >
      <dl className="swan-document-info-list">
        <div>
          <dt>标题</dt>
          <dd>{displayTitle(editorTitle, activeDocument.title)}</dd>
        </div>
        <div>
          <dt>文档 ID</dt>
          <dd>
            <code>{activeDocument.id}</code>
          </dd>
        </div>
        <div>
          <dt>所在位置</dt>
          <dd>{activeFolderName}</dd>
        </div>
        <div>
          <dt>创建时间</dt>
          <dd>{formatDocumentDate(activeDocument.createdAt)}</dd>
        </div>
        <div>
          <dt>最后更新</dt>
          <dd>{formatDocumentDate(activeDocument.updatedAt)}</dd>
        </div>
        <div>
          <dt>当前版本</dt>
          <dd>第 {activeDocument.version} 版</dd>
        </div>
        <div>
          <dt>字数</dt>
          <dd>{editor.getText().trim().length} 字</dd>
        </div>
      </dl>
    </Modal>
  );
}
