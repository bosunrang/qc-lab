import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { flat } from './helpers/design-tokens.mjs';

const require = createRequire(import.meta.url);
const { calculateReagentComparison } = require('../../app-dist/main/domain/reagent-stats.js');
let server, buildReagentReport, ReagentChart;
before(async () => {
  server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
    appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
  ({ buildReagentReport } = await server.ssrLoadModule('/lib/reagent-report.tsx'));
  ({ ReagentChart } = await server.ssrLoadModule('/components/ReagentChart.tsx'));
});
after(async () => { await server?.close(); });

const identity = { labName: 'Phòng xét nghiệm kiểm thử', labDept: 'Khoa Hoá sinh', labAddress: 'Địa chỉ kiểm thử', logoData: '',
  form: { formCode: 'BM-HC-01', version: '02', effectiveDate: '2026-11-01' } };
function comparison(rows = Array.from({ length: 20 }, (_, i) => [String(10 + i * 5), String((10 + i * 5) * 1.01 + (i % 3) * 0.1)])) {
  return { id: 'selected', reagent: 'Glucose đang chọn', unit: 'mmol/L', lot_old: 'CU-001', lot_new: 'MOI-002', date: '2026-11-11',
    operator: 'Nguyễn Văn Kiểm', sample_type: 'Huyết thanh', bias_target: 6, alpha: 0.05, coverage_confirmed: 1, rows,
    scope: [{ id: 't', name: 'Glucose', instrument_id: 'm', instrument_name: 'Máy A' }],
    result: calculateReagentComparison({ rows, test: { biasTarget: 6, alpha: 0.05, coverageConfirmed: true } }) };
}

test('PDF chứa đủ dữ liệu của phép so sánh được truyền vào và hai biểu đồ giống màn hình', () => {
  const selected = comparison();
  const html = buildReagentReport(selected, identity);
  for (const text of ['Glucose đang chọn', 'mmol/L', 'CU-001', 'MOI-002', '11/11/2026', 'Nguyễn Văn Kiểm', 'Huyết thanh',
    'BM-HC-01', 'Khoa Hoá sinh', 'Bias mong muốn (%)', 'Mức ý nghĩa', 'Đã xác nhận theo SOP', 'Xét nghiệm áp dụng', 'Glucose · Máy A',
    'Dữ liệu đo bắt cặp', 'Kết quả thống kê', 'Phương sai', 'Bậc tự do', 'Giá trị t', 'một phía', 'hai phía',
    'Passing-Bablok', 'OLS', 'Chênh lệch tương đối TB', 'Tiêu chí chấp nhận', 'Kết luận: Đạt tiêu chí sàng lọc phần mềm',
    'Biểu đồ tương quan', 'Biểu đồ Bland-Altman', 'NGƯỜI LẬP BÁO CÁO', 'PHÊ DUYỆT']) assert.ok(html.includes(text), text);
  assert.equal((html.match(/<tr>/g) || []).length, 21, 'giữ đủ 20 cặp và một hàng tiêu đề');
  assert.equal((html.match(/class="rc-crit-item"/g) || []).length, 7);
  for (const [oldValue, newValue] of selected.rows) {
    assert.ok(html.includes(`<td>${oldValue}</td><td>${newValue}</td>`));
  }
  for (const mode of ['scatter', 'bland']) {
    const svg = renderToStaticMarkup(createElement(ReagentChart, { mode, result: selected.result, lotOld: selected.lot_old, lotNew: selected.lot_new }));
    assert.ok(html.includes(svg), `biểu đồ ${mode} khớp chính component trên màn hình`);
  }
  const other = buildReagentReport({ ...selected, reagent: 'Creatinine khác', lot_old: 'KHAC-003' }, identity);
  assert.ok(!other.includes('Glucose đang chọn'));
  assert.ok(!other.includes('CU-001'));
});

