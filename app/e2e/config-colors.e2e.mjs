import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';
import { checkColors } from './ui-roles.mjs';

test('gán máy, hiển thị số lô, menu nhóm lô và đóng hộp thoại', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await seedOperationalTest(page);
    // Cần máy thứ hai để hiện nút gán và một lô đã hết vẫn thuộc nhóm để thử bỏ chọn.
    await page.evaluate(async () => {
      const api = window.qcApi;
      const machine = await api.saveInstrument({ data: { name: 'Máy E2E số hai' } });
      if (!machine.ok) throw new Error(machine.error.message);
      const lot = (await api.listLots()).find(l => l.lot_no === 'E2E-1A');
      const changed = await api.saveLot({ id: lot.id, data: { lotNo: lot.lot_no, level: lot.level, depleted: true } });
      if (!changed.ok) throw new Error(changed.error.message);
    });
    await openPage(page, 'Cấu hình chung');
    await page.locator('#config-label-tests').click();
    await page.locator('.assay-table .row-action').first().click();
    const assign = page.locator('.assay-add-machine');
    await assign.waitFor();
    await page.mouse.move(0, 0);
    await checkColors(page, '.assay-add-machine', { color: '--accent-text', 'background-color': '--surface' });
    for (const label of ['Gán thêm máy', 'Huỷ gán thêm']) {
      assert.ok((await assign.innerText()).includes(label));
      await assign.hover();
      await checkColors(page, '.assay-add-machine:hover', { color: '--accent-text', 'background-color': '--accent-surface' });
      await assign.click();
    }
    await page.keyboard.press('Escape');
    await page.locator('.modal').waitFor({ state: 'hidden' });

    await page.locator('#config-label-lots').click();
    // Mức QC dùng màu chữ của phần tử chứa nó, không có nền riêng.
    for (const parent of ['.lot-table', '.lot-group-lots']) {
      const levels = page.locator(parent + ' .lot-level');
      await levels.first().waitFor();
      assert.ok(await levels.evaluateAll(items => items.every(item => {
        const style = getComputedStyle(item);
        return style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.color === getComputedStyle(item.parentElement).color;
      })), parent);
    }
    const lotSearch = page.getByRole('textbox', { name: 'Tìm lô QC', exact: true });
    const codes = page.locator('.lot-group-lots');
    assert.equal(await codes.getByRole('button').count(), 0);
    await codes.getByText(/E2E-1A/).click();
    assert.equal(await lotSearch.inputValue(), '');
    assert.equal(await page.locator('.lot-table tbody tr').count(), 2);
    await lotSearch.fill('E2E-2A');
    await codes.getByText(/E2E-1A/).click();
    assert.equal(await lotSearch.inputValue(), 'E2E-2A');
    assert.equal(await page.locator('.lot-table tbody tr').count(), 1);
    assert.equal(await page.locator('.lot-table tbody td:nth-child(2) b').innerText(), 'E2E-2A');

    const trigger = page.getByRole('button', { name: 'Thao tác với nhóm lô Nhóm lô E2E' });
    const menu = page.getByRole('group', { name: 'Thao tác với nhóm lô Nhóm lô E2E' });
    await trigger.press('Enter');
    await menu.waitFor();
    assert.deepEqual(await menu.getByRole('button').allTextContents(), ['Sửa nhóm lô', 'Dừng nhóm lô', 'Xoá nhóm lô']);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').textContent(), 'Sửa nhóm lô');
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.ok(await trigger.evaluate(el => el === document.activeElement));
    await trigger.click();
    await menu.getByRole('button', { name: 'Xoá nhóm lô' }).hover();
    await checkColors(page, '.more-actions-list .is-danger:hover', { color: '--danger-text', 'background-color': '--danger-surface' });
    await menu.getByRole('button', { name: 'Dừng nhóm lô' }).click();
    const confirm = page.getByRole('dialog', { name: 'Dừng nhóm lô' });
    await confirm.getByRole('button', { name: 'Huỷ' }).click();
    await trigger.click();
    await menu.getByRole('button', { name: 'Sửa nhóm lô' }).click();
    const option = page.locator('.lot-opt-depleted');
    const checkbox = option.getByRole('checkbox');
    assert.ok(await checkbox.isChecked() && await checkbox.isEnabled());
    assert.equal(await option.evaluate(el => getComputedStyle(el).opacity), '1');
    await checkColors(page, '.lot-opt-depleted b', { color: '--text-primary' });
    await checkColors(page, '.lot-opt-depleted small', { color: '--text-tertiary' });
    await checkbox.uncheck();
    assert.ok(await checkbox.isDisabled());
    await checkColors(page, '.lot-opt-depleted :is(b,small)', { color: '--text-disabled' });

    // Đóng biểu mẫu vừa sửa sẽ mở hộp thoại xác nhận bỏ thay đổi.
    for (const header of ['.rcfg-group-modal', '.confirm-modal-h']) {
      const close = header + ' .modal-close';
      await page.locator(close).hover();
      await checkColors(page, close + ':hover', {
        color: '--danger-text', 'background-color': '--danger-surface', 'border-top-color': '--danger-border',
      });
      await page.locator(close).click();
    }
    await page.locator('.confirm-modal-h').waitFor({ state: 'hidden' });
    assert.ok(await option.isVisible());
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
