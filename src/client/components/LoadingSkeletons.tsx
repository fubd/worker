export function DocumentLoading({ label = '正在打开文档' }: { label?: string }) {
  return (
    <div
      className="swan-editor-canvas swan-document-loading"
      role="status"
      aria-label={label}
      aria-live="polite"
    >
      <div className="swan-editor-stage" aria-hidden="true">
        <aside className="swan-editor-margin">
          <span>DOCUMENT</span>
        </aside>
        <article className="swan-editor-page swan-document-skeleton">
          <span className="swan-editor-kicker">私人笔记 · 写作</span>
          <span className="swan-skeleton-bar swan-document-skeleton-title" />
          <div className="swan-document-skeleton-meta">
            <span className="swan-skeleton-bar" />
            <span className="swan-skeleton-bar" />
            <span className="swan-skeleton-bar" />
          </div>
          <div className="swan-document-skeleton-copy">
            <span className="swan-skeleton-bar" />
            <span className="swan-skeleton-bar" />
            <span className="swan-skeleton-bar" />
            <span className="swan-skeleton-bar" />
            <span className="swan-skeleton-bar" />
            <span className="swan-skeleton-bar" />
          </div>
        </article>
        <aside className="swan-editor-margin is-right" />
      </div>
    </div>
  );
}

export function SidebarListSkeleton({ label = '正在载入文档' }: { label?: string }) {
  return (
    <div className="swan-sidebar-loading-list" role="status" aria-label={label}>
      <span className="swan-sr-only">{label}</span>
      {Array.from({ length: 5 }, (_, index) => (
        <span
          className="swan-sidebar-loading-row"
          aria-hidden="true"
          key={`sidebar-loading-${index}`}
        >
          <span className="swan-skeleton-bar" />
          <span className="swan-skeleton-bar" />
        </span>
      ))}
    </div>
  );
}
