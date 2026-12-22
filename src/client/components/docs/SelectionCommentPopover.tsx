import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App, Button, Dropdown, Input, type MenuProps } from 'antd';
import { UserRoundPlus } from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type { DocumentComment, DocumentCommentAnchor, PublicUserProfile } from '@/shared/types';
import { api } from '../../api/client';
import { domRangeForAnchor } from '../../comments/anchor';
import { useCommentsStore } from '../../comments/comments-store';
import { errorMessage } from '../../errors';
import { UserAvatar } from '../UserAvatar';

const { TextArea } = Input;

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
  const [mentions, setMentions] = useState<string[]>([]);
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
      const created = await createComment({ bodyText, mentionUsernames: mentions, anchor });
      onPosted(created);
    } catch (publishError) {
      message.error(errorMessage(publishError, '评论发布失败'));
      setPosting(false);
    }
  };

  const insertMention = (user: PublicUserProfile) => {
    const token = `@${user.username}`;
    setDraft((current) => (current.includes(token) ? current : `${current}${token} `));
    setMentions((current) => [...new Set([...current, user.username])]);
  };

  const mentionMenu: MenuProps = {
    items:
      candidates.length > 0
        ? candidates.map((user) => ({
            key: user.username,
            label: (
              <span className="swan-comment-mention-option">
                <UserAvatar user={user} size={22} />
                <span>
                  <strong>{user.name}</strong>
                  <small>@{user.username}</small>
                </span>
              </span>
            ),
          }))
        : [{ key: 'empty', label: '暂无可提及成员', disabled: true }],
    onClick: ({ key }) => {
      const user = candidates.find((item) => item.username === key);
      if (user) insertMention(user);
    },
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
      <TextArea
        value={draft}
        autoFocus
        autoSize={{ minRows: 2, maxRows: 6 }}
        maxLength={2000}
        placeholder="添加评论…"
        onChange={(event) => setDraft(event.target.value)}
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
      <div className="swan-comment-popover-foot">
        <Dropdown trigger={['click']} menu={mentionMenu}>
          <Button
            type="text"
            size="small"
            icon={<UserRoundPlus aria-hidden="true" size={14} strokeWidth={1.8} />}
          >
            提及
          </Button>
        </Dropdown>
        <div>
          <Button size="small" onClick={onClose}>
            取消
          </Button>
          <Button
            type="primary"
            size="small"
            aria-label="发布评论"
            loading={posting}
            disabled={!draft.trim()}
            onClick={() => void publish()}
          >
            发布
          </Button>
        </div>
      </div>
    </div>
  );
}
