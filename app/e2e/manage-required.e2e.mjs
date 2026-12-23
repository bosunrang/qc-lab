import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

async function checkMarks(root, expected) {
  const marks = await root.locator('.req').evaluateAll(items => items.map(mark => {
    const label = mark.parentElement;
    const color = getComputedStyle(mark).color;
    const probe = document.createElement('span');
    probe.style.color = 'var(--danger-text)';
    label.append(probe);
    const danger = getComputedStyle(probe).color;
    probe.remove();
    return {
      field: label.htmlFor || label.id,
      valid: mark.innerText.trim() === '*' && mark.getAttribute('aria-hidden') === 'true'
        && mark.getBoundingClientRect().width > 0 && color === danger
        && (!label.htmlFor || label.control?.getAttribute('aria-required') === 'true'),
    };
  }));
  assert.deepEqual(marks, expected.map(field => ({ field, valid: true })));
}

test('Cấu hình chung chỉ đánh dấu đỏ các trường phải có khi lưu', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1024, height: 720 });
    await bootstrapAndLogin(page);
    await seedOperationalTest(page);
    await openPage(page, 'Cấu hình chung');
    const tab = name => page.locator('.config-shell-tabs').getByRole('button', { name }).click();
    const modal = page.locator('.modal[role=dialog]');
    async function open(name) {
      await page.getByRole('button', { name }).click();
      await modal.waitFor();
    }
    async function close(discard = false) {
      await page.keyboard.press('Escape');
      if (discard) await page.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
      await modal.waitFor({ state: 'hidden' });
    }
    await tab(/^Panel QC/);
    await open(/Thêm Panel QC/);
    await checkMarks(modal, ['panel-name', 'panel-instrument', 'panel-test-label']);
    await modal.screenshot({ path: path.join(userDataDir, 'panel-required.png') });
    await close();
    await tab(/^Lô & Nhóm QC/);
    await open(/Thêm lô/);
    await checkMarks(modal, ['lot-no']);
    await close();
    await open(/Thêm nhóm lô/);
    await checkMarks(modal, ['lot-group-picker-label']);
    await close();
    await tab(/^Mean\/SD/);
    await checkMarks(page.locator('.target-matrix-panel'), ['target-panel', 'target-lot-group']);
    await tab(/^Lịch sử dữ liệu/);
    await checkMarks(page.locator('.config-shell-main'), []);
    await tab(/^Bảng TEa tham chiếu/);
    await open(/Thêm xét nghiệm/);
    await checkMarks(modal, ['tea-add-name']);
    const rule = modal.locator('#tea-add-clia-rule');
    await rule.selectOption('absolute');
    await checkMarks(modal, ['tea-add-name', 'tea-add-clia-absolute']);
    await rule.selectOption('greater-of');
    await checkMarks(modal, ['tea-add-name']);
    await close(true);
    await tab(/^Chuyển tiếp lô/);
    await open(/Thêm hồ sơ chuyển lô/);
    await checkMarks(modal, ['transition-panel', 'transition-from-lot', 'transition-to-lot']);
    const targetMark = modal.locator('.lot-trans-target-head-row .req');
    await modal.locator('#transition-status').selectOption('accepted');
    assert.equal(await targetMark.count(), 1);
    await modal.locator('#transition-status').selectOption('active');
    assert.equal(await targetMark.count(), 0);
    assert.deepEqual(errors, []);
    console.log('Ảnh kiểm tra', userDataDir);
  } finally { await app.close(); }
});
