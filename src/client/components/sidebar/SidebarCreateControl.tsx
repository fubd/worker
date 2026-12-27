import { Dropdown, type MenuProps } from 'antd';
import { ChevronDown, FileDown, FileText, Plus } from 'lucide-react';

import type { SaveState } from '../../workspace-utils';

interface SidebarCreateControlProps {
  creating: boolean;
  saveState: SaveState;
  onCreate: () => void;
  onImport: () => void;
}

export function SidebarCreateControl({
  creating,
  saveState,
  onCreate,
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
        placement="bottomRight"
        overlayClassName="swan-create-menu"
        menu={{
          items: createMenuItems,
          onClick: ({ key }) => {
            if (key === 'document') onCreate();
            if (key === 'import') onImport();
          },
        }}
      >
        <button
          type="button"
          className="swan-sidebar-create-main"
          aria-label="新建"
          aria-keyshortcuts="N"
          title="新建到全部文档（N）"
          disabled={busy}
        >
          <Plus
            className="swan-sidebar-create-icon"
            aria-hidden="true"
            size={16}
            strokeWidth={1.8}
          />
          <span>新建</span>
          <ChevronDown
            className="swan-sidebar-create-chevron"
            aria-hidden="true"
            size={13}
            strokeWidth={2}
          />
        </button>
      </Dropdown>
    </div>
  );
}
