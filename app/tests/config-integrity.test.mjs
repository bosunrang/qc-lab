import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { seedParallelRun } from './helpers/parallel-run.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { iqcLotScopes } = require('../../app-dist/main/ipc/iqc-report-lots.js');
const { isoLocalDate, isoLocalDateAfter: day } = require('../../app-dist/main/domain/local-date.js');
const actor = { role: 'admin', username: 'admin', userId: 'u1', name: 'Quản trị', clientId: 'test' };

function must(result) {
  assert.ok(result.ok, JSON.stringify(result.error));
  return result.data;
}

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const api = createConfigHandlers(db), entry = createEntryHandlers(db);
  const create = (method, data) => must(api[method]({ data }, actor)).id;
  const instrumentId = create('saveInstrument', { name: 'Máy A' });
  const assay = name => create('saveTest', { instrumentId, name, unit: 'U', method: 'M-A', reagent: 'R-A', decimalPlaces: 3 });
  const lot = (lotNo, level = 1) => create('saveLot', { lotNo, level, opened: '2026-01-01' });
  const group = (name, lotIds) => create('saveLotGroup', { name, lotIds });
  const a = lot('A'), b = lot('B'), a2 = lot('A2', 2), b2 = lot('B2', 2);
  const ga = group('Nhóm A', [a, a2]), gb = group('Nhóm B', [b, b2]);
  const testId = assay('Glucose');
  const panelId = create('savePanel', { instrumentId, name: 'P', testIds: [testId] });
  const bind = (id, qcLotId, level = 1) => must(api.saveTestLevel({ testId: id, data: { qcLotId, level, mean: 10, sd: 1 } }, actor));
  bind(testId, a);
  const live = (id = testId, level = 1) => api.listTestLevels(id).find(row => row.level === level);
  const draft = (qcLotId = b, level = 1) => {
    const row = live(testId, level);
    const plan = api.listPlannedTargets().find(p => p.test_id === testId && p.level === level && p.qc_lot_id === qcLotId);
    return { testId, qcLotId, mean: 20, sd: 2, low: 16, high: 24, expectedLotId: row?.qc_lot_id ?? null,
      expectedLevelVersion: row?.edit_version ?? null, expectedPlanVersion: plan?.edit_version ?? null, planned: false };
  };
  const save = (item, level = 1) => api.saveTargetMatrix({ level, items: [item] }, actor);
  const plan = (id = b, level = 1) => must(save({ ...draft(id, level), planned: true }, level));
  const approve = (ids = [testId]) => {
    const data = { panelId, fromLotId: a, toLotId: b, startDate: '2026-01-01', status: 'active',
      criteria: ids.map(id => ({ testId: id, level: 1, mean: 21, sd: 2 })) };
    const id = create('createLotTransition', data);
    seedParallelRun(db, { transitionId: id, testId, level: 1, lotNo: 'B', mean: 21, sd: 2 });
    return () => api.createLotTransition({ id, data: { ...data, status: 'accepted' } }, actor);
  };
  return { db, api, entry, create, instrumentId, assay, lot, group, a, b, a2, b2, ga, gb, testId, panelId, bind, live, draft, save, plan, approve };
}

test('Đổi lô sau khi áp dải PXN giữ mốc NSX riêng và lịch sử đúng nguồn', t => {
  const { api, entry, a, b, ga, testId, live, draft, save } = setup(t);
  for (let i = 1; i <= 20; i++) {
    must(entry.addPoint({ data: { testId, level: 1, date: '2026-07-' + String(i).padStart(2, '0'), val: i % 2 ? 9.8 : 10.2 } }, actor));
  }
  const candidate = () => must(entry.rangeCandidate(testId, 1));
  const request = () => ({ data: { testId, level: 1, reason: 'Kiểm tra mốc hoàn dải', expectedFingerprint: candidate().fingerprint } });
  must(entry.applyLabRange(request(), actor));
  const lab = live();
  must(save(draft()));
  const next = live();
  assert.deepEqual([next.qc_lot_id, next.applied, next.mfg_mean, next.mfg_sd], [b, 'mfg', 20, 2]);
  assert.equal(candidate().canRevert, false);
  assert.equal(JSON.parse(next.mean_sd_history_json).at(-1).source, 'lab');
  must(api.activateLotGroup({ id: ga }, actor));
  assert.deepEqual([live().qc_lot_id, live().applied, live().sd], [a, 'lab', lab.sd]);
  must(entry.revertManufacturerRange(request(), actor));
  assert.deepEqual([live().mean, live().sd], [10, 1]);
});

