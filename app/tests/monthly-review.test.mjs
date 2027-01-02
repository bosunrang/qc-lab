// Biên bản xem xét dữ liệu QC theo tháng (GV4 mục 2, ISO 15189:2022 7.3.7.2,
// 2026-11-03): main tổng hợp số liệu tháng theo đúng kết luận Westgard của
// các trang khác, người có quyền `qc.config` ký kết luận, lần ký lưu kèm ảnh
// chụp số liệu; khoá kỳ chưa có biên bản là việc còn tồn cần xác nhận.
import assert from 'node:assert/strict';
import { currentReviewKey } from './helpers/review-key.mjs';
import test from 'node:test';
import { createRequire } from 'node:module';
import { must } from './helpers/nce-flow.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const require = createRequire(import.meta.url);
const { reviewSnapshotKey, summarizeReviewGroup, validateReviewSignature } = require('../../app-dist/main/domain/monthly-review.js');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');

const admin = { userId: 'u1', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
const tech = { userId: 'u2', username: 'ktv', name: 'KTV', role: 'technician', clientId: 'test' };

test('tổng hợp một nhóm: thống kê trên kết quả được chấp nhận, so với đích', () => {
  const p = (val, status = 'accepted', qcMean = 100, qcSd = 2, date = '2026-10-01') => ({ date, val, qcMean, qcSd, status });
  const stats = summarizeReviewGroup([p(101), p(103), p(102), p(120, 'rejected'), p(99, 'unevaluated')]);
  assert.deepEqual([stats.n, stats.accepted, stats.rejected, stats.unevaluated], [5, 3, 1, 1]);
  assert.equal(stats.mean, 102);
  assert.equal(stats.sd, 1);
  assert.equal(stats.shiftSd, 1, '(102 − 100) / 2');
  assert.equal(stats.biasPct, 2);
  assert.equal(stats.targetChanged, false);
  const changed = summarizeReviewGroup([p(101, 'accepted', 100, 2, '2026-10-01'), p(111, 'accepted', 110, 3, '2026-10-20')]);
  assert.deepEqual([changed.targetMean, changed.targetSd, changed.targetChanged], [110, 3, true], 'đích lấy theo điểm mới nhất, đánh dấu đổi đích');
});

test('kiểm tra khi ký: tháng chưa tới, kết luận, nhận xét bắt buộc khi cần theo dõi', () => {
  assert.equal(validateReviewSignature({ ym: '2026-12', conclusion: 'ok' }, '2026-11-03').code, 'future-period');
  assert.equal(validateReviewSignature({ ym: '2026-10', conclusion: 'x' }, '2026-11-03').code, 'invalid-conclusion');
  assert.equal(validateReviewSignature({ ym: '2026-10', conclusion: 'monitor', note: 'ngắn' }, '2026-11-03').code, 'note-required');
  assert.equal(validateReviewSignature({ ym: '2026-10', conclusion: 'ok' }, '2026-11-03').ok, true);
});

test('ký, khoá và mở khoá không nhận tháng giả hoặc âm thầm cắt kỳ sai', () => {
  const { validateLockPeriod, validateUnlockPeriod } = require('../../app-dist/main/domain/period-lock-validation.js');
  for (const ym of ['2026-00', '2025-13', '2026-01-02', '2026-01x', ['2026-01'], null]) {
    const input = { ym, conclusion: 'ok', note: 'Lý do hợp lệ' };
    for (const validate of [validateReviewSignature, validateLockPeriod, validateUnlockPeriod]) {
      assert.equal(validate(input, '2026-12-20').code, 'invalid-period');
    }
  }
});

test('biên bản đổi sau khi xem không được ký nhầm, kể cả khi chỉ thay đổi NCE', () => {
  const { db, report } = scenario();
  const ym = '2026-10';
  const expectedReview = reviewSnapshotKey(report.getQcMonthlyReview(ym));
  db.prepare("UPDATE nce_records SET status='closed' WHERE id='n1'").run();
  const stale = report.signQcMonthlyReview({ data: { ym, conclusion: 'ok', expectedReview } }, admin);
  assert.equal(stale.error.code, 'review-changed');
  const latest = report.getQcMonthlyReview(ym);
  assert.deepEqual(latest.signatures, []);
  must(report.signQcMonthlyReview({ data: { ym, conclusion: 'ok', expectedReview: reviewSnapshotKey(latest) } }, admin), 'ký sau khi tải lại');
  db.close();
});

test('phụ lục khớp biên bản theo lần chạy, bỏ lần chạy lại và giữ hồ sơ chỉ có ngày phát hiện', () => {
  const { db, report, testId } = scenario();
  db.prepare("UPDATE nce_records SET detected_at='2026-11-01'").run();
  db.prepare("INSERT INTO nce_runs(id,nce_record_id,test_id,date,run_id,role,snapshot_json) VALUES ('rr','n1',?,'2026-11-01','2','rerun','{}')").run(testId);
  db.prepare("INSERT INTO nce_records(id,nce_id,source,test_id,detected_at,status) VALUES ('n2','NCE-02','instrument',?,'2026-11-01','cancelled')").run(testId);
  const query = (date, withNce = true) => report.queryIqcReport({ testId, from: date, to: date, withNce });
  for (const [day, id] of [['2026-10-03', 'NCE-01'], ['2026-11-01', 'NCE-02']]) {
    assert.deepEqual(query(day).nce.map(row => row.nce_id), [id]);
    assert.deepEqual(report.getQcMonthlyReview(day.slice(0, 7)).nce.map(row => row.nce_id), [id]);
  }
  assert.equal(query('2026-10-03', false).nce, null);
  assert.throws(() => query('2026-02-31'), /khoảng ngày/);
  db.close();
});

test('nội kiểm theo ngày tách lô song song, lô lưu trữ và NCE cùng mã lần chạy', () => {
  const { db, report, testId } = scenario();
  const current = db.prepare('SELECT qc_lot_id AS id FROM test_levels WHERE test_id=? AND level=1').get(testId);
  const panel = db.prepare('SELECT panel_id FROM qc_panel_tests WHERE test_id=?').get(testId);
  db.exec(`INSERT INTO lot_groups(id,name,active,archived_lot_ids_json) VALUES ('archive','Nhóm trước',0,'["old","shared"]');
    INSERT INTO qc_lots(id,lot_no,level,group_id) VALUES ('old','A',1,'archive'),('next','C',1,NULL)`);
  db.prepare("INSERT INTO qc_lots(id,lot_no,level,group_id) SELECT 'shared','B',2,group_id FROM qc_lots WHERE id=?").run(current.id);
  db.prepare("INSERT INTO test_levels(id,test_id,level,qc_lot_id,mean,sd) VALUES ('level2',?,2,'shared',5,.2)").run(testId);
  db.prepare(`INSERT INTO lot_transitions(id,panel_id,from_lot_id,to_lot_id,status,criteria_json)
    VALUES ('transition',?,?,'next','active',?)`).run(panel.panel_id, current.id, JSON.stringify([{ testId, level: 1, mean: 5, sd: .2 }]));
  const add = db.prepare(`INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd)
    VALUES (?,?,?,'2026-10-03',?,5,?,5,.2)`);
  add.run('archived-1', testId, 1, 'old-run', 'A');
  add.run('archived-2', testId, 2, 'old-run', 'B');
  add.run('current-2', testId, 2, '2026-10-03-1', 'B');
  add.run('parallel-1', testId, 1, '2026-10-03-1', 'C');
  db.prepare("UPDATE nce_runs SET snapshot_json=? WHERE id='r1'").run(JSON.stringify({ points: [{ pointId: 'c' }] }));
  db.prepare("INSERT INTO nce_records(id,nce_id,source,test_id,detected_at,status) VALUES ('n2','NCE-02','instrument',?,'2026-10-03','open')").run(testId);
  const options = report.listIqcReportLotGroups(testId);
  assert.deepEqual(options.map(group => group.kind), ['current', 'parallel', 'history', 'all']);
  assert.match(options[2].label, /A \/ B.*Đã lưu trữ/);
  const query = lotGroupId => report.queryIqcReport({ testId, from: '2026-10-03', to: '2026-10-04', withNce: true, lotGroupId });
  const [active, parallel, old, all] = options.map(group => query(group.id));
  // Báo cáo một nhóm lô nêu phần cùng khoảng ngày nằm ngoài nhóm đó.
  assert.deepEqual([active, parallel, old, all].map(r => r.other_lots),
    [{ points: 3, nce: 1 }, { points: 5, nce: 2 }, { points: 4, nce: 2 }, undefined]);
  assert.deepEqual(report.queryIqcReport({ testId, from: '2026-10-03', to: '2026-10-04', withNce: false, lotGroupId: options[0].id }).other_lots, { points: 3, nce: 0 });
  const westgard = createWestgardHandlers(db);
  const currentGroup = westgard.getWestgardLotScope(testId, '');
  assert.equal(currentGroup.selectedId, options[0].id);
  assert.deepEqual(currentGroup.excludedPointIds, ['archived-2']);
  for (const [index, expected] of [[1, parallel], [2, old]]) {
    const scope = westgard.getWestgardLotScope(testId, options[index].id);
    const ids = scope.blocks.flatMap(block => block.analysis.points.map(point => point.id))
      .filter(id => !scope.excludedPointIds.includes(id));
    assert.deepEqual(ids.sort(), expected.points.map(p => p.id).sort());
  }
  assert.deepEqual(active.points.map(p => p.id).sort(), ['c', 'current-2', 'd']);
  assert.ok(active.points.find(p => p.id === 'd').voided);
  assert.deepEqual(parallel.points.map(p => p.id), ['parallel-1']);
  assert.deepEqual(old.points.map(p => p.id).sort(), ['archived-1', 'archived-2']);
  assert.deepEqual(active.nce.map(r => r.nce_id), ['NCE-01']);
  assert.deepEqual(parallel.nce, []);
  assert.deepEqual(old.nce, []);
  assert.equal(all.nce.length, 2);
  assert.equal(all.points.length, 6);
  assert.deepEqual(all, query(undefined));
  db.prepare("UPDATE nce_runs SET snapshot_json='{}' WHERE id='r1'").run();
  assert.deepEqual(query(options[0].id).nce, []);
  assert.deepEqual(query(options[1].id).nce, []);
  assert.equal(query('all').nce.length, 2);
  assert.throws(() => query('stale'), /Nhóm lô QC/);
  db.close();
});

test('tắt, xoá Panel hoặc gỡ xét nghiệm không xoá kết luận trong báo cáo, biên bản đã ký và Sigma', () => {
  const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');
  for (const change of ['UPDATE qc_panels SET active=0', 'DELETE FROM qc_panel_tests', 'DELETE FROM qc_panel_tests; DELETE FROM qc_panels']) {
    const { db, report, testId } = scenario();
    const ym = '2026-10', westgard = createWestgardHandlers(db), sigma = createSigmaHandlers(db);
    const read = () => [
      report.queryReport({ testId, from: '', to: '' }).map(p => [p.id, p.verdict, p.rules]),
      report.getQcMonthlyReview(ym).rows, sigma.listCohorts(testId, ym, [1]),
    ];
    const before = read();
    assert.equal(before[0].find(([id]) => id === 'c')[1], 'rej');
    assert.ok(westgard.analyzeLevel(testId, 1).points.length);
    must(report.signQcMonthlyReview({ data: { ym, conclusion: 'ok', expectedReview: currentReviewKey(report, ym) } }, admin), 'ký');
    db.exec(change);
    // Xen kẽ màn hình vận hành để chắc hai cách đọc không lẫn bộ nhớ đệm.
    assert.equal(westgard.analyzeLevel(testId, 1).points.length, 0, 'màn hình vận hành vẫn ẩn điểm');
    assert.deepEqual(read(), before, change);
    assert.equal(westgard.analyzeLevel(testId, 1).points.length, 0);
    assert.equal(report.getQcMonthlyReview(ym).signature_stale, false);
    db.close();
  }
});

test('gỡ xét nghiệm khỏi Panel đang chạy song song vẫn giữ kết luận của lô mới trong báo cáo', () => {
  const { db, report, testId } = scenario();
  const { panel_id, qc_lot_id } = db.prepare('SELECT pt.panel_id,tl.qc_lot_id FROM qc_panel_tests pt JOIN test_levels tl ON tl.test_id=pt.test_id WHERE pt.test_id=?').get(testId);
  db.exec("INSERT INTO qc_lots(id,lot_no,level,group_id) VALUES ('next','C',1,NULL)");
  db.prepare(`INSERT INTO lot_transitions(id,panel_id,from_lot_id,to_lot_id,status,criteria_json) VALUES ('tr',?,?,'next','active',?)`)
    .run(panel_id, qc_lot_id, JSON.stringify([{ testId, level: 1, mean: 5, sd: .2 }]));
  db.prepare("INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd) VALUES ('p',?,1,'2026-10-05','2026-10-05-1',5.8,'C',5,.2)").run(testId);
  const verdict = () => report.queryReport({ testId, from: '', to: '' }).find(p => p.id === 'p').verdict;
  assert.equal(verdict(), 'rej');
  db.exec('DELETE FROM qc_panel_tests');
  assert.equal(verdict(), 'rej');
  db.close();
});

function scenario() {
  const db = openDatabase(':memory:');
  const config = createConfigHandlers(db), report = createReportHandlers(db);
  const inst = must(config.saveInstrument({ data: { name: 'Máy A' } }, admin), 'máy');
  const t = must(config.saveTest({ data: { name: 'Glucose', instrumentId: inst.id, unit: 'mmol/L' } }, admin), 'xét nghiệm');
  makeOperationalQc(db, { testId: t.id, instrumentId: inst.id, assignments: [{ level: 1 }] });
  db.prepare('UPDATE test_levels SET mean=5, sd=0.2 WHERE test_id=? AND level=1').run(t.id);
  const lot = db.prepare('SELECT ql.lot_no FROM test_levels tl JOIN qc_lots ql ON ql.id=tl.qc_lot_id WHERE tl.test_id=?').get(t.id).lot_no;
  const ins = db.prepare(`INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided,void_rejection_json) VALUES (?,?,1,?,?,?,?,5,0.2,?,?)`);
  ins.run('a', t.id, '2026-10-01', '2026-10-01-1', 5.1, lot, 0, '');
  ins.run('b', t.id, '2026-10-02', '2026-10-02-1', 4.9, lot, 0, '');
  ins.run('c', t.id, '2026-10-03', '2026-10-03-1', 5.8, lot, 0, ''); // 1-3s: lần chạy bị loại
  ins.run('d', t.id, '2026-10-04', '2026-10-04-1', 6.0, lot, 1, '{"rules":["1-3s"],"rejectedLevels":[1]}'); // đã huỷ
  ins.run('e', t.id, '2026-09-30', '2026-09-30-1', 5.0, lot, 0, ''); // tháng khác
  db.prepare(`INSERT INTO nce_records(id,nce_id,source,test_id,detected_at,status,error_class) VALUES ('n1','NCE-01','iqc',?,'2026-10-03','open','RE')`).run(t.id);
  db.prepare(`INSERT INTO nce_runs(id,nce_record_id,test_id,date,run_id,role,snapshot_json) VALUES ('r1','n1',?,'2026-10-03','2026-10-03-1','trigger','{}')`).run(t.id);
  return { db, report, testId: t.id, lot };
}

test('Tổng quan nhắc tháng trước theo lần ký cuối, mở lại khi số liệu đổi, bỏ kỳ đã khoá', t => {
  const { db, report } = scenario();
  t.after(() => db.close());
  db.prepare("INSERT INTO users(id,username,name,role,active) VALUES ('u1','admin','Quản trị','admin',1)").run();
  const { createReminderHandlers } = require('../../app-dist/main/ipc/shift-reminders.js');
  const { getShiftReminders } = createReminderHandlers(db);
  const list = () => getShiftReminders(admin, report.getQcMonthlyReview, new Date(2026,10,1));
  const ym = '2026-10';
  assert.deepEqual(list(),[{kind:'review',ym,stale:false}]);
  must(report.signQcMonthlyReview({data:{ym, expectedReview:currentReviewKey(report,ym), conclusion:'ok'}},admin),'ký');
  assert.equal(list()[0].kind,'lock');
  db.prepare("UPDATE qc_points SET val=5.2 WHERE id='a'").run();
  assert.deepEqual(list(),[{kind:'review',ym,stale:true}]);
  db.prepare("INSERT INTO period_locks(id,ym,locked_at,locked_by,note) VALUES ('L',?,'2026-11-01','admin','')").run(ym);
  assert.deepEqual(list(),[]);
});

test('danh sách thiếu hồ sơ NCE giữ đủ các lần chạy, tách riêng hồ sơ đã lập', () => {
  const { db, report, testId, lot } = scenario();
  try {
    const add = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd) VALUES (?,?,1,?,?,6,?,5,0.2)');
    for (let day = 10; day <= 16; day++) add.run('pending-' + day, testId, '2026-10-' + day, 'Ca ' + day, lot);
    const review = report.getQcMonthlyReview('2026-10');
    assert.equal(review.pending_runs.length, 7);
    const signed = report.signQcMonthlyReview({ data: { ym: '2026-10', expectedReview: currentReviewKey(report, '2026-10'), conclusion: 'ok' } }, admin);
    assert.equal(signed.ok, true);
    add.run('pending-17', testId, '2026-10-17', 'Ca 17', lot);
    assert.equal(report.getQcMonthlyReview('2026-10').pending_runs.length, 8);
    assert.deepEqual(report.getQcMonthlyReviewSignedCopy('2026-10', signed.data.id).data.data.pending_runs, review.pending_runs);
    for (let day = 10; day <= 16; day++) {
      assert.deepEqual(review.pending_runs.find(row => row.date === '2026-10-' + day), {
        test_id: testId, test_name: 'Glucose', instrument_id: review.rows[0].instrument_id, instrument_name: 'Máy A', date: '2026-10-' + day, run_id: 'Ca ' + day,
      });
    }
    assert.deepEqual(review.nce.map(row => row.nce_id), ['NCE-01']);
    assert.deepEqual(report.getQcMonthlyReview('2026-09').pending_runs, []);
  } finally { db.close(); }
});

