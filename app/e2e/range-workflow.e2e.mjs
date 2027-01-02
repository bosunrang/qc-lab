import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { ADMIN, bootstrapAndLogin, launchApp, openPage, seedOperationalTest, selectSeededTest } from './helpers.mjs';

test('Q07–Q08 · thống kê một điểm và bảo vệ dải PXN trên bảng Mean/SD', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const add = (from, to) => page.evaluate(async ({ from, to, testId }) => {
      for (let i = from; i <= to; i++) {
        const date = '2026-09-' + String(i).padStart(2, '0');
        const result = await window.qcApi.addPoint({ data: { testId, date, level: 1, runId: '1', val: i % 2 ? 5.05 : 4.95 } });
        if (!result.ok) throw new Error(result.error.message);
      }
    }, { from, to, testId });
    await add(1, 1);
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    const stats = page.locator('.range-summary-header small').filter({ hasText: 'N=1 ' });
    await stats.waitFor();
    assert.match(await stats.innerText(), /SD thực=—.*CV=—/);
    await add(2, 20);
    const applied = await page.evaluate(async testId => {
      const candidate = await window.qcApi.getRangeCandidate(testId, 1);
      return window.qcApi.applyLabRange({ data: { testId, level: 1, reason: 'Đối chiếu sau hai mươi ngày',
        expectedFingerprint: candidate.data.fingerprint, stabilityReviewed: true } });
    }, testId);
    assert.ok(applied.ok, JSON.stringify(applied.error));
    await openPage(page, 'Cấu hình chung');
    await page.locator('#config-label-targets').click();
    const row = page.locator('.target-row').filter({ hasText: 'Dải PXN' });
    await row.waitFor();
    assert.equal(await row.locator('input[inputmode=decimal]:disabled').count(), 4);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
import { checkColors, checkEntrySpacing, checkTableHeadingGap } from './ui-roles.mjs';

async function checkRangeDrawer(dialog, checkScroll = false) {
  const result = await dialog.evaluate(async (box, scroll) => {
    await Promise.allSettled(box.getAnimations().map(animation => animation.finished));
    const body = box.querySelector('.modal-b');
    const bounds = box.getBoundingClientRect();
    const before = body.scrollTop;
    if (scroll) body.scrollTop = body.scrollHeight;
    const metrics = {
      right: bounds.right === innerWidth,
      width: innerWidth >= 832 ? bounds.width === 800 : bounds.width <= innerWidth,
      header: box.querySelector('.modal-h').getBoundingClientRect().top === 0,
      footer: box.querySelector('.modal-f').getBoundingClientRect().bottom === innerHeight,
      scroll: !scroll || body.scrollTop > 0,
    };
    body.scrollTop = before;
    return metrics;
  }, checkScroll);
  assert.deepEqual(result, { right: true, width: true, header: true, footer: true, scroll: true });
}

test('dải QC: đối chiếu, chỉnh tay, xác thực và hoàn dải trên hồ sơ tạm', { timeout: 90_000 }, async () => {
  const { app, page, userDataDir, errors } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async id => {
      for (let i = 22; i > 0; i--) {
        const day = new Date();
        day.setDate(day.getDate() - i);
        const date = day.toLocaleDateString('sv-SE');
        const result = await window.qcApi.addPoint({ data: { testId: id, level: 1, date, runId: date,
          val: i === 22 ? 6 : i === 1 ? 5.45 : 5 + (i % 5 - 2) * 0.05 } });
        if (!result.ok) throw new Error(result.error.message);
      }
    }, testId);
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await page.locator('.range-band-action').click();
    const dialog = page.getByRole('dialog', { name: 'Thiết lập dải QC mới' });
    const toggle = dialog.locator('.range-toggle');
    const table = dialog.getByRole('table', { name: /So sánh dải kiểm soát/ });
    const selected = table.locator('tr.is-selected');
    await toggle.waitFor();
    await checkRangeDrawer(dialog);
    assert.equal(await dialog.locator('.modal-h .range-workflow-meta').count(), 0);
    const meta = dialog.locator('.modal-b .range-workflow-meta');
    assert.deepEqual(await meta.locator('b, span').allTextContents(), ['Glucose E2E', 'Mức 1', 'Lô E2E-1A', 'mmol/L']);
    const metaBox = await meta.boundingBox();
    assert.ok(metaBox.y + metaBox.height <= (await toggle.boundingBox()).y, 'Tên xét nghiệm nằm trên phần thống kê');
    assert.match(await toggle.innerText(), /21 kết quả · 21 ngày độc lập/);
    assert.match(await toggle.innerText(), /Đủ dữ liệu thống kê/);
    assert.equal(await dialog.locator('.modal-f [role=status]').count(), 0);
    assert.equal(await dialog.locator('.range-reason small').innerText(), 'Tối thiểu 10 ký tự');
    const checkComparison = async () => {
      const section = dialog.locator('.range-workflow-table-section');
      await checkTableHeadingGap(section.locator('.range-comparison-head'));
      assert.deepEqual(await selected.evaluate(row => [row, row.cells[0]].map(el => getComputedStyle(el).boxShadow)),
        ['none', 'none'], 'Hàng đang chọn chỉ dùng nền nhạt, không có vạch màu bên trái');
      assert.doesNotMatch(await section.innerText(), /Δ|so với dải đang dùng/i);
      const heading = await section.locator('h3').boundingBox();
      const choice = await section.getByRole('group', { name: 'Chọn cách áp dụng dải' }).boundingBox();
      const box = await table.boundingBox();
      assert.ok(Math.abs(heading.x - box.x) <= 1);
      if (box.width > 500) {
        assert.ok(Math.abs(choice.x + choice.width - box.x - box.width) <= 1);
        assert.ok(Math.abs(heading.y + heading.height / 2 - choice.y - choice.height / 2) <= 1);
      }
      assert.doesNotMatch(await selected.innerText(), /✓/);
      assert.match(await selected.locator('.sr-only').innerText(), /đang chọn/);
    };
    await checkComparison();
    assert.equal(await dialog.locator('.modal-b').evaluate(el => el.scrollHeight <= el.clientHeight), true);
    assert.match(await selected.innerText(), /Đề xuất/);
    assert.equal(await dialog.locator('.btn.teal').isDisabled(), true);
    await checkColors(page, '.range-comparison-table tr.is-selected', { 'background-color': '--table-row-selected-bg' });
    const checkSummary = async () => {
      await checkColors(page, '.range-toggle', { 'background-color': '--surface-section-header', 'border-top-color': '--surface-divider', color: '--text-primary' });
      assert.equal(await toggle.locator('svg').count(), 1, 'Khi đủ dữ liệu chỉ hiện mũi tên Chi tiết');
      assert.equal(await toggle.locator('svg:last-child').count(), 1);
    };
    assert.doesNotMatch(await dialog.locator('.modal-f').innerText(), /Cần xác thực lại/);
    await checkSummary();
    await checkColors(page, '.range-scale', { height: '--space-1-5' });
    assert.ok(await dialog.locator('#range-conditions').isHidden());
    await dialog.screenshot({ path: path.join(userDataDir, 'range-default.png') });
    await toggle.click();
    const details = page.getByRole('dialog', { name: 'Chi tiết dữ liệu thống kê' });
    const back = details.getByRole('button', { name: 'Quay lại so sánh' });
    await back.waitFor();
    await checkRangeDrawer(details);
    assert.ok(await back.evaluate(el => el === document.activeElement));
    assert.equal(await details.getByRole('button', { name: /Áp dụng dải/ }).count(), 0);
    assert.equal(await details.getByRole('table', { name: 'So sánh dải kiểm soát' }).count(), 0);
    const bodySize = await page.locator('body').evaluate(el => getComputedStyle(el).fontSize);
    const criteria = details.getByRole('table', { name: 'Điều kiện thống kê dải QC' });
    assert.deepEqual(await criteria.getByRole('columnheader').allTextContents(), ['Tiêu chí', 'Giá trị', 'Điều kiện']);
    assert.equal(await criteria.getByRole('rowheader').count(), 7);
    for (const selector of ['.range-criteria [role=rowheader]', '.range-criteria [role=cell]', '.range-checks p']) {
      assert.equal(await details.locator(selector).first().evaluate(el => getComputedStyle(el).fontSize), bodySize, selector);
    }
    await checkColors(page, '.range-checks', { 'background-color': '--surface' });
    await checkColors(page, '.range-checks p', { 'background-color': '--surface' });
    await checkColors(page, '.range-criteria-head', { 'background-color': '--table-head-bg' });
    await page.mouse.move(0, 0);
    await details.screenshot({ path: path.join(userDataDir, 'range-expanded.png') });
    assert.match(await criteria.innerText(), /Điểm thuộc lần chạy bị loại\s+1\s+Không tính/);
    assert.match(await criteria.innerText(), /Tổng số điểm của lô\s+22/);
    assert.match(await details.locator('.range-criteria-title').innerText(), /\d{2}\/\d{2}\/\d{4} – \d{2}\/\d{2}\/\d{4}/);
    await back.press('Enter');
    assert.ok(await toggle.evaluate(el => el === document.activeElement));
    await checkSummary();
    assert.ok(await dialog.locator('#range-conditions').isHidden());
    const manual = dialog.getByRole('button', { name: 'Chỉnh thủ công' });
    await manual.click();
    const mean = dialog.locator('#rangeManualMean'), sd = dialog.locator('#rangeManualSd');
    assert.equal((await mean.boundingBox()).y, (await sd.boundingBox()).y, 'Mean và SD chốt phải thẳng hàng');
    await mean.clear();
    assert.equal(await selected.locator('.range-scale').count(), 0);
    assert.equal(await selected.locator('[data-label="Mean"]').innerText(), '—');
    await mean.fill('0');
    assert.equal(await selected.locator('[data-label="CV (%)"]').innerText(), '—');
    await mean.fill('5');
    await sd.fill('0.1');
    assert.equal(await table.locator('tbody tr').count(), 3);
    assert.match(await selected.innerText(), /Chỉnh tay/);
    await checkComparison();
    assert.equal(await selected.locator('[data-label="Mean"]').innerText(), '5.00');
    assert.equal(await selected.locator('[data-label="SD"]').innerText(), '0.1000');
    assert.equal(await selected.locator('[data-label="CV (%)"]').innerText(), '2.00');
    assert.equal(await selected.locator('td:last-child').innerText(), '4.80 – 5.20');
    const widths = await table.locator('.range-scale>div').evaluateAll(els => els.map(el => el.getBoundingClientRect().width));
    assert.ok(Math.abs(widths[0] - widths[2] * 2) < 1, 'hai dải dùng chung thang đo');
    await sd.fill('0.5');
    await dialog.getByText(/SD chốt gấp/).waitFor();
    await dialog.locator('#rangeReasonInput').fill('Đối chiếu dải thủ công.');
    assert.equal(await dialog.locator('.range-pending').innerText(), 'Cần giải trình chênh lệch');
    assert.ok(await dialog.locator('.btn.teal').isDisabled());
    await dialog.locator('#rangeJustification').fill('Đã rà soát hồ sơ thẩm định.');
    assert.equal(await dialog.locator('.range-ready').innerText(), 'Có thể áp dụng');
    await sd.fill('0.6');
    assert.equal(await dialog.locator('#rangeJustification').inputValue(), '');
    await sd.fill('0');
    assert.equal(await selected.locator('.range-scale').count(), 0);
    await dialog.locator('textarea').fill('Thử nhập SD không hợp lệ.');
    assert.equal(await dialog.locator('.btn.teal').isDisabled(), true);
    await dialog.getByText('Kiểm tra Mean và SD', { exact: true }).waitFor();
    assert.equal(await page.locator('#reauth-password').count(), 0);
    await sd.fill('0.1');
    await dialog.getByRole('button', { name: 'Dải đề xuất', exact: true }).click();
    assert.equal(await table.locator('tbody tr').count(), 2);
    await manual.click();
    assert.equal(await sd.inputValue(), '0.1');
    await dialog.locator('textarea').fill(' 123456789 ');
    assert.equal(await dialog.locator('.modal-f [role=status]').count(), 0);
    assert.equal(await dialog.locator('.range-reason small').innerText(), 'Còn thiếu 1 ký tự');
    assert.equal(await dialog.locator('.btn.teal').isDisabled(), true);
    await dialog.locator('textarea').fill('Đối chiếu dữ liệu của lô đang vận hành.');
    await page.setViewportSize({ width: 1366, height: 1000 });
    await page.mouse.move(0, 0);
    await dialog.screenshot({ path: path.join(userDataDir, 'range-manual.png') });
    await page.setViewportSize({ width: 480, height: 800 });
    await checkRangeDrawer(dialog, true);
    await checkComparison();
    assert.ok(await dialog.locator('.modal-b').evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await selected.evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'nhóm chỉ số không chồng hàng');
    await dialog.screenshot({ path: path.join(userDataDir, 'range-narrow.png') });
    await toggle.click();
    assert.ok(await criteria.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await details.locator('.modal-b').evaluate(el => el.scrollWidth <= el.clientWidth));
    await back.click();
    assert.equal(await manual.getAttribute('aria-pressed'), 'true');
    assert.equal(await mean.inputValue(), '5');
    assert.equal(await sd.inputValue(), '0.1');
    assert.equal(await dialog.locator('#rangeReasonInput').inputValue(), 'Đối chiếu dữ liệu của lô đang vận hành.');
    await page.setViewportSize({ width: 1366, height: 768 });
    const authenticate = async () => {
      await page.fill('#reauth-password', ADMIN.password);
      await page.getByRole('button', { name: 'Xác thực', exact: true }).click();
    };
    await dialog.getByRole('button', { name: 'Áp dụng dải chỉnh tay' }).click();
    await authenticate();
    await dialog.waitFor({ state: 'hidden' });
    const read = () => page.evaluate(id => window.qcApi.getRangeCandidate(id, 1), testId);
    const applied = await read();
    assert.equal(applied.data.source, 'lab');
    assert.equal(applied.data.current.sd, 0.1);
    const restore = page.locator('.range-workflow-actions button');
    await restore.waitFor();
    await checkEntrySpacing(page);
    const noteBox = await page.locator('.range-band-note').boundingBox(), buttonBox = await restore.boundingBox();
    assert.ok(Math.abs(noteBox.x + noteBox.width - buttonBox.x - buttonBox.width) <= 0.5, 'Nút hoàn dải thẳng mép phải khối thông tin');
    await page.getByRole('button', { name: /Hoàn dải nhà sản xuất/ }).click();
    const revert = page.getByRole('dialog', { name: 'Hoàn dải QC nhà sản xuất' });
    await checkRangeDrawer(revert);
    await revert.locator('textarea').fill('Khôi phục dải gốc.');
    await revert.getByRole('button', { name: 'Hoàn dải', exact: true }).click();
    await authenticate();
    await revert.waitFor({ state: 'hidden' });
    assert.equal((await read()).data.current.sd, 0.2);
    await page.locator('.range-band-action').click();
    await dialog.locator('#rangeReasonInput').fill('Xác nhận trên dữ liệu cũ.');
    await dialog.locator('.btn.teal').click();
    await page.locator('#reauth-password').waitFor();
    const added = await page.evaluate(id => {
      const date = new Date().toLocaleDateString('sv-SE');
      return window.qcApi.addPoint({ data: { testId: id, level: 1, date, runId: date, val: 5.01 } });
    }, testId);
    assert.ok(added.ok, JSON.stringify(added));
    await authenticate();
    const reload = dialog.getByRole('button', { name: 'Tải lại dữ liệu' });
    await reload.waitFor();
    assert.equal((await read()).data.source, 'mfg');
    assert.match(await toggle.innerText(), /21 kết quả/);
    await reload.click();
    await dialog.getByText(/22 kết quả/).waitFor();
    assert.equal(await dialog.locator('#rangeReasonInput').inputValue(), '');
    assert.ok(await dialog.locator('.btn.teal').isDisabled());
    // Thêm một đoạn 7T vào trước lần chạy bị loại. Không thay đổi luật vận hành.
    await page.evaluate(async id => {
      for (let i = 29; i >= 23; i--) {
        const day = new Date();
        day.setDate(day.getDate() - i);
        const date = day.toLocaleDateString('sv-SE');
        const point = await window.qcApi.addPoint({ data: { testId: id, level: 1, date, runId: date, val: 5 + (26 - i) * 0.02 } });
        if (!point.ok) throw new Error(point.error.message);
      }
    }, testId);
    await reload.click();
    await dialog.getByText(/29 kết quả/).waitFor();
    await dialog.locator('#rangeReasonInput').fill('Đã xem hồ sơ của lô.');
    assert.match(await dialog.locator('.range-safety-gate').innerText(), /Xu hướng 7T: 1 ngày/);
    assert.equal(await dialog.locator('.range-pending').innerText(), 'Cần rà soát chuỗi QC');
    assert.ok(await dialog.locator('.btn.teal').isDisabled());
    await dialog.locator('#rangeReviewed').check();
    await checkColors(page, '#rangeReviewed', { 'accent-color': '--accent' });
    assert.equal(await dialog.locator('.range-ready').innerText(), 'Có thể áp dụng');
    await dialog.screenshot({ path: path.join(userDataDir, 'range-review.png') });
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
