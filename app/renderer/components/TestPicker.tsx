// Westgard, Six Sigma và báo cáo ngày dùng chung ô tìm xét nghiệm theo máy.
import { useMemo } from 'react';
import { SearchSelect } from './SearchSelect';
import type { SearchSelectOption } from '../lib/search-options';

export interface TestPickerProps<T> {
  items: readonly T[];
  selectedId: string;
  onSelect: (id: string) => void;
  optionOf: (item: T) => SearchSelectOption;
  id: string;
  label: string;
  title?: string;
  placeholder?: string;
  countId?: string;
  /** Khi có nhãn này, giá trị rỗng đại diện cho toàn bộ danh sách đang lọc. */
  allLabel?: string;
}

export function TestPicker<T>({
  items, selectedId, onSelect, optionOf, id, label, title,
  placeholder = 'Gõ tên xét nghiệm…', countId, allLabel,
}: TestPickerProps<T>) {
  const options = useMemo(() => {
    const list = items.map(optionOf);
    if (allLabel) list.unshift({ value: '', label: allLabel });
    return list;
  }, [items, allLabel, optionOf]);
  return (
    <div className="field" title={title}>
      <label htmlFor={id}>{label} <span id={countId} className="hint">({items.length})</span></label>
      <SearchSelect id={id} value={selectedId} options={options} onChange={onSelect} ariaLabel={label} placeholder={placeholder} />
    </div>
  );
}
