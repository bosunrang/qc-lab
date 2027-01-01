import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { contrastRatio, flat } from './helpers/design-tokens.mjs';
import { CHART_INK, CHART_SURFACE, SIGMA_CHART_COLORS, chartLevelColor } from '../renderer/lib/chart-colors.ts';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* Thử cách tìm mặc định. */ }
  }
  return next(specifier, context);
} });
import { levelDash } from '../renderer/lib/qc-marker.ts';
const { drawPeriodCharts, drawMdcChart } = await import('../renderer/lib/sigma-summary-export.ts');
const source = (path) => readFileSync(resolve(import.meta.dirname, path), 'utf8');

// Ghi lại lệnh vẽ của chính hàm xuất báo cáo trước khi mã hoá PNG.
// Đo theo bề ngang từng chuỗi, kể cả dấu âm và phần thập phân.
function capture(t) {
  const images = [];
  const before = globalThis.document;
  t.after(() => { if (before === undefined) delete globalThis.document; else globalThis.document = before; });
  globalThis.document = { createElement() {
    let labels = [], rects = [], points = [], strokes = [];
    let clipped = false, dash = [], from, to, path;
    const lines = [], arcs = [];
    const ctx = new Proxy({
      clip() { clipped = true; },
      restore() { clipped = false; dash = []; },
      setLineDash(pattern) { dash = pattern; },
      beginPath() { from = to = path = undefined; },
      moveTo(x, y) { from = [x, y]; },
      lineTo(x, y) { to = [x, y]; },
      arc(x, y, radius, start, end) { path = { x, y, radius, start, end }; },
      measureText: text => ({ width: text.length * 7 }),
      fillText(text, x, y) {
        const width = this.measureText(text).width;
        labels.push({ text, x, y, width, align: this.textAlign, color: this.fillStyle });
      },
      fillRect(x, y, width, height) { rects.push({ x, y, width, height, color: this.fillStyle }); },
      fill() { points.push(this.fillStyle); if (path) arcs.push({ ...path, clipped, color: this.fillStyle }); },
      stroke() {
        strokes.push(this.strokeStyle);
        if (from && to) lines.push({ from, to, dash, color: this.strokeStyle, clipped });
      },
      strokeRect() { strokes.push(this.strokeStyle); },
    }, { get: (obj, key) => obj[key] ?? (() => {}) });
    return {
      getContext: () => ctx,
      toDataURL() {
        images.push({ labels, rects, points, strokes, lines, arcs, width: this.width / 4, height: this.height / 4 });
        labels = []; rects = []; points = []; strokes = [];
        return 'data:image/png;base64,AA==';
      },
    };
  } };
  return images;
}

function fixture(count, ids, values) {
  return Array.from({ length: count }, (_, i) => ({
    period: new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 7),
    levels: ids.map((level, j) => ({
      level, cv: level, biasEqa: 1, sigma: { tea: 10, sigma: values[j % values.length] },
    })),
  }));
}

test('ảnh Sigma và MDC nhúng vào Excel, PDF giữ màu theo số mức kể cả khi thiếu mức', t => {
  const images = capture(t);
  for (const ids of [[1, 2, 3, 4], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6], [2, 4, 6]]) {
    const periods = fixture(1, ids, ids);
    const palette = ids.map(chartLevelColor);
    drawPeriodCharts(periods, ids);
    const bars = images.pop();
    assert.deepEqual(bars.rects.filter(r => r.y === 14).map(r => r.color), palette);
    assert.deepEqual(bars.rects.slice(1, 5).map(r => r.color), Object.values(SIGMA_CHART_COLORS.bands));
    for (const band of Object.values(SIGMA_CHART_COLORS.bands)) {
      assert.ok(contrastRatio(CHART_INK, band) >= 4.5);
      for (const color of palette) assert.ok(contrastRatio(color, band) >= 3);
    }
    assert.ok(bars.strokes.includes(SIGMA_CHART_COLORS.trendGrid));
    drawMdcChart(periods, ids);
    const { labels, lines, strokes, points } = images.pop();
    const ticks = labels.filter(({ text }) => /^[\d,.]+$/.test(text));
    assert.deepEqual(new Set(ticks.map(tick => tick.align)), new Set(['right', 'center']), 'đủ nhãn cả hai trục MDC');
    for (const tick of ticks) assert.equal(tick.color, flat('--text-tertiary'));
    for (const { text, color } of labels) assert.ok(contrastRatio(color, CHART_SURFACE) >= 4.5, text + ' / ' + color);
    for (const key of ['frame', 'mdcGrid', 'axis']) assert.ok(strokes.includes(SIGMA_CHART_COLORS[key]), key);
    assert.deepEqual(points, palette);
    const samples = lines.filter(line => line.from[1] === 20);
    assert.deepEqual(samples.map(s => s.color), palette);
    assert.deepEqual(samples.map(s => s.dash), ids.map(id => levelDash(id - 1)));
  }
  const code = source('../renderer/lib/sigma-summary-export.ts');
  assert.doesNotMatch(code.slice(code.indexOf('function drawPeriodCharts'), code.indexOf('function download')), /#[0-9a-f]{3,8}\b/i);
});

