import './helpers/renderer-imports.mjs';
import { confirmLock } from './helpers/confirm-lock.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { nextSharedRunId } from '../renderer/lib/entry-run-id.ts';

const require = createRequire(import.meta.url);
const { showPointSaved } = await import('../renderer/lib/entry-dialogs.ts');
const { clearToasts, toastStore } = await import('../renderer/state/toast-store.ts');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createLisHandlers } = require('../../app-dist/main/ipc/lis-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');
const { applySchema, SCHEMA_VERSION } = require('../../app-dist/main/db/schema.js');
const { dumpAllTables, restoreAllTables, recordsLostByRestore } = require('../../app-dist/main/db/table-io.js');

function must(result) { assert.equal(result.ok, true, JSON.stringify(result)); return result.data; }
function fixture(t, file = ':memory:') {
  const db = openDatabase(file), config = createConfigHandlers(db), lis = createLisHandlers(db);
  const actor = { userId: 'lis-admin', username: 'admin', name: 'Người nhận LIS', role: 'admin', clientId: 'test' };
  const instrument = must(config.saveInstrument({ data: { name: 'Máy LIS' } }, actor));
  const assay = must(config.saveTest({ data: { name: 'Glucose LIS', instrumentId: instrument.id, unit: 'mmol/L' } }, actor));
  const operational = makeOperationalQc(db, { testId: assay.id, instrumentId: instrument.id, assignments: [{ level: 1, lotNo: 'CURRENT' }] });
  must(config.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 100, sd: 2, qcLotId: operational.lotIds[0] } }, actor));
  must(lis.saveSettings({ data: { enabled: true, url: 'http://127.0.0.1:8787', token: 'test-only' } }, actor));
  const state = { queue: [], ackFails: false, readFails: false, loseResponse: false, calls: [] };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (state.readFails) throw new Error('Mất kết nối');
    if (String(url).includes('qc-results?')) return { ok: true, json: async () => ({ items: structuredClone(state.queue) }) };
    if (String(url).endsWith('/decide')) {
      const body = JSON.parse(options.body); state.calls.push(body);
      if (state.ackFails) throw new Error('Mất xác nhận');
      state.queue = state.queue.filter((item) => item.message.messageId !== body.messageId);
      if (state.loseResponse) throw new Error('Đã xử lý nhưng mất phản hồi');
    }
    return { ok: true, json: async () => ({ ok: true }) };
  };
  t.after(() => { globalThis.fetch = originalFetch; try { db.close(); } catch { /* Có ca đóng rồi mở lại CSDL. */ } });
  const record = (id = 'message-1', value = 100) => ({ id, status: 'pending', receivedAt: '2026-08-05T07:00:00+07:00',
    message: { messageId: id, analyzerId: 'LIS-01', testCode: 'GLU', qcLevel: 'L1', qcLotCode: 'CURRENT', unit: 'mmol/L',
      value, measuredAt: '2026-08-05T07:00:00+07:00', runId: id },
    resolved: { ok: true, code: 'RESOLVED', qclabTestId: assay.id, level: 1, lot: 'CURRENT', displayName: 'Glucose' } });
  return { db, config, lis, actor, assay, operational, state, record,
    receive: (item, answers) => { state.queue = [item]; return lis.importResult({ data: { record: item, ...answers } }, actor); },
    count: (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n };
}

test('LIS: nhận đúng lô, giá trị và đơn vị; ghi dấu vết nguồn cùng điểm QC', async (t) => {
  const f = fixture(t);
  const saved = must(await f.receive(f.record()));
  const point = f.db.prepare('SELECT lot,val FROM qc_points WHERE id=?').get(saved.pointId);
  assert.equal(point.lot, 'CURRENT'); assert.equal(point.val, 100);
  const receipt = f.db.prepare('SELECT * FROM lis_imports').get();
  assert.equal(receipt.point_id, saved.pointId);
  assert.ok(receipt.acknowledged_at);
  assert.equal(JSON.parse(receipt.record_json).message.unit, 'mmol/L');
});

