import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

test('Thẻ kho · quản trị miễn so sánh lô cũ sau nâng cấp và giữ nguyên lịch sử xuất', {timeout: 60_000}, async t => {
  const require = createRequire(import.meta.url);
  const {openDatabase} = require('../../app-dist/main/db/open-database.js');
  const {createInventoryHandlers} = require('../../app-dist/main/ipc/inventory-handlers.js');
  const {app, page, errors} = await launchApp({prepareProfile(dir) {
    const db = openDatabase(join(dir, 'qclab.sqlite'));
    try {
      const api = createInventoryHandlers(db);
      const save = draft => {
        const {revision} = api.read().data;
        const result = api.save({requestId:'old-stock-' + revision, revision, draft},
          {userId:'old',username:'old',name:'Thủ kho cũ',role:'admin',clientId:'master'});
        assert.ok(result.ok, result.error?.message);
        return result.data;
      };
      const itemId = save({kind:'item',id:'',name:'Điện cực',category:'Vật tư',unit:'Hộp',sourceCode:'DC',
        active:true,decimals:0,trackLot:true,trackExpiry:false});
      for (const kind of ['in','out']) save({kind,day:'2025-01-01',number:'',recipient:'',note:'',
        lines:[{itemId,lot:'S123',expiry:'',quantity:kind==='in'?'10':'1'}]});
      db.exec("ALTER TABLE inventory_lots DROP COLUMN legacy_issue; UPDATE app_meta SET value='31' WHERE key='schemaVersion'");
    } finally { db.close(); }
  }});
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', {name:'Tồn kho',exact:true}).click();
  await page.getByRole('button', {name:'Thẻ kho Điện cực S123'}).click();
  const card = page.locator('.stock-card');
  const exempt = card.getByRole('button', {name:'Không yêu cầu so sánh'});
  await exempt.click();
  await page.getByLabel('Lý do miễn so sánh').fill('Vật tư tiêu hao');
  await page.getByRole('button', {name:'Xác nhận',exact:true}).click();
  await exempt.waitFor({state:'detached'});
  await card.getByText('Không yêu cầu so sánh', {exact:true}).waitFor();
  await card.getByRole('button',{name:'Đóng hộp thoại'}).click();
  await page.getByRole('button', {name:'Thẻ kho Điện cực S123'}).click();
  await card.getByText('Không yêu cầu so sánh', {exact:true}).waitFor();
  const stock = await page.evaluate(async () => (await window.qcApi.getInventory()).data);
  assert.equal(stock.lots[0].comparison_not_required,1);
  assert.equal(stock.vouchers.length,2);
  assert.equal(stock.lines.reduce((sum,l) => sum+l.delta,0),9000);
  assert.deepEqual(errors, []);
});

async function seedLot(page, name = 'Glucose thử', category = 'Hoá chất', lot = 'GLU-02') {
  return page.evaluate(async ({name, category, lot}) => {
    const api = window.qcApi;
    const must = result => { if (!result.ok) throw Error(result.error.message); return result.data; };
    const stock = must(await api.getInventory());
    const itemId = must(await api.saveInventoryAdmin({ requestId:'test-stock-reagent-' + lot, revision:stock.revision,
      draft: {kind:'item', id:'', name, category, unit:'Hộp', sourceCode:lot,
        active:true, decimals:0, trackLot:true, trackExpiry:false} }));
    must(await api.saveInventory({requestId:'test-stock-in-' + lot, revision:stock.revision + 1,
      draft:{kind:'in', day:stock.today, number:'', note:'', recipient:'', lines:[
        {itemId, lot, expiry:'', quantity:'3'},
      ]} }));
    return must(await api.getInventory()).lots.find(l => l.item_id === itemId).id;
  }, {name, category, lot});
}

