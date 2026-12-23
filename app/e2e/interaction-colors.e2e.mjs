import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest, selectSeededTest } from './helpers.mjs';
import { checkColors } from './ui-roles.mjs';

async function keyboardFocus(page, element) {
  await page.mouse.move(0, 0);
  await element.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  assert.ok(await element.evaluate(el => el.matches(':focus-visible')));
}

test('màu lấy nét trên thanh điều hướng và lịch ngoại kiểm, màu ô ngày bị khoá', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 960 });
    await bootstrapAndLogin(page);
    await seedOperationalTest(page);
    const nav = page.locator('.nav-toggle');
    await keyboardFocus(page, nav);
    await checkColors(page, '.nav-toggle:focus-visible', { 'outline-color': '--focus-ring-on-dark' });
    await nav.click();
    await keyboardFocus(page, nav);
    const collapsed = '.nav-collapsed .nav-toggle:focus-visible';
    await checkColors(page, collapsed, { 'outline-color': '--focus-ring', 'background-color': '--surface' });
    await nav.hover();
    await checkColors(page, collapsed + ':hover', { 'outline-color': '--focus-ring', 'background-color': '--accent-surface' });
    await nav.click();

    await openPage(page, 'Phân tích ngoại kiểm');
    await page.getByRole('group', { name: 'Chế độ xem ngoại kiểm' }).getByRole('button', { name: 'Lịch', exact: true }).click();
    const day = page.locator('.eqa-cal-day.is-selected');
    await keyboardFocus(page, day);
    await checkColors(page, '.eqa-cal-day.is-selected:focus-visible', {
      'outline-color': '--focus-ring', 'outline-offset': '--focus-ring-offset-selected',
    });
    assert.ok(await day.evaluate(el => {
      const style = getComputedStyle(el);
      return style.boxShadow.includes('inset') && -parseFloat(style.outlineOffset) > parseFloat(style.outlineWidth) + 1;
    }), 'vòng lấy nét phải chừa khoảng trống sau viền chọn 1px');

    await page.evaluate(async () => {
      const api = window.qcApi;
      const { data } = await api.getInventory();
      const result = await api.saveInventoryAdmin({
        requestId: 'test-color', revision: data.revision,
        draft: { kind: 'item', id: '', name: 'Vật tư kiểm thử', category: 'Chung', unit: 'Hộp',
          sourceCode: 'VT-01', active: true, trackLot: false, trackExpiry: false, decimals: 0 },
      });
      if (!result.ok) throw new Error(result.error.message);
    });
    await openPage(page, 'Kho vật tư & hoá chất');
    for (const name of ['Nhập xuất', 'Nhập kho']) await page.getByRole('button', { name, exact: true }).first().click();
    const expiry = page.locator('.stock-modal').getByLabel('Hạn dùng', { exact: true });
    assert.ok(await expiry.isDisabled());
    const icon = expiry.locator('..').locator('.datepick');
    const box = '.stock-modal .datebox:has(>input.date-text:disabled)';
    const muted = { color: '--text-disabled', 'background-color': '--surface-page', 'border-left-color': '--control-disabled-border' };
    await checkColors(page, box, { 'background-color': '--surface-page', 'border-top-color': '--control-disabled-border' });
    await checkColors(page, box + '>.datepick', muted);
    await icon.hover();
    await checkColors(page, box + '>.datepick:hover', muted);
    assert.equal(await icon.evaluate(el => getComputedStyle(el).cursor), 'not-allowed');
    await icon.click();
    assert.equal(await page.locator('.vn-date-picker:visible').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('kho giữ một thẻ chọn khi rê qua thẻ khác, vòng focus QC đổi theo token', async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await seedOperationalTest(page);
    await openPage(page, 'Kho vật tư & hoá chất');
    await page.getByRole('navigation', { name: 'Quản lý kho' }).getByRole('button', { name: 'Tồn kho' }).click();
    const cards = page.locator('.stock-summary>button[aria-pressed]');
    const selected = '.stock-summary>button[aria-pressed=true] .stat-card';
    await cards.first().waitFor();
    assert.equal(await cards.count(), 4);
    await page.mouse.move(0, 0);
    for (const [contrast, token] of [['more','--input-border-contrast'], ['no-preference','--gray-400']]) {
      await page.emulateMedia({contrast});
      await checkColors(page, '.stock-page .rcfg-toolbar :is(.search-input,select)', { 'border-top-color': token });
    }
    await checkColors(page, selected, { 'background-color': '--filter-selected-bg' });
    for (let i = 0; i < 4; i++) {
      await cards.nth(i).click();
      await checkColors(page, selected, { 'background-color': '--filter-selected-bg' });
      await cards.nth((i + 1) % 4).hover();
      assert.equal(await cards.nth(i).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator(selected).count(), 1);
      await checkColors(page, selected, { 'background-color': '--filter-selected-bg' });
      await checkColors(page, '.stock-summary>button:hover .stat-card', { 'background-color': '--filter-hover-bg' });
      assert.doesNotMatch(await page.locator(selected).evaluate(n => getComputedStyle(n).boxShadow), /inset/);
    }
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await page.addStyleTag({ content: ':root{--focus-ring-width:4px;--focus-ring-offset-inset:-5px;--focus-ring-offset:5px;}' });
    await page.keyboard.press('Tab');
    for (const selector of ['.tree .tnode', '.qc-sheet th.qc-level-head']) {
      const item = page.locator(selector).first();
      await item.focus();
      assert.deepEqual(await item.evaluate(n => [getComputedStyle(n).outlineWidth, getComputedStyle(n).outlineOffset]), ['4px', '-5px']);
    }
    assert.deepEqual(await page.evaluate(() => {
      const sample = document.createElement('input');
      sample.type = 'checkbox';
      sample.setAttribute('aria-invalid', 'true');
      document.body.append(sample);
      const style = getComputedStyle(sample);
      const values = [style.outlineWidth, style.outlineOffset];
      sample.remove();
      return values;
    }), ['4px', '5px']);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
