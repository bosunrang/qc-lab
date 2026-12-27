import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../../app-dist/main/db/open-database.js';
import { createConfigHandlers } from '../../app-dist/main/ipc/config-handlers.js';
import { createEntryHandlers } from '../../app-dist/main/ipc/entry-handlers.js';
import { createEqaHandlers } from '../../app-dist/main/ipc/eqa-handlers.js';
import { createSigmaHandlers } from '../../app-dist/main/ipc/sigma-handlers.js';
import { createReagentHandlers } from '../../app-dist/main/ipc/reagent-handlers.js';
import { meanSdOnDate } from '../../app-dist/main/domain/manage-validation.js';
import { extremeQcPointDeviation } from '../../app-dist/main/domain/entry-validation.js';
import { manualRangeDeviation } from '../../app-dist/main/domain/range-workflow.js';
import { resolveTea } from '../../app-dist/main/domain/sigma-tea-core.js';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const a = { userId: 'adminA', username: 'a', name: 'A', role: 'admin', clientId: 'A' };
const b = { ...a, userId: 'adminB', username: 'b', name: 'B', clientId: 'B' };
const date = '2026-09-15';

function must(result) {
  assert.equal(result.ok, true, result.error?.message);
  return result.data;
}

function fixture(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const config = createConfigHandlers(db);
  const entry = createEntryHandlers(db);
  const instrumentId = must(config.saveInstrument({ data: { name: 'Máy A' } }, a)).id;
  const testId = must(config.saveTest({ data: { name: 'Glucose', unit: 'mg/dL', decimalPlaces: 2, instrumentId } }, a)).id;
  must(config.saveTestLevel({ testId, data: { level: 1, mean: 150, sd: 3 } }, a));
  const { lotIds: [lotId] } = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'L01' }] });
  const point = (val, options = {}) => entry.addPoint({ data: { testId, date, level: 1, val, lotNo: 'L01', runId: 'R' + val, ...options } }, a);
  const note = (actor, text, expectedNote = '') => entry.setDayNote({ data: { testId, date, note: text, expectedNote } }, actor);
  const read = () => config.listTests().find(row => row.id === testId);
  return { db, config, instrumentId, testId, lotId, point, note, read };
}

test('Nhập lùi ngày dùng dải lịch sử và từ chối nếu dải đã đổi sau bước xác nhận', t => {
  const { db, config, testId, lotId, point } = fixture(t);
  const history = [{ at: '2026-10-01', qcLotId: lotId, mean: 140, sd: 2, effectiveFrom: '2026-01-01', effectiveTo: '2026-10-01' }];
  db.prepare('UPDATE test_levels SET mean_sd_effective_from=?,mean_sd_history_json=? WHERE test_id=?')
    .run('2026-10-01', JSON.stringify(history), testId);
  const level = config.listTestLevels(testId).find(row => row.level === 1);
  const { mean, sd } = meanSdOnDate(level.mean_sd_history_json, level.qc_lot_id, date, { ...level, effectiveFrom: level.mean_sd_effective_from });
  assert.equal(extremeQcPointDeviation(152, mean, sd), 6);
  assert.equal(extremeQcPointDeviation(134, mean, sd), null);
  assert.equal(point(152, { expectedTarget: { mean: 150, sd: 3 } }).error.code, 'target-changed');
  must(point(152, { expectedTarget: { mean, sd } }));
  assert.deepEqual(db.prepare('SELECT qc_mean,qc_sd FROM qc_points').all().map(Object.values), [[140, 2]]);
});

test('Ngày mở và hạn lô bao gồm hai đầu mốc, sửa mốc không được bỏ sót điểm còn hiệu lực', t => {
  const { db, config, lotId, point } = fixture(t);
  const change = (opened, exp) => config.saveLot({ id: lotId, data: { level: 1, lotNo: 'L01', active: true, opened, exp } }, a);
  must(change('2026-09-10', date));
  assert.equal(point(149, { date: '2026-09-09' }).error.code, 'lot-not-open');
  must(point(150, { date: '2026-09-10' }));
  must(point(151));
  assert.equal(point(152, { date: '2026-09-16' }).ok, false);
  assert.equal(change('2026-09-11', date).error.code, 'invalid-opened');
  assert.equal(change('2026-09-10', '2026-09-14').error.code, 'invalid-exp');
  must(change('2026-09-10', '2026-09-20'));
  const logs = db.prepare("SELECT detail FROM activity WHERE type='Sửa lô QC'").all();
  assert.ok(logs.some(({ detail }) => detail.includes('2026-09-15') && detail.includes('2026-09-20')));
});

