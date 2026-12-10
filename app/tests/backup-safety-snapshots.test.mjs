import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listActivity } from './helpers/activity.mjs';
import { ensureUser, must } from './helpers/nce-flow.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const require = createRequire(import.meta.url);
const { openDatabase, openExistingDatabase } = require('../../app-dist/main/db/open-database.js');
const { SCHEMA_VERSION } = require('../../app-dist/main/db/schema.js');
const { BACKUP_FILE_FORMAT } = require('../../app-dist/main/domain/backup.js');
const { verifyAuditChain } = require('../../app-dist/main/domain/audit-chain.js');
const { createBackupHandlers } = require('../../app-dist/main/ipc/backup-handlers.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createFirebaseHandlers } = require('../../app-dist/main/ipc/firebase-handlers.js');
const { createSettingsHandlers } = require('../../app-dist/main/ipc/settings-handlers.js');
const { buildFirebasePayload } = require('../../app-dist/main/sync/firebase-payload.js');

const admin = { userId: 'admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
const localMachine = 'Máy đang dùng trước thao tác';

function scenario(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'qclab-safety-snapshot-'));
  const dbPath = path.join(dir, 'qc-lab.sqlite');
  const db = openDatabase(dbPath);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  ensureUser(db, admin);
  return { db, dbPath, dir, backup: createBackupHandlers(db, dir) };
}

function seedQc(db, machineName, value) {
  const config = createConfigHandlers(db);
  const machine = must(config.saveInstrument({ data: { name: machineName } }, admin), 'lưu máy');
  const assay = must(config.saveTest({ data: { name: 'Natri', instrumentId: machine.id, unit: 'mmol/L' } }, admin), 'lưu xét nghiệm');
  must(config.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 140, sd: 2 } }, admin), 'lưu mức QC');
  makeOperationalQc(db, { testId: assay.id, instrumentId: machine.id, assignments: [{ level: 1, lotNo: 'LOT-NA' }] });
  const point = must(createEntryHandlers(db).addPoint({ data: {
    testId: assay.id, level: 1, date: '2025-06-14', runId: '1', val: value,
  } }, admin), 'nhập điểm QC');
  return { machineName, testId: assay.id, pointId: point.id, value };
}

const instruments = (db) => createConfigHandlers(db).listInstruments().map(({ name }) => name);

