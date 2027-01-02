// Lô song song có thể trùng ngày và mã lần với lô chính. Bảng điểm Westgard phải
// tách hàng theo luồng, không đặt điểm Đạt cạnh kết luận loại của luồng khác.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { indexVoidedPoints, runExclusionLabel } from '../renderer/lib/qc-point-rows.ts';

const server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
let WestgardPointTable;
try { ({ WestgardPointTable } = await server.ssrLoadModule('/pages/westgard/shared.tsx')); }
finally { await server.close(); }

const point = (id, runContext, extra = {}) => ({ id, date: '2026-09-05', runId: '2026-09-05-1', runContext, val: 100, z: 0, verdict: 'ok',
  rules: [], supportRules: [], accepted: true, runRejected: false, runRejectedBy: [], errorType: '—', errorDesc: '', cusumSignal: null, ...extra });
const card = (level, points, voidedPoints = []) => ({ key: String(level), level, archived: false, points, voidedPoints, header: null, empty: null, notes: null });
const voided = (run_context, run_id = '2026-09-05-1') => ({ date: '2026-09-05', run_id, run_context });
const rowsOf = cards => [...renderToStaticMarkup(createElement(WestgardPointTable, { cards, decimals: 1, summary: null }))
  .matchAll(/<tbody>(.*?)<\/tbody>/gs)].map(([, body]) => [...body.matchAll(/<tr.*?<\/tr>/gs)].map(([row]) => row.replace(/<[^>]+>/g, ' ')));

test('Hai bảng QC tra điểm đã huỷ theo cả mức và lô, kể cả khi đổi lô cùng mức', () => {
  const points = [{ level: 1, lot: 'L1' }, { level: 2, lot: 'L1' }, { level: 1, lot: 'L2' }, { level: 1, lot: '' }];
  const voidedFor = indexVoidedPoints(points);
  assert.deepEqual(voidedFor({ level: 1, lot: 'L1' }), [points[0]]);
  assert.deepEqual(voidedFor({ level: 2, lot: 'L2' }), []);
  assert.deepEqual(voidedFor({ level: 1, lot: '—' }), [points[3]]);
});

test('Nhãn loại nêu đúng các mức gây loại cùng lần chạy', () => {
  assert.equal(runExclusionLabel([1]), 'Bị loại ở Mức 1');
  assert.equal(runExclusionLabel([1, 3]), 'Bị loại ở Mức 1, Mức 3');
  assert.equal(runExclusionLabel(), 'Bị loại ở mức khác');
});

test('Lô song song trùng mã lần nằm ở hàng riêng với lô chính', () => {
  const [m1, m2] = rowsOf([card(1, [point('b1', 'parallel:x')]),
    card(2, [point('m2', 'main:x', { accepted: false, runRejected: true, runRejectedBy: [1] })])]);
  assert.equal(m1.length, 2);
  assert.equal(m2.length, 2);
  const main = m2.findIndex(row => row.includes('Bị loại ở Mức 1'));
  assert.ok(main >= 0);
  assert.doesNotMatch(m1[main], /Đạt/);
  assert.match(m1[1 - main], /Đạt/);
  assert.doesNotMatch(m2[1 - main], /Đạt|Bị loại/);
});

test('Các mức cùng luồng vẫn chung một hàng, kể cả dữ liệu cũ chưa có dấu luồng', () => {
  for (const context of ['main:x', '', undefined]) {
    const [m1, m2] = rowsOf([card(1, [point('a', context)]), card(2, [point('b', context)])]);
    assert.equal(m1.length, 1);
    assert.equal(m2.length, 1);
  }
});

test('Đã huỷ chỉ hiện ở đúng lần và luồng, dù cả mức không còn điểm hiệu lực', () => {
  const [m1, m2] = rowsOf([card(1, [], [voided('main:x')]), card(2, [
    point('a', 'main:x', { accepted: false, runRejected: true, runRejectedBy: [1] }),
    point('b', 'parallel:x'),
  ])]);
  const main = m2.findIndex(row => row.includes('Bị loại ở Mức 1'));
  assert.ok(main >= 0);
  assert.equal(m1.length, 2);
  assert.match(m1[main], /—\s+—\s+Đã huỷ\s+—\s+—/);
  assert.doesNotMatch(m1[1 - main], /Đã huỷ/);
});

test('Bản nhập lại thay nhãn huỷ, lần chỉ có điểm huỷ vẫn hiện đúng một dòng', () => {
  const [rows] = rowsOf([card(1, [point('replacement', '')], [
    voided(''), voided('', '2026-09-05-2'), voided('', '2026-09-05-2'),
  ])]);
  assert.equal(rows.length, 2);
  assert.match(rows[0], /05\/09\/2026-2.*Đã huỷ/);
  assert.match(rows[1], /05\/09\/2026-1.*Đạt/);
  assert.doesNotMatch(rows[1], /Đã huỷ/);
});
