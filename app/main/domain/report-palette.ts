// Màu trạng thái và màu chú giải biểu đồ cho biểu mẫu in/PDF.
// Diện mạo giấy in (màu thương hiệu #215968, chữ, khung, nền tiêu đề) giữ
// riêng trong CSS bản in. CHỈ màu trạng thái Đạt/Cảnh báo/Loại bỏ và màu chú
// giải nét biểu đồ thống nhất với giao diện: mỗi giá trị chép từ token màn
// hình (ghi ngay cạnh) vì tài liệu in không nạp tokens.css; kiểm thử thiết kế
// đối chiếu từng giá trị. Module thuần, dùng được ở main và renderer.
//
// Trước 04/12/2026 bản in So sánh hoá chất tự đặt màu: "Đạt" xanh lá #22634f
// trong khi màn hình dùng teal, đỏ #a43a33 khác mọi chỗ khác, và ô chú giải
// đường hồi quy #31869b không trùng màu nét vẽ trên biểu đồ.
export const REPORT_STATUS_COLOR = {
  'ok-text': '#086871', // --success-text
  'ok-surface': '#e2f1f0', // --success-surface
  'warn-text': '#7a4508', // --warning-text
  'warn-surface': '#fbf0dd', // --warning-surface
  'rej-text': '#9f3030', // --danger-text
  'rej-surface': '#f8e8e7', // --danger-surface
  'chart-reg': '#0b7c83', // --accent (CHART_TEAL)
  'chart-ideal': '#536a76', // --text-tertiary (CHART_MUTED_TEXT)
  'chart-bias': '#b96b0b', // --warning-accent (CHART_WARNING)
  'chart-limit': '#c5221f', // --chart-point-reject (CHART_DANGER)
} as const;

export const REPORT_PALETTE_CSS = `
  :root{${Object.entries(REPORT_STATUS_COLOR).map(([role, color]) => `--report-${role}:${color};`).join('')}}
`;
