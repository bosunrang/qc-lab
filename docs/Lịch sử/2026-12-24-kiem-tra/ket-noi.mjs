// Tái hiện độc lập các phát hiện. Ca đạt nghĩa là quan sát được hành vi đã báo.
// Chỉ dùng SQLite trong RAM, tệp tạm và bộ truyền giả. Không mở cổng hay gọi mạng.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';
import { makeOperationalQc } from '../../../app/tests/helpers/operational-fixture.mjs';

// Cố định ngày vận hành của các lần đo LIS trong tiến trình thử nghiệm.
process.env.TZ = 'Asia/Ho_Chi_Minh';
const require = createRequire(import.meta.url);
const main = name => require('../../../app-dist/main/' + name + '.js');
const { openDatabase } = main('db/open-database');
const { createBackupHandlers } = main('ipc/backup-handlers');
const { createConfigHandlers } = main('ipc/config-handlers');
const { createEqaHandlers } = main('ipc/eqa-handlers');
const { createInventoryHandlers } = main('ipc/inventory-handlers');
const { createSettingsHandlers } = main('ipc/settings-handlers');
const { createFirebaseHandlers } = main('ipc/firebase-handlers');
const { createLisHandlers } = main('ipc/lis-handlers');
const { GatewayStore, LOCAL_ADMIN } = main('gateway/store');
const { buildFirebasePayload } = main('sync/firebase-payload');
const { validateBackupEnvelope } = main('domain/backup');
const { isoLocalDate } = main('domain/local-date');
const actor = { userId: 'admin', username: 'admin', role: 'admin', name: 'Quản trị mẫu', clientId: 'test' };
function must(result) {
  assert.equal(result.ok, true, JSON.stringify(result.error));
  return result.data;
}

function setup(t) {
  const db = openDatabase(':memory:');
  const dir = mkdtempSync(join(tmpdir(), 'qclab-kn-'));
  t.after(() => {
    db.close();
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()));
    rmSync(dir, { recursive: true, force: true });
  });
  const backup = createBackupHandlers(db, dir);
  const settings = createSettingsHandlers(db, ':memory:');
  const config = createConfigHandlers(db);
  const eqa = createEqaHandlers(db);
  const one = sql => db.prepare(sql).get();
  const plan = () => must(eqa.saveEqaSchedule({ data: { programName: 'Ngoại kiểm mẫu', year: 2026,
    round: 'ĐỢT 01', dueDate: '2026-11-12' } }, actor));
  return { db, dir, backup, settings, config, eqa, one, plan };
}

function firebase(db, dir) {
  const other = openDatabase(':memory:');
  must(createConfigHandlers(other).saveInstrument({ data: { name: 'Máy từ đám mây' } }, actor));
  const state = { remote: buildFirebasePayload(other), writes: 0, fail: false, secret: null };
  other.close();
  const session = async () => ({ idToken: 'test', uid: 'test', refreshToken: 'test', expiresAt: Date.now() + 3600000 });
  const client = { signIn: session, refresh: session, read: async () => structuredClone(state.remote),
    async writeJson(_config, _code, _token, json) {
      if (state.fail) throw new Error('Mất mạng giả lập');
      state.remote = JSON.parse(json);
      state.writes++;
    } };
  const secretStore = { read: () => state.secret, write: v => { state.secret = v; } };
  const load = () => createFirebaseHandlers(db, dir, client, { secretStore });
  const fb = load();
  const config = JSON.stringify({ apiKey: 'demo', authDomain: 'test.firebaseapp.com',
    databaseURL: 'https://test-default-rtdb.firebaseio.com', projectId: 'test', appId: '1:test:web:x' });
  const connect = () => fb.connect({ data: { labCode: 'khoaXN', email: 'qc@example.test', password: 'test', config } }, actor);
  return { fb, state, connect, load };
}

