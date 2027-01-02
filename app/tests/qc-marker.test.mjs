// U6: biểu đồ Levey-Jennings không dùng màu làm tín hiệu duy nhất.
// - Đạt, Cảnh báo, Loại mỗi loại một hình (tròn, tam giác, vuông).
// - Biểu đồ nhiều mức tách mức bằng kiểu nét, không bằng hình.
// - Điểm Loại ghi tên luật, nhãn không đè lên nhau.
// - Mọi chỗ vẽ điểm trong QcChart đi qua `traceMarker`, không tự vẽ chấm tròn.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { qcLegendHtml, qcLegendItems, qcLegendText } from '../renderer/lib/qc-legend.ts';
import { levelDash, markerShape, markerSize, pickRejectLabels, rejectRuleLabel, traceMarker } from '../renderer/lib/qc-marker.ts';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('mỗi kết luận một hình, Cảnh báo và Loại khác hình nhau', () => {
  assert.equal(markerShape('ok'), 'circle');
  assert.equal(markerShape('none'), 'circle');
  assert.equal(markerShape('warn'), 'triangle');
  assert.equal(markerShape('rej'), 'square');
  assert.ok(markerSize('warn') > markerSize('ok') && markerSize('rej') > markerSize('ok'), 'điểm bất thường to hơn điểm Đạt');
});

test('traceMarker vẽ đúng hình, tam giác lấy trọng tâm làm tâm', () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });
  traceMarker(ctx, 'square', 10, 20, 5);
  assert.deepEqual(calls, [['beginPath'], ['rect', 5, 15, 10, 10]]);
  calls.length = 0;
  traceMarker(ctx, 'triangle', 0, 0, 6);
  const vertices = calls.filter(([name]) => name === 'moveTo' || name === 'lineTo').map(([, x, y]) => [x, y]);
  assert.equal(vertices.length, 3);
  const cx = vertices.reduce((s, [x]) => s + x, 0) / 3, cy = vertices.reduce((s, [, y]) => s + y, 0) / 3;
  assert.ok(Math.abs(cx) < 1e-9 && Math.abs(cy) < 1e-9, 'trọng tâm tam giác trùng toạ độ điểm');
  assert.equal(calls.at(-1)[0], 'closePath');
});

test('sáu mức có sáu kiểu nét khác nhau, mức 1 nét liền', () => {
  const dashes = [0, 1, 2, 3, 4, 5].map((i) => JSON.stringify(levelDash(i)));
  assert.equal(new Set(dashes).size, 6);
  assert.deepEqual(levelDash(0), []);
  const dash = levelDash(1); dash.push(99);
  assert.notDeepEqual(levelDash(1), dash, 'trả bản sao, người gọi sửa không ảnh hưởng bảng gốc');
});

test('nhãn luật của điểm Loại: tối đa hai luật', () => {
  assert.equal(rejectRuleLabel(['1-3s']), '1-3s');
  assert.equal(rejectRuleLabel(['2-2s', 'R-4s']), '2-2s, R-4s');
  assert.equal(rejectRuleLabel(['1-3s', '2-2s', 'R-4s']), '1-3s, 2-2s…');
  assert.equal(rejectRuleLabel([]), '');
});

test('nhãn cùng phía chồng nhau thì bỏ nhãn sau, khác phía thì giữ cả hai', () => {
  const picked = pickRejectLabels([
    { x: 100, above: true, width: 30 },
    { x: 110, above: true, width: 30 }, // đè nhãn đầu → bỏ
    { x: 112, above: false, width: 30 }, // phía dưới, chưa có nhãn → giữ
    { x: 160, above: true, width: 30 }, // cách đủ xa → giữ
  ]);
  assert.deepEqual(picked, [0, 2, 3]);
});

