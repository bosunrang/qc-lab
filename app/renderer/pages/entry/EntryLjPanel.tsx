// Biểu đồ Levey-Jennings theo từng cột (mức, lô song song, lô cũ đang mở) và
// bộ chọn khoảng xem. Bọc `memo`: vẽ lại canvas tốn kém, chỉ vẽ khi dữ liệu
// hoặc khoảng xem đổi.
import { memo, useMemo } from 'react';
import { eventsWithin } from '../../../main/domain/instrument-events';
import { RefreshNotice } from '../../components/LoadNotice';
import { useInstrumentEvents } from '../../lib/useInstrumentEvents';
import { observedStats } from '../../../main/domain/observed-stats';
import { QcChart, QcChartLegend } from '../../components/QcChart';
import { WestgardDateFilter } from '../westgard/WestgardDateFilter';
import { invalidWestgardRange, westgardRangeText, type WestgardDateRange, type WestgardDatePreset } from '../../lib/westgard-date-range';
import { formatQcValue } from './shared';
import type { DisplayColumn } from './columns';
import type { PreviousLotSeries } from '../../../shared/qc-api';

export const EntryLjPanel = memo(function EntryLjPanel({
  testId, displayColumns, levelCount, previousLotSeries, decimals,
  range, today, onChange, ready, error, onTogglePreviousLot,
}: {
  testId: string;
  displayColumns: DisplayColumn[];
  levelCount: number;
  previousLotSeries: PreviousLotSeries[];
  decimals: number;
  range: WestgardDateRange;
  today: string;
  onChange: (range: WestgardDateRange, preset?: WestgardDatePreset) => void;
  ready: boolean;
  error: boolean;
  onTogglePreviousLot: (level: number) => void;
}) {
  const valText = (val: number) => formatQcValue(val, decimals);
  const { events, error: eventError, reload: reloadEvents } = useInstrumentEvents(testId);
  const shownEvents = useMemo(() => events.filter((event) => displayColumns.some((column) => eventsWithin(column.chartPoints, [event]).length)), [events, displayColumns]);

  return (
    <div className="panel" data-entry-section="charts">
      <div className="lj-toolbar">
        <h2 className="panel-title">Biểu đồ Levey-Jennings</h2>
        <WestgardDateFilter entry range={range} today={today} onChange={onChange} />
      </div>
      {invalidWestgardRange(range) ? null : !ready ? (
        <div className="hint lj-range" role="status">{error ? 'Không tải được biểu đồ. Hãy thử lại ở đầu bảng nhập.' : 'Đang tải dữ liệu biểu đồ…'}</div>
      ) : <>
        <div className="hint lj-range">Khoảng xem: {westgardRangeText(range)} · {levelCount} mức QC</div>
        <RefreshNotice error={eventError} what="sự kiện máy trên biểu đồ" onRetry={() => { void reloadEvents(); }} />
        <div className="lj-stack">
          {displayColumns.map((column) => {
            const { chartPoints } = column;
            const accepted = chartPoints.filter((p) => p.accepted);
            const acceptedCount = accepted.length;
            const chartPointSummary = acceptedCount === chartPoints.length
              ? `${acceptedCount} điểm`
              : `${acceptedCount}/${chartPoints.length} dùng thống kê`;
            // Cờ chấp nhận do main tính cho cả lần chạy, dùng cùng tập với
            // số điểm thống kê ở tiêu đề.
            const hasPrevious = !column.parallel && previousLotSeries.some(series => series.level === column.level);
            const st = observedStats(accepted);
            return (
              <section className={`lj-mini${column.parallel ? ' lj-mini-parallel' : ''}`} key={column.key} aria-labelledby={`lj-chart-${column.key}`}>
                <div className="lj-mini-h">
                  <h3 id={`lj-chart-${column.key}`}>Mức {column.level} · {column.previous ? 'Lô cũ ' : 'Lô '}{column.lot}{column.parallel && <span className="qc-parallel-label">Song song</span>}<span className="lj-point-count">{chartPointSummary}</span></h3>
                  {hasPrevious ? (
                    <button type="button" className="btn ghost sm qc-old-lot-toggle" onClick={() => onTogglePreviousLot(column.level)}>
                      {column.previous ? 'Xem lô mới' : 'Xem lô cũ'}
                    </button>
                  ) : <span className="hint">{column.parallel ? 'Đang đánh giá' : column.applied === 'lab' ? 'Dải PXN' : 'Dải NSX'}</span>}
                </div>
                <div className="lj-qc-strip">
                  <div className="lj-qc-stat"><span className="k">Mean thực</span><span className="v">{st.mean != null ? st.mean.toFixed(decimals) : '—'}</span></div>
                  <div className="lj-qc-stat"><span className="k">SD thực</span><span className="v">{st.sd != null ? st.sd.toFixed(4) : '—'}</span></div>
                  <div className="lj-qc-stat"><span className="k">CV thực</span><span className="v">{st.cv != null ? st.cv.toFixed(2) + '%' : '—'}</span></div>
                  <div className="lj-qc-stat control"><span className="k">Mean mục tiêu</span><span className="v">{column.mean != null ? valText(column.mean) : '—'}</span></div>
                  <div className="lj-qc-stat control"><span className="k">SD mục tiêu</span><span className="v">{column.sd != null ? column.sd.toFixed(4) : '—'}</span></div>
                </div>
                <div className="chart-scroll">
                  <QcChart className="entryLJStack" mode="lj" mean={column.mean} sd={column.sd} lot={column.lot} responsiveHeight
                    decimals={decimals} height={300}
                    points={chartPoints} events={shownEvents} />
                </div>
              </section>
            );
          })}
        </div>
        <QcChartLegend events={shownEvents} />
      </>}
    </div>
  );
});
