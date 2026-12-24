import type { Row, Workbook } from 'exceljs';
import { REPORT_LAYOUT_COLOR, REPORT_MUTED_TEXT } from '../../main/domain/report-palette';
import { REPORT_FONT_FAMILY, REPORT_FONT_SIZE as size } from '../../main/domain/report-typography';
import { vnDate } from './format';
import { printedDate, SIGNATURE_ROLES, type PrintIdentity } from './print-document';

export const reportCellColor = (hex: string) => ({ argb: 'FF' + hex.slice(1).toUpperCase() });
const ink = reportCellColor(REPORT_LAYOUT_COLOR['body-text']);
const muted = reportCellColor(REPORT_MUTED_TEXT);
const heading = reportCellColor(REPORT_LAYOUT_COLOR['heading-text']);
const border = { style: 'thin' as const, color: reportCellColor(REPORT_LAYOUT_COLOR['table-border']) };
const font = { name: REPORT_FONT_FAMILY.split(',')[0], size: size.table, color: ink };
const centered = { horizontal: 'center', vertical: 'middle', wrapText: true } as const;

// Excel không tự giãn chiều cao ô gộp. Chừa thêm chỗ cho từ dài và xuống dòng.
export function textHeight(text: string, width: number) {
  const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / (width - 2))), 0);
  return Math.min(408, 7 + lines * 13);
}

interface ReportRow {
  values: (string | number)[];
  voided?: boolean;
  description?: string;
  formats?: Record<number, string>;
}

interface SheetLayout {
  dense?: boolean;
  repeatTableHeader?: boolean;
  widths: number[];
  labEnd: number;
  controlStart: number;
  signatureStarts: [number, number, number];
}

