// Ngày làm việc HÔM NAY theo GIỜ ĐỊA PHƯƠNG của máy chạy app.
//
// `new Date().toISOString().slice(0,10)` trả ngày theo UTC. Ở Việt Nam
// (UTC+7), từ 00:00 tới 07:00 giờ địa phương thì ngày UTC vẫn là NGÀY HÔM
// TRƯỚC — nghĩa là ca QC buổi sáng sớm bị tính vào hôm qua: "đã đủ QC hôm
// nay" đếm sai, hạn xử lý NCE +7 ngày lệch một ngày, và mốc cắt kỳ Sigma
// nhảy về tháng trước vào sáng ngày mùng 1. Đây đúng lớp lỗi đã được chốt
// cho LIS Gateway (`resultToPointInput()` phải suy ngày theo giờ địa
// phương) — cùng một nguyên tắc, áp cho mọi
// chỗ tính "hôm nay" ở main process.
export function isoLocalDate(at: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** Máy trạm dùng cùng ngày với máy đang ghi dữ liệu, kể cả khi lệch múi giờ. */
export function businessClock(now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { today: isoLocalDate(now), untilMidnight: midnight.getTime() - now.getTime() };
}

/** `YYYY-MM-DD` → `dd/mm/yyyy` cho thông báo và nhật ký; chuỗi khác giữ nguyên. */
export function viDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

/** Ngày địa phương cách hôm nay `days` ngày (dùng cho hạn xử lý NCE). */
export function isoLocalDateAfter(days: number, at: Date = new Date()): string {
  const shifted = new Date(at.getFullYear(), at.getMonth(), at.getDate() + days);
  return isoLocalDate(shifted);
}

/** `value` nếu là một ngày có thật dạng `YYYY-MM-DD`, ngược lại chuỗi rỗng
 * (vd `2026-02-30` không phải ngày có thật). */
export function validLocalDate(value: unknown): string {
  const text = String(value ?? '');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return '';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return isoLocalDate(date) === text ? text : '';
}

/** Thời điểm 00:00 giờ địa phương của ngày `YYYY-MM-DD` (cộng thêm `addDays`),
 * viết dạng ISO UTC để so thẳng với cột thời điểm lưu bằng `toISOString()`.
 * Nhận ngày đã qua `validLocalDate`. */
export function localDayStartIso(date: string, addDays = 0): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day + addDays).toISOString();
}


