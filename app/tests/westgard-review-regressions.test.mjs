import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { combinedWestgardByPoint, westgardByPoint, westgardMultiByPoint, acceptedRunPoints } = require('../../app-dist/main/domain/westgard-engine.js');
const { qcRunKey, compareQcRunKey } = require('../../app-dist/main/domain/sort-order.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
import { createIqcNce, ensureUser, releaseWith } from './helpers/nce-flow.mjs';
const actor = { userId: 'u1', username: 'admin', name: 'Admin', role: 'admin', clientId: 'review' };

function fixture() {
  const db = openDatabase(':memory:'), config = createConfigHandlers(db);
  const instrument = config.saveInstrument({ data: { name: 'Review instrument' } }, actor).data;
  const item = config.saveTest({ data: { name: 'Review analyte', instrumentId: instrument.id } }, actor).data;
  db.prepare("INSERT INTO qc_panels(id,name,instrument_id,active) VALUES ('p','Panel',?,1)").run(instrument.id);
  db.prepare("INSERT INTO qc_panel_tests(panel_id,test_id) VALUES ('p',?)").run(item.id);
  db.exec("INSERT INTO lot_groups(id,name,active,status) VALUES ('g','Group',1,''); INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('l1','g','L1',1),('l2','g','L2',2)");
  for (const level of [1, 2]) config.saveTestLevel({ testId: item.id, data: { level, mean: 100, sd: 2, qcLotId: `l${level}` } }, actor);
  const insert = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  function point(id, level, date, run, z, mean = 100, sd = 2) { insert.run(id, item.id, level, date, run, mean + z * sd, `L${level}`, mean, sd); }
  return { db, config, item, point, wg: createWestgardHandlers(db), entry: createEntryHandlers(db) };
}

test('Luật chỉ liên mức không được loại một chuỗi chỉ có M1, kể cả khi đã khai báo M2', t => {
  const { db, item, point, wg, entry } = fixture();
  t.after(() => db.close());
  db.prepare('UPDATE tests SET rule_scopes_json=? WHERE id=?').run(JSON.stringify({ '4-1s': 'across' }), item.id);
  for (let run = 1; run <= 4; run++) point('p' + run, 1, '2026-09-01', String(run), 1.2);
  const first = wg.analyzeLevel(item.id, 1).points;
  assert.equal(first[3].verdict, 'ok');
  assert.ok(first.every(p => p.accepted && !p.supportRules.includes('4-1s')));
  assert.equal(entry.queryPoints(item.id, 1).find(p => p.id === 'p4').verdict, 'ok');
  point('other', 2, '2026-09-01', '4', 1.2);
  const mixed = wg.analyzeLevel(item.id, 1).points;
  assert.equal(mixed[3].verdict, 'rej');
  assert.equal(wg.analyzeLevel(item.id, 2).points[0].verdict, 'rej');
  assert.deepEqual(mixed.filter(p => p.supportRules.includes('4-1s')).map(p => p.id), ['p2', 'p3']);
});

test('Cửa sổ liên mức cần đủ mức ngay trong cửa sổ, độc lập kênh từng mức', () => {
  for (const [rule, n] of [['3-1s', 3], ['4-1s', 4], ['6x', 6], ['8x', 8], ['9x', 9], ['10x', 10], ['12x', 12]]) {
    const only = id => id === rule;
    const rows = Array.from({ length: n }, (_, i) => ({ runId: String(i + 1), val: 1.25 }));
    const sets = [{ level: 1, mean: 0, sd: 1, pts: rows }, { level: 2, mean: 0, sd: 1, pts: [{ runId: '0', val: 0 }] }];
    assert.equal(westgardMultiByPoint(sets, only).size, 0, rule);
    assert.equal(westgardByPoint(rows, 0, 1, only).F.at(-1).level, 'rej', rule);
  }
  const set = (level, runs) => ({ level, mean: 0, sd: 1, pts: runs.map(runId => ({ runId, val: 1.25 })) });
  assert.equal(westgardMultiByPoint([set(1, ['1', '2']), set(2, ['1'])], r => r === '3-1s').size, 0);
  const lots = [1, 1, 2, 3].map((level, i) => ({ ...set(level, ['1']), key: 'lot' + i }));
  lots[3].pts[0].val = 0;
  assert.equal(westgardMultiByPoint(lots, r => r === '3-1s').size, 0, 'hai lô M1 không thay thế M3');
  lots[3].pts[0].val = 1.5;
  assert.equal(westgardMultiByPoint(lots, r => r === '3-1s').size, 4);
});

test('CUSUM nhận ra lần đổi dải dù mọi điểm ở dải giữa đều bị loại', t => {
  const { db, item, point, wg } = fixture();
  t.after(() => db.close());
  db.prepare('UPDATE tests SET cusum_on=1, cusum_k=0.5, cusum_h=2 WHERE id=?').run(item.id);
  point('a', 1, '2026-09-01', '1', 1.75);
  point('b', 1, '2026-09-01', '2', 4, 110);
  point('c', 1, '2026-09-01', '3', 1.25);
  const { points, cusum } = wg.analyzeLevel(item.id, 1);
  assert.deepEqual(points.map(p => p.accepted), [true, false, true]);
  assert.deepEqual(cusum.cPos, [1.25, 0, 0.75]);
  assert.deepEqual(cusum.ma, [1.75, NaN, 1.25]);
  assert.equal(points[2].cusumSignal, null);
  assert.equal(wg.listTestSummaries()[0].levels[0].latestVerdict, 'ok');
});

test('Mốc NCE đặt lại cả C− và MA ngay tại lần đầu bị loại, không đợi điểm đạt', t => {
  const { db, item, point, wg } = fixture();
  t.after(() => db.close());
  db.prepare('UPDATE tests SET cusum_on=1 WHERE id=?').run(item.id);
  point('a', 1, '2026-09-01', '1', -1.5);
  point('b', 1, '2026-09-02', '1', -4);
  point('c', 1, '2026-09-02', '2', -1.25);
  assert.deepEqual(wg.analyzeLevel(item.id, 1).cusum.cNeg, [-1, -1, -1.75]);
  db.prepare("INSERT INTO nce_records(id,nce_id,source,test_id,detected_at,status) VALUES ('n','n','iqc',?,'2026-09-01','closed')").run(item.id);
  db.prepare("INSERT INTO nce_cuts(id,nce_record_id,test_id,date,run_id) VALUES ('cut','n',?,'2026-09-01',NULL)").run(item.id);
  const { cusum } = wg.analyzeLevel(item.id, 1);
  assert.deepEqual(cusum.cNeg, [-1, 0, -0.75]);
  assert.deepEqual(cusum.ma, [-1.5, NaN, -1.25]);
});

test('CUSUM báo cả hai hướng khi đồng thời đạt +h và −h, không tự loại điểm', t => {
  const { db, item, point, wg } = fixture();
  t.after(() => db.close());
  db.prepare('UPDATE tests SET cusum_on=1, cusum_k=0.5, cusum_h=1 WHERE id=?').run(item.id);
  [1.75, 1.75, 1.75, -1.75].forEach((z, i) => point('p' + i, 1, '2026-09-01', String(i + 1), z));
  const { points, cusum } = wg.analyzeLevel(item.id, 1);
  assert.equal(cusum.cPos[3], 1.5);
  assert.equal(cusum.cNeg[3], -1.25);
  assert.equal(points[3].accepted, true);
  assert.equal(points[3].cusumSignal, 'CUSUM ±h');
  assert.equal(points[3].errorType, 'SE — Sai số hệ thống');
  assert.deepEqual(wg.listTestSummaries()[0].levels[0].latestRules, ['CUSUM ±h']);
});

test('Tham số CUSUM âm trong dữ liệu cũ dùng cùng mặc định với Danh mục', t => {
  const { db, item, point, wg } = fixture();
  t.after(() => db.close());
  db.prepare('UPDATE tests SET cusum_on=1, cusum_k=-2, cusum_h=-1 WHERE id=?').run(item.id);
  point('a', 1, '2026-09-01', '1', 1.5);
  const { cusum } = wg.analyzeLevel(item.id, 1);
  assert.deepEqual([cusum.k, cusum.h, cusum.cPos[0]], [0.5, 4, 1]);
});

test('Không có SD hợp lệ ở cả điểm và lô thì chưa đánh giá, không tự đánh dấu loại cả lần chạy', t => {
  const { db, item, point, wg } = fixture();
  t.after(() => db.close());
  point('a', 1, '2026-09-01', '1', 0, 100, 0);
  db.prepare('UPDATE test_levels SET sd=0 WHERE test_id=? AND level=1').run(item.id);
  const current = wg.analyzeLevel(item.id, 1).points[0];
  const archived = wg.listArchivedBlocks(item.id, 'g')[0].analysis.points[0];
  for (const p of [current, archived]) {
    assert.equal(p.verdict, 'none');
    assert.equal(p.accepted, false);
    assert.equal(p.runRejected, false);
    assert.equal(p.targetSd, null);
  }
});

test('WG01: archived values use each point target, not the last lot target', () => {
  const { db, item, point, wg } = fixture();
  point('original', 1, '2026-09-01', '1', 3.5);
  db.prepare('UPDATE test_levels SET mean=110 WHERE test_id=? AND level=1').run(item.id);
  const p = wg.listArchivedBlocks(item.id, 'g')[0].analysis.points[0];
  assert.equal(p.z, 3.5); assert.equal(p.verdict, 'rej'); assert.equal(p.targetMean, 100); assert.equal(p.accepted, false);
  db.close();
});

test('WG02: archived run1, run2, run10 order does not introduce false 2-2s', () => {
  const { db, item, point, wg } = fixture();
  point('a', 1, '2026-09-01', 'run1', 2.5);
  point('b', 1, '2026-09-01', 'run2', 0);
  point('c', 1, '2026-09-01', 'run10', 2.5);
  const points = wg.listArchivedBlocks(item.id, 'g')[0].analysis.points;
  assert.deepEqual(points.map(p => p.runId), ['run1', 'run2', 'run10']);
  assert.equal(points[2].verdict, 'warn');
  db.close();
});

test('WG03: previous lot and archived view share cross-level rules and acceptance', () => {
  const { db, item, point, wg, entry } = fixture();
  point('a', 1, '2026-09-01', 'run1', 2.5); point('b', 2, '2026-09-01', 'run1', -2.5);
  db.exec(`INSERT INTO lot_groups(id,name,active,status,archived_lot_ids_json) VALUES ('archive','Archive',0,'stopped','["l1","l2"]');
    INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('new1','g','NEW1',1),('new2','g','NEW2',2)`);
  for (const level of [1, 2]) {
    db.prepare('UPDATE test_levels SET qc_lot_id=?,mean_sd_history_json=? WHERE test_id=? AND level=?')
      .run(`new${level}`, JSON.stringify([{ qcLotId: `l${level}`, mean: 100, sd: 2 }]), item.id, level);
    db.prepare("INSERT INTO lot_transitions(id,panel_id,from_lot_id,to_lot_id,status,start_date,approved_at) VALUES (?,'p',?,?,'accepted','2026-09-02','2026-09-02')")
      .run(`tr${level}`, `l${level}`, `new${level}`);
  }
  const previous = wg.listPreviousLotBlocks(item.id), archived = wg.listArchivedBlocks(item.id, 'archive');
  assert.equal(previous.length, 2);
  assert.deepEqual(previous.map(b => b.analysis.points), archived.map(b => b.analysis.points));
  assert.ok(previous.every(b => b.analysis.points[0].rules.includes('R4s') && !b.analysis.points[0].accepted));
  assert.ok(entry.listPreviousLotSeries(item.id).every(s => s.points[0].rules.includes('R4s')));
  db.close();
});

test('WG04: equal custom run ids on different days cannot trigger within-run R4s', () => {
  const p = { val: 105, date: '2026-09-01', runId: 'morning' }, q = { val: 95, date: '2026-09-02', runId: 'morning' };
  const result = combinedWestgardByPoint([{ level: 1, pts: [p], mean: 100, sd: 2 }, { level: 2, pts: [q], mean: 100, sd: 2 }], () => true, () => true);
  assert.ok(!result.get(p).rules.includes('R4s')); assert.ok(!result.get(q).rules.includes('R4s'));
  q.date = p.date;
  assert.ok(combinedWestgardByPoint([{ level: 1, pts: [p], mean: 100, sd: 2 }, { level: 2, pts: [q], mean: 100, sd: 2 }], () => true, () => true).get(p).rules.includes('R4s'));
});

test('WG05/06: no rejected point or sibling level in a failed run enters statistics', () => {
  const { db, item, point, wg } = fixture();
  point('a', 1, '2026-09-01', 'run1', 3.5); point('b', 2, '2026-09-01', 'run1', 0);
  const a = wg.analyzeLevel(item.id, 1).points[0], b = wg.analyzeLevel(item.id, 2).points[0];
  assert.equal(a.verdict, 'rej'); assert.equal(a.accepted, false);
  assert.equal(b.verdict, 'ok'); assert.equal(b.accepted, false); assert.equal(b.runRejected, true);
  assert.equal(wg.listTestSummaries()[0].levels[1].cv, null);
  db.close();
});

test('WG07: release with an accepted rerun restarts sequence rules from that run, without changing earlier verdicts', () => {
  const { db, item, point, wg, entry } = fixture();
  const nce = createNceHandlers(db);
  ensureUser(db, actor);
  for (let day = 1; day <= 5; day++) point(`p${day}`, 1, `2026-09-0${day}`, 'morning', day === 5 ? 1.1 : 1.5);
  assert.equal(wg.analyzeLevel(item.id, 1).points[3].verdict, 'rej', '4-1s loại ngày 4');
  assert.equal(wg.analyzeLevel(item.id, 1).points[4].verdict, 'rej', 'chưa khắc phục thì ngày 5 vẫn nối chuỗi cũ');
  const opened = createIqcNce(nce, actor, item.id, { date: '2026-09-04', runId: 'morning' });
  assert.equal(wg.analyzeLevel(item.id, 1).points[4].verdict, 'rej', 'mở hồ sơ chưa đổi gì');
  // Lần rerun được đánh giá trong giai đoạn mới nên đạt; đánh giá trong giai
  // đoạn cũ thì 4-1s sẽ loại oan nó.
  const preview = nce.previewNceRelease({ data: { id: opened.record.id, rerun: { date: '2026-09-05', runId: 'morning' } } });
  assert.equal(preview.data.ok, true, JSON.stringify(preview.data.problems));
  releaseWith(nce, actor, opened, { date: '2026-09-05', runId: 'morning' });
  const points = wg.analyzeLevel(item.id, 1).points;
  assert.equal(points[3].verdict, 'rej', 'kết luận trước mốc cắt không đổi');
  assert.equal(points[4].verdict, 'ok'); assert.equal(points[4].accepted, true);
  assert.equal(entry.queryPoints(item.id, 1)[4].verdict, 'ok', 'Nhập QC và Phân tích Westgard dùng cùng mốc cắt');
  assert.deepEqual(db.prepare('SELECT date, run_id FROM nce_cuts').all().map((r) => ({ ...r })), [{ date: '2026-09-05', run_id: 'morning' }]);
  db.close();
});

test('WG07b: legacy day cut (approved effective protocol-3 record) restarts from the next day', () => {
  const { db, item, point, wg } = fixture();
  for (let day = 1; day <= 5; day++) point(`p${day}`, 1, `2026-09-0${day}`, 'morning', day === 5 ? 1.1 : 1.5);
  db.prepare("INSERT INTO nce_records(id,nce_id,source,test_id,detected_at,status,protocol_version) VALUES ('fix','NCE','iqc',?,'2026-09-04','closed',3)").run(item.id);
  db.prepare("INSERT INTO nce_cuts(id,nce_record_id,test_id,date,run_id) VALUES ('c','fix',?,'2026-09-04',NULL)").run(item.id);
  const points = wg.analyzeLevel(item.id, 1).points;
  assert.equal(points[3].verdict, 'rej'); assert.equal(points[4].verdict, 'ok');
  db.close();
});

test('WG08: alert-only 1-3s cannot hide a rejecting 1-2s override', () => {
  const result = westgardByPoint([{ val: 107 }], 100, 2, r => ['1-2s', '1-3s'].includes(r), r => r === '1-2s' ? 'reject' : 'alert');
  assert.equal(result.F[0].level, 'rej'); assert.deepEqual(new Set(result.F[0].rules), new Set(['1-3s', '1-2s']));
});

test('WG11: shared chart run axis distinguishes same-day runs and orders numerically', () => {
  const points = ['run10', 'run2', 'run1'].map(runId => ({ date: '2026-09-01', runId }));
  const keys = [...new Set(points.map(qcRunKey))].sort(compareQcRunKey);
  assert.equal(keys.length, 3); assert.deepEqual(keys.map(k => k.split('\u0000')[1]), ['run1', 'run2', 'run10']);
});

test('WG13: a failed audit rolls back batch, reset, and per-test rule writes', () => {
  const { db, item, wg } = fixture();
  const save = action => wg.saveTestRuleActions({ testId: item.id, expectedVersion: wg.listRuleSettings(2, item.id).assay.version, data: { changes: { '1-3s': action } } }, actor);
  const before = wg.listRuleSettings(2, item.id);
  db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'injected audit failure'); END");
  assert.throws(() => save('inactive'), /injected/);
  assert.deepEqual(wg.listRuleSettings(2, item.id), before);
  assert.throws(() => wg.saveRuleAction(item.id, '1-3s', 'inactive', actor), /injected/);
  assert.equal(db.prepare('SELECT rule_actions_json FROM tests WHERE id=?').get(item.id).rule_actions_json, '{}');
  // Khôi phục khi đã là mặc định không ghi gì (GV2), nên đặt sẵn một cấu
  // hình khác mặc định để lần khôi phục phải ghi rồi bị huỷ.
  db.prepare("UPDATE tests SET rule_actions_json=? WHERE id=?").run(JSON.stringify({ '1-3s': 'inactive' }), item.id);
  const customized = wg.listRuleSettings(2, item.id);
  assert.throws(() => save(''), /injected/);
  assert.deepEqual(wg.listRuleSettings(2, item.id), customized);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rule_config_history').get().n, 0, 'lịch sử cấu hình cũng được huỷ cùng lần ghi');
  assert.equal(save('false').ok, false);
  db.close();
});

