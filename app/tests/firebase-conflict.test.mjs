import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { must } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createFirebaseHandlers } = require('../../app-dist/main/ipc/firebase-handlers.js');
const { setCloudChangeNotifier } = require('../../app-dist/main/ipc/shared.js');
const { buildFirebasePayload } = require('../../app-dist/main/sync/firebase-payload.js');

const actor = { userId: 'admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
const configText = JSON.stringify({ apiKey: 'test-key', authDomain: 'test.firebaseapp.com', databaseURL: 'https://test-default-rtdb.firebaseio.com', projectId: 'test', appId: '1:test:web:x' });
const connectInput = { data: { labCode: 'khoaXN', email: 'qc@example.test', password: 'test-only', config: configText } };
const periodMs = 1_000;

function scenario(t) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'qclab-firebase-conflict-'));
  const dbPath = path.join(folder, 'qc-lab.sqlite');
  let db = null;
  t.after(() => {
    setCloudChangeNotifier(null);
    db?.close();
    rmSync(folder, { recursive: true, force: true });
  });
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });

  const source = openDatabase(':memory:');
  let remote;
  try {
    must(createConfigHandlers(source).saveInstrument({ data: { name: 'Máy trên đám mây' } }, actor), 'tạo dữ liệu đám mây');
    remote = buildFirebasePayload(source);
  } finally {
    source.close();
  }
  const writes = [];
  const cloud = { remote, writes, rejectWrites: false, attempts: 0 };
  const session = () => ({ idToken: 'token-thử', uid: 'uid-thử', refreshToken: 'refresh-thử', expiresAt: Date.now() + 3_600_000 });
  const client = {
    async signIn() { return session(); },
    async refresh() { return session(); },
    async read() { await cloud.readGate; return cloud.remote; },
    async writeJson(_config, _code, _token, json) {
      cloud.attempts++;
      if (cloud.rejectWrites) throw new Error('Mất mạng thử nghiệm');
      cloud.beforeWrite?.();
      cloud.remote = JSON.parse(json);
      writes.push(cloud.remote);
      if (cloud.lostReply) { cloud.lostReply = false; throw new Error('Mất phản hồi thử nghiệm'); }
    },
    uploadUrl: () => 'https://test-default-rtdb.firebaseio.com/qclab-shared/x.json',
  };
  let savedSecret = null;
  const secretStore = { read: () => savedSecret, write: (value) => { savedSecret = value; } };
  const machine = {
    reopen() {
      setCloudChangeNotifier(null);
      db?.close();
      db = openDatabase(dbPath);
      this.config = createConfigHandlers(db);
      this.firebase = createFirebaseHandlers(db, folder, client, { secretStore, periodMs });
      setCloudChangeNotifier(this.firebase.onDataChanged);
    },
    addInstrument(name) {
      must(this.config.saveInstrument({ data: { name } }, actor), 'lưu máy cục bộ');
    },
    useLegacyConflictStatus() {
      db.prepare("DELETE FROM app_meta WHERE key='firebaseConflictPending'").run();
      db.prepare("UPDATE app_meta SET value='Cần chọn hướng đồng bộ' WHERE key='firebaseLastStatus'").run();
    },
    forgetKnownVersions() { db.prepare("DELETE FROM app_meta WHERE key='firebaseKnownVersions'").run(); },
    async advanceBackupCycle() {
      t.mock.timers.tick(periodMs + 1);
      await settle();
    },
  };
  machine.reopen();
  machine.addInstrument('Máy cục bộ');
  return { machine, cloud };
}

const instrumentNames = (payload) => payload.backup.data.instruments.map(({ name }) => name).sort();

