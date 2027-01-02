// Đổi lô không được đổi kết luận, mốc Mean/SD hay danh sách lô cũ của các lần
// chạy trước đó.
import './helpers/renderer-imports.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { createIqcNce, ensureUser, must } from './helpers/nce-flow.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const require = createRequire(import.meta.url);
const { oldLotRunId, oldLotToAsk } = await import('../renderer/lib/entry-lot-choice.ts');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');
const { nceQueueRows } = require('../../app-dist/main/db/nce-evaluation.js');
const { rangeStartForLot, meanSdOnDate, replacedLotOnDate } = require('../../app-dist/main/domain/manage-validation.js');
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
  assert.equal(start('B', 100), '2025-12-01');
  assert.equal(start('A', 100), '2026-01-01');
  assert.equal(start('A', 101), '2026-05-01');
  assert.equal(start('A', 100, 'hỏng'), '2025-12-01');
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

test('đính chính Mean/SD: lô chưa có điểm thay thẳng số, giữ ngày bắt đầu và không để số sai trong lịch sử', t => {
  const f = fixture(t, 1), [lotId] = f.op.lotIds;
  const row = () => f.config.listTestLevels(f.testId)[0];
  const from = row().mean_sd_effective_from;
  assert.equal(row().has_points, 0);
  f.target(1, lotId, 10);
  assert.deepEqual([row().mean, row().mean_sd_effective_from, JSON.parse(row().mean_sd_history_json)], [10, from, []]);
  assert.match(f.db.prepare("SELECT detail FROM activity WHERE type='Sửa mức QC' ORDER BY seq DESC LIMIT 1").get().detail, /Mean=100 .*→ Mean=10 .*đính chính/);
  assert.equal(f.add(day(-20), 1, 10).qc_mean, 10, 'nhập bù dùng số đã đính chính');

  // Gán nhầm số, đổi sang lô khác rồi quay lại với số đúng: vẫn chưa có điểm thì cũng là khai lại.
  const g = fixture(t, 1), [first] = g.op.lotIds;
  const other = must(g.config.saveLot({ data: { lotNo: 'B1', level: 1 } }, actor)).id;
  g.target(1, other, 50);
  g.target(1, first, 10);
  assert.equal(g.add(day(-20), 1, 10).qc_mean, 10);
});

test('đính chính Mean/SD: lô đã có điểm, kể cả điểm đã huỷ, mặc định đổi dải từ hôm nay', t => {
  const f = fixture(t, 1), [lotId] = f.op.lotIds;
  const point = f.add(day(-20), 1, 101);
  must(f.entry.voidPoint({ data: { pointId: point.id, kind: 'entry', reason: 'Nhập nhầm kết quả của mẫu khác' } }, actor));
  const before = f.config.listTestLevels(f.testId)[0];
  assert.equal(before.has_points, 1);
  f.target(1, lotId, 102);
  const changed = f.config.listTestLevels(f.testId)[0];
  assert.equal(changed.mean_sd_effective_from, isoLocalDate());
  assert.equal(JSON.parse(changed.mean_sd_history_json)[0].mean, 100);
  assert.equal(f.add(day(-10), 1, 100).qc_mean, 100, 'ngày trước vẫn dùng dải cũ');
});

