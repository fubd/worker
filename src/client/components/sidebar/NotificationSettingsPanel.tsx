import { useEffect, useState } from 'react';
import { App, Switch } from 'antd';

import type { NotificationPreferences } from '@/shared/types';
import { api } from '../../api/client';
import { errorMessage } from '../../errors';

export function NotificationSettingsPanel() {
  const { message } = App.useApp();
  const [preferences, setPreferences] = useState<NotificationPreferences>({
    comments: true,
    mentions: true,
    memberChanges: true,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .getNotificationPreferences({ signal: controller.signal })
      .then(setPreferences)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        message.error(errorMessage(error, '通知设置加载失败'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [message]);

  const savePreferences = async (next: NotificationPreferences) => {
    if (saving) return;
    const previous = preferences;
    setPreferences(next);
    setSaving(true);
    try {
      setPreferences(await api.updateNotificationPreferences(next));
    } catch (error) {
      setPreferences(previous);
      message.error(errorMessage(error, '通知设置保存失败'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="swan-account-notification-settings"
      role="region"
      aria-label="通知设置"
      aria-busy={loading || undefined}
    >
      <div className="swan-account-notification-intro">
        <p>邀请始终会送达。其他通知可以按需要关闭。</p>
        <span aria-live="polite">
          {loading ? '正在读取设置…' : saving ? '正在保存…' : '设置会同步到你的账号'}
        </span>
      </div>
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
        <div className="swan-account-notification-row" key={item.key}>
          <span>
            <strong>{item.title}</strong>
            <small>{item.description}</small>
          </span>
          <Switch
            checked={preferences[item.key]}
            disabled={loading || saving}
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
  );
}
