// Mô hình trình bày chỉ tổng hợp xếp loại main đã trả về, không đánh giá lại z.
import type { EqaInstrumentGridRow, EqaRoundRow } from '../../../shared/qc-api';
import type { EqaSelection } from './useEqaScope';
import type { EqaResultFilterValue } from './EqaResultFilter';

/** Một dòng mỗi đợt, chỉ cộng số liệu của những máy còn trong bộ lọc danh sách. */
export function overviewRoundRows(rounds: readonly EqaRoundRow[], instrumentId: string) {
  return rounds.flatMap(round => {
    const machines = round.by_instrument.filter(i => !instrumentId || i.instrument_id === instrumentId);
    if (!machines.length) return [];
    const totals = { total: 0, ok: 0, warn: 0, rej: 0 };
    const dates = new Set<string>();
    for (const machine of machines) {
      totals.total += machine.total;
      totals.ok += machine.ok;
      totals.warn += machine.warn;
      totals.rej += machine.rej;
      dates.add(machine.report_date ?? '');
    }
    return [{ round, machines, totals, multipleDates: dates.size > 1 }];
  });
}

/** Chỉ lọc các đợt của năm và chương trình đang xem. Máy trong bảng
 * độc lập với máy trên bảng z-score, kể cả máy chưa có kết quả. */
export function overviewRoundList(rounds: readonly EqaRoundRow[], machines: readonly { id: string }[], params: URLSearchParams) {
  const showCancelled = params.get('roundCancelled') === '1';
  const options = showCancelled ? rounds : rounds.filter(r => r.status === 'open');
  const machineId = machines.find(m => m.id === params.get('roundMachine'))?.id ?? '';
  const selected = options.find(r => r.id === params.get('roundFilter'));
  const rows = overviewRoundRows(selected ? [selected] : options, machineId);
  // Khác với chưa chọn đợt, giá trị rỗng có nghĩa là đã thu gọn toàn bộ.
  const requested = params.get('roundOpen');
  const expanded = requested === '' ? '' : rows.find(r => r.round.id === requested)?.round.id ?? rows[0]?.round.id;
  return {
    rows, options, machineId, expanded, showCancelled,
    roundId: selected?.id ?? '', hasCancelled: rounds.some(r => r.status === 'cancelled'),
  };
}

export type RoundFilterKey = 'roundFilter' | 'roundMachine' | 'roundCancelled' | 'roundOpen' | 'clear';

export function updateRoundParams(current: URLSearchParams, rounds: readonly EqaRoundRow[], key: RoundFilterKey, value = '') {
  const next = new URLSearchParams(current);
  if (key === 'clear') {
    for (const name of ['roundFilter', 'roundMachine', 'roundOpen']) next.delete(name);
    return next;
  }
  if (value || key === 'roundOpen') next.set(key, value);
  else next.delete(key);
  if (key === 'roundFilter') next.delete('roundOpen');
  if (key === 'roundCancelled' && !value) {
    const cancelled = (id: string | null) => rounds.some(r => r.id === id && r.status === 'cancelled');
    if (cancelled(next.get('roundFilter'))) next.delete('roundFilter');
    if (cancelled(next.get('roundOpen'))) next.delete('roundOpen');
  }
  return next;
}

export function overviewTotals(rows: readonly EqaInstrumentGridRow[]) {
  const counts = { ok: 0, warn: 0, rej: 0 };
  for (const row of rows) {
    for (const cell of row.cells) counts[cell.class]++;
  }
  const total = counts.ok + counts.warn + counts.rej;
  return { ...counts, total, acceptPct: total ? 100 * counts.ok / total : null };
}

export function filterOverviewRows(rows: readonly EqaInstrumentGridRow[], filter: EqaResultFilterValue) {
  return filter === 'all' ? rows : rows.filter((row) => row.cells.some((cell) => filter === 'attention'
    ? cell.class === 'warn' || cell.class === 'rej' : cell.class === filter));
}