test('đính chính Mean/SD có lý do: áp từ ngày bắt đầu của dải sai, không sửa điểm cũ, chặn khi chạm kỳ khoá', t => {
  const f = fixture(t, 1), [lotId] = f.op.lotIds;
  const old = f.add(day(-20), 1, 101);
  const start = f.config.listTestLevels(f.testId)[0].mean_sd_effective_from;
  const save = (mean, correctionReason) => {
    const live = f.config.listTestLevels(f.testId)[0];
    return f.config.saveTargetMatrix({ level: 1, items: [{ testId: f.testId, planned: false, qcLotId: lotId, expectedLotId: lotId,
      expectedLevelVersion: live.edit_version, expectedPlanVersion: null, mean, sd: 2, low: null, high: null, correctionReason }] }, actor);
  };
  assert.equal(save(10.1, 'ngắn').error.code, 'missing-reason');
  const reason = 'Gõ nhầm 10,1 thành 100 khi khai lô';
  f.db.prepare('INSERT INTO period_locks(id,ym) VALUES (?,?)').run('k', day(-20).slice(0, 7));
  const locked = save(10.1, reason);
  assert.equal(locked.error.code, 'period-locked');
  assert.match(locked.error.message, new RegExp(day(-20).slice(5, 7) + '/' + day(-20).slice(0, 4)));
  f.db.prepare('DELETE FROM period_locks').run();
  must(save(10.1, reason));
  const live = f.config.listTestLevels(f.testId)[0];
  assert.deepEqual([live.mean, live.mfg_mean, live.mean_sd_effective_from, JSON.parse(live.mean_sd_history_json)], [10.1, 10.1, start, []]);
  assert.equal(f.db.prepare('SELECT qc_mean FROM qc_points WHERE id=?').get(old.id).qc_mean, 100, 'điểm cũ giữ Mean đã chốt');
  assert.equal(f.add(day(-15), 1, 10.1).qc_mean, 10.1);
  assert.match(f.db.prepare("SELECT detail FROM activity WHERE type='Sửa mức QC' ORDER BY seq DESC LIMIT 1").get().detail, /Mean=100 .*→ Mean=10\.1 .*Lý do: Gõ nhầm/);
});

/** Hai mức đổi sang nhóm lô B hôm nay; lô A vận hành từ 40 ngày trước. */
function switched(t, before = () => {}) {
  const f = fixture(t, 2);
  for (const level of [1, 2]) f.add(day(-3), level, 100);
  before(f);
  const lotIds = [1, 2].map(level => must(f.config.saveLot({ data: { lotNo: 'B' + level, level, opened: day(-1) } }, actor)).id);
  const group = must(f.config.saveLotGroup({ data: { name: 'Nhóm mới', lotIds } }, actor));
  lotIds.forEach((id, i) => f.db.prepare('INSERT INTO planned_targets(test_id,level,qc_lot_id,mean,sd) VALUES (?,?,?,110,4)').run(f.testId, i + 1, id));
  assert.equal(must(f.config.activateLotGroup({ id: group.id }, actor)).applied, 2);
  const put = (lotNo, date, level, val, run = 1, extra = {}) => f.entry.addPoint({ data: { testId: f.testId, level, val, date, lotNo, runId: `${date}-${run}`, ...extra } }, actor);
  return { ...f, put };
}

test('nhập bù lô cũ: đúng lô, Mean/SD của ngày ấy, ghép liên mức với mức đã chạy', t => {
  const f = switched(t, g => g.add(day(-2), 1, 105));
  // Sổ nhớ đệm lô cũ phải thấy điểm nhập bù ngay.
  assert.equal(f.entry.listPreviousLotSeries(f.testId).find(s => s.lot === 'A2').points.length, 1);
  const saved = must(f.put('A2', day(-2), 2, 105, 1, { expectedTarget: { mean: 100, sd: 2 } }));
  assert.deepEqual([saved.lot, saved.qc_mean, saved.qc_sd, saved.verdict], ['A2', 100, 2, 'rej'], '2-2s liên mức với lô A1');
  const contexts = f.db.prepare('SELECT DISTINCT run_context FROM qc_points WHERE date=?').all(day(-2));
  assert.equal(contexts.length, 1, 'hai mức cùng một lần chạy');
  assert.equal(f.entry.listPreviousLotSeries(f.testId).find(s => s.lot === 'A2').points.length, 2);
  assert.match(f.db.prepare("SELECT detail FROM activity WHERE type='Nhập QC' ORDER BY rowid DESC LIMIT 1").get().detail, /nhập bù lô cũ A2/);
  // Lô đang dùng không lẫn điểm nhập bù.
  assert.equal(f.entry.queryPoints(f.testId, 2).length, 0);
});

