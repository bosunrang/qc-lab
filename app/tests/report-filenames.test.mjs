import assert from 'node:assert/strict';
import test from 'node:test';
import './helpers/renderer-imports.mjs';
const { analysisScope, reportFilenames, sigmaFilenames } = await import('../renderer/lib/report-filenames.ts');

test('Phân tích Westgard giữ đúng phạm vi khi bỏ trống một hoặc hai mốc', () => {
  const name = (from, to) => reportFilenames('Phân tích Westgard', { from, to }, 'AST').pdf;
  assert.equal(name('2026-01-02', ''), 'Phân tích Westgard - AST - Từ 02-01-2026.pdf');
  assert.equal(name('', '2026-01-02'), 'Phân tích Westgard - AST - Đến 02-01-2026.pdf');
  assert.equal(name('', ''), 'Phân tích Westgard - AST - Toàn bộ thời gian.pdf');
});

test('Six Sigma dùng kỳ thực tế cho cả hai định dạng, không phụ thuộc thứ tự các kỳ', () => {
  const periods = [{ period: '2026-01' }, { period: '2025-11' }, { period: '2025-12' }];
  assert.equal(sigmaFilenames('AST', [periods[0]], 'period').pdf, 'Báo cáo Six Sigma - AST - 01-2026.pdf');
  const files = sigmaFilenames('AST', periods, 'comparison');
  const base = 'Báo cáo tổng hợp Six Sigma - AST - 11-2025 đến 01-2026';
  assert.deepEqual(files, { pdf: base + '.pdf', xlsx: base + '.xlsx' });
  assert.equal(periods[0].period, '2026-01');
});

test('Tên dài giữ được dấu, năm báo cáo và đuôi tệp', () => {
  const detail = 'Ma\u0301y:*?"<>|\\ A\nB ' + 'Kết quả '.repeat(100);
  const { pdf } = reportFilenames('Tổng kết ngoại kiểm', '2026', detail);
  assert.match(pdf, /^Tổng kết ngoại kiểm - Máy- A B Kết quả .* - 2026\.pdf$/);
  assert.ok(Buffer.byteLength(pdf) <= 255);
});

test('Hai máy hoặc hai nhóm lô cùng kỳ có tên báo cáo riêng, giữ ngày Việt Nam', () => {
  const out = (machine, lot) => reportFilenames('Báo cáo nội kiểm', '2026-12-24', analysisScope('Điện giải', machine, lot));
  const scope = out('AU480', 'Mẫu A/1');
  assert.equal(scope.xlsx, 'Báo cáo nội kiểm - Điện giải - AU480 - Mẫu A-1 - 24-12-2026.xlsx');
  assert.notEqual(scope.xlsx, out('AU680', 'Mẫu A/1').xlsx);
  assert.notEqual(scope.pdf, out('AU480', 'Mẫu A/2').pdf);
});

test('Tên rất dài khác nhau chỉ ở giữa mã lô vẫn phân biệt được cả máy và lô', () => {
  const name = code => reportFilenames('Phân tích Westgard', { from: '2026-12-01', to: '2026-12-23' },
    analysisScope('Xét nghiệm '.repeat(22), 'Máy thử A', 'Nhóm lô '.repeat(15) + code + ' mẫu '.repeat(25))).xlsx;
  assert.notEqual(name('A'), name('B'));
  assert.match(name('A'), /Máy thử A.*01-12-2026 đến 23-12-2026\.xlsx$/);
  assert.ok(Buffer.byteLength(name('A')) <= 255);
});
