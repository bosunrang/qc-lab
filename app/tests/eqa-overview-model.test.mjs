// Tổng hợp và đường thu nhỏ phải giữ xếp loại chính thức, mẫu và đợt thiếu.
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
  model = await server.ssrLoadModule('/pages/eqa/overview-model.ts');
});
after(async () => { await server?.close(); });
test('Tỷ lệ chấp nhận không che mất thiểu số khi tổng hợp nhiều mẫu', async () => {
  const { eqaAcceptanceRate } = await server.ssrLoadModule('/pages/eqa/annual-model.ts');
  assert.equal(eqaAcceptanceRate(0, 0), '—');
  assert.equal(eqaAcceptanceRate(0, 5000), '0.0%');
  assert.equal(eqaAcceptanceRate(1, 5000), '<0.1%');
  assert.equal(eqaAcceptanceRate(4999, 5000), '>99.9%');
  assert.equal(eqaAcceptanceRate(5000, 5000), '100.0%');
  assert.equal(eqaAcceptanceRate(50, 56), '89.3%');
});

test('Cờ độ không đảm bảo sát ngưỡng không in 0,30 lớn hơn 0,3 và z′ nhất quán', async () => {
  const { eqaResultNotes } = await server.ssrLoadModule('/pages/eqa/shared.tsx');
  const notes = ratio => eqaResultNotes({
    warnings: [], provider_check: 'none', assigned_check: { ratio, n: 10, uncertain: true, z_prime: -2.005 },
  });
  assert.match(notes(0.30001)[0], /u\(x_pt\) > 0,3·σp .*z′ = -2\.01/);
  assert.match(notes(0.32)[0], /0\.32·σp > 0,3·σp/);
});

const rounds = ['r1', 'r2', 'r3'].map((id) => ({ id, by_instrument: [] }));
const cell = (id, round, z, cls = 'ok', sample = '') => ({ result_id: id, round_id: round, z, class: cls, sample });
const row = (id, cells) => ({ test_id: id, test_name: id, unit: 'mmol/L', cells });

test('ngoại kiểm: danh sách đợt giữ số liệu từng máy, bỏ đợt không có máy và giữ đợt đã huỷ để tra cứu', () => {
  const a = { instrument_id: 'a', instrument_name: 'Máy 1', total: 2, ok: 2, warn: 0, rej: 0 };
  const b = { instrument_id: 'b', instrument_name: 'Máy 2', total: 3, ok: 1, warn: 1, rej: 1 };
  const round = (id, by_instrument, extra = {}) => ({ id, year: 2026, program_id: 'p', status: 'open', by_instrument, total: 5, ok: 3, warn: 1, rej: 1, ...extra });
  const shared = round('shared', [a, b]), onlyA = round('only-a', [a]), cancelled = round('cancelled', [a, b], { status: 'cancelled' });
  const data = [shared, onlyA, cancelled];
  const selected = model.overviewRoundRows(data, 'b');
  assert.deepEqual(selected.map(item => item.round.id), ['shared', 'cancelled']);
  assert.deepEqual(selected.map(item => item.machines), [[b], [b]]);
  assert.deepEqual(selected[0].totals, { total: 3, ok: 1, warn: 1, rej: 1 });
  assert.deepEqual(model.overviewRoundRows(data, 'missing'), []);
  const all = model.overviewRoundRows(data, '');
  assert.deepEqual(all.map(item => [item.round.id, item.machines]), [['shared', [a, b]], ['only-a', [a]], ['cancelled', [a, b]]]);
  assert.deepEqual(all[0].totals, { total: 5, ok: 3, warn: 1, rej: 1 });
  assert.equal(all[1].totals.total, 2, 'chỉ đếm kết quả của máy có dữ liệu');
});

test('ngoại kiểm: tách ngày báo cáo khác nhau và chỉ liệt kê mỗi mã mẫu một lần trên mỗi máy', async () => {
  const machine = (instrument_id, report_date) => ({ instrument_id, report_date, total: 1, ok: 1, warn: 0, rej: 0 });
  const data = [{ by_instrument: [machine('a', '2026-03-01'), machine('b', '2026-03-02')] }];
  assert.equal(model.overviewRoundRows(data, '')[0].multipleDates, true);
  assert.equal(model.overviewRoundRows(data, 'a')[0].multipleDates, false);
  const { roundSamples } = await import('../main/domain/eqa/overview.ts');
  const samples = roundSamples([['a', 'A'], ['a', 'A'], ['a', 'B'], ['b', 'A'], ['b', '']]
    .map(([instrument_id, sample]) => ({ instrument_id, sample })));
  assert.deepEqual([...samples.get('a')], ['A', 'B']);
  assert.deepEqual([...samples.get('b')], ['A']);
});