test('Duyệt chuyển tiếp từ chối xét nghiệm đã rời Panel, duyệt từng Panel khi lô cũ còn dùng nơi khác', t => {
  const { api, assay, bind, panelId, testId, instrumentId, approve, live, a } = setup(t);
  const other = assay('Natri');
  bind(other, a);
  const setPanel = testIds => must(api.savePanel({ id: panelId, data: { instrumentId, name: 'P', testIds } }, actor));
  setPanel([testId, other]);
  const accept = approve([testId, other]);
  setPanel([testId]);
  assert.equal(accept().error.code, 'stale-criteria');
  const saved = api.listLotTransitions()[0];
  const res = api.createLotTransition({ id: saved.id, data: {
    panelId, fromLotId: a, toLotId: saved.to_lot_id, status: 'accepted', criteria: [JSON.parse(saved.criteria_json)[0]],
  } }, actor);
  must(res);
  assert.equal(api.listLots().find(row => row.id === a).depleted, 0);
  assert.equal(live().qc_lot_id, saved.to_lot_id);
  assert.equal(live(other).qc_lot_id, a);
});

test('Duyệt dùng số đã chấp nhận, dọn đúng dự kiến, đổi tên nhóm lưu trữ không kéo lô đang chạy', t => {
  const { api, a2, b, b2, ga, bind, testId, live, plan, approve } = setup(t);
  bind(testId, a2, 2);
  plan(); plan(b2, 2);
  must(approve()());
  assert.deepEqual([live().qc_lot_id, live().mean, live().mfg_mean, live().mfg_sd], [b, 21, 21, 2]);
  assert.deepEqual(api.listPlannedTargets().map(p => p.qc_lot_id), [b2]);
  const archived = api.listLotGroups().find(row => row.active === 0);
  const rename = lotIds => api.saveLotGroup({ id: archived.id, data: { name: 'Nhóm cũ', lotIds, active: false, status: 'stopped' } }, actor);
  assert.equal(rename([b, a2]).error.code, 'archived-group');
  must(rename(archived.lotIds));
  assert.equal(api.listLots().find(row => row.id === a2).group_id, ga);
  assert.equal(live(testId, 2).operational, 1);
  assert.equal(api.activateLotGroup({ id: archived.id }, actor).error.code, 'archived-group');
});

test('Thêm xét nghiệm chỉ tạo cấu hình trên máy được chọn và chặn trùng', t => {
  const { api, create, instrumentId, testId } = setup(t);
  const before = api.listTests().find(row => row.id === testId);
  const second = create('saveInstrument', { name: 'Máy B' });
  const add = instrumentIds => api.saveTest({ data: { name: 'Glucose', unit: 'U', instrumentIds, reagent: 'R-B', decimalPlaces: 2 } }, actor);
  const added = must(add([second]));
  assert.deepEqual(added.assignment_ids, [added.id]);
  assert.equal(added.reagent, 'R-B');
  assert.equal(add([instrumentId]).error.code, 'duplicate-name');
  assert.deepEqual(api.listTests().find(row => row.id === testId), before);
});

test('Chặn tái sử dụng số lô, kể cả khi điểm đã huỷ và kỳ đã khoá', t => {
  const { db, api, a, b, testId, save, draft } = setup(t);
  db.prepare("INSERT INTO qc_points(id,test_id,level,date,lot,val,voided) VALUES ('p',?,1,'2026-07-01','A',10,1)").run(testId);
  db.prepare("INSERT INTO period_locks(id,ym) VALUES ('lock','2026-07')").run();
  must(save(draft()));
  assert.equal(api.removeLot({ id: a }, actor).error.code, 'lot-has-points');
  assert.equal(api.saveLot({ id: a, data: { lotNo: 'A', level: 2 } }, actor).error.code, 'level-in-use');
  assert.equal(api.saveLot({ data: { lotNo: 'A', level: 1 } }, actor).error.code, 'duplicate-lot');
  // Dữ liệu cũ có điểm nhưng không còn dòng lô tương ứng.
  db.prepare("INSERT INTO qc_points(id,test_id,level,date,lot,val) VALUES ('p2',?,1,'2026-07-02','C',11)").run(testId);
  assert.equal(api.saveLot({ data: { lotNo: 'C', level: 1 } }, actor).error.code, 'duplicate-lot');
  assert.equal(api.saveLot({ id: b, data: { lotNo: 'C', level: 1 } }, actor).error.code, 'duplicate-lot');
  assert.deepEqual(db.prepare('SELECT lot FROM qc_points ORDER BY id').all().map(row => row.lot), ['A', 'C']);
});

