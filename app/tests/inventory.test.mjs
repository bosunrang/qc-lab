import './helpers/renderer-imports.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createInventoryHandlers } = require('../../app-dist/main/ipc/inventory-handlers.js');
const { applySchema } = require('../../app-dist/main/db/schema.js');
const { ambiguousAmount, availableStock, catalogNames, itemNameKey, movementBalances, outgoingLots, selectedLotOnDay, stockLedger, stockAmount, daysLeft } = require('../../app-dist/main/domain/inventory.js');
const { affectedCountDrafts, countIssue } = require('../../app-dist/main/domain/inventory-count.js');
const { dumpAllTables, recordsLostByRestore, restoreAllTables, restoreAllTablesFromFile } = require('../../app-dist/main/db/table-io.js');
const { writeSafetySnapshot } = require('../../app-dist/main/db/sqlite-backup.js');

const admin = { userId:'admin', name:'Thủ kho', username:'admin', role:'admin', clientId:'master' };
const tech = { ...admin,userId:'ktv',role:'technician',clientId:'station' };
const viewer = { ...tech,role:'viewer' };
const product = { kind:'item', id:'', code:'001', name:'Vật tư A', category:'Chung', unit:'Hộp', sourceCode:'N',
  active:true, trackLot:true, trackExpiry:true, decimals:0 };
const row = (itemId, quantity, lot='0001', expiry='2099-12-31') => ({itemId, quantity:String(quantity), lot, expiry});
const voucher = (kind, lines, day='2025-01-02') => ({kind,lines,day,number:'',recipient:'',note:'Đã đối chiếu'});
function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  let copies = 0, seq = 0;
  const api = createInventoryHandlers(db, () => { copies++; return 'pre-inventory-test.sqlite'; });
  const data = () => api.read().data;
  const request = (draft) => ({ requestId:'request-'+(++seq),revision:data().revision,draft });
  const save = draft => {
    const r = api.save(request(draft),admin);
    assert.ok(r.ok,r.error?.message);
    return r.data;
  };
  const total = () => stockLedger(data(),'','2099-01-01').lots.map(l => l.end);
  return { db, api, data, request, save, total, copies:() => copies };
}

test('kho · kiểm ngày máy chủ khi ghi nhưng vẫn cho nhập bù và thử lại cùng lệnh', t => {
  const {data,save,api,request} = setup(t);
  const id = save(product);
  const cmd = request(voucher('in',[row(id,3)]));
  const stale = {...cmd,expectedToday:'2000-01-01'};
  assert.equal(api.post(stale,tech).error.code,'inventory.day');
  assert.equal(data().vouchers.length,0);
  const result = api.post({...cmd,expectedToday:data().today},tech);
  assert.ok(result.ok,result.error?.message);
  assert.deepEqual(api.post(stale,tech),result);
  assert.equal(data().vouchers[0].day,cmd.draft.day);
  assert.equal(data().vouchers.length,1);
});

test('kho · lưu lựa chọn riêng từng lô trong lần xuất đầu, giữ khi sửa và đặt lại sau khi đảo hết', t => {
  const { db, save, api, request, data } = setup(t);
  const { getShiftReminders } = require('../../app-dist/main/ipc/shift-reminders.js').createReminderHandlers(db);
  db.prepare("INSERT INTO users(id,username,name,role,active) VALUES ('admin','admin','Quản trị','admin',1)").run();
  const reminders = () => getShiftReminders(admin, assert.fail).filter(r => r.kind === 'comparison').map(r => r.lot);
  const id = save(product);
  save(voucher('in',[row(id,5,'A'), row(id,4,'B')]));
  const lot = () => data().lots.find(l => l.lot === 'A');
  const skip = { ...row(id,1,'A'), comparisonNotRequired:true };
  const issue = line => api.post(request(voucher('out',[line])),admin);
  const choices = () => db.prepare("SELECT detail FROM activity WHERE type='inventory.comparison' ORDER BY seq").all().map(r => r.detail);
  assert.equal(api.post(request(voucher('in',[skip])),admin).ok,false);
  assert.equal(issue({ ...skip, comparisonNotRequired:'true' }).ok,false);
  assert.equal(issue({ ...skip, quantity:'10' }).ok,false);
  assert.equal(lot().comparison_not_required,0);
  assert.deepEqual(choices(), []);
  const out = save(voucher('out',[skip]));
  assert.equal(lot().comparison_not_required,1);
  assert.equal(issue(skip).ok,false);
  assert.deepEqual(reminders(),[]);
  const next = save(voucher('out',[row(id,1,'A'),row(id,1,'B')]));
  assert.deepEqual(reminders(),['B']);
  const line = data().lines.find(l => l.voucher_id === out);
  const changed = save({kind:'editMovement',voucherId:out,lineId:line.id,day:'2025-01-02',note:'Sửa số lượng',line:row(id,2,'A')});
  assert.equal(lot().comparison_not_required,1);
  save({kind:'reverse',voucherId:changed,reason:'Trả hàng'});
  assert.equal(lot().comparison_not_required,1);
  save({kind:'reverse',voucherId:next,reason:'Trả hàng'});
  assert.equal(lot().comparison_not_required,0);
  assert.deepEqual(choices(), ['Không yêu cầu so sánh · Vật tư A · lô A', 'Đặt lại yêu cầu so sánh · Vật tư A · lô A']);
  save(voucher('out',[row(id,1,'A')]));
  assert.deepEqual(reminders(),['A']);
});

test('kho · kiểm tra lại quyền và hồ sơ vừa tạo trước khi lưu lựa chọn trên phiếu xuất', t => {
  const { db, api, save, request, data } = setup(t);
  db.prepare("INSERT INTO users(id,username,name,role,active,page_perms_json) VALUES ('ktv','ktv','KTV','technician',1,?)")
    .run('["inventory"]');
  const id = save(product);
  save(voucher('in', [row(id, 4)]));
  const lot = data().lots[0];
  const cmd = request(voucher('out', [{ ...row(id, 1), comparisonNotRequired: true }]));
  assert.match(api.post(cmd, tech).error.message, /quyền truy cập/);
  db.prepare("UPDATE users SET page_perms_json=? WHERE id='ktv'").run('["inventory","reagent"]');
  db.prepare("INSERT INTO reagent_tests(id,inventory_lot_id) VALUES ('draft',?)").run(lot.id);
  assert.match(api.post(cmd, tech).error.message, /đã có hồ sơ/);
  assert.equal(data().lots[0].comparison_not_required, 0);
  assert.equal(data().revision, cmd.revision);
  db.prepare("UPDATE reagent_tests SET extra_json=? WHERE id='draft'").run(JSON.stringify({ reagentReview:{ state:'cancelled' } }));
  const result = api.post(cmd, tech);
  assert.ok(result.ok, result.error?.message);
  assert.deepEqual(api.post(cmd, tech), result);
  assert.equal(data().lots[0].comparison_not_required, 1);
  assert.equal(data().vouchers.filter(v => v.kind === 'out').length, 1);
});

test('kho · nâng từ lược đồ 30 giữ nguyên lô và không tự miễn so sánh cho phiếu cũ', t => {
  const { db, save, data, total } = setup(t);
  const id = save(product);
  save(voucher('in',[row(id,3)]));
  save(voucher('out',[row(id,1)]));
  const before = data();
  db.exec("ALTER TABLE inventory_lots DROP COLUMN legacy_issue; ALTER TABLE inventory_lots DROP COLUMN comparison_not_required; UPDATE app_meta SET value='30' WHERE key='schemaVersion'");
  applySchema(db);
  before.lots[0].legacy_issue = 1;
  assert.deepEqual(data(),before);
  assert.deepEqual(total(),[2000]);
});

test('kho · quản trị rà soát lô cũ một lần, ghi lý do, không thay phiếu hoặc tự miễn lô cùng số', t => {
  const { db, save, data, api, request, total } = setup(t);
  db.exec("INSERT INTO users(id,username,name,role) VALUES ('admin','admin','Thủ kho','admin')");
  const { getShiftReminders } = require('../../app-dist/main/ipc/shift-reminders.js').createReminderHandlers(db);
  const reminders = () => getShiftReminders(admin, assert.fail).filter(r => r.kind === 'comparison').map(r => r.name);
  const a = save(product), b = save({...product, name:'Vật tư B',code:'002',sourceCode:'M'});
  save(voucher('in',[row(a,4),row(b,4)]));
  save(voucher('out',[row(a,1)]));
  db.exec("ALTER TABLE inventory_lots DROP COLUMN legacy_issue; UPDATE app_meta SET value='31' WHERE key='schemaVersion'");
  applySchema(db);
  save(voucher('out',[row(b,1)]));
  applySchema(db);
  const before = data();
  const id = item => before.lots.find(l => l.item_id === item).id;
  const draft = {kind:'exemptLegacyLot',lotId:id(a),reason:'Vật tư tiêu hao'};
  const cmd = request(draft);
  assert.deepEqual(reminders().sort(),['Vật tư A','Vật tư B']);
  assert.equal(api.save(cmd,tech).ok,false);
  assert.equal(api.post(cmd,admin).ok,false);
  assert.equal(api.save(request({...draft,reason:'   '}),admin).ok,false);
  assert.equal(api.save(request({...draft,lotId:id(b)}),admin).ok,false);
  assert.equal(api.save({...cmd,revision:cmd.revision-1},admin).ok,false);
  db.prepare("INSERT INTO reagent_tests(id,inventory_lot_id) VALUES ('draft',?)").run(id(a));
  assert.match(api.save(cmd,admin).error.message,/đã có hồ sơ/);
  db.prepare("UPDATE reagent_tests SET extra_json=? WHERE id='draft'").run(JSON.stringify({reagentReview:{state:'cancelled'}}));
  const result = api.save(cmd,admin);
  assert.ok(result.ok,result.error?.message);
  assert.deepEqual(api.save(cmd,admin),result);
  assert.equal(api.save(request(draft),admin).ok,false);
  const after = data();
  assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.lines,before.lines);
  assert.deepEqual(after.vouchers,before.vouchers);
  assert.deepEqual(total(),[3000,3000]);
  assert.deepEqual(reminders(),['Vật tư B']);
  const log = db.prepare("SELECT detail FROM activity WHERE type='inventory.comparison'").all();
  assert.equal(log.length,1);
  assert.match(log[0].detail,/Vật tư A · lô 0001.*Vật tư tiêu hao/);
});

test('kho · lô cũ hết tồn hoặc đã đảo hết lần xuất không được miễn hồi tố', t => {
  const { db, save, api, data, request } = setup(t);
  db.exec("INSERT INTO users(id,username,name,role) VALUES ('admin','admin','Thủ kho','admin')");
  const id = save(product);
  save(voucher('in',[row(id,2)]));
  const out = save(voucher('out',[row(id,2)]));
  db.exec("UPDATE app_meta SET value='31' WHERE key='schemaVersion'");
  applySchema(db);
  const draft = {kind:'exemptLegacyLot',lotId:data().lots[0].id,reason:'Vật tư tiêu hao'};
  assert.match(api.save(request(draft),admin).error.message,/hết tồn/);
  save({kind:'reverse',voucherId:out,reason:'Trả hàng'});
  save(voucher('out',[row(id,1)],data().today));
  assert.equal(data().lots[0].legacy_issue,0);
  assert.equal(api.save(request(draft),admin).ok,false);
});

