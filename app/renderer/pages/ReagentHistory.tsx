import { memo, useMemo, useState } from 'react';
import type { ReagentComparisonView } from '../../shared/qc-api';
import { reagentState, reagentStates, screeningLabel, validPairCount } from '../lib/reagent-view';
import { EmptyState } from '../components/EmptyState';
import { Pagination, pageBounds } from '../components/Pagination';
import { vnDate } from '../lib/format';
import { fmt } from '../lib/reagent-format';

const pageSize = 10;

// Giữ bộ lọc và vị trí cuộn nhưng không vẽ lại bảng khi gõ từng ô ở thẻ So sánh.
export const ReagentHistory = memo(function ReagentHistory({ hidden, records, onSelect, canLink }: {
  hidden: boolean; records: ReagentComparisonView[]; onSelect: (id: string) => void; canLink: boolean;
}) {
  const [query, setQuery] = useState('');
  const [month, setMonth] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const ordered = useMemo(() => [...records].sort((a, b) => b.date.localeCompare(a.date)), [records]);
  const months = useMemo(() => [...new Set(ordered.map(r => r.date.slice(0, 7)).filter(Boolean))], [ordered]);
  const filtered = useMemo(() => {
    const needle = query.toLocaleLowerCase('vi').trim();
    if (!needle && !month && !status) return ordered;
    return ordered.filter(row => (!month || row.date.startsWith(month))
      && (!status || (row.review?.state ?? 'draft') === status)
      && (!needle || [row.reagent, row.lot_old, row.lot_new, row.operator].some(value => value.toLocaleLowerCase('vi').includes(needle))));
  }, [ordered, query, month, status]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const active = Math.min(page, pages);
  const bounds = pageBounds(active, pageSize, filtered.length);

  return <div className="panel rc-history" hidden={hidden}>
    <div className="panel-head table-title">
      <h2>Lịch sử so sánh</h2>
      <div className="rc-filters" onChange={() => setPage(1)}>
        <input type="search" placeholder="Tìm hoá chất, số lô, người thực hiện…" aria-label="Tìm hồ sơ" value={query} onChange={e => setQuery(e.target.value)} />
        <select aria-label="Tháng thực hiện" value={month} onChange={e => setMonth(e.target.value)}>
          <option value="">Tất cả tháng</option>
          {months.map(value => <option key={value} value={value}>{value.split('-').reverse().join('/')}</option>)}
        </select>
        <select aria-label="Trạng thái hồ sơ" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(reagentStates).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
    </div>
    <div className="rc-history-table" key={`${active}:${month}:${status}:${query}`}>
      {filtered.length ? (
        <table>
          <thead><tr>
            <th>Ngày thực hiện</th><th>Hoá chất</th><th>Lô cũ → Lô mới</th><th>Người thực hiện</th>
            <th className="num">Số cặp</th><th className="num">Bias</th><th>Trạng thái</th><th aria-label="Thao tác" />
          </tr></thead>
          <tbody>{filtered.slice(bounds.from - 1, bounds.to).map(row => {
            const state = reagentState(row);
            return <tr key={row.id} data-comparison-id={row.id}>
              <td>{vnDate(row.date, '—')}</td><td className="table-emphasis">{row.reagent}
                {row.unit && <div className="hint">{row.unit}</div>}</td>
              <td>{row.lot_old || '—'} → {row.lot_new || '—'}
                {canLink && <div className="hint">{row.inventory_lot_id ? 'Đã liên kết kho' : 'Chưa liên kết kho'}</div>}
              </td><td>{row.operator || '—'}</td>
              <td className="num">{validPairCount(row.rows, row.result)}</td>
              <td className="num">{row.result?.bias == null ? '—' :
                <span className={row.result.passBias ? 'rc-bias-pass' : 'rc-bias-fail'}>{fmt(row.result.bias, 3)}%</span>}</td>
              <td><span className={'tag ' + state.tone}>{state.label}</span>
                {screeningLabel(row) && <div className="hint">{screeningLabel(row)}</div>}</td>
              <td><button className="btn ghost sm" onClick={() => onSelect(row.id)}>Xem</button></td>
            </tr>;
          })}</tbody>
        </table>
      ) : <EmptyState>{records.length ? 'Không có hồ sơ phù hợp.' : 'Chưa có dữ liệu so sánh.'}</EmptyState>}
    </div>
    <Pagination footer page={active} pageCount={pages} {...bounds} total={filtered.length} unit="hồ sơ" label="Phân trang lịch sử so sánh" onPageChange={setPage}
      footerContent={<button className="btn ghost sm rc-reset" disabled={!query && !month && !status}
        onClick={() => { setQuery(''); setMonth(''); setStatus(''); setPage(1); }}>Xoá bộ lọc</button>} />
  </div>;
});
