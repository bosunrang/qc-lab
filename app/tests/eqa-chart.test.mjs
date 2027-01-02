// Ghi lệnh canvas thật của QcChart: kiểm tra trục, khoảng thiếu và giới hạn
// theo mẫu. Các ca này không tính lại xếp loại ngoại kiểm.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { parse } from 'postcss';
import * as colors from '../renderer/lib/chart-colors.ts';
import * as marker from '../renderer/lib/qc-marker.ts';
import { chartDocument, flat } from './helpers/design-tokens.mjs';

function render(points, comparison, width = 1200, height = 340) {
  const source = readFileSync(new URL('../renderer/components/QcChart.tsx', import.meta.url), 'utf8');
  const code = [
    source.match(/const LJ = \{[^}]+\} as const;/)[0],
    source.slice(source.indexOf('function isRunCollateral('), source.indexOf('export interface QcChartCusum')),
    source.slice(source.indexOf('function geometry('), source.indexOf('export interface QcMultiLevelSeries')),
  ].join('\n');
  const shapes = [], rectangles = [], paths = [], texts = [], placed = [];
  let currentPath = [], dash = [];
  const ctx = new Proxy({ fillStyle: '', strokeStyle: '' }, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'beginPath') return () => { currentPath = []; };
      if (key === 'moveTo' || key === 'lineTo') return (...args) => { currentPath.push([key, ...args]); };
      if (key === 'setLineDash') return (value) => { dash = [...value]; };
      if (key === 'stroke') return () => paths.push({ color: target.strokeStyle, dash: [...dash], path: [...currentPath] });
      if (key === 'fill') return () => { if (shapes.length) shapes.at(-1).color = target.fillStyle; };
      if (key === 'fillRect') return (...args) => rectangles.push({ color: target.fillStyle, box: args });
      if (key === 'fillText') return (text, x, y) => { texts.push(text); placed.push({ text, x, y, color: target.fillStyle }); };
      if (key === 'measureText') return (text) => ({ width: text.length * 6 });
      return () => {};
    },
  });
  const context = vm.createContext({
    ...colors, BANDS: [], vnDayMonth: (d) => d, ...marker, ...chartDocument,
    traceMarker: (pen, shape, x, y, radius) => { shapes.push({ shape, x, y, radius }); pen.beginPath(); },
  });
  vm.runInContext(stripTypeScriptTypes(code), context);
  context.drawLJ(ctx, width, height, points, undefined, undefined, 2, comparison);
  return { shapes, rectangles, paths, texts, placed, scale: context.comparisonScale(points, comparison) };
}

const point = (z, verdict = 'ok') => ({ date: '2026-09-20', runId: 'r', val: 10, z, verdict, rules: [] });
const profile = (over = {}) => ({ title: 'Ngoại kiểm', xTitle: 'Đợt / mẫu', unit: 'z', warning: 2, rejection: 3, labels: ['Đợt 1 · A', 'Đợt 2 · A', 'Đợt 3 · A'], selectedIndex: -1, ...over });

// Đo màu tô điểm do drawLJ phát ra, kể cả khi hằng số canvas và token CSS
// tình cờ trùng màu với một vai trò khác.
for (const [verdict, selector, file, token] of [
  ['warn', '.qc-mark.warn', 'app.css', '--warning-accent'],
  ['rej', '.qc-mark.rej', 'app.css', '--chart-point-reject'],
  ['none', '.eqa-chart-unrated', 'pages/eqa.css', '--chart-point-neutral'],
]) {
  test(`chú giải ${selector} dùng ${token} và khớp màu điểm trên canvas`, () => {
    const css = parse(readFileSync(new URL('../renderer/styles/' + file, import.meta.url), 'utf8'));
    let background;
    css.walkRules(selector, rule => rule.walkDecls('background', d => { background = d.value; }));
    assert.equal(background, `var(${token})`);
    const { shapes } = render([point(15, verdict)], profile({
      unit: '%', warning: null, rejection: null, limits: [verdict === 'none' ? null : 10],
    }));
    assert.equal(shapes[0].color, flat(token));
  });
}