test('QcChart vẽ mọi điểm qua traceMarker, không còn chấm tròn tự vẽ', () => {
  const source = fs.readFileSync(path.join(APP, 'renderer', 'components', 'QcChart.tsx'), 'utf8');
  assert.doesNotMatch(source, /ctx\.arc\(/);
  assert.equal(source.match(/setLineDash\(dashes\[li\]\)/g)?.length, 2, 'đường và chú giải nhiều mức dùng kiểu nét theo mức');
  // Kết luận do luật quyết định, không do khoảng SD: điểm trong ±3SD vẫn bị loại theo 2-2s/R-4s.
  const legend = qcLegendItems().map(item => item.detail).join(' ');
  assert.match(source, /qcLegendItems\(events.length > 0\)/);
  assert.doesNotMatch(legend, /ngoài 3SD|2–3SD|Trong ±2SD/, 'chú giải không gắn kết luận với khoảng SD');
  assert.match(legend, /Loại bỏ theo luật Westgard/);
  for (const file of ['pages/entry/EntryLjPanel.tsx', 'pages/WestgardPage.tsx']) {
    assert.match(fs.readFileSync(path.join(APP, 'renderer', file), 'utf8'), /<QcChartLegend events=\{shownEvents\} \/>/, `${file} có chú giải hình điểm và vạch sự kiện máy`);
  }
});

test('Chú giải trên màn hình, PDF và Excel dùng cùng nhãn, ẩn vạch khi không có sự kiện', () => {
  for (const hasEvents of [false, true]) {
    const labels = ['Đạt', 'Cảnh báo', 'Loại bỏ', 'Không tính thống kê'];
    if (hasEvents) labels.push('Sự kiện máy');
    assert.deepEqual(qcLegendItems(hasEvents).map(item => item.label), labels);
    assert.deepEqual([...qcLegendHtml(hasEvents).matchAll(/<span class="[^"]+">([^<]+)<\/span>/g)].map(m => m[1]), labels);
    const symbols = ['●', '▲', '■', '○', '┆'];
    assert.equal(qcLegendText(hasEvents), 'Z-score  ·  ' + labels.map((label, i) => symbols[i] + ' ' + label).join('     '));
  }
});

test('PDF Westgard có biểu đồ L-J tổng hợp đặt trên bảng số liệu', () => {
  const chart = fs.readFileSync(path.join(APP, 'renderer', 'components', 'QcChart.tsx'), 'utf8');
  const page = fs.readFileSync(path.join(APP, 'renderer', 'pages', 'WestgardPage.tsx'), 'utf8');
  // Ảnh in vẽ bằng chính `drawMulti()` của biểu đồ trên màn hình, không có bản vẽ thứ hai.
  assert.match(chart, /export function renderQcMultiChartPng\([\s\S]*?drawMulti\(ctx, width, height, series, legend, events, false\);/);
  const printPdf = page.slice(page.indexOf('async function exportReport('), page.indexOf('printHtmlToPdf(html'));
  assert.match(printPdf, /renderQcMultiChartPng\(multiSeries, shownEvents\)/, 'bản xuất dùng cùng các đường và vạch đang xem trên màn hình');
  assert.match(printPdf, /\$\{chart\}\$\{events\}<table>/, 'biểu đồ đứng ngay trên bảng số liệu');
  assert.match(printPdf, /qcLegendHtml\(eventNotes\.length > 0\)/);
  const westgardBook = fs.readFileSync(path.join(APP, 'renderer', 'lib', 'westgard-workbook.ts'), 'utf8');
  assert.match(westgardBook, /qcLegendText\(report\.eventNotes\.length > 0\)/);
  const iqc = fs.readFileSync(path.join(APP, 'renderer', 'lib', 'iqc-report.ts'), 'utf8');
  const workbook = fs.readFileSync(path.join(APP, 'renderer', 'lib', 'iqc-workbook.ts'), 'utf8');
  assert.match(iqc, /qcLegendHtml\(\)/);
  assert.match(workbook, /qcLegendText\(\)/);
});
