import { openComparison } from './reagent-helpers.mjs';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, enterValue, launchApp, login, openPage, seedOperationalTest, selectSeededTest, TECH, todayIn } from './helpers.mjs';

// Chỉ dịch đồng hồ của tiến trình máy chủ thử. Đồng hồ hệ điều hành và máy trạm giữ nguyên.
async function serverDay(app, day, offset = 0, hour = 1) {
  return app.evaluate((_, {day,offset,hour}) => {
    const Base = globalThis.testBaseDate ??= Date;
    const now = new Base(day + 'T00:00:00');
    now.setDate(now.getDate() + offset);
    now.setHours(hour, hour === 23 ? 59 : 15, hour === 23 ? 59 : 0);
    globalThis.Date = class extends Base {
      constructor(...args) { if (args.length) super(...args); else super(now.getTime()); }
      static now() { return now.getTime(); }
    };
    return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
  }, {day,offset,hour});
}

test('giao ca · Tổng quan tự chuyển ngày, phiếu mới theo máy chủ và phiếu nháp cần xác nhận', {timeout:90000}, async () => {
  const {app,page,errors} = await launchApp();
  try {
    await bootstrapAndLogin(page);
    // Bài này nhảy đồng hồ qua nhiều ngày, không phải người dùng bỏ máy.
    assert.ok((await page.evaluate(() => window.qcApi.saveSessionLock({ data:{ minutes:0 } }))).ok);
    const day = await todayIn(page);
    await seedOperationalTest(page);
    await openPage(page,'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    for (const [level,value] of [[1,5.1],[2,15]]) {
      await enterValue(page,day,level,value);
      await page.locator('[data-toast-kind="ok"]',{hasText:'Mức ' + level}).waitFor();
    }
    await serverDay(app,day,0,23);
    await openPage(page,'Tổng quan');
    const banner = page.locator('.dash-devices');
    await banner.getByText('1/1 máy đã chạy · 1/1 XN đủ mức').waitFor();
    const next = await serverDay(app,day,1);
    await banner.getByText('0/1 máy đã chạy · 0/1 XN đủ mức').waitFor({timeout:10000});
    assert.ok((await banner.innerText()).includes(next.split('-').reverse().join('/')));
    const product = await page.evaluate(async () => window.qcApi.saveInventoryAdmin({
      requestId:'test-shift-item',revision:0,draft:{kind:'item',id:'',name:'Vật tư giao ca',category:'Chung',sourceCode:'GC',
        unit:'Hộp',active:true,decimals:0,trackLot:false,trackExpiry:false},
    }));
    assert.ok(product.ok,product.error?.message);
    await openPage(page,'Kho vật tư & hoá chất');
    await page.getByRole('button',{name:'Nhập xuất',exact:true}).click();
    const button = page.getByRole('button',{name:'Nhập kho',exact:true});
    await button.waitFor();
    const following = await serverDay(app,day,2);
    await button.click();
    const modal = page.locator('.stock-move');
    await modal.waitFor();
    const date = modal.locator('input[name="day"]');
    assert.equal(await date.inputValue(),following);
    const pick = modal.getByRole('combobox',{name:'Mặt hàng',exact:true});
    await pick.fill('giao ca');
    await pick.press('Enter');
    await modal.getByLabel('Số lượng nhập',{exact:true}).fill('1');
    await serverDay(app,day,3);
    const save = modal.getByRole('button',{name:'Lưu',exact:true});
    await save.click();
    await page.getByRole('button',{name:'Kiểm tra lại',exact:true}).click();
    assert.equal(await page.evaluate(async () => (await window.qcApi.getInventory()).data.vouchers.length),0);
    await save.click();
    await page.getByRole('button',{name:'Giữ ngày trên phiếu'}).click();
    await modal.waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(async () => (await window.qcApi.getInventory()).data.vouchers.map(v => v.day)),[following]);
    assert.deepEqual(errors,[]);
  } finally { await app.close(); }
});

test('kỹ thuật viên in PDF Westgard và so sánh hoá chất khi không có quyền Báo cáo', {timeout:90000},async () => {
  const {app,page,errors,userDataDir} = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await seedOperationalTest(page);
    await openPage(page,'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await enterValue(page,await todayIn(page),1,5.1);
    await page.locator('[data-toast-kind="ok"]').first().waitFor();
    const tech = {...TECH};
    const comparison = await page.evaluate(async user => {
      const api = window.qcApi;
      const created = await api.createUser({data:{...user,role:'technician',pagePerms:['westgard','reagent']}});
      if (!created.ok) throw new Error(created.error.message);
      const selected = await api.createReagentComparison({data:{name:'Đối chiếu quyền in',unit:'mmol/L'}});
      if (!selected.ok) throw new Error(selected.error.message);
      const id = selected.data.id;
      const rows = Array.from({length:20},(_,i) => [String(10+i),String(10+i*1.01)]);
      const saved = await api.saveReagentRows({id,rows,expectedVersion:selected.data.edit_version});
      if (!saved.ok) throw new Error(saved.error.message);
      return id;
    },tech);
    await page.getByRole('button',{name:'Đăng xuất',exact:true}).click();
    await login(page,tech);
    assert.equal(await page.getByRole('link',{name:'Báo cáo & Biểu mẫu'}).count(),0);
    for (const [label,name] of [['Phân tích Westgard','westgard'],['So sánh hoá chất','reagent']]) {
      const output = path.join(userDataDir,name + '.pdf');
      await app.evaluate(({dialog},filePath) => {
        dialog.showSaveDialog = async () => ({canceled:false,filePath});
      },output);
      await openPage(page,label);
      if (name === 'reagent') await openComparison(page, comparison);
      await page.getByRole('button',{name:'In PDF',exact:true}).click();
      let size = 0;
      for (let i=0; i<100 && size<1000; i++) {
        size = (await stat(output).catch(() => undefined))?.size ?? 0;
        if (size<1000) await page.waitForTimeout(100);
      }
      assert.ok(size>1000,label + ' phải tạo được PDF');
    }
    assert.deepEqual(errors,[]);
  } finally { await app.close(); }
});