test('xung đột Firebase chặn nhật ký kết nối, lịch sao lưu và đẩy lúc thoát, kể cả sau khi mở lại', async (t) => {
  const { machine, cloud } = scenario(t);
  const initialRemote = cloud.remote;
  const result = must(await machine.firebase.connect(connectInput, actor), 'kết nối Firebase');
  assert.equal(result.state, 'conflict');
  const auditQueued = machine.firebase.hasPendingPush();
  await machine.firebase.flushPending();
  assert.equal(cloud.attempts, 0, 'thoát ngay sau khi kết nối không được đẩy nhật ký lên cloud');
  assert.equal(auditQueued, false, 'nhật ký kết nối không được lập lịch đẩy');
  assert.equal(machine.firebase.settings().conflictPending, true);

  machine.addInstrument('Ghi trước khi thoát');
  assert.equal(machine.firebase.hasPendingPush(), false);
  await machine.advanceBackupCycle();
  await machine.firebase.flushPending();
  assert.equal(cloud.attempts, 0);
  assert.equal(cloud.remote, initialRemote);

  machine.reopen();
  assert.equal(machine.firebase.settings().connected, true);
  assert.equal(machine.firebase.settings().conflictPending, true);
  machine.addInstrument('Ghi sau khi mở lại');
  assert.equal(machine.firebase.hasPendingPush(), false);
  await machine.advanceBackupCycle();
  await machine.firebase.flushPending();
  assert.equal(cloud.attempts, 0);
  assert.equal(cloud.remote, initialRemote);

  const pushed = must(await machine.firebase.sync({ data: { direction: 'push' } }, actor), 'chủ động đẩy để giải quyết xung đột');
  assert.equal(pushed.state, 'pushed');
  assert.equal(machine.firebase.settings().conflictPending, false);
  assert.equal(machine.firebase.hasPendingPush(), false);
  assert.equal(cloud.attempts, 1);
  assert.deepEqual(instrumentNames(cloud.remote), ['Ghi sau khi mở lại', 'Ghi trước khi thoát', 'Máy cục bộ']);
  assert.ok(!cloud.remote.backup.data.app_meta.some(({ key }) => key === 'firebaseConflictPending'), 'trạng thái chờ thuộc riêng máy');
  await machine.advanceBackupCycle();
  assert.equal(cloud.attempts, 1, 'nhật ký đồng bộ đã có trong bản đẩy vừa thực hiện');

  machine.addInstrument('Ghi sau khi giải quyết');
  assert.equal(machine.firebase.hasPendingPush(), true);
  await machine.advanceBackupCycle();
  assert.equal(cloud.attempts, 2);
  assert.equal(cloud.writes.length, 2);
  assert.ok(instrumentNames(cloud.remote).includes('Ghi sau khi giải quyết'));
  assert.equal(machine.firebase.hasPendingPush(), false);
});

test('đẩy thủ công thất bại vẫn tạm dừng, chọn tải về chỉ đẩy lại sau khi phục hồi', async (t) => {
  const { machine, cloud } = scenario(t);
  const initialRemote = cloud.remote;
  assert.equal(must(await machine.firebase.connect(connectInput, actor), 'kết nối Firebase').state, 'conflict');

  cloud.rejectWrites = true;
  const failed = await machine.firebase.sync({ data: { direction: 'push' } }, actor);
  assert.equal(failed.ok, false);
  assert.equal(cloud.attempts, 1);
  assert.equal(machine.firebase.settings().conflictPending, true);
  cloud.rejectWrites = false;
  machine.addInstrument('Ghi sau lần đẩy thất bại');
  await machine.advanceBackupCycle();
  await machine.firebase.flushPending();
  assert.equal(machine.firebase.hasPendingPush(), false);
  assert.equal(cloud.attempts, 1, 'chỉ có lần thử do quản trị yêu cầu');
  assert.equal(cloud.writes.length, 0);
  assert.equal(cloud.remote, initialRemote);

  let atUpload;
  cloud.beforeWrite = () => {
    atUpload = {
      pending: machine.firebase.settings().conflictPending,
      local: machine.config.listInstruments().map(({ name }) => name),
    };
  };
  const pulled = must(await machine.firebase.sync({ data: { direction: 'pull' } }, actor), 'chủ động tải về khi xung đột');
  assert.equal(pulled.state, 'pulled');
  assert.deepEqual(atUpload, { pending: true, local: ['Máy trên đám mây'] });
  assert.equal(machine.firebase.settings().conflictPending, false);
  assert.deepEqual(machine.config.listInstruments().map(({ name }) => name), ['Máy trên đám mây']);
  assert.equal(cloud.attempts, 2);
  assert.equal(cloud.writes.length, 1, 'chỉ ghi lại bản đã phục hồi kèm nhật ký tải về');
  assert.deepEqual(instrumentNames(cloud.remote), ['Máy trên đám mây']);
  assert.ok(cloud.remote.backup.data.activity.some(({ type }) => type === 'Tải dữ liệu từ Firebase'));
  await machine.advanceBackupCycle();
  await machine.firebase.flushPending();
  assert.equal(cloud.attempts, 2, 'nhật ký phục hồi không lập thêm lịch đẩy');

  machine.addInstrument('Ghi sau khi kéo về');
  await machine.advanceBackupCycle();
  assert.equal(cloud.attempts, 3);
  assert.ok(instrumentNames(cloud.remote).includes('Ghi sau khi kéo về'));
});

test('kết nối lại cùng kho khi đang chờ vẫn tạm dừng nếu bản đám mây đã trống', async (t) => {
  const { machine, cloud } = scenario(t);
  assert.equal(must(await machine.firebase.connect(connectInput, actor), 'kết nối Firebase').state, 'conflict');
  cloud.remote = null;

  await machine.firebase.connect(connectInput, actor);
  assert.equal(machine.firebase.settings().conflictPending, true);
  machine.addInstrument('Ghi sau khi kết nối lại');
  await machine.advanceBackupCycle();
  await machine.firebase.flushPending();
  assert.equal(machine.firebase.hasPendingPush(), false);
  assert.equal(cloud.attempts, 0);
  assert.equal(cloud.remote, null);
});