test('Xuất lần đầu hiện so sánh theo mã lô, không phụ thuộc tên hoặc nhóm hàng', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await seedLot(page, 'MẪU · Vật liệu QC sinh hóa', 'Chung', 'DEMO-12-3');
  await seedLot(page, 'Pack 2124', 'Điện giải', '112233');
  await seedLot(page, 'MẪU · Hóa chất Creatinine', 'Chung', 'DEMO-12-2');
  await seedLot(page, 'MẪU · Hóa chất Glucose', 'Chung', 'DEMO-12-1');
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', {name:'Nhập xuất', exact:true}).click();
  const movement = page.locator('.stock-move');
  const comparison = movement.getByRole('group', {name:'So sánh lô'});
  const journal = page.locator('.stock-journal');
  const shortcut = journal.getByRole('button', {name:'Chưa so sánh'});
  for (const first of [true, false]) {
    await page.getByRole('button', {name:'Xuất kho', exact:true}).last().click();
    await movement.locator('#stock-move-item').fill('Pack 2124');
    await movement.locator('#stock-move-item').press('Enter');
    await comparison.getByText('Chưa so sánh').waitFor();
    assert.equal(await comparison.getByText('Lô mới', {exact:true}).isVisible(), first);
    assert.equal(await comparison.getByRole('button', {name:'Không yêu cầu so sánh'}).isVisible(), first);
    assert.equal(await comparison.getByRole('checkbox').count(), 0);
    assert.equal(await comparison.getByRole('button').count(), first ? 2 : 0);
    await movement.getByLabel('Số lượng xuất', {exact:true}).fill('1');
    await movement.getByRole('button', {name:'Lưu', exact:true}).click();
    await movement.waitFor({state:'detached'});
    await journal.getByRole('row').filter({hasText:'Pack 2124'}).nth(first ? 1 : 2).waitFor();
    await shortcut.waitFor();
    assert.equal(await shortcut.count(), 1);
  }
  await shortcut.click();
  await page.locator('.rc-editor input[value="112233"]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.rc-editor').waitFor({state:'detached'});
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', {name:'Tồn kho', exact:true}).click();
  const table = page.locator('.stock-lots');
  const header = table.getByRole('columnheader', {name:'Thẻ kho'});
  const start = table.getByRole('button', {name:'Thẻ kho Pack 2124 112233'});
  await start.waitFor();
  assert.equal(await table.getByRole('columnheader', {name:'So sánh lô'}).count(), 0);
  const search = page.getByRole('searchbox', {name:'Tìm trong kho'});
  await search.fill('Creatinine');
  assert.equal(await start.count(), 0);
  assert.ok(await header.isVisible());
  await search.fill('không có hàng này');
  assert.equal(await table.locator('tbody tr').count(), 0);
  assert.ok(await header.isVisible());
  await search.fill('Pack 2124');
  await start.click();
  await page.locator('.stock-card').getByRole('button', {name:'Lập so sánh'}).click();
  await page.locator('.rc-editor input[value="112233"]').waitFor();
  assert.deepEqual(errors, []);
});