test('ngoại kiểm dùng hình điểm QC, không ép điểm vượt giới hạn về biên', () => {
  const { shapes, texts, scale } = render([point(0), point(2.5, 'warn'), point(4.2, 'rej')], profile());
  assert.deepEqual(shapes.map((p) => p.shape), ['circle', 'triangle', 'square']);
  assert.ok(scale.limit > 4.2);
  const expectedY = 34 + (scale.limit - 4.2) / (2 * scale.limit) * (340 - 34 - 48);
  assert.ok(Math.abs(shapes[2].y - expectedY) < 0.01);
  assert.ok(texts.includes('+3'));
  assert.ok(!texts.some((t) => t.startsWith('z ')), 'không lặp nhãn trục Y bên phải');
  assert.ok(!texts.some((t) => /SD|Levey-Jennings|Westgard/.test(t)), 'nhãn không giả thành nội kiểm');
});

test('dải ngoại kiểm theo ngưỡng được truyền, không viết cứng ±2/±3', () => {
  const { rectangles, texts, scale } = render([point(0)], profile({ warning: 1.5, rejection: 2.5 }));
  const amber = rectangles.find((r) => r.color === colors.CHART_WARN_BAND);
  const expectedTop = 34 + (scale.limit - 2.5) / (2 * scale.limit) * (340 - 34 - 48);
  assert.ok(Math.abs(amber.box[1] - expectedTop) < 0.01);
  assert.ok(texts.includes('+1.5'));
  assert.ok(texts.includes('+2.5'));
});

test('phần trăm giữ trục thật, ngắt đường tại mẫu thiếu và TEa riêng từng mẫu', () => {
  const { shapes, paths, texts, rectangles } = render([point(-20, 'warn'), point(NaN, 'none'), point(35)], profile({
    unit: '%', warning: null, rejection: null, limits: [10, null, 40],
  }));
  assert.equal(shapes.length, 2, 'không vẽ số 0 cho mẫu thiếu');
  const line = paths.find((p) => p.color === colors.CHART_TEAL);
  assert.deepEqual(line.path.map((p) => p[0]), ['moveTo', 'moveTo'], 'không nối xuyên khoảng thiếu');
  const limits = paths.filter((p) => p.color === colors.CHART_LIMIT_LINE && p.dash.join(',') === '6,4');
  assert.equal(limits.length, 4, 'chỉ hai cặp ±TEa của hai mẫu đã có giới hạn');
  assert.equal(rectangles.filter((r) => r.color === colors.CHART_OK_BAND).length, 2);
  assert.ok(texts.some((t) => t.endsWith('%')));
  assert.ok(!texts.some((t) => t.includes('SD')));
});

test('một mẫu nằm giữa trục, giữ đủ nhãn đợt/mẫu và viền chọn', () => {
  const { shapes, texts } = render([point(-0.01)], profile({ selectedIndex: 0, labels: ['Đợt 9 · 09-01'] }));
  assert.equal(shapes.length, 2, 'viền chọn và điểm được vẽ trên cùng tâm');
  assert.equal(shapes[0].x, shapes[1].x);
  assert.equal(shapes[1].x, 56 + (1200 - 56 - 24) / 2);
  assert.ok(texts.includes('Đợt 9 · 09-01'));
});

test('nhãn điểm không chấp nhận ở cuối trục nằm trong vùng vẽ, điểm không sát mép trên', () => {
  const rej = { ...point(3.4, 'rej'), rules: ['Không chấp nhận'] };
  const { placed, shapes, scale } = render([point(1), point(1.2), rej], profile({ selectedIndex: 2 }));
  const label = placed.find((t) => t.text === 'Không chấp nhận');
  const width = 'Không chấp nhận'.length * 6;
  assert.ok(label.x + width / 2 <= 1200 - 24, 'không tràn khỏi vùng vẽ bên phải');
  assert.ok(scale.limit >= 3.9, 'chừa ít nhất 0,5 z trên điểm cao nhất');
  const ring = shapes.find((p) => p.radius > shapes.at(-1).radius);
  assert.ok(ring.y - ring.radius >= 34, 'viền chọn nằm trọn trong vùng vẽ');
});

test('ngoại kiểm: hai nhãn ở hai phía không che đường nối chéo trong biểu đồ thấp', () => {
  const text = 'Không chấp nhận';
  const points = [-3.2, 3.4].map(z => ({ ...point(z, 'rej'), rules: [text] }));
  const { placed, shapes } = render(points, profile({ groups: [0, 1], groupLabels: ['A', 'B'] }), 680, 188);
  const labels = placed.filter(label => label.text === text);
  assert.equal(labels.length, 2);
  const [a, b] = shapes;
  for (const label of labels) {
    const edge = label.x + (label.x === a.x ? 1 : -1) * text.length * 3;
    const lineY = a.y + (b.y - a.y) * (edge - a.x) / (b.x - a.x);
    assert.ok(Math.abs(label.y - lineY) > 9, 'đường nối phải nằm ngoài nhãn');
  }
});

