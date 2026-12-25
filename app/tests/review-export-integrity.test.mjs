import test from 'node:test';
import assert from 'node:assert/strict';
// Chạy từ thư mục gốc sau khi biên dịch main. Chỉ dùng cơ sở dữ liệu trong bộ nhớ.
import { createRequire, registerHooks } from 'node:module';
import { ensureUser, must } from './helpers/nce-flow.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
const require = createRequire(import.meta.url);
const api = name => require('../../app-dist/main/ipc/' + name + '-handlers.js');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { reviewSnapshotKey } = require('../../app-dist/main/domain/monthly-review.js');
registerHooks({ resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* Thử theo cách phân giải chuẩn. */ }
  }
  return next(specifier, context);
} });
const { buildMonthlyReviewPrintHtml } = await import('../renderer/lib/monthly-review-print.ts');
const { buildMonthlyReviewWorkbook } = await import('../renderer/lib/monthly-review-workbook.ts');
const { reviewForMachine } = await import('../renderer/lib/monthly-review-document.ts');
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
test('BC04–08, BC10 · Đọc bản ký, khoá kỳ và xuất theo máy', async t => {
  t.after(() => db.close());
  const a = createTest('Máy A', 'mmol/L', 'L1');
  const b = createTest('Máy B', 'mg/dL', 'L2');
  // Trước cả điểm đầu tiên, đổi đơn vị cũng sẽ gán sai Mean/SD cũ.
  assert.equal(config.saveTest({ id: a.id, data: { name: 'Glucose', unit: 'mg/dL', instrumentId: a.instrument.id } }, actor).error?.code, 'test-history');
  const ym = '2026-08';
  add(a, ym + '-01', 100);
  const id = sign(ym);
  // Mô phỏng cùng dạng ảnh chụp hỏng mà kiểm thử monthly-review-signed-copy đã dùng.
  db.prepare("UPDATE qc_month_reviews SET summary_json=json_set(summary_json,'$.print_snapshot',NULL) WHERE id=?").run(id);
  assert.equal(report.getQcMonthlyReviewSignedCopy(ym, id).error?.code, 'signed-copy-corrupt');
  assert.equal(report.getQcMonthlyReview(ym).signature_stale, true);
  assert.equal(report.lockPeriod({ data: { ym } }, actor).ok, false);
  const month = '2026-09';
  add(a, month + '-01', 107);
  add(b, month + '-01', 107);
  const signed = must(report.getQcMonthlyReviewSignedCopy(month, sign(month)), 'đọc bản ký');
  const html = buildMonthlyReviewPrintHtml(signed);
  const book = await buildMonthlyReviewWorkbook(signed);
  const text = book.worksheets[0].getSheetValues().flat().join(' ');
  for (const machine of ['Máy A', 'Máy B']) {
    assert.ok(signed.data.open_items.includes(machine));
    assert.ok(html.includes(machine + ' · Glucose'));
    assert.ok(text.includes(machine + ' · Glucose'));
  }
  for (const unit of ['mmol/L', 'mg/dL']) {
    assert.ok(html.includes(unit));
    assert.ok(text.includes(unit));
  }
  db.prepare("UPDATE instruments SET name='Máy chung',serial=CASE WHEN id=? THEN 'S01' ELSE 'S02' END").run(a.instrument.id);
  const renamed = report.getQcMonthlyReview(month);
  assert.equal(renamed.signature_stale, false);
  for (const machine of ['Máy chung (S01)', 'Máy chung (S02)']) assert.ok(renamed.open_items.includes(machine));
  db.prepare("UPDATE instruments SET name=CASE WHEN id=? THEN 'Máy A' ELSE 'Máy B' END").run(a.instrument.id);
  const other = '2026-10';
  add(a, other + '-01', 100);
  must(nce.createNce({ data: { source: 'instrument', testId: b.id, detectedAt: other + '-02', ownerUserId: actor.userId,
    description: 'Đang hiệu chỉnh thiết bị trước khi chạy mẫu', correction: 'Đã ghi nhật ký và báo người phụ trách', holdResults: false } }, actor), 'tạo NCE');
  const next = must(report.getQcMonthlyReviewSignedCopy(other, sign(other)), 'đọc bản ký').data;
  const selected = reviewForMachine(next, b.instrument.name, b.instrument.id);
  assert.equal(selected.totals.points, 0);
  assert.equal(selected.totals.nce_open, 1);
  assert.equal(selected.missingMachineDetails, false);
  assert.equal(selected.machineLabel, b.instrument.name);
  const configNow = report.getReportTemplateSettings();
  const result = report.saveReportTemplateSettings({ data: { kind: 'review', ...configNow.iqc } }, actor);
  assert.equal(result.error?.code, 'duplicate-form-code');
  // Đường IPC một máy, khác với biểu mẫu gán nhiều máy.
  const test = createTest('Máy C', 'mmol/L', 'L3');
  const dest = must(config.saveInstrument({ data: { name: 'Máy D' } }, actor), 'lưu máy D');
  const period = '2026-11';
  add(test, period + '-01', 100);
  const signedId = sign(period);
  const batch = config.saveTest({ id: test.id, data: { name: 'Glucose', unit: 'mg/dL',
    instrumentIds: [test.instrument.id, dest.id], assignmentIds: [test.id] } }, actor);
  assert.equal(batch.error?.code, 'test-history');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tests WHERE instrument_id=?').get(dest.id).n, 0);
  const changed = config.saveTest({ id: test.id, data: { name: 'Glucose', unit: 'mmol/L', instrumentId: dest.id } }, actor);
  assert.equal(changed.error?.code, 'test-history');
  const current = report.getQcMonthlyReview(period);
  const historical = must(report.getQcMonthlyReviewSignedCopy(period, signedId), 'đọc bản ký').data;
  assert.deepEqual(current.rows, historical.rows);
  assert.equal(current.signature_stale, false);
  db.prepare("UPDATE tests SET unit='mg/dL' WHERE id=?").run(test.id);
  assert.equal(report.getQcMonthlyReview(period).signature_stale, true);
  db.prepare("UPDATE tests SET unit='mmol/L',instrument_id=? WHERE id=?").run(dest.id, test.id);
  assert.equal(report.getQcMonthlyReview(period).signature_stale, true);
});
