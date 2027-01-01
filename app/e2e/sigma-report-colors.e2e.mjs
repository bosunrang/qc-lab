import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { checkColors } from './ui-roles.mjs';
import { chartLevelColor } from '../renderer/lib/chart-colors.ts';
import { SIGMA_GRADES } from '../renderer/lib/sigma-scale.ts';
import { contrastRatio } from '../tests/helpers/design-tokens.mjs';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

// Kiểm tra cả bước in của Chromium. Nếu bỏ in nền, HTML vẫn có đủ màu
// nhưng các nhãn chữ trắng trên nền đậm sẽ biến mất trên giấy.
// Hai điểm có tung độ 50% trên trục Y 0–150%. Lấy mẫu hai bên tâm
// của điểm trùng (150%) và điểm nằm đúng biên phải (300%).
const probes = [[397, 234, 2], [403, 234, 1], [739, 234, 5], [745, 234, 5]];
const expectedColors = probes.map(([, , level]) => chartLevelColor(level).toLowerCase());

async function checkPrintedGrades(file, charts) {
  const task = getDocument({ data: new Uint8Array(await readFile(file)), useSystemFonts: true });
  try {
    const pdf = await task.promise;
    const seen = new Set(), printed = [];
    let notes = '';
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      notes += (await page.getTextContent()).items.map(item => item.str).join(' ');
      const { fnArray, argsArray } = await page.getOperatorList();
      const fills = new Set(), text = new Set(), stack = [];
      let color = '#000000';
      for (const [i, op] of fnArray.entries()) {
        if (op === OPS.paintImageXObject) {
          printed.push(argsArray[i].slice(1, 3));
          if (printed.length === charts.length) {
            const img = await new Promise(resolve => page.objs.get(argsArray[i][0], resolve));
            const channels = img.data.length / (img.width * img.height);
            assert.deepEqual(probes.map(([x, y]) => {
              const offset = (y * 4 * img.width + x * 4) * channels;
              return '#' + Buffer.from(img.data.subarray(offset, offset + 3)).toString('hex');
            }), expectedColors, 'PDF giữ đủ màu tại điểm trùng và cả hai nửa điểm ở biên');
          }
        }
        if (op === OPS.save) stack.push(color);
        if (op === OPS.restore) color = stack.pop();
        if (op === OPS.setFillRGBColor) color = argsArray[i][0];
        if (op === OPS.fill || (op === OPS.constructPath && argsArray[i][0] === OPS.fill)) fills.add(color);
        if (op === OPS.showText) text.add(color);
      }
      for (const grade of SIGMA_GRADES) {
        const ink = '#' + grade.ink.slice(2).toLowerCase(), fill = '#' + grade.fill.slice(2).toLowerCase();
        if (!fills.has(fill) || !text.has(ink)) continue;
        assert.ok(contrastRatio(ink, fill) >= 4.5, grade.label);
        seen.add(grade.label);
      }
    }
    assert.match(notes, /Điểm trùng\s*·\s*Mức 1, 2/);
    assert.match(notes, /Điểm gần nhau\s*·\s*Mức 1, 2/);
    assert.match(notes, /2,996/);
    assert.match(notes, /3,00/);
    assert.deepEqual(seen, new Set(SIGMA_GRADES.map(grade => grade.label)));
    assert.deepEqual(printed, charts, 'PDF phải in đủ ảnh của mọi nhóm kỳ và MDC ở cùng độ phân giải với Excel');
  } finally {
    await task.destroy();
  }
}