test('LIS: không ép giá trị thiếu, trống, boolean hoặc sai định dạng thành 0', async (t) => {
  const f = fixture(t);
  for (const [index, value] of [null, undefined, '', '  ', false, true, [], {}, NaN, Infinity, '12,5', '12abc'].entries()) {
    const record = f.record(`invalid-${index}`); record.message.value = value;
    const result = await f.receive(record);
    assert.equal(result.ok, false, `Không được nhận ${String(value)}`);
  }
  assert.equal(f.count('qc_points'), 0); assert.equal(f.count('lis_imports'), 0); assert.equal(f.state.calls.length, 0);
});

test('LIS: số 0 thật và chuỗi số hợp lệ vẫn được nhận', async (t) => {
  const f = fixture(t);
  for (const [id, value, expected, confirmedDeviation] of [['zero', 0, 0, -50], ['numeric', '1e2', 100]]) {
    const saved = must(await f.receive(f.record(id, value), { confirmedDeviation }));
    assert.equal(f.db.prepare('SELECT val FROM qc_points WHERE id=?').get(saved.pointId).val, expected);
  }
});

test('LIS: thiếu lô hoặc lô khác không được rơi về lô đang dùng', async (t) => {
  const f = fixture(t);
  for (const lot of ['', 'OTHER', '  ']) {
    const record = f.record(`lot-${lot || 'empty'}`); record.resolved.lot = lot;
    assert.equal((await f.receive(record)).ok, false);
  }
  assert.equal(f.count('qc_points'), 0); assert.equal(f.state.calls.length, 0);
});

test('LIS: đơn vị khác hoặc chưa khai bị chặn, không tự quy đổi', async (t) => {
  const f = fixture(t);
  for (const unit of ['', 'mg/dL', 'MMOL/L']) {
    const record = f.record(`unit-${unit || 'empty'}`); record.message.unit = unit;
    assert.equal((await f.receive(record)).ok, false);
  }
  f.db.prepare("UPDATE tests SET unit='' WHERE id=?").run(f.assay.id);
  assert.equal((await f.receive(f.record('missing-unit'))).error.code, 'lis-unit-mismatch');
  assert.equal(f.count('qc_points'), 0); assert.equal(f.state.calls.length, 0);
});

test('LIS: lô song song hợp lệ nhận đúng lô và Mean/SD ứng viên', async (t) => {
  const f = fixture(t);
  const lot = must(f.config.saveLot({ data: { lotNo: 'PARALLEL', level: 1 } }, f.actor));
  must(f.config.createLotTransition({ data: { panelId: f.operational.panelId, fromLotId: f.operational.lotIds[0], toLotId: lot.id,
    startDate: '2026-08-01', status: 'active', criteria: [{ testId: f.assay.id, level: 1, mean: 200, sd: 4 }] } }, f.actor));
  const record = f.record('parallel', 200); record.resolved.lot = 'PARALLEL';
  const saved = must(await f.receive(record));
  const point = f.db.prepare('SELECT lot,qc_mean,qc_sd FROM qc_points WHERE id=?').get(saved.pointId);
  assert.equal(point.lot, 'PARALLEL'); assert.equal(point.qc_mean, 200); assert.equal(point.qc_sd, 4);
  assert.equal(createEntryHandlers(f.db).queryPoints(f.assay.id, 1).length, 0);
});

test('LIS: máy ngừng hoạt động không nhận QC, bản tin còn trong hàng chờ để nhận sau khi bật máy', async (t) => {
  const f = fixture(t);
  const item = f.record();
  f.db.prepare('UPDATE instruments SET active=0 WHERE id=?').run(f.assay.instrument_id);
  assert.equal((await f.receive(item)).error?.code, 'instrument-inactive');
  assert.equal(f.count('lis_imports'), 0);
  assert.equal(f.count('qc_points'), 0);
  assert.deepEqual(f.state.calls, []);
  assert.deepEqual(f.state.queue, [item]);
  f.db.prepare('UPDATE instruments SET active=1 WHERE id=?').run(f.assay.instrument_id);
  must(await f.lis.importResult({ data: { record: item } }, f.actor));
  assert.equal(f.count('qc_points'), 1);
  assert.deepEqual(f.state.queue, []);
});

test('LIS: kỳ khoá giữ nguyên hàng chờ, không tạo dấu vết nhận hoặc báo imported', async (t) => {
  const f = fixture(t);
  must(confirmLock(createReportHandlers(f.db), { ym: '2026-08', note: 'Kiểm tra LIS' }, f.actor));
  assert.equal((await f.receive(f.record())).error.code, 'period-locked');
  assert.equal(f.count('lis_imports'), 0); assert.equal(f.count('qc_points'), 0); assert.equal(f.state.calls.length, 0);
});