test('KN01 · Firebase coi máy có kho và lịch đã nộp là máy trống', async t => {
  const { db, dir, plan, eqa, one } = setup(t);
  const inv = createInventoryHandlers(db);
  const draft = { kind: 'item', id: '', code: '001', name: 'Ống mẫu', category: 'Chung', unit: 'Hộp',
    sourceCode: 'N', active: true, trackLot: true, trackExpiry: true, decimals: 0 };
  const save = (draft, id) => must(inv.save({ requestId: 'request-' + id, revision: inv.read().data.revision, draft }, actor));
  const itemId = save(draft, 1);
  save({ kind: 'in', day: '2026-10-10', number: '', recipient: '', note: 'Phiếu mẫu',
    lines: [{ itemId, quantity: '3', lot: '01', expiry: '2099-12-31' }] }, 2);
  must(eqa.markEqaSubmitted({ data: { id: plan().id, submitted: true } }, actor));
  const counts = () => [one('SELECT COUNT(*) n FROM inventory_vouchers').n,
    one("SELECT COUNT(*) n FROM eqa_schedule WHERE submitted_at<>''").n];
  assert.deepEqual(counts(), [1, 1]);
  const { connect, state } = firebase(db, dir);
  assert.equal(must(await connect()).state, 'in-sync');
  assert.deepEqual(counts(), [0, 0]);
  assert.equal(state.writes, 1);
});

test('KN02 · Phục hồi trong chế độ vận hành làm mất dấu nộp EQA', t => {
  const { dir, backup, settings, plan, eqa, one } = setup(t);
  const file = join(dir, 'truoc-nop.sqlite');
  must(settings.enableOperationMode(actor));
  const { id } = plan();
  must(backup.exportBackupTo(file, actor));
  must(eqa.markEqaSubmitted({ data: { id, submitted: true } }, actor));
  const submitted = () => one('SELECT submitted_at FROM eqa_schedule').submitted_at;
  assert.ok(submitted());
  must(backup.importBackupFrom(file, { keepAccounts: true }, actor));
  assert.ok(backup.backupStatus().operationMode);
  assert.equal(submitted(), '');
});

test('KN03 · Cùng đối tượng JSON đổi thứ tự khoá bị từ chối khi đọc lại', async t => {
  const { db, dir } = setup(t);
  const { connect, state } = firebase(db, dir);
  const { backup } = state.remote;
  assert.equal(validateBackupEnvelope(backup, backup.schemaVersion).ok, true);
  const before = backup.data;
  backup.data = Object.fromEntries(Object.entries(before).reverse());
  assert.deepEqual(backup.data, before);
  assert.equal(validateBackupEnvelope(backup, backup.schemaVersion).code, 'checksum-mismatch');
  assert.equal((await connect()).error.code, 'invalid-remote');
});

test('KN04 · Tải thành công rồi đẩy lại thất bại báo lỗi chung sau khi đã thay CSDL', async t => {
  const { db, dir, config, one } = setup(t);
  must(config.saveInstrument({ data: { name: 'Máy tại chỗ' } }, actor));
  const { fb, state, connect } = firebase(db, dir);
  assert.equal(must(await connect()).state, 'conflict');
  state.fail = true;
  const result = await fb.sync({ data: { direction: 'pull' } }, actor);
  assert.equal(result.error.code, 'sync-failed');
  assert.equal(one('SELECT name FROM instruments').name, 'Máy từ đám mây');
  assert.equal(fb.settings().conflictPending, true);
  assert.equal(state.writes, 0);
});

test('KN05 · Khởi tạo lại bộ đồng bộ sau lần đẩy lỗi làm mất lịch thử lại', async t => {
  const { db, dir, config } = setup(t);
  const { fb, state, connect, load } = firebase(db, dir);
  state.remote = null;
  assert.equal(must(await connect()).state, 'pushed');
  must(config.saveInstrument({ data: { name: 'Máy mới' } }, actor));
  fb.onDataChanged();
  state.fail = true;
  await fb.flushPending();
  assert.equal(fb.hasPendingPush(), true);
  state.fail = false;
  const restarted = load();
  assert.equal(restarted.settings().connected, true);
  assert.equal(restarted.hasPendingPush(), false);
  await restarted.flushPending();
  assert.equal(state.writes, 1);
  assert.equal(state.remote.backup.data.instruments.length, 0);
});
// Các tình huống LIS và LAN.

