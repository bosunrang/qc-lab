import { XLSX_COLOR } from '../../../main/domain/report-palette';
import { inventorySheets } from '../../../main/domain/inventory-report-names';
import ExcelJS, { type Row, type Worksheet } from 'exceljs';
import type { InventoryCount, InventoryItem, LabProfile } from '../../../shared/qc-api';
import type { ControlReport } from './control-report';
import { movementNote } from './movement-note';
import type { Movement } from './Shared';
import type { stockReport } from './reports';

type JournalRow = Movement & {
  actor: string; label: string; quantity: number; status: string; active: boolean;
};

interface JournalReport {
  title: string;
  subtitle: string;
  rows: JournalRow[];
}

const activeLabel = 'Có hiệu lực';
const numberFormat = (value: number) => Number.isInteger(value) ? '#,##0' : '#,##0.###';
const font = { name: 'Arial', size: 10 };
const border = { style: 'thin', color: { argb: XLSX_COLOR.inventoryBorder } } as const;
const excelDate = (day: string) => day ? new Date(day + 'T00:00:00Z') : null;

function setup(sheet: Worksheet, widths: number[], header: number) {
  sheet.columns = widths.map(width => ({ width }));
  sheet.views = [{ state: 'frozen', ySplit: header, showGridLines: false }];
  sheet.pageSetup = {
    paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    printTitlesRow: '1:' + header, horizontalCentered: true,
    margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.45, header: 0.15, footer: 0.2 },
  };
  sheet.headerFooter.oddFooter = '&LQC Lab&RTrang &P / &N';
}

function heading(sheet: Worksheet, range: string, text: string, size = 10, align: 'left' | 'center' | 'right' = 'center') {
  sheet.mergeCells(range);
  const cell = sheet.getCell(range.split(':')[0]);
  cell.value = text;
  cell.font = { ...font, size, bold: size >= 11, italic: size === 9, color: { argb: XLSX_COLOR.inventoryTitle } };
  cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true };
  sheet.getRow(Number(cell.row)).height = size >= 14 ? 28 : 19;
}

// Các bảng đều đặt tên sản phẩm ở cột B.
const productColumn = 2;
function formatRow(row: Row, header = false) {
  let lines = 1;
  row.eachCell({ includeEmpty: true }, (cell, i) => {
    cell.font = header ? { ...font, bold: true, color: { argb: XLSX_COLOR.paper } } : font;
    cell.alignment = { horizontal: i === productColumn ? 'left' : 'center', vertical: 'middle', wrapText: true };
    cell.border = { left: border, top: border, right: border, bottom: border };
    if (header || row.number % 2 === 0) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: header ? XLSX_COLOR.inventoryHead : XLSX_COLOR.inventoryStripe } };
    }
    if (cell.value instanceof Date) cell.numFmt = 'dd/mm/yyyy';
    if (typeof cell.value === 'string') {
      const width = Math.max(1, (row.worksheet.getColumn(i).width ?? 14) * 0.82);
      lines = Math.max(lines, cell.value.split('\n').reduce((n, s) => n + Math.max(1, Math.ceil(s.length / width)), 0));
    }
  });
  row.height = Math.min(409, Math.max(header ? 23 : 19, lines * 15 + 4));
}

function addJournal(book: ExcelJS.Workbook, report: JournalReport) {
  const sheet = book.addWorksheet(report.title);
  setup(sheet, [15, 38, 10, 17, 19, 14, 17, 15, 15, 32, 24, 18, 19], 4);
  heading(sheet, 'A1:M1', report.title.toLocaleUpperCase('vi-VN'), 14);
  heading(sheet, 'A2:M2', report.subtitle);
  heading(sheet, 'A3:M3', 'Ngày xuất ' + book.created.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }), 9, 'right');
  formatRow(sheet.addRow(['Ngày','Tên sản phẩm','ĐVT','Mã hàng','Nhóm','Nhập/Xuất','LOT','HSD','Số lượng',
    'Ghi chú','Người thực hiện','Số phiếu','Hiệu lực']), true);

  const totals = new Map<string, { label: string; unit: string; amount: number }>();
  for (const { voucher, lot, line, label, quantity, actor, active, status } of report.rows) {
    const { unit, source_code, code, category } = lot.item;
    const note = [movementNote(line,voucher.note), active && status].filter(Boolean).join('\n');
    const row = sheet.addRow([excelDate(voucher.day), line.item_name, unit, source_code || code, category,
      label, lot.lot, excelDate(lot.expiry), quantity / 1000, note, actor, voucher.number, active ? activeLabel : status]);
    formatRow(row);
    row.getCell(9).numFmt = numberFormat(quantity / 1000);
    if (!active) continue;
    const key = voucher.kind + ':' + unit.toLocaleLowerCase('vi-VN');
    const group = totals.get(key) ?? { label, unit, amount: 0 };
    group.amount += quantity;
    totals.set(key, group);
  }
  const end = sheet.rowCount;
  sheet.autoFilter = 'A4:M' + end;
  // Không cộng chung đơn vị khác nhau hoặc cộng phiếu cũ với bản thay thế.
  for (const { unit, label, amount } of totals.values()) {
    const row = sheet.addRow(['', 'Tổng ' + label.toLocaleLowerCase('vi-VN'), unit, '', '', label]);
    const n = row.number;
    row.getCell(9).value = {
      formula: `SUMIFS(I5:I${end},C5:C${end},C${n},F5:F${end},F${n},M5:M${end},"${activeLabel}")`,
      result: amount / 1000,
    };
    row.getCell(9).numFmt = numberFormat(amount / 1000);
    row.font = { ...font, bold: true };
    row.alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(productColumn).alignment = { horizontal: 'left', vertical: 'middle' };
    row.height = 21;
  }
}