test('LIS: lỗi ghi dấu vết hoàn nguyên cả điểm QC và nhật ký, không gửi xác nhận', async (t) => {
  const f = fixture(t), audits = f.count('activity');
  f.db.exec("CREATE TRIGGER fail_lis_receipt BEFORE INSERT ON lis_imports BEGIN SELECT RAISE(ABORT, 'receipt-failed'); END");
  await assert.rejects(f.receive(f.record()), /receipt-failed/);
  assert.equal(f.count('qc_points'), 0); assert.equal(f.count('lis_imports'), 0);
  assert.equal(f.count('activity'), audits); assert.equal(f.state.calls.length, 0);
});

test('LIS: nhận lại sau mất xác nhận dùng đúng pointId, không thêm điểm hoặc lặp nhập', async (t) => {
  const f = fixture(t), record = f.record(); f.state.ackFails = true;
  const first = must(await f.receive(record)); assert.ok(first.gatewayWarning);
  const imports = f.db.prepare("SELECT COUNT(*) AS n FROM activity WHERE type='Nhận QC từ LIS'").get().n;
  f.state.ackFails = false;
  const retried = must(await f.lis.importResult({ data: { record } }, f.actor));
  assert.equal(retried.pointId, first.pointId); assert.equal(retried.gatewayWarning, undefined);
  assert.equal(f.state.queue.length, 0); assert.equal(f.count('qc_points'), 1); assert.equal(f.count('lis_imports'), 1);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM activity WHERE type='Nhận QC từ LIS'").get().n, imports);
  assert.equal(must(await f.lis.importResult({ data: { record } }, f.actor)).pointId, first.pointId);
});

test('LIS: Gateway đã xử lý nhưng mất phản hồi vẫn nhận lại an toàn', async (t) => {
  const f = fixture(t), record = f.record(); f.state.loseResponse = true;
  const first = must(await f.receive(record)); assert.ok(first.gatewayWarning); assert.equal(f.state.queue.length, 0);
  f.state.loseResponse = false;
  const retry = must(await f.lis.importResult({ data: { record } }, f.actor));
  assert.equal(retry.pointId, first.pointId); assert.equal(f.count('qc_points'), 1); assert.equal(retry.gatewayWarning, undefined);
});

test('LIS: làm mới hàng chờ tự gửi lại xác nhận, kể cả sau khi tạo lại handler', async (t) => {
  const f = fixture(t); f.state.ackFails = true;
  const first = must(await f.receive(f.record()));
  f.state.ackFails = false;
  const queue = must(await createLisHandlers(f.db).pullQueue(f.actor));
  assert.equal(queue.pending.length, 0); assert.equal(f.state.queue.length, 0);
  assert.equal(f.count('qc_points'), 1);
  assert.equal(f.db.prepare('SELECT point_id FROM lis_imports').get().point_id, first.pointId);
});

test('LIS: mở lại CSDL và đổi localhost vẫn giữ mã bản tin đã nhận', async (t) => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'qc-lis-')), 'qc.db');
  const f = fixture(t, file), record = f.record(); f.state.ackFails = true;
  const first = must(await f.receive(record)); f.db.close();
  const reopened = openDatabase(file); t.after(() => reopened.close());
  const lis = createLisHandlers(reopened); f.state.ackFails = false;
  must(lis.saveSettings({ data: { enabled: true, url: 'http://localhost:8787', token: 'changed-token' } }, f.actor));
  const retried = must(await lis.importResult({ data: { record } }, f.actor));
  assert.equal(retried.pointId, first.pointId);
  assert.equal(reopened.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, 1);
});

test('LIS: hai yêu cầu nhận đồng thời chỉ tạo một điểm và một dấu vết', async (t) => {
  const f = fixture(t), record = f.record(); f.state.queue = [record];
  const results = await Promise.all([f.lis.importResult({ data: { record } }, f.actor), f.lis.importResult({ data: { record } }, f.actor)]);
  assert.equal(must(results[0]).pointId, must(results[1]).pointId);
  assert.equal(f.count('qc_points'), 1); assert.equal(f.count('lis_imports'), 1);
});

