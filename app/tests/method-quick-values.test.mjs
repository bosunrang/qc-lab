import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createMethodHandlers } = require('../../app-dist/main/ipc/method-handlers.js');
const { createAccessGate } = require('../../app-dist/main/ipc/access-gate.js');
const { addChangeListener } = require('../../app-dist/main/ipc/shared.js');
const actor = { userId: 'specimen-tech', username: 'ktv', name: 'Kỹ thuật viên', role: 'technician', clientId: 'test' };

for (const [type, field, first] of [
  ['principle', 'Nguyên lý', 'ISE trực tiếp'],
  ['reagent', 'Hệ thuốc thử', 'Hệ thuốc thử điện giải'],
]) test(`${field} EP15: ưu tiên danh mục, thêm không trùng và lưu danh sách riêng`, () => {
  const db = openDatabase(':memory:');
  try {
    db.exec(`INSERT INTO instruments(id,name) VALUES ('quick-machine','Máy thử');
      INSERT INTO tests(id,name,instrument_id,method,reagent) VALUES ('quick-test','Xét nghiệm thử','quick-machine','Nguyên lý đã khai','Thuốc thử đã khai');`);
    db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?)').run('method_specimens', '["Mẫu riêng đã lưu"]');
    const api = createMethodHandlers(db);
    const initial = api.listQuickValues({ type }).data;
    assert.equal(initial[0], type === 'principle' ? 'Nguyên lý đã khai' : 'Thuốc thử đã khai');
    assert.ok(initial.includes(first));
    assert.equal(api.addQuickListValue({ type, value: '  Tên bổ sung  ' }, actor).data.value, 'Tên bổ sung');
    assert.equal(api.addQuickListValue({ type, value: 'TEN BO SUNG' }, actor).data.value, 'Tên bổ sung');
    assert.deepEqual(createMethodHandlers(db).listQuickValues({ type }).data, [...initial, 'Tên bổ sung']);
    assert.deepEqual(api.listQuickValues({ type: 'specimen' }).data, ['Mẫu riêng đã lưu']);
    const other = type === 'principle' ? 'reagent' : 'principle';
    assert.equal(api.listQuickValues({ type: other }).data.includes('Tên bổ sung'), false);
    api.removeQuickListValue({ type, value: initial[0] }, actor);
    api.removeQuickListValue({ type, value: 'Tên bổ sung' }, actor);
    assert.deepEqual(createMethodHandlers(db).listQuickValues({ type }).data, initial.slice(1));
    assert.equal(api.removeQuickListValue({ type, value: 'Tên bổ sung' }, actor).error.code, 'not-found');
    for (const value of ['', ' ', null, true, {}, 123]) assert.equal(api.addQuickListValue({ type, value }, actor).ok, false);
    assert.equal(api.addQuickListValue({ type, value: 'Tên khác' }, { ...actor, role: 'viewer' }).error.code, 'forbidden');
    assert.equal(api.removeQuickListValue({ type, value: first }, { ...actor, role: 'viewer' }).error.code, 'forbidden');
  } finally { db.close(); }
});

test('chọn nhanh EP15 từ chối loại danh sách lạ và giữ danh sách rỗng do người dùng đã xoá', () => {
  const db = openDatabase(':memory:');
  try {
    const api = createMethodHandlers(db);
    for (const type of [null, 'unknown', '__proto__', {}, true]) {
      assert.equal(api.listQuickValues({ type }).error.code, 'invalid-type');
      assert.equal(api.addQuickListValue({ type, value: 'Tên mới' }, actor).error.code, 'invalid-type');
      assert.equal(api.removeQuickListValue({ type, value: 'Tên mới' }, actor).error.code, 'invalid-type');
    }
    for (const type of ['specimen', 'principle', 'reagent']) {
      for (const value of api.listQuickValues({ type }).data) api.removeQuickListValue({ type, value }, actor);
      assert.deepEqual(createMethodHandlers(db).listQuickValues({ type }).data, []);
    }
  } finally { db.close(); }
});

