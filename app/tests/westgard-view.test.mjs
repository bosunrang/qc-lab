import assert from 'node:assert/strict';
import { chartDocument } from './helpers/design-tokens.mjs';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { qcRunKey, compareQcRunKey } from '../main/domain/sort-order.ts';
import { vnDayMonth } from '../renderer/lib/format.ts';
import { createRequire } from 'node:module';
import { qcMeasurement, qcZText, displayedWestgardBlocks, statText, westgardExportRows } from '../renderer/lib/westgard-view.ts';
import { readWestgardPageSources } from './helpers/page-source.mjs';
import * as colors from '../renderer/lib/chart-colors.ts';
import * as qcMarker from '../renderer/lib/qc-marker.ts';
// Công thức thống kê nằm ở main (observed-stats); trang Westgard lọc điểm `accepted` trước khi gọi.
const { observedStats: statsOf } = createRequire(import.meta.url)('../../app-dist/main/domain/observed-stats.js');
const { eventMarks } = createRequire(import.meta.url)('../../app-dist/main/domain/instrument-events.js');
const observedStats = (points) => statsOf(points.filter((point) => point.accepted));

test('WG10/14: displayed historical lot is also exported with targets, run and evidence', () => {
  const point = { id: 'old', date: '2026-09-01', runId: 'run2', val: 107, z: 3.5, targetMean: 100, targetSd: 2, verdict: 'rej', runRejected: true, accepted: false, rules: ['1-3s'], supportRules: ['2-2s'], cusumSignal: null };
  const levels = [{ level: 1, mean: 110, sd: 3, lot: 'NEW' }];
  const current = { 1: { points: [{ ...point, id: 'new', val: 110 }] } };
  const old = [{ level: 1, lotNo: 'OLD', mean: 100, sd: 2, analysis: { points: [point] } }];
  const displayed = displayedWestgardBlocks(levels, current, old, () => true);
  assert.equal(displayed[0].analysis.points[0].id, 'old');
  assert.deepEqual(westgardExportRows(displayed)[0], ['Mức 1', 'OLD', '01/09/2026', 'run2', 107, 100, 2, 3.5, 'Loại bỏ', 'Có', 'Không', '1-3s', '2-2s']);
  assert.equal(displayedWestgardBlocks(levels, current, old, () => false)[0].analysis.points[0].id, 'new');
});

test('WG14: actual sample size, small SD, single point and zero mean are explicit', () => {
  const stats = observedStats([{ val: 0.101, accepted: true, date: '2026-09-01' }, { val: 0.102, accepted: true, date: '2026-09-02' }, { val: 10, accepted: false }]);
  assert.equal(stats.n, 2); assert.equal(stats.days, 2); assert.equal(stats.provisional, true);
  assert.ok(Math.abs(stats.sd - 0.00070710678) < 1e-10); assert.notEqual(Number(statText(stats.sd)), 0);
  assert.equal(observedStats([{ val: 1, accepted: true }]).sd, null);
  assert.equal(observedStats([]).mean, null);
  assert.equal(observedStats([{ val: -1, accepted: true }, { val: 1, accepted: true }]).cv, null);
});

function storeFor(qcApi) {
  let state;
  const create = initialize => {
    state = initialize(update => { state = { ...state, ...update }; }, () => state);
    return { getState: () => state };
  };
  const source = readFileSync(new URL('../renderer/store/westgard-store.ts', import.meta.url), 'utf8');
  const stripped = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, '').replace('export const useWestgardStore', 'const useWestgardStore'));
  const context = vm.createContext({ create, window: { qcApi }, output: null });
  vm.runInContext(stripped + '\noutput = useWestgardStore;', context);
  return context.output;
}
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('WG09: delayed old response cannot overwrite the selected test or empty selection', async () => {
  const a = deferred(), b = deferred();
  const store = storeFor({ analyzeLevel: id => id === 'A' ? a.promise : b.promise, listPreviousLotBlocks: async () => [] });
  const first = store.getState().loadAnalysis('A', [1]), second = store.getState().loadAnalysis('B', [1]);
  b.resolve({ points: ['B'] }); await second;
  a.resolve({ points: ['A'] }); await first;
  assert.equal(store.getState().analysisTestId, 'B'); assert.equal(store.getState().analysisByLevel[1].points[0], 'B');
  const delayed = deferred();
  const other = storeFor({ analyzeLevel: () => delayed.promise, listPreviousLotBlocks: async () => [] });
  const pending = other.getState().loadAnalysis('A', [1]);
  await other.getState().loadAnalysis('', []); delayed.resolve({ points: ['A'] }); await pending;
  assert.equal(Object.keys(other.getState().analysisByLevel).length, 0);
  assert.equal(other.getState().analysisTestId, '');
});

