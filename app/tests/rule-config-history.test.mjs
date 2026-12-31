// Kết luận QC không hồi tố khi đổi cấu hình luật Westgard (gói GV2 của kế
// hoạch khắc phục 2026-10-31; ISO 15189:2022 8.4; cùng tinh thần D-03).
// Đổi luật chỉ áp cho lần chạy nhập SAU thời điểm đổi: lần chạy đã có — kể cả
// của hôm nay — và điểm nhập lùi ngày giữ cấu hình đang hiệu lực lúc đó.
import assert from 'node:assert/strict';
import { resetRules, saveRules, setRule } from './helpers/global-rules.mjs';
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
  assert.deepEqual(flagOf(next).rules, ['1-2s'], 'chưa nhập M3 vẫn dùng bộ luật ba mức cho lần chạy mới');
  assert.equal(unrecordedRejectedRuns(db).size, 1);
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
  const { westgard, add, flagOf } = fixture(t);
  must(setRule(westgard, '2-2s', false, admin), 'tắt 2-2s');
  const first = add(lastWeek, 'R1', 105);
  const prior = add(yesterday, 'R1', 105);
  must(setRule(westgard, '2-2s', true, admin), 'bật lại 2-2s');
  const trigger = add(today, 'R1', 105);
  assert.deepEqual(flagOf(first).supportRules, []);
  assert.deepEqual(flagOf(prior).supportRules, ['2-2s']);
  assert.equal(flagOf(prior).verdict, 'warn');
  assert.equal(flagOf(trigger).verdict, 'rej');
});