test('đọc lại biên bản không giữ sửa đổi từ nơi gọi hoặc dữ liệu đã hoàn tác', t => {
  const { db, report } = scenario();
  t.after(() => db.close());
  const read = () => report.getQcMonthlyReview('2026-10');
  read().rows[0].test_name = 'Sửa bản trả về';
  assert.equal(read().rows[0].test_name, 'Glucose');
  db.exec("BEGIN; UPDATE tests SET name='Bản tạm'");
  assert.equal(read().rows[0].test_name, 'Bản tạm');
  db.exec('ROLLBACK');
  assert.equal(read().rows[0].test_name, 'Glucose');
  db.exec("UPDATE tests SET name='Tên mới'");
  assert.equal(read().rows[0].test_name, 'Tên mới');
});

test('số liệu tháng theo xét nghiệm × mức × lô, kèm điểm huỷ và NCE', () => {
  const { report, lot } = scenario();
  const review = report.getQcMonthlyReview('2026-10');
  assert.equal(review.rows.length, 1);
  const [row] = review.rows;
  assert.deepEqual([row.test_name, row.instrument_name, row.level, row.lot], ['Glucose', 'Máy A', 1, lot]);
  assert.deepEqual([row.n, row.accepted, row.rejected, row.voided, row.voided_rejected], [3, 2, 1, 1, 1]);
  assert.ok(Math.abs(row.mean - 5) < 1e-9, 'Mean chỉ trên 2 kết quả được chấp nhận');
  assert.deepEqual([review.totals.points, review.totals.rejected_runs, review.totals.nce, review.totals.nce_open], [3, 1, 1, 1]);
  assert.deepEqual(review.nce.map((n) => n.nce_id), ['NCE-01']);
  assert.match(review.open_items, /1 hồ sơ NCE chưa đóng \(NCE-01\)/);
  assert.doesNotMatch(review.open_items, /biên bản/, 'trang biên bản không tự nhắc chính nó');
  assert.deepEqual(review.signatures, []);
});