function verifyAndRecover({ db, backup }, snapshot, expected) {
  assert.equal(path.extname(snapshot), '.sqlite');
  const beforeVerify = { instruments: instruments(db), audit: listActivity(db) };
  const checked = must(backup.verifyBackupFile(snapshot, admin), 'kiểm tra tệp an toàn');
  assert.equal(checked.points, 1);
  assert.equal(checked.schemaVersion, SCHEMA_VERSION);
  assert.equal(checked.legacy, false);
  assert.ok(checked.bytes > 0 && Number.isFinite(Date.parse(checked.createdAt)));
  const copy = openExistingDatabase(snapshot, { readOnly: true });
  try {
    assert.equal(copy.prepare("SELECT value FROM backup_info WHERE key='format'").get().value, BACKUP_FILE_FORMAT);
  } finally {
    copy.close();
  }
  assert.deepEqual({ instruments: instruments(db), audit: listActivity(db) }, beforeVerify, 'kiểm tra không ghi vào CSDL đang dùng');

  must(backup.importBackupFrom(snapshot, { keepAccounts: true }, admin), 'phục hồi từ tệp an toàn');
  assert.deepEqual(instruments(db), [expected.machineName]);
  const points = createEntryHandlers(db).queryPoints(expected.testId, 1);
  assert.deepEqual(points.map(({ id, val }) => [id, val]), [[expected.pointId, expected.value]]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='backup_info'").get().n, 0);
  const audit = listActivity(db);
  assert.equal(audit[0].type, 'Phục hồi từ bản sao lưu');
  assert.ok(audit.some(({ type, detail }) => type === 'Nhập QC' && detail.includes(String(expected.value))));
  assert.equal(verifyAuditChain(audit.reverse(), '').ok, true);
}

test('bản an toàn trước phục hồi được kiểm tra và phục hồi lại qua luồng sao lưu', (t) => {
  const fixture = scenario(t);
  const local = seedQc(fixture.db, localMachine, 140.25);
  const incoming = path.join(fixture.dir, 'incoming.sqlite');
  const source = openDatabase(':memory:');
  try {
    seedQc(source, 'Máy của bản sao lưu', 141.25);
    must(createBackupHandlers(source, fixture.dir).exportBackupTo(incoming, admin), 'xuất bản sao lưu để phục hồi');
  } finally {
    source.close();
  }

  const { preRestoreSnapshotPath } = must(fixture.backup.importBackupFrom(incoming, { keepAccounts: true }, admin), 'phục hồi bản sao từ nguồn khác');
  assert.deepEqual(instruments(fixture.db), ['Máy của bản sao lưu']);
  assert.ok(listActivity(fixture.db, 1)[0].detail.includes(preRestoreSnapshotPath));
  verifyAndRecover(fixture, preRestoreSnapshotPath, local);
});

test('bản an toàn trước xoá dữ liệu thử phục hồi được và giữ cờ vận hành của máy', (t) => {
  const fixture = scenario(t);
  const local = seedQc(fixture.db, localMachine, 139.75);
  const { preResetSnapshotPath } = must(fixture.backup.resetOperationalData(admin), 'xoá dữ liệu thử');
  assert.deepEqual(instruments(fixture.db), []);
  const resetAudit = listActivity(fixture.db, 1)[0];
  assert.equal(resetAudit.type, 'Xoá sạch dữ liệu');
  assert.ok(resetAudit.detail.includes(preResetSnapshotPath));

  const mode = must(createSettingsHandlers(fixture.db, fixture.dbPath).enableOperationMode(admin), 'bật chế độ vận hành sau khi xoá dữ liệu thử');
  verifyAndRecover(fixture, preResetSnapshotPath, local);
  assert.deepEqual(fixture.backup.backupStatus().operationMode, mode);
  const denied = fixture.backup.resetOperationalData(admin);
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, 'operation-mode');
});

test('bản an toàn trước khi tải Firebase phục hồi được điểm QC cục bộ trước đồng bộ', async (t) => {
  const fixture = scenario(t);
  const local = seedQc(fixture.db, localMachine, 140.5);
  const source = openDatabase(':memory:');
  let remote;
  try {
    seedQc(source, 'Máy của bản Firebase', 141.5);
    remote = buildFirebasePayload(source);
  } finally {
    source.close();
  }

  const client = {
    async signIn() { return { idToken: 'token-thử', refreshToken: 'refresh-thử', uid: 'uid-thử', expiresAt: Date.now() + 3_600_000 }; },
    async read() { return remote; },
    async writeJson(_config, _code, _token, json) { remote = JSON.parse(json); },
    uploadUrl: () => 'https://test-default-rtdb.firebaseio.com/qclab-shared/x.json',
  };
  const firebase = createFirebaseHandlers(fixture.db, fixture.dir, client);
  const config = JSON.stringify({ apiKey: 'test-key', authDomain: 'test.firebaseapp.com', databaseURL: 'https://test-default-rtdb.firebaseio.com', projectId: 'test', appId: '1:test:web:x' });
  assert.equal(must(await firebase.connect({ data: { labCode: 'khoaXN', email: 'qc@example.test', password: 'test-only', config } }, admin), 'kết nối Firebase giả').state, 'conflict');
  assert.equal(must(await firebase.sync({ data: { direction: 'pull' } }, admin), 'tải dữ liệu Firebase').state, 'pulled');
  assert.deepEqual(instruments(fixture.db), ['Máy của bản Firebase']);

  const files = readdirSync(fixture.dir).filter((name) => name.startsWith('pre-firebase-pull-') && name.endsWith('.sqlite'));
  assert.equal(files.length, 1);
  const snapshot = path.join(fixture.dir, files[0]);
  const audit = listActivity(fixture.db, 1)[0];
  assert.equal(audit.type, 'Tải dữ liệu từ Firebase');
  assert.ok(audit.detail.includes(snapshot));
  verifyAndRecover(fixture, snapshot, local);
});