test('LIS: retry không đổi lô sau khi cấu hình lô đã chuyển hoặc kỳ đã khoá', async (t) => {
  const f = fixture(t), record = f.record(); f.state.ackFails = true;
  const first = must(await f.receive(record));
  const lot = must(f.config.saveLot({ data: { lotNo: 'AFTER', level: 1 } }, f.actor));
  must(f.config.saveTestLevel({ testId: f.assay.id, data: { level: 1, mean: 200, sd: 3, qcLotId: lot.id } }, f.actor));
  must(confirmLock(createReportHandlers(f.db), { ym: '2026-08' }, f.actor));
  f.state.ackFails = false;
  assert.equal(must(await f.lis.importResult({ data: { record } }, f.actor)).pointId, first.pointId);
  assert.equal(f.db.prepare('SELECT lot FROM qc_points WHERE id=?').get(first.pointId).lot, 'CURRENT');
  assert.equal(f.count('qc_points'), 1);
});

test('LIS: cùng mã nhưng nguồn đổi giá trị không được xác nhận hoặc ghi đè', async (t) => {
  const f = fixture(t), record = f.record(); f.state.ackFails = true;
  must(await f.receive(record)); f.state.ackFails = false; f.state.calls = [];
  record.message.value = 999; f.state.queue = [record];
  const result = await f.lis.importResult({ data: { record } }, f.actor);
  assert.equal(result.error.code, 'lis-message-conflict'); assert.equal(f.state.calls.length, 0);
  const queue = must(await f.lis.pullQueue(f.actor));
  assert.equal(queue.pending.length, 0); assert.equal(queue.unresolved.length, 1);
  assert.equal(f.db.prepare('SELECT val FROM qc_points').get().val, 100);
});

test('LIS: không nhận nhầm điểm nhập tay là bản tin LIS và không bỏ bản tin đã lưu', async (t) => {
  const f = fixture(t), record = f.record();
  must(createEntryHandlers(f.db).addPoint({ data: { testId: f.assay.id, level: 1, date: '2026-08-05', runId: record.message.runId, val: 100 } }, f.actor));
  assert.equal((await f.receive(record)).error.code, 'duplicate-run');
  assert.equal(f.count('lis_imports'), 0); assert.equal(f.state.calls.length, 0);
  const second = f.record('with-receipt'); f.state.ackFails = true;
  must(await f.receive(second)); f.state.calls = [];
  assert.equal((await f.lis.rejectResult({ data: { messageId: second.message.messageId } }, f.actor)).error.code, 'already-imported');
  assert.equal(f.state.calls.length, 0);
});

test('LIS: chỉ-xem không được nhận mới, retry hoặc kích hoạt gửi xác nhận qua hàng chờ', async (t) => {
  const f = fixture(t), record = f.record(), viewer = { ...f.actor, role: 'viewer' };
  f.state.queue = [record];
  assert.equal((await f.lis.importResult({ data: { record } }, viewer)).error.code, 'forbidden');
  f.state.ackFails = true; must(await f.receive(record)); f.state.calls = [];
  assert.equal((await f.lis.importResult({ data: { record } }, viewer)).error.code, 'forbidden');
  assert.equal((await f.lis.pullQueue(viewer)).error.code, 'forbidden'); assert.equal(f.state.calls.length, 0);
});

