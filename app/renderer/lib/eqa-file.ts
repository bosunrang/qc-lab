// Đọc báo cáo PDF của trung tâm ngoại kiểm ở renderer: pdf.js chỉ trích chữ
// kèm toạ độ, phần hiểu nội dung nằm ở `main/domain/eqa/pdf-report.ts`; main
// kiểm lại toàn bộ trước khi ghi.
import { parseEqaPdfReport, type EqaPdfReport, type EqaPdfTextItem } from '../../main/domain/eqa/pdf-report';
import { sha256Bytes } from '../../main/domain/sha256-browser';
import type { PDFWorker } from 'pdfjs-dist';
import PdfWorkerPort from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';

type PdfJs = typeof import('pdfjs-dist');

/** Ngày tạo file theo siêu dữ liệu PDF ("D:20261015222124+07'00'") đổi sang "2026-10-15". */
function pdfDate(value: unknown): string {
  const m = String(value ?? '').match(/D:(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

async function readPdf(file: File, pdfjs: PdfJs, worker: PDFWorker, signal: AbortSignal): Promise<EqaPdfReport> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal.throwIfAborted();
    // Băm trước khi chuyển bộ đệm sang luồng nền. Bản xem trước qua HTTP
    // có thể thiếu Web Crypto nên vẫn dùng được bộ băm của ứng dụng.
    const hash = crypto.subtle ? new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)) : sha256Bytes(bytes);
    const sha256 = [...hash].map((v) => v.toString(16).padStart(2, '0')).join('');
    signal.throwIfAborted();
    const task = pdfjs.getDocument({ data: bytes, worker });
    try {
      const doc = await task.promise;
      const pages: EqaPdfTextItem[][] = [];
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        try {
          const content = await page.getTextContent();
          pages.push(content.items.flatMap((item) => ('str' in item && item.str.trim()) ? [{ str: item.str, x: item.transform[4], y: item.transform[5] }] : []));
        } finally { page.cleanup(); }
      }
      const meta = await doc.getMetadata().catch(() => null);
      const creationDate = pdfDate((meta?.info as { CreationDate?: unknown } | undefined)?.CreationDate);
      return { ...parseEqaPdfReport({ fileName: file.name, pages, creationDate }), files: [{ fileName: file.name, sha256, creationDate }] };
    } finally { await task.destroy(); }
  } catch (error) {
    signal.throwIfAborted();
    const empty = parseEqaPdfReport({ fileName: file.name, pages: [], creationDate: '' });
    console.warn(`Không đọc được ${file.name}`, error);
    const locked = error instanceof Error && error.name === 'PasswordException';
    return { ...empty, warnings: [], errors: [`${file.name}: không đọc được tệp PDF. ${locked ? 'Tệp có mật khẩu.' : 'Tệp có thể bị hỏng hoặc không phải PDF.'} Tải lại báo cáo từ trung tâm rồi chọn lại.`] };
  }
}

/** Một luồng đọc cho mỗi lần chọn tệp. Đọc lần lượt để giữ thứ tự ghép máy
 * và giải phóng tài liệu trước khi nạp tệp kế tiếp. */
export async function readEqaPdfFiles(files: readonly File[], signal: AbortSignal): Promise<EqaPdfReport[]> {
  if (!files.length) return [];
  const pdfjs = await import('pdfjs-dist');
  signal.throwIfAborted();
  // Vite đóng gói tệp cùng nguồn. Truyền trực tiếp cổng cho PDF.js để
  // bản Electron mở từ file:// không cần tạo URL blob hay nới lỏng CSP.
  const port = new PdfWorkerPort({ name: 'qc-lab-eqa-pdf' });
  const worker = pdfjs.PDFWorker.create({ port });
  const listeners = new AbortController();
  try {
    // Lỗi tải luồng nền có thể xảy ra trước khi PDF.js trả lời yêu cầu mở tệp.
    const stopped = new Promise<never>((_, reject) => {
      const fail = () => reject(new Error('Không khởi động được bộ đọc PDF. Hãy thử chọn lại tệp.'));
      const options = { signal: listeners.signal };
      port.addEventListener('error', fail, options);
      port.addEventListener('messageerror', fail, options);
      signal.addEventListener('abort', () => reject(signal.reason), options);
    });
    const reports: EqaPdfReport[] = [];
    for (const file of files) {
      reports.push(await Promise.race([readPdf(file, pdfjs, worker, signal), stopped]));
    }
    return reports;
  } finally {
    listeners.abort();
    worker.destroy();
    port.terminate();
  }
}
