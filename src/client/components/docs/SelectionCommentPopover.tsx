import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App, Button } from 'antd';

import type { PublicId } from '@/shared/ids';
import type { DocumentComment, DocumentCommentAnchor, PublicUserProfile } from '@/shared/types';
import { api } from '../../api/client';
import { domRangeForAnchor } from '../../comments/anchor';
import { useCommentsStore } from '../../comments/comments-store';
import { errorMessage } from '../../errors';
import { resolveMentionUsernames } from '../../comments/mentions';
import { MentionTextArea } from '../MentionTextArea';

interface PopoverPosition {
  top: number;
  left: number;
  placement: 'above' | 'below';
}

export function SelectionCommentPopover({
  documentId,
  anchor,
  canvasRef,
  onClose,
  onPosted,
}: {
  documentId: PublicId;
  anchor: DocumentCommentAnchor;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onPosted: (comment: DocumentComment) => void;
}) {
  const { message } = App.useApp();
  const createComment = useCommentsStore((state) => state.createComment);
  const [draft, setDraft] = useState('');
  const [candidates, setCandidates] = useState<PublicUserProfile[]>([]);
  const [posting, setPosting] = useState(false);
  const [position, setPosition] = useState<PopoverPosition>({
    top: -9999,
    left: 12,
    placement: 'below',
  });
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .listDocumentMentionCandidates(documentId, { signal: controller.signal })
      .then((result) => setCandidates(result.items))
      .catch(() => {
        if (!controller.signal.aborted) setCandidates([]);
      });
    return () => controller.abort();
  }, [documentId]);

  const updatePosition = useCallback(() => {
    const root = canvasRef.current?.querySelector<HTMLElement>('.swan-prosemirror');
    const popover = popoverRef.current;
    if (!root || !popover) return;
    const range = domRangeForAnchor(root, anchor);
    if (!range) return;
    const rects = range.getClientRects();
    const rect = rects.length > 0 ? rects[0] : range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const left = Math.min(
      Math.max(12, rect.left + rect.width / 2 - width / 2),
      viewportWidth - width - 12,
    );
    const spaceBelow = viewportHeight - rect.bottom;
    const placement: PopoverPosition['placement'] =
      spaceBelow >= height + 20 || rect.top < height + 20 ? 'below' : 'above';
    const top =
      placement === 'below'
        ? Math.min(rect.bottom + 10, viewportHeight - height - 12)
        : Math.max(12, rect.top - height - 10);
    setPosition((current) =>
      current.top === top && current.left === left && current.placement === placement
        ? current
        : { top, left, placement },
    );
  }, [anchor, canvasRef]);

  useLayoutEffect(() => {
    updatePosition();
    const canvas = canvasRef.current;
    canvas?.addEventListener('scroll', updatePosition, { passive: true });
    window.addEventListener('resize', updatePosition);
    return () => {
      canvas?.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
    };
  }, [canvasRef, updatePosition]);

  const publish = async () => {
    const bodyText = draft.trim();
    if (!bodyText || posting) return;
    setPosting(true);
    try {
      const created = await createComment({
        bodyText,
        mentionUsernames: resolveMentionUsernames(bodyText, candidates),
        anchor,
      });
      onPosted(created);
    } catch (publishError) {
      message.error(errorMessage(publishError, '评论发布失败'));
      setPosting(false);
    }
  };

  return (
    <div
      ref={popoverRef}
      className={
        position.placement === 'above' ? 'swan-comment-popover is-above' : 'swan-comment-popover'
      }
      style={{ top: position.top, left: position.left }}
      role="dialog"
      aria-label="添加文中评论"
    >
      <div className="swan-comment-popover-card">
        <MentionTextArea
          value={draft}
          onChange={setDraft}
          candidates={candidates}
          autoFocus
          autoSize={{ minRows: 4, maxRows: 10 }}
          maxLength={2000}
          placeholder="添加评论…"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
            }
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              void publish();
            }
          }}
        />
        <div className="swan-comment-popover-meta">
          <span>输入 @ 提及成员</span>
          <span>{draft.length}/2000</span>
        </div>
      </div>
      <div className="swan-comment-popover-actions">
        <Button
          className="swan-comment-submit"
          type="primary"
          autoInsertSpace={false}
          aria-label="评论"
          loading={posting}
          disabled={!draft.trim()}
          onClick={() => void publish()}
        >
          评论
        </Button>
      </div>
    </div>
  );
}
