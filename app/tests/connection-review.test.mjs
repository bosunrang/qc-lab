// Kiểm tra hồi quy KN01–KN16 của Cài đặt & Kết nối.
// Chỉ dùng SQLite trong RAM, tệp tạm và bộ truyền giả. Không mở cổng hay gọi mạng.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';

// Cố định ngày vận hành của các lần đo LIS trong tiến trình thử nghiệm.
process.env.TZ = 'Asia/Ho_Chi_Minh';
const require = createRequire(import.meta.url);
const main = name => require('../../app-dist/main/' + name + '.js');
const { openDatabase } = main('db/open-database');
const { createBackupHandlers } = main('ipc/backup-handlers');
const { createConfigHandlers } = main('ipc/config-handlers');
const { createEqaHandlers } = main('ipc/eqa-handlers');
const { createInventoryHandlers } = main('ipc/inventory-handlers');
const { createSettingsHandlers } = main('ipc/settings-handlers');
const { createFirebaseHandlers } = main('ipc/firebase-handlers');
const { createLisHandlers } = main('ipc/lis-handlers');
const { GatewayStore, LOCAL_ADMIN } = main('gateway/store');
const { buildFirebasePayload, encodeFirebasePayload, decodeFirebasePayload } = main('sync/firebase-payload');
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
  const client = { signIn: session, refresh: session, read: async (_config, _code, _token, saveVersion) => { saveVersion?.(state.tag); return structuredClone(state.remote); },
    async writeJson(_config, _code, _token, json, ifMatch) {
      state.ifMatch = ifMatch;
      state.beforeWrite?.();
      if (state.fail) throw new Error('Mất mạng giả lập');
      state.remote = JSON.parse(json);
      state.writes++;
    } };
  const secretStore = { read: () => state.secret, write: v => {
    if (state.failSecret) throw new Error('Không lưu được phiên giả lập');
    state.secret = v;
  } };
  const load = () => createFirebaseHandlers(db, dir, client, { secretStore });
  const fb = load();
  const config = JSON.stringify({ apiKey: 'demo', authDomain: 'test.firebaseapp.com',
    databaseURL: 'https://test-default-rtdb.firebaseio.com', projectId: 'test', appId: '1:test:web:x' });
  const connect = () => fb.connect({ data: { labCode: 'khoaXN', email: 'qc@example.test', password: 'test', config } }, actor);
  return { fb, state, connect, load };
}

for (const tab of ['kho', 'lịch', 'cả hai']) test('KN01 · Chờ chọn hướng khi máy có ' + tab, async t => {
  const { db, dir, plan, eqa, one } = setup(t);
  const inv = createInventoryHandlers(db);
  const draft = { kind: 'item', id: '', code: '001', name: 'Ống mẫu', category: 'Chung', unit: 'Hộp',
    sourceCode: 'N', active: true, trackLot: true, trackExpiry: true, decimals: 0 };
  const save = (draft, id) => must(inv.save({ requestId: 'request-' + id, revision: inv.read().data.revision, draft }, actor));
  if (tab !== 'lịch') {
    const itemId = save(draft, 1);
    save({ kind: 'in', day: '2026-10-10', number: '', recipient: '', note: 'Phiếu mẫu',
      lines: [{ itemId, quantity: '3', lot: '01', expiry: '2099-12-31' }] }, 2);
  }
  if (tab !== 'kho') must(eqa.markEqaSubmitted({ data: { id: plan().id, submitted: true } }, actor));
  const counts = () => [one('SELECT COUNT(*) n FROM inventory_vouchers').n,
    one("SELECT COUNT(*) n FROM eqa_schedule WHERE submitted_at<>''").n];
  const expected = [Number(tab !== 'lịch'), Number(tab !== 'kho')];
  assert.deepEqual(counts(), expected);
  const { connect, state } = firebase(db, dir);
  assert.equal(must(await connect()).state, 'conflict');
  assert.deepEqual(counts(), expected);
  assert.equal(state.writes, 0);
});

