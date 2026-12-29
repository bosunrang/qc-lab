// Migration schema có đánh số. Trước 2026-09-25 SCHEMA_VERSION đứng yên ở 1
// dù schema đã thêm khoảng 10 cột: chốt chặn "backup từ phiên bản mới hơn"
// không bao giờ kích hoạt, và dữ liệu cũ vừa phục hồi chỉ được chuẩn hoá ở lần
// khởi động sau. Phục hồi JSON còn gán NULL cho cột mà backup chưa có, nên vỡ
// ràng buộc NOT NULL (ví dụ `users.avatar`).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { applySchema, readSchemaVersion, SCHEMA_VERSION } = require('../../app-dist/main/db/schema.js');
const { dumpAllTables, restoreAllTables, recordsLostByRestore } = require('../../app-dist/main/db/table-io.js');

const columns = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

test('CSDL mới: chạy đủ mọi bước, ghi đúng phiên bản, có dòng hồ sơ đơn vị', () => {
  const db = openDatabase(':memory:');
  assert.ok(SCHEMA_VERSION >= 2);
  assert.equal(readSchemaVersion(db), SCHEMA_VERSION);
  assert.ok(columns(db, 'tests').includes('eflm_tea'), 'cột chỉ thêm bằng migration cũng có ở CSDL mới');
  assert.ok(columns(db, 'tea_ref_level_defaults').includes('tea'), 'phải có TEa theo số mức QC của analyte');
  assert.deepEqual(columns(db, 'tea_ref_levels'), [], 'bảng TEa theo xét nghiệm–máy của bản phát triển đã bỏ');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM lab WHERE id=1').get().n, 1);
});

test('CSDL cũ (phiên bản 1) thiếu cột: được nâng cấp, chạy lại không đổi gì', () => {
  const db = openDatabase(':memory:');
  db.exec('ALTER TABLE users DROP COLUMN avatar');
  db.prepare("UPDATE app_meta SET value='1' WHERE key='schemaVersion'").run();
  applySchema(db);
  assert.ok(columns(db, 'users').includes('avatar'));
  assert.equal(readSchemaVersion(db), SCHEMA_VERSION);
  applySchema(db);
  assert.equal(readSchemaVersion(db), SCHEMA_VERSION);
});

test('Nâng từ 29 giữ hồ sơ và sự kiện nhập tay, không gán lô kho theo số trùng', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  db.exec(`
    ALTER TABLE reagent_tests DROP COLUMN inventory_lot_id;
    ALTER TABLE instrument_events DROP COLUMN inventory_lot_id;
    ALTER TABLE instrument_events DROP COLUMN comparison_id;
    ALTER TABLE instrument_events DROP COLUMN exemption_reason;
    UPDATE app_meta SET value='29' WHERE key='schemaVersion';
    INSERT INTO instruments(id,name) VALUES ('m1','Máy thử');
    INSERT INTO reagent_tests(id,lot_new,extra_json) VALUES ('c1','X12','{"test":1}');
    INSERT INTO instrument_events(id,instrument_id,kind,event_date,lot_new,note)
      VALUES ('e1','m1','reagent_lot','2026-09-01','X12','Dữ liệu cũ');
  `);
  applySchema(db);
  applySchema(db);
  const event = db.prepare("SELECT * FROM instrument_events WHERE id='e1'").get();
  const row = db.prepare("SELECT * FROM reagent_tests WHERE id='c1'").get();
  assert.deepEqual([event.note, event.lot_new, event.inventory_lot_id, event.comparison_id, event.exemption_reason],
    ['Dữ liệu cũ','X12','','','']);
  assert.deepEqual([row.lot_new, row.extra_json, row.inventory_lot_id], ['X12','{"test":1}','']);
});

test('CSDL từ phiên bản mới hơn app: từ chối mở', () => {
  const db = openDatabase(':memory:');
  db.prepare("UPDATE app_meta SET value=? WHERE key='schemaVersion'").run(String(SCHEMA_VERSION + 1));
  assert.throws(() => applySchema(db), /phiên bản QC Lab mới hơn/);
});

test('schema 11 thêm nguồn TEa vận hành riêng và giữ nguyên lựa chọn/giá trị cũ', () => {
  const db = openDatabase(':memory:');
  try {
    db.prepare("INSERT INTO instruments(id,name) VALUES ('tea-machine','Máy')").run();
    db.prepare("INSERT INTO tests(id,name,instrument_id,tea_source,tea) VALUES ('tea-test','Sodium','tea-machine','ricos',0.73)").run();
    db.exec('ALTER TABLE tests DROP COLUMN operational_tea_source');
    db.prepare("UPDATE app_meta SET value='11' WHERE key='schemaVersion'").run();
    applySchema(db);
    const read = () => db.prepare("SELECT tea_source,tea,operational_tea_source FROM tests WHERE id='tea-test'").get();
    assert.deepEqual({ ...read() }, { tea_source: 'ricos', tea: 0.73, operational_tea_source: '' });
    db.prepare("UPDATE tests SET operational_tea_source='clia' WHERE id='tea-test'").run();
    applySchema(db);
    assert.equal(read().operational_tea_source, 'clia');
  } finally { db.close(); }
});

