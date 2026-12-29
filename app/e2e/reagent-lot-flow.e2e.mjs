import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

test('Từ lô kho lập so sánh, chốt và ghi đổi lô đúng hồ sơ trên máy', { timeout: 120_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await seedOperationalTest(page);
  const lotId = await page.evaluate(async () => {
    const api = window.qcApi;
    const must = result => { if (!result.ok) throw Error(result.error.message); return result.data; };
    const stock = must(await api.getInventory());
    const itemId = must(await api.saveInventoryAdmin({ requestId:'test-stock-reagent', revision:stock.revision,
      draft: {kind:'item', id:'', name:'Glucose thử', category:'Hoá chất', unit:'Hộp', sourceCode:'GLU-01',
        active:true, decimals:0, trackLot:true, trackExpiry:false} }));
    must(await api.saveInventory({requestId:'test-stock-in', revision:stock.revision + 1,
      draft:{kind:'in', day:stock.today, number:'', note:'', recipient:'', lines:[
        {itemId, lot:'GLU-02', expiry:'', quantity:'3'},
      ]} }));
    return must(await api.getInventory()).lots.find(l => l.item_id === itemId).id;
  });
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', { name:'Nhập xuất', exact:true }).click();
  await page.getByRole('button', { name:'Xuất kho', exact:true }).last().click();
  const movement = page.locator('.stock-move');
  await movement.locator('#stock-move-item').fill('Glucose');
  await movement.locator('#stock-move-item').press('Enter');
  await movement.getByLabel('Số lượng xuất', {exact:true}).fill('1');
  await movement.getByLabel('Xuất để đánh giá lô').check();
  await movement.getByRole('button', {name:'Lưu', exact:true}).click();
  await movement.waitFor({state:'detached'});
  const note = await page.evaluate(async () => (await window.qcApi.getInventory()).data.vouchers.find(v => v.kind === 'out').note);
  assert.match(note, /Xuất đánh giá/);
  await page.getByRole('button', { name:'Tồn kho', exact:true }).click();
  await page.getByRole('button', { name:'Chưa so sánh' }).click();
  const editor = page.locator('.rc-editor');
  await editor.locator('input[value="GLU-02"]').waitFor();
  await editor.locator('#rc-reagent').fill('glu');
  await editor.locator('#rc-reagent').press('Enter');
  await editor.getByLabel('Số lô cũ').fill('GLU-01');
  await editor.locator('#rc-reagent').focus();
  await page.locator('.rc-save-btn').click();
  await editor.waitFor({state:'detached'});
  const record = await page.evaluate(async id => {
    const api = window.qcApi;
    const must = result => { if (!result.ok) throw Error(result.error.message); return result.data; };
    let row = (await api.listReagentComparisons()).find(r => r.inventory_lot_id === id);
    const version = () => ({id:row.id, expectedVersion:row.edit_version});
    row = must(await api.saveReagentRows({...version(),rows:Array.from({length:20},(_,i) => [String(i+10),String(i+10.1)])}));
    row = must(await api.saveReagentMetadata({...version(),data:{coverageConfirmed:true}}));
    return must(await api.closeReagentComparison(version())).id;
  }, lotId);
  await page.getByRole('button', {name:'Ghi đổi lô'}).click();
  const form = page.getByRole('dialog', {name:'Ghi sự kiện máy'});
  await form.locator('#event-lot-new[value="GLU-02"]').waitFor();
  assert.equal(await form.locator('#event-lot-old').inputValue(), 'GLU-01');
  await form.getByRole('checkbox', {name:'Chọn tất cả'}).check();
  await form.getByRole('button', {name:'Ghi sự kiện',exact:true}).click();
  await form.waitFor({state:'detached'});
  const saved = await page.evaluate(async () => (await window.qcApi.listInstrumentEvents())[0]);
  assert.equal(saved.comparison_id, record);
  assert.equal(saved.inventory_lot_id, lotId);
  assert.equal(saved.kind, 'reagent_lot');
  await page.getByRole('button', {name:'Xem hồ sơ so sánh'}).click();
  await page.locator('.rc-entry-grid[data-comparison-id="' + record + '"]').waitFor();
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', { name:'Tồn kho', exact:true }).click();
  await page.getByRole('button', { name:'Đạt sàng lọc' }).click();
  await page.locator('.rc-entry-grid[data-comparison-id="' + record + '"]').waitFor();
  assert.deepEqual(errors, []);
});