test('WG14: a level without a valid target is unassessed, not a rejected sibling run', () => {
  const assessed = { date: '2026-09-01', runId: 'r1', val: 101 };
  const unassessed = { date: '2026-09-01', runId: 'r1', val: 101 };
  const flags = new Map([
    [assessed, { level: 'ok', rules: [], supportRules: [], crossRules: [], z: 1 }],
    [unassessed, { level: 'ok', rules: [], supportRules: [], crossRules: [], z: Number.NaN }],
  ]);
  const accepted = acceptedRunPoints(flags);
  assert.equal(accepted.has(assessed), true, 'mức có Mean/SD hợp lệ vẫn được tính thống kê');
  assert.equal(accepted.has(unassessed), false, 'mức thiếu Mean/SD chỉ bị loại riêng nó');

  flags.set(unassessed, { level: 'rej', rules: ['1-3s'], supportRules: [], crossRules: [], z: 3.5 });
  assert.equal(acceptedRunPoints(flags).has(assessed), false, 'một vi phạm thật vẫn loại toàn bộ cùng lần chạy');
});

test('WG15: sequence rules and 2of3 windows cannot cross a Mean/SD change', () => {
  const changedTarget = [
    { val: 103, qcMean: 100, qcSd: 2 },
    { val: 103, qcMean: 100, qcSd: 2 },
    { val: 103, qcMean: 100, qcSd: 2 },
    { val: 203, qcMean: 200, qcSd: 2 },
  ];
  const sequence = westgardByPoint(changedTarget, 100, 2, rule => rule === '4-1s');
  assert.ok(sequence.F.every(flag => !flag.rules.includes('4-1s')), '4-1s không mang chuỗi qua target mới');

  const twoOfThree = westgardByPoint([
    { val: 105, qcMean: 100, qcSd: 2 },
    { val: 105, qcMean: 100, qcSd: 2 },
    { val: 200, qcMean: 200, qcSd: 2 },
  ], 100, 2, rule => rule === '2of3-2s');
  assert.ok(!twoOfThree.F[2].rules.includes('2of3-2s'), '2of3-2s không dùng bằng chứng trước đổi target');

  const restarted = westgardByPoint([
    { val: 105, qcMean: 100, qcSd: 2 },
    { val: 205, qcMean: 200, qcSd: 2 },
    { val: 205, qcMean: 200, qcSd: 2 },
  ], 100, 2, rule => rule === '2of3-2s');
  assert.deepEqual(restarted.F.map(flag => flag.rules), [[], [], ['2of3-2s']], 'hai điểm đầu của dải mới bị loại ngay, không lấy bằng chứng của dải cũ');
  assert.deepEqual(restarted.F[2].twoOfThreeIndices, [1]);
});

