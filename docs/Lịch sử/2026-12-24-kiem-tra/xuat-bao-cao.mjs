// Chạy từ thư mục gốc sau khi biên dịch main. Chỉ dùng cơ sở dữ liệu trong bộ nhớ.
import { createRequire, registerHooks } from 'node:module';
import { ensureUser, must } from '../../../app/tests/helpers/nce-flow.mjs';
import { makeOperationalQc } from '../../../app/tests/helpers/operational-fixture.mjs';
const require = createRequire(import.meta.url);
const api = name => require('../../../app-dist/main/ipc/' + name + '-handlers.js');
const { openDatabase } = require('../../../app-dist/main/db/open-database.js');
const { reviewSnapshotKey } = require('../../../app-dist/main/domain/monthly-review.js');
registerHooks({ resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* Thử theo cách phân giải chuẩn. */ }
  }
  return next(specifier, context);
} });
const { buildMonthlyReviewPrintHtml } = await import('../../../app/renderer/lib/monthly-review-print.ts');
const { buildMonthlyReviewWorkbook } = await import('../../../app/renderer/lib/monthly-review-workbook.ts');
const { reviewForMachine } = await import('../../../app/renderer/lib/monthly-review-document.ts');
const db = openDatabase(':memory:');
const config = api('config').createConfigHandlers(db);
const report = api('report').createReportHandlers(db);
const entry = api('entry').createEntryHandlers(db);
const nce = api('nce').createNceHandlers(db);
const actor = { userId: 'u1', username: 'admin', name: 'Kiểm tra', role: 'admin', clientId: 'test' };
ensureUser(db, actor);
function createTest(name, unit, lotNo) {
  const instrument = must(config.saveInstrument({ data: { name } }, actor), 'lưu máy');
  const instrumentId = instrument.id;
  const id = must(config.saveTest({ data: { name: 'Glucose', instrumentId, unit } }, actor), 'lưu xét nghiệm').id;
  const fixture = makeOperationalQc(db, { testId: id, instrumentId, assignments: [{ level: 1, lotNo }] });
  must(config.saveTestLevel({ testId: id, data: { level: 1, qcLotId: fixture.lotIds[0], mean: 100, sd: 2 } }, actor), 'lưu đích');
  return { id, instrument };
}
function add(test, date, val) {
  must(entry.addPoint({ data: { testId: test.id, level: 1, date, val, runId: '1' } }, actor), 'nhập điểm');
}
function sign(ym) {
  const current = report.getQcMonthlyReview(ym);
  return must(report.signQcMonthlyReview({ data: { ym, conclusion: 'ok', expectedReview: reviewSnapshotKey(current) } }, actor), 'ký biên bản').id;
}
try {
  const a = createTest('Máy A', 'mmol/L', 'L1');
  const b = createTest('Máy B', 'mg/dL', 'L2');
  const ym = '2026-08';
  add(a, ym + '-01', 100);
  const id = sign(ym);
  // Mô phỏng cùng dạng ảnh chụp hỏng mà kiểm thử monthly-review-signed-copy đã dùng.
  db.prepare("UPDATE qc_month_reviews SET summary_json=json_set(summary_json,'$.print_snapshot',NULL) WHERE id=?").run(id);
  console.log('Bản ký hỏng', {
    loiIn: report.getQcMonthlyReviewSignedCopy(ym, id).error?.code,
    canKyLai: report.getQcMonthlyReview(ym).signature_stale,
    khoaKhongXacNhan: report.lockPeriod({ data: { ym } }, actor).ok,
  });
  const month = '2026-09';
  add(a, month + '-01', 107);
  add(b, month + '-01', 107);
  const signed = must(report.getQcMonthlyReviewSignedCopy(month, sign(month)), 'đọc bản ký');
  const html = buildMonthlyReviewPrintHtml(signed);
  const book = await buildMonthlyReviewWorkbook(signed);
  const text = book.worksheets[0].getSheetValues().flat().join(' ');
  console.log('Đối chiếu bản ký', signed.data.pending_runs.map(row => [row.instrument_name, row.test_name, row.date, row.run_id]),
    signed.data.open_items, {
      mayTrongViecTonPDF: html.match(/<p><b>Việc còn tồn:.*?<\/p>/)?.[0].includes('Máy A'),
      mayTrongViecTonExcel: book.worksheets[0].getSheetValues().flat().find(v => String(v).startsWith('Việc còn tồn:'))?.includes('Máy A'),
      donViDaLuu: signed.data.rows.map(row => row.unit), donViPDF: html.includes('mmol/L'), donViExcel: text.includes('mmol/L'),
    });
  const other = '2026-10';
  add(a, other + '-01', 100);
  must(nce.createNce({ data: { source: 'instrument', testId: b.id, detectedAt: other + '-02', ownerUserId: actor.userId,
    description: 'Đang hiệu chỉnh thiết bị trước khi chạy mẫu', correction: 'Đã ghi nhật ký và báo người phụ trách', holdResults: false } }, actor), 'tạo NCE');
  const next = must(report.getQcMonthlyReviewSignedCopy(other, sign(other)), 'đọc bản ký').data;
  console.log('Máy chỉ có NCE', { mayCoNce: next.nce.map(r => r.instrument_name), mayCoTrongBang: next.rows.map(r => r.instrument_name),
    mayCoTongHop: next.machine_summaries.map(r => r.instrument_name) });
  try { reviewForMachine(next, b.instrument.name, b.instrument.id); } catch (error) { console.log('Xuất riêng máy B', error.message); }
  const configNow = report.getReportTemplateSettings();
  const result = report.saveReportTemplateSettings({ data: { kind: 'review', ...configNow.iqc } }, actor);
  console.log('Lưu hai loại cùng mã và phiên bản', result.ok, result.data?.iqc, result.data?.review);
  // Đường IPC một máy, khác với biểu mẫu gán nhiều máy.
  const test = createTest('Máy C', 'mmol/L', 'L3');
  const dest = must(config.saveInstrument({ data: { name: 'Máy D' } }, actor), 'lưu máy D');
  const period = '2026-11';
  add(test, period + '-01', 100);
  const signedId = sign(period);
  const saveUnit = unit => must(config.saveTest({ id: test.id, data: { name: 'Glucose', unit, instrumentId: test.instrument.id } }, actor), 'đổi đơn vị');
  saveUnit('mg/dL');
  const afterUnit = report.getQcMonthlyReview(period);
  console.log('Đổi đơn vị sau ký', { donVi: afterUnit.rows[0].unit, canKyLai: afterUnit.signature_stale });
  saveUnit('mmol/L');
  const changed = config.saveTest({ id: test.id, data: { name: 'Glucose', unit: 'mmol/L', instrumentId: dest.id } }, actor);
  must(config.savePanel({ data: { name: 'Panel D', instrumentId: dest.id, testIds: [test.id], active: true } }, actor), 'gán Panel cho máy D');
  const current = report.getQcMonthlyReview(period);
  const historical = must(report.getQcMonthlyReviewSignedCopy(period, signedId), 'đọc bản ký').data;
  console.log('Chuyển máy qua IPC', { thanhCong: changed.ok, mayKhiKy: historical.rows[0].instrument_name,
    mayHienTai: current.rows[0].instrument_name, canKyLai: current.signature_stale,
    khoaKhongXacNhan: report.lockPeriod({ data: { ym: period } }, actor).ok });
} finally { db.close(); }
