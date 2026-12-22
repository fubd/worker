import { useCallback, useEffect, useState } from 'react';
import { App, Badge, Button, Popover } from 'antd';
import {
  Bell,
  CheckCheck,
  ChevronDown,
  MessageSquareText,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useNavigate } from 'react-router';

import type {
  NotificationItem,
  NotificationType,
  NotificationTypeFilter,
  NotificationUnreadCountResponse,
} from '@/shared/types';
import { api } from '../api/client';
import { errorMessage } from '../errors';
import { formatDate, formatElapsedTime } from '../format';
import { documentRoleLabel } from '../workspace-utils';

const PAGE_SIZE = 20;
const NOTIFICATION_DATE_FORMAT: Intl.DateTimeFormatOptions = {
  month: 'numeric',
  day: 'numeric',
};
let notificationLoadSequence = 0;
// 同一窗口内合并未读计数请求：StrictMode 双挂载/重复事件可能触发两次相同 GET。
// 这是纯辅助计数，不缓存已读/未读状态，只复用并发中的请求。
let unreadCountInFlight: Promise<NotificationUnreadCountResponse> | null = null;

function notificationText(item: NotificationItem): string {
  const { target } = item;
  if (target.kind === 'folder') {
    const name = target.folder.name ? `「${target.folder.name}」` : '';
    switch (item.type) {
      case 'invite':
        return `邀请你${documentRoleLabel(item.payload.role)}分组${name}`;
      case 'role_changed':
        return item.payload.removed
          ? `将你移出了分组${name}`
          : `将你的分组权限改为${documentRoleLabel(item.payload.role)}`;
      case 'comment':
        return item.payload.reply ? `回复了你在分组${name}的评论` : `在分组${name}中评论了文档`;
      case 'mention':
        return `在分组${name}的评论中提到了你`;
    }
  }
  const title = target.document.title;
  switch (item.type) {
    case 'invite':
      return `邀请你${documentRoleLabel(item.payload.role)}「${title}」`;
    case 'role_changed':
      return `将你的权限改为${documentRoleLabel(item.payload.role)}`;
    case 'comment':
      return item.payload.reply ? `回复了你在「${title}」的评论` : `评论了「${title}」`;
    case 'mention':
      return `在「${title}」的评论中提到了你`;
  }
}

function notificationIcon(type: NotificationType) {
  if (type === 'invite') {
    return <UserPlus className="swan-icon-tone-blue" aria-hidden="true" size={16} />;
  }
  if (type === 'role_changed') {
    return <ShieldCheck className="swan-icon-tone-violet" aria-hidden="true" size={16} />;
  }
  return <MessageSquareText className="swan-icon-tone-teal" aria-hidden="true" size={16} />;
}