test('KN02 · Chặn phục hồi làm mất dấu nộp EQA', t => {
  const { dir, backup, settings, plan, eqa, one } = setup(t);
  const file = join(dir, 'truoc-nop.sqlite');
  must(settings.enableOperationMode(actor));
  const { id } = plan();
  must(backup.exportBackupTo(file, actor));
  must(eqa.markEqaSubmitted({ data: { id, submitted: true } }, actor));
  const submitted = () => one('SELECT submitted_at FROM eqa_schedule').submitted_at;
  assert.ok(submitted());
  assert.equal(backup.importBackupFrom(file, { keepAccounts: true }, actor).error.code, 'operation-mode');
  assert.ok(backup.backupStatus().operationMode);
  assert.ok(submitted());
});

test('KN02 · Giữ dấu nộp riêng từng máy, chặn cả Firebase và thay người nộp', async t => {
  const { db, dir, backup, settings, config, eqa } = setup(t);
  const file = join(dir, 'nop-mot-phan.sqlite');
  must(settings.enableOperationMode(actor));
  const ids = ['A', 'B'].map(name => must(config.saveInstrument({ data: { name } }, actor)).id);
  const { id } = must(eqa.saveEqaSchedule({ data: { programName: 'Kiểm tra', year: 2026, round: 'ĐỢT 01',
    dueDate: '2026-11-12', instrumentIds: ids } }, actor));
  must(backup.exportBackupTo(file, actor));
  const { connect, fb, state } = firebase(db, dir);
  state.remote = buildFirebasePayload(db);
  must(eqa.markEqaSubmitted({ data: { id, instrumentIds: [ids[1]] } }, actor));
  assert.equal(backup.importBackupFrom(file, { keepAccounts: true }, actor).error.code, 'operation-mode');
  assert.equal(must(await connect()).state, 'conflict');
  assert.match((await fb.sync({ data: { direction: 'pull' } }, actor)).error.message, /ngoại kiểm theo máy/);
  const { recordsLostByRestore } = main('db/table-io');
  const { data } = buildFirebasePayload(db).backup;
  assert.deepEqual(recordsLostByRestore(db, { kind: 'json', data }), []);
  const submitted = data.eqa_schedule_instruments.find(r => r.submitted_at);
  submitted.submitted_by = 'Người khác';
  assert.equal(recordsLostByRestore(db, { kind: 'json', data })[0].count, 1);
});

test('KN03 · Đổi thứ tự khoá không ảnh hưởng dữ liệu, sửa giá trị bị từ chối', async t => {
  const { db, dir } = setup(t);
  const { connect, state } = firebase(db, dir);
  const { backup } = state.remote;
  assert.equal(validateBackupEnvelope(backup, backup.schemaVersion).ok, true);
  const before = backup.data;
  backup.data = Object.fromEntries(Object.entries(before).reverse());
  assert.deepEqual(backup.data, before);
  assert.ok(validateBackupEnvelope(backup, backup.schemaVersion).ok);
  state.remote = JSON.parse(encodeFirebasePayload(state.remote));
  assert.deepEqual(decodeFirebasePayload(state.remote).backup.data, JSON.parse(JSON.stringify(before)));
  assert.equal(must(await connect()).state, 'in-sync');
  backup.data.instruments[0].name = 'Đổi tên';
  assert.equal(validateBackupEnvelope(backup, backup.schemaVersion).code, 'checksum-mismatch');
});