test('Sigma âm, bằng 0 và dương giữ đúng hướng, nhãn nằm ngoài cột và cách hàng tháng', t => {
  const images = capture(t);
  const ids = [1, 2, 3, 4, 5, 6];
  for (const values of [[7.92, 5.33, 0, -1, -2, -3.5], [-12.8, -2, -1, -3, -5, -4], [96, -.1, 0, 3, 6, 15], [0, 0, 0, 0, 0, 0]]) {
    drawPeriodCharts(fixture(1, ids, values), ids);
    const { rects, labels, height } = images.pop();
    const ticks = labels.filter(l => l.align === 'right');
    const zero = ticks.find(l => l.text === '0').y;
    for (let i = 1; i < ticks.length; i++) assert.ok(Math.abs(ticks[i - 1].y - ticks[i].y) >= 14);
    const month = labels.find(l => l.text === '01/2025');
    assert.ok(month.y < height - 8);
    const bars = rects.filter(r => r.y !== 14 && ids.map(chartLevelColor).includes(r.color));
    const numbers = labels.filter(l => l.align === 'center' && l !== month);
    assert.equal(bars.length, ids.length);
    assert.equal(numbers.length, ids.length);
    values.forEach((value, j) => {
      const bar = bars[j], number = numbers[j];
      assert.equal(number.text, value.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      assert.equal(number.x, bar.x + bar.width / 2);
      assert.ok(number.y > 35 && number.y + 16 < month.y);
      assert.equal(bar.color, chartLevelColor(ids[j]));
      assert.ok(bar.height >= 0);
      if (value < 0) {
        assert.equal(bar.y, zero);
        assert.ok(number.y > bar.y + bar.height + 7);
      } else {
        assert.ok(Math.abs(bar.y + bar.height - zero) < .001);
        assert.ok(number.y < bar.y - 7);
      }
    });
  }
});

for (const count of [4, 5, 6]) {
  test(`Sigma ${count} mức, 12–24 kỳ không che cột, nhãn hay bỏ kỳ khi tách biểu đồ`, t => {
    const images = capture(t);
    const ids = Array.from({ length: count }, (_, i) => i + 1);
    const palette = ids.map(chartLevelColor);
    for (let n = 12; n <= 24; n++) {
      images.length = 0;
      const rows = fixture(n, ids, [6.33, 6.33, 6.33, -13.5, -13.5, -13.5]);
      rows[0].levels[0].sigma.sigma = 18;
      const charts = drawPeriodCharts(rows, ids);
      assert.ok(charts.length > 1);
      assert.equal(images.length, charts.length);
      const months = [], axes = new Set();
      for (const { rects, labels, width } of images) {
        const periods = labels.filter(l => l.text.includes('/'));
        months.push(...periods.map(l => l.text));
        axes.add(JSON.stringify(labels.filter(l => l.align === 'right')));
        const bars = rects.filter(r => r.y !== 14 && palette.includes(r.color));
        const numbers = labels.filter(l => l.align === 'center' && !l.text.includes('/'));
        assert.equal(bars.length, periods.length * count);
        assert.equal(numbers.length, bars.length);
        for (const [i, bar] of bars.entries()) {
          const label = numbers[i];
          assert.equal(bar.color, palette[i % count]);
          assert.ok(label.x - label.width / 2 >= 0 && label.x + label.width / 2 <= width);
          if (!i) continue;
          assert.ok(bars[i - 1].x + bars[i - 1].width < bar.x, 'cột phải tách rời');
          const prev = numbers[i - 1];
          assert.ok(prev.x + prev.width / 2 < label.x - label.width / 2, 'nhãn phải tách rời');
        }
      }
      assert.equal(axes.size, 1, 'mọi nhóm dùng chung thang Sigma');
      assert.deepEqual(months, rows.map(r => r.period.slice(5) + '/' + r.period.slice(0, 4)));
    }
  });
}

test('bản xuất Sigma ghi rõ Ước tính khi số liệu chưa đủ điều kiện', async () => {
  const { gradeLabel } = await import('../renderer/lib/sigma-summary-export.ts');
  const sigma = { sigma: 6.01 };
  assert.equal(gradeLabel({ sigma, qualityDesign: null }), 'Ước tính · Đẳng cấp thế giới');
  assert.equal(gradeLabel({ sigma, qualityDesign: { n: 2, r: 1 } }), 'Đẳng cấp thế giới');
  assert.equal(gradeLabel({ sigma: null, qualityDesign: null }), 'Chưa đủ dữ liệu');
  assert.equal(gradeLabel(undefined), 'Chưa đủ dữ liệu');
});

test('xuất Sigma phân biệt báo cáo kỳ, bảng dữ liệu thô và so sánh các kỳ', () => {
  const page = source('../renderer/pages/SigmaPage.tsx');
  const exporter = source('../renderer/lib/sigma-summary-export.ts');

  assert.match(page, /exportSigmaReportXlsx\(\{ test, instrumentName, periods: \[period\], mode: 'period' \}\)/);
  assert.match(page, /exportSigmaReportXlsx\(\{ test, instrumentName, periods, mode: 'comparison' \}\)/);
  assert.doesNotMatch(page, /comparisonExporting|exportSummary/);
  assert.match(exporter, /BÁO CÁO THEO DÕI SIX SIGMA/);
  assert.match(exporter, /SO SÁNH CÁC KỲ/);
  assert.match(exporter, /const sheetName = onePeriod \? `Kỳ \$\{displayedPeriod\.replace\('\/', '-'\)\}` : 'So sánh các kỳ'/);
  assert.ok(exporter.includes('sigmaFilenames(input.test.name, periods, input.mode, input.instrumentName).xlsx'));
  assert.ok(page.includes("sigmaFilenames(test.name, [period], 'period', instrumentName).pdf"));
  assert.ok(page.includes("sigmaFilenames(test.name, periods, 'comparison', instrumentName).pdf"));
  assert.doesNotMatch(exporter, /sheet\.autoFilter/);
  assert.match(exporter, /import \{ XLSX_COLOR \} from .*report-palette/);
  assert.match(exporter, /size: 10, bold: true, color: \{ argb: XLSX_COLOR\.paper \}.*fgColor: \{ argb: XLSX_COLOR\.sigmaHead \}/);
  assert.match(exporter, /GIẢI THÍCH BẬC SIGMA/);
  assert.match(exporter, /sheet\.mergeCells\(`A\$\{legendStart\}:C\$\{legendStart\}`\)/);
  assert.match(exporter, /sheet\.mergeCells\(row, 2, row, 3\)/);
  assert.match(exporter, /sheet\.mergeCells\(4, 1, periods\.length \+ 3, 1\)/);
  assert.match(exporter, /pattern: 'none'/);
  assert.doesNotMatch(exporter, /style: 'hair'/);
  assert.match(exporter, /Mức \$\{level\}\\nBias \(%\)/);
  assert.match(exporter, /Mức \$\{level\}\\nYield/);
  assert.match(exporter, /function drawPeriodCharts\(periods: SigmaPeriodView\[\], levels: number\[\]\)/);
  const sigmaChartRenderer = exporter.slice(exporter.indexOf('function drawPeriodChart'), exporter.indexOf('function drawMdcChart'));
  assert.doesNotMatch(sigmaChartRenderer, /strokeRect\(x, barTop, barWidth/);
  assert.match(exporter, /function drawMdcChart\(periods: SigmaPeriodView\[\], levels: number\[\]\)/);
  assert.match(exporter, /const label = `Mức \$\{level\}`/);
  assert.doesNotMatch(exporter, /Mỗi màu là một mức QC/);
  assert.match(exporter, /mdcSeries\(periods, levels\)/);
  assert.match(exporter, /renderScale = 4/);
  assert.match(exporter, /BIỂU ĐỒ SIGMA – SO SÁNH CÁC MỨC QC/);
  assert.match(exporter, /BIỂU ĐỒ QUYẾT ĐỊNH PHƯƠNG PHÁP \(MDC\)/);
  assert.match(exporter, /color: \{ argb: XLSX_COLOR\.sigmaHead \}/);
  assert.match(exporter, /chartRow \+= Math\.ceil\(height .*sheet\.properties\.defaultRowHeight\)/);
  assert.match(exporter, /workbook\.addImage\(\{ base64: png, extension: 'png' \}\)/);
  assert.match(exporter, /addChart\([^\n]+mdc\.png, mdc\.width, mdc\.height\)/);
});

test('trạng thái trống Sigma dùng thông báo hệ thống và cho phép thêm kỳ khi có quyền', () => {
  const page = source('../renderer/pages/SigmaPage.tsx');

  assert.match(page, /const noLevels = !operationalLevels\.length && !periods\.length;/);
  assert.match(page, /if \(noLevels\)[\s\S]*Xét nghiệm này chưa có mức QC/);
  assert.match(page, /<EmptyState\s+title="Chưa có kỳ đánh giá"/);
  assert.match(page, /Thêm kỳ đánh giá để ghi nhận CV IQC, Bias EQA\/EQC và theo dõi Sigma/);
  assert.match(page, /const openAddPeriod = writable && operationalLevels\.length > 0 \? \(\) => setAddPeriodOpen\(true\) : undefined/);
  assert.match(page, /action=\{openAddPeriod && <button className="btn teal" onClick=\{openAddPeriod\}>\+ Thêm kỳ<\/button>\}/);
});

test('MDC · 4–6 mức và 12–24 kỳ trùng điểm giữ đủ các phần màu, nhãn và chú giải nét', t => {
  const images = capture(t);
  for (const [n, months] of [[4, 15], [5, 12], [6, 18], [6, 24]]) {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const periods = fixture(months, ids, [-1]);
    for (const period of periods) for (const p of period.levels) {
      p.cv = 30;
      p.biasEqa = 40;
    }
    const { notes, png } = drawMdcChart(periods, ids);
    assert.ok(png);
    const { arcs, labels, lines } = images.pop();
    assert.deepEqual(arcs.map(a => a.color), ids.map(chartLevelColor));
    assert.ok(arcs.every(a => Math.abs(a.end - a.start - 2 * Math.PI / n) < 1e-9));
    assert.equal(notes.length, 1);
    assert.ok(notes[0].includes('Mức ' + ids.join(', ')) && notes[0].includes((n * months) + ' kết quả'));
    for (const id of ids) {
      const matching = lines.filter(line => line.color === chartLevelColor(id));
      const series = matching.find(line => line.clipped);
      const legend = matching.find(line => line.from[1] === 20);
      assert.deepEqual(series.dash, levelDash(id - 1));
      assert.deepEqual(legend.dash, series.dash);
    }
    const bounds = labels.filter(l => l.text.endsWith('σ'));
    assert.equal(bounds.length, 5);
    for (const [i, a] of bounds.entries()) for (const b of bounds.slice(i + 1)) {
      assert.ok(Math.abs(a.y - b.y) >= 14 || a.x + a.width < b.x || b.x + b.width < a.x);
    }
  }
});

test('MDC · điểm trên biên và ở góc giữ nguyên tọa độ, vẽ ngoài vùng cắt đường', t => {
  const images = capture(t);
  const periods = fixture(1, [1, 2, 3], [0]);
  for (const [i, p] of periods[0].levels.entries()) {
    p.cv = [30, 30, 15][i];
    p.biasEqa = [0, 10, 10][i];
  }
  const chart = drawMdcChart(periods, [1, 2, 3]);
  const { arcs, width, height } = images.pop();
  assert.deepEqual([chart.width, chart.height], [width, height]);
  assert.deepEqual(arcs.map(a => [a.x, a.y]), [[742, 330], [742, 42], [400, 42]]);
  assert.ok(arcs.every(a => !a.clipped && a.x + a.radius < width && a.y - a.radius > 0 && a.y + a.radius < height));
  assert.deepEqual(chart.notes, []);
});

test('Sigma sát 0, 3, 4, 5, 6 không bị làm tròn thành ngưỡng trên thẻ, ô số và ảnh xuất', async t => {
  const { sigmaPresentation, formatSigma, sigmaGrade } = await import('../renderer/lib/sigma-scale.ts');
  const images = capture(t);
  for (const n of [0, 3, 4, 5, 6]) {
    const values = [n - 1 / 300, n, n + 1 / 300, n - .0001, n - .000001, n + .000001];
    const expected = [(n - 1 / 300).toFixed(3), n.toFixed(2), (n + 1 / 300).toFixed(3), (n - .0001).toFixed(4), '<' + n.toFixed(2), '>' + n.toFixed(2)];
    assert.deepEqual(values.map(v => formatSigma(v)), expected);
    assert.deepEqual(values.slice(0, 4).map(v => sigmaPresentation(v).numFmt), ['0.000', '0.00', '0.000', '0.0000']);
    assert.equal(sigmaPresentation(values[4]).numFmt.split(';')[0], '"' + expected[4] + '"');
    if (n) assert.notEqual(sigmaGrade(values[0]).color, sigmaGrade(n).color);
    const ids = [1, 2, 3, 4, 5, 6];
    drawPeriodCharts(fixture(1, ids, values), ids);
    const labels = images.pop().labels.map(l => l.text);
    for (const text of expected) assert.ok(labels.includes(text.replace('.', ',')), text);
  }
  assert.equal(formatSigma(null), '—');
});

test('MDC xuất Excel và PDF phân biệt điểm gần nhau với điểm thực sự trùng', t => {
  const images = capture(t);
  const ids = [1, 2];
  const periods = fixture(1, ids, [2.99666667, 3]);
  periods[0].levels.forEach((item, i) => Object.assign(item, { cv: 3, biasEqa: i ? 11 : 11.01, sigma: { tea: 20, sigma: i ? 3 : 2.99666667 } }));
  const chart = drawMdcChart(periods, ids);
  const { strokes, arcs } = images.pop();
  for (const color of ids.map(chartLevelColor)) assert.ok(strokes.includes(color));
  assert.equal(new Set(arcs.filter(a => ids.map(chartLevelColor).includes(a.color)).map(a => a.y)).size, 2);
  const notes = chart.notes.join(' ');
  assert.match(notes, /Điểm gần nhau · Mức 1, 2/);
  assert.doesNotMatch(notes, /Điểm trùng/);
});

test('Sigma đúng nửa bước làm tròn giữ cùng phía ngưỡng trên thẻ, ô Excel và nhãn biểu đồ xuất', async t => {
  const { sigmaPresentation, formatSigma, sigmaGrade } = await import('../renderer/lib/sigma-scale.ts');
  const images = capture(t);
  for (const n of [0, 3, 4, 5, 6]) {
    for (const delta of [-.005, -.0005, -.00005, -.000001, .000001, .00005, .0005, .005]) {
      const v = n + delta;
      const { text, numFmt } = sigmaPresentation(v);
      assert.equal(formatSigma(v, true), text.replace('.', ','));
      if (/^[<>]/.test(text)) {
        assert.equal(text[0], delta < 0 ? '<' : '>');
        assert.ok(numFmt.includes('"' + text + '"'));
      } else {
        assert.equal(Math.sign(Number(text) - n), Math.sign(delta));
        assert.equal(sigmaGrade(Number(text)).label, sigmaGrade(v).label);
        assert.equal(numFmt, '0.' + '0'.repeat(text.split('.')[1].length));
      }
    }
  }
  const ids = [1, 2, 3, 4];
  drawPeriodCharts(fixture(1, ids, [2.9995, 3, 3.9995, 4]), ids);
  const labels = images.pop().labels.map(l => l.text);
  for (const expected of ['2,9995', '3,00', '3,9995', '4,00']) assert.ok(labels.includes(expected));
  for (const n of [2.9995, 3.9995]) assert.equal(sigmaPresentation(n).numFmt, '0.0000');
});

test('Tỷ lệ U/TEa ở hai phía 100% không làm tròn thành đúng ngưỡng', async () => {
  const { formatMuRatio } = await import('../renderer/lib/sigma-scale.ts');
  for (const [ratio, text] of [[.9999, '99.99%'], [1, '100.0%'], [1.0001, '100.01%'], [.99999999, '<100.00%'], [1.00000001, '>100.00%'], [null, '—']]) {
    assert.equal(formatMuRatio(ratio), text);
    assert.equal(formatMuRatio(ratio, true), text.replace('.', ','));
  }
});