function gateway(t) {
  const { db, config, one } = setup(t);
  const store = new GatewayStore(':memory:');
  const { app } = store.initialize();
  const src = store.createToken(LOCAL_ADMIN, { role: 'ingest', sourceId: 'LIS01', label: 'Nguồn mẫu' });
  const sender = store.authenticate('Bearer ' + src.token);
  const receiver = store.authenticate('Bearer ' + app.token);
  const lis = createLisHandlers(db);
  must(lis.saveSettings({ data: { enabled: true, url: 'http://127.0.0.1:8787', token: app.token } }, actor));
  const instrument = must(config.saveInstrument({ data: { name: 'Máy mẫu' } }, actor));
  const unit = 'mmol/L';
  const assay = (name, lotNo) => {
    const instrumentId = instrument.id;
    const { id } = must(config.saveTest({ data: { name, instrumentId, unit } }, actor));
    const qc = makeOperationalQc(db, { testId: id, instrumentId, assignments: [{ level: 1, lotNo }] });
    must(config.saveTestLevel({ testId: id, data: { level: 1, mean: 5, sd: 0.1, qcLotId: qc.lotIds[0] } }, actor));
    return { qclabTestId: id, level: 1, lot: lotNo, displayName: name };
  };
  const a = assay('Glucose', 'A01'), b = assay('Urê', 'B01');
  const key = { analyzerId: 'MAY01', testCode: 'GLU', qcLevel: 'L1', qcLotCode: 'NGUON', unit };
  const map = target => store.saveMappings(LOCAL_ADMIN, [{ sourceId: 'LIS01', ...key, ...target }]);
  map(a);
  const send = (over = {}) => store.ingest(sender, { messageId: 'GOC1', ...key, value: 5,
    measuredAt: '2026-08-05T07:00:00+07:00', runId: 'R1', ...over });
  const list = (status = 'pending') => store.listQueue(receiver, status, 500).items;
  const pull = async () => must(await lis.pullQueue(actor));
  const accept = record => lis.importResult({ data: { record } }, actor);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; store.close(); });
  const control = { onRead: null, onAck: null, afterAck: null, tries: 0 };
  globalThis.fetch = async (url, options) => {
    if (url.includes('qc-results?')) {
      const items = list();
      if (control.onRead) await control.onRead();
      return Response.json({ items });
    }
    if (url.endsWith('/decide')) {
      const body = JSON.parse(options.body);
      if (body.status === 'imported') {
        control.tries++;
        if (control.onAck) await control.onAck();
      }
      store.decide(receiver, body);
      if (control.afterAck) await control.afterAck();
    } else assert.ok(url.endsWith('/health'));
    return Response.json({ ok: true });
  };
  return { db, lis, one, a, b, control, send, map, list, pull, accept };
}

test('KN06 · Đích người dùng xem là Glucose nhưng điểm tạo cho Urê khi đổi ánh xạ', async t => {
  const { send, pull, accept, map, b, one } = gateway(t);
  send();
  const [seen] = (await pull()).pending;
  assert.equal(seen.resolved.displayName, 'Glucose');
  map(b);
  must(await accept(seen));
  assert.equal(one('SELECT test_id FROM qc_points').test_id, b.qclabTestId);
});

test('KN07 · Bỏ khi phản hồi đọc hàng chờ đang về vẫn có thể tạo điểm', async t => {
  const { send, pull, accept, lis, control, one, list } = gateway(t);
  const { messageId } = send();
  const [seen] = (await pull()).pending;
  const arrived = Promise.withResolvers(), resume = Promise.withResolvers();
  control.onRead = async () => { arrived.resolve(); await resume.promise; };
  const saving = accept(seen);
  await arrived.promise;
  must(await lis.rejectResult({ data: { messageId } }, actor));
  resume.resolve();
  assert.ok(must(await saving).gatewayWarning);
  assert.equal(list('rejected').length, 1);
  assert.equal(one('SELECT COUNT(*) n FROM qc_points WHERE voided=0').n, 1);
  assert.equal((await pull()).pending.length, 0);
});

test('KN08 · Mất phản hồi sau quyết định khiến dấu xác nhận trống qua nhiều lần làm mới', async t => {
  const { send, pull, accept, list, control, one } = gateway(t);
  send();
  control.afterAck = () => { throw new Error('Mất phản hồi giả lập'); };
  assert.ok(must(await accept((await pull()).pending[0])).gatewayWarning);
  control.afterAck = null;
  assert.equal(list('imported').length, 1);
  await pull();
  await pull();
  assert.equal(control.tries, 1);
  assert.equal(one('SELECT acknowledged_at FROM lis_imports').acknowledged_at, '');
});

test('KN09 · Đổi ánh xạ sau khi ghi điểm làm hai phía lưu hai đích khác nhau', async t => {
  const { send, pull, accept, map, b, list, control, one } = gateway(t);
  send();
  control.onAck = () => map(b);
  const result = must(await accept((await pull()).pending[0]));
  assert.ok(!result.gatewayWarning);
  assert.equal(JSON.parse(one('SELECT record_json FROM lis_imports').record_json).resolved.displayName, 'Glucose');
  assert.equal(list('imported')[0].resolved.displayName, 'Urê');
});

