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
import { errorMessage } from '../errors';
import { formatDate } from '../format';

const EVENT_LABELS: Record<CollaborationEventType, string> = {
  ticket_issued: '完成权限验证',
  ticket_rejected: '权限验证未通过',
  connection_open: '开启实时协作',
  connection_close: '结束实时协作',
  access_revoked: '协作权限已失效',
  access_check_failed: '权限复查未通过',
  projection_failed: '文档同步失败',
  projection_recovered: '文档同步已恢复',
  snapshot_incomplete: '文档内容加载不完整',
  seed_failed: '文档内容准备失败',
};

const DETAIL_LABELS: Record<string, string> = {
  code: '结束方式',
  reason: '原因',
  role: '权限',
  attempts: '重试次数',
};

const ROLE_LABELS: Record<string, string> = {
  owner: '所有者',
  editor: '可编辑',
  commenter: '可评论',
  viewer: '仅查看',
};

const CLOSE_CODE_LABELS: Record<number, string> = {
  1000: '协作正常结束',
  1001: '页面已离开',
  1006: '网络连接中断',
  1011: '雨燕暂时不可用',
  1012: '实时协作服务正在重启',
  1013: '稍后重连',
};

const REASON_LABELS: Record<string, string> = {
  forbidden: '没有编辑权限',
  role_not_editable: '当前权限不支持编辑',
  collaboration_disabled: '实时协作暂未开放',
  missing_ticket: '协作权限已失效',
  invalid_or_expired_ticket: '协作权限已过期',
  permission_revoked: '编辑权限已被移除',
  'network disconnected': '网络连接中断',
  'websocket disconnected without sending close frame.': '网络连接中断',
};

const DIAGNOSTIC_TIME_FORMAT: Intl.DateTimeFormatOptions = {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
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

function EventRow({ event }: { event: CollaborationDiagnosticEvent }) {
  const seenValues = new Set<string>();
  const detailEntries = Object.entries(event.details)
    .filter(([key, value]) => {
      if (key === 'clean' || key === 'error') return false;
      return (
        (typeof value === 'string' && value.length > 0) ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      );
    })
    .flatMap(([key, value]) => {
      let displayValue = String(value);
      if (key === 'role' && typeof value === 'string') {
        displayValue = ROLE_LABELS[value] ?? '未知权限';
      } else if (key === 'reason' && typeof value === 'string') {
        const normalizedReason = value.trim().toLowerCase();
        displayValue =
          REASON_LABELS[normalizedReason] ?? (/^[\x00-\x7f]*$/.test(value) ? '连接已结束' : value);
      } else if (key === 'code' && typeof value === 'number') {
        displayValue = CLOSE_CODE_LABELS[value] ?? '连接已结束';
      } else if (typeof value === 'boolean') {
        displayValue = value ? '是' : '否';
      }
      if (seenValues.has(displayValue)) return [];
      seenValues.add(displayValue);
      return [`${DETAIL_LABELS[key] ?? key}：${displayValue}`];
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
      <time>{formatDate(event.createdAt, DIAGNOSTIC_TIME_FORMAT)}</time>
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
      .getCollaborationDiagnostics(documentId, { signal: controller.signal })
      .then(setData)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          message.error(errorMessage(error, '实时协作状态加载失败'));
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
          实时协作状态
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
            正在读取最近 24 小时的协作记录…
          </div>
        ) : (
          <>
            <div className="swan-diagnostics-summary">
              <div>
                <Cable aria-hidden="true" size={16} />
                <span>开启次数</span>
                <strong>{data.summary.connectionOpens}</strong>
              </div>
              <div>
                <Unplug aria-hidden="true" size={16} />
                <span>断开次数</span>
                <strong>{data.summary.connectionCloses}</strong>
              </div>
              <div>
                <ShieldCheck aria-hidden="true" size={16} />
                <span>权限撤销</span>
                <strong>{data.summary.accessRevoked}</strong>
              </div>
              <div className={data.summary.failures > 0 ? 'is-alert' : undefined}>
                <CircleAlert aria-hidden="true" size={16} />
                <span>异常次数</span>
                <strong>{data.summary.failures}</strong>
              </div>
            </div>

            <div className="swan-diagnostics-projection">
              <span>
                <strong>文档同步</strong>
                <small>
                  {data.projection
                    ? `已同步至第 ${data.projection.projectedVersion} 版 · ${formatDate(data.projection.projectedAt, DIAGNOSTIC_TIME_FORMAT)}`
                    : '尚未完成第一次同步'}
                </small>
              </span>
              <span
                className={
                  data.projection
                    ? 'swan-diagnostics-projection-state is-synced'
                    : 'swan-diagnostics-projection-state'
                }
              >
                {data.projection ? '已同步' : '等待同步'}
              </span>
            </div>

            <div className="swan-diagnostics-events">
              <div className="swan-diagnostics-events-head">
                <strong>最近 24 小时记录</strong>
                <span>
                  权限验证 {data.summary.ticketIssued} 次 · 未通过 {data.summary.ticketRejected} 次
                </span>
              </div>
              <div className="swan-diagnostics-events-list">
                {data.events.length === 0 ? (
                  <div className="swan-diagnostics-state">
                    <Activity aria-hidden="true" size={18} />
                    最近 24 小时没有协作记录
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