test('S01 · PDF ghi Bias từng vùng, trạng thái chờ xem xét và quyết định của quản trị viên', () => {
  const row = comparison(Array.from({ length: 20 }, (_, i) => [String(100 + i), String(100 + i + (i < 10 ? 20 : -20))]));
  assert.equal(row.result.needsReview, true);
  const waiting = buildReagentReport(row, identity);
  assert.ok(waiting.includes('Chưa có quyết định của quản trị viên'));
  assert.ok(waiting.includes('chạm hoặc vượt ngưỡng'));
  const decided = buildReagentReport({ ...row, zone_review: { at: '2026-11-12T01:00:00Z', by: 'Trưởng khoa', user_id: 'a', reason: 'Đã đối chiếu SOP-01', basis: 'Ngưỡng 6%' } }, identity);
  for (const text of ['Đồng ý dùng làm căn cứ đổi lô', 'Trưởng khoa', 'Đã đối chiếu SOP-01']) assert.ok(decided.includes(text), text);
  assert.ok(!decided.includes('Chưa có quyết định'));
  assert.ok(!buildReagentReport(comparison(), identity).includes('Xem xét Bias theo vùng nồng độ'));
});

test('Tương quan hai lô · cắt đường hồi quy tại khung, giữ đúng độ dốc trên màn hình và PDF', () => {
  const selected = comparison([['131.4', '130.5'], ['135.6', '136.1'], ['136.7', '135.8'], ['140.2', '141.3'], ['140.6', '141.2']]);
  const draw = pb => renderToStaticMarkup(createElement(ReagentChart, {
    mode: 'scatter', result: { ...selected.result, pb }, lotOld: selected.lot_old, lotNew: selected.lot_new,
  }));
  const coords = line => [...line.matchAll(/ [xy][12]="([^"]+)"/g)].map(match => Number(match[1]));
  const regression = svg => svg.match(/<line data-reference="passing-bablok"[^>]+>/)?.[0];
  const svg = draw(selected.result.pb);
  assert.ok(buildReagentReport(selected, identity).includes(svg));
  // Đường y = x nối đúng hai góc, dùng làm mốc độc lập với kích thước biểu đồ.
  const [left, bottom, right, top] = coords(svg.match(/<line [^>]*stroke-dasharray="5 4"[^>]*>/)[0]);
  const [x1, y1, x2, y2] = coords(regression(svg));
  assert.ok(left < x1 && x1 < x2 && x2 < right);
  assert.ok(Math.abs(y1 - bottom) < 1e-8 && Math.abs(y2 - top) < 1e-8);
  assert.ok(Math.abs((right - left) / (x2 - x1) - selected.result.pb.b) < 1e-8);
  const descending = coords(regression(draw({ a: 408, b: -2 })));
  assert.ok(left < descending[0] && descending[2] < right);
  assert.ok(Math.abs(descending[1] - top) < 1e-8 && Math.abs(descending[3] - bottom) < 1e-8);
  const horizontal = coords(regression(draw({ a: 135, b: 0 })));
  assert.equal(horizontal[0], left);
  assert.equal(horizontal[2], right);
  assert.equal(horizontal[1], horizontal[3]);
  for (const fit of [null, { a: 200, b: 0 }, { a: 50, b: 1 }]) assert.equal(regression(draw(fit)), undefined);
});

test('Bland–Altman dùng màu chữ cho nhãn Bias, giữ màu đường vẽ và điểm ở độ đục đầy đủ', () => {
  const svg = renderToStaticMarkup(createElement(ReagentChart, { mode: 'bland', result: comparison().result }));
  const label = svg.match(/<text [^>]*fill="([^"]+)"[^>]*>Bias /);
  assert.equal(label?.[1], flat('--warning-text'));
  assert.ok(svg.includes('stroke="' + flat('--warning-accent') + '"'));
  const points = svg.match(/<circle [^>]+>/g);
  assert.equal(points.length, 20);
  for (const point of points) {
    assert.ok(point.includes('fill="' + flat('--warning-accent') + '"'));
    assert.doesNotMatch(point, /opacity="(?!1")/);
  }
});