test('WG09/13: errors clear stale analysis', async () => {
  const store = storeFor({ analyzeLevel: async () => { throw Error('connection'); }, listPreviousLotBlocks: async () => [] });
  await store.getState().loadAnalysis('A', [1]);
  assert.equal(store.getState().analysisLoading, false); assert.ok(store.getState().analysisError);
});

test('Cấu hình luật theo số mức không bị ghi đè khi chuyển nhanh 2 → 6 → 2', async () => {
  const pending = [];
  const store = storeFor({ listRuleSettings: () => {
    const result = deferred();
    pending.push(result);
    return result.promise;
  } });
  const load = (count, id) => store.getState().loadRuleSettings(count, id);
  const first = load(2, 'A'), second = load(6, 'B'), last = load(2, 'C');
  pending[2].resolve({ assay: { testId: 'C' }, version: 'v2', rules: [{ id: '10x', on: true }] }); await last;
  pending[1].resolve({ assay: { testId: 'B' }, version: 'v1', rules: [{ id: '12x', on: true }] }); await second;
  pending[0].reject(Error('Lỗi cũ')); await first;
  assert.equal(store.getState().ruleLevelCount, 2);
  assert.equal(store.getState().ruleSettings[0].id, '10x');
  assert.equal(store.getState().assayRules.testId, 'C');
  assert.equal(store.getState().rulesError, '');
  const failed = load(6);
  pending[3].reject(Error('Mất mạng')); await failed;
  assert.equal(store.getState().ruleSettings.length, 0);
  assert.equal(store.getState().rulesLoading, false);
  assert.ok(store.getState().rulesError);
});

test('Đổi lô cùng xét nghiệm không ghép phân tích cũ với tên lô mới, kể cả khi đọc lỗi', async () => {
  const next = deferred();
  let attempts = 0;
  const store = storeFor({ analyzeLevel: () => ++attempts === 1 ? { points: ['A'] } : next.promise });
  await store.getState().loadAnalysis('Na', [1], 'A');
  const pending = store.getState().loadAnalysis('Na', [1], 'B');
  assert.equal(store.getState().analysisLoading, true);
  assert.equal(store.getState().analysisByLevel[1], undefined);
  next.reject(Error('Mất mạng')); await pending;
  assert.equal(store.getState().analysisByLevel[1], undefined);
  assert.ok(store.getState().analysisError);
});

test('WG11/12: chart and invalidation wiring use the shared run key and all evaluation inputs', () => {
  const chart = readFileSync(new URL('../renderer/components/QcChart.tsx', import.meta.url), 'utf8');
  assert.match(chart, /dateIndex\.get\(qcRunKey\(point\)\)/);
  assert.match(chart, /dateIndex\.get\(qcRunKey\(p\)\)/);
  assert.match(chart, /map\(keyOf\)\)\)\)\.sort\(compareQcRunKey\)/);
  assert.match(chart, /lot: hit\.lot/);
  const page = readWestgardPageSources();
  const subscriptions = [...page.matchAll(/useStoreInvalidation\(\[([^\]]+)\]/g)];
  const evaluations = subscriptions.filter(match => match[1].includes("'qc_points'"));
  assert.equal(evaluations.length, 1);
  assert.match(page, /reloadAnalysis\(\);\s*refreshPrevious\(\);\s*group\.refresh\(\);/);
  for (const subscription of evaluations) for (const table of ['nce_cuts', 'app_meta', 'qc_panels', 'qc_panel_tests', 'lot_transitions']) assert.ok(subscription[1].includes(`'${table}'`));
});

