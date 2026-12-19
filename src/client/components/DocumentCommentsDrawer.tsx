import { useEffect, useState } from 'react';
import { App, Button, Drawer, Dropdown, Input, type MenuProps } from 'antd';
import {
  Check,
  CheckCircle2,
  LoaderCircle,
  MessageSquareText,
  Pencil,
  RotateCcw,
  Trash2,
  UserRoundPlus,
} from 'lucide-react';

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

export default function DocumentCommentsDrawer({
  documentId,
  focusCommentId,
  open,
  onClose,
}: {
  documentId: PublicId;
  focusCommentId?: PublicId | null;
  open: boolean;
  onClose: () => void;
}) {
  const { message, modal } = App.useApp();
  const [items, setItems] = useState<DocumentComment[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [canComment, setCanComment] = useState(false);
  const [canResolve, setCanResolve] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [posting, setPosting] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftKind, setDraftKind] = useState<'comment' | 'suggestion'>('comment');
  const [draftQuote, setDraftQuote] = useState('');
  const [draftMentions, setDraftMentions] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<PublicId | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [editingMentions, setEditingMentions] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<PublicId | null>(null);
  const [mentionCandidates, setMentionCandidates] = useState<PublicUserProfile[]>([]);
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');

  const visibleItems =
    filter === 'all'
      ? items
      : items.filter((comment) =>
          filter === 'resolved'
            ? comment.status === 'resolved'
            : comment.status !== 'resolved' && !comment.deleted,
        );
  const openCount = items.filter((item) => item.status !== 'resolved' && !item.deleted).length;
  const resolvedCount = items.filter((item) => item.status === 'resolved' && !item.deleted).length;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setEditingId(null);
    setFilter('all');
    api
      .listDocumentComments(documentId, { limit: PAGE_SIZE, signal: controller.signal })
      .then((result) => {
        setItems(result.items);
        setNextOffset(result.nextOffset);
        setCanComment(result.canComment);
        setCanResolve(result.canResolve);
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
  }, [documentId, message, open]);

  const postComment = async () => {
    const bodyText = draft.trim();
    if (!bodyText || posting) return;
    setPosting(true);
    try {
      const comment = await api.createDocumentComment(documentId, bodyText, draftMentions, {
        kind: draftKind,
        quoteText: draftKind === 'suggestion' ? draftQuote.trim() || null : null,
      });
      setItems((current) => [comment, ...current]);
      setDraft('');
      setDraftMentions([]);
      setDraftKind('comment');
      setDraftQuote('');
      message.success('评论已发布');
    } catch (error) {
      message.error(errorMessage(error, '评论发布失败'));
    } finally {
      setPosting(false);
    }
  };

  const loadMore = async () => {
    if (nextOffset === null || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await api.listDocumentComments(documentId, {
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      setItems((current) => [...current, ...result.items]);
      setNextOffset(result.nextOffset);
    } catch (error) {
      message.error(errorMessage(error, '更多评论加载失败'));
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
        { kind: comment.kind, quoteText: comment.quoteText },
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

  const toggleResolved = async (comment: DocumentComment) => {
    if (!canResolve || busyId) return;
    setBusyId(comment.id);
    try {
      const status = comment.status === 'resolved' ? 'open' : 'resolved';
      const updated = await api.setDocumentCommentStatus(documentId, comment.id, status);
      setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch (error) {
      message.error(errorMessage(error, '评论状态更新失败'));
    } finally {
      setBusyId(null);
    }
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

  return (
    <Drawer
      open={open}
      title={
        <span className="swan-comments-title">
          <MessageSquareText className="swan-icon-tone-blue" aria-hidden="true" size={18} />
          页面评论
        </span>
      }
      width={440}
      placement="right"
      rootClassName="swan-comments-drawer"
      destroyOnHidden
      onClose={onClose}
    >
      <div className="swan-comments-shell">
        {!loading && items.length > 0 && (
          <div className="swan-comments-toolbar" role="tablist" aria-label="评论筛选">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              className={filter === 'all' ? 'is-active' : undefined}
              onClick={() => setFilter('all')}
            >
              全部 <span>{items.filter((item) => !item.deleted).length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'open'}
              className={filter === 'open' ? 'is-active' : undefined}
              onClick={() => setFilter('open')}
            >
              未解决 <span>{openCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'resolved'}
              className={filter === 'resolved' ? 'is-active' : undefined}
              onClick={() => setFilter('resolved')}
            >
              已解决 <span>{resolvedCount}</span>
            </button>
          </div>
        )}
        <div className="swan-comments-list" aria-busy={loading || undefined}>
          {loading ? (
            <div className="swan-comments-state">
              <LoaderCircle
                className="swan-save-icon is-spinning swan-icon-tone-blue"
                aria-hidden="true"
                size={18}
              />
              正在加载评论
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="swan-comments-state">
              <span className="swan-comments-state-icon">
                <MessageSquareText aria-hidden="true" size={22} strokeWidth={1.7} />
              </span>
              <strong>
                {items.length === 0
                  ? '还没有评论'
                  : filter === 'resolved'
                    ? '还没有已解决的评论'
                    : '没有待解决的评论'}
              </strong>
              <span>
                {items.length === 0
                  ? '记录想法、待确认的问题，或给未来的自己留一条备注。'
                  : '切换上方筛选查看全部评论。'}
              </span>
            </div>
          ) : (
            <>
              {visibleItems.map((comment) => (
                <article
                  className={[
                    'swan-comment',
                    comment.id === focusCommentId && 'is-focused',
                    comment.deleted && 'is-deleted',
                    comment.status === 'resolved' && 'is-resolved',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  key={comment.id}
                >
                  <UserAvatar user={comment.author} size={32} />
                  <div className="swan-comment-main">
                    <header className="swan-comment-head">
                      <div>
                        <strong>{comment.author.name}</strong>
                        {comment.kind === 'suggestion' && !comment.deleted && (
                          <span className="swan-comment-kind">修改建议</span>
                        )}
                        <time>{formatDate(comment.createdAt, COMMENT_TIME_FORMAT, '刚刚')}</time>
                        {comment.status === 'resolved' && (
                          <span className="swan-comment-status">已解决</span>
                        )}
                      </div>
                      {!comment.deleted && (
                        <div className="swan-comment-actions">
                          {canResolve && (
                            <Button
                              type="text"
                              size="small"
                              loading={busyId === comment.id}
                              icon={
                                comment.status === 'resolved' ? (
                                  <RotateCcw
                                    className="swan-icon-tone-teal"
                                    aria-hidden="true"
                                    size={14}
                                  />
                                ) : (
                                  <CheckCircle2
                                    className="swan-icon-tone-success"
                                    aria-hidden="true"
                                    size={14}
                                  />
                                )
                              }
                              aria-label={
                                comment.status === 'resolved' ? '重新打开评论' : '标记为已解决'
                              }
                              onClick={() => void toggleResolved(comment)}
                            />
                          )}
                          {comment.canEdit && (
                            <Button
                              type="text"
                              size="small"
                              icon={
                                <Pencil
                                  className="swan-icon-tone-slate"
                                  aria-hidden="true"
                                  size={14}
                                />
                              }
                              aria-label="编辑评论"
                              onClick={() => {
                                setEditingId(comment.id);
                                setEditingDraft(comment.bodyText);
                                setEditingMentions(comment.mentionUsernames);
                              }}
                            />
                          )}
                          {comment.canDelete && (
                            <Button
                              danger
                              type="text"
                              size="small"
                              icon={
                                <Trash2
                                  className="swan-icon-tone-danger"
                                  aria-hidden="true"
                                  size={14}
                                />
                              }
                              aria-label="删除评论"
                              onClick={() => removeComment(comment)}
                            />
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
                          <Button size="small" onClick={() => setEditingId(null)}>
                            取消
                          </Button>
                          <Dropdown trigger={['click']} menu={mentionMenu('edit')}>
                            <Button
                              size="small"
                              icon={
                                <UserRoundPlus aria-hidden="true" size={14} strokeWidth={1.8} />
                              }
                            >
                              提及
                            </Button>
                          </Dropdown>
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
                      <>
                        {comment.quoteText && (
                          <blockquote className="swan-comment-quote">
                            {comment.quoteText}
                          </blockquote>
                        )}
                        <p className="swan-comment-body">{comment.bodyText}</p>
                      </>
                    )}
                  </div>
                </article>
              ))}
              {nextOffset !== null && (
                <Button type="text" block loading={loadingMore} onClick={() => void loadMore()}>
                  加载更多评论
                </Button>
              )}
            </>
          )}
        </div>

        {canComment && (
          <div className="swan-comment-composer">
            <div className="swan-comment-kind-toggle" role="tablist" aria-label="评论类型">
              <button
                type="button"
                role="tab"
                aria-selected={draftKind === 'comment'}
                className={draftKind === 'comment' ? 'is-active' : undefined}
                onClick={() => setDraftKind('comment')}
              >
                评论
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={draftKind === 'suggestion'}
                className={draftKind === 'suggestion' ? 'is-active' : undefined}
                onClick={() => setDraftKind('suggestion')}
              >
                修改建议
              </button>
            </div>
            {draftKind === 'suggestion' && (
              <TextArea
                className="swan-comment-quote-input"
                value={draftQuote}
                autoSize={{ minRows: 1, maxRows: 3 }}
                maxLength={500}
                placeholder="引用原文片段（可选）"
                onChange={(event) => setDraftQuote(event.target.value)}
              />
            )}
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
              <span>
                <Dropdown trigger={['click']} menu={mentionMenu('draft')}>
                  <Button
                    type="text"
                    size="small"
                    icon={<UserRoundPlus aria-hidden="true" size={14} strokeWidth={1.8} />}
                  >
                    提及
                  </Button>
                </Dropdown>
                {draft.length}/2000 · ⌘ Enter 发布
              </span>
              <Button
                type="primary"
                loading={posting}
                disabled={!draft.trim()}
                onClick={() => void postComment()}
              >
                发布评论
              </Button>
            </div>
          </div>
        )}
      </div>
    </Drawer>
  );
}
