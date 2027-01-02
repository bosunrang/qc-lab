// pdf.js phải chạy được trong luồng nền cùng nguồn của bản đóng gói.
// Bộ đọc báo cáo đã có kiểm thử trên dữ liệu thật ở
// `app/tests/eqa-pdf.test.mjs`; ca này chỉ chứng minh file PDF thật sự được
// pdf.js mở và trích chữ trên Electron: một PDF tối giản tự dựng có trang
// "THONG SO" nhưng thiếu σp, nên bộ đọc phải báo đúng mã thông số đọc được.
import { checkRoles, checkTableHeadingGap } from './ui-roles.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';
import { veqasPdf } from './veqas-pdf.mjs';

const RIQAS = JSON.parse(readFileSync(new URL('../tests/fixtures/riqas-mc-cycle23-sample7.json', import.meta.url), 'utf8'));

/** PDF 1 trang, chữ ASCII bằng phông Helvetica có sẵn, đúng bảng xref. */
function minimalPdf(lines) {
  const esc = (s) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const content = lines.map(([x, y, text]) => `BT /F1 10 Tf ${x} ${y} Td (${esc(text)}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => { const at = Buffer.byteLength(body); body += `${i + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

test('nhập báo cáo PDF: pdf.js mở file và trích chữ trong app đóng gói', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.getByRole('button', { name: 'Nhập báo cáo PDF' }).first().click();
    const modal = page.locator('.modal[role=dialog]', { hasText: 'Nhập báo cáo ngoại kiểm' });
    const isPdfWorker = worker => worker.url().includes('pdf.worker');
    assert.equal(page.workers().filter(isPdfWorker).length, 0);
    const workers = [];
    page.on('worker', worker => { if (isPdfWorker(worker)) workers.push(worker); });
    await modal.locator('#eqaFile').setInputFiles({
      name: 'VEQAS_TEST_01_01-01_10026_May thu.pdf', mimeType: 'application/pdf',
      buffer: minimalPdf([[27, 754, 'THONG SO:'], [84, 754, 'Glucose (GLUC) mmol/L'], [488, 754, 'Ma don vi: 10026'], [49, 639, 'Ket qua don vi:'], [230, 639, '15.240']]),
    });
    const alert = modal.locator('.alert.rej');
    await alert.waitFor();
    const text = await alert.innerText();
    assert.match(text, /GLUC/, `pdf.js phải trích được chữ của trang thông số: ${text}`);
    assert.doesNotMatch(text, /không đọc được tệp PDF/);
    assert.equal(workers.length, 1, 'chỉ mở luồng PDF khi chọn tệp');
    assert.equal(page.workers().filter(isPdfWorker).length, 0, 'trả tài nguyên khi đọc xong');
    assert.equal(await page.evaluate(() => !!globalThis.pdfjsWorker), false);
    assert.match(await modal.locator('.eqa-import-files tbody').innerText(), /Không nhập tệp này/);
    await modal.getByRole('button', { name: /^Bỏ tệp VEQAS_TEST/ }).click();
    await modal.locator('.eqa-import-files').waitFor({ state: 'hidden' });
    await modal.locator('#eqaFile').setInputFiles(veqasPdf());
    // Mẫu VEQAS có hai ô sửa trực tiếp. Kiểm tra phần chữ bên trong cả khi đang nhập.
    for (const [label, value] of [['Năm của đợt cho', '2026'], ['Mã mẫu cho', '08-01'], ['Mã mẫu cho', '888-888']]) {
      const input = modal.getByLabel(label);
      await input.fill(value);
      assert.equal(await input.inputValue(), value);
      assert(await input.evaluate(el => el.scrollWidth <= el.clientWidth), `Ô phải hiển thị trọn ${value} khi sửa`);
      await input.blur();
      assert(await input.evaluate(el => el.scrollWidth <= el.clientWidth), `Ô phải hiển thị trọn ${value} khi rời ô`);
    }
    // Lỗi một tệp không làm mất báo cáo khác hoặc đảo thứ tự người dùng chọn.
    await modal.locator('#eqaFile').setInputFiles([
      { name:'loi.pdf', mimeType:'application/pdf', buffer:Buffer.from('PDF loi') },
      { name:'RIQAS_C23_S7.pdf', mimeType:'application/pdf', buffer:riqasPdf(7) },
    ]);
    const results = modal.locator('.eqa-import-files tbody tr');
    await results.nth(1).waitFor();
    assert.match(await results.first().innerText(), /loi\.pdf[\s\S]*Có lỗi/);
    assert.match(await results.nth(1).innerText(), /RIQAS_C23_S7\.pdf[\s\S]*Đọc được/);
    assert.match(await modal.getByRole('alert').innerText(), /loi\.pdf: không đọc được tệp PDF\. Tệp có thể bị hỏng/);
    await modal.getByText('1 tệp thuộc 1 đợt', { exact: false }).waitFor();
    assert.equal(workers.length, 3, 'dùng chung một luồng cho cả lượt chọn mới');
    assert.equal(page.workers().filter(isPdfWorker).length, 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

/** PDF nhiều trang dựng lại từ lớp chữ của báo cáo RIQAS thật, đổi số sample. */
function riqasPdf(sample, unitCode = '231210.11') {
  const esc = (t) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (const page of RIQAS.pages) {
    const content = page.map((item) => {
      const value = item.str.replace('SAMPLE 7', `SAMPLE ${sample}`).replaceAll('231210.11', unitCode);
      return `BT /F1 9 Tf ${item.x} ${item.y} Td (${esc(value)}) Tj ET`;
    }).join('\n');
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${objects.length} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => { const at = Buffer.byteLength(body); body += `${i + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

test('nhập PDF chỉ hiện xét nghiệm đúng máy, phải sửa ánh xạ đã ngừng dùng và ánh xạ trùng', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const machine = must(await window.qcApi.saveInstrument({ data: { name: 'EasyLyte Plus' } }));
      const other = must(await window.qcApi.saveInstrument({ data: { name: 'EasyLyte Plus 2' } }));
      const old = { name: 'Clorua cũ', instrumentId: machine.id, unit: 'mmol/L' };
      const previous = must(await window.qcApi.saveTest({ data: old }));
      must(await window.qcApi.importEqaRound({ data: {
        source: 'pdf', round: { program: 'MONTHLY CLINICAL CHEMISTRY', programCode: 'MC', unitCode: '231210.11',
          provider: 'RIQAS - Randox Laboratories', year: 2026, round: 'CYCLE 23 SAMPLE 1' },
        rows: [{ code: 'Chloride', instrument: machine.name, instrumentId: machine.id, result: 105, assigned: 104, sigmaP: 2, zProvider: 0.5 }],
        mappings: [{ code: 'Chloride', instrument: machine.name, testId: previous.id }],
      } }));
      must(await window.qcApi.saveTest({ id: previous.id, data: { ...old, active: false } }));
      for (const name of ['Chloride', 'Potassium', 'Sodium']) {
        must(await window.qcApi.saveTest({ data: { name, instrumentId: machine.id, unit: 'mmol/L' } }));
      }
      const assay = must(await window.qcApi.saveTest({ data: { name: 'Chloride', instrumentId: other.id, unit: 'mmol/L' } }));
      must(await window.qcApi.importEqaRound({ data: {
        source: 'pdf', sourceName: 'may-2.pdf', round: { program: 'MONTHLY CLINICAL CHEMISTRY', programCode: 'MC', unitCode: '231210.11',
          provider: 'RIQAS - Randox Laboratories', year: 2026, round: 'CYCLE 23 SAMPLE 7', reportCode: 'MAY-2', reportDate: '2026-01-15' },
        rows: [{ code: 'Chloride', instrument: other.name, instrumentId: other.id, result: 105, assigned: 104, sigmaP: 2, zProvider: 0.5 }],
        mappings: [{ code: 'Chloride', instrument: other.name, testId: assay.id }],
      } }));
    });
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.locator('#eqa-scope-machine').selectOption({ label: 'EasyLyte Plus 2' });
    await page.locator('.eqa-scope-controls').getByRole('button', { name: 'Nhập báo cáo PDF', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Nhập báo cáo ngoại kiểm' });
    await modal.locator('#eqaFile').setInputFiles({ name: 'RIQAS_C23_S7.pdf', mimeType: 'application/pdf', buffer: riqasPdf(7) });
    await modal.getByRole('combobox', { name: 'Máy của PXN cho RIQAS_C23_S7.pdf' }).selectOption({ label: 'EasyLyte Plus' });
    await modal.getByRole('button', { name: 'Xem trước', exact: true }).click();
    const table = modal.getByRole('region', { name: 'Ánh xạ xét nghiệm', exact: true });
    const chloride = table.getByRole('combobox', { name: 'Xét nghiệm cho Chloride trên EasyLyte Plus', exact: true });
    const save = modal.getByRole('button', { name: 'Bổ sung vào đợt' });
    await modal.getByText('Đã ánh xạ 2/3', { exact: true }).waitFor({ timeout: 10_000 });
    assert.equal(await table.getByText('Cần chọn lại').count(), 1);
    assert.equal(await table.getByText('Từ lần trước', { exact: true }).count(), 0, 'không gắn nhãn thành công cho ánh xạ đã hết hiệu lực');
    assert.equal(await chloride.inputValue(), '', 'không thay ánh xạ cũ bằng gợi ý duy nhất khi chưa xác nhận');
    assert(await save.isDisabled());
    await chloride.click();
    const choices = table.getByRole('option');
    await choices.first().waitFor();
    assert.equal(await choices.count(), 3);
    assert.doesNotMatch((await choices.allTextContents()).join(' '), /Clorua cũ|EasyLyte Plus 2/);
    await choices.filter({ hasText: 'Potassium' }).click();
    await table.getByText('Trùng ánh xạ', { exact: true }).nth(1).waitFor({ timeout: 5000 });
    assert.equal(await table.getByText('Thủ công', { exact: true }).count(), 0, 'lỗi trùng ưu tiên hơn nguồn chọn');
    assert(await save.isDisabled());
    assert.equal(await modal.getByText('Đã ánh xạ 1/3', { exact: true }).count(), 1);
    await chloride.fill('Chloride');
    await choices.first().click();
    await modal.getByText('Đã ánh xạ 3/3', { exact: true }).waitFor({ timeout: 5000 });
    assert.equal(await table.getByText('Trùng ánh xạ').count(), 0);
    assert.equal(await table.getByText('Thủ công', { exact: true }).count(), 1);
    assert(await save.isEnabled());
    await save.click();
    await modal.waitFor({ state: 'hidden', timeout: 10_000 });
    await page.locator('.eqa-round-meta').getByText('EasyLyte Plus', { exact: true }).waitFor();
    assert.equal(await page.locator('.eqa-results-table tbody tr').count(), 3, 'mở đúng máy vừa nhập dù máy khác đang được lọc');
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await page.locator('.eqa-zmap').getByRole('button', { name: /Chloride · CYCLE 23 SAMPLE 7/ }).click();
    await page.locator('.eqa-inspector').getByText('MAY-2', { exact: true }).waitFor();
    await page.locator('.eqa-inspector').getByText('15/01/2026', { exact: true }).waitFor();
    assert.equal(await page.evaluate(async () => (await window.qcApi.listEqaRounds()).length), 2);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('hai PDF RIQAS cùng kỳ, cùng máy nhưng khác mã đơn vị phải chọn ánh xạ độc lập', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const machine = must(await window.qcApi.saveInstrument({ data: { name: 'EasyLyte Plus' } }));
      for (const name of ['Clorua', 'Potassium', 'Sodium']) {
        must(await window.qcApi.saveTest({ data: { name, instrumentId: machine.id, unit: 'mmol/L' } }));
      }
    });
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.locator('.eqa-scope-controls').getByRole('button', { name: 'Nhập báo cáo PDF', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Nhập báo cáo ngoại kiểm' });
    const units = ['231210.11', '231211.11'];
    const files = units.map(unit => ({ name: `RIQAS_${unit}.pdf`, mimeType: 'application/pdf', buffer: riqasPdf(7, unit) }));
    await modal.locator('#eqaFile').setInputFiles(files);
    for (const file of files) {
      await modal.getByRole('combobox', { name: `Máy của PXN cho ${file.name}` }).selectOption({ label: 'EasyLyte Plus' });
    }
    await modal.getByRole('button', { name: 'Kiểm tra 2 đợt', exact: true }).click();
    for (const file of files) {
      const row = modal.getByRole('row').filter({ hasText: file.name });
      await row.getByText('Cần xem trước', { exact: true }).waitFor({ timeout: 10_000 });
      await row.getByRole('button', { name: 'Xem trước', exact: true }).click();
      const mapping = modal.getByRole('region', { name: 'Ánh xạ xét nghiệm', exact: true });
      await modal.getByText('Đã ánh xạ 2/3', { exact: true }).waitFor({ timeout: 10_000 });
      assert.equal(await mapping.getByText('Từ lần trước', { exact: true }).count(), 0);
      await mapping.getByRole('combobox', { name: 'Xét nghiệm cho Chloride trên EasyLyte Plus' }).fill('Clorua');
      await mapping.getByRole('option').first().click();
      await modal.getByRole('button', { name: 'Ghi đợt ngoại kiểm', exact: true }).click();
      await row.getByText('Đã nhập', { exact: true }).waitFor();
    }
    await modal.getByRole('button', { name: 'Xong', exact: true }).click();
    const rounds = await page.evaluate(() => window.qcApi.listEqaRounds());
    assert.deepEqual(rounds.map(r => r.unit_code).sort(), units);
    assert.equal(new Set(rounds.map(r => r.program_id)).size, 2);
    assert.ok(rounds.every(r => r.version === 1 && r.round === 'CYCLE 23 SAMPLE 7'));
    const options = page.locator('#eqa-scope-program option');
    await options.nth(1).waitFor({ state: 'attached', timeout: 10_000 });
    assert.deepEqual((await options.allTextContents()).sort(), units.map(unit => `MC · ${unit} — MONTHLY CLINICAL CHEMISTRY`));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('nhập nhiều đợt một lần: ánh xạ ở đợt đầu, các đợt sau nhập hàng loạt', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const machine = must(await window.qcApi.saveInstrument({ data: { name: 'EasyLyte Plus' } }));
      for (const name of ['Clorua', 'Potassium', 'Sodium']) must(await window.qcApi.saveTest({ data: { name, instrumentId: machine.id, unit: 'mmol/L' } }));
      for (let i = 1; i <= 20; i++) must(await window.qcApi.saveTest({ data: { name: `Xét nghiệm bổ sung ${String(i).padStart(2, '0')}`, instrumentId: machine.id, unit: 'mmol/L' } }));
    });
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.locator('.eqa-scope-controls').getByRole('button', { name: 'Nhập báo cáo PDF', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Nhập báo cáo ngoại kiểm' });
    await modal.locator('#eqaFile').setInputFiles([1, 2, 3].map((n) => ({ name: `RIQAS_C23_S${n}.pdf`, mimeType: 'application/pdf', buffer: riqasPdf(n) })));
    await modal.getByText('3 tệp thuộc 3 đợt', { exact: false }).waitFor();
    const files = modal.getByRole('region', { name: 'Danh sách báo cáo PDF đã đọc', exact: true });
    const assertColumns = async () => {
      const layout = await files.evaluate(el => {
        const table = el.querySelector('table').getBoundingClientRect();
        const cells = [...el.querySelectorAll('tbody tr:first-child td')].map(cell => cell.getBoundingClientRect());
        const headersFit = [...el.querySelectorAll('th')].every(th => {
          const range = document.createRange(); range.selectNodeContents(th);
          const style = getComputedStyle(th), available = th.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return range.getClientRects().length === 1 && range.getBoundingClientRect().width <= available + 1;
        });
        return { count: cells.length, machine: cells[6].width, status: cells[7].width,
          headersFit,
          inside: cells.every(cell => cell.left >= table.left - 1 && cell.right <= table.right + 1),
          wrapperFits: el.getBoundingClientRect().right <= el.closest('.modal-b').getBoundingClientRect().right };
      });
      assert.equal(layout.count, 8);
      assert(layout.machine >= 175, 'ô chọn máy có đủ chiều rộng');
      assert(layout.status >= 85, 'trạng thái đọc tệp không bị mất');
      assert(layout.inside && layout.wrapperFits);
      assert(layout.headersFit, 'tiêu đề cả tám cột nằm trên một dòng và không bị cắt');
    };
    await assertColumns();
    assert(await files.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'bảng vừa khung ở kích thước modal đầy đủ');
    await modal.screenshot({ path: path.join(userDataDir, 'eqa-pdf-columns.png') });
    await page.setViewportSize({ width: 1024, height: 800 });
    await assertColumns();
    assert(await files.evaluate(el => el.scrollWidth > el.clientWidth), 'bảng cuộn ngang ở cửa sổ nhỏ');
    await files.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    assert(await files.getByText('Đọc được', { exact: true }).first().isVisible());
    await files.evaluate(el => { el.scrollLeft = 0; });
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const n of [1, 2, 3]) await modal.getByRole('combobox', { name: `Máy của PXN cho RIQAS_C23_S${n}.pdf` }).selectOption({ label: 'EasyLyte Plus' });
    await modal.getByRole('button', { name: 'Kiểm tra 3 đợt', exact: true }).click();
    // Lần đầu gặp mã thông số: cả ba đợt chờ ánh xạ; ánh xạ ở đợt đầu rồi ghi.
    await modal.getByText('Cần xem trước', { exact: true }).nth(2).waitFor();
    await modal.getByRole('button', { name: 'Xem trước', exact: true }).first().click();
    const mapping = modal.getByRole('region', { name: 'Ánh xạ xét nghiệm', exact: true });
    await modal.getByText('Đã ánh xạ 2/3', { exact: true }).waitFor({ timeout: 10_000 });
    assert.deepEqual(await mapping.locator('th').allTextContents(), ['Mã thông số', 'Máy', 'Vị trí PDF', 'Xét nghiệm trong danh mục', 'Trạng thái']);
    assert.equal(await modal.locator('table').count(), 1, 'không lặp lại các mã chưa chọn trong bảng lỗi riêng');
    assert.equal(await mapping.getByText('Đã ánh xạ', { exact: true }).count(), 2);
    assert.equal(await mapping.getByText('Tự động', { exact: true }).count(), 2);
    assert(await modal.getByRole('button', { name: 'Ghi đợt ngoại kiểm' }).isDisabled());
    await mapping.getByRole('button', { name: 'Cần xử lý (1)' }).click();
    assert.equal(await mapping.getByRole('combobox').count(), 1);
    assert.equal(await mapping.getByText('Chưa chọn', { exact: true }).count(), 1);
    assert.match(await mapping.locator('tbody').innerText(), /Chloride[\s\S]*Trang \d+/);
    await mapping.getByRole('combobox').fill('Clorua');
    await mapping.getByRole('option').first().click();
    await modal.getByText('Đã ánh xạ 3/3', { exact: true }).waitFor();
    await mapping.getByRole('button', { name: 'Xem tất cả', exact: true }).click();
    assert.equal(await mapping.getByText('Đã ánh xạ', { exact: true }).count(), 3);
    assert.equal(await mapping.getByText('Tự động', { exact: true }).count(), 2);
    assert.match(await mapping.getByRole('row').filter({ hasText: 'Chloride' }).innerText(), /Thủ công/);
    await modal.getByRole('button', { name: 'Thông tin báo cáo' }).click();
    assert(await modal.locator('dl').isVisible());
    await modal.getByRole('button', { name: 'Thu gọn thông tin' }).click();
    const summary = modal.getByRole('group', { name: 'Kết quả ngoại kiểm trên PDF' });
    assert.deepEqual(await summary.locator('.eqa-summary-label').allTextContents(), ['Tỷ lệ chấp nhận', 'Cảnh báo', 'Không chấp nhận']);
    assert.equal(await summary.getByRole('button').count(), 0, 'dải kết quả PDF chỉ hiển thị số liệu');
    assert.deepEqual(await summary.locator('.eqa-accept-bar i').evaluateAll(items => items.map(item => item.className)), ['is-ok', 'is-warn', 'is-rej']);
    await modal.screenshot({ path: path.join(userDataDir, 'eqa-import-preview.png') });
    await checkRoles(page, 'eqaImport');
    // Danh sách có thể mở lên trên ở hàng cuối. Cả hai mép đều phải nhận chuột.
    const picker = mapping.getByRole('combobox').last();
    const originalLabel = await picker.inputValue();
    for (const viewport of [{ width: 1280, height: 900 }, { width: 1024, height: 720 }]) {
      await page.setViewportSize(viewport);
      await checkTableHeadingGap(mapping.locator('.eqa-import-heading'));
      // Đo mép chữ vì khung tiêu đề có thể thẳng hàng nhưng chữ vẫn bị thụt vào.
      const offsets = await modal.locator('.eqa-import-block h3').evaluateAll(headings => headings.map(heading => {
        const text = document.createRange();
        text.selectNodeContents(heading);
        const content = heading.closest('.eqa-import-block').querySelector('.eqa-overview-summary, table');
        return { name: heading.textContent, offset: text.getBoundingClientRect().left - content.getBoundingClientRect().left };
      }));
      assert.equal(offsets.length, 2, 'có tiêu đề chương trình và ánh xạ');
      for (const { name, offset } of offsets) {
        assert(Math.abs(offset) <= 1, `${name} lệch lề trái ${offset}px ở cửa sổ ${viewport.width}px`);
      }
      const centered = await picker.evaluate(input => {
        const box = input.getBoundingClientRect(), cell = input.closest('td').getBoundingClientRect();
        return box.width <= 360 && Math.abs((box.left - cell.left) - (cell.right - box.right)) <= 1;
      });
      assert(centered, 'ô tìm xét nghiệm rộng tối đa 360px và nằm giữa cột ánh xạ');
      await picker.click();
      const menu = mapping.getByRole('listbox');
      await menu.waitFor();
      const unclipped = await menu.evaluate(el => {
        const box = el.getBoundingClientRect();
        const table = el.closest('table').getBoundingClientRect();
        const input = el.closest('.search-select').querySelector('input').getBoundingClientRect();
        const x = box.left + box.width / 2;
        const top = box.top + 8, bottom = box.bottom - 8;
        return {
          extendsTable: top < table.top || bottom > table.bottom,
          receivesPointer: [top, bottom].every(y => el.contains(document.elementFromPoint(x, y))),
          above: box.bottom <= input.top && box.top >= 0,
        };
      });
      assert(unclipped.above, 'ô ánh xạ sát đáy phải mở lên trên và không che ô nhập');
      assert(unclipped.extendsTable && unclipped.receivesPointer, 'danh sách nhận được chuột ở phần vượt khỏi bảng');
      await menu.hover();
      await page.mouse.wheel(0, 600);
      await page.waitForFunction(id => document.getElementById(id)?.scrollTop > 0, await menu.getAttribute('id'));
      const lastChoice = menu.getByRole('option').last();
      const lastLabel = await lastChoice.locator('span').innerText();
      await modal.screenshot({ path: path.join(userDataDir, `eqa-mapping-scroll-${viewport.width}.png`) });
      await lastChoice.click();
      assert.equal(await picker.inputValue(), lastLabel, 'chọn được xét nghiệm cuối sau khi cuộn');
      await picker.click();
      assert.equal(await picker.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length), true);
      await picker.locator('..').getByRole('button', { name: 'Xoá nội dung tìm kiếm xét nghiệm', exact: true }).click();
      assert.equal(await picker.inputValue(), '');
      await picker.press('Escape');
      assert.equal(await picker.inputValue(), lastLabel, 'xoá nội dung tìm rồi huỷ không mất ánh xạ đã chọn');
      await picker.fill(originalLabel);
      await mapping.getByRole('option').filter({ hasText: originalLabel }).first().click();
    }
    await modal.getByRole('button', { name: 'Ghi đợt ngoại kiểm', exact: true }).click({ timeout: 20_000 });
    // Quay về danh sách: hai đợt còn lại dùng ánh xạ vừa lưu nên đã sẵn sàng.
    await modal.getByRole('button', { name: 'Nhập 2 đợt sẵn sàng', exact: true }).waitFor();
    const backToMachine = modal.getByRole('button', { name: 'Quay lại chọn máy', exact: true });
    assert.equal(await backToMachine.isDisabled(), true);
    assert.match(await backToMachine.getAttribute('title'), /Đã ghi đợt/);
    await modal.getByRole('button', { name: 'Xem trước', exact: true }).first().click();
    await modal.getByText('Đã ánh xạ 3/3', { exact: true }).waitFor();
    assert.equal(await mapping.getByText('Từ lần trước', { exact: true }).count(), 3);
    assert.equal(await mapping.getByText('Tự động', { exact: true }).count(), 0);
    const backToRounds = modal.getByRole('button', { name: 'Quay lại danh sách đợt', exact: true });
    assert.equal(await backToRounds.getAttribute('title'), 'Quay lại danh sách đợt');
    await backToRounds.click();
    await modal.getByRole('button', { name: 'Nhập 2 đợt sẵn sàng', exact: true }).click();
    await modal.getByRole('button', { name: 'Xong', exact: true }).waitFor();
    assert.equal(await modal.getByText('Đã nhập', { exact: true }).count(), 3);
    const sources = await page.evaluate(async () => {
      const views = await Promise.all((await window.qcApi.listEqaRounds()).map((r) => window.qcApi.getEqaRound(r.id)));
      return views.flatMap((view) => view.decisions.filter((d) => d.type === 'import').flatMap((d) => JSON.parse(d.payload_json).sourceFiles || []));
    });
    assert.equal(sources.length, 3, 'mỗi báo cáo PDF giữ mã băm của đúng tệp gốc');
    for (const file of sources) {
      const sample = Number(file.fileName.match(/_S(\d+)\.pdf$/)[1]);
      assert.equal(file.sha256, createHash('sha256').update(riqasPdf(sample)).digest('hex'));
      assert.equal(file.creationDate, '', 'không tự đoán ngày tạo khi PDF không có siêu dữ liệu');
    }
    const rounds = await page.evaluate(() => window.qcApi.listEqaRounds());
    assert.deepEqual(rounds.map((r) => r.round).sort(), ['CYCLE 23 SAMPLE 1', 'CYCLE 23 SAMPLE 2', 'CYCLE 23 SAMPLE 3']);
    assert.deepEqual(errors, []);
    console.log(`Ảnh kiểm tra bảng nhập PDF: ${userDataDir}`);
  } finally {
    await app.close();
  }
});

