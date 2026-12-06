import { Alert, Button } from 'antd';
import { RefreshCw } from 'lucide-react';

import type { SaveState } from '../../workspace-utils';

interface DocsWorkspaceNoticesProps {
  loadError: string | null;
  onClearLoadError: () => void;
  onReloadDocument: () => void;
  saveState: SaveState;
}

export function DocsWorkspaceNotices({
  loadError,
  onClearLoadError,
  onReloadDocument,
  saveState,
}: DocsWorkspaceNoticesProps) {
  if (!loadError && saveState !== 'conflict') return null;

  return (
    <div className="swan-workspace-notices">
      {loadError && (
        <Alert type="error" showIcon title={loadError} closable onClose={onClearLoadError} />
      )}
      {saveState === 'conflict' && (
        <Alert
          type="warning"
          showIcon
          title="这篇文档已在其他页面更新"
          description="当前编辑内容仍保留在页面上。重新加载会使用云端最新版本。"
          action={
            <Button
              size="small"
              icon={
                <RefreshCw
                  className="swan-icon-tone-blue"
                  aria-hidden="true"
                  size={14}
                  strokeWidth={1.8}
                />
              }
              onClick={onReloadDocument}
            >
              重新加载
            </Button>
          }
        />
      )}
    </div>
  );
}
