import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { eqaContextParams, type useEqaScope } from './useEqaScope';
import { useEqaRead, useEqaRevision } from './useEqaRead';

export function EqaWorkBar({ scope, overdue, due, onSchedule }: {
  scope: ReturnType<typeof useEqaScope>; overdue: number; due: number; onSchedule: () => void;
}) {
  const { year, programId, instrumentId } = scope;
  const revision = useEqaRevision();
  const [, setParams] = useSearchParams();
  const read = useCallback(() => instrumentId && programId
    ? window.qcApi.getEqaWorkload({ year, programId, instrumentId }) : Promise.resolve(null), [year, programId, instrumentId]);
  const work = useEqaRead(`${year}:${programId}:${instrumentId}:${revision}`, read);
  useStoreInvalidation(['eqa_decisions', 'nce_records', 'nce_actions', 'nce_decisions', 'tests', 'instruments'], undefined, work.retry);
  const pending = work.data?.rounds.filter(r => r.state === 'pending');
  function open(action: 'review' | 'required' | 'ongoing') {
    const next = eqaContextParams(scope.params, scope.context);
    if (action === 'review' && pending?.length) {
      next.set('view', 'baocao');
      next.set('reportMachine', instrumentId);
      next.set('reportRound', pending[pending.length - 1].round_id);
    } else {
      next.set('view', 'khacphuc');
      next.set('fixMachine', instrumentId);
      next.delete('fixRound');
      next.set('fixStatus', action);
    }
    setParams(next);
  }
  const cards = [
    ['review', 'warning', 'Đợt chưa xem xét', pending?.length, 'Chưa có phiếu còn hiệu lực'],
    ['required', 'danger', 'Cần lập hồ sơ', work.data?.required, 'Kết quả bắt buộc điều tra'],
    ['ongoing', 'warning', 'Hồ sơ đang xử lý', work.data?.ongoing, 'Hồ sơ khắc phục chưa đóng'],
  ] as const;
  return <section className="nce-summary eqa-work-bar" aria-label="Công việc ngoại kiểm">
    {work.error ? <div className="alert rej" role="alert">Không tải được công việc. <button type="button" className="btn ghost sm" onClick={work.retry}>Thử lại</button></div>
      : cards.map(([action, tone, label, count, detail]) => (
        <button key={action} type="button" disabled={!count} onClick={() => open(action)}
          className={`nce-summary-card is-${tone}${action === 'required' && count ? ' is-urgent' : ''}`}
          aria-label={`${label} ${count ?? '—'}`} aria-describedby={`eqa-work-${action}`}
          title={action === 'review' && count ? 'Mở đợt cũ nhất chưa có phiếu xem xét còn hiệu lực' : detail}>
          <span>{label}</span><b>{count ?? '—'}</b><small id={`eqa-work-${action}`}>{detail}</small>
        </button>
      ))}
    <button type="button" className={`nce-summary-card is-info${overdue ? ' is-urgent' : ''}`} onClick={onSchedule}
      title="Mở lịch của tất cả chương trình và máy" aria-label={`Lịch toàn khoa · ${overdue} quá hạn · ${due} sắp đến hạn`}>
      <span>Lịch toàn khoa</span><b>{overdue + due}</b><small>{overdue} quá hạn · {due} sắp đến hạn</small>
    </button>
  </section>;
}
