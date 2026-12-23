import assert from 'node:assert/strict';
import test from 'node:test';
import { aroundEvent, assaySeries, biasStats, pairedMachines, repeatedAlerts, resolveAssay } from '../renderer/pages/eqa/advanced-model.ts';

const scope = { program_id: 'p', year: 2026 };
const tests = ['a', 'b', 'c', 'd'].map(id => ({ id, analyte_id: id === 'c' ? 'other' : 'common' }));
const row = (id, sample, pct, cls = 'ok', unit = 'mmol/L') => ({
  test_id: id, instrument_id: id, instrument_name: id, test_name: 'Glucose', sample, pct, class: cls, unit,
});
function round(no, results) {
  return { round: { ...scope, id: 'r' + no, round_no: no }, instruments: tests.map(t => ({ instrument_id: t.id })), results };
}
const schedule = (round_no, run_date, machine) => ({ ...scope, round_no, run_date, instruments: machine ? [{ instrument_id: machine }] : [] });

test('chỉ ghép đúng danh mục, đơn vị, đợt, mẫu duy nhất và có phần trăm lệch trên cả hai máy', () => {
  const series = assaySeries({ rounds: [
    round(1, [row('a', 'M1', 2), row('a', 'M2', 3), row('b', 'm1', -1), row('b', 'M2', null), row('c', 'M1', 4), row('d', 'M1', 2, 'ok', 'mg/dL')]),
    round(2, [row('a', 'M1', 5), row('b', 'M2', 6), row('a', '', 2), row('b', '', 3)]),
    round(3, [row('a', 'M1', 2), row('a', 'm1', 8), row('b', 'M1', 10)]),
  ] }, tests, []);
  const pairs = pairedMachines(series[0], series);
  assert.equal(pairs.length, 1);
  assert.deepEqual([pairs[0].other.testId, pairs[0].left.mean, pairs[0].right.mean, pairs[0].left.count], ['b', 2, -1, 1]);
  assert.deepEqual(pairs[0].details.map(d => d.reason), [
    '', 'Thiếu độ lệch', 'Thiếu mã mẫu', 'Thiếu mã mẫu', 'Chỉ có trên một máy', 'Chỉ có trên một máy', 'Trùng mã mẫu',
  ]);
  assert.equal(pairs[0].details.flatMap(d => d.left).length, 6);
  assert.equal(pairs[0].details.flatMap(d => d.right).length, 5);
  assert.equal(biasStats([]).mean, null);
});

test('thứ tự mẫu theo số, chọn đúng đơn vị và không thay kết quả đã mất bằng kết quả khác', () => {
  const series = assaySeries({ rounds: [
    round(1, [{ ...row('a', 'A', 1, 'warn'), id: 'first' }]),
    round(2, [row('a', 'M10', 2), row('a', 'M2', 1, 'rej')]),
    round(3, [{ ...row('a', 'B', 1, 'ok', 'mg/dL'), id: 'last' }]),
  ] }, tests, []);
  const selection = { testId: 'a', roundId: '' };
  assert.equal(resolveAssay(series, selection).sample.row.id, 'last');
  assert.equal(resolveAssay(series, { ...selection, resultId: 'first' }).item.unit, 'mmol/L');
  assert.equal(resolveAssay(series, { ...selection, resultId: 'removed' }), undefined);
  assert.equal(resolveAssay(series, { ...selection, roundId: 'r2', sample: 'missing' }), undefined);
  const [alert] = repeatedAlerts(series);
  assert.deepEqual(alert.item.samples.map(s => s.row.sample), ['A', 'M2', 'M10']);
  assert.equal(alert.latest.row.sample, 'M2');
});

test('ngày chạy mẫu chỉ lấy đúng chương trình và năm, lịch riêng chưa rõ ngày không mượn ngày chung', () => {
  const report = { rounds: [round(1, [row('a', 'M', 1), row('b', 'M', 1), row('c', 'M', 1)])] };
  const series = assaySeries(report, tests, [
    schedule(1, '2026-02-01'), schedule(1, '', 'a'),
    schedule(1, '2026-03-01', 'b'), schedule(1, '2026-03-02', 'b'),
    { ...schedule(1, '2025-01-01', 'c'), year: 2025 },
    { ...schedule(1, '2026-03-01', 'c'), program_id: 'khác' },
  ]);
  assert.deepEqual(series.map(item => [item.testId, item.samples[0].day]), [['a', ''], ['b', ''], ['c', '2026-02-01']]);
});

test('mốc hiệu chuẩn tách ngày chạy của máy, bỏ ngày trùng và lịch mơ hồ, đếm cảnh báo theo đợt', () => {
  const series = assaySeries({ rounds: [
    round(1, [row('a', 'A', -2, 'warn'), row('a', 'B', 4, 'rej'), row('b', 'A', 1, 'warn'), row('b', 'B', 1, 'warn')]),
    round(2, [row('a', 'A', 1, 'warn')]), round(3, [row('a', 'A', null)]), round(4, [row('a', 'A', 1)]),
    round(5, [row('a', 'A', 2)]),
  ] }, tests, [schedule(1, '2026-01-01', 'a'), schedule(1, '2026-05-01'), schedule(2, '2026-02-01'),
    schedule(3, '2026-03-01'), schedule(4, '2026-02-11', 'b'), schedule(5, '2026-05-01', 'a'), schedule(5, '2026-05-02', 'a')]);
  const diff = aroundEvent(series[0], '2026-02-01');
  assert.deepEqual(diff.before, { count: 2, valid: 2, mean: 1, absolute: 3, warn: 1, rej: 1 });
  assert.deepEqual([diff.missing, diff.sameDay, diff.after.count, diff.after.valid, diff.after.absolute], [2, 1, 1, 0, null]);
  assert.deepEqual(repeatedAlerts(series).map(a => [a.item.testId, a.alerts, a.warn, a.rej]), [['a', 2, 2, 1]]);
});