test('Xuất lần đầu chọn không yêu cầu so sánh theo từng lô và không hỏi lại', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const id = await seedLot(page, 'Điện cực Ca++', 'Điện giải', '25189');
  await page.evaluate(async id => {
    const api = window.qcApi;
    const { data } = await api.getInventory();
    const itemId = data.lots.find(l => l.id === id).item_id;
    const result = await api.saveInventory({ requestId:'seed-second-lot', revision:data.revision,
      draft:{ kind:'in', day:data.today, number:'', note:'', recipient:'', lines:[{itemId, lot:'25190', expiry:'', quantity:'4'}] } });
    if (!result.ok) throw Error(result.error.message);
  }, id);
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', {name:'Nhập xuất', exact:true}).click();
  const form = page.locator('.stock-move');
  const lot = form.getByLabel('Số lô', {exact:true});
  const skip = form.getByRole('button', {name:'Không yêu cầu so sánh'});
  const select = form.getByRole('button', {name:'So sánh', exact:true});
  for (const first of [true, false]) {
    await page.getByRole('button', {name:'Xuất kho', exact:true}).last().click();
    await form.locator('#stock-move-item').fill('Điện cực');
    await form.locator('#stock-move-item').press('Enter');
    await lot.selectOption('25189');
    if (first) {
      assert.equal(await select.getAttribute('aria-pressed'), 'true');
      await skip.click();
      assert.equal(await skip.getAttribute('aria-pressed'), 'true');
      await lot.selectOption('25190');
      assert.equal(await select.getAttribute('aria-pressed'), 'true');
      await lot.selectOption('25189');
      await skip.click();
    } else {
      await form.getByRole('group',{name:'So sánh lô'}).getByText('Không yêu cầu so sánh', {exact:true}).waitFor();
      assert.equal(await skip.count(), 0);
      assert.equal(await select.count(), 0);
    }
    await form.getByLabel('Số lượng xuất', {exact:true}).fill('1');
    await form.getByRole('button', {name:'Lưu', exact:true}).click();
    await form.waitFor({state:'detached'});
    await page.locator('.stock-journal').getByText('Không yêu cầu so sánh', {exact:true}).waitFor();
  }
  await page.getByRole('button', {name:'Tồn kho', exact:true}).click();
  await page.locator('.stock-lots').getByRole('button',{name:/Thẻ kho .*25189/}).click();
  await page.locator('.stock-card').getByText('Không yêu cầu so sánh', {exact:true}).waitFor();
  const notes = await page.evaluate(async () => (await window.qcApi.getInventory()).data.vouchers.filter(v => v.kind === 'out').map(v => v.note));
  assert.deepEqual(notes, ['', '']);
  assert.deepEqual(errors, []);
});

test('Chọn xét nghiệm áp dụng · lọc theo máy, giữ lựa chọn ngoài bộ lọc và huỷ bản nháp', {timeout: 90_000}, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await page.evaluate(async () => {
    const api = window.qcApi;
    for (const name of ['Máy A','Máy B']) {
      const result = await api.saveInstrument({data:{name}});
      if (!result.ok) throw Error(result.error.message);
      for (const testName of ['Glucose','Điện giải','Ure','ALT','AST','Albumin']) {
        const saved = await api.saveTest({data:{name:testName,instrumentId:result.data.id}});
        if (!saved.ok) throw Error(saved.error.message);
      }
    }
  });
  await openPage(page, 'So sánh hoá chất');
  await page.locator('.rc-add-btn').first().click();
  const trigger = page.locator('#rc-tests');
  const picker = page.getByRole('dialog',{name:'Chọn xét nghiệm áp dụng'});
  const search = picker.getByRole('searchbox');
  const machine = picker.getByLabel('Máy xét nghiệm', {exact:true});
  const bulk = picker.getByRole('checkbox',{name:'Chọn tất cả kết quả đang lọc'});
  const only = picker.getByLabel('Chỉ hiện đã chọn');
  await trigger.click();
  await picker.getByText('12 kết quả').waitFor();
  assert.ok(await picker.locator('.rc-scope-list').evaluate(el => el.scrollHeight > el.clientHeight));
  await machine.selectOption({label:'Máy A'});
  await search.fill('dien giai');
  await search.press('Enter');
  await picker.getByText('1 kết quả').waitFor();
  await bulk.check();
  await machine.selectOption({label:'Máy B'});
  await search.fill('Glucose');
  await bulk.check();
  await search.clear();
  await machine.selectOption({label:'Tất cả máy'});
  await only.check();
  await picker.getByText('2 kết quả').waitFor();
  assert.ok(await picker.getByLabel('Điện giải · Máy A').isChecked());
  assert.ok(await picker.getByLabel('Glucose · Máy B').isChecked());
  await picker.getByRole('button',{name:'Áp dụng'}).click();
  assert.match(await trigger.textContent(),/2 xét nghiệm · 2 máy/);
  await trigger.click();
  await only.check();
  await bulk.uncheck();
  await picker.getByText('Chưa chọn xét nghiệm nào.').waitFor();
  await picker.getByRole('button',{name:'Huỷ'}).click();
  await trigger.click();
  assert.ok(await picker.getByLabel('Glucose · Máy B').isChecked());
  assert.ok(!await picker.getByLabel('Glucose · Máy A').isChecked());
  await page.keyboard.press('Escape');
  await trigger.waitFor();
  assert.match(await trigger.textContent(),/2 xét nghiệm · 2 máy/);
  assert.deepEqual(errors, []);
});