test('Kích hoạt từ chối hai đích cùng mức, giữ cả hai bản dự kiến', t => {
  const { api, a, b, lot, group, plan, live } = setup(t);
  const c = lot('C');
  const id = group('B và C', [b, c]);
  plan(b); plan(c);
  assert.equal(api.activateLotGroup({ id }, actor).error.code, 'ambiguous-target');
  assert.equal(live().qc_lot_id, a);
  assert.equal(api.listPlannedTargets().length, 2);
  assert.equal(api.activateLotGroup({ id, selectedLotIds: [a] }, actor).error.code, 'invalid-selection');
  assert.equal(must(api.activateLotGroup({ id, selectedLotIds: [b] }, actor)).applied, 1);
  assert.equal(live().qc_lot_id, b);
  assert.deepEqual(api.listPlannedTargets().map(p => p.qc_lot_id), [c]);
  assert.equal(must(api.activateLotGroup({ id, selectedLotIds: [c], plannedOnly: true }, actor)).applied, 1);
  assert.equal(live().qc_lot_id, c);
  assert.equal(api.listPlannedTargets().length, 0);
});

test('Mức chưa gán chỉ được tạo lúc kích hoạt, không đổi mức lô dự kiến và không bỏ qua mã lô mất', t => {
  const { api, gb, b, b2, live, plan, testId } = setup(t);
  plan(); plan(b2, 2);
  assert.equal(live(testId, 2), undefined);
  assert.equal(api.saveLot({ id: b2, data: { lotNo: 'B2', level: 3 } }, actor).error.code, 'level-in-use');
  assert.equal(api.saveLotGroup({ id: gb, data: { name: 'B', lotIds: [b, b2, 'missing'] } }, actor).error.code, 'missing-lot');
  assert.equal(must(api.activateLotGroup({ id: gb }, actor)).applied, 2);
  assert.equal(live(testId, 2).qc_lot_id, b2);
  assert.deepEqual([live().mfg_mean, live().mfg_sd], [20, 2]);
  assert.equal(api.listPlannedTargets().length, 0);
});

test('Hai bản nháp cùng lô không ghi đè nhau kể cả khi chỉ thay đổi dự kiến', t => {
  const { api, a, live, draft, save, plan } = setup(t);
  const old = draft(a);
  must(save({ ...old, mean: 14 }));
  assert.equal(save({ ...old, mean: 12 }).error.code, 'stale');
  assert.equal(live().mean, 14);
  const future = draft();
  plan();
  assert.equal(save(future).error.code, 'stale');
  assert.equal(api.listPlannedTargets().length, 1);
  assert.equal(live().qc_lot_id, a);
});

test('Áp dụng ngay cho mức chưa gán chuyển nhóm dự kiến sang vận hành', t => {
  const { api, b2, gb, testId, plan, draft, save, live } = setup(t);
  plan(b2, 2);
  assert.equal(api.listLotGroups().find(g => g.id === gb).status, 'planned');
  must(save(draft(b2, 2), 2));
  assert.equal(live(testId, 2).operational, 1);
  assert.equal(api.listPlannedTargets().length, 0);
});

for (const order of [[0, 1], [1, 0]]) test(`Hai máy dùng chung lô: duyệt từng Panel, ${order[0] ? 'máy B' : 'máy A'} trước`, t => {
  const { db, api, entry, create, lot, group, bind, live } = setup(t);
  const old = lot('CŨ'), kept = lot('GIỮ', 2);
  const shared = group('CŨ/GIỮ', [old, kept]);
  const next = create('saveLot', { lotNo: 'MỚI', level: 1, opened: day(-30) });
  const sides = ['Máy 1', 'Máy 2'].map(name => {
    const instrumentId = create('saveInstrument', { name });
    const testId = create('saveTest', { name: 'Kali', instrumentId, unit: 'mmol/L' });
    const panelId = create('savePanel', { instrumentId, name: 'Panel', testIds: [testId] });
    bind(testId, old); bind(testId, kept, 2);
    must(entry.addPoint({ data: { testId, level: 1, date: day(-20), val: 10, retroReason: 'Nhập bù từ sổ tay của ca trực' } }, actor));
    const data = { panelId, fromLotId: old, toLotId: next, startDate: day(-15), status: 'active', criteria: [{ testId, level: 1, mean: 21, sd: 2 }] };
    const id = create('createLotTransition', data);
    seedParallelRun(db, { transitionId: id, testId, level: 1, lotNo: 'MỚI', mean: 21, sd: 2, start: day(-15) });
    return { testId, accept: () => must(api.createLotTransition({ id, data: { ...data, status: 'accepted' } }, actor)) };
  });
  const [first, second] = order.map(i => sides[i]);
  const lotRow = id => api.listLots().find(row => row.id === id);
  const groupRow = () => api.listLotGroups().find(row => row.id === shared);

  first.accept();
  assert.deepEqual([live(first.testId).qc_lot_id, live(second.testId).qc_lot_id], [next, old]);
  assert.equal(lotRow(old).depleted, 0, 'máy còn lại vẫn dùng lô cũ');
  assert.deepEqual([...groupRow().lotIds].sort(), [old, kept, next].sort());
  assert.equal(api.listLotGroups().some(row => row.active === 0), false);
  for (const side of sides) for (const level of [1, 2]) assert.equal(live(side.testId, level).operational, 1);
  must(entry.addPoint({ data: { testId: second.testId, level: 1, date: day(0), val: 10 } }, actor));
  assert.deepEqual(iqcLotScopes(db, first.testId).map(scope => [scope.option.kind, scope.members.map(m => m.lot_no)]),
    [['current', ['MỚI', 'GIỮ']], ['history', ['CŨ']]], 'lô cũ vẫn tra được ở báo cáo');

  second.accept();
  assert.equal(live(second.testId).qc_lot_id, next);
  assert.equal(lotRow(old).depleted, 1);
  assert.deepEqual([...groupRow().lotIds].sort(), [kept, next].sort());
  assert.equal(groupRow().name, 'MỚI/GIỮ');
  const archived = api.listLotGroups().find(row => row.active === 0);
  assert.deepEqual([...archived.lotIds].sort(), [old, kept].sort());
  assert.equal(archived.name, 'CŨ/GIỮ');
  for (const side of sides) for (const level of [1, 2]) assert.equal(live(side.testId, level).operational, 1);
});

