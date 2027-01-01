// Đổi ngưỡng k, h của CUSUM không làm đổi tín hiệu của lần chạy đã có, cùng
// nguyên tắc với cấu hình luật Westgard (`rule-config-history.test.mjs`).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { ensureUser, must } from './helpers/nce-flow.mjs';
import { listActivity } from './helpers/activity.mjs';
import { cusumNotice } from '../renderer/lib/entry-verdict.ts';
const require = createRequire(import.meta.url);

const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { applySchema, readSchemaVersion, SCHEMA_VERSION } = require('../../app-dist/main/db/schema.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { isoLocalDate, isoLocalDateAfter } = require('../../app-dist/main/domain/local-date.js');
const admin = { userId: 'u-admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 't' };

/** Một mức, Mean 100, SD 2: giá trị 103 là z = +1,5. */
function fixture(t, cusum = { cusumOn: true, cusumK: 0.5, cusumH: 2 }) {
  const db = openDatabase(':memory:'); t.after(() => db.close());
  ensureUser(db, admin);
  const config = createConfigHandlers(db);
  const instrument = config.saveInstrument({ data: { name: 'Máy' } }, admin).data;
  const base = { name: 'Glucose', instrumentId: instrument.id, unit: 'mmol/L' };
  const assay = must(config.saveTest({ data: { ...base, ...cusum } }, admin), 'tạo xét nghiệm');
  const lot = must(config.saveLot({ data: { lotNo: 'LOT-1', level: 1 } }, admin), 'tạo lô');
  must(config.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 100, sd: 2, qcLotId: lot.id } }, admin), 'gán mức');
  makeOperationalQc(db, { testId: assay.id, instrumentId: instrument.id, assignments: [{ level: 1, lotId: lot.id }] });
  const entry = createEntryHandlers(db), westgard = createWestgardHandlers(db);
  const save = (cusumOn, cusumK, cusumH) => must(config.saveTest({ id: assay.id, data: { ...base, cusumOn, cusumK, cusumH } }, admin), 'đổi ngưỡng');
  const add = (runId, val = 103, date = isoLocalDate()) => must(entry.addPoint({ data: { testId: assay.id, level: 1, date, runId, val } }, admin), 'nhập điểm').id;
  const view = () => {
    const { points, cusum } = westgard.analyzeLevel(assay.id, 1);
    return { runs: points.map(p => p.runId), signals: points.map(p => p.cusumSignal), cPos: cusum.cPos, hs: cusum.limits.map(l => l.h), k: cusum.k, h: cusum.h };
  };
  const history = () => db.prepare('SELECT COUNT(*) AS n FROM cusum_config_history').get().n;
  return { db, config, westgard, assay, save, add, view, history };
}

test('đổi k, h: lần chạy đã có giữ giá trị và tín hiệu, lần nhập sau xét cả chuỗi theo ngưỡng mới', (t) => {
  const { westgard, save, add, view } = fixture(t);
  add('1'); add('2');
  const before = view();
  assert.deepEqual(before.cPos, [1, 2]);
  assert.deepEqual(before.signals, [null, 'CUSUM +h']);

  save(true, 1, 4);
  const kept = view();
  assert.deepEqual(kept.cPos, before.cPos);
  assert.deepEqual(kept.signals, before.signals);
  assert.deepEqual([kept.hs, kept.k, kept.h], [[2, 2], 1, 4]);
  assert.deepEqual(westgard.listTestSummaries()[0].levels[0].latestRules, ['CUSUM +h'], 'Tổng quan và Nhập QC cũng giữ tín hiệu cũ');

  add('3');
  const after = view();
  assert.deepEqual(after.cPos, [1, 2, 1.5], 'điểm mới cộng theo k = 1 từ đầu chuỗi: 0,5 + 0,5 + 0,5');
  assert.deepEqual(after.signals, [null, 'CUSUM +h', null]);
  assert.deepEqual(after.hs, [2, 2, 4]);
  assert.deepEqual(westgard.listTestSummaries()[0].levels[0].latestRules, []);
});