test('phục hồi dữ liệu cũ: cột thiếu nhận mặc định, dữ liệu được chuẩn hoá ngay', () => {
  const source = openDatabase(':memory:');
  source.prepare("INSERT INTO users(id,username,name,initials,role,pass_hash,active,must_change_password) VALUES ('u1','ktv','KTV','K','technician','x',1,0)").run();
  source.prepare("INSERT INTO actions(id,date,nce_id,error_type) VALUES ('a1','2026-09-01','NCE-1','SE — Sai số hệ thống')").run();
  const data = dumpAllTables(source);
  // Bản xuất từ phiên bản 1: chưa có cột avatar, số phiên bản cũ.
  for (const row of data.users) delete row.avatar;
  data.app_meta = data.app_meta.map((row) => (row.key === 'schemaVersion' ? { ...row, value: '1' } : row));

  const target = openDatabase(':memory:');
  restoreAllTables(target, data);
  assert.equal(target.prepare("SELECT avatar FROM users WHERE id='u1'").get().avatar, '', 'cột thiếu nhận giá trị mặc định');
  assert.equal(target.prepare("SELECT error_type FROM actions WHERE id='a1'").get().error_type, 'SE', 'chuẩn hoá ngay, không đợi khởi động lại');
  assert.equal(readSchemaVersion(target), SCHEMA_VERSION);
});

test('phục hồi giữ nguyên hồ sơ đã ký và tệp của phân hệ đã gỡ', () => {
  const source = openDatabase(':memory:');
  const target = openDatabase(':memory:');
  try {
    const empty = dumpAllTables(target);
    source.exec(`
      INSERT INTO method_studies
        (id,study_code,revision,test_id,test_name,instrument_id,instrument_name,unit,principle,reagent,
         owner_name,status,created_at,updated_at,plan_json,runs_json,signed_json)
        VALUES ('s','HS-01',1,'','Na','i','Máy','mmol/L','','','KTV','signed',
                '2026-11-01','2026-11-02','{}','[]','{"template":"BM-01 v1"}');
      INSERT INTO method_study_events
        (id,study_id,seq,kind,actor_name,created_at,note,source_name,source_content)
        VALUES ('e','s',1,'attach','KTV','2026-11-01','','nguon.xlsx','YWJj');
    `);
    const saved = dumpAllTables(source);
    restoreAllTables(target, saved);
    const restored = dumpAllTables(target);
    const losses = recordsLostByRestore(target, { kind: 'json', data: empty });
    for (const table of ['method_studies', 'method_study_events']) {
      assert.deepEqual(restored[table], saved[table]);
      assert.equal(losses.find(loss => loss.table === table)?.count, 1);
    }
  } finally {
    source.close();
    target.close();
  }
});

test('phục hồi dữ liệu từ phiên bản mới hơn: huỷ cả lần phục hồi', () => {
  const source = openDatabase(':memory:');
  source.prepare("INSERT INTO instruments(id,name) VALUES ('i1','Máy từ tương lai')").run();
  const data = dumpAllTables(source);
  data.app_meta = data.app_meta.map((row) => (row.key === 'schemaVersion' ? { ...row, value: String(SCHEMA_VERSION + 1) } : row));
  const target = openDatabase(':memory:');
  target.prepare("INSERT INTO instruments(id,name) VALUES ('i0','Máy hiện có')").run();
  assert.throws(() => restoreAllTables(target, data), /phiên bản QC Lab mới hơn/);
  assert.deepEqual(target.prepare('SELECT name FROM instruments').all().map((r) => r.name), ['Máy hiện có'], 'dữ liệu hiện có giữ nguyên');
  assert.equal(readSchemaVersion(target), SCHEMA_VERSION);
});

test('phục hồi từ tệp sao lưu SQLite cũ: dữ liệu được nâng cấp ngay', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { DatabaseSync } = await import('node:sqlite');
  const { createBackupHandlers } = require('../../app-dist/main/ipc/backup-handlers.js');
  const admin = { userId: 'u', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'c' };
  const dir = mkdtempSync(join(tmpdir(), 'qclab-mig-'));
  const source = openDatabase(':memory:');
  source.prepare("INSERT INTO actions(id,date,nce_id,error_type) VALUES ('a1','2026-09-01','NCE-1','RE — Sai số ngẫu nhiên')").run();
  const file = join(dir, 'cu.sqlite');
  assert.equal(createBackupHandlers(source, dir).exportBackupTo(file, admin).ok, true);
  // Biến tệp thành bản xuất từ phiên bản 1 chưa chuẩn hoá mã loại sai số.
  const old = new DatabaseSync(file);
  old.prepare("UPDATE app_meta SET value='1' WHERE key='schemaVersion'").run();
  old.prepare("UPDATE backup_info SET value='1' WHERE key='schemaVersion'").run();
  old.close();
  const target = openDatabase(':memory:');
  const restored = createBackupHandlers(target, dir).importBackupFrom(file, admin);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.equal(target.prepare("SELECT error_type FROM actions WHERE id='a1'").get().error_type, 'RE');
  assert.equal(readSchemaVersion(target), SCHEMA_VERSION);
});
