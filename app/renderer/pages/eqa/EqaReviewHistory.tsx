import type { ReactNode } from 'react';
import type { EqaReportReview } from '../../../shared/qc-api';
import { EQA_REVIEW_LABELS } from '../../lib/eqa-report-document';
import { EmptyState } from '../../components/EmptyState';

export function EqaReviewHeader({ reviews, selectedId, onSelect, disabled, label, open, onToggle, status }: {
  label: string; open: boolean; onToggle: () => void; status: ReactNode;
  reviews: readonly EqaReportReview[]; selectedId: string; onSelect: (id: string) => void; disabled: boolean;
}) {
  return <>
    <div className="panel-head">
      <div className="eqa-review-title">
        <h2>{label}</h2>
        {status}
      </div>
      <button type="button" className="eqa-review-link eqa-history-toggle" onClick={onToggle} aria-expanded={open} aria-controls={open ? 'eqa-sign-history' : undefined}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 11a9 9 0 1 1 2.6 7.3M3 4v7h7M12 7v5l3 2" />
        </svg>
        Lịch sử ({reviews.length})
      </button>
    </div>
    {open && <section id="eqa-sign-history" className="eqa-review-history" aria-label="Lịch sử phiếu xem xét">
      {reviews.length ? <table className="eqa-review-history-table" aria-label="Các lần ký xem xét">
        <thead><tr><th scope="col">Phiếu xem xét</th><th scope="col">Ngày ký</th></tr></thead>
        <tbody>{reviews.map((r) => <tr key={r.id} className={r.id === selectedId ? 'is-selected' : undefined}>
          <td><button type="button" className="eqa-history-open" aria-pressed={r.id === selectedId} disabled={disabled} onClick={() => onSelect(r.id)}>{EQA_REVIEW_LABELS[r.kind]}</button><span className="eqa-history-signer">{r.actor_name}</span></td>
          <td><time dateTime={r.decided_at}>{new Date(r.decided_at).toLocaleDateString('vi-VN')}<span>{new Date(r.decided_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span></time><span className={`tag ${r.current ? 'ok' : 'warn'}`}>{r.current ? 'Hiện hành' : 'Căn cứ cũ'}</span></td>
        </tr>)}</tbody>
      </table> : <EmptyState size="compact" title="Chưa có phiếu xem xét">Các lần ký trong phạm vi đang chọn sẽ hiển thị tại đây.</EmptyState>}
    </section>}
  </>;
}
