import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReagentComparisonView, ReagentScope } from '../../shared/qc-api';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { normalizeSearchText } from '../lib/search-options';
import { useCatalog } from '../lib/useCatalog';
import { useManageStore } from '../store/manage-store';
import { useAsyncAction } from '../components/AsyncButton';
import { confirmDialog } from '../state/dialog-store';

export function useTestChoices(source?: ReagentComparisonView) {
  const tests = useManageStore(s => s.tests);
  const instruments = useManageStore(s => s.instruments);
  return useMemo(() => {
    const machines = new Map(instruments.map(item => [item.id, item.name]));
    const choices = tests.flatMap(({ id, name, instrument_id }) => {
      const instrument_name = machines.get(instrument_id);
      return instrument_name === undefined ? [] : [{ id, name, instrument_id, instrument_name }];
    });
    // Xét nghiệm đã chọn mà nay bị gỡ vẫn hiện để người dùng bỏ chọn được.
    const known = new Set(choices.map(item => item.id));
    if (source) choices.push(...source.scope.filter(item => !known.has(item.id)));
    return choices.sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.instrument_name.localeCompare(b.instrument_name, 'vi'));
  }, [tests, instruments, source]);
}

export function confirmScopeChange() {
  return confirmDialog('Thay đổi xét nghiệm áp dụng sẽ bỏ xác nhận độ bao phủ mẫu. Bạn cần xác nhận lại trước khi chốt.', {
    title: 'Thay đổi xét nghiệm áp dụng?', confirmLabel: 'Lưu thay đổi', danger: false,
  });
}

export function QuickScope({ source, close, save }: {
  source: ReagentComparisonView; close: () => void; save: (ids: string[]) => Promise<void>;
}) {
  const catalog = useCatalog(['tests', 'instruments']);
  const options = useTestChoices(source);
  const selected = useMemo(() => new Set(source.scope.map(item => item.id)), [source]);
  const { busy, run } = useAsyncAction(async (next: ReadonlySet<string>) => {
    if (selected.size === next.size && [...next].every(id => selected.has(id))) return close();
    if (source.coverage_confirmed && !await confirmScopeChange()) return;
    await save([...next]);
  });
  return <ReagentScopePicker options={options} selected={selected} close={close} busy={busy} loading={catalog.state === 'loading'}
    apply={next => void run(next)} retry={catalog.error ? catalog.retry : undefined} />;
}

interface ScopeProps {
  options: readonly ReagentScope[];
  selected: ReadonlySet<string>;
}

function ScopeCount({ count, total }: { count: number; total: number }) {
  return <span className="rc-scope-count" role="status">Đã chọn <b>{count}</b>/{total}</span>;
}

export function ReagentScopeField({ options, selected, disabled, open }: ScopeProps & {
  disabled: boolean; open: () => void;
}) {
  const chosen = options.filter(item => selected.has(item.id));
  const machines = new Set(chosen.map(item => item.instrument_id));
  const label = machines.size > 1 ? chosen.length + ' xét nghiệm'
    : chosen.slice(0, 2).map(item => item.name).join(', ') + (chosen.length > 2 ? ' +' + (chosen.length - 2) : '');
  const detail = machines.size > 1 ? machines.size + ' máy' : chosen[0]?.instrument_name;
  return <div className="field rc-scope-field" data-field="testIds">
    <div className="rc-scope-line">
      <label htmlFor="rc-tests">Xét nghiệm áp dụng</label>
      <ScopeCount count={chosen.length} total={options.length} />
    </div>
    <button type="button" id="rc-tests" className="rc-scope-trigger" aria-haspopup="dialog"
      aria-describedby="rc-scope-summary" disabled={disabled} onClick={open}>
      <span id="rc-scope-summary">{chosen.length
        ? <><b>{label}</b> · {detail}</> : 'Chọn xét nghiệm áp dụng…'}</span>
      <span className="rc-scope-change">{chosen.length ? 'Thay đổi' : ''}</span>
    </button>
  </div>;
}

