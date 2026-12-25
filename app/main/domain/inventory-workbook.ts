import type { Cell } from 'exceljs';
import type { InventoryImport } from '../../shared/qc-api';
import { checkedWorkbookBytes } from './workbook-bytes';
import { checkStock, stockText } from './inventory';
import { inventorySheets, journalNames, journalTitle } from './inventory-report-names';

// Giữ khả năng đọc danh mục cũ và chặn sổ kèm giao dịch ở cả hai mẫu.
const sheetKey = (name: string) => name.trim().normalize('NFC').toLowerCase();
const catalogSheets = new Set([inventorySheets.catalog, 'Product_Master'].map(sheetKey));
const journalSheets = new Set(['In_Out', 'InOut_Report', ...Object.values(journalNames).map(journalTitle)].map(sheetKey));

function cell({ value, numFmt }: Cell, isCode: boolean): string {
  if (value == null) return '';
  if (isCode && typeof value === 'number') {
    checkStock(Math.abs(value) < 1e15, 'Mã hàng dài quá 15 chữ số. Hãy nhập mã dưới dạng văn bản trong Excel.');
    // Mã dạng số có thể được Excel thêm số 0 ở đầu bằng định dạng như 00000.
    if (Number.isInteger(value) && value >= 0 && /^0+$/.test(numFmt)) {
      return String(value).padStart(numFmt.length, '0');
    }
  }
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  checkStock(typeof value === 'string' || typeof value === 'number', 'Chỉ đọc giá trị, không dùng ô công thức hoặc liên kết trong sổ kho.');
  const text = stockText(String(value), 'Giá trị ô', false, 1000);
  return isCode ? text : text.normalize('NFC');
}

export async function readCatalogWorkbook(input: InventoryImport) {
  checkStock(typeof input?.content === 'string', 'Thiếu dữ liệu danh mục.');
  const bytes = await checkedWorkbookBytes(input.content, { max: 5 * 1024 * 1024, unpacked: 48 * 1024 * 1024, entries: 600, label: '5 MB' });
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  try { await book.xlsx.load(bytes.buffer); }
  catch { throw new Error('Không đọc được danh mục. Hãy chọn tệp .xlsm hoặc .xlsx.'); }
  const catalogs = book.worksheets.filter(s => catalogSheets.has(sheetKey(s.name)));
  checkStock(catalogs.length === 1 && !book.worksheets.some(s => journalSheets.has(sheetKey(s.name))),
    'Vui lòng chọn tệp có một trang “Danh mục mặt hàng” (mẫu cũ “Product_Master”) và không kèm giao dịch.');
  const [sheet] = catalogs;
  const header = sheet.getRow(1);
  const labels = ['Tên sản phẩm','ĐVT','Mã hàng','Nhóm'];
  checkStock(/^(STT|ID)$/i.test(header.getCell(1).text.trim()) &&
    labels.every((label, i) => sheetKey(header.getCell(i + 2).text) === sheetKey(label)),
    'Danh mục mặt hàng cần 5 cột ở dòng 1 gồm STT, Tên sản phẩm, ĐVT, Mã hàng và Nhóm.');
  checkStock(sheet.rowCount <= 3001, 'Tối đa 3.000 mặt hàng mỗi đợt.');
  const items = [];
  for (let row = 2; row <= sheet.rowCount; row++) {
    try {
      const line = sheet.getRow(row);
      const cells = Array.from({ length: 5 }, (_, i) => cell(line.getCell(i + 1), i === 3));
      if (cells.some(Boolean)) items.push({ row, cells });
    } catch (error) { throw new Error(`${sheet.name} · dòng ${row} · ${(error as Error).message}`); }
  }
  checkStock(items.length, 'Không tìm thấy mặt hàng trong danh mục.');
  return { items, digest: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('-') };
}