test('Lô cũ kết thúc ở ngày thay lô ở cả ba cách đổi lô, lô mới vẫn bắt đầu từ ngày mở', t => {
  const ways = {
    'gán ở Mean/SD': f => must(f.save(f.draft())),
    'kích hoạt nhóm lô': f => { f.plan(); must(f.api.activateLotGroup({ id: f.gb }, actor)); },
    'duyệt chuyển lô': f => must(f.approve()()),
  };
  for (const [name, change] of Object.entries(ways)) {
    const f = setup(t);
    change(f);
    const ended = JSON.parse(f.live().mean_sd_history_json).at(-1);
    assert.deepEqual([ended.qcLotId, ended.effectiveTo, f.live().mean_sd_effective_from], [f.a, isoLocalDate(), '2026-01-01'], name);
  }
});

test('Không đưa lô chưa mở hoặc hết hạn vào vận hành, lô đang dùng giữ nguyên', t => {
  for (const [field, value, code] of [['opened', day(3), 'lot-not-open'], ['exp', day(-1), 'lot-expired']]) {
    const f = setup(t);
    const block = () => f.db.prepare(`UPDATE qc_lots SET ${field}=? WHERE id=?`).run(value, f.b);
    const accept = f.approve();
    block();
    assert.equal(accept().error.code, code);
    assert.equal(f.save(f.draft()).error.code, code, 'gán Mean/SD áp dụng ngay');
    assert.equal(f.api.saveTestLevel({ testId: f.testId, data: { qcLotId: f.b, level: 1, mean: 20, sd: 2 } }, actor).error.code, code);
    f.plan();
    assert.equal(f.api.listPlannedTargets().length, 1, 'vẫn khai trước được Mean/SD dự kiến');
    assert.equal(f.api.activateLotGroup({ id: f.gb }, actor).error.code, code);
    assert.equal(f.live().qc_lot_id, f.a);
    assert.equal(f.api.listLotGroups().find(row => row.id === f.ga).status, '');
  }
  // Đúng ngày mở và đúng ngày hết hạn vẫn dùng được.
  const f = setup(t);
  f.db.prepare('UPDATE qc_lots SET opened=?,exp=? WHERE id=?').run(day(0), day(0), f.b);
  must(f.save(f.draft()));
  // Lô đang chạy hết hạn vẫn sửa được số, không phải đưa lô mới vào.
  f.db.prepare('UPDATE qc_lots SET exp=? WHERE id=?').run(day(-1), f.b);
  must(f.save({ ...f.draft(), mean: 22 }));
});

test('Hồ sơ chuyển lô đã kết luận không xoá được, kể cả không chấp nhận và sau khi mở lại', t => {
  const { api, create, panelId, testId, a, b } = setup(t);
  const data = { panelId, fromLotId: a, toLotId: b, startDate: '2026-01-01', criteria: [{ testId, level: 1, mean: 21, sd: 2 }] };
  const id = create('createLotTransition', data);
  must(api.createLotTransition({ id, data: { ...data, status: 'rejected' } }, actor));
  for (const status of ['rejected', 'planned']) {
    must(api.createLotTransition({ id, data: { ...data, status } }, actor));
    assert.equal(api.removeLotTransition({ id }, actor).error.code, 'concluded');
    assert.equal(api.removeLot({ id: b }, actor).error.code, 'used-by-accepted-transition');
  }
  assert.ok(api.listLotTransitions()[0].approved_by);
  const draft = create('createLotTransition', { ...data, toLotId: create('saveLot', { lotNo: 'C', level: 1 }) });
  must(api.removeLotTransition({ id: draft }, actor));
});