test('nhắc kho theo mã lô, cộng tồn còn hạn theo mặt hàng, bỏ lần xuất đã đảo và tôn trọng quyền', t => {
  const { db, save } = setup(t);
  const { createReminderHandlers } = require('../../app-dist/main/ipc/shift-reminders.js');
  const { saveReminderOption, getShiftReminders } = createReminderHandlers(db);
  db.prepare("INSERT INTO users(id,username,name,role,active) VALUES ('admin','admin','Quản trị','admin',1)").run();
  const id = save(product);
  const settings = (value, expectedValue='') => ({data:{id,kind:'minimum',value,expectedValue}});
  assert.equal(saveReminderOption(settings('5'),tech).error.code,'forbidden');
  assert.equal(saveReminderOption(settings('3.5'),admin).ok,false);
  assert.equal(saveReminderOption(settings('5'),admin).data,'5');
  assert.equal(saveReminderOption(settings('6'),admin).ok,false);
  const list = () => getShiftReminders(admin, assert.fail);
  const near = new Date(Date.now()+10*86400000).toISOString().slice(0,10);
  assert.equal(list()[0].amount,0);
  save(voucher('in',[row(id,3,'A',near),row(id,2,'B'),row(id,9,'C','2025-01-05')]));
  assert.deepEqual(list().map(r => r.kind), ['expiry','expiry']);
  const out = save(voucher('out',[row(id,1,'A',near)]));
  assert.equal(list().find(r => r.kind === 'comparison').lot,'A');
  assert.equal(list().find(r => r.kind === 'minimum').amount,4);
  save({kind:'reverse',voucherId:out,reason:'Hoàn lại hàng'});
  assert.deepEqual(list().map(r => r.kind), ['expiry','expiry']);
  assert.equal(saveReminderOption(settings('','5'),admin).ok,true);
  db.prepare("UPDATE users SET role='technician',page_perms_json=? WHERE id='admin'").run('["dash"]');
  assert.deepEqual(list(),[]);
});

test('nhắc so sánh giữ cả khi lô đã xuất hết hoặc hết hạn, dừng khi có hồ sơ, miễn hoặc đã đảo phiếu', t => {
  const { db, save, api, data, request, total } = setup(t);
  const { getShiftReminders } = require('../../app-dist/main/ipc/shift-reminders.js').createReminderHandlers(db);
  db.prepare("INSERT INTO users(id,username,name,role,active) VALUES ('admin','admin','Quản trị','admin',1)").run();
  const kinds = () => getShiftReminders(admin, assert.fail).map(r => r.kind + ':' + r.lot);
  const id = save(product);
  save(voucher('in',[row(id,10,'A')]));
  assert.deepEqual(kinds(), [], 'chưa xuất thì không nhắc');
  save(voucher('out',[row(id,4,'A')]));
  assert.deepEqual(kinds(), ['comparison:A']);
  assert.equal(api.post(request(voucher('out',[row(id,7,'A')])),admin).ok, false);
  const last = save(voucher('out',[row(id,6,'A')]));
  assert.deepEqual(total(), [0]);
  assert.deepEqual(kinds(), ['comparison:A'], 'xuất hết vẫn nhắc');

  const lot = data().lots[0].id;
  const review = state => db.prepare("UPDATE reagent_tests SET extra_json=? WHERE id='r'").run(state ? JSON.stringify({reagentReview:{state}}) : '{}');
  db.prepare("INSERT INTO reagent_tests(id,inventory_lot_id) VALUES ('r',?)").run(lot);
  assert.deepEqual(kinds(), []);
  review('cancelled');
  assert.deepEqual(kinds(), ['comparison:A'], 'huỷ hồ sơ thì nhắc lại');
  review('closed');
  assert.deepEqual(kinds(), []);
  review('cancelled');
  db.prepare('UPDATE inventory_lots SET legacy_issue=1').run();
  assert.deepEqual(kinds(), [], 'lô xuất từ trước nâng cấp đã hết tồn không tự hiện lại');
  save({kind:'reverse',voucherId:last,reason:'Trả hàng'});
  assert.deepEqual(kinds(), ['comparison:A'], 'còn tồn thì vẫn nhắc như trước');
  db.prepare('UPDATE inventory_lots SET legacy_issue=0,comparison_not_required=1').run();
  assert.deepEqual(kinds(), []);
  db.prepare("UPDATE inventory_lots SET comparison_not_required=0,expiry='2025-01-05'").run();
  assert.deepEqual(kinds().sort(), ['comparison:A','expiry:A'], 'lô hết hạn đã dùng vẫn cần căn cứ');
});

test('nhắc kho · mốc chung áp dụng cho hàng mới, mốc riêng được ưu tiên và giữ nguyên', t => {
  const { db, save } = setup(t);
  const { createReminderHandlers } = require('../../app-dist/main/ipc/shift-reminders.js');
  const { saveReminderOption, getReminderOptions, getShiftReminders } = createReminderHandlers(db);
  db.prepare("INSERT INTO users(id,username,name,role,active) VALUES ('admin','admin','Quản trị','admin',1)").run();
  const a = save(product);
  const put = (id, value, expectedValue='', actor=admin) =>
    saveReminderOption({data:{id,kind:'minimum',value,expectedValue}},actor);
  const minima = () => getShiftReminders(admin,assert.fail).filter(r => r.kind === 'minimum')
    .map(r => [r.id,r.minimum,r.unit]);
  const all = getReminderOptions(admin).filter(r => r.kind === 'minimum')[0];
  assert.equal(all.name,'Tất cả mặt hàng');
  assert.equal(put(all.id,'4','',tech).error.code,'forbidden');
  assert.equal(put(all.id,'1.5').ok,false);
  assert.equal(saveReminderOption({data:{...all,kind:'maintenance',value:'2028-01-01',expectedValue:''}},admin).ok,false);
  assert.ok(put(a,'2').ok);
  assert.ok(put(all.id,'4').ok);
  assert.equal(put(all.id,'8').ok,false);
  assert.equal(getReminderOptions(admin).find(r => r.id === all.id).value,'4');
  const b = save({...product,code:'002',name:'Vật tư B',unit:'Chai'});
  assert.deepEqual(minima(),[[a,2,'Hộp'],[b,4,'Chai']]);
  save(voucher('in',[row(a,2),row(b,3)]));
  assert.deepEqual(minima(),[[b,4,'Chai']]);
  assert.ok(put(all.id,'','4').ok);
  assert.deepEqual(minima(),[]);
  assert.equal(getReminderOptions(admin).find(r => r.id === a).value,'2');
  assert.ok(put(all.id,'3').ok);
  assert.ok(put(a,'','2').ok);
  assert.deepEqual(minima(),[[a,3,'Hộp']]);
});

test('kho · Lô mới theo từng mặt hàng và số lô, chỉ ở dòng xuất sử dụng đầu tiên', t => {
  const { data, save } = setup(t);
  const a = save(product);
  const b = save({...product,name:'Vật tư B',code:'002'});
  const c = save({...product,name:'Vật tư C',code:'003',trackLot:false,trackExpiry:false});
  save(voucher('in',[row(a,8),row(a,4,'0002'),row(b,3),row(c,4,'','')]));
  save(voucher('dispose',[row(a,1)]));
  const first = save(voucher('out',[row(a,1),row(a,1),row(b,1),row(c,1,'','')]));
  const next = save(voucher('out',[row(a,1),row(a,1,'0002'),row(b,1)]));
  const snapshot = data();
  const marked = snapshot.lines.filter(l => l.is_first_out);
  assert.equal(marked.length,3);
  assert.deepEqual(marked.filter(l => l.voucher_id === first).map(l => l.position),[1,3]);
  assert.deepEqual(marked.filter(l => l.voucher_id === next).map(l => l.position),[2]);
  assert.equal(snapshot.vouchers.find(v => v.id === first).note,'Đã đối chiếu');
});

test('kho · Lô mới theo ngày nghiệp vụ, giữ thứ tự khi sửa và chuyển sang lần xuất kế nếu xoá hoặc đảo', t => {
  const { data, save, api } = setup(t);
  const a = save(product);
  save(voucher('in',Array.from({length:200},() => row(a,1))));
  const issue = day => save(voucher('out',[row(a,1)],day));
  const lineId = id => data().lines.find(l => l.voucher_id === id).id;
  const marked = snapshot => snapshot.lines.filter(l => l.is_first_out).map(l => l.voucher_id);
  const later = issue('2025-01-04');
  const first = issue('2025-01-03');
  const second = issue('2025-01-03');
  const page = from => api.read({from,to:'2025-01-04',kind:'out',page:1}).data;
  assert.deepEqual(marked(data()),[first]);
  assert.deepEqual(marked(page('2025-01-04')),[]);
  const revise = (id,n) => save({kind:'editMovement',voucherId:id,lineId:lineId(id),day:'2025-01-03',line:row(a,n),note:'Giao ca'});
  const edited = revise(revise(first,2),3);
  assert.deepEqual(marked(page('')),[edited]);
  save({kind:'deleteMovement',voucherId:edited,lineId:lineId(edited)});
  assert.deepEqual(marked(data()),[second]);
  save({kind:'reverse',voucherId:second,reason:'Trả lại'});
  assert.deepEqual(marked(page('')),[later]);
  assert.deepEqual(marked(data()),[later]);
});

test('kho · phân trang SQLite khớp sổ đầy đủ sau đổi ngày, sửa nhiều lần, đảo và xoá phiếu', t => {
  const {db,data,save,api,total} = setup(t);
  const item = save(product);
  const submit = (kind,n,day) => save(voucher(kind,[row(item,n)],day));
  const first = submit('in',6);
  const second = submit('in',2);
  const getLine = id => db.prepare('SELECT id FROM inventory_lines WHERE voucher_id=?').get(id).id;
  for (let n=0;n<207;n++) submit(n%2 ? 'out' : 'in',n%2 ? 1 : 2,'2025-01-03');
  const revise = (id,n) => save({kind:'editMovement',voucherId:id,lineId:getLine(id),day:'2025-01-04',line:row(item,n),note:'Giao ca'});
  const latest = revise(revise(first,5),4);
  save({kind:'deleteMovement',voucherId:second,lineId:getLine(second)});
  const reversed = submit('out',1,'2025-01-04');
  save({kind:'reverse',voucherId:reversed,reason:'Đã nhận lại'});
  const all = data();
  const ledger = stockLedger(all,'',all.today);
  const ids = new Set(all.vouchers.map(v => v.reverse_of));
  for (const kind of ['','in','out']) {
    const expected = ledger.movements.filter(e => !kind || e.voucher.kind === kind)
      .sort((a,b) => b.voucher.day.localeCompare(a.voucher.day) || b.voucher.seq-a.voucher.seq || a.line.position-b.line.position);
    const collected = [];
    for (let page=1;page<=Math.ceil(expected.length/50);page++) {
      const result = api.read({from:'',to:all.today,kind,page});
      assert.ok(result.ok,result.error?.message);
      const part = result.data;
      assert.deepEqual(part.journal,{page,total:expected.length,active:expected.filter(e => !ids.has(e.voucher.id)).length});
      assert.throws(() => stockLedger(part,'',all.today),/đủ lịch sử/);
      assert.ok(part.lines.length <= 50);
      collected.push(...part.lines.map(line => line.id));
    }
    assert.deepEqual(collected,expected.map(e => e.line.id));
  }
  const query = {from:'2025-01-04',to:'2025-01-04',kind:'in',page:200};
  const part = api.read(query).data;
  assert.equal(part.journal.page,1);
  assert.equal(part.lines.length,1);
  assert.equal(part.lines[0].voucher_id,latest);
  assert.ok(part.vouchers.some(v => v.id === first),'giữ phiếu tạo ban đầu ở ngoài kỳ');
  assert.equal(api.read({...query,kind:'khác'}).ok,false);
  assert.equal(api.read({...query,page:-1}).ok,false);
  assert.equal(api.read({...query,to:'2025-01-01'}).ok,false);
  const balance = total()[0];
  submit('out',balance/1000,all.today);
  assert.deepEqual(total(),[0]);
  assert.throws(() => submit('out',1,all.today),/không đủ tồn/);
  assert.deepEqual(total(),[0]);
});