test('nhập bù lô cũ bị loại: vào hàng chờ NCE, lập được hồ sơ và có trong biên bản tháng', t => {
  const f = switched(t);
  const queue = () => nceQueueRows(f.db).filter(row => !row.record);
  assert.equal(queue().length, 0);
  assert.equal(must(f.put('A1', day(-2), 1, 109)).verdict, 'rej');
  assert.deepEqual(queue().map(row => [row.date, row.runId]), [[day(-2), day(-2) + '-1']]);
  const row = createReportHandlers(f.db).getQcMonthlyReview(day(-2).slice(0, 7)).rows.find(item => item.lot === 'A1');
  assert.ok(row.rejected >= 1);
  const dossier = createIqcNce(f.nce, actor, f.testId, { date: day(-2), runId: day(-2) + '-1' });
  const trigger = JSON.parse(f.db.prepare("SELECT snapshot_json FROM nce_runs WHERE nce_record_id=? AND role='trigger'").get(dossier.record.id).snapshot_json);
  const point = trigger.points.find(item => item.lot === 'A1');
  assert.deepEqual([point.verdict, point.mean, point.sd], ['rej', 100, 2]);
  assert.equal(queue().length, 0);
});

test('nhập bù làm lần sau của lô cũ thành bị loại thì lần đó cũng vào hàng chờ', t => {
  const f = switched(t, g => g.add(day(-1), 1, 105));
  assert.equal(nceQueueRows(f.db).length, 0);
  must(f.put('A1', day(-2), 1, 105, 1, { retroReason: 'Bổ sung kết quả bị sót theo sổ máy' }));
  assert.ok(nceQueueRows(f.db).some(row => row.date === day(-1)), '2-2s qua hai lần chạy');
});

test('nhập bù: chỉ nhận đúng lô vận hành của ngày chạy và vẫn giữ các cổng chặn', t => {
  const f = switched(t);
  const codeOf = (...args) => { const r = f.put(...args); return r.ok ? 'ok' : r.error.code; };
  assert.equal(codeOf('LẠ', day(-2), 1, 100), 'invalid-parallel-lot');
  assert.equal(codeOf('A2', day(-2), 1, 100), 'invalid-parallel-lot', 'lô của mức khác');
  assert.equal(codeOf('A1', day(-41), 1, 100), 'lot-not-open');
  assert.equal(codeOf('A1', day(1), 1, 100), 'future-date');
  assert.equal(codeOf('A1', day(-2), 1, 100, 1, { expectedTarget: { mean: 110, sd: 4 } }), 'target-changed');
  assert.equal(codeOf('A1', day(-3), 1, 100), 'duplicate-run');
  assert.equal(codeOf('B1', day(-2), 1, 110), 'lot-not-open');
  assert.equal(codeOf('A1', day(0), 1, 100), 'ok', 'buổi sáng trước lúc đổi lô');
  f.db.prepare("UPDATE qc_lots SET exp=? WHERE lot_no='A1'").run(day(-5));
  assert.equal(codeOf('A1', day(-2), 1, 100), 'lot-expired');
  // Sau ngày đổi lô, lô cũ không còn là lô vận hành.
  f.db.prepare("UPDATE test_levels SET mean_sd_history_json=json_set(mean_sd_history_json,'$[0].at',?)").run(new Date(Date.now() - 2 * 864e5).toISOString());
  assert.equal(codeOf('A2', day(-1), 2, 100), 'invalid-parallel-lot');
});

test('lô mới dùng chung ngày với lô cũ không bị ghép vào lần chạy của lô cũ', t => {
  const f = switched(t, g => g.add(day(0), 1, 100));
  const now = must(f.put('B2', day(0), 2, 110));
  assert.equal(now.qc_mean, 110);
  must(f.put('A2', day(0), 2, 100));
  const contextOf = lot => f.db.prepare('SELECT run_context FROM qc_points WHERE date=? AND lot=?').get(day(0), lot).run_context;
  assert.equal(contextOf('A1'), contextOf('A2'));
  assert.notEqual(contextOf('B2'), contextOf('A2'));
});