test('W03: nhập muộn bằng chứng thuộc phiên bản đã tắt 2-2s vẫn theo luật của lần kích hoạt', (t) => {
  const { westgard, entry, assay, add, flagOf } = fixture(t);
  const trigger = add(today, 'R1', 105);
  must(setRule(westgard, '2-2s', false, admin), 'tắt 2-2s');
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

test('cấu hình chung: tắt 1-3s chỉ áp cho lần chạy sau; bật lại cũng vậy', (t) => {
  const { db, westgard, assay, add, flagOf, verdictOf } = fixture(t);
  const before = add(lastWeek, 'R1', HIGH);
  assert.equal(setRule(westgard, '1-3s', false, admin).ok, true);
  add(yesterday, 'R1', QUIET); add(yesterday, 'R2', QUIET);
  // Điểm của hôm qua nhưng nhập SAU khi tắt → cấu hình mới.
  const during = add(yesterday, 'R3', LOW);
  assert.ok(!flagOf(during).rules.includes('1-3s'));
  add(today, 'R1', QUIET); add(today, 'R2', QUIET);
  const off = add(today, 'R3', LOW);
  assert.ok(!flagOf(off).rules.includes('1-3s'), '1-3s đã tắt cho lần chạy sau thời điểm đổi');
  assert.equal(verdictOf(off), 'warn', 'chỉ còn 1-2s');
  assert.equal(setRule(westgard, '1-3s', true, admin).ok, true);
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
  assert.equal(setRule(westgard, '1-3s', true, admin).ok, true);
  assert.equal(resetRules(westgard, admin).ok, true);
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
  must(saveRules(westgard, { changes: { '1-3s': false, '10x': true, '1-2s': false } }, admin), 'lưu ba luật');
  assert.equal(ruleConfigVersions(db, assay.id).length, 2);
  assert.equal(listActivity(db).length, start + 1);
  const [entry] = listActivity(db, 1);
  assert.equal(entry.target, 'Westgard');
  assert.match(entry.detail, /^Luật 1-3s chuyển thành tắt, 10x chuyển thành bật, 1-2s chuyển thành tắt \(cấu hình chung\)\./);
  assert.equal(verdictOf(old), 'rej');
  add(today, 'R1', QUIET); add(today, 'R2', QUIET);
  assert.deepEqual(flagOf(add(today, 'R3', LOW)).rules, []);
});

test('N4.6: một luật sai hoặc lỗi giữa lần ghi thì không luật nào bị đổi', (t) => {
  const { db, westgard } = fixture(t);
  const before = westgard.listRuleSettings();
  for (const changes of [{ '1-3s': false, 'khong-co': true, '10x': true }, { '1-3s': false, '1-2s': 'false', '10x': true }, { toString: false }]) {
    assert.equal(saveRules(westgard, { changes }, admin).ok, false);
  }
  assert.equal(saveRules(westgard, { reset: 'true' }, admin).ok, false);
  db.exec("CREATE TRIGGER fail_history BEFORE INSERT ON rule_config_history WHEN NEW.boundary_entry_seq IS NOT NULL BEGIN SELECT RAISE(ABORT,'injected'); END");
  assert.throws(() => saveRules(westgard, { changes: { '1-3s': false, '10x': true } }, admin), /injected/);
  assert.deepEqual(westgard.listRuleSettings(), before);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rule_config_history').get().n, 0);
});

test('N4.6: hai cửa sổ cùng sửa thì bản lưu sau bị báo xung đột, kể cả khi khôi phục', (t) => {
  const { westgard } = fixture(t);
  const { version } = westgard.listRuleSettings();
  const saved = must(saveRules(westgard, { changes: { '10x': true } }, admin, version), 'cửa sổ thứ nhất');
  const current = westgard.listRuleSettings();
  assert.equal(saved.version, current.version);
  for (const data of [{ changes: { '1-3s': false } }, { reset: true }, { changes: { '10x': true } }]) {
    assert.equal(saveRules(westgard, data, admin, version).error?.code, 'stale');
  }
  assert.equal(westgard.saveRuleSettings({ data: { changes: { '1-3s': false } } }, admin).error?.code, 'stale', 'thiếu phiên bản');
  assert.deepEqual(westgard.listRuleSettings(), current);
  assert.equal(saveRules(westgard, { changes: { '1-3s': false } }, admin, current.version).ok, true);
});

test('N4.6: khôi phục về mặc định của từng nhóm số mức, giữ luật riêng của xét nghiệm và kết luận cũ', (t) => {
  const { db, westgard, assay, add, verdictOf } = fixture(t);
  const defaults = [2, 3].map(levels => westgard.listRuleSettings(levels));
  must(westgard.saveRuleAction(assay.id, '1-2s', 'reject', admin), 'luật riêng');
  must(saveRules(westgard, { changes: { '1-3s': false, '10x': true, '12x': true } }, admin), 'đổi luật chung');
  const during = add(today, 'R1', HIGH);
  const verdict = verdictOf(during);
  for (const [i, levels] of [2, 3].entries()) {
    for (const rule of westgard.listRuleSettings(levels).rules) assert.equal(rule.defaultOn, defaults[i].rules.find(r => r.id === rule.id).on);
  }
  must(resetRules(westgard, admin), 'khôi phục');
  assert.deepEqual([2, 3].map(levels => westgard.listRuleSettings(levels)), defaults);
  assert.match(listActivity(db, 1)[0].detail, /về mặc định\. Trước đó đặt riêng: 1-3s tắt, 10x bật, 12x bật\./);
  assert.equal(JSON.parse(db.prepare('SELECT rule_actions_json FROM tests WHERE id=?').get(assay.id).rule_actions_json)['1-2s'], 'reject');
  assert.equal(verdictOf(during), verdict);
  // Khôi phục kèm thay đổi mới vẫn là một lần ghi, chỉ giữ luật khác mặc định.
  must(saveRules(westgard, { changes: { '1-3s': false } }, admin), 'đổi lại');
  must(saveRules(westgard, { reset: true, changes: { '1-3s': true, '10x': true } }, admin), 'khôi phục kèm đổi');
  assert.deepEqual(westgard.listRuleSettings().rules.filter(r => r.custom).map(r => r.id), ['10x']);
});
