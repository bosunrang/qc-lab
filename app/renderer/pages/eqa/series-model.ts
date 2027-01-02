// Phạm vi hiển thị không làm thay đổi tín hiệu đã tính trên lịch sử chương trình.
import type { EqaClassView, EqaInstrumentGridRow, EqaRoundRow, EqaSeriesView } from '../../../shared/qc-api';
import { normalizeSearchText } from '../../lib/search-options';
import { MIN_SPARK_EXTENT, sparkPath } from './overview-model';

export type SeriesPoint = EqaSeriesView['points'][number];
export type SeriesScope = { year: number; programId: string; instrumentId: string };
const severity = { ok: 0, warn: 1, rej: 2 };
const sampleOrder = new Intl.Collator('vi', { numeric: true });

/** Cùng quy tắc chọn mẫu đại diện cho đường thu nhỏ và điểm mặc định. */
function representative<T extends { class: EqaClassView; z: number; sample: string; result_id: string }>(prior: T | undefined, next: T): T {
  if (!prior) return next;
  // Lưới máy và chuỗi có thể trả về M10, M2 theo thứ tự khác nhau.
  const order = severity[next.class] - severity[prior.class] || Math.abs(next.z) - Math.abs(prior.z)
    || sampleOrder.compare(prior.sample, next.sample) || prior.result_id.localeCompare(next.result_id);
  return order > 0 ? next : prior;
}

// Đại diện từng đợt theo cùng thứ tự ưu tiên với điểm mặc định của biểu đồ.
// Không nối hai mẫu khác nhau trong một đợt hoặc nối qua đợt thiếu dữ liệu.
export function assayTrends(rows: EqaInstrumentGridRow[], rounds: EqaRoundRow[]) {
  let extent = MIN_SPARK_EXTENT;
  for (const row of rows) {
    for (const { z } of row.cells) if (Number.isFinite(z)) extent = Math.max(extent, Math.abs(z));
  }
  return rows.map(row => {
    const cells = new Map<string, EqaInstrumentGridRow['cells'][number]>();
    for (const cell of row.cells) {
      cells.set(cell.round_id, representative(cells.get(cell.round_id), cell));
    }
    const line = sparkPath(cells, rounds, extent);
    return { row, line, latest: line.points.at(-1), searchText: normalizeSearchText(`${row.test_name} ${row.unit}`) };
  });
}

/** Chỉ bổ sung phần còn thiếu của liên kết cũ. Năm và chương trình phải
 * lấy từ cùng một kết quả phù hợp với các tham số đã có. */
export function resolveSeriesScope(view: EqaSeriesView | null | undefined, params: URLSearchParams, fallback: SeriesScope): SeriesScope {
  const rawYear = params.get('year') ?? '';
  const year = /^[1-9]\d{3}$/.test(rawYear) ? Number(rawYear) : undefined;
  const programId = params.get('program');
  const machine = params.get('machine');
  // Chưa có dữ liệu để suy ra phạm vi thì không tải lưới của máy mặc định.
  if (view === undefined && !(year && programId && machine)) {
    return { year: year ?? fallback.year, programId: programId || '', instrumentId: '' };
  }
  const instrumentId = machine || view?.instrument_id || fallback.instrumentId;
  if (year && programId) return { year, programId, instrumentId };

  const round = params.get('round');
  const point = params.get('point');
  const candidates = view?.instrument_id === instrumentId ? view.points.filter(p =>
    (!year || p.year === year) && (!programId || p.program_id === programId)) : [];
  const linked = point ? candidates.find(p => p.result_id === point) : undefined;
  const linkedRound = round ? candidates.find(p => p.round_id === round) : undefined;
  const source = linked ?? linkedRound ?? candidates.at(-1);
  return { year: year ?? source?.year ?? fallback.year, programId: programId || source?.program_id || fallback.programId, instrumentId };
}

export function seriesWindow(view: EqaSeriesView | null | undefined, { year, programId, instrumentId }: SeriesScope) {
  const sameMachine = !!view && view.instrument_id === instrumentId;
  const program = sameMachine ? view.programs.find(p => p.program_id === programId) : undefined;
  const points = sameMachine ? view.points.filter(p => p.program_id === programId && p.year === year) : [];
  const last = points.at(-1);
  const latest = points.filter(p => p.round_id === last?.round_id);
  return {
    sameMachine, program, points, newestFirst: [...points].reverse(),
    roundCount: new Set(points.map(p => p.round_id)).size,
    last, defaultPoint: latest.reduce<SeriesPoint | undefined>(representative, undefined),
    signals: [...new Set(latest.flatMap(p => p.signals))],
    unsuccessful: latest.some(p => p.unsuccessful),
  };
}

/** Phân biệt mẫu không còn trong phạm vi với mẫu chỉ tạm bị ẩn bởi bộ lọc.
 * Không cho mở đợt khác thay thế khi đường dẫn không còn đúng. */
export function seriesSelection(series: ReturnType<typeof seriesWindow>, params: URLSearchParams, visible: readonly { row: SeriesPoint }[]) {
  const point = params.get('point');
  const round = params.get('round');
  const sample = params.get('sample');
  let requested = series.defaultPoint;
  if (point) {
    requested = series.points.find(p => p.result_id === point && (!round || p.round_id === round));
  } else if (round) {
    requested = series.points.filter(p => p.round_id === round && (sample === null || p.sample === sample))
      .reduce<SeriesPoint | undefined>(representative, undefined);
  }
  if (!requested) return { missing: !!(point || round), selected: undefined };
  const match = visible.find(({ row }) => row.result_id === requested.result_id);
  return { missing: false, selected: (match ?? visible[0])?.row };
}
