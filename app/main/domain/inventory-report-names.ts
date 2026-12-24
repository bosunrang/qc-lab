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
