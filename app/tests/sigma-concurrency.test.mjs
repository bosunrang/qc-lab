import { teaVersion } from './helpers/tea-config.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { listActivity } from './helpers/activity.mjs';
import { must } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');

const period = '2025-06';
const nextPeriod = '2025-07';
const admin = { userId: 'a', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'ca-sang' };
const technician = { userId: 'b', username: 'ktv', name: 'Kỹ thuật viên', role: 'technician', clientId: 'ca-chieu' };
const initialLevels = [
  { level: 1, tea: 10, targetMean: 100, cv: 2, biasEqa: 0.5 },
  { level: 2, tea: 10, targetMean: 200, cv: 4, biasEqa: 1 },
];

function scenario(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const config = createConfigHandlers(db);
  const machine = must(config.saveInstrument({ data: { name: 'Máy sinh hóa' } }, admin), 'lưu máy');
  const assay = must(config.saveTest({ data: { name: 'Glucose', instrumentId: machine.id, unit: 'mg/dL' } }, admin), 'lưu xét nghiệm');
  for (const [level, mean] of [[1, 100], [2, 200]]) {
    must(config.saveTestLevel({ testId: assay.id, data: { level, mean, sd: 2 } }, admin), 'lưu mức QC');
  }
  const sigma = createSigmaHandlers(db);
  const read = (mode) => sigma.listPeriods(assay.id, mode);
  return {
    db, sigma, read, testId: assay.id,
    create: () => must(sigma.savePeriod({
      testId: assay.id, period, tea: 10, teaSource: 'lab', levels: initialLevels, createOnly: true,
    }, admin), 'tạo kỳ Sigma'),
    seedLegacy(levels) {
      db.prepare('INSERT INTO sigma_data(id,test_id,period,tea,tea_source,lv_json) VALUES (?,?,?,?,?,?)')
        .run(`${assay.id}:${period}`, assay.id, period, 10, 'lab', JSON.stringify(levels));
    },
    edit(view, targetLevel, patch, actor = admin) {
      const saved = view.savedTea ?? { tea: view.tea, source: view.teaSource };
      return sigma.savePeriod({
        testId: view.testId, period: view.period, tea: saved.tea, teaSource: saved.source, expectedRevision: view.revision,
        levels: view.levels.map(({ level, teaSnapshot, targetMean, cv, biasEqa }) => ({
          level, tea: teaSnapshot, targetMean, cv, biasEqa, ...(level === targetLevel ? patch : {}),
        })),
      }, actor);
    },
  };
}

function stale(fixture, act) {
  const before = fixture.read();
  const audit = listActivity(fixture.db);
  const result = act();
  assert.equal(result.ok, false, 'thao tác từ bản đọc cũ phải bị từ chối');
  assert.equal(result.error.code, 'stale-sigma-period');
  assert.deepEqual(fixture.read(), before, 'không ghi vào kỳ hoặc tạo kỳ mới khi xung đột');
  assert.deepEqual(listActivity(fixture.db), audit, 'xung đột không ghi nhật ký');
}

test('hai người sửa hai mức từ cùng bản đọc: yêu cầu sau phải tải lại để giữ sửa đổi trước', (t) => {
  const f = scenario(t);
  f.create();
  const [a] = f.read('operational');
  const [b] = f.read('operational');
  assert.equal(a.revision, b.revision);

  const firstWrite = must(f.edit(a, 1, { cv: 3 }), 'ghi CV mức 1');
  stale(f, () => f.edit(b, 2, { biasEqa: 1.5 }, technician));
  const [fresh] = f.read('operational');
  assert.equal(fresh.revision, firstWrite.revision);
  assert.notEqual(fresh.revision, a.revision);
  assert.deepEqual(fresh.levels.map(({ cv, biasEqa }) => [cv, biasEqa]), [[3, 0.5], [4, 1]]);

  const secondWrite = must(f.edit(fresh, 2, { biasEqa: 1.5 }, technician), 'ghi Bias mức 2 sau khi tải lại');
  assert.notEqual(secondWrite.revision, fresh.revision);
  assert.deepEqual(secondWrite.levels.map(({ cv, biasEqa }) => [cv, biasEqa]), [[3, 0.5], [4, 1.5]]);
});

