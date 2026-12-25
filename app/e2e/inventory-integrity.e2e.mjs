import assert from 'node:assert/strict';
import test from 'node:test';
import { ADMIN, TECH, bootstrapAndLogin, launchApp, login, openPage } from './helpers.mjs';

const button = (root,name) => root.getByRole('button',{name,exact:true});
const inspect = (page,lot) => page.getByRole('button',{name:new RegExp('^Chi tiết NK-.*Lô ' + lot + '$')});

async function prepare(page, withCounts = false) {
  await bootstrapAndLogin(page);
  await page.evaluate(async ({tech,withCounts}) => {
    const api = window.qcApi;
    const must = result => {
      if (!result.ok) throw Error(result.error.message);
      return result.data;
    };
    const data = async () => must(await api.getInventory());
    let revision = (await data()).revision;
    const save = async draft => must(await api.saveInventoryAdmin({requestId:'e2e-stock-' + revision,revision:revision++,draft}));
    const itemId = await save({kind:'item',id:'',name:'Vật tư thử',category:'Chung',unit:'Hộp',sourceCode:'VT-01',
      active:true,decimals:0,trackLot:true,trackExpiry:true});
    for (const [lot,day,expiry] of [['A','2025-01-01','2098-01-01'],['B','2025-01-02','2099-01-01']]) {
      await save({kind:'in',day,number:'',recipient:'',note:'',lines:[{itemId,quantity:'10',lot,expiry}]});
    }
    if (withCounts) {
      must(await api.createUser({data:{...tech,role:'technician',pagePerms:['inventory']}}));
      const {lots,today} = await data();
      const draft = {kind:'countDraft',id:'',day:today,rows:lots.map(l => ({lotId:l.id,quantity:'10',note:''}))};
      await save(draft);
      await save(draft);
    }
  },{tech:TECH,withCounts});
}

async function journal(page) {
  await openPage(page,'Kho vật tư & hoá chất');
  await button(page,'Nhập xuất').click();
  await page.getByLabel('Kỳ xem').selectOption('all');
}

async function confirmReason(page,reason,label) {
  await page.locator('#dialog-reason').fill(reason);
  await button(page.locator('.confirm-modal'),label).click();
}

test('kho K01–02 · sửa hạn nhập, đổi ngày xuất và xuất huỷ giữ đúng lô đến khi ghi sổ', {timeout:90000}, async () => {
  const {app,page,errors} = await launchApp();
  try {
    await prepare(page);
    await journal(page);
    const modal = page.locator('.stock-move');
    await inspect(page,'A').click();
    await button(page,'Sửa phiếu').click();
    const expiry = modal.getByLabel('Hạn dùng',{exact:true});
    await expiry.fill('31/12/2097');
    await expiry.press('Tab');
    await button(modal,'Lưu thay đổi').click();
    await confirmReason(page,'Kỳ hạn trên nhãn','Sửa hạn và lưu');
    await modal.waitFor({state:'detached'});
    await page.locator('.stock-journal tbody').getByText('31/12/2097').waitFor();
    for (const dispose of [false,true]) {
      await button(page,dispose ? 'Xuất huỷ' : 'Xuất kho').click();
      const product = modal.getByRole('combobox',{name:'Mặt hàng',exact:true});
      await product.fill('VT-01');
      await product.press('Enter');
      const lot = modal.getByLabel('Số lô',{exact:true});
      const day = modal.getByLabel('Ngày',{exact:true});
      const amount = modal.getByLabel(dispose ? 'Số lượng huỷ' : 'Số lượng xuất',{exact:true});
      const note = modal.locator('input[name=note]');
      const setDay = async value => {
        await day.fill(value);
        await day.press('Enter');
      };
      await setDay('03/01/2025');
      assert.equal(await lot.inputValue(),'A');
      await lot.selectOption('B');
      await amount.fill('3');
      await note.fill('Lô B');
      await setDay('02/01/2025');
      assert.deepEqual([await lot.inputValue(),await amount.inputValue(),await note.inputValue()],['B','3','Lô B']);
      if (dispose) {
        await setDay('01/01/2025');
        assert.equal(await lot.inputValue(),'');
        await button(modal,'Lưu').click();
        await modal.getByRole('alert').filter({hasText:'chọn lại lô'}).waitFor();
        await setDay('02/01/2025');
        assert.equal(await lot.inputValue(),'');
        await lot.selectOption('B');
      }
      await button(modal,'Lưu').click();
      await modal.waitFor({state:'detached'});
    }
    const {lines,lots,vouchers} = await page.evaluate(async () => (await window.qcApi.getInventory()).data);
    assert.equal(lots.find(l => l.lot === 'A').expiry,'2097-12-31');
    const issues = vouchers.filter(v => ['out','dispose'].includes(v.kind));
    assert.deepEqual(issues.map(v => [v.kind,v.day,v.note]),[['out','2025-01-02','Lô B'],['dispose','2025-01-02','Lô B']]);
    const lotB = lots.find(l => l.lot === 'B').id;
    for (const v of issues) {
      const line = lines.find(l => l.voucher_id === v.id);
      assert.deepEqual([line.lot_id,line.delta],[lotB,-3000]);
    }
    await button(page,'Danh mục').click();
    await button(page,'+ Thêm mặt hàng').click();
    const catalog = page.getByRole('dialog',{name:'Thêm mặt hàng'});
    for (const [name,value] of [['Tên mặt hàng','Vật tư thử'],['ĐVT','Hộp'],['Nhóm','Chung']]) {
      await catalog.getByLabel(name,{exact:true}).fill(value.normalize('NFD'));
    }
    await button(catalog,'Lưu').click();
    await catalog.getByText(/Tên mặt hàng đã có trong danh mục.*VT-00001/).waitFor();
    assert.equal(await page.evaluate(async () => (await window.qcApi.getInventory()).data.items.length),1);
    assert.deepEqual(errors,[]);
  } finally { await app.close(); }
});

