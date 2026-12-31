// N4.7: gợi ý hồ sơ so sánh có thể trùng khi lập hồ sơ từ một lô kho.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createReagentHandlers } = require('../../app-dist/main/ipc/reagent-handlers.js');

const server = await createServer({
  configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] },
});
const { matchingComparisons } = await server.ssrLoadModule('/lib/reagent-view.ts').finally(() => server.close());

const row = (id, over = {}) => ({ id, inventory_lot_id: '', lot_new: 'GLU-R-1126', reagent: 'Glucose', review: null, ...over });
const ids = rows => rows.map(item => item.id);

test('Gợi ý đủ hồ sơ cùng số lô: đang nhập, đã chốt, đã huỷ và đã gắn lô khác', () => {
  const records = [row('nhap'), row('chot', { review: { state: 'closed' } }), row('huy', { review: { state: 'cancelled' } }),
    row('gan-khac', { inventory_lot_id: 'lo-khac' }), row('khac-so', { lot_new: 'GLU-R-1127' }), row('trong', { lot_new: '' })];
  assert.deepEqual(ids(matchingComparisons(records, 'GLU-R-1126', 'lo-1', 'Glucose')), ['nhap', 'chot', 'huy', 'gan-khac']);
  assert.deepEqual(matchingComparisons(records, '', '', 'Glucose'), [], 'chưa có số lô thì không gợi ý');
});

test('Có mã lô kho thì nhận cả hồ sơ đã gắn lô dù số lô ghi khác; không có mã thì phải cùng tên hoá chất', () => {
  const records = [row('da-gan', { inventory_lot_id: 'lo-1', lot_new: 'số cũ' }), row('ten-khac', { reagent: 'Urea' })];
  assert.deepEqual(ids(matchingComparisons(records, 'GLU-R-1126', 'lo-1', 'Glucose')), ['da-gan', 'ten-khac']);
  assert.deepEqual(matchingComparisons(records, 'GLU-R-1126', '', 'Glucose'), []);
});

test('Đọc danh sách để gợi ý không ghi gì, và trả đủ dữ liệu nhận diện kèm phiên bản', () => {
  const db = openDatabase(':memory:');
  try {
    const admin = { userId: 'a', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 't' };
    const reagent = createReagentHandlers(db);
    const created = reagent.createComparison({ data: { reagent: 'Glucose', lotOld: 'A', lotNew: 'GLU-R-1126', unit: 'mmol/L',
      operator: 'KTV', sampleType: 'Mẫu bệnh nhân', date: '2026-11-18', biasTarget: 6, alpha: 0.05 } }, admin);
    assert.equal(created.ok, true, JSON.stringify(created));
    const state = () => JSON.stringify([db.prepare('SELECT * FROM reagent_tests').all(), db.prepare('SELECT COUNT(*) AS n FROM activity').get()]);
    const before = state();
    const [match] = matchingComparisons(reagent.listComparisons(), 'glu-r-1126', 'lo-1', 'Glucose');
    assert.equal(state(), before);
    assert.equal(match.inventory_lot_id, '', 'gợi ý không tự liên kết');
    assert.ok(match.edit_version);
    for (const key of ['id', 'reagent', 'lot_old', 'lot_new', 'date', 'operator', 'unit', 'rows', 'scope', 'review']) assert.ok(key in match, key);
  } finally { db.close(); }
});
