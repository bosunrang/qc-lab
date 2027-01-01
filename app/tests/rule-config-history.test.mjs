// Kết luận QC không hồi tố khi đổi cấu hình luật Westgard (gói GV2 của kế
// hoạch khắc phục 2026-10-31; ISO 15189:2022 8.4; cùng tinh thần D-03).
// Đổi luật chỉ áp cho lần chạy nhập SAU thời điểm đổi: lần chạy đã có — kể cả
// của hôm nay — và điểm nhập lùi ngày giữ cấu hình đang hiệu lực lúc đó.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { ensureUser, must } from './helpers/nce-flow.mjs';
import { listActivity } from './helpers/activity.mjs';
const require = createRequire(import.meta.url);

const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { nceRejectedPoints, unrecordedRejectedRuns } = require('../../app-dist/main/db/nce-evaluation.js');
const { testRuleActionOf } = require('../../app-dist/main/db/westgard-evaluation.js');
const { ruleConfigVersions, ruleVersionIndexOf } = require('../../app-dist/main/db/rule-config-history.js');
const { isoLocalDate, isoLocalDateAfter } = require('../../app-dist/main/domain/local-date.js');

const admin = { userId: 'u-admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 't' };
const today = isoLocalDate();
const yesterday = isoLocalDateAfter(-1);
const lastWeek = isoLocalDateAfter(-7);

/** Mặc định một xét nghiệm 1 mức, Mean 100 / SD 2, giá trị 107 là z = +3,5. */
function fixture(t, levelCount = 1, mean = 100, sd = 2) {
  const db = openDatabase(':memory:'); t.after(() => db.close());
  ensureUser(db, admin);
  const config = createConfigHandlers(db);
  const instrument = config.saveInstrument({ data: { name: 'Máy' } }, admin).data;
  const assay = config.saveTest({ data: { name: 'Glucose', instrumentId: instrument.id, unit: 'mmol/L', cusumOn: true, cusumK: 0.5, cusumH: 4 } }, admin).data;
  const assignments = [];
  for (let level = 1; level <= levelCount; level++) {
    const lot = must(config.saveLot({ data: { lotNo: `LOT-${level}`, level } }, admin), 'tạo lô');
    must(config.saveTestLevel({ testId: assay.id, data: { level, mean, sd, qcLotId: lot.id } }, admin), 'gán mức');
    assignments.push({ level, lotId: lot.id });
  }
  const { groupId } = makeOperationalQc(db, { testId: assay.id, instrumentId: instrument.id, assignments });
  const addThirdLevel = () => {
    const lot = must(config.saveLot({ data: { lotNo: 'LOT-3', level: 3, groupId } }, admin), 'tạo lô thứ ba');
    must(config.saveTargetMatrix({ level: 3, items: [{
      testId: assay.id, qcLotId: lot.id, mean, sd, low: mean - 2 * sd, high: mean + 2 * sd, planned: false,
      expectedLevelVersion: null, expectedLotId: null, expectedPlanVersion: null,
    }] }, admin), 'gán M3 qua bảng Mean/SD');
  };
  const entry = createEntryHandlers(db), westgard = createWestgardHandlers(db);
  const add = (date, runId, val, level = 1) => {
    const result = entry.addPoint({ data: { testId: assay.id, level, date, runId, val } }, admin);
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.data.id;
  };
  const flagOf = (id, level = 1) => westgard.analyzeLevel(assay.id, level).points.find((p) => p.id === id);
  const verdictOf = (id) => flagOf(id)?.verdict;
  return { db, config, entry, westgard, assay, add, addThirdLevel, flagOf, verdictOf };
}

test('W01: nhập QC ở đúng biên thập phân, CUSUM báo ngay lần thứ tám đạt +h', (t) => {
  const { add, flagOf } = fixture(t, 1, 3.7, 0.15);
  for (let i = 1; i <= 8; i++) {
    const point = flagOf(add(today, `R${i}`, 3.85));
    assert.equal(point.z, 1);
    assert.equal(point.verdict, 'ok');
    assert.equal(point.cusumSignal, i === 8 ? 'CUSUM +h' : null);
  }
  assert.equal(flagOf(add(today, 'R9', 3.40)).verdict, 'ok');
  assert.deepEqual(flagOf(add(today, 'R10', 4.15)).rules, ['1-2s']);
});

test('W02: thêm M3 giữ nguyên 2-2s, hàng chờ NCE và số mức của lần chạy cũ', (t) => {
  const { db, assay, add, addThirdLevel, flagOf } = fixture(t, 2);
  const first = add(lastWeek, 'R1', 105), second = add(lastWeek, 'R1', 105, 2);
  assert.equal(unrecordedRejectedRuns(db).size, 1);
  addThirdLevel();
  for (const point of [flagOf(first), flagOf(second, 2)]) {
    assert.equal(point.verdict, 'rej');
    assert.equal(point.accepted, false);
    assert.ok(point.rules.includes('2-2s'));
  }
  assert.equal(unrecordedRejectedRuns(db).size, 1);
  assert.equal(testRuleActionOf(db, assay.id, { date: lastWeek, runId: 'R1' })('2-2s'), 'reject');
  assert.equal(testRuleActionOf(db, assay.id)('2-2s'), 'inactive');
  const next = add(today, 'R1', 105);
  add(today, 'R1', 105, 2);
  assert.deepEqual(flagOf(next).rules, ['1-2s', '2of3-2s'], 'chưa nhập M3 vẫn dùng bộ luật ba mức cho lần chạy mới');
  assert.equal(unrecordedRejectedRuns(db).size, 2);
});

test('W02: ba kết quả M1 đã đạt không bị áp hồi tố 3-1s khi thêm M3', (t) => {
  const { db, add, addThirdLevel, verdictOf } = fixture(t, 2);
  const ids = [lastWeek, yesterday, today].map(date => add(date, 'R1', 103));
  addThirdLevel();
  for (const id of ids) assert.equal(verdictOf(id), 'ok');
  assert.equal(unrecordedRejectedRuns(db).size, 0);
});

test('W03: chứng cứ liên mức 4-1s còn nguyên khi M2 nghỉ qua mốc đổi 1-3s', (t) => {
  const { westgard, assay, add, flagOf } = fixture(t, 2);
  add(lastWeek, 'R1', 103);
  const prior = add(lastWeek, 'R1', 103, 2);
  must(westgard.saveRuleAction(assay.id, '1-3s', 'alert', admin), 'đổi 1-3s');
  add(isoLocalDateAfter(-3), 'R1', 103);
  const trigger = add(yesterday, 'R1', 103);
  assert.equal(flagOf(trigger).verdict, 'rej');
  assert.deepEqual(flagOf(trigger).rules, ['4-1s']);
  assert.deepEqual(flagOf(prior, 2).supportRules, ['4-1s']);
  add(today, 'R1', 100, 2);
  assert.deepEqual(flagOf(trigger).rules, ['4-1s']);
});

test('W03: gắn bằng chứng 2-2s theo phiên bản của điểm kích hoạt', (t) => {
  const { westgard, assay, add, flagOf } = fixture(t);
  const prior = add(yesterday, 'R1', 105);
  must(westgard.saveRuleAction(assay.id, '1-3s', 'alert', admin), 'đổi 1-3s');
  const trigger = add(today, 'R1', 105);
  assert.ok(flagOf(trigger).rules.includes('2-2s'));
  assert.deepEqual(flagOf(prior).supportRules, ['2-2s']);
  assert.equal(flagOf(prior).verdict, 'warn');
});

test('W03: bật lại 2-2s giữa chuỗi dài chỉ dùng đúng cửa sổ mới nhất làm bằng chứng', (t) => {
  const { westgard, assay, add, flagOf } = fixture(t);
  must(westgard.saveRuleAction(assay.id, '2-2s', 'inactive', admin), 'tắt 2-2s');
  const first = add(lastWeek, 'R1', 105);
  const prior = add(yesterday, 'R1', 105);
  must(westgard.saveRuleAction(assay.id, '2-2s', '', admin), 'bật lại 2-2s');
  const trigger = add(today, 'R1', 105);
  assert.deepEqual(flagOf(first).supportRules, []);
  assert.deepEqual(flagOf(prior).supportRules, ['2-2s']);
  assert.equal(flagOf(prior).verdict, 'warn');
  assert.equal(flagOf(trigger).verdict, 'rej');
});

test('W03: nhập muộn bằng chứng thuộc phiên bản đã tắt 2-2s vẫn theo luật của lần kích hoạt', (t) => {
  const { westgard, entry, assay, add, flagOf } = fixture(t);
  const trigger = add(today, 'R1', 105);
  must(westgard.saveRuleAction(assay.id, '2-2s', 'inactive', admin), 'tắt 2-2s');
  const data = { testId: assay.id, level: 1, date: yesterday, runId: 'R1', val: 105 };
  const rejected = entry.addPoint({ data }, admin);
  assert.equal(rejected.error?.code, 'retro-reason-required', 'bắt buộc giải trình khi đổi kết luận hồi tố');
  const prior = must(entry.addPoint({ data: { ...data, retroReason: 'Bổ sung kết quả trước đó theo sổ QC' } }, admin), 'nhập muộn');
  assert.deepEqual(flagOf(prior.id).supportRules, ['2-2s']);
  assert.equal(flagOf(trigger).verdict, 'rej');
});

// Hai điểm bình thường (z = 0) đặt trước một điểm vượt ngưỡng để nó chỉ nổ
// luật một lần chạy (1-3s/1-2s), không dính 2-2s/2of3-2s với điểm trước.
const QUIET = 100, HIGH = 107, LOW = 93;

test('đổi 1-3s sang Cảnh báo không đổi kết luận của lần chạy đã có', (t) => {
  const { db, westgard, assay, add, verdictOf } = fixture(t);
  const old = add(lastWeek, 'R1', HIGH);
  assert.equal(verdictOf(old), 'rej');

  const changed = westgard.saveRuleAction(assay.id, '1-3s', 'alert', admin);
  assert.equal(changed.ok, true, JSON.stringify(changed));
  assert.equal(verdictOf(old), 'rej', 'lần chạy tuần trước vẫn Loại bỏ');
  assert.ok(nceRejectedPoints(db).some((p) => p.pointId === old), 'vẫn nằm trong hàng chờ NCE');
  assert.match(listActivity(db, 1)[0].detail, /kết luận của các lần chạy đã có giữ nguyên/);

  add(today, 'R1', QUIET); add(today, 'R2', QUIET);
  const fresh = add(today, 'R3', LOW);
  assert.equal(verdictOf(fresh), 'warn', 'lần chạy nhập sau khi đổi dùng cấu hình mới');
  assert.equal(testRuleActionOf(db, assay.id, { date: lastWeek, runId: 'R1' })('1-3s'), 'reject');
  assert.equal(testRuleActionOf(db, assay.id)('1-3s'), 'alert');
});

test('mốc theo thứ tự nhập: lần chạy đã có của hôm nay giữ cấu hình cũ, điểm nhập lùi ngày sau khi đổi dùng cấu hình mới', (t) => {
  const { westgard, assay, add, verdictOf } = fixture(t);
  const morning = add(today, 'R1', HIGH);
  assert.equal(westgard.saveRuleAction(assay.id, '1-3s', 'alert', admin).ok, true);
  add(today, 'R2', QUIET); add(today, 'R3', QUIET);
  const afternoon = add(today, 'R4', LOW);
  add(lastWeek, 'R1', QUIET); add(lastWeek, 'R2', QUIET);
  const backdated = add(lastWeek, 'R3', LOW);
  assert.equal(verdictOf(morning), 'rej', 'lần chạy R1 có trước khi đổi');
  assert.equal(verdictOf(afternoon), 'warn', 'lần chạy R4 nhập sau khi đổi');
  assert.equal(verdictOf(backdated), 'warn', 'kết luận của điểm nhập lùi ngày được đưa ra sau khi đổi');
});

test('cấu hình xét nghiệm: tắt 1-3s chỉ áp cho lần chạy sau; bật lại cũng vậy', (t) => {
  const { db, westgard, assay, add, flagOf, verdictOf } = fixture(t);
  const before = add(lastWeek, 'R1', HIGH);
  assert.equal(westgard.saveRuleAction(assay.id, '1-3s', 'inactive', admin).ok, true);
  add(yesterday, 'R1', QUIET); add(yesterday, 'R2', QUIET);
  // Điểm của hôm qua nhưng nhập SAU khi tắt → cấu hình mới.
  const during = add(yesterday, 'R3', LOW);
  assert.ok(!flagOf(during).rules.includes('1-3s'));
  add(today, 'R1', QUIET); add(today, 'R2', QUIET);
  const off = add(today, 'R3', LOW);
  assert.ok(!flagOf(off).rules.includes('1-3s'), '1-3s đã tắt cho lần chạy sau thời điểm đổi');
  assert.equal(verdictOf(off), 'warn', 'chỉ còn 1-2s');
  assert.equal(westgard.saveRuleAction(assay.id, '1-3s', '', admin).ok, true);
  add(today, 'R4', QUIET); add(today, 'R5', QUIET);
  const on = add(today, 'R6', HIGH);
  assert.equal(verdictOf(before), 'rej');
  assert.equal(verdictOf(off), 'warn', 'bật lại không đổi kết luận của R3 hôm nay');
  assert.equal(verdictOf(on), 'rej');
  assert.equal(ruleConfigVersions(db, assay.id).length, 3, 'gốc + tắt + bật');
});

test('lưu lại đúng cấu hình đang dùng không ghi phiên bản hay nhật ký', (t) => {
  const { db, config, westgard, assay } = fixture(t);
  const rows = () => db.prepare('SELECT COUNT(*) AS n FROM rule_config_history').get().n;
  const audits = () => listActivity(db).length;
  const start = audits();
  must(westgard.saveTestRuleActions({ testId: assay.id, expectedVersion: westgard.listRuleSettings(1, assay.id).assay.version, data: { changes: { '1-3s': '' } } }, admin));
  assert.equal(westgard.saveRuleAction(assay.id, '1-3s', '', admin).ok, true);
  assert.equal(config.saveRuleScope(assay.id, '2-2s', '', admin).ok, true);
  assert.equal(rows(), 0);
  assert.equal(audits(), start);
});

test('đổi phạm vi luật cũng ghi phiên bản; dòng gốc giữ cấu hình trước lần đổi đầu', (t) => {
  const { db, config, assay } = fixture(t);
  assert.equal(config.saveRuleScope(assay.id, '2-2s', 'within', admin).ok, true);
  const versions = ruleConfigVersions(db, assay.id);
  assert.equal(versions.length, 2);
  assert.equal(versions[0].afterEntrySeq, null);
  assert.deepEqual(versions[0].scopes, {});
  assert.deepEqual(versions[1].scopes, { '2-2s': 'within' });
  assert.equal(versions[1].afterEntrySeq, 0, 'chưa có điểm nào lúc đổi');
  assert.match(listActivity(db, 1)[0].detail, /phạm vi SOP khuyến nghị → phạm vi within/);
});

test('thứ tự nhập: trigger tự đánh số; phiên bản chọn theo điểm nhập đầu tiên của lần chạy', (t) => {
  const { db, add } = fixture(t);
  const first = add(lastWeek, 'R1', QUIET), second = add(lastWeek, 'R2', QUIET);
  const seqOf = (id) => db.prepare('SELECT entry_seq FROM qc_points WHERE id=?').get(id).entry_seq;
  assert.ok(seqOf(first) > 0);
  assert.equal(seqOf(second), seqOf(first) + 1);
  const versions = [{ afterEntrySeq: null }, { afterEntrySeq: 5 }, { afterEntrySeq: 9 }];
  assert.equal(ruleVersionIndexOf(versions, 5), 0);
  assert.equal(ruleVersionIndexOf(versions, 6), 1);
  assert.equal(ruleVersionIndexOf(versions, 10), 2);
  assert.equal(ruleVersionIndexOf(versions, undefined), 2, 'lần chạy chưa nhập là lần chạy mới');
});

test('N4.6: đổi nhiều luật chỉ ghi một phiên bản và một dòng nhật ký, áp cho lần chạy sau', (t) => {
  const { db, westgard, assay, add, verdictOf, flagOf } = fixture(t);
  const old = add(lastWeek, 'R1', HIGH);
  const start = listActivity(db).length;
  must(westgard.saveTestRuleActions({ testId: assay.id, expectedVersion: westgard.listRuleSettings(1, assay.id).assay.version,
    data: { changes: { '1-3s': 'inactive', '10x': 'reject', '1-2s': 'inactive' } } }, admin), 'lưu ba luật');
  assert.equal(ruleConfigVersions(db, assay.id).length, 2);
  assert.equal(listActivity(db).length, start + 1);
  const [entry] = listActivity(db, 1);
  assert.equal(entry.target, 'Glucose · Máy');
  assert.match(entry.detail, /Luật 1-3s: .*không dùng.*Luật 10x: .*loại bỏ.*Luật 1-2s: .*không dùng/);
  assert.equal(verdictOf(old), 'rej');
  add(today, 'R1', QUIET); add(today, 'R2', QUIET);
  assert.deepEqual(flagOf(add(today, 'R3', LOW)).rules, []);
});

test('N4.6: hai cửa sổ cùng sửa thì bản lưu sau bị báo xung đột, kể cả khi khôi phục', t => {
  const { westgard, assay } = fixture(t);
  const read = () => westgard.listRuleSettings(1, assay.id).assay;
  const save = (changes, expectedVersion) => westgard.saveTestRuleActions({ testId: assay.id, expectedVersion, data: { changes } }, admin);
  const { version } = read();
  const saved = must(save({ '10x': 'inactive' }, version));
  const current = read();
  assert.equal(saved.version, current.version);
  for (const changes of [{ '1-3s': 'alert' }, { '10x': '' }, { '10x': 'inactive' }]) {
    assert.equal(save(changes, version).error?.code, 'stale');
  }
  assert.equal(save({ '1-3s': 'inactive' }).error?.code, 'stale', 'thiếu phiên bản');
  assert.deepEqual(read(), current);
  must(save({ '1-3s': 'inactive' }, current.version));
});

test('Westgard: một lần lưu chỉ đổi hành động của đúng xét nghiệm trên đúng máy', t => {
  const { db, config, assay, westgard, add, verdictOf, addThirdLevel } = fixture(t, 2);
  const secondMachine = must(config.saveInstrument({ data: { name: 'Máy khác' } }, admin));
  const other = must(config.saveTest({ data: { name: 'Glucose', instrumentId: secondMachine.id, unit: 'mmol/L' } }, admin));
  const read = (id = assay.id) => westgard.listRuleSettings(3, id).assay;
  const rule = id => read().rules.find(r => r.id === id);
  const save = (changes, expectedVersion = read().version, testId = assay.id, actor = admin) =>
    westgard.saveTestRuleActions({ testId, expectedVersion, data: { changes } }, actor);
  must(config.saveRuleScope(assay.id, '2-2s', 'within', admin));
  const before = read(), unchanged = read(other.id), shared = westgard.listRuleSettings(2);
  assert.equal(before.levelCount, 2);
  assert.equal(rule('2-2s').defaultAction, 'reject');
  const old = add(yesterday, 'a', 107);
  const versions = () => ruleConfigVersions(db, assay.id).length;
  const n = versions();
  const changes = { '1-3s': 'alert', '6x': 'reject', '2-2s': 'inactive' };
  assert.equal(save(changes, before.version, other.id).error.code, 'stale');
  assert.equal(save(changes, before.version, assay.id, { ...admin, role: 'tech' }).ok, false);
  assert.equal(save({ ...changes, '9x': 'bad' }).error.code, 'invalid-action');
  assert.equal(save({ ...changes, fake: '' }).error.code, 'invalid-rule');
  assert.deepEqual(read(), before);
  const result = must(save(changes));
  assert.equal(result.version, read().version);
  assert.equal(versions(), n + 1);
  assert.equal(rule('1-3s').action, 'alert');
  assert.equal(rule('6x').custom, true);
  assert.equal(rule('2-2s').action, 'inactive');
  assert.equal(config.listRuleScopes(assay.id).find(r => r.id === '2-2s').scope, 'within');
  assert.equal(config.listRuleScopes(assay.id).find(r => r.id === '6x').action, 'reject');
  assert.deepEqual(westgard.listRuleSettings(2), shared);
  assert.deepEqual(read(other.id), unchanged);
  assert.equal(verdictOf(old), 'rej');
  assert.equal(verdictOf(add(today, 'b', 107)), 'warn');
  assert.equal(save(changes, before.version).error.code, 'stale');
  must(save(changes));
  assert.equal(versions(), n + 1);
  must(westgard.saveRuleAction(assay.id, '7T', 'alert', admin));
  assert.equal(save({ '7T': '' }, result.version).error.code, 'stale');
  const prior = read().version;
  addThirdLevel();
  assert.equal(rule('2-2s').defaultAction, 'inactive');
  assert.equal(save({ '6x': '' }, prior).error.code, 'stale');
  must(save({ '6x': '' }));
  assert.equal(rule('6x').custom, false);
  assert.equal(rule('6x').action, 'inactive');
  assert.equal(rule('7T').custom, true);
});

test('Westgard: lỗi ghi lịch sử luật riêng phải hoàn tác toàn bộ thay đổi', t => {
  const { db, assay, westgard } = fixture(t);
  const current = () => westgard.listRuleSettings(1, assay.id).assay;
  const before = current();
  db.exec("CREATE TRIGGER fail_test_history BEFORE INSERT ON rule_config_history BEGIN SELECT RAISE(ABORT,'injected'); END");
  assert.throws(() => westgard.saveTestRuleActions({
    testId: assay.id, expectedVersion: before.version, data: { changes: { '6x': 'alert', '1-3s': 'inactive' } },
  }, admin), /injected/);
  assert.deepEqual(current(), before);
});

test('Form xét nghiệm: luật sai hoặc đã bị người khác đổi thì cả lần lưu không được ghi', t => {
  const { db, config, westgard, assay } = fixture(t, 2);
  const row = () => db.prepare('SELECT * FROM tests WHERE id=?').get(assay.id);
  const expected = () => ({ actions: row().rule_actions_json, scopes: row().rule_scopes_json });
  const save = (name, rules) => config.saveTest({ id: assay.id, data: { name, instrumentId: assay.instrument_id, unit: 'mmol/L', rules } }, admin);
  const before = row(), logs = () => db.prepare('SELECT COUNT(*) AS n FROM activity').get().n, n = logs();

  const wrongScope = save('Tên mới', { actions: { '1-3s': 'inactive' }, scopes: { '3-1s': 'across' }, expected: expected() });
  assert.equal(wrongScope.error.code, 'scope-needs-levels');
  assert.deepEqual(row(), before);
  assert.equal(logs(), n);

  const opened = expected();
  must(westgard.saveRuleAction(assay.id, '10x', 'inactive', admin));
  assert.equal(save('Tên mới', { actions: { '10x': 'alert' }, expected: opened }).error.code, 'stale');
  assert.equal(save('Tên mới', { actions: { '10x': 'alert' } }).error.code, 'stale', 'thiếu cấu hình lúc mở form');
  assert.equal(row().name, 'Glucose');
  assert.equal(save('Tên mới').ok, true, 'không đổi luật thì vẫn lưu được thông tin khác');

  const versions = ruleConfigVersions(db, assay.id).length;
  must(save('Tên mới', { actions: { '1-3s': 'alert', '10x': '' }, scopes: { '2-2s': 'within' }, expected: expected() }));
  assert.deepEqual([JSON.parse(row().rule_actions_json), JSON.parse(row().rule_scopes_json)], [{ '1-3s': 'alert' }, { '2-2s': 'within' }]);
  assert.equal(ruleConfigVersions(db, assay.id).length, versions + 1, 'một lần lưu, một phiên bản');
});

test('Form xét nghiệm nhiều máy: luật sai thì không tạo xét nghiệm nào; gán thêm máy giữ luật máy cũ', t => {
  const { db, config, assay } = fixture(t);
  const second = must(config.saveInstrument({ data: { name: 'Máy 2' } }, admin));
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM tests').get().n;
  const data = { name: 'Ure', unit: 'mmol/L', instrumentIds: [assay.instrument_id, second.id] };
  assert.equal(config.saveTest({ data: { ...data, rules: { scopes: { 'R4s': 'across' } } } }, admin).error.code, 'scope-needs-levels');
  assert.equal(count(), 1);
  const made = must(config.saveTest({ data: { ...data, rules: { actions: { '6x': 'alert' } } } }, admin));
  const actionsOf = id => JSON.parse(db.prepare('SELECT rule_actions_json FROM tests WHERE id=?').get(id).rule_actions_json);
  assert.deepEqual(made.assignment_ids.map(actionsOf), [{ '6x': 'alert' }, { '6x': 'alert' }]);

  const row = db.prepare('SELECT * FROM tests WHERE id=?').get(assay.id);
  const added = must(config.saveTest({ id: assay.id, data: { name: 'Glucose', unit: 'mmol/L', instrumentIds: [assay.instrument_id, second.id],
    assignmentIds: [assay.id], preserveExistingAssignments: true,
    rules: { actions: { '7T': 'alert' }, expected: { actions: row.rule_actions_json, scopes: row.rule_scopes_json } } } }, admin));
  assert.deepEqual(added.assignment_ids.map(id => [id === assay.id, actionsOf(id)]), [[true, {}], [false, { '7T': 'alert' }]]);
});
