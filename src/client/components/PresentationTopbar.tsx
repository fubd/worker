import { useEffect, useMemo, useState } from 'react';
import { Button, Dropdown } from 'antd';
import { Minus, Plus, Presentation, RotateCcw, X } from 'lucide-react';

import type { JSONContent } from '@tiptap/react';

interface PresentationTopbarProps {
  content: JSONContent | null;
  onExit: () => void;
}

const PAGE_SLIDE_MAX_CHARS = 520;

function extractHeadingsAndParagraphs(
  content: JSONContent | null,
): Array<{ title: string; body: string }> {
  if (!content || !Array.isArray(content.content)) return [];
  const slides: Array<{ title: string; body: string[] }> = [];
  let current: { title: string; body: string[] } | null = null;
  for (const node of content.content) {
    const text = extractText(node).trim();
    if (node.type === 'heading' && text) {
      current = { title: text, body: [] };
      slides.push(current);
      continue;
    }
    if (!current) {
      current = { title: '正文', body: [] };
      slides.push(current);
    }
    if (text) current.body.push(text);
  }
  const result: Array<{ title: string; body: string }> = [];
  for (const slide of slides) {
    let chunk: string[] = [];
    let length = 0;
    for (const paragraph of slide.body) {
      if (length > 0 && length + paragraph.length > PAGE_SLIDE_MAX_CHARS) {
        result.push({ title: slide.title, body: chunk.join('\n') });
        chunk = [];
        length = 0;
      }
      chunk.push(paragraph);
      length += paragraph.length;
    }
    if (
      chunk.length > 0 ||
      result.length === 0 ||
      !result.some((item) => item.title === slide.title)
    ) {
      result.push({ title: slide.title, body: chunk.join('\n') });
    }
  }
  return result.length > 0 ? result : [{ title: '正文', body: '' }];
}

function extractText(node: JSONContent): string {
  if (typeof node.text === 'string') return node.text;
  if (!Array.isArray(node.content)) return '';
  return node.content.map(extractText).join('');
}

function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

export function PresentationTopbar({ content, onExit }: PresentationTopbarProps) {
  const [paged, setPaged] = useState(false);
  const [fontScale, setFontScale] = useState(1);
  const [elapsed, setElapsed] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const slides = useMemo(() => extractHeadingsAndParagraphs(content), [content]);
  const totalPages = slides.length;

  useEffect(() => {
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setPageIndex(0);
  }, [content]);

  useEffect(() => {
    if (!paged) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
        event.preventDefault();
        setPageIndex((index) => Math.min(index + 1, totalPages - 1));
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        setPageIndex((index) => Math.max(index - 1, 0));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [paged, totalPages]);

  return (
    <header className="swan-workspace-topbar swan-presentation-topbar">
      <div className="swan-presentation-label">
        <Presentation className="swan-icon-tone-violet" aria-hidden="true" size={17} />
        <span>演示模式</span>
      </div>
      <div className="swan-presentation-controls">
        <div className="swan-presentation-segment" role="group" aria-label="演示翻页方式">
          <button
            type="button"
            className={!paged ? 'is-active' : undefined}
            aria-pressed={!paged}
            onClick={() => setPaged(false)}
          >
            连续
          </button>
          <button
            type="button"
            className={paged ? 'is-active' : undefined}
            aria-pressed={paged}
            onClick={() => setPaged(true)}
          >
            分页
          </button>
        </div>
        <div className="swan-presentation-font" role="group" aria-label="演示字号">
          <Button
            type="text"
            size="small"
            aria-label="缩小演示字号"
            icon={<Minus aria-hidden="true" size={14} strokeWidth={2} />}
            onClick={() =>
              setFontScale((value) => Math.max(0.85, Number((value - 0.1).toFixed(2))))
            }
          />
          <span>{Math.round(fontScale * 100)}%</span>
          <Button
            type="text"
            size="small"
            aria-label="放大演示字号"
            icon={<Plus aria-hidden="true" size={14} strokeWidth={2} />}
            onClick={() => setFontScale((value) => Math.min(1.5, Number((value + 0.1).toFixed(2))))}
          />
        </div>
        <span className="swan-presentation-timer" aria-label={`演示计时 ${formatElapsed(elapsed)}`}>
          {formatElapsed(elapsed)}
        </span>
        {paged && (
          <div className="swan-presentation-pager">
            <Button
              type="text"
              size="small"
              aria-label="上一页"
              disabled={pageIndex <= 0}
              onClick={() => setPageIndex((index) => Math.max(index - 1, 0))}
            >
              ‹
            </Button>
            <span>
              {Math.min(pageIndex + 1, totalPages)} / {totalPages}
            </span>
            <Button
              type="text"
              size="small"
              aria-label="下一页"
              disabled={pageIndex >= totalPages - 1}
              onClick={() => setPageIndex((index) => Math.min(index + 1, totalPages - 1))}
            >
              ›
            </Button>
          </div>
        )}
        <Button
          type="text"
          className="swan-presentation-reset"
          size="small"
          aria-label="重置演示"
          icon={<RotateCcw aria-hidden="true" size={14} strokeWidth={1.8} />}
          onClick={() => {
            setElapsed(0);
            setPageIndex(0);
            setFontScale(1);
          }}
        />
        <Dropdown
          trigger={['click']}
          menu={{
            items: [
              { key: 'continuous', label: '连续滚动' },
              { key: 'paged', label: '分页阅读' },
            ],
            onClick: ({ key }) => setPaged(key === 'paged'),
          }}
        >
          <Button
            type="text"
            size="small"
            className="swan-presentation-more"
            aria-label="演示视图选项"
            icon={<Presentation aria-hidden="true" size={14} strokeWidth={1.8} />}
          />
        </Dropdown>
        <Button
          className="swan-presentation-exit"
          type="text"
          icon={<X aria-hidden="true" size={16} strokeWidth={1.8} />}
          onClick={onExit}
        >
          退出演示
        </Button>
      </div>
    </header>
  );
}
