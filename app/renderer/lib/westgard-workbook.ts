import type { PrintIdentity } from './print-document';
import { qcLegendText } from './qc-legend';
import { createReportSheet } from './report-sheet';
import { qcZText, WESTGARD_EXPORT_HEADERS, westgardExportRows } from './westgard-view';

interface WestgardReport {
  identity: PrintIdentity;
  title: string;
  label: string;
  note: string;
  chartPng: string | null;
  /** Nội dung các vạch sự kiện máy, rỗng khi biểu đồ không có vạch nào. */
  eventNotes: string[];
  blocks: Parameters<typeof westgardExportRows>[0];
}

// Giữ số gốc trong ô. Hiển thị thêm chữ số như PDF nếu Z gần biên luật.
function zFormat(z: number) {
  const text = qcZText(z);
  if (/^[<>]/.test(text)) return `"${text}";"${text}"`;
  const decimals = text.split('.')[1];
  return decimals ? '0.' + '0'.repeat(decimals.length) : 'General';
}

export async function buildWestgardWorkbook(report: WestgardReport) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'QC Lab';
  const sheet = createReportSheet(book, 'Westgard', {
    widths: [9, 14, 14, 20, 11, 11, 11, 12, 15, 15, 14, 13, 18],
    labEnd: 7, controlStart: 10, signatureStarts: [1, 5, 10],
    dense: true, repeatTableHeader: true,
  });
  sheet.header(report.identity, report.title, report.label);
  sheet.note(report.note);
  if (report.chartPng) await sheet.chart(report.chartPng, qcLegendText(report.eventNotes.length > 0), 'center');
  for (const line of report.eventNotes) sheet.note(line);
  const rows = westgardExportRows(report.blocks).map(values => {
    const z = values[7];
    return { values, formats: typeof z === 'number' ? { 8: zFormat(z) } : undefined };
  });
  sheet.table('', WESTGARD_EXPORT_HEADERS, rows, 36);
  sheet.finish();
  return book;
}
