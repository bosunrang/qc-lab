// Thang bậc Sigma dùng chung — NGUỒN DUY NHẤT cho ngưỡng, nhãn và màu của từng
// bậc. Thẻ Sigma, biểu đồ (SVG/canvas), bảng Excel và bản in PDF đều đọc từ
// đây. Trước 04/12/2026 thang này được khai lại ở ba nơi và lệch nhau: cùng
// mức "Tốt" trên thẻ là xanh lá nhưng trên biểu đồ lại vàng, đường 6σ trên
// biểu đồ dùng mã teal cũ. Chuẩn lấy theo bộ màu của thẻ (người dùng chọn).
//
// Sigma là thang hiệu năng có thứ tự, KHÔNG phải trạng thái đạt/không đạt của
// giao diện, nên không dùng các họ `--success-*`/`--danger-*` trong tokens.css.
// Biểu đồ canvas và file Excel không đọc được biến CSS, vì vậy màu nằm ở TS.

export interface SigmaGrade {
  /** Sigma tối thiểu để vào bậc này. */
  min: number;
  label: string;
  /** Màu nhấn: chữ số Sigma, nền nhãn chữ trắng, đường ngưỡng trên biểu đồ.
   * Đã chỉnh 09/11/2026 để chữ trắng trên nền này đạt tối thiểu 5:1. */
  color: string;
  /** Nền ô bậc Sigma trong Excel/PDF, dạng ARGB. */
  fill: string;
  /** Chữ trên nền `fill`, dạng ARGB. */
  ink: string;
}

/** Xếp từ cao xuống thấp; bậc cuối nhận mọi giá trị còn lại. */
export const SIGMA_GRADES: readonly SigmaGrade[] = [
  { min: 6, label: 'Đẳng cấp thế giới', color: '#13603f', fill: 'FF1F5C3A', ink: 'FFFFFFFF' },
  { min: 5, label: 'Xuất sắc', color: '#2c7d5c', fill: 'FF2C7D5C', ink: 'FFFFFFFF' },
  { min: 4, label: 'Tốt', color: '#2e7d43', fill: 'FF9AC6A4', ink: 'FF173C25' },
  { min: 3, label: 'Cận biên', color: '#a35c00', fill: 'FFF2C96D', ink: 'FF543B00' },
  { min: -Infinity, label: 'Không đạt', color: '#c0362c', fill: 'FFD9776B', ink: 'FF47140F' },
];

/** Khi chưa đủ dữ liệu để tính Sigma. */
export const SIGMA_NO_DATA = { color: '#506674', fill: 'FFF2F7F4', ink: 'FF506674' } as const;

/** Bậc của một giá trị Sigma; `null` khi giá trị không phải số hữu hạn. */
export function sigmaGrade(value: number | null | undefined): SigmaGrade | null {
  const sigma = value == null ? NaN : Number(value);
  if (!Number.isFinite(sigma)) return null;
  return SIGMA_GRADES.find((grade) => sigma >= grade.min) ?? SIGMA_GRADES[SIGMA_GRADES.length - 1];
}

/** Màu của đường ngưỡng nσ: lấy màu bậc bắt đầu tại n (2σ thuộc bậc Không
 * đạt). Mọi biểu đồ Sigma dùng cùng quy tắc này. */
export function sigmaLineColor(sigma: number): string {
  return (sigmaGrade(sigma) ?? SIGMA_GRADES[SIGMA_GRADES.length - 1]).color;
}

/** Các đường 2σ…6σ của biểu đồ quyết định phương pháp (MEDx/MDC). */
export const SIGMA_BOUND_LINES: ReadonlyArray<[number, string]> = [2, 3, 4, 5, 6].map((sigma) => [sigma, sigmaLineColor(sigma)]);

// Chọn độ chính xác bằng đúng kiểu làm tròn thập phân dùng để hiển thị.
// Ví dụ 2,9995 ở 3 chữ số sẽ thành 3,000 cả trong Excel và Intl, dù
// toFixed(3) có thể cho 2.999 vì cách lưu số dấu phẩy động.
const decimalFormats = [0, 1, 2, 3, 4].map(digits => new Intl.NumberFormat('en-US', {
  useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits,
}));

function nearThreshold(value: number, digits: number, isThreshold: (n: number) => boolean) {
  for (; digits <= 4; digits++) {
    const label = decimalFormats[digits].format(value);
    const rounded = Number(label);
    if (rounded === value || !isThreshold(rounded)) return { label, digits };
  }
  const boundary = Number(decimalFormats[4].format(value));
  return { label: (value < boundary ? '<' : '>') + decimalFormats[2].format(boundary || 0), digits: null };
}

export function sigmaPresentation(value: number, vi = false) {
  const { label, digits } = nearThreshold(value, 2, n => n === 0 || SIGMA_GRADES.some(g => g.min === n));
  // Khi quá sát ngưỡng, chỉ đổi cách hiển thị riêng ô đó, vẫn lưu giá trị số.
  const numFmt = digits == null ? `"${label}";"${label}";"${label}"` : '0.' + '0'.repeat(digits);
  const text = vi && digits != null
    ? value.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : vi ? label.replace('.', ',') : label;
  return { text, numFmt };
}

/** Tỷ lệ U/TEa chỉ có khi đủ thành phần. Giữ rõ phía của ngưỡng 100%. */
export function formatMuRatio(ratio: number | null | undefined, vi = false): string {
  if (ratio == null || !Number.isFinite(ratio)) return '—';
  const { label } = nearThreshold(ratio * 100, 1, n => n === 100);
  return (vi ? label.replace('.', ',') : label) + '%';
}

export function formatSigma(value: number | null | undefined, vi = false): string {
  return value != null && Number.isFinite(value) ? sigmaPresentation(value, vi).text : '—';
}
