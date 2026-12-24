import assert from 'node:assert/strict';
import test from 'node:test';
import { contrastRatio } from './helpers/design-tokens.mjs';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try { return next(`${specifier}.ts`, context); } catch { /* Vite tự nối đuôi khi chạy trong app. */ }
  }
  return next(specifier, context);
} });
const { DETAIL_HEADERS, detailRow, iqcLevelGroups, iqcChartSeries, buildIqcPrintHtml } = await import('../renderer/lib/iqc-report.ts');
const { buildIqcWorkbook, iqcSheetNames } = await import('../renderer/lib/iqc-workbook.ts');
const identity = { labName: 'Phòng xét nghiệm', labDept: '', labAddress: '', logoData: '', form: { formCode: 'BM-NK-01', version: '1.0', effectiveDate: '' } };
const row = (over = {}) => ({ id: 'p1', test_id: 't1', level: 1, date: '2026-11-02', run_id: '1', val: 10, lot: 'A', note: '', operator_name: 'KTV', voided: 0, void_reason: '', target_mean: 10, target_sd: 1, z: 0, verdict: 'ok', rules: [], accepted: true, run_rejected_by: [], ...over });

test('dòng Excel và PDF cùng ghi kết luận liên mức, không coi điểm đã huỷ là đạt', () => {
  const points = [row({ z: 0.001, accepted: false, run_rejected_by: [2] }), row({ voided: 1, void_reason: 'Nhập nhầm' })];
  const [excluded, voided] = points.map(detailRow);
  assert.equal(excluded.length, DETAIL_HEADERS.length);
  assert.equal(excluded[5], 'Loại bỏ · Lần chạy bị loại ở Mức 2');
  assert.deepEqual(voided.slice(4), ['—', '—', 'KTV', 'Đã huỷ: Nhập nhầm']);
  const html = buildIqcPrintHtml({ identity, label: 'Glucose', from: '', to: '', points, nce: null, charts: [] });
  assert.ok(html.includes(excluded[5]));
  assert.ok(html.includes(voided[7]));
});

test('báo cáo nội kiểm: nhóm từng mức và chỉ giữ đúng khoảng ngày, thứ tự run tự nhiên', () => {
  const points = [row({ id: 'late', date: '2026-11-04' }), row({ id: 'm2', level: 2 }), row({ id: 'r10', run_id: '10' }), row({ id: 'r2', run_id: '2' }), row({ id: 'early', date: '2026-10-31' })];
  const groups = iqcLevelGroups(points, '2026-11-01', '2026-11-03');
  assert.deepEqual(groups.map((group) => group.level), [1, 2]);
  assert.deepEqual(groups[0].points.map((point) => point.id), ['r2', 'r10']);
  assert.equal(points[0].id, 'late', 'không sửa mảng dữ liệu nguồn');
});

test('biểu đồ báo cáo: không nối khác lô, không vẽ điểm huỷ/chưa đánh giá và giữ kết luận liên mức', () => {
  const points = [row(), row({ id: 'old-lot', lot: 'B' }), row({ id: 'm2', level: 2, lot: 'C', verdict: 'warn', z: 2.5, rules: ['1-2s'], accepted: false, run_rejected_by: [1] }), row({ id: 'void', voided: 1 }), row({ id: 'none', verdict: 'none', z: null }), row({ id: 'outside', date: '2026-12-01' })];
  const series = iqcChartSeries(points, '2026-11-01', '2026-11-10');
  assert.deepEqual(series.map((item) => [item.level, item.lot, item.points.length]), [[1, 'A', 1], [1, 'B', 1], [2, 'C', 1]]);
  assert.deepEqual(series[2].points[0].runRejectedBy, [1]);
  assert.equal(series[2].points[0].accepted, false);
  assert.equal(series[2].points[0].verdict, 'warn');
});

