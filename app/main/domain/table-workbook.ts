import type { Workbook } from 'exceljs';
import type { ExportTableInput } from '../../shared/qc-api';
import { safeSheetName } from './xlsx-sheet-name';
import { XLSX_COLOR } from './report-palette';
import { REPORT_FONT_FAMILY, REPORT_FONT_SIZE } from './report-typography';

/** Cùng bố cục và kiểu ô cho máy chính, máy trạm và bản xem trước. */
export function fillTableWorkbook(workbook: Workbook, input: ExportTableInput) {
  const sheet = workbook.addWorksheet(safeSheetName(input.sheetName));
  const { heading, headers, rows, appendix } = input;
  const width = Math.max(headers.length, appendix?.headers.length ?? 0);
  const font = { name: REPORT_FONT_FAMILY.split(',')[0], size: REPORT_FONT_SIZE.table };
  function title(text: string, prominent = false) {
    const row = sheet.addRow([text]);
    sheet.mergeCells(row.number, 1, row.number, width);
    row.getCell(1).font = { ...font, bold: prominent, size: prominent ? REPORT_FONT_SIZE.section : REPORT_FONT_SIZE.body };
    row.getCell(1).alignment = { vertical: 'middle', wrapText: true };
    row.height = 20 * Math.max(1, Math.ceil(text.length / 112));
  }
  function table(labels: string[], values: ExportTableInput['rows']) {
    const head = sheet.addRow(labels);
    head.font = { ...(heading ? font : {}), bold: true };
    head.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XLSX_COLOR.tableHead } }; });
    for (const value of values) {
      const row = sheet.addRow(value);
      if (heading) {
        row.font = font;
        row.alignment = { wrapText: true, vertical: 'middle' };
      }
    }
  }
  heading?.forEach((line, index) => title(line, index === 0));
  table(headers, rows);
  if (heading && !rows.length) title('Không có dữ liệu QC trong khoảng ngày đã chọn.');
  if (appendix) {
    sheet.addRow([]);
    title(appendix.title, true);
    table(appendix.headers, appendix.rows);
    if (!appendix.rows.length) title('Không có hồ sơ khắc phục nào trong khoảng ngày này.');
  }
  sheet.columns.forEach(col => { col.width = 18; });
  if (heading) {
    sheet.getColumn(4).width = 30;
    sheet.getColumn(7).width = 28;
    sheet.getColumn(headers.length).width = 38;
    sheet.views = [{ state: 'frozen', ySplit: heading.length + 1 }];
    sheet.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  }
}
