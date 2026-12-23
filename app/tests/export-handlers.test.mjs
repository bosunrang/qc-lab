// Kiểm chứng buildXlsxBase64() tạo ra file .xlsx THẬT (đọc lại
// bằng chính exceljs để xác nhận header/hàng đúng, không chỉ kiểm tra chuỗi
// base64 không rỗng). printHtmlToPdf() cần BrowserWindow thật (Electron),
// không test được ở Node thuần — đã xác nhận qua Playwright `_electron` tạm
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const exportHandlerSource = require('node:fs').readFileSync(new URL('../../app/main/ipc/export-handlers.ts', import.meta.url), 'utf8');
assert.match(exportHandlerSource, /displayHeaderFooter: pageNumbers/);
assert.match(exportHandlerSource, /class="pageNumber"/);
assert.match(exportHandlerSource, /class="totalPages"/);

const excelPath = require.resolve('exceljs');
const { buildXlsxBase64 } = require('../../app-dist/main/ipc/export-handlers.js');
assert.equal(require.cache[excelPath], undefined, 'khởi tạo bộ xuất báo cáo chưa cần ExcelJS');

const base64 = await buildXlsxBase64({
  sheetName: 'Báo cáo test',
  headers: ['Ngày', 'Giá trị'],
  rows: [['2026-01-01', 5.5], ['2026-01-02', 5.6]],
});
assert.ok(base64.length > 0, 'phải trả về chuỗi base64 không rỗng');
assert.ok(require.cache[excelPath], 'chỉ nạp ExcelJS khi tạo sổ');
const ExcelJS = require('exceljs');

const buffer = Buffer.from(base64, 'base64');
const workbook = new ExcelJS.Workbook();
await workbook.xlsx.load(buffer);
const sheet = workbook.worksheets[0];
assert.equal(sheet.name, 'Báo cáo test');
assert.deepEqual(sheet.getRow(1).values.slice(1), ['Ngày', 'Giá trị']);
assert.deepEqual(sheet.getRow(2).values.slice(1), ['2026-01-01', 5.5]);
assert.deepEqual(sheet.getRow(3).values.slice(1), ['2026-01-02', 5.6]);
assert.equal(sheet.getCell('A1').font.bold, true);
assert.equal(sheet.getCell('B1').fill.fgColor.argb, 'FFEEF2F4');
assert.deepEqual(sheet.columns.map(column => column.width), [18, 18]);

// Tên sheet quá 31 ký tự (giới hạn thật của định dạng Excel) phải bị cắt,
// không được để exceljs tự ném lỗi khi ghi.
const longName = await buildXlsxBase64({ sheetName: 'X'.repeat(50), headers: ['A'], rows: [[1]] });
const wb2 = new ExcelJS.Workbook();
await wb2.xlsx.load(Buffer.from(longName, 'base64'));
assert.ok(wb2.worksheets[0].name.length <= 31);

console.log('app export-handlers oracle tests passed');

// Cùng bộ dữ liệu qua hai đường xuất, kiểm tra tệp thực thay vì so sánh mã nguồn.
await import('./helpers/renderer-imports.mjs');
const { exportTableXlsxInBrowser } = await import('../renderer/lib/browser-export.ts');
const { WESTGARD_EXPORT_HEADERS, westgardExportRows } = await import('../renderer/lib/westgard-view.ts');
const { XLSX_COLOR } = await import('../main/domain/report-palette.ts');
const values = [2, 2.002, 3, 3.002, -2.002, -3.002, 2.99999999];
const points = values.map((z, i) => ({ z, val: 15 + z / 2, targetMean: 15, targetSd: 0.5, runId: String(i + 1),
  date: '2026-12-19', rules: [], supportRules: [], verdict: 'warn' }));
const input = { sheetName: 'Westgard', headers: WESTGARD_EXPORT_HEADERS,
  rows: westgardExportRows([{ level: 2, lot: 'L2', analysis: { points } }]) };
const web = await exportTableXlsxInBrowser(input);
assert.equal(web.ok, true);
for (const contents of [web.data, await buildXlsxBase64(input)]) {
  const result = new ExcelJS.Workbook();
  await result.xlsx.load(Buffer.from(contents, 'base64'));
  const page = result.getWorksheet('Westgard');
  assert.equal(page.getCell('H1').fill.fgColor.argb, XLSX_COLOR.tableHead);
  values.forEach((z, i) => assert.equal(page.getCell('H' + (i + 2)).value, z));
}
