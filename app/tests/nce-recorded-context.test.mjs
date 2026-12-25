import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { createIqcNce, ensureUser, must } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { nceRunOutcomes } = require('../../app-dist/main/db/nce-evaluation.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');

test('W05: NCE không dùng các mức của hai luồng trùng mã làm mốc ổn định hoặc bằng chứng rerun', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const admin = { role: 'admin', userId: 'nce-admin', name: 'Quản trị', username: 'admin', clientId: 'test' };
  ensureUser(db, admin);
  const config = createConfigHandlers(db), entry = createEntryHandlers(db), nce = createNceHandlers(db);
  const instrumentId = must(config.saveInstrument({ data: { name: 'Máy QC' } }, admin), 'máy').id;
  const testId = must(config.saveTest({ data: { name: 'Glucose', instrumentId } }, admin), 'xét nghiệm').id;
  const { panelId, lotIds } = makeOperationalQc(db, {
    testId, instrumentId, assignments: [{ level: 1, lotNo: 'A1' }, { level: 2, lotNo: 'A2' }],
  });
  for (const level of [1, 2]) {
    must(config.saveTestLevel({ testId, data: { level, mean: 100, sd: 2, qcLotId: lotIds[level - 1] } }, admin), 'mức QC');
  }
  const next = must(config.saveLot({ data: { level: 1, lotNo: 'B1' } }, admin), 'lô M1 mới');
  const data = { panelId, fromLotId: lotIds[0], toLotId: next.id, startDate: '2026-09-01', criteria: [{ testId, level: 1, mean: 100, sd: 2 }] };
  const { id } = must(config.createLotTransition({ data: { ...data, status: 'active' } }, admin), 'chạy song song');
  const add = (date, level, lotNo, val = 100) => must(entry.addPoint({ data: { testId, date, runId: '1', level, lotNo, val } }, admin), 'nhập QC');
  for (let i = 1; i <= 10; i++) add('2026-09-' + String(i).padStart(2, '0'), 1, 'B1');
  add('2026-10-01', 1, 'A1', 107);
  add('2026-10-01', 2, 'A2');
  const dossier = createIqcNce(nce, admin, testId, { date: '2026-10-01', runId: '1' });
  const mixed = '2026-10-02', together = '2026-10-03';
  add(mixed, 1, 'B1');
  add(mixed, 2, 'A2');
  must(config.createLotTransition({ id, data: { ...data, status: 'accepted' } }, admin), 'duyệt chuyển M1');
  add(together, 1, 'B1');
  add(together, 2, 'A2');
  const outcomes = nceRunOutcomes(db, testId);
  assert.equal(outcomes.find(run => run.date === mixed).complete, false);
  assert.equal(outcomes.find(run => run.date === together).complete, true);
  const preview = date => must(nce.previewNceRelease({ data: {
    id: dossier.record.id, rerun: { date, runId: '1' }, lotChangeNote: 'Đã duyệt chuyển lô M1',
  } }), 'xem trước kết quả xác minh');
  const invalid = preview(mixed);
  assert.equal(invalid.ok, false);
  assert.ok(invalid.problems.some(problem => problem.code === 'rerun-mixed-context'));
  assert.equal(preview(together).ok, true);
});