test('KN03 · Lưu nguyên null, mảng rỗng và Unicode qua các khối, giữ kiểm tra v1', () => {
  const { buildBackupEnvelope, computeChecksum } = main('domain/backup');
  const data = { b: [], a: [{ x: null, y: 'a'.repeat(1_100_000) + 'Máy ống' }] };
  const backup = buildBackupEnvelope(data, 1, 'app', '2026-12-01');
  const body = JSON.parse(encodeFirebasePayload({ _format: 'qclab-firebase', backup }));
  assert.ok(body.chunks.length > 1);
  assert.deepEqual(decodeFirebasePayload(body).backup.data, data);
  const old = { ...backup, formatVersion: 1, checksum: computeChecksum(JSON.stringify(data)) };
  assert.ok(validateBackupEnvelope(old, 1).ok);
  old.data.a[0].x = 0;
  assert.equal(validateBackupEnvelope(old, 1).code, 'checksum-mismatch');
});

test('KN04 · Đã phục hồi nhưng chưa đẩy được, thử lại riêng bước đẩy có kiểm phiên bản', async t => {
  const { db, dir, config, one } = setup(t);
  must(config.saveInstrument({ data: { name: 'Máy tại chỗ' } }, actor));
  const { fb, state, connect } = firebase(db, dir);
  assert.equal(must(await connect()).state, 'conflict');
  state.fail = true;
  state.tag = 'v1';
  const result = must(await fb.sync({ data: { direction: 'pull' } }, actor));
  assert.equal(result.state, 'pulled-pending');
  assert.ok(result.warning && result.preRestoreSnapshotPath);
  assert.equal(fb.settings().pendingMergePath, result.preRestoreSnapshotPath);
  assert.equal(one('SELECT name FROM instruments').name, 'Máy từ đám mây');
  assert.equal(fb.settings().conflictPending, true);
  assert.equal(state.writes, 0);
  state.fail = false;
  must(config.saveInstrument({ data: { name: 'Ghi sau phục hồi' } }, actor));
  state.tag = 'v2';
  assert.equal((await fb.sync({ data: { direction: 'retry' } }, actor)).error.code, 'remote-changed');
  assert.equal(state.writes, 0);
  state.tag = 'v1';
  assert.equal(must(await fb.sync({ data: { direction: 'retry' } }, actor)).state, 'pushed');
  assert.equal(state.ifMatch, 'v1');
  assert.ok(state.remote.backup.data.instruments.some(r => r.name === 'Ghi sau phục hồi'));
  assert.equal(fb.settings().conflictPending, false);
});

test('KN04 · Đã phục hồi khi kết nối lần đầu, báo đúng dù không lưu được phiên', async t => {
  const { db, dir, one } = setup(t);
  const { fb, state, connect } = firebase(db, dir);
  state.failSecret = true;
  const result = must(await connect());
  assert.equal(result.state, 'pulled-pending');
  assert.match(result.warning, /Không lưu được phiên/);
  assert.equal(one('SELECT name FROM instruments').name, 'Máy từ đám mây');
  assert.equal(fb.settings().pendingMergePath, result.preRestoreSnapshotPath);
  assert.equal(state.writes, 0);
  state.failSecret = false;
  assert.equal(must(await fb.sync({ data: { direction: 'retry' } }, actor)).state, 'pushed');
  assert.equal(state.writes, 1);
});