// Giữ vị trí tiêu đề, thông tin đơn vị và hai ô ký của mẫu Report!A1:I14.
// Phần ký dịch xuống theo số dòng phiếu được chọn.
export async function buildControlExcel(report: ControlReport) {
  const book = createBook();
  const sheet = book.addWorksheet(inventorySheets.control);
  setup(sheet, [6, 48.7, 14, 15, 13.1, 12.7, 14, 14, 12], 9);
  const face = { name: 'Times New Roman', size: 11 };
  const edge = { style: 'thin', color: { argb: XLSX_COLOR.controlBorder } } as const;
  function text(range: string, value: string, align: 'left' | 'center' | 'right', size = 11, bold = false) {
    if (range.includes(':')) sheet.mergeCells(range);
    const cell = sheet.getCell(range.split(':')[0]);
    cell.value = value;
    cell.font = { ...face, size, bold };
    cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true };
  }
  text('A1:B1', report.caption, 'left', 9);
  report.control.forEach((line,i) => text(`G${i+2}:I${i+2}`, line, 'right', 9));
  sheet.getRow(2).height = 15 * Math.ceil(report.control[0].length / 36);
  text('B3', report.facility, 'center', 14, true);
  text('B4', report.department, 'center', 12);
  text('D5:I5', report.title, 'center', 18, true);
  sheet.getRow(3).height = 21 * Math.max(1, Math.ceil(report.facility.length / 28));
  sheet.getRow(4).height = 18 * Math.max(1, Math.ceil(report.department.length / 33));
  sheet.getRow(5).height = 32;
  text('A7:B7', 'Phòng xét nghiệm: ' + report.room, 'left', 11, true);
  text('D7', 'Loại:', 'center', 11, true);
  report.kinds.forEach(({ label, checked }, i) => {
    text(['E7:F7', 'G7:H7', 'I7'][i], (checked ? '☒ ' : '☐ ') + label, 'left');
  });
  sheet.getRow(7).height = 19 * Math.ceil((report.room.length + 18) / 40);
  function gridRow(row: Row, header: boolean) {
    let lines = 1;
    for (let col = 1; col <= report.headers.length; col++) {
      const cell = row.getCell(col);
      cell.font = { ...face, bold: header };
      cell.border = { left:edge, top:edge, right:edge, bottom:edge };
      cell.alignment = { horizontal: !header && col === productColumn ? 'left' : 'center', vertical:'middle', wrapText:true };
      if (cell.value instanceof Date) cell.numFmt = 'dd/mm/yyyy';
      if (typeof cell.value === 'string') {
        const width = (sheet.getColumn(col).width ?? 12) * 0.85;
        lines = Math.max(lines, Math.ceil(cell.value.length / width));
      }
    }
    row.height = header ? 58 : Math.min(409, lines * 16 + 4);
  }
  const header = sheet.getRow(9);
  header.values = report.headers;
  gridRow(header, true);
  for (const values of report.rows) gridRow(sheet.addRow(values), false);
  const sign = sheet.rowCount + 2;
  text('B' + sign + ':D' + sign, 'Kiểm tra bởi:', 'left');
  text('F' + sign + ':H' + sign, 'Trưởng PXN:', 'left');
  sheet.getRow(sign + 1).height = 42;
  const day = sign + 2;
  text('B' + day + ':D' + day, 'Ngày:', 'left');
  text('F' + day + ':H' + day, 'Ngày:', 'left');
  sheet.pageSetup.printArea = 'A1:I' + day;
  return workbookBlob(book);
}

function createBook() {
  const book = new ExcelJS.Workbook();
  book.creator = 'QC Lab';
  book.created = new Date();
  return book;
}