test('Ngày EFLM không có thật hoặc ở tương lai không được dùng kể cả với bản cũ', t => {
  const { db, testId, read } = fixture(t);
  const sigma = createSigmaHandlers(db);
  const save = eflmLookupDate => sigma.saveTeaConfig({ testId, expectedVersion: read().tea_version, source: 'eflm', tea: 10, eflmLookupDate }, a);
  const good = must(save('2024-02-29'));
  assert.equal(resolveTea(good, [], [], 'eflm').value, 10);
  for (const invalid of ['2026-02-31', '2099-01-01', '2026-09-15abc', 123]) {
    assert.equal(save(invalid).error.code, 'invalid-eflm-date');
    assert.equal(resolveTea({ ...good, eflm_lookup_date: invalid }, [], [], 'eflm').value, null);
    assert.equal(read().eflm_lookup_date, '2024-02-29');
  }
  const level = { level: 1, cv: 2, biasEqa: 0 };
  const valid = { testId, period: '2026-08', teaSource: 'eflm', tea: 10, levels: [{ ...level, tea: 10 }] };
  const snapshot = must(sigma.savePeriod(valid, a));
  db.prepare('UPDATE tests SET eflm_lookup_date=? WHERE id=?').run('2099-01-01', testId);
  const next = { testId, period: '2026-09', teaSource: 'eflm', levels: [level] };
  assert.equal(sigma.savePeriod({ ...next, tea: 10 }, a).error.code, 'missing-eflm-trace');
  assert.equal(sigma.savePeriod({ ...next, levels: [{ ...level, tea: 10 }] }, a).error.code, 'missing-eflm-trace');
  assert.equal(must(sigma.savePeriod(next, a)).levels[0].tea, null);
  const updated = must(sigma.savePeriod({ ...valid, expectedRevision: snapshot.revision, levels: [{ ...level, tea: 10, cv: 2.5 }] }, b));
  assert.equal(updated.levels[0].tea, 10);
});

test('Bản vá tài liệu EFLM cũ không được khôi phục nguồn sau khi máy khác đổi sang Lab', t => {
  const { db, testId, read } = fixture(t);
  const sigma = createSigmaHandlers(db);
  const saved = must(sigma.saveTeaConfig({ testId, expectedVersion: read().tea_version, source: 'eflm', tea: 10, eflmLookupDate: date }, a));
  const expectedVersion = saved.tea_version;
  must(sigma.saveTeaConfig({ testId, expectedVersion, source: 'lab', tea: 0 }, a));
  for (const source of ['eflm', undefined]) {
    assert.equal(sigma.saveTeaConfig({ testId, expectedVersion, source, eflmRef: 'B' }, b).error.code, 'stale');
  }
  assert.equal(read().operational_tea_source, 'lab');
  assert.equal(read().eflm_ref, '');
});

test('So sánh cho lưu nháp nhưng chỉ xác nhận khi đủ hai mã lô khác nhau', t => {
  const { db } = fixture(t);
  const reagent = createReagentHandlers(db);
  let current = must(reagent.createComparison({ data: { name: 'GLU' } }, a));
  const id = current.id;
  const rows = Array.from({ length: 20 }, (_, i) => [String(100 + i), String(101 + i)]);
  current = must(reagent.saveRows({ id, expectedVersion: current.edit_version, rows }, a));
  const update = data => reagent.saveMetadata({ id, expectedVersion: current.edit_version, data }, a);
  for (const lotNew of ['', ' L01 ', 'l01', 'Ｌ０１']) {
    current = must(update({ lotOld: lotNew ? 'L01' : '', lotNew }));
    assert.equal(update({ coverageConfirmed: true }).error.code, 'invalid-comparison-lots');
    assert.ok(!current.result.passScreen);
  }
  current = must(update({ lotOld: 'L01', lotNew: 'L02' }));
  current = must(update({ coverageConfirmed: true }));
  assert.equal(current.result.passScreen, true);
  current = must(update({ lotNew: 'l01' }));
  assert.ok(!current.result.passScreen);
});

