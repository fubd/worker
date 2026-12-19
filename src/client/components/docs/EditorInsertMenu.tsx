import { Button, Dropdown, type MenuProps } from 'antd';
import { Code2, Heading2, List, ListOrdered, Minus, Quote } from 'lucide-react';

import type { Editor } from '@tiptap/react';

interface EditorInsertMenuProps {
  editor: Editor;
}

/**
 * 编辑器“插入”菜单：提供常用结构化内容块，参考语雀/钉钉的插入生态。
 * 所有块都落在现有 TipTap StarterKit 节点内，不引入新的存储格式，保证协作投影与版本恢复兼容。
 */
export function EditorInsertMenu({ editor }: EditorInsertMenuProps) {
  const items: MenuProps['items'] = [
    {
      key: 'heading2',
      label: '二级标题',
      icon: <Heading2 aria-hidden="true" size={14} />,
    },
    {
      key: 'bullet',
      label: '无序列表',
      icon: <List aria-hidden="true" size={14} />,
    },
    {
      key: 'ordered',
      label: '有序列表',
      icon: <ListOrdered aria-hidden="true" size={14} />,
    },
    {
      key: 'quote',
      label: '引用块',
      icon: <Quote aria-hidden="true" size={14} />,
    },
    {
      key: 'code',
      label: '代码块',
      icon: <Code2 aria-hidden="true" size={14} />,
    },
    {
      type: 'divider',
    },
    {
      key: 'divider',
      label: '分隔线',
      icon: <Minus aria-hidden="true" size={14} />,
    },
  ];

  const handleInsert = (key: string) => {
    const chain = editor.chain().focus();
    if (key === 'heading2') chain.toggleHeading({ level: 2 }).run();
    else if (key === 'bullet') chain.toggleBulletList().run();
    else if (key === 'ordered') chain.toggleOrderedList().run();
    else if (key === 'quote') chain.toggleBlockquote().run();
    else if (key === 'code') chain.toggleCodeBlock().run();
    else if (key === 'divider') chain.setHorizontalRule().run();
  };

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomLeft"
      menu={{ items, onClick: ({ key }) => handleInsert(key) }}
    >
      <Button
        className="swan-editor-insert-button"
        size="small"
        type="text"
        aria-label="插入内容块"
        title="插入内容块"
      >
        ＋ 插入
      </Button>
    </Dropdown>
  );
}
