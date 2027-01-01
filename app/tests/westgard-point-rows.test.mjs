// Lô song song có thể trùng ngày và mã lần với lô chính. Bảng điểm Westgard phải
// tách hàng theo luồng, không đặt điểm Đạt cạnh kết luận loại của luồng khác.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
let WestgardPointTable;
try { ({ WestgardPointTable } = await server.ssrLoadModule('/pages/westgard/shared.tsx')); }
finally { await server.close(); }

const point = (id, runContext, extra = {}) => ({ id, date: '2026-09-05', runId: '2026-09-05-1', runContext, val: 100, z: 0, verdict: 'ok',
  rules: [], supportRules: [], accepted: true, runRejected: false, runRejectedBy: [], errorType: '—', errorDesc: '', cusumSignal: null, ...extra });
const card = (level, points) => ({ key: String(level), level, archived: false, points, header: null, empty: null, notes: null });
const rowsOf = cards => [...renderToStaticMarkup(createElement(WestgardPointTable, { cards, decimals: 1, summary: null }))
  .matchAll(/<tbody>(.*?)<\/tbody>/gs)].map(([, body]) => [...body.matchAll(/<tr.*?<\/tr>/gs)].map(([row]) => row.replace(/<[^>]+>/g, ' ')));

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
