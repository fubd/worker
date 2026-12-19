import { useEffect, useState } from 'react';

import type { CollaborationSession } from '../../collaboration/session';

export function useCollaborationOnlineCount(collaboration: CollaborationSession): number {
  const [onlineCount, setOnlineCount] = useState(1);

  useEffect(() => {
    const awareness = collaboration.provider?.awareness;
    if (!awareness) return;
    const update = () => {
      const users = new Set<string>();
      for (const state of awareness.getStates().values()) {
        const user = state.user as { id?: unknown; name?: unknown } | undefined;
        const key =
          typeof user?.id === 'number'
            ? String(user.id)
            : typeof user?.name === 'string'
              ? user.name
              : null;
        if (key) users.add(key);
      }
      setOnlineCount(Math.max(users.size, 1));
    };
    awareness.on('change', update);
    update();
    return () => awareness.off('change', update);
  }, [collaboration.provider]);

  return onlineCount;
}

export function CollaborationPresence({
  status,
  onlineCount,
}: {
  status: CollaborationSession['status'];
  onlineCount: number;
}) {
  if (status === 'disabled') return null;
  // 轻量协作状态：单人时只显示小圆点（悬浮可见「仅你在线」），多人时才展示人数；
  // 连接中/回退状态弱化为非打扰提示，保存状态由顶栏 SaveStatus 单独负责。
  if (status === 'active' && onlineCount <= 1) {
    return (
      <span
        className="swan-collaboration-state is-active is-solo"
        title="仅你在线"
        aria-label="实时协作 · 仅你在线"
      >
        <span className="swan-collaboration-dot" aria-hidden="true" />
      </span>
    );
  }
  const label =
    status === 'active'
      ? `实时协作 · ${onlineCount} 人在线`
      : status === 'connecting'
        ? '正在连接协作'
        : '离线 · 内容仍会保存';

  return (
    <span className={`swan-collaboration-state is-${status}`} title={label} aria-live="polite">
      <span className="swan-collaboration-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
