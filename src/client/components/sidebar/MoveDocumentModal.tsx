import { useMemo, useState } from 'react';
import { Modal, Select } from 'antd';

import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import { isDocumentInSubtree } from '../../workspace/document-utils';

interface MoveDocumentModalProps {
  document: DocumentSummary | null;
  documents: DocumentSummary[];
  allChildDocuments: DocumentSummary[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (document: DocumentSummary, parentId: PublicId | null) => void;
}

export function MoveDocumentModal({
  document,
  documents,
  allChildDocuments,
  busy,
  onClose,
  onConfirm,
}: MoveDocumentModalProps) {
  const [destination, setDestination] = useState<string>('none');
  const options = useMemo(() => {
    if (!document) return [];
    const pool = [...documents, ...allChildDocuments];
    const seen = new Set<PublicId>();
    const items = pool.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return (
        item.id !== document.id &&
        item.parentId !== document.id &&
        !isDocumentInSubtree(pool, document.id, item.id)
      );
    });
    return [
      { value: 'none', label: '根目录' },
      ...items.map((item) => ({
        value: item.id,
        label: item.ancestorTitles?.length
          ? `${item.ancestorTitles.join(' / ')} / ${item.title}`
          : item.title,
      })),
    ];
  }, [allChildDocuments, document, documents]);

  return (
    <Modal
      open={document !== null}
      title="移动文档"
      okText="移动"
      cancelText="取消"
      confirmLoading={busy}
      okButtonProps={{ disabled: destination === (document?.parentId ?? 'none') }}
      onCancel={() => {
        if (!busy) onClose();
      }}
      onOk={() => {
        if (document)
          onConfirm(document, destination === 'none' ? null : (destination as PublicId));
      }}
      destroyOnHidden
      className="swan-safe-modal swan-move-document-modal"
    >
      <p className="swan-move-document-hint">
        选择文档要移动到的位置，可以选择根目录或其他文档下方。
      </p>
      <Select
        showSearch
        optionFilterProp="label"
        value={destination}
        options={options}
        onChange={(value) => setDestination(value)}
        placeholder="选择目标位置"
        style={{ width: '100%' }}
        aria-label="移动到"
      />
    </Modal>
  );
}
