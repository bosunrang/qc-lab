import { daysLeft } from '../../../main/domain/inventory';
import { expiryStatus, type LotBalance, type Period, periodLabel } from './Shared';

// Chỉ thêm cột huỷ và điều chỉnh khi cần giải thích chênh lệch giữa tồn đầu, nhập, xuất và tồn cuối.
export function stockReport(lots: LotBalance[], period: Period, scope: string) {
  const adjusted = lots.some(l => l.adjustment !== 0);
  const disposed = lots.some(l => l.disposed !== 0);
  return {
    adjusted, disposed,
    title: 'Báo cáo tồn kho / HSD',
    subtitle: periodLabel(period) + ' · ' + scope,
    headers: ['Tên sản phẩm','ĐVT','Mã hàng','Nhóm','LOT','HSD','Tồn đầu','Nhập','Xuất',...(disposed ? ['Huỷ'] : []),...(adjusted ? ['Điều chỉnh'] : []),'Tồn cuối','Trạng thái','Số ngày'],
    rows: lots.map(l => [
      l.item.name, l.item.unit, l.item.source_code || l.item.code, l.item.category + (l.item.active ? '' : ' · Ngừng dùng'), l.lot, l.expiry,
      l.start / 1000, l.incoming / 1000, l.outgoing / 1000, ...(disposed ? [l.disposed / 1000] : []), ...(adjusted ? [l.adjustment / 1000] : []), l.end / 1000,
      expiryStatus(l,period.to).label, daysLeft(l.expiry,period.to) ?? '',
    ] as const),
  };
}
