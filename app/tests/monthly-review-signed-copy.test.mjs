import assert from 'node:assert/strict';
import { currentReviewKey } from './helpers/review-key.mjs';
import test from 'node:test';
import { createRequire } from 'node:module';
import { ensureUser, must } from './helpers/nce-flow.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');
const { createSettingsHandlers } = require('../../app-dist/main/ipc/settings-handlers.js');

const YM = '2025-06';
const admin = { userId: 'reviewer-a', username: 'reviewer-a', name: 'Người xem xét A', role: 'admin', clientId: 'test' };
const reviewer = { ...admin, userId: 'reviewer-b', username: 'reviewer-b', name: 'Người xem xét B' };
const forms = [
  { formCode: 'BM-QC-01', version: '1.0', effectiveDate: '2025-04-01' },
  { formCode: 'BM-QC-02', version: '2.0', effectiveDate: '2025-05-01' },
];
const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zg3sAAAAASUVORK5CYII=';
const identities = [
  { labName: 'Bệnh viện A', labDept: 'Khoa Sinh hóa A', labAddress: 'Địa chỉ A', logoData: logo, form: forms[0] },
  { labName: 'Bệnh viện B', labDept: 'Khoa Sinh hóa B', labAddress: 'Địa chỉ B', logoData: '', form: forms[1] },
];

function scenario(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  ensureUser(db, admin);
  ensureUser(db, reviewer);
  const settings = createSettingsHandlers(db, ':memory:');
  const config = createConfigHandlers(db);
  const report = createReportHandlers(db);
  const nce = createNceHandlers(db);
  const instrument = must(config.saveInstrument({ data: { name: 'Máy A' } }, admin), 'lưu máy');
  const assay = must(config.saveTest({ data: { name: 'Glucose cũ', instrumentId: instrument.id, unit: 'mmol/L' } }, admin), 'lưu xét nghiệm');
  must(config.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 5, sd: 0.2 } }, admin), 'lưu mức QC');
  makeOperationalQc(db, { testId: assay.id, instrumentId: instrument.id, assignments: [{ level: 1, lotNo: 'LOT-QC' }] });

  const insert = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd) VALUES (?,?,1,?,\'1\',?,\'LOT-QC\',5,0.2)');
  const addPoint = (day, value) => insert.run(`point-${day}`, assay.id, `${YM}-${day}`, value);
  const addNce = (day) => must(nce.createNce({ data: {
    source: 'instrument', testId: assay.id, description: 'Ghi nhận sự cố thiết bị trong kỳ',
    correction: 'Đã ghi nhật ký và báo người phụ trách', holdResults: false,
    detectedAt: `${YM}-${day}`, ownerUserId: admin.userId,
  } }, admin), 'lập hồ sơ NCE');
  const setIdentity = ({ labName, labDept, labAddress, logoData, form }) => {
    must(settings.saveLabProfile({ data: { name: labName, dept: labDept, address: labAddress, logoData, clearLogo: !logoData } }, admin), 'lưu thông tin đơn vị');
    must(report.saveReportTemplateSettings({ data: { kind: 'review', ...form } }, admin), 'lưu mẫu biên bản');
  };
  function liveData() {
    const { ym, rows, nce, totals, open_items, machine_summaries, pending_runs } = report.getQcMonthlyReview(YM);
    return { ym, rows, nce, totals, open_items, machine_summaries, pending_runs };
  }

  addPoint('01', 4.9);
  addPoint('02', 5.1);
  setIdentity(identities[0]);
  return {
    report, addPoint, addNce, liveData, setIdentity,
    cancelNce({ record }) {
      must(nce.cancelNce({ data: { id: record.id, expectedVersion: record.row_version, reason: 'Phát hiện hồ sơ này ghi nhận nhầm' } }, admin), 'huỷ hồ sơ NCE');
    },
    rename() {
      must(config.saveInstrument({ id: instrument.id, expectedVersion: instrument.edit_version, data: { name: 'Máy B' } }, admin), 'đổi tên máy');
      assert.equal(config.saveTest({ id: assay.id, data: { name: 'Glucose mới', instrumentId: instrument.id, unit: 'mg/dL' } }, admin).error?.code, 'test-history');
      must(config.saveTest({ id: assay.id, data: { name: 'Glucose mới', instrumentId: instrument.id, unit: 'mmol/L' } }, admin), 'đổi tên xét nghiệm');
    },
    sign(conclusion, note, actor = admin) {
      return must(report.signQcMonthlyReview({ data: { ym: YM, expectedReview: currentReviewKey(report, YM), conclusion, note } }, actor), 'ký biên bản');
    },
    snapshot: (id) => db.prepare('SELECT summary_json FROM qc_month_reviews WHERE id=?').get(id).summary_json,
    replaceSnapshot(id, raw) {
      db.prepare('UPDATE qc_month_reviews SET summary_json=? WHERE id=?').run(raw, id);
    },
  };
}