test('Lịch ngoại kiểm chặn sửa và xoá theo phiên bản cũ, giữ hạn nộp mới', t => {
  const { db, instrumentId } = fixture(t);
  const eqa = createEqaHandlers(db);
  const plan = { programName: 'Hoá sinh', provider: 'Đơn vị A', year: 2026, round: 'Đợt 01', dueDate: '2026-12-28', instrumentIds: [instrumentId] };
  const row = must(eqa.saveEqaSchedule({ data: plan }, a));
  const id = row.id, expectedVersion = row.edit_version;
  const change = (delta, actor) => eqa.saveEqaSchedule({ id, expectedVersion, data: { ...plan, programId: row.program_id, ...delta } }, actor);
  must(change({ dueDate: '2026-12-30' }, a));
  assert.equal(change({ runDate: '2026-12-24' }, b).error.code, 'stale');
  assert.equal(eqa.removeEqaSchedule({ data: { id, expectedVersion } }, b).error.code, 'stale');
  assert.equal(eqa.listEqaSchedule()[0].due_date, '2026-12-30');
});

test('Hai máy sửa ghi chú ngày trên nhiều điểm phải đối chiếu bản gốc', t => {
  const { db, point, note } = fixture(t);
  must(point(150));
  must(point(151));
  assert.equal(must(note(a, 'A')).updated, 2);
  assert.equal(note(b, 'B').error.code, 'stale');
  assert.deepEqual(db.prepare('SELECT note FROM qc_points').all().map(row => row.note), ['A', 'A']);
  assert.equal(must(note(b, 'B', 'A')).updated, 2);
});

test('Ghi chú quá giới hạn bị từ chối toàn bộ và không làm mất đuôi văn bản', t => {
  const { point, note } = fixture(t);
  must(point(150));
  const full = 'a'.repeat(996) + 'CUỐI';
  assert.equal(point(151, { note: full + 'CUỐI' }).error.code, 'note-too-long');
  assert.equal(note(a, full + 'CUỐI').error.code, 'note-too-long');
  assert.equal(must(note(a, full)).note, full);
  assert.equal(must(note(a, '', full)).updated, 1);
});

test('Xác nhận chỉ khi vượt ±5 SD, kể cả bước thập phân sát ngưỡng', () => {
  for (const sign of [-1, 1]) {
    for (let m = 100; m <= 10090; m += 10) for (let s = 1; s <= 20; s++) {
      assert.equal(extremeQcPointDeviation((m + sign * 5 * s) / 100, m / 100, s / 100), null);
    }
    assert.equal(extremeQcPointDeviation(3 + sign * 0.099999, 3, 0.02), null);
    assert.ok(Math.abs(extremeQcPointDeviation(3 + sign * 0.100001, 3, 0.02)) > 5);
  }
});

test('Không đòi giải trình tại đúng ±1 SD hoặc tỷ lệ 1,5 nhưng chặn ngay phía ngoài', () => {
  for (let m = 100; m <= 10090; m += 10) for (let s = 1; s <= 20; s++) {
    const base = { mean: m / 100, sd: s / 100 };
    for (const sign of [-1, 1]) assert.equal(manualRangeDeviation(base, { mean: (m + sign * s) / 100, sd: base.sd }).exceeds, false);
    assert.equal(manualRangeDeviation(base, { mean: base.mean, sd: 3 * s / 200 }).exceeds, false);
  }
  const base = { mean: 3, sd: 0.1 };
  assert.equal(manualRangeDeviation(base, { mean: 3.100001, sd: 0.1 }).exceeds, true);
  assert.equal(manualRangeDeviation(base, { mean: 3, sd: 0.150001 }).exceeds, true);
});
