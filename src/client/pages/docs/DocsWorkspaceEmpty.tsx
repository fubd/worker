import { useState } from 'react';
import { Button } from 'antd';
import {
  CircleAlert,
  Clock3,
  FilePlus2,
  FileUp,
  LayoutTemplate,
  Plus,
  SearchX,
  Star,
  UsersRound,
} from 'lucide-react';

import type { DocumentImportInput } from '@/shared/types';
import { DOCUMENT_TEMPLATES } from '../../document-templates';
import type { DocumentView } from '../../workspace-utils';

interface DocsWorkspaceEmptyProps {
  loadError: string | null;
  onCreateDocument: () => void;
  onImportDocument: () => void;
  onUseTemplate: (input: DocumentImportInput) => void;
  onClearSearch?: () => void;
  searchQuery?: string;
  view: DocumentView;
}

export function DocsWorkspaceEmpty({
  loadError,
  onCreateDocument,
  onImportDocument,
  onUseTemplate,
  onClearSearch,
  searchQuery = '',
  view,
}: DocsWorkspaceEmptyProps) {
  const [templatesOpen, setTemplatesOpen] = useState(false);
  return (
    <div className="swan-workspace-empty">
      <div className="swan-empty-state">
        {loadError ? (
          <>
            <span className="swan-empty-state-icon is-trash">
              <CircleAlert aria-hidden="true" size={22} strokeWidth={1.7} />
            </span>
            <strong>编辑器暂时无法打开</strong>
            <span>{loadError}</span>
          </>
        ) : searchQuery.trim() ? (
          <>
            <span className="swan-empty-state-icon is-search">
              <SearchX aria-hidden="true" size={22} strokeWidth={1.7} />
            </span>
            <strong>没有找到匹配的文档</strong>
            <span>
              没有与「{searchQuery.trim()}」匹配的标题或正文。换一个关键词，或返回全部文档。
            </span>
            {onClearSearch && (
              <Button type="primary" onClick={onClearSearch}>
                清除搜索
              </Button>
            )}
          </>
        ) : view === 'favorites' ? (
          <>
            <span className="swan-empty-state-icon is-favorite">
              <Star aria-hidden="true" size={22} strokeWidth={1.7} />
            </span>
            <strong>还没有收藏</strong>
            <span>在文档右上角点击星标，收藏的文档会置顶并集中显示在这里。</span>
          </>
        ) : view === 'recent' ? (
          <>
            <span className="swan-empty-state-icon is-recent">
              <Clock3 aria-hidden="true" size={22} strokeWidth={1.7} />
            </span>
            <strong>还没有浏览记录</strong>
            <span>打开一篇文档后，它会出现在这里。</span>
          </>
        ) : view === 'shared' ? (
          <>
            <span className="swan-empty-state-icon is-shared">
              <UsersRound aria-hidden="true" size={22} strokeWidth={1.7} />
            </span>
            <strong>还没有共享文档</strong>
            <span>其他账号把文档共享给你后，会集中显示在这里。</span>
          </>
        ) : (
          <>
            <span className="swan-empty-state-icon">
              <FilePlus2 aria-hidden="true" size={22} strokeWidth={1.7} />
            </span>
            <strong>从一张空白纸开始</strong>
            <span>新建一篇文档、导入已有内容，或从模板开始。</span>
            <div className="swan-empty-actions">
              <Button
                type="primary"
                icon={<Plus aria-hidden="true" size={16} strokeWidth={1.8} />}
                onClick={onCreateDocument}
              >
                新建文档
              </Button>
              <Button
                icon={<FileUp aria-hidden="true" size={15} strokeWidth={1.8} />}
                onClick={onImportDocument}
              >
                导入文档
              </Button>
              <Button
                icon={<LayoutTemplate aria-hidden="true" size={15} strokeWidth={1.8} />}
                onClick={() => setTemplatesOpen(true)}
              >
                从模板开始
              </Button>
            </div>
            <small className="swan-empty-hint">
              ⌘K 快速打开 · 自动保存 · 支持 Markdown / HTML / JSON
            </small>
          </>
        )}
      </div>
      {templatesOpen && (
        <TemplatesDialog
          onClose={() => setTemplatesOpen(false)}
          onUseTemplate={(input) => {
            setTemplatesOpen(false);
            onUseTemplate(input);
          }}
        />
      )}
    </div>
  );
}

function TemplatesDialog({
  onClose,
  onUseTemplate,
}: {
  onClose: () => void;
  onUseTemplate: (input: DocumentImportInput) => void;
}) {
  return (
    <div
      className="swan-template-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="swan-template-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="swan-template-dialog-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
      >
        <header>
          <div>
            <span>START WITH A SHAPE</span>
            <h2 id="swan-template-dialog-title">选择一个模板</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭模板选择">
            关闭
          </button>
        </header>
        <div className="swan-template-grid">
          {DOCUMENT_TEMPLATES.map((template) => (
            <button
              type="button"
              key={template.id}
              className="swan-template-card"
              onClick={() => onUseTemplate({ ...template.input, folderId: null })}
            >
              <LayoutTemplate
                className="swan-icon-tone-blue"
                aria-hidden="true"
                size={18}
                strokeWidth={1.7}
              />
              <strong>{template.name}</strong>
              <span>{template.description}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
