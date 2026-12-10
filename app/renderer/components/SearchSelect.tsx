import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { filterSearchOptions, prioritizeSearchOptions, type SearchSelectOption } from '../lib/search-options';

const NO_SUGGESTIONS: readonly string[] = [];

/** Nút xoá chung cho ô chọn có tìm kiếm và ô tên xét nghiệm nhập tự do. */
export function SearchClearButton({ onClear, onEscape, ariaLabel = 'Xoá nội dung tìm kiếm xét nghiệm', title = 'Xoá để tìm xét nghiệm khác' }: {
  onClear: () => void; onEscape?: () => void; ariaLabel?: string; title?: string;
}) {
  return <button type="button" className="search-select-clear" aria-label={ariaLabel} title={title}
    onMouseDown={event => event.preventDefault()} onClick={onClear}
    onKeyDown={event => {
      if (event.key === 'Escape' && onEscape) { event.preventDefault(); event.stopPropagation(); onEscape(); }
    }}>
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="m4.5 4.5 7 7m0-7-7 7" />
    </svg>
  </button>;
}

export function SearchSelect({ id, value, options, suggestedValues = NO_SUGGESTIONS, onChange, ariaLabel, placeholder = 'Gõ để tìm kiếm…', withinDialog = false }: {
  /** Id của ô nhập, để `<label htmlFor>` bên ngoài gắn được vào. */
  id?: string;
  value: string;
  options: readonly SearchSelectOption[];
  suggestedValues?: readonly string[];
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  /** Xổ danh sách trên lớp nổi để không bị khung cuộn của hộp thoại cắt ngắn. */
  withinDialog?: boolean;
}) {
  const generatedId = useId().replace(/:/g, '');
  const listId = `search-select-${generatedId}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dirtyQuery, setDirtyQuery] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const preparedOptions = useMemo(() => prioritizeSearchOptions(options, suggestedValues), [options, suggestedValues]);
  const selected = preparedOptions.find((option) => option.value === value);
  const inputText = dirtyQuery ? query : selected?.label ?? '';
  const filtered = useMemo(() => filterSearchOptions(preparedOptions, dirtyQuery ? query : ''), [dirtyQuery, preparedOptions, query]);
  const safeActiveIndex = filtered.length ? Math.min(activeIndex, filtered.length - 1) : -1;

  useLayoutEffect(() => {
    if (!open || !withinDialog) return;
    const input = inputRef.current;
    const menu = menuRef.current;
    const body = input?.closest('.modal-b');
    if (!input || !menu || !body) return;
    const styles = getComputedStyle(menu);
    const gap = parseFloat(styles.getPropertyValue('--space-1')) || 4;
    const maxHeight = parseFloat(styles.maxHeight);
    const fitMenu = () => {
      const field = input.getBoundingClientRect();
      const spaceBelow = window.innerHeight - field.bottom - gap * 2;
      const spaceAbove = field.top - gap * 2;
      const above = spaceBelow < maxHeight && spaceAbove > spaceBelow;
      const available = Math.max(0, Math.floor(above ? spaceAbove : spaceBelow));
      menu.style.width = `${Math.min(field.width, window.innerWidth - gap * 2)}px`;
      menu.style.left = `${Math.max(gap, Math.min(field.left, window.innerWidth - field.width - gap))}px`;
      menu.style.top = above ? 'auto' : `${field.bottom + gap}px`;
      menu.style.bottom = above ? `${window.innerHeight - field.top + gap}px` : 'auto';
      menu.style.maxHeight = `${Math.min(available, maxHeight)}px`;
    };
    fitMenu();
    // Popover giữ danh sách trong DOM của hộp thoại để bẫy focus và bàn phím vẫn hoạt động.
    menu.showPopover();
    const observer = new ResizeObserver(fitMenu);
    observer.observe(body);
    observer.observe(input);
    body.addEventListener('scroll', fitMenu);
    window.addEventListener('resize', fitMenu);
    return () => {
      observer.disconnect();
      body.removeEventListener('scroll', fitMenu);
      window.removeEventListener('resize', fitMenu);
      if (menu.matches(':popover-open')) menu.hidePopover();
    };
  }, [open, withinDialog]);

  // Giữ lựa chọn bằng bàn phím trong vùng nhìn thấy khi danh sách dài.
  useEffect(() => {
    if (!open || safeActiveIndex < 0) return;
    document.getElementById(`${listId}-${safeActiveIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [listId, open, safeActiveIndex]);

  function showOptions() {
    if (!open) {
      setOpen(true);
      setDirtyQuery(false);
      setQuery('');
      setActiveIndex(Math.max(0, preparedOptions.findIndex((option) => option.value === value)));
    }
  }

  function choose(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setDirtyQuery(false);
    setQuery('');
    inputRef.current?.focus();
  }

  function clearSearch() {
    // Chỉ xoá nội dung tìm kiếm; xét nghiệm đang xem đổi khi chọn mục mới.
    setQuery(''); setDirtyQuery(true); setOpen(true); setActiveIndex(0);
    inputRef.current?.focus();
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setDirtyQuery(false);
      setQuery('');
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { showOptions(); return; }
      if (!filtered.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => (Math.max(0, Math.min(index, filtered.length - 1)) + step + filtered.length) % filtered.length);
      return;
    }
    if (event.key === 'Enter' && open && safeActiveIndex >= 0) {
      event.preventDefault();
      event.stopPropagation();
      choose(filtered[safeActiveIndex].value);
    }
  }

  return (
    <div className="search-select" onBlur={(event) => {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      setOpen(false); setDirtyQuery(false); setQuery('');
    }}>
      <input ref={inputRef} id={id} type="text" role="combobox" autoComplete="off" spellCheck={false}
        aria-label={ariaLabel} aria-expanded={open} aria-controls={open ? listId : undefined} aria-autocomplete="list" aria-haspopup="listbox"
        aria-activedescendant={open && safeActiveIndex >= 0 ? `${listId}-${safeActiveIndex}` : undefined}
        placeholder={placeholder} value={inputText}
        // Tab chỉ chuyển focus; bấm chuột, gõ chữ hoặc ↓/↑ mới mở danh sách.
        onClick={(event) => { showOptions(); if (!dirtyQuery) event.currentTarget.select(); }}
        onChange={(event) => { setQuery(event.target.value); setDirtyQuery(true); setOpen(true); setActiveIndex(0); }}
        onKeyDown={onInputKeyDown} />
      {inputText.length > 0 && <SearchClearButton onClear={clearSearch} onEscape={open ? () => {
        setOpen(false); setDirtyQuery(false); setQuery(''); inputRef.current?.focus();
      } : undefined} />}
      {open && (
        <div ref={menuRef} id={listId} className={'search-select-menu' + (withinDialog ? ' in-dialog' : '')}
          popover={withinDialog ? 'manual' : undefined} role="listbox" aria-label={ariaLabel}>
          {filtered.length ? filtered.map((option, index) => (
            <button id={`${listId}-${index}`} key={option.value} type="button" role="option" tabIndex={-1}
              aria-selected={option.value === value}
              className={`search-select-option${index === safeActiveIndex ? ' is-active' : ''}${option.value === value ? ' is-selected' : ''}`}
              onMouseEnter={() => setActiveIndex(index)} onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option.value)}>
              <span>{option.label}</span>
              {option.suggested && <small>Gợi ý</small>}
            </button>
          )) : <p className="search-select-empty">Không tìm thấy xét nghiệm phù hợp</p>}
        </div>
      )}
    </div>
  );
}
