import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { createIqcNce, ensureUser } from './helpers/nce-flow.mjs';
import { confirmLock } from './helpers/confirm-lock.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { applySchema } = require('../../app-dist/main/db/schema.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');
const { nceQueueRows } = require('../../app-dist/main/db/nce-evaluation.js');
const { pointEvaluationsOf } = require('../../app-dist/main/ipc/point-evaluations.js');
const { evaluateRangeCandidate } = require('../../app-dist/main/domain/range-workflow.js');
const actor = { role: 'admin', name: 'Quản trị', username: 'admin', userId: 'u-qc', clientId: 'qc' };
function must(result) { assert.equal(result.ok, true, JSON.stringify(result.error)); return result.data; }

function fixture(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  ensureUser(db, actor);
  const config = createConfigHandlers(db), entry = createEntryHandlers(db);
  const instrumentId = must(config.saveInstrument({ data: { name: 'Máy QC' } }, actor)).id;
  const testId = must(config.saveTest({ data: { name: 'Glucose', instrumentId } }, actor)).id;
  const op = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'A1' }, { level: 2, lotNo: 'A2' }] });
  const set = (level, mean, sd, qcLotId = op.lotIds[level - 1]) => config.saveTestLevel({ testId, data: { level, mean, sd, qcLotId } }, actor);
  must(set(1, 100, 2)); must(set(2, 200, 2));
  const next = must(config.saveLot({ data: { level: 1, lotNo: 'B1' } }, actor));
  const data = { panelId: op.panelId, fromLotId: op.lotIds[0], toLotId: next.id, startDate: '2026-09-01',
    criteria: [{ testId, level: 1, mean: 100, sd: 2 }] };
  const parallel = () => {
    const { id } = must(config.createLotTransition({ data: { ...data, status: 'active' } }, actor));
    return () => must(config.createLotTransition({ id, data: { ...data, status: 'accepted' } }, actor));
  };
  const add = (date, val, level = 1, lotNo, retroReason) => entry.addPoint({ data: { testId, level, val, date, runId: '1', lotNo, retroReason } }, actor);
  const cancel = (pointId, reason = '') => entry.voidPoint({ data: { pointId, reason, kind: 'data-entry' } }, actor);
  const lock = () => must(confirmLock(createReportHandlers(db), { ym: '2026-10', note: 'Chốt kỳ thử nghiệm' }, actor));
  return { db, entry, config, testId, op, set, next, parallel, add, cancel, lock };
}

const reason = 'Đã đối chiếu lại phiếu kết quả trên máy';
const september = day => '2026-09-' + String(day).padStart(2, '0');

test('Q01 · 2of3-2s loại ngay lần vượt thứ hai, điểm đúng Mean của tháng sau không đổi kết luận kỳ đã khoá', t => {
  const f = fixture(t);
  const rules = createWestgardHandlers(f.db);
  must(rules.saveRuleAction(f.testId, '2-2s', 'inactive', actor));
  must(rules.saveRuleAction(f.testId, '2of3-2s', 'reject', actor));
  f.parallel();
  must(f.add('2026-10-30', 105, 1, 'B1'));
  must(f.add('2026-10-31', 105, 1, 'B1'));
  const flagOf = date => {
    const row = f.db.prepare("SELECT id,level,lot FROM qc_points WHERE lot='B1' AND date=?").get(date);
    return row && pointEvaluationsOf(f.db, f.testId, [row]).get(row.id);
  };
  const verdicts = () => ['2026-10-30', '2026-10-31', '2026-11-01'].map(date => flagOf(date)?.verdict);
  assert.deepEqual(verdicts(), ['warn', 'rej', undefined]);
  f.lock();
  must(f.add('2026-11-01', 100, 1, 'B1'));
  assert.deepEqual(verdicts(), ['warn', 'rej', 'ok']);
});

