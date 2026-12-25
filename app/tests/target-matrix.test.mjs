import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { addChangeListener } = require('../../app-dist/main/ipc/shared.js');
const admin = { userId: 'u1', username: 'admin', role: 'admin', name: 'Quản trị', clientId: 'test' };

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const api = createConfigHandlers(db);
  const instrumentId = api.saveInstrument({ data: { name: 'Máy thử' } }, admin).data.id;
  const [old, next] = ['L1', 'L2'].map(lotNo => api.saveLot({ data: { lotNo, level: 1 } }, admin).data.id);
  const items = ['A', 'B', 'C'].map((name, index) => {
    const testId = api.saveTest({ data: { name, instrumentId } }, admin).data.id;
    const expectedLotId = index === 1 ? null : old;
    if (expectedLotId) assert.ok(api.saveTestLevel({ testId, data: { level: 1, qcLotId: old, mean: 3, sd: 1 } }, admin).ok);
    return { testId, expectedLotId, qcLotId: index === 2 ? '' : next, planned: index === 0,
      expectedLevelVersion: api.listTestLevels(testId)[0].edit_version, expectedPlanVersion: null,
      mean: index === 2 ? 3 : 5, sd: 1, low: null, high: null };
  });
  const snapshot = () => ['test_levels', 'planned_targets', 'lot_groups', 'activity'].map(table =>
    db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all());
  return { db, api, items, snapshot };
}

test('Bảng Mean/SD kiểm tra quyền, lô cũ, dòng trùng và cả đợt trước khi ghi', t => {
  const { api, items, snapshot } = setup(t);
  const before = snapshot();
  const save = rows => api.saveTargetMatrix({ level: 1, items: rows }, admin);
  assert.equal(api.saveTargetMatrix({ level: 1, items }, { ...admin, role: 'viewer' }).error.code, 'forbidden');
  assert.equal(save([...items, items[0]]).error.code, 'invalid-row');
  assert.equal(save([items[1], { ...items[2], expectedLotId: null }]).error.code, 'stale-lot');
  assert.equal(save([items[0], items[1], { ...items[2], sd: -1 }]).error.code, 'invalid-sd');
  assert.deepEqual(snapshot(), before);
});

test('Lỗi ở dòng cuối hoàn tác mức đang dùng, dự kiến, lịch sử và nhật ký trước khi thử lại', t => {
  const { db, api, items, snapshot } = setup(t);
  const before = snapshot();
  const events = [];
  const stop = addChangeListener(payload => events.push(payload));
  t.after(stop);
  const save = () => api.saveTargetMatrix({ level: 1, items }, admin);
  db.exec(`CREATE TEMP TRIGGER fail_unlink BEFORE UPDATE ON test_levels
    WHEN OLD.qc_lot_id IS NOT NULL AND NEW.qc_lot_id IS NULL
    BEGIN SELECT RAISE(ABORT, 'Lỗi thử gỡ lô'); END`);
  assert.throws(save, /Lỗi thử gỡ lô/);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(events, []);
  db.exec('DROP TRIGGER fail_unlink');
  assert.deepEqual(save(), { ok: true, data: { saved: 3 } });
  const levels = items.map(item => api.listTestLevels(item.testId)[0]);
  assert.deepEqual(levels.map(row => row.qc_lot_id), [items[0].expectedLotId, items[1].qcLotId, null]);
  assert.deepEqual(levels.map(row => row.mean), [3, 5, 3]);
  assert.equal(api.listPlannedTargets()[0].test_id, items[0].testId);
  assert.equal(events.filter(event => event.tables.includes('test_levels')).length, 1);
  const applied = snapshot();
  events.length = 0;
  db.exec(`CREATE TEMP TRIGGER fail_mean BEFORE UPDATE ON test_levels
    WHEN NEW.mean=9 BEGIN SELECT RAISE(ABORT, 'Lỗi thử sửa số'); END`);
  const edits = items.slice(0, 2).map((item, index) => ({
    ...item, expectedLotId: levels[index].qc_lot_id, expectedLevelVersion: levels[index].edit_version,
    qcLotId: levels[index].qc_lot_id, planned: false, mean: 8 + index,
  }));
  assert.throws(() => api.saveTargetMatrix({ level: 1, items: edits }, admin), /Lỗi thử sửa số/);
  assert.deepEqual(snapshot(), applied);
  assert.deepEqual(events, []);
});
