import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { stageProtection, prepareProfile, profileStatus, createRecovery, readRecovery } = require('../../app-dist/main/db/protected-profile.js');
const { createBackupHandlers } = require('../../app-dist/main/ipc/backup-handlers.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createAutoBackupFile } = require('../../app-dist/main/db/auto-backup-file.js');
const { buildFirebasePayload, encodeFirebasePayload, decodeFirebasePayload } = require('../../app-dist/main/sync/firebase-payload.js');
const { createFirebaseHandlers } = require('../../app-dist/main/ipc/firebase-handlers.js');
const { signingOptions, verify } = require('../scripts/signed-release.cjs');
const actor = { name: 'Kiểm thử', username: 'admin', userId: 'admin', role: 'admin', clientId: 'app-desktop' };
const sealer = { isEncryptionAvailable: () => true, encryptString: v => Buffer.from(v), decryptString: v => v.toString() };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qc-profile-'));
  const open = [];
  t.after(() => {
    for (const db of open) if (db.open || db.isOpen) db.close();
    rmSync(dir, { force: true, recursive: true });
  });
  function machine(name, key, seed) {
    const home = join(dir, name);
    mkdirSync(home);
    const original = join(home, 'qclab.sqlite');
    const old = openDatabase(original);
    try { seed?.(old, home); } finally { old.close(); }
    const before = readFileSync(original);
    stageProtection(home, key, sealer);
    assert.equal(profileStatus(home), 'pending');
    const profile = prepareProfile(home, sealer);
    const db = openDatabase(profile.dbPath, profile.key);
    open.push(db);
    assert.deepEqual(readFileSync(original), before);
    assert.equal(profileStatus(home), 'active');
    return { home, db, original, dbPath: profile.dbPath, backup: createBackupHandlers(db, home) };
  }
  return { dir, machine };
}
function ok(result) { assert.ok(result.ok, JSON.stringify(result.error)); return result.data; }
const assayName = 'Natri QC-SEC-123';
function seed(db) {
  const config = createConfigHandlers(db);
  const machine = ok(config.saveInstrument({ data: { name: 'Máy QC' } }, actor));
  const assay = ok(config.saveTest({ data: { name: assayName, instrumentId: machine.id, unit: 'mmol/L' } }, actor));
  ok(config.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 140, sd: 2 } }, actor));
  makeOperationalQc(db, { testId: assay.id, instrumentId: machine.id, assignments: [{ level: 1, lotNo: 'QC001' }] });
  ok(createEntryHandlers(db).addPoint({ data: { testId: assay.id, level: 1, date: '2025-06-14', runId: '1', val: 139.5 } }, actor));
}
test('Chuyển dữ liệu QC, mở lại và phục hồi bằng khoá ngoại tuyến trên hồ sơ khác', t => {
  const { dir, machine } = fixture(t);
  const recovery = join(dir, 'offline.qckey');
  const root = createRecovery(join(dir, 'A'), recovery);
  assert.throws(() => createRecovery(join(dir, 'A'), recovery));
  const plain = join(dir, 'old.sqlite');
  const a = machine('A', root, (db, home) => {
    seed(db);
    ok(createBackupHandlers(db, home).exportBackupTo(plain, actor));
  });
  assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, 1);
  assert.ok(readFileSync(a.original).includes(assayName));
  assert.ok(!readFileSync(a.dbPath).includes(assayName));
  assert.ok(!readFileSync(a.dbPath).subarray(0, 16).toString().startsWith('SQLite'));
  assert.throws(() => openDatabase(a.dbPath, randomBytes(32)));
  assert.equal(a.backup.exportBackupTo(a.original, actor).error.code, 'reserved-file');
  const out = join(dir, 'out.sqlite');
  ok(a.backup.exportBackupTo(out, actor));
  assert.ok(!readFileSync(out).includes(assayName));
  const oldSummary = ok(a.backup.verifyBackupFile(plain, actor));
  ok(a.backup.importBackupFrom(plain, { digest: oldSummary.digest }, actor));
  const b = machine('B', readRecovery(recovery));
  const summary = ok(b.backup.verifyBackupFile(out, actor));
  assert.equal(summary.points, 1);
  ok(b.backup.importBackupFrom(out, { digest: summary.digest }, actor));
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, 1);
  assert.equal(b.db.prepare('SELECT name FROM tests').get().name, assayName);
  const count = () => b.db.prepare('SELECT COUNT(*) AS n FROM activity').get().n;
  const before = count();
  const partial = join(dir, 'truncated.sqlite');
  writeFileSync(partial, readFileSync(out).subarray(0, -1));
  assert.equal(b.backup.verifyBackupFile(partial, actor).ok, false);
  assert.equal(b.backup.importBackupFrom(partial, { digest: summary.digest }, actor).ok, false);
  assert.equal(count(), before);
  assert.equal(readdirSync(b.home).some(file => file.endsWith('.tmp')), false);
  b.db.close();
  const reopened = prepareProfile(b.home, sealer);
  const check = openDatabase(reopened.dbPath, reopened.key);
  try { assert.equal(check.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, 1); } finally { check.close(); }
  renameSync(join(b.home, 'qc-protection-v1.bin'), join(b.home, 'key-away'));
  assert.throws(() => prepareProfile(b.home, sealer), /Đã dừng/);
});
test('Không tự chuyển đổi, không tạo khoá thay thế, không thay tệp gốc khi thiếu điều kiện', t => {
  const { dir } = fixture(t);
  const file = join(dir, 'qclab.sqlite');
  assert.deepEqual(prepareProfile(dir, sealer), { dbPath: file });
  assert.equal(existsSync(file), false);
  assert.throws(() => createRecovery(dir, join(dir, 'same.qckey')));
  const root = randomBytes(32);
  assert.throws(() => stageProtection(dir, root, { isEncryptionAvailable: () => false }));
  assert.equal(profileStatus(dir), 'plain');
  stageProtection(dir, root, sealer);
  assert.throws(() => prepareProfile(dir, sealer));
  assert.equal(existsSync(file), false);
  const db = openDatabase(file);
  db.prepare("UPDATE app_meta SET value='9999' WHERE key='schemaVersion'").run();
  db.close();
  const before = readFileSync(file);
  assert.throws(() => prepareProfile(dir, sealer));
  assert.deepEqual(readFileSync(file), before);
  assert.equal(profileStatus(dir), 'pending');
  assert.equal(existsSync(join(dir, 'qclab.protected.sqlite')), false);
});
test('Sao lưu nền dùng khoá đúng, từ chối khoá khác và giữ nguyên bản hợp lệ', async t => {
  const { dir, machine } = fixture(t);
  const key = randomBytes(32);
  const a = machine('A', key, seed);
  const request = { dbPath: a.dbPath, workDir: join(dir, 'work'), folder: join(dir, 'auto'), fileName: 'copy.sqlite',
    protectionKey: new Uint8Array(key), prefix: 'qclab-tu-dong-test-', keep: 14 };
  const result = await createAutoBackupFile(request);
  assert.ok(result.ok, result.message);
  assert.equal(ok(a.backup.verifyBackupFile(result.path, actor)).points, 1);
  const original = readFileSync(result.path);
  assert.equal(original.includes(assayName), false);
  const b = machine('B', randomBytes(32));
  assert.equal(b.backup.verifyBackupFile(result.path, actor).ok, false);
  assert.equal((await createAutoBackupFile({ ...request, protectionKey: randomBytes(32) })).ok, false);
  assert.deepEqual(readFileSync(result.path), original);
});
test('Firebase mã hoá cả gói và xác thực khoá, tiếp tục đọc bản v2', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  seed(db);
  const key = randomBytes(32);
  const data = buildFirebasePayload(db);
  const json = encodeFirebasePayload(data, key);
  assert.equal(json.includes(assayName), false);
  const value = JSON.parse(json);
  assert.equal(value._version, 3);
  assert.deepEqual(decodeFirebasePayload(value, key), JSON.parse(JSON.stringify(data)));
  assert.deepEqual(decodeFirebasePayload(value, randomBytes(32)), {});
  assert.deepEqual(decodeFirebasePayload(value), {});
  assert.deepEqual(decodeFirebasePayload(JSON.parse(encodeFirebasePayload(data)), key).backup, JSON.parse(JSON.stringify(data.backup)));
  assert.notEqual(encodeFirebasePayload(data, key), json);
});
test('Firebase tự đẩy có đối chiếu phiên bản, dừng khi khoá máy khác không khớp', async t => {
  const { machine } = fixture(t);
  const root = randomBytes(32);
  const a = machine('cloud', root);
  let writes = 0;
  let remote = null;
  const client = {
    signIn: async () => ({ idToken: 'test', refreshToken: 'test', uid: 'user', expiresAt: Date.now() + 3600000 }),
    read: async (_c, _n, _t, version) => { version?.('"etag"'); return remote; },
    writeJson: async (_c, _n, _t, text, version) => {
      assert.equal(version, '"etag"');
      remote = JSON.parse(text);
      writes++;
    },
  };
  const firebase = createFirebaseHandlers(a.db, a.home, client);
  const config = JSON.stringify({ apiKey: 'test-key', authDomain: 'test.firebaseapp.com', databaseURL: 'https://test-default-rtdb.firebaseio.com', projectId: 'test', appId: '1:test:web:x' });
  ok(await firebase.connect({ data: { labCode: 'khoaXN', email: 'qc@example.test', password: 'secret', config } }, actor));
  assert.equal(remote._version, 3);
  assert.equal(writes, 1);
  const other = JSON.parse(encodeFirebasePayload(buildFirebasePayload(a.db), randomBytes(32)));
  remote = other;
  assert.equal((await firebase.sync({ data: { direction: 'push' } }, actor)).ok, false);
  assert.equal(writes, 1);
  assert.deepEqual(remote, other);
  firebase.disconnect(actor);
});

