// Q02–Q05. Dữ liệu song song dùng để duyệt phải thuộc đúng hồ sơ và
// được đánh giá theo dải xin duyệt. Lịch sử vẫn dùng dải lúc nhập.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { must } from './helpers/nce-flow.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const actor = { userId: 'u1', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };

function scenario() {
  const db = openDatabase(':memory:');
  const config = createConfigHandlers(db);
  const entry = createEntryHandlers(db);
  const instrumentId = must(config.saveInstrument({ data: { name: 'Máy A' } }, actor), 'máy').id;
  const testId = must(config.saveTest({ data: { name: 'Glucose', instrumentId } }, actor), 'xét nghiệm').id;
  const panelId = must(config.savePanel({ data: { name: 'Panel A', instrumentId, testIds: [testId] } }, actor), 'panel').id;
  const [fromLotId, toLotId, otherLotId] = ['A1', 'B1', 'C1'].map(lotNo =>
    must(config.saveLot({ data: { lotNo, level: 1 } }, actor), 'lô').id);
  must(config.saveTestLevel({ testId, data: { level: 1, mean: 90, sd: 2, qcLotId: fromLotId } }, actor), 'mức');
  makeOperationalQc(db, { testId, instrumentId, panelId, assignments: [{ level: 1, lotId: fromLotId }] });
  const criteria = (mean, sd = 2) => [{ testId, level: 1, mean, sd }];
  const data = { panelId, fromLotId, toLotId, startDate: '2026-05-01', status: 'active', criteria: criteria(100) };
  const save = (updates, id) => config.createLotTransition({ id, data: { ...data, ...updates } }, actor);
  const transition = must(save({}), 'chạy song song');
  const accept = (updates = {}) => save({ status: 'accepted', ...updates }, transition.id);
  function enter(...values) {
    values.forEach((val, i) => {
      const date = `2026-05-${String(i + 1).padStart(2, '0')}`;
      must(entry.addPoint({ data: { testId, date, runId: `${date}-1`, level: 1, lotNo: 'B1', val } }, actor), 'nhập lô B1');
    });
  }
  function assertNotApplied() {
    const saved = config.listLotTransitions().find(row => row.id === transition.id);
    assert.deepEqual([saved.status, saved.to_lot_id, saved.approved_by], ['active', toLotId, '']);
    assert.equal(config.listTestLevels(testId)[0].qc_lot_id, fromLotId);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM activity WHERE type='Áp dụng chuyển tiếp lô'").get().n, 0);
  }
  return { db, config, entry, instrumentId, testId, otherLotId, transition, criteria, save, accept, enter, assertNotApplied };
}

test('Q02 không lấy kết quả lô B1 để áp dụng lô C1, đổi lô nguồn hay đổi Panel trong lần duyệt', () => {
  const s = scenario();
  s.enter(99, 101, 99, 101, 99, 101, 99, 101, 99, 101);
  const other = must(s.config.savePanel({ data: { name: 'Panel B', instrumentId: s.instrumentId, testIds: [s.testId] } }, actor), 'panel khác');
  for (const change of [{ toLotId: s.otherLotId }, { fromLotId: s.otherLotId }, { panelId: other.id }]) {
    assert.equal(s.accept(change).error?.code, 'transition-changed');
    s.assertNotApplied();
  }
  must(s.save({ toLotId: s.otherLotId }, s.transition.id), 'lưu cặp A1 → C1');
  const short = s.accept({ toLotId: s.otherLotId });
  assert.equal(short.error?.code, 'parallel-insufficient');
  assert.match(short.error.message, /C1.*0 kết quả \/ 0 ngày/);
});

test('Q03 tính lại theo đích đang duyệt dù vừa đổi trong lần duyệt hay đã lưu từ trước', () => {
  const s = scenario();
  s.enter(...Array(10).fill(100));
  const changed = { criteria: s.criteria(120) };
  for (const saved of [false, true]) {
    if (saved) must(s.save(changed, s.transition.id), 'đổi ứng viên');
    const short = s.accept(changed);
    assert.equal(short.error?.code, 'parallel-insufficient');
    assert.match(short.error.message, /0 kết quả \/ 0 ngày, bỏ 10 điểm/);
    s.assertNotApplied();
    const history = s.entry.listParallelColumns(s.testId)[0].points;
    assert.equal(history.length, 10);
    assert.ok(history.every(p => p.chartZ === 0 && p.verdict === 'ok' && p.qc_mean === 100 && p.qc_sd === 2));
  }
  must(s.accept({ criteria: s.criteria(100, 3) }), 'đích mới hợp lệ');
  assert.equal(s.config.listTestLevels(s.testId)[0].sd, 3);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM qc_points WHERE qc_mean=100 AND qc_sd=2').get().n, 10);
});

