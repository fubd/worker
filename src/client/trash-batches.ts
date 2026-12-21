import type { DocumentSummary } from '@/shared/types';

export interface TrashBatch {
  /** 同一批级联删除共享 deleted_at；作为分组的稳定键。 */
  id: string;
  documents: DocumentSummary[];
}

/** 保留服务端返回的删除时间倒序，并把同一次删除批次的父子文档归为一组。 */
export function groupTrashBatches(documents: DocumentSummary[]): TrashBatch[] {
  const batches = new Map<string, DocumentSummary[]>();
  for (const document of documents) {
    const id = document.deletedAt ?? document.updatedAt;
    const batch = batches.get(id) ?? [];
    batch.push(document);
    batches.set(id, batch);
  }
  return [...batches.entries()].map(([id, batch]) => ({ id, documents: batch }));
}
