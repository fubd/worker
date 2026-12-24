import type { DragEvent as ReactDragEvent } from 'react';

import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentPlacement } from '@/shared/types';

const SIDEBAR_DRAG_TYPE = 'application/x-swan-sidebar-item';
const PLACEHOLDER_TRANSITION = 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
const SETTLE_DURATION_MS = 180;

export interface SidebarDragPayload {
  kind: 'document' | 'folder';
  id: PublicId;
  label: string;
}

export type DocumentDropPlacement = DocumentPlacement | 'inside';

interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ActiveDragLayer {
  payload: SidebarDragPayload;
  follower: HTMLElement | null;
  sourceItem: HTMLElement;
  sourceHeight: number;
  offsetX: number;
  offsetY: number;
  pointerX: number;
  pointerY: number;
  touched: Set<HTMLElement>;
  paddedContainer: HTMLElement | null;
  paddedPrevious: string;
  gapRect: RectLike | null;
  settled: boolean;
  cleanupPointer: () => void;
}

let activeLayer: ActiveDragLayer | null = null;

function createDragPreview(source: HTMLElement, payload: SidebarDragPayload) {
  const preview = document.createElement('div');
  preview.className = 'swan-drag-preview swan-drag-follower';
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

function hideNativeDragImage(event: ReactDragEvent<HTMLElement>) {
  const blank = document.createElement('canvas');
  blank.width = 1;
  blank.height = 1;
  blank.style.position = 'fixed';
  document.body.appendChild(blank);
  event.dataTransfer.setDragImage(blank, 0, 0);
  window.setTimeout(() => blank.remove(), 0);
}

function positionFollower(layer: ActiveDragLayer) {
  if (!layer.follower || layer.settled) return;
  const x = layer.pointerX - layer.offsetX;
  const y = layer.pointerY - layer.offsetY;
  layer.follower.style.transform = `translate3d(${x}px, ${y}px, 0)`;
}

export function beginSidebarDrag(event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) {
  removeSidebarDragLayer();
  const serialized = JSON.stringify(payload);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData(SIDEBAR_DRAG_TYPE, serialized);
  event.dataTransfer.setData('text/plain', serialized);

  const row = event.currentTarget.closest<HTMLElement>(
    payload.kind === 'folder' ? '.swan-folder-item' : '.swan-sidebar-doc',
  );
  if (!(row instanceof HTMLElement)) return;
  const sourceItem =
    payload.kind === 'folder' ? row : (row.closest<HTMLElement>('.swan-sidebar-doc-item') ?? row);
  const rect = row.getBoundingClientRect();
  const follower = createDragPreview(row, payload);
  if (follower) hideNativeDragImage(event);
  else event.dataTransfer.setDragImage(row, 18, 18);
  const offsetX = Math.min(Math.max(event.clientX - rect.left, 10), Math.max(rect.width - 10, 10));
  const offsetY = Math.min(Math.max(event.clientY - rect.top, 10), Math.max(rect.height - 10, 10));
  const pointer = { x: event.clientX, y: event.clientY };
  const trackPointer = (dragEvent: DragEvent) => {
    pointer.x = dragEvent.clientX;
    pointer.y = dragEvent.clientY;
    if (!activeLayer) return;
    activeLayer.pointerX = pointer.x;
    activeLayer.pointerY = pointer.y;
    positionFollower(activeLayer);
  };
  window.addEventListener('dragover', trackPointer, true);
  window.addEventListener('dragenter', trackPointer, true);
  const layer: ActiveDragLayer = {
    payload,
    follower,
    sourceItem,
    sourceHeight: Math.max(sourceItem.getBoundingClientRect().height, rect.height),
    offsetX,
    offsetY,
    pointerX: pointer.x,
    pointerY: pointer.y,
    touched: new Set(),
    paddedContainer: null,
    paddedPrevious: '',
    gapRect: null,
    settled: false,
    cleanupPointer: () => {
      window.removeEventListener('dragover', trackPointer, true);
      window.removeEventListener('dragenter', trackPointer, true);
    },
  };
  activeLayer = layer;
  positionFollower(layer);
}

function getDirectDocItems(container: HTMLElement): HTMLElement[] {
  return Array.from(container.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.classList.contains('swan-sidebar-doc-item'),
  );
}

function getCurrentTranslateY(element: HTMLElement): number {
  const transform = window.getComputedStyle(element).transform;
  if (!transform || transform === 'none') return 0;
  return new DOMMatrixReadOnly(transform).m42;
}

function getOriginalRect(element: HTMLElement): RectLike {
  const rect = element.getBoundingClientRect();
  const delta = getCurrentTranslateY(element);
  return {
    left: rect.left,
    top: rect.top - delta,
    width: rect.width,
    height: rect.height,
  };
}

function resetContainerPadding(layer: ActiveDragLayer) {
  if (!layer.paddedContainer) return;
  layer.paddedContainer.classList.remove('is-drag-placeholder-container');
  layer.paddedContainer.style.paddingBottom = layer.paddedPrevious;
  layer.paddedContainer = null;
}

function applyContainerPadding(layer: ActiveDragLayer, container: HTMLElement, height: number) {
  if (layer.paddedContainer !== container) {
    resetContainerPadding(layer);
    layer.paddedContainer = container;
    layer.paddedPrevious = container.style.paddingBottom;
  }
  container.classList.add('is-drag-placeholder-container');
  container.style.paddingBottom = `${height}px`;
}

function setShift(layer: ActiveDragLayer, element: HTMLElement, delta: number) {
  if (!layer.touched.has(element)) {
    layer.touched.add(element);
    element.style.transition = PLACEHOLDER_TRANSITION;
  }
  element.style.transform = delta === 0 ? '' : `translate3d(0, ${delta}px, 0)`;
}

export function clearSidebarDragPlaceholder() {
  if (!activeLayer) return;
  for (const element of activeLayer.touched) {
    element.style.transform = '';
  }
  activeLayer.sourceItem.classList.remove('is-placeholder');
  resetContainerPadding(activeLayer);
  activeLayer.gapRect = null;
}

export function updateSidebarDragPlaceholder(
  targetItem: HTMLElement | null,
  placement: DocumentDropPlacement | null,
) {
  const layer = activeLayer;
  if (
    !layer ||
    layer.payload.kind !== 'document' ||
    !targetItem ||
    (placement !== 'before' && placement !== 'after')
  ) {
    clearSidebarDragPlaceholder();
    return;
  }
  const sourceContainer = layer.sourceItem.parentElement;
  const targetContainer = targetItem.parentElement;
  if (!sourceContainer || !targetContainer || layer.sourceItem === targetItem) {
    clearSidebarDragPlaceholder();
    return;
  }
  const sourceItems = getDirectDocItems(sourceContainer);
  const targetItems = getDirectDocItems(targetContainer);
  const sourceIndex = sourceItems.indexOf(layer.sourceItem);
  const targetIndex = targetItems.indexOf(targetItem);
  if (sourceIndex < 0 || targetIndex < 0) {
    clearSidebarDragPlaceholder();
    return;
  }
  const sourceRect = getOriginalRect(layer.sourceItem);
  const sourceHeight = Math.max(sourceRect.height, layer.sourceHeight);
  layer.sourceHeight = sourceHeight;
  const deltas = new Map<HTMLElement, number>();
  const sameContainer = sourceContainer === targetContainer;
  const itemsInvolved = new Set<HTMLElement>();
  let gapRect: RectLike | null = null;

  if (sameContainer) {
    const listWithoutSource = targetItems.filter((item) => item !== layer.sourceItem);
    const targetWithoutIndex = listWithoutSource.indexOf(targetItem);
    if (targetWithoutIndex < 0) {
      clearSidebarDragPlaceholder();
      return;
    }
    const destinationIndex = targetWithoutIndex + (placement === 'after' ? 1 : 0);
    const originalRects = new Map<HTMLElement, RectLike>();
    for (const item of targetItems) {
      originalRects.set(item, getOriginalRect(item));
      itemsInvolved.add(item);
    }
    if (destinationIndex > sourceIndex) {
      for (let index = sourceIndex; index < destinationIndex; index += 1) {
        const item = listWithoutSource[index];
        if (item) deltas.set(item, -sourceHeight);
      }
    } else if (destinationIndex < sourceIndex) {
      for (let index = destinationIndex; index < sourceIndex; index += 1) {
        const item = listWithoutSource[index];
        if (item) deltas.set(item, sourceHeight);
      }
    }
    const finalOrder = [...listWithoutSource];
    finalOrder.splice(destinationIndex, 0, layer.sourceItem);
    const firstRect = originalRects.get(targetItems[0]);
    if (firstRect) {
      let gapTop = firstRect.top;
      if (destinationIndex > 0) {
        const predecessor = finalOrder[destinationIndex - 1];
        const predecessorRect = originalRects.get(predecessor);
        if (predecessor && predecessorRect) {
          const originalIndex = targetItems.indexOf(predecessor);
          const next = targetItems[originalIndex + 1];
          const nextRect = next ? originalRects.get(next) : undefined;
          const spacing = nextRect
            ? Math.max(0, nextRect.top - (predecessorRect.top + predecessorRect.height))
            : 0;
          gapTop =
            predecessorRect.top + predecessorRect.height + (deltas.get(predecessor) ?? 0) + spacing;
        }
      }
      gapRect = { left: firstRect.left, top: gapTop, width: firstRect.width, height: sourceHeight };
    }
    resetContainerPadding(layer);
  } else {
    for (const item of sourceItems) {
      itemsInvolved.add(item);
    }
    const targetRects = new Map<HTMLElement, RectLike>();
    for (const item of targetItems) {
      targetRects.set(item, getOriginalRect(item));
      itemsInvolved.add(item);
    }
    for (let index = sourceIndex + 1; index < sourceItems.length; index += 1) {
      const item = sourceItems[index];
      if (item) deltas.set(item, -sourceHeight);
    }
    const destinationIndex = targetIndex + (placement === 'after' ? 1 : 0);
    for (let index = destinationIndex; index < targetItems.length; index += 1) {
      const item = targetItems[index];
      if (item) deltas.set(item, sourceHeight);
    }
    const firstRect = targetRects.get(targetItems[0]);
    if (firstRect) {
      let gapTop = firstRect.top;
      if (destinationIndex > 0) {
        const predecessor = targetItems[destinationIndex - 1];
        const predecessorRect = predecessor ? targetRects.get(predecessor) : undefined;
        if (predecessorRect) {
          const next = targetItems[destinationIndex];
          const nextRect = next ? targetRects.get(next) : undefined;
          const spacing = nextRect
            ? Math.max(0, nextRect.top - (predecessorRect.top + predecessorRect.height))
            : 0;
          gapTop = predecessorRect.top + predecessorRect.height + spacing;
        }
      }
      gapRect = { left: firstRect.left, top: gapTop, width: firstRect.width, height: sourceHeight };
    }
    resetContainerPadding(layer);
    applyContainerPadding(layer, targetContainer, sourceHeight);
  }

  for (const element of layer.touched) {
    if (!itemsInvolved.has(element)) setShift(layer, element, 0);
  }
  for (const item of itemsInvolved) {
    setShift(layer, item, deltas.get(item) ?? 0);
  }
  layer.sourceItem.classList.add('is-placeholder');
  layer.gapRect = gapRect;
}

export function getSidebarDragGapRect(): RectLike | null {
  return activeLayer?.gapRect ?? null;
}

export function settleSidebarDrag(targetRect: RectLike | null): Promise<void> {
  const layer = activeLayer;
  if (!layer) return Promise.resolve();
  layer.settled = true;
  layer.cleanupPointer();
  const follower = layer.follower;
  if (follower && targetRect) {
    follower.style.transition = `transform ${SETTLE_DURATION_MS}ms cubic-bezier(0.2, 0, 0, 1)`;
    follower.style.transform = `translate3d(${targetRect.left}px, ${targetRect.top}px, 0)`;
  }
  return new Promise((resolve) => window.setTimeout(resolve, SETTLE_DURATION_MS));
}

export function removeSidebarDragLayer() {
  const layer = activeLayer;
  if (!layer) return;
  layer.cleanupPointer();
  for (const element of layer.touched) {
    element.style.transition = '';
    element.style.transform = '';
  }
  layer.sourceItem.classList.remove('is-placeholder');
  resetContainerPadding(layer);
  layer.follower?.remove();
  activeLayer = null;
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