/** Chỉ mở chi tiết khi URL chỉ đúng một ô thuộc phạm vi hiện tại. */
export function overviewSelection(rows: readonly EqaInstrumentGridRow[], columns: ReturnType<typeof overviewGrid>['columns'], params: URLSearchParams): EqaSelection | undefined {
  const testId = params.get('assay');
  const roundId = params.get('round');
  if (!testId || !roundId) return undefined;
  const row = rows.find(item => item.test_id === testId);
  if (!row) return undefined;
  const point = params.get('point');
  const requested = params.get('sample') ?? '';
  const cell = row.cells.find(item => item.round_id === roundId && (point ? item.result_id === point : item.sample === requested));
  if (point && !cell) return undefined;
  const sample = cell?.sample ?? requested;
  // Chấp nhận ô thiếu trong cột mẫu có thật, kể cả khi bộ lọc ẩn dòng có kết quả.
  if (!columns.some(c => c.round.id === roundId && c.sample === sample)) return undefined;
  return { testId, roundId, resultId: cell?.result_id, sample };
}

type Cell = EqaInstrumentGridRow['cells'][number];
export const MIN_SPARK_EXTENT = 3.5;
export type EqaGridSamples = Map<string, Map<string, Cell>>;

/** Bảng và đường z tra cùng một ô theo xét nghiệm, mẫu và đợt.
 * Dựng cột và thang đo từ toàn bộ dữ liệu để giữ nguyên khi lọc. */
export function overviewGrid(rows: readonly EqaInstrumentGridRow[], rounds: readonly EqaRoundRow[], instrumentId: string) {
  const byTest = new Map<string, EqaGridSamples>();
  const samplesByRound = new Map<string, Set<string>>();
  let extent = MIN_SPARK_EXTENT;
  for (const row of rows) {
    const samples: EqaGridSamples = new Map();
    byTest.set(row.test_id, samples);
    for (const cell of row.cells) {
      const cells = samples.get(cell.sample) ?? new Map<string, Cell>();
      if (!cells.has(cell.round_id)) cells.set(cell.round_id, cell);
      samples.set(cell.sample, cells);
      const names = samplesByRound.get(cell.round_id) ?? new Set<string>();
      names.add(cell.sample);
      samplesByRound.set(cell.round_id, names);
      if (Number.isFinite(cell.z)) extent = Math.max(extent, Math.abs(cell.z));
    }
  }
  const collator = new Intl.Collator('vi', { numeric: true });
  const columns = rounds.flatMap(round => {
    const samples = Array.from(samplesByRound.get(round.id) ?? ['']).sort(collator.compare);
    const date = round.by_instrument.find(i => i.instrument_id === instrumentId)?.report_date;
    return samples.map(sample => ({ round, sample, date, multi: samples.length > 1 }));
  });
  return { byTest, columns, extent };
}

/** Mỗi đợt tối đa một điểm. Đợt trống ngắt đường, không nội suy. */
export function sparkPath(cells: ReadonlyMap<string, Cell>, rounds: readonly EqaRoundRow[], extent: number) {
  let connected = false;
  let path = '';
  const points = rounds.flatMap((round, index) => {
    const cell = cells.get(round.id);
    if (!cell || !Number.isFinite(cell.z)) { connected = false; return []; }
    const x = rounds.length > 1 ? 6 + 100 * index / (rounds.length - 1) : 56;
    const y = 20 - 16 * cell.z / extent;
    path += `${connected ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)} `;
    connected = true;
    return [{ ...cell, x, y }];
  });
  return { path, points };
}

export function overviewSparkline(samples: EqaGridSamples, rounds: readonly EqaRoundRow[], extent: number) {
  return Array.from(samples, ([sample, cells]) => ({ sample, ...sparkPath(cells, rounds, extent) }));
}

// Vẽ đường trước, rồi vẽ các điểm theo mức độ để mẫu sau không che điểm loại.
// Điểm phía dưới được mở rộng thành vành màu, vẫn giữ nguyên tâm của mẫu.
export function overviewSparkMarkers(lines: ReturnType<typeof overviewSparkline>) {
  const rank = { ok: 0, warn: 1, rej: 2 };
  const points = lines.flatMap(line => line.points).sort((a, b) =>
    rank[a.class] - rank[b.class] || a.result_id.localeCompare(b.result_id));
  // Duyệt từ trên xuống để chỉ đối chiếu với điểm che phía trên cùng đợt.
  const above = new Map<string, number[]>();
  const markers = [];
  for (let i = points.length - 1; i >= 0; i--) {
    const point = points[i];
    const ys = above.get(point.round_id) ?? [];
    const covered = ys.some(y => Math.abs(y - point.y) < 3);
    markers.push({ ...point, covered, radius: covered ? 4.4 : point.class === 'ok' ? 1.8 : 2.7 });
    ys.push(point.y);
    above.set(point.round_id, ys);
  }
  return markers.reverse();
}