test('kho · giữ quyền tài khoản cũ, chặn ghi ngoài vai trò và lệnh quản trị ở cổng nhập liệu', t => {
  const {db,api,request} = setup(t);
  db.exec("UPDATE app_meta SET value='19' WHERE key='schemaVersion'; INSERT INTO users(id,username,role) VALUES('t','t','technician')");
  applySchema(db);
  assert.ok(!JSON.parse(db.prepare("SELECT page_perms_json FROM users WHERE id='t'").get().page_perms_json).includes('inventory'));
  assert.equal(api.save(request(product),tech).error.code,'forbidden');
  assert.equal(api.post(request(product),admin).ok,false);
  assert.equal(api.post(request(voucher('out',[])),viewer).error.code,'forbidden');
});

test('kho · chỉ quản trị được xoá mặt hàng chưa có phiếu, xoá cả tên cũ và ghi nhật ký một lần', t => {
  const {db,api,data,save,request} = setup(t);
  const id = save(product);
  const draft = {kind:'deleteItem',id};
  const stale = request(draft);
  save({...product,id,name:'Mặt hàng đổi tên'});
  assert.equal(api.save(stale,admin).ok,false);
  assert.equal(api.save(request({...draft,id:'  '}),admin).ok,false);
  const input = request(draft);
  assert.equal(api.save(input,tech).error.code,'forbidden');
  assert.equal(api.post(input,admin).ok,false);
  assert.equal(data().aliases.length,1);
  const result = api.save(input,admin);
  assert.ok(result.ok,result.error?.message);
  assert.deepEqual(api.save(input,admin),result);
  assert.equal(data().revision,input.revision+1);
  assert.equal(data().items.length,0);
  assert.equal(data().aliases.length,0);
  assert.equal(api.save(request(draft),admin).ok,false);
  const log = db.prepare("SELECT detail FROM activity WHERE type='inventory.deleteItem' AND target=?").all(id);
  assert.equal(log.length,1);
  assert.match(log[0].detail,/Mặt hàng đổi tên/);
  save(product);
});

test('kho · chặn xoá mặt hàng từng có giao dịch dù không theo dõi lô và đã xuất hết', t => {
  const {data,save,total} = setup(t);
  const id = save({...product,trackLot:false,trackExpiry:false});
  const lines = [row(id,1,'','')];
  save(voucher('in',lines));
  save(voucher('out',lines));
  assert.deepEqual(total(),[0]);
  const before = data();
  assert.throws(() => save({kind:'deleteItem',id}),/đã phát sinh giao dịch/);
  assert.deepEqual(data(),before);
});

test('kho · lỗi nhật ký khi xoá giữ nguyên mặt hàng và tên đối chiếu', t => {
  const {db,data,save} = setup(t);
  const id = save(product);
  save({...product,id,name:'Mặt hàng đổi tên'});
  const before = data();
  db.exec("CREATE TRIGGER bad_audit BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'audit'); END");
  assert.throws(() => save({kind:'deleteItem',id}));
  assert.deepEqual(data(),before);
});

test('kho · tự cấp mã duy nhất, bỏ qua mã cũ và giữ nguyên mã khi đổi thông tin', t => {
  const { save, data } = setup(t);
  save({ ...product,code:'vt-00001' });
  const draft = { ...product,code:undefined,name:'Vật tư B',sourceCode:'00025' };
  const id = save(draft);
  save({ ...draft,code:'',name:'Vật tư C',sourceCode:'' });
  const current = () => data().items.find(i => i.id === id);
  assert.equal(current().code,'VT-00002');
  assert.equal(current().source_code,'00025');
  assert.equal(data().items.find(i => i.name === 'Vật tư C').code,'VT-00003');
  save({ ...draft,id,name:'Vật tư đổi tên',sourceCode:'00701',decimals:2,active:false });
  assert.equal(current().code,'VT-00002');
  assert.equal(current().source_code,'00701');
  assert.equal(current().decimals,2);
  assert.equal(current().active,0);
});

test('kho · nâng cấp danh mục giữ ĐVT và lưu đơn vị cung cấp riêng cả khi đã nhập kho', t => {
  const { db, data, save } = setup(t);
  const id = save(product);
  db.exec("ALTER TABLE inventory_items DROP COLUMN supplier; UPDATE app_meta SET value='20' WHERE key='schemaVersion'");
  applySchema(db);
  assert.equal(data().items[0].unit, 'Hộp');
  assert.equal(data().items[0].supplier, '');
  save(voucher('in',[row(id,1)]));
  save({...product,id,supplier:'  Nhà cung cấp A  '});
  save({...product,id,name:'Tên mới'});
  assert.equal(data().items[0].supplier, 'Nhà cung cấp A');
  assert.equal(data().items[0].unit, 'Hộp');
  assert.throws(() => save({...product,id,supplier:'X'.repeat(251)}), /Đơn vị cung cấp/);
  save({...product,id,supplier:''});
  assert.equal(data().items[0].supplier, '');
});

test('kho · tạo và sửa phiếu nhập cùng kiểm hạn, lỗi không để lại lô hay phiếu huỷ', t => {
  const {api,request,save,data} = setup(t);
  const item = save(product);
  const before = data();
  const expired = row(item,1,'B','2025-01-01');
  const create = api.post(request(voucher('in',[row(item,2,'A'),expired])),tech);
  assert.equal(create.error.code,'inventory.expiry');
  assert.match(create.error.message,/Dòng 2/);
  assert.deepEqual(data(),before);

  const voucherId = save(voucher('in',[row(item,1,'B','2025-01-02')]));
  const recorded = data();
  const edit = api.save(request({kind:'editMovement',voucherId,lineId:recorded.lines[0].id,
    day:'2025-01-03',note:'',line:row(item,1,'B','2025-01-02')}),admin);
  assert.equal(edit.error.code,'inventory.expiry');
  assert.deepEqual(data(),recorded);
});

test('kho · trả mã đúng ô cho danh mục, dòng phiếu và sổ sử dụng', t => {
  const {api,request,save,data} = setup(t);
  const item = save(product);
  save(voucher('in',[row(item,2)]));
  const out = save(voucher('out',[row(item,1)]));
  const before = data();
  const usage = {kind:'usage',id:'',lineId:before.lines.find(l => l.voucher_id === out).id,quantity:'1',
    opened:'2025-01-03',ended:'',operator:'An',result:'',evidence:'',note:''};
  for (const [draft,field] of [
    [{...product,name:' '},'name'],[{...product,unit:''},'unit'],[{...product,code:'002'},'name'],
    [voucher('in',[row(item,'x')]),'quantity'],[voucher('in',[row(item,'1,5')]),'quantity'],
    [voucher('in',[row(item,1,'')]),'lot'],[{...usage,operator:''},'operator'],
    [{...usage,quantity:'2'},'quantity'],[{...usage,opened:'2025-01-01'},'opened'],
    [{...usage,ended:'2025-01-02'},'ended'],[{...usage,result:'Đạt'},'evidence'],
  ]) assert.equal(api.save(request(draft),admin).error.code,'inventory.' + field);
  assert.deepEqual(data(),before);
});

test('kho · giữ mã và lô có số 0 đầu, tách mặt hàng, kiểm số lẻ và hạn', t => {
  const {save,data,total} = setup(t);
  const a = save(product);
  const b = save({...product,name:'Vật tư B',code:'002',decimals:2});
  const c = save({...product,name:'Vật tư C',code:'003',trackLot:false,trackExpiry:false});
  assert.throws(() => save(voucher('in',[row(a,1,'0001','')])));
  save(voucher('in',[row(a,7),row(b,'1,25'),row(c,8,'','')]));
  assert.deepEqual(total(),[7000,1250,8000]);
  assert.equal(data().lots[0].lot,'0001');
  assert.throws(() => save(voucher('in',[row(a,1,'0001','2099-11-30')])),/2099-12-31/);
  assert.throws(() => save(voucher('out',[row(b,0.011)])));
  assert.throws(() => stockAmount('0',3));
  save({...product,id:a,name:'Vật tư đổi tên'});
  assert.equal(data().aliases[0].name,product.name);
  assert.ok(data().lines.some(l => l.item_name === product.name));
  assert.throws(() => save({...product,id:a,unit:'Chai'}));
  save(voucher('in',[row(a,1,'cũ','2025-01-20')]));
  assert.throws(() => save(voucher('out',[row(a,1,'cũ','2025-01-20')],'2025-01-21')),/hết hạn/);
  for (const days of [-1,0,30,31,90,91]) {
    const end = new Date(Date.parse('2026-01-01') + days*86400000).toISOString().slice(0,10);
    assert.equal(daysLeft(end,'2026-01-01'),days);
    const lot = { end:1234, item:{ active:1,track_expiry:1 }, expiry:end };
    assert.equal(availableStock(lot,'2026-01-01'),days < 0 ? 0 : 1234);
    assert.equal(availableStock({...lot,expiry:''},'2026-01-01'),0);
  }
});

test('kho · xuất bù và sửa phiếu kiểm hạn theo ngày giao dịch, kể cả ngày cuối', t => {
  const {save,data,total} = setup(t);
  const item = save(product);
  const line = n => row(item,n,'001','2025-12-12');
  save(voucher('in',[line(7)],'2025-12-09'));
  const issue = save(voucher('out',[line(2)],'2025-12-10'));
  const edit = {kind:'editMovement',voucherId:issue,lineId:data().lines.find(l => l.voucher_id===issue).id,
    day:'2025-12-10',line:line(3),note:'Sửa số lượng'};
  assert.throws(() => save({...edit,day:'2025-12-13'}),/hết hạn/);
  save(edit);
  save(voucher('out',[line(1)],'2025-12-12'));
  assert.throws(() => save(voucher('out',[line(1)],data().today)),/hết hạn/);
  assert.deepEqual(total(),[3000]);
});