test('biên bản tháng: xét nghiệm theo thứ tự thêm trong mỗi máy, không theo tên hay ngày nhập QC', () => {
  const db = openDatabase(':memory:');
  try {
    const config = createConfigHandlers(db), report = createReportHandlers(db);
    const machineB = must(config.saveInstrument({ data: { name: 'Máy B' } }, admin), 'máy B');
    const machineA = must(config.saveInstrument({ data: { name: 'Máy A' } }, admin), 'máy A');
    const addTest = (name, instrumentId) => {
      const t = must(config.saveTest({ data: { name, instrumentId, unit: 'mmol/L' } }, admin), name);
      makeOperationalQc(db, { testId: t.id, instrumentId, assignments: [{ level: 1 }] });
      db.prepare('UPDATE test_levels SET mean=5,sd=0.2 WHERE test_id=?').run(t.id);
      return t;
    };
    const first = addTest('Zinc', machineA.id);
    const otherMachine = addTest('Glucose', machineB.id);
    const last = addTest('Albumin', machineA.id);
    const insert = db.prepare(`INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd)
      VALUES (?,?,1,?,'1',5,?,5,0.2)`);
    for (const [t, date] of [[last, '2026-10-01'], [otherMachine, '2026-10-02'], [first, '2026-10-03']]) {
      const lot = db.prepare('SELECT ql.lot_no FROM test_levels tl JOIN qc_lots ql ON ql.id=tl.qc_lot_id WHERE tl.test_id=?').get(t.id).lot_no;
      insert.run(`p-${t.id}`, t.id, date, lot);
    }
    const expected = [first.id, last.id, otherMachine.id];
    assert.deepEqual(report.getQcMonthlyReview('2026-10').rows.map((r) => r.test_id), expected);
    must(config.saveTest({ id: first.id, data: { name: 'Zinc mới', instrumentId: machineA.id, unit: 'mmol/L' } }, admin), 'đổi tên');
    const rows = report.getQcMonthlyReview('2026-10').rows;
    assert.deepEqual(rows.map((r) => r.test_id), expected, 'đổi tên vẫn giữ thứ tự tạo');
    assert.deepEqual(rows.map((r) => r.instrument_name), ['Máy A', 'Máy A', 'Máy B']);
    assert.ok(rows.every((r) => r.n === 1 && r.mean === 5), 'giữ nguyên số liệu của từng xét nghiệm');
  } finally { db.close(); }
});

