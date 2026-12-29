import type { MouseEventHandler } from 'react';
import type { RangeCandidateView } from '../../../shared/qc-api';
import { vnDate } from '../../lib/format';

type Proposal = NonNullable<RangeCandidateView['proposed']>;
type Values = RangeCandidateView['current'];

export function stabilitySummary(evidence: RangeCandidateView['evidence']) {
  const { trendDates, shiftDates, shiftRule, systematicRules, noTarget, longestSeries } = evidence;
  const dates = (list: string[]) => list.length ? `${list.length} ngày, gần nhất ${vnDate(list.at(-1))}` : 'không ghi nhận';
  return [
    `Xu hướng 7T: ${longestSeries < 7 ? 'chưa đủ chuỗi' : dates(trendDates)}`,
    `Dịch chuyển ${shiftRule}: ${longestSeries < parseInt(shiftRule, 10) ? 'chưa đủ chuỗi' : dates(shiftDates)}`,
    systematicRules.length ? `Tín hiệu Westgard cần xem xét: ${systematicRules.join(', ')}` : '',
    noTarget ? `${noTarget} điểm thiếu Mean/SD để tính Z` : '',
  ].filter(Boolean).join(' · ');
}

export function RangeSummary({ proposed, eligible, onDetails }: {
  proposed: Proposal; eligible: boolean; onDetails: MouseEventHandler<HTMLButtonElement>;
}) {
  const { n, days, rejected, warnings } = proposed;
  return (
    <button type="button" className="range-toggle" onClick={onDetails}>
      <strong>
        {!eligible && <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v6m0 3v1" /></svg>}
        {eligible ? 'Đủ dữ liệu thống kê' : 'Chưa đủ dữ liệu'}
      </strong>
      <span className="range-counts">{n} kết quả · {days} ngày độc lập{warnings > 0 && ` · ${warnings} cảnh báo`}{rejected > 0 && ` · Đã loại ${rejected} điểm`}</span>
      <span className="range-toggle-action">Chi tiết</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
    </button>
  );
}

export function RangeConditions({ proposed, candidate }: { proposed: Proposal; candidate: RangeCandidateView }) {
  const { evidence } = candidate;
  const { n, days, rejected, warnings, sd } = proposed;
  const checks = [
    ['Tổng số điểm của lô', evidence.total, `Mức ${candidate.level}`],
    ['Điểm đã huỷ', evidence.voided, 'Không tính'],
    ['Điểm thuộc lần chạy bị loại', rejected, 'Không tính'],
    ['Kết quả được tính', n, '≥ 20'],
    ['Số ngày độc lập', days, '≥ 20 ngày'],
    ['SD đề xuất', sd?.toFixed(4) ?? '—', '> 0'],
    ['Điểm được tính có cảnh báo', warnings, 'Không chặn'],
  ] as const;
  return (
    <section className="range-checks" id="range-conditions">
      <div className="range-criteria-title">
        <h3>Điều kiện thống kê</h3>
        <span>{vnDate(evidence.from)} – {vnDate(evidence.to)}</span>
      </div>
      <div className="range-criteria" role="table" aria-label="Điều kiện thống kê dải QC">
        <div role="row" className="range-criteria-head">
          <span role="columnheader">Tiêu chí</span>
          <span role="columnheader">Giá trị</span>
          <span role="columnheader">Điều kiện</span>
        </div>
        {checks.map(([label, value, condition]) => (
          <div role="row" key={label}>
            <span role="rowheader">{label}</span>
            <span role="cell">{value}</span>
            <span role="cell">{condition}</span>
          </div>
        ))}
      </div>
      <p>{stabilitySummary(evidence)} · Chuỗi dài nhất {evidence.longestSeries} điểm.</p>
      <p>Mean và SD loại trừ điểm đã huỷ và lần chạy bị loại. Kết luận Westgard giữ nguyên.</p>
    </section>
  );
}

function bounds({ mean, sd }: Values) {
  if (mean == null || sd == null || sd < 0) return null;
  const low = mean - 2 * sd, high = mean + 2 * sd;
  return Number.isFinite(low) && Number.isFinite(high) ? { low, high } : null;
}

export function RangeComparison({ candidate, proposed, manual, decimals, onSelect }: {
  candidate: RangeCandidateView; proposed: Proposal; manual: Values | null; decimals: number;
  onSelect: (choice: 'proposed' | 'manual') => void;
}) {
  const rows = [
    { title: 'Đang dùng', source: candidate.source === 'lab' ? 'PXN' : 'NSX', values: candidate.current, selected: false },
    { title: 'Đề xuất', source: 'PXN', values: proposed, selected: !manual },
    ...(manual ? [{ title: 'Chỉnh tay', source: '', values: manual, selected: true }] : []),
  ].map(row => ({ ...row, interval: bounds(row.values) }));
  // Một trục chung cho các dải, kể cả khi dải chỉnh tay vượt ra ngoài dải hiện tại.
  const limits = rows.flatMap(({ interval }) => interval ? [interval.low, interval.high] : []);
  const start = Math.min(...limits), span = Math.max(...limits) - start;
  return (
    <section className="range-workflow-table-section" aria-labelledby="range-comparison-title">
      <div className="range-comparison-head">
        <h3 id="range-comparison-title">So sánh dải kiểm soát</h3>
        <div className="dayseg" role="group" aria-label="Chọn cách áp dụng dải">
          <button type="button" className={!manual ? 'on' : ''} aria-pressed={!manual} onClick={() => onSelect('proposed')}>Dải đề xuất</button>
          <button type="button" className={manual ? 'on' : ''} aria-pressed={!!manual} onClick={() => onSelect('manual')}>Chỉnh thủ công</button>
        </div>
      </div>
      <table className="range-comparison-table" aria-labelledby="range-comparison-title">
        <thead><tr><th scope="col">Nguồn</th><th scope="col" className="num">Mean</th><th scope="col" className="num">SD</th><th scope="col" className="num">CV (%)</th><th scope="col" className="num">Khoảng ±2SD</th></tr></thead>
        <tbody>
          {rows.map(({ title, source, values, selected, interval }) => (
            <tr key={title} className={selected ? 'is-selected' : undefined}>
              <td>
                <b>{title}</b>{source && <span className="range-source"> {source}</span>}
                {selected && <span className="sr-only"> (đang chọn)</span>}
              </td>
              <td className="num" data-label="Mean">{values.mean?.toFixed(decimals) ?? '—'}</td>
              <td className="num" data-label="SD">{values.sd?.toFixed(4) ?? '—'}</td>
              <td className="num" data-label="CV (%)">{values.cv?.toFixed(2) ?? '—'}</td>
              <td className="num" data-label="Khoảng ±2SD">
                {interval ? `${interval.low.toFixed(decimals)} – ${interval.high.toFixed(decimals)}` : '—'}
                {interval && span > 0 && Number.isFinite(span) && <div className="range-scale" aria-hidden="true">
                  <div style={{ left: `${100 * (interval.low - start) / span}%`, width: `${100 * (interval.high - interval.low) / span}%` }} />
                </div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