function loadMultiCharts() {
  const source = readFileSync(new URL('../renderer/components/QcChart.tsx', import.meta.url), 'utf8');
  const sections = [
    source.match(/const CUSUM_COLORS = \{[^}]+\};/)[0],
    // `drawMulti` dùng chung helper này với `drawLJ` — nạp kèm, nếu không
    // sandbox ném ReferenceError thay vì kiểm được toạ độ.
    source.slice(source.indexOf('function isRunCollateral('), source.indexOf('export interface QcChartCusum')),
    source.slice(source.indexOf('function geometry('), source.indexOf('function comparisonScale(')),
    source.slice(source.indexOf('function drawEventMarks('), source.indexOf('/** Vạch gần con trỏ nhất')),
    source.slice(source.indexOf('function renderQcMultiChartPng('), source.indexOf('export interface QcMultiCusumSeries')),
    source.slice(source.indexOf('function drawMultiCusum(')),
  ].join('\n');
  const context = vm.createContext({ ...chartDocument, eventMarks, qcRunKey, compareQcRunKey, vnDayMonth,
    LJ: {}, BANDS: [], ...colors, ...qcMarker });
  vm.runInContext(stripTypeScriptTypes(sections), context);
  return context;
}

test('CUSUM tổng hợp căn trái chú giải trên vùng vẽ, giữ cặp nhánh và tránh tiêu đề', () => {
  const { drawMultiCusum } = loadMultiCharts();
  for (const ids of [[1, 2], [1, 2, 3, 4], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6], [2, 4, 6]]) {
    const series = ids.map(level => ({
      level, points: ['a', 'b'].map(runId => ({ runId, date: '2026-09-01' })),
      cusum: { cPos: [1, 2], cNeg: [-1, -2], flags: ['ok', 'ok'] },
    }));
    for (const width of [460, 1050, 1560]) {
      const lines = [], labels = [];
      let dash, path, plot;
      const ctx = new Proxy({
        rect(x, y, w, h) { plot = { x, y, w, h }; },
        setLineDash(value) { dash = value.join(','); },
        beginPath() { path = []; },
        moveTo(x, y) { path.push([x, y]); }, lineTo(x, y) { path.push([x, y]); },
        stroke() { if (path.length === 2) lines.push({ color: this.strokeStyle, dash }); },
        measureText(text) { return { width: text.length * 8 }; },
        fillText(text, x, y) { labels.push({ text, x, y }); },
      }, { get: (target, key) => target[key] ?? (() => {}) });
      drawMultiCusum(ctx, width, 300, series);
      const limits = lines.filter(l => l.color === colors.CHART_LIMIT_LINE);
      assert.deepEqual(limits.map(l => l.dash), ['4,3', '4,3']);
      const strokes = ids.flatMap(level => ['', '5,3'].map(dash => ({ color: colors.chartLevelColor(level), dash })));
      assert.deepEqual(lines.slice(3), [...strokes, ...strokes], 'các đường dữ liệu và nét chú giải khớp nhau');
      const legend = labels.filter(l => /^M\d/.test(l.text));
      assert.deepEqual(legend.map(l => l.text), ids.flatMap(level => ['M' + level + '+', 'M' + level + '−']));
      const title = labels.find(l => l.text.startsWith('CUSUM tổng hợp'));
      assert.equal(title.x, plot.x + plot.w / 2);
      assert.equal(legend[0].x - 21, plot.x);
      if (width === 1560 && ids.length === 2) assert.equal(legend[0].y, title.y);
      for (const [i, { text, x, y }] of legend.entries()) {
        const end = x + ctx.measureText(text).width;
        assert.ok(x >= plot.x && end <= plot.x + plot.w);
        assert.ok(y > 0 && y + 8 < plot.y);
        if (i % 2) assert.equal(y, legend[i - 1].y);
        if (y === title.y) assert.ok(end < title.x - ctx.measureText(title.text).width / 2);
        else assert.ok(y >= title.y + 18);
      }
    }
  }
});

test('Vạch sự kiện máy đứng giữa hai lần chạy, cả trên màn hình lẫn ảnh xuất', () => {
  const context = loadMultiCharts();
  const points = ['2026-09-01-1', '2026-09-01-2'].map(runId => ({ runId, date: '2026-09-01', val: 100, z: 0, verdict: 'ok' }));
  const circles = [], flags = [];
  const canvas = new Proxy({}, { get: (_, key) => key === 'arc' ? (x) => circles.push(x) : key === 'fillRect' ? (x, y, w, h) => { if (w === 7 && h === 5) flags.push(x); }
    : key === 'measureText' ? () => ({ width: 20 }) : () => {}, set: () => true });
  const draw = events => context.drawMulti(canvas, 1000, 300, [{ level: 1, points }], undefined, events);
  assert.equal(draw([]).eventHits.length, 0);
  assert.equal(flags.length, 0, 'không có sự kiện thì không vẽ gì thêm');
  const { eventHits } = draw([{ event_date: '2026-09-01', after_run: 1 }]);
  assert.equal(eventHits.length, 1);
  assert.deepEqual(flags, [eventHits[0].x]);
  assert.ok(circles[0] < eventHits[0].x && eventHits[0].x < circles[1]);
});

