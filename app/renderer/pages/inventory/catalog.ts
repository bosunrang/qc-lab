import type { InventoryData } from '../../../shared/qc-api';
import { indexVouchers } from '../../../main/domain/inventory';
import { normalizeSearchText } from '../../lib/search-options';

// Nhật ký chỉ cần thông tin dòng và người tạo. Không suy số dư từ một trang.
export function journalEntries(data: InventoryData) {
  const items = new Map(data.items.map(item => [item.id,item]));
  const lots = new Map(data.lots.map(lot => [lot.id,{ ...lot,item:items.get(lot.item_id)! }]));
  const { vouchers, origins } = indexVouchers(data.vouchers);
  const movements = data.lines.map(line => ({line, voucher:vouchers.get(line.voucher_id)!, lot:lots.get(line.lot_id)!}));
  return { movements, origins, lots:[], archived:[] };
}

// Dùng cùng tên cũ và mã hàng ở bộ lọc và ô chọn mặt hàng trên phiếu.
export function indexCatalog(data: InventoryData) {
  const aliases = new Map<string, string[]>();
  for (const { item_id, name } of data.aliases) {
    const list = aliases.get(item_id) ?? [];
    list.push(name);
    aliases.set(item_id, list);
  }
  const groups = [...new Set(data.items.map(i => i.category))].sort();
  const items = new Map(data.items.map(item => {
    const keywords = [item.code, item.source_code, item.category, ...(aliases.get(item.id) ?? [])].join(' ');
    const text = normalizeSearchText([item.name, item.unit, item.supplier, keywords].join(' '));
    return [item.id, { item, keywords, text }];
  }));
  const products = [...items.values()].filter(({ item }) => item.active).map(({ item, keywords }) => ({
    value: item.id, label: item.name, detail: item.source_code || item.code, keywords,
  }));
  return { items, groups, products };
}
