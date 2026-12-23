export const inventorySheets = {
  catalog: 'Danh mục mặt hàng',
  stock: 'Tồn kho theo lô',
  card: 'Thẻ kho',
  count: 'Phiếu kiểm kê',
  control: 'Sổ kiểm soát VTTH',
} as const;

export const journalNames = {
  '': 'Nhập xuất',
  in: 'Nhập kho',
  out: 'Xuất kho',
  dispose: 'Xuất huỷ',
} as const;

export type JournalKind = keyof typeof journalNames;
export const journalTitle = (name: typeof journalNames[JournalKind]) => 'Lịch sử ' + name.toLowerCase();

export function inventoryExcelFilename(title: string, period: string | { from: string; to: string }, detail = '') {
  const { from, to } = typeof period === 'string' ? { from: period, to: period } : period;
  const day = (value: string) => value.split('-').reverse().join('-');
  const range = !from ? 'Đến ' + day(to) : from === to ? day(to) : day(from) + ' đến ' + day(to);
  const scope = detail.normalize('NFC').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120).trim();
  return [title, scope, range].filter(Boolean).join(' - ') + '.xlsx';
}
