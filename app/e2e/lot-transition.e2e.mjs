import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';

test('Hồ sơ chuyển lô tìm đúng số lô và giữ Mean/SD theo cặp lô khi lọc', { timeout: 100_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    console.log('Ảnh kiểm tra', userDataDir);
    await bootstrapAndLogin(page);
    const seed = await seedOperationalTest(page);
    await page.evaluate(async ({ instrumentId, testId }) => {
      const api = window.qcApi;
      const must = result => {
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      };
      const [panel] = await api.listPanels();
      const old = (await api.listLots()).find(lot => lot.lot_no === 'E2E-1A');
      for (const lotNo of ['DEMO-1-20', 'DEMO-2-1', 'DEMO-1-2']) must(await api.saveLot({ data: { lotNo, level: 1 } }));
      const testIds = [testId];
      for (const name of ['Alanine aminotransferase (ALT)', 'Aspartate aminotransferase (AST)', 'GGT', 'LDH', 'ALP']) {
        const assay = must(await api.saveTest({ data: { name, instrumentId, unit: 'U/L' } }));
        testIds.push(assay.id);
        must(await api.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 24, sd: 2, qcLotId: old.id } }));
      }
      must(await api.savePanel({ id: panel.id, data: { name: panel.name, instrumentId, testIds } }));
    }, seed);
    await openPage(page, 'Cấu hình chung');
    await page.locator('.config-shell-tabs').getByRole('button', { name: /^Chuyển tiếp lô/ }).click();
    await page.getByRole('button', { name: /Thêm hồ sơ chuyển lô/ }).click();
    const modal = page.locator('.lot-trans-modal');
    const old = modal.getByRole('combobox', { name: 'Lô cũ' });
    const next = modal.getByRole('combobox', { name: 'Lô mới' });
    const save = modal.locator('button[type=submit]');
    const choose = async (input, code) => {
      await input.click();
      await input.fill(code.toLowerCase());
      await input.press('Enter');
      assert.equal(await input.inputValue(), code + ' · Mức 1');
    };
    await resizeAndWaitForLayout(page, 1366, 768);
    assert.ok(await next.isDisabled());
    await choose(old, 'E2E-1A');
    await next.click();
    const options = modal.getByRole('listbox').getByRole('option');
    assert.deepEqual((await options.allTextContents()).sort(), ['DEMO-1-2 · Mức 1', 'DEMO-1-20 · Mức 1', 'DEMO-2-1 · Mức 1']);
    await next.press('Escape');
    await choose(next, 'DEMO-1-2');
    const glucose = modal.locator('.target-row').filter({ hasText: seed.testName });
    const number = field => glucose.locator(`[data-target-field="${field}"]`);
    await glucose.waitFor();
    assert.match(await glucose.locator('.lot-trans-reference').innerText(), /5(\.0+)? ± 0\.20*/);
    assert.equal(await number('mean').inputValue(), '');
    await number('mean').fill('-1.2');
    await number('sd').fill('0.15');
    await modal.getByText('Đã nhập 1/6 xét nghiệm').waitFor();
    for (const [width, height] of [[1440, 900], [1366, 768], [1024, 720], [720, 640]]) {
      await resizeAndWaitForLayout(page, width, height);
      const bounds = await save.boundingBox();
      assert.ok(bounds && bounds.y + bounds.height <= height);
      assert.ok(await modal.locator('.modal-b').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await modal.screenshot({ path: path.join(userDataDir, 'transition-' + width + '.png') });
    }
    await next.click();
    await next.fill('không khớp');
    await next.press('Enter');
    assert.equal(await next.getAttribute('aria-expanded'), 'true');
    await next.press('Escape');
    assert.equal(await next.inputValue(), 'DEMO-1-2 · Mức 1');
    await modal.locator('#transition-status').selectOption('accepted');
    await modal.getByRole('searchbox').fill('Glucose');
    await save.click();
    await modal.getByText('Nhập Mean và SD cho lô mới trước khi chấp nhận.').waitFor();
    assert.equal(await modal.getByRole('searchbox').inputValue(), '');
    await modal.locator('#transition-status').selectOption('planned');
    await modal.getByRole('searchbox').fill('ALT');
    assert.ok(await glucose.isHidden());
    await save.click();
    await modal.waitFor({ state: 'hidden' });
    const [record] = await page.evaluate(() => window.qcApi.listLotTransitions());
    const criteria = JSON.parse(record.criteria_json);
    assert.equal(criteria.length, 1);
    assert.equal(criteria[0].testId, seed.testId);
    assert.equal(criteria[0].mean, -1.2);
    assert.equal(criteria[0].sd, 0.15);
    await page.getByRole('button', { name: /Sửa hồ sơ chuyển lô/ }).click();
    assert.equal(Number(await number('mean').inputValue()), -1.2);
    await choose(next, 'DEMO-2-1');
    assert.equal(await number('mean').inputValue(), '');
    await modal.getByLabel('Giới hạn', { exact: true }).check();
    await number('low').fill('3');
    await number('high').fill('3.004');
    assert.equal(Number(await number('sd').inputValue()), 0.001);
    await number('high').fill('7');
    assert.equal(Number(await number('mean').inputValue()), 5);
    assert.equal(Number(await number('sd').inputValue()), 1);
    await choose(old, 'DEMO-1-2');
    assert.equal(await next.inputValue(), '');
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
