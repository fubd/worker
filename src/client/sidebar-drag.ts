import type { DragEvent as ReactDragEvent } from 'react';

import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentPlacement } from '@/shared/types';

const SIDEBAR_DRAG_TYPE = 'application/x-swan-sidebar-item';

export interface SidebarDragPayload {
  kind: 'document' | 'folder';
  id: PublicId;
  label: string;
}

export type DocumentDropPlacement = DocumentPlacement | 'inside';

function createDragPreview(source: HTMLElement, payload: SidebarDragPayload) {
  const preview = document.createElement('div');
  preview.className = 'swan-drag-preview';
  let content: HTMLElement | null = null;
  if (payload.kind === 'folder') {
    const row = source.querySelector<HTMLElement>('.swan-folder-row');
    if (row) content = row.cloneNode(true) as HTMLElement;
  } else {
    content = source.cloneNode(true) as HTMLElement;
    content.classList.remove('has-actions', 'has-add-action', 'is-dragging', 'is-selected');
    content.querySelectorAll('.swan-sidebar-doc-actions').forEach((element) => element.remove());
  }
  if (!content) return null;
  const rect = (
    payload.kind === 'folder'
      ? (source.querySelector<HTMLElement>('.swan-folder-row') ?? source)
      : source
  ).getBoundingClientRect();
  preview.style.width = `${rect.width}px`;
  preview.style.height = `${rect.height}px`;
  preview.appendChild(content);
  document.body.appendChild(preview);
  return preview;
}

export function beginSidebarDrag(event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) {
  const serialized = JSON.stringify(payload);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData(SIDEBAR_DRAG_TYPE, serialized);
  event.dataTransfer.setData('text/plain', serialized);

  const row = event.currentTarget.closest(
    payload.kind === 'folder' ? '.swan-folder-item' : '.swan-sidebar-doc',
  );
  if (row instanceof HTMLElement) {
    const preview = createDragPreview(row, payload);
    if (preview) {
      const target =
        payload.kind === 'folder'
          ? (row.querySelector<HTMLElement>('.swan-folder-row') ?? row)
          : row;
      const rect = target.getBoundingClientRect();
      const offsetX = Math.min(
        Math.max(event.clientX - rect.left, 10),
        Math.max(rect.width - 10, 10),
      );
      const offsetY = Math.min(
        Math.max(event.clientY - rect.top, 10),
        Math.max(rect.height - 10, 10),
      );
      event.dataTransfer.setDragImage(preview, offsetX, offsetY);
      window.setTimeout(() => preview.remove(), 0);
    } else {
      event.dataTransfer.setDragImage(row, 18, 18);
    }
  }
}

export function readSidebarDrag(event: ReactDragEvent<HTMLElement>): SidebarDragPayload | null {
  const serialized =
    event.dataTransfer.getData(SIDEBAR_DRAG_TYPE) || event.dataTransfer.getData('text/plain');
  if (!serialized) return null;

  try {
    const value = JSON.parse(serialized) as Partial<SidebarDragPayload>;
    if (
      (value.kind === 'document' || value.kind === 'folder') &&
      isPublicId(value.id) &&
      typeof value.label === 'string'
    ) {
      return { kind: value.kind, id: value.id, label: value.label };
    }
  } catch {
    return null;
  }
  return null;
}