test('Từ lô kho lập so sánh, chốt và ghi đổi lô đúng hồ sơ trên máy', { timeout: 120_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const { instrumentId, testId } = await seedOperationalTest(page);
  await page.evaluate(async instrumentId => {
    const result = await window.qcApi.saveTest({ data: { name: 'Ure E2E', instrumentId } });
    if (!result.ok) throw Error(result.error.message);
  }, instrumentId);
  const lotId = await seedLot(page, 'MẪU · Hóa chất Glucose', 'Chung');
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', { name:'Nhập xuất', exact:true }).click();
  await page.getByRole('button', { name:'Xuất kho', exact:true }).last().click();
  const movement = page.locator('.stock-move');
  await movement.locator('#stock-move-item').fill('Glucose');
  await movement.locator('#stock-move-item').press('Enter');
  await movement.getByLabel('Số lượng xuất', {exact:true}).fill('1');
  await movement.getByRole('button', {name:'Không yêu cầu so sánh'}).click();
  await movement.getByRole('button', {name:'So sánh', exact:true}).click();
  await movement.getByLabel('Ghi chú', {exact:true}).fill('Xuất cho máy A');
  await movement.getByRole('button', {name:'Lưu', exact:true}).click();
  await movement.waitFor({state:'detached'});
  const note = await page.evaluate(async () => (await window.qcApi.getInventory()).data.vouchers.find(v => v.kind === 'out').note);
  assert.equal(note, 'Xuất cho máy A');
  await page.getByRole('button', { name:'Tồn kho', exact:true }).click();
  await page.locator('.stock-lots').getByRole('button', {name:/Thẻ kho .*GLU-02/}).click();
  await page.locator('.stock-card').getByRole('button', {name:'Lập so sánh'}).click();
  const editor = page.locator('.rc-editor');
  await editor.locator('input[value="GLU-02"]').waitFor();
  await editor.locator('#rc-reagent').fill('glu');
  await editor.locator('#rc-reagent').press('Enter');
  await editor.getByLabel('Số lô cũ').fill('GLU-01');
  await editor.locator('#rc-tests').click();
  const picker = page.getByRole('dialog', {name:'Chọn xét nghiệm áp dụng'});
  await picker.getByLabel('Glucose E2E · Máy E2E').check();
  await picker.getByRole('button', {name:'Áp dụng'}).click();
  assert.match(await editor.locator('#rc-tests').textContent(), /Glucose E2E · Máy E2E/);
  await editor.locator('#rc-reagent').focus();
  await page.locator('.rc-save-btn').click();
  await editor.waitFor({state:'detached'});
  const record = await page.locator('.rc-entry-grid').getAttribute('data-comparison-id');
  const close = page.getByRole('button', { name:'Chốt hồ sơ', exact:true });
  const change = page.getByRole('button', { name:'Ghi đổi lô' });
  assert.ok(await close.isDisabled());
  assert.equal(await change.count(), 0);
  for (let i = 1; i <= 20; i++) {
    const old = page.getByLabel('Mẫu ' + i + ' – lô cũ', {exact:true});
    const fresh = page.getByLabel('Mẫu ' + i + ' – lô mới', {exact:true});
    await old.fill(String(i + 9));
    await old.press('Enter');
    await fresh.fill(String(i + 9.1));
    await fresh.press(i === 20 ? 'Tab' : 'Enter');
  }
  await page.locator('.rc-coverage-check input:enabled').waitFor();
  assert.equal(await page.locator('.rc-change-hint, .rc-close-hint').count(), 0);
  assert.equal(await page.locator('.rc-statuses').innerText(), 'Đang nhập');
  assert.ok(await close.isDisabled(), 'Cần xác nhận độ bao phủ trước khi chốt.');
  await page.locator('.rc-coverage-check input').check();
  await close.click();
  assert.match(await page.locator('#dialog-message').innerText(), /GLU-01 → GLU-02/);
  assert.match(await page.locator('#dialog-message').innerText(), /Áp dụng: .*Glucose E2E/);
  await page.locator('.confirm-modal-actions').getByRole('button', {name:'Huỷ'}).click();
  assert.equal(await change.count(), 0);
  await close.click();
  await page.getByRole('button', {name:'Xác nhận chốt'}).click();
  await change.waitFor();
  assert.match(await page.locator('.rc-change-hint').innerText(), /Có thể ghi đổi lô/);
  assert.equal(await close.count(), 0);
  assert.equal(await page.locator('.rc-record-state').innerText(), 'Đã chốt');
  assert.equal(await page.locator('.rc-pair-row input:enabled').count(), 0);
  assert.ok(await change.evaluate(button => button.classList.contains('teal')));
  await change.click();
  const form = page.getByRole('dialog', {name:'Ghi sự kiện máy'});
  await form.locator('#event-lot-new[value="GLU-02"]').waitFor();
  assert.equal(await form.locator('#event-lot-old').inputValue(), 'GLU-01');
  assert.ok(await form.getByLabel('Phạm vi ảnh hưởng').isDisabled(), 'hồ sơ theo xét nghiệm không dùng cho toàn máy');
  assert.equal(await form.getByLabel('Ure E2E').count(), 0, 'xét nghiệm ngoài hồ sơ không có để chọn');
  await form.getByRole('checkbox', {name:'Chọn tất cả'}).check();
  await form.getByRole('button', {name:'Ghi sự kiện',exact:true}).click();
  await form.waitFor({state:'detached'});
  const saved = await page.evaluate(async () => (await window.qcApi.listInstrumentEvents())[0]);
  assert.equal(saved.comparison_id, record);
  assert.equal(saved.inventory_lot_id, lotId);
  assert.equal(saved.kind, 'reagent_lot');
  assert.deepEqual(saved.tests.map(item => item.id), [testId]);
  await page.getByRole('button', {name:'Xem hồ sơ so sánh'}).click();
  await page.locator('.rc-entry-grid[data-comparison-id="' + record + '"]').waitFor();
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', { name:'Nhập xuất', exact:true }).click();
  const passed = page.locator('.stock-journal').getByRole('button', { name:'Đạt sàng lọc' });
  assert.ok(await passed.evaluate(button => button.classList.contains('ok')));
  await passed.click();
  await page.locator('.rc-entry-grid[data-comparison-id="' + record + '"]').waitFor();
  assert.deepEqual(errors, []);
});