test('kho K05–06 · báo nháp trùng khi chốt, huỷ nháp bị khoá và kết thúc đề nghị sửa sau chốt', {timeout:90000}, async () => {
  const {app,page,errors} = await launchApp();
  try {
    await prepare(page,true);
    const tech = {...TECH};
    const changeUser = async user => {
      await button(page,'Đăng xuất').click();
      await login(page,user);
      await journal(page);
    };
    await changeUser(tech);
    await inspect(page,'B').click();
    const detail = page.locator('.stock-voucher');
    await button(detail,'Đề nghị sửa phiếu').click();
    const request = page.locator('.stock-modal');
    await request.locator('textarea[name=reason]').fill('Đối chiếu phiếu nhập');
    await button(request,'Đề nghị sửa phiếu').click();
    await detail.getByText(/Đề nghị sửa · .*Đối chiếu phiếu nhập/).waitFor();
    await detail.locator('.modal-close').click();
    await changeUser(ADMIN);
    await button(page,'Kiểm kê').click();
    const count = page.locator('.stock-count');
    await button(page,'Xem nháp').first().click();
    await button(count,'Chốt kiểm kê').click();
    await page.locator('#dialog-message').filter({hasText:/Các nháp cần đối chiếu/}).waitFor();
    await button(page,'Xác nhận chốt').click();
    await count.waitFor({state:'detached'});
    await button(page,'Xem nháp').click();
    assert.ok(await button(count,'Chốt kiểm kê').isDisabled());
    await button(count,'Huỷ nháp').click();
    await confirmReason(page,'Đã chốt phiếu khác','Huỷ nháp');
    await count.waitFor({state:'detached'});
    await page.locator('.stock-counts').getByText('Đã huỷ nháp').waitFor();
    await button(page,'Danh mục').click();
    await button(page,'Chi tiết Vật tư thử').click();
    const catalog = page.getByRole('dialog',{name:'Chi tiết mặt hàng'});
    await catalog.waitFor();
    assert.deepEqual(await catalog.locator('.stat-value').allInnerTexts(),['20','0','2']);
    await button(catalog,'Thẻ kho lô B').click();
    const card = page.getByRole('dialog',{name:'Thẻ kho · Vật tư thử'});
    await card.getByText('Có thể xuất 0 Hộp',{exact:true}).waitFor();
    assert.equal(await card.locator('.stat-value').last().innerText(),'10');
    await card.locator('.modal-close').click();
    await catalog.locator('.modal-close').click();
    await button(page,'Nhập xuất').click();
    await page.getByLabel('Kỳ xem').selectOption('all');
    await inspect(page,'B').click();
    assert.equal(await button(detail,'Sửa phiếu').count(),0);
    await button(detail,'Chuyển sang phiếu bù').click();
    await confirmReason(page,'Điều chỉnh sau chốt','Chuyển sang phiếu bù');
    await detail.waitFor({state:'detached'});
    await changeUser(tech);
    await inspect(page,'B').click();
    await detail.getByText(/Chuyển sang phiếu bù · Điều chỉnh sau chốt/).waitFor();
    assert.equal(await button(detail,'Đề nghị sửa phiếu').count(),0);
    const {counts,vouchers} = await page.evaluate(async () => (await window.qcApi.getInventory()).data);
    assert.equal(counts.find(c => c.cancelled_at).cancel_reason,'Đã chốt phiếu khác');
    assert.equal(vouchers.length,3);
    assert.deepEqual(errors,[]);
  } finally { await app.close(); }
});
