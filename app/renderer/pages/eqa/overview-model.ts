// Mô hình trình bày chỉ tổng hợp xếp loại main đã trả về, không đánh giá lại z.
import type { EqaInstrumentGridRow, EqaRoundRow } from '../../../shared/qc-api';
import type { EqaSelection } from './useEqaScope';
import type { EqaResultFilterValue } from './EqaResultFilter';

/** Mỗi dòng là một máy trong đợt; bộ lọc trống giữ tất cả máy riêng biệt. */
export function overviewRoundRows(rounds: readonly EqaRoundRow[], year: number, programId: string, instrumentId: string) {
  return rounds.filter((round) => round.year === year && round.program_id === programId).flatMap((round) =>
    round.by_instrument.filter((item) => !instrumentId || item.instrument_id === instrumentId).map((instrument) => ({ round, instrument })));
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
export function overviewSelection(rows: readonly EqaInstrumentGridRow[], rounds: readonly EqaRoundRow[], params: URLSearchParams): EqaSelection | undefined {
  const row = rows.find((item) => item.test_id === params.get('assay'));
  const roundId = params.get('round');
  if (!row || !rounds.some((round) => round.id === roundId)) return undefined;
  const point = params.get('point');
  const cell = row.cells.find((item) => item.result_id === point && item.round_id === roundId);
  if (point && !cell) return undefined;
  return { testId: row.test_id, roundId: roundId!, resultId: cell?.result_id, sample: cell?.sample ?? params.get('sample') ?? '' };
}

type Cell = EqaInstrumentGridRow['cells'][number];
export type EqaGridSamples = Map<string, Map<string, Cell>>;

/** Bảng và đường z tra cùng một ô theo xét nghiệm, mẫu và đợt.
 * Dựng cột và thang đo từ toàn bộ dữ liệu để giữ nguyên khi lọc. */
export function overviewGrid(rows: readonly EqaInstrumentGridRow[], rounds: readonly EqaRoundRow[], instrumentId: string) {
  const byTest = new Map<string, EqaGridSamples>();
  const samplesByRound = new Map<string, Set<string>>();
  let extent = 3.5;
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

/** Mỗi mẫu một đường riêng; thiếu một đợt thì ngắt đường, không lấp dữ liệu. */
export function overviewSparkline(samples: EqaGridSamples, rounds: readonly EqaRoundRow[], extent: number) {
  return Array.from(samples, ([sample, cells]) => {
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
    return { sample, path, points };
  });
}

// Vẽ đường trước, rồi vẽ các điểm theo mức độ để mẫu sau không che điểm loại.
// Điểm phía dưới được mở rộng thành vành màu, vẫn giữ nguyên tâm của mẫu.
export function overviewSparkMarkers(lines: ReturnType<typeof overviewSparkline>) {
  const rank = { ok: 0, warn: 1, rej: 2 };
  const points = lines.flatMap(line => line.points).sort((a, b) =>
    rank[a.class] - rank[b.class] || a.result_id.localeCompare(b.result_id));
  return points.map((point, i) => {
    const covered = points.some((other, j) => j > i && other.round_id === point.round_id && Math.abs(other.y - point.y) < 3);
    return { ...point, covered, radius: covered ? 4.4 : point.class === 'ok' ? 1.8 : 2.7 };
  });
}
