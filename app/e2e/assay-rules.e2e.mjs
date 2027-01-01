// Form Xét nghiệm lưu luật Westgard cùng lúc với thông tin xét nghiệm, và
// không ghi đè khi luật đã được đổi ở nơi khác sau lúc mở form.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

test('form xét nghiệm: lưu nhiều luật một lần, báo xung đột thay vì ghi đè', { timeout: 120_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const { testId } = await seedOperationalTest(page);
  const read = () => page.evaluate(async id => {
    const row = (await window.qcApi.listTests()).find(item => item.id === id);
    return { name: row.name, actions: JSON.parse(row.rule_actions_json), scopes: JSON.parse(row.rule_scopes_json) };
  }, testId);
  await openPage(page, 'Cấu hình chung');
  await page.getByRole('button', { name: /^Danh mục xét nghiệm/ }).click();
  const modal = page.locator('.rcfg-assay-modal');
  const open = async () => {
    await page.getByRole('button', { name: /^Sửa Glucose/ }).first().click();
    await modal.waitFor();
    const advanced = modal.locator('details.assay-advanced').first();
    if (!await advanced.evaluate(el => el.open)) await advanced.locator('summary').click();
  };
  const save = modal.getByRole('button', { name: 'Lưu thay đổi', exact: true });

  await open();
  await modal.getByLabel('Hành động 6x').selectOption('alert');
  await modal.getByLabel('Hành động 10x').selectOption('inactive');
  await modal.getByLabel('Phạm vi 2-2s').selectOption('within');
  await save.click();
  await modal.waitFor({ state: 'detached' });
  assert.deepEqual(await read(), { name: 'Glucose E2E', actions: { '6x': 'alert', '10x': 'inactive' }, scopes: { '2-2s': 'within' } });

  await open();
  await page.evaluate(id => window.qcApi.saveRuleAction(id, '6x', 'reject'), testId);
  await modal.locator('#test-name').fill('Glucose đổi tên');
  await modal.getByLabel('Hành động 7T').selectOption('alert');
  await save.click();
  await page.getByText(/Dữ liệu đã thay đổi ở phiên khác/).first().waitFor();
  assert.deepEqual(await read(), { name: 'Glucose E2E', actions: { '6x': 'reject', '10x': 'inactive' }, scopes: { '2-2s': 'within' } });
  assert.deepEqual(errors, []);
});
