import { teaVersion } from './helpers/tea-config.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { must } from './helpers/nce-flow.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { nceRunSnapshot } = require('../../app-dist/main/db/nce-evaluation.js');
const { insertNceRun } = require('../../app-dist/main/db/nce-repository.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');

const PERIOD = '2025-06';
const actor = { userId: 'admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
const dateOf = (day) => `${PERIOD}-${String(day).padStart(2, '0')}`;

function scenario(t, levelCount, deviations, configure = () => {}) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const config = createConfigHandlers(db);
  const instrument = must(config.saveInstrument({ data: { name: 'Máy điện giải' } }, actor), 'lưu máy');
  const assay = must(config.saveTest({ data: { name: 'Natri', instrumentId: instrument.id, unit: 'mmol/L' } }, actor), 'lưu xét nghiệm');
  const levels = Array.from({ length: levelCount }, (_, index) => ({ level: index + 1, lotNo: `LOT-${index + 1}` }));
  for (const { level } of levels) {
    must(config.saveTestLevel({ testId: assay.id, data: { level, mean: 130 + 10 * level, sd: 1 } }, actor), 'lưu Mean/SD');
  }
  const operation = makeOperationalQc(db, { testId: assay.id, instrumentId: instrument.id, assignments: levels });
  const westgard = createWestgardHandlers(db);
  configure({ config, westgard, testId: assay.id });

  const insert = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd) VALUES (?,?,?,?,?,?,?,?,?)');
  const addPoint = (id, level, date, z, lotNo = `LOT-${level}`) => {
    const mean = 130 + 10 * level;
    insert.run(id, assay.id, level, date, '1', mean + z, lotNo, mean, 1);
  };
  for (let day = 1; day <= 30; day++) {
    for (const { level, lotNo } of levels) {
      const z = deviations[day]?.[level] ?? (day % 2 ? 0.25 : -0.25);
      addPoint(`p-${day}-${level}`, level, dateOf(day), z, lotNo);
    }
  }

  const sigma = createSigmaHandlers(db);
  must(sigma.saveTeaConfig({
    testId: assay.id, expectedVersion: teaVersion(db, assay.id), source: 'eflm', tea: 8, eflmAnalyte: 'Natri',
    eflmAps: 'desirable', eflmLookupDate: `${PERIOD}-01`, eflmRef: 'Nguồn mô phỏng để kiểm thử',
  }, actor), 'lưu TEa');
  const readPeriod = () => sigma.listPeriods(assay.id, 'operational')[0].levels;
  return {
    db, config, operation, testId: assay.id, addPoint,
    point: (level, day) => westgard.analyzeLevel(assay.id, level).points.find((p) => p.date === dateOf(day)),
    cohorts: () => sigma.listCohorts(assay.id, PERIOD, levels.map(({ level }) => level)),
    readPeriod,
    setDeviation(level, day, z) {
      db.prepare('UPDATE qc_points SET val=qc_mean+? WHERE id=?').run(z, `p-${day}-${level}`);
    },
    review(cohorts) {
      must(sigma.savePeriod({
        testId: assay.id, period: PERIOD, tea: 8, teaSource: 'eflm',
        levels: cohorts.map(({ level, lot, fingerprint }) => ({
          level, biasEqa: 0.5, cvSource: 'iqc-cohort', sourceLot: lot,
          cohortReviewed: true, cohortFingerprint: fingerprint,
        })),
      }, actor), 'lưu rà soát nhóm IQC');
      return readPeriod();
    },
  };
}

