import { useEffect, useState } from 'react';
import { App, Avatar, Button, Drawer, Input } from 'antd';
import {
  Check,
  CheckCircle2,
  LoaderCircle,
  MessageSquareText,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type { DocumentComment } from '@/shared/types';
import { api } from '../api/client';

const { TextArea } = Input;
const PAGE_SIZE = 30;

function formatCommentTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '刚刚';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export default function DocumentCommentsDrawer({
  documentId,
  open,
  onClose,
}: {
  documentId: PublicId;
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
  const [editingId, setEditingId] = useState<PublicId | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [busyId, setBusyId] = useState<PublicId | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setEditingId(null);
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
          message.error(error instanceof Error ? error.message : '评论加载失败');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [documentId, message, open]);

  const postComment = async () => {
    const bodyText = draft.trim();
    if (!bodyText || posting) return;
    setPosting(true);
    try {
      const comment = await api.createDocumentComment(documentId, bodyText);
      setItems((current) => [comment, ...current]);
      setDraft('');
      message.success('评论已发布');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '评论发布失败');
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
      message.error(error instanceof Error ? error.message : '更多评论加载失败');
    } finally {
      setLoadingMore(false);
    }
  };

  const saveEdit = async (comment: DocumentComment) => {
    const bodyText = editingDraft.trim();
    if (!bodyText || busyId) return;
    setBusyId(comment.id);
    try {
      const updated = await api.updateDocumentComment(documentId, comment.id, bodyText);
      setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setEditingId(null);
      message.success('评论已更新');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '评论更新失败');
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
          message.error(error instanceof Error ? error.message : '评论删除失败');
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
      message.error(error instanceof Error ? error.message : '评论状态更新失败');
    } finally {
      setBusyId(null);
    }
  };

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
          ) : items.length === 0 ? (
            <div className="swan-comments-state">
              <span className="swan-comments-state-icon">
                <MessageSquareText aria-hidden="true" size={22} strokeWidth={1.7} />
              </span>
              <strong>还没有评论</strong>
              <span>记录想法、待确认的问题，或给未来的自己留一条备注。</span>
            </div>
          ) : (
            <>
              {items.map((comment) => (
                <article
                  className={[
                    'swan-comment',
                    comment.deleted && 'is-deleted',
                    comment.status === 'resolved' && 'is-resolved',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  key={comment.id}
                >
                  <Avatar src={comment.author.avatarUrl || undefined} size={32}>
                    {comment.author.name.slice(0, 1)}
                  </Avatar>
                  <div className="swan-comment-main">
                    <header className="swan-comment-head">
                      <div>
                        <strong>{comment.author.name}</strong>
                        <time>{formatCommentTime(comment.createdAt)}</time>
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
              <span>{draft.length}/2000 · ⌘ Enter 发布</span>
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
