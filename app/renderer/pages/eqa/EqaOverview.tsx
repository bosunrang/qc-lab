// Tổng quan đặt bảng tổng hợp z-score và bằng chứng cạnh nhau; phạm vi đọc theo URL.
import { useCallback, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useEqaStore } from '../../store/eqa-store';
import { useAuthStore } from '../../store/auth-store';
import { canWrite } from '../../lib/permissions';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { vnDate } from '../../lib/format';
import { EmptyState } from '../../components/EmptyState';
import { EqaImportModal } from './EqaImportModal';
import { EqaZMap } from './EqaZMap';
import { ClassTag, numText, roundLabel, RoundStatusTag, TrendTags } from './shared';
import { needsAction } from '../../../main/domain/eqa/schedule';
import { EqaWorkBar } from './EqaWorkBar';
import { EqaAdvanced } from './EqaAdvanced';
import { EqaReportLink } from './EqaReportScopes';
import { eqaContextParams, EqaScopeControls, useEqaScope, type EqaNavigationContext, type EqaSelection } from './useEqaScope';
import { useEqaGrid, useEqaRead, useEqaRevision } from './useEqaRead';
import { useEqaResultFilter, type EqaResultFilterValue } from './EqaResultFilter';
import { EqaResultInspector } from './EqaResultInspector';
import { EqaResultsSummary } from './EqaResultsSummary';
import { filterOverviewRows, overviewRoundRows, overviewSelection, overviewTotals } from './overview-model';

