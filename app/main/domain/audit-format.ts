/** Định dạng thời gian nhìn thấy trong nhật ký và CSV audit. Giữ một hàm
 * thuần dùng chung cho main/renderer để tìm kiếm, bảng và file xuất không
 * lệch nhau theo locale. */
// Dựng bộ định dạng MỘT lần: `toLocaleTimeString`/`toLocaleDateString` tạo lại
// bộ định dạng ở mỗi lần gọi, và tìm kiếm nhật ký gọi hàm này cho từng dòng
// (tới 50.000 dòng). Cùng tuỳ chọn nên cùng kết quả — test đối chiếu.
const TIME_VN = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
const DATE_VN = new Intl.DateTimeFormat('vi-VN');

export function formatAuditDateTimeVN(value: unknown): string {
  const date = new Date(String(value || ''));
  if (!Number.isFinite(+date)) return '';
  return `${TIME_VN.format(date)} ${DATE_VN.format(date)}`;
}

/** Đổi ngày ISO nằm trong phần mô tả audit sang định dạng người dùng Việt Nam.
 * Dùng lúc hiển thị để các log đã có cũng được chuẩn hoá, không sửa dữ liệu
 * hay chuỗi hash đã lưu. */
export function formatAuditDetailVN(value: unknown): string {
  return String(value || '').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_match, year, month, day) => `${day}/${month}/${year}`);
}

const inventoryActions: Record<string, string> = {
  'inventory.in': 'Nhập kho', 'inventory.out': 'Xuất kho', 'inventory.dispose': 'Xuất huỷ', 'inventory.item': 'Cập nhật mặt hàng',
  'inventory.deleteItem': 'Xoá mặt hàng', 'inventory.editMovement': 'Sửa phiếu', 'inventory.deleteMovement': 'Xoá phiếu',
  'inventory.opening': 'Chốt tồn đầu', 'inventory.count': 'Kiểm kê', 'inventory.import': 'Nhập Excel',
  'inventory.countDraft': 'Lưu nháp kiểm kê', 'inventory.closeCount': 'Chốt kiểm kê', 'inventory.cancelCount': 'Huỷ chốt kiểm kê',
  'inventory.cancelDispose': 'Huỷ phiếu xuất huỷ',
  'inventory.usage': 'Ghi sổ sử dụng', 'inventory.request': 'Đề nghị sửa phiếu', 'inventory.reverse': 'Đảo phiếu',
};

export function auditActionLabel(type: string): string {
  return Object.hasOwn(inventoryActions, type) ? inventoryActions[type] : type;
}

/** Dùng tên đã ghi tại thời điểm thao tác, kể cả khi mặt hàng đã đổi tên hoặc bị xoá. */
export function auditInventoryTarget(type: string, detail: string, reference: string | null): string {
  if (type === 'inventory.item' || type === 'inventory.deleteItem') {
    return detail.replace(/^(?:Lưu|Xoá) mặt hàng · /, '').trim();
  }
  if (reference) return reference;
  if (type === 'inventory.import') return 'Sổ kho Excel';
  if (type === 'inventory.editMovement' || type === 'inventory.deleteMovement') {
    return detail.split(' · ')[1] || '';
  }
  if (['inventory.in', 'inventory.out', 'inventory.dispose', 'inventory.opening', 'inventory.count', 'inventory.countDraft', 'inventory.closeCount', 'inventory.cancelCount'].includes(type)) {
    return detail.replace(/^[^·]+ · /, '').trim();
  }
  return '';
}


