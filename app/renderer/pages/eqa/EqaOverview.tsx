// Phạm vi năm, chương trình và máy quyết định số liệu của bảng z và các tín hiệu.
import { useCallback, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEqaStore } from '../../store/eqa-store';
import { useAuthStore } from '../../store/auth-store';
import { canWrite } from '../../lib/permissions';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { EmptyState } from '../../components/EmptyState';
import { EqaImportModal } from './EqaImportModal';
import { EqaZMap } from './EqaZMap';
import { EqaAttentionLink, EqaAttentionPanel, useOverviewAttention } from './EqaAttentionPanel';
import { needsAction } from '../../../main/domain/eqa/schedule';
import { EqaWorkBar } from './EqaWorkBar';
import { EqaAdvanced } from './EqaAdvanced';
import { EqaRoundPanel } from './EqaRoundPanel';
import { EqaScopeControls, useEqaScope, type EqaNavigationContext, type EqaSelection } from './useEqaScope';
import { useEqaGrid, useEqaRevision } from './useEqaRead';
import { useEqaResultFilter, type EqaResultFilterValue } from './EqaResultFilter';
import { EqaResultInspector } from './EqaResultInspector';
import { EqaResultsSummary } from './EqaResultsSummary';
import { filterOverviewRows, overviewGrid, overviewSelection, overviewTotals } from './overview-model';

export function EqaOverview({ onOpen, onOpenSchedule, onOpenTest }: {
  onOpen: (id: string, resultId?: string, context?: EqaNavigationContext) => void; onOpenSchedule: () => void;
  onOpenTest: (testId: string, context?: EqaNavigationContext) => void;
}) {
  const { rounds, schedule, loaded, error, load } = useEqaStore(useShallow((s) => ({
    rounds: s.rounds, schedule: s.schedule, loaded: s.loaded, error: s.error, load: s.load,
  })));
  const scope = useEqaScope();
  const { year, programId, instrumentId } = scope;
  const revision = useEqaRevision();
  const grid = useEqaGrid(programId, year, instrumentId, revision);
  const attention = useOverviewAttention(scope, revision);
  // Đổi tên trong danh mục không làm tăng phiên bản của đợt ngoại kiểm.
  useStoreInvalidation(['tests', 'instruments'], undefined, () => {
    grid.retry();
    attention.retry();
  });
  const attentionRef = useRef<HTMLElement>(null);
  const user = useAuthStore((s) => s.user);
  const writable = canWrite(user?.role);
  const [importing, setImporting] = useState(false);
  const [advanced, setAdvanced] = useState<EqaSelection | null>(null);
  const closeAdvanced = useCallback(() => setAdvanced(null), []);
  const scopeKey = JSON.stringify([programId, year, instrumentId]);
  const [filter, setFilter] = useEqaResultFilter(scopeKey);
  const dueRows = schedule.filter(needsAction);
  const rows = useMemo(() => grid.data ?? [], [grid.data]);
  const totals = useMemo(() => overviewTotals(rows), [rows]);
  const matrix = useMemo(() => overviewGrid(rows, scope.rounds, instrumentId), [rows, scope.rounds, instrumentId]);
  const reportedRounds = useMemo(() => new Set(rows.flatMap(row => row.cells.map(cell => cell.round_id))).size, [rows]);
  const unavailable = !loaded || !!error || !!grid.error || grid.data === undefined;
  const filteredRows = useMemo(() => filterOverviewRows(rows, filter), [rows, filter]);
  const selected = unavailable ? undefined : overviewSelection(filteredRows, matrix.columns, scope.params);
  function changeFilter(value: EqaResultFilterValue) {
    setFilter(value);
    if (selected) scope.clearSelection();
  }
  const openScopedRound = (id: string, resultId?: string) => onOpen(id, resultId, scope.context);
  const overdue = dueRows.filter(r => r.status === 'overdue').length;

  return <div className="eqa-overview">
    {advanced && <EqaAdvanced programId={programId} year={year} selection={advanced} onSelect={setAdvanced} onClose={closeAdvanced} />}
    <div className="eqa-overview-head">
      <EqaScopeControls scope={scope} action={writable && <button type="button" className="btn" onClick={() => setImporting(true)}>Nhập báo cáo PDF</button>} />
      <EqaResultsSummary overview totals={totals} loading={!grid.data || !loaded} failed={!!grid.error || !!error}
        description={unavailable ? '' : `${reportedRounds} đợt · ${rows.length} xét nghiệm`}
        filter={filter} onFilter={changeFilter} />
      {loaded && !error && (programId || dueRows.length > 0) && <EqaWorkBar scope={scope} revision={revision} overdue={overdue} due={dueRows.length - overdue} onSchedule={onOpenSchedule} />}
    </div>
    <div className="eqa-review-workspace">
      <section className="panel eqa-zmap-panel" aria-label="Bảng tổng hợp z-score">
        <div className="panel-head table-title">
          <div className="eqa-zmap-heading">
            <h2>Bảng tổng hợp z-score</h2>
            {!unavailable && <EqaAttentionLink rows={attention.data}
              onClick={() => attentionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />}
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
            : <EqaZMap rounds={scope.rounds} matrix={matrix} visibleRows={filteredRows}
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
      {selected && !advanced && !importing && <EqaResultInspector selection={selected} onOpenRound={openScopedRound}
        onClose={scope.clearSelection} onOpenTest={() => onOpenTest(selected.testId, { ...scope.context, resultId: selected.resultId, roundId: selected.roundId })} />}
    </div>
    {loaded && !error && rounds.length > 0 && <EqaAttentionPanel panelRef={attentionRef} view={attention}
      onAnalyze={({ test_id, latest }) => onOpenTest(test_id, {
        ...scope.context, roundId: latest.round_id, resultId: latest.result_id,
      })} />}
    <EqaRoundPanel key={user?.id} userId={user?.id} scope={scope} revision={revision}
      onView={(id, machine) => onOpen(id, undefined, { year, programId, instrumentId: machine })} />
    {importing && <EqaImportModal onClose={() => setImporting(false)} onImported={(id, instrumentId) => {
      setImporting(false);
      onOpen(id, undefined, { instrumentId });
    }} />}
  </div>;
}
