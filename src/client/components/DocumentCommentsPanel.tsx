import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App, Button, Dropdown, Input, type MenuProps } from 'antd';
import { Check, LoaderCircle, Pencil, Reply, Trash2, UserRoundPlus, X } from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type { DocumentComment, PublicUserProfile } from '@/shared/types';
import { api } from '../api/client';
import { scrollAnchorIntoView } from '../comments/anchor';
import { useCommentsStore } from '../comments/comments-store';
import { errorMessage } from '../errors';
import { formatDate } from '../format';
import { useWorkspaceStore } from '../workspace/store';
import { UserAvatar } from './UserAvatar';

const { TextArea } = Input;
const COMMENT_TIME_FORMAT: Intl.DateTimeFormatOptions = {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
};

interface ReplyingState {
  threadId: PublicId;
  targetId: PublicId;
  targetName: string;
}

export default function DocumentCommentsPanel({
  documentId,
  focusCommentId,
  canComment: canCommentProp,
  viewerUsername,
  onClose,
}: {
  documentId: PublicId;
  focusCommentId?: PublicId | null;
  canComment: boolean;
  viewerUsername: string | null;
  onClose: () => void;
}) {
  const { message, modal } = App.useApp();
  const comments = useCommentsStore((state) => state.comments);
  const loading = useCommentsStore((state) => state.loading);
  const loadingMore = useCommentsStore((state) => state.loadingMore);
  const error = useCommentsStore((state) => state.error);
  const nextOffset = useCommentsStore((state) => state.nextOffset);
  const canComment = useCommentsStore((state) => state.canComment);
  const configure = useCommentsStore((state) => state.configure);
  const reload = useCommentsStore((state) => state.reload);
  const loadMore = useCommentsStore((state) => state.loadMore);
  const createComment = useCommentsStore((state) => state.createComment);
  const updateComment = useCommentsStore((state) => state.updateComment);
  const deleteComment = useCommentsStore((state) => state.deleteComment);
  const patchWorkspace = useWorkspaceStore((state) => state.patch);
  const [draft, setDraft] = useState('');
  const [draftMentions, setDraftMentions] = useState<string[]>([]);
  const [posting, setPosting] = useState(false);
  const [editingId, setEditingId] = useState<PublicId | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [editingMentions, setEditingMentions] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<PublicId | null>(null);
  const [replying, setReplying] = useState<ReplyingState | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyMentions, setReplyMentions] = useState<string[]>([]);
  const [postingReply, setPostingReply] = useState(false);
  const [mentionCandidates, setMentionCandidates] = useState<PublicUserProfile[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    configure(documentId, canCommentProp, viewerUsername);
  }, [canCommentProp, configure, documentId, viewerUsername]);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .listDocumentMentionCandidates(documentId, { signal: controller.signal })
      .then((result) => setMentionCandidates(result.items))
      .catch(() => {
        if (!controller.signal.aborted) setMentionCandidates([]);
      });
    return () => controller.abort();
  }, [documentId]);

  useLayoutEffect(() => {
    if (loading) return;
    const list = listRef.current;
    if (!list) return;
    if (focusCommentId) {
      const target = list.querySelector<HTMLElement>(`[data-comment-id="${focusCommentId}"]`);
      if (target) {
        target.scrollIntoView({ block: 'center' });
        return;
      }
    }
    list.scrollTop = list.scrollHeight;
  }, [focusCommentId, loading]);

  const postComment = async () => {
    const bodyText = draft.trim();
    if (!bodyText || posting) return;
    setPosting(true);
    try {
      await createComment({ bodyText, mentionUsernames: draftMentions });
      setDraft('');
      setDraftMentions([]);
      message.success('评论已发布');
      window.requestAnimationFrame(() => {
        const list = listRef.current;
        if (list) list.scrollTop = list.scrollHeight;
      });
    } catch (postError) {
      message.error(errorMessage(postError, '评论发布失败'));
    } finally {
      setPosting(false);
    }
  };

  const handleLoadMore = async () => {
    if (nextOffset === null || loadingMore) return;
    const list = listRef.current;
    const previousHeight = list?.scrollHeight ?? 0;
    try {
      await loadMore();
      window.requestAnimationFrame(() => {
        if (list) list.scrollTop += list.scrollHeight - previousHeight;
      });
    } catch (loadError) {
      message.error(errorMessage(loadError, '更早的评论加载失败'));
    }
  };

  const startEdit = (comment: DocumentComment) => {
    setEditingId(comment.id);
    setEditingDraft(comment.bodyText);
    setEditingMentions(comment.mentionUsernames);
  };

  const saveEdit = async (comment: DocumentComment) => {
    const bodyText = editingDraft.trim();
    if (!bodyText || busyId) return;
    setBusyId(comment.id);
    try {
      await updateComment(comment.id, bodyText, editingMentions);
      setEditingId(null);
      setEditingMentions([]);
      message.success('评论已更新');
    } catch (editError) {
      message.error(errorMessage(editError, '评论更新失败'));
    } finally {
      setBusyId(null);
    }
  };

  const removeComment = (comment: DocumentComment) => {
    modal.confirm({
      title: comment.parentId ? '删除这条回复？' : '删除这条评论？',
      content: '内容会从页面中隐藏，但不会影响文档正文。',
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        setBusyId(comment.id);
        try {
          await deleteComment(comment.id);
          if (editingId === comment.id) setEditingId(null);
          if (replying?.targetId === comment.id) setReplying(null);
          message.success(comment.parentId ? '回复已删除' : '评论已删除');
        } catch (deleteError) {
          message.error(errorMessage(deleteError, '评论删除失败'));
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const startReply = (thread: DocumentComment, target: DocumentComment) => {
    setReplying({ threadId: thread.id, targetId: target.id, targetName: target.author.name });
    const replyUsername = target.id !== thread.id ? target.author.username : null;
    const shouldMention = Boolean(replyUsername && replyUsername !== viewerUsername);
    setReplyDraft(shouldMention && replyUsername ? `@${replyUsername} ` : '');
    setReplyMentions(shouldMention && replyUsername ? [replyUsername] : []);
    setEditingId(null);
  };

  const submitReply = async (thread: DocumentComment) => {
    const bodyText = replyDraft.trim();
    if (!replying || !bodyText || postingReply) return;
    setPostingReply(true);
    try {
      const created = await createComment({
        bodyText,
        mentionUsernames: replyMentions,
        parentId: thread.id,
      });
      setReplying(null);
      setReplyDraft('');
      setReplyMentions([]);
      message.success('回复已发布');
      window.requestAnimationFrame(() => {
        listRef.current
          ?.querySelector<HTMLElement>(`[data-comment-id="${created.id}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      });
    } catch (replyError) {
      message.error(errorMessage(replyError, '回复发布失败'));
    } finally {
      setPostingReply(false);
    }
  };

  const insertMention = (target: 'draft' | 'edit' | 'reply', user: PublicUserProfile) => {
    const token = `@${user.username}`;
    if (target === 'draft') {
      setDraft((current) => (current.includes(token) ? current : `${current}${token} `));
      setDraftMentions((current) => [...new Set([...current, user.username])]);
      return;
    }
    if (target === 'edit') {
      setEditingDraft((current) => (current.includes(token) ? current : `${current}${token} `));
      setEditingMentions((current) => [...new Set([...current, user.username])]);
      return;
    }
    setReplyDraft((current) => (current.includes(token) ? current : `${current}${token} `));
    setReplyMentions((current) => [...new Set([...current, user.username])]);
  };

  const mentionMenu = (target: 'draft' | 'edit' | 'reply'): MenuProps => ({
    items:
      mentionCandidates.length > 0
        ? mentionCandidates.map((user) => ({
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
      const user = mentionCandidates.find((item) => item.username === key);
      if (user) insertMention(target, user);
    },
  });

  const locateAnchor = (thread: DocumentComment) => {
    if (!thread.anchor) return;
    patchWorkspace({ commentsFocusId: thread.id });
    const root = document.querySelector<HTMLElement>('.swan-editor-canvas .swan-prosemirror');
    if (!root || !scrollAnchorIntoView(root, thread.anchor)) {
      message.info('原文已修改，无法定位到选中文字');
    }
  };

  const renderComment = (thread: DocumentComment, comment: DocumentComment, isReply: boolean) => (
    <article
      className={[
        'swan-comment',
        isReply && 'is-reply',
        comment.id === focusCommentId && 'is-focused',
        comment.deleted && 'is-deleted',
      ]
        .filter(Boolean)
        .join(' ')}
      data-comment-id={comment.id}
      key={comment.id}
    >
      <UserAvatar user={comment.author} size={isReply ? 22 : 28} />
      <div className="swan-comment-main">
        {!isReply && thread.anchor && !comment.deleted && (
          <button
            type="button"
            className="swan-comment-quote"
            title="定位到原文"
            onClick={() => locateAnchor(thread)}
          >
            {thread.anchor.quote}
          </button>
        )}
        <header className="swan-comment-head">
          <div>
            <strong>{comment.author.name}</strong>
            <time>{formatDate(comment.createdAt, COMMENT_TIME_FORMAT, '刚刚')}</time>
          </div>
        </header>
        {comment.deleted ? (
          <p className="swan-comment-deleted">{isReply ? '这条回复已删除' : '这条评论已删除'}</p>
        ) : editingId === comment.id ? (
          <div className="swan-comment-edit">
            <TextArea
              value={editingDraft}
              autoFocus
              autoSize={{ minRows: 2, maxRows: 7 }}
              maxLength={2000}
              onChange={(event) => setEditingDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setEditingId(null);
              }}
            />
            <div>
              <Dropdown trigger={['click']} menu={mentionMenu('edit')}>
                <Button
                  size="small"
                  type="text"
                  icon={<UserRoundPlus aria-hidden="true" size={14} strokeWidth={1.8} />}
                >
                  提及
                </Button>
              </Dropdown>
              <Button size="small" onClick={() => setEditingId(null)}>
                取消
              </Button>
              <Button
                type="primary"
                size="small"
                loading={busyId === comment.id}
                icon={<Check aria-hidden="true" size={14} />}
                onClick={() => void saveEdit(comment)}
              >
                保存
              </Button>
            </div>
          </div>
        ) : (
          <p className="swan-comment-body">{comment.bodyText}</p>
        )}
        {!comment.deleted && editingId !== comment.id && (
          <div className="swan-comment-actions">
            {canComment && !thread.deleted && (
              <button
                type="button"
                className="swan-comment-action"
                aria-label="回复评论"
                onClick={() => startReply(thread, comment)}
              >
                <Reply aria-hidden="true" size={12} strokeWidth={1.8} />
                回复
              </button>
            )}
            {comment.canEdit && (
              <button
                type="button"
                className="swan-comment-action"
                aria-label="编辑评论"
                onClick={() => startEdit(comment)}
              >
                <Pencil aria-hidden="true" size={12} strokeWidth={1.8} />
                编辑
              </button>
            )}
            {comment.canDelete && (
              <button
                type="button"
                className="swan-comment-action is-danger"
                aria-label="删除评论"
                onClick={() => removeComment(comment)}
              >
                <Trash2 aria-hidden="true" size={12} strokeWidth={1.8} />
                删除
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );

  const orderedThreads = [...comments].reverse();
  const activeCount = comments.reduce(
    (count, thread) =>
      count + (thread.deleted ? 0 : 1) + thread.replies.filter((reply) => !reply.deleted).length,
    0,
  );

  return (
    <aside className="swan-comments-panel" aria-label="文档评论">
      <header className="swan-comments-header">
        <div className="swan-comments-heading">
          <h2>评论</h2>
          {nextOffset === null && activeCount > 0 && (
            <span className="swan-comments-count">{activeCount}</span>
          )}
        </div>
        <button
          type="button"
          className="swan-comments-close"
          aria-label="关闭评论"
          onClick={onClose}
        >
          <X aria-hidden="true" size={16} strokeWidth={1.8} />
        </button>
      </header>

      <div ref={listRef} className="swan-comments-list" aria-busy={loading || undefined}>
        {loading && comments.length === 0 ? (
          <div className="swan-comments-state">
            <LoaderCircle
              className="swan-save-icon is-spinning swan-icon-tone-blue"
              aria-hidden="true"
              size={18}
            />
            正在加载评论
          </div>
        ) : error && comments.length === 0 ? (
          <div className="swan-comments-state">
            <strong>评论加载失败</strong>
            <span>{error}</span>
            <Button size="small" onClick={() => void reload()}>
              重试
            </Button>
          </div>
        ) : comments.length === 0 ? (
          <div className="swan-comments-state">
            <strong>还没有评论</strong>
            <span>选中正文里的文字可以直接评论，也可以在下方写下普通评论。</span>
          </div>
        ) : (
          <>
            {nextOffset !== null && (
              <button
                type="button"
                className="swan-comments-load-more"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {loadingMore ? '正在加载…' : '加载更早的评论'}
              </button>
            )}
            {orderedThreads.map((thread) => (
              <section className="swan-comment-thread" key={thread.id}>
                {renderComment(thread, thread, false)}
                {thread.replies.length > 0 && (
                  <div className="swan-comment-replies">
                    {thread.replies.map((reply) => renderComment(thread, reply, true))}
                  </div>
                )}
                {replying?.threadId === thread.id && !thread.deleted && (
                  <div className="swan-comment-reply-editor">
                    <TextArea
                      value={replyDraft}
                      autoFocus
                      autoSize={{ minRows: 2, maxRows: 6 }}
                      maxLength={2000}
                      placeholder={`回复 ${replying.targetName}…`}
                      onChange={(event) => setReplyDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') setReplying(null);
                        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                          event.preventDefault();
                          void submitReply(thread);
                        }
                      }}
                    />
                    <div>
                      <Dropdown trigger={['click']} menu={mentionMenu('reply')}>
                        <Button
                          size="small"
                          type="text"
                          icon={<UserRoundPlus aria-hidden="true" size={14} strokeWidth={1.8} />}
                        >
                          提及
                        </Button>
                      </Dropdown>
                      <Button size="small" onClick={() => setReplying(null)}>
                        取消
                      </Button>
                      <Button
                        type="primary"
                        size="small"
                        aria-label="发布回复"
                        loading={postingReply}
                        disabled={!replyDraft.trim()}
                        onClick={() => void submitReply(thread)}
                      >
                        回复
                      </Button>
                    </div>
                  </div>
                )}
              </section>
            ))}
          </>
        )}
      </div>

      {canComment && (
        <footer className="swan-comment-composer">
          <TextArea
            value={draft}
            autoSize={{ minRows: 3, maxRows: 8 }}
            maxLength={2000}
            placeholder="写下评论…"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault();
                void postComment();
              }
            }}
          />
          <div className="swan-comment-composer-foot">
            <Dropdown trigger={['click']} menu={mentionMenu('draft')}>
              <Button
                type="text"
                size="small"
                icon={<UserRoundPlus aria-hidden="true" size={14} strokeWidth={1.8} />}
              >
                提及
              </Button>
            </Dropdown>
            <Button
              type="primary"
              aria-label="发布评论"
              loading={posting}
              disabled={!draft.trim()}
              onClick={() => void postComment()}
            >
              发布
            </Button>
          </div>
        </footer>
      )}
    </aside>
  );
}
