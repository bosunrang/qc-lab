import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { ADMIN, bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

test('Mean/SD: bảng giữ căn cột khi cuộn ngang, đồng bộ và lưu đúng giá trị từ các ô', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await openPage(page, 'Cấu hình chung');
    await page.getByRole('navigation', { name: 'Danh mục cấu hình' }).getByRole('button', { name: /^Mean\/SD/ }).click();
    const table = page.locator('.target-table');
    await table.locator('.target-row').first().waitFor();
    for (const width of [1480, 1024, 820]) {
      await page.setViewportSize({ width, height: 850 });
      for (const fraction of [0, 0.5, 1]) {
        await table.evaluate((el, fraction) => { el.scrollLeft = (el.scrollWidth - el.clientWidth) * fraction; }, fraction);
        const layout = await table.evaluate(el => {
          const head = el.querySelector('.target-head');
          const row = el.querySelector('.target-row');
          const box = head.getBoundingClientRect();
          const cells = [...head.children].map(cell => cell.getBoundingClientRect());
          const data = [...row.children].map(cell => cell.getBoundingClientRect());
          return {
            coversAllColumns: cells.every(cell => cell.left >= box.left - 1 && cell.right <= box.right + 1),
            aligned: cells.every((cell, i) => Math.abs((cell.left + cell.right) / 2 - (data[i].left + data[i].right) / 2) <= 1),
            sameWidth: Math.abs(box.width - row.getBoundingClientRect().width) <= 1,
            background: getComputedStyle(head).backgroundColor,
          };
        });
        assert(layout.coversAllColumns, `nền tiêu đề phủ cả cột Trạng thái ở ${width}px, cuộn ${fraction}`);
        assert(layout.aligned && layout.sameWidth, 'tiêu đề và ô nhập thẳng cột');
        assert.notEqual(layout.background, 'rgba(0, 0, 0, 0)');
      }
      await page.screenshot({ path: path.join(userDataDir, `mean-sd-scroll-${width}.png`) });
    }

    const row = table.locator('.target-row').first();
    const use = row.getByRole('checkbox');
    const mean = row.getByRole('spinbutton', { name: /^Trung bình mục tiêu/ });
    const sd = row.getByRole('spinbutton', { name: /^Độ lệch chuẩn/ });
    const low = row.getByRole('spinbutton', { name: /^Giới hạn dưới/ });
    const high = row.getByRole('spinbutton', { name: /^Giới hạn trên/ });
    await page.getByRole('button', { name: 'Bỏ chọn tất cả', exact: true }).click();
    assert.equal(await use.isChecked(), false);
    for (const input of [mean, sd, low, high]) assert.equal(await input.isDisabled(), true);
    await page.getByRole('button', { name: 'Chọn tất cả', exact: true }).click();
    assert.equal(await use.isChecked(), true);
    for (const input of [mean, sd, low, high]) assert.equal(await input.isEnabled(), true);

    await mean.fill('8');
    await sd.fill('1');
    assert.equal(Number(await low.inputValue()), 6);
    assert.equal(Number(await high.inputValue()), 10);
    await high.fill('14');
    assert.equal(Number(await mean.inputValue()), 10);
    assert.equal(Number(await sd.inputValue()), 2);

    await page.getByRole('button', { name: 'Lưu Mean/SD mức này' }).click();
    await page.fill('#reauth-password', ADMIN.password);
    await page.getByRole('button', { name: 'Xác thực', exact: true }).click();
    await page.getByText('Đã lưu Mean/SD mức 1 cho 1 xét nghiệm.', { exact: true }).waitFor();
    const saved = await page.evaluate(async (id) => (await window.qcApi.listTestLevels(id)).find(level => level.level === 1), testId);
    assert.deepEqual([saved.mean, saved.sd, saved.low, saved.high], [10, 2, 6, 14]);

    assert.deepEqual(errors, []);
    console.log(`Ảnh kiểm tra Mean/SD: ${userDataDir}`);
  } finally {
    await app.close();
  }
});
