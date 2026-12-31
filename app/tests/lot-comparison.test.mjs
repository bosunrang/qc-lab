import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] },
});
const { firstIssueDays, lotLinks, lotBadge, stockLotStatus } = await server.ssrLoadModule('/view-models/lot-comparison.ts')
  .finally(() => server.close());

test('Lô mới chỉ theo dấu xuất còn hiệu lực, tách riêng các mã lô dù trùng số in trên hộp', () => {
  const days = firstIssueDays({
    vouchers: [{ id: 'A', day: '2026-12-01' }, { id: 'B', day: '2026-12-02' }],
    lines: [
      { voucher_id: 'A', lot_id: '1' },
      { voucher_id: 'B', lot_id: '1', is_first_out: true },
      { voucher_id: 'A', lot_id: '2', is_first_out: true },
      { voucher_id: 'B', lot_id: '3' },
    ],
  });
  assert.deepEqual([...days], [['1', '2026-12-02'], ['2', '2026-12-01']]);
});

test('So sánh lô bỏ hồ sơ huỷ và sự kiện huỷ, ưu tiên nháp mới hơn hồ sơ đạt cũ', () => {
  const draft = { inventory_lot_id: 'A' };
  const closed = { ...draft, review: { state: 'closed' }, result: { passScreen: true } };
  const { byLot, exemptions } = lotLinks([
    { ...draft, review: { state: 'cancelled' } }, draft, closed, { inventory_lot_id: '' },
  ], [
    { inventory_lot_id: 'A', exemption_reason: 'SOP' },
    { inventory_lot_id: 'B', exemption_reason: 'SOP', voided: 1 },
    { inventory_lot_id: 'C', exemption_reason: '' },
  ]);
  assert.deepEqual([...byLot], [['A', draft]]);
  assert.deepEqual([...exemptions], ['A']);
  assert.equal(lotBadge(byLot.get('A'), true).label, 'Đang so sánh');
  assert.equal(lotBadge(closed).label, 'Đạt sàng lọc');
  const pending = { ...closed, result: { passScreen: true, needsReview: true } };
  assert.equal(lotBadge(pending).label, 'Cần xem xét');
  assert.equal(lotBadge({ ...pending, zone_review: { reason: 'Đã xem' } }).label, 'Đạt sàng lọc');
  assert.equal(lotBadge(undefined, true).label, 'Miễn theo sự kiện');
  assert.equal(lotBadge(undefined).label, 'Chưa so sánh');
});

test('Trạng thái kho ưu tiên hồ sơ còn hiệu lực, chỉ dùng lại lựa chọn của lô khi hồ sơ đã huỷ', () => {
  const lot = { id: 'A', comparison_not_required: 1 };
  const status = review => stockLotStatus(lot, lotLinks([{ inventory_lot_id: 'A', review }], []));
  assert.equal(status(null).label, 'Đang so sánh');
  assert.equal(status({ state: 'closed' }).label, 'Không đạt sàng lọc');
  assert.equal(status({ state: 'cancelled' }).label, 'Không yêu cầu so sánh');
  assert.equal(stockLotStatus({ id:'B' }, lotLinks([], [])).label, 'Chưa so sánh');
});