test('Q04 mỗi xét nghiệm và mức chỉ chạy một hồ sơ dù khác Panel hoặc lô nguồn', () => {
  const s = scenario();
  const second = { toLotId: s.otherLotId };
  const conflict = s.save(second);
  assert.equal(conflict.error?.code, 'parallel-conflict');
  assert.match(conflict.error.message, /Glucose M1.*A1 → B1.*Panel A/);
  assert.equal(s.save({ fromLotId: s.otherLotId }).error?.code, 'parallel-conflict');
  const other = must(s.config.savePanel({ data: { name: 'Panel B', instrumentId: s.instrumentId, testIds: [s.testId] } }, actor), 'panel khác');
  assert.equal(s.save({ ...second, panelId: other.id }).error?.code, 'parallel-conflict');
  const planned = must(s.save({ ...second, status: 'planned' }), 'dự kiến');
  assert.equal(s.save(second, planned.id).error?.code, 'parallel-conflict');
  // Dữ liệu trùng từ phiên bản cũ cũng phải được giải quyết trước khi duyệt.
  s.db.prepare("UPDATE lot_transitions SET status='active' WHERE id=?").run(planned.id);
  assert.equal(s.config.listLotTransitions().filter(row => row.parallel_conflict).length, 2);
  assert.equal(s.accept().error?.code, 'parallel-conflict');
  s.assertNotApplied();
  must(s.save({ status: 'rejected' }, s.transition.id), 'ngừng hồ sơ thứ nhất');
  must(s.save(second, planned.id), 'chạy hồ sơ thứ hai');
  assert.deepEqual(s.entry.listParallelColumns(s.testId).map(c => c.lot), ['C1']);
});

test('Q04 cùng Panel và mức nhưng hai lô nguồn dùng cho hai xét nghiệm riêng vẫn chạy được', () => {
  const s = scenario();
  const instrumentId = s.instrumentId;
  const testId = must(s.config.saveTest({ data: { name: 'Ure', instrumentId } }, actor), 'xét nghiệm khác').id;
  const data = { name: 'Panel A', instrumentId, testIds: [s.testId, testId] };
  must(s.config.savePanel({ id: s.transition.panel_id, data }, actor), 'bổ sung xét nghiệm');
  must(s.config.saveTestLevel({ testId, data: { level: 1, mean: 5, sd: 1, qcLotId: s.otherLotId } }, actor), 'gán lô C1');
  const toLotId = must(s.config.saveLot({ data: { lotNo: 'D1', level: 1 } }, actor), 'lô D1').id;
  must(s.save({ fromLotId: s.otherLotId, toLotId, criteria: [{ testId, level: 1, mean: 5, sd: 1 }] }), 'chạy C1 → D1');
  assert.equal(s.config.listLotTransitions().some(row => row.parallel_conflict), false);
  assert.deepEqual(s.entry.listParallelColumns(s.testId).map(c => c.lot), ['B1']);
  assert.deepEqual(s.entry.listParallelColumns(testId).map(c => c.lot), ['D1']);
});

test('Q04 chặn sửa thành viên khiến hai Panel đang chạy chồng lấn, cho phép hai tập xét nghiệm riêng', () => {
  const s = scenario();
  const instrumentId = s.instrumentId;
  const testId = must(s.config.saveTest({ data: { name: 'Ure', instrumentId } }, actor), 'xét nghiệm khác').id;
  const data = { name: 'Panel B', instrumentId, testIds: [testId] };
  const panel = must(s.config.savePanel({ data }, actor), 'panel khác');
  must(s.save({ panelId: panel.id, toLotId: s.otherLotId, criteria: [{ testId, level: 1, mean: 5, sd: 1 }] }), 'khác xét nghiệm');
  const overlap = s.config.savePanel({ id: panel.id, data: { ...data, testIds: [testId, s.testId] } }, actor);
  assert.equal(overlap.error?.code, 'parallel-conflict');
  assert.deepEqual(s.config.listPanels().find(p => p.id === panel.id).testIds, [testId]);
});

test('Q04 yêu cầu bật hồ sơ đến sau khi duyệt lô khác không tạo cột chạy trên lô cũ đã hết', () => {
  const s = scenario();
  const other = { toLotId: s.otherLotId };
  const planned = must(s.save({ ...other, status: 'planned' }), 'dự kiến');
  s.enter(...Array(10).fill(100));
  must(s.accept(), 'duyệt B1');
  assert.equal(s.save(other, planned.id).error?.code, 'depleted-lot');
  assert.equal(s.config.listLotTransitions().find(row => row.id === planned.id).status, 'planned');
});

test('Q05 Z trên biểu đồ song song và cảnh báo cùng lấy dải đã chốt trên điểm', () => {
  const s = scenario();
  s.enter(105);
  must(s.save({ criteria: s.criteria(105) }, s.transition.id), 'đổi ứng viên');
  const view = s.entry.getEntryWindow(s.testId, {
    worksheetFrom: '2026-05-01', worksheetTo: '2026-05-31', chartFrom: '2026-05-01', chartTo: '2026-05-31',
  });
  const [column] = view.parallelColumns;
  const [point] = column.points;
  assert.deepEqual([column.mean, point.qc_mean, point.chartZ, point.verdict], [105, 100, 2.5, 'warn']);
  assert.ok(point.rules.includes('1-2s'));
});
