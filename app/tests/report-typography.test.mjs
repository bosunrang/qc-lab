import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { REPORT_FONT_FAMILY, REPORT_FONT_SIZE, REPORT_TYPOGRAPHY_CSS } from '../main/domain/report-typography.ts';

test('thang chữ bản in giữ cỡ trên giấy, không hạ bảng nhiều cột xuống dưới 8,5pt', () => {
  assert.equal(REPORT_FONT_FAMILY, 'Arial, sans-serif');
  assert.deepEqual(REPORT_FONT_SIZE, { title: 14, section: 11, subsection: 10, body: 10, table: 9.5, dense: 8.5, note: 9, fine: 8, kpi: 16 });
  assert.match(REPORT_TYPOGRAPHY_CSS, /table\{font-size:var\(--report-size-table\)/);
  assert.match(REPORT_TYPOGRAPHY_CSS, /th,td\{font-size:inherit\}/, 'ô dữ liệu phải nhận cỡ của bảng để chế độ gọn có hiệu lực');
});

test('các mẫu báo cáo lấy phông và cỡ chữ từ nguồn chung', () => {
  const paths = ['../renderer/lib/print-document.ts', '../renderer/lib/iqc-report.ts', '../renderer/lib/monthly-review-print.ts',
    '../renderer/lib/sigma-print-report.ts', '../renderer/lib/eqa-report-document.ts', '../renderer/lib/reagent-report.tsx',
    '../renderer/pages/WestgardPage.tsx', '../renderer/pages/inventory/print.ts',
    '../renderer/print/eqa.css', '../renderer/print/reagent.css', '../renderer/print/qc-chart.css'];
  for (const path of paths) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /font(?:-size)?\s*:\s*\d+(?:\.\d+)?(?:px|pt)\b/, path + ' tự đặt cỡ chữ riêng');
    assert.doesNotMatch(source, /font-family\s*:\s*(?:Arial|system-ui)/, path + ' tự đặt phông riêng');
    if (path.endsWith('.css')) continue;
    assert.match(source, /DOCUMENT_CSS|REPORT_TYPOGRAPHY_CSS/, path + ' thiếu thang chữ chung trong HTML');
  }
  const word = readFileSync(new URL('../renderer/lib/eqa-report-document.ts', import.meta.url), 'utf8');
  assert.match(word, /size \* 2/, 'Word phải đổi pt sang nửa điểm, không tự đặt lại cỡ');
  const print = readFileSync(new URL('../main/ipc/export-handlers.ts', import.meta.url), 'utf8');
  assert.match(print, /REPORT_FONT_SIZE\.fine}pt/, 'số trang dùng cỡ thông tin phụ của báo cáo');
});
