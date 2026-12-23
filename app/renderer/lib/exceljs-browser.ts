/// <reference types="vite/client" />
import excelUrl from 'exceljs/dist/exceljs.bare.min.js?url';

// Chromium có sẵn các API mà bản đầy đủ của ExcelJS phải bổ sung cho trình duyệt cũ.
// Dùng trực tiếp tệp UMD cục bộ khi mở chức năng Excel. Các lần xuất dùng chung mô-đun.
await import(/* @vite-ignore */ excelUrl);
const excel = (window as Window & { ExcelJS?: typeof import('exceljs') }).ExcelJS;
if (!excel?.Workbook) throw new Error('Không tải được thư viện xuất Excel.');
export default excel;
