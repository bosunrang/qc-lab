import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { filterSearchOptions, prioritizeSearchOptions, type SearchSelectOption } from '../lib/search-options';
import { Dropdown } from './Dropdown';
import { FIELD_EDIT_EVENT } from '../lib/modal-close';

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

/** Danh sách dùng chung cho ô chọn bắt buộc và ô có thể nhập giá trị mới. */
function SearchOptions({ inputRef, listId, ariaLabel, options, value, activeIndex, onActive, onChoose, subject }: {
  inputRef: RefObject<HTMLInputElement | null>; listId: string; ariaLabel: string; options: readonly SearchSelectOption[];
  value: string; activeIndex: number; onActive?: (index: number) => void; onChoose: (value: string) => void;
  subject?: string;
}) {
  // Giữ lựa chọn bằng bàn phím trong vùng nhìn thấy khi danh sách dài.
  useEffect(() => {
    if (activeIndex < 0) return;
    document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [listId, activeIndex]);

  return (
    <Dropdown anchor={inputRef} id={listId} label={ariaLabel}>
      {options.length ? options.map((option, index) => (
        <button id={`${listId}-${index}`} key={option.value} type="button" role="option" tabIndex={-1}
          aria-selected={option.value === value}
          className={`search-select-option${index === activeIndex ? ' is-active' : ''}`}
          onMouseEnter={() => onActive?.(index)} onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChoose(option.value)}>
          <span>{option.label}</span>
          {option.detail && <small>{option.detail}</small>}
          {option.suggested && <small>Gợi ý</small>}
        </button>
      )) : <p className="search-select-empty">Không tìm thấy {subject} phù hợp</p>}
    </Dropdown>
  );
}

/** Gợi ý trong biểu mẫu. Nội dung đang gõ luôn là giá trị của trường, kể cả khi không khớp gợi ý. */
export function SuggestionField({ name, label, value, choices, onChange, onBlur, disabled, placeholder, inputRef, maxLength }: {
  name: string; label: string; value: string; choices: readonly string[]; onChange: (value: string) => void;
  disabled?: boolean; placeholder?: string; inputRef?: RefObject<HTMLInputElement | null>; maxLength?: number; onBlur?: () => void;
}) {
  const id = useId();
  const listId = id + '-list';
  const localRef = useRef<HTMLInputElement>(null);
  const field = inputRef ?? localRef;
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(-1);
  const options = useMemo(() => {
    if (query === null || disabled) return [];
    const items = [...new Set(choices.filter(Boolean))].map(text => ({ value: text, label: text }));
    return filterSearchOptions(items, query);
  }, [choices, query, disabled]);
  const open = options.length > 0;
  const active = index < options.length ? index : -1;

  function close() {
    setQuery(null);
    setIndex(-1);
  }
  function choose(next: string) {
    if (next !== value) {
      onChange(next);
      field.current?.dispatchEvent(new Event(FIELD_EDIT_EVENT, { bubbles: true }));
    }
    close();
    field.current?.focus();
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!choices.length) return;
      event.preventDefault();
      if (!open) { setQuery(''); return; }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const start = active < 0 && step < 0 ? 0 : active;
      setIndex((start + step + options.length) % options.length);
    } else if (open && (event.key === 'Escape' || event.key === 'Enter')) {
      event.preventDefault();
      event.stopPropagation();
      // Chỉ thay nội dung bằng gợi ý khi đã chủ động di chuyển tới một dòng.
      if (event.key === 'Enter' && active >= 0) choose(options[active].value);
      else close();
    }
  }
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <input ref={field} id={id} name={name} type="text" role="combobox" autoComplete="off" disabled={disabled}
      placeholder={placeholder} value={value} maxLength={maxLength} aria-autocomplete="list" aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-activedescendant={active >= 0 ? listId + '-' + active : undefined}
      onClick={() => { if (!open) setQuery(''); }} onBlur={() => { close(); onBlur?.(); }} onKeyDown={keyDown}
      onChange={event => { const text = event.currentTarget.value; onChange(text); setQuery(text); setIndex(-1); }} />
    {open && <SearchOptions inputRef={field} listId={listId} ariaLabel={'Gợi ý ' + label}
      options={options} value={value} activeIndex={active} onChoose={choose} />}
  </div>;
}