test('LIS: migration và backup giữ được dấu vết, phục hồi không làm mất bảo vệ nhận trùng', async (t) => {
  const f = fixture(t); f.db.exec('DROP TABLE lis_imports');
  f.db.prepare("UPDATE app_meta SET value='12' WHERE key='schemaVersion'").run(); applySchema(f.db);
  assert.equal(f.db.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").get().value, String(SCHEMA_VERSION));
  f.state.ackFails = true; const first = must(await f.receive(f.record()));
  const snapshot = dumpAllTables(f.db);
  const restored = openDatabase(':memory:'); t.after(() => restored.close());
  restoreAllTables(restored, snapshot);
  assert.equal(restored.prepare('SELECT point_id FROM lis_imports').get().point_id, first.pointId);
  const withoutReceipts = { ...snapshot, lis_imports: [] };
  assert.ok(recordsLostByRestore(f.db, { kind: 'json', data: withoutReceipts }).some((loss) => loss.table === 'lis_imports'));
});

test('LIS: hàng chờ giữ nguyên lý do chưa ánh xạ và tách bản tin sai dữ liệu khỏi sẵn sàng nhận', async (t) => {
  const f = fixture(t), unmapped = f.record('unmapped'), badUnit = f.record('bad-unit'), badLot = f.record('bad-lot');
  unmapped.resolved = { ok: false, code: 'UNMAPPED_TEST', reason: 'Chưa ánh xạ mã GLU' };
  badUnit.message.unit = 'mg/dL'; badLot.resolved.lot = 'OTHER';
  f.state.queue = [unmapped, badUnit, badLot, f.record('valid')];
  const queue = must(await f.lis.pullQueue(f.actor));
  assert.equal(queue.pending.length, 1); assert.equal(queue.unresolved.length, 3);
  assert.equal(queue.unresolved[0].resolved.reason, 'Chưa ánh xạ mã GLU');
  assert.equal(f.count('qc_points'), 0); assert.equal(f.state.calls.length, 0);
});

test('LIS: bản tin đã nhận rồi huỷ điểm không tạo lại điểm khi gửi lại xác nhận', async (t) => {
  const f = fixture(t), record = f.record(); f.state.ackFails = true;
  const saved = must(await f.receive(record));
  must(createEntryHandlers(f.db).voidPoint({ data: { pointId: saved.pointId, kind: 'data-entry', reason: '' } }, f.actor));
  f.state.ackFails = false;
  assert.equal(must(await f.lis.importResult({ data: { record } }, f.actor)).pointId, saved.pointId);
  assert.equal(f.count('qc_points'), 1);
  assert.equal(f.db.prepare('SELECT voided FROM qc_points WHERE id=?').get(saved.pointId).voided, 1);
});

test('LIS: đọc hết các trang hàng chờ, bản tin hợp lệ không bị bản tin chưa ánh xạ che mất', async (t) => {
  const f = fixture(t), seen = [];
  const unmapped = Array.from({ length: 500 }, (_, i) => ({ ...f.record(`unmapped-${i}`), resolved: { ok: false, code: 'UNMAPPED', reason: 'Chưa ánh xạ' } }));
  const valid = f.record('valid-after-500');
  const pages = { '': { items: unmapped, nextCursor: 'unmapped-499' }, 'unmapped-499': { items: [valid], nextCursor: null } };
  globalThis.fetch = async (url, options) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === '/api/v1/qc-results') {
      seen.push(parsed.searchParams.get('after') || '');
      return { ok: true, json: async () => structuredClone(pages[parsed.searchParams.get('after') || '']) };
    }
    if (parsed.pathname.endsWith('/decide')) {
      const body = JSON.parse(options.body); f.state.calls.push(body);
      pages['unmapped-499'].items = pages['unmapped-499'].items.filter((item) => item.message.messageId !== body.messageId);
    }
    return { ok: true, json: async () => ({ ok: true }) };
  };
  const queue = must(await f.lis.pullQueue(f.actor));
  assert.deepEqual(seen, ['', 'unmapped-499']);
  assert.equal(queue.pending.length, 1); assert.equal(queue.unresolved.length, 500);
  const saved = must(await f.lis.importResult({ data: { record: valid } }, f.actor));
  assert.equal(saved.gatewayWarning, undefined); assert.equal(f.count('qc_points'), 1);
});

test('LIS: tên người nhận/bỏ dài hoặc xuống dòng vẫn gửi được sang Gateway', async (t) => {
  const f = fixture(t), actor = { ...f.actor, name: `Nguyễn\nVăn ${'A'.repeat(250)}` };
  must(await f.lis.importResult({ data: { record: (f.state.queue = [f.record('long-name')])[0] } }, actor));
  f.state.queue = [f.record('reject-me')];
  must(await f.lis.rejectResult({ data: { messageId: 'reject-me', note: '  dòng 1\ndòng 2  ' } }, actor));
  assert.equal(f.state.calls.length, 2);
  for (const call of f.state.calls) {
    assert.ok(call.by.length <= 200 && call.by.startsWith('Nguyễn Văn A'));
    assert.doesNotMatch(call.by, /[\u0000-\u001f]/u);
  }
  assert.equal(f.state.calls[1].note, 'dòng 1 dòng 2');
});