test('kho · xuất huỷ lô hết hạn tách khỏi xuất sử dụng, cần lý do, theo mốc kiểm kê và huỷ phiếu tại ngày gốc', t => {
  const {db,api,request,save,data,total} = setup(t);
  const item = save(product);
  const line = n => row(item,n,'H1','2025-03-31');
  save(voucher('in',[line(6)],'2025-01-02'));
  save(voucher('out',[line(1)],'2025-02-01'));
  const dispose = (n,day,note='Hết hạn') => ({...voucher('dispose',[line(n)],day),note});
  // Hàng đã hết hạn không xuất sử dụng được nhưng vẫn huỷ được.
  assert.throws(() => save(voucher('out',[line(1)],'2025-04-02')),/hết hạn/);
  assert.throws(() => save(dispose(1,'2025-04-02','')),/lý do huỷ/);
  assert.equal(api.post(request(dispose(1,'2025-04-02')),tech).ok,false);
  assert.throws(() => save(dispose(6,'2025-04-02')),/không đủ tồn/);
  assert.throws(() => save({...dispose(1,'2025-04-02'),lines:[row(item,1,'KHÔNG CÓ','2025-03-31')]}),/Không có lô/);
  // Hàng ngừng dùng vẫn được huỷ phần tồn còn lại.
  save({...product,id:item,active:false});
  const first = save(dispose(2,'2025-04-02'));
  const ledger = stockLedger(data(),'2025-04-01','2025-04-30').lots[0];
  assert.deepEqual([ledger.start,ledger.incoming,ledger.outgoing,ledger.disposed,ledger.adjustment,ledger.end],[5000,0,0,2000,0,3000]);
  assert.equal(data().vouchers.find(v => v.id===first).number.slice(0,3),'XH-');
  // Mốc kiểm kê khoá cả lập mới lẫn huỷ phiếu xuất huỷ trước ngày chốt.
  save(voucher('count',[line(3)],'2025-04-05'));
  assert.throws(() => save(dispose(1,'2025-04-04')),/chốt kiểm kê/);
  const cancel = voucherId => save({kind:'reverse',voucherId,reason:'Ghi nhầm lô'});
  assert.throws(() => cancel(first),/chốt kiểm kê/);
  const second = save(dispose(1,'2025-04-06'));
  assert.deepEqual(total(),[2000]);
  assert.equal(api.save(request({kind:'reverse',voucherId:second,reason:'Sai'}),tech).ok,false);
  cancel(second);
  assert.deepEqual(total(),[3000]);
  // Phiếu huỷ bỏ lượng huỷ từ ngày gốc, không ghi nhập giả vào hôm nay.
  const after = stockLedger(data(),'2025-04-06',data().today).lots[0];
  assert.deepEqual([after.disposed,after.adjustment],[0,0]);
  assert.throws(() => cancel(second),/không hợp lệ/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM activity WHERE type='inventory.cancelDispose'").get().n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM activity WHERE type='inventory.dispose'").get().n,2);
  const page = api.read({from:'',to:data().today,kind:'dispose',page:1});
  assert.ok(page.ok,page.error?.message);
});

test('kho · nháp không trừ tồn, phân quyền, không coi ô trống là 0, chốt và huỷ có lý do', t => {
  const {db,save,api,request,data,total} = setup(t);
  const item = save(product);
  const receipt = save(voucher('in',[row(item,10)]));
  const line = data().lines.find(l => l.voucher_id===receipt);
  const draft = {kind:'countDraft',id:'',day:data().today,rows:[{lotId:line.lot_id,quantity:'',note:''}]};
  assert.equal(api.post(request(draft),viewer).ok,false);
  const first = api.post(request(draft),tech);
  assert.ok(first.ok,first.error?.message);
  const id = first.data;
  assert.equal(data().counts[0].rows[0].actual,null);
  const close = {kind:'closeCount',id};
  assert.throws(() => save(close),/Chưa nhập/);
  const zero = {...draft,id,rows:[{...draft.rows[0],quantity:'0'}]};
  save(zero);
  assert.throws(() => save(close),/giải trình/);
  zero.rows[0].note='Hư hỏng';
  save(zero);
  assert.deepEqual(total(),[10000]);
  const cmd = request(close);
  assert.equal(api.post(cmd,tech).ok,false);
  assert.equal(api.save(cmd,tech).ok,false);
  const done = api.save(cmd,admin);
  assert.ok(done.ok,done.error?.message);
  assert.deepEqual(api.save(cmd,admin),done);
  assert.deepEqual(total(),[0]);
  assert.throws(() => save(close),/chốt/);
  assert.throws(() => save(zero),/nháp/);
  assert.throws(() => save(voucher('in',[row(item,1)],data().today)),/chốt kiểm kê/);
  assert.throws(() => save({kind:'deleteMovement',voucherId:receipt,lineId:line.id}),/chốt kiểm kê/);
  const cancel = {kind:'reverse',voucherId:done.data,reason:'Đếm lại'};
  assert.throws(() => save({...cancel,reason:''}),/lý do/);
  assert.equal(api.save(request(cancel),tech).ok,false);
  const backup = dumpAllTables(db);
  save(cancel);
  assert.deepEqual(total(),[10000]);
  assert.throws(() => save(cancel),/không hợp lệ/);
  save(voucher('in',[row(item,1)],data().today));
  const restored = openDatabase(':memory:');
  t.after(() => restored.close());
  restoreAllTables(restored,backup);
  const snapshot = createInventoryHandlers(restored).read().data;
  assert.deepEqual(snapshot.counts,data().counts);
  assert.equal(stockLedger(snapshot,'',snapshot.today).lots[0].end,0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM activity WHERE type='inventory.cancelCount'").get().n,1);
});

test('kho · kiểm kê cố định số thực đếm của riêng từng lô và chặn thay đổi qua cả hai phía khi sửa', t => {
  const {save,data} = setup(t);
  const item = save(product);
  const incoming = (qty,day,lot) => save(voucher('in',[row(item,qty,lot)],day));
  incoming(10,'2025-01-01');
  const id = incoming(4,'2025-01-02');
  save(voucher('out',[row(item,3)],'2025-01-03'));
  const first = save(voucher('count',[row(item,9)],'2025-01-04'));
  assert.equal(data().counts[0].rows[0].actual,9000);
  const change = (voucherId,day,lot) => save({kind:'editMovement',voucherId,
    lineId:data().lines.find(l => l.voucher_id===voucherId).id,day,line:row(item,6,lot),note:''});
  assert.throws(() => change(id,'2025-01-02'),/chốt kiểm kê/);
  assert.throws(() => change(id,'2025-01-06','B'),/chốt kiểm kê/);
  assert.throws(() => incoming(2,'2025-01-04'),/chốt kiểm kê/);
  const b = incoming(2,'2025-01-02','B');
  assert.throws(() => change(b,'2025-01-03'),/chốt kiểm kê/);
  assert.equal(stockLedger(data(),'','2025-01-04').lots.find(l => l.lot==='0001').end,9000);
  incoming(1,'2025-01-05');
  const second = save(voucher('count',[row(item,10)],'2025-01-06'));
  const undo = voucherId => save({kind:'reverse',voucherId,reason:'Sai phiếu'});
  assert.match(countIssue(data(),data().counts.find(c => c.voucher_id===first)),/mới hơn/);
  assert.throws(() => undo(first),/mới hơn/);
  undo(second);
  assert.equal(countIssue(data(),data().counts.find(c => c.voucher_id===first)),'');
  assert.throws(() => incoming(1,'2025-01-04'),/chốt kiểm kê/);
  undo(first);
  change(id,'2025-01-02');
});

test('kho · giữ dữ liệu kiểm kê cũ khi nâng cấp và không huỷ chốt nếu gây âm tồn', t => {
  const {db,save,data,total} = setup(t);
  const id = save(product);
  save(voucher('in',[row(id,2)]));
  const count = save(voucher('count',[row(id,7)],'2025-01-03'));
  const expected = data().counts[0];
  db.exec("DROP TABLE inventory_counts; UPDATE app_meta SET value='23' WHERE key='schemaVersion'");
  applySchema(db);
  assert.deepEqual(data().counts[0],expected);
  save(voucher('out',[row(id,5)],'2025-01-04'));
  assert.match(countIssue(data(),expected),/không đủ tồn/);
  assert.throws(() => save({kind:'reverse',voucherId:count,reason:'Nhập sai'}),/không đủ tồn/);
  assert.throws(() => save(voucher('out',[row(id,1)],'2025-01-03')),/chốt kiểm kê/);
  assert.equal(data().vouchers.length,3);
  assert.deepEqual(total(),[2000]);
});

test('kho · nháp nhiều lô giữ số lẻ, chặn trùng lô, lỗi nhật ký không để lại phiếu chốt', t => {
  const {db,api,request,save,data,total} = setup(t);
  const id = save({...product,decimals:2});
  save(voucher('in',[row(id,2),row(id,3,'0002')]));
  const rows = data().lots.map(l => ({lotId:l.id,quantity:'1,23',note:'Kiểm đếm'}));
  const draft = {kind:'countDraft',id:'',day:data().today,rows};
  assert.throws(() => save({...draft,rows:[rows[0],rows[0]]}),/lặp/);
  assert.throws(() => save({...draft,rows:[{...rows[0],quantity:'1,234'}]}),/thập phân/);
  const saved = save(draft);
  const command = request({kind:'closeCount',id:saved});
  db.exec("CREATE TRIGGER count_audit BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'audit'); END");
  assert.equal(api.save(command,admin).ok,false);
  assert.equal(data().counts[0].voucher_id,null);
  assert.deepEqual(total(),[2000,3000]);
  db.exec('DROP TRIGGER count_audit');
  assert.ok(api.save(command,admin).ok);
  assert.deepEqual(total(),[1230,1230]);
});

test('kho · từ chối chốt nháp lệch tồn sổ và hoàn tác nếu điều chỉnh làm âm tồn về sau', t => {
  const {save,data,total} = setup(t);
  const item = save(product);
  save(voucher('in',[row(item,10)]));
  const draft = {kind:'countDraft',id:'',day:'2025-01-04',rows:[{lotId:data().lots[0].id,quantity:'1',note:'Lệch'}]};
  const id = save(draft);
  save(voucher('in',[row(item,2)],'2025-01-03'));
  assert.match(countIssue(data(),data().counts[0]),/đã thay đổi/);
  assert.throws(() => save({kind:'closeCount',id}),/đã thay đổi/);
  save({...draft,id});
  assert.equal(countIssue(data(),data().counts[0]),'');
  save(voucher('out',[row(item,5)],'2025-01-05'));
  save(voucher('in',[row(item,5)],'2025-01-05'));
  assert.match(countIssue(data(),data().counts[0]),/không đủ tồn/);
  assert.throws(() => save({kind:'closeCount',id}),/không đủ tồn/);
  assert.equal(data().counts[0].voucher_id,null);
  assert.deepEqual(total(),[12000]);
});

test('kho · giữ ngày kiểm kê và từ chối sửa hoặc chốt phiên bản nháp đã cũ', t => {
  const {api,save,request,data,total} = setup(t);
  const item = save(product);
  save(voucher('in',[row(item,6)]));
  const line = {lotId:data().lots[0].id,quantity:'6',note:''};
  const draft = {kind:'countDraft',id:'',day:'2025-01-03',rows:[line]};
  const id = save(draft);
  const oldEdit = request({...draft,id});
  const oldClose = request({kind:'closeCount',id});
  assert.equal(data().counts[0].row_version,1);
  assert.throws(() => save({...draft,id,day:'2025-01-04'}),/đổi ngày/);
  save({...draft,id,rows:[{...line,quantity:'4',note:'Hỏng'}]});
  assert.equal(data().counts[0].row_version,2);
  assert.match(api.post(oldEdit,tech).error.message,/vừa thay đổi/);
  assert.match(api.save(oldClose,admin).error.message,/vừa thay đổi/);
  assert.deepEqual(total(),[6000]);
  save({kind:'closeCount',id});
  assert.deepEqual(total(),[4000]);
});

test('kho · đối chiếu lại từng dòng đã lưu khi chốt, kể cả sau khi khôi phục dữ liệu', t => {
  const {db,save,data,total} = setup(t);
  const item = save(product);
  save(voucher('in',[row(item,6)]));
  const id = save({kind:'countDraft',id:'',day:data().today,rows:[{lotId:data().lots[0].id,quantity:'4',note:'Hỏng'}]});
  const line = data().counts[0].rows[0];
  for (const [rows,error] of [
    [[line,line],/lặp/], [[{...line,actual:4200}],/không hợp lệ/], [[{...line,unit:'Chai'}],/đã thay đổi/],
  ]) {
    db.prepare('UPDATE inventory_counts SET lines_json=? WHERE id=?').run(JSON.stringify(rows),id);
    assert.match(countIssue(data(),data().counts[0]),error);
    assert.throws(() => save({kind:'closeCount',id}),error);
    assert.deepEqual(total(),[6000]);
  }
});

test('kho · cộng cùng lô, ghi lùi, đảo phiếu và kiểm kê không tạo tồn âm', t => {
  const {save,data,total} = setup(t);
  const a = save(product);
  const receipt = save(voucher('in',[row(a,8)]));
  assert.throws(() => save(voucher('out',[row(a,6),row(a,3)])),/dòng 2/);
  const issue = save(voucher('out',[row(a,3)],'2025-02-01'));
  assert.throws(() => save(voucher('out',[row(a,6)],'2025-01-05')));
  assert.throws(() => save({kind:'reverse',voucherId:receipt,reason:'Sai số'}));
  assert.equal(data().vouchers.length,2);
  const monthly = stockLedger(data(),'2025-02-01','2025-02-28').lots[0];
  assert.deepEqual([monthly.start,monthly.incoming,monthly.outgoing,monthly.end],[8000,0,3000,5000]);
  save({kind:'request',voucherId:issue,reason:'Kiểm tra lại'});
  const reverse = {kind:'reverse',voucherId:issue,reason:'Sai lô'};
  save(reverse);
  assert.throws(() => save(reverse));
  assert.deepEqual(total(),[8000]);
  assert.throws(() => save(voucher('opening',[row(a,1)])));
  save(voucher('count',[row(a,6)],data().today));
  assert.deepEqual(total(),[6000]);
});

test('kho · tách chốt đầu, kiểm kê và đảo phiếu khỏi lượng nhập xuất theo kỳ', t => {
  const {save,data} = setup(t);
  const a = save(product);
  save(voucher('opening',[row(a,10)],'2025-01-01'));
  save(voucher('in',[row(a,4)],'2025-01-02'));
  const issue = save(voucher('out',[row(a,3)],'2025-01-03'));
  save(voucher('count',[row(a,9)],'2025-01-04'));
  save({kind:'reverse',voucherId:issue,reason:'Đã nhận lại'});
  function check(from,to,expected) {
    const {start,incoming,outgoing,adjustment,end} = stockLedger(data(),from,to).lots[0];
    assert.deepEqual([start,incoming,outgoing,adjustment,end],expected.map(n => n * 1000));
    assert.equal(start + incoming - outgoing + adjustment,end);
  }
  check('','2025-01-01',[0,0,0,10,10]);
  check('2025-01-02','2025-01-04',[10,4,3,-2,9]);
  check('2025-01-05',data().today,[9,0,0,3,12]);
  check('',data().today,[0,4,3,11,12]);
});

test('kho · giới hạn xuất lùi ngày tính cả số dư thấp nhất trước lần bổ sung hàng', t => {
  const {save,data,total} = setup(t);
  const a = save(product);
  save(voucher('in',[row(a,10),row(a,2,'0002')]));
  save(voucher('out',[row(a,8)],'2025-01-04'));
  save(voucher('in',[row(a,20)],'2025-01-04'));
  const ledger = stockLedger(data(),'',data().today);
  const limits = movementBalances(ledger,'2025-01-03');
  const first = limits.get(ledger.lots[0].id);
  assert.deepEqual([first.onHand,first.before,first.minimum],[10000,10000,2000]);
  assert.equal(limits.get(ledger.lots[1].id).minimum,2000);
  assert.throws(() => save(voucher('out',[row(a,3)],'2025-01-03')),/không đủ tồn/);
  save(voucher('out',[row(a,2)],'2025-01-03'));
  assert.deepEqual(total(),[20000,2000]);
});

test('kho · sửa phiếu nhập phát hiện thiếu tồn lô cũ dù đã được bổ sung trước ngày mới', t => {
  const {save,data,total} = setup(t);
  const item = save(product);
  const receipt = save(voucher('in',[row(item,5)]));
  save(voucher('out',[row(item,4)],'2025-01-03'));
  save(voucher('in',[row(item,10)],'2025-01-04'));
  const ledger = stockLedger(data(),'',data().today);
  const {line} = ledger.movements[0];
  const at = day => movementBalances(ledger,day,line.id).get(line.lot_id);
  assert.equal(at('2025-01-02').shortBefore,false);
  assert.equal(at('2025-01-02').minimum,-4000);
  assert.equal(at('2025-01-04').shortBefore,true);
  assert.equal(at('2025-01-04').before,6000);
  const edit = {kind:'editMovement',voucherId:receipt,lineId:line.id,note:'Đổi phiếu'};
  assert.throws(() => save({...edit,day:'2025-01-04',line:row(item,5)}),/không đủ tồn/);
  assert.throws(() => save({...edit,day:'2025-01-02',line:row(item,5,'khác')}),/không đủ tồn/);
  assert.deepEqual(total(),[11000]);
});

test('kho · sửa phiếu giữ vị trí trong ngày và chỉ hoàn lượng của dòng được chọn', t => {
  const {save,data} = setup(t);
  const a = save(product);
  save(voucher('in',[row(a,10)]));
  const id = save(voucher('out',[row(a,3),row(a,5)],'2025-01-03'));
  save(voucher('in',[row(a,20)],'2025-01-03'));
  const ledger = stockLedger(data(),'',data().today);
  const { line } = ledger.movements.find(e => e.voucher.id === id);
  const at = day => movementBalances(ledger,day,line.id).get(line.lot_id);
  assert.equal(at('2025-01-02').minimum,5000);
  assert.equal(at('2025-01-03').onHand,22000);
  assert.equal(at('2025-01-03').minimum,5000);
  assert.equal(at('2025-01-04').minimum,25000);
  const edit = {kind:'editMovement',voucherId:id,lineId:line.id,day:'2025-01-03',note:'Đã đối chiếu'};
  assert.throws(() => save({...edit,line:row(a,6)}),/không đủ tồn/);
  save({...edit,line:row(a,5)});
});

test('kho · sửa và xoá giao dịch giữ chứng từ gốc, tính lại đúng thứ tự và không nhân đôi biến động', t => {
  const {db,data,api,request,save,total} = setup(t);
  const a = save(product);
  const receipt = save(voucher('in',[row(a,8)]));
  const issue = save(voucher('out',[row(a,5)]));
  db.exec("ALTER TABLE inventory_vouchers DROP COLUMN replaces_id; UPDATE app_meta SET value='21' WHERE key='schemaVersion'");
  applySchema(db);
  const lineId = id => data().lines.find(l => l.voucher_id === id).id;
  const change = {kind:'editMovement',voucherId:receipt,lineId:lineId(receipt),day:'2025-01-02',line:row(a,6),note:'Đã sửa'};
  const remove = id => ({kind:'deleteMovement',voucherId:id,lineId:lineId(id)});
  assert.equal(api.save(request(change),tech).ok,false);
  assert.equal(api.post(request(change),admin).ok,false);
  assert.equal(api.post(request(remove(issue)),tech).ok,false);
  assert.throws(() => save({kind:'request',voucherId:receipt,reason:'  '}),/lý do/);
  assert.throws(() => save({...change,lineId:lineId(issue)}),/không thuộc/);
  const before = data();
  assert.throws(() => save(remove(receipt)),/không đủ tồn/);
  assert.throws(() => save({...change,line:row(a,4)}),/không đủ tồn/);
  assert.throws(() => save({...change,day:'2025-01-03'}),/không đủ tồn/);
  assert.throws(() => save({...change,line:row(a,6,'khác')}),/không đủ tồn/);
  assert.deepEqual(data(),before);
  const update = request(change);
  const result = api.save(update,admin);
  assert.ok(result.ok,result.error?.message);
  assert.deepEqual(api.save(update,admin),result);
  const replacement = data().vouchers.find(v => v.id === result.data);
  assert.equal(replacement.replaces_id,receipt);
  assert.equal(replacement.note,'Đã sửa');
  assert.equal(data().vouchers.find(v => v.reverse_of === receipt).note,'');
  const ledger = stockLedger(data(),'2025-01-01','2025-01-31');
  assert.deepEqual(ledger.movements.map(m => m.line.delta),[6000,-5000]);
  assert.deepEqual(ledger.archived.map(m => m.line.delta),[8000]);
  assert.deepEqual(total(),[1000]);
  assert.throws(() => save(change));
  assert.throws(() => save(remove(receipt)));
  const again = save({...change,voucherId:result.data,lineId:lineId(result.data),line:row(a,9)});
  const corrected = save({...change,voucherId:issue,lineId:lineId(issue),line:row(a,9)});
  assert.deepEqual(total(),[0]);
  save(remove(corrected));
  assert.deepEqual(total(),[9000]);
  save(remove(again));
  assert.equal(stockLedger(data(),'',data().today).movements.length,0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM activity WHERE type='inventory.editMovement'").get().n,3);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM activity WHERE type='inventory.deleteMovement'").get().n,2);
});

