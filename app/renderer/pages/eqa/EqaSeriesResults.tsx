import { useLayoutEffect, useRef } from 'react';
import type { SeriesPoint as Point } from './series-model';
import { EmptyState } from '../../components/EmptyState';
import { vnDate } from '../../lib/format';
import { EqaResultFilter, filterEqaResults, type EqaResultFilterValue } from './EqaResultFilter';
import { EqaAssessmentTags, rawNum, roundLabel, signedZ, TeaTag, TrendTags } from './shared';
import { teaDisplay } from './tea-display';

export function EqaSeriesResults({ points, filtered, selected, filter, mode, onFilter, onSelect, onOpen }: {
  points: Point[]; filtered: ReturnType<typeof filterEqaResults<Point>>; selected?: Point;
  filter: EqaResultFilterValue; mode: 'z' | 'pct';
  onFilter: (value: EqaResultFilterValue) => void; onSelect: (point: Point) => void; onOpen: (point: Point) => void;
}) {
  const { results, attentionCount, totals } = filtered;
  const selectedRow = useRef<HTMLTableRowElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  // Chỉ cuộn phần thân bảng, không đẩy biểu đồ hoặc tiêu đề cố định ra ngoài.
  useLayoutEffect(() => {
    const box = scroll.current, row = selectedRow.current;
    if (!box || !row) return;
    const top = box.getBoundingClientRect().top;
    const header = box.querySelector('thead')?.offsetHeight ?? 0;
    const rect = row.getBoundingClientRect();
    if (rect.top < top + header) box.scrollTop += rect.top - top - header;
    else if (rect.bottom > top + box.clientHeight) box.scrollTop += rect.bottom - top - box.clientHeight;
  }, [selected?.result_id, filter, mode]);

  const unit = points.length && points.every(p => p.unit === points[0].unit) ? points[0].unit : '';
  const roundNo = selected?.round.match(/^ĐỢT\s*(\d+)$/i)?.[1];
  const detail = selected && [roundLabel(selected), selected.sample, vnDate(selected.report_date, '—')].filter(Boolean).join(' · ');
  return <section className="panel eqa-results-panel eqa-series-results" aria-label="Kết quả từng đợt">
    <div className="panel-head table-title">
      <h2>Kết quả từng đợt{unit && <span className="hint-inline"> · {unit}</span>}</h2>
      <div className="eqa-series-actions">
        <EqaResultFilter value={filter} onChange={onFilter} attentionCount={attentionCount} totals={totals} label="Lọc kết quả từng đợt theo đánh giá" />
        <button type="button" className="btn ghost" disabled={!selected} aria-label="Mở đợt báo cáo"
          title={detail ?? 'Chọn một kết quả để mở đợt báo cáo'} onClick={() => selected && onOpen(selected)}>
          {roundNo ? `Mở đợt ${roundNo}` : 'Mở đợt báo cáo'}
          <svg className="btn-ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 19 19 5M5 5h14v14" /></svg>
        </button>
      </div>
    </div>
    {!results.length ? <EmptyState size="compact" title={filter === 'all' ? 'Chưa có kết quả trong phạm vi này' : 'Không có kết quả phù hợp bộ lọc'} />
      : <div ref={scroll} className="eqa-table-wrap eqa-results-scroll" tabIndex={0} role="region" aria-label="Vùng cuộn kết quả từng đợt">
        <table className="eqa-table eqa-center-rest">
          <thead><tr><th>Đợt / mẫu</th><th>Kết quả</th><th>Giá trị ấn định</th>
            {mode === 'pct' && <th>Lệch (%)</th>}<th>z-score</th><th>Đánh giá</th></tr></thead>
          <tbody>{results.map(({ row: p, notes, attention }) => {
            const active = selected?.result_id === p.result_id;
            const date = vnDate(p.report_date, '—');
            const label = roundLabel(p);
            const signals = p.signals.filter(s => s !== 'reject');
            return <tr key={p.result_id} ref={active ? selectedRow : null} data-eqa-attention={attention}
              className={active ? 'is-selected' : undefined} onClick={() => onSelect(p)}>
              <td title={date}>
                <button type="button" className="eqa-test-link" aria-pressed={active}
                  aria-label={[label, p.sample, date].filter(Boolean).join(' · ')}>{label}</button>
                <span className="eqa-sub">{p.sample || date}</span>
              </td>
              <td className="table-emphasis">{rawNum(p.result)}{!unit && p.unit && ` ${p.unit}`}</td>
              <td>{rawNum(p.assigned)}{!unit && p.unit && ` ${p.unit}`}</td>
              {mode === 'pct' && <td>{teaDisplay(p).deviation}</td>}
              <td className={`table-emphasis eqa-series-z is-${p.class}`}>{signedZ(p.z)}</td>
              <td>
                <EqaAssessmentTags cls={p.class} notes={notes} />
                {p.within_tea === false && <div className="eqa-sub"><TeaTag row={p} /></div>}
                {(p.unsuccessful || signals.length > 0) && <div className="eqa-sub">
                  <TrendTags signals={signals} unsuccessful={p.unsuccessful} />
                </div>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
  </section>;
}
