import { Avatar, Dropdown } from 'antd';
import { ChevronDown, LockKeyhole, LogOut } from 'lucide-react';

import type { AuthUser } from '@/shared/types';
import { GithubIcon, GoogleIcon } from '../BrandIcons';

export function SidebarUserMenu({
  user,
  linkedProviders,
  onBindProvider,
  onOpenPasswordSettings,
  onSignOut,
}: {
  user: AuthUser;
  linkedProviders: string[];
  onBindProvider: (provider: 'google' | 'github') => void;
  onOpenPasswordSettings: () => void;
  onSignOut: () => void;
}) {
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: [
          {
            key: 'password',
            icon: (
              <LockKeyhole
                className="swan-icon-tone-violet"
                aria-hidden="true"
                size={16}
                strokeWidth={1.8}
              />
            ),
            label: user.hasPassword ? '修改登录密码' : '设置登录密码',
          },
          ...(!linkedProviders.includes('google')
            ? [
                {
                  key: 'bind-google',
                  icon: (
                    <span className="swan-brand-menu-icon">
                      <GoogleIcon size={16} />
                    </span>
                  ),
                  label: '绑定 Google',
                },
              ]
            : []),
          ...(!linkedProviders.includes('github')
            ? [
                {
                  key: 'bind-github',
                  icon: (
                    <span className="swan-brand-menu-icon">
                      <GithubIcon size={16} />
                    </span>
                  ),
                  label: '绑定 GitHub',
                },
              ]
            : []),
          { type: 'divider' as const },
          {
            key: 'logout',
            icon: (
              <LogOut
                className="swan-icon-tone-rose"
                aria-hidden="true"
                size={16}
                strokeWidth={1.8}
              />
            ),
            label: '退出登录',
          },
        ],
        onClick: ({ key }) => {
          if (key === 'password') onOpenPasswordSettings();
          if (key === 'bind-google') onBindProvider('google');
          if (key === 'bind-github') onBindProvider('github');
          if (key === 'logout') onSignOut();
        },
      }}
    >
      <button type="button" className="swan-sidebar-user">
        <Avatar size={30} src={user.avatarUrl || undefined}>
          {user.name.slice(0, 1).toUpperCase()}
        </Avatar>
        <span className="swan-sidebar-user-copy">
          <strong>{user.name}</strong>
          <small>{user.email ?? `@${user.username ?? '未绑定'}`}</small>
        </span>
        <ChevronDown
          className="swan-icon-tone-slate"
          aria-hidden="true"
          size={14}
          strokeWidth={1.8}
        />
      </button>
    </Dropdown>
  );
}