test('lịch đẩy cũ không xen vào lượt đọc khi kết nối lại và phát hiện xung đột', async (t) => {
  const { machine, cloud } = scenario(t);
  const different = cloud.remote;
  cloud.remote = null;
  assert.equal(must(await machine.firebase.connect(connectInput, actor), 'khởi tạo bản sao đám mây').state, 'pushed');
  cloud.remote = different;
  machine.addInstrument('Thay đổi đã hẹn sao lưu');
  assert.equal(machine.firebase.hasPendingPush(), true);

  let finishRead;
  cloud.readGate = new Promise(resolve => { finishRead = resolve; });
  const connect = machine.firebase.connect(connectInput, actor);
  try {
    await machine.advanceBackupCycle();
    await machine.firebase.flushPending();
    assert.equal(cloud.attempts, 1, 'chỉ có lần đẩy lúc khởi tạo, chưa ghi khi đọc lại');
  } finally { finishRead(); }
  assert.equal(must(await connect, 'đọc bản đám mây khi kết nối lại').state, 'conflict');
  assert.equal(machine.firebase.hasPendingPush(), false);
  await machine.advanceBackupCycle();
  assert.equal(cloud.attempts, 1);
  assert.equal(cloud.remote, different);
});

test('mở dữ liệu từ bản cũ còn chờ chọn hướng vẫn chặn tự đẩy', async (t) => {
  const { machine, cloud } = scenario(t);
  assert.equal(must(await machine.firebase.connect(connectInput, actor), 'kết nối Firebase').state, 'conflict');
  machine.useLegacyConflictStatus();
  machine.reopen();
  assert.equal(machine.firebase.settings().connected, true);
  assert.equal(machine.firebase.settings().conflictPending, true);
  assert.equal((await machine.firebase.sync({ data: {} }, actor)).error.code, 'invalid-direction');
  machine.addInstrument('Ghi thêm sau khi nâng phiên bản');
  await machine.advanceBackupCycle();
  await machine.firebase.flushPending();
  assert.equal(cloud.attempts, 0);
});

test('máy khác đã đẩy bản mới thì không đè lên: dừng và chờ chọn hướng, kể cả khi mở lại', async (t) => {
  const { machine, cloud } = scenario(t);
  cloud.remote = null;
  assert.equal(must(await machine.firebase.connect(connectInput, actor), 'kết nối lần đầu').state, 'pushed');
  machine.addInstrument('Máy thêm lần 1');
  await machine.advanceBackupCycle();
  const mine = cloud.remote;
  assert.ok(instrumentNames(mine).includes('Máy thêm lần 1'), 'bản của chính máy này thì đẩy tiếp bình thường');

  // Máy chủ đã nhận nhưng máy này không nhận được phản hồi: bản đó vẫn là của mình.
  cloud.beforeWrite = () => { cloud.beforeWrite = null; cloud.lostReply = true; };
  machine.addInstrument('Máy thêm lần 2');
  await machine.advanceBackupCycle();
  assert.equal(machine.firebase.settings().conflictPending, false);
  machine.addInstrument('Máy thêm lần 3');
  await machine.advanceBackupCycle();
  await machine.advanceBackupCycle();
  assert.equal(machine.firebase.settings().conflictPending, false, machine.firebase.settings().status);
  assert.ok(instrumentNames(cloud.remote).includes('Máy thêm lần 3'));

  const other = { ...mine, _ts: Date.now() + 1 };
  cloud.remote = other;
  machine.addInstrument('Máy thêm lần 4');
  await machine.advanceBackupCycle();
  assert.equal(cloud.remote, other, 'không đè bản của máy khác');
  assert.equal(machine.firebase.settings().conflictPending, true);
  assert.match(machine.firebase.settings().status, /Cần chọn hướng đồng bộ/);
  machine.reopen();
  await machine.advanceBackupCycle();
  await machine.firebase.flushPending();
  assert.equal(cloud.remote, other);

  must(await machine.firebase.sync({ data: { direction: 'push' } }, actor), 'chọn đẩy dữ liệu máy');
  assert.notEqual(cloud.remote, other);
  machine.addInstrument('Máy thêm lần 5');
  await machine.advanceBackupCycle();
  assert.ok(instrumentNames(cloud.remote).includes('Máy thêm lần 5'), 'chọn xong thì tự đẩy tiếp');
});

test('nâng cấp từ bản chưa nhớ mốc đẩy: nhận bản đang có một lần, sau đó vẫn phát hiện máy khác', async (t) => {
  const { machine, cloud } = scenario(t);
  cloud.remote = null;
  must(await machine.firebase.connect(connectInput, actor), 'kết nối lần đầu');
  machine.forgetKnownVersions();
  machine.addInstrument('Sau khi nâng cấp');
  await machine.advanceBackupCycle();
  assert.equal(machine.firebase.settings().conflictPending, false);
  assert.ok(instrumentNames(cloud.remote).includes('Sau khi nâng cấp'));
  cloud.remote = { ...cloud.remote, _ts: Date.now() + 1 };
  machine.addInstrument('Ghi tiếp');
  await machine.advanceBackupCycle();
  assert.equal(machine.firebase.settings().conflictPending, true);
});