test('loại mẫu EP15: chọn sẵn, thêm không trùng, lưu bền và xoá đúng tên khi danh sách thay đổi', () => {
  const db = openDatabase(':memory:');
  const events = [];
  const stop = addChangeListener((event) => { if (event.tables.includes('app_meta')) events.push(event); });
  try {
    const api = createMethodHandlers(db);
    const defaults = ['Huyết thanh', 'Huyết tương', 'Máu toàn phần', 'Nước tiểu'];
    assert.deepEqual(api.listQuickValues({ type: 'specimen' }).data, defaults);
    const added = api.addQuickListValue({ type: 'specimen', value: '  Dịch não tuỷ  ' }, actor);
    assert.equal(added.ok, true);
    assert.equal(added.data.value, 'Dịch não tuỷ');
    assert.deepEqual(createMethodHandlers(db).listQuickValues({ type: 'specimen' }).data, [...defaults, 'Dịch não tuỷ']);
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].tables, ['app_meta']);
    const auditCount = () => db.prepare('SELECT COUNT(*) AS n FROM activity').get().n;
    const count = auditCount();
    assert.equal(api.addQuickListValue({ type: 'specimen', value: 'dich nao tuy' }, actor).data.value, 'Dịch não tuỷ');
    assert.equal(auditCount(), count);
    assert.equal(events.length, 1);
    for (const value of ['', ' ', null, true, {}, 123]) assert.equal(api.addQuickListValue({ type: 'specimen', value }, actor).ok, false);
    api.removeQuickListValue({ type: 'specimen', value: 'Huyết thanh' }, actor);
    api.removeQuickListValue({ type: 'specimen', value: 'Dịch não tuỷ' }, actor);
    assert.deepEqual(api.listQuickValues({ type: 'specimen' }).data, defaults.slice(1));
    assert.equal(api.removeQuickListValue({ type: 'specimen', value: 'Dịch não tuỷ' }, actor).error.code, 'not-found');
    assert.equal(db.prepare("SELECT value FROM app_meta WHERE key='reagent_quick_sampleType'").get(), undefined);
  } finally { stop(); db.close(); }
});

test('loại mẫu EP15: kiểm quyền trước dữ liệu và hoàn nguyên cả danh sách khi ghi nhật ký lỗi', () => {
  const db = openDatabase(':memory:');
  const events = [];
  const stop = addChangeListener((event) => events.push(event));
  try {
    const api = createMethodHandlers(db);
    assert.equal(api.addQuickListValue(null, { ...actor, role: 'viewer' }).error.code, 'forbidden');
    assert.equal(api.removeQuickListValue(null, { ...actor, role: 'viewer' }).error.code, 'forbidden');
    const original = api.listQuickValues({ type: 'specimen' }).data;
    db.exec("CREATE TRIGGER fail_specimen_audit BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT, 'audit-failed'); END;");
    assert.throws(() => api.addQuickListValue({ type: 'specimen', value: 'Dịch não tuỷ' }, actor), /audit-failed/);
    assert.deepEqual(api.listQuickValues({ type: 'specimen' }).data, original);
    assert.deepEqual(events, []);
    db.exec('DROP TRIGGER fail_specimen_audit');
    db.prepare('INSERT INTO users(id,username,name,pass_hash,role,page_perms_json,active,must_change_password) VALUES(?,?,?,?,?,?,1,0)')
      .run(actor.userId, actor.username, actor.name, 'test', actor.role, '["method"]');
    const gate = createAccessGate(db);
    for (const channel of ['method:listQuickValues', 'method:addQuickValue', 'method:removeQuickValue']) {
      assert.doesNotThrow(() => gate.guard(channel, { actor: () => actor }));
    }
    db.prepare('UPDATE users SET page_perms_json=? WHERE id=?').run('["reagent"]', actor.userId);
    assert.throws(() => gate.guard('method:addQuickValue', { actor: () => actor }));
  } finally { stop(); db.close(); }
});
