// Sổ sự kiện máy: kiểm dữ liệu, vị trí vạch trên biểu đồ, ghi/sửa/huỷ có nhật
// ký, phạm vi theo xét nghiệm và phần hiện trong hồ sơ NCE.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { createIqcNce, ensureUser, must } from './helpers/nce-flow.mjs';
const require = createRequire(import.meta.url);

const events = require('../../app-dist/main/domain/instrument-events.js');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { runOrdinalInDay } = require('../../app-dist/main/db/instrument-events.js');
const { createInstrumentEventHandlers } = require('../../app-dist/main/ipc/instrument-event-handlers.js');
const { createReagentHandlers } = require('../../app-dist/main/ipc/reagent-handlers.js');
const { addChangeListener } = require('../../app-dist/main/ipc/shared.js');

const admin = { userId: 'u-admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 't' };
const tech = { userId: 'u-tech', username: 'ktv', name: 'Kỹ thuật viên', role: 'technician', clientId: 't' };

const DRAFT = { instrumentId: 'm1', kind: 'calibration', date: '2026-09-02', afterRun: 0, testIds: [], lotOld: '', lotNew: '', note: '', performedBy: 'KTV A' };

test('Kiểm dữ liệu: mỗi loại sự kiện đòi đúng phần của nó', () => {
  const codeOf = (over) => { const r = events.validateInstrumentEvent({ ...DRAFT, ...over }, '2026-09-10'); return r.ok ? 'ok' : r.error.code; };
  assert.equal(codeOf({}), 'ok');
  assert.equal(codeOf({ instrumentId: '' }), 'missing-instrument');
  assert.equal(codeOf({ kind: 'khac' }), 'invalid-kind');
  assert.equal(codeOf({ date: '2026-02-30' }), 'invalid-date');
  assert.equal(codeOf({ date: '2026-09-11' }), 'future-date');
  assert.equal(codeOf({ afterRun: 1.5 }), 'invalid-after-run');
  assert.equal(codeOf({ afterRun: 10 }), 'invalid-after-run');
  assert.equal(codeOf({ testIds: 'x' }), 'invalid-tests');
  assert.equal(codeOf({ kind: 'reagent_lot' }), 'missing-lot');
  assert.equal(codeOf({ kind: 'reagent_lot', lotOld: 'A', lotNew: 'A' }), 'same-lot');
  assert.equal(codeOf({ kind: 'reagent_lot', lotOld: 'glu-012', lotNew: ' GLU-012' }), 'same-lot', 'F08: cùng quy ước với so sánh hoá chất và kho');
  assert.equal(codeOf({ kind: 'reagent_lot', lotOld: 'GLU-12', lotNew: 'GLU-012' }), 'ok', 'số 0 đầu là phần của mã');
  assert.equal(codeOf({ kind: 'repair' }), 'missing-note');
  assert.equal(codeOf({ kind: 'maintenance', note: '  ' }), 'missing-note');
  assert.equal(codeOf({ performedBy: ' ' }), 'missing-performer');
  // Đổi loại sau khi đã gõ số lô không để lô lọt vào sự kiện bảo trì.
  assert.deepEqual(events.validateInstrumentEvent({ ...DRAFT, kind: 'maintenance', note: 'Rửa kim', lotOld: 'A', lotNew: 'B' }, '2026-09-10').data,
    { ...DRAFT, kind: 'maintenance', note: 'Rửa kim' });
});

test('Vạch đứng đúng giữa hai lần chạy, kể cả mức thiếu lần 1 và mã lần chạy của LIS', () => {
  const run = (date, runId) => ({ date, runId });
  const at = (runs, date, after) => events.eventMarks(runs, [{ event_date: date, after_run: after }]).map((m) => m.index);
  const runs = [run('2026-09-01', '2026-09-01-1'), run('2026-09-02', '2026-09-02-1'), run('2026-09-02', '2026-09-02-2'), run('2026-09-04', '2026-09-04-1')];
  assert.deepEqual(at(runs, '2026-09-02', 0), [1], 'trước lần đầu trong ngày');
  assert.deepEqual(at(runs, '2026-09-02', 1), [2], 'giữa lần 1 và lần 2');
  assert.deepEqual(at(runs, '2026-09-02', 9), [3], 'sau lần cuối trong ngày');
  assert.deepEqual(at(runs, '2026-09-03', 0), [3], 'ngày không chạy QC đứng trước lần kế tiếp');
  assert.deepEqual(at(runs, '2026-09-04', 1), [4], 'sau điểm cuối cùng');
  assert.deepEqual(at(runs, '2026-08-31', 0), []);
  assert.deepEqual(at(runs, '2026-09-05', 0), []);
  assert.deepEqual(at([], '2026-09-02', 0), []);
  // Mức này chỉ có lần 2: sự kiện sau lần 1 phải đứng trước điểm đó.
  const missing = [run('2026-09-01', '2026-09-01-1'), run('2026-09-02', '2026-09-02-2')];
  assert.deepEqual(at(missing, '2026-09-02', 1), [1]);
  const lis = [run('2026-09-02', 'LIS-a'), run('2026-09-02', 'LIS-b')];
  assert.deepEqual(at(lis, '2026-09-02', 1), [1]);
  const grouped = events.eventMarks(runs, [{ event_date: '2026-09-03', after_run: 0 }, { event_date: '2026-09-02', after_run: 2 }]);
  assert.deepEqual(grouped.map((m) => [m.index, m.events.length]), [[3, 2]], 'cùng vị trí gộp một vạch');
});

test('Biểu đồ mở từ sổ có cả những ngày sau sự kiện nên vạch hiện dù hôm đó không chạy QC', () => {
  assert.equal(events.eventChartEnd('2026-12-10', '2026-12-29'), '2026-12-24');
  assert.equal(events.eventChartEnd('2026-12-20', '2026-12-29'), '2026-12-29', 'không quá hôm nay');
  assert.equal(events.eventChartEnd('2026-12-29', '2026-12-29'), '2026-12-29');
  const end = events.eventChartEnd('2026-12-10', '2026-12-29');
  const runs = ['2026-12-08', '2026-12-09', '2026-12-11', '2026-12-28'].filter((date) => date <= end).map((date) => ({ date, runId: date + '-1' }));
  assert.deepEqual(events.eventMarks(runs, [{ event_date: '2026-12-10', after_run: 0 }]).map((m) => m.index), [2]);
});

/** Hai máy, máy A có hai xét nghiệm. */
function fixture() {
  const db = openDatabase(':memory:');
  ensureUser(db, admin); ensureUser(db, tech);
  const config = createConfigHandlers(db);
  const machine = config.saveInstrument({ data: { name: 'Máy A' } }, admin).data;
  const other = config.saveInstrument({ data: { name: 'Máy B' } }, admin).data;
  const glucose = config.saveTest({ data: { name: 'Glucose', instrumentId: machine.id } }, admin).data;
  const urea = config.saveTest({ data: { name: 'Ure', instrumentId: machine.id } }, admin).data;
  const handlers = createInstrumentEventHandlers(db);
  const save = (over, rest = {}) => handlers.saveEvent({ ...rest, data: { ...DRAFT, instrumentId: machine.id, date: '2026-09-02', ...over } }, tech);
  const lastAudit = () => db.prepare('SELECT type, detail, target FROM activity ORDER BY rowid DESC LIMIT 1').get();
  return { db, config, machine, other, glucose, urea, save, lastAudit, ...handlers };
}

test('Tổng quan nhắc đúng máy trong bảy ngày, bỏ khi bảo trì và hiện lại khi huỷ sự kiện', t => {
  const {db, machine, other, save, voidEvent} = fixture();
  t.after(() => db.close());
  const {createReminderHandlers} = require('../../app-dist/main/ipc/shift-reminders.js');
  const {saveReminderOption, getShiftReminders, getReminderOptions} = createReminderHandlers(db);
  const set = value => saveReminderOption({data:{id:machine.id,kind:'maintenance',value,expectedValue:''}},admin);
  assert.equal(set('2026-02-30').ok, false);
  assert.equal(set('2026-09-02').ok, true);
  assert.equal(getReminderOptions(admin).find(r => r.id === machine.id).value,'2026-09-02');
  const list = date => getShiftReminders(admin,assert.fail,new Date(date + 'T10:00:00'));
  assert.deepEqual(list('2026-08-25'), []);
  assert.equal(list('2026-08-26')[0].days,7);
  must(save({kind:'maintenance',instrumentId:other.id,note:'Bảo trì máy khác'}));
  assert.equal(list('2026-09-03')[0].days,-1);
  const event = must(save({kind:'maintenance',note:'Đã bảo trì'}));
  assert.deepEqual(list('2026-09-03'),[]);
  must(voidEvent({id:event.id,expectedVersion:1,reason:'Ghi nhầm ngày'},admin));
  assert.equal(list('2026-09-03')[0].id,machine.id);
});

function linkedLot(t) {
  const f = fixture();
  t.after(() => f.db.close());
  for (const id of ['A','B']) {
    f.db.prepare(`INSERT INTO inventory_items(id,code,name,source_code,category,unit,track_lot,track_expiry,decimals,active)
      VALUES (?,?,?,'','Hoá chất','Hộp',1,0,0,1)`).run(id,id,'Hàng ' + id);
    f.db.prepare("INSERT INTO inventory_lots(id,item_id,lot,expiry) VALUES (?,?,'L2','')").run('lot-' + id,id);
  }
  const reagent = createReagentHandlers(f.db);
  const data = { inventoryLotId:'lot-A', reagent:'Glucose', lotOld:'L1', lotNew:'L2', date:'2026-09-01', unit:'mmol/L', operator:'KTV', testIds:[f.glucose.id] };
  const make = (over = {}) => reagent.createComparison({data:{...data,...over}}, tech);
  function close(row, delta, of = i => i + 10 + delta) {
    const version = () => ({id:row.id, expectedVersion:row.edit_version});
    row = must(reagent.saveRows({...version(),rows:Array.from({length:20}, (_,i) => [String(i+10),String(of(i))])}, tech));
    row = must(reagent.saveMetadata({...version(),data:{coverageConfirmed:true}}, tech));
    return must(reagent.closeComparison(version(), tech));
  }
  const change = { ...DRAFT, instrumentId:f.machine.id, kind:'reagent_lot', lotOld:'L1', lotNew:'L2', inventoryLotId:'lot-A', testIds:[f.glucose.id] };
  return { ...f, reagent, make, close, change };
}

test('Đổi lô đối chiếu đúng mã kho, cặp lô và hồ sơ đã chốt dù trùng số lô', t => {
  const f = linkedLot(t);
  assert.equal(f.make({lotNew:'L3'}).ok, false);
  const draft = must(f.make());
  const change = {...f.change, comparisonId:draft.id};
  assert.equal(f.save(change).ok, false);
  assert.equal(f.reagent.saveMetadata({id:draft.id, expectedVersion:draft.edit_version, data:{inventoryLotId:'lot-B'}}, tech).ok, false);
  f.close(draft, 0.1);
  for (const over of [{lotOld:'khác'}, {date:'2026-08-30'}, {inventoryLotId:'lot-B'}, {comparisonId:''}]) {
    assert.equal(f.save({...change,...over}).ok, false);
  }
  const event = must(f.save(change));
  const later = must(f.make());
  assert.equal(f.save(change).ok, false, 'hồ sơ mới đã thay thế lựa chọn trên máy trạm');
  const edit = {id:event.id,expectedVersion:event.row_version};
  assert.equal(f.save({...change, lotNew:'sai'},edit).ok, false);
  assert.equal(must(f.save({...change,note:'Ghi chú'},edit)).comparison_id, draft.id);
  must(f.reagent.removeComparison({id:later.id,expectedVersion:later.edit_version,reason:'Tạo nhầm'},admin));
  assert.equal(must(f.save(change)).inventory_lot_id,'lot-A');
  const fail = f.close(must(f.make()), 12);
  assert.equal(f.save({...change,comparisonId:fail.id}).ok,false);
  assert.equal(f.saveEvent({data:{...f.change, exemptionReason:'Không cần theo SOP'}},admin).ok,false);
});

test('Kho sửa hoa thường của số lô sau khi chốt thì hồ sơ vẫn làm căn cứ ghi đổi lô', t => {
  const f = linkedLot(t);
  const closed = f.close(must(f.make()), 0.1);
  f.db.prepare("UPDATE inventory_lots SET lot='l2' WHERE id='lot-A'").run();
  assert.equal(f.save({...f.change, comparisonId:closed.id}).ok, false, 'sự kiện phải ghi đúng cách viết đang có trong kho');
  assert.equal(must(f.save({...f.change, comparisonId:closed.id, lotNew:'l2'})).lot_new, 'l2');
  assert.equal(f.db.prepare('SELECT lot_new FROM reagent_tests WHERE id=?').get(closed.id).lot_new, 'L2');
});

test('F03 · Hồ sơ chỉ làm căn cứ cho đúng máy và xét nghiệm đã chốt', t => {
  const f = linkedLot(t);
  const save = (over, extra) => f.save({...f.change, ...over}, extra);
  const code = result => result.ok ? 'ok' : result.error.code;
  const urea = f.urea.id;
  const row = f.close(must(f.make()), 0.1);
  assert.deepEqual(row.scope.map(s => [s.id, s.instrument_id, s.instrument_name]), [[f.glucose.id, f.machine.id, f.machine.name]]);
  const basis = { comparisonId: row.id };
  assert.equal(code(save({...basis, testIds:[urea]})), 'invalid-tests', 'xét nghiệm khác trên cùng máy');
  assert.equal(code(save({...basis, testIds:[f.glucose.id, urea]})), 'invalid-tests', 'chỉ một phần nằm trong phạm vi');
  assert.equal(code(save({...basis, testIds:[]})), 'invalid-tests', 'toàn máy');
  const event = must(save(basis));
  // Sự kiện đã gắn căn cứ: ghi chú sửa được, phạm vi không mở rộng được.
  const edit = {id:event.id, expectedVersion:event.row_version};
  assert.equal(code(save({...basis, testIds:[f.glucose.id, urea]}, edit)), 'invalid-tests');
  assert.equal(code(save({...basis, testIds:[]}, edit)), 'invalid-tests');
  assert.equal(code(save({...basis, instrumentId:f.other.id, testIds:[]}, edit)), 'invalid-tests');
  f.db.prepare("UPDATE tests SET name='Glucose mới', display_name='' WHERE id=?").run(f.glucose.id);
  const noted = must(save({...basis, note:'Đã đối chiếu'}, edit));
  assert.deepEqual(noted.tests, event.tests, 'đổi tên xét nghiệm không đổi tên đã ghi trong sổ');
  assert.equal(f.reagent.listComparisons().find(r => r.id === row.id).scope[0].name, 'Glucose', 'hồ sơ đã chốt giữ tên lúc chốt');
});

test('S01 · Vùng nồng độ chưa đạt phải có quyết định của quản trị viên mới ghi được đổi lô', t => {
  const f = linkedLot(t);
  // Bias gộp 0%, hai đầu nồng độ lệch ngược chiều.
  const crossed = i => i < 10 ? i + 12 : i + 8;
  const draft = must(f.make());
  const review = (row, reason = 'Đối chiếu theo SOP-12', actor = admin) =>
    f.reagent.reviewZones({id:row.id, expectedVersion:row.edit_version, reason}, actor);
  assert.equal(review(draft).error.code, 'invalid-review', 'hồ sơ nháp');
  const row = f.close(draft, 0, crossed);
  assert.equal(row.result.passScreen, true);
  assert.equal(row.result.needsReview, true);
  assert.match(f.lastAudit().detail, /Cần xem xét Bias theo vùng: Thấp/);
  const change = {...f.change, comparisonId:row.id};
  assert.match(f.save(change).error.message, /Quản trị viên cần xem xét/);
  assert.match(f.saveEvent({data:change}, admin).error.message, /Quản trị viên cần xem xét/, 'quản trị cũng phải ghi lý do trước');
  assert.equal(review(row, 'Đối chiếu theo SOP-12', tech).error.code, 'forbidden');
  assert.equal(review(row, '  ok ').error.code, 'incomplete');
  assert.equal(review({...row, edit_version:'cũ'}).error.code, 'stale');
  assert.equal(f.save(change).ok, false);

  const decided = must(review(row));
  assert.equal(decided.zone_review.user_id, admin.userId);
  assert.equal(decided.zone_review.reason, 'Đối chiếu theo SOP-12');
  assert.match(decided.zone_review.basis, /^Ngưỡng 6%\. Thấp \(10 đến 16, 7 cặp\) \+15\.385%, chạm hoặc vượt ngưỡng/);
  assert.match(f.lastAudit().detail, /SOP-12.*Ngưỡng 6%/);
  const kept = r => JSON.stringify([r.review, r.scope, r.rows, r.result]);
  assert.equal(kept(decided), kept(row), 'không đổi kết luận đã chốt');
  assert.equal(review(decided).error.code, 'invalid-review', 'không ghi đè quyết định');
  assert.equal(must(f.save(change)).comparison_id, row.id);

  // Quyết định chỉ áp dụng cho đúng hồ sơ đó.
  const next = f.close(must(f.make()), 0, crossed);
  assert.equal(f.save({...f.change, comparisonId:next.id}).ok, false);
  const fine = f.close(must(f.make()), 0.1);
  assert.equal(review(fine).error.code, 'invalid-review', 'mọi vùng đều đạt');
  must(f.save({...f.change, comparisonId:fine.id}));
});

test('F03 · Phạm vi nháp có nhật ký, làm mất xác nhận và phải còn đúng khi chốt', t => {
  const f = linkedLot(t);
  assert.equal(f.make({testIds:['khong-co']}).error.code, 'invalid-scope');
  let row = must(f.make({testIds:[]}));
  const act = (name, data) => f.reagent[name]({id:row.id, expectedVersion:row.edit_version, ...data}, tech);
  row = must(act('saveRows', {rows:Array.from({length:20}, (_,i) => [String(i+10),String(i+10.1)])}));
  row = must(act('saveMetadata', {data:{coverageConfirmed:true}}));
  assert.match(act('closeComparison').error.message, /xét nghiệm áp dụng/);
  row = must(act('saveMetadata', {data:{testIds:[f.glucose.id, f.urea.id]}}));
  assert.equal(row.coverage_confirmed, 0, 'đổi phạm vi phải xác nhận lại độ bao phủ');
  assert.match(f.lastAudit().detail, /Xét nghiệm áp dụng \[\] → \[/);
  row = must(act('saveMetadata', {data:{coverageConfirmed:true}}));
  assert.equal(row.scope.length, 2, 'lưu phần khác không làm mất phạm vi');
  f.db.prepare('INSERT INTO instruments(id,name) VALUES (?,?)').run('may-khac', 'Máy khác');
  f.db.prepare('UPDATE tests SET instrument_id=? WHERE id=?').run('may-khac', f.urea.id);
  assert.match(act('closeComparison').error.message, /chuyển máy/);
  row = must(act('saveMetadata', {data:{testIds:[f.glucose.id, f.urea.id]}}));
  assert.equal(row.scope.find(item => item.id === f.urea.id).instrument_name, 'Máy khác', 'lưu lại biểu mẫu thì nhận máy hiện tại');
  assert.equal(row.coverage_confirmed, 0, 'đổi máy phải xác nhận lại');
  row = must(act('saveMetadata', {data:{testIds:[f.glucose.id]}}));
  row = must(act('saveMetadata', {data:{coverageConfirmed:true}}));
  row = must(act('closeComparison'));
  assert.equal(act('saveMetadata', {data:{testIds:[f.urea.id]}}).error.code, 'locked');

  // Hồ sơ chốt trước khi có trường phạm vi: vẫn xem được, không dùng để ghi mới.
  f.db.prepare("UPDATE reagent_tests SET extra_json=json_remove(extra_json,'$.testScope') WHERE id=?").run(row.id);
  assert.deepEqual(f.reagent.listComparisons().find(r => r.id === row.id).scope, []);
  const refused = f.save({...f.change, comparisonId:row.id});
  assert.match(refused.error.message, /chưa ghi xét nghiệm áp dụng/);
});

test('F03 · Hoá chất dùng chung nhiều máy phải khai từng cặp', t => {
  const f = linkedLot(t);
  f.db.prepare('INSERT INTO instruments(id,name) VALUES (?,?)').run('may-b', 'Máy B');
  f.db.prepare("INSERT INTO tests(id,name,instrument_id) VALUES ('alt-b','ALT','may-b'),('glu-b','Glucose','may-b')").run();
  const row = f.close(must(f.make({testIds:[f.glucose.id,'glu-b']})), 0.1);
  const change = {...f.change, comparisonId:row.id, instrumentId:'may-b'};
  assert.equal(f.save({...change, testIds:['alt-b']}).ok, false);
  assert.equal(f.save({...change, testIds:[f.glucose.id]}).ok, false, 'không ghép xét nghiệm máy A với máy B');
  assert.equal(must(f.save({...change, testIds:['glu-b']})).instrument_id, 'may-b');
});

test('Miễn so sánh cần căn cứ, quyền quản trị và truy cập kho. Dòng nhập tay vẫn độc lập', t => {
  const f = linkedLot(t);
  const data = {...f.change,exemptionReason:'Theo SOP nội bộ'};
  assert.equal(f.save(data).ok,false);
  assert.equal(f.saveEvent({data:f.change},admin).ok,false);
  const event = must(f.saveEvent({data},admin));
  assert.equal(event.exemption_reason,data.exemptionReason);
  f.db.prepare('UPDATE users SET page_perms_json=? WHERE id=?').run(JSON.stringify(['events','reagent']), tech.userId);
  assert.equal(f.make().ok,false);
  assert.equal(must(f.make({inventoryLotId:''})).inventory_lot_id,'');
  assert.equal(must(f.save({...f.change,inventoryLotId:''})).comparison_id,'');
});

test('Ghi, sửa, huỷ sự kiện: có nhật ký, chặn bản cũ và không xoá dòng nào', () => {
  const f = fixture();
  const seen = [];
  const stop = addChangeListener((payload) => seen.push(...payload.tables));
  const created = must(f.save({ kind: 'reagent_lot', lotOld: 'A1', lotNew: 'A2', testIds: [f.glucose.id] }), 'ghi');
  stop();
  assert.deepEqual(seen.sort(), ['activity', 'instrument_events']);
  assert.deepEqual(created.tests, [{ id: f.glucose.id, name: 'Glucose' }]);
  assert.equal(created.created_by_name, 'Kỹ thuật viên');
  assert.deepEqual({ ...f.lastAudit() }, { type: 'Ghi sự kiện máy', target: 'Máy A',
    detail: 'Đổi lô hoá chất ngày 02/09/2026 · Trước khi chạy QC · Glucose · Lô A1 → A2 · Thực hiện: KTV A' });

  const key = { id: created.id, expectedVersion: created.row_version };
  const count = f.db.prepare('SELECT COUNT(*) n FROM activity').get().n;
  must(f.save({ kind: 'reagent_lot', lotOld: 'A1', lotNew: 'A2', testIds: [f.glucose.id] }, key), 'lưu lại như cũ');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM activity').get().n, count, 'không đổi gì thì không ghi nhật ký');

  const edited = must(f.save({ kind: 'reagent_lot', lotOld: 'A1', lotNew: 'A3', afterRun: 1, testIds: [f.glucose.id] }, key), 'sửa');
  assert.equal(edited.row_version, created.row_version + 1);
  assert.match(f.lastAudit().detail, /^Trước: .*A1 → A2.*Sau: .*Sau lần chạy QC 1.*A1 → A3/);
  assert.equal(f.save({ note: 'Máy khác' }, key).error.code, 'stale', 'bản đang mở đã cũ');

  assert.equal(f.voidEvent({ id: created.id, expectedVersion: 1, reason: 'Ghi nhầm máy' }, tech).error.code, 'stale');
  assert.equal(f.voidEvent({ id: created.id, expectedVersion: edited.row_version, reason: 'x' }, tech).error.code, 'missing-reason');
  assert.equal(f.voidEvent({ id: created.id, expectedVersion: edited.row_version, reason: 'Ghi nhầm máy. '.repeat(40) }, tech).error.code, 'reason-too-long', 'không cắt bớt lý do');
  const voided = must(f.voidEvent({ id: created.id, expectedVersion: edited.row_version, reason: 'Ghi nhầm máy' }, tech), 'huỷ');
  assert.deepEqual([voided.voided, voided.void_reason, voided.voided_by_name], [1, 'Ghi nhầm máy', 'Kỹ thuật viên']);
  assert.equal(f.listEvents().length, 1, 'sự kiện đã huỷ vẫn còn trong sổ');
  assert.deepEqual(f.listEvents({ testId: f.glucose.id }), [], 'nhưng không lên biểu đồ');
  assert.equal(f.save({}, { id: created.id, expectedVersion: voided.row_version }).error.code, 'voided');
  assert.equal(f.voidEvent({ id: created.id, expectedVersion: voided.row_version, reason: 'Lần nữa' }, tech).error.code, 'voided');
  assert.equal(f.voidEvent({ id: 'khong-co', expectedVersion: 1, reason: 'Ghi nhầm máy' }, tech).error.code, 'not-found');
});

test('Kỳ đã khoá: không ghi thêm, sửa, dời ngày hay huỷ sự kiện; mở khoá thì làm được', () => {
  const f = fixture();
  const august = must(f.save({ date: '2026-08-20' }), 'tháng 8'), september = must(f.save({}), 'tháng 9');
  const key = (row) => ({ id: row.id, expectedVersion: row.row_version });
  f.db.prepare("INSERT INTO period_locks(id,ym,locked_at,locked_by,note) VALUES ('k','2026-08','2026-09-01T00:00:00.000Z','admin','')").run();
  const audits = () => f.db.prepare('SELECT COUNT(*) n FROM activity').get().n;
  const before = audits();
  for (const [step, result] of [
    ['ghi thêm', f.save({ date: '2026-08-21' })],
    ['sửa', f.save({ date: '2026-08-20', note: 'Khác' }, key(august))],
    ['dời ra khỏi kỳ khoá', f.save({ date: '2026-09-03' }, key(august))],
    ['dời vào kỳ khoá', f.save({ date: '2026-08-31' }, key(september))],
    ['huỷ', f.voidEvent({ ...key(august), reason: 'Ghi nhầm máy' }, admin)],
  ]) {
    assert.equal(result.error?.code, 'period-locked', step);
    assert.match(result.error.message, /^Kỳ 2026-08 đã bị khoá/, step);
  }
  assert.equal(audits(), before);
  assert.deepEqual(f.listEvents().map((e) => [e.event_date, e.voided, e.row_version]), [['2026-09-02', 0, 1], ['2026-08-20', 0, 1]]);
  must(f.save({ note: 'Bổ sung' }, key(september)), 'tháng 9 chưa khoá vẫn sửa được');

  must(createReportHandlers(f.db).unlockPeriod({ data: { ym: '2026-08', note: 'Bổ sung sự kiện máy còn thiếu' } }, admin), 'mở khoá');
  must(f.voidEvent({ ...key(august), reason: 'Ghi nhầm máy' }, admin), 'huỷ sau khi mở khoá');
});

test('Phạm vi: sự kiện toàn máy lên mọi xét nghiệm của máy, sự kiện khai đích danh chỉ lên xét nghiệm đó', () => {
  const f = fixture();
  const all = must(f.save({ kind: 'repair', note: 'Thay bóng đèn' }), 'toàn máy');
  const one = must(f.save({ testIds: [f.glucose.id] }), 'một xét nghiệm');
  must(f.save({ kind: 'repair', note: 'Máy khác', instrumentId: f.other.id }), 'máy B');
  assert.deepEqual(f.listEvents({ testId: f.glucose.id }).map((e) => e.id).sort(), [all.id, one.id].sort());
  assert.deepEqual(f.listEvents({ testId: f.urea.id }).map((e) => e.id), [all.id]);
  assert.deepEqual(f.listEvents({ testId: 'khong-co' }), []);
  assert.equal(f.save({ instrumentId: f.other.id, testIds: [f.glucose.id] }).error.code, 'invalid-tests');
  assert.equal(f.save({ instrumentId: 'khong-co' }).error.code, 'missing-instrument');

  // Đổi tên xét nghiệm về sau không làm đổi tên đã ghi trong sổ.
  must(f.config.saveTest({ id: f.glucose.id, data: { name: 'Glucose mới', instrumentId: f.machine.id } }, admin), 'đổi tên');
  assert.equal(must(f.save({ testIds: [f.glucose.id], note: 'Bổ sung' }, { id: one.id, expectedVersion: 1 }), 'sửa nội dung').tests[0].name, 'Glucose');

  // Máy còn hồ sơ trong sổ thì không xoá được.
  assert.equal(f.config.removeInstrument({ id: f.other.id }, admin).error.code, 'in-use');
});

test('Hồ sơ NCE nội kiểm hiện sự kiện gần sự cố và nhắc đúng mục kiểm tra', () => {
  const f = fixture();
  const entry = createEntryHandlers(f.db), nce = createNceHandlers(f.db);
  for (const level of [1, 2]) must(f.config.saveTestLevel({ testId: f.glucose.id, data: { level, mean: 100, sd: 2 } }, admin), 'Mean/SD');
  makeOperationalQc(f.db, { testId: f.glucose.id, instrumentId: f.machine.id, assignments: [{ level: 1 }, { level: 2 }] });
  for (const [level, val] of [[1, 108], [2, 100]]) must(entry.addPoint({ data: { testId: f.glucose.id, level, date: '2026-09-20', runId: '2026-09-20-1', val } }, admin), 'điểm QC');

  must(f.save({ kind: 'reagent_lot', lotNew: 'HC2', date: '2026-09-18', testIds: [f.glucose.id] }), 'đổi lô');
  must(f.save({ kind: 'maintenance', note: 'Bảo trì tháng', date: '2026-08-30' }), 'cũ hơn 14 ngày');
  const before = must(f.save({ kind: 'repair', note: 'Thay kim', date: '2026-09-20', testIds: [f.glucose.id] }), 'sửa máy trước lần QC trong ngày');
  must(f.save({ date: '2026-09-20', afterRun: 1, testIds: [f.glucose.id] }), 'hiệu chuẩn sau sự cố');
  must(f.save({ kind: 'repair', note: 'Quá xa', date: '2026-08-01' }), 'ngoài 30 ngày');
  must(f.save({ kind: 'repair', note: 'Xét nghiệm khác', date: '2026-09-19', testIds: [f.urea.id] }), 'của Ure');

  const dossier = createIqcNce(nce, admin, f.glucose.id, { date: '2026-09-20', runId: '2026-09-20-1' });
  assert.deepEqual(dossier.instrument_events.map((e) => [e.kind, e.event_date]),
    [['calibration', '2026-09-20'], ['repair', '2026-09-20'], ['reagent_lot', '2026-09-18'], ['maintenance', '2026-08-30']]);
  assert.deepEqual(dossier.instrument_events.map((e) => e.after_incident), [true, false, false, false]);
  assert.equal(dossier.checklist_hints.calibration, undefined, 'hiệu chuẩn sau lần QC bị loại là khắc phục, không phải nguyên nhân');
  assert.match(dossier.checklist_hints.lotChange, /Đổi lô hoá chất ngày 18\/09\/2026 \(2 ngày trước sự cố\) · Lô HC2\.$/);
  assert.equal(dossier.checklist_hints.instrument, 'Sửa chữa ngày 20/09/2026 (cùng ngày, trước lần QC bị loại).', 'bảo trì cách hơn 14 ngày chỉ liệt kê, không nhắc');

  const cancelled = must(nce.cancelNce({ data: { id: dossier.record.id, expectedVersion: dossier.record.row_version, reason: 'Phát hiện hồ sơ này ghi nhận nhầm' } }, admin), 'huỷ hồ sơ');
  assert.deepEqual(cancelled.instrument_events, dossier.instrument_events, 'giữ danh sách lúc huỷ hồ sơ');
  must(f.save({ date: '2026-09-19', testIds: [f.glucose.id] }), 'ghi bù về sau');
  must(f.voidEvent({ id: before.id, expectedVersion: 1, reason: 'Ghi nhầm máy' }, admin), 'huỷ sự kiện về sau');
  assert.deepEqual(nce.getNce(dossier.record.id, admin).instrument_events, dossier.instrument_events, 'sổ đổi về sau không làm đổi hồ sơ đã kết thúc');
});

test('Thứ tự lần chạy trong ngày: mã nhập tay đọc thẳng số, mã LIS đếm theo thứ tự', () => {
  const f = fixture();
  const insert = f.db.prepare("INSERT INTO qc_points(id,test_id,level,date,run_id,val) VALUES (?,?,1,'2026-09-20',?,1)");
  for (const runId of ['LIS-a', 'LIS-b', 'LIS-c']) insert.run(runId, f.glucose.id, runId);
  const ordinal = (runId) => runOrdinalInDay(f.db, f.glucose.id, { date: '2026-09-20', runId });
  assert.deepEqual(['LIS-a', 'LIS-b', 'LIS-c', '2026-09-20-4'].map(ordinal), [1, 2, 3, 4]);
  const anchor = { date: '2026-09-20', eqaRun: false, runOrdinal: 2 };
  const after = (event_date, after_run) => events.eventAfterIncident(anchor, { event_date, after_run });
  assert.deepEqual([after('2026-09-20', 1), after('2026-09-20', 2), after('2026-09-19', 9), after('2026-09-21', 0)], [false, true, false, true]);
});

test('Lời nhắc của hồ sơ ngoại kiểm đếm theo ngày chạy mẫu và gộp vào mục của ngoại kiểm', () => {
  const row = (kind, event_date, lot_new = '') => ({ kind, event_date, lot_old: '', lot_new });
  const list = [row('repair', '2026-09-10'), row('calibration', '2026-09-05', 'CAL1'), row('reagent_lot', '2026-09-01', 'HC1'), row('repair', '2026-09-11')];
  const hints = events.instrumentEventHints({ date: '2026-09-10', eqaRun: true, runOrdinal: null }, list);
  assert.deepEqual(Object.keys(hints).sort(), ['instrument', 'reagent']);
  assert.equal(hints.instrument, 'Sửa chữa ngày 10/09/2026 (cùng ngày chạy mẫu ngoại kiểm).', 'sự kiện sau ngày chạy không nhắc');
  assert.equal(hints.reagent, 'Đổi lô hoá chất ngày 01/09/2026 (9 ngày trước khi chạy mẫu ngoại kiểm) · Lô HC1. Hiệu chuẩn ngày 05/09/2026 (5 ngày trước khi chạy mẫu ngoại kiểm) · Calibrator lô CAL1.');
});

test('Nội dung dài quá giới hạn bị báo lỗi, không tự cắt phần cuối', () => {
  const check = note => events.validateInstrumentEvent({ ...DRAFT, kind: 'repair', note }, '2026-09-10');
  assert.equal(check('a'.repeat(2000)).data.note.length, 2000);
  const long = check('a'.repeat(1995) + ' Đạt');
  assert.equal(check('a'.repeat(1995) + ' Đạt.').ok, true);
  assert.equal(long.ok, true);
  const over = check('a'.repeat(1998) + ' Đạt');
  assert.equal(over.ok, false);
  assert.equal(over.error.code, 'note-too-long');
  assert.match(over.error.message, /2\.000/);
});

test('Huỷ lần 1 không làm lần 2 thành lần 1: vạch, sổ và hồ sơ đếm như nhau cho mã nhập tay lẫn LIS', t => {
  for (const ids of [['LIS-1', 'LIS-2', 'LIS-3'], ['2026-09-20-1', '2026-09-20-2', '2026-09-20-3']]) {
    const db = openDatabase(':memory:');
    t.after(() => db.close());
    ensureUser(db, admin);
    const config = createConfigHandlers(db), entry = createEntryHandlers(db), book = createInstrumentEventHandlers(db);
    const instrumentId = must(config.saveInstrument({ data: { name: 'Máy A' } }, admin), 'máy').id;
    const testId = must(config.saveTest({ data: { name: 'Glucose', instrumentId } }, admin), 'xét nghiệm').id;
    const { lotIds } = makeOperationalQc(db, { testId, instrumentId, assignments: [1, 2].map(level => ({ level, lotNo: 'L' + level })) });
    lotIds.forEach((qcLotId, i) => must(config.saveTestLevel({ testId, data: { level: i + 1, mean: 100, sd: 2, qcLotId } }, admin), 'Mean/SD'));
    const add = (level, runId) => must(entry.addPoint({ data: { testId, level, date: '2026-09-20', runId, val: 100 } }, admin), 'điểm');
    const first = add(1, ids[0]);
    // Mức 2 không có lần 1: thứ tự vẫn lấy theo cả ngày của xét nghiệm.
    for (const runId of ids.slice(1)) { add(1, runId); add(2, runId); }
    must(entry.voidPoint({ data: { pointId: first.id, kind: 'data-entry', reason: 'Gõ nhầm kết quả của mẫu khác' } }, admin), 'huỷ');
    must(book.saveEvent({ data: { ...DRAFT, instrumentId, date: '2026-09-20', afterRun: 1 } }, admin), 'sự kiện');
    const [event] = book.listEvents({ testId });
    assert.deepEqual(ids.map(runId => runOrdinalInDay(db, testId, { date: '2026-09-20', runId })), [1, 2, 3]);
    for (const level of [1, 2]) {
      const shown = entry.queryPoints(testId, level).map(point => ({ date: point.date, runId: point.run_id }));
      assert.equal(shown.length, 2);
      assert.equal(events.eventSplitIndex(shown, event), 0, `${ids[0]} mức ${level}: cả lần 2 và lần 3 đều sau sự kiện`);
    }
  }
});