export function NotificationCenter({
  onUnreadCountChange,
}: {
  onUnreadCountChange: (count: number) => void;
}) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [typeFilter, setTypeFilter] = useState<NotificationTypeFilter>('all');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [readingAll, setReadingAll] = useState(false);

  const refreshUnread = useCallback(async () => {
    try {
      if (!unreadCountInFlight) {
        unreadCountInFlight = api.getUnreadNotificationCount().finally(() => {
          unreadCountInFlight = null;
        });
      }
      const result = await unreadCountInFlight;
      setUnreadCount(result.unreadCount);
      onUnreadCountChange(result.unreadCount);
    } catch {
      // 未读角标是辅助信息，不打断当前编辑。
    }
  }, [onUnreadCountChange]);

  useEffect(() => {
    void refreshUnread();
    const handleFocus = () => void refreshUnread();
    const handleChanged = () => void refreshUnread();
    window.addEventListener('focus', handleFocus);
    window.addEventListener('swan:notifications-changed', handleChanged);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('swan:notifications-changed', handleChanged);
    };
  }, [refreshUnread]);

  const load = useCallback(
    async (filterUnread = unreadOnly, filterType = typeFilter) => {
      const requestId = ++notificationLoadSequence;
      setLoading(true);
      try {
        const result = await api.listNotifications({
          unreadOnly: filterUnread,
          type: filterType,
          limit: PAGE_SIZE,
        });
        if (requestId !== notificationLoadSequence) return;
        setItems(result.items);
        setNextOffset(result.nextOffset);
        setUnreadCount(result.unreadCount);
        onUnreadCountChange(result.unreadCount);
      } catch (error) {
        if (requestId === notificationLoadSequence) {
          message.error(errorMessage(error, '通知加载失败'));
        }
      } finally {
        if (requestId === notificationLoadSequence) setLoading(false);
      }
    },
    [message, onUnreadCountChange, typeFilter, unreadOnly],
  );

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) void load();
  };

  const loadMore = async () => {
    if (nextOffset === null || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await api.listNotifications({
        offset: nextOffset,
        unreadOnly,
        type: typeFilter,
        limit: PAGE_SIZE,
      });
      setItems((current) => [...current, ...result.items]);
      setNextOffset(result.nextOffset);
    } catch (error) {
      message.error(errorMessage(error, '更多通知加载失败'));
    } finally {
      setLoadingMore(false);
    }
  };

  const changeFilter = (nextUnreadOnly: boolean, nextType = typeFilter) => {
    setUnreadOnly(nextUnreadOnly);
    setTypeFilter(nextType);
    void load(nextUnreadOnly, nextType);
  };

  const openNotification = async (item: NotificationItem) => {
    const accessRole =
      item.target.kind === 'folder'
        ? item.target.folder.accessRole
        : item.target.document.accessRole;
    if (!accessRole) {
      message.warning(
        item.target.kind === 'folder'
          ? '你已经没有这个分组的访问权限'
          : '你已经没有这篇文档的访问权限',
      );
      return;
    }
    if (!item.readAt) {
      try {
        await api.markNotificationRead(item.id);
        setItems((current) =>
          current.map((entry) =>
            entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry,
          ),
        );
        const nextCount = Math.max(0, unreadCount - 1);
        setUnreadCount(nextCount);
        onUnreadCountChange(nextCount);
      } catch {
        // 打开目标优先，已读失败不阻塞导航。
      }
    }

    if (item.target.kind === 'folder') {
      const query = new URLSearchParams();
      query.set('view', 'shared');
      query.set('folder', item.target.folder.id);
      setOpen(false);
      navigate(`/docs?${query.toString()}`);
      return;
    }
    const query = new URLSearchParams();
    if (item.target.document.accessRole !== 'owner') query.set('view', 'shared');
    if (item.target.commentId) query.set('comment', item.target.commentId);
    const search = query.toString();
    setOpen(false);
    navigate(`/docs/${item.target.document.id}${search ? `?${search}` : ''}`);
  };

  const readAll = async () => {
    if (readingAll || !unreadCount) return;
    setReadingAll(true);
    try {
      await api.markAllNotificationsRead();
      setItems((current) =>
        current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })),
      );
      setUnreadCount(0);
      onUnreadCountChange(0);
    } catch (error) {
      message.error(errorMessage(error, '全部已读失败'));
    } finally {
      setReadingAll(false);
    }
  };

  const content = (
    <div className="swan-notification-panel">
      <div className="swan-notification-head">
        <div className="swan-notification-head-copy">
          <strong>通知</strong>
          <span>{unreadCount ? `${unreadCount} 条未读` : '没有未读通知'}</span>
        </div>
        <div className="swan-notification-head-actions">
          <Button
            type="text"
            size="small"
            loading={readingAll}
            disabled={!unreadCount}
            icon={<CheckCheck aria-hidden="true" size={15} strokeWidth={1.8} />}
            onClick={readAll}
          >
            全部已读
          </Button>
        </div>
      </div>
      <div className="swan-notification-filters" role="group" aria-label="按阅读状态筛选">
        <button
          type="button"
          className={!unreadOnly ? 'is-selected' : undefined}
          aria-pressed={!unreadOnly}
          onClick={() => changeFilter(false)}
        >
          全部
        </button>
        <button
          type="button"
          className={unreadOnly ? 'is-selected' : undefined}
          aria-pressed={unreadOnly}
          onClick={() => changeFilter(true)}
        >
          未读
        </button>
      </div>
      <div
        className="swan-notification-filters swan-notification-type-filters"
        role="group"
        aria-label="按通知类型筛选"
      >
        <button
          type="button"
          className={typeFilter === 'all' ? 'is-selected' : undefined}
          aria-pressed={typeFilter === 'all'}
          onClick={() => changeFilter(unreadOnly, 'all')}
        >
          全部类型
        </button>
        <button
          type="button"
          className={typeFilter === 'membership' ? 'is-selected' : undefined}
          aria-pressed={typeFilter === 'membership'}
          onClick={() => changeFilter(unreadOnly, 'membership')}
        >
          成员与权限
        </button>
        <button
          type="button"
          className={typeFilter === 'comments' ? 'is-selected' : undefined}
          aria-pressed={typeFilter === 'comments'}
          onClick={() => changeFilter(unreadOnly, 'comments')}
        >
          评论
        </button>
        <button
          type="button"
          className={typeFilter === 'mentions' ? 'is-selected' : undefined}
          aria-pressed={typeFilter === 'mentions'}
          onClick={() => changeFilter(unreadOnly, 'mentions')}
        >
          @提醒
        </button>
      </div>
      <div className="swan-notification-list" aria-busy={loading || undefined}>
        {loading ? (
          <div className="swan-notification-state">正在加载通知…</div>
        ) : !items.length ? (
          <div className="swan-notification-state">
            <Bell aria-hidden="true" size={24} strokeWidth={1.6} />
            <strong>{unreadOnly ? '没有未读通知' : '还没有通知'}</strong>
          </div>
        ) : (
          items.map((item) => (
            <button
              type="button"
              className={
                item.readAt ? 'swan-notification-item' : 'swan-notification-item is-unread'
              }
              key={item.id}
              onClick={() => void openNotification(item)}
            >
              <span className="swan-notification-icon">{notificationIcon(item.type)}</span>
              <span className="swan-notification-copy">
                <span>
                  <strong>{item.actor.name}</strong>
                  {notificationText(item)}
                </span>
                {item.payload.excerpt && <small>{item.payload.excerpt}</small>}
                <time>
                  {formatElapsedTime(item.createdAt) ??
                    formatDate(item.createdAt, NOTIFICATION_DATE_FORMAT)}
                </time>
              </span>
              {!item.readAt && <i aria-label="未读" />}
            </button>
          ))
        )}
        {nextOffset !== null && (
          <Button type="text" block loading={loadingMore} onClick={loadMore}>
            <ChevronDown aria-hidden="true" size={14} strokeWidth={1.8} />
            加载更多
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <Popover
      arrow={false}
      content={content}
      open={open}
      placement="rightTop"
      trigger="click"
      rootClassName="swan-notification-popover"
      onOpenChange={handleOpenChange}
      styles={{ content: { padding: 0 } }}
    >
      <button
        type="button"
        className={open ? 'swan-sidebar-search-trigger is-active' : 'swan-sidebar-search-trigger'}
        aria-label={unreadCount ? `通知，${unreadCount} 条未读` : '通知'}
        title="通知"
      >
        <Badge count={unreadCount} size="small" overflowCount={99}>
          <Bell aria-hidden="true" size={18} strokeWidth={1.8} />
        </Badge>
      </button>
    </Popover>
  );
}