test('WG11: actual canvas drawing places same-day runs at distinct increasing X coordinates', () => {
  const context = loadMultiCharts();
  const circles = [];
  const canvas = new Proxy({}, { get: (_, key) => key === 'arc' ? (x, y) => circles.push({ x, y }) : key === 'measureText' ? () => ({ width: 20 }) : () => {}, set: () => true });
  const points = ['run1', 'run2', 'run10'].map(runId => ({ runId, date: '2026-09-01', val: 100, z: 0, verdict: 'ok' }));
  context.drawMulti(canvas, 1000, 300, [{ level: 1, points }]);
  assert.equal(circles.length, 3);
  assert.ok(circles[0].x < circles[1].x && circles[1].x < circles[2].x);
  circles.length = 0;
  context.drawMultiCusum(canvas, 1000, 300, [{ level: 1, points, cusum: { cPos: [1, 2, 3], cNeg: [0, 0, 0], ma: [], flags: ['ok', 'ok', 'ok'], k: 0.5, h: 4 } }]);
  assert.equal(circles.length, 6);
  assert.ok(circles[0].x < circles[2].x && circles[2].x < circles[4].x);
});

test('WG17: lý do lần chạy bị loại đọc từ main, không tự dò lại ở renderer', () => {
  // Điểm TỰ NÓ đạt nhưng cả lần chạy bị Mức 2 làm hỏng.
  const collateral = { id: 'p1', date: '2026-09-01', runId: 'run1', val: 100, z: 0.2, targetMean: 100, targetSd: 2,
    verdict: 'ok', runRejected: true, runRejectedBy: [2], accepted: false, rules: [], supportRules: [], cusumSignal: null };
  const blocks = displayedWestgardBlocks([{ level: 1, mean: 100, sd: 2, lot: 'L1' }], { 1: { points: [collateral] } }, [], () => false);
  const row = westgardExportRows(blocks)[0];
  assert.equal(row[8], 'Đạt', 'kết luận riêng của điểm không đổi');
  assert.equal(row[9], 'Có (Mức 2)', 'cột "Lần chạy bị loại" nêu luôn mức làm hỏng');
  assert.equal(row[10], 'Không', 'và điểm không vào thống kê');

  // Điểm TỰ vi phạm thì cột "Kết luận điểm" đã nói rồi, không lặp lại mức.
  const selfRejected = { ...collateral, verdict: 'rej', rules: ['1-3s'], runRejectedBy: [1] };
  const selfRow = westgardExportRows(displayedWestgardBlocks([{ level: 1, mean: 100, sd: 2, lot: 'L1' }], { 1: { points: [selfRejected] } }, [], () => false))[0];
  assert.equal(selfRow[9], 'Có');

  // Nhãn trên bảng phải ĐỌC `runRejectedBy`, không quét lại `analysisByLevel`:
  // bản dò lại chỉ nêu được một mức, và khi bảng đang mở "Xem lô cũ" thì nó
  // tra nhầm sang chuỗi của lô đang chạy.
  const page = readWestgardPageSources();
  assert.equal((page.match(/runExclusionLabel\(p\.runRejectedBy\)/g) || []).length, 1, 'nhãn lấy các mức gây loại từ đúng điểm trong bảng');
  assert.equal((page.match(/<WestgardPointTable /g) || []).length, 1, 'mọi nhóm lô hiển thị qua cùng một bảng');
  assert.doesNotMatch(page, /candidate\.verdict === 'rej'/, 'không còn vòng dò lại ở renderer');
});



