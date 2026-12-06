import { Button } from 'antd';
import { CircleAlert, Clock3, FilePlus2, Plus, Star, UsersRound } from 'lucide-react';

import type { DocumentView } from '../../workspace-utils';

interface DocsWorkspaceEmptyProps {
  loadError: string | null;
  onCreateDocument: () => void;
  view: DocumentView;
}

export function DocsWorkspaceEmpty({ loadError, onCreateDocument, view }: DocsWorkspaceEmptyProps) {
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
            <span>新建一篇文档，开始让文字飞起来。</span>
            <Button
              type="primary"
              icon={<Plus aria-hidden="true" size={16} strokeWidth={1.8} />}
              onClick={onCreateDocument}
            >
              新建文档
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