test('KN10 · Hai bản tin thiếu mã lần chạy trùng bốn ô hiển thị và không nhận được lần thứ hai', async t => {
  const { send, pull, accept, one } = gateway(t);
  send({ runId: undefined });
  send({ runId: undefined, messageId: 'GOC2', measuredAt: '2026-08-05T21:00:00+07:00' });
  const [x, y] = (await pull()).pending;
  const visible = r => [r.resolved.displayName, r.resolved.level, r.resolved.lot, r.message.value];
  assert.deepEqual(visible(x), visible(y));
  assert.notEqual(x.message.measuredAt, y.message.measuredAt);
  must(await accept(x));
  assert.equal(one('SELECT run_id FROM qc_points').run_id, isoLocalDate(new Date(x.message.measuredAt)) + '-1');
  assert.equal((await accept(y)).error.code, 'duplicate-run');
});

test('KN11 · Kết nối lại SSE không yêu cầu nạp phần dữ liệu vừa bỏ lỡ', () => {
  const source = readFileSync(new URL('../../../app/renderer/lan/http-api.ts', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const ctx = vm.createContext({});
  vm.runInContext(stripTypeScriptTypes(source), ctx);
  const stream = new EventTarget();
  const api = ctx.createLanHttpApi(async () => { throw new Error('Không gọi mạng'); }, () => stream);
  let signals = 0;
  api.onStoreChanged(() => signals++);
  stream.dispatchEvent(new Event('open'));
  stream.dispatchEvent(new MessageEvent('store-changed', { data: JSON.stringify({ tables: ['qc_points'], testIds: [] }) }));
  assert.equal(signals, 1);
  stream.dispatchEvent(new Event('error'));
  // Máy chính ghi thêm trong lúc máy trạm ngoại tuyến, không phát lại khi nối lại.
  stream.dispatchEvent(new Event('open'));
  assert.equal(signals, 1);
});

test('KN12 · Khôi phục ngay chính bản vừa xuất làm mất mốc sao lưu của máy', t => {
  const { dir, backup } = setup(t);
  const file = join(dir, 'moc.sqlite');
  must(backup.exportBackupTo(file, actor));
  assert.ok(backup.backupStatus().lastBackupAt);
  must(backup.importBackupFrom(file, { keepAccounts: true }, actor));
  assert.equal(backup.backupStatus().lastBackupAt, null);
  assert.equal(backup.backupStatus().lastBackupBytes, 0);

});

test('KN13 · Tệp cùng đường dẫn được xuất lại khi đang xác nhận', async t => {
  const { db, dir, backup, settings } = setup(t);
  const file = join(dir, 'ban-chon.sqlite');
  const { createDesktopOperations } = main('ipc/desktop-operations');
  const desktop = createDesktopOperations({ db, backup, auth: { getUser: () => ({ active: true }) } },
    { pickBackupOpenPath: async () => file, basename: () => 'ban-chon.sqlite', session: { get: () => actor } });
  const ctx = { actor: () => actor };
  const save = name => must(settings.saveLabProfile({ data: { name } }, actor));
  save('Đơn vị A');
  must(backup.exportBackupTo(file, actor));
  const selected = must(await desktop.chooseBackupFile.run(ctx));
  save('Đơn vị B');
  must(backup.exportBackupTo(file, actor));
  save('Đơn vị hiện tại');
  const latest = must(backup.verifyBackupFile(file, actor));
  assert.ok(latest.rows > selected.rows);
  must(desktop.importBackup.run(ctx, { keepAccounts: true }));
  assert.equal(settings.getLabProfile().name, 'Đơn vị B');
});

test('KN14 · Hai quyết định Bỏ không có mã bản tin trong nhật ký QC Lab', async t => {
  const { db, send, lis, list } = gateway(t);
  for (const id of ['M1', 'M2']) {
    const { messageId } = send({ messageId: id });
    must(await lis.rejectResult({ data: { messageId } }, actor));
  }
  assert.equal(list('rejected').length, 2);
  const rows = db.prepare("SELECT detail,target FROM activity WHERE type='Bỏ kết quả QC từ LIS'").all();
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => !r.detail && !r.target));
});
