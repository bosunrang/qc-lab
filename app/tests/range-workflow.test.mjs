// Quy trình dải kiểm soát end-to-end: SQLite + Westgard + điều kiện 20/20 +
// lưu dải PXN/hoàn dải NSX + lịch sử và hồ sơ chờ duyệt.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
const require = createRequire(import.meta.url);

const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { rangeEvidence, needsStabilityReview, rangeDeviations } = require('../../app-dist/main/domain/range-workflow.js');

const db = openDatabase(':memory:');
const config = createConfigHandlers(db);
const entry = createEntryHandlers(db);
const actor = { userId: 'u1', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test-client' };

const instrument = config.saveInstrument({ data: { name: 'Máy dải QC' } }, actor).data;
const test = config.saveTest({ data: { name: 'Range test', instrumentId: instrument.id, unit: 'U' } }, actor).data;
const lot = config.saveLot({ data: { lotNo: 'LOT-NEW', level: 1 } }, actor).data;
assert.equal(config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 10, sd: 1, qcLotId: lot.id } }, actor).ok, true);
makeOperationalQc(db, { testId: test.id, instrumentId: instrument.id, assignments: [{ level: 1, lotId: lot.id }] });

// Chưa đủ 20 ngày thì không được áp dụng.
for (let day = 1; day <= 19; day++) {
  const date = `2026-07-${String(day).padStart(2, '0')}`;
  assert.equal(entry.addPoint({ data: { testId: test.id, level: 1, date, val: day % 2 ? 9.8 : 10.2 } }, actor).ok, true);
}
const currentFingerprint = () => entry.rangeCandidate(test.id, 1).data.fingerprint;
let candidate = entry.rangeCandidate(test.id, 1);
assert.equal(candidate.ok, true);
assert.equal(candidate.data.proposed.n, 19);
assert.equal(candidate.data.proposed.days, 19);
assert.equal(candidate.data.eligible, false);
assert.equal(entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Đề xuất dải từ dữ liệu đủ chuẩn' } }, actor).error.code, 'not-eligible');

assert.equal(entry.addPoint({ data: { testId: test.id, level: 1, date: '2026-07-20', val: 10.2 } }, actor).ok, true);
candidate = entry.rangeCandidate(test.id, 1);
assert.equal(candidate.data.eligible, true);
assert.equal(candidate.data.proposed.rejected, 0);
assert.equal(candidate.data.proposed.warnings, 0);
const draft = { testId: test.id, level: 1, reason: 'Đối chiếu dữ liệu của hai máy' };
assert.equal(entry.applyLabRange({ data: draft }, actor).error.code, 'range-stale');
const oldDraft = { ...draft, expectedFingerprint: candidate.data.fingerprint };
const other = createEntryHandlers(db);
const otherActor = { ...actor, clientId: 'other-client' };
// Đổi lần chạy trong hồ sơ thử, số điểm và thống kê giữ nguyên.
const swapRun = db.prepare("UPDATE qc_points SET run_id=? WHERE test_id=? AND date='2026-07-20'");
const originalRun = db.prepare("SELECT run_id FROM qc_points WHERE test_id=? AND date='2026-07-20'").get(test.id);
swapRun.run('other-run', test.id);
assert.deepEqual(other.rangeCandidate(test.id, 1).data.proposed, candidate.data.proposed);
assert.equal(other.applyLabRange({ data: oldDraft }, otherActor).error.code, 'range-stale');
swapRun.run(originalRun.run_id, test.id);
assert.equal(currentFingerprint(), oldDraft.expectedFingerprint);

// Giả lập máy khác vừa ghi sau khi IPC đã kiểm tra đầu vào, ngay trước
// khi mở giao dịch. Chỉ lần đọc lại trong giao dịch mới bắt được thay đổi.
const racing = createEntryHandlers({
  prepare: sql => db.prepare(sql),
  exec(sql) {
    if (sql.startsWith('SAVEPOINT ')) swapRun.run('late-run', test.id);
    db.exec(sql);
  },
});
assert.equal(racing.applyLabRange({ data: oldDraft }, actor).error.code, 'range-stale');
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM activity WHERE type='Thiết lập dải QC mới'").get().n, 0);
assert.equal(config.listTestLevels(test.id)[0].applied, 'mfg');
swapRun.run(originalRun.run_id, test.id);

// Chỉnh thủ công vẫn phải đi qua CÙNG cổng đủ dữ liệu, đồng thời main không
// nhận Mean/SD lẻ hoặc SD không hợp lệ từ bất kỳ client IPC nào.
assert.equal(entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Chỉnh dải sau rà soát chuyên môn', mean: 10.1 } }, actor).error.code, 'incomplete-manual-range');
assert.equal(entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Chỉnh dải sau rà soát chuyên môn', mean: 10.1, sd: 0 } }, actor).error.code, 'invalid-manual-range');

const applied = entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Đủ hai mươi ngày độc lập để lập dải' } }, actor);
assert.equal(applied.ok, true, JSON.stringify(applied));
assert.equal(applied.data.source, 'lab');
assert.equal(applied.data.canRevert, true);
assert.equal(other.applyLabRange({ data: oldDraft }, otherActor).error.code, 'range-stale');
assert.equal(other.revertManufacturerRange({ data: oldDraft }, otherActor).error.code, 'range-stale');
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM activity WHERE type='Thiết lập dải QC mới'").get().n, 1);
const afterApply = config.listTestLevels(test.id)[0];
assert.equal(afterApply.mfg_mean, 10);
assert.equal(afterApply.mfg_sd, 1);
assert.equal(afterApply.mean, applied.data.current.mean);
assert.equal(JSON.parse(afterApply.mean_sd_history_json).length, 1);

// Đổi dải QC là kiểm soát thay đổi, không phải sự không phù hợp (D-12): không
// tạo hồ sơ NCE; lịch sử nằm ở `mean_sd_history_json` và nhật ký.
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM nce_records').get().n, 0, 'đổi dải không tạo hồ sơ NCE');
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM actions').get().n, 0, 'không còn ghi vào bảng actions cũ');
assert.ok(db.prepare("SELECT 1 FROM activity WHERE type='Thiết lập dải QC mới'").get(), 'đổi dải vẫn có dấu vết trong nhật ký');

assert.equal(entry.revertManufacturerRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Hoàn lại dải NSX' } }, actor).ok, true);
const reverted = config.listTestLevels(test.id)[0];
assert.equal(reverted.applied, 'mfg');
assert.equal(reverted.mean, 10);
assert.equal(reverted.sd, 1);
assert.equal(JSON.parse(reverted.mean_sd_history_json).length, 2);

const manualApplied = entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Điều chỉnh sau khi rà soát hồ sơ hiệu chuẩn', mean: 10.05, sd: 0.25 } }, actor);
assert.equal(manualApplied.ok, true, JSON.stringify(manualApplied));
const afterManual = config.listTestLevels(test.id)[0];
assert.equal(afterManual.mean, 10.05);
assert.equal(afterManual.sd, 0.25);
assert.match(db.prepare("SELECT detail FROM activity WHERE type='Thiết lập dải QC mới' ORDER BY seq DESC LIMIT 1").get().detail, /chỉnh thủ công/);

// Nếu có NCE sai số hệ thống CHƯA ĐÓNG, hệ thống yêu cầu xác nhận nguyên
// nhân và Bias nằm trong TEa/4 trước khi cho đổi dải (D-12).
db.prepare("INSERT INTO nce_records(id,nce_id,source,test_id,detected_at,status,error_class) VALUES ('se-gate','NCE-SE-01','iqc',?,'2026-07-20','open','SE')").run(test.id);
assert.equal(entry.rangeCandidate(test.id, 1).data.safety.nceId, 'NCE-SE-01');
assert.equal(entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Thiết lập lại sau sai số hệ thống' } }, actor).error.code, 'cause-not-confirmed');
assert.equal(entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Thiết lập lại sau sai số hệ thống', causeConfirmed: true, bias: 0 } }, actor).error.code, 'missing-tea');
// `tests.tea` không còn là căn cứ (chỉ là số chép từ gợi ý cũ): cổng đọc TEa
// vận hành, tức hồ sơ TEa của PXN khớp tên xét nghiệm.
db.prepare('UPDATE tests SET tea=50 WHERE id=?').run(test.id);
assert.equal(entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Thiết lập lại sau sai số hệ thống', causeConfirmed: true, bias: 0 } }, actor).error.code, 'missing-tea');
db.prepare("INSERT INTO tea_refs(id,name,lab,lab_source) VALUES ('ref-range','Range test',8,'Hồ sơ PXN')").run();
assert.equal(entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Thiết lập lại sau sai số hệ thống', causeConfirmed: true, bias: 2.1 } }, actor).error.code, 'bias-out-of-range');
assert.equal(entry.applyLabRange({ data: { testId: test.id, level: 1, expectedFingerprint: currentFingerprint(), reason: 'Thiết lập lại sau sai số hệ thống', causeConfirmed: true, bias: 2 } }, actor).ok, true);

// Một điểm cảnh báo `1-2s` vẫn tham gia phép tính (app không tự bỏ nó để làm
// đẹp SD) nhưng KHÔNG còn chặn điều kiện — sửa 23/09/2026 theo CLSI C24-Ed4.
// Với giới hạn ±2SD, dữ liệu in-control chuẩn phải có ~4,6% điểm nằm ngoài,
// nên đòi `warnings === 0` là đòi một thứ thống kê không cho phép tồn tại:
// xác suất đạt là 0,9545^n — 39% ở n=20 và 6% ở n=60, tức càng gom nhiều dữ
// liệu càng khó lập dải. Xem ghi chú ở `evaluateRangeCandidate()`.
const lot2 = config.saveLot({ data: { lotNo: 'LOT-WARN', level: 2 } }, actor).data;
config.saveTestLevel({ testId: test.id, data: { level: 2, mean: 20, sd: 1, qcLotId: lot2.id } }, actor);
makeOperationalQc(db, { testId: test.id, instrumentId: instrument.id, assignments: [{ level: 2, lotId: lot2.id }] });
for (let day = 1; day <= 20; day++) {
  const date = `2026-08-${String(day).padStart(2, '0')}`;
  const val = day === 20 ? 22.5 : (day % 2 ? 19.8 : 20.2);
  entry.addPoint({ data: { testId: test.id, level: 2, date, val } }, actor);
}
const warned = entry.rangeCandidate(test.id, 2);
assert.equal(warned.data.proposed.n, 20);
assert.equal(warned.data.proposed.warnings, 1, 'điểm +2,5SD vẫn được đếm là cảnh báo');
assert.equal(warned.data.proposed.rejected, 0, 'cảnh báo 1-2s không phải điểm bị loại');
assert.equal(warned.data.eligible, true, 'một cảnh báo 1-2s lẻ không được chặn việc lập dải');
// Và nó VẪN nằm trong phép tính, không bị lọc lén để SD đẹp hơn.
assert.ok(warned.data.proposed.sd > 0.5, 'điểm cảnh báo vẫn tham gia tính SD');

// Một LẦN CHẠY bị loại thì bị bỏ khỏi phép tính, kể cả khi chính mức này
// đạt — nhưng KHÔNG chặn lập dải (N10, CLSI C24-Ed4; sửa 02/11/2026: trước đây
// chặn vĩnh viễn, đẩy người dùng sang huỷ điểm). Mức 3 vượt +4SD ngày 10/08
// nên cả lần chạy `2026-08-10-1` mất hiệu lực — điểm Mức 2 cùng lần chạy đó
// không còn là dữ liệu in-control dù verdict riêng của nó vẫn là 'ok'.
const lot3 = config.saveLot({ data: { lotNo: 'LOT-RUN', level: 3 } }, actor).data;
config.saveTestLevel({ testId: test.id, data: { level: 3, mean: 30, sd: 1, qcLotId: lot3.id } }, actor);
makeOperationalQc(db, { testId: test.id, instrumentId: instrument.id, assignments: [{ level: 3, lotId: lot3.id }] });
assert.equal(entry.addPoint({ data: { testId: test.id, level: 3, date: '2026-08-10', val: 34 } }, actor).ok, true);

const collateral = entry.queryPoints(test.id, 2).find((point) => point.date === '2026-08-10');
assert.equal(collateral.verdict, 'ok', 'điểm Mức 2 tự nó không vi phạm gì');
assert.deepEqual(collateral.runRejectedBy, [3], 'nhưng lần chạy của nó bị Mức 3 làm hỏng');
const excluded = entry.rangeCandidate(test.id, 2);
assert.equal(excluded.data.proposed.n, 19, 'điểm thuộc lần chạy bị loại ra khỏi phép tính');
assert.equal(excluded.data.proposed.days, 19, 'ngày độc lập đếm trên điểm được tính');
assert.equal(excluded.data.proposed.rejected, 1, 'đếm điểm thuộc lần chạy bị loại');
assert.equal(excluded.data.eligible, false, 'còn 19 kết quả: chưa đủ 20');
// Thêm một ngày đạt: đủ 20 kết quả được tính trên 20 ngày → lập được dải,
// không cần huỷ điểm của lần chạy bị loại.
assert.equal(entry.addPoint({ data: { testId: test.id, level: 2, date: '2026-08-21', val: 20.2 } }, actor).ok, true);
const enough = entry.rangeCandidate(test.id, 2);
assert.equal(enough.data.proposed.n, 20);
assert.equal(enough.data.proposed.rejected, 1);
assert.equal(enough.data.eligible, true, 'lần chạy bị loại không còn chặn lập dải');
const expectedValues = [...Array.from({ length: 19 }, (_, i) => i + 1).filter((day) => day !== 10).map((day) => (day % 2 ? 19.8 : 20.2)), 22.5, 20.2];
const expectedMean = expectedValues.reduce((sum, value) => sum + value, 0) / expectedValues.length;
assert.ok(Math.abs(enough.data.proposed.mean - expectedMean) < 1e-9, 'Mean tính đúng trên các điểm được giữ');

const { from, to, total, excluded: dropped, used, voided } = enough.data.evidence;
assert.deepEqual([from, to, total, dropped, used, voided], ['2026-08-01', '2026-08-21', 21, 1, 20, 0]);
const beforeExtra = { ...draft, level: 2, expectedFingerprint: enough.data.fingerprint };
assert.equal(entry.addPoint({ data: { testId: test.id, level: 2, date: '2026-08-22', val: 20 } }, actor).ok, true);
assert.equal(other.applyLabRange({ data: beforeExtra }, otherActor).error.code, 'range-stale');

// 7T không bật mặc định. Rà soát vẫn nhận ra xu hướng, giữ nguyên cả 7 điểm.
for (let day = 1; day <= 7; day++) {
  assert.equal(entry.addPoint({ data: { testId: test.id, level: 2, date: '2026-09-0' + day, val: 19.6 + day / 10 } }, actor).ok, true);
}
const trend = entry.rangeCandidate(test.id, 2).data;
assert.equal(trend.proposed.n, 28);
assert.ok(trend.evidence.trendDates.includes('2026-09-07'));
const review = { ...beforeExtra, expectedFingerprint: trend.fingerprint, causeConfirmed: true, bias: 0 };
assert.equal(entry.applyLabRange({ data: review }, actor).error.code, 'review-required');
assert.equal(entry.applyLabRange({ data: { ...review, stabilityReviewed: 'true' } }, actor).error.code, 'review-required');
const reviewed = entry.applyLabRange({ data: { ...review, stabilityReviewed: true } }, actor);
assert.equal(reviewed.ok, true, JSON.stringify(reviewed));
assert.match(db.prepare("SELECT detail FROM activity WHERE type='Thiết lập dải QC mới' ORDER BY seq DESC LIMIT 1").get().detail,
  /2026-08-01 – 2026-09-07, tổng 29, huỷ 0, loại 1, tính 28 trên 28 ngày.*Đã rà soát: 7T/);

const series = Array.from({ length: 12 }, (_, i) => ({
  date: '2026-01-' + String(i + 1).padStart(2, '0'), val: 10, z: i % 2 ? -0.4 : -0.2,
  rules: [], epoch: 0, target: 'a', verdict: 'ok',
}));
for (let levels = 1; levels <= 6; levels++) {
  const count = levels <= 2 ? 10 : 12;
  const check = rangeEvidence(series, levels, 3);
  assert.equal(check.shiftRule, count + 'x');
  assert.equal(check.shiftDates[0], series[count - 1].date);
  assert.equal(check.total, 15);
  assert.equal(needsStabilityReview(check), true);
}
for (const gap of [{ epoch: 1 }, { target: 'b' }, { runRejected: true }, { z: NaN }, { verdict: 'rej' }]) {
  const broken = rangeEvidence(series.map((p, i) => i === 6 ? { ...p, ...gap } : p), 2, 0);
  assert.deepEqual(broken.shiftDates, []);
  assert.equal(needsStabilityReview(broken), true);
}
const baseline = { mean: 10, sd: 1 };
assert.equal(rangeDeviations({ current: baseline, proposed: { mean: 9, sd: 1.5 } }).exceeds, false);
for (const proposed of [{ mean: 8.99999, sd: 1 }, { mean: 10, sd: 1.50001 }]) {
  assert.equal(rangeDeviations({ current: baseline, proposed }).exceeds, true);
  assert.equal(rangeDeviations({ current: baseline, proposed: baseline }, proposed).chosen.exceeds, true);
}

console.log('app range workflow end-to-end tests passed');

// Ô chỉnh tay điền số đủ lẻ theo SD, không theo số lẻ hiển thị của xét nghiệm.
{
  const { editableRange } = require('../../app-dist/main/domain/range-workflow.js');
  assert.deepEqual(editableRange({ mean: 100.5, sd: 1.142 }), { mean: '100.5', sd: '1.142' });
  assert.deepEqual(editableRange({ mean: 0.0123456, sd: 0.00023456 }), { mean: '0.0123456', sd: '0.0002346' });
  assert.deepEqual(editableRange({ mean: 1234.56789, sd: 25.6789 }), { mean: '1234.57', sd: '25.68' });
  assert.deepEqual(editableRange({ mean: 5, sd: null }), { mean: '5', sd: '' });
  assert.deepEqual(editableRange(null), { mean: '', sd: '' });
}
