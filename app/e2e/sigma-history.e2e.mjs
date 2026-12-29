import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

async function checkMuLayout(budget) {
  const cells = budget.locator('tr > :last-child, tr input');
  assert.ok(await cells.evaluateAll(items => items.length > 0 && items.every(item => getComputedStyle(item).textAlign === 'center')),
    'Cột Giá trị và các ô nhập phải căn giữa');
  const layout = await budget.locator('.sg-mu-preview').evaluate(box => {
    const message = box.lastElementChild;
    const icon = message.querySelector('svg').getBoundingClientRect();
    const style = getComputedStyle(message);
    const lineTop = message.getBoundingClientRect().top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
    return {
      border: getComputedStyle(box).borderTopWidth,
      divider: style.borderTopWidth,
      iconOffset: icon.top + icon.height / 2 - (lineTop + parseFloat(style.lineHeight) / 2),
    };
  });
  assert.equal(layout.border, '1px');
  assert.equal(layout.divider, '1px');
  assert.ok(Math.abs(layout.iconOffset) < 1, 'Biểu tượng thông tin thẳng hàng với dòng chữ đầu tiên');
}

test('Sigma: lọc rỗng không thao tác nhầm kỳ và thêm kỳ mở đúng tháng vừa tạo', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const today = await page.evaluate(async id => {
      const { today } = await window.qcApi.getBusinessClock();
      const saved = await window.qcApi.saveSigmaPeriod({
        testId: id, period: today.slice(0, 4) + '-01', teaSource: 'lab',
        levels: [1, 2].map(level => ({ level, cv: 1, biasEqa: 0 })),
      });
      if (!saved.ok) throw new Error(saved.error.message);
      return today;
    }, testId);
    const year = today.slice(0, 4);
    await openPage(page, 'Six Sigma & Sai số');
    const filter = page.getByLabel('Lọc lịch sử theo kỳ', { exact: true });
    const detail = page.locator('.sg-period-workbench');
    await detail.waitFor();
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 1024, height: 768 });
    const selected = await detail.getAttribute('aria-label');
    await page.getByRole('button', { name: 'Ẩn lịch sử kỳ' }).click();
    assert.ok(await filter.isHidden());
    assert.ok(await detail.locator('.sg-level-matrix-wrap').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.getByRole('button', { name: 'Hiện lịch sử kỳ' }).click();
    assert.ok(await filter.isVisible());
    assert.equal(await detail.getAttribute('aria-label'), selected);
    if (viewport) await page.setViewportSize(viewport);
    assert.match(await page.locator('.sg-design-table tbody').textContent(), /Thiếu TEa/);
    const cv = page.getByLabel('CV IQC mức 1', { exact: true });
    await cv.focus();
    await cv.press('Control+a');
    await cv.press('-');
    await cv.blur();
    assert.equal(await cv.inputValue(), '1.00', 'Số gõ dở không được xoá CV');
    await page.locator('.sg-collapse-summary', { hasText: 'Độ không đảm bảo đo' }).click();
    const editMu = page.locator('.sg-mu-summary-table button').first();
    await editMu.click();
    const budget = page.locator('.sg-mu-budget');
    const ref = budget.locator('table #mu-ucref'), cal = budget.locator('table #mu-ucal');
    const results = budget.locator('.sg-mu-results strong');
    const apply = page.getByRole('button', { name: 'Áp dụng ngân sách MU' });
    await ref.press('-');
    await apply.click();
    assert.ok(await ref.evaluate(input => input.validity.badInput));
    assert.deepEqual(await results.allTextContents(), ['—', '—']);
    await page.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await editMu.click();
    assert.equal(await ref.inputValue(), '');
    assert.match(await budget.innerText(), /Thiếu u\(Cref\) và u\(cal\)/);
    await checkMuLayout(budget);
    await ref.fill('0.75');
    await cal.fill('0');
    assert.deepEqual(await results.allTextContents(), ['1.250%', '2.500%']);
    assert.equal(await budget.locator('.sg-mu-incomplete').count(), 0, 'Số 0 là kết quả đã đánh giá');
    await checkMuLayout(budget);
    const includeBias = budget.getByRole('checkbox');
    await includeBias.uncheck();
    assert.ok(await ref.isDisabled());
    assert.deepEqual(await results.allTextContents(), ['1.000%', '2.000%']);
    await includeBias.check();
    assert.equal(await ref.inputValue(), '0.75');
    await budget.getByRole('button', { name: 'Hướng dẫn nhập liệu' }).press('Enter');
    assert.ok(await budget.locator('#mu-help').isVisible());
    assert.equal(await budget.locator('#mu-help > li').count(), 4);
    const drawer = page.getByRole('dialog', { name: 'Ngân sách độ không đảm bảo đo (MU)' });
    for (const width of [1366, 600]) {
      await page.setViewportSize({ width, height: 580 });
      const layout = await drawer.evaluate(async box => {
        await Promise.allSettled(box.getAnimations().map(animation => animation.finished));
        const body = box.querySelector('.modal-b');
        body.scrollTop = body.scrollHeight;
        return {
          right: box.getBoundingClientRect().right === innerWidth,
          header: box.querySelector('.modal-h').getBoundingClientRect().top === 0,
          footer: box.querySelector('.modal-f').getBoundingClientRect().bottom === innerHeight,
          scrolled: body.scrollTop > 0,
          fits: body.scrollWidth <= body.clientWidth + 1,
        };
      });
      assert.deepEqual(layout, { right: true, header: true, footer: true, scrolled: true, fits: true }, `Khung MU ở chiều rộng ${width}px`);
    }
    if (viewport) await page.setViewportSize(viewport);
    await apply.click();
    await budget.waitFor({ state: 'hidden' });
    await editMu.click();
    assert.equal(await ref.inputValue(), '0.75');
    assert.equal(await cal.inputValue(), '0');
    await page.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await filter.selectOption('02');
    await page.getByRole('button', { name: 'Xoá bộ lọc' }).waitFor();
    assert.equal(await detail.count(), 0);
    assert.equal(await page.locator('#sgStatus, .sg-design-table, .sg-mu-summary-table').count(), 0);
    await page.getByRole('button', { name: 'Xoá bộ lọc' }).click();
    assert.match(await detail.getAttribute('aria-label'), new RegExp('01/' + year));

    await filter.selectOption('01');
    await page.getByRole('button', { name: '+ Thêm kỳ', exact: true }).click();
    const month = page.getByLabel('Tháng kỳ mới');
    assert.equal(await month.inputValue(), today.slice(5, 7));
    assert.equal(await page.getByLabel('Năm kỳ mới').inputValue(), year);
    await month.selectOption('03');
    await page.getByRole('button', { name: 'Thêm kỳ', exact: true }).click();
    await page.locator('.sg-period-workbench[aria-label*="03/"]').waitFor();
    assert.equal(await filter.inputValue(), '');
    assert.equal(await cv.inputValue(), '');
    const periods = await page.evaluate(id => window.qcApi.listSigmaPeriods(id), testId);
    assert.deepEqual(periods.map(p => p.period), [year + '-01', year + '-03']);
    assert.equal(periods[0].levels[0].cv, 1);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