/** Khung in A4 ngang dùng chung cho các báo cáo có biểu đồ và bảng số liệu. */
export function createReportSheet(book: Workbook, sheetName: string, layout: SheetLayout) {
  const { widths, labEnd, controlStart, signatureStarts } = layout;
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  const sheet = book.addWorksheet(sheetName, {
    views: [{ showGridLines: false }],
    pageSetup: {
      orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
      margins: { left: .39, right: .39, top: .39, bottom: .39, header: .18, footer: .18 },
    },
    headerFooter: { oddFooter: '&CTrang &P / &N' },
  });
  sheet.columns = widths.map(width => ({ width }));
  const lastColumn = sheet.getColumn(widths.length).letter;
  let used = 0;
  function add(height: number, values: (string | number)[] = []) {
    const row = sheet.addRow(values);
    row.height = height;
    used += height;
    return row;
  }
  // Ngắt chủ động để tiêu đề mức đi cùng dòng đầu và không cắt đôi biểu đồ.
  function pageBreak() {
    sheet.getRow(sheet.rowCount).addPageBreak(1, 16384);
    used = 0;
  }
  function reserve(height: number) {
    if (used + height > 550) pageBreak();
  }
  function span(row: Row, text: string, first = 1, last = widths.length) {
    sheet.mergeCells(row.number, first, row.number, last);
    const cell = row.getCell(first);
    cell.value = text;
    cell.font = { ...font, size: size.note, color: muted };
    cell.alignment = centered;
    return cell;
  }
  function note(text: string, horizontal: 'left' | 'center' = 'left') {
    const height = textHeight(text, totalWidth);
    reserve(height);
    span(add(height), text).alignment = { ...centered, horizontal };
  }

  function letterhead(identity: PrintIdentity) {
    const logo = identity.logoData.match(/^data:image\/(png|jpeg);base64,/);
    if (logo) {
      const id = book.addImage({ base64: identity.logoData, extension: logo[1] === 'png' ? 'png' : 'jpeg' });
      sheet.addImage(id, { tl: { col: 0, row: 0 }, ext: { width: 48, height: 48 } });
    }
    const lab = [(identity.labName.trim() || 'Đơn vị xét nghiệm').toUpperCase(), identity.labDept.trim(), identity.labAddress.trim()].filter(Boolean);
    const { formCode, version, effectiveDate } = identity.form;
    const control = ['Mã biểu mẫu: ' + formCode, 'Phiên bản: ' + version, effectiveDate && 'Ngày hiệu lực: ' + vnDate(effectiveDate)].filter(Boolean);
    for (let i = 0; i < Math.max(lab.length, control.length); i++) {
      const row = add(Math.max(textHeight(lab[i] || '', 54), textHeight(control[i] || '', 50)));
      const name = span(row, lab[i] || '', logo ? 2 : 1, labEnd);
      if (!i) name.font = { ...font, size: size.section, color: heading, bold: true };
      const info = span(row, control[i] || '', controlStart);
      info.alignment = { ...centered, horizontal: 'right' };
      info.font = { ...font, size: size.fine, color: muted };
    }
  }

  function header(identity: PrintIdentity | null, title: string, label: string, meta = '', options: { showPrintDate?: boolean } = {}) {
    if (identity) letterhead(identity);
    span(add(28), title).font = { ...font, size: size.title, bold: true, color: heading };
    span(add(textHeight(label, totalWidth)), label).font = { ...font, size: size.note, color: reportCellColor(REPORT_LAYOUT_COLOR['subtitle-text']) };
    const info = options.showPrintDate === false ? meta : [meta, `Ngày in: ${printedDate()}`].filter(Boolean).join('      ');
    const range = span(add(Math.max(21, textHeight(info, totalWidth))), info);
    range.font = { ...font, size: size.fine, color: muted };
    range.border = { bottom: { style: 'medium', color: reportCellColor(REPORT_LAYOUT_COLOR['header-rule']) } };
  }

  async function chart(png: string, caption = '', align: 'left' | 'center' = 'left') {
    // Chú giải lô có thể xuống nhiều dòng, nên lấy đúng tỉ lệ ảnh đã vẽ cho PDF.
    const image = new Image();
    image.src = png;
    await image.decode();
    const height = Math.round(totalWidth * 7 * .75 * image.naturalHeight / image.naturalWidth);
    reserve(height + 8 + (caption ? textHeight(caption, totalWidth) : 0));
    add(8);
    // Chia vùng ảnh thành các hàng nhỏ để cuộn trang tính không nhảy qua cả biểu đồ.
    const start = sheet.rowCount + 1;
    const rows = Math.ceil(height / 20);
    for (let i = 0; i < rows; i++) add(height / rows);
    sheet.addImage(book.addImage({ base64: png, extension: 'png' }), `A${start}:${lastColumn}${sheet.rowCount}`);
    if (caption) note(caption, align);
  }

  function tableRow(values: (string | number)[], height: number, header = false, voided = false) {
    const row = add(height, values);
    row.eachCell((cell, col) => {
      cell.alignment = centered;
      cell.font = { ...font, size: layout.dense ? size.dense : size.table, bold: header, color: voided ? muted : ink, strike: voided && col !== values.length };
      cell.border = { top: border, bottom: border, left: border, right: border };
      if (header) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: reportCellColor(REPORT_LAYOUT_COLOR['table-head']) };
    });
    return row;
  }

  function table(title: string, headers: string[], rows: ReportRow[], headerHeight: number, columnStarts?: number[]) {
    if (!rows.length) return;
    const gap = 9, titleHeight = title ? 25 : 0;
    // Bảng phụ có thể dùng ít cột hơn bảng chính trên cùng trang tính.
    const columnWidths = columnStarts?.map((start, i) =>
      widths.slice(start - 1, (columnStarts[i + 1] ?? widths.length + 1) - 1).reduce((sum, w) => sum + w, 0)) ?? widths;
    function writeRow(values: (string | number)[], height: number, header = false, voided = false) {
      if (!columnStarts) return tableRow(values, height, header, voided);
      const cells = widths.map<string | number>(() => '');
      columnStarts.forEach((start, i) => { cells[start - 1] = values[i]; });
      const row = tableRow(cells, height, header, voided);
      columnStarts.forEach((start, i) => {
        const end = (columnStarts[i + 1] ?? widths.length + 1) - 1;
        if (end > start) sheet.mergeCells(row.number, start, row.number, end);
      });
      return row;
    }
    const rowHeight = (values: (string | number)[]) => Math.max(...values.map((value, i) =>
      typeof value === 'number' ? 20 : textHeight(value, columnWidths[i])));

    // Giữ tiêu đề cùng dòng dữ liệu đầu tiên, không lặp tiêu đề khi bảng sang trang.
    reserve(gap + titleHeight + headerHeight + rowHeight(rows[0].values));
    if (used) add(gap);
    if (title) {
      const head = span(add(titleHeight), title);
      head.font = { ...font, bold: true, size: size.section, color: heading };
      head.alignment = { ...centered, horizontal: 'left', indent: 1 };
      head.fill = { type: 'pattern', pattern: 'solid', fgColor: reportCellColor(REPORT_LAYOUT_COLOR['table-group']) };
      head.border = { top: border, bottom: border, left: border, right: border };
    }
    const headerRow = writeRow(headers, headerHeight, true);
    // Chỉ lặp tiêu đề khi in báo cáo một bảng, không chèn thêm dòng vào trang tính.
    if (layout.repeatTableHeader) sheet.pageSetup.printTitlesRow = `${headerRow.number}:${headerRow.number}`;

    for (const { values, voided, description, formats } of rows) {
      const height = rowHeight(values);
      reserve(height);
      const row = writeRow(values, height, false, voided);
      if (formats) {
        for (const [column, format] of Object.entries(formats)) row.getCell(Number(column)).numFmt = format;
      }
      // Mô tả NCE có thể dài tới 4.000 ký tự, vượt chiều cao tối đa của một hàng Excel.
      if (description) {
        for (const part of description.match(/[^\r\n]{1,1000}/gu) || []) {
          const h = Math.max(textHeight(String(values[0]), widths[0]), textHeight(part, totalWidth - widths[0] - 12));
          reserve(h);
          const line = add(h);
          const code = line.getCell(1);
          code.value = values[0];
          code.font = { ...font, color: muted };
          code.alignment = centered;
          const copy = span(line, part, 2);
          copy.alignment = { ...centered, horizontal: 'left', indent: 1 };
          code.border = copy.border = { top: border, bottom: border, left: border, right: border };
        }
      }
    }
    return headerRow.number;
  }
  function emptySection(title: string, text: string) {
    reserve(125);
    const head = span(add(25), title);
    head.font = { ...font, bold: true, color: heading, size: size.section };
    head.alignment = { ...centered, horizontal: 'left' };
    note(text);
  }

  function finish() {
    reserve(80);
    add(12);
    const roles = add(18), instructions = add(15);
    SIGNATURE_ROLES.forEach((role, i) => {
      const first = signatureStarts[i], last = (signatureStarts[i + 1] ?? widths.length + 1) - 1;
      span(roles, role, first, last).font = { ...font, size: size.note, bold: true };
      span(instructions, '(Ký, ghi rõ họ tên)', first, last).font = { ...font, size: size.fine, italic: true, color: muted };
    });
    add(35);
    sheet.pageSetup.printArea = `A1:${lastColumn}${sheet.rowCount}`;
  }

  return { sheet, header, note, chart, table, emptySection, finish, pageBreak };
}