async function seedComparison(page, lotId, difference, opposed = false) {
  return page.evaluate(async ({ inventoryLotId, difference, opposed }) => {
    const api = window.qcApi;
    const must = result => { if (!result.ok) throw Error(result.error.message); return result.data; };
    const {today} = await api.getBusinessClock();
    const machine = must(await api.saveInstrument({data:{name:'Máy so sánh'}}));
    const glucose = must(await api.saveTest({data:{name:'Glucose so sánh', instrumentId:machine.id}}));
    let row = must(await api.createReagentComparison({data:{ testIds:[glucose.id],
      inventoryLotId, reagent:'Glucose', unit:'mmol/L', lotOld:'GLU-01', lotNew:'GLU-02', date:today, operator:'KTV A',
    }}));
    const rows = Array.from({length:20}, (_,i) => [String(10+i),String(10+i+(opposed && i > 9 ? -difference : difference))]);
    row = must(await api.saveReagentRows({id:row.id,expectedVersion:row.edit_version,rows}));
    return must(await api.saveReagentMetadata({id:row.id,expectedVersion:row.edit_version,data:{coverageConfirmed:true}}));
  }, { inventoryLotId: lotId, difference, opposed });
}

test('Đối chiếu hồ sơ trước khi tạo, liên kết có xác nhận và chọn lại xét nghiệm', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const lotId = await seedLot(page, 'Glucose thử', 'Hoá chất', 'glu-02');
  const original = await seedComparison(page, '', 0.1);
  const list = () => page.evaluate(() => window.qcApi.listReagentComparisons());
  const before = await list();
  const button = name => page.getByRole('button', {name, exact:true});
  await openPage(page, 'So sánh hoá chất');
  await page.locator('.rc-add-btn').click();
  await page.locator('#rc-inventory:enabled').fill('glu-02');
  await page.locator('#rc-inventory').press('Enter');
  await button('Xem hồ sơ').click();
  await button('Quay lại').click();
  await button('Tiếp tục nhập').click();
  await page.locator('.rc-editor').waitFor({state:'detached'});
  assert.deepEqual(await list(), before);
  await button('Đối chiếu lô').click();
  await button('Liên kết lô').click();
  assert.ok(await button('Xác nhận liên kết').isDisabled());
  await page.locator('.rc-review-check input').check();
  await button('Xác nhận liên kết').click();
  await button('Xem lô').waitFor();
  const after = await list();
  const saved = after.find(item => item.id === original.id);
  assert.equal(after.length, before.length);
  assert.equal(saved.inventory_lot_id, lotId);
  assert.equal(saved.lot_new, 'glu-02');
  assert.deepEqual(saved.rows, original.rows);
  assert.deepEqual(saved.scope, original.scope);
  assert.ok(!saved.coverage_confirmed);
  await page.locator('.rc-coverage-check input:enabled').check();
  await page.locator('.rc-links').getByRole('button',{name:'Thay đổi'}).click();
  await page.getByLabel('Glucose so sánh · Máy so sánh').uncheck();
  await button('Áp dụng').click();
  await button('Lưu thay đổi').click();
  await page.locator('.rc-links').getByText('Chưa chọn xét nghiệm').waitFor();
  assert.ok(!await page.locator('.rc-coverage-check input').isChecked());
  assert.ok(await button('Chốt hồ sơ').isDisabled());
  assert.deepEqual(errors, []);
});

