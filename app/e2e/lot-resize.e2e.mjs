import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';
import { checkColors } from './ui-roles.mjs';

test('Lô & Nhóm QC kéo được hai chiều, nhớ độ rộng và xếp dọc khi cửa sổ hẹp', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    const viewport = async width => {
      await page.setViewportSize({ width, height: 960 });
      // Thanh điều hướng đổi độ rộng theo cửa sổ trong lúc chuyển bố cục.
      // Đợi hiệu ứng kết thúc để đo đúng giới hạn cuối của thanh kéo.
      await page.locator('.app-shell').evaluate(shell =>
        Promise.allSettled(shell.getAnimations().map(animation => animation.finished)));
    };
    await bootstrapAndLogin(page);
    await viewport(1920);
    await seedOperationalTest(page);
    await openPage(page, 'Cấu hình chung');
    const tabs = page.locator('.config-shell-tabs');
    const lotsTab = tabs.getByRole('button', { name: /Lô & Nhóm QC/ });
    await lotsTab.click();
    const grid = page.locator('.lot-config-grid');
    const divider = grid.getByRole('separator', { name: 'Độ rộng bảng lô QC' });
    const list = grid.getByRole('region', { name: 'Lô QC', exact: true });
    const groups = grid.getByRole('region', { name: 'Nhóm lô QC', exact: true });
    await divider.waitFor();
    const initial = await list.boundingBox();
    const initialGroups = await groups.boundingBox();
    assert.ok(Math.abs(initial.width - 2 * initialGroups.width) < 1);

    async function drag(delta) {
      const { x, y, width, height } = await divider.boundingBox();
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(x + width / 2 + delta, y + height / 2, { steps: 5 });
      await page.mouse.up();
    }
    await drag(-120);
    assert.ok(Math.abs((await groups.boundingBox()).width - initialGroups.width - 120) < 1);
    await drag(60);
    assert.ok(Math.abs((await list.boundingBox()).width - initial.width + 60) < 1);
    await divider.press('ArrowRight');
    const saved = (await list.boundingBox()).width;
    assert.ok(Math.abs(saved - initial.width + 40) < 1);
    await tabs.getByRole('button', { name: /^Máy xét nghiệm/ }).click();
    await lotsTab.click();
    assert.equal((await list.boundingBox()).width, saved);

    await viewport(1366);
    assert.ok((await groups.boundingBox()).width >= 400);
    assert.ok(await grid.evaluate(el => el.scrollWidth <= el.clientWidth));
    await viewport(1280);
    await divider.waitFor({ state: 'hidden' });
    assert.ok((await groups.boundingBox()).y > (await list.boundingBox()).y);
    await viewport(1920);
    await divider.waitFor();
    assert.equal((await list.boundingBox()).width, saved);
    for (const key of ['Home', 'End']) {
      await divider.press(key);
      const limit = await divider.getAttribute(key === 'Home' ? 'aria-valuemin' : 'aria-valuemax');
      assert.equal(Math.round((await list.boundingBox()).width), Number(limit));
      assert.ok(await grid.locator('.lot-panel-head, .lot-row-actions, .lot-group-card, .lot-group-lots')
        .evaluateAll(rows => rows.every(row => row.scrollWidth <= row.clientWidth + 1)));
    }
    // Ở chiều rộng nhỏ nhất vẫn mở được menu và thấy rõ trạng thái sau khi dừng.
    const trigger = groups.getByRole('button', { name: 'Thao tác với nhóm lô Nhóm lô E2E' });
    await trigger.click();
    await groups.getByRole('button', { name: 'Dừng nhóm lô' }).click();
    await page.getByRole('dialog', { name: 'Dừng nhóm lô' }).getByRole('button', { name: 'Dừng nhóm lô' }).click();
    await groups.getByText('Đã dừng', { exact: true }).waitFor();
    await checkColors(page, '.lot-group-card > .tag', {
      color: '--danger-text', 'background-color': '--danger-surface', 'border-top-color': '--danger-border',
    });
    await trigger.click();
    await groups.getByRole('button', { name: 'Kích hoạt nhóm lô' }).waitFor();
    assert.equal(await groups.getByRole('button', { name: 'Dừng nhóm lô' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