test('LIS: cùng bản tin gốc dưới mã Gateway mới (sau phục hồi Gateway) không thành điểm QC thứ hai', async (t) => {
  const f = fixture(t), source = { sourceId: 'LIS01', messageId: 'QC-0001' };
  const first = must(await f.receive({ ...f.record('gateway-uuid-1'), source }));
  assert.equal(first.gatewayWarning, undefined);
  const again = { ...f.record('gateway-uuid-2'), source }; f.state.queue = [again]; f.state.calls = [];
  const queue = must(await f.lis.pullQueue(f.actor));
  assert.equal(queue.pending.length, 0); assert.equal(queue.unresolved[0].resolved.code, 'DUPLICATE_SOURCE');
  assert.equal((await f.lis.importResult({ data: { record: again } }, f.actor)).error.code, 'lis-duplicate-source');
  assert.equal(f.count('qc_points'), 1); assert.equal(f.state.calls.length, 0);
  // Bỏ bản tin trùng vẫn được phép; nguồn khác cùng mã gốc vẫn nhận bình thường.
  must(await f.lis.rejectResult({ data: { messageId: 'gateway-uuid-2' } }, f.actor));
  const otherSource = { ...f.record('gateway-uuid-3', 101), source: { sourceId: 'LIS02', messageId: 'QC-0001' } };
  otherSource.message.runId = 'other-run';
  must(await f.receive(otherSource));
  assert.equal(f.count('qc_points'), 2);
});

/** Lần chạy theo thứ tự chung của Westgard, kèm kết luận của lần cuối. */
function runsOf(f) {
  const points = createEntryHandlers(f.db).queryPoints(f.assay.id, 1);
  return { ids: points.map(p => p.run_id), values: points.map(p => p.val), last: points.at(-1).verdict };
}
const measured = (record, runId, time) => {
  record.message.runId = runId; record.message.measuredAt = new Date(`2026-08-05T${time}`).toISOString();
  return record;
};

test('LIS: mã tuỳ ý xếp theo giờ đo dù nhận theo thứ tự nào', async (t) => {
  for (const [first, second] of [['Z1', 'A2'], ['f3a', '0b1'], ['LIS-57', 'LIS-58'], ['10', '9']]) {
    for (const reverse of [false, true]) {
      const f = fixture(t);
      const items = [measured(f.record('m1', 100), first, '08:00:00'), measured(f.record('m2', 108), second, '09:00:00')];
      for (const item of reverse ? items.reverse() : items) must(await f.receive(item));
      const runs = runsOf(f);
      assert.deepEqual(runs.values, [100, 108], `${first} rồi ${second}`);
      assert.equal(runs.last, 'rej');
      // Mã gốc xếp đúng sẵn thì giữ nguyên.
      if (first === 'LIS-57') assert.deepEqual(runs.ids, [first, second]);
    }
  }
});

test('LIS: lần hỏng đo sau lần nhập tay không bị xếp về trước, lần nhập tay kế tiếp vẫn ở cuối', async (t) => {
  const f = fixture(t), entry = createEntryHandlers(f.db);
  const add = (runId, val, time) => {
    const point = must(entry.addPoint({ data: { testId: f.assay.id, level: 1, date: '2026-08-05', runId, val } }, f.actor));
    if (time) f.db.prepare("UPDATE qc_points SET tea_snapshot_json=json_set(tea_snapshot_json,'$.capturedAt',?) WHERE id=?")
      .run(new Date(`2026-08-05T${time}`).toISOString(), point.id);
  };
  add('2026-08-05-1', 100, '08:00:00');
  must(await f.receive(measured(f.record('bad', 108), '57', '08:30:00')));
  assert.deepEqual(runsOf(f).values, [100, 108]);
  assert.equal(runsOf(f).last, 'rej');
  // Lần đo trước cả hai, nhận muộn, không được thành kết luận mới nhất.
  must(await f.receive(measured(f.record('early', 101), 'Z-early', '07:00:00')));
  assert.deepEqual(runsOf(f).values, [101, 100, 108]);
  const next = nextSharedRunId('2026-08-05', runsOf(f).ids, runsOf(f).ids);
  add(next, 99, '08:40:00');
  assert.equal(runsOf(f).last, 'ok');
  for (const [i, runId] of ['58', '59', '60'].entries()) must(await f.receive(measured(f.record(runId, 100), runId, `09:0${i}:00`)));
  assert.deepEqual(runsOf(f).values, [101, 100, 108, 99, 100, 100, 100]);
  assert.ok(runsOf(f).ids.every(id => id.length < 60), 'mã không nối dài qua từng lần');
  const audit = f.db.prepare("SELECT detail FROM activity WHERE type='Nhận QC từ LIS' ORDER BY rowid LIMIT 1").get();
  assert.match(audit.detail, /lần chạy 57 lưu là 2026-08-05-1~083000~57 theo giờ đo/);
  assert.equal(JSON.parse(f.db.prepare("SELECT record_json FROM lis_imports WHERE message_id='bad'").get().record_json).message.runId, '57');
});

