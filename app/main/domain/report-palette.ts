// Màu chữ nhấn, trạng thái và chú giải biểu đồ trong PDF trùng với token
// màn hình ghi ngay cạnh. Màu chữ phụ dùng chung cho nội dung và chân
// trang in, kể cả lý do huỷ điểm QC. Tài liệu in không nạp tokens.css.
//
// Trước 04/12/2026 bản in So sánh hoá chất tự đặt màu: "Đạt" xanh lá #22634f
// trong khi màn hình dùng teal, đỏ #a43a33 khác mọi chỗ khác, và ô chú giải
// đường hồi quy #31869b không trùng màu nét vẽ trên biểu đồ.
export const REPORT_STATUS_COLOR = {
  'emphasis-text': '#07545c', // --accent-text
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

export const REPORT_MUTED_TEXT = '#526975';

// Các mẫu in độc lập không nạp CSS giao diện. Tên vai trò của các màu
// cấu trúc dùng chung cho bản in và các mẫu Excel có cùng cách trình bày.
export const REPORT_LAYOUT_COLOR = {
  'body-text': '#183843',
  'heading-text': '#215968',
  'subtitle-text': '#40515c',
  'paper': '#ffffff',
  'table-head': '#e9f1f2',
  'table-border': '#c9d9d6',
  'table-stripe': '#f7fbfb',
  'table-group': '#f4f7f8',
  'table-key': '#f2f7f4',
  'divider': '#dde6e7',
  'group-border': '#9fc3c8',
  'heading-border': '#9ebdc3',
  'header-rule': '#31869b',
  'eqa-section': '#fbfcfd', // --surface-section-header
  'eqa-text': '#172b35', // --text-primary
  'eqa-border': '#dce5e9', // --surface-divider
  'eqa-rule': '#68aeab', // --accent-border-strong
} as const;

function argb(hex: string) {
  return 'FF' + hex.slice(1).toUpperCase();
}

// Excel dùng ARGB. Giữ kiểu tiêu đề riêng của sổ kho và báo cáo Sigma.
export const XLSX_COLOR = {
  paper: argb(REPORT_LAYOUT_COLOR.paper),
  tableHead: 'FFEEF2F4',
  inventoryTitle: 'FF173C48',
  inventoryHead: 'FF156776',
  inventoryStripe: 'FFEDF6FA',
  inventoryBorder: 'FFD0DFE3',
  controlBorder: 'FF000000',
  sigmaHead: argb(REPORT_LAYOUT_COLOR['heading-text']),
  sigmaSubtitle: argb(REPORT_LAYOUT_COLOR['subtitle-text']),
  sigmaStripe: argb(REPORT_LAYOUT_COLOR['table-key']),
  sigmaText: 'FF233640',
  sigmaAssay: 'FF173C25',
  sigmaHeadBorder: 'FFB8D1C0',
  sigmaBorder: 'FFD0DED5',
  sigmaLegendBorder: 'FFD6E2DA',
} as const;

export const REPORT_PALETTE_CSS = `
  :root{--report-muted-text:${REPORT_MUTED_TEXT};${Object.entries({ ...REPORT_LAYOUT_COLOR, ...REPORT_STATUS_COLOR }).map(([role, color]) => `--report-${role}:${color};`).join('')}}
`;
