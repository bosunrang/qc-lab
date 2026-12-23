import { BrowserWindow, dialog } from 'electron';
import { writeFile } from 'node:fs/promises';
import { type IpcResult } from './shared';
import { fillTableWorkbook } from '../domain/table-workbook';
import { REPORT_MUTED_TEXT } from '../domain/report-palette';
import { REPORT_FONT_FAMILY, REPORT_FONT_SIZE } from '../domain/report-typography';

import type { ExportTableInput } from '../../shared/qc-api';

export async function buildXlsxBase64(input: ExportTableInput): Promise<string> {
  // Dùng chung mô-đun này cho cả in PDF, chỉ nạp ExcelJS khi cần tạo sổ.
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  fillTableWorkbook(workbook, input);
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer).toString('base64');
}

/** Cửa sổ in ẩn, tách biệt với dữ liệu của ứng dụng và không có quyền Node.
 * Chỉ cho phép kiểu nội tuyến, phông và ảnh nhúng trong tài liệu. */
export async function printHtmlToPdf(parentWin: BrowserWindow, html: string, defaultFileName: string, pageNumbers = false): Promise<IpcResult<{ path: string }>> {
  const printWin = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    // Báo cáo dài có thể vượt giới hạn URL của Chromium. Nạp trang trống,
    // rồi chuyển HTML dưới dạng chuỗi dữ liệu, không ghi báo cáo ra tệp tạm.
    const shell = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;
    await printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(shell));
    await printWin.webContents.executeJavaScript(`(async () => {
      const report = new DOMParser().parseFromString(${JSON.stringify(html)}, 'text/html');
      document.documentElement.replaceWith(report.documentElement);
      await Promise.all(Array.from(document.images, image => image.decode()));
      await document.fonts.ready;
    })()`);
    const pdfBuffer = await printWin.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: pageNumbers,
      headerTemplate: '<span></span>',
      footerTemplate: pageNumbers ? `<div style="width:100%;text-align:center;font:${REPORT_FONT_SIZE.fine}pt ${REPORT_FONT_FAMILY};color:${REPORT_MUTED_TEXT}">Trang <span class="pageNumber"></span> / <span class="totalPages"></span></div>` : '<span></span>',
    });
    const { canceled, filePath } = await dialog.showSaveDialog(parentWin, {
      defaultPath: defaultFileName,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { ok: false, error: { code: 'cancelled', message: 'Đã huỷ lưu file.' } };
    await writeFile(filePath, pdfBuffer);
    return { ok: true, data: { path: filePath } };
  } catch (e) {
    return { ok: false, error: { code: 'print-failed', message: e instanceof Error ? e.message : 'Không in được PDF.' } };
  } finally {
    printWin.destroy();
  }
}


