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
  const label =
    status === 'active'
      ? onlineCount > 1
        ? `实时协作 · ${onlineCount} 人在线`
        : '实时协作 · 仅你在线'
      : status === 'connecting'
        ? '正在开启实时协作'
        : '实时协作暂不可用 · 内容仍会保存';

  return (
    <span className={`swan-collaboration-state is-${status}`} title={label} aria-live="polite">
      <span className="swan-collaboration-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
