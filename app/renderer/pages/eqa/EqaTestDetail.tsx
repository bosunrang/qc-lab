import { useCallback, useMemo, useState } from 'react';
import { useEqaStore } from '../../store/eqa-store';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { EmptyState } from '../../components/EmptyState';
import type { EqaSeriesView } from '../../../shared/qc-api';
import { EqaAssayList } from './EqaAssayList';
import { EqaSeriesResults } from './EqaSeriesResults';
import { roundLabel, TrendTags } from './shared';
import { resolveSeriesScope, seriesSelection, seriesWindow, type SeriesPoint } from './series-model';
import { EqaSeriesChart } from './EqaSeriesChart';
import { filterEqaResults, useEqaResultFilter } from './EqaResultFilter';
import { eqaAcceptanceRate } from './annual-model';
import { useEqaScope, type EqaNavigationContext } from './useEqaScope';
import { useEqaRead, useEqaRevision } from './useEqaRead';

export function EqaTestDetail({ testId, onBack, onOpenTest, onOpenRound }: {
  testId: string; onBack: () => void;
  onOpenTest: (id: string, context?: EqaNavigationContext, replace?: boolean) => void;
  onOpenRound: (id: string, resultId?: string, context?: EqaNavigationContext) => void;
}) {
  const readSeries = useEqaStore(s => s.series);
  const revision = useEqaRevision();
  const [refresh, setRefresh] = useState(0);
  const invalidate = useCallback(() => setRefresh((n) => n + 1), []);
  useStoreInvalidation(['eqa_rounds', 'tests', 'instruments', 'tea_refs'], undefined, invalidate);
  const version = `${revision}:${refresh}`;
  const read = useCallback(() => readSeries(testId), [readSeries, testId]);
  const result = useEqaRead(`${testId}:${version}`, read);
  const view = result.data;
  const scope = useEqaScope(view?.instrument_id);
  const context = resolveSeriesScope(result.error ? null : view, scope.params, scope);
  const { year, programId, instrumentId } = context;
  const [mode, setMode] = useState<'z' | 'pct'>('z');
  const [filter, setFilter] = useEqaResultFilter(JSON.stringify([testId, programId, year, instrumentId]));
  const series = useMemo(() => seriesWindow(view, { year, programId, instrumentId }), [view, year, programId, instrumentId]);
  const { points, newestFirst } = series;
  const filtered = useMemo(() => filterEqaResults(newestFirst, filter), [newestFirst, filter]);
  const { totals } = filtered;
  const { selected, missing } = seriesSelection(series, scope.params, filtered.results);

  function selectPoint(point: SeriesPoint) {
    if (filter !== 'all' && !filtered.results.some(({ row }) => row.result_id === point.result_id)) setFilter('all');
    scope.select({ testId, roundId: point.round_id, resultId: point.result_id, sample: point.sample }, context);
  }

  return <EqaAssayList testId={testId} scope={context} revision={version} onBack={onBack}
    pendingScope={!instrumentId && !result.error && view === undefined}
    onChange={id => onOpenTest(id, context, true)}>
    {result.error ? <section className="panel">
      <EmptyState title="Không tải được chuỗi ngoại kiểm"
        action={<button className="btn ghost sm" onClick={result.retry}>Thử lại</button>}>{result.error}</EmptyState>
    </section> : view === undefined ? <section className="panel">
      <EmptyState title="Đang tải chuỗi ngoại kiểm…" />
    </section> : view === null || !series.sameMachine ? <section className="panel">
      <EmptyState title="Không tìm thấy xét nghiệm trên máy đã chọn" />
    </section> : <>
      <section className="panel eqa-series-chart-panel" aria-label="Biểu đồ phân tích xét nghiệm">
        <div className="panel-head">
          <div className="eqa-series-intro">
            <div className="eqa-series-chart-heading">
              <h2>Diễn biến {view.test_name}</h2>
              <span className="eqa-series-counts" title={`${series.roundCount} đợt · ${points.length} mẫu`}>
                Chấp nhận {totals.total ? `${totals.ok}/${totals.total} (${eqaAcceptanceRate(totals.ok, totals.total)})` : '—'}
              </span>
            </div>
            <span className="eqa-series-context">{view.instrument_name}</span>
          </div>
          <div className="dayseg" role="group" aria-label="Chỉ số biểu đồ">
            <button type="button" className={mode === 'z' ? 'on' : ''} aria-pressed={mode === 'z'} onClick={() => setMode('z')}>z-score</button>
            <button type="button" className={mode === 'pct' ? 'on' : ''} aria-pressed={mode === 'pct'} onClick={() => setMode('pct')}>% lệch / TEa</button>
          </div>
        </div>
        <div className="eqa-section-body">
          {missing && <span role="status">Mẫu đã chọn không có trong phạm vi hiện tại.</span>}
          <EqaSeriesChart compact points={points} selectedId={selected?.result_id} onSelect={selectPoint} mode={mode} config={view.config}>
            <SeriesCaption view={view} series={series} year={year} mode={mode} />
          </EqaSeriesChart>
        </div>
      </section>
      <EqaSeriesResults points={points} filtered={filtered} selected={selected} mode={mode}
        filter={filter} onFilter={setFilter} onSelect={selectPoint}
        onOpen={p => onOpenRound(p.round_id, p.result_id, context)} />
    </>}
  </EqaAssayList>;
}

function SeriesCaption({ view, series, year, mode }: {
  view: EqaSeriesView; series: ReturnType<typeof seriesWindow>; year: number; mode: 'z' | 'pct';
}) {
  const { program, last, signals, unsuccessful } = series;
  const hasSignals = signals.length > 0 || unsuccessful;
  return <>
    <div className="eqa-series-latest">
      {program && !program.enough && <span className="tag none" title={`Cần ít nhất ${view.min_points} đợt để kết luận về xu hướng. Tín hiệu |z| ≥ ${view.config.z_reject} và không thành công vẫn có hiệu lực.`}>Chưa đủ đợt đánh giá xu hướng · {program.rounds}/{view.min_points}</span>}
      {last && (program?.enough || hasSignals) && <>
        <span title={roundLabel(last)}>{last.round} · </span>
        {hasSignals ? <TrendTags signals={signals} unsuccessful={unsuccessful} /> : <span>Không có tín hiệu chuỗi</span>}
      </>}
    </div>
    <details className="eqa-details eqa-series-basis">
      <summary aria-label="Căn cứ đánh giá chuỗi"><svg className="btn-ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15" /></svg>Căn cứ đánh giá</summary>
      <p className="eqa-note">{mode === 'z' ? `Cảnh báo khi |z| > ${view.config.z_warn}, không chấp nhận khi |z| ≥ ${view.config.z_reject}` : 'Nét đứt biểu thị ±TEa của PXN tại từng mẫu. Điểm xám chưa có đối chiếu TEa'}
        {' · '}Đang xem năm {year}. Tín hiệu chuỗi tính trên toàn bộ {program?.rounds ?? 0} đợt của chương trình.
        {' '}Ngưỡng điểm J {view.j_limit}.
      </p>
    </details>
  </>;
}