test('So sánh trước khi xuất lần đầu hiện kết quả đã chốt và không hỏi lại', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const lotId = await seedLot(page);
  const row = await seedComparison(page, lotId, 0.1);
  const result = await page.evaluate(input => window.qcApi.closeReagentComparison(input),
    { id: row.id, expectedVersion: row.edit_version });
  assert.ok(result.ok, result.error?.message);
  assert.ok(result.data.result.passScreen);
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', {name:'Nhập xuất', exact:true}).click();
  await page.getByRole('button', {name:'Xuất kho', exact:true}).last().click();
  const form = page.locator('.stock-move');
  await form.locator('#stock-move-item').fill('Glucose');
  await form.locator('#stock-move-item').press('Enter');
  const comparison = form.getByRole('group', {name:'So sánh lô'});
  await comparison.getByText('Đạt sàng lọc', {exact:true}).waitFor();
  assert.equal(await comparison.getByRole('button').count(), 0);
  await form.getByLabel('Số lượng xuất', {exact:true}).fill('1');
  await form.getByRole('button', {name:'Lưu', exact:true}).click();
  await form.waitFor({state:'detached'});
  await page.locator('.stock-journal').getByRole('button', {name:'Đạt sàng lọc'}).click();
  await page.locator('.rc-entry-grid[data-comparison-id="' + row.id + '"]').waitFor();
  assert.deepEqual(errors, []);
});

