// Đánh giá các mức đang vận hành dùng chung trong một lượt nạp (2026-11-03):
// sau mỗi lần nhập điểm, Nhập QC gọi `queryPoints`/`analyzeLevel` cho từng mức
// và `rangeCandidate`, mỗi lời gọi từng tự đánh giá lại toàn bộ các mức. Kết
// quả giữ lại chỉ được dùng khi CSDL chắc chắn chưa đổi.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { activeEvaluationOf } = require('../../app-dist/main/ipc/active-evaluation.js');
const { withTransaction } = require('../../app-dist/main/db/transaction.js');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { isoLocalDateAfter } = require('../../app-dist/main/domain/local-date.js');

const actor = { userId: 'u1', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };

function scenario(file = ':memory:') {
  const db = openDatabase(file);
  const config = createConfigHandlers(db);
  const inst = config.saveInstrument({ data: { name: 'Máy A' } }, actor).data;
  const t = config.saveTest({ data: { name: 'Natri', instrumentId: inst.id, unit: 'mmol/L' } }, actor).data;
  db.prepare('INSERT INTO qc_panels(id,name,instrument_id,active) VALUES (?,?,?,1)').run('p1', 'Panel', inst.id);
  db.prepare('INSERT INTO qc_panel_tests(panel_id,test_id) VALUES (?,?)').run('p1', t.id);
  db.prepare("INSERT INTO lot_groups(id,name,active,status) VALUES ('g1','Nhóm A',1,'')").run();
  db.prepare("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('l1','g1','LOT-1',1),('l2','g1','LOT-2',2)").run();
  config.saveTestLevel({ testId: t.id, data: { level: 1, mean: 100, sd: 2, qcLotId: 'l1' } }, actor);
  config.saveTestLevel({ testId: t.id, data: { level: 2, mean: 200, sd: 4, qcLotId: 'l2' } }, actor);
  const ins = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  ins.run('a1', t.id, 1, '2026-06-01', '2026-06-01-1', 101, 'LOT-1', 100, 2);
  ins.run('b1', t.id, 2, '2026-06-01', '2026-06-01-1', 202, 'LOT-2', 200, 4);
  return { db, testId: t.id, ins, westgard: createWestgardHandlers(db), entry: createEntryHandlers(db) };
}

const idsOf = (evaluation) => evaluation.levels.flatMap((level) => level.pts.map((point) => point.id));

test('Tổng quan ưu tiên mã xét nghiệm, sau đó tới danh mục PXN và danh mục có sẵn', () => {
  const { db, testId, westgard } = scenario();
  try {
    const summary = () => westgard.listTestSummaries().find(t => t.testId === testId);
    const initial = summary();
    assert.equal(initial.testAbbreviation, '');
    db.prepare("UPDATE tests SET tea_ref_key='qclab-sodium' WHERE id=?").run(testId);
    assert.equal(summary().testAbbreviation, 'Na');
    db.prepare("INSERT INTO tea_refs(id,analyte_id,name,abbreviation) VALUES ('ref-na','qclab-sodium','Natri','NA-X')").run();
    assert.equal(summary().testAbbreviation, 'NA-X');
    db.prepare("UPDATE tests SET abbreviation='NA-PXN' WHERE id=?").run(testId);
    assert.deepEqual(summary(), { ...initial, testAbbreviation: 'NA-PXN' });
  } finally {
    db.close();
  }
});

test('Z theo máy dùng đích của từng điểm như Levey-Jennings, bỏ ngày khác, lô cũ, điểm huỷ và panel dừng', () => {
  const { db, testId, ins, entry } = scenario();
  const machine = db.prepare('SELECT instrument_id FROM tests WHERE id=?').get(testId).instrument_id;
  const date = '2026-06-02';
  ins.run('snap', testId, 1, date, 'Mẻ 9', 108, 'LOT-1', 102, 3);
  ins.run('near', testId, 1, date, 'Mẻ 10', 105.9999, 'LOT-1', 100, 2);
  ins.run('absent', testId, 2, date, 'Mẻ 10', 200, 'LOT-2', 200, 4);
  ins.run('other', testId, 1, date, 'Mẻ 11', 102, 'LOT-X', 100, 2);
  db.prepare("UPDATE qc_points SET voided=1 WHERE id='absent'").run();
  const rows = entry.getMachineQcDay(machine, date);
  assert.equal(rows.length, 2);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['level', 'run_id', 'test_id', 'z']);
  assert.equal(rows[0].z, 2);
  assert.ok(rows[1].z < 3 && rows[1].z > 2.99);
  const window = entry.getEntryWindow(testId, { worksheetFrom: date, worksheetTo: date, chartFrom: date, chartTo: date, previousLots: {} });
  assert.deepEqual(rows.map(row => row.z), window.current[1].points.map(p => p.chartZ));
  assert.deepEqual(entry.getMachineQcDay('khác', date), []);
  assert.throws(() => entry.getMachineQcDay(machine, '2026-02-30'), /không hợp lệ/);
  db.prepare('UPDATE test_levels SET sd=NULL WHERE test_id=?').run(testId);
  assert.deepEqual(entry.getMachineQcDay(machine, date).map(row => row.z), [null, null]);
  db.prepare("UPDATE qc_panels SET active=0 WHERE id='p1'").run();
  assert.deepEqual(entry.getMachineQcDay(machine, date), []);
  db.close();
});

