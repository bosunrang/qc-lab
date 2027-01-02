import { validLocalDate } from './local-date';
import { roleLabel } from './page-roles';
import type { ActivityPage } from '../../shared/qc-api';

/** Định dạng thời gian nhìn thấy trong nhật ký và CSV audit. Giữ một hàm
 * thuần dùng chung cho main/renderer để tìm kiếm, bảng và file xuất không
 * lệch nhau theo locale. */
// Dựng bộ định dạng MỘT lần: `toLocaleTimeString`/`toLocaleDateString` tạo lại
// bộ định dạng ở mỗi lần gọi, và tìm kiếm nhật ký gọi hàm này cho từng dòng
// (tới 50.000 dòng). Cùng tuỳ chọn nên cùng kết quả — test đối chiếu.
const TIME_VN = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
const DATE_VN = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

export function formatAuditDateTimeVN(value: unknown): string {
  const date = new Date(String(value || ''));
  if (!Number.isFinite(+date)) return '';
  return `${TIME_VN.format(date)} ${DATE_VN.format(date)}`;
}

/** Chỉ đổi trường ngày của mẫu ghi điểm đã biết. Tên máy, mã lô và nội
 * dung tự do có thể chứa chuỗi giống ngày, kể cả một ngày hợp lệ. */
export function formatAuditDetailVN(value: unknown, type = 'Nhập QC'): string {
  const detail = String(value || '');
  if (type !== 'Nhập QC' && type !== 'Huỷ điểm QC') return detail;
  return detail.replace(/^(Điểm QC mức \d+, ngày )(\d{4}-\d{2}-\d{2})(?=, giá trị )/, (match, prefix, date) =>
    validLocalDate(date) ? prefix + date.split('-').reverse().join('/') : match);
}

/** Nhãn nhật ký không dùng vai trò mặc định của cổng kiểm quyền. */
export function auditRoleLabel(row: { role: string; username: string; type: string; clientId?: string; userId?: string }): string {
  if (['admin', 'technician', 'viewer'].includes(row.role)) return roleLabel(row.role);
  if (!row.userId && !row.role && row.username === 'activation' && row.type === 'Kích hoạt phần mềm' && row.clientId === 'app-desktop') return 'Hệ thống';
  return 'Chưa xác định';
}

/** Nhận diện tài khoản theo cùng khoá với truy vấn, kể cả bản ghi cũ thiếu mã. */
export function auditActorKey(row: { userId: string; username: string; user: string }): string {
  return row.userId ? 'id:' + row.userId : row.username ? 'login:' + row.username : 'name:' + row.user;
}

export function auditActorLabels(actors: NonNullable<ActivityPage['actors']>) {
  const labels = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const actor of actors) {
    const label = (actor.user || actor.username || 'Hệ thống') + (actor.user && actor.username ? ' · @' + actor.username : '');
    labels.set(actor.actor_key, label);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const codes = new Map<string, string>();
  for (const [key, label] of labels) {
    if (counts.get(label)! <= 1) continue;
    const code = key.startsWith('id:') ? 'Mã ' + key.slice(3) : 'Thiếu mã tài khoản';
    codes.set(key, code);
    labels.set(key, `${label} · ${code}`);
  }
  return { labels, codes };
}

const inventoryActions: Record<string, string> = {
  'inventory.in': 'Nhập kho', 'inventory.out': 'Xuất kho', 'inventory.dispose': 'Xuất huỷ', 'inventory.item': 'Cập nhật mặt hàng',
  'inventory.deleteItem': 'Xoá mặt hàng', 'inventory.editMovement': 'Sửa phiếu', 'inventory.deleteMovement': 'Xoá phiếu',
  'inventory.opening': 'Chốt tồn đầu', 'inventory.count': 'Kiểm kê', 'inventory.import': 'Nhập Excel',
  'inventory.resolveRequest': 'Xử lý đề nghị sửa phiếu', 'inventory.correctExpiry': 'Sửa hạn dùng', 'inventory.correctLot': 'Sửa số lô', 'inventory.cancelCountDraft': 'Huỷ nháp kiểm kê',
  'inventory.countDraft': 'Lưu nháp kiểm kê', 'inventory.closeCount': 'Chốt kiểm kê', 'inventory.cancelCount': 'Huỷ chốt kiểm kê',
  'inventory.cancelDispose': 'Huỷ phiếu xuất huỷ',
  'inventory.comparison': 'Yêu cầu so sánh lô',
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
  if (type === 'inventory.comparison') return detail.replace(/^[^·]+ · /, '').trim();
  if (type === 'inventory.correctExpiry' || type === 'inventory.correctLot') {
    const match = /^Sửa (?:hạn dùng|số lô) · (.+? · lô .+?) (?:· [^·]* )?→ /.exec(detail);
    return match?.[1] || '';
  }
  if (type === 'inventory.cancelCountDraft') {
    const day = detail.split(' · ')[1];
    return validLocalDate(day) ? 'Kiểm kê ' + day.split('-').reverse().join('/') : '';
  }
  if (['inventory.editMovement', 'inventory.deleteMovement', 'inventory.resolveRequest', 'inventory.cancelDispose', 'inventory.cancelCount'].includes(type)) {
    return detail.split(' · ')[1] || '';
  }
  if (['inventory.in', 'inventory.out', 'inventory.dispose', 'inventory.opening', 'inventory.count', 'inventory.countDraft', 'inventory.closeCount'].includes(type)) {
    return detail.replace(/^[^·]+ · /, '').trim();
  }
  return '';
}


