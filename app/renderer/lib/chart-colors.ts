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

/** Trùng `--danger-border`: đường quyết định ±h của CUSUM. */
export const CHART_DANGER_SOFT = '#e0aaa6';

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

/** Trùng `--text-disabled`: điểm chưa đánh giá, đường trung bình trượt. */
export const CHART_NEUTRAL = '#6f818a';

/** Trùng `--surface`: nền biểu đồ, viền trắng quanh điểm. */
export const CHART_SURFACE = '#ffffff';

/** Trùng `--chart-band-ok`: dải ±2SD. */
export const CHART_OK_BAND = '#e8f6ef';

/** Trùng `--chart-band-warn`: dải 2–3SD. */
export const CHART_WARN_BAND = '#fff3cf';

/** Trùng `--chart-band-reject`: dải ngoài 3SD. */
export const CHART_REJECT_BAND = '#f9d6d5';

/** Bảng màu phân loại cho nhiều mức QC trên cùng biểu đồ. Không phải trạng
 * thái nên không có token tương ứng; giữ một nguồn tại đây. */
export const CHART_SERIES = [CHART_TEAL, '#7a4f9a', '#c47d12', '#2f7d5b', '#5369a6', '#9a5b3c'] as const;

/** Màu vùng hiệu năng, trục và từng mức của biểu đồ Sigma và MDC trên màn hình. */
export const SIGMA_CHART_COLORS = {
  frame: '#dce3e9',
  trendGrid: '#dde5e9',
  mdcGrid: '#e5ecef',
  axis: '#42515b',
  axisText: '#40515c',
  bands: { high: '#edf5ef', good: '#f6faf6', borderline: '#fff6df', low: '#fdebea' },
  levels: ['#0e4d4a', CHART_SERIES[1], CHART_SERIES[2]],
} as const;
