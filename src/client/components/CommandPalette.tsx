import { useEffect, useState } from 'react';
import { Modal } from 'antd';
import { Command } from 'cmdk';
import {
  Clock3,
  FilePlus2,
  FileText,
  LoaderCircle,
  Search,
  Star,
  Trash2,
  Users,
} from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import { api } from '../api/client';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onCreateDocument: () => void;
  onNavigate: (path: string) => void;
}

function commandDocumentTarget(id: PublicId): string {
  return `/docs/${id}`;
}

export function CommandPalette({
  open,
  onClose,
  onCreateDocument,
  onNavigate,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedValue, setSelectedValue] = useState('');
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedValue('');
    const controller = new AbortController();
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        setLoading(true);
        api
          .listDocuments({ query, signal: controller.signal })
          .then(async (owned) => {
            if (controller.signal.aborted) return [];
            const shared = await api
              .listSharedDocuments({ query, signal: controller.signal })
              .catch(() => ({ items: [] }));
            if (controller.signal.aborted) return [];
            const seen = new Set<PublicId>();
            return [...owned.items, ...shared.items].filter((document) => {
              if (seen.has(document.id)) return false;
              seen.add(document.id);
              return true;
            });
          })
          .then(setDocuments)
          .catch(() => {
            if (!controller.signal.aborted) setDocuments([]);
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          });
      },
      query ? 180 : 0,
    );

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const normalizedQuery = query.trim().toLocaleLowerCase('zh-CN');
  const matches = (...values: string[]) =>
    !normalizedQuery ||
    values.some((value) => value.toLocaleLowerCase('zh-CN').includes(normalizedQuery));
  const navigationItems = [
    { value: 'navigate-all', label: '全部文档', path: '/docs', icon: FileText, tone: 'blue' },
    {
      value: 'navigate-recent',
      label: '最近浏览',
      path: '/docs?view=recent',
      icon: Clock3,
      tone: 'teal',
    },
    {
      value: 'navigate-favorites',
      label: '收藏',
      path: '/docs?view=favorites',
      icon: Star,
      tone: 'amber',
    },
    {
      value: 'navigate-shared',
      label: '共享给我',
      path: '/docs?view=shared',
      icon: Users,
      tone: 'violet',
    },
    {
      value: 'navigate-trash',
      label: '回收站',
      path: '/trash',
      icon: Trash2,
      tone: 'rose',
    },
  ].filter((item) => matches(item.label));
  const showCreateAction = matches('新建文档', '新建', '创建');
  const commandValues = [
    ...(showCreateAction ? ['action-new-document'] : []),
    ...navigationItems.map((item) => item.value),
    ...documents.map((document) => commandDocumentTarget(document.id)),
  ];
  const activeValue = commandValues.includes(selectedValue)
    ? selectedValue
    : (commandValues[0] ?? '');

  const navigate = (path: string) => {
    onNavigate(path);
    onClose();
  };

  return (
    <Modal
      open={open}
      footer={null}
      closable={false}
      centered
      width={680}
      className="swan-safe-modal swan-command-modal"
      onCancel={onClose}
    >
      <Command
        label="快速打开"
        value={activeValue}
        onValueChange={setSelectedValue}
        shouldFilter={false}
        loop
      >
        <div className="swan-command-search">
          <Search aria-hidden="true" size={17} strokeWidth={1.8} />
          <Command.Input
            autoFocus
            value={query}
            placeholder="搜索文档，或输入操作..."
            onValueChange={setQuery}
          />
          {loading ? (
            <LoaderCircle
              className="swan-save-icon is-spinning swan-icon-tone-teal"
              aria-hidden="true"
              size={15}
            />
          ) : (
            <kbd>ESC</kbd>
          )}
        </div>

        <Command.List className="swan-command-list">
          <Command.Empty className="swan-command-empty">没有匹配的文档或操作</Command.Empty>

          {showCreateAction && (
            <Command.Group heading="操作">
              <Command.Item
                value="action-new-document"
                onSelect={() => {
                  onCreateDocument();
                  onClose();
                }}
              >
                <FilePlus2
                  className="swan-icon-tone-blue"
                  aria-hidden="true"
                  size={16}
                  strokeWidth={1.8}
                />
                <span>新建文档</span>
                <small>创建一篇空白文档</small>
              </Command.Item>
            </Command.Group>
          )}

          {navigationItems.length > 0 && (
            <Command.Group heading="前往">
              {navigationItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Command.Item
                    key={item.value}
                    value={item.value}
                    onSelect={() => navigate(item.path)}
                  >
                    <Icon
                      className={`swan-icon-tone-${item.tone}`}
                      aria-hidden="true"
                      size={16}
                      strokeWidth={1.8}
                    />
                    <span>{item.label}</span>
                  </Command.Item>
                );
              })}
            </Command.Group>
          )}

          <Command.Group heading={normalizedQuery ? '搜索结果' : '最近文档'}>
            {documents.map((document) => (
              <Command.Item
                key={document.id}
                value={commandDocumentTarget(document.id)}
                onSelect={() => {
                  if (document.accessRole && document.accessRole !== 'owner') {
                    navigate(`/docs/${document.id}?view=shared`);
                    return;
                  }
                  navigate(commandDocumentTarget(document.id));
                }}
              >
                <FileText
                  className="swan-icon-tone-blue"
                  aria-hidden="true"
                  size={16}
                  strokeWidth={1.8}
                />
                <span className="swan-command-document-copy">
                  <strong>{document.title}</strong>
                  <small>
                    {document.accessRole && document.accessRole !== 'owner' ? '共享给我 · ' : ''}
                    {document.ancestorTitles?.length
                      ? `${document.ancestorTitles.join(' / ')} · `
                      : ''}
                    {document.excerpt || '空白文档'}
                  </small>
                </span>
                {document.favorite && (
                  <Star
                    className="swan-command-favorite swan-icon-tone-amber"
                    aria-label="已收藏"
                    size={12}
                    strokeWidth={1.8}
                    fill="currentColor"
                  />
                )}
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>

        <div className="swan-command-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd>
            选择
          </span>
          <span>
            <kbd>↵</kbd>
            打开
          </span>
        </div>
      </Command>
    </Modal>
  );
}
