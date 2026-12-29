import { openComparison } from './reagent-helpers.mjs';
import { checkColors, checkDeleteButton, checkPanelSpacing, checkRoles } from './ui-roles.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';

test('In PDF hoá chất đang chọn: đủ nội dung, hai biểu đồ và dữ liệu vừa nhập', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  const output = path.join(userDataDir, 'reagent-complete.pdf');
  try {
    await bootstrapAndLogin(page);
    const selectedId = await page.evaluate(async () => {
      const api = window.qcApi;
      const operator = await api.createUser({ data: { username: 'ktv_pdf', name: 'Nguyễn Văn Vừa Nhập', role: 'technician', password: 'mat-khau-e2e-2' } });
      if (!operator.ok) throw new Error(operator.error.message);
      const selected = await api.createReagentComparison({ data: { name: 'Glucose chọn in', unit: 'mmol/L' } });
      if (!selected.ok) throw new Error(selected.error.message);
      const id = selected.data.id;
      const metadata = await api.saveReagentMetadata({ id, expectedVersion: selected.data.edit_version, data: { lotOld: 'LO-CU-001', lotNew: 'LO-MOI-002', date: '2026-11-11',
        operator: 'Người thực hiện ban đầu', sampleType: 'Huyết thanh', biasTarget: 6, alpha: 0.05, coverageConfirmed: true } });
      if (!metadata.ok) throw new Error(metadata.error.message);
      const rows = Array.from({ length: 20 }, (_, i) => [String(10 + i * 5), String((10 + i * 5) * 1.01 + (i % 3) * 0.1)]);
      const saved = await api.saveReagentRows({ id, rows, expectedVersion: metadata.data.edit_version });
      if (!saved.ok) throw new Error(saved.error.message);
      const confirm = await api.saveReagentMetadata({ id, expectedVersion: saved.data.edit_version, data: { coverageConfirmed: true } });
      if (!confirm.ok) throw new Error(confirm.error.message);
      await api.createReagentComparison({ data: { name: 'Creatinine không chọn', unit: 'µmol/L' } });
      return id;
    });
    await openPage(page, 'So sánh hoá chất');
    await openComparison(page, selectedId);
    await page.locator('.rc-name').waitFor();
    await checkRoles(page, 'reagent');
    await checkPanelSpacing(page, ['.rc-info-grid', '.rc-pair-panel>.rc-pair-wrap',
      '.rc-stats-panel>.rc-stats-content', '.rc-crit-panel>.rc-criteria-content']);
    const boxes = await page.locator('.rc-chart-box').evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect()));
    assert.equal(boxes.length, 2);
    assert.equal(boxes[0].top, boxes[1].top);
    const gap = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--panel-stack-gap')));
    assert.equal(boxes[1].left - boxes[0].right, gap);
    const gridBottom = await page.locator('.rc-entry-grid').evaluate(el => el.getBoundingClientRect().bottom);
    assert.equal(boxes[0].top - gridBottom, gap);
    for (const [kind, token] of [['ideal', '--text-tertiary'], ['limit', '--chart-point-reject']]) {
      const selector = '.rc-chart-legend .' + kind;
      await page.locator(selector).first().waitFor();
      await checkColors(page, selector, { color: token });
      assert.match(await page.locator(selector).first().evaluate(el => getComputedStyle(el).backgroundImage), /repeating-linear-gradient/);
    }
    await checkColors(page, '.rc-stat-kpis .stat-card:nth-child(2) .stat-value', { color: '--accent-text' });
    await checkColors(page, '.rc-stat-kpis .stat-card:first-child .stat-value', { color: '--accent' });
    const pair = page.locator('.rc-pair-row').first(), old = pair.locator('input').first();
    await checkDeleteButton(page, '.rc-pair-row');
    const originalSize = await page.evaluate(() => [innerWidth, innerHeight]);
    for (const width of [1024, 1366]) {
      await resizeAndWaitForLayout(page, width, 768);
      assert.ok(await page.locator('.rc-pair-wrap').evaluate(wrap => {
        const right = wrap.getBoundingClientRect().right;
        const buttons = [...wrap.querySelectorAll('.rc-pair-row .row-action')];
        return buttons.length > 0 && wrap.scrollWidth === wrap.clientWidth
          && buttons.every(button => button.getBoundingClientRect().right < right);
      }), `nút xoá phải hiện trọn ở ${width}px`);
    }
    await resizeAndWaitForLayout(page, ...originalSize);
    const initial = await old.inputValue();
    for (const value of [initial, '11', '', initial]) {
      await old.fill(value);
      await pair.hover();
      await checkColors(page, '[data-rc-row="0"] .rc-calc + .rc-calc',
        { color: value ? '--accent-text' : '--text-tertiary' });
    }
    const bland = page.locator('.rc-chart-svg').last();
    const bias = bland.locator('text').filter({ hasText: /^Bias / });
    assert.equal(await bias.getAttribute('fill'), await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--warning-text').trim()));
    const points = await bland.locator('circle').evaluateAll(nodes => nodes.map(el => {
      const style = getComputedStyle(el);
      return Number(style.fillOpacity) * Number(style.opacity);
    }));
    assert.equal(points.length, 20);
    assert.ok(points.every(opacity => opacity === 1), 'điểm trên biểu đồ Bland–Altman giữ đủ độ đục');
    await app.evaluate(({ dialog }, outputPath) => {
      // Chỉ phiên kiểm thử dùng đường dẫn tạm, không mở hộp thoại lưu của người dùng.
      dialog.showSaveDialog = async (_, options) => {
        globalThis.__reagentName = options.defaultPath;
        return { canceled: false, filePath: outputPath };
      };
    }, output);
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const save = handlers.get('reagent:saveRows');
      handlers.set('reagent:saveRows', () => {
        handlers.set('reagent:saveRows', save);
        return { ok: false, error: { code: 'offline', message: 'Mất kết nối thử nghiệm' } };
      });
    });
    const first = page.getByLabel('Mẫu 1 – lô cũ', { exact: true });
    await first.fill('10.0');
    await first.blur();
    const retry = page.getByRole('button', { name: 'Thử lưu lại' });
    await retry.waitFor();
    assert.ok(await page.getByRole('button', { name: 'In PDF', exact: true }).isDisabled());
    assert.equal(await first.inputValue(), '10.0');
    await retry.click();
    await retry.waitFor({ state: 'detached' });
    assert.equal(await first.inputValue(), '10.0');
    await page.locator('.rc-edit-btn').click();
    await page.locator('.rc-editor summary').first().click();
    assert.equal(await page.locator('#rc-operator').inputValue(), 'Người thực hiện ban đầu');
    await page.locator('#rc-operator').selectOption({ label: 'Nguyễn Văn Vừa Nhập' });
    await page.locator('.rc-save-btn').click();
    await page.locator('.rc-editor').waitFor({ state: 'detached' });
    // Bấm in trực tiếp từ ô đang sửa để kiểm tra lần lưu do blur trước click.
    await first.fill('10.00');
    await page.getByRole('button', { name: 'In PDF', exact: true }).click();
    // Tên truy cập giữ nguyên trong lúc xuất. Chờ ghi tệp xong và nút mở lại.
    await page.locator('.rc-report-btn:enabled').waitFor();
    const bytes = await readFile(output);
    assert.equal(await app.evaluate(() => globalThis.__reagentName), 'So sánh hoá chất - Glucose chọn in - 11-11-2026.pdf');
    assert.ok(bytes.length > 10_000);
    const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
    const document = await task.promise;
    const texts = [];
    for (let number = 1; number <= document.numPages; number++) {
      const pdfPage = await document.getPage(number);
      texts.push((await pdfPage.getTextContent()).items.map((item) => item.str).join(' '));
    }
    const text = texts.join('\n');
    for (const expected of ['Glucose chọn in', 'LO-CU-001', 'LO-MOI-002', 'Nguyễn Văn Vừa Nhập', 'Huyết thanh', 'mmol/L',
      'Thông tin đánh giá', 'Dữ liệu đo bắt cặp', 'Kết quả thống kê', 'Phương sai', 'Passing-Bablok',
      'Tiêu chí chấp nhận', 'Kết luận:', 'Biểu đồ tương quan', 'Biểu đồ Bland-Altman', 'Bias', '1.96SD', 'PHÊ DUYỆT']) {
      assert.ok(text.includes(expected), expected);
    }
    assert.ok(!text.includes('Creatinine không chọn'));
    assert.ok(!text.includes('Người thực hiện ban đầu'));
    assert.equal(document.numPages, 3, '20 cặp: dữ liệu, thống kê/tiêu chí, rồi hai biểu đồ');
    assert.ok(texts[0].includes('Dữ liệu đo bắt cặp'));
    assert.ok(texts[1].includes('Kết quả thống kê'));
    assert.ok(texts[2].includes('Biểu đồ tương quan') && texts[2].includes('Biểu đồ Bland-Altman'));
    await task.destroy();
    assert.deepEqual(errors, []);
    if (process.env.QCLAB_REAGENT_PDF_QA_DIR) {
      await mkdir(process.env.QCLAB_REAGENT_PDF_QA_DIR, { recursive: true });
      await copyFile(output, path.join(process.env.QCLAB_REAGENT_PDF_QA_DIR, 'reagent-complete.pdf'));
    }
  } finally {
    await app.close();
  }
});

