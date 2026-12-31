import { useState, type ReactNode } from 'react';
import { normalizeSearch } from '../lib/useTestSelection';
import { EmptyState } from './EmptyState';

export interface TestChoice { id: string; name: string }

/** Chọn nhiều xét nghiệm, có tìm khi danh sách dài. Sổ sự kiện máy và hồ sơ
 * so sánh hoá chất dùng chung để cách chọn phạm vi giống nhau. */
export function TestChecklist({ id, title, options, selected, onChange, disabled = false, empty }: {
  id: string; title: ReactNode; options: readonly TestChoice[]; selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void; disabled?: boolean; empty: string;
}) {
  const [query, setQuery] = useState('');
  const searchable = options.length > 10;
  const needle = searchable ? normalizeSearch(query) : '';
  const visible = needle ? options.filter(test => normalizeSearch(test.name).includes(needle)) : options;
  const count = options.filter(test => selected.has(test.id)).length;
  const checkedCount = needle ? visible.filter(test => selected.has(test.id)).length : count;
  const partial = checkedCount > 0 && checkedCount < visible.length;

  // Chỉ thay đổi các dòng đang hiển thị, giữ lựa chọn ngoài kết quả tìm kiếm.
  function check(items: readonly TestChoice[], checked: boolean) {
    const next = new Set(selected);
    for (const item of items) {
      if (checked) next.add(item.id); else next.delete(item.id);
    }
    onChange(next);
  }

  return <div role="group" aria-labelledby={id + '-title'} data-field="testIds" tabIndex={-1} className="event-tests">
    <div className="event-tests-heading">
      <h4 id={id + '-title'}>{title}</h4>
      <span role="status">Đã chọn <b>{count}</b>/{options.length}</span>
      <label>
        <input type="checkbox" ref={input => { if (input) input.indeterminate = partial; }}
          disabled={disabled || !visible.length} checked={visible.length > 0 && checkedCount === visible.length}
          onChange={e => check(visible, e.target.checked)} />
        {needle ? 'Chọn kết quả' : 'Chọn tất cả'}
      </label>
    </div>
    {searchable && <input type="search" aria-label="Tìm xét nghiệm" placeholder="Tìm xét nghiệm…" value={query}
      onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />}
    {!visible.length ? <EmptyState size="compact">{options.length ? 'Không tìm thấy xét nghiệm phù hợp.' : empty}</EmptyState>
      : <div className="event-tests-list">{visible.map(test => <label key={test.id}>
        <input type="checkbox" disabled={disabled} checked={selected.has(test.id)} onChange={e => check([test], e.target.checked)} />
        <span>{test.name}</span>
      </label>)}</div>}
  </div>;
}