export function SearchSelect({ id, value, options, suggestedValues = NO_SUGGESTIONS, onChange, ariaLabel, placeholder = 'Gõ để tìm kiếm…', subject = 'xét nghiệm', clearOnEdit = false, disabled, required, filterOptions = filterSearchOptions }: {
  /** Id của ô nhập, để `<label htmlFor>` bên ngoài gắn được vào. */
  id?: string;
  value: string;
  options: readonly SearchSelectOption[];
  filterOptions?: typeof filterSearchOptions;
  suggestedValues?: readonly string[];
  onChange: (value: string) => void;
  ariaLabel: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  subject?: string;
  /** Khi lập phiếu, không giữ mặt hàng cũ nếu người nhập đã bắt đầu tìm hàng khác. */
  clearOnEdit?: boolean;
}) {
  const generatedId = useId().replace(/:/g, '');
  const listId = `search-select-${generatedId}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [dirtyQuery, setDirtyQuery] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const preparedOptions = useMemo(() => prioritizeSearchOptions(options, suggestedValues), [options, suggestedValues]);
  const selected = preparedOptions.find((option) => option.value === value);
  const inputText = dirtyQuery ? query : selected?.label ?? '';
  const filtered = useMemo(() => filterOptions(preparedOptions, dirtyQuery ? query : ''), [dirtyQuery, preparedOptions, query, filterOptions]);
  const safeActiveIndex = filtered.length ? Math.min(activeIndex, filtered.length - 1) : -1;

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
    if (value !== nextValue) inputRef.current?.dispatchEvent(new Event(FIELD_EDIT_EVENT, { bubbles: true }));
    setOpen(false);
    setDirtyQuery(false);
    setQuery('');
    inputRef.current?.focus();
  }

  function clearSearch() {
    if (clearOnEdit && value) onChange('');
    setQuery(''); setDirtyQuery(true); setOpen(true); setActiveIndex(0);
    inputRef.current?.focus();
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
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
    if (event.key === 'Enter' && open) {
      event.preventDefault();
      event.stopPropagation();
      // Khi không có kết quả, Enter vẫn thuộc ô tìm, không gửi biểu mẫu phía sau.
      if (safeActiveIndex >= 0) choose(filtered[safeActiveIndex].value);
    }
  }

  return (
    <div className="search-select" onBlur={(event) => {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      setOpen(false); setDirtyQuery(false); setQuery('');
    }}>
      <input ref={inputRef} id={id} type="text" role="combobox" autoComplete="off" spellCheck={false} disabled={disabled} aria-required={required}
        aria-label={ariaLabel} aria-expanded={open} aria-controls={open ? listId : undefined} aria-autocomplete="list" aria-haspopup="listbox"
        aria-activedescendant={open && safeActiveIndex >= 0 ? `${listId}-${safeActiveIndex}` : undefined}
        placeholder={placeholder} value={inputText}
        // Tab chỉ chuyển focus; bấm chuột, gõ chữ hoặc ↓/↑ mới mở danh sách.
        onClick={(event) => { showOptions(); if (!dirtyQuery) event.currentTarget.select(); }}
        onChange={(event) => {
          if (clearOnEdit && value) onChange('');
          setQuery(event.target.value); setDirtyQuery(true); setOpen(true); setActiveIndex(0);
        }}
        onKeyDown={onInputKeyDown} />
      {!disabled && inputText.length > 0 && <SearchClearButton ariaLabel={'Xoá nội dung tìm kiếm ' + subject} title={'Xoá để tìm ' + subject + ' khác'} onClear={clearSearch} onEscape={open ? () => {
        setOpen(false); setDirtyQuery(false); setQuery(''); inputRef.current?.focus();
      } : undefined} />}
      {open && <SearchOptions inputRef={inputRef} listId={listId} ariaLabel={ariaLabel}
        options={filtered} value={value} activeIndex={safeActiveIndex} onActive={setActiveIndex} onChoose={choose} subject={subject} />}
    </div>
  );
}
