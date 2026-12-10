// Thang chữ cho biểu mẫu in, PDF và Word; đơn vị pt giữ cỡ chữ ổn định trên giấy.
// Tách khỏi token màn hình; module thuần dùng được ở main và renderer, không tính dữ liệu xét nghiệm.
export const REPORT_FONT_FAMILY = 'Arial, sans-serif';
export const REPORT_FONT_SIZE = {
  title: 14,
  section: 11,
  subsection: 10,
  body: 10,
  table: 9.5,
  dense: 8.5,
  note: 9,
  fine: 8,
  kpi: 16,
} as const;

export const REPORT_TYPOGRAPHY_CSS = `
  :root{--report-font-family:${REPORT_FONT_FAMILY};${Object.entries(REPORT_FONT_SIZE).map(([role, size]) => `--report-size-${role}:${size}pt;`).join('')}--report-leading:1.4;--report-leading-compact:1.35}
  body{font-family:var(--report-font-family);font-size:var(--report-size-body);font-weight:400;line-height:var(--report-leading)}
  h2{font-size:var(--report-size-section)}h3{font-size:var(--report-size-subsection)}h4{font-size:var(--report-size-body)}
  h2,h3,h4{font-weight:700;line-height:1.25;break-after:avoid}
  table{font-size:var(--report-size-table);font-variant-numeric:tabular-nums}th,td{font-size:inherit}
  p.meta,p.note{font-size:var(--report-size-note)}
`;