test('LIS: nhập bù khác ngày không có giờ đo, lần nhận sau đứng sau', async (t) => {
  const f = fixture(t);
  must(createEntryHandlers(f.db).addPoint({ data: { testId: f.assay.id, level: 1, date: '2026-08-05', val: 100 } }, f.actor));
  must(await f.receive(measured(f.record('bad', 108), '57', '08:30:00')));
  assert.deepEqual(runsOf(f).values, [100, 108]);
});

test('LIS: các mức của một lần chạy về cùng mã đã xếp, kể cả mã dài 120 ký tự', async (t) => {
  for (const runId of ['57', '0'.repeat(120)]) {
    const f = fixture(t);
    f.db.prepare("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('l2',(SELECT group_id FROM qc_lots WHERE id=?),'CUR-2',2)").run(f.operational.lotIds[0]);
    must(f.config.saveTestLevel({ testId: f.assay.id, data: { level: 2, mean: 200, sd: 4, qcLotId: 'l2' } }, f.actor));
    must(await f.receive(measured(f.record('old', 100), 'Z'.repeat(runId.length), '08:00:00')));
    must(await f.receive(measured(f.record('one', 100), runId, '09:00:00')));
    const two = measured(f.record('two', 200), runId, '09:00:40'); two.resolved.level = 2; two.resolved.lot = 'CUR-2';
    must(await f.receive(two));
    const rows = f.db.prepare("SELECT DISTINCT p.run_id,p.run_context FROM qc_points p JOIN lis_imports i ON i.point_id=p.id WHERE i.message_id IN ('one','two')").all();
    assert.equal(rows.length, 1, 'M1 và M2 phải cùng lần chạy');
    assert.notEqual(rows[0].run_id, runId);
    assert.equal(runsOf(f).ids.at(-1), rows[0].run_id);
  }
});

test('LIS: giá trị vượt ±5SD chỉ được ghi khi đã xác nhận đúng độ lệch, trả kết luận như nhập tay', async (t) => {
  const f = fixture(t), record = f.record('extreme', 111);
  const held = await f.receive(record);
  assert.deepEqual([held.ok, held.error.code, held.error.deviation], [false, 'extreme-value', 5.5]);
  assert.equal(f.count('qc_points'), 0); assert.equal(f.count('lis_imports'), 0); assert.equal(f.state.calls.length, 0);
  assert.equal((await f.receive(record, { confirmedDeviation: 6 })).error.code, 'extreme-value', 'xác nhận cho giá trị khác không dùng lại');
  const saved = must(await f.receive(record, { confirmedDeviation: 5.5 }));
  assert.deepEqual([saved.point.id, saved.point.verdict, saved.point.level, saved.point.date, saved.point.retroChanges], [saved.pointId, 'rej', 1, '2026-08-05', []]);
  assert.ok(saved.point.rules.includes('1-3s'));
  // Đúng ±5SD vẫn nhận thẳng, như nhập tay.
  assert.equal(must(await f.receive(f.record('edge', 110))).point.verdict, 'rej');
  // Nhận lại bản tin đã lưu chỉ gửi xác nhận, không báo kết luận lần nữa.
  assert.equal(must(await f.receive(record)).point, undefined);
});

