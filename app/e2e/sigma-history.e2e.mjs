import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';
import { checkColors } from './ui-roles.mjs';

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
    const filter = page.getByLabel('Lọc lịch sử theo tháng', { exact: true });
    const table = page.getByRole('table', { name: 'Số liệu Sigma theo kỳ' });
    await table.waitFor();
    assert.equal(await table.locator('tbody input').count(), 4);
    const actions = table.locator('.is-selected .sg-percent-field > input + button');
    assert.deepEqual(await actions.evaluateAll(buttons => buttons.map(b => b.getAttribute('aria-label'))),
      ['Nạp lô', 'Chi tiết', 'Nạp lô', 'Chi tiết']);
    assert.ok(await actions.evaluateAll(buttons => buttons.every(b =>
      b.title && b.querySelector('svg') && !b.textContent.trim() && b.offsetHeight === b.previousElementSibling.offsetHeight
    )), 'Mỗi biểu tượng nằm trong khung ô số, có chú thích và cao bằng phần nhập');
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 1024, height: 768 });
    assert.deepEqual(await table.locator('thead .sg-month, th[scope="colgroup"] .sg-level-name').allTextContents(), ['Kỳ', 'Mức 1', 'Mức 2']);
    assert.deepEqual(await table.locator('thead tr:last-child th').allTextContents(), ['CV%', 'Bias%', 'Sigma', 'CV%', 'Bias%', 'Sigma']);
    const sizes = await page.locator('.sg-period-scroll').evaluate(el => ({
      width: el.clientWidth, table: el.scrollWidth, cells: [...el.querySelectorAll('td')].map(cell => cell.offsetWidth),
    }));
    assert.ok(sizes.table <= sizes.width, JSON.stringify(sizes));
    const yearFilter = page.getByLabel('Lọc lịch sử theo năm', { exact: true });
    assert.ok(await filter.isVisible() && await yearFilter.isVisible(), 'Cả hai bộ lọc hiện ngay khi mở bảng');
    assert.deepEqual(await page.locator('.sg-period-history-filter option:checked').allTextContents(), ['Tất cả tháng', 'Tất cả năm']);
    const toolbar = await page.locator('.sg-data-head-actions').evaluate(el => {
      const controls = [...el.querySelectorAll('select, .more-actions-trigger')].map(control => control.getBoundingClientRect());
      return controls.map(rect => [rect.top - controls[0].top, rect.height]);
    });
    assert.deepEqual(toolbar, [[0, 36], [0, 36], [0, 36]], 'Tháng và năm thẳng hàng với nút tuỳ chọn');
    await yearFilter.selectOption(year);
    assert.equal(await yearFilter.inputValue(), year);
    if (viewport) await page.setViewportSize(viewport);
    assert.match(await page.locator('.sg-design-table tbody').textContent(), /Thiếu TEa/);
    assert.equal(await table.locator('.is-selected .sg-pick-period').innerText(), '01/' + year);
    const cv = page.getByLabel('CV IQC mức 1', { exact: true });
    const ring = { 'outline-color': '--focus-ring', 'outline-width': '--focus-ring-width', 'outline-offset': '--focus-ring-offset-inset' };
    for (const field of [cv, page.getByLabel('Bias EQA mức 1', { exact: true })]) {
      await field.click();
      await checkColors(page, '.sg-percent-field:has(input:focus-visible)', ring);
      assert.equal(await field.evaluate(el => getComputedStyle(el).outlineStyle), 'none', 'Không có viền vuông bên trong ô số');
      await field.press('Tab');
      await checkColors(page, '.sg-percent-action:focus-visible', ring);
      assert.equal(await field.evaluate(el => getComputedStyle(el.parentElement).outlineStyle), 'none', 'Khi Tab tới biểu tượng chỉ nút có viền');
    }
    await cv.focus();
    await cv.press('Control+a');
    await cv.press('-');
    await cv.blur();
    const draftError = page.locator('.sg-level-input-row .field-error');
    assert.equal(await draftError.innerText(), 'Số chưa hợp lệ, chưa lưu. Giá trị đã lưu: 1.00');
    assert.ok(await cv.evaluate(input => input.validity.customError && input.value === '-'), 'Ký tự gõ dở còn nguyên trong ô');
    await cv.focus();
    assert.ok(await cv.evaluate(input => input.validity.customError && input.value === '-'), 'Quay lại ô không bị thay bằng số cũ');
    // Lưu ô khác của cùng kỳ rồi mới sửa ô đang gõ dở: không được báo nhầm xung đột.
    const bias = page.getByLabel('Bias EQA mức 1', { exact: true });
    const savedLevel = () => page.evaluate(async ({ id, period }) => {
      const found = (await window.qcApi.listSigmaPeriods(id)).find(p => p.period === period);
      return [found.levels[0].cv, found.levels[0].biasEqa];
    }, { id: testId, period: year + '-01' });
    const enter = async (field, text, expected) => {
      await field.focus();
      await field.press('Control+a');
      await field.pressSequentially(text);
      await field.blur();
      for (let i = 0; i < 50 && JSON.stringify(await savedLevel()) !== JSON.stringify(expected); i++) await page.waitForTimeout(100);
      assert.deepEqual(await savedLevel(), expected);
    };
    const [, biasBefore] = await savedLevel();
    await enter(bias, '0.75', [1, 0.75]);
    assert.ok(await cv.evaluate(input => input.validity.customError && input.value === '-'), 'Lưu ô khác không xoá ký tự gõ dở');
    await enter(cv, '1.25', [1.25, 0.75]);
    assert.equal(await draftError.count(), 0);
    assert.equal(await page.locator('.sg-retry-draft').count(), 0);
    await enter(cv, '1.00', [1, 0.75]);
    await enter(bias, String(biasBefore), [1, biasBefore]);
    await page.locator('.sg-collapse-summary', { hasText: 'Độ không đảm bảo đo' }).click();
    const editMu = page.locator('.sg-mu-summary-table button').first();
    await editMu.click();
    const budget = page.locator('.sg-mu-budget');
    const ref = budget.locator('table #mu-ucref'), cal = budget.locator('table #mu-ucal');
    const results = budget.locator('.sg-mu-results strong');
    const apply = page.getByRole('button', { name: 'Áp dụng ngân sách MU' });
    await ref.press('-');
    await apply.click();
    assert.ok(await ref.evaluate(input => input.validity.customError && input.value === '-'));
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
    assert.ok(await filter.isVisible() && await yearFilter.isVisible(), 'Vẫn đổi được tháng, năm khi lọc không có kết quả');
    assert.equal(await page.locator('.sg-data-head .more-actions-trigger').count(), 0);
    assert.equal(await table.count(), 0);
    assert.equal(await page.locator('#sgStatus, .sg-design-table, .sg-mu-summary-table').count(), 0);
    await page.getByRole('button', { name: 'Xoá bộ lọc' }).click();
    assert.equal(await table.locator('.is-selected .sg-pick-period').innerText(), '01/' + year);

    await filter.selectOption('01');
    await page.getByRole('button', { name: '+ Thêm kỳ', exact: true }).click();
    const month = page.getByLabel('Tháng kỳ mới');
    assert.equal(await month.inputValue(), today.slice(5, 7));
    assert.equal(await page.getByLabel('Năm kỳ mới').inputValue(), year);
    await month.selectOption('03');
    await page.getByRole('button', { name: 'Thêm kỳ', exact: true }).click();
    await table.locator('.is-selected .sg-pick-period', { hasText: '03/' + year }).waitFor();
    assert.equal(await filter.inputValue(), '');
    assert.equal(await cv.inputValue(), '');
    await cv.fill('1.25');
    await table.getByRole('button', { name: 'Chọn kỳ 01/' + year }).click();
    await table.locator('.is-selected .sg-pick-period', { hasText: '01/' + year }).waitFor();
    assert.equal(await table.locator('tbody tr:not(.is-selected) input').count(), 0);
    assert.equal(await table.locator('tbody tr:not(.is-selected) td').nth(1).innerText(), '1.25');
    assert.equal(await table.locator('.is-selected .sg-pick-period').innerText(), '01/' + year);
    await page.getByRole('button', { name: 'Xuất báo cáo', exact: true }).click();
    assert.ok(await page.getByRole('button', { name: 'PDF kỳ 01/' + year }).isVisible());
    await page.keyboard.press('Escape');
    await table.getByRole('button', { name: 'Chọn kỳ 03/' + year }).click();
    assert.equal(await cv.inputValue(), '1.25');
    assert.equal(await table.getByLabel('CV IQC mức 2').inputValue(), '');
    const periods = await page.evaluate(id => window.qcApi.listSigmaPeriods(id), testId);
    assert.deepEqual(periods.map(p => p.period), [year + '-01', year + '-03']);
    assert.equal(periods[0].levels[0].cv, 1);
    // Gửi hai sự kiện trong cùng lượt để yêu cầu mở MU đến trước phản hồi lưu CV.
    await cv.fill('2.34');
    await cv.evaluate(field => {
      field.blur();
      document.querySelector('.sg-mu-summary-table button').click();
    });
    await budget.waitFor();
    assert.equal(await budget.locator('tbody tr:first-child td:last-child').innerText(), '2.340',
      'MU phải lấy mức vừa lưu, không dùng CV 1.25 của lần hiển thị trước');
    await page.getByRole('button', { name: 'Huỷ', exact: true }).click();
    assert.equal(await cv.inputValue(), '2.34');
    // Đổi tháng ngay khi rời ô, trước khi phản hồi lưu quay về từ máy chính.
    const changeMonthOnBlur = () => cv.evaluate(field => {
      field.blur();
      const month = document.querySelector('.sg-period-history-filter select');
      month.value = '01';
      month.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await cv.fill('-3');
    await changeMonthOnBlur();
    const alert = page.getByRole('alertdialog');
    assert.match(await alert.innerText(), /CV IQC phải là số dương/);
    await alert.getByRole('button', { name: 'Đã hiểu' }).click();
    await page.getByRole('button', { name: 'Nhập lại -3', exact: true }).click();
    assert.equal(await filter.inputValue(), '');
    assert.equal(await table.locator('.is-selected .sg-pick-period').innerText(), '03/' + year);
    assert.equal(await cv.inputValue(), '-3');
    await cv.fill('2.35');
    await changeMonthOnBlur();
    await table.locator('.is-selected .sg-pick-period', { hasText: '01/' + year }).waitFor();
    assert.equal(await filter.inputValue(), '01');
    assert.equal(Number(await cv.inputValue()), 1);
    await filter.selectOption('03');
    assert.equal(await cv.inputValue(), '2.35');
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
