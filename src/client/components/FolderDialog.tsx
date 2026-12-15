import { Check, FolderPen, X } from 'lucide-react';
import { FOLDER_NAME_MAX_LENGTH } from '@/shared/limits';

export default function RenameFolderDialog({
  name,
  saving,
  onChange,
  onClose,
  onSubmit,
}: {
  name: string;
  saving: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  return (
    <div
      className="swan-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="swan-folder-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="swan-folder-dialog-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
      >
        <header>
          <span>
            <FolderPen
              className="swan-icon-tone-amber"
              aria-hidden="true"
              size={13}
              strokeWidth={1.8}
            />
            GROUP
          </span>
          <h2 id="swan-folder-dialog-title">重命名分组</h2>
          <button type="button" aria-label="关闭" onClick={onClose}>
            <X className="swan-icon-tone-slate" aria-hidden="true" size={17} strokeWidth={1.8} />
          </button>
        </header>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <label htmlFor="swan-folder-name">名称</label>
          <input
            id="swan-folder-name"
            autoFocus
            maxLength={FOLDER_NAME_MAX_LENGTH}
            value={name}
            placeholder="例如：产品笔记"
            onChange={(event) => onChange(event.target.value)}
          />
          <p>最多 {FOLDER_NAME_MAX_LENGTH} 个字符，同一目录下名称不能重复。</p>
          <div className="swan-folder-dialog-actions">
            <span />
            <button type="button" onClick={onClose}>
              <X aria-hidden="true" size={14} strokeWidth={1.8} />
              取消
            </button>
            <button type="submit" className="is-primary" disabled={saving || !name.trim()}>
              <Check aria-hidden="true" size={14} strokeWidth={2} />
              {saving ? '保存中…' : '保存'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
