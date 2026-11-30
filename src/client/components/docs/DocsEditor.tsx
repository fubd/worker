import { useEffect, useState } from 'react';
import { Input } from 'antd';
import { CircleAlert, Clock3, CloudCheck, LoaderCircle, TriangleAlert } from 'lucide-react';

import { DOCUMENT_TITLE_MAX_LENGTH } from '@/shared/limits';
import { formatLastEditedAt, type DocumentMode, type SaveState } from '../../workspace-utils';

export function DocumentSkeleton() {
  return (
    <div
      className="swan-editor-canvas swan-document-loading"
      role="status"
      aria-label="正在加载文档"
    >
      <div className="swan-editor-stage">
        <aside className="swan-editor-margin" aria-hidden="true">
          <span>DOCUMENT</span>
          <div className="swan-skeleton-bar is-margin" />
          <div className="swan-skeleton-bar is-margin is-short" />
          <div className="swan-skeleton-bar is-margin is-short" />
        </aside>
        <article className="swan-editor-page">
          <span className="swan-editor-kicker">私人笔记 · 写作</span>
          <div className="swan-document-skeleton swan-loading-surface" aria-hidden="true">
            <div className="swan-skeleton-bar is-title" />
            <div className="swan-skeleton-meta">
              <div className="swan-skeleton-bar is-meta" />
              <div className="swan-skeleton-bar is-meta is-short" />
              <div className="swan-skeleton-bar is-meta is-folder-meta" />
            </div>
            <div className="swan-skeleton-bar is-toolbar" />
            <div className="swan-skeleton-copy">
              <div className="swan-skeleton-bar is-copy" />
              <div className="swan-skeleton-bar is-copy is-wide" />
              <div className="swan-skeleton-bar is-copy" />
              <div className="swan-skeleton-bar is-copy is-short" />
            </div>
          </div>
        </article>
        <aside className="swan-editor-margin is-right" aria-hidden="true" />
      </div>
    </div>
  );
}

export function SaveStatus({ state, updatedAt }: { state: SaveState; updatedAt: string }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (state !== 'idle') return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [state]);

  const syncing = state === 'dirty' || state === 'saving';
  const Icon =
    state === 'error'
      ? CircleAlert
      : state === 'conflict'
        ? TriangleAlert
        : syncing
          ? LoaderCircle
          : state === 'saved'
            ? CloudCheck
            : Clock3;
  const label =
    state === 'error'
      ? '保存失败'
      : state === 'conflict'
        ? '版本冲突'
        : syncing
          ? '正在保存...'
          : state === 'saved'
            ? '已保存'
            : `上次编辑 ${formatLastEditedAt(updatedAt, now)}`;

  return (
    <span className={`swan-save-state is-${state}`} aria-live="polite">
      <Icon
        className={syncing ? 'swan-save-icon is-spinning' : 'swan-save-icon'}
        aria-hidden="true"
        size={14}
        strokeWidth={1.8}
      />
      <span>{label}</span>
    </span>
  );
}

export function DocumentTitleInput({
  value: currentValue,
  mode,
  autoFocus,
  onChange,
}: {
  value: string;
  mode: DocumentMode;
  autoFocus?: boolean;
  onChange: (value: string) => void;
}) {
  if (mode === 'read') {
    return <h1 className="swan-doc-title-display">{currentValue.trim() || '无标题文档'}</h1>;
  }

  return (
    <Input.TextArea
      variant="borderless"
      className="swan-doc-title-input"
      autoSize={{ minRows: 1 }}
      value={currentValue}
      maxLength={DOCUMENT_TITLE_MAX_LENGTH}
      placeholder="无标题文档"
      autoFocus={autoFocus}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.preventDefault();
      }}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}
