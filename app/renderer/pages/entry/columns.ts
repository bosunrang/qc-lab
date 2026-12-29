import { qcZScore } from '../../../main/domain/westgard-engine';
import type { EntryWindow, QcLot, QcPointView, TestLevel } from '../../../shared/qc-api';
import type { QcChartPoint } from '../../components/QcChart';
import { entryVerdict } from '../../lib/entry-verdict';
import { lotNoOfLevel } from '../../lib/lot-label';
import type { WestgardDateRange } from '../../lib/westgard-date-range';

/** Cột nhập giữ cả tháng. Lô song song luôn đi sau lô chính của cùng mức. */
export function buildEntryColumns(levels: TestLevel[], lots: QcLot[], { current, parallelColumns }: EntryWindow) {
  return levels.flatMap(level => {
    const lot = lotNoOfLevel(levels, lots, level.level);
    const data = current[level.level];
    const main = {
      key: `main:${level.level}:${lot}`, level: level.level, lot, mean: level.mean, sd: level.sd,
      parallel: false, applied: level.applied, points: data?.points ?? [], cumulative: data?.cumulative,
    };
    const candidate = parallelColumns.find(item => item.level === level.level);
    if (!candidate) return [main];
    return [main, {
      key: `parallel:${candidate.transitionId}:${candidate.level}:${candidate.lot}`,
      level: candidate.level, lot: candidate.lot, mean: candidate.mean, sd: candidate.sd,
      parallel: true, applied: 'mfg' as const, points: candidate.points, cumulative: candidate.cumulative,
    }];
  });
}

export type EntryColumn = ReturnType<typeof buildEntryColumns>[number];
type Point = EntryColumn['points'][number] | QcPointView;

function chartPoint(point: Point, target: { mean: number | null; sd: number | null }): QcChartPoint {
  const verdict = entryVerdict(point);
  // Chỉ lô cũ cần dựng lại Z từ cặp Mean/SD đã chốt khi nhập điểm.
  const z = 'chartZ' in point ? point.chartZ ?? NaN
    : point.qc_mean != null && point.qc_sd != null && point.qc_sd > 0
      ? qcZScore(point.val, point.qc_mean, point.qc_sd)
      : target.mean != null && target.sd != null ? qcZScore(point.val, target.mean, target.sd) : NaN;
  return {
    date: point.date, runId: point.run_id, val: point.val, z, verdict,
    rules: verdict === 'none' ? [] : point.rules, accepted: verdict !== 'none' && point.accepted === true,
    runRejectedBy: point.runRejectedBy ?? [],
  };
}

/** Biểu đồ và bảng điểm dùng cùng lô, cùng khoảng ngày. Thống kê tích luỹ
 * đã được tính từ đầu lô ở tiến trình chính, không lọc lại theo trang. */
export function buildDisplayColumns(columns: EntryColumn[], previousLots: EntryWindow['previousLotSeries'],
  selection: Record<number, string>, { from, to }: WestgardDateRange) {
  return columns.map(column => {
    const previous = column.parallel ? undefined
      : previousLots.find(series => series.level === column.level && series.lotId === selection[column.level]);
    const source = previous ?? column;
    const points = source.points.filter(p => !p.voided && (!from || p.date >= from) && (!to || p.date <= to));
    return {
      ...column, previous: !!previous, key: previous ? `previous:${column.level}:${previous.lotId}` : column.key,
      lot: source.lot, mean: source.mean, sd: source.sd, cumulative: source.cumulative,
      points, chartPoints: points.map(point => chartPoint(point, source)),
    };
  });
}

export type DisplayColumn = ReturnType<typeof buildDisplayColumns>[number];
