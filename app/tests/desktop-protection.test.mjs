import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, renameSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';

const require = createRequire(import.meta.url);
const { openDatabase, openExistingDatabase } = require('../../app-dist/main/db/open-database.js');
const { installAuditCheckpoint } = require('../../app-dist/main/db/audit-checkpoint.js');
const { withTransaction } = require('../../app-dist/main/db/transaction.js');
const { snapshotBeforeUpgrade, writeSqliteBackup } = require('../../app-dist/main/db/sqlite-backup.js');
const { SCHEMA_VERSION } = require('../../app-dist/main/db/schema.js');
const { createAuthHandlers } = require('../../app-dist/main/ipc/auth-handlers.js');
const { DEFAULT_LOGIN_THROTTLE } = require('../../app-dist/main/lan/login-throttle.js');
const { createAuditHandlers } = require('../../app-dist/main/ipc/audit-handlers.js');
const { writeAudit } = require('../../app-dist/main/ipc/shared.js');
const admin = { userId: 'u1', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'desktop' };
// Thay dịch vụ lưu bí mật của hệ điều hành bằng bộ chuyển đổi cho dữ liệu thử.
const sealer = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s), decryptString: b => b.toString() };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qc-protection-'));
  const path = join(dir, 'qc.sqlite');
  const file = join(dir, 'audit-checkpoint.bin');
  const warnings = [];
  const connections = [];
  t.after(() => {
    for (const db of connections) if (db.isOpen) db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function open(source = path) {
    const db = openDatabase(source);
    connections.push(db);
    installAuditCheckpoint(db, dir, sealer, message => warnings.push(message));
    return db;
  }
  return { dir, path, file, open, warnings };
}

test('Máy chính giới hạn đăng nhập sai và mở lại khi hết thời gian chờ', async t => {
  let now = Date.now();
  const auth = createAuthHandlers(fixture(t).open(), () => now);
  const data = { username: 'admin', password: 'fixture-12345' };
  assert.ok((await auth.bootstrapAdmin({ data: { ...data, name: 'Quản trị' } })).ok);
  const invalid = { data: { ...data, password: 'wrong-fixture' } };
  for (let i = 0; i < DEFAULT_LOGIN_THROTTLE.maxPerPair; i++) {
    const result = await auth.login(invalid);
    assert.equal(result.ok, false);
    assert.notEqual(result.error.code, 'too-many-attempts');
  }
  assert.equal((await auth.login({ data })).error.code, 'too-many-attempts');
  now += DEFAULT_LOGIN_THROTTLE.lockMs + 1;
  assert.ok((await auth.login({ data })).ok);
});

test('CSV đầy đủ và lưu trữ giữ nguyên ranh giới ô, xuất văn bản an toàn và không đổi nhật ký', async t => {
  const { open, warnings } = fixture(t);
  const db = open();
  const audit = createAuditHandlers(db);
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2010, 0, 1) });
  const detail = '  +ghi chú, "QC"\nDòng 2';
  writeAudit(db, { ...admin, username: '=text', name: "'Tên", clientId: 'lan:test' }, 'Ghi', detail, '@mẫu');
  t.mock.timers.reset();
  const preview = audit.previewArchive({ data: { months: 12 } }, admin).data;
  assert.equal(preview.csv, audit.exportCsv({}, admin).data);
  const sheet = await new ExcelJS.Workbook().csv.read(Readable.from([preview.csv]));
  const row = sheet.getRow(2);
  assert.equal(row.getCell(3).value, "''Tên");
  assert.equal(row.getCell(4).value, "'=text");
  assert.equal(row.getCell(7).value, "'@mẫu");
  assert.equal(row.getCell(17).value, "'" + detail);
  assert.equal(row.getCell(11).value, 3);
  assert.equal(db.prepare('SELECT detail FROM activity').get().detail, detail);
  assert.ok(audit.archive({ data: { months: 12, previewId: preview.previewId } }, admin).ok);
  assert.ok(audit.verifyChainNow(admin).data.ok);
  assert.deepEqual(warnings, []);
});