test('WG16: archived concurrent lots with the same level retain each material in cross-level evaluation', () => {
  const highLotA = { date: '2026-09-01', runId: 'r1', val: 106 };
  const lowLotB = { date: '2026-09-01', runId: 'r1', val: 94 };
  const normalM2 = { date: '2026-09-01', runId: 'r1', val: 100 };
  const flags = westgardMultiByPoint([
    { level: 1, key: '1:lot-a', pts: [highLotA], mean: 100, sd: 2 },
    { level: 1, key: '1:lot-b', pts: [lowLotB], mean: 100, sd: 2 },
    { level: 2, key: '2:lot-c', pts: [normalM2], mean: 100, sd: 2 },
  ], rule => rule === 'R4s');
  assert.ok(flags.get(highLotA)?.includes('R4s'));
  assert.ok(flags.get(lowLotB)?.includes('R4s'));
  assert.equal(flags.has(normalM2), false);
});

test('2of3-2s: xét nghiệm 3 mức bị loại ngay khi hai mức vượt cùng phía, không chờ mức thứ ba', t => {
  const { db, config, item, point, wg } = fixture();
  t.after(() => db.close());
  db.exec("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('l3','g','L3',3)");
  config.saveTestLevel({ testId: item.id, data: { level: 3, mean: 100, sd: 2, qcLotId: 'l3' } }, actor);
  const verdicts = () => [1, 2, 3].map(level => wg.analyzeLevel(item.id, level).points.map(p => p.verdict).join());
  point('a', 1, '2026-09-01', '1', 2.5);
  assert.deepEqual(verdicts(), ['warn', '', ''], 'một mức vượt chưa đủ căn cứ loại');
  point('b', 2, '2026-09-01', '1', 2.5);
  assert.deepEqual(verdicts(), ['rej', 'rej', '']);
  assert.deepEqual(wg.analyzeLevel(item.id, 2).points[0].rules, ['1-2s', '2of3-2s']);
  point('c', 3, '2026-09-01', '1', 0);
  assert.deepEqual(verdicts(), ['rej', 'rej', 'ok'], 'nhập mức còn lại không đổi kết luận');
  point('d', 1, '2026-09-02', '1', 2.5);
  point('e', 2, '2026-09-02', '1', -2.1);
  assert.ok(!wg.analyzeLevel(item.id, 1).points[1].rules.includes('2of3-2s'), 'khác phía');
});