test('KN04 · Firebase vừa có bản khác giữa lúc đọc và ghi lần đầu, không tự ghi đè kể cả khi mở lại', async t => {
  const { db, dir } = setup(t);
  const { createFirebaseClient } = main('domain/firebase-client');
  const requests = [];
  const client = createFirebaseClient(async (_url, init) => {
    requests.push(init);
    if (init.method === 'POST') return { ok: true, text: async () => JSON.stringify({ localId: 'test', idToken: 'test', refreshToken: 'test' }) };
    if (init.method === 'PUT') return { ok: false, status: 412, text: async () => 'Bản mới' };
    return { ok: true, headers: { get: key => key === 'etag' && 'null_etag' }, text: async () => 'null' };
  });
  let secret = null;
  const secretStore = { read: () => secret, write: value => { secret = value; } };
  const load = () => createFirebaseHandlers(db, dir, client, { secretStore });
  const fb = load();
  const config = JSON.stringify({ apiKey: 'demo', authDomain: 'test.firebaseapp.com',
    databaseURL: 'https://test-default-rtdb.firebaseio.com', projectId: 'test', appId: '1:test:web:x' });
  const result = await fb.connect({ data: { labCode: 'khoaXN', email: 'qc@example.test', password: 'test', config } }, actor);
  assert.match(result.error.message, /đã thay đổi/);
  assert.equal(requests[1].headers['X-Firebase-ETag'], 'true');
  assert.equal(requests[2].headers['If-Match'], 'null_etag');
  const body = JSON.parse(requests[2].body);
  assert.equal(body._version, 2);
  assert.ok(decodeFirebasePayload(body).backup.data.activity.length);
  for (const current of [fb, load()]) {
    assert.ok(current.settings().connected);
    assert.ok(current.settings().conflictPending);
    current.onDataChanged();
    await current.flushPending();
  }
  assert.equal(requests.length, 3);
});

test('KN05 · Khởi tạo lại bộ đồng bộ giữ lịch thử lại, chỉ xoá khi đã gửi đúng phiên bản', async t => {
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
  assert.equal(restarted.hasPendingPush(), true);
  state.beforeWrite = () => {
    must(config.saveInstrument({ data: { name: 'Máy tiếp theo' } }, actor));
    restarted.onDataChanged();
  };
  await restarted.flushPending();
  assert.equal(state.writes, 2);
  assert.equal(state.remote.backup.data.instruments.length, 1);
  assert.equal(restarted.hasPendingPush(), true);
  state.beforeWrite = null;
  const reopened = load();
  await reopened.flushPending();
  assert.equal(state.writes, 3);
  assert.equal(state.remote.backup.data.instruments.length, 2);
  assert.equal(load().hasPendingPush(), false);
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
    if (url.endsWith('/reserve') || url.endsWith('/release')) {
      try {
        const body = JSON.parse(options.body);
        const record = store.reserve(receiver, body, url.endsWith('/release'));
        control.onHold?.(body, record);
        return Response.json({ record });
      } catch (error) {
        if (!error.status) throw error;
        return Response.json({ message: error.message }, { status: error.status });
      }
    }
    if (url.endsWith('/decide')) {
      const body = JSON.parse(options.body);
      if (body.status === 'imported') {
        control.tries++;
        if (control.onAck) await control.onAck();
      }
      if (control.status) return Response.json({ message: 'Phải đối chiếu' }, { status: control.status });
      const record = store.decide(receiver, body);
      if (control.afterAck) await control.afterAck();
      return Response.json({ record });
    } else assert.ok(url.endsWith('/health'));
    return Response.json({ ok: true });
  };
  return { db, lis, one, a, b, control, send, map, list, pull, accept, store, receiver };
}

test('KN06 · Chặn thay xét nghiệm, lô, mức và thay lại đúng đích cũ', async t => {
  const { send, pull, accept, map, a, b, one } = gateway(t);
  send();
  const [seen] = (await pull()).pending;
  assert.equal(seen.resolved.displayName, 'Glucose');
  for (const next of [b, { ...a, lot: 'A02' }, { ...a, level: 2 }, a]) {
    map(next);
    assert.equal((await accept(seen)).error.code, 'lis-target-changed');
    assert.equal(one('SELECT COUNT(*) n FROM qc_points').n, 0);
  }
  must(await accept((await pull()).pending[0]));
  assert.equal(one('SELECT test_id FROM qc_points').test_id, a.qclabTestId);
});