test('LIS: điểm lùi ngày đổi kết luận lần sau thì ghi lý do rồi nhận tiếp được', async (t) => {
  const f = fixture(t), entry = createEntryHandlers(f.db);
  must(entry.addPoint({ data: { testId: f.assay.id, level: 1, date: '2026-08-06', val: 105 } }, f.actor));
  const record = f.record('late', 105);
  const asked = await f.receive(record);
  assert.equal(asked.error.code, 'retro-reason-required');
  assert.equal(f.count('qc_points'), 1);
  const saved = must(await f.receive(record, { retroReason: 'Máy gửi muộn kết quả ngày 05/08' }));
  assert.equal(saved.point.retroChanges.length, 1);
  assert.match(f.db.prepare("SELECT detail FROM activity WHERE type='Nhập QC' ORDER BY rowid DESC LIMIT 1").get().detail, /Lý do: Máy gửi muộn/);
});

test('LIS: lô đã thay vẫn không nhận tự động, câu báo chỉ cách nhập tay đúng lô', async (t) => {
  const f = fixture(t);
  const next = must(f.config.saveLot({ data: { lotNo: 'NEXT', level: 1, opened: '2026-08-10' } }, f.actor)).id;
  f.db.prepare('UPDATE qc_lots SET group_id=(SELECT group_id FROM qc_lots WHERE id=?) WHERE id=?').run(f.operational.lotIds[0], next);
  must(f.config.saveTestLevel({ testId: f.assay.id, data: { level: 1, mean: 110, sd: 2, qcLotId: next } }, f.actor));
  const refused = await f.receive(f.record('old-lot', 100));
  assert.equal(refused.error.code, 'lis-lot-mismatch');
  assert.match(refused.error.message, /còn dùng vào ngày 05\/08\/2026: nhập kết quả ở thẻ Nhập QC.*chọn lô CURRENT/);
  const other = f.record('other-lot', 100); other.resolved.lot = 'OTHER';
  assert.match((await f.receive(other)).error.message, /Kiểm tra ánh xạ lô/);
  // Làm theo câu báo thì ghi được vào đúng lô và dải cũ.
  const manual = must(createEntryHandlers(f.db).addPoint({ data: { testId: f.assay.id, level: 1, date: '2026-08-05', val: 100, lotNo: 'CURRENT' } }, f.actor));
  assert.deepEqual([manual.lot, manual.qc_mean], ['CURRENT', 100]);
});

test('LIS: mức nhập tay sau mặc định ghép vào cùng lần chạy LIS', async (t) => {
  const f = fixture(t), entry = createEntryHandlers(f.db);
  f.db.prepare("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('l2',(SELECT group_id FROM qc_lots WHERE id=?),'CUR-2',2)").run(f.operational.lotIds[0]);
  must(f.config.saveTestLevel({ testId: f.assay.id, data: { level: 2, mean: 200, sd: 4, qcLotId: 'l2' } }, f.actor));
  must(await f.receive(f.record('57', 105)));
  const ids = f.db.prepare('SELECT run_id FROM qc_points').all().map(row => row.run_id);
  const second = must(entry.addPoint({ data: { testId: f.assay.id, level: 2, date: '2026-08-05', val: 210, runId: nextSharedRunId('2026-08-05', [], ids) } }, f.actor));
  assert.equal(second.verdict, 'rej', '2-2s liên mức chỉ thấy khi hai mức cùng lần chạy');
});

test('LIS: lời báo sau khi nhận cùng cách nói và màu với nhập tay', () => {
  const say = (point, ...rest) => { clearToasts(); showPointSaved({ level: 1, date: '2026-08-05', rules: [], retroChanges: [], ...point }, ...rest); const [{ message, kind }] = toastStore.getState().toasts; return [message, kind]; };
  assert.deepEqual(say({ verdict: 'ok' }), ['Đã lưu Mức 1 ngày 05/08/2026.', 'ok']);
  assert.deepEqual(say({ verdict: 'ok' }, '', 'Glucose '), ['Đã lưu Glucose mức 1 ngày 05/08/2026.', 'ok']);
  assert.deepEqual(say({ verdict: 'warn', rules: ['1-2s'] }, ' · lô cũ A'), ['Mức 1 · lô cũ A cảnh báo — 1-2s.', 'warn']);
  assert.deepEqual(say({ verdict: 'rej', rules: ['1-3s'] }, '', 'Glucose '), ['Glucose mức 1 vi phạm — 1-3s', 'rej']);
});