test('Không chốt nhầm phiên bản và không cho ghi đổi lô từ kết quả không đạt', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const lotId = await seedLot(page);
  const { id } = await seedComparison(page, lotId, 10);
  await openPage(page, 'So sánh hoá chất');
  const close = page.getByRole('button', { name:'Chốt hồ sơ', exact:true });
  const confirm = page.getByRole('button', { name:'Xác nhận chốt' });
  await close.click();
  assert.match(await page.locator('#dialog-message').innerText(), /Không đạt sàng lọc/);
  await page.evaluate(async id => {
    const api = window.qcApi;
    const row = (await api.listReagentComparisons()).find(r => r.id === id);
    const result = await api.saveReagentMetadata({id, expectedVersion:row.edit_version, data:{operator:'KTV B'}});
    if (!result.ok) throw Error(result.error.message);
  }, id);
  await confirm.click();
  await page.getByText('Chưa chốt được hồ sơ', {exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.rc-info-panel').getByText('KTV B').waitFor();
  await close.click();
  await confirm.click();
  await page.locator('.rc-record-state').filter({hasText:'Đã chốt'}).waitFor();
  assert.equal(await page.getByRole('button', {name:'Ghi đổi lô'}).count(), 0);
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.getByRole('button', {name:'Nhập xuất', exact:true}).click();
  await page.getByRole('button', {name:'Xuất kho', exact:true}).last().click();
  const form = page.locator('.stock-move');
  await form.locator('#stock-move-item').fill('Glucose');
  await form.locator('#stock-move-item').press('Enter');
  const comparison = form.getByRole('group', {name:'So sánh lô'});
  await comparison.getByText('Không đạt sàng lọc', {exact:true}).waitFor();
  assert.equal(await comparison.getByRole('button').count(), 0);
  assert.deepEqual(errors, []);
});

test('Lô xuất hết vẫn được nhắc, và vùng nồng độ lệch phải được quản trị viên xem xét mới ghi đổi lô', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const lotId = await seedLot(page);
  await page.evaluate(async lotId => {
    const stock = (await window.qcApi.getInventory()).data;
    const result = await window.qcApi.saveInventory({requestId:'test-stock-out-all-01', revision:stock.revision,
      draft:{kind:'out', day:stock.today, number:'', note:'', recipient:'', lines:[
        {itemId:stock.lots.find(l => l.id === lotId).item_id, lot:'GLU-02', expiry:'', quantity:'3'},
      ]}});
    if (!result.ok) throw Error(result.error.message);
  }, lotId);
  await openPage(page, 'Tổng quan');
  await page.getByText('Đã xuất, chưa so sánh').first().waitFor();
  await page.getByRole('link', {name:'Xem lô kho'}).first().click();
  await page.getByRole('button', {name:'Thẻ kho Glucose thử GLU-02'}).waitFor();

  const row = await seedComparison(page, lotId, 2, true);
  assert.equal(row.result.bias, 0);
  await openPage(page, 'So sánh hoá chất');
  const change = page.getByRole('button', {name:'Ghi đổi lô'});
  const review = page.getByRole('button', {name:'Xem xét', exact:true});
  assert.equal(await review.count(), 0, 'chỉ xem xét sau khi chốt');
  await page.getByRole('button', {name:'Chốt hồ sơ', exact:true}).click();
  assert.match(await page.locator('#dialog-message').innerText(), /Quản trị viên cần xem xét/);
  await page.getByRole('button', {name:'Xác nhận chốt'}).click();
  await review.waitFor();
  assert.equal(await change.count(), 0);
  await review.click();
  assert.match(await page.locator('#dialog-message').innerText(), /Thấp .*chạm hoặc vượt ngưỡng/);
  await page.getByLabel('Lý do đồng ý dùng lô mới').fill('Đã đối chiếu theo SOP-12');
  await page.getByRole('button', {name:'Đồng ý dùng lô', exact:true}).click();
  await change.waitFor();
  assert.equal(await review.count(), 0);
  const saved = await page.evaluate(async id => (await window.qcApi.listReagentComparisons()).find(r => r.id === id), row.id);
  assert.equal(saved.zone_review.reason, 'Đã đối chiếu theo SOP-12');
  assert.deepEqual(errors, []);
});