test('Mốc ngoài SQLite chỉ đổi khi giao dịch ngoài cùng thành công, khôi phục được tệp chờ', t => {
  const { open, file, warnings } = fixture(t);
  const db = open();
  const original = readFileSync(file);
  assert.throws(() => withTransaction(db, () => { writeAudit(db, admin, 'Thử', 'Huỷ'); throw new Error('rollback'); }), /rollback/);
  assert.deepEqual(readFileSync(file), original);
  withTransaction(db, () => writeAudit(db, admin, 'Thử', 'Lưu'));
  assert.notDeepEqual(readFileSync(file), original);
  db.close();
  renameSync(file, file + '.pending');
  const again = open();
  assert.ok(existsSync(file));
  assert.ok(createAuditHandlers(again).verifyChainNow(admin).data.ok);
  assert.deepEqual(warnings, []);
  mkdirSync(file + '.pending');
  assert.throws(() => writeAudit(again, admin, 'Thử', 'Không ghi được mốc'));
  assert.equal(again.prepare('SELECT COUNT(*) AS n FROM activity').get().n, 1);
});

test('Tệp cũ có chuỗi hợp lệ vẫn báo lệch mốc, không tự ghi đè hoặc cho gỡ nhật ký', t => {
  const { dir, open, file, warnings } = fixture(t);
  const db = open();
  const backup = join(dir, 'snapshot.sqlite');
  writeAudit(db, admin, 'Thử', 'Trước');
  writeSqliteBackup(db, backup);
  writeAudit(db, admin, 'Thử', 'Sau');
  db.close();
  const expected = readFileSync(file);
  const previous = open(backup);
  const audit = createAuditHandlers(previous);
  assert.equal(warnings.length, 1);
  writeAudit(previous, admin, 'Thử', 'Đối chiếu');
  assert.deepEqual(readFileSync(file), expected);
  assert.equal(audit.verifyChainNow(admin).data.ok, false);
  const { previewId } = audit.previewArchive({ data: { months: 12 } }, admin).data;
  assert.equal(audit.archive({ data: { months: 12, previewId } }, admin).error.code, 'audit-integrity');
});

test('Thiếu mốc trên máy đã khởi tạo phải cảnh báo cả khi mở lại', t => {
  const { open, file, warnings } = fixture(t);
  const db = open();
  renameSync(file, file + '.saved');
  assert.equal(createAuditHandlers(db).verifyChainNow(admin).data.ok, false);
  db.close();
  open();
  assert.equal(warnings.length, 2);
  assert.equal(existsSync(file), false);
});

test('Cài thủ công chụp đúng dữ liệu và phiên bản cũ trước nâng cấp, bỏ qua máy mới và phiên bản hiện tại', t => {
  const { path, open } = fixture(t);
  assert.equal(snapshotBeforeUpgrade(path), null);
  const db = open();
  assert.equal(snapshotBeforeUpgrade(path), null);
  const set = db.prepare("UPDATE app_meta SET value=? WHERE key='schemaVersion'");
  set.run(String(SCHEMA_VERSION + 1));
  assert.throws(() => snapshotBeforeUpgrade(path), /phiên bản QC Lab mới hơn/);
  set.run(String(SCHEMA_VERSION - 1));
  writeAudit(db, admin, 'Kiểm tra', 'Trước nâng cấp');
  const copy = openExistingDatabase(snapshotBeforeUpgrade(path), { readOnly: true });
  try {
    assert.equal(copy.prepare("SELECT value FROM backup_info WHERE key='schemaVersion'").get().value, String(SCHEMA_VERSION - 1));
    assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(copy.prepare('SELECT detail FROM activity').get().detail, 'Trước nâng cấp');
    assert.equal(db.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").get().value, String(SCHEMA_VERSION - 1));
  } finally { copy.close(); }
  // Lỗi ghi mô tả bản chụp phải ngăn bước mở kết nối nâng cấp.
  db.exec('CREATE TABLE backup_info(key TEXT, value TEXT)');
  assert.throws(() => snapshotBeforeUpgrade(path), /Đã dừng trước khi nâng cấp/);
  assert.equal(db.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").get().value, String(SCHEMA_VERSION - 1));
});