test('ký xem xét: cần quyền qc.config, lưu ảnh chụp, ký lại giữ lịch sử, khoá kỳ đọc được', () => {
  const { db, report } = scenario();
  db.prepare("INSERT INTO users(id,username,name,role,pass_hash,active) VALUES ('u2','ktv','KTV','technician','x',1)").run();
  assert.equal(report.signQcMonthlyReview({ data: { ym: '2026-10', expectedReview: currentReviewKey(report, '2026-10'), conclusion: 'ok' } }, tech).error?.code, 'forbidden-qc-config');
  assert.equal(report.signQcMonthlyReview({ data: { ym: '2026-10', expectedReview: currentReviewKey(report, '2026-10'), conclusion: 'action', note: '' } }, admin).error?.code, 'note-required');

  const first = must(report.signQcMonthlyReview({ data: { ym: '2026-10', expectedReview: currentReviewKey(report, '2026-10'), conclusion: 'monitor', note: 'Theo dõi Glucose sau lần chạy 03/10' } }, admin), 'ký');
  assert.equal(first.conclusion, 'monitor');
  const snapshot = JSON.parse(db.prepare('SELECT summary_json FROM qc_month_reviews WHERE id=?').get(first.id).summary_json);
  assert.equal(snapshot.totals.points, 3, 'lưu số liệu lúc ký');
  const audit = db.prepare("SELECT detail FROM activity WHERE type='Ký biên bản xem xét QC'").get().detail;
  assert.match(audit, /Kỳ 2026-10: Cần theo dõi thêm — Theo dõi Glucose.*3 kết quả, 1 lần chạy bị loại, 1 điểm huỷ, 1\/1 hồ sơ NCE chưa đóng/);

  must(report.signQcMonthlyReview({ data: { ym: '2026-10', expectedReview: currentReviewKey(report, '2026-10'), conclusion: 'ok' } }, admin), 'ký lại');
  assert.deepEqual(report.getQcMonthlyReview('2026-10').signatures.map((s) => s.conclusion), ['monitor', 'ok']);

  // Đã có biên bản: khoá kỳ chỉ còn nhắc NCE chưa đóng, không nhắc biên bản.
  const blocked = report.lockPeriod({ data: { ym: '2026-10' } }, admin);
  assert.equal(blocked.error?.code, 'period-open-items');
  assert.doesNotMatch(blocked.error.message, /biên bản/);
  assert.match(report.lockPeriod({ data: { ym: '2026-08' } }, admin).error?.message || '', /chưa có biên bản xem xét QC tháng/);
});