test('2of3-2s liên mức không chạy ở xét nghiệm 2 mức; hai lô cùng mức không tính là hai mức', () => {
  const set = (level, z, key) => ({ level, key, mean: 0, sd: 1, pts: [{ runId: '1', val: z }] });
  const only = rule => rule === '2of3-2s';
  const two = [set(1, 2.5), set(2, 2.5)];
  assert.equal(westgardMultiByPoint(two, only).size, 0);
  assert.equal(westgardMultiByPoint(two, only, undefined, 2).size, 0);
  assert.equal(westgardMultiByPoint(two, only, undefined, 3).size, 2);
  assert.equal(westgardMultiByPoint([set(1, 2.5, 'x'), set(1, 2.5, 'y'), set(2, 0), set(3, 0)], only).size, 0);
});

test('Luật đang bật nhưng không có kênh chạy được với số mức hiện tại phải được đánh dấu', t => {
  const { db, item, wg } = fixture();
  t.after(() => db.close());
  const runnable = id => wg.listRuleSettings(undefined, item.id).assay.rules.find(r => r.id === id).runnable;
  db.prepare('UPDATE tests SET rule_scopes_json=? WHERE id=?').run(JSON.stringify({ '2-2s': 'across', '4-1s': 'both' }), item.id);
  assert.deepEqual(['R4s', '2-2s', '4-1s', '1-3s'].map(runnable), [true, true, true, true]);
  db.prepare('UPDATE test_levels SET qc_lot_id=NULL WHERE test_id=? AND level=2').run(item.id);
  assert.deepEqual(['R4s', '2-2s', '4-1s', '1-3s'].map(runnable), [false, false, true, true]);
});