test('nút sang Cấu hình chung và luật chung chỉ hiện với quản trị viên', () => {
  // Cấu hình chung là trang chỉ quản trị viên vào được (`PAGE_DEFS`); trước
  // 2026-09-26 nút "Mở cấu hình xét nghiệm" hiện cả với KTV.
  const page = readWestgardPageSources();
  assert.match(page, /action=\{admin && <button className="btn teal" onClick=\{\(\) => navigate\('\/manage'/);
  assert.doesNotMatch(page, /writable && <button className="btn teal" onClick=\{\(\) => navigate/);
  assert.match(page, /const ruleSettingsEditable = admin && !lanStation;/);
});

test('LJ tổng hợp căn giữa tiêu đề, căn trái chú thích mức và tách hàng khi không đủ chỗ', () => {
  const { drawMulti, multiLegend } = loadMultiCharts();
  const title = 'Levey-Jennings tổng hợp';
  for (const [width, longLabels, extra] of [[460, true, 60], [1100, true, 20], [1100, false, 0]]) {
    const labels = [], stack = [], rings = [];
    let dx = 0, dy = 0;
    const ctx = new Proxy({
      measureText(text) { return { width: text.length * 8 }; },
      arc(x, y, r) { if (r === 8) rings.push([x, y]); },
      save() { stack.push([dx, dy]); },
      restore() { [dx, dy] = stack.pop(); },
      translate(x, y) { dx += x; dy += y; },
      fillText(text, x, y) { labels.push({ text, x: x + dx, y: y + dy }); },
    }, { get: (target, key) => target[key] ?? (() => {}) });
    const series = [1, 2, 3].map(level => ({
      level, label: 'Mức ' + level + (longLabels ? ' · Lô ' + 'A'.repeat(14) : ''),
      points: [{ date: '2026-01-01', runId: '1', z: level, val: 12, verdict: 'ok', rules: [] }],
    }));
    const layout = multiLegend(ctx, width, series, title);
    assert.equal(layout.extra, extra);
    drawMulti(ctx, width, 320, series, layout);
    assert.deepEqual(rings, [], 'điểm tách biệt không có vòng màu');
    assert.deepEqual([dx, dy, stack.length], [0, 0, 0], 'trả lại hệ toạ độ sau khi vẽ');
    const titles = labels.filter(l => l.text === title);
    assert.equal(titles.length, 1);
    assert.equal(titles[0].x, (width + 56 - 78) / 2);
    const legend = labels.filter(l => l.text.startsWith('Mức'));
    assert.equal(legend[0].y - titles[0].y, extra ? 20 : 0);
    assert.deepEqual(legend.map(l => l.text), series.map(s => s.label));
    for (const y of new Set(legend.map(l => l.y))) {
      const line = legend.filter(l => l.y === y);
      const left = line[0].x - 29, right = line.at(-1).x + ctx.measureText(line.at(-1).text).width;
      assert.equal(left, 56);
      assert.ok(right <= width - 16);
      if (y === titles[0].y) assert.ok(right < titles[0].x - ctx.measureText(title).width / 2);
      assert.ok(y >= 10 && y < 34 + layout.extra - 12);
    }
    assert.equal(labels.find(l => l.text === '0SD').y, 34 + layout.extra + (320 - 34 - 48) / 2);
    labels.length = 0;
    drawMulti(ctx, width, 320, series, multiLegend(ctx, width, series));
    assert.ok(!labels.some(l => l.text === title), 'không lặp tiêu đề khi đã có ở thanh công cụ');
    drawMulti(ctx, width, 320, series.map(s => ({ ...s, points: [] })), layout);
    assert.deepEqual([dx, dy, stack.length], [0, 0, 0], 'khoảng rỗng cũng trả lại hệ toạ độ');
  }
});

test('Bản xuất Westgard và nội kiểm đặt mức góc trái, không vẽ vòng hay ghi chú trùng điểm và không cắt ngày', () => {
  const chart = loadMultiCharts();
  const labels = [], rings = [];
  let offset = 0;
  const ctx = new Proxy({
    measureText(text) { return { width: text.length * 8 }; },
    translate(_x, y) { offset += y; },
    fillText(text, x, y) { labels.push({ text, x, y: y + offset }); },
    arc(x, y, r) { if (r === 8) rings.push([x, y]); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const canvas = { getContext: () => ctx, toDataURL: () => 'png' };
  chart.document = { ...chart.document, createElement: () => canvas };
  for (const suffix of ['', ' · Lô ' + 'A'.repeat(28)]) {
    labels.length = rings.length = offset = 0;
    const series = [1, 2, 3].map(level => ({
      level, label: 'Mức ' + level + suffix,
      points: [{ date: '2026-12-29', runId: '1', z: 0, val: 1, verdict: 'ok', rules: [] }],
    }));
    assert.equal(chart.renderQcMultiChartPng(series), 'png');
    const title = labels.find(l => l.text === 'Levey-Jennings tổng hợp');
    const levels = labels.filter(l => l.text.startsWith('Mức'));
    assert.equal(title.x, (1100 + 56 - 78) / 2);
    assert.equal(levels[0].x - 29, 56);
    assert.equal(levels[0].y - title.y, suffix ? 20 : 0);
    assert.equal(levels.length, 3);
    assert.ok(levels.every(l => l.y < labels.find(v => v.text === '+3SD').y));
    assert.ok(labels.find(l => l.text === '29/12').y + 16 <= canvas.height / 3);
    assert.equal(rings.length, 0);
    assert.ok(!labels.some(l => l.text.includes('Vòng nhiều màu')));
  }
});

test('LJ dùng đúng điểm đã vẽ khi rê chuột qua các mức trùng và các lần chạy cùng ngày', () => {
  const { drawMulti, multiLegend, multiReadingAt } = loadMultiCharts();
  const rings = [];
  const ctx = new Proxy({
    measureText(text) { return { width: text.length * 8 }; },
    arc(x, y, r) { if (r === 8) rings.push([x, y]); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const series = [1, 2, 3].map(level => ({
    level, lot: 'L' + level, label: 'Mức ' + level + ' · ' + 'X'.repeat(30),
    points: ['2', '10'].map(runId => ({
      date: '2026-01-01', runId, z: level === 3 ? 0 : 1, val: level, verdict: level === 1 ? 'warn' : 'ok', rules: [],
    })),
  }));
  const layout = multiLegend(ctx, 460, series);
  const { marks } = drawMulti(ctx, 460, 320, series, layout);
  assert.equal(rings.length, 4, 'hai lần chạy, mỗi vòng có hai mức trùng');
  assert.equal(marks.length, 6);
  const { x, y } = marks[1];
  const { hit, readings } = multiReadingAt(marks, x, y);
  assert.equal(hit.point.runId, '10');
  assert.deepEqual(Array.from(readings, m => [m.lot, m.point.runId]), [['L1', '10'], ['L2', '10']]);
  assert.equal(multiReadingAt(marks, x - 15, y), null);
  assert.equal(multiReadingAt(marks, x, y + 14).hit.level, 1);
  const empty = drawMulti(ctx, 460, 320, [], multiLegend(ctx, 460, []));
  assert.equal(multiReadingAt(empty.marks, x, y), null);
});

test('LJ tổng hợp xuống dòng tên lô dài và giữ đủ vòng màu ở cùng Z, CUSUM giữ cả nhánh trùng khác 0', () => {
  const { drawMulti, drawMultiCusum, multiLegend } = loadMultiCharts();
  for (const count of [4, 5, 6]) for (const length of [41, 80]) for (const width of [460, 1100]) {
    const labels = [], rings = [];
    const ctx = new Proxy({
      measureText(text) { return { width: text.length * 8 }; },
      fillText(text, x, y) { labels.push({ text, x, y }); },
      arc(x, y, r) { if (r === 8) rings.push([x, y, this.strokeStyle]); },
    }, { get: (target, key) => target[key] ?? (() => {}) });
    const series = Array.from({ length: count }, (_, i) => ({
      level: i + 1, label: 'Mức ' + (i + 1) + ' · ' + 'A'.repeat(length - 1) + i,
      points: [{ date: '2026-01-01', runId: '1', z: 1, val: 12, verdict: 'ok', rules: [] }],
      cusum: { cPos: [1], cNeg: [0], flags: ['ok'] },
    }));
    const layout = multiLegend(ctx, width, series);
    drawMulti(ctx, width, 320, series);
    assert.deepEqual(rings.map(r => r[2]), series.map(s => colors.chartLevelColor(s.level)));
    assert.equal(new Set(rings.map(r => r.slice(0, 2).join())).size, 1);
    const legend = labels.slice(0, layout.items.reduce((sum, item) => sum + item.lines.length, 0));
    assert.equal(legend.map(l => l.text).join(''), series.map(s => s.label).join(''));
    for (const { text, x, y } of legend) {
      assert.ok(x + ctx.measureText(text).width <= width - 16);
      assert.ok(y + 10 <= 34 + layout.extra);
    }
    rings.length = 0;
    labels.length = 0;
    drawMultiCusum(ctx, width, 320, series);
    assert.equal(rings.length, count * 2);
    assert.ok(!labels.some(l => l.text.includes('Vòng nhiều màu')));
  }
});

test('CUSUM từng mức ghi tối đa 5 mốc ngày dưới trục, kể cả khi hai nhánh cùng bằng 0', () => {
  const { drawCusum } = loadMultiCharts();
  for (const count of [0, 1, 9]) {
    const labels = [];
    const ctx = new Proxy({
      fillText(text, x, y) { if (/^\d{2}\/\d{2}$/.test(text)) labels.push({ text, x, y }); },
    }, { get: (target, key) => target[key] ?? (() => {}) });
    const points = Array.from({ length: count }, (_, i) => ({ date: '2026-12-0' + (i + 1) }));
    const zeros = points.map(() => 0);
    drawCusum(ctx, 1000, 300, points, { cPos: zeros, cNeg: zeros, flags: points.map(() => 'ok') });
    assert.deepEqual(labels.map(l => l.text), ['01/12', '03/12', '05/12', '07/12', '09/12'].slice(0, count));
    assert.ok(labels.every((l, i) => l.y > 268 && l.y < 300 && (!i || l.x > labels[i - 1].x)));
  }
});

test('Hai biểu đồ chỉ đánh dấu nhánh chạm h và hiện đúng tham số hơn hai số lẻ', () => {
  const { drawCusum, drawMultiCusum } = loadMultiCharts();
  const points = [{ date: '2026-12-01', runId: '1' }];
  const h = 1.125;
  const cusum = { k: 0.125, h, cPos: [h], cNeg: [-h + 5e-10], flags: ['rej'] };
  for (const multi of [false, true]) {
    const labels = [];
    let signals = 0;
    const ctx = new Proxy({
      measureText(text) { return { width: text.length * 8 }; },
      fillText(text) { labels.push(text); },
      fill() { if (this.fillStyle === colors.CHART_WARNING) signals++; },
    }, { get: (target, key) => target[key] ?? (() => {}) });
    if (multi) drawMultiCusum(ctx, 1000, 300, [{ level: 1, points, cusum }]);
    else drawCusum(ctx, 1000, 300, points, cusum);
    assert.equal(signals, 1);
    assert.ok(labels.some(text => text.includes('k=0.125, h=1.125')));
  }
});

test('Đổi ngưỡng CUSUM: hai biểu đồ vẽ vạch h theo từng đoạn, điểm cũ giữ dấu cảnh báo', () => {
  const { drawCusum, drawMultiCusum } = loadMultiCharts();
  const points = [1, 2, 3].map(i => ({ date: '2026-12-01', runId: String(i) }));
  const limits = [2, 2, 4].map(h => ({ k: 0.5, h }));
  // Điểm 2 đạt ngưỡng cũ h = 2; điểm 3 có giá trị lớn hơn nhưng chưa đạt h = 4.
  const cusum = { k: 0.5, h: 4, limits, cPos: [1, 2, 3], cNeg: [0, 0, 0], flags: ['ok', 'rej', 'ok'] };
  for (const multi of [false, true]) {
    const labels = [], steps = [];
    let signals = 0, path = [];
    const ctx = new Proxy({
      measureText(text) { return { width: text.length * 8 }; },
      fillText(text) { labels.push(text); },
      beginPath() { path = []; },
      moveTo(x, y) { path.push({ x, y }); }, lineTo(x, y) { path.push({ x, y }); },
      stroke() { if (path.length === 4 && path[1].x === path[2].x) steps.push(path); },
      fill() { if (this.fillStyle === colors.CHART_WARNING) signals++; },
    }, { get: (target, key) => target[key] ?? (() => {}) });
    if (multi) drawMultiCusum(ctx, 1000, 300, [{ level: 1, points, cusum }]);
    else drawCusum(ctx, 1000, 300, points, cusum);
    assert.equal(signals, 1);
    assert.equal(steps.length, 2, 'một bậc ở mỗi vạch +h và −h');
    for (const label of ['h=+2', 'h=-2', 'h=+4', 'h=-4']) assert.ok(labels.includes(label), label);
    assert.ok(labels.some(text => text.includes('(k=0.50, h=2.00 → k=0.50, h=4.00)')));
  }
});

test('CUSUM từng mức và tổng hợp giữ trọn điểm vượt h ở cả hai biên, cùng thông báo khi trùng 0', () => {
  const { drawCusum, drawMultiCusum } = loadMultiCharts();
  const points = [1, 2, 3].map(i => ({ date: '2026-01-01', runId: String(i) }));
  for (const count of [1, 2, 3, 4, 5, 6]) for (const peak of [8, 0]) {
    const multi = count > 1;
    const triangles = [], messages = [];
    let vertices = [], plot;
    const ctx = new Proxy({
      rect(_, y, width, height) { plot = { top: y, bottom: y + height }; },
      measureText(text) { return { width: text.length * 8 }; },
      fillText(text) { messages.push(text); },
      beginPath() { vertices = []; },
      moveTo(_, y) { vertices.push(y); },
      lineTo(_, y) { vertices.push(y); },
      fill() {
        assert.notEqual(this.fillStyle, colors.CHART_DANGER);
        if (this.fillStyle === colors.CHART_WARNING && vertices.length === 3) {
          triangles.push({ top: Math.min(...vertices), bottom: Math.max(...vertices) });
        }
      },
    }, { get: (target, k) => target[k] ?? (() => {}) });
    const cusum = { cPos: [0, peak, 0], cNeg: [0, 0, -peak], flags: ['ok', 'rej', 'rej'], h: 4 };
    if (multi) drawMultiCusum(ctx, 1000, 300, Array.from({ length: count }, (_, i) => ({ points, level: i + 1, cusum })));
    else drawCusum(ctx, 1000, 300, points, cusum);
    assert.equal(messages.some(t => t.includes('đang trùng tại 0.00')), peak === 0);
    assert.equal(triangles.length, peak ? count * 2 : 0);
    for (const s of triangles) assert.ok(s.top > plot.top && s.bottom < plot.bottom);
  }
});

test('Z hiển thị đúng phía của ngưỡng, kể cả số âm và số rất sát biên', () => {
  for (const edge of [-3, -2, -1, 1, 2, 3]) {
    assert.equal(qcZText(edge, 's'), (edge > 0 ? '+' : '') + edge.toFixed(2) + 's');
    for (const diff of [-0.002, -0.00004, 0.00004, 0.002]) {
      const z = edge + diff;
      assert.equal(Number(qcZText(z)), Number(z.toFixed(5)));
    }
    for (const diff of [-1e-8, 1e-8]) {
      const relation = diff < 0 ? '<' : '>';
      assert.equal(qcZText(edge + diff, 's'), relation + qcZText(edge, 's'));
    }
  }
  for (const invalid of [NaN, null, Infinity]) assert.equal(qcZText(invalid, 's'), '—');
  assert.equal(qcZText(-5.002, 'SD'), '-5.002SD');
  assert.equal(qcZText(5.001, 'SD'), '+5.001SD');
  assert.equal(qcMeasurement(16.5, 2), '16.50');
  assert.equal(qcMeasurement(16.501, 2), '16.501');
  assert.equal(qcZText(1.238, 's'), '+1.24s');
});

test('Westgard giữ Z gốc cho Excel và định dạng riêng cho PDF', () => {
  const values = [2, 2.002, 3, 3.002, -2.002, -3.002, 3.00000001, NaN];
  const points = values.map(z => ({ z, val: 15 + 0.5 * z, date: '2026-01-01', rules: [], supportRules: [] }));
  const blocks = [{ level: 2, lot: 'L2', analysis: { points } }];
  assert.deepEqual(westgardExportRows(blocks).map(r => r[7]), [...values.slice(0, -1), '—']);
  assert.deepEqual(westgardExportRows(blocks, 'pdf').map(r => r[7]),
    ['2.00', '2.002', '3.00', '3.002', '-2.002', '-3.002', '>3.00', '—']);
});

test('xem lô cũ của mức đã đổi nhiều lô: bảng và dữ liệu xuất có đủ mọi lô cũ', () => {
  const block = (level, lotNo) => ({ level, lotNo, mean: 100, sd: 2, analysis: { points: [{ date: '2026-09-01', runId: '1', val: 100, z: 0,
    verdict: 'ok', rules: [], supportRules: [], accepted: true, runRejected: false, targetMean: 100, targetSd: 2 }] } });
  const levels = [1, 2].map(level => ({ level, mean: 100, sd: 2, lot: 'C' + level }));
  const blocks = displayedWestgardBlocks(levels, { 2: { points: [] } }, [block(1, 'B1'), block(1, 'A1'), block(2, 'B2')], level => level === 1);
  assert.deepEqual(blocks.map(b => [b.level, b.lot, b.previous]), [[1, 'B1', true], [1, 'A1', true], [2, 'C2', false]]);
  assert.deepEqual(westgardExportRows(blocks).map(row => row[1]), ['B1', 'A1']);
});
