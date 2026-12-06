import { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Badge, Button, Popover, Switch } from 'antd';
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  ChevronDown,
  MessageSquareText,
  Settings2,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';

import type {
  NotificationItem,
  NotificationPreferences,
  NotificationType,
  NotificationTypeFilter,
} from '@/shared/types';
import { api } from '../api/client';
import { documentRoleLabel } from '../workspace-utils';

const PAGE_SIZE = 20;

function notificationText(item: NotificationItem): string {
  if (item.target.kind === 'folder') {
    const name = item.target.folder.name ? `「${item.target.folder.name}」` : '';
    switch (item.type) {
      case 'invite':
        return `邀请你${documentRoleLabel(item.payload.role)}分组${name}`;
      case 'role_changed':
        return item.payload.removed
          ? `将你移出了分组${name}`
          : `将你的分组权限改为${documentRoleLabel(item.payload.role)}`;
      case 'comment':
      case 'mention':
        return item.type === 'mention'
          ? `在分组${name}的评论中提到了你`
          : `在分组${name}中评论了文档`;
    }
  }
  const title = item.target.document.title;
  switch (item.type) {
    case 'invite':
      return `邀请你${documentRoleLabel(item.payload.role)}「${title}」`;
    case 'role_changed':
      return `将你的权限改为${documentRoleLabel(item.payload.role)}`;
    case 'comment':
      return `评论了「${title}」`;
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

function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const elapsed = Date.now() - date.getTime();
  if (elapsed < 60_000) return '刚刚';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} 分钟前`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)} 小时前`;
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
  }).format(date);
}