test('KN07 · Bỏ cùng lúc nhận bị chặn trước khi tạo điểm', async t => {
  const { send, pull, accept, lis, control, one, list } = gateway(t);
  const { messageId } = send();
  const [seen] = (await pull()).pending;
  const arrived = Promise.withResolvers(), resume = Promise.withResolvers();
  control.onRead = async () => { arrived.resolve(); await resume.promise; };
  const saving = accept(seen);
  await arrived.promise;
  assert.equal((await lis.rejectResult({ data: { messageId } }, actor)).error.code, 'lis-busy');
  resume.resolve();
  assert.equal(must(await saving).gatewayWarning, undefined);
  assert.equal(list('rejected').length, 0);
  assert.equal(one('SELECT COUNT(*) n FROM qc_points WHERE voided=0').n, 1);
  assert.equal((await pull()).pending.length, 0);
});

test('KN06–07 · Quyết định của máy khác trước khi giữ ngăn ghi điểm', async t => {
  const { send, pull, accept, control, one, list, store, receiver } = gateway(t);
  const { messageId } = send();
  const [seen] = (await pull()).pending;
  control.onRead = () => store.decide(receiver, { messageId, by: 'Người thứ hai', status: 'rejected' });
  assert.equal((await accept(seen)).error.code, 'lis-decision-conflict');
  assert.equal(list('rejected').length, 1);
  assert.equal(one('SELECT COUNT(*) n FROM qc_points').n, 0);
});

test('KN07 · Gateway từ chối Bỏ khi đang giữ và phục hồi sau ngắt trước khi ghi', async t => {
  const { send, pull, accept, control, one, list, store, receiver } = gateway(t);
  const { messageId } = send();
  const [seen] = (await pull()).pending;
  control.onHold = () => { throw new Error('Mất phản hồi khi giữ'); };
  assert.equal((await accept(seen)).error.code, 'gateway-error');
  assert.ok(list()[0].reserved);
  assert.throws(() => store.decide(receiver, { messageId, by: 'Người khác', status: 'rejected' }), e => e.code === 'reserved');
  control.onHold = null;
  const released = (await pull()).pending[0];
  assert.ok(!released.reserved);
  must(await accept(released));
  assert.equal(one('SELECT COUNT(*) n FROM qc_points').n, 1);
});

test('KN08 · Mất phản hồi sau quyết định vẫn xác nhận lại qua làm mới', async t => {
  const { send, pull, accept, list, control, one } = gateway(t);
  send();
  control.afterAck = () => { throw new Error('Mất phản hồi giả lập'); };
  assert.ok(must(await accept((await pull()).pending[0])).gatewayWarning);
  control.afterAck = null;
  assert.equal(list('imported').length, 1);
  await pull();
  await pull();
  assert.equal(control.tries, 2);
  assert.ok(one('SELECT acknowledged_at FROM lis_imports').acknowledged_at);
});

for (const status of [404, 409]) test('KN08 · Báo riêng bản tin thiếu hoặc đã bị bỏ ' + status, async t => {
  const { send, pull, accept, control, one } = gateway(t);
  send();
  control.status = status;
  assert.match(must(await accept((await pull()).pending[0])).gatewayWarning, /đối chiếu/);
  assert.match((await pull()).warnings[0], /đối chiếu/);
  assert.equal(one('SELECT acknowledged_at FROM lis_imports').acknowledged_at, '');
});

test('KN09 · Đổi ánh xạ sau khi ghi điểm vẫn giữ cùng ảnh chụp', async t => {
  const { send, pull, accept, map, b, list, control, one } = gateway(t);
  send();
  control.onAck = () => map(b);
  const result = must(await accept((await pull()).pending[0]));
  assert.ok(!result.gatewayWarning);
  assert.equal(JSON.parse(one('SELECT record_json FROM lis_imports').record_json).resolved.displayName, 'Glucose');
  assert.equal(list('imported')[0].resolved.displayName, 'Glucose');
});

