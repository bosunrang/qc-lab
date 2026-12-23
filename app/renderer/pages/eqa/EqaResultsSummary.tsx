// Dải tổng hợp dùng chung cho Tổng quan, Kỳ báo cáo và bản xem trước PDF.
import type { ReactNode } from 'react';
import { EQA_CLASS_LABEL, type EqaCounts } from '../../../main/domain/eqa/evaluation';
import type { EqaClassView } from '../../../shared/qc-api';
import type { EqaResultFilterValue } from './EqaResultFilter';
import { eqaAcceptanceRate } from './annual-model';

/** Chỉ dùng nút khi dải tổng hợp có thao tác lọc kết quả. */
function SummaryItem({ className, children, onClick, pressed, disabled }: {
  className: string; children: ReactNode; onClick?: () => void; pressed: boolean; disabled: boolean;
}) {
  return onClick
    ? <button type="button" className={className} aria-pressed={pressed} disabled={disabled} onClick={onClick}>{children}</button>
    : <div className={className}>{children}</div>;
}

export function EqaResultsSummary({ totals, description, ariaLabel = 'Tổng hợp kết quả ngoại kiểm', loading = false, failed = false, filter = 'all', onFilter, overview = false }: {
  totals: EqaCounts; description: string; ariaLabel?: string; loading?: boolean; failed?: boolean;
  filter?: EqaResultFilterValue;
  onFilter?: (filter: 'all' | EqaClassView) => void; overview?: boolean;
}) {
  const unavailable = loading || failed;
  const toggle = (value: EqaClassView) => onFilter ? () => onFilter(filter === value ? 'all' : value) : undefined;
  return <div className="eqa-overview-summary" role="group" aria-label={ariaLabel}>
    <SummaryItem className="eqa-accept-summary" pressed={filter === 'ok'} onClick={toggle('ok')} disabled={unavailable || !totals.total}>
      <span className="eqa-summary-label">Tỷ lệ chấp nhận</span>
      <span className="eqa-accept-value">
        <b>{unavailable ? '—' : eqaAcceptanceRate(totals.ok, totals.total)}</b>
        <span>{failed ? 'Không tải được số liệu' : loading ? 'Đang tải…' : totals.total ? `${totals.ok}/${totals.total} kết quả` : 'Chưa có kết quả'}</span>
      </span>
      <span className="eqa-accept-bar" aria-hidden="true">{!unavailable && totals.total > 0 && <>
        <i className="is-ok" style={{ width: `${totals.ok / totals.total * 100}%` }} />
        <i className="is-warn" style={{ width: `${totals.warn / totals.total * 100}%` }} />
        <i className="is-rej" style={{ width: `${totals.rej / totals.total * 100}%` }} />
      </>}</span>
      <small>{description}</small>
    </SummaryItem>
    {(overview ? ['ok', 'warn', 'rej'] as const : ['warn', 'rej'] as const).map(status =>
      <SummaryItem key={status} className={`eqa-summary-count is-${status}${totals[status] === 0 ? ' is-zero' : ''}`}
        pressed={filter === status} disabled={unavailable} onClick={toggle(status)}>
        <span className="eqa-summary-label">{EQA_CLASS_LABEL[status]}</span><b>{unavailable ? '—' : totals[status]}</b>
        {!overview && onFilter && <small>{status === 'rej' ? 'Xem kết quả liên quan' : 'Kết quả cần rà soát'} <span aria-hidden="true">→</span></small>}
      </SummaryItem>)}
  </div>;
}
