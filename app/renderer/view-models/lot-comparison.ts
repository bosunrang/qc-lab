import type { InstrumentEventRow, InventoryData, InventoryLot, ReagentComparisonView } from '../../shared/qc-api';
import { reagentZonePending } from '../../main/domain/reagent-validation';

// Dùng dấu của máy chính để loại đúng phiếu huỷ, đảo và thay thế, kể cả khi phân trang.
export function firstIssueDays(data?: InventoryData) {
  const days = new Map<string, string>();
  if (!data) return days;
  const first = data.lines.filter(line => line.is_first_out);
  if (!first.length) return days;
  const dates = new Map(data.vouchers.map(v => [v.id, v.day]));
  for (const line of first) {
    const day = dates.get(line.voucher_id);
    if (day) days.set(line.lot_id, day);
  }
  return days;
}

// Danh sách xếp mới nhất trước. Hồ sơ nháp mới vẫn ưu tiên hơn kết quả đạt cũ.
export function lotLinks(rows: ReagentComparisonView[], events: InstrumentEventRow[]) {
  const byLot = new Map<string, ReagentComparisonView>();
  for (const row of rows) {
    const id = row.inventory_lot_id;
    if (id && row.review?.state !== 'cancelled' && !byLot.has(id)) byLot.set(id, row);
  }
  const exemptions = new Set(events.filter(e => !e.voided && e.inventory_lot_id && e.exemption_reason).map(e => e.inventory_lot_id));
  return { byLot, exemptions };
}

// Phiếu xuất, nhật ký và bảng tồn cùng ưu tiên hồ sơ chưa huỷ hơn lựa chọn của kho.
export function stockLotStatus(lot: InventoryLot, links: ReturnType<typeof lotLinks>) {
  const row = links.byLot.get(lot.id);
  const eventExempt = links.exemptions.has(lot.id);
  const notRequired = !row && lot.comparison_not_required === 1;
  const badge = notRequired ? { label: 'Không yêu cầu so sánh', style: 'tag none' } : lotBadge(row, eventExempt);
  return { row, eventExempt, notRequired, ...badge };
}

export function lotBadge(row?: ReagentComparisonView, exempt = false) {
  if (!row) return exempt ? { label: 'Miễn theo sự kiện', style: 'tag none' } : { label: 'Chưa so sánh', style: 'tag warn' };
  if (!row.review) return { label: 'Đang so sánh', style: 'pill info' };
  if (reagentZonePending(row)) return { label: 'Cần xem xét', style: 'tag warn' };
  return row.result?.passScreen
    ? { label: 'Đạt sàng lọc', style: 'tag ok' }
    : { label: 'Không đạt sàng lọc', style: 'tag rej' };
}
