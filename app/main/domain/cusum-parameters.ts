/** Dùng cùng giá trị dự phòng khi nhập cấu hình và khi đọc dữ liệu cũ.
 * Tham số âm không được đổi dấu để trở thành một ngưỡng tuỳ chỉnh. */
export function cusumParameters(k: unknown, h: unknown) {
  const allowance = Number(k), limit = Number(h);
  return {
    k: Number.isFinite(allowance) && allowance > 0 ? allowance : 0.5,
    h: Number.isFinite(limit) && limit > 0 ? limit : 4,
  };
}