async function workbookBlob(book: ExcelJS.Workbook) {
  const buffer = await book.xlsx.writeBuffer();
  return new Blob([new Uint8Array(buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export async function buildCountExcel(count: InventoryCount, title: string, subtitle: string, headers: string[]) {
  const book = createBook();
  const sheet = book.addWorksheet(inventorySheets.count);
  setup(sheet,[7,36,17,15,10,15,15,16,36],3);
  heading(sheet,'A1:I1',title,14);
  heading(sheet,'A2:I2',subtitle);
  sheet.getRow(2).height = Math.max(32,Math.ceil(subtitle.length / 105) * 16);
  formatRow(sheet.addRow(['STT',...headers]),true);
  for (const [index,r] of count.rows.entries()) {
    const actual = r.actual === null ? null : r.actual / 1000;
    const difference = r.actual === null ? null : (r.actual-r.book) / 1000;
    const row = sheet.addRow([index+1,r.item_name,r.lot,excelDate(r.expiry),r.unit,r.book/1000,actual,difference,r.note]);
    formatRow(row);
    row.getCell(3).numFmt = '@';
    for (const col of [6,7,8]) {
      const cell = row.getCell(col);
      if (typeof cell.value === 'number') cell.numFmt = numberFormat(cell.value);
    }
  }
  sheet.autoFilter = 'A3:I' + sheet.rowCount;
  const sign = sheet.rowCount + 2;
  heading(sheet,'A' + sign + ':C' + sign,'Người kiểm kê',11);
  heading(sheet,'G' + sign + ':I' + sign,'Người duyệt',11);
  sheet.getRow(sign+1).height = 56;
  return workbookBlob(book);
}

export async function buildCatalogExcel(items: InventoryItem[]) {
  const book = createBook();
  const sheet = book.addWorksheet(inventorySheets.catalog);
  setup(sheet, [8, 42, 12, 19, 22, 32, 18], 1);
  // Giữ năm cột đầu theo mẫu nhập danh mục. Hai cột cuối chỉ để đối chiếu.
  formatRow(sheet.addRow(['STT', 'Tên sản phẩm', 'ĐVT', 'Mã hàng', 'Nhóm', 'Đơn vị cung cấp', 'Tình trạng']), true);
  for (const [index, item] of items.entries()) {
    const row = sheet.addRow([index + 1, item.name, item.unit, item.source_code || item.code, item.category,
      item.supplier, item.active ? 'Đang dùng' : 'Ngừng dùng']);
    formatRow(row);
    row.getCell(4).numFmt = '@';
  }
  sheet.autoFilter = 'A1:G' + sheet.rowCount;
  return workbookBlob(book);
}

export async function buildJournalExcel(report: JournalReport) {
  const book = createBook();
  addJournal(book, report);
  return workbookBlob(book);
}

export async function buildStockExcel(report: ReturnType<typeof stockReport>, lab: Pick<LabProfile, 'name' | 'dept'>) {
  const book = createBook();
  const sheet = book.addWorksheet(inventorySheets.stock);
  const amountColumns = 4 + (report.disposed ? 1 : 0) + (report.adjusted ? 1 : 0);
  // Chín cột cố định gồm STT, tên, ĐVT, mã hàng, nhóm, lô, hạn, trạng thái và số ngày.
  const last = String.fromCharCode(64 + 9 + amountColumns);
  setup(sheet, [7, 38, 10, 17, 20, 18, 15, ...Array(amountColumns).fill(14), 21, 11], 4);
  heading(sheet, 'A1:' + last + '1', report.title.toLocaleUpperCase('vi-VN'), 14);
  heading(sheet, 'A2:' + last + '2', report.subtitle);
  sheet.getRow(2).height = Math.max(19, Math.ceil(report.subtitle.length / 135) * 16 + 3);
  heading(sheet, 'A3:G3', [lab.name, lab.dept].filter(Boolean).join(' · '), 9, 'left');
  heading(sheet, 'H3:' + last + '3', 'Ngày xuất ' + book.created.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }), 9, 'right');
  formatRow(sheet.addRow(['STT', ...report.headers]), true);
  for (const [index, [name, unit, itemCode, category, lot, expiry, ...values]] of report.rows.entries()) {
    const row = sheet.addRow([index + 1, name, unit, itemCode, category, lot, excelDate(expiry), ...values]);
    formatRow(row);
    values.slice(0,amountColumns).forEach((n, i) => {
      if (typeof n === 'number') row.getCell(8 + i).numFmt = numberFormat(n);
    });
  }
  sheet.autoFilter = 'A4:' + last + sheet.rowCount;
  return workbookBlob(book);
}
