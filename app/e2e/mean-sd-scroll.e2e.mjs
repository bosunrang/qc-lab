import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { checkColors } from './ui-roles.mjs';
import { ADMIN, bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';

test('Mean/SD: bảng giữ căn cột khi cuộn ngang, đồng bộ và lưu đúng giá trị từ các ô', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async () => {
      const lotIds = [];
      for (const level of [2, 3]) {
        const result = await window.qcApi.saveLot({ data: { lotNo: `E2E-${level}B`, level } });
        if (!result.ok) throw new Error(result.error.message);
        lotIds.push(result.data.id);
      }
      const group = await window.qcApi.saveLotGroup({ data: { name: 'Nhóm dự phòng', lotIds } });
      if (!group.ok) throw new Error(group.error.message);
    });
    await openPage(page, 'Cấu hình chung');
    await page.getByRole('navigation', { name: 'Danh mục cấu hình' }).getByRole('button', { name: /^Mean\/SD/ }).click();
    const table = page.locator('.target-table');
    const group = page.locator('#target-lot-group');
    await group.selectOption({ label: 'Nhóm lô E2E' });
    const levels = page.getByRole('group', { name: 'Chọn mức QC' });
    const summary = page.locator('.target-summary');
    await levels.getByRole('button', { name: 'Mức 1' }).click();
    await summary.getByText('1/1 đã gán').waitFor();
    assert.equal(await summary.locator('.tag').count(), 0);
    assert.doesNotMatch(await summary.innerText(), /Mức 1/);
    await levels.getByRole('button', { name: 'Mức 2' }).click();
    assert.equal(await summary.locator('.target-level-lot').innerText(), 'E2E-2A');
    await group.selectOption({ label: 'Nhóm dự phòng' });
    await summary.getByText('1 đang dùng lô khác').waitFor();
    assert.equal(await summary.locator('.target-level-lot').innerText(), 'E2E-2B');
    await levels.getByRole('button', { name: 'Mức 3' }).click();
    await summary.getByText('1 chưa gán lô').waitFor();
    await summary.getByText('1 thiếu Mean/SD').waitFor();
    assert.equal(await summary.locator('.tag').count(), 2);
    await group.selectOption({ label: 'Nhóm lô E2E' });
    await summary.getByText('E2E-1A').waitFor();
    assert.equal(await levels.getByRole('button', { pressed: true }).innerText(), 'Mức 1');
    await table.locator('.target-row').first().waitFor();
    await checkColors(page, '.target-level-toolbar .target-level-lot', { color: '--text-accent', 'font-weight': '--weight-bold' });
    await checkColors(page, '.target-linked-count', { color: '--text-tertiary' });
    for (const width of [1480, 1024, 820]) {
      await resizeAndWaitForLayout(page, width, 850);
      const compact = await page.locator('.target-matrix-panel').evaluate(panel => {
        const selector = panel.querySelector('.target-config-selector');
        const fields = [...selector.querySelectorAll('select')].map(el => el.getBoundingClientRect());
        const style = getComputedStyle(selector);
        const maxWidth = parseFloat(style.getPropertyValue('--config-selector-width'));
        const left = selector.getBoundingClientRect().left + parseFloat(style.paddingLeft);
        const right = selector.getBoundingClientRect().right - parseFloat(style.paddingRight);
        const lot = panel.querySelector('.target-summary').getBoundingClientRect();
        const buttons = panel.querySelector('.dayseg').getBoundingClientRect();
        const search = panel.querySelector('.target-level-toolbar .search-input').getBoundingClientRect();
        return fields.length === 2 && fields.every(field => field.width <= maxWidth + 1 && Math.abs(field.top - fields[0].top) < 1)
          && Math.abs(fields[0].left - left) < 1 && Math.abs(fields[1].left - fields[0].right - parseFloat(style.columnGap)) < 1
          && Math.abs(lot.left - left) < 1 && Math.abs(buttons.right - right) < 1
          && fields[0].bottom < lot.top && lot.right < search.left && lot.top < buttons.bottom && lot.bottom > buttons.top
          && search.right < buttons.left && Math.abs(search.height - fields[0].height) < 1
          && Math.abs(search.top - buttons.top) < 1 && Math.abs(search.bottom - buttons.bottom) < 1;
      });
      assert.ok(compact, `Hai ô chọn ở trên, mã lô, ô tìm kiếm và nút chọn mức thẳng hàng ở dưới tại ${width}px`);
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
    const search = page.getByRole('searchbox', { name: 'Tìm xét nghiệm' });
    await search.fill('không khớp');
    await page.getByText('Không tìm thấy xét nghiệm phù hợp').waitFor();
    await summary.getByText('1/1 đã gán').waitFor();
    await page.getByRole('button', { name: 'Bỏ chọn tất cả', exact: true }).click();
    await search.fill(' glucose ');
    assert.ok(await use.isChecked());
    assert.equal(await mean.inputValue(), '8');
    await search.clear();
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
