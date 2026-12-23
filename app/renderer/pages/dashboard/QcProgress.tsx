import type { DashboardDevice } from '../../view-models/dashboard-view-model';

type Counts = DashboardDevice['progress'];
const labels = { ok: 'Đạt', warn: 'Cảnh báo', rej: 'Bị loại', unevaluated: 'Chưa đánh giá' };
const statuses = ['ok', 'warn', 'rej', 'unevaluated'] as const;

/** Cùng bảng màu cho điểm QC và xét nghiệm. Phần nền còn lại là xét nghiệm chưa đủ mức. */
export function QcProgress({ counts, total, periodLabel }: {
  counts: Counts; total: number; periodLabel?: string;
}) {
  const pending = total - counts.ok - counts.warn - counts.rej - counts.unevaluated;
  const summary = statuses.filter(key => counts[key] || key !== 'unevaluated')
    .map(key => labels[key] + ' ' + counts[key]);
  if (pending) summary.push('Chưa đủ mức ' + pending);
  const text = (periodLabel ? periodLabel + ' · ' + counts.ok + '/' + total + ' điểm đạt' : 'Xét nghiệm hôm nay') + ' · ' + summary.join(' · ');
  return <>
    <span className="dash-progress" role="img" title={text} aria-label={text}>
      {statuses.map(key => counts[key] > 0 && <span key={key} data-status={key}
        style={{ width: counts[key] / total * 100 + '%' }} />)}
    </span>
    {periodLabel && <span className="dash-counts" aria-hidden="true">
      {statuses.map(key => key !== 'unevaluated' && <span key={key}
        title={counts[key] + ' điểm QC ' + labels[key].toLowerCase() + ' · ' + periodLabel}>
        {labels[key]} <b data-status={counts[key] ? key : undefined}>{counts[key]}</b>
      </span>)}
    </span>}
  </>;
}