test('bản an toàn SQLite cũ còn tên gốc có thể phục hồi dù đã chuyển thư mục', (t) => {
  const fixture = scenario(t);
  const local = seedQc(fixture.db, localMachine, 140.25);
  const otherDir = path.join(fixture.dir, 'luu-tru');
  mkdirSync(otherDir);
  const created = Date.now();
  const oldCopies = ['pre-restore-backup', 'pre-reset-backup', 'pre-firebase-pull'].map(prefix => {
    const target = path.join(otherDir, `${prefix}-${created}.sqlite`);
    fixture.db.prepare('VACUUM INTO ?').run(target);
    const check = must(fixture.backup.verifyBackupFile(target, admin), 'kiểm tra bản an toàn cũ');
    assert.equal(check.createdAt, new Date(created).toISOString());
    assert.equal(check.points, 1);
    return target;
  });

  // Tệp SQLite không đúng mẫu tên hoặc không có schema QC Lab không đi qua
  // đường tương thích. Tệp có bảng mô tả bị hỏng cũng không đi đường này.
  const renamed = path.join(otherDir, 'co-so-du-lieu.sqlite');
  copyFileSync(oldCopies[0], renamed);
  assert.equal(fixture.backup.verifyBackupFile(renamed, admin).error.code, 'wrong-format');
  const unrelated = path.join(otherDir, `pre-reset-backup-${created + 1}.sqlite`);
  const raw = openDatabase(':memory:');
  try {
    raw.exec('DROP TABLE activity');
    raw.prepare('VACUUM INTO ?').run(unrelated);
  } finally { raw.close(); }
  assert.equal(fixture.backup.verifyBackupFile(unrelated, admin).error.code, 'wrong-format');
  const corruptMeta = openExistingDatabase(oldCopies[1], { readOnly: false });
  try { corruptMeta.exec("CREATE TABLE backup_info(key TEXT, value TEXT); INSERT INTO backup_info VALUES('format','sai-dinh-dang');"); }
  finally { corruptMeta.close(); }
  assert.equal(fixture.backup.verifyBackupFile(oldCopies[1], admin).error.code, 'wrong-format');

  must(fixture.backup.resetOperationalData(admin), 'xoá dữ liệu thử');
  must(fixture.backup.importBackupFrom(oldCopies[0], { keepAccounts: true }, admin), 'phục hồi bản an toàn cũ');
  assert.deepEqual(instruments(fixture.db), [local.machineName]);
  assert.deepEqual(createEntryHandlers(fixture.db).queryPoints(local.testId, 1).map(({ id, val }) => [id, val]), [[local.pointId, local.value]]);
});

test('ghi phần mô tả bản an toàn thất bại thì giữ dữ liệu và dọn tệp tạm', (t) => {
  const fixture = scenario(t);
  const local = seedQc(fixture.db, localMachine, 140.5);
  // Mô phỏng lỗi ngay sau khi VACUUM tạo tệp tạm, trước khi công bố bản sao.
  fixture.db.exec('CREATE TABLE backup_info(key TEXT, value TEXT)');
  const auditBefore = listActivity(fixture.db);
  const result = fixture.backup.resetOperationalData(admin);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'snapshot-failed');
  assert.deepEqual(instruments(fixture.db), [local.machineName]);
  assert.deepEqual(listActivity(fixture.db), auditBefore);
  assert.deepEqual(readdirSync(fixture.dir).filter(name => name.startsWith('pre-reset-backup-')), []);
});
