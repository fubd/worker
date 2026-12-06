import { useState } from 'react';
import { Popover } from 'antd';
import {
  BellRing,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Database,
  FileText,
  KeyRound,
  LogOut,
  Paperclip,
  Settings2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router';

import type { AccountUsage, AuthUser } from '@/shared/types';
import { api } from '../../api/client';
import { GithubIcon, GoogleIcon } from '../BrandIcons';
import { UserAvatar } from '../UserAvatar';
import { NotificationSettingsPanel } from './NotificationSettingsPanel';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function SidebarUserMenu({
  user,
  linkedProviders,
  notificationUnread,
  onBindProvider,
  onOpenPasswordSettings,
  onSignOut,
  isTrashActive,
  onNavigate,
}: {
  user: AuthUser;
  linkedProviders: string[];
  notificationUnread: number;
  onBindProvider: (provider: 'google' | 'github') => void;
  onOpenPasswordSettings: () => void;
  onSignOut: () => void;
  isTrashActive: boolean;
  onNavigate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState<AccountUsage | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [notificationSettingsOpen, setNotificationSettingsOpen] = useState(false);

  const loadUsage = async () => {
    if (usageLoading || usage) return;
    setUsageLoading(true);
    setUsageError(null);
    try {
      const summary = await api.getAccountSummary();
      setUsage(summary.usage);
    } catch (error) {
      setUsageError(error instanceof Error ? error.message : '使用情况加载失败');
    } finally {
      setUsageLoading(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setNotificationSettingsOpen(false);
    if (nextOpen) void loadUsage();
  };

  const closePanel = () => setOpen(false);
  const documentUsed = usage ? usage.documents.active + usage.documents.trash : null;

  const panel = notificationSettingsOpen ? (
    <NotificationSettingsPanel onBack={() => setNotificationSettingsOpen(false)} />
  ) : (
    <div className="swan-account-panel">
      <div className="swan-account-panel-identity">
        <UserAvatar user={user} size={42} />
        <span>
          <strong>{user.name}</strong>
          <small>{user.email ?? (user.username ? `@${user.username}` : '尚未绑定邮箱')}</small>
        </span>
      </div>

      <div className="swan-account-panel-status">
        <span>
          <ShieldCheck className="swan-icon-tone-teal" size={16} strokeWidth={1.8} />
          登录与安全
        </span>
        <span className="swan-account-panel-methods" aria-label="已启用的登录方式">
          {user.hasPassword && (
            <span className="swan-account-panel-method" title="账号密码" aria-label="账号密码">
              <KeyRound className="swan-icon-tone-violet" size={13} strokeWidth={1.9} />
            </span>
          )}
          {linkedProviders.includes('google') && (
            <span className="swan-account-panel-method" title="Google" aria-label="Google">
              <GoogleIcon size={14} />
            </span>
          )}
          {linkedProviders.includes('github') && (
            <span className="swan-account-panel-method" title="GitHub" aria-label="GitHub">
              <GithubIcon size={14} />
            </span>
          )}
        </span>
      </div>

      <div className="swan-account-panel-usage">
        <span>
          <Database className="swan-icon-tone-blue" size={16} strokeWidth={1.8} />
          当前使用情况
        </span>
        {usageError ? (
          <small>{usageError}</small>
        ) : usageLoading ? (
          <small>正在读取…</small>
        ) : usage ? (
          <small className="swan-account-panel-usage-summary">
            <span>
              <strong>{documentUsed}</strong> 篇文档
              <span className="swan-account-panel-usage-icon" aria-hidden="true">
                <FileText className="swan-icon-tone-blue" size={12} />
              </span>
            </span>
            <span className="swan-account-panel-usage-divider" aria-hidden="true">
              ·
            </span>
            <span>
              <strong>{formatBytes(usage.attachments.bytes)}</strong> 附件
              <span className="swan-account-panel-usage-icon" aria-hidden="true">
                <Paperclip className="swan-icon-tone-teal" size={12} />
              </span>
            </span>
          </small>
        ) : (
          <small>打开后读取</small>
        )}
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
        <button type="button" onClick={() => setNotificationSettingsOpen(true)}>
          <BellRing className="swan-icon-tone-blue" size={16} strokeWidth={1.8} />
          <span>通知设置</span>
          <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          onClick={() => {
            closePanel();
            onOpenPasswordSettings();
          }}
        >
          <KeyRound className="swan-icon-tone-violet" size={16} strokeWidth={1.8} />
          <span>{user.hasPassword ? '修改登录密码' : '设置登录密码'}</span>
          <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
        </button>
        {!linkedProviders.includes('google') && (
          <button
            type="button"
            onClick={() => {
              closePanel();
              onBindProvider('google');
            }}
          >
            <span className="swan-brand-menu-icon">
              <GoogleIcon size={16} />
            </span>
            <span>绑定 Google</span>
            <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
          </button>
        )}
        {!linkedProviders.includes('github') && (
          <button
            type="button"
            onClick={() => {
              closePanel();
              onBindProvider('github');
            }}
          >
            <span className="swan-brand-menu-icon">
              <GithubIcon size={16} />
            </span>
            <span>绑定 GitHub</span>
            <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
          </button>
        )}
        <Link to="/account#recovery" onClick={closePanel}>
          <CircleHelp className="swan-icon-tone-amber" size={16} strokeWidth={1.8} />
          <span>帮助与账号恢复</span>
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