test('kho · giữ người tạo qua nhiều lần sửa và đổi kỳ, không đổi tác giả của từng phiên bản', t => {
  const {api,data,request,save} = setup(t);
  const item = save(product);
  const first = api.post(request(voucher('in',[row(item,5)])),{...tech,name:'Người tạo'});
  assert.ok(first.ok,first.error?.message);
  function revise(id,day,quantity,actor) {
    const lineId = data().lines.find(l => l.voucher_id === id).id;
    const result = api.save(request({kind:'editMovement',voucherId:id,lineId,day,line:row(item,quantity),note:''}),actor);
    assert.ok(result.ok,result.error?.message);
    return result.data;
  }
  const second = revise(first.data,'2025-01-03',6,admin);
  const last = revise(second,'2025-02-01',7,{...admin,userId:'admin2',name:'Người sửa cuối'});
  const snapshot = data();
  const original = snapshot.vouchers.find(v => v.id === first.data);
  const ledger = stockLedger(snapshot,'2025-02-01','2025-02-28');
  assert.equal(ledger.movements.length,1);
  assert.equal(ledger.movements[0].voucher.actor,'Người sửa cuối');
  assert.equal(original.actor,'Người tạo');
  assert.equal(ledger.origins.get(last),original);
  assert.equal(ledger.origins.get(second),original);
  assert.equal(snapshot.vouchers.find(v => v.id === second).actor,admin.name);
  assert.equal(ledger.origins.size,2);
});

test('kho · sửa và xoá đúng dòng phiếu cũ, bảo vệ sổ sử dụng và hoàn tác khi lỗi nhật ký', t => {
  const {db,data,save,total} = setup(t);
  const a = save(product);
  const id = save(voucher('in',[row(a,8),row(a,2,'B')]));
  const edit = {kind:'editMovement',voucherId:id,lineId:data().lines[1].id,day:'2025-01-02',note:'Đã đối chiếu',line:row(a,4,'B')};
  const next = save(edit);
  assert.deepEqual(total(),[8000,4000]);
  const second = data().lines.find(l => l.voucher_id === next && l.position === 2);
  const remove = {kind:'deleteMovement',voucherId:next,lineId:second.id};
  const before = data();
  db.exec("CREATE TRIGGER bad_audit BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'audit'); END");
  assert.throws(() => save(remove));
  assert.deepEqual(data(),before);
  db.exec('DROP TRIGGER bad_audit');
  save(remove);
  assert.deepEqual(total(),[8000]);
  const issue = save(voucher('out',[row(a,2)]));
  const lineId = data().lines.find(l => l.voucher_id === issue).id;
  save({kind:'usage',id:'',lineId,opened:'2025-01-03',ended:'',operator:'Thủ kho',quantity:'1',note:'',evidence:'',result:''});
  assert.throws(() => save({...remove,voucherId:issue,lineId}),/sổ sử dụng/);
  assert.throws(() => save({...edit,voucherId:issue,lineId}),/sổ sử dụng/);
  assert.deepEqual(total(),[6000]);
});

