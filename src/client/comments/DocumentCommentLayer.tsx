import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { MessageSquareText } from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type { DocumentCommentAnchor } from '@/shared/types';
import { SelectionCommentPopover } from '../components/docs/SelectionCommentPopover';
import { useWorkspaceStore } from '../workspace/store';
import type { DocumentMode } from '../workspace-utils';
import {
  anchorFromDomRange,
  clearCommentHighlights,
  commentAnchorIdsAtPoint,
  domRangeForAnchor,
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
  const [pendingAnchor, setPendingAnchor] = useState<DocumentCommentAnchor | null>(null);
  const [toolbarPosition, setToolbarPosition] = useState<{ top: number; left: number } | null>(
    null,
  );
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

  useLayoutEffect(() => {
    if (!pendingAnchor) {
      setToolbarPosition(null);
      return;
    }
    const update = () => {
      const root = canvasRef.current?.querySelector<HTMLElement>('.swan-prosemirror');
      if (!root) return;
      const range = domRangeForAnchor(root, pendingAnchor);
      if (!range) return;
      const rects = range.getClientRects();
      const rect = rects.length > 0 ? rects[0] : range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const width = 76;
      const height = 32;
      const left = Math.min(
        Math.max(8, rect.left + rect.width / 2 - width / 2),
        window.innerWidth - width - 8,
      );
      const spaceBelow = window.innerHeight - rect.bottom;
      const top = spaceBelow >= height + 12 ? rect.bottom + 8 : Math.max(8, rect.top - height - 8);
      setToolbarPosition((current) =>
        current?.top === top && current.left === left ? current : { top, left },
      );
    };
    update();
    const canvas = canvasRef.current;
    canvas?.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      canvas?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [canvasRef, pendingAnchor]);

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
        if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
          setPendingAnchor(null);
          return;
        }
        const range = selection.getRangeAt(0);
        const root = canvas.querySelector<HTMLElement>('.swan-prosemirror');
        if (!root || !root.contains(range.commonAncestorContainer)) {
          setPendingAnchor(null);
          return;
        }
        const anchor = anchorFromDomRange(root, range);
        setPendingAnchor(anchor);
      });
    };
    const onMouseUp = (event: MouseEvent) => {
      if (
        (event.target as Element | null)?.closest('.swan-comment-popover, .swan-comment-toolbar')
      ) {
        return;
      }
      captureSelection();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (
        (event.target as Element | null)?.closest('.swan-comment-popover, .swan-comment-toolbar')
      ) {
        return;
      }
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
      if (draftAnchor || pendingAnchor) return;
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
    pendingAnchor,
    presentationOpen,
  ]);

  useEffect(() => {
    if (!draftAnchor && !pendingAnchor) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (
        target?.closest(
          '.swan-comment-popover, .swan-comment-toolbar, .swan-mention-suggestions, .ant-dropdown, .ant-select-dropdown',
        )
      ) {
        return;
      }
      ignoreClickRef.current = true;
      setDraftAnchor(null);
      setPendingAnchor(null);
      window.setTimeout(() => {
        ignoreClickRef.current = false;
      }, 0);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [draftAnchor, pendingAnchor]);

  return (
    <>
      {pendingAnchor && !draftAnchor && toolbarPosition && (
        <button
          type="button"
          className="swan-comment-toolbar"
          style={{ top: toolbarPosition.top, left: toolbarPosition.left }}
          aria-label="评论选中文字"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setDraftAnchor(pendingAnchor);
            setPendingAnchor(null);
          }}
        >
          <MessageSquareText aria-hidden="true" size={14} strokeWidth={1.8} />
          评论
        </button>
      )}
      {draftAnchor && (
        <SelectionCommentPopover
          key={`${draftAnchor.start}-${draftAnchor.end}-${draftAnchor.quote.slice(0, 12)}`}
          documentId={documentId}
          anchor={draftAnchor}
          canvasRef={canvasRef}
          onClose={() => setDraftAnchor(null)}
          onPosted={(comment) => {
            setDraftAnchor(null);
            setPendingAnchor(null);
            window.getSelection()?.removeAllRanges();
            patch({ commentsOpen: true, commentsFocusId: comment.id });
          }}
        />
      )}
    </>
  );
}
