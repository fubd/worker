import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App, Button, Dropdown, Input, type MenuProps } from 'antd';
import { Check, LoaderCircle, Pencil, Trash2, UserRoundPlus, X } from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type { DocumentComment, PublicUserProfile } from '@/shared/types';
import { api } from '../api/client';
import { errorMessage } from '../errors';
import { formatDate } from '../format';
import { UserAvatar } from './UserAvatar';

const { TextArea } = Input;
const PAGE_SIZE = 30;
const COMMENT_TIME_FORMAT: Intl.DateTimeFormatOptions = {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
};

export default function DocumentCommentsPanel({
  documentId,
  focusCommentId,
  onClose,
}: {
  documentId: PublicId;
  focusCommentId?: PublicId | null;
  onClose: () => void;
}) {
  const { message, modal } = App.useApp();
  const [items, setItems] = useState<DocumentComment[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [canComment, setCanComment] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [posting, setPosting] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftMentions, setDraftMentions] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<PublicId | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [editingMentions, setEditingMentions] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<PublicId | null>(null);
  const [mentionCandidates, setMentionCandidates] = useState<PublicUserProfile[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setEditingId(null);
    api
      .listDocumentComments(documentId, { limit: PAGE_SIZE, signal: controller.signal })
      .then((result) => {
        setItems(result.items);
        setNextOffset(result.nextOffset);
        setCanComment(result.canComment);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          message.error(errorMessage(error, '评论加载失败'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    void api
      .listDocumentMentionCandidates(documentId, { signal: controller.signal })
      .then((result) => setMentionCandidates(result.items))
      .catch(() => {
        if (!controller.signal.aborted) setMentionCandidates([]);
      });
    return () => controller.abort();
  }, [documentId, message]);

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
      const comment = await api.createDocumentComment(documentId, bodyText, draftMentions);
      setItems((current) => [comment, ...current]);
      setDraft('');
      setDraftMentions([]);
      message.success('评论已发布');
      window.requestAnimationFrame(() => {
        const list = listRef.current;
        if (list) list.scrollTop = list.scrollHeight;
      });
    } catch (error) {
      message.error(errorMessage(error, '评论发布失败'));
    } finally {
      setPosting(false);
    }
  };

  const loadMore = async () => {
    if (nextOffset === null || loadingMore) return;
    setLoadingMore(true);
    const list = listRef.current;
    const previousHeight = list?.scrollHeight ?? 0;
    try {
      const result = await api.listDocumentComments(documentId, {
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      setItems((current) => [...current, ...result.items]);
      setNextOffset(result.nextOffset);
      window.requestAnimationFrame(() => {
        if (list) list.scrollTop += list.scrollHeight - previousHeight;
      });
    } catch (error) {
      message.error(errorMessage(error, '更早的评论加载失败'));
    } finally {
      setLoadingMore(false);
    }
  };

  const saveEdit = async (comment: DocumentComment) => {
    const bodyText = editingDraft.trim();
    if (!bodyText || busyId) return;
    setBusyId(comment.id);
    try {
      const updated = await api.updateDocumentComment(
        documentId,
        comment.id,
        bodyText,
        editingMentions,
      );
      setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setEditingId(null);
      setEditingMentions([]);
      message.success('评论已更新');
    } catch (error) {
      message.error(errorMessage(error, '评论更新失败'));
    } finally {
      setBusyId(null);
    }
  };

  const removeComment = (comment: DocumentComment) => {
    modal.confirm({
      title: '删除这条评论？',
      content: '评论会从页面中隐藏，但不会影响文档内容。',
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        setBusyId(comment.id);
        try {
          await api.deleteDocumentComment(documentId, comment.id);
          setItems((current) =>
            current.map((item) =>
              item.id === comment.id
                ? {
                    ...item,
                    bodyText: '',
                    deleted: true,
                    canEdit: false,
                    canDelete: false,
                  }
                : item,
            ),
          );
          message.success('评论已删除');
        } catch (error) {
          message.error(errorMessage(error, '评论删除失败'));
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const insertMention = (target: 'draft' | 'edit', user: PublicUserProfile) => {
    const token = `@${user.username}`;
    if (target === 'draft') {
      setDraft((current) => (current.includes(token) ? current : `${current}${token} `));
      setDraftMentions((current) => [...new Set([...current, user.username])]);
      return;
    }
    setEditingDraft((current) => (current.includes(token) ? current : `${current}${token} `));
    setEditingMentions((current) => [...new Set([...current, user.username])]);
  };

  const mentionMenu = (target: 'draft' | 'edit'): MenuProps => ({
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

  const orderedItems = [...items].reverse();
  const activeCount = items.filter((item) => !item.deleted).length;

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
        {loading ? (
          <div className="swan-comments-state">
            <LoaderCircle
              className="swan-save-icon is-spinning swan-icon-tone-blue"
              aria-hidden="true"
              size={18}
            />
            正在加载评论
          </div>
        ) : items.length === 0 ? (
          <div className="swan-comments-state">
            <strong>还没有评论</strong>
            <span>写下第一条评论，和协作者一起讨论。</span>
          </div>
        ) : (
          <>
            {nextOffset !== null && (
              <button
                type="button"
                className="swan-comments-load-more"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? '正在加载…' : '加载更早的评论'}
              </button>
            )}
            {orderedItems.map((comment) => (
              <article
                className={[
                  'swan-comment',
                  comment.id === focusCommentId && 'is-focused',
                  comment.deleted && 'is-deleted',
                ]
                  .filter(Boolean)
                  .join(' ')}
                data-comment-id={comment.id}
                key={comment.id}
              >
                <UserAvatar user={comment.author} size={28} />
                <div className="swan-comment-main">
                  <header className="swan-comment-head">
                    <div>
                      <strong>{comment.author.name}</strong>
                      <time>{formatDate(comment.createdAt, COMMENT_TIME_FORMAT, '刚刚')}</time>
                    </div>
                    {!comment.deleted && (comment.canEdit || comment.canDelete) && (
                      <div className="swan-comment-actions">
                        {comment.canEdit && (
                          <button
                            type="button"
                            className="swan-comment-action"
                            aria-label="编辑评论"
                            onClick={() => {
                              setEditingId(comment.id);
                              setEditingDraft(comment.bodyText);
                              setEditingMentions(comment.mentionUsernames);
                            }}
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
                  </header>
                  {comment.deleted ? (
                    <p className="swan-comment-deleted">这条评论已删除</p>
                  ) : editingId === comment.id ? (
                    <div className="swan-comment-edit">
                      <TextArea
                        value={editingDraft}
                        autoSize={{ minRows: 2, maxRows: 7 }}
                        maxLength={2000}
                        onChange={(event) => setEditingDraft(event.target.value)}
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
                </div>
              </article>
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
