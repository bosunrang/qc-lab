import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { contrastRatio } from './helpers/design-tokens.mjs';
import { SIGMA_GRADES, SIGMA_NO_DATA } from '../renderer/lib/sigma-scale.ts';

// Mã renderer import tương đối không ghi đuôi (Vite tự nối `.ts`). Để dựng
// HTML bản in thật trong Node, thử thêm `.ts` khi import tương đối không có đuôi.
registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
      try { return next(`${specifier}.ts`, context); } catch { /* rơi về cách tìm mặc định */ }
    }
    return next(specifier, context);
  },
});

const source = (path) => readFileSync(resolve(import.meta.dirname, path), 'utf8');
const LOAD_IDENTITY = /const identity = await loadPrintIdentity\('sigma'\);/;

test('In PDF kỳ Sigma có đầy đủ các bảng và biểu đồ của báo cáo', () => {
  const page = source('../renderer/pages/SigmaPage.tsx');
  const report = source('../renderer/lib/sigma-print-report.ts');
  // Phần đầu biểu mẫu, khu vực ký và CSS của chúng dùng chung với các PDF khác.
  const doc = source('../renderer/lib/print-document.ts');

  assert.match(page, /buildSigmaPeriodPrintHtml\(\{/);
  assert.match(page, LOAD_IDENTITY);
  assert.match(page, /\.\.\.identity,/);
  assert.match(doc, /api\.getReportTemplateSettings\(\)\.then\(templates => templates\[kind\]\)/);
  assert.match(doc, /const \[lab, form\] = await Promise\.all\(\[api\.getLabProfile\(\), template\]\);/);
  assert.match(doc, /labName: lab\.name, labDept: lab\.dept, labAddress: lab\.address, logoData: lab\.logo_data, form \}/);
  assert.match(page, /pageNumbers: true/);
  assert.match(report, /Thiết lập phân tích/);
  assert.match(report, /Kết quả theo mức QC/);
  assert.match(report, /Số liệu kỳ/);
  assert.match(report, /\['Mức', 'TEa', 'TEa lúc lưu kỳ', 'Mean mục tiêu'/);
  assert.doesNotMatch(report, /TEa snapshot/);
  assert.match(report, /Thiết kế QC theo Westgard Sigma Rules/);
  assert.match(report, /Độ không đảm bảo đo \(MU\)/);
  assert.match(report, /Biểu đồ Sigma &amp; MDC/);
  assert.match(report, /chartsSection\(\[input\.period\]\)/);
  // Biểu đồ dùng đúng hàm vẽ của bản Excel, không còn bản vẽ SVG riêng.
  assert.match(report, /drawPeriodCharts\(periods, levels\)/);
  assert.match(report, /drawMdcChart\(periods, levels\)/);
  assert.doesNotMatch(report, /function trendSvg|function mdcSvg/);
  assert.doesNotMatch(report, /chartPeriods/);
  assert.match(report, /mu\?\.complete \? number\(mu\.U, 4\) : '—'/);
  assert.match(report, /break-after:avoid;text-align:left/);
  assert.match(report, /overflow-wrap:anywhere;text-align:center/);
  assert.doesNotMatch(report, /\.sum td\.assay\{[^}]*text-align:(?:left|start)/, 'Tên xét nghiệm giữ căn giữa như các ô kết quả');
  assert.match(report, /\.setup th\{width:21%;background:var\(--report-table-key\);text-align:left\}/);
  assert.match(report, /\.setup td\{width:29%;text-align:left\}/);
  assert.match(report, /function reportHeader/);
  assert.match(report, /\$\{DOCUMENT_CSS\}/);
  assert.match(report, /\$\{signatureBlock\(\)\}/);
  assert.match(doc, /Đơn vị xét nghiệm/);
  assert.match(doc, /lab-detail lab-address/);
  assert.match(doc, /export function signatureBlock/);
  assert.match(doc, /NGƯỜI LẬP BÁO CÁO/);
  assert.match(doc, /NGƯỜI PHỤ TRÁCH/);
  assert.match(doc, /PHÊ DUYỆT/);
  assert.match(doc, /\.report-header\{[^}]*text-align:center/);
  assert.match(doc, /class="lab-identity"/);
  assert.match(doc, /\.lab-identity\{display:flex;width:fit-content;align-items:center;gap:8px;text-align:center/);
  assert.match(doc, /Mã biểu mẫu: \$\{escapeHtml\(formCode\)\}/);
  assert.match(doc, /Phiên bản: \$\{escapeHtml\(version\)\}/);
  assert.match(doc, /Ngày hiệu lực: /);
  assert.match(doc, /class="lab-logo"/);
  assert.match(doc, /\.report-meta\{display:flex;justify-content:center/);
});

test('In PDF tổng hợp Sigma dùng bảng so sánh theo kỳ và biểu đồ toàn chuỗi', () => {
  const page = source('../renderer/pages/SigmaPage.tsx');
  const report = source('../renderer/lib/sigma-print-report.ts');

  assert.match(page, /buildSigmaComparisonPrintHtml\(\{/);
  assert.match(page, LOAD_IDENTITY);
  assert.match(page, /periods,/);
  assert.match(report, /export function buildSigmaComparisonPrintHtml/);
  assert.match(report, /Thiết lập báo cáo tổng hợp/);
  assert.match(report, /Kết quả theo mức QC/);
  assert.match(report, /Số liệu kỳ/);
  assert.match(report, /Thiết kế QC theo Westgard Sigma Rules/);
  assert.match(report, /Độ không đảm bảo đo \(MU\)/);
  assert.match(report, /Biểu đồ Sigma &amp; MDC/);
  assert.match(report, /rowspan="\$\{group\.rows\.length\}"/);
  assert.match(report, /td\.period\{text-align:center;font-weight:700;background:var\(--report-paper\)\}/);
  assert.match(report, /chartsSection\(periods\)/);
  assert.match(report, /@page\{size:A4 landscape/);
  assert.match(report, /reportHeader\(input,/);
  assert.match(report, /signatureBlock\(\)/);
});



// Kỳ giả lập đủ trường mà bản in đọc tới; không có `document` nên hai biểu
// đồ rơi về dòng "chưa có dữ liệu" thay vì ảnh.
function fakePeriod(period, sigmas, tea = 0.73) {
  return {
    period, tea, levels: sigmas.map((sigma, index) => ({
      level: index + 1, tea, cv: 0.3, biasEqa: 0.01, targetMean: 140, eqaRounds: [], mu: null, cvSource: 'manual',
      sigma: sigma == null ? null : { sigma, dpmo: 1000, yieldPercent: 99.9 }, qualityDesign: null,
    })),
  };
}
const IDENTITY = { labName: 'Phòng xét nghiệm', labDept: '', labAddress: '', logoData: '', form: { formCode: 'BM-SS-01', version: '1.0', effectiveDate: '' } };

test('TEa thiếu theo mức và Mean quy đổi dùng chung căn cứ giữa bảng, Excel và PDF', async () => {
  const { teaText } = await import('../renderer/lib/sigma-workflow.ts');
  const { buildSigmaComparisonPrintHtml, buildSigmaPeriodPrintHtml } = await import('../renderer/lib/sigma-print-report.ts');
  const period = fakePeriod('2026-11', [4, null], 2);
  assert.equal(teaText(period), 2);
  period.levels[0].teaConversion = { targetMean: 200, unit: 'mmol/L' };
  period.levels[1].tea = null;
  assert.equal(teaText(period), 'Thiếu theo mức');
  const input = { ...IDENTITY, title: 'Thử nghiệm', testName: 'Na', unit: '', instrumentName: '', teaSource: 'CLIA', teaCriterion: '' };
  for (const html of [buildSigmaPeriodPrintHtml({ ...input, period }), buildSigmaComparisonPrintHtml({ ...input, periods: [period] })]) {
    assert.match(html, /Thiếu theo mức/);
    assert.match(html, /200 mmol\/L/);
    assert.doesNotMatch(html, /—%|Tiêu chí TEa đã chốt/);
  }
  period.levels[0].tea = null;
  assert.equal(teaText(period), '—');
  period.levels[0].tea = 2; period.levels[1].tea = 3;
  assert.equal(teaText(period), 'Theo mức QC');
});

test('PDF Sigma in kèm TEa và nguồn lúc lưu kỳ, kể cả khi nguồn vận hành đã đổi', async () => {
  const { buildSigmaComparisonPrintHtml, buildSigmaPeriodPrintHtml } = await import('../renderer/lib/sigma-print-report.ts');
  const period = { ...fakePeriod('2026-11', [4, 5], 2.86), savedTea: { tea: 0.73, source: 'ricos' } };
  period.levels[0].teaSnapshot = 0.73;
  period.levels[1].teaSnapshot = 0.9;
  // Hồ sơ đời cũ chỉ lưu một TEa chung; kỳ tạo lúc chưa có TEa thì để trống, không bịa số.
  const shared = { ...fakePeriod('2026-10', [4], 2.86), savedTea: { tea: 1.5, source: 'clia' } };
  const none = { ...fakePeriod('2026-09', [4], 2.86), savedTea: { tea: null, source: 'lab' } };
  const input = { ...IDENTITY, title: 'Thử', testName: 'Na', unit: '', instrumentName: '', teaSource: 'CLIA', teaCriterion: '' };
  for (const html of [buildSigmaPeriodPrintHtml({ ...input, period }), buildSigmaComparisonPrintHtml({ ...input, periods: [period, shared, none] })]) {
    assert.match(html, /<th>TEa lúc lưu kỳ<\/th>/);
    assert.match(html, /<td>Mức 1<\/td><td>2,86%<\/td><td>0,73% · Ricos[^<]*<\/td>/);
    assert.match(html, /<td>Mức 2<\/td><td>2,86%<\/td><td>0,90% · Ricos[^<]*<\/td>/);
  }
  const all = buildSigmaComparisonPrintHtml({ ...input, periods: [period, shared, none] });
  assert.match(all, /<td>2,86%<\/td><td>1,50% · CLIA PT[^<]*<\/td>/);
  assert.match(all, /<td>2,86%<\/td><td>—<\/td>/);
});

const reportPeriod = fakePeriod('2026-11', [6.2, 5.4, 4.6, 3.4, 2.1, null]);
const gradeColors = [...SIGMA_GRADES, { ...SIGMA_NO_DATA, label: 'Chưa đủ dữ liệu' }];

function readable(ink, fill, where) {
  const ratio = contrastRatio(ink, fill);
  assert.ok(ratio >= 4.5, `${where} / ${ink} trên ${fill} chỉ đạt ${ratio.toFixed(2)}:1`);
}

test('PDF Sigma một kỳ và tổng hợp có đủ màu bậc và tương phản chữ từ 4,5:1', async () => {
  const { buildSigmaComparisonPrintHtml, buildSigmaPeriodPrintHtml } = await import('../renderer/lib/sigma-print-report.ts');
  const input = { ...IDENTITY, title: 'Kiểm tra màu', testName: 'Na', unit: '', instrumentName: '', teaSource: 'Ricos', teaCriterion: '' };
  const reports = [
    buildSigmaPeriodPrintHtml({ ...input, period: reportPeriod }),
    buildSigmaComparisonPrintHtml({ ...input, periods: [reportPeriod, fakePeriod('2026-12', [2, 5, 4, 6, 3, null])] }),
  ];
  for (const [index, html] of reports.entries()) {
    const cells = [...html.matchAll(/<td class="(?:lv-start )?grade" style="background:(#\w{6});color:(#\w{6})">([^<]*)/g)];
    assert.equal(cells.length, (index + 1) * 2 * gradeColors.length + SIGMA_GRADES.length);
    for (const [, fill, ink, text] of cells) readable(ink, fill, 'PDF ' + text);
    for (const { label, ink, fill } of gradeColors) {
      const labels = cells.filter(cell => cell[3].replace('Ước tính · ', '') === label);
      assert.equal(labels.length, index + 1 + Number(label !== 'Chưa đủ dữ liệu'), label);
      for (const cell of labels) assert.deepEqual(cell.slice(1, 3), ['#' + fill.slice(2), '#' + ink.slice(2)], label);
    }
  }
});

test('Excel Sigma đọc lại tệp thật, kiểm tra tương phản tiêu đề, từng ô và chú giải', async t => {
  const { default: ExcelJS } = await import('exceljs');
  const { exportSigmaReportXlsx } = await import('../renderer/lib/sigma-summary-export.ts');
  // Thu tệp ngay trước khi tải xuống. Phần vẽ canvas có kiểm thử riêng cho cả hai định dạng.
  let file;
  t.mock.method(URL, 'createObjectURL', blob => { file = blob; return 'blob:kiem-thu'; });
  const original = globalThis.document;
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  globalThis.document = {
    body: { appendChild() {} },
    createElement: tag => tag === 'canvas' ? { getContext: () => null } : { click() {}, remove() {} },
  };
  for (const mode of ['period', 'comparison']) {
    const saved = { ...reportPeriod, savedTea: { tea: 0.5, source: 'ricos' } };
    const other = fakePeriod('2026-12', [2, 5, 4, 6, 3, null]);
    other.savedTea = { tea: 0.7, source: 'clia' };
    other.levels.slice(0, 5).forEach((level, i) => { level.teaSnapshot = i + 0.25; });
    const periods = mode === 'period' ? [saved] : [saved, other];
    file = null;
    assert.equal(await exportSigmaReportXlsx({ test: { name: 'Na', unit: '' }, instrumentName: '', periods, mode }), null);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()));
    const sheet = workbook.worksheets[0], legend = periods.length + 5;
    assert.equal(sheet.getCell('A4').alignment.horizontal, 'center');
    assert.equal(sheet.getCell('A4').alignment.vertical, 'middle');
    assert.equal(sheet.getCell('D3').text, 'TEa lúc lưu kỳ (%)');
    assert.equal(sheet.getCell('D4').value, 0.5);
    assert.match(JSON.stringify(sheet.getCell('D4').note), /Ricos/);
    if (mode === 'comparison') {
      assert.equal(sheet.getCell('D5').value, 'Mức 1: 0,25\nMức 2: 1,25\nMức 3: 2,25\nMức 4: 3,25\nMức 5: 4,25\nMức 6: —');
      assert.ok(sheet.getRow(5).height >= 72, 'hàng đủ cao cho sáu mức');
    }
    for (const row of [1, 3, legend]) {
      const cell = sheet.getCell(row, 1);
      assert.equal(cell.fill.fgColor.argb, 'FF215968', cell.address);
      assert.equal(cell.font.color.argb, 'FFFFFFFF', cell.address);
    }
    for (const [i, grade] of gradeColors.entries()) {
      const cells = [sheet.getCell(4, 5 + i * 7), sheet.getCell(4, 6 + i * 7)];
      assert.equal(cells[1].text, (i < SIGMA_GRADES.length ? 'Ước tính · ' : '') + grade.label);
      if (i < SIGMA_GRADES.length) assert.match(JSON.stringify(cells[1].note), /Ước tính: CV nhập tay/);
      if (i < SIGMA_GRADES.length) cells.push(sheet.getCell(legend + i + 1, 1));
      for (const cell of cells) {
        assert.equal(cell.fill.fgColor.argb, grade.fill, cell.address);
        assert.equal(cell.font.color.argb, grade.ink, cell.address);
      }
    }
    sheet.eachRow(row => row.eachCell(cell => {
      if (cell.master !== cell || !cell.text) return;
      const fill = cell.fill?.fgColor?.argb ?? 'FFFFFFFF';
      readable('#' + cell.font.color.argb.slice(2), '#' + fill.slice(2), 'Excel ' + cell.address);
    }));
  }
});

test('PDF Sigma theo bố cục Excel: bảng tổng hợp tô bậc, giải thích bậc, phụ lục sau biểu đồ', async () => {
  const { buildSigmaComparisonPrintHtml, buildSigmaPeriodPrintHtml } = await import('../renderer/lib/sigma-print-report.ts');
  const html = buildSigmaComparisonPrintHtml({ ...IDENTITY, title: 'Tổng hợp', testName: 'Sodium (Na)', unit: 'mmol/L', instrumentName: 'EasyLyte', periods: [fakePeriod('2026-11', [2.14, 3.13])] });
  // Ô Sigma và Xếp loại tô cùng màu với bản Excel (`zone()`).
  assert.match(html, /style="background:#D9776B;color:#47140F">2,14<\/td><td class="grade" style="background:#D9776B;color:#47140F">Ước tính · Không đạt</);
  assert.match(html, /style="background:#F2C96D;color:#543B00">3,13</);
  assert.match(html, /<th colspan="7" class="lv-start">Mức 1<\/th><th colspan="7" class="lv-start">Mức 2<\/th>/);
  assert.match(html, /<td>11\/2026<\/td><td>0,73<\/td>/, 'cột Kỳ và TEa như Excel');
  // Số theo chuẩn Việt Nam: chấm hàng nghìn, phẩy thập phân (DPMO 1000 → "1.000").
  assert.match(html, /<td>1\.000<\/td><td>99,90<\/td>/);
  assert.doesNotMatch(html, /\d,\d{3}<\/td>/, 'không còn dấu phẩy hàng nghìn kiểu Mỹ');
  // Ba phụ lục cùng một cỡ chữ.
  assert.equal(html.match(/<table class="appx">/g)?.length, 3);
  assert.match(html, /Giải thích bậc Sigma[\s\S]*Đẳng cấp thế giới[\s\S]*Sigma ≥ 6[\s\S]*Không đạt[\s\S]*Sigma &lt; 3/);
  // Thứ tự: tổng hợp → biểu đồ → phụ lục.
  const order = ['Kết quả theo mức QC', 'Biểu đồ Sigma &amp; MDC', 'Phụ lục A. Số liệu kỳ', 'Phụ lục B.', 'Phụ lục C.'].map((label) => html.indexOf(label));
  assert.ok(order.every((index, i) => index > 0 && (i === 0 || index > order[i - 1])), order.join(','));
  // Tông xanh nhạt như PDF Westgard, không còn dải tiêu đề đậm chữ trắng.
  assert.match(html, /th\{background:var\(--report-table-head\);font-weight:700\}/);
  assert.doesNotMatch(html, /color:#fff;background:#31869b/);

  const single = buildSigmaPeriodPrintHtml({ ...IDENTITY, title: 'Kỳ', testName: 'Na', unit: '', instrumentName: '', teaSource: 'Ricos', teaCriterion: '', period: fakePeriod('2026-11', [null]) });
  assert.match(single, /class="grade" style="background:#F2F7F4;color:#506674">Chưa đủ dữ liệu</);
  assert.equal(single.match(/<table class="appx">/g)?.length, 3);
  assert.match(single, /<td>140<\/td>/, 'Mean mục tiêu không in số 0 thừa');
});

test('PDF Sigma tách bảng tổng hợp tối đa 2 mức để giữ cỡ chữ và số liệu dễ đọc', async () => {
  const { buildSigmaComparisonPrintHtml } = await import('../renderer/lib/sigma-print-report.ts');
  const html = buildSigmaComparisonPrintHtml({ ...IDENTITY, title: 'Tổng hợp', testName: 'X', unit: '', instrumentName: '', periods: [fakePeriod('2026-10', [4, 5, 6, 7])] });
  assert.equal(html.match(/<table class="sum">/g)?.length, 2);
  const three = buildSigmaComparisonPrintHtml({ ...IDENTITY, title: 'Tổng hợp', testName: 'X', unit: '', instrumentName: '', periods: [fakePeriod('2026-10', [4, 5, 6])] });
  assert.equal(three.match(/<table class="sum">/g)?.length, 2);
  assert.match(three, /<th colspan="7" class="lv-start">Mức 3<\/th>/);
});

test('phụ lục MU có U tại Mean kèm đơn vị và ghi % cho các thành phần tương đối', async () => {
  const { buildSigmaComparisonPrintHtml, buildSigmaPeriodPrintHtml } = await import('../renderer/lib/sigma-print-report.ts');
  const period = fakePeriod('2026-11', [4, 5]);
  const mu = { uRw: 1, uCref: 0.5, uBias: 0.6, uCal: 0, uc: 1.2, U: 2.4, ratio: 0.3, status: 'ok', missing: [], complete: true, absoluteU: 3.36 };
  period.levels[0].mu = mu;
  period.levels[1].mu = { ...mu, complete: false, missing: ['u(Cref)'] };
  const input = { ...IDENTITY, title: 'MU', testName: 'Na', unit: 'mmol/L', instrumentName: '', teaSource: 'CLIA', teaCriterion: '' };
  for (const html of [buildSigmaPeriodPrintHtml({ ...input, period }), buildSigmaComparisonPrintHtml({ ...input, periods: [period] })]) {
    const appendix = html.slice(html.indexOf('Phụ lục C.'));
    assert.match(appendix, /<th>u\(Rw\) \(%\)<\/th>.*<th>u_c \(%\)<\/th><th>U \(k=2\) \(%\)<\/th><th>U tại Mean<\/th><th>U \/ TEa<\/th>/);
    assert.match(appendix, /<td>2,4000<\/td><td>3,3600 mmol\/L<\/td>/);
    assert.equal(appendix.match(/mmol\/L/g).length, 1, 'mức thiếu thành phần không in U tại Mean');
  }
});
