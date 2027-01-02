// Chuỗi xét nghiệm phải theo đúng phạm vi dù mở từ Tổng quan hay từ một mẫu trong đợt.
import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let server;
let model;
before(async () => {
  server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)),
    logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] } });
  model = await server.ssrLoadModule('/pages/eqa/series-model.ts');
});
after(async () => { await server?.close(); });

const scope = { year: 2026, programId: 'p', instrumentId: 'm' };
function point(id, round, extra = {}) {
  return { result_id: id, round_id: round, sample: id, year: 2026, program_id: 'p',
    class: 'ok', z: 0.5, signals: [], unsuccessful: false, ...extra };
}
const view = {
  instrument_id: 'm',
  programs: [{ program_id: 'p', rounds: 8, enough: true }],
  points: [
    point('old', 'prior', { year: 2025 }), point('a', 'first'),
    point('b', 'last', { class: 'warn', z: 2.3, signals: ['six_same_side'] }),
    point('c', 'last', { class: 'warn', z: -2.7, signals: ['six_same_side'], unsuccessful: true }),
    point('d', 'last', { z: 0.4 }),
    point('other', 'different', { year: 2027, program_id: 'q' }),
  ],
};
const params = values => new URLSearchParams(values);

test('Liên kết cũ lấy năm từ đúng chương trình, đợt hoặc mẫu khi thiếu phạm vi', () => {
  const resolve = values => model.resolveSeriesScope(view, params(values), { year: 2027, programId: 'q', instrumentId: 'm2' });
  assert.equal(model.resolveSeriesScope(undefined, params({ program: 'p' }), scope).instrumentId, '');
  assert.deepEqual(resolve({ program: 'p' }), scope);
  assert.deepEqual(resolve({ round: 'first' }), scope);
  assert.deepEqual(resolve({ point: 'old' }), { ...scope, year: 2025 });
  assert.deepEqual(resolve({ year: '2026', point: 'other' }), scope);
  assert.deepEqual(resolve({ year: '2026.2', program: 'p' }), scope);
  assert.deepEqual(resolve({ year: '2024', program: 'p', machine: 'new' }), { ...scope, year: 2024, instrumentId: 'new' });
});

