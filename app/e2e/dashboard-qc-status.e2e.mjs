import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, enterValue, launchApp, openPage, seedOperationalTest, todayIn } from './helpers.mjs';

test('Tổng quan tách trạng thái chưa cấu hình, chưa đánh giá và đạt Westgard', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Tổng quan');
    const hero = (name) => page.getByRole('heading', { level: 2, name, exact: true });
    await hero('Chưa cấu hình').waitFor();

    const seeded = await seedOperationalTest(page);
    await hero('Chưa đánh giá').waitFor();
    const row = page.getByRole('row').filter({ has: page.getByText(seeded.testName, { exact: true }) });
    await row.getByRole('cell', { name: 'Chưa đánh giá', exact: true }).waitFor();

    const passFilter = page.getByRole('button', { name: /^Đạt\s*\d+$/ });
    assert.equal(await passFilter.count(), 0);
    await page.getByRole('button', { name: /^Chưa QC\s*1$/ }).click();
    await row.getByRole('cell', { name: 'Chưa QC', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Tất cả\s*1$/ }).click();
    await row.waitFor();

    const list = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Danh sách xét nghiệm', exact: true }) });
    const search = list.getByRole('searchbox', { name: 'Tìm xét nghiệm', exact: true });
    const empty = list.getByRole('status').filter({ hasText: 'Không tìm thấy xét nghiệm phù hợp' });
    await search.fill('mã không có trong danh sách');
    await empty.getByText('Không tìm thấy xét nghiệm phù hợp', { exact: true }).waitFor();
    await list.getByRole('table').waitFor({ state: 'hidden' });
    assert.equal(await empty.locator('.empty-notice-compact').count(), 1, 'dùng trạng thái trống thu gọn chung');
    assert.equal(await empty.locator('svg').count(), 0, 'không có biểu tượng riêng cho trạng thái trống');
    assert.equal(await empty.evaluate((element) => {
      const filterBar = element.closest('.panel')?.querySelector('.dash-test-filterbar');
      return !!filterBar && !!(filterBar.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), true, 'thông báo nằm dưới bộ lọc trong cùng panel');
    await search.fill('');
    await list.getByRole('table').waitFor();
    await row.waitFor();
    await empty.waitFor({ state: 'hidden' });

    const today = await todayIn(page);
    await openPage(page, 'Nhập QC & Biểu đồ');
    await page.locator('.qc-sheet-title strong', { hasText: seeded.testName }).waitFor();
    for (const [level, value] of [[1, 5.1], [2, 15.2]]) {
      await enterValue(page, today, level, value);
      await page.locator('[data-toast-kind="ok"]', { hasText: `Mức ${level}` }).waitFor();
    }

    await openPage(page, 'Tổng quan');
    await hero('Đang trong kiểm soát').waitFor();
    await row.getByRole('cell', { name: 'Đủ hôm nay', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Đạt\s*1$/ }).click();
    await row.getByRole('cell', { name: 'Đạt', exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