test('Tổng quan chỉ tổng hợp điểm chưa huỷ của lô đang chạy trong 30 ngày, loại đúng cả lần chạy', () => {
  const { db, ins, westgard, testId } = scenario();
  const today = isoLocalDateAfter(0), start = isoLocalDateAfter(-29);
  ins.run('old', testId, 1, isoLocalDateAfter(-30), '1', 100, 'LOT-1', 100, 2);
  ins.run('valid', testId, 1, start, '1', 100, 'LOT-1', 100, 2);
  ins.run('void', testId, 1, start, '2', 101, 'LOT-1', 100, 2);
  db.prepare("UPDATE qc_points SET voided=1 WHERE id='void'").run();
  ins.run('inactive', testId, 1, start, '3', 100, 'LOT-X', 100, 2);
  ins.run('invalid-z', testId, 1, start, '4', 102, 'LOT-1', 100, Number.MIN_VALUE);
  ins.run('pair', testId, 1, today, '1', 100, 'LOT-1', 100, 2);
  ins.run('reject', testId, 2, today, '1', 216, 'LOT-2', 200, 4);
  const [a,b] = westgard.listTestSummaries().find(test => test.testId === testId).levels;
  assert.deepEqual(a.daily, [{ date: start, evaluated: 1, passed: 1, rejected: 0 }, { date: today, evaluated: 1, passed: 0, rejected: 1 }]);
  assert.deepEqual(b.daily, [{ date: today, evaluated: 1, passed: 0, rejected: 1 }]);
  db.close();
});

test('Tổng quan tách cảnh báo CUSUM khỏi điểm đạt và lần chạy bị loại', () => {
  const { db, ins, westgard, testId } = scenario();
  try {
    db.prepare('UPDATE tests SET cusum_on=1,cusum_k=0.5,cusum_h=1 WHERE id=?').run(testId);
    const today = isoLocalDateAfter(0);
    ins.run('cusum', testId, 1, today, '1', 103.6, 'LOT-1', 100, 2);
    const [level] = westgard.listTestSummaries().find(t => t.testId === testId).levels;
    assert.ok(level.latestRules.includes('CUSUM +h'));
    assert.deepEqual(level.daily.find(d => d.date === today), { date: today, evaluated: 1, passed: 0, rejected: 0 });
  } finally {
    db.close();
  }
});

test('các lời gọi liền nhau dùng chung một lượt đánh giá', () => {
  const { db, testId } = scenario();
  const first = activeEvaluationOf(db, testId);
  assert.equal(activeEvaluationOf(db, testId), first);
});

test('ghi thẳng bằng SQL, không báo thay đổi: vẫn tính lại', () => {
  const { db, testId, ins } = scenario();
  activeEvaluationOf(db, testId);
  ins.run('a2', testId, 1, '2026-06-02', '2026-06-02-1', 99, 'LOT-1', 100, 2);
  assert.deepEqual(idsOf(activeEvaluationOf(db, testId)), ['a1', 'a2', 'b1']);
  db.prepare("UPDATE qc_points SET voided=1 WHERE id='a2'").run();
  assert.deepEqual(idsOf(activeEvaluationOf(db, testId)), ['a1', 'b1']);
});

test('kết nối thứ hai vừa ghi, Tổng quan và phân tích đều phải thấy thay đổi', t => {
  const dir = mkdtempSync(join(tmpdir(),'qc-evaluation-'));
  const file = join(dir,'cache.sqlite');
  const { db, testId, westgard } = scenario(file);
  const other = new DatabaseSync(file);
  t.after(() => {
    other.close();
    db.close();
    rmSync(dir,{recursive:true,force:true});
  });
  const before = westgard.listTestSummaries();
  assert.deepEqual(idsOf(activeEvaluationOf(db,testId)), ['a1','b1']);
  other.prepare("UPDATE qc_points SET voided=1 WHERE id='a1'").run();
  const after = westgard.listTestSummaries();
  assert.notDeepEqual(after,before);
  assert.deepEqual(after,createWestgardHandlers(db).listTestSummaries());
  assert.deepEqual(idsOf(activeEvaluationOf(db,testId)), ['b1']);
});

test('kết quả tính giữa transaction bị huỷ không được giữ lại', () => {
  const { db, testId, ins } = scenario();
  assert.throws(() => withTransaction(db, () => {
    ins.run('ghost', testId, 1, '2026-06-02', '2026-06-02-1', 130, 'LOT-1', 100, 2);
    assert.deepEqual(idsOf(activeEvaluationOf(db, testId)), ['a1', 'ghost', 'b1']);
    throw new Error('huỷ');
  }), /huỷ/);
  assert.deepEqual(idsOf(activeEvaluationOf(db, testId)), ['a1', 'b1'], 'điểm đã bị huỷ theo transaction không được hiện lại');
});

test('nhập điểm qua handler: các endpoint thấy điểm mới và cùng kết luận', () => {
  const { testId, westgard, entry } = scenario();
  entry.queryPoints(testId, 1);
  westgard.analyzeLevel(testId, 1);
  const added = entry.addPoint({ data: { testId, level: 1, date: '2026-06-02', runId: '2026-06-02-1', val: 107 } }, actor);
  assert.equal(added.ok, true, JSON.stringify(added));
  assert.equal(added.data.verdict, 'rej', '1-3s');
  for (const level of [1, 2]) {
    const points = entry.queryPoints(testId, level), analysis = westgard.analyzeLevel(testId, level);
    assert.deepEqual(points.map((p) => [p.id, p.verdict, p.accepted]), analysis.points.map((p) => [p.id, p.verdict, p.accepted]));
  }
  assert.ok(entry.queryPoints(testId, 1).some((p) => p.id === added.data.id));
  const summary = westgard.listTestSummaries().find((item) => item.testId === testId);
  assert.equal(summary.levels[0].latestVerdict, 'rej');
  assert.equal(entry.rangeCandidate(testId, 1).data.proposed?.n ?? 0, 1, 'dải PXN bỏ lần chạy bị loại');
});
