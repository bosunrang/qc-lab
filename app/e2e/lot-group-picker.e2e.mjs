import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';

test('Nhóm lô QC: ba cột, tên tự động theo thứ tự chọn và giữ tên tự đặt khi sửa', { timeout: 100_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const rows = [
        ['1101', 1, '2026-12-31'], ['1102', 2, '2026-12-24'],
        ['2121', 1, '2027-02-27'], ['2122', 2, '2027-01-30'],
      ];
      for (const level of [1, 2, 3]) {
        for (let i = 1; i <= (level === 3 ? 3 : 4); i++) rows.push([`DEMO-${i}-${level}`, level, '2027-03-21']);
      }
      for (const [lotNo, level, exp] of rows) {
        const result = await window.qcApi.saveLot({ data: { lotNo, level, exp } });
        if (!result.ok) throw new Error(result.error.message);
      }
    });
    await openPage(page, 'Cấu hình chung');
    await page.locator('#config-label-lots').click();
    await page.getByRole('button', { name: /Thêm nhóm lô/ }).click();
    const modal = page.locator('.rcfg-group-modal');
    const name = modal.getByRole('textbox', { name: 'Tên nhóm lô' });
    const search = modal.getByRole('textbox', { name: 'Tìm theo số lô' });
    const pick = code => modal.getByRole('checkbox', { name: new RegExp(code) });
    await modal.getByText('Đã chọn 0 lô').waitFor();
    assert.equal(await modal.getByRole('checkbox').count(), 15);
    assert.equal(await modal.locator('.lot-level-col small').first().innerText(), '31/12/2026');
    await search.fill('  demo-1-  ');
    assert.equal(await modal.getByRole('checkbox').count(), 3);
    await search.press('Enter');
    assert.equal(await modal.getByRole('alert').count(), 0);
    await pick('DEMO-1-1').check();
    await search.fill('1102');
    assert.equal(await modal.getByRole('checkbox').count(), 1);
    assert.equal(await modal.locator('.lot-level-col').count(), 3);
    assert.equal(await modal.getByText('Không có lô phù hợp').count(), 2);
    await modal.getByText('Đã chọn 1 lô').waitFor();
    await search.press('Escape');
    assert.equal(await search.inputValue(), '');
    assert.ok(await pick('DEMO-1-1').isChecked());
    await pick('DEMO-1-2').check();
    await pick('DEMO-1-3').check();
    assert.equal(await name.inputValue(), 'DEMO-1-1/DEMO-1-2/DEMO-1-3');
    await modal.getByText('Đã chọn 3 lô').waitFor();
    for (const [width, height] of [[1366, 768], [820, 720], [680, 720]]) {
      await resizeAndWaitForLayout(page, width, height);
      const layout = await modal.evaluate(el => {
        const columns = [...el.querySelectorAll('.lot-level-col')];
        const boxes = columns.map(col => col.getBoundingClientRect());
        return {
          firstRow: boxes.filter(box => box.top === boxes[0].top).length,
          overflow: [el, el.querySelector('.modal-b'), ...columns].some(item => item.scrollWidth > item.clientWidth + 1),
          nameAbove: el.querySelector('#lot-group-name').getBoundingClientRect().bottom < boxes[0].top,
          visibleFooter: el.querySelector('.modal-f').getBoundingClientRect().bottom <= innerHeight,
        };
      });
      assert.deepEqual(layout, { firstRow: width >= 820 ? 3 : 2, overflow: false, nameAbove: true, visibleFooter: true });
      await modal.screenshot({ path: path.join(userDataDir, `lot-group-${width}.png`) });
    }
    await resizeAndWaitForLayout(page, 1366, 768);
    await name.fill('Mẫu · AU480');
    const before = await search.boundingBox();
    await search.fill('không khớp');
    assert.equal(await modal.getByRole('checkbox').count(), 0);
    assert.deepEqual(await search.boundingBox(), before);
    await modal.getByRole('button', { name: /Xoá nội dung ô/ }).click();
    assert.equal(await modal.getByRole('checkbox').count(), 15);
    await search.fill('1101');
    await pick('1101').check();
    assert.deepEqual(await search.boundingBox(), before);
    await modal.screenshot({ path: path.join(userDataDir, 'lot-group-filter.png') });
    assert.equal(await name.inputValue(), 'Mẫu · AU480');
    await modal.getByText('Đã chọn 4 lô').waitFor();
    await modal.getByRole('button', { name: 'Thêm nhóm lô' }).click();
    const trigger = page.getByRole('button', { name: 'Thao tác với nhóm lô Mẫu · AU480' });
    const menu = page.getByRole('group', { name: 'Thao tác với nhóm lô Mẫu · AU480' });
    await trigger.click();
    await menu.waitFor();
    assert.deepEqual(await menu.getByRole('button').allTextContents(), ['Sửa nhóm lô', 'Kích hoạt nhóm lô', 'Xoá nhóm lô']);
    await page.getByRole('textbox', { name: 'Tìm nhóm lô QC' }).click();
    await menu.waitFor({ state: 'hidden' });
    await trigger.click();
    await menu.getByRole('button', { name: 'Sửa nhóm lô' }).click();
    assert.equal(await search.inputValue(), '');
    assert.equal(await modal.getByRole('checkbox', { checked: true }).count(), 4);
    await search.fill('1101');
    await search.press('Enter');
    assert.ok(await modal.isVisible());
    await modal.getByRole('button', { name: 'Đóng hộp thoại' }).click();
    await modal.waitFor({ state: 'hidden' });
    await trigger.click();
    await menu.getByRole('button', { name: 'Sửa nhóm lô' }).click();
    assert.equal(await search.inputValue(), '');
    await pick('1101').uncheck();
    assert.equal(await name.inputValue(), 'Mẫu · AU480');
    await name.clear();
    await name.blur();
    await pick('DEMO-1-2').uncheck();
    await pick('DEMO-1-1').uncheck();
    await modal.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await modal.getByText('Nhóm lô QC cần ít nhất 2 lô.').waitFor();
    await pick('1102').check();
    assert.equal(await modal.getByRole('alert').count(), 0);
    assert.equal(await name.inputValue(), 'DEMO-1-3/1102');
    await modal.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await modal.waitFor({ state: 'hidden' });
    const [group] = await page.evaluate(() => window.qcApi.listLotGroups());
    assert.equal(group.name, 'DEMO-1-3/1102');
    assert.equal(group.lotIds.length, 2);
    assert.deepEqual(errors, []);
    console.log('Ảnh nhóm lô QC', userDataDir);
  } finally { await app.close(); }
});