test('ngoại kiểm: tỷ lệ tính theo kết quả đã nhập, dùng xếp loại main và không coi ô thiếu là đạt', () => {
  const totals = model.overviewTotals([row('Na', [cell('a', 'r1', 3.2, 'ok'), cell('b', 'r2', 2.4, 'warn')]), row('K', [cell('c', 'r1', -3.5, 'rej')])]);
  assert.deepEqual(totals, { total: 3, ok: 1, warn: 1, rej: 1, acceptPct: 100 / 3 });
  assert.equal(model.overviewTotals([]).acceptPct, null, 'chưa có dữ liệu không hiển thị tỷ lệ 0% hoặc 100%');
});

test('Đợt báo cáo: giữ lựa chọn thu gọn, loại đúng bộ lọc đợt huỷ và giữ phạm vi z-score', () => {
  const machines = [{ id: 'a' }, { id: 'b' }];
  const counts = { total: 1, ok: 1, warn: 0, rej: 0 };
  const data = ['new', 'old'].map((id, index) => ({
    id, status: index ? 'cancelled' : 'open', by_instrument: [{ instrument_id: 'a', ...counts }],
  }));
  const base = new URLSearchParams('year=2026&machine=b&program=p&roundMachine=a&reportRound=');
  const view = params => model.overviewRoundList(data, machines, params);
  const change = (params, key, value) => model.updateRoundParams(params, data, key, value);
  assert.equal(view(base).expanded, 'new');
  const collapsed = change(base, 'roundOpen', '');
  assert.equal(view(collapsed).expanded, '');
  assert.equal(base.has('roundOpen'), false, 'không sửa trực tiếp tham số của bộ định tuyến');
  const withHistory = change(collapsed, 'roundCancelled', '1');
  assert.equal(view(withHistory).rows.length, 2);
  const selected = change(withHistory, 'roundFilter', 'old');
  assert.equal(view(selected).expanded, 'old');
  const hidden = change(change(selected, 'roundOpen', 'old'), 'roundCancelled', '');
  assert.equal(hidden.toString(), base.toString());
  const missing = change(selected, 'roundMachine', 'b');
  assert.deepEqual(view(missing).rows, [], 'máy chưa có dữ liệu không được thay bằng máy khác');
  const cleared = change(missing, 'clear');
  assert.equal(cleared.toString(), 'year=2026&machine=b&program=p&reportRound=&roundCancelled=1');
  assert.equal(view(cleared).rows.length, 2);
});

test('ngoại kiểm: lọc xét nghiệm vẫn giữ các mẫu, đợt và kết quả đạt để đối chiếu', () => {
  const rows = [row('Na', [cell('a', 'r1', 1), cell('b', 'r2', -3.4, 'rej')]), row('K', [cell('c', 'r1', 2.2, 'warn')])];
  assert.deepEqual(model.filterOverviewRows(rows, 'rej'), [rows[0]]);
  assert.equal(model.filterOverviewRows(rows, 'rej')[0].cells.length, 2);
  assert.deepEqual(model.filterOverviewRows(rows, 'warn'), [rows[1]]);
  assert.equal(model.filterOverviewRows(rows, 'attention').length, 2);
  assert.equal(model.filterOverviewRows(rows, 'ok').length, 1);
});

test('ngoại kiểm: không tự chọn ô nặng nhất; loại URL sai điểm hoặc sai đợt', () => {
  const rows = [row('Na', [cell('p1', 'r1', -3.4, 'rej')])];
  const other = row('K', [cell('p2', 'r2', 1, 'ok', 'B')]);
  const { columns } = model.overviewGrid([...rows, other], rounds, 'machine');
  const select = (query) => model.overviewSelection(rows, columns, new URLSearchParams(query));
  assert.equal(select(''), undefined);
  assert.equal(select('assay=Na&round=r2&point=p1'), undefined);
  assert.equal(select('assay=Na&round=r1&point=unknown'), undefined);
  assert.equal(select('assay=Na&round=outside&point=p1'), undefined);
  assert.deepEqual(select('assay=Na&round=r1&point=p1'), { testId: 'Na', roundId: 'r1', resultId: 'p1', sample: '' });
  assert.equal(select('assay=Na&round=r1&sample=').resultId, 'p1');
  assert.equal(select('assay=Na&round=r2&sample=ghost'), undefined);
  assert.equal(select('assay=K&round=r2&sample=B'), undefined);
  assert.deepEqual(select('assay=Na&round=r2&sample=B'), { testId: 'Na', roundId: 'r2', resultId: undefined, sample: 'B' });
});