test('in lại đúng số liệu, việc còn tồn, chữ ký và biểu mẫu theo từng lần ký', (t) => {
  const fixture = scenario(t);
  const firstNce = fixture.addNce('03');
  const firstData = fixture.liveData();
  assert.equal(firstData.totals.points, 2);
  assert.deepEqual(firstData.nce.map(({ status }) => status), ['open']);
  assert.ok(firstData.open_items.includes(firstNce.record.nce_id));
  assert.equal(firstData.nce[0].instrument_name, firstData.rows[0].instrument_name);
  assert.equal(firstData.machine_summaries[0].open_items, firstData.open_items);
  const first = fixture.sign('monitor', 'Theo dõi xử lý sự cố thiết bị A.');
  const firstRaw = fixture.snapshot(first.id);

  fixture.cancelNce(firstNce);
  const secondNce = fixture.addNce('04');
  fixture.addPoint('05', 5.2);
  fixture.rename();
  fixture.setIdentity(identities[1]);
  const secondData = fixture.liveData();
  assert.equal(secondData.totals.points, 3);
  assert.deepEqual(secondData.nce.map(({ status }) => status), ['cancelled', 'open']);
  assert.ok(secondData.open_items.includes(secondNce.record.nce_id));
  assert.equal(secondData.rows[0].instrument_name, 'Máy B');
  assert.equal(secondData.rows[0].test_name, 'Glucose mới');
  assert.equal(secondData.rows[0].unit, 'mmol/L');
  const second = fixture.sign('action', 'Kiểm tra nhật ký vận hành thiết bị B.', reviewer);

  const read = (id) => must(fixture.report.getQcMonthlyReviewSignedCopy(YM, id), 'lấy bản ký để in lại');
  assert.deepEqual(read(first.id), { data: firstData, signature: { ...first }, identity: identities[0] });
  assert.deepEqual(read(second.id), { data: secondData, signature: { ...second }, identity: identities[1] });
  assert.equal(fixture.snapshot(first.id), firstRaw, 'đọc và ký lại không ghi đè nội dung đã ký trước');
});

test('bản ký cũ vẫn đọc được dữ liệu và chữ ký, nhận diện là null', (t) => {
  const fixture = scenario(t);
  const firstData = fixture.liveData();
  delete firstData.machine_summaries;
  const signed = fixture.sign('ok', 'Số liệu đã được xem xét.');
  const legacy = JSON.stringify(firstData, (key, value) =>
    ['pending_runs', 'instrument_id', 'instrument_serial'].includes(key) ? undefined : value);
  fixture.replaceSnapshot(signed.id, legacy);
  fixture.setIdentity(identities[1]);
  fixture.addPoint('05', 5.2);

  const copy = must(fixture.report.getQcMonthlyReviewSignedCopy(YM, signed.id), 'đọc bản ký kiểu cũ');
  assert.deepEqual(copy, { data: JSON.parse(legacy), signature: { ...signed }, identity: null });
  assert.equal(fixture.snapshot(signed.id), legacy, 'không bổ sung nhận diện vào hồ sơ lịch sử');
});

test('truy vấn bản ký từ chối mã sai kỳ, bản không tồn tại và dữ liệu hỏng', (t) => {
  const fixture = scenario(t);
  const signed = fixture.sign('ok', 'Số liệu đã được xem xét.');
  const read = (ym, id) => fixture.report.getQcMonthlyReviewSignedCopy(ym, id);
  for (const [ym, id, code] of [
    ['2025-13', signed.id, 'invalid-period'],
    [YM, '', 'invalid-signature-id'],
    [YM, 'missing-id', 'signed-copy-not-found'],
    ['2025-05', signed.id, 'signed-copy-not-found'],
  ]) {
    const result = read(ym, id);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, code);
  }

  const valid = JSON.parse(fixture.snapshot(signed.id));
  for (const raw of ['{', '{}', JSON.stringify({ ...valid, ym: '2025-05' }), JSON.stringify({ ...valid, print_snapshot: null })]) {
    fixture.replaceSnapshot(signed.id, raw);
    const result = read(YM, signed.id);
    assert.equal(result.ok, false, 'không trả về số liệu hiện tại thay bản ký hỏng');
    assert.equal(result.error.code, 'signed-copy-corrupt');
  }
});
