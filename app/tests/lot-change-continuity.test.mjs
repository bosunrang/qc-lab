// Đổi lô không được đổi kết luận, mốc Mean/SD hay danh sách lô cũ của các lần
// chạy trước đó.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { createIqcNce, ensureUser, must } from './helpers/nce-flow.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { rangeStartForLot, meanSdOnDate } = require('../../app-dist/main/domain/manage-validation.js');
const { isoLocalDate, isoLocalDateAfter } = require('../../app-dist/main/domain/local-date.js');

const actor = { role: 'admin', name: 'Quản trị', username: 'admin', userId: 'u-lot', clientId: 'lot' };
const day = isoLocalDateAfter;

function fixture(t, levels) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  ensureUser(db, actor);
  const config = createConfigHandlers(db), entry = createEntryHandlers(db), westgard = createWestgardHandlers(db);
  const instrumentId = must(config.saveInstrument({ data: { name: 'Máy' } }, actor)).id;
  const testId = must(config.saveTest({ data: { name: 'Glucose', instrumentId } }, actor)).id;
  const op = makeOperationalQc(db, { testId, instrumentId,
    assignments: Array.from({ length: levels }, (_, i) => ({ level: i + 1, lotNo: 'A' + (i + 1) })) });
  db.prepare('UPDATE qc_lots SET opened=?').run(day(-40));
  const target = (level, lotId, mean, sd = 2) => must(config.saveTestLevel({ testId, data: { level, mean, sd, qcLotId: lotId } }, actor));
  op.lotIds.forEach((id, i) => target(i + 1, id, 100));
  const add = (date, level, val, run = 1) => must(entry.addPoint({ data: { testId, level, val, date, runId: `${date}-${run}`,
    retroReason: 'Đã đối chiếu lại phiếu kết quả trên máy' } }, actor));
  return { db, config, entry, westgard, nce: createNceHandlers(db), testId, op, target, add };
}

test('gán nhầm lô rồi gán lại giữ nguyên các mốc Mean/SD đã có', t => {
  const f = fixture(t, 1), [lotId] = f.op.lotIds;
  const wrong = must(f.config.saveLot({ data: { lotNo: 'B1', level: 1, opened: day(-3) } }, actor)).id;
  const change = day(-10);
  f.db.prepare('UPDATE test_levels SET mean=102,mean_sd_effective_from=?,mean_sd_history_json=?').run(change, JSON.stringify([
    { mean: 100, sd: 2, qcLotId: lotId, lot: 'A1', effectiveFrom: day(-40), effectiveTo: change, source: 'mfg' },
  ]));
  f.target(1, wrong, 110);
  f.target(1, lotId, 102);
  const from = () => f.db.prepare('SELECT mean_sd_effective_from AS v FROM test_levels').get().v;
  assert.equal(from(), change, 'nối tiếp mốc đang dùng trước khi gán nhầm');
  assert.equal(f.add(day(-20), 1, 105).qc_mean, 100);
  assert.equal(f.add(day(-5), 1, 102).qc_mean, 102);
  // Lô quay lại với số khác: dải mới chỉ áp từ hôm nay, ngày trước giữ dải cũ.
  f.target(1, wrong, 110);
  f.target(1, lotId, 104);
  assert.equal(from(), isoLocalDate());
  assert.equal(f.add(day(-21), 1, 105).qc_mean, 100);
  assert.equal(f.add(day(-4), 1, 102).qc_mean, 102);
  assert.equal(f.add(day(0), 1, 104).qc_mean, 104);
});