test('KN10 · Hiển thị nguồn, giờ, mã tin và giữ chặn trùng lần mặc định', async t => {
  const { send, pull, accept, one } = gateway(t);
  send({ runId: undefined });
  send({ runId: undefined, messageId: 'GOC2', measuredAt: '2026-08-05T21:00:00+07:00' });
  const [x, y] = (await pull()).pending;
  const source = readFileSync(new URL('../renderer/lib/lis-details.ts', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const { lisDetails } = vm.runInNewContext(stripTypeScriptTypes(source) + '\n({lisDetails})');
  assert.notEqual(lisDetails(x), lisDetails(y));
  for (const r of [x, y]) {
    const text = lisDetails(r);
    for (const token of ['LIS01', 'MAY01', 'Máy mẫu', r.source.messageId, r.id, 'mmol/L', 'Thiếu mã lần chạy']) assert.ok(text.includes(token));
    assert.match(text, /07:00:00|21:00:00/);
  }
  assert.notEqual(x.message.measuredAt, y.message.measuredAt);
  must(await accept(x));
  assert.equal(one('SELECT run_id FROM qc_points').run_id, isoLocalDate(new Date(x.message.measuredAt)) + '-1');
  assert.equal((await accept(y)).error.code, 'duplicate-run');
});

test('KN11 · Kết nối lại SSE nạp phần dữ liệu vừa bỏ lỡ', () => {
  const source = readFileSync(new URL('../renderer/lan/http-api.ts', import.meta.url), 'utf8')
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
  assert.equal(signals, 2);
  const version = data => stream.dispatchEvent(new MessageEvent('store-version', { data }));
  version('A');
  stream.dispatchEvent(new Event('open'));
  version('A');
  assert.equal(signals, 2);
  stream.dispatchEvent(new Event('open'));
  version('B');
  assert.equal(signals, 3);
});

test('KN12 · Giữ mốc sao lưu trên máy khi phục hồi hoặc đồng bộ', t => {
  const { dir, backup } = setup(t);
  const file = join(dir, 'moc.sqlite');
  must(backup.exportBackupTo(file, actor));
  const before = backup.backupStatus();
  assert.ok(before.lastBackupAt);
  must(backup.importBackupFrom(file, { keepAccounts: true }, actor));
  assert.equal(backup.backupStatus().lastBackupAt, before.lastBackupAt);
  assert.equal(backup.backupStatus().lastBackupBytes, before.lastBackupBytes);

});

test('KN12 · Gộp tài khoản Firebase đời cũ chưa có ảnh đại diện vào danh sách hiện tại', async t => {
  const { db, dir } = setup(t);
  const { buildBackupEnvelope, computeChecksum } = main('domain/backup');
  const { state, connect } = firebase(db, dir);
  db.exec("INSERT INTO users(id,username,name,avatar) VALUES ('local','admin','Quản trị máy','ảnh mẫu')");
  const data = state.remote.backup.data;
  data.users = [{ id: 'remote', username: 'ktv2', name: 'Nhân viên cũ', active: 1 }];
  data.app_meta.find(row => row.key === 'schemaVersion').value = '1';
  state.remote.backup = { ...buildBackupEnvelope(data, 1, 'app', '2026-08-01'), formatVersion: 1, checksum: computeChecksum(JSON.stringify(data)) };
  assert.equal(must(await connect()).state, 'in-sync');
  const rows = db.prepare('SELECT id, avatar, active, capabilities_json FROM users ORDER BY id').all();
  assert.deepEqual(rows.map(row => ({ ...row })), [
    { id: 'local', avatar: 'ảnh mẫu', active: 1, capabilities_json: '[]' },
    { id: 'remote', avatar: '', active: 0, capabilities_json: '[]' },
  ]);
});

for (const format of ['sqlite', 'json', 'firebase']) test('KN12 · Phục hồi schema 24 qua ' + format + ' giữ riêng mã máy LIS, thời điểm xuất và nâng đủ hồ sơ', async t => {
  const { db, dir, backup, one } = setup(t);
  const src = setup(t);
  const { SCHEMA_VERSION, readSchemaVersion } = main('db/schema');
  const { dumpAllTables } = main('db/table-io');
  const { buildBackupEnvelope, computeChecksum } = main('domain/backup');
  const { openExistingDatabase } = main('db/open-database');
  const lisOwner = connection => connection.prepare("SELECT value FROM app_meta WHERE key='lisGatewayOwner'").get()?.value;
  for (const connection of [src.db, db]) {
    must(createLisHandlers(connection).saveSettings({ data: { enabled: true, url: 'http://127.0.0.1:8787', token: 'thử' } }, actor));
  }
  const owner = lisOwner(db);
  assert.ok(owner && lisOwner(src.db) && owner !== lisOwner(src.db));
  must(backup.exportBackupTo(join(dir, 'may-dich.sqlite'), actor));
  const before = backup.backupStatus();
  db.exec("INSERT INTO users(id,username,name) VALUES ('id-moi','ktv','Tên trên máy đích')");
  const instrumentId = must(src.config.saveInstrument({ data: { name: 'Máy cũ' } }, actor)).id;
  const testId = must(src.config.saveTest({ data: { instrumentId, name: 'Glucose', unit: 'mmol/L' } }, actor)).id;
  const { lotIds } = makeOperationalQc(src.db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'A01' }] });
  src.db.prepare("INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val) VALUES ('p',?,1,'2026-08-01','R','A01',5)").run(testId);
  src.db.exec(`
    INSERT INTO users(id,username,name) VALUES ('id-cu','ktv','Tên trên máy nguồn');
    INSERT INTO nce_records(id,nce_id,owner_user_id) VALUES ('n','NCE-A','id-cu');
    INSERT INTO nce_actions(id,nce_record_id,kind,owner_user_id) VALUES ('a','n','action','id-cu');
    INSERT INTO inventory_items(id,code,name,source_code,category,unit,track_lot,track_expiry,decimals,active)
      VALUES ('i','001','Ống','N','Chung','Hộp',1,1,0,1);
    INSERT INTO inventory_lots(id,item_id,lot,expiry) VALUES ('l','i','L','2099-12-31');
    INSERT INTO inventory_vouchers(id,seq,number,day,kind,recipient,note,actor,created_at)
      VALUES ('v',1,'NK-1','2026-08-01','in','','','KTV','2026-08-01');
    INSERT INTO inventory_lines(id,voucher_id,position,lot_id,item_name,delta) VALUES ('d','v',1,'l','Ống',3000);
    INSERT INTO inventory_counts(id,day,created_by,created_at,updated_by,updated_at,lines_json)
      VALUES ('c','2026-08-01','KTV','2026-08-01','KTV','2026-08-01','[]');
    DROP INDEX idx_qc_points_context;
    ALTER TABLE qc_points DROP COLUMN run_context;
    ALTER TABLE qc_points DROP COLUMN run_level_count;
    ALTER TABLE nce_records DROP COLUMN owner_name_snapshot;
    ALTER TABLE nce_actions DROP COLUMN owner_name_snapshot;
    ALTER TABLE inventory_lines DROP COLUMN expiry_snapshot;
    ALTER TABLE inventory_vouchers DROP COLUMN correction_result;
    ALTER TABLE inventory_counts DROP COLUMN cancelled_by;
    ALTER TABLE inventory_counts DROP COLUMN cancelled_at;
    ALTER TABLE inventory_counts DROP COLUMN cancel_reason;
    INSERT INTO app_meta(key,value) VALUES ('lastBackupAt','2019-01-01T09:00:00Z'),('lastBackupBytes','1');
    UPDATE app_meta SET value='24' WHERE key='schemaVersion';
  `);
  const file = join(dir, 'schema24.' + format);
  if (format === 'sqlite') {
    must(src.backup.exportBackupTo(file, actor));
    const copy = openExistingDatabase(file, { readOnly: false });
    try { copy.exec("UPDATE backup_info SET value='24' WHERE key='schemaVersion'"); } finally { copy.close(); }
    const selected = must(backup.verifyBackupFile(file, actor));
    assert.equal(selected.schemaVersion, 24);
    must(backup.importBackupFrom(file, { keepAccounts: true, digest: selected.digest }, actor));
  } else {
    const data = dumpAllTables(src.db);
    const old = { ...buildBackupEnvelope(data, 24, 'app', '2026-08-01'), formatVersion: 1, checksum: computeChecksum(JSON.stringify(data)) };
    if (format === 'json') {
      writeFileSync(file, JSON.stringify(old));
      const selected = must(backup.verifyBackupFile(file, actor));
      must(backup.importBackupFrom(file, { keepAccounts: true, digest: selected.digest }, actor));
    } else {
      const { fb, state, connect } = firebase(db, dir);
      state.remote = { _format: 'qclab-firebase', _ts: 1, _client: 'qclab-desktop', backup: old };
      db.exec("UPDATE lab SET dept='Khoa xét nghiệm'");
      assert.equal(must(await connect()).state, 'conflict');
      assert.equal(must(await fb.sync({ data: { direction: 'pull' } }, actor)).state, 'pulled');
    }
  }
  assert.equal(readSchemaVersion(db), SCHEMA_VERSION);
  assert.equal(lisOwner(db), owner);
  assert.equal(backup.backupStatus().lastBackupAt, before.lastBackupAt);
  assert.equal(backup.backupStatus().lastBackupBytes, before.lastBackupBytes);
  const sent = buildFirebasePayload(db).backup.data.app_meta;
  assert.ok(!sent.some(row => ['lisGatewayOwner', 'lastBackupAt', 'lastBackupBytes', 'lisGatewaySettings', 'firebasePendingMerge', 'firebasePendingRevision'].includes(row.key)));
  assert.equal(one('SELECT name FROM users').name, 'Tên trên máy đích');
  assert.equal(one('SELECT run_context FROM qc_points').run_context, JSON.stringify(['main', ...lotIds]));
  assert.equal(one('SELECT run_level_count FROM qc_points').run_level_count, 1);
  assert.equal(one('SELECT delta FROM inventory_lines').delta, 3000);
  assert.equal(one('SELECT expiry_snapshot FROM inventory_lines').expiry_snapshot, null);
  assert.equal(one('SELECT correction_result FROM inventory_vouchers').correction_result, '');
  assert.deepEqual({ ...one('SELECT cancelled_at,cancelled_by,cancel_reason FROM inventory_counts') }, { cancelled_at: '', cancelled_by: '', cancel_reason: '' });
  for (const table of ['nce_records', 'nce_actions']) {
    assert.equal(one('SELECT owner_name_snapshot FROM ' + table).owner_name_snapshot, 'Tên trên máy nguồn');
  }
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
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
  assert.equal(desktop.importBackup.run(ctx, { keepAccounts: true }).error.code, 'backup-changed');
  assert.equal(settings.getLabProfile().name, 'Đơn vị hiện tại');
  must(await desktop.chooseBackupFile.run(ctx));
  must(desktop.importBackup.run(ctx, { keepAccounts: true }));
  assert.equal(settings.getLabProfile().name, 'Đơn vị B');
});

test('KN14 · Hai quyết định Bỏ có mã bản tin và nguồn trong nhật ký QC Lab', async t => {
  const { db, send, lis, list } = gateway(t);
  for (const id of ['M1', 'M2']) {
    const { messageId } = send({ messageId: id });
    must(await lis.rejectResult({ data: { messageId } }, actor));
  }
  assert.equal(list('rejected').length, 2);
  const rows = db.prepare("SELECT detail,target FROM activity WHERE type='Bỏ kết quả QC từ LIS'").all();
  assert.equal(rows.length, 2);
  for (const r of list('rejected')) {
    const entry = rows.find(row => row.target === r.id);
    assert.ok(entry.detail.includes(r.source.messageId) && entry.detail.includes('LIS01'));
  }
});
