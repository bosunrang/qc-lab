import type { EqaReportView, EqaResultRow, EqaRoundView, EqaScheduleRow, Test } from '../../../shared/qc-api';
import type { EqaSelection } from './useEqaScope';

interface Observation {
  view: EqaRoundView;
  row: EqaResultRow;
  day: string;
}

export interface AssaySeries {
  key: string;
  testId: string;
  analyte: string;
  name: string;
  machine: string;
  machineId: string;
  unit: string;
  samples: Observation[];
}

function roundKey(row: Pick<EqaScheduleRow, 'program_id' | 'year' | 'round_no'>) {
  return JSON.stringify([row.program_id, row.year, row.round_no]);
}

/** Ưu tiên lịch riêng của máy. Ngày trống hoặc mâu thuẫn vẫn là chưa xác định,
 * không lấy ngày từ lịch chung để thay thế. */
function indexRunDays(schedule: readonly EqaScheduleRow[]) {
  const byRound = new Map<string, Map<string, string>>();
  for (const row of schedule) {
    const key = roundKey(row);
    const days = byRound.get(key) ?? new Map<string, string>();
    const machines = row.instruments.length ? row.instruments.map(m => m.instrument_id) : [''];
    for (const id of machines) {
      const previous = days.get(id);
      days.set(id, previous === undefined || previous === row.run_date ? row.run_date : '');
    }
    byRound.set(key, days);
  }
  return byRound;
}

export function assaySeries(report: EqaReportView, tests: Test[], schedule: EqaScheduleRow[]) {
  const analytes = new Map(tests.map(t => [t.id, t.analyte_id]));
  const runDays = indexRunDays(schedule);
  const series = new Map<string, AssaySeries>();
  for (const view of report.rounds) {
    const days = runDays.get(roundKey(view.round));
    for (const row of view.results) {
      const unit = row.unit.trim();
      const key = JSON.stringify([row.test_id, unit]);
      const item: AssaySeries = series.get(key) ?? { key, unit, testId: row.test_id, name: row.test_name,
        machine: row.instrument_name, machineId: row.instrument_id, analyte: analytes.get(row.test_id) || '', samples: [] };
      item.samples.push({ view, row, day: days?.get(row.instrument_id) ?? days?.get('') ?? '' });
      series.set(key, item);
    }
  }
  const collator = new Intl.Collator('vi', { numeric: true });
  for (const item of series.values()) {
    item.samples.sort((a, b) => a.view.round.round_no - b.view.round.round_no || collator.compare(a.row.sample, b.row.sample));
  }
  return [...series.values()].sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.machine, b.machine));
}

export function resolveAssay(series: AssaySeries[], selection: EqaSelection) {
  const candidates = series.filter(s => s.testId === selection.testId);
  // Không thay mẫu đã chọn bằng mẫu mới nhất nếu kết quả vừa bị huỷ hoặc nhập lại.
  if (selection.resultId || selection.roundId) {
    for (const item of candidates) {
      const sample = item.samples.find(p => selection.resultId ? p.row.id === selection.resultId
        : p.view.round.id === selection.roundId && p.row.sample === selection.sample);
      if (sample) return { item, sample };
    }
    return;
  }
  const item = candidates.sort((a, b) => b.samples.at(-1)!.view.round.round_no - a.samples.at(-1)!.view.round.round_no)[0];
  if (item) return { item, sample: item.samples.at(-1)! };
}

export function biasStats(samples: Observation[]) {
  const valid = samples.flatMap(({ row }) => row.pct !== null && Number.isFinite(row.pct) ? [row.pct] : []);
  const mean = (abs: boolean) => valid.length ? valid.reduce((sum, n) => sum + (abs ? Math.abs(n) : n) / valid.length, 0) : null;
  return { count: samples.length, valid: valid.length, mean: mean(false), absolute: mean(true),
    warn: samples.filter(s => s.row.class === 'warn').length, rej: samples.filter(s => s.row.class === 'rej').length };
}

export function aroundEvent(item: AssaySeries, day: string) {
  const dated = item.samples.filter(s => s.day);
  return {
    missing: item.samples.length - dated.length, sameDay: dated.filter(s => s.day === day).length,
    before: biasStats(dated.filter(s => s.day < day)), after: biasStats(dated.filter(s => s.day > day)),
  };
}

interface SampleGroup {
  round: EqaRoundView['round'];
  code: string;
  left: Observation[];
  right: Observation[];
}

export function pairedMachines(item: AssaySeries, series: AssaySeries[]) {
  if (!item.analyte || !item.unit) return [];
  return series.filter(s => s.machineId !== item.machineId && s.analyte === item.analyte && s.unit === item.unit).map(other => {
    const groups = new Map<string, SampleGroup>();
    for (const [side, source] of [['left', item], ['right', other]] as const) {
      for (const sample of source.samples) {
        const round = sample.view.round;
        const code = sample.row.sample.trim();
        // Mẫu trống mã chỉ hiện ở phía máy tương ứng, không ghép theo số thứ tự dòng.
        const key = JSON.stringify([round.id, code.toUpperCase(), code ? '' : side]);
        const group: SampleGroup = groups.get(key) ?? { round, code, left: [], right: [] };
        group[side].push(sample);
        groups.set(key, group);
      }
    }
    const left: Observation[] = [], right: Observation[] = [];
    const details = [...groups.values()].sort((a, b) => a.round.round_no - b.round.round_no
      || a.code.localeCompare(b.code, 'vi', { numeric: true })).map(group => {
      const [a] = group.left, [b] = group.right;
      const reason = !group.code ? 'Thiếu mã mẫu'
        : group.left.length > 1 || group.right.length > 1 ? 'Trùng mã mẫu'
        : !a || !b ? 'Chỉ có trên một máy'
        : !Number.isFinite(a.row.pct) || !Number.isFinite(b.row.pct) ? 'Thiếu độ lệch' : '';
      if (!reason) { left.push(a); right.push(b); }
      return { ...group, reason };
    });
    return { other, left: biasStats(left), right: biasStats(right), details };
  });
}

export function repeatedAlerts(series: AssaySeries[]) {
  return series.map(item => {
    const count = (keep: (row: EqaResultRow) => boolean) =>
      new Set(item.samples.filter(s => keep(s.row)).map(s => s.view.round.id)).size;
    const flagged = item.samples.filter(s => s.row.class !== 'ok');
    return { item, latest: flagged.at(-1), rounds: count(() => true), alerts: new Set(flagged.map(s => s.view.round.id)).size,
      warn: count(row => row.class === 'warn'), rej: count(row => row.class === 'rej') };
  }).filter(a => a.alerts >= 2).sort((a, b) => b.alerts - a.alerts || b.rej - a.rej);
}