test('PDF giữ dòng nhập thiếu và không tạo kết quả hay biểu đồ khi chưa đủ cặp', () => {
  const html = buildReagentReport(comparison([['10', '11'], ['12', ''], ['', '13'], ['', '']]), identity);
  assert.ok(html.includes('<td>2</td><td>12</td><td>—</td><td>—</td><td>—</td>'));
  assert.ok(html.includes('Chưa đủ dữ liệu để kết luận'));
  assert.ok(html.includes('Chưa có biểu đồ'));
  assert.ok(!html.includes('<svg'));
  assert.ok(!html.includes('Kết luận: Đạt'));
});

test('PDF thoát ký tự HTML trong thông tin, số lô, dữ liệu nhập và nhãn trục', () => {
  const selected = comparison();
  const html = buildReagentReport({ ...selected, reagent: '<script>alert(1)</script>', operator: '<img src=x onerror=alert(1)>',
    lot_old: '<svg onload=alert(1)>', rows: [...selected.rows, ['<b>lỗi</b>', '']] }, identity);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<svg onload='));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;b&gt;lỗi&lt;/b&gt;'));
});

test('PDF giữ kết luận chưa đủ điều kiện và không đạt, kể cả t không xác định', () => {
  for (const factor of [1.01, 2]) {
    const selected = comparison(Array.from({ length: 5 }, (_, i) => [String(10 + i * 10), String((10 + i * 10) * factor)]));
    const html = buildReagentReport(selected, identity);
    assert.ok(html.includes(factor === 2 ? 'Kết luận: Hai lô hoá chất có khác biệt' : 'Kết luận: Chưa đủ điều kiện sàng lọc'));
  }
  const html = buildReagentReport(comparison(Array.from({ length: 20 }, (_, i) => [String(i + 10), String(i + 11)])), identity);
  assert.ok(html.includes('Không tính được kiểm định t'));
  assert.ok(!html.includes('∞'));
  assert.ok(!html.includes('NaN'));
});

test('Bland–Altman · hiệu số cố định chỉ vẽ một đường và một nhãn trên màn hình và PDF', () => {
  for (const offset of [0, 1, -1]) {
    const selected = comparison(Array.from({ length: 20 }, (_, i) => [String(10 + i * 5), String(10 + i * 5 + offset)]));
    const svg = renderToStaticMarkup(createElement(ReagentChart, { mode: 'bland', result: selected.result }));
    assert.equal((svg.match(/data-reference=/g) ?? []).length, 1);
    assert.ok(svg.includes('Bias = hai giới hạn'));
    assert.ok(svg.includes('>' + String(-offset) + '</tspan>'));
    assert.ok(buildReagentReport(selected, identity).includes(svg));
  }
});

test('Bland–Altman · tách ba nhãn sát nhau, không thay đổi tung độ đường tham chiếu', () => {
  const selected = comparison();
  const result = { ...selected.result, md: 0, sdd: .0001, d: [-1, 1, ...Array(18).fill(0)] };
  const svg = renderToStaticMarkup(createElement(ReagentChart, { mode: 'bland', result }));
  const groups = [...svg.matchAll(/<g data-reference="[^"]+"><line [^>]*y1="([^"]+)".*?<text [^>]*y="([^"]+)"/g)];
  assert.equal(groups.length, 3);
  for (const i of [1, 2]) {
    const step = Number(groups[i][1]) - Number(groups[i - 1][1]);
    assert.ok(step > 0 && step < 1);
    assert.ok(Number(groups[i][2]) - Number(groups[i - 1][2]) >= 18);
  }
  assert.ok(buildReagentReport({ ...selected, result }, identity).includes(svg));
});