test('Bland–Altman · hiệu số cố định chỉ còn một nhãn trên biểu đồ và PDF thật', { timeout: 60_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const id = await page.evaluate(async () => {
      const api = window.qcApi;
      const created = await api.createReagentComparison({ data: { name: 'Glucose hiệu số cố định', unit: 'mmol/L' } });
      if (!created.ok) throw new Error(created.error.message);
      const id = created.data.id;
      const meta = await api.saveReagentMetadata({ id, expectedVersion: created.data.edit_version, data: { lotOld: 'CU', lotNew: 'MOI', date: '2026-11-11',
        operator: 'Kỹ thuật viên', sampleType: 'Huyết thanh', biasTarget: 6, alpha: 0.05, coverageConfirmed: true } });
      if (!meta.ok) throw new Error(meta.error.message);
      const rows = Array.from({ length: 20 }, (_, i) => [String(10 + i * 5), String(11 + i * 5)]);
      const saved = await api.saveReagentRows({ id, rows, expectedVersion: meta.data.edit_version });
      if (!saved.ok) throw new Error(saved.error.message);
      const confirm = await api.saveReagentMetadata({ id, expectedVersion: saved.data.edit_version, data: { coverageConfirmed: true } });
      if (!confirm.ok) throw new Error(confirm.error.message);
      return id;
    });
    await openPage(page, 'So sánh hoá chất');
    await openComparison(page, id);
    const label = page.locator('.rc-chart-svg [data-reference] text');
    await label.waitFor();
    assert.equal(await label.count(), 1);
    assert.ok(await label.evaluate(el => {
      const b = el.getBBox(), box = el.ownerSVGElement.viewBox.baseVal;
      return b.x + b.width <= box.width && b.y + b.height <= box.height;
    }));
    const output = path.join(userDataDir, 'bland-constant.pdf');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, output);
    const printed = app.waitForEvent('window').then(win => win.waitForEvent('close'));
    await page.getByRole('button', { name: 'In PDF', exact: true }).click();
    await printed;
    const task = getDocument({ data: new Uint8Array(await readFile(output)), useSystemFonts: true });
    try {
      const pdf = await task.promise;
      const chartPage = await pdf.getPage(3);
      const text = (await chartPage.getTextContent()).items.map(i => i.str).join(' ');
      assert.equal(text.match(/Bias = hai giới hạn/g)?.length, 1);
      assert.match(text, /Bias = hai giới hạn\s+-1/);
      assert.match(text, /1\.96SD/);
    } finally {
      await task.destroy();
    }
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