test('nới hoặc siết ngưỡng đều không đổi phần cũ; nhập lùi ngày dùng ngưỡng mới', (t) => {
  const { save, add, view } = fixture(t, { cusumOn: true, cusumK: 0.5, cusumH: 4 });
  add('1'); add('2');
  save(true, 0.5, 1);
  assert.deepEqual(view().signals, [null, null], 'siết ngưỡng không tạo cảnh báo cho lần chạy cũ');
  add('0', 103, isoLocalDateAfter(-1));
  const { runs, signals, hs } = view();
  assert.deepEqual(runs, ['0', '1', '2']);
  assert.deepEqual(hs, [1, 4, 4]);
  assert.equal(signals[0], 'CUSUM +h');
});

test('tắt rồi bật lại với ngưỡng khác vẫn giữ kết quả cũ', (t) => {
  const { save, add, view, history } = fixture(t);
  add('1'); add('2');
  const before = view();
  save(false, 0.5, 2);
  save(false, 0.5, 9);
  save(true, 0.5, 9);
  assert.deepEqual(view().signals, before.signals);
  assert.deepEqual(view().hs, [2, 2]);
  assert.equal(history(), 2, 'ngưỡng gốc và một lần đổi');
});

test('bật CUSUM lần đầu tính cả chuỗi theo ngưỡng vừa đặt, chưa có gì để giữ', (t) => {
  const { save, add, view, history } = fixture(t, { cusumOn: false, cusumK: 0.5, cusumH: 4 });
  add('1'); add('2');
  save(true, 0.5, 2);
  assert.deepEqual(view().signals, [null, 'CUSUM +h']);
  assert.equal(history(), 0);
});

test('chỉ đổi k, h mới ghi lịch sử; nhật ký nói rõ kết quả cũ giữ nguyên', (t) => {
  const { db, save, add, history } = fixture(t);
  add('1');
  save(true, 0.5, 2);
  assert.equal(history(), 0);
  save(true, 0.5, 3);
  assert.equal(history(), 2);
  const detail = listActivity(db, 1)[0].detail;
  assert.match(detail, /CUSUM: bật, k = 0,5, h = 2 → bật, k = 0,5, h = 3/);
  assert.match(detail, /các lần chạy đã có giữ nguyên/);
});

test('lưu theo nhiều máy cũng giữ ngưỡng cũ', (t) => {
  const { config, assay, add, view } = fixture(t);
  add('1'); add('2');
  const row = config.listTests()[0];
  must(config.saveTest({ id: assay.id, data: { name: 'Glucose', unit: 'mmol/L', analyteId: row.analyte_id,
    assignmentIds: [assay.id], instrumentIds: [row.instrument_id], cusumOn: true, cusumK: 0.5, cusumH: 6 } }, admin), 'lưu nhiều máy');
  assert.deepEqual([view().hs, view().h], [[2, 2], 6]);
  assert.deepEqual(view().signals, [null, 'CUSUM +h']);
});

test('nâng cấp CSDL cũ: chưa có lịch sử thì cả chuỗi dùng ngưỡng hiện hành', (t) => {
  const { db, add, view } = fixture(t);
  add('1'); add('2');
  const before = view();
  db.exec("DROP TABLE cusum_config_history; UPDATE app_meta SET value='33' WHERE key='schemaVersion'");
  applySchema(db);
  assert.equal(readSchemaVersion(db), SCHEMA_VERSION);
  assert.deepEqual(view(), before);
});

test('Nhập QC giải thích cảnh báo CUSUM theo mức và hướng lệch', () => {
  const of = (...rules) => cusumNotice({ levels: rules.map((latestRules, i) => ({ level: i + 1, latestRules })) });
  assert.equal(cusumNotice(undefined), '');
  assert.equal(of([], ['1-2s']), '');
  assert.match(of(['1-2s', 'CUSUM +h'], ['CUSUM −h'], ['CUSUM ±h']),
    /^Cảnh báo CUSUM: Mức 1 lệch cao dần, Mức 2 lệch thấp dần, Mức 3 lệch cả hai hướng\. Tín hiệu này không tự loại điểm QC/);
});