// Đọc lại sổ đã tải để kiểm tra vị trí ảnh và màu thực sự ghi vào ô.
async function readWorkbook(file, page) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(file);
  const sheet = book.worksheets[0], images = sheet.getImages();
  assert.ok(images.length > 2, '24 kỳ phải được tách thành nhiều nhóm');
  assert.equal(sheet.getCell('A27').master.address, 'A4');
  assert.equal(sheet.getCell('A4').alignment.horizontal, 'center', 'Tên xét nghiệm căn giữa ô gộp');
  assert.equal(sheet.getCell('A4').alignment.vertical, 'middle');
  assert.equal(sheet.getCell('B4').text, '01/2025');
  assert.equal(sheet.getCell('B27').text, '12/2026');
  assert.equal(sheet.getCell('AN4').value, -3.5);
  sheet.eachRow(row => row.eachCell(cell => {
    if (!cell.text || cell.master !== cell) return;
    const fg = '#' + cell.font.color.argb.slice(2);
    const bg = '#' + (cell.fill?.fgColor?.argb ?? 'FFFFFFFF').slice(2);
    assert.ok(contrastRatio(fg, bg) >= 4.5, cell.address);
  }));
  const notes = sheet.getColumn(1).values.join(' ');
  assert.match(notes, /Điểm trùng · Mức 1, 2/);
  assert.match(notes, /Điểm gần nhau · Mức 1, 2/);
  const low = sheet.getCell('E5'), at = sheet.getCell('L5');
  assert.ok(Math.abs(low.value - (10 - 3.26) / 2.25) < 1e-8);
  assert.equal(at.value, 3);
  assert.equal(low.numFmt, '0.000');
  assert.equal(at.numFmt, '0.00');
  assert.notEqual(low.fill.fgColor.argb, at.fill.fgColor.argb);
  const png = book.getImage(images.at(-1).imageId).buffer;
  const samples = await page.evaluate(async ({ src, probes }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(src), c => c.charCodeAt(0))], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return probes.map(([x, y]) => '#' + Array.from(ctx.getImageData(x * 4, y * 4, 1, 1).data.slice(0, 3), c => c.toString(16).padStart(2, '0')).join(''));
  }, { src: png.toString('base64'), probes });
  assert.deepEqual(samples, expectedColors, 'Excel giữ cả hai mức và không cắt điểm biên');
  let end = 0;
  return images.map(({ imageId, range }) => {
    const top = range.tl.row * sheet.properties.defaultRowHeight * 96 / 72;
    assert.ok(top > end, 'các ảnh trong Excel không được chồng lên nhau');
    end = top + range.ext.height;
    const png = book.getImage(imageId).buffer;
    return [png.readUInt32BE(16), png.readUInt32BE(20)];
  });
}

async function downloadWorkbook(app, page, excel) {
  await app.evaluate(({ session }, path) => {
    globalThis.sigmaDownload = new Promise(resolve => session.defaultSession.once('will-download', (_event, item) => {
      item.setSavePath(path);
      item.once('done', (_event, state) => resolve(state));
    }));
  }, excel);
  await page.getByRole('button', { name: 'Xuất báo cáo', exact: true }).click();
  await page.getByRole('button', { name: 'Excel tổng hợp các kỳ', exact: true }).click();
  assert.equal(await app.evaluate(() => globalThis.sigmaDownload), 'completed');
}

async function printComparison(app, page, output) {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, output);
  const printed = app.waitForEvent('window').then(win => win.waitForEvent('close'));
  await page.getByRole('button', { name: 'Xuất báo cáo', exact: true }).click();
  await page.getByRole('button', { name: 'PDF tổng hợp các kỳ', exact: true }).click();
  await printed;
}