test('Sigma chặn gợi ý cho nhóm có lần chạy bị loại bởi 2-2s trong một mức', (t) => {
  const fixture = scenario(t, 2, { 29: { 1: 2.2 }, 30: { 1: 2.4 } });
  const last = fixture.point(1, 30);
  assert.equal(last.verdict, 'rej');
  assert.ok(last.rules.includes('2-2s'));

  const cohorts = fixture.cohorts();
  const first = cohorts.find(({ level }) => level === 1);
  assert.equal(first.status, 'out-of-control');
  assert.equal(first.n, 30, 'giữ điểm của lần chạy chưa được xử lý trong CV');
  const [reviewed] = fixture.review([first]);
  assert.equal(reviewed.cohortStatus, 'out-of-control');
  assert.equal(reviewed.cohortReviewed, true);
  assert.ok(reviewed.sigma, 'đủ dữ liệu để tính Sigma');
  assert.equal(reviewed.qualityDesign, null);
});

test('Sigma chặn cả mức QC cùng lần chạy R4s dù mức đó không tự vi phạm', (t) => {
  const fixture = scenario(t, 3, { 30: { 1: 2.2, 2: -2.4 } });
  assert.ok(fixture.point(1, 30).rules.includes('R4s'));
  assert.equal(fixture.point(3, 30).runRejected, true);
  assert.equal(fixture.point(3, 30).rules.includes('R4s'), false);

  const cohorts = fixture.cohorts();
  assert.deepEqual(cohorts.map(({ level, status, n }) => [level, status, n]), [
    [1, 'out-of-control', 30], [2, 'out-of-control', 30], [3, 'out-of-control', 30],
  ]);
  for (const reviewed of fixture.review(cohorts)) {
    assert.equal(reviewed.cohortStatus, 'out-of-control');
    assert.ok(reviewed.sigma, 'đủ dữ liệu để tính Sigma');
    assert.equal(reviewed.qualityDesign, null);
  }
});

test('Sigma vẫn gợi ý sau rà soát khi 1-2s chỉ cảnh báo', (t) => {
  const fixture = scenario(t, 2, { 30: { 1: 2.4 } });
  const last = fixture.point(1, 30);
  assert.equal(last.verdict, 'warn');
  assert.ok(last.rules.includes('1-2s'));
  assert.equal(last.runRejected, false);

  const first = fixture.cohorts().find(({ level }) => level === 1);
  assert.equal(first.status, 'eligible');
  const [reviewed] = fixture.review([first]);
  assert.equal(reviewed.cohortReviewed, true);
  assert.ok(reviewed.qualityDesign, 'được gợi ý thiết kế QC sau khi rà soát');
});

test('Sigma yêu cầu rà soát lại M3 khi sửa M1 và M2 làm cùng lần chạy bị loại bởi R4s', (t) => {
  const fixture = scenario(t, 3, {});
  const third = fixture.cohorts().find(({ level }) => level === 3);
  const [before] = fixture.review([third]);
  assert.equal(before.cohortReviewed, true);
  assert.ok(before.qualityDesign);

  fixture.setDeviation(1, 30, 2.2);
  fixture.setDeviation(2, 30, -2.4);
  assert.equal(fixture.point(3, 30).runRejected, true);
  const [after] = fixture.readPeriod();
  assert.equal(after.cohortStale, true);
  assert.equal(after.cohortReviewed, false);
  assert.equal(after.qualityDesign, null);
});

