import { useState } from 'react';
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

export function RangeConditions({ proposed, candidate }: { proposed: Proposal; candidate: RangeCandidateView }) {
  const { eligible, evidence } = candidate;
  const [open, setOpen] = useState(!eligible);
  const { n, days, rejected, warnings, sd } = proposed;
  return (
    <section className={`range-conditions${eligible ? '' : ' is-blocked'}`}>
      <button type="button" className="range-toggle" aria-expanded={open} aria-controls="range-conditions" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d={eligible ? 'm8 12 3 3 5-6' : 'M12 7v6m0 3v1'} /></svg>
        <strong>{eligible ? 'Đủ dữ liệu thống kê' : 'Chưa đủ dữ liệu'}</strong>
        <span className="range-counts">{n} kết quả · {days} ngày độc lập{warnings > 0 && ` · ${warnings} cảnh báo`}{rejected > 0 && ` · Đã loại ${rejected} điểm`}</span>
        <span>{open ? 'Thu gọn' : 'Chi tiết'}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div className="range-checks" id="range-conditions" hidden={!open}>
        <p>Kỳ dữ liệu được tính từ <b>{vnDate(evidence.from)}</b> đến <b>{vnDate(evidence.to)}</b></p>
        <dl>
          <div><dt>Tổng số điểm của lô</dt><dd>{evidence.total}</dd><dd>Mức {candidate.level}</dd></div>
          <div><dt>Điểm đã huỷ</dt><dd>{evidence.voided}</dd><dd>Không tính</dd></div>
          <div><dt>Điểm thuộc lần chạy bị loại</dt><dd>{rejected}</dd><dd>Không tính</dd></div>
          <div><dt>Kết quả được tính</dt><dd>{n}</dd><dd>≥ 20</dd></div>
          <div><dt>Số ngày độc lập</dt><dd>{days}</dd><dd>≥ 20 ngày</dd></div>
          <div><dt>SD đề xuất</dt><dd>{sd?.toFixed(4) ?? '—'}</dd><dd>&gt; 0</dd></div>
          <div><dt>Cảnh báo trong số điểm được tính</dt><dd>{warnings}</dd><dd>Không chặn</dd></div>
        </dl>
        <p>{stabilitySummary(evidence)}. Chuỗi liên tục dài nhất có {evidence.longestSeries} điểm.</p>
        <p>Rà soát bổ sung không đổi kết luận Westgard. Mean và SD tính trên toàn bộ điểm chưa huỷ của các lần chạy không bị loại.</p>
      </div>
    </section>
  );
}

function bounds({ mean, sd }: Values) {
  if (mean == null || sd == null || sd < 0) return null;
  const low = mean - 2 * sd, high = mean + 2 * sd;
  return Number.isFinite(low) && Number.isFinite(high) ? { low, high } : null;
}

export function RangeComparison({ candidate, proposed, manual, decimals, unit }: {
  candidate: RangeCandidateView; proposed: Proposal; manual: Values | null; decimals: number; unit?: string;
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
      <h3 id="range-comparison-title">So sánh dải kiểm soát{unit && <span>{unit}</span>}</h3>
      <table className="range-comparison-table" aria-labelledby="range-comparison-title">
        <thead><tr><th scope="col">Nguồn</th><th scope="col" className="num">Mean</th><th scope="col" className="num">SD</th><th scope="col" className="num">CV (%)</th><th scope="col" className="num">Khoảng ±2SD</th></tr></thead>
        <tbody>
          {rows.map(({ title, source, values, selected, interval }) => (
            <tr key={title} className={selected ? 'is-selected' : undefined}>
              <td><b>{title}</b>{source && <span className="range-source"> {source}</span>}{selected && <span className="sr-only"> (đang chọn)</span>}</td>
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