test('Nâng từ 24 · giữ riêng luồng song song đang mở và giữ nguyên các giá trị gốc', t => {
  const f = fixture(t), approve = f.parallel();
  for (let i = 1; i <= 10; i++) must(f.add(september(i), 100, 1, 'B1'));
  must(f.add('2026-10-01', 100));
  must(f.add('2026-10-01', 195, 2));
  must(f.add('2026-10-01', 105, 1, 'B1'));
  const original = () => f.db.prepare('SELECT id,date,run_id,entry_seq,val,qc_mean,qc_sd,lot,voided FROM qc_points ORDER BY entry_seq').all();
  const saved = original();
  f.db.exec(`DROP INDEX idx_qc_points_context;
    ALTER TABLE qc_points DROP COLUMN run_context;
    ALTER TABLE qc_points DROP COLUMN run_level_count;
    UPDATE app_meta SET value='24' WHERE key='schemaVersion'`);
  applySchema(f.db);
  applySchema(f.db);
  assert.deepEqual(original(), saved);
  const streams = f.db.prepare('SELECT DISTINCT run_context,run_level_count FROM qc_points').all();
  assert.equal(streams.length, 2);
  assert.ok(streams.every(row => row.run_context && row.run_level_count === 2));
  approve();
  assert.equal(f.entry.queryPoints(f.testId, 2)[0].verdict, 'warn');
  assert.equal(nceQueueRows(f.db).length, 0);
});

test('Q01 · nhập lùi và huỷ điểm song song phải giải trình, không đổi được tháng khoá', t => {
  const f = fixture(t);
  f.parallel();
  must(f.add('2026-10-01', 105, 1, 'B1'));
  const backdate = () => f.add('2026-09-30', 105, 1, 'B1', reason);
  assert.equal(f.add('2026-09-30', 105, 1, 'B1').error.code, 'retro-reason-required');
  const first = must(backdate());
  assert.equal(first.retroChanges[0].after, 'rej');
  assert.equal(f.cancel(first.id).error.code, 'reason-required-retro');
  assert.equal(must(f.cancel(first.id, reason)).retroChanges[0].after, 'warn');
  f.lock();
  const count = () => f.db.prepare('SELECT count(*) n FROM activity').get().n;
  const before = count();
  assert.equal(backdate().error.code, 'retro-locked');
  assert.equal(count(), before);
  const points = f.entry.listParallelColumns(f.testId)[0].points;
  assert.equal(points.length, 1);
  assert.equal(points[0].verdict, 'warn');
});

for (const archived of [false, true]) test('Q01 · bảo vệ kỳ sau khi huỷ điểm ' + (archived ? 'lô cũ' : 'song song'), t => {
  const f = fixture(t), approve = f.parallel();
  const lot = archived ? 'A1' : 'B1';
  const evidence = must(f.add('2026-09-30', 105, 1, lot));
  must(f.add('2026-10-01', 105, 1, lot));
  if (archived) {
    createIqcNce(createNceHandlers(f.db), actor, f.testId, { date: '2026-10-01', runId: '1' });
    for (let i = 1; i <= 10; i++) must(f.add(september(i), 100, 1, 'B1'));
    approve();
  }
  f.lock();
  assert.equal(f.cancel(evidence.id, reason).error.code, 'retro-locked');
  assert.equal(f.db.prepare('SELECT voided FROM qc_points WHERE id=?').get(evidence.id).voided, 0);
});

for (const [first, second, levels] of [[105, 195, [1, 2]], [107, 200, [1]]]) {
  test('W04 · thay riêng lô M1 giữ kết luận M2 và xem trước huỷ cho ' + levels.join('/'), t => {
    const f = fixture(t);
    must(f.add('2026-10-01', first));
    const point = must(f.add('2026-10-01', second, 2));
    createIqcNce(createNceHandlers(f.db), actor, f.testId, { date: point.date, runId: point.run_id });
    const spare = must(f.config.saveLot({ data: { level: 2, lotNo: 'B2' } }, actor));
    must(f.config.saveLotGroup({ data: { name: 'Nhóm B', lotIds: [f.next.id, spare.id] } }, actor));
    must(f.set(1, 100, 2, f.next.id));
    const current = f.entry.queryPoints(f.testId, 2)[0];
    assert.equal(current.accepted, false);
    assert.deepEqual(current.runRejectedBy, levels);
    if (levels.length === 2) assert.ok(current.rules.includes('R4s'));
    assert.equal(must(f.entry.rangeCandidate(f.testId, 2)).evidence.used, 0);
    assert.equal(pointEvaluationsOf(f.db, f.testId, [point], '2026-10-31').get(point.id).accepted, false);
    assert.deepEqual(must(f.entry.getVoidPointAssessment(point.id)).rejected_levels, levels);
    assert.equal(f.cancel(point.id).error.code, 'reason-required-rejected-run');
    assert.equal(must(f.add('2026-10-02', 200, 2)).accepted, true);
  });
}

