import { useState } from 'react';
import { Popover } from 'antd';
import { ChevronDown, ChevronRight, LogOut, Settings2, Trash2 } from 'lucide-react';
import { Link } from 'react-router';

import type { AuthUser } from '@/shared/types';
import { UserAvatar } from '../UserAvatar';

export function SidebarUserMenu({
  user,
  notificationUnread,
  onSignOut,
  isTrashActive,
  onNavigate,
}: {
  user: AuthUser;
  notificationUnread: number;
  onSignOut: () => void;
  isTrashActive: boolean;
  onNavigate: () => void;
}) {
  const [open, setOpen] = useState(false);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
  };

  const closePanel = () => setOpen(false);

  const panel = (
    <div className="swan-account-panel">
      <div className="swan-account-panel-identity">
        <UserAvatar user={user} size={42} />
        <span>
          <strong>{user.name}</strong>
          <small>{user.email ?? (user.username ? `@${user.username}` : '尚未绑定邮箱')}</small>
        </span>
      </div>

      <div className="swan-account-panel-actions">
        <Link
          aria-current={isTrashActive ? 'page' : undefined}
          className={isTrashActive ? 'is-selected' : undefined}
          to="/trash"
          onClick={() => {
            closePanel();
            onNavigate();
          }}
        >
          <Trash2 className="swan-icon-tone-rose" size={16} strokeWidth={1.8} />
          <span>回收站</span>
          <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
        </Link>
        <Link to="/account" onClick={closePanel}>
          <Settings2 className="swan-icon-tone-slate" size={16} strokeWidth={1.8} />
          <span>账号设置</span>
          <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
        </Link>
      </div>

      <div className="swan-account-panel-session">
        <button
          className="swan-account-panel-signout"
          type="button"
          onClick={() => {
            closePanel();
            onSignOut();
          }}
        >
          <LogOut className="swan-icon-tone-rose" size={16} strokeWidth={1.8} />
          <span>退出登录</span>
        </button>
      </div>
    </div>
  );

  return (
    <Popover
      arrow={false}
      content={panel}
      open={open}
      onOpenChange={handleOpenChange}
      placement="topLeft"
      trigger="click"
      rootClassName="swan-account-popover"
      styles={{ content: { padding: 0 } }}
    >
      <button
        type="button"
        className={open ? 'swan-sidebar-user is-open' : 'swan-sidebar-user'}
        aria-expanded={open}
        aria-label="打开用户菜单"
      >
        <UserAvatar className="swan-sidebar-user-avatar" user={user} size={32} />
        {notificationUnread > 0 && (
          <span
            className="swan-sidebar-user-notification"
            aria-label={`${notificationUnread} 条未读通知`}
          >
            {notificationUnread > 99 ? '99+' : notificationUnread}
          </span>
        )}
        <span className="swan-sidebar-user-copy">
          <strong>{user.name}</strong>
          <small>{user.email ?? `@${user.username ?? '未绑定'}`}</small>
        </span>
        <span className="swan-sidebar-user-action">
          <ChevronDown
            className="swan-icon-tone-slate swan-sidebar-user-chevron"
            aria-hidden="true"
            size={14}
            strokeWidth={1.8}
          />
        </span>
      </button>
    </Popover>
  );
}
