import { startTransition, useOptimistic, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { EmptyState } from '../../components/EmptyState';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { useEqaStore } from '../../store/eqa-store';
import { EqaRoundList } from './EqaRoundList';
import { overviewRoundList, updateRoundParams, type RoundFilterKey } from './overview-model';
import { roundLabel } from './shared';
import { eqaContextParams, type useEqaScope } from './useEqaScope';

function useRoundView(userId?: string) {
  const key = userId && `qclab.eqa.roundView.${userId}`;
  const [showCounts, setShowCounts] = useState(() => {
    try { return !!key && localStorage.getItem(key) === 'results'; }
    catch { return false; }
  });
  function changeRoundView(results: boolean) {
    setShowCounts(results);
    if (!key) return;
    try { localStorage.setItem(key, results ? 'results' : 'reviews'); }
    catch { /* Vẫn chuyển chế độ khi trình duyệt không cho lưu tuỳ chọn. */ }
  }
  return [showCounts, changeRoundView] as const;
}

export function EqaRoundPanel({ scope, revision, userId, onView }: {
  scope: ReturnType<typeof useEqaScope>;
  revision: string;
  userId?: string;
  onView: (roundId: string, machineId: string) => void;
}) {
  const { hasRounds, loaded, error, load } = useEqaStore(useShallow(s => ({
    hasRounds: s.rounds.length > 0, loaded: s.loaded, error: s.error, load: s.load,
  })));
  const [, setParams] = useSearchParams();
  // Phản hồi ngay khi bấm, kể cả khi chọn liên tiếp trước lúc URL cập nhật.
  // Khi quay lại từ màn khác, bộ lọc lấy trực tiếp từ lịch sử điều hướng.
  const [params, preview] = useOptimistic(scope.params);
  const [showCounts, changeRoundView] = useRoundView(userId);
  const [refresh, setRefresh] = useState(0);
  useStoreInvalidation(['eqa_decisions', 'tests', 'instruments'], undefined, () => setRefresh(n => n + 1));
  const { rows, options, machineId, roundId, hasCancelled, showCancelled, expanded } =
    overviewRoundList(scope.programRounds, scope.machines, params);

  function change(key: RoundFilterKey, value?: string) {
    const next = updateRoundParams(params, scope.programRounds, key, value);
    startTransition(() => {
      preview(next);
      setParams(next, { replace: true });
    });
  }
  function openReport(roundId: string, machineId: string) {
    const next = eqaContextParams(params, scope.context);
    next.set('view', 'baocao');
    next.set('reportRound', roundId);
    next.set('reportMachine', machineId);
    setParams(next);
  }

  function content() {
    if (error) return <EmptyState size="compact" title="Không tải được danh sách đợt"
      action={<button className="btn ghost sm" onClick={() => void load()}>Thử lại</button>}>{error}</EmptyState>;
    if (!loaded) return <EmptyState size="compact" title="Đang tải danh sách đợt…" />;
    if (!rows.length && (roundId || machineId)) return <EmptyState size="compact" title="Không có đợt báo cáo khớp bộ lọc"
      action={<button type="button" className="btn ghost sm" onClick={() => change('clear')}>Xoá bộ lọc đợt và máy</button>} />;
    if (!rows.length) return <EmptyState title={hasRounds ? 'Chưa có đợt ngoại kiểm trong phạm vi này' : 'Chưa có đợt ngoại kiểm nào'}>
      {hasCancelled && !showCancelled && 'Chọn “Hiện đợt đã huỷ” để tra cứu lịch sử.'}
    </EmptyState>;
    return <EqaRoundList scope={scope} rows={rows} showCounts={showCounts} revision={revision + ':' + refresh}
      expanded={expanded} onToggle={id => change('roundOpen', id)} onReport={openReport} onView={onView} />;
  }

  return <section className="panel" aria-label="Danh sách đợt ngoại kiểm">
    <div className="panel-head table-title">
      <h2>Đợt báo cáo</h2>
      <div className="eqa-filters">
        <div className="dayseg" role="group" aria-label="Nội dung danh sách đợt">
          <button type="button" className={showCounts ? '' : 'on'} aria-pressed={!showCounts} onClick={() => changeRoundView(false)}>Phiếu xem xét</button>
          <button type="button" className={showCounts ? 'on' : ''} aria-pressed={showCounts} onClick={() => changeRoundView(true)}>Kết quả</button>
        </div>
        {hasCancelled && <label className="eqa-toggle">
          <input type="checkbox" checked={showCancelled} onChange={e => change('roundCancelled', e.target.checked ? '1' : '')} />
          Hiện đợt đã huỷ
        </label>}
        <div className="eqa-round-options">
          <select aria-label="Lọc đợt trong danh sách đợt báo cáo" value={roundId} onChange={(event) => change('roundFilter', event.target.value)}>
            <option value="">Tất cả đợt</option>
            {options.map((round) => <option key={round.id} value={round.id}>{roundLabel(round)}{round.status === 'cancelled' ? ' · Đã huỷ' : ''}</option>)}
          </select>
          <select aria-label="Lọc máy trong danh sách đợt báo cáo" value={machineId} onChange={(event) => change('roundMachine', event.target.value)}>
            <option value="">Tất cả máy</option>
            {scope.machines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
          </select>
        </div>
      </div>
    </div>
    <div className="eqa-section-body">{content()}</div>
  </section>;
}