export function NotificationCenter({
  onUnreadCountChange,
}: {
  onUnreadCountChange: (count: number) => void;
}) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [typeFilter, setTypeFilter] = useState<NotificationTypeFilter>('all');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [readingAll, setReadingAll] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferencesLoading, setPreferencesLoading] = useState(false);
  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [preferences, setPreferences] = useState<NotificationPreferences>({
    comments: true,
    mentions: true,
    memberChanges: true,
  });

  const refreshUnread = useCallback(async () => {
    try {
      const result = await api.getUnreadNotificationCount();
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

  useEffect(() => {
    void refreshUnread();
  }, [location.pathname, location.search, refreshUnread]);

  const load = useCallback(
    async (filterUnread = unreadOnly, filterType = typeFilter) => {
      setLoading(true);
      try {
        const result = await api.listNotifications({
          unreadOnly: filterUnread,
          type: filterType,
          limit: PAGE_SIZE,
        });
        setItems(result.items);
        setNextCursor(result.nextCursor);
        setUnreadCount(result.unreadCount);
        onUnreadCountChange(result.unreadCount);
      } catch (error) {
        message.error(error instanceof Error ? error.message : '通知加载失败');
      } finally {
        setLoading(false);
      }
    },
    [message, onUnreadCountChange, typeFilter, unreadOnly],
  );

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setSettingsOpen(false);
    if (nextOpen) void load();
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await api.listNotifications({
        cursor: nextCursor,
        unreadOnly,
        type: typeFilter,
        limit: PAGE_SIZE,
      });
      setItems((current) => [...current, ...result.items]);
      setNextCursor(result.nextCursor);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '更多通知加载失败');
    } finally {
      setLoadingMore(false);
    }
  };

  const changeFilter = (nextUnreadOnly: boolean, nextType = typeFilter) => {
    setUnreadOnly(nextUnreadOnly);
    setTypeFilter(nextType);
    void load(nextUnreadOnly, nextType);
  };

  const openSettings = useCallback(async () => {
    setSettingsOpen(true);
    setPreferencesLoading(true);
    try {
      setPreferences(await api.getNotificationPreferences());
    } catch (error) {
      message.error(error instanceof Error ? error.message : '通知设置加载失败');
    } finally {
      setPreferencesLoading(false);
    }
  }, [message]);

  const savePreferences = async (next: NotificationPreferences) => {
    if (preferencesSaving) return;
    const previous = preferences;
    setPreferences(next);
    setPreferencesSaving(true);
    try {
      setPreferences(await api.updateNotificationPreferences(next));
    } catch (error) {
      setPreferences(previous);
      message.error(error instanceof Error ? error.message : '通知设置保存失败');
    } finally {
      setPreferencesSaving(false);
    }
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
    if (readingAll || unreadCount === 0) return;
    setReadingAll(true);
    try {
      await api.markAllNotificationsRead();
      setItems((current) =>
        current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })),
      );
      setUnreadCount(0);
      onUnreadCountChange(0);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '全部已读失败');
    } finally {
      setReadingAll(false);
    }
  };

  const content = useMemo(
    () => (
      <div className="swan-notification-panel">
        {settingsOpen ? (
          <div
            className="swan-notification-view swan-notification-settings"
            role="region"
            aria-label="通知设置"
          >
            <div className="swan-notification-head">
              <div className="swan-notification-settings-title">
                <Button
                  type="text"
                  size="small"
                  aria-label="返回通知列表"
                  icon={<ArrowLeft aria-hidden="true" size={16} strokeWidth={1.8} />}
                  onClick={() => setSettingsOpen(false)}
                />
                <div className="swan-notification-settings-copy">
                  <strong>通知设置</strong>
                  <span>{preferencesSaving ? '正在保存…' : '设置会同步到你的账号'}</span>
                </div>
              </div>
            </div>
            <div
              className="swan-notification-preferences"
              aria-busy={preferencesLoading || undefined}
            >
              <p>邀请始终会送达。其他通知可以按需要关闭。</p>
              {(
                [
                  {
                    key: 'memberChanges',
                    title: '成员与权限变化',
                    description: '协作者角色变化或被移出共享内容时提醒。',
                  },
                  {
                    key: 'comments',
                    title: '评论',
                    description: '有人评论你拥有的文档时提醒。',
                  },
                  {
                    key: 'mentions',
                    title: '@提醒',
                    description: '有人在评论中明确提到你时提醒。',
                  },
                ] as const
              ).map((item) => (
                <div className="swan-notification-preference-row" key={item.key}>
                  <span>
                    <strong>{item.title}</strong>
                    <small>{item.description}</small>
                  </span>
                  <Switch
                    checked={preferences[item.key]}
                    disabled={preferencesLoading || preferencesSaving}
                    aria-label={item.title}
                    onChange={(checked) =>
                      void savePreferences({
                        ...preferences,
                        [item.key]: checked,
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="swan-notification-view">
            <div className="swan-notification-head">
              <div>
                <strong>通知</strong>
                <span>{unreadCount > 0 ? `${unreadCount} 条未读` : '没有未读通知'}</span>
              </div>
              <div className="swan-notification-head-actions">
                <Button
                  type="text"
                  size="small"
                  loading={readingAll}
                  disabled={unreadCount === 0}
                  icon={<CheckCheck aria-hidden="true" size={15} strokeWidth={1.8} />}
                  onClick={() => void readAll()}
                >
                  全部已读
                </Button>
                <Button
                  type="text"
                  size="small"
                  aria-label="通知设置"
                  icon={<Settings2 aria-hidden="true" size={15} strokeWidth={1.8} />}
                  onClick={() => void openSettings()}
                />
              </div>
            </div>
            <div className="swan-notification-filters">
              <button
                type="button"
                className={!unreadOnly ? 'is-selected' : undefined}
                onClick={() => changeFilter(false)}
              >
                全部
              </button>
              <button
                type="button"
                className={unreadOnly ? 'is-selected' : undefined}
                onClick={() => changeFilter(true)}
              >
                未读
              </button>
            </div>
            <div className="swan-notification-filters swan-notification-type-filters">
              <button
                type="button"
                className={typeFilter === 'all' ? 'is-selected' : undefined}
                onClick={() => changeFilter(unreadOnly, 'all')}
              >
                全部类型
              </button>
              <button
                type="button"
                className={typeFilter === 'membership' ? 'is-selected' : undefined}
                onClick={() => changeFilter(unreadOnly, 'membership')}
              >
                成员与权限
              </button>
              <button
                type="button"
                className={typeFilter === 'comments' ? 'is-selected' : undefined}
                onClick={() => changeFilter(unreadOnly, 'comments')}
              >
                评论
              </button>
              <button
                type="button"
                className={typeFilter === 'mentions' ? 'is-selected' : undefined}
                onClick={() => changeFilter(unreadOnly, 'mentions')}
              >
                @提醒
              </button>
            </div>
            <div className="swan-notification-list" aria-busy={loading || undefined}>
              {loading ? (
                <div className="swan-notification-state">正在加载通知…</div>
              ) : items.length === 0 ? (
                <div className="swan-notification-state">
                  <Bell aria-hidden="true" size={21} strokeWidth={1.7} />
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
                      <time>{formatNotificationTime(item.createdAt)}</time>
                    </span>
                    {!item.readAt && <i aria-label="未读" />}
                  </button>
                ))
              )}
              {nextCursor && (
                <Button type="text" block loading={loadingMore} onClick={() => void loadMore()}>
                  <ChevronDown aria-hidden="true" size={14} strokeWidth={1.8} />
                  加载更多
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    ),
    [
      items,
      loading,
      loadingMore,
      nextCursor,
      openSettings,
      preferences,
      preferencesLoading,
      preferencesSaving,
      readAll,
      readingAll,
      savePreferences,
      settingsOpen,
      typeFilter,
      unreadCount,
      unreadOnly,
    ],
  );

  return (
    <>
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
          aria-label={unreadCount > 0 ? `通知，${unreadCount} 条未读` : '通知'}
          title="通知"
        >
          <Badge count={unreadCount} size="small" overflowCount={99}>
            <Bell aria-hidden="true" size={18} strokeWidth={1.8} />
          </Badge>
        </button>
      </Popover>
    </>
  );
}