export function ReagentScopePicker({ options, selected, close, apply, busy = false, loading, retry }: ScopeProps & {
  busy?: boolean; loading?: boolean; retry?: () => void; close: () => void; apply: (next: ReadonlySet<string>) => void;
}) {
  // Chỉ đưa bản nháp về biểu mẫu khi người dùng bấm Áp dụng.
  const [draft, setDraft] = useState(selected);
  const [query, setQuery] = useState('');
  const [machine, setMachine] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  // Mỗi lần đổi bộ lọc, bắt đầu từ kết quả đầu tiên. Tích từng dòng giữ vị trí cuộn.
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query, machine, onlySelected]);
  const machines = useMemo(() => Array.from(new Map(options.map(item => [item.instrument_id, item.instrument_name])))
    .sort((a, b) => a[1].localeCompare(b[1], 'vi')), [options]);
  const matches = useMemo(() => {
    const words = normalizeSearchText(query).split(' ').filter(Boolean);
    return options.filter(item => {
      if (machine && item.instrument_id !== machine) return false;
      if (!words.length) return true;
      const text = normalizeSearchText(item.name + ' ' + item.instrument_name);
      return words.every(word => text.includes(word));
    });
  }, [options, query, machine]);
  const visible = onlySelected ? matches.filter(item => draft.has(item.id)) : matches;
  const checked = visible.filter(item => draft.has(item.id)).length;
  const count = options.filter(item => draft.has(item.id)).length;
  function toggle(items: readonly ReagentScope[], checked: boolean) {
    const next = new Set(draft);
    for (const item of items) {
      if (checked) next.add(item.id);
      else next.delete(item.id);
    }
    setDraft(next);
  }
  return <Modal title="Chọn xét nghiệm áp dụng" busy={busy} guardUnsaved={false} onClose={close} className="rc-scope-picker"
    footer={<>
      <ScopeCount count={count} total={options.length} />
      <button type="button" className="btn ghost" disabled={busy} onClick={close}>Huỷ</button>
      <button type="button" className="btn teal" disabled={busy || loading || !!retry} onClick={() => apply(draft)}>Áp dụng</button>
    </>}>
    {retry && <div role="alert">Chưa tải được danh mục. <button className="btn ghost sm" onClick={retry}>Thử lại</button></div>}
    <div className="rc-scope-filters">
      <input type="search" aria-label="Tìm xét nghiệm" placeholder="Tìm xét nghiệm…" value={query}
        onChange={e => setQuery(e.target.value)} onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') e.preventDefault();
          if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); }
        }} />
      <select aria-label="Máy xét nghiệm" value={machine} onChange={e => setMachine(e.target.value)}>
        <option value="">Tất cả máy</option>
        {machines.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
    <div className="rc-scope-line">
      <label><input type="checkbox" checked={onlySelected}
        onChange={e => setOnlySelected(e.target.checked)} />Chỉ hiện đã chọn</label>
      <span className="hint" role="status">{visible.length} kết quả</span>
    </div>
    <div className="rc-scope-list" role="group" aria-label="Xét nghiệm áp dụng" ref={list}>
      <div className="rc-scope-row rc-scope-head">
        <input type="checkbox" aria-label="Chọn tất cả kết quả đang lọc" disabled={!visible.length}
          checked={!!visible.length && checked === visible.length}
          ref={el => { if (el) el.indeterminate = checked > 0 && checked < visible.length; }}
          onChange={e => toggle(visible, e.target.checked)} />
        <span>Xét nghiệm</span><span>Máy xét nghiệm</span>
      </div>
      {!visible.length && <EmptyState size="compact">{loading ? 'Đang tải xét nghiệm…' : !options.length ? 'Chưa có xét nghiệm.'
        : onlySelected && !count ? 'Chưa chọn xét nghiệm nào.' : 'Không tìm thấy xét nghiệm phù hợp.'}</EmptyState>}
      {visible.map(item => <label className="rc-scope-row" key={item.id}>
        <input type="checkbox" aria-label={item.name + ' · ' + item.instrument_name} checked={draft.has(item.id)}
          onChange={e => toggle([item], e.target.checked)} />
        <span>{item.name}</span><span>{item.instrument_name}</span>
      </label>)}
    </div>
  </Modal>;
}
