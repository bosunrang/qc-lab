// Tải tệp CSV và Excel bằng Blob. Bảng đơn giản nhận dữ liệu base64 từ
// tiến trình chính, còn biểu mẫu dựng trong giao diện dùng trực tiếp ExcelJS.
// Bản PDF dùng hộp thoại lưu tệp của hệ điều hành qua IPC.
import type { Workbook } from 'exceljs';
import type { ExportTableInput } from '../../shared/qc-api';

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function downloadWorkbook(workbook: Workbook, filename: string) {
  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  downloadBlob(new Blob([bytes], { type: XLSX_TYPE }), filename);
}

/** BOM UTF-8 ở đầu tệp CSV. */
export const CSV_BOM = '\uFEFF';

/** Tải một chuỗi CSV về máy, LUÔN kèm BOM UTF-8.
 *
 * `type: 'text/csv;charset=utf-8'` chỉ là MIME của Blob — Excel trên Windows
 * KHÔNG đọc MIME khi mở một tệp cục bộ, nó đoán mã hoá theo codepage hệ
 * thống. Thiếu BOM thì toàn bộ tiếng Việt ("Người thực hiện", "Đã huỷ", tên
 * xét nghiệm) mở ra là ký tự rác. Trước 2026-09-26 chỉ Báo cáo có BOM; Nhật
 * ký hoạt động và Khắc phục sự cố thì không (kế hoạch kiến trúc D.9). */
export function downloadCsv(csv: string, filename: string): void {
  downloadBlob(new Blob([CSV_BOM, csv], { type: 'text/csv;charset=utf-8' }), filename);
}

// Nút tải chỉ khởi tạo yêu cầu. Đọc lại bản đã lưu, kể cả BOM và dấu xuống dòng.
export async function matchesArchivedCsv(file: Blob, csv: string) {
  const expected = new TextEncoder().encode(CSV_BOM + csv);
  if (file.size !== expected.length) return false;
  const actual = new Uint8Array(await file.arrayBuffer());
  return expected.every((byte, i) => actual[i] === byte);
}

export async function exportTableXlsx(sheetName: string, headers: string[], rows: (string | number | null)[][], filename: string, options: Pick<ExportTableInput, 'heading' | 'appendix'> = {}): Promise<string | null> {
  const result = await window.qcApi.exportTableXlsx({ sheetName, headers, rows, ...options });
  if (!result.ok) return result.error.message;
  const bytes = atob(result.data);
  const buffer = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
  downloadBlob(new Blob([buffer], { type: XLSX_TYPE }), filename);
  return null;
}

export async function printHtmlToPdf(html: string, defaultFileName: string, options: { pageNumbers?: boolean } = {}): Promise<string | null> {
  const result = await window.qcApi.printHtmlToPdf({ html, defaultFileName, pageNumbers: options.pageNumbers });
  if (!result.ok) return result.error.code === 'cancelled' ? null : result.error.message;
  return null;
}

