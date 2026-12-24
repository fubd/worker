import type { PublicId } from '@/shared/ids';
import type { StoreContext } from './types';

import { SEARCH_DELAY_MS } from './context';
import { api } from '../../api/client';
import { errorMessage, isUnauthorized } from '../../errors';
import {
  compareManualDocuments,
  docsRoute,
  insertDocumentInManualOrder,
  toSummary,
} from '../document-utils';
import type { WorkspaceState } from './types';

export function createOrderingSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  | 'navigateFromCommandPalette'
  | 'createFromCommandPalette'
  | 'moveDocument'
  | 'reorderDocument'
  | 'changeSearch'
> {
  const { set, get, runtime } = ctx;
  const {
    feedback,
    refreshWorkspace,
    revealDocumentBranch,
    savePendingForCommandPalette,
    updateActiveDocument,
  } = ctx.helpers;

  const findDocumentSummary = (state: WorkspaceState, id: PublicId) =>
    state.documents.find((item) => item.id === id) ??
    Object.values(state.documentChildren)
      .flat()
      .find((item) => item.id === id);

  const applyMovedDocument = (
    state: WorkspaceState,
    summary: ReturnType<typeof toSummary>,
    parentId: PublicId | null,
  ) => {
    const documents = state.documents.filter((item) => item.id !== summary.id);
    const documentChildren = Object.fromEntries(
      Object.entries(state.documentChildren).map(([key, items]) => [
        key,
        items.filter((item) => item.id !== summary.id),
      ]),
    );
    const expandedDocumentIds = parentId
      ? new Set(state.expandedDocumentIds).add(parentId)
      : state.expandedDocumentIds;
    if (parentId) {
      documentChildren[parentId] = insertDocumentInManualOrder(
        documentChildren[parentId] ?? [],
        summary,
      );
      return { documents, documentChildren, expandedDocumentIds };
    }
    return {
      documents: [...documents, summary].sort(compareManualDocuments),
      documentChildren,
      expandedDocumentIds,
    };
  };

  const applyReorderedDocument = (
    state: WorkspaceState,
    summary: ReturnType<typeof toSummary>,
    target: { id: PublicId },
    placement: 'before' | 'after',
    parentId: PublicId | null,
  ) => {
    const moveWithin = (items: ReturnType<typeof toSummary>[]) => {
      const sourceIndex = items.findIndex((item) => item.id === summary.id);
      const targetIndex = items.findIndex((item) => item.id === target.id);
      if (targetIndex < 0) {
        return sourceIndex < 0 ? items : items.filter((item) => item.id !== summary.id);
      }
      const next = items.filter((item) => item.id !== summary.id);
      const nextTargetIndex = next.findIndex((item) => item.id === target.id);
      next.splice(nextTargetIndex + (placement === 'after' ? 1 : 0), 0, summary);
      return next;
    };
    const documentChildren = Object.fromEntries(
      Object.entries(state.documentChildren).map(([parentKey, items]) => [
        parentKey,
        moveWithin(items),
      ]),
    );
    if (parentId) {
      documentChildren[parentId] = moveWithin(documentChildren[parentId] ?? []);
    }
    return {
      documents: moveWithin(state.documents),
      documentChildren,
      expandedDocumentIds: parentId
        ? new Set(state.expandedDocumentIds).add(parentId)
        : state.expandedDocumentIds,
    };
  };

  return {
    navigateFromCommandPalette: async (path) => {
      if (!(await savePendingForCommandPalette())) return;
      set({ commandPaletteOpen: false });
      runtime.route.navigate(path, { replace: true });
    },
    createFromCommandPalette: async () => {
      set({ commandPaletteOpen: false });
      if (await savePendingForCommandPalette()) await get().createDocument();
    },
    moveDocument: async (document, parentId) => {
      if (get().moving) return;
      const previous = {
        documents: get().documents,
        documentChildren: get().documentChildren,
        expandedDocumentIds: get().expandedDocumentIds,
      };
      const source = findDocumentSummary(get(), document.id);
      if (!source || source.parentId === parentId) return;
      const optimisticSummary = { ...source, parentId };
      set({ moving: true });
      set((state) => applyMovedDocument(state, optimisticSummary, parentId));
      try {
        const updated = await api.moveDocument(document.id, parentId);
        updateActiveDocument(updated);
        set((state) => applyMovedDocument(state, toSummary(updated), updated.parentId));
        void refreshWorkspace();
        if (updated.parentId) {
          void revealDocumentBranch(updated.parentId, {
            requireActive: false,
            expandDocument: true,
          });
        }
        feedback().message.success(parentId === null ? '文档已移到根目录' : '文档已移动');
      } catch (error) {
        set(previous);
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        feedback().message.error(errorMessage(error, '移动文档失败'));
      } finally {
        set({ moving: false });
      }
    },
    reorderDocument: async (document, target, placement) => {
      if (get().moving || document.id === target.id) return;
      const previous = {
        documents: get().documents,
        documentChildren: get().documentChildren,
        expandedDocumentIds: get().expandedDocumentIds,
      };
      const source = findDocumentSummary(get(), document.id);
      if (!source) return;
      const optimisticSummary = { ...source, parentId: target.parentId };
      set({ moving: true });
      set((state) =>
        applyReorderedDocument(state, optimisticSummary, target, placement, target.parentId),
      );
      try {
        const updated = await api.reorderDocument(document.id, target.id, placement);
        updateActiveDocument(updated);
        set((state) =>
          applyReorderedDocument(state, toSummary(updated), target, placement, updated.parentId),
        );
        void refreshWorkspace();
        if (updated.parentId) {
          void revealDocumentBranch(updated.parentId, {
            requireActive: false,
            expandDocument: true,
          });
        }
      } catch (error) {
        set(previous);
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        feedback().message.error(errorMessage(error, '调整文档顺序失败'));
      } finally {
        set({ moving: false });
      }
    },
    changeSearch: (value) => {
      set({ searchDraft: value });
      if (runtime.searchTimer !== null) clearTimeout(runtime.searchTimer);
      runtime.searchTimer = null;
      const { searchParams, searchQuery, navigate } = runtime.route;
      if (value.trim() === searchQuery) return;
      runtime.searchTimer = setTimeout(() => {
        runtime.searchTimer = null;
        const next = new URLSearchParams(searchParams);
        if (value.trim()) next.set('q', value.trim());
        else next.delete('q');
        next.delete('id');
        set({ listLoading: true });
        navigate(docsRoute(null, next), { replace: true });
      }, SEARCH_DELAY_MS);
    },
  };
}
