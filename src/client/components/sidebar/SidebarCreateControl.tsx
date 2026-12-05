import { Dropdown, type MenuProps } from 'antd';
import { FileDown, FileText, FolderPlus, Plus } from 'lucide-react';

import type { SaveState } from '../../workspace-utils';

interface SidebarCreateControlProps {
  creating: boolean;
  saveState: SaveState;
  onCreate: () => void;
  onCreateFolder: () => void;
  onImport: () => void;
}

export function SidebarCreateControl({
  creating,
  saveState,
  onCreate,
  onCreateFolder,
  onImport,
}: SidebarCreateControlProps) {
  const busy = creating || saveState === 'conflict';
  const createMenuItems: MenuProps['items'] = [
    {
      key: 'document',
      label: '新建文档',
      icon: (
        <FileText
          className="swan-menu-icon is-document swan-icon-tone-blue"
          aria-hidden="true"
          size={17}
          strokeWidth={1.8}
        />
      ),
      disabled: busy,
    },
    {
      key: 'folder',
      label: '新建分组',
      icon: (
        <FolderPlus
          className="swan-menu-icon is-folder swan-icon-tone-amber"
          aria-hidden="true"
          size={17}
          strokeWidth={1.8}
        />
      ),
    },
    {
      key: 'import',
      label: '导入文档',
      icon: (
        <FileDown
          className="swan-menu-icon is-import swan-icon-tone-teal"
          aria-hidden="true"
          size={17}
          strokeWidth={1.8}
        />
      ),
      disabled: busy,
    },
  ];

  return (
    <div className="swan-sidebar-create-control">
      <Dropdown
        trigger={['click']}
        placement="bottomLeft"
        overlayClassName="swan-create-menu"
        menu={{
          items: createMenuItems,
          onClick: ({ key }) => {
            if (key === 'document') onCreate();
            if (key === 'folder') onCreateFolder();
            if (key === 'import') onImport();
          },
        }}
      >
        <button
          type="button"
          className="swan-sidebar-create-main"
          aria-label="新建"
          title="新建"
          disabled={busy}
        >
          <Plus
            className="swan-sidebar-create-icon"
            aria-hidden="true"
            size={16}
            strokeWidth={1.8}
          />
          <span className="swan-sidebar-create-label">新建</span>
        </button>
      </Dropdown>
    </div>
  );
}