test('gom theo đợt: mẫu cùng đợt đứng sát nhau, chỉ nối mẫu cùng thứ tự giữa các đợt, có vạch năm', () => {
  // Hai đợt năm 2025 và một đợt năm 2026, mỗi đợt hai mẫu A, B.
  const points = [point(1), point(-1), point(1.2), point(-1.2), point(0.5), point(-0.5)];
  const { shapes, paths, texts } = render(points, profile({
    labels: ['Đ1 · A', 'Đ1 · B', 'Đ2 · A', 'Đ2 · B', 'Đ1 · A', 'Đ1 · B'],
    groups: [0, 0, 1, 1, 2, 2], groupLabels: ['Đ1 / 2025', 'Đ2 / 2025', 'Đ1 / 2026'], groupBreaks: [2],
  }));
  const xs = shapes.map((p) => p.x);
  assert.ok(xs[1] - xs[0] < 30 && xs[2] - xs[1] > 100, 'khoảng trong đợt hẹp hơn hẳn khoảng giữa các đợt');
  const line = paths.find((p) => p.color === colors.CHART_TEAL);
  const moves = line.path.filter((p) => p[0] === 'moveTo').map((p) => p[1]);
  assert.deepEqual(moves, [xs[0], xs[1]], 'hai đường: một cho mẫu A, một cho mẫu B');
  assert.ok(!line.path.some((p, i) => i && p[0] === 'lineTo' && p[1] === xs[1] && line.path[i - 1][1] === xs[0]), 'không nối A với B trong cùng đợt');
  const yearLine = paths.find((p) => p.color === colors.CHART_INK && p.dash.join(',') === '3,4');
  assert.ok(yearLine && yearLine.path[0][1] > xs[3] && yearLine.path[0][1] < xs[4], 'vạch năm nằm giữa đợt 2/2025 và đợt 1/2026');
  assert.ok(texts.includes('Đ1 / 2025') && texts.includes('Đ1 / 2026'), 'nhãn trục X theo đợt');
});

test('vượt TEa là tam giác cảnh báo, không thay thế đánh giá z của nhà cung cấp', async () => {
  const { teaTone } = await import('../renderer/pages/eqa/tea-display.ts');
  assert.deepEqual([true, false, null].map(teaTone), ['ok', 'warn', 'none']);
  const samples = [point(1.5, teaTone(true)), { ...point(1.501, teaTone(false)), rules: ['Vượt TEa'] }, point(-2, teaTone(null))];
  const { shapes, placed } = render(samples, profile({ unit: '%', limits: [1.5, 1.5, null] }));
  assert.deepEqual(shapes.map(s => s.shape), ['circle', 'triangle', 'circle']);
  assert.equal(shapes[1].color, flat('--warning-accent'));
  assert.equal(placed.find(s => s.text === 'Vượt TEa').color, flat('--warning-text'));
  const official = render([point(3, 'rej')], profile()).shapes[0];
  assert.equal(official.shape, 'square');
  assert.equal(official.color, flat('--chart-point-reject'));
});

test('đợt không có kết quả làm đứt mọi đường mẫu, không nối qua khoảng trống', () => {
  const points = [point(1), point(-1), point(NaN, 'none'), point(1.2), point(-1.2), point(1), point(-1)];
  const { shapes, paths } = render(points, profile({ labels: points.map((_, i) => String(i)), groups: [0, 0, 1, 2, 2, 3, 3], groupLabels: ['1', '2', '3', '4'] }));
  assert.equal(shapes.length, 6, 'đợt trống không vẽ điểm');
  const line = paths.find(p => p.color === colors.CHART_TEAL).path.filter(p => p[0] === 'moveTo' || p[0] === 'lineTo');
  assert.deepEqual(line.map(p => p[0]), ['moveTo', 'moveTo', 'lineTo', 'moveTo', 'moveTo', 'lineTo']);
  assert.ok(shapes[2].x - shapes[0].x > 1.5 * (shapes[4].x - shapes[2].x), 'giữ chỗ cho đợt trống');
});
