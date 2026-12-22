import { create } from 'zustand';

import type { PublicId } from '@/shared/ids';
import type { DocumentComment, DocumentCommentAnchor } from '@/shared/types';
import { api } from '../api/client';
import { errorMessage } from '../errors';

const PAGE_SIZE = 30;
let requestSequence = 0;

interface CreateCommentInput {
  bodyText: string;
  mentionUsernames?: string[];
  parentId?: PublicId | null;
  anchor?: DocumentCommentAnchor | null;
}

interface CommentsStore {
  documentId: PublicId | null;
  comments: DocumentComment[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  nextOffset: number | null;
  canComment: boolean;
  viewerUsername: string | null;
  configure: (
    documentId: PublicId | null,
    canComment: boolean,
    viewerUsername: string | null,
  ) => void;
  reload: () => Promise<void>;
  loadMore: () => Promise<void>;
  createComment: (input: CreateCommentInput) => Promise<DocumentComment>;
  updateComment: (
    commentId: PublicId,
    bodyText: string,
    mentionUsernames?: string[],
  ) => Promise<DocumentComment>;
  deleteComment: (commentId: PublicId) => Promise<void>;
}

function mapThread(
  comments: DocumentComment[],
  commentId: PublicId,
  update: (comment: DocumentComment) => DocumentComment,
): DocumentComment[] {
  return comments.map((root) => {
    if (root.id === commentId) return update(root);
    if (!root.replies.some((reply) => reply.id === commentId)) return root;
    return {
      ...root,
      replies: root.replies.map((reply) => (reply.id === commentId ? update(reply) : reply)),
    };
  });
}

/** 评论数据独立于工作区主状态按需加载，避免把评论实现塞进 docs-page 首屏分包。 */
export const useCommentsStore = create<CommentsStore>((set, get) => ({
  documentId: null,
  comments: [],
  loading: false,
  loadingMore: false,
  error: null,
  nextOffset: null,
  canComment: false,
  viewerUsername: null,

  configure: (documentId, canComment, viewerUsername) => {
    if (get().documentId !== documentId) {
      requestSequence += 1;
      set({
        documentId,
        comments: [],
        loading: Boolean(documentId),
        loadingMore: false,
        error: null,
        nextOffset: null,
        canComment,
        viewerUsername,
      });
      if (documentId) void get().reload();
      return;
    }
    if (get().canComment !== canComment || get().viewerUsername !== viewerUsername) {
      set({ canComment, viewerUsername });
    }
  },

  reload: async () => {
    const documentId = get().documentId;
    if (!documentId) return;
    const sequence = ++requestSequence;
    set({ loading: true, error: null });
    try {
      const result = await api.listDocumentComments(documentId, { limit: PAGE_SIZE });
      if (sequence !== requestSequence || get().documentId !== documentId) return;
      set({
        comments: result.items,
        nextOffset: result.nextOffset,
        canComment: result.canComment,
        loading: false,
      });
    } catch (loadError) {
      if (sequence !== requestSequence || get().documentId !== documentId) return;
      set({ loading: false, error: errorMessage(loadError, '评论加载失败') });
    }
  },

  loadMore: async () => {
    const { documentId, nextOffset, loading, loadingMore } = get();
    if (!documentId || nextOffset === null || loading || loadingMore) return;
    const sequence = requestSequence;
    set({ loadingMore: true });
    try {
      const result = await api.listDocumentComments(documentId, {
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      if (sequence !== requestSequence || get().documentId !== documentId) return;
      set((state) => {
        const existing = new Set(state.comments.map((item) => item.id));
        return {
          comments: [...state.comments, ...result.items.filter((item) => !existing.has(item.id))],
          nextOffset: result.nextOffset,
          loadingMore: false,
        };
      });
    } catch (loadError) {
      if (sequence === requestSequence && get().documentId === documentId) {
        set({ loadingMore: false });
      }
      throw loadError;
    }
  },

  createComment: async (input) => {
    const documentId = get().documentId;
    if (!documentId) throw new Error('文档不存在');
    const created = await api.createDocumentComment(
      documentId,
      input.bodyText,
      input.mentionUsernames ?? [],
      { parentId: input.parentId ?? null, anchor: input.parentId ? null : (input.anchor ?? null) },
    );
    if (get().documentId !== documentId) return created;
    if (created.parentId) {
      const attached = get().comments.some((root) => root.id === created.parentId);
      set((state) => ({
        comments: state.comments.map((root) =>
          root.id === created.parentId ? { ...root, replies: [...root.replies, created] } : root,
        ),
      }));
      if (!attached) await get().reload();
    } else {
      set((state) => ({ comments: [created, ...state.comments] }));
    }
    return created;
  },

  updateComment: async (commentId, bodyText, mentionUsernames = []) => {
    const documentId = get().documentId;
    if (!documentId) throw new Error('文档不存在');
    const updated = await api.updateDocumentComment(
      documentId,
      commentId,
      bodyText,
      mentionUsernames,
    );
    if (get().documentId !== documentId) return updated;
    set((state) => ({
      comments: mapThread(state.comments, commentId, (existing) => ({
        ...existing,
        ...updated,
        replies: existing.replies,
      })),
    }));
    return updated;
  },

  deleteComment: async (commentId) => {
    const documentId = get().documentId;
    if (!documentId) throw new Error('文档不存在');
    await api.deleteDocumentComment(documentId, commentId);
    if (get().documentId !== documentId) return;
    set((state) => ({
      comments: mapThread(state.comments, commentId, (existing) => ({
        ...existing,
        bodyText: '',
        mentionUsernames: [],
        anchor: null,
        deleted: true,
        canEdit: false,
        canDelete: false,
      })),
    }));
  },
}));