test('Đóng gói không ký khi chưa cấu hình, kể cả biến rỗng của GitHub Actions', () => {
  assert.equal(signingOptions({}), null);
  assert.equal(signingOptions({ QCLAB_PUBLISHER: '', QCLAB_SIGNING_ENDPOINT: '', QCLAB_SIGNING_ACCOUNT: '',
    QCLAB_SIGNING_PROFILE: '', QCLAB_REQUIRE_SIGNING: '' }), null);
  assert.equal(signingOptions({ QCLAB_REQUIRE_SIGNING: '0' }), null);
});

test('Không tự chuyển sang bản chưa ký khi cấu hình ký thiếu, sai hoặc yêu cầu bắt buộc ký', () => {
  for (const options of [
    { QCLAB_REQUIRE_SIGNING: '1' }, { QCLAB_SIGNING_THUMBPRINT: 'A'.repeat(40) },
    { QCLAB_SIGNING_PROFILE: 'profile' }, { QCLAB_SIGNING_ACCOUNT: 'account' },
    { QCLAB_SIGNING_ENDPOINT: 'https://eus.codesigning.azure.net' }, { WIN_CSC_LINK: 'test' }, { CSC_LINK: 'test' },
  ]) assert.throws(() => signingOptions(options), /QCLAB_PUBLISHER/);
  assert.throws(() => signingOptions({ QCLAB_REQUIRE_SIGNING: 'invalid' }), /QCLAB_REQUIRE_SIGNING/);
  const env = { QCLAB_PUBLISHER: 'QC Lab' };
  assert.throws(() => signingOptions(env));
  assert.throws(() => signingOptions({ ...env, QCLAB_REQUIRE_SIGNING: '0', QCLAB_SIGNING_ACCOUNT: 'account' }));
  assert.throws(() => signingOptions({ ...env, QCLAB_SIGNING_PROFILE: 'profile', QCLAB_SIGNING_THUMBPRINT: 'A'.repeat(40) }));
  assert.throws(() => signingOptions({ ...env, QCLAB_SIGNING_THUMBPRINT: 'abc' }));
});

test('Khi bật ký vẫn kiểm tra chứng thư Windows và hỗ trợ Microsoft Artifact Signing', () => {
  const env = { QCLAB_PUBLISHER: 'QC Lab' };
  const local = signingOptions({ ...env, QCLAB_REQUIRE_SIGNING: '1', QCLAB_SIGNING_THUMBPRINT: 'A'.repeat(40) });
  assert.deepEqual(local.signtoolOptions.signingHashAlgorithms, ['sha256']);
  const remote = signingOptions({ ...env, QCLAB_SIGNING_ENDPOINT: 'https://eus.codesigning.azure.net',
    QCLAB_SIGNING_ACCOUNT: 'account', QCLAB_SIGNING_PROFILE: 'profile' });
  assert.equal(remote.azureSignOptions.publisherName, 'QC Lab');
  if (process.platform === 'win32') assert.throws(() => verify(fileURLToPath(import.meta.url), { ...process.env, ...env }), /Missing valid timestamped signature/);
});