test('mức vắng mặt đúng lần đổi đích rồi nhập sau không cắt chuỗi liên mức lần hai', () => {
  const at = (level, day, old = false) => ({ level, date: '2026-09-' + String(day).padStart(2, '0'), runId: '1',
    qcMean: old ? 100 : 110, qcSd: 2, val: (old ? 100 : 110) + 2.4 });
  const flagsOf = (one, two) => combinedWestgardByPoint(
    [{ level: 1, pts: one, mean: 110, sd: 2 }, { level: 2, pts: two, mean: 110, sd: 2 }], () => false, rule => rule === '4-1s');
  // Đổi đích từ ngày 2, mức 2 chỉ nhập lại từ ngày 4: bốn điểm mới liên tiếp là 1, 1, 1, 2.
  const one = [at(1, 1, true), at(1, 2), at(1, 3), at(1, 4)], two = [at(2, 1, true), at(2, 4)];
  assert.deepEqual(flagsOf(one, two).get(two[1]).rules, ['4-1s']);
  // Mức 2 còn một điểm đích cũ trong đợt mới thì vẫn phải cắt.
  const mixed = [at(2, 1, true), at(2, 3, true), at(2, 4)];
  assert.deepEqual(flagsOf(one, mixed).get(mixed[2]).rules, []);
});
