import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Input } from 'antd';
import { createPortal } from 'react-dom';

import type { PublicUserProfile } from '@/shared/types';
import { UserAvatar } from './UserAvatar';

const { TextArea } = Input;

interface MentionQuery {
  start: number;
  end: number;
  text: string;
}

interface PopupPosition {
  left: number;
  top?: number;
  bottom?: number;
}

/** 评论输入框：像语雀一样直接输入 @ 唤起成员联想，不再放显眼的“提及”按钮。 */
export function MentionTextArea({
  value,
  onChange,
  candidates,
  placeholder,
  autoFocus,
  autoSize,
  maxLength,
  onKeyDown,
}: {
  value: string;
  onChange: (value: string) => void;
  candidates: PublicUserProfile[];
  placeholder?: string;
  autoFocus?: boolean;
  autoSize?: { minRows: number; maxRows: number };
  maxLength?: number;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}) {
  const [query, setQuery] = useState<MentionQuery | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<PopupPosition>({ left: 12 });
  const textareaRef = useRef<{ resizableTextArea?: { textArea: HTMLTextAreaElement } } | null>(
    null,
  );
  const popupRef = useRef<HTMLDivElement>(null);

  const filtered = query
    ? candidates
        .filter((user) => {
          const keyword = query.text.toLowerCase();
          return (
            (user.username ?? '').toLowerCase().includes(keyword) ||
            user.name.toLowerCase().includes(keyword)
          );
        })
        .slice(0, 8)
    : [];
  const open = query !== null;

  const detectQuery = (nextValue: string, caret: number) => {
    const before = nextValue.slice(0, caret);
    const match = before.match(/(?:^|\s)@([^\s@]{0,32})$/);
    if (!match) {
      setQuery(null);
      return;
    }
    setQuery({ start: caret - match[1].length - 1, end: caret, text: match[1] });
    setActiveIndex(0);
  };

  const updatePosition = () => {
    const textarea = textareaRef.current?.resizableTextArea?.textArea;
    if (!textarea) return;
    const rect = textarea.getBoundingClientRect();
    const width = popupRef.current?.offsetWidth ?? 256;
    const height = popupRef.current?.offsetHeight ?? 220;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceBelow >= height + 8 || rect.top < height + 8) {
      setPosition({ left, top: rect.bottom + 6 });
    } else {
      setPosition({ left, bottom: window.innerHeight - rect.top + 6 });
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, filtered.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('.swan-mention-suggestions')) return;
      setQuery(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const selectCandidate = (user: PublicUserProfile) => {
    if (!query || !user.username) return;
    const token = `@${user.username}`;
    const nextValue = `${value.slice(0, query.start)}${token} ${value.slice(query.end)}`;
    const caret = query.start + token.length + 1;
    onChange(nextValue);
    setQuery(null);
    window.requestAnimationFrame(() => {
      const textarea = textareaRef.current?.resizableTextArea?.textArea;
      if (!textarea) return;
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(caret, caret);
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (query) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setQuery(null);
        return;
      }
      if (filtered.length > 0) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setActiveIndex((index) => (index + 1) % filtered.length);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
          return;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          selectCandidate(filtered[activeIndex] ?? filtered[0]);
          return;
        }
      }
    }
    onKeyDown?.(event);
  };

  return (
    <>
      <TextArea
        ref={textareaRef as never}
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoSize={autoSize}
        maxLength={maxLength}
        onChange={(event) => {
          const nextValue = event.target.value;
          onChange(nextValue);
          detectQuery(nextValue, event.target.selectionStart ?? nextValue.length);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          window.setTimeout(() => setQuery(null), 120);
        }}
      />
      {open &&
        createPortal(
          <div
            ref={popupRef}
            className="swan-mention-suggestions"
            role="listbox"
            aria-label="选择要提及的成员"
            style={{ left: position.left, top: position.top, bottom: position.bottom }}
          >
            {filtered.length > 0 ? (
              filtered.map((user, index) => (
                <button
                  key={user.username}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  className={
                    index === activeIndex ? 'swan-mention-option is-active' : 'swan-mention-option'
                  }
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectCandidate(user)}
                >
                  <UserAvatar user={user} size={22} />
                  <span>
                    <strong>{user.name}</strong>
                    <small>@{user.username}</small>
                  </span>
                </button>
              ))
            ) : (
              <div className="swan-mention-empty">没有匹配的成员</div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