test('kỳ lưu trước khi có phiên bản vẫn đọc và sửa được, nhưng phải gửi phiên bản vừa đọc', (t) => {
  const f = scenario(t);
  f.seedLegacy(initialLevels);
  const [stored] = f.read();
  const [operational] = f.read('operational');
  assert.equal(typeof stored.revision, 'string');
  assert.ok(stored.revision);
  assert.equal(operational.revision, stored.revision, 'hai chế độ đọc phải dùng cùng phiên bản của dòng');
  assert.equal(f.read()[0].revision, stored.revision, 'đọc lại không đổi phiên bản');

  stale(f, () => f.edit({ ...stored, revision: undefined }, 1, { cv: 3 }));
  const saved = must(f.edit(stored, 1, { cv: 3 }), 'lưu kỳ cũ sau khi đọc');
  assert.equal(saved.levels[0].cv, 3);
  assert.notEqual(saved.revision, stored.revision);
});

test('đổi tên kỳ kiểm phiên bản và biểu mẫu cũ không tạo lại tháng đã đổi tên', (t) => {
  const f = scenario(t);
  const original = f.create();
  const rename = (view) => f.sigma.renamePeriod({ id: view.id, period: nextPeriod, expectedRevision: view.revision }, admin);
  const updated = must(f.edit(original, 1, { cv: 2.5 }), 'sửa kỳ trước khi người khác đổi tên');
  stale(f, () => rename(original));
  stale(f, () => rename({ ...updated, revision: undefined }));

  const renamed = must(rename(f.read()[0]), 'đổi tên sau khi tải lại');
  assert.equal(renamed.period, nextPeriod);
  assert.equal(renamed.revision, f.read()[0].revision);
  stale(f, () => f.edit(updated, 2, { cv: 5 }));
  assert.deepEqual(f.read().map(({ period, levels }) => [period, ...levels.map(({ cv }) => cv)]), [[nextPeriod, 2.5, 4]]);
});

test('xoá kỳ kiểm phiên bản và biểu mẫu đang mở không tạo lại tháng đã xoá', (t) => {
  const f = scenario(t);
  const original = f.create();
  const remove = (view) => f.sigma.removePeriod({ data: { id: view.id, expectedRevision: view.revision } }, admin);
  const updated = must(f.edit(original, 1, { cv: 2.5 }), 'sửa kỳ trước khi người khác xoá');
  stale(f, () => remove(original));
  stale(f, () => remove({ ...updated, revision: undefined }));

  const [latest] = f.read();
  must(remove(latest), 'xoá kỳ sau khi tải lại');
  stale(f, () => f.edit(latest, 2, { cv: 5 }));
  assert.deepEqual(f.read(), []);
});

test('chụp TEa lịch sử từ cấu hình cũng làm hết hiệu lực biểu mẫu Sigma đang mở', (t) => {
  const f = scenario(t);
  f.seedLegacy(initialLevels.map(({ tea: _tea, ...level }) => level));
  const [old] = f.read('operational');
  assert.equal(old.levels[0].teaSnapshot, null);
  must(f.sigma.saveTeaConfig({
    testId: f.testId, expectedVersion: teaVersion(f.db, f.testId), source: 'eflm', tea: 9, eflmAnalyte: 'Glucose', eflmAps: 'desirable',
    eflmLookupDate: '2025-06-01', eflmRef: 'Nguồn mô phỏng để kiểm thử',
  }, admin), 'đổi TEa vận hành và chụp lịch sử');

  const [fresh] = f.read('operational');
  assert.deepEqual(fresh.levels.map(({ teaSnapshot }) => teaSnapshot), [10, 10]);
  stale(f, () => f.edit(old, 1, { cv: 2.5 }));
  assert.notEqual(fresh.revision, old.revision);
  const edited = must(f.edit(fresh, 1, { cv: 2.5 }), 'lưu CV từ biểu mẫu đã tải lại');
  assert.deepEqual(edited.levels.map(({ cv, teaSnapshot }) => [cv, teaSnapshot]), [[2.5, 10], [4, 10]]);
});
