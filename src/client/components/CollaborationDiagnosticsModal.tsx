import { useEffect, useState } from 'react';
import { App, Modal, Tag } from 'antd';
import { Activity, Cable, CircleAlert, RefreshCw, ShieldCheck, Unplug } from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type {
  CollaborationDiagnosticEvent,
  CollaborationDiagnostics,
  CollaborationEventType,
} from '@/shared/types';
import { api } from '../api/client';

const EVENT_LABELS: Record<CollaborationEventType, string> = {
  ticket_issued: '签发协作票据',
  ticket_rejected: '拒绝协作票据',
  connection_open: '建立实时连接',
  connection_close: '关闭实时连接',
  access_revoked: '权限撤销并断开',
  access_check_failed: '权限复查失败',
  projection_failed: '正文投影失败',
  projection_recovered: '正文投影恢复',
  snapshot_incomplete: '协作快照不完整',
  seed_failed: '初始化协作正文失败',
};

const DETAIL_LABELS: Record<string, string> = {
  code: '关闭代码',
  reason: '原因',
  role: '角色',
};

const ROLE_LABELS: Record<string, string> = {
  owner: '所有者',
  editor: '可编辑',
  commenter: '可评论',
  viewer: '仅查看',
};

const CLOSE_CODE_LABELS: Record<number, string> = {
  1000: '正常结束',
  1001: '页面已离开',
  1006: '网络异常断开',
  1011: '服务端异常',
  1012: '服务重启',
  1013: '稍后重连',
};

function isAbnormalClose(event: CollaborationDiagnosticEvent): boolean {
  return (
    event.type === 'connection_close' &&
    (event.details.clean === false || event.details.code === 1006)
  );
}

function eventTone(
  event: CollaborationDiagnosticEvent,
): 'default' | 'success' | 'warning' | 'error' {
  if (event.type === 'projection_recovered') return 'success';
  if (event.type === 'ticket_rejected' || event.type === 'access_revoked') return 'warning';
  if (
    event.type === 'access_check_failed' ||
    event.type === 'projection_failed' ||
    event.type === 'snapshot_incomplete' ||
    event.type === 'seed_failed' ||
    isAbnormalClose(event)
  ) {
    return 'error';
  }
  return 'default';
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function EventRow({ event }: { event: CollaborationDiagnosticEvent }) {
  const detailEntries = Object.entries(event.details)
    .filter(([key, value]) => {
      if (key === 'clean') return false;
      return (
        (typeof value === 'string' && value.length > 0) ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      );
    })
    .map(([key, value]) => {
      let displayValue = String(value);
      if (key === 'role' && typeof value === 'string') {
        displayValue = ROLE_LABELS[value] ?? value;
      } else if (key === 'code' && typeof value === 'number') {
        const label = CLOSE_CODE_LABELS[value];
        displayValue = label ? `${value}（${label}）` : String(value);
      } else if (typeof value === 'boolean') {
        displayValue = value ? '是' : '否';
      }
      return `${DETAIL_LABELS[key] ?? key}：${displayValue}`;
    });
  const actorLabel =
    event.actor === 'system' ? '系统' : (event.actorName ?? event.actorUsername ?? '成员');

  return (
    <div className="swan-collaboration-event">
      <span className={`swan-collaboration-event-mark is-${eventTone(event)}`} />
      <span className="swan-collaboration-event-copy">
        <span>
          <strong>{EVENT_LABELS[event.type]}</strong>
          <Tag bordered={false} title={event.actorUsername ? `@${event.actorUsername}` : undefined}>
            {actorLabel}
          </Tag>
        </span>
        {detailEntries.length > 0 && (
          <small title={detailEntries.join(' · ')}>{detailEntries.join(' · ')}</small>
        )}
      </span>
      <time>{formatTime(event.createdAt)}</time>
    </div>
  );
}

export function CollaborationDiagnosticsModal({
  documentId,
  open,
  onClose,
}: {
  documentId: PublicId;
  open: boolean;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [data, setData] = useState<CollaborationDiagnostics | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setData(null);
    api
      .getCollaborationDiagnostics(documentId)
      .then(setData)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          message.error(error instanceof Error ? error.message : '协作诊断加载失败');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [documentId, message, open]);

  return (
    <Modal
      open={open}
      title={
        <span className="swan-diagnostics-title">
          <Activity className="swan-icon-tone-teal" aria-hidden="true" size={18} />
          协作诊断
        </span>
      }
      width={720}
      centered
      footer={null}
      destroyOnHidden
      className="swan-safe-modal swan-diagnostics-modal"
      onCancel={onClose}
    >
      <div className="swan-diagnostics" aria-busy={loading || undefined}>
        {loading || !data ? (
          <div className="swan-diagnostics-state is-loading">
            <RefreshCw aria-hidden="true" size={18} />
            正在读取最近 24 小时记录…
          </div>
        ) : (
          <>
            <div className="swan-diagnostics-summary">
              <div>
                <Cable aria-hidden="true" size={16} />
                <span>建立连接</span>
                <strong>{data.summary.connectionOpens}</strong>
              </div>
              <div>
                <Unplug aria-hidden="true" size={16} />
                <span>关闭连接</span>
                <strong>{data.summary.connectionCloses}</strong>
              </div>
              <div>
                <ShieldCheck aria-hidden="true" size={16} />
                <span>权限撤销</span>
                <strong>{data.summary.accessRevoked}</strong>
              </div>
              <div className={data.summary.failures > 0 ? 'is-alert' : undefined}>
                <CircleAlert aria-hidden="true" size={16} />
                <span>异常</span>
                <strong>{data.summary.failures}</strong>
              </div>
            </div>

            <div className="swan-diagnostics-projection">
              <span>
                <strong>正文投影</strong>
                <small>
                  {data.projection
                    ? `版本 V${data.projection.projectedVersion} · ${formatTime(data.projection.projectedAt)}`
                    : '尚未产生协作正文投影'}
                </small>
              </span>
              <code>
                {data.projection ? data.projection.contentHash.slice(0, 12) : '无投影记录'}
              </code>
            </div>

            <div className="swan-diagnostics-events">
              <div className="swan-diagnostics-events-head">
                <strong>最近 24 小时事件</strong>
                <span>
                  票据 {data.summary.ticketIssued} 次 · 拒绝 {data.summary.ticketRejected} 次
                </span>
              </div>
              <div className="swan-diagnostics-events-list">
                {data.events.length === 0 ? (
                  <div className="swan-diagnostics-state">
                    <Activity aria-hidden="true" size={18} />
                    最近 24 小时没有协作事件
                  </div>
                ) : (
                  data.events.map((event) => <EventRow event={event} key={event.id} />)
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