test('mốc bắt đầu dải: lô mới theo ngày mở, lô quay lại nối mốc cũ hoặc tính từ hôm nay', () => {
  const history = JSON.stringify([{ qcLotId: 'A', mean: 100, sd: 2, effectiveFrom: '2026-01-01', effectiveTo: '2026-02-01' }]);
  const start = (id, mean, json = history) => rangeStartForLot(json, { id }, { mean, sd: 2 }, '2025-12-01', '2026-05-01');
  assert.deepEqual(start('B', 100), { from: '2025-12-01', returning: false });
  assert.deepEqual(start('A', 100), { from: '2026-01-01', returning: true });
  assert.deepEqual(start('A', 101), { from: '2026-05-01', returning: true });
  assert.deepEqual(start('A', 100, 'hỏng'), { from: '2025-12-01', returning: false });
  const current = { mean: 101, sd: 2, effectiveFrom: '2026-05-01' };
  assert.equal(meanSdOnDate(history, 'A', '2026-03-01', current).mean, 100, 'ngày lô rời vận hành dùng dải gần nhất trước đó');
  assert.equal(meanSdOnDate(history, 'A', '2025-11-01', current).mean, 101, 'trước mọi mốc thì giữ dải hiện hành');
});

test('kích hoạt nhóm lô mới: lô trước đó vẫn có trong bảng nhập và trang Westgard kèm kết luận', t => {
  const f = fixture(t, 2);
  for (const level of [1, 2]) { f.add(day(-3), level, 100); f.add(day(-2), level, level === 1 ? 105 : 100); }
  const lotIds = [1, 2].map(level => must(f.config.saveLot({ data: { lotNo: 'B' + level, level, opened: day(-1) } }, actor)).id);
  const group = must(f.config.saveLotGroup({ data: { name: 'Nhóm mới', lotIds } }, actor));
  lotIds.forEach((id, i) => f.db.prepare('INSERT INTO planned_targets(test_id,level,qc_lot_id,mean,sd) VALUES (?,?,?,101,2)').run(f.testId, i + 1, id));
  assert.equal(must(f.config.activateLotGroup({ id: group.id }, actor)).applied, 2);
  const series = f.entry.listPreviousLotSeries(f.testId);
  assert.deepEqual(series.map(item => [item.lot, item.points.map(p => p.verdict)]), [['A1', ['ok', 'warn']], ['A2', ['ok', 'ok']]]);
  assert.deepEqual(f.westgard.listPreviousLotLevels(f.testId), [1, 2]);
});

test('dữ liệu chưa có dấu luồng: nhập thêm điểm không đổi kết luận liên mức của lần chạy trước khi chuyển lô', t => {
  const f = fixture(t, 2), [fromLotId] = f.op.lotIds, old = day(-20);
  f.add(old, 1, 105); f.add(old, 2, 95);
  createIqcNce(f.nce, actor, f.testId, { date: old, runId: old + '-1' });
  const next = must(f.config.saveLot({ data: { level: 1, lotNo: 'B1' } }, actor));
  const data = { panelId: f.op.panelId, fromLotId, toLotId: next.id, startDate: day(-10), criteria: [{ testId: f.testId, level: 1, mean: 100, sd: 2 }] };
  const { id } = must(f.config.createLotTransition({ data: { ...data, status: 'active' } }, actor));
  for (let i = 10; i > 0; i--) must(f.entry.addPoint({ data: { testId: f.testId, level: 1, date: day(-i), runId: day(-i) + '-1', lotNo: 'B1', val: 100 + i % 2,
    retroReason: 'Đã đối chiếu lại phiếu kết quả trên máy' } }, actor));
  must(f.config.createLotTransition({ id, data: { ...data, status: 'accepted' } }, actor));
  f.db.prepare("UPDATE qc_points SET run_context='',run_level_count=0").run();
  const read = () => {
    const handlers = createWestgardHandlers(f.db);
    const scope = handlers.getWestgardLotScope(f.testId, '');
    const history = handlers.getWestgardLotScope(f.testId, scope.options.find(option => option.kind === 'history').id);
    const shown = points => points.filter(p => p.date === old).map(p => [p.verdict, p.rules.join(), p.runRejectedBy.join()]);
    return [...history.blocks.map(block => shown(block.analysis.points)), shown(handlers.analyzeLevel(f.testId, 2).points)];
  };
  const rejected = [['rej', '1-2s,R4s', '1,2']];
  assert.deepEqual(read(), [rejected, rejected, rejected]);
  f.add(day(0), 1, 100);
  assert.deepEqual(read(), [rejected, rejected, rejected]);
  f.add(day(0), 2, 100);
  assert.deepEqual(read(), [rejected, rejected, rejected]);
});
