import type { DragEvent as ReactDragEvent } from 'react';

import type { PublicId } from '@/shared/ids';
import type { DocumentPlacement } from '@/shared/types';

const SIDEBAR_DRAG_TYPE = 'application/x-swan-sidebar-item';
const PLACEHOLDER_TRANSITION = 'transform 140ms cubic-bezier(0.2, 0, 0, 1)';
const SETTLE_DURATION_MS = 120;

export interface SidebarDragPayload {
  kind: 'document';
  id: PublicId;
}

export interface SidebarDragRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SidebarDragLayer {
  updatePlaceholder(targetItem: HTMLElement, placement: DocumentPlacement): void;
  clearPlaceholder(): void;
  getGapRect(): SidebarDragRect | null;
  settle(targetRect: SidebarDragRect | null): void;
  remove(): void;
}

interface ActiveDragLayer {
  follower: HTMLElement | null;
  sourceItem: HTMLElement;
  offsetX: number;
  offsetY: number;
  touched: Set<HTMLElement>;
  paddedContainer: HTMLElement | null;
  paddedPrevious: string;
  gapRect: SidebarDragRect | null;
  cleanupPointer: () => void;
}

function createDragPreview(source: HTMLElement) {
  const preview = document.createElement('div');
  preview.className = 'swan-drag-preview swan-drag-follower';
  const content = source.cloneNode(true) as HTMLElement;
  content.classList.remove('has-actions', 'has-add-action', 'is-dragging', 'is-selected');
  content.querySelectorAll('.swan-sidebar-doc-actions').forEach((element) => element.remove());
  const rect = source.getBoundingClientRect();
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

export function beginSidebarDrag(
  event: ReactDragEvent<HTMLElement>,
  payload: SidebarDragPayload,
  row: HTMLElement,
): SidebarDragLayer {
  const serialized = JSON.stringify(payload);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData(SIDEBAR_DRAG_TYPE, serialized);
  event.dataTransfer.setData('text/plain', serialized);

  const sourceItem = row.closest<HTMLElement>('.swan-sidebar-doc-item') ?? row;
  const rect = row.getBoundingClientRect();
  const follower = createDragPreview(row);
  hideNativeDragImage(event);
  const offsetX = Math.min(Math.max(event.clientX - rect.left, 10), Math.max(rect.width - 10, 10));
  const offsetY = Math.min(Math.max(event.clientY - rect.top, 10), Math.max(rect.height - 10, 10));
  const pointer = { x: event.clientX, y: event.clientY };
  const layer: ActiveDragLayer = {
    follower,
    sourceItem,
    offsetX,
    offsetY,
    touched: new Set(),
    paddedContainer: null,
    paddedPrevious: '',
    gapRect: null,
    cleanupPointer: () => {},
  };
  const trackPointer = (dragEvent: DragEvent) => {
    pointer.x = dragEvent.clientX;
    pointer.y = dragEvent.clientY;
    if (!layer.follower) return;
    layer.follower.style.transform = `translate3d(${pointer.x - layer.offsetX}px, ${pointer.y - layer.offsetY}px, 0)`;
  };
  window.addEventListener('dragover', trackPointer, true);
  window.addEventListener('dragenter', trackPointer, true);
  layer.cleanupPointer = () => {
    window.removeEventListener('dragover', trackPointer, true);
    window.removeEventListener('dragenter', trackPointer, true);
  };
  follower.style.transform = `translate3d(${pointer.x - offsetX}px, ${pointer.y - offsetY}px, 0)`;

  return {
    updatePlaceholder: (targetItem, placement) =>
      updateSidebarDragPlaceholder(layer, targetItem, placement),
    clearPlaceholder: () => clearSidebarDragPlaceholder(layer),
    getGapRect: () => layer.gapRect,
    settle: (targetRect) => settleSidebarDrag(layer, targetRect),
    remove: () => removeSidebarDragLayer(layer),
  };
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

function getOriginalRect(element: HTMLElement): SidebarDragRect {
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

function clearSidebarDragPlaceholder(layer: ActiveDragLayer) {
  for (const element of layer.touched) {
    element.style.transform = '';
  }
  layer.sourceItem.classList.remove('is-placeholder');
  resetContainerPadding(layer);
  layer.gapRect = null;
}

function updateSidebarDragPlaceholder(
  layer: ActiveDragLayer,
  targetItem: HTMLElement | null,
  placement: DocumentPlacement,
) {
  if (
    !layer.sourceItem.classList.contains('swan-sidebar-doc-item') ||
    !targetItem ||
    (placement !== 'before' && placement !== 'after')
  ) {
    clearSidebarDragPlaceholder(layer);
    return;
  }
  const sourceContainer = layer.sourceItem.parentElement;
  const targetContainer = targetItem.parentElement;
  if (!sourceContainer || !targetContainer || layer.sourceItem === targetItem) {
    clearSidebarDragPlaceholder(layer);
    return;
  }
  const sourceItems = getDirectDocItems(sourceContainer);
  const targetItems = getDirectDocItems(targetContainer);
  const sourceIndex = sourceItems.indexOf(layer.sourceItem);
  const targetIndex = targetItems.indexOf(targetItem);
  if (sourceIndex < 0 || targetIndex < 0) {
    clearSidebarDragPlaceholder(layer);
    return;
  }
  const sourceRect = getOriginalRect(layer.sourceItem);
  const sourceHeight = sourceRect.height;
  const deltas = new Map<HTMLElement, number>();
  const sameContainer = sourceContainer === targetContainer;
  const itemsInvolved = new Set<HTMLElement>();
  let gapRect: SidebarDragRect | null = null;

  if (sameContainer) {
    const listWithoutSource = targetItems.filter((item) => item !== layer.sourceItem);
    const targetWithoutIndex = listWithoutSource.indexOf(targetItem);
    if (targetWithoutIndex < 0) {
      clearSidebarDragPlaceholder(layer);
      return;
    }
    const destinationIndex = targetWithoutIndex + (placement === 'after' ? 1 : 0);
    const originalRects = new Map<HTMLElement, SidebarDragRect>();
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
    const targetRects = new Map<HTMLElement, SidebarDragRect>();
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

function settleSidebarDrag(layer: ActiveDragLayer, targetRect: SidebarDragRect | null) {
  layer.cleanupPointer();
  const follower = layer.follower;
  layer.follower = null;
  if (follower && targetRect) {
    follower.style.transition = `transform ${SETTLE_DURATION_MS}ms cubic-bezier(0.2, 0, 0, 1), opacity ${SETTLE_DURATION_MS}ms ease`;
    follower.style.transform = `translate3d(${targetRect.left}px, ${targetRect.top}px, 0)`;
    follower.style.opacity = '0';
    window.setTimeout(() => follower.remove(), SETTLE_DURATION_MS + 20);
  } else {
    follower?.remove();
  }
}

function removeSidebarDragLayer(layer: ActiveDragLayer) {
  layer.cleanupPointer();
  for (const element of layer.touched) {
    element.style.transition = '';
    element.style.transform = '';
  }
  layer.sourceItem.classList.remove('is-placeholder');
  resetContainerPadding(layer);
  layer.follower?.remove();
  layer.follower = null;
}