test('kho · gửi lặp, hai máy cùng xuất và lỗi nhật ký không sinh phiếu dở dang', t => {
  const {db,api,save,request,data,total} = setup(t);
  const a = save(product);
  save(voucher('opening',[row(a,2)]));
  const one = request(voucher('out',[row(a,1)]));
  const two = request(voucher('out',[row(a,2)]));
  const first = api.post(one,tech);
  assert.ok(first.ok);
  assert.deepEqual(api.post(one,tech),first);
  assert.equal(api.post(two,tech).ok,false);
  assert.equal(api.post({...one,draft:two.draft},tech).ok,false);
  db.exec("CREATE TRIGGER bad_audit BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'audit'); END");
  assert.throws(() => save(voucher('in',[row(a,4,'0002')])));
  assert.equal(data().vouchers.length,2);
  assert.equal(data().lots.length,1);
  assert.deepEqual(total(),[1000]);
});

test('kho · mở từng hộp không trừ kho lần nữa, cần căn cứ QC và giữ phiếu đã sử dụng', t => {
  const {save,data,total} = setup(t);
  const a = save(product);
  save(voucher('in',[row(a,3)]));
  const id = save(voucher('out',[row(a,2)]));
  const d = {kind:'usage',id:'',lineId:data().lines.find(l => l.voucher_id === id).id,opened:'2025-01-03',ended:'',operator:'Thủ kho',quantity:'1',note:'',evidence:'',result:''};
  assert.throws(() => save({...d,result:'Đạt'}));
  const use = save(d);
  save({...d,id:use,ended:'2025-01-04'});
  save({...d,opened:'2025-01-04'});
  assert.throws(() => save(d));
  assert.throws(() => save({kind:'reverse',voucherId:id,reason:'Sai'}));
  assert.equal(data().usages.length,2);
  assert.deepEqual(total(),[1000]);
});

