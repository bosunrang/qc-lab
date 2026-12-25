// Trang này dùng ĐÚNG HAI formatter khác nhau:
//   • phần THỐNG KÊ/tiêu chí (`fmt`) bỏ số 0 dư: "R² = 1", "6%",
//     "139.2 / 140.592";
//   • cột tính sẵn của hàng cặp mẫu (`fmtFixed`) giữ nguyên số 0:
//     "130.650", "-1.300".
// Trộn 2 chỗ này là lệch hàng loạt dòng chữ, nên giữ riêng.
export const fmt = (value: unknown, decimals = 2): string => {
  if (value == null) return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n !== 0 && Number(n.toFixed(decimals)) === 0) return n.toExponential(2);
  return String(Number(n.toFixed(decimals)));
};
export const fmtFixed = (value: unknown, decimals = 3): string => {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(decimals) : '–';
};

export const fmtT = (value: unknown) => value == null ? 'Không tính được' : fmt(value, 4);
export const equation = (slope: number | null, intercept: number | null) =>
  slope == null || intercept == null ? 'Không ước lượng được'
    : `y = ${fmt(slope, 4)}x ${intercept >= 0 ? '+' : '−'} ${fmt(Math.abs(intercept), 4)}`;

export const MIN_PAIRS = 5;