test('Excel và PDF tổng hợp 24 kỳ, sáu mức QC có Sigma âm giữ đủ ảnh và màu năm bậc', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  const output = join(userDataDir, 'sigma-colors.pdf');
  try {
    await bootstrapAndLogin(page);
    const seed = await seedOperationalTest(page);
    await page.evaluate(async ({ testId }) => {
      const api = window.qcApi;
      function must(result) {
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      }
      for (const level of [3, 4, 5, 6]) {
        const lot = must(await api.saveLot({ data: { lotNo: 'E2E-' + level + 'A', level } }));
        must(await api.saveTestLevel({ testId, data: { level, mean: level * 10, sd: .5, qcLotId: lot.id } }));
      }
      must(await api.saveSigmaTeaConfig({ testId, expectedVersion: (await api.listTests()).find(row => row.id === testId).tea_version, source: 'eflm', tea: 10, eflmAnalyte: 'Glucose',
        eflmLookupDate: '2026-11-01', eflmRef: 'Nguồn kiểm thử giao diện' }));
      for (let month = 0; month < 24; month++) {
        const period = new Date(Date.UTC(2025, month, 1)).toISOString().slice(0, 7);
        const levels = [1.2, 1.7, 2, 2.8, 4, 1].map((cv, i) => ({ level: i + 1, cv, biasEqa: i === 5 ? 13.5 : 1 }));
        if (month === 1) {
          Object.assign(levels[0], { cv: 2.25, biasEqa: 3.26 });
          Object.assign(levels[1], { cv: 2.25, biasEqa: 3.25 });
        }
        if (month >= 22) {
          for (const i of [0, 1, 4]) Object.assign(levels[i], { cv: i === 4 ? 30 : 15, biasEqa: 5 });
        }
        must(await api.saveSigmaPeriod({ testId, period, teaSource: 'eflm', tea: 10, levels }));
      }
    }, seed);
    await openPage(page, 'Six Sigma & Sai số');
    await page.locator('.sg-mdc-point').first().waitFor();
    const table = page.locator('.sg-period-table');
    assert.equal(await table.locator('th[scope="colgroup"]').count(), 6);
    assert.equal(await table.locator('tbody tr').count(), 6);
    const scroll = page.locator('.sg-period-scroll');
    const position = await scroll.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const month = el.querySelector('td.sg-month');
      const inputs = el.querySelectorAll('tbody input.sg-number').length;
      el.scrollLeft = el.scrollWidth;
      const pinnedLeft = Math.abs(month.getBoundingClientRect().left - bounds.left) < 2;
      el.scrollLeft = 0;
      return { pinnedLeft, inputs };
    });
    assert.deepEqual(position, { pinnedLeft: true, inputs: 12 });
    const pages = page.getByRole('navigation', { name: 'Phân trang kỳ Sigma' });
    const footer = await pages.evaluate(el => {
      const panel = el.closest('.panel');
      const head = panel.querySelector('.sg-data-head').getBoundingClientRect();
      const table = panel.querySelector('.sg-period-scroll').getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return {
        fullWidth: rect.left === head.left && rect.right === head.right,
        atBottom: rect.bottom === panel.getBoundingClientRect().bottom - parseFloat(getComputedStyle(panel).borderBottomWidth),
        separated: rect.top > table.bottom,
      };
    });
    assert.deepEqual(footer, { fullWidth: true, atBottom: true, separated: true }, 'Thanh phân trang sát đáy khung và tách khỏi viền bảng');
    assert.equal(await pages.getByRole('status').innerText(), '1–6 / 24 kỳ');
    await pages.getByRole('button', { name: 'Trang sau' }).click();
    assert.equal(await pages.getByRole('status').innerText(), '7–12 / 24 kỳ');
    assert.equal(await table.locator('.is-selected .sg-pick-period').innerText(), '06/2026');
    assert.equal(await table.locator('.sg-pick-period').last().innerText(), '01/2026');
    await pages.getByRole('button', { name: 'Trang trước' }).click();
    assert.equal(await table.locator('.is-selected .sg-pick-period').innerText(), '12/2026');
    const monthFilter = page.getByLabel('Lọc lịch sử theo tháng', { exact: true });
    await monthFilter.selectOption('12');
    assert.deepEqual(await table.locator('.sg-pick-period').allTextContents(), ['12/2026', '12/2025']);
    assert.equal(await pages.count(), 0, 'Ẩn phân trang khi các kỳ đã lọc nằm gọn trong một trang');
    await monthFilter.selectOption('');
    await pages.waitFor();
    const setup = await page.locator('.sg-top-grid').boundingBox();
    const status = await page.locator('.sg-status-panel').boundingBox();
    const improvement = await page.locator('.sg-improvement-card').boundingBox();
    assert.equal(status.width, setup.width, 'Tình trạng dùng hết chiều rộng khi có sáu mức');
    assert.ok(improvement.y >= status.y + status.height && improvement.width === setup.width,
      'Khuyến nghị nằm dưới hai khung, không kéo dài khung thiết lập');
    const close = page.locator('.sg-mdc-point[aria-label="Mức 1, 2 · 2 kết quả"]');
    assert.equal(await close.count(), 2);
    await close.last().focus();
    await page.keyboard.press('Enter');
    const nearTip = page.locator('.sg-mdc-tip.is-pinned');
    assert.match(await nearTip.innerText(), /Sigma 2\.996/);
    assert.match(await nearTip.innerText(), /Sigma 3\.00/);
    await page.keyboard.press('Escape');
    await page.getByTitle('Nhập hoặc rà soát các vòng EQA/EQC cho mức 1', { exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Bias% cho Six Sigma' });
    await modal.waitFor();
    if (await modal.getByText('Chuyển sang nhập tay').isVisible()) await modal.getByText('Chuyển sang nhập tay').click();
    for (const [i, value] of ['110', '110.001', '111'].entries()) {
      if (await modal.locator('.sg-eqa-table tbody tr').count() <= i) await modal.locator('.sg-eqa-add').click();
      await modal.getByLabel('KQ PXN vòng ' + (i + 1)).fill(value);
      await modal.getByLabel('Target EQA vòng ' + (i + 1)).fill('100');
    }
    assert.deepEqual(await modal.locator('.sg-eqa-bias').allInnerTexts(), ['10.00%', '10.001%', '11.00%']);
    await checkColors(page, '.sg-eqa-bias', { color: '--text-primary' });
    await modal.getByText('Huỷ', { exact: true }).click();
    const shared = page.locator('.sg-mdc-point[aria-label="Mức 1, 2 · 4 kết quả"]');
    await shared.hover();
    const tip = page.locator('.sg-mdc-tip');
    assert.match(await tip.innerText(), /Mức 1, 2/);
    await shared.click();
    await checkColors(page, '.sg-mdc-point:focus', { 'outline-color': '--focus-ring' });
    for (const month of [11, 12]) for (const level of [1, 2]) {
      assert.ok((await tip.textContent()).includes(`Kỳ ${month}/2026 · Mức ${level}`));
    }
    await page.keyboard.press('Escape');
    await tip.waitFor({ state: 'hidden' });
    const boxes = await page.locator('svg:has(.sg-mdc-point) text').filter({ hasText: /^[2-6]σ$/ })
      .evaluateAll(nodes => nodes.map(n => { const { x, y, width, height } = n.getBBox(); return { x, y, width, height }; }));
    assert.equal(boxes.length, 5);
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, 'nhãn MDC không chồng nhau');
    }
    const excel = join(userDataDir, 'sigma-colors.xlsx');
    await downloadWorkbook(app, page, excel);
    const charts = await readWorkbook(excel, page);
    await printComparison(app, page, output);
    await checkPrintedGrades(output, charts);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Sigma đúng nửa bước, MU quanh 100% và ghi chú MDC trong bản in hai kỳ', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seed = await seedOperationalTest(page);
    await page.evaluate(async ({ testId }) => {
      const api = window.qcApi;
      const must = r => { if (!r.ok) throw new Error(r.error.message); return r.data; };
      for (const level of [3, 4, 5, 6]) {
        const lot = must(await api.saveLot({ data: { lotNo: 'E2E-' + level + 'A', level } }));
        must(await api.saveTestLevel({ testId, data: { level, mean: level * 10, sd: .5, qcLotId: lot.id } }));
      }
      must(await api.saveSigmaTeaConfig({ testId, expectedVersion: (await api.listTests()).find(row => row.id === testId).tea_version, source: 'eflm', tea: 20, eflmAnalyte: 'Glucose',
        eflmLookupDate: '2026-11-01', eflmRef: 'Nguồn kiểm thử giao diện' }));
      must(await api.saveSigmaPeriod({ testId, period: '2026-01', teaSource: 'eflm', tea: 20,
        levels: [4, 4, 3, 3, 3, 3].map((cv, i) => ({ level: i + 1, cv, biasEqa: [8.002, 8, 8.0015, 8, 2.01, 2][i] })) }));
      must(await api.saveSigmaPeriod({ testId, period: '2026-02', teaSource: 'eflm', tea: 20,
        levels: [9.999, 10, 10.001, 9.99, 10.01, 10.04].map((cv, i) => ({
          level: i + 1, cv, biasEqa: 0, ...(i < 5 ? { uCal: 0, uCref: 0 } : {}),
        })) }));
    }, seed);
    await openPage(page, 'Six Sigma & Sai số');
    const mu = page.locator('details:has(.sg-mu-summary-table)');
    await mu.locator('summary').click();
    const ratios = await mu.locator('tbody td:nth-child(10)').allInnerTexts();
    assert.deepEqual(ratios, ['99.99%', '100.0%', '100.01%', '99.9%', '100.1%', '—']);
    await checkColors(page, '.sg-mu-within', { color: '--success-text' });
    await checkColors(page, '.sg-mu-over', { color: '--danger-text' });
    for (const width of [1050, 1366, 1680]) {
      await page.setViewportSize({ width, height: 960 });
      const fits = await mu.locator('tbody tr').evaluateAll(rows => rows.every(row => {
        const cell = row.cells[10].getBoundingClientRect();
        const badge = row.cells[10].querySelector('.tag').getBoundingClientRect();
        return badge.left >= cell.left && badge.right <= cell.right;
      }));
      assert.ok(fits, 'nhãn MU nằm trong cột ở độ rộng ' + width);
    }
    await mu.getByText('Sửa MU', { exact: true }).last().click();
    await checkColors(page, '.sg-mu-incomplete', { color: '--warning-text' });
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const excel = join(userDataDir, 'sigma-half.xlsx'), output = join(userDataDir, 'sigma-half.pdf');
    await downloadWorkbook(app, page, excel);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(excel);
    const sheet = book.worksheets[0];
    for (const [address, value, format] of [['D4', 20, '0.00'], ['E4', 2.9995, '0.0000'], ['L4', 3, '0.00'], ['S4', 3.9995, '0.0000'], ['Z4', 4, '0.00']]) {
      assert.equal(sheet.getCell(address).value, value);
      assert.equal(sheet.getCell(address).numFmt, format);
    }
    await printComparison(app, page, output);
    const task = getDocument({ data: new Uint8Array(await readFile(output)), useSystemFonts: true });
    try {
      const pdf = await task.promise;
      let text = '', checked = false;
      for (let i = 1; i <= pdf.numPages; i++) {
        const printed = await pdf.getPage(i);
        const content = (await printed.getTextContent()).items.map(item => item.str).join(' ');
        text += content;
        if (content.includes('Biểu đồ quyết định phương pháp')) {
          assert.match(content, /Điểm gần nhau/);
          assert.ok((await printed.getOperatorList()).fnArray.includes(OPS.paintImageXObject));
          checked = true;
        }
      }
      assert.ok(checked);
      for (const value of ['TEa lúc lưu kỳ', '20,00% · EFLM', '2,9995', '3,9995', '99,99%', '100,0%', '100,01%']) assert.ok(text.includes(value), value);
    } finally { await task.destroy(); }
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
