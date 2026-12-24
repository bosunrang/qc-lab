import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import './helpers/renderer-imports.mjs';

const source = (path) => readFileSync(resolve(import.meta.dirname, path), 'utf8');

test('bản xem trước xuất Excel và gọi hộp in PDF thay vì chặn', () => {
  const api = source('../renderer/browser-mock/real-api.ts');
  const exporter = source('../renderer/lib/browser-export.ts');

  assert.match(api, /exportTableXlsx: exportTableXlsxInBrowser,/);
  assert.match(api, /printHtmlToPdf: printHtmlToPdfInBrowser,/);
  assert.doesNotMatch(api, /exportTableXlsx: async \(\) => notAvailable\(\)/);
  assert.match(exporter, /new ExcelJS\.Workbook\(\)/);
  assert.match(exporter, /workbook\.xlsx\.writeBuffer\(\)/);
  assert.match(exporter, /target\.print\(\)/);
});

test('hộp in nhận tên tiếng Việt và khôi phục tiêu đề ứng dụng kể cả khi in lỗi', async t => {
  const { printHtmlToPdfInBrowser } = await import('../renderer/lib/browser-export.ts');
  const title = 'Báo cáo nội kiểm - Điện giải - 23-12-2026';
  const printed = [];
  const target = { document: {}, focus() {}, print() {
    printed.push([document.title, this.document.title]);
    if (printed.length === 2) throw new Error('Lỗi in thử');
  } };
  globalThis.document = {
    title: 'QC Lab',
    createElement: () => ({ contentWindow: target, style: {}, setAttribute() {}, remove() {} }),
    body: { appendChild: frame => frame.onload() },
  };
  globalThis.window = { setTimeout: callback => callback() };
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  for (const ok of [true, false]) {
    const result = await printHtmlToPdfInBrowser({ html: '<p>QC</p>', defaultFileName: title + '.pdf' });
    assert.equal(result.ok, ok);
    assert.deepEqual(printed.at(-1), [title, title]);
    assert.equal(document.title, 'QC Lab');
  }
});

test('máy trạm LAN xuất Excel và in PDF bằng trình duyệt của nó, không gọi máy chính', () => {
  // `exportTableXlsx`/`printHtmlToPdf` là `lan: false` (mở hộp thoại lưu tệp
  // của máy chính); gửi qua `/api/rpc` thì chắc chắn bị từ chối.
  const lan = source('../renderer/lan/http-api.ts');
  assert.match(lan, /from '\.\.\/lib\/browser-export'/);
  assert.match(lan, /if \(property === 'exportTableXlsx'\) return exportTableXlsxInBrowser;/);
  assert.match(lan, /if \(property === 'printHtmlToPdf'\) return printHtmlToPdfInBrowser;/);
});