test('trang in: bảng riêng từng mức, có điểm huỷ/lý do, chú giải và ký duyệt; dữ liệu được escape', () => {
  const html = buildIqcPrintHtml({ identity, label: 'Chloride <Cl>', from: '2026-11-01', to: '2026-11-10', nce: null,
    points: [row(), row({ id: 'm2', level: 2, val: 200 }), row({ id: 'void', voided: 1, void_reason: 'Nhập nhầm <giá trị>' }), row({ id: 'none', z: null, verdict: 'none', accepted: false })], charts: ['data:image/png;base64,aGVsbG8='] });
  const m1 = /<section class="iqc-level" data-qc-level="1">([\s\S]*?)<\/section>/.exec(html)?.[1];
  const m2 = /<section class="iqc-level" data-qc-level="2">([\s\S]*?)<\/section>/.exec(html)?.[1];
  assert.ok(m1 && m2);
  assert.doesNotMatch(m1, /<td>200<\/td>/);
  assert.match(m2, /<td>200<\/td>/);
  assert.match(m1, /<thead><tr><th class="level-heading"/);
  assert.match(m1, /Đã huỷ: Nhập nhầm &lt;giá trị&gt;/);
  assert.match(html, /tr\.voided td\{color:var\(--report-muted-text\);text-decoration:line-through\}/);
  assert.match(html, /tr\.voided td:last-child\{text-decoration:none\}/);
  const muted = /--report-muted-text:(#[a-f0-9]{6})/i.exec(html)?.[1];
  assert.ok(muted && contrastRatio(muted, '#ffffff') >= 4.5, 'cả lý do huỷ và dữ liệu gạch ngang phải đủ đậm');
  assert.match(html, /Chloride &lt;Cl&gt;/);
  assert.match(html, /Có 1 điểm chưa đủ dữ liệu đánh giá/);
  assert.match(html, /alt="Biểu đồ Levey-Jennings tổng hợp trong khoảng ngày báo cáo"/);
  assert.match(html, /NGƯỜI LẬP BÁO CÁO/);
  assert.doesNotMatch(html, /Phụ lục NCE|NaN|Infinity/);
});

test('trang in: khoảng rỗng và chỉ có dữ liệu chưa đánh giá không tạo biểu đồ giả', () => {
  const html = buildIqcPrintHtml({ identity, label: 'Test', from: '', to: '', points: [], nce: [], charts: [] });
  assert.match(html, /Không có dữ liệu QC trong khoảng ngày đã chọn/);
  assert.match(html, /Không có điểm QC còn hiệu lực và đủ Mean\/SD/);
  assert.doesNotMatch(html, /<figure/);
  assert.match(html, /Không có hồ sơ khắc phục nào/);
});

test('PDF nội kiểm giữ phía ngưỡng Z và màu chữ phụ của mẫu in', () => {
  const html = buildIqcPrintHtml({ identity, label: 'Na', from: '2026-11-01', to: '2026-11-10', nce: null,
    points: [row({ z: 3.002 }), row({ id: 'p2', z: -2.00000001 })], charts: [] });
  assert.match(html, /<td>3\.002<\/td>/);
  assert.match(html, /<td>&lt;-2\.00<\/td>/);
  for (const selector of ['p.meta', '.level-heading span', '.chart-note']) {
    assert.ok(html.split(selector + '{')[1].split('}')[0].includes('color:var(--report-muted-text)'));
  }
});

test('Excel nội kiểm chỉ có biểu mẫu, giữ cách đọc Z của PDF', async () => {
  const points = [row({ z: 3.002 }), row({ id: 'p2', z: -2.00000001 }), row({ id: 'p3', z: null, verdict: 'none' })];
  const book = await buildIqcWorkbook([{ identity, label: 'Na', from: '', to: '', points, nce: null, charts: [] }]);
  assert.deepEqual(book.worksheets.map(sheet => sheet.name), ['Báo cáo nội kiểm']);
  const [form] = book.worksheets;
  const values = form.getSheetValues().filter(line => line?.[1] === '02/11/2026');
  assert.deepEqual(values.map(line => line[5]), ['3.002', '<-2.00', '—']);
  assert.match(form.getSheetValues().flat().join(' '), /Có 1 điểm chưa đủ dữ liệu đánh giá/);
  assert.equal(form.pageSetup.fitToWidth, 1);
  assert.equal(form.pageSetup.fitToHeight, 0);
});

test('Excel nội kiểm không vẽ biểu đồ giả khi không có điểm và giữ phụ lục NCE được chọn', async () => {
  const nce = [{ nce_id: 'NCE-01', detected_at: '2026-11-01', description: 'Kiểm tra lại thiết bị', source: 'iqc',
    error_class: '', tier: 'low', due_date: '', status: 'open' }];
  const extra = 'Mô tả dài cần xuống dòng. '.repeat(100) + 'Hết mô tả.';
  nce.push({ ...nce[0], nce_id: 'NCE-02', description: extra });
  const book = await buildIqcWorkbook([{ identity, label: 'Na', from: '', to: '', points: [], nce, charts: [] }]);
  const [form] = book.worksheets;
  assert.equal(form.getImages().length, 0);
  assert.equal(form.getSheetValues().filter(line => line?.[1] === 'NCE-02').slice(1).map(line => line[2]).join(''), extra);
  assert.match(form.getSheetValues().flat().join(' '), /Không có dữ liệu QC.*Phụ lục NCE.*NCE-01.*Nội kiểm \(IQC\).*Kiểm tra lại thiết bị/);
});

test('Excel nhiều xét nghiệm tách đúng điểm, xử lý tên trùng sau khi rút gọn hoặc thay ký tự cấm', async () => {
  const long = 'Xét nghiệm có tên dài hơn giới hạn của Excel';
  const names = ['PT/INR', 'pt:inr', 'History', long + ' 1', long + ' 2'];
  const book = await buildIqcWorkbook(names.map((sheetName, i) => ({
    identity, sheetName, label: sheetName, from: '', to: '', points: [row({ val: 100 + i })], nce: null, charts: [],
  })));
  const sheets = book.worksheets;
  assert.equal(sheets.length, names.length);
  assert.deepEqual(sheets.slice(0, 3).map(s => s.name), ['PT-INR', 'pt-inr (2)', 'History (2)']);
  assert.equal(new Set(sheets.map(s => s.name.toLowerCase())).size, names.length);
  sheets.forEach((sheet, i) => {
    assert.ok(sheet.name.length <= 31);
    assert.equal(sheet.getSheetValues().find(line => line?.[1] === '02/11/2026')[4], 100 + i);
  });
});

test('xét nghiệm trùng tên dài giữ tên máy và mã viết tắt trên từng trang Excel', () => {
  const tests = ['EasyBlood Gas 1', 'EasyBlood Gas 2'].map(instrumentName => ({
    testName: 'Carbon dioxide partial pressure', testAbbreviation: 'pCO2', instrumentName,
  }));
  assert.deepEqual(iqcSheetNames(tests), ['pCO2 · EasyBlood Gas 1', 'pCO2 · EasyBlood Gas 2']);
  assert.deepEqual(iqcSheetNames(tests.slice(0, 1)), ['Carbon dioxide partial pressure']);
});

test('tên tệp PDF và Excel tiếng Việt giữ dấu và khoảng ngày, thay ký tự cấm trên Windows', async () => {
  const { reportFilenames } = await import('../renderer/lib/report-filenames.ts');
  const day = '2026-12-23';
  const files = reportFilenames('Báo cáo nội kiểm', { from: day, to: day }, 'Điện giải/Na');
  assert.equal(files.xlsx, 'Báo cáo nội kiểm - Điện giải-Na - 23-12-2026.xlsx');
  assert.equal(files.pdf, 'Báo cáo nội kiểm - Điện giải-Na - 23-12-2026.pdf');
  assert.equal(reportFilenames('Báo cáo nội kiểm', { from: '2026-12-01', to: day }, 'Tất cả xét nghiệm').xlsx,
    'Báo cáo nội kiểm - Tất cả xét nghiệm - 01-12-2026 đến 23-12-2026.xlsx');
});
