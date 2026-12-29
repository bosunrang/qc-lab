import { useState } from 'react';
import type { QcMonthlyReviewRow } from '../../../shared/qc-api';
import { Modal } from '../../components/Modal';
import { RowActionButton } from '../../components/RowActionButton';
import type { ReviewMachine } from '../../lib/monthly-review-groups';
import { fixed, machineLabel, monthLabel, REVIEW_METRICS, REVIEW_SHIFT_FORMULA, reviewMetrics } from '../../lib/monthly-review-document';

function attention(value: number, kind: 'rejected' | 'voided') {
  return value > 0 ? <span className="monthly-review-attention" data-kind={kind}>{value}</span> : 0;
}

function ReviewLevels({ levels }: { levels: QcMonthlyReviewRow[] }) {
  return <table className="monthly-review-levels" aria-label={`Mức QC và lô của ${levels[0].test_name}`}>
    <thead><tr>
      <th scope="col">Mức · Lô</th>
      <th scope="col" title="Số điểm QC chưa huỷ, kể cả điểm chưa đánh giá.">Điểm QC</th>
      <th scope="col" title="Số điểm dùng để tính Mean, SD và CV.">Điểm thống kê</th>
      {REVIEW_METRICS.map(([key, label]) =>
        <th key={key} scope="col" title={key === 'shift_sd' ? REVIEW_SHIFT_FORMULA : undefined}>{label}</th>)}
      <th scope="col">Bị loại</th>
    </tr></thead>
    <tbody>{levels.map(row => <tr key={JSON.stringify([row.level, row.lot])}>
      <td>
        <strong>M{row.level}</strong> {row.lot || '—'}
        {row.voided > 0 && <div className="hint">Huỷ {attention(row.voided, 'voided')}{row.voided_rejected > 0 && ` (${row.voided_rejected} thuộc lần chạy bị loại)`}</div>}
      </td>
      <td className="num" data-label="Điểm QC">{row.n}
        {row.unevaluated > 0 && <div className="hint">{row.unevaluated} chưa đánh giá</div>}
      </td>
      <td className="num" data-label="Điểm thống kê">{row.accepted}</td>
      {reviewMetrics(row).map(({ key, label, value, digits, changed }) =>
        <td key={key} className="num" data-label={label}>
          {fixed(value, digits)}
          {changed && <div className="hint">Đã đổi đích</div>}
        </td>)}
      <td className="num" data-label="Bị loại">{attention(row.rejected, 'rejected')}</td>
    </tr>)}</tbody>
  </table>;
}

function MachineTable({ ym, group }: { ym: string; group: ReviewMachine }) {
  const { name, tests, points, rejected } = group;
  const label = machineLabel(name);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = tests.find(test => test.id === detailId);

  return <section className="monthly-review-machine">
    <div className="monthly-review-machine-heading">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M12 17v4m-4 0h8" />
      </svg>
      <strong>{label}</strong><span>{tests.length} xét nghiệm</span>
      <span className="monthly-review-points">{points} điểm QC</span>
      {rejected > 0 && <span className="monthly-review-rejected">{rejected} bị loại</span>}
    </div>
    <table className="monthly-review-table" aria-label={`Số liệu QC tháng · ${label}`}>
      <thead><tr>
        <th scope="col">Xét nghiệm</th>
        <th scope="col" title="Số điểm QC chưa huỷ, kể cả điểm chưa đánh giá.">Số điểm QC</th>
        <th scope="col" title="Số kết quả đã đánh giá Westgard và không thuộc lần chạy bị loại, dùng để tính Mean, SD và CV.">Dùng thống kê</th>
        <th scope="col">Bị loại</th><th scope="col">Huỷ</th><th scope="col">Chi tiết</th>
      </tr></thead>
      <tbody>{tests.map(test => (
        <tr key={test.id} className={detailId === test.id ? 'monthly-review-summary is-selected' : 'monthly-review-summary'}>
          <td>{test.name}</td>
          <td className="num">{test.n}{test.unevaluated > 0 && <div className="hint">{test.unevaluated} chưa đánh giá</div>}</td>
          <td className="num">{test.accepted}</td>
          <td className="num">{attention(test.rejected, 'rejected')}</td>
          <td className="num">{attention(test.voided, 'voided')}</td>
          <td>
            <RowActionButton kind="detail" label={`Chi tiết ${test.name} · ${label}`} aria-haspopup="dialog"
              aria-expanded={detailId === test.id} onClick={() => setDetailId(test.id)} />
          </td>
        </tr>
      ))}</tbody>
    </table>
    {detail && <Modal title={detail.name} size="xl" placement="right" guardUnsaved={false} onClose={() => setDetailId(null)}
      subtitle={<span className="hint">{label} · Tháng {monthLabel(ym)}{detail.levels[0].unit && ` · ${detail.levels[0].unit}`}</span>}>
      <div className="monthly-review-detail">
        <div className="monthly-review-detail-summary">
          <strong>{detail.n} điểm QC</strong>
          <span>{detail.accepted} dùng thống kê</span>
          <span>Bị loại {attention(detail.rejected, 'rejected')}</span>
          <span>Huỷ {attention(detail.voided, 'voided')}</span>
        </div>
        <ReviewLevels levels={detail.levels} />
        {detail.levels.some(row => row.target_changed) && <p className="hint">Mean/SD đích đổi trong tháng. Dịch và Bias được so với đích cuối của nhóm.</p>}
      </div>
    </Modal>}
  </section>;
}

export function MonthlyReviewTable({ ym, machines }: { ym: string; machines: ReviewMachine[] }) {
  if (!machines.length) return <p className="hint">Không có kết quả QC trong tháng {monthLabel(ym)}.</p>;
  return <div className="monthly-review-table-wrap">
    {machines.map(group => <MachineTable key={group.tests[0].id} ym={ym} group={group} />)}
  </div>;
}
