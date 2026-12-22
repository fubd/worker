import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import type { PublicId } from '@/shared/ids';
import type { DocumentCommentAnchor } from '@/shared/types';
import { SelectionCommentPopover } from '../components/docs/SelectionCommentPopover';
import { useWorkspaceStore } from '../workspace/store';
import type { DocumentMode } from '../workspace-utils';
import {
  anchorFromDomRange,
  clearCommentHighlights,
  commentAnchorIdsAtPoint,
  setCommentHighlights,
} from './anchor';
import { useCommentsStore } from './comments-store';

/** 按需加载的评论层：正文高亮、划词评论浮层与点击锚点定位。 */
export default function DocumentCommentLayer({
  documentId,
  contentHtml,
  canvasRef,
  effectiveDocumentMode,
  editorReadyRevision,
  presentationPaged,
  canComment,
  viewerUsername,
}: {
  documentId: PublicId;
  contentHtml: string;
  canvasRef: RefObject<HTMLDivElement | null>;
  effectiveDocumentMode: DocumentMode;
  editorReadyRevision: number;
  presentationPaged: boolean;
  canComment: boolean;
  viewerUsername: string | null;
}) {
  const comments = useCommentsStore((state) => state.comments);
  const configure = useCommentsStore((state) => state.configure);
  const commentsFocusId = useWorkspaceStore((state) => state.commentsFocusId);
  const presentationOpen = useWorkspaceStore((state) => state.presentationOpen);
  const patch = useWorkspaceStore((state) => state.patch);
  const [draftAnchor, setDraftAnchor] = useState<DocumentCommentAnchor | null>(null);
  const latestComments = useRef(comments);
  const ignoreClickRef = useRef(false);
  latestComments.current = comments;

  useEffect(() => {
    configure(documentId, canComment, viewerUsername);
    return () => {
      const store = useCommentsStore.getState();
      if (store.documentId === documentId) store.configure(null, false, null);
    };
    // canComment / viewerUsername 变化由下方 effect 增量更新，不重置已加载的评论。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configure, documentId]);

  useEffect(() => {
    configure(documentId, canComment, viewerUsername);
  }, [canComment, configure, documentId, viewerUsername]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.dataset.commentLayer = 'ready';
    return () => {
      delete canvas.dataset.commentLayer;
    };
  }, [canvasRef]);

  useLayoutEffect(() => {
    const root = canvasRef.current?.querySelector<HTMLElement>('.swan-prosemirror');
    if (!root) {
      clearCommentHighlights();
      return;
    }
    const anchors = comments
      .filter((thread) => !thread.deleted && thread.anchor)
      .map((thread) => ({ id: thread.id, anchor: thread.anchor! }));
    const activeThreadId = commentsFocusId
      ? (comments.find(
          (thread) =>
            thread.id === commentsFocusId ||
            thread.replies.some((reply) => reply.id === commentsFocusId),
        )?.id ?? commentsFocusId)
      : null;
    setCommentHighlights(root, anchors, activeThreadId, draftAnchor);
    return () => clearCommentHighlights();
  }, [
    canvasRef,
    comments,
    commentsFocusId,
    contentHtml,
    documentId,
    draftAnchor,
    editorReadyRevision,
    effectiveDocumentMode,
    presentationPaged,
  ]);

  useEffect(() => {
    if (!canComment || presentationOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    const captureSelection = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
        const range = selection.getRangeAt(0);
        const root = canvas.querySelector<HTMLElement>('.swan-prosemirror');
        if (!root || !root.contains(range.commonAncestorContainer)) return;
        const anchor = anchorFromDomRange(root, range);
        if (anchor) setDraftAnchor(anchor);
      });
    };
    const onMouseUp = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest('.swan-comment-popover')) return;
      captureSelection();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if ((event.target as Element | null)?.closest('.swan-comment-popover')) return;
      captureSelection();
    };
    let selectionTimer = 0;
    const onSelectionChange = () => {
      if (!window.matchMedia('(pointer: coarse)').matches) return;
      window.clearTimeout(selectionTimer);
      selectionTimer = window.setTimeout(captureSelection, 280);
    };
    const onClick = (event: MouseEvent) => {
      if (ignoreClickRef.current) {
        ignoreClickRef.current = false;
        return;
      }
      if (draftAnchor) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const root = canvas.querySelector<HTMLElement>('.swan-prosemirror');
      if (!root) return;
      const anchors = latestComments.current
        .filter((thread) => !thread.deleted && thread.anchor)
        .map((thread) => ({ id: thread.id, anchor: thread.anchor! }));
      const hits = commentAnchorIdsAtPoint(root, event.clientX, event.clientY, anchors);
      if (hits.length === 0) return;
      patch({ commentsOpen: true, commentsFocusId: hits[0] });
    };
    canvas.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('keyup', onKeyUp);
    canvas.addEventListener('click', onClick);
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(selectionTimer);
      canvas.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('click', onClick);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [
    canComment,
    canvasRef,
    documentId,
    draftAnchor,
    effectiveDocumentMode,
    patch,
    presentationOpen,
  ]);

  useEffect(() => {
    if (!draftAnchor) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('.swan-comment-popover, .ant-dropdown, .ant-select-dropdown')) return;
      ignoreClickRef.current = true;
      setDraftAnchor(null);
      window.setTimeout(() => {
        ignoreClickRef.current = false;
      }, 0);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [draftAnchor]);

  if (!draftAnchor) return null;
  return (
    <SelectionCommentPopover
      key={`${draftAnchor.start}-${draftAnchor.end}-${draftAnchor.quote.slice(0, 12)}`}
      documentId={documentId}
      anchor={draftAnchor}
      canvasRef={canvasRef}
      onClose={() => setDraftAnchor(null)}
      onPosted={(comment) => {
        setDraftAnchor(null);
        window.getSelection()?.removeAllRanges();
        patch({ commentsOpen: true, commentsFocusId: comment.id });
      }}
    />
  );
}