test('lô vận hành theo ngày: qua nhiều lần đổi lô, đổi dải trong cùng lô và lịch sử thiếu', () => {
  const at = value => new Date(value + 'T10:00:00').toISOString();
  const history = JSON.stringify([
    { at: at('2026-03-01'), qcLotId: 'A', mean: 100, sd: 2, effectiveFrom: '2026-01-01', effectiveTo: '2026-02-20' },
    { at: at('2026-04-01'), qcLotId: 'B', mean: 101, sd: 2, effectiveFrom: '2026-02-20', effectiveTo: '2026-04-01' },
    { at: at('2026-05-01'), qcLotId: 'B', mean: 102, sd: 3, effectiveFrom: '2026-04-01', effectiveTo: '2026-05-01' },
    { at: at('2026-06-01'), qcLotId: 'C', mean: 103, sd: 2, effectiveFrom: '2026-05-01', effectiveTo: '2026-06-01' },
  ]);
  const on = date => { const r = replacedLotOnDate(history, 'C', date); return r && [r.lotId, r.mean, r.sd, r.replacedOn]; };
  assert.deepEqual(on('2026-02-25'), ['A', 100, 2, '2026-03-01'], 'lô cũ vẫn chạy tới lúc đổi thật');
  assert.deepEqual(on('2026-03-15'), ['B', 101, 2, '2026-04-01']);
  assert.deepEqual(on('2026-04-15'), ['B', 102, 3, '2026-05-01']);
  assert.equal(on('2026-05-20'), null, 'đổi dải trong lô đang dùng');
  assert.equal(on('2026-07-01'), null);
  for (const bad of ['', 'hỏng', '{}', '[null]']) assert.equal(replacedLotOnDate(bad, 'C', '2026-03-01'), null);
});

test('gõ vào cột lô mới: hỏi lô khi lô cũ còn vận hành, ghép đúng lần chạy của lô cũ', () => {
  const at = new Date('2026-05-10T10:00:00').toISOString();
  const levels = [1, 2].map(level => ({ level, qc_lot_id: 'b' + level, mean_sd_history_json: JSON.stringify([
    { at, qcLotId: 'a' + level, mean: 100, sd: 2, effectiveFrom: '2026-01-01', effectiveTo: '2026-05-08' }]) }));
  const lots = [1, 2].flatMap(level => [{ id: 'a' + level, lot_no: 'A' + level, opened: '2026-01-01' }, { id: 'b' + level, lot_no: 'B' + level, opened: '2026-05-08' }]);
  const point = (date, run_id) => ({ date, run_id, voided: 0 });
  const context = (oldPoints, newPoints = {}, voids = []) => ({ levels, lots, voids,
    columns: [1, 2].map(level => ({ level, lot: 'B' + level, parallel: false, points: newPoints[level] ?? [] })),
    previousLotSeries: [1, 2].map(level => ({ level, lotId: 'a' + level, lot: 'A' + level, points: oldPoints[level] ?? [] })) });
  const ask = (ctx, date, column = ctx.columns[0]) => { const r = oldLotToAsk(ctx, column, date); return r && [r.lotNo, r.mean, r.sd, r.onlyOld]; };
  const empty = context({});
  assert.deepEqual(ask(empty, '2026-05-07'), ['A1', 100, 2, true], 'lô mới chưa mở: chỉ còn lô cũ');
  assert.deepEqual(ask(empty, '2026-05-09'), ['A1', 100, 2, false]);
  assert.equal(ask(empty, '2026-05-11'), null);
  assert.equal(ask(empty, '2026-05-07', { ...empty.columns[0], parallel: true }), null, 'cột song song không hỏi');
  assert.deepEqual(ask(empty, '2026-05-10'), ['A1', 100, 2, false], 'ngày đổi lô: có thể là lần chạy buổi sáng');
  const ran = { 2: [point('2026-05-10', '2026-05-10-1')] };
  assert.equal(ask(context({}, ran), '2026-05-10'), null, 'lô mới đã chạy trong ngày');
  assert.deepEqual(ask(context({ 1: [point('2026-05-10', '2026-05-10-1')] }, ran), '2026-05-10'), ['A1', 100, 2, false]);
  const day = '2026-05-07', run = (ctx, requested = day + '-1') => oldLotRunId(ctx, 1, day, requested);
  assert.equal(run(empty), day + '-1');
  assert.equal(run(context({ 2: [point(day, 'LIS-9')] })), 'LIS-9', 'ghép với mức đã nhận từ LIS');
  assert.equal(run(context({ 1: [point(day, day + '-1')], 2: [point(day, day + '-1')] })), day + '-2');
  const voided = { date: day, level: 1, lot: 'A1', run_id: day + '-1', void_requires_rerun: 1 };
  assert.equal(run(context({ 2: [point(day, day + '-1')] }, {}, [voided])), day + '-2', 'lần đã huỷ không tự lấp');
});