test('kho · phục hồi SQLite và gói bảng, phát hiện bản thiếu phiếu', t => {
  const {db,save,total,data} = setup(t);
  const dir = mkdtempSync(join(tmpdir(),'qc-stock-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const old = dumpAllTables(db);
  const a = save(product);
  save(voucher('in',[row(a,4)]));
  const file = writeSafetySnapshot(db,dir,'inventory-test');
  const saved = dumpAllTables(db);
  assert.ok(recordsLostByRestore(db,{kind:'json',data:old}).some(r => r.table === 'inventory_lines'));
  const other = setup(t);
  restoreAllTablesFromFile(other.db,file);
  assert.deepEqual(other.total(),total());
  restoreAllTables(other.db,saved);
  assert.deepEqual(other.data(),data());
});

test('kho · danh mục Product_Master độc lập giữ mã, bỏ qua tên cũ và không phát sinh phiếu', async t => {
  const {api,db,data,save,copies} = setup(t);
  const itemId = save(product);
  save(voucher('in',[row(itemId,7)]));
  save({...product,id:itemId,name:'Tên đã cập nhật',supplier:'Nhà cung cấp'});
  const before = data();
  const ExcelJS = require('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Product_Master');
  sheet.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm']);
  sheet.addRow([1,product.name,'Hộp','Khác','Khác']);
  sheet.addRow([2,'00123 Sản phẩm A','Hộp','0007','Nhóm thử']);
  sheet.addRow([3,'00124 Sản phẩm B','Hộp','0007','Nhóm thử']);
  const input = {revision:before.revision,requestId:'catalog-001',content:(await book.xlsx.writeBuffer()).toString('base64')};
  assert.equal((await api.preview(input,tech)).ok,false);
  const preview = await api.preview(input,admin);
  assert.ok(preview.ok,preview.error?.message);
  const review = preview.data;
  assert.deepEqual([review.catalog_rows.length,review.new_items,review.duplicates],[3,2,1]);
  assert.deepEqual(review.catalog_rows.map(r => r.existing),[true,false,false]);
  assert.equal((await api.import(input,tech)).ok,false);
  assert.deepEqual(data(),before);
  const saved = await api.import(input,admin);
  assert.ok(saved.ok,saved.error?.message);
  assert.deepEqual(await api.import(input,admin),saved);
  const after = data();
  assert.deepEqual(after.items.find(i => i.id === itemId),before.items[0]);
  assert.deepEqual(after.items.filter(i => i.id !== itemId).map(i => [i.name,i.unit,i.source_code,i.category]),[
    ['00123 Sản phẩm A','Hộp','0007','Nhóm thử'],['00124 Sản phẩm B','Hộp','0007','Nhóm thử'],
  ]);
  for (const key of ['lots','lines','vouchers','usages','aliases']) assert.deepEqual(after[key],before[key]);
  const again = await api.import({...input,requestId:'catalog-002',revision:after.revision},admin);
  assert.equal(again.data.duplicates,3);
  assert.equal(again.data.new_items,0);
  assert.deepEqual(data(),after);
  assert.equal(copies(),1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM activity WHERE type='inventory.import'").get().n,1);
});

test('kho · nhập lại danh mục Excel có tên trang tiếng Việt do ứng dụng xuất', async t => {
  const {api,data} = setup(t);
  const {buildCatalogExcel} = await import('../renderer/pages/inventory/inventory-excel.ts');
  const file = await buildCatalogExcel([{...product,source_code:'00017',supplier:'',active:1}]);
  const input = {revision:0,requestId:'catalog-vn',content:Buffer.from(await file.arrayBuffer()).toString('base64')};
  const result = await api.import(input,admin);
  assert.ok(result.ok,result.error?.message);
  assert.equal(data().items[0].source_code,'00017');
  assert.equal(data().items[0].name,product.name);
});

test('kho · giữ số 0 theo định dạng mã Excel và phát hiện trang giao dịch bất kể hoa thường', async t => {
  const {api,data,copies} = setup(t);
  const ExcelJS = require('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Product_Master');
  sheet.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm']);
  sheet.addRow([1,'Hàng thử','Hộp',17,'Chung']);
  const code = sheet.getCell('D2');
  code.numFmt = '00000';
  const input = async () => ({revision:0,requestId:'catalog-code',content:(await book.xlsx.writeBuffer()).toString('base64')});
  const preview = await api.preview(await input(),admin);
  assert.equal(preview.data.catalog_rows[0].source_code,'00017');
  code.value = 1234567890123456;
  assert.match((await api.import(await input(),admin)).error.message,/dòng 2.*văn bản/);
  code.value = '1234567890123456';
  const extra = book.addWorksheet('in_out');
  for (const name of ['in_out','INOUT_REPORT','Lịch sử nhập kho','LỊCH SỬ XUẤT KHO','Lịch sử xuất huỷ','Danh mục mặt hàng']) {
    extra.name = name;
    assert.equal((await api.import(await input(),admin)).ok,false);
  }
  assert.equal(copies(),0);
  assert.equal(data().items.length,0);
  book.removeWorksheet(extra.id);
  assert.ok((await api.import(await input(),admin)).ok);
  assert.equal(data().items[0].source_code,code.value);
});

test('kho · danh mục có dòng lỗi không được ghi một phần hoặc bỏ qua trang giao dịch sai mẫu', async t => {
  const {api,data,save,copies} = setup(t);
  save(product);
  const before = data();
  const ExcelJS = require('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Product_Master');
  sheet.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm']);
  sheet.addRow([1,'Sản phẩm mới','Hộp','A','Chung']);
  sheet.addRow([2,product.name,'Chai','B','Chung']);
  sheet.addRow([3,'Sản phẩm mới','Hộp','A','Chung']);
  sheet.addRow([4,'Thiếu nhóm','Hộp','C','']);
  const input = {revision:before.revision,requestId:'catalog-err',content:(await book.xlsx.writeBuffer()).toString('base64')};
  const review = (await api.preview(input,admin)).data;
  assert.equal(review.ready,false);
  assert.deepEqual(review.catalog_rows.filter(r=>r.error).map(i => i.row),[3,4,5]);
  assert.equal((await api.import(input,admin)).ok,false);
  book.addWorksheet('In_Out').addRow(['Sai mẫu']);
  input.content = (await book.xlsx.writeBuffer()).toString('base64');
  assert.equal((await api.preview(input,admin)).ok,false);
  assert.deepEqual(data(),before);
  assert.equal(copies(),0);
});

test('kho · không cho nhập giao dịch từ báo cáo Excel kể cả khi kèm danh mục', async t => {
  const {api,data,copies} = setup(t);
  const {buildJournalExcel} = await import('../renderer/pages/inventory/inventory-excel.ts');
  const report = await buildJournalExcel({ title:'Lịch sử nhập xuất', subtitle:'Thử', rows:[{
    voucher:{number:'NK-01',kind:'in',day:'2025-01-01',note:''},
    actor:'Thủ kho',label:'Nhập',quantity:5000,status:'',active:true,
    line:{item_name:'Vật tư thử'},lot:{lot:'0001',expiry:'2027-01-01',item:{unit:'Hộp',category:'Chung',source_code:'001'}},
  }] });
  const bytes = Buffer.from(await report.arrayBuffer());
  const before = data();
  async function reject(buffer) {
    const input = {revision:before.revision,requestId:'catalog-only',content:buffer.toString('base64')};
    const preview = await api.preview(input,admin);
    assert.equal(preview.ok,false);
    assert.match(preview.error.message,/Product_Master/);
    assert.equal((await api.import(input,admin)).ok,false);
  }
  await reject(bytes);
  const ExcelJS = require('exceljs');
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  const sheet = book.addWorksheet('Product_Master');
  sheet.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm']);
  sheet.addRow([1,'Vật tư thử','Hộp','001','Chung']);
  await reject(await book.xlsx.writeBuffer());
  assert.equal(copies(),0);
  assert.deepEqual(data(),before);
});

test('kho K01 · sửa riêng hạn nhập đầu, giữ hạn cũ kể cả sau xoá và chặn xuất quá hạn mới', t => {
  const {db,save,api,request,data,total} = setup(t);
  const itemId = save(product);
  const voucherId = save(voucher('in',[row(itemId,10)]));
  const lineId = data().lines[0].id;
  const line = {...row(itemId,10,'0001','2025-01-02'),expiryReason:'Đối chiếu tem lô'};
  const edit = {kind:'editMovement',voucherId,lineId,line,day:'2025-01-02',note:'Đã đối chiếu'};
  assert.equal(api.post(request(edit),tech).ok,false);
  assert.throws(() => save({...edit,line:{...line,expiry:'2025-01-01'}}),/ngày nhập/);
  assert.equal(data().lots[0].expiry,'2099-12-31');
  const replaced = save(edit);
  assert.deepEqual(total(),[10000]);
  assert.equal(data().lots[0].expiry,'2025-01-02');
  assert.equal(stockLedger(data(),'',data().today).archived[0].lot.expiry,'2099-12-31');
  assert.throws(() => save(voucher('out',[line],'2025-01-03')),/hết hạn/);
  assert.throws(() => save(voucher('out',[row(itemId,1)],'2025-01-03')),/2025-01-02/);
  assert.match(db.prepare("SELECT detail FROM activity WHERE type='inventory.correctExpiry'").get().detail,
    /2099-12-31 → 2025-01-02 · Đối chiếu tem lô/);
  save({kind:'deleteMovement',voucherId:replaced,lineId:data().lines.find(l => l.voucher_id === replaced).id});
  assert.deepEqual(total(),[]);
  const fresh = row(itemId,3,'0001','2025-01-04');
  save(voucher('in',[fresh]));
  assert.deepEqual(total(),[3000]);
  assert.equal(data().lots[0].expiry,fresh.expiry);
  const archived = stockLedger(data(),'',data().today).archived;
  assert.equal(archived.length,2);
  assert.equal(archived.find(e => e.voucher.id === voucherId).lot.expiry,'2099-12-31');
  assert.equal(archived.find(e => e.voucher.id === replaced).lot.expiry,'2025-01-02');
});

test('kho K01 · không đổi hạn khi đã có xuất, nháp hoặc chốt kiểm kê', t => {
  const {save,data} = setup(t);
  const itemId = save(product);
  const voucherId = save(voucher('in',[row(itemId,10)]));
  const line = row(itemId,10,'0001','2025-01-04');
  const edit = {kind:'editMovement',voucherId,lineId:data().lines[0].id,line,day:'2025-01-02',note:'Đối chiếu'};
  const draft = save({kind:'countDraft',id:'',day:'2025-01-03',rows:[{lotId:data().lots[0].id,quantity:'10',note:''}]});
  assert.throws(() => save(edit),/nháp kiểm kê/);
  save({kind:'cancelCountDraft',id:draft,reason:'Đếm lại'});
  save(voucher('out',[row(itemId,2)],'2025-01-03'));
  assert.throws(() => save(edit),/XK-000002/);
  save(voucher('count',[row(itemId,8)],'2025-01-04'));
  assert.throws(() => save(edit),/chốt kiểm kê/);
  assert.equal(data().lots[0].expiry,'2099-12-31');
});

test('kho K02 · đổi ngày xuất và huỷ giữ B dù A có hạn gần hơn, bắt chọn lại nếu B không đủ điều kiện', t => {
  const {save,data} = setup(t);
  const id = save(product);
  save(voucher('in',[row(id,10,'A','2025-01-04')],'2025-01-01'));
  save(voucher('in',[row(id,10,'B','2025-01-05')],'2025-01-02'));
  const ledger = stockLedger(data(),'',data().today);
  const choices = (day,dispose) => outgoingLots(ledger,movementBalances(ledger,day),id,day,dispose);
  for (const dispose of [false,true]) {
    assert.deepEqual(choices('2025-01-03',dispose).map(l => l.lot),['A','B']);
    const next = choices('2025-01-02',dispose);
    assert.equal(selectedLotOnDay('B',next),'B');
    assert.equal(selectedLotOnDay(null,next),null);
    const missing = selectedLotOnDay('B',choices('2025-01-01',dispose));
    assert.equal(missing,'');
    assert.equal(selectedLotOnDay(missing,next),'');
  }
  assert.equal(selectedLotOnDay('B',choices('2025-01-06',false)),'');
  assert.equal(selectedLotOnDay('B',choices('2025-01-06',true)),'B');
});

test('kho K03 · giữ tồn thực, giới hạn theo lần xuất sau đó và khoá đến hết ngày chốt', t => {
  const {save,data} = setup(t);
  const id = save(product);
  const day = '2025-01-02';
  save(voucher('in',[row(id,10)],day));
  save(voucher('out',[row(id,7)],'2025-01-03'));
  save(voucher('in',[row(id,7)],'2025-01-04'));
  const before = stockLedger(data(),'',day).lots[0];
  assert.deepEqual([before.end,availableStock(before,day)],[10000,3000]);
  const today = data().today;
  save(voucher('count',[row(id,10)],today));
  for (const at of [day,today]) {
    const lot = stockLedger(data(),'',at).lots[0];
    assert.deepEqual([lot.end,availableStock(lot,at)],[10000,0]);
    assert.throws(() => save(voucher('out',[row(id,1)],at)),/chốt kiểm kê/);
  }
});

test('kho K04 · đối chiếu tên, tên cũ và đơn vị NFC, nêu các mã trùng cũ mà không nhập gộp', async t => {
  const {db,api,data,save} = setup(t);
  const id = save(product);
  save(voucher('in',[row(id,4)]));
  const name = product.name.normalize('NFD');
  const unit = product.unit.normalize('NFD');
  assert.throws(() => save({...product,code:'002',name,unit}),/001/);
  save({...product,id,name:'Vật tư khác',unit});
  assert.throws(() => save({...product,code:'003',name,unit}),/001/);
  const ExcelJS = require('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Product_Master');
  sheet.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm']);
  sheet.addRow([1,name,unit,'N','Chung']);
  const input = {content:(await book.xlsx.writeBuffer()).toString('base64')};
  const preview = (await api.preview(input,admin)).data;
  assert.deepEqual([preview.ready,preview.new_items,preview.duplicates],[true,0,1]);
  const second = save({...product,code:'002',name:'Mặt hàng khác'});
  save(voucher('in',[row(second,6)]));
  db.prepare('UPDATE inventory_items SET name=? WHERE id=?').run(name,second);
  const before = data();
  const matches = catalogNames(before).get(itemNameKey(product.name));
  assert.deepEqual(matches.map(i => i.code).sort(),['001','002']);
  const review = (await api.preview(input,admin)).data;
  assert.equal(review.ready,false);
  assert.match(review.catalog_rows[0].error,/001/);
  assert.match(review.catalog_rows[0].error,/002/);
  assert.deepEqual(data(),before);
});

test('kho K05 · cảnh báo nháp trùng, huỷ được nháp đã kẹt nhưng giữ người huỷ, lý do và số đếm', t => {
  const {db,save,api,request,data,total} = setup(t);
  const id = save(product);
  save(voucher('in',[row(id,10)]));
  const draft = {kind:'countDraft',id:'',day:data().today,rows:[{lotId:data().lots[0].id,quantity:'10',note:''}]};
  const first = save(draft);
  const second = save(draft);
  assert.deepEqual(affectedCountDrafts(data(),data().counts.find(c => c.id === first)).map(c => c.id),[second]);
  save({kind:'closeCount',id:first});
  assert.throws(() => save({kind:'closeCount',id:second}),/chốt kiểm kê/);
  const cancel = {kind:'cancelCountDraft',id:second,reason:'Trùng nháp cùng ngày'};
  assert.throws(() => save({...cancel,id:first}),/đang lưu nháp/);
  assert.throws(() => save({...cancel,reason:' '}),/lý do/);
  assert.equal(api.post(request(cancel),viewer).ok,false);
  const command = request(cancel);
  const result = api.post(command,tech);
  assert.ok(result.ok,result.error?.message);
  assert.deepEqual(api.post(command,tech),result);
  const discarded = data().counts.find(c => c.id === second);
  assert.ok(discarded.cancelled_at);
  assert.deepEqual([discarded.cancelled_by,discarded.cancel_reason,discarded.rows[0].actual],[tech.name,cancel.reason,10000]);
  assert.equal(db.prepare("SELECT count(*) AS n FROM activity WHERE type='inventory.cancelCountDraft'").get().n,1);
  assert.throws(() => save({...draft,id:second}),/đang lưu nháp/);
  assert.throws(() => save({kind:'closeCount',id:second}),/có thể chốt/);
  assert.throws(() => save(cancel),/đang lưu nháp/);
  assert.deepEqual(total(),[10000]);
});

test('kho K06 · từ chối, chấp nhận khi sửa, đề nghị đang chờ lúc chốt chuyển phiếu bù và chặn gửi mới', t => {
  const {db,save,api,request,data,total} = setup(t);
  const id = save(product);
  const voucherId = save(voucher('in',[row(id,10)]));
  const lineId = data().lines[0].id;
  const ask = {kind:'request',voucherId,reason:'Kiểm tra lại số lượng'};
  const reject = {kind:'resolveRequest',voucherId,outcome:'rejected',reason:'Đúng số lượng'};
  const source = () => data().vouchers.find(v => v.id === voucherId);
  assert.equal(api.post(request(ask),tech).ok,true);
  assert.equal(api.post(request(reject),tech).ok,false);
  assert.equal(api.save(request(reject),tech).ok,false);
  assert.throws(() => save({...reject,reason:' '}),/lý do/);
  save(reject);
  assert.equal(source().correction,'');
  assert.match(source().correction_result,/Từ chối · Đúng số lượng/);
  assert.throws(() => save(reject),/không có đề nghị/);
  assert.equal(api.post(request(ask),tech).ok,true);
  const revised = save({kind:'editMovement',voucherId,lineId,line:row(id,9),day:'2025-01-02',note:''});
  assert.equal(source().correction,'');
  assert.match(source().correction_result,/Từ chối[\s\S]*Chấp nhận · Sửa dòng/);
  assert.equal(api.post(request({...ask,voucherId:revised}),tech).ok,true);
  save(voucher('count',[row(id,9)],data().today));
  save({...reject,voucherId:revised,outcome:'adjustment',reason:'Đã khoá kỳ'});
  const closed = data().vouchers.find(v => v.id === revised);
  assert.equal(closed.correction,'');
  assert.match(closed.correction_result,/Chuyển sang phiếu bù · Đã khoá kỳ/);
  assert.match(api.post(request({...ask,voucherId:revised}),tech).error.message,/chốt kiểm kê/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM activity WHERE type='inventory.resolveRequest'").get().n,3);
  assert.deepEqual(total(),[9000]);
});

test('kho · nâng từ lược đồ 26, sao lưu và phục hồi cả hạn gốc, nháp đã huỷ và kết quả xử lý', t => {
  const {db,save,data} = setup(t);
  const id = save(product);
  const voucherId = save(voucher('in',[row(id,10)]));
  const lineId = data().lines[0].id;
  const draft = save({kind:'countDraft',id:'',day:data().today,rows:[{lotId:data().lots[0].id,quantity:'10',note:''}]});
  save({kind:'request',voucherId,reason:'Xem hạn dùng'});
  db.exec(`ALTER TABLE inventory_lines DROP COLUMN expiry_snapshot;
    ALTER TABLE inventory_counts DROP COLUMN cancelled_at;
    ALTER TABLE inventory_counts DROP COLUMN cancelled_by;
    ALTER TABLE inventory_counts DROP COLUMN cancel_reason;
    ALTER TABLE inventory_vouchers DROP COLUMN correction_result;
    UPDATE app_meta SET value='26' WHERE key='schemaVersion';`);
  applySchema(db);
  assert.equal(data().lines[0].expiry_snapshot,null);
  assert.equal(data().counts[0].cancelled_at,'');
  assert.match(data().vouchers[0].correction,/Xem hạn dùng/);
  save({kind:'cancelCountDraft',id:draft,reason:'Đếm lại'});
  save({kind:'editMovement',voucherId,lineId,line:row(id,10,'0001','2025-01-04'),day:'2025-01-02',note:'Theo nhãn gốc'});
  const snapshot = data();
  assert.match(snapshot.vouchers[0].correction_result,/Chấp nhận/);
  assert.equal(snapshot.lines.find(l => l.id === lineId).expiry_snapshot,'2099-12-31');
  assert.equal(snapshot.counts[0].cancel_reason,'Đếm lại');
  const dir = mkdtempSync(join(tmpdir(),'qc-stock-version-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const sql = setup(t);
  restoreAllTablesFromFile(sql.db,writeSafetySnapshot(db,dir,'inventory-27'));
  assert.deepEqual(sql.data(),snapshot);
  const json = setup(t);
  restoreAllTables(json.db,dumpAllTables(db));
  assert.deepEqual(json.data(),snapshot);
});

test('F08 · mã lô chỉ khác hoa thường, khoảng trắng hoặc dạng Unicode không tạo lô thứ hai', t => {
  const { db, data, request, api, save } = setup(t);
  const id = save(product), other = save({...product, code:'002', name:'Vật tư B'});
  save(voucher('in',[row(id,5,'GL-012')]));
  const refuse = (draft, pattern) => {
    const r = api.save(request(draft), admin);
    assert.equal(r.ok, false);
    assert.match(r.error.message, pattern);
  };
  for (const lot of ['gl-012','ＧＬ-012']) for (const day of ['2025-01-02','2025-01-01']) {
    refuse(voucher('in',[row(id,1,lot)],day), /đã có trong kho với mã “GL-012”/);
  }
  refuse(voucher('out',[row(id,1,'gl-012')]), /GL-012/);
  refuse(voucher('in',[row(id,1,'NEW 1'),row(id,1,'new  1')]), /NEW 1/);
  assert.equal(data().lots.length, 1, 'phiếu lỗi không để lại lô nào');
  save(voucher('in',[row(id,1,'GL-12'),row(other,1,'gl-012')]));
  assert.deepEqual(data().lots.map(l => l.lot).sort(), ['GL-012','GL-12','gl-012'], 'số 0 đầu và mặt hàng khác vẫn là lô riêng');
  // Hai cách viết đã có từ trước: giữ riêng tồn, mỗi mã vẫn nhập xuất đúng lô.
  db.prepare("INSERT INTO inventory_lots(id,item_id,lot,expiry) VALUES ('old-lower',?,'gl-012','2099-12-31')").run(id);
  save(voucher('in',[row(id,2,'gl-012')]));
  save(voucher('out',[row(id,1,'GL-012')]));
  const sum = lot => db.prepare('SELECT SUM(delta) AS n FROM inventory_lines WHERE lot_id=(SELECT id FROM inventory_lots WHERE item_id=? AND lot=?)').get(id,lot).n;
  assert.deepEqual([sum('GL-012'), sum('gl-012')], [4000, 2000]);
});

// Lô đã nhập, kèm hồ sơ so sánh và sự kiện đổi lô tuỳ từng ca.
function lotWithLinks(t, code) {
  const f = setup(t);
  f.db.prepare("INSERT INTO users(id,username,name,role,active) VALUES ('admin','admin','Quản trị','admin',1)").run();
  f.db.prepare("INSERT INTO instruments(id,name,active) VALUES ('m1','Máy A',1)").run();
  f.itemId = f.save(product);
  f.voucherId = f.save(voucher('in',[row(f.itemId,10,code)]));
  f.lot = f.data().lots[0];
  f.edit = (lot, extra = {}) => {
    const line = f.data().lines.find(l => l.voucher_id === f.voucherId);
    const { item = f.itemId, quantity = 10, ...rest } = extra;
    return f.request({kind:'editMovement',voucherId:f.voucherId,lineId:line.id,day:'2025-01-02',note:'',line:row(item,quantity,lot),...rest});
  };
  f.record = (id, state) => f.db.prepare(`INSERT INTO reagent_tests(id,reagent,lot_old,lot_new,date,coverage_confirmed,inventory_lot_id,extra_json)
    VALUES (?,'Glucose','L09',?,'2025-01-03',1,?,?)`).run(id, code, f.lot.id, state ? JSON.stringify({reagentReview:{state,at:'',by:'KTV',user_id:'k',reason:''}}) : '{}');
  f.event = (id, day, voided = 0) => f.db.prepare(`INSERT INTO instrument_events(id,instrument_id,kind,event_date,tests_json,lot_old,lot_new,inventory_lot_id,exemption_reason,created_at,updated_at,voided)
    VALUES (?,'m1','reagent_lot',?,'[]','L09',?,?,'SOP không yêu cầu','2025-01-04','2025-01-04',?)`).run(id, day, code, f.lot.id, voided);
  f.comparison = id => f.db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id);
  f.details = type => f.db.prepare('SELECT detail FROM activity WHERE type=? ORDER BY seq').all(type).map(r => r.detail);
  return f;
}

test('kho · sửa hoa thường của số lô trên phiếu nhập giữ nguyên lô, hồ sơ đang nhập đi theo và hồ sơ đã chốt không đổi', t => {
  const f = lotWithLinks(t, 'ab12');
  f.record('open'); f.record('closed','closed');
  f.event('live','2025-01-04'); f.event('void','2025-01-04',1); f.event('locked','2025-02-04');
  f.db.prepare("INSERT INTO period_locks(id,ym) VALUES ('k','2025-02')").run();
  const closed = f.comparison('closed');
  f.save(voucher('out',[row(f.itemId,3,'ab12')],'2025-01-05'));
  const command = f.edit('AB12');
  const r = f.api.save(command, admin);
  assert.ok(r.ok, r.error?.message);
  assert.deepEqual(f.api.save(command, admin), r, 'gửi lặp không sửa hai lần');
  assert.deepEqual(f.data().lots.map(l => ({ ...l })), [{ ...f.lot, lot:'AB12' }]);
  assert.deepEqual(f.total(), [7000]);
  assert.deepEqual([f.comparison('open').lot_new, f.comparison('open').coverage_confirmed], ['AB12', 1]);
  assert.deepEqual(f.comparison('closed'), closed);
  assert.deepEqual(f.db.prepare('SELECT id,lot_new FROM instrument_events ORDER BY id').all().map(e => e.id + ':' + e.lot_new),
    ['live:AB12','locked:ab12','void:ab12']);
  assert.deepEqual(f.details('inventory.correctLot'), ['Sửa số lô · Vật tư A · lô ab12 → AB12']);
  assert.match(f.details('Sửa thông tin so sánh hoá chất')[0], /Lô mới "ab12" → "AB12"/);
  assert.match(f.details('Sửa sự kiện máy')[0], /L09 → ab12[\s\S]*L09 → AB12/);
  assert.match(f.api.save(f.request(voucher('in',[row(f.itemId,1,'aB12')])), admin).error.message, /đã có trong kho với mã “AB12”/);
});

test('kho · hai lô cũ chỉ khác hoa thường vẫn riêng khi sửa phiếu sang cách viết kia', t => {
  const f = lotWithLinks(t, 'ab12');
  f.db.prepare("INSERT INTO inventory_lots(id,item_id,lot,expiry) VALUES ('upper',?,'AB12','2099-12-31')").run(f.itemId);
  const r = f.api.save(f.edit('AB12'), admin);
  assert.ok(r.ok, r.error?.message);
  assert.deepEqual(f.data().lots.map(l => l.lot).sort(), ['AB12','ab12']);
  assert.equal(stockLedger(f.data(),'','2099-01-01').lots.find(l => l.end).id, 'upper');
});

test('kho · đổi hẳn số lô thì hồ sơ đang nhập đi theo và phải xác nhận lại độ bao phủ', t => {
  const f = lotWithLinks(t, 'L10O');
  f.record('open'); f.record('old','cancelled');
  const r = f.api.save(f.edit('L100'), admin);
  assert.ok(r.ok, r.error?.message);
  const lot = f.data().lots.find(l => l.lot === 'L100');
  const open = f.comparison('open');
  assert.deepEqual([open.inventory_lot_id, open.lot_new, open.coverage_confirmed], [lot.id, 'L100', 0]);
  assert.deepEqual([f.comparison('old').inventory_lot_id, f.comparison('old').lot_new], [f.lot.id, 'L10O']);
  assert.match(f.details('Sửa thông tin so sánh hoá chất')[0], /Lô mới "L10O" → "L100"/);
});

test('kho · hồ sơ đã chốt, sự kiện đổi lô và hồ sơ trùng lô cũ phải được xác nhận trước khi rời lô', t => {
  const f = lotWithLinks(t, 'L10O');
  f.record('closed','closed'); f.event('live','2025-01-04');
  const closed = f.comparison('closed'), before = f.data();
  const denied = f.api.save(f.edit('L100'), admin);
  assert.equal(denied.error.code, 'inventory.linkedLot');
  assert.match(denied.error.message, /đã chốt Glucose · lô L09 → L10O ngày 03\/01\/2025; sự kiện đổi lô ngày 04\/01\/2025 trên Máy A/);
  assert.deepEqual(f.data(), before, 'chưa xác nhận thì không để lại gì');
  const r = f.api.save(f.edit('L100',{leaveLinks:true}), admin);
  assert.ok(r.ok, r.error?.message);
  assert.deepEqual(f.comparison('closed'), closed);
  assert.match(f.details('inventory.correctLot')[0], /lô L10O → L100 · Giữ ở lô cũ: hồ sơ so sánh đã chốt Glucose/);

  const same = lotWithLinks(t, 'L10O');
  same.record('open');
  assert.match(same.api.save(same.edit('L09'), admin).error.message, /đang nhập Glucose/, 'lô mới trùng lô cũ của hồ sơ');
  const other = same.save({...product, code:'002', name:'Vật tư B'});
  assert.equal(same.api.save(same.edit('L10O',{item:other}), admin).error.code, 'inventory.linkedLot');
  // Lô còn phiếu nhập khác thì vẫn là lô thật trong kho, liên kết giữ nguyên.
  same.save(voucher('in',[row(same.itemId,1,'L10O')]));
  assert.ok(same.api.save(same.edit('L100'), admin).ok);
  assert.equal(same.comparison('open').inventory_lot_id, same.lot.id);
});

test('kho · tên mặt hàng chỉ khác hoa thường hoặc khoảng trắng là trùng, kể cả khi nhập Excel', async t => {
  const { db, data, save, api } = setup(t);
  const id = save({...product,name:'Kim tiêm'});
  for (const name of ['kim tiêm','Kim  tiêm',' KIM TIÊM ']) assert.throws(() => save({...product,code:'002',name}), /001/);
  save({...product,id,name:'Kim Tiêm'});
  assert.deepEqual([data().items[0].name, data().aliases], ['Kim Tiêm', []], 'sửa cách viết của chính mình không sinh tên cũ');
  const ExcelJS = require('exceljs');
  const preview = async names => {
    const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Product_Master');
    sheet.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm']);
    names.forEach((name, i) => sheet.addRow([i + 1,name,'Hộp','N','Chung']));
    const result = await api.preview({content:(await book.xlsx.writeBuffer()).toString('base64')},admin);
    assert.ok(result.ok, result.error?.message);
    return result.data;
  };
  const known = await preview(['kim  tiêm','Găng tay']);
  assert.deepEqual([known.ready,known.duplicates,known.new_items], [true,1,1]);
  const twice = await preview(['Găng tay','GĂNG  TAY']);
  assert.deepEqual([twice.ready,twice.catalog_rows[1].error], [false,'Trùng tên trong tệp']);
  // Kho đã có sẵn hai mặt hàng trùng kiểu này: vẫn sửa được, xuất rồi nhập lại danh mục không báo lỗi.
  const second = save({...product,code:'002',name:'Tên tạm'});
  db.prepare("UPDATE inventory_items SET name='kim tiêm' WHERE id=?").run(second);
  save({...product,id:second,name:'kim tiêm',category:'Nhóm mới'});
  assert.equal(data().items.find(i => i.id === second).category, 'Nhóm mới');
  assert.throws(() => save({...product,id:second,name:'Kim Tiêm'}), /001/);
  const legacy = await preview(['Kim Tiêm','kim tiêm']);
  assert.deepEqual([legacy.ready,legacy.duplicates], [true,2]);
  assert.match((await preview(['KIM TIÊM'])).catalog_rows[0].error, /Trùng tên trong kho/);
});

test('kho · nhận ra số lượng vừa có thể là số lẻ vừa có thể là hàng nghìn', () => {
  for (const text of ['1.000','1,000','1,250','12.345','999.999']) assert.equal(ambiguousAmount(text,3), true, text);
  for (const text of ['1.5','1,5','0,125','1000','1000,125','1.25','01.000','']) assert.equal(ambiguousAmount(text,3), false, text);
  assert.equal(ambiguousAmount('1.000',2), false, 'mặt hàng ít số lẻ hơn đã bị từ chối sẵn');
  assert.equal(stockAmount('1,250',3), 1250, 'xác nhận xong vẫn nhập được số cân thật');
});