test('Sigma giữ rà soát tháng cũ khi điểm trung tính tháng sau hoàn thành cửa sổ 2of3-2s', (t) => {
  const fixture = scenario(t, 2, { 29: { 1: 2.2 }, 30: { 1: 2.4 } }, ({ config, westgard, testId }) => {
    must(westgard.saveRuleAction(testId, '2-2s', 'inactive', actor), 'tắt 2-2s để tách tín hiệu đang kiểm');
    must(westgard.saveRuleAction(testId, '2of3-2s', 'reject', actor), 'bật 2of3-2s với hành động loại bỏ');
    must(config.saveRuleScope(testId, '2of3-2s', 'within', actor), 'chọn phạm vi trong từng mức');
  });
  const { db, testId } = fixture;
  db.prepare("INSERT INTO nce_records(id,source,test_id,status,qc_resolved) VALUES (?,'iqc',?,'closed',1)")
    .run('nce-prior', testId);
  // Hai điểm vượt đầu tiên thuộc giai đoạn mới nên chưa đủ cửa sổ ba điểm.
  db.prepare('INSERT INTO nce_cuts(id,nce_record_id,test_id,date,run_id) VALUES (?,?,?,?,?)')
    .run('cut-29', 'nce-prior', testId, dateOf(29), '1');

  assert.equal(fixture.point(1, 30).verdict, 'warn');
  const first = fixture.cohorts().find(({ level }) => level === 1);
  assert.equal(first.status, 'eligible');
  assert.equal(first.n, 30);
  const [before] = fixture.review([first]);
  assert.equal(before.cohortReviewed, true);
  assert.ok(before.qualityDesign);

  fixture.addPoint('next-month-neutral', 1, '2025-07-01', 0);
  const lastOfPeriodOnFullChart = fixture.point(1, 30);
  assert.equal(lastOfPeriodOnFullChart.verdict, 'rej');
  assert.ok(lastOfPeriodOnFullChart.rules.includes('2of3-2s'));

  const afterCohort = fixture.cohorts().find(({ level }) => level === 1);
  assert.equal(afterCohort.fingerprint, first.fingerprint);
  assert.equal(afterCohort.status, 'eligible');
  assert.equal(afterCohort.n, 30);
  const [after] = fixture.readPeriod();
  assert.equal(after.cohortStale, false);
  assert.equal(after.cohortReviewed, true);
  assert.ok(after.qualityDesign);
});

test('Sigma chỉ bỏ điểm thuộc tập lô của lần chạy đã đóng NCE, giữ lô song song cùng mã', (t) => {
  const fixture = scenario(t, 3, { 30: { 1: 2.2, 2: -2.4 } });
  const { db, config, operation, testId } = fixture;
  const parallelLot = must(config.saveLot({ data: { lotNo: 'LOT-CANDIDATE', level: 1 } }, actor), 'lưu lô ứng viên');
  must(config.createLotTransition({ data: {
    panelId: operation.panelId, fromLotId: operation.lotIds[0], toLotId: parallelLot.id,
    startDate: dateOf(1), status: 'active', criteria: [{ testId, level: 1, mean: 140, sd: 1 }],
  } }, actor), 'bắt đầu chạy lô song song');
  fixture.addPoint('parallel-candidate-30', 1, dateOf(30), 0.1, parallelLot.lot_no);

  const snapshot = nceRunSnapshot(db, testId, { date: dateOf(30), runId: '1' });
  assert.equal(snapshot.points.find(({ pointId }) => pointId === 'p-30-1')?.verdict, 'rej');
  assert.equal(snapshot.points.find(({ pointId }) => pointId === 'p-30-3')?.verdict, 'ok');
  assert.equal(snapshot.points.find(({ pointId }) => pointId === 'parallel-candidate-30')?.verdict, 'none');
  db.prepare("INSERT INTO nce_records(id,source,test_id,status,qc_resolved) VALUES (?,'iqc',?,'closed',1)")
    .run('nce-closed', testId);
  insertNceRun(db, 'nce-closed', 'trigger', snapshot, actor, `${dateOf(30)}T10:00:00.000Z`);

  const cohorts = fixture.cohorts();
  for (const level of [1, 2, 3]) {
    const main = cohorts.find(({ lot }) => lot === `LOT-${level}`);
    assert.equal(main.n, 29, `lô chính M${level} bỏ điểm của lần chạy đã xử lý`);
    assert.equal(main.excluded.resolved, 1);
    assert.equal(main.outOfControl.unresolved, 0);
  }
  const parallel = cohorts.find(({ lot }) => lot === parallelLot.lot_no);
  assert.ok(parallel, 'cùng mã lần chạy nhưng vẫn có nhóm IQC của lô song song');
  assert.equal(parallel.n, 1);
  assert.equal(parallel.excluded.resolved, 0);
  assert.equal(parallel.outOfControl.unresolved, 0);
});