test('Cùng phạm vi cho tỷ lệ, bảng và biểu đồ, giữ nguyên tín hiệu cả chương trình', () => {
  const series = model.seriesWindow(view, scope);
  assert.deepEqual(series.points.map(p => p.result_id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(series.newestFirst.map(p => p.result_id), ['d', 'c', 'b', 'a']);
  assert.equal(series.roundCount, 2);
  assert.equal(series.program.rounds, 8);
  assert.deepEqual(series.signals, ['six_same_side']);
  assert.equal(series.unsuccessful, true);
  assert.equal(series.defaultPoint.result_id, 'c');
  for (const change of [{ year: 2024 }, { instrumentId: 'm2' }, { programId: 'q' }]) {
    const empty = model.seriesWindow(view, { ...scope, ...change });
    assert.deepEqual(empty.points, []);
    assert.equal(empty.defaultPoint, undefined);
  }
});

test('Chọn đúng đợt và mẫu, không thay mẫu đã mất hoặc ghép nhầm đợt', () => {
  const series = model.seriesWindow(view, scope);
  const rows = series.newestFirst.map(row => ({ row: { ...row } }));
  const select = values => model.seriesSelection(series, params(values), rows);
  assert.equal(select({ round: 'first' }).selected.result_id, 'a');
  assert.equal(select({ round: 'last', sample: 'b' }).selected.result_id, 'b');
  assert.equal(select({ sample: 'a' }).selected.result_id, 'c', 'bỏ mã mẫu sót lại khi đổi xét nghiệm');
  for (const request of [{ point: 'old' }, { point: 'b', round: 'first' }, { round: 'absent' }, { round: 'last', sample: 'lost' }]) {
    assert.deepEqual(select(request), { missing: true, selected: undefined });
  }
});

test('Lọc tạm thời giữ lựa chọn theo mã kết quả qua lần tải lại', () => {
  const series = model.seriesWindow(view, scope);
  const rows = series.newestFirst.map(row => ({ row: { ...row } }));
  const requested = params({ point: 'b', round: 'last' });
  const select = list => model.seriesSelection(series, requested, list);
  assert.equal(select(rows.slice(0, 1)).selected.result_id, 'd');
  assert.deepEqual(select([]), { missing: false, selected: undefined });
  assert.equal(select(rows).selected.result_id, 'b');
});

test('Đường thu nhỏ và biểu đồ lấy cùng mẫu đại diện, giữ thang chung và ngắt ở đợt trống', () => {
  const series = model.seriesWindow(view, scope);
  const rounds = ['first', 'gap', 'last'].map(id => ({ id }));
  const [a, b] = model.assayTrends([
    { test_name: 'ALT', unit: 'U/L', cells: series.points },
    { test_name: 'AST', unit: 'U/L', cells: [point('x', 'first', { z: 6 }), point('y', 'first', { class: 'rej', z: 3 })] },
  ], rounds);
  assert.equal(a.latest.result_id, series.defaultPoint.result_id);
  assert.equal(a.line.points.length, 2);
  assert.equal(a.line.path.match(/M/g).length, 2);
  assert.equal(a.line.points[0].y, 20 - 16 * 0.5 / 6);
  assert.equal(b.latest.result_id, 'y');
  assert.equal(b.latest.y, 12);
});

test('Hai mẫu cùng xếp loại và cùng |z| vẫn khớp giữa lưới máy và chuỗi khi thứ tự dữ liệu khác nhau', () => {
  const points = [point('M2', 'one', { z: -1 }), point('M10', 'one', { z: 1 })];
  const series = model.seriesWindow({ ...view, points }, scope);
  const [item] = model.assayTrends([{ test_name: 'ALT', unit: 'U/L', cells: [...points].reverse() }], [{ id: 'one' }]);
  assert.equal(series.defaultPoint.result_id, 'M2');
  assert.equal(item.latest.result_id, series.defaultPoint.result_id);
});

test('ngoại kiểm: đợt thiếu kết quả giữ chỗ trống giữa đợt đầu và đợt cuối của biểu đồ', async () => {
  const { eqaSeriesSlots } = await server.ssrLoadModule('/pages/eqa/series-slots.ts');
  const round = (no, year = 2026, over = {}) => ({ id: `${year}-${no}`, program_id: 'p', year, round_no: no, round: `ĐỢT ${no}`, status: 'open', ...over });
  const point = (no, year = 2026, sample = 'M1') => ({ result_id: `${year}-${no}-${sample}`, round_id: `${year}-${no}`, program_id: 'p', year, round: `ĐỢT ${no}`, sample });
  const rounds = [round(12, 2025), round(1), round(2), round(3, 2026, { status: 'cancelled' }), round(4), round(5), round(2, 2026, { id: 'khac', program_id: 'q' })];
  const ids = points => eqaSeriesSlots(points, rounds).map(s => s.point?.result_id ?? `trống ${s.round_id}`);
  assert.deepEqual(ids([point(12, 2025), point(1), point(4), point(4, 2026, 'M2')]), ['2025-12-M1', '2026-1-M1', 'trống 2026-2', '2026-4-M1', '2026-4-M2']);
  assert.deepEqual(ids([point(2), point(4)]), ['2026-2-M1', '2026-4-M1'], 'không thêm đợt đã huỷ, đợt ngoài khoảng hay chương trình khác');
  assert.deepEqual(ids([point(1), point(9)]), ['2026-1-M1', '2026-9-M1'], 'chưa tải đủ danh sách đợt thì giữ nguyên các điểm');
  assert.deepEqual(ids([]), []);
});
