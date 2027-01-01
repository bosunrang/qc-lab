import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { filterWestgardBlocks, filterWestgardPoints, invalidWestgardRange, visibleAnalysis, westgardDateRange, westgardRangeText, WESTGARD_DAY_PRESETS } from '../renderer/lib/westgard-date-range.ts';
import { displayedWestgardBlocks, westgardExportRows } from '../renderer/lib/westgard-view.ts';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const actor = { userId: 'range-admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
const must = (result) => { assert.equal(result.ok, true, result.error?.message); return result.data; };

test('khoảng LJ: 7/14/30/60/90 ngày tính đủ hai đầu qua tháng, năm và năm nhuận', () => {
  assert.deepEqual([...WESTGARD_DAY_PRESETS], [7, 14, 30, 60, 90]);
  assert.deepEqual(westgardDateRange(7, '2026-01-03'), { from: '2025-12-28', to: '2026-01-03' });
  assert.deepEqual(westgardDateRange(14, '2024-03-01'), { from: '2024-02-17', to: '2024-03-01' });
  assert.deepEqual(westgardDateRange(30, '2026-01-10'), { from: '2025-12-12', to: '2026-01-10' });
  for (const today of ['2026-01-03', '2024-03-01', '2026-11-25']) for (const days of WESTGARD_DAY_PRESETS) {
    const range = westgardDateRange(days, today);
    assert.equal(range.to, today);
    assert.equal((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 + 1, days);
  }
  const points = ['2026-10-31', '2026-11-01', '2026-11-01', '2026-11-02'].map((date, id) => ({ date, id }));
  assert.deepEqual(filterWestgardPoints(points, { from: '2026-11-01', to: '2026-11-01' }).map((point) => point.id), [1, 2]);
  assert.deepEqual(filterWestgardPoints(points, { from: '', to: '2026-10-31' }).map((point) => point.id), [0]);
  assert.equal(filterWestgardPoints(points, { from: '2026-11-02', to: '' })[0], points[3]);
  assert.equal(invalidWestgardRange({ from: '2026-11-02', to: '2026-11-01' }), true);
  assert.deepEqual(filterWestgardPoints(points, { from: '2026-11-02', to: '2026-11-01' }), []);
  assert.equal(westgardRangeText({ from: '2026-11-01', to: '2026-11-02' }), '01/11/2026 – 02/11/2026');
});

test('CUSUM lọc sau đánh giá giữ giá trị cộng dồn, lần chạy cùng ngày, tín hiệu và trung bình động', () => {
  const day = '2026-11-01';
  const analysis = {
    points: ['2026-10-31', day, day, day, '2026-11-02'].map((date, id) => ({ date, id: String(id) })),
    cusum: { k: 0.4, h: 5, cPos: [4, 5, 5, 0, 0], cNeg: [0, 0, 0, -2, -3],
      flags: ['ok', 'rej', 'rej', 'ok', 'ok'], ma: [1, 2, 2, 0.3, -1],
      limits: [4, 4, 4, 5, 5].map(h => ({ k: 0.4, h })) },
  };
  const initial = structuredClone(analysis);
  assert.equal(visibleAnalysis(analysis, { range: { from: '', to: '' } }), analysis);
  const lot = visibleAnalysis(analysis, { excluded: new Set(['2']) });
  const result = visibleAnalysis(lot, { range: { from: day, to: day } });
  assert.deepEqual(result.points.map(p => p.id), ['1', '3']);
  assert.deepEqual(result.cusum, { k: 0.4, h: 5, cPos: [5, 0], cNeg: [0, -2], flags: ['rej', 'ok'], ma: [2, 0.3],
    limits: [{ k: 0.4, h: 4 }, { k: 0.4, h: 5 }] });
  for (const range of [{ from: '2026-11-02', to: day }, { from: '2026-11-03', to: '' }]) {
    const empty = visibleAnalysis(lot, { range });
    assert.deepEqual(empty.points, []);
    assert.deepEqual(empty.cusum, { k: 0.4, h: 5, cPos: [], cNeg: [], flags: [], ma: [], limits: [] });
  }
  assert.deepEqual(analysis, initial);
});

test('LJ lọc sau đánh giá: giữ 2-2s qua ranh giới ngày, mức bị loại theo và Mean/SD khi xuất', () => {
  const db = openDatabase(':memory:');
  try {
    const config = createConfigHandlers(db), entry = createEntryHandlers(db), westgard = createWestgardHandlers(db);
    const machine = must(config.saveInstrument({ data: { name: 'Máy lọc ngày' } }, actor));
    const assay = must(config.saveTest({ data: { name: 'Glucose lọc ngày', instrumentId: machine.id, unit: 'mmol/L' } }, actor));
    for (const [level, mean, sd] of [[1, 5, 0.2], [2, 15, 0.5]]) must(config.saveTestLevel({ testId: assay.id, data: { level, mean, sd } }, actor));
    makeOperationalQc(db, { testId: assay.id, instrumentId: machine.id, assignments: [{ level: 1 }, { level: 2 }] });
    for (const [date, level, val] of [['2026-10-31', 1, 5.44], ['2026-11-01', 1, 5.46], ['2026-11-01', 2, 15]]) {
      must(entry.addPoint({ data: { testId: assay.id, date, level, val, runId: '1' } }, actor));
    }
    const analysis = { 1: westgard.analyzeLevel(assay.id, 1), 2: westgard.analyzeLevel(assay.id, 2) };
    const original = JSON.stringify(analysis);
    const blocks = displayedWestgardBlocks([{ level: 1, mean: 5, sd: 0.2, lot: 'L1' }, { level: 2, mean: 15, sd: 0.5, lot: 'L2' }], analysis, [], () => false);
    const filtered = filterWestgardBlocks(blocks, { from: '2026-11-01', to: '2026-11-01' });
    const rejected = filtered[0].analysis.points[0], mate = filtered[1].analysis.points[0];
    assert.equal(filtered[0].analysis.points.length, 1);
    assert.equal(rejected.verdict, 'rej');
    assert.ok(rejected.rules.includes('2-2s'));
    assert.equal(rejected, analysis[1].points[1]);
    assert.equal(mate.runRejected, true);
    assert.ok(mate.runRejectedBy.includes(1));
    assert.equal(mate.accepted, false);
    assert.equal(filtered[0].mean, 5);
    assert.equal(filtered[0].sd, 0.2);
    assert.equal(filtered[0].analysis.cusum, analysis[1].cusum);
    const rows = westgardExportRows(filtered);
    assert.equal(rows.length, 2);
    assert.equal(rows[0][2], '01/11/2026');
    assert.equal(rows[0][5], rejected.targetMean);
    assert.match(rows[0][11], /2-2s/);
    assert.match(rows[1][9], /Mức 1/);
    assert.equal(JSON.stringify(analysis), original);
  } finally { db.close(); }
});

test('lọc lô cũ chỉ thay tập điểm, giữ lô, dải và bằng chứng ngoài khoảng', () => {
  const point = { id: 'old', date: '2026-10-31', runId: '1', val: 7.3, targetMean: 7, targetSd: 0.1, z: 3, verdict: 'rej', rules: ['2-2s'], supportRules: ['4-1s'], runRejected: true, accepted: false };
  const old = [{ level: 1, lotNo: 'OLD', mean: 7, sd: 0.1, analysis: { points: [point] } }];
  const blocks = displayedWestgardBlocks([{ level: 1, mean: 5, sd: 0.2, lot: 'NEW' }], { 1: { points: [] } }, old, () => true);
  const filtered = filterWestgardBlocks(blocks, { from: '2026-10-31', to: '2026-10-31' });
  assert.equal(filtered[0].lot, 'OLD');
  assert.equal(filtered[0].mean, 7);
  assert.equal(filtered[0].analysis.points[0], point);
  assert.equal(westgardExportRows(filtered)[0][12], '4-1s');
  assert.equal(filterWestgardBlocks(blocks, { from: '2026-11-01', to: '' })[0].analysis.points.length, 0);
  assert.equal(blocks[0].analysis.points.length, 1);
});