test('ngoại kiểm: đường z tách mẫu A/B, ngắt ở đợt thiếu và dùng chung thang đo', () => {
  const values = row('Na', [cell('a1', 'r1', 1, 'ok', 'A'), cell('a3', 'r3', 2, 'ok', 'A'), cell('b1', 'r1', -1, 'ok', 'B'), cell('b2', 'r2', -2.5, 'warn', 'B')]);
  const grid = model.overviewGrid([values, row('K', [cell('k', 'r2', -4, 'rej')])], rounds, 'machine');
  const [a, b] = model.overviewSparkline(grid.byTest.get('Na'), rounds, grid.extent);
  assert.equal(a.sample, 'A');
  assert.equal(b.sample, 'B');
  assert.equal((a.path.match(/M/g) ?? []).length, 2, 'thiếu r2 của mẫu A phải ngắt đường');
  assert.equal((b.path.match(/L/g) ?? []).length, 1, 'chỉ nối hai đợt liền nhau của mẫu B');
  assert.deepEqual(a.points.map((point) => point.x), [6, 106]);
  assert.equal(a.points[0].y, 16);
  assert.equal(b.points[0].y, 24, 'hai giá trị ±1 đối xứng theo cùng thang z');
  const one = model.overviewGrid([row('K', [cell('only', 'r1', 0)])], [rounds[0]], 'machine');
  const single = model.overviewSparkline(one.byTest.get('K'), [rounds[0]], one.extent);
  assert.equal(single[0].points[0].x, 56);
});

test('ngoại kiểm: bảng z giữ đợt thiếu, sắp mẫu theo số và lấy ngày đúng máy', () => {
  const first = { ...rounds[0], by_instrument: [
    { instrument_id: 'a', report_date: '2026-01-01' }, { instrument_id: 'b', report_date: '2026-01-02' },
  ] };
  const grid = model.overviewGrid([
    row('Na', [cell('n10', 'r1', -5, 'rej', 'M10'), cell('n2', 'r1', 1, 'ok', 'M2')]),
    row('K', [cell('k2', 'r1', 2, 'ok', 'M2')]),
  ], [first, rounds[1]], 'b');
  assert.deepEqual(grid.columns.map(c => [c.sample, c.multi, c.date]), [
    ['M2', true, '2026-01-02'], ['M10', true, '2026-01-02'], ['', false, undefined],
  ]);
  assert.equal(grid.byTest.get('K').get('M2').get('r1').result_id, 'k2');
  assert.equal(grid.byTest.get('Na').get('M2').get('r1').result_id, 'n2');
  assert.equal(grid.extent, 5);
});

test('Các mẫu z sát nhau giữ tâm và ưu tiên màu loại khi đảo thứ tự mẫu', () => {
  for (const reversed of [false, true]) {
    const points = [cell('a', 'r1', 3, 'rej', 'A'), cell('b', 'r1', 2.99, 'warn', 'B')];
    const grid = model.overviewGrid([row('Na', reversed ? points.reverse() : points)], [rounds[0]], 'machine');
    const lines = model.overviewSparkline(grid.byTest.get('Na'), [rounds[0]], grid.extent);
    const [under, top] = model.overviewSparkMarkers(reversed ? lines.reverse() : lines);
    assert.equal(top.class, 'rej');
    assert.equal(under.class, 'warn');
    assert.ok(under.radius > top.radius && under.covered && !top.covered);
    assert.equal(under.x, top.x);
    assert.ok(under.y > top.y && under.y - top.y < .05);
  }
});

test('Đường z chỉ vẽ vành khi có điểm phía trên cùng đợt và cách dưới 3 đơn vị', () => {
  const points = [
    { ...cell('a', 'r1', 0), y: 10 },
    { ...cell('b', 'r2', 0), y: 10 },
    { ...cell('c', 'r1', 1, 'warn'), y: 13 },
    { ...cell('d', 'r1', 2, 'rej'), y: 15 },
  ];
  const markers = model.overviewSparkMarkers([{ points }]);
  assert.deepEqual(markers.map(m => [m.result_id, m.covered]), [['a', false], ['b', false], ['c', true], ['d', false]]);
});

test('Hiển thị cặp độ lệch và TEa nhất quán cho cả hai dấu, sát ngưỡng và thiếu dữ liệu', async () => {
  const { teaDisplay } = await import('../renderer/pages/eqa/tea-display.ts');
  for (const digits of [1, 2]) {
    for (const sign of [-1, 1]) {
      for (const pct of [1.499, 1.5, 1.501, 1.5000001]) {
        const pair = teaDisplay({ pct: sign * pct, tea_pct: 1.5, within_tea: pct <= 1.5 }, digits);
        assert.equal(Number.parseFloat(pair.deviation), sign * pct);
        assert.equal(Number.parseFloat(pair.limit), 1.5);
      }
    }
  }
  assert.deepEqual(teaDisplay({ pct: null, tea_pct: null, within_tea: null }), { deviation: '—', limit: '—' });
  assert.equal(teaDisplay({ pct: 0, tea_pct: .0001, within_tea: true }).limit, '0.0001%');
});
