import { textKey } from './text-utils';
import { auditActionLabel, auditRoleLabel, formatAuditDateTimeVN, formatAuditDetailVN } from './audit-format';
import { isoLocalDate, validLocalDate } from './local-date';

export interface ActivityLike {
  userId?: string; clientId?: string;
  seq: number; ts: string; user: string; username: string; role: string;
  type: string; detail: string; target: string; prevHash: string; hash: string;
}

/** Ngưỡng nhắc quản trị viên lưu trữ nhật ký. Chỉ là cảnh báo: app không tự
 * xoá dòng nào (trước 2026-11-02 vượt 50.000 dòng thì tự cắt còn 40.000 mà
 * không xuất CSV). Cắt bảng chỉ qua "Lưu trữ nhật ký cũ", có CSV kèm hash. */
export const AUDIT_SIZE_WARNING_ROWS = 50_000;

/** Lời nhắc dùng chung cho trang Nhật ký và Cài đặt; `null` khi chưa tới ngưỡng. */
export function auditSizeWarning(total: number): string | null {
  if (!(total > AUDIT_SIZE_WARNING_ROWS)) return null;
  return `Nhật ký đã có ${total.toLocaleString('vi-VN')} dòng, vượt mức khuyến nghị ${AUDIT_SIZE_WARNING_ROWS.toLocaleString('vi-VN')}. Phần mềm không tự xoá nhật ký; hãy dùng "Lưu trữ nhật ký cũ" (xuất CSV trước khi gỡ) để trang Nhật ký và gói đồng bộ không phình mãi.`;
}

/** Ngày của dòng nhật ký theo GIỜ ĐỊA PHƯƠNG — đúng ngày bảng Nhật ký hiện
 * (`formatAuditDateTimeVN`). Trước đây lấy ngày UTC, nên thao tác lúc
 * 00:00–06:59 sáng giờ Việt Nam bị lọc vào ngày hôm trước. */
function dateKeyOf(activity: ActivityLike): string {
  const date = new Date(activity?.ts);
  return Number.isFinite(+date) ? isoLocalDate(date) : '';
}

/** Các trường tìm kiếm của một dòng nhật ký — cột cần có để so khớp. */
export type ActivitySearchFields = Pick<ActivityLike, 'seq' | 'ts' | 'user' | 'username' | 'role' | 'type' | 'target' | 'detail' | 'userId' | 'clientId'>;

/** Chuỗi đem so khớp, đúng các giá trị người dùng thấy ở bảng Nhật ký (giờ
 * Việt Nam, nhãn vai trò), bỏ dấu. Main (`audit.query`) và hàm lọc thuần bên
 * dưới dùng chung để hai nơi không lệch nhau. */
export function activitySearchText(activity: ActivitySearchFields, targetLabel = ''): string {
  const action = auditActionLabel(activity.type);
  const detail = formatAuditDetailVN(activity.detail, activity.type);
  return textKey([
    activity.seq, formatAuditDateTimeVN(activity.ts), activity.user, activity.username,
    auditRoleLabel(activity), activity.type, activity.target, activity.detail, activity.userId,
    action !== activity.type ? action : '', targetLabel, detail !== activity.detail ? detail : '',
  ].join(' '));
}

/** Tìm chính xác khi sao chép số dòng hoặc tên đăng nhập đã có tiền tố. */
export function activityMatches(activity: ActivitySearchFields, text: string, targetLabel = ''): boolean {
  if (/^#\d+$/.test(text)) return '#' + activity.seq === text;
  if (text.startsWith('@') && text.length > 1) return textKey(activity.username) === text.slice(1);
  return activitySearchText(activity, targetLabel).includes(text);
}

export function filterActivity(items: ActivityLike[], query: string, from: string, to: string): ActivityLike[] {
  const text = textKey(query);
  // Ngày không hợp lệ thì bỏ mốc đó, cùng cách `audit.query` ở main.
  const start = validLocalDate(from), end = validLocalDate(to);
  return items.filter(activity => {
    const date = dateKeyOf(activity);
    if (start && (!date || date < start)) return false;
    if (end && (!date || date > end)) return false;
    if (!text) return true;
    return activityMatches(activity, text);
  }).slice().reverse();
}

export interface ActivityPage<T> {
  page: number; pageCount: number; offset: number; rows: T[]; resultFrom: number; resultTo: number;
  filteredCount: number;
}

export type ActivityPageWindow = Omit<ActivityPage<never>, 'rows'> & { size: number };

/** Vị trí trang khi đã biết số dòng khớp — `audit.query` dùng để lấy đúng một
 * trang bằng SQL, `paginateActivity` dùng cho mảng đã có sẵn. */
export function activityPageWindow(count: number, page: number, pageSize: number): ActivityPageWindow {
  const size = Math.max(1, Number(pageSize) || 1);
  const pageCount = Math.max(1, Math.ceil(count / size));
  const safePage = Math.min(Math.max(1, Number(page) || 1), pageCount);
  const offset = (safePage - 1) * size;
  return {
    page: safePage, pageCount, offset, size,
    resultFrom: count ? offset + 1 : 0, resultTo: Math.min(offset + size, count),
    filteredCount: count,
  };
}

export function paginateActivity<T>(items: T[], page: number, pageSize: number): ActivityPage<T> {
  const { size, ...window } = activityPageWindow(items.length, page, pageSize);
  return { ...window, rows: items.slice(window.offset, window.offset + size) };
}

export interface DateRange { from: string; to: string }

export function updateAuditDateRange(current: DateRange, field: 'from' | 'to', value: string): DateRange {
  let from = String(current.from || ''), to = String(current.to || ''), date = String(value || '');
  if (field === 'from') { from = date; if (from && to && from > to) to = from; }
  else { to = date; if (to && from && to < from) from = to; }
  return { from, to };
}


