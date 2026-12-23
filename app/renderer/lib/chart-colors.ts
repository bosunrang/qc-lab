// Màu dùng chung cho biểu đồ vẽ bằng canvas/SVG. Canvas không đọc được biến
// CSS, nên mỗi màu ở đây ghi rõ token nó trùng; kiểm thử thiết kế đối chiếu
// từng giá trị với `styles/tokens.css`. Biểu đồ không tự viết mã màu riêng.
// Dải nền và điểm loại bỏ dùng nhóm token riêng `--chart-*`, đậm hơn nền
// trạng thái của giao diện để đọc rõ trên canvas.
//
// Ý nghĩa giữ theo quy ước Westgard: dải nền xanh trong ±2SD, vàng 2–3SD, đỏ
// ngoài 3SD; điểm Đạt/Cảnh báo/Loại bỏ. Chuẩn chỉ quy định giới hạn và luật,
// không quy định mã màu, nên mã màu lấy theo hệ thiết kế của app.

/** Trùng `--teal-500` (`--accent`). */
export const CHART_TEAL = '#0b7c83';

/** Trùng `--warning-accent` để điểm cảnh báo và chú giải dùng cùng màu. */
export const CHART_WARNING = '#b96b0b';

/** Trùng `--chart-point-reject`: điểm loại bỏ, nhãn luật, giới hạn cảnh báo. */
export const CHART_DANGER = '#c5221f';

/** Trùng `--chart-limit-line`: đường giới hạn ±h của CUSUM và ±TEa nội bộ. */
export const CHART_LIMIT_LINE = '#bd5550';

/** Trùng `--warning-text`: nhãn cảnh báo trên biểu đồ và chữ Bias của Bland–Altman. */
export const CHART_WARNING_TEXT = '#7a4508';
export const CHART_BIAS_TEXT = CHART_WARNING_TEXT;

/** Trùng `--info-accent`: nhánh âm của CUSUM. */
export const CHART_INFO = '#3b759b';

/** Trùng `--text-tertiary` cho dòng thông báo và nhãn phụ trong biểu đồ. */
export const CHART_MUTED_TEXT = '#536a76';

/** Trùng `--text-primary`: tiêu đề, nhãn trục, đường Mean. */
export const CHART_INK = '#172b35';

/** Trùng `--border-strong`: các đường ±SD. */
export const CHART_GRID = '#536a76';

/** Trùng `--border-subtle`: khung và trục của biểu đồ phụ. */
export const CHART_LINE = '#dce5e9';

/** Trùng `--surface-sunken`: lưới nhạt của biểu đồ phụ. */
export const CHART_GRID_SOFT = '#edf2f4';

/** Trùng `--chart-point-neutral`: điểm chưa đánh giá, đường trung bình trượt. */
export const CHART_NEUTRAL = '#6f818a';

/** Trùng `--surface`: nền biểu đồ, viền trắng quanh điểm. */
export const CHART_SURFACE = '#ffffff';

/** Trùng `--chart-band-ok`: dải ±2SD. */
export const CHART_OK_BAND = '#e8f6ef';

/** Trùng `--chart-band-warn`: dải 2–3SD. */
export const CHART_WARN_BAND = '#fff3cf';

/** Trùng `--chart-band-reject`: dải ngoài 3SD. */
export const CHART_REJECT_BAND = '#f9d6d5';

// Màu gắn với số mức QC, kể cả khi mức thấp hơn chưa có dữ liệu.
const LEVEL_COLORS = [
  CHART_TEAL, // Trùng `--chart-level-1`
  '#7a4f9a', // Trùng `--chart-level-2`
  '#a86005', // Trùng `--chart-level-3`
  '#39752f', // Trùng `--chart-level-4`
  '#3658a7', // Trùng `--chart-level-5`
  '#a34268', // Trùng `--chart-level-6`
] as const;

export function chartLevelColor(level: number): string {
  return LEVEL_COLORS[level - 1] ?? CHART_INK;
}

/** Màu vùng hiệu năng, trục và từng mức của biểu đồ Sigma và MDC trên màn hình, trong Excel và PDF. */
export const SIGMA_CHART_COLORS = {
  frame: '#dce3e9',
  trendGrid: '#dde5e9',
  mdcGrid: '#e5ecef',
  axis: '#42515b',
  axisText: '#40515c',
  bands: { high: '#edf5ef', good: '#f6faf6', borderline: '#fff6df', low: '#fdebea' },
} as const;