export function EqaOverview({ onOpen, onOpenSchedule, onOpenTest }: {
  onOpen: (id: string, resultId?: string, context?: EqaNavigationContext) => void; onOpenSchedule: () => void;
  onOpenTest: (testId: string, context?: EqaNavigationContext) => void;
}) {
  const { rounds, schedule, loaded, error, load } = useEqaStore(useShallow((s) => ({
    rounds: s.rounds, schedule: s.schedule, loaded: s.loaded, error: s.error, load: s.load,
  })));
  const scope = useEqaScope();
  const [, setParams] = useSearchParams();
  const { year, programId, instrumentId, programRounds } = scope;
  const revision = useEqaRevision();
  const grid = useEqaGrid(programId, year, instrumentId, revision);
  const readAttention = useCallback(() => programId && instrumentId ? window.qcApi.listEqaAttention({ programId, year, instrumentId }) : Promise.resolve([]), [programId, year, instrumentId]);
  const attentionView = useEqaRead(`${programId}:${year}:${instrumentId}:${revision}`, readAttention);
  // Đổi tên trong danh mục không làm tăng phiên bản của đợt ngoại kiểm.
  useStoreInvalidation(['tests', 'instruments'], undefined, () => {
    grid.retry();
    attentionView.retry();
  });
  const attentionRef = useRef<HTMLElement>(null);
  const writable = canWrite(useAuthStore((s) => s.user?.role));
  const [importing, setImporting] = useState(false);
  const [advanced, setAdvanced] = useState<EqaSelection | null>(null);
  const closeAdvanced = useCallback(() => setAdvanced(null), []);
  const requestedCancelled = scope.params.get('roundCancelled') === '1';
  // Checkbox phản hồi ngay khi bấm, đồng thời nhận lại giá trị khi URL đổi.
  const [cancelledState, setCancelledState] = useState({ requested: requestedCancelled, value: requestedCancelled });
  if (cancelledState.requested !== requestedCancelled) setCancelledState({ requested: requestedCancelled, value: requestedCancelled });
  const showCancelled = cancelledState.requested === requestedCancelled ? cancelledState.value : requestedCancelled;
  const scopeKey = `${programId}:${year}:${instrumentId}`;
  const [filter, setFilter] = useEqaResultFilter(scopeKey);
  const dueRows = schedule.filter(needsAction);
  const rows = grid.data ?? [];
  const totals = useMemo(() => overviewTotals(grid.data ?? []), [grid.data]);
  const unavailable = !loaded || !!error || !!grid.error || grid.data === undefined;
  const filteredRows = filterOverviewRows(rows, filter);
  const selected = unavailable ? undefined : overviewSelection(filteredRows, scope.rounds, scope.params);
  function changeFilter(value: EqaResultFilterValue) {
    setFilter(value);
    if (selected) scope.clearSelection();
  }
  const [showCounts, setShowCounts] = useState(false);
  function openReport(roundId: string, machineId: string) {
    const next = eqaContextParams(scope.params, scope.context);
    next.set('view', 'baocao');
    next.set('reportRound', roundId);
    next.set('reportMachine', machineId);
    setParams(next);
  }
  const requestedRoundMachine = scope.params.get('roundMachine') ?? '';
  const roundMachine = scope.machines.some((machine) => machine.id === requestedRoundMachine) ? requestedRoundMachine : '';
  const roundOptions = programRounds.filter((round) => showCancelled || round.status === 'open');
  const requestedRound = scope.params.get('roundFilter') ?? '';
  const roundFilter = roundOptions.some((round) => round.id === requestedRound) ? requestedRound : '';
  function changeRoundFilter(key: 'roundFilter' | 'roundMachine' | 'roundCancelled', value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      // Chọn đợt ngay sau khi bật ô xem đợt huỷ có thể xảy ra trước khi
      // bộ định tuyến trả về URL mới. Ghi cùng trạng thái đang hiện trên bảng.
      if (key !== 'roundCancelled') {
        if (showCancelled) next.set('roundCancelled', '1'); else next.delete('roundCancelled');
      }
      if (value) next.set(key, value); else next.delete(key);
      // Khi ẩn các đợt đã huỷ, không giữ một đợt đã huỷ trong bộ lọc ẩn.
      if (key === 'roundCancelled' && !value && rounds.some((round) => round.id === next.get('roundFilter') && round.status === 'cancelled')) next.delete('roundFilter');
      return next;
    }, { replace: true });
  }
  const machineRounds = overviewRoundRows(rounds, year, programId, roundMachine);
  const visible = machineRounds.filter(({ round }) => (showCancelled || round.status === 'open') && (!roundFilter || round.id === roundFilter));
  const hasCancelled = programRounds.some(round => round.status === 'cancelled');
  function clearRoundFilters() {
    const next = new URLSearchParams(scope.params);
    next.delete('roundFilter');
    next.delete('roundMachine');
    setParams(next, { replace: true });
  }
  const openScopedRound = (id: string, resultId?: string) => onOpen(id, resultId, scope.context);
  const scopedAttention = attentionView.data ?? [];
  const chainAttention = scopedAttention.filter((item) => item.latest.unsuccessful || item.latest.signals.some((signal) => signal !== 'reject'));
  const chainUnsuccessful = chainAttention.filter((item) => item.latest.unsuccessful).length;
  const overdue = dueRows.filter(r => r.status === 'overdue').length;

  return <div className="eqa-overview">
    {advanced && <EqaAdvanced programId={programId} year={year} selection={advanced} onSelect={setAdvanced} onClose={closeAdvanced} />}
    <div className="eqa-overview-head">
      <EqaScopeControls scope={scope} action={writable && <button type="button" className="btn" onClick={() => setImporting(true)}>Nhập báo cáo PDF</button>} />
      <EqaResultsSummary overview totals={totals} loading={!grid.data || !loaded} failed={!!grid.error || !!error}
        description={unavailable ? '' : `${scope.rounds.length} đợt · ${rows.length} xét nghiệm`}
        filter={filter} onFilter={changeFilter} />
      {loaded && !error && (programId || dueRows.length > 0) && <EqaWorkBar scope={scope} overdue={overdue} due={dueRows.length - overdue} onSchedule={onOpenSchedule} />}
    </div>
    <div className={`eqa-review-workspace${selected ? '' : ' is-empty'}`}>
      <section className="panel eqa-zmap-panel" aria-label="Bảng tổng hợp z-score">
        <div className="panel-head table-title"><div className="eqa-zmap-heading"><h2>Bảng tổng hợp z-score <span className="count">{unavailable ? '—' : filter === 'all' ? rows.length : `${filteredRows.length}/${rows.length}`}</span></h2>
          {!unavailable && chainAttention.length > 0 && <button type="button" className="tag warn"
            title={`Tín hiệu ở đợt mới nhất trong phạm vi, đánh giá trên toàn bộ lịch sử chương trình.${chainUnsuccessful ? ` ${chainUnsuccessful} xét nghiệm không thành công.` : ''} Xem chi tiết tín hiệu.`}
            onClick={() => attentionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{chainAttention.length} xét nghiệm cần xem xét chuỗi</button>}
          </div>
          <div className="eqa-filters eqa-zmap-actions">
            <select className="eqa-map-filter" aria-label="Lọc xét nghiệm trong bảng tổng hợp z-score" value={filter} onChange={(event) => changeFilter(event.target.value as EqaResultFilterValue)}>
              <option value="all">Tất cả xét nghiệm</option><option value="attention">Có cảnh báo / không chấp nhận</option>
              <option value="rej">Có kết quả không chấp nhận</option><option value="warn">Có kết quả cảnh báo</option><option value="ok">Có kết quả chấp nhận</option>
            </select>
            {!unavailable && !!rows.length && <button type="button" className="btn" aria-expanded={!!advanced} disabled={!filteredRows.length}
              onClick={() => setAdvanced(selected ?? { testId: filteredRows[0].test_id, roundId: '' })}>Phân tích chuyên sâu</button>}
          </div>
        </div>
        <div className="eqa-section-body">
          {error ? <EmptyState title="Không tải được ngoại kiểm" action={<button className="btn ghost sm" onClick={() => void load()}>Thử lại</button>}>{error}</EmptyState>
            : grid.error ? <EmptyState title="Không tải được bảng tổng hợp z-score" action={<button className="btn ghost sm" onClick={grid.retry}>Thử lại</button>}>{grid.error}</EmptyState>
            : grid.data === undefined || !loaded ? <EmptyState title="Đang tải bảng tổng hợp z-score…" />
            : filter !== 'all' && !filteredRows.length ? <EmptyState size="compact" title="Không có xét nghiệm phù hợp bộ lọc" action={<button className="btn ghost sm" onClick={() => changeFilter('all')}>Hiện tất cả</button>} />
            : <EqaZMap rounds={scope.rounds} instrumentId={instrumentId} rows={grid.data} visibleRows={filteredRows}
              selected={advanced ?? selected} disableEmpty={!!advanced} onSelect={advanced ? setAdvanced : scope.select}
              onOpenTest={id => advanced ? setAdvanced({ testId: id, roundId: '' }) : onOpenTest(id, scope.context)} />}
          <ul className="qc-legend eqa-zmap-key" aria-label="Chú giải bảng tổng hợp z-score">
            <li><span className="eqa-zswatch is-ok" aria-hidden="true" />Chấp nhận</li>
            <li><span className="eqa-zswatch is-warn" aria-hidden="true" />Cảnh báo</li>
            <li><span className="eqa-zswatch is-rej" aria-hidden="true" />Không chấp nhận</li>
            <li>— Chưa có kết quả</li>
          </ul>
        </div>
      </section>
      {selected && <EqaResultInspector selection={selected} onOpenRound={openScopedRound} onClose={scope.clearSelection} onOpenTest={() => onOpenTest(selected.testId, { ...scope.context, resultId: selected.resultId, roundId: selected.roundId })} />}
    </div>
    {loaded && !error && rounds.length > 0 && (attentionView.error || !attentionView.data || scopedAttention.length > 0) && <section ref={attentionRef} className="panel eqa-attention-panel" aria-label="Xét nghiệm cần chú ý">
      <div className="panel-head table-title"><h2>Tín hiệu ở đợt mới nhất <span className="count">{attentionView.data === undefined ? '—' : scopedAttention.length}</span></h2></div>
      <div className="eqa-section-body">
        {attentionView.error ? <EmptyState size="compact" title="Không tải được tín hiệu chuỗi" action={<button className="btn ghost sm" onClick={attentionView.retry}>Thử lại</button>}>{attentionView.error}</EmptyState>
          : attentionView.data === undefined ? <EmptyState size="compact" title="Đang tải tín hiệu chuỗi…" />
          : <>
            <p className="eqa-note">Đánh giá đợt mới nhất theo lịch sử cùng chương trình. Chưa kết luận nguyên nhân hoặc tình trạng xử lý.</p>
            <div className="eqa-table-wrap"><table className="eqa-table"><thead><tr><th>Xét nghiệm</th><th>Đợt / mẫu</th><th className="eqa-center">z</th><th className="eqa-center">Đánh giá</th><th className="eqa-center">Tín hiệu</th><th aria-label="Thao tác" /></tr></thead><tbody>
              {scopedAttention.map((a) => <tr key={`${a.test_id}|${a.latest.program_id}`}><td><b>{a.test_name}</b></td><td>{roundLabel(a.latest)}{a.latest.sample && <span className="eqa-sub">Mẫu {a.latest.sample}</span>}</td><td className="eqa-center table-emphasis">{numText(a.latest.z)}</td><td className="eqa-center"><ClassTag cls={a.latest.class} /></td><td className="eqa-center"><TrendTags signals={a.latest.signals} unsuccessful={a.latest.unsuccessful} /></td><td><button className="btn ghost sm" onClick={() => onOpenTest(a.test_id, scope.context)}>Phân tích</button></td></tr>)}
            </tbody></table></div>
          </>}
      </div>
    </section>}
    <section className="panel" aria-label="Danh sách đợt ngoại kiểm"><div className="panel-head table-title"><h2>Đợt báo cáo <span className="count">{!loaded || error ? '—' : visible.length}</span></h2>
      <div className="eqa-filters">
        <div className="dayseg" role="group" aria-label="Nội dung danh sách đợt">
          <button type="button" className={showCounts ? '' : 'on'} aria-pressed={!showCounts} onClick={() => setShowCounts(false)}>Phiếu xem xét</button>
          <button type="button" className={showCounts ? 'on' : ''} aria-pressed={showCounts} onClick={() => setShowCounts(true)}>Kết quả</button>
        </div>
        {hasCancelled && <label className="eqa-toggle"><input type="checkbox" checked={showCancelled} onChange={(e) => {
          const value = e.target.checked;
          setCancelledState({ requested: requestedCancelled, value });
          changeRoundFilter('roundCancelled', value ? '1' : '');
        }} />Hiện đợt đã huỷ</label>}
        <select className="eqa-round-list-filter" aria-label="Lọc đợt trong danh sách đợt báo cáo" value={roundFilter} onChange={(event) => changeRoundFilter('roundFilter', event.target.value)}>
          <option value="">Tất cả đợt</option>
          {roundOptions.map((round) => <option key={round.id} value={round.id}>{roundLabel(round)}{round.status === 'cancelled' ? ' · Đã huỷ' : ''}</option>)}
        </select>
        <select className="eqa-round-list-filter" aria-label="Lọc máy trong danh sách đợt báo cáo" value={roundMachine} onChange={(event) => changeRoundFilter('roundMachine', event.target.value)}>
          <option value="">Tất cả máy</option>
          {scope.machines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
        </select>
      </div>
    </div><div className="eqa-section-body">
      {error ? <EmptyState size="compact" title="Không tải được danh sách đợt" action={<button className="btn ghost sm" onClick={() => void load()}>Thử lại</button>}>{error}</EmptyState>
        : !loaded ? <EmptyState size="compact" title="Đang tải danh sách đợt…" />
        : !visible.length && (roundFilter || roundMachine) ? <EmptyState size="compact" title="Không có đợt báo cáo khớp bộ lọc"
            action={<button type="button" className="btn ghost sm" onClick={clearRoundFilters}>Xoá bộ lọc đợt và máy</button>} />
        : !visible.length ? <EmptyState title={rounds.length ? 'Chưa có đợt ngoại kiểm trong phạm vi này' : 'Chưa có đợt ngoại kiểm nào'}>
            {hasCancelled && !showCancelled && 'Chọn “Hiện đợt đã huỷ” để tra cứu lịch sử.'}
          </EmptyState>
        : <div className="eqa-table-wrap eqa-round-list"><table className="eqa-table eqa-center-rest"><thead><tr><th>Chương trình / đợt</th><th>Máy</th><th>Kết quả</th>
          {showCounts && <><th>Chấp nhận</th><th>Cảnh báo</th><th>Không chấp nhận</th></>}
          <th>Ngày báo cáo</th>
          {showCounts ? <th>Trạng thái</th> : <><th>Phiếu tổng hợp</th><th>Phiếu theo máy</th></>}<th aria-label="Thao tác" /></tr></thead><tbody>
          {visible.map(({ round: r, instrument: i }) => <tr key={`${r.id}:${i.instrument_id}`}><td><b className="eqa-strong">{roundLabel(r)}</b><span className="eqa-sub">{r.program_name}</span></td><td className="eqa-wrap">{i.instrument_name}</td><td className="table-emphasis">{i.total}</td>
            {showCounts && <><td className="table-emphasis">{i.ok}</td><td className="table-emphasis">{i.warn}</td><td className="table-emphasis">{i.rej}</td></>}
            <td>{vnDate(i.report_date, '—')}</td>
            {showCounts || r.status !== 'open' ? <td colSpan={showCounts ? 1 : 2}><RoundStatusTag status={r.status} /></td>
              : ['', i.instrument_id].map(id => <td key={id}><EqaReportLink scope={scope} id={id} roundId={r.id}
                  roundLabel={roundLabel(r)} revision={revision + scope.today} onOpen={() => openReport(r.id, id)} /></td>)}
            <td><button className="btn ghost sm" onClick={() => onOpen(r.id, undefined, { year, programId, instrumentId: i.instrument_id })}>Xem</button></td></tr>)}
        </tbody></table></div>}
    </div></section>
    {importing && <EqaImportModal onClose={() => setImporting(false)} onImported={(id, instrumentId) => {
      setImporting(false);
      onOpen(id, undefined, { instrumentId });
    }} />}
  </div>;
}