test('W05 · chuyển lô khi trùng ngày và mã không tạo R4s hay gộp nhầm lần bị loại', t => {
  const f = fixture(t), approve = f.parallel();
  for (let i = 1; i <= 10; i++) must(f.add(september(i), 100, 1, 'B1'));
  must(f.add('2026-10-01', 100));
  const a2 = must(f.add('2026-10-01', 195, 2));
  const b1 = must(f.add('2026-10-01', 105, 1, 'B1'));
  must(f.add('2026-10-02', 200, 2));
  must(f.add('2026-10-02', 107, 1, 'B1'));
  f.lock();
  approve();
  for (const point of [a2, b1]) {
    const current = f.entry.queryPoints(f.testId, point.level).find(row => row.id === point.id);
    assert.equal(current.verdict, 'warn');
    assert.equal(current.accepted, true);
    assert.equal(must(f.entry.getVoidPointAssessment(point.id)).run_rejected, false);
  }
  assert.equal(f.entry.queryPoints(f.testId, 2)[1].accepted, true);
  assert.deepEqual(nceQueueRows(f.db).map(row => row.date), ['2026-10-02']);
});

test('Q06–Q07 · SD mẫu, Mean bằng 0 và chuỗi hằng phân biệt được với dao động nhỏ', t => {
  const f = fixture(t);
  must(f.set(1, 1.17, 0.1));
  must(f.add(september(1), 1.17));
  const candidate = () => must(f.entry.rangeCandidate(f.testId, 1));
  assert.equal(candidate().proposed.sd, null);
  assert.equal(candidate().proposed.cv, null);
  for (let i = 2; i <= 20; i++) must(f.add(september(i), 1.17));
  const c = candidate();
  assert.equal(c.proposed.mean, 1.17);
  assert.equal(c.proposed.sd, 0);
  assert.equal(c.eligible, false);
  assert.equal(f.entry.applyLabRange({ data: { testId: f.testId, level: 1, reason, expectedFingerprint: c.fingerprint } }, actor).error.code, 'not-eligible');
  const series = (x, y) => evaluateRangeCandidate(Array.from({ length: 20 }, (_, i) => ({ date: september(i + 1), val: i % 2 ? x : y, verdict: 'ok' })));
  assert.equal(series(-1, 1).cv, null);
  assert.equal(series(1.17, 1.170000001).eligible, true);
});

test('Q08 · cả hai cổng cấu hình đều bảo vệ dải PXN, hoàn dải rồi mới sửa được', t => {
  const f = fixture(t);
  must(f.set(1, 10, 1));
  for (let i = 1; i <= 20; i++) must(f.add(september(i), i % 2 ? 9.8 : 10.2));
  const draft = () => ({ testId: f.testId, level: 1, reason, expectedFingerprint: must(f.entry.rangeCandidate(f.testId, 1)).fingerprint });
  must(f.entry.applyLabRange({ data: draft() }, actor));
  assert.equal(f.set(1, 17, 2).error.code, 'lab-range-protected');
  const level = f.config.listTestLevels(f.testId).find(row => row.level === 1);
  const item = { testId: f.testId, qcLotId: level.qc_lot_id, expectedLotId: level.qc_lot_id, expectedLevelVersion: level.edit_version,
    expectedPlanVersion: null, planned: false, mean: 17, sd: 2, low: 13, high: 21 };
  assert.equal(f.config.saveTargetMatrix({ level: 1, items: [item] }, actor).error.code, 'lab-range-protected');
  assert.equal(f.entry.applyLabRange({ data: { ...draft(), mean: 17, sd: 2 } }, actor).error.code, 'justification-required');
  must(f.entry.revertManufacturerRange({ data: draft() }, actor));
  must(f.set(1, 17, 2));
});
