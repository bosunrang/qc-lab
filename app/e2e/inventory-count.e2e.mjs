import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { ADMIN, TECH, bootstrapAndLogin, launchApp, login, openPage } from './helpers.mjs';

test('kiểm kê · xuất bù, kỹ thuật viên đếm, quản trị chốt, báo cáo và huỷ chốt', {timeout:90000}, async () => {
  const {app,page,errors,userDataDir} = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async tech => {
      const api = window.qcApi;
      const created = await api.createUser({data:{...tech,role:'technician',pagePerms:['inventory']}});
      if (!created.ok) throw Error(created.error.message);
      const {data} = await api.getInventory();
      const result = await api.saveInventoryAdmin({requestId:'count-item',revision:data.revision,draft:{
        kind:'item',id:'',name:'Dung dịch thử',category:'Chung',unit:'Hộp',sourceCode:'VT-01',
        active:true,decimals:0,trackLot:true,trackExpiry:true,
      }});
      if (!result.ok) throw Error(result.error.message);
      const posted = await api.saveInventory({requestId:'count-stock',revision:data.revision+1,draft:{
        kind:'in',day:'2025-01-01',number:'',recipient:'',note:'',
        lines:[{itemId:result.data,quantity:'10',lot:'0001',expiry:'2025-12-12'}],
      }});
      if (!posted.ok) throw Error(posted.error.message);
    },TECH);
    const button = name => page.getByRole('button',{name,exact:true});
    const click = name => button(name).click();
    const open = async user => {
      await click('Đăng xuất');
      await login(page,user);
      await openPage(page,'Kho vật tư & hoá chất');
    };
    await open(TECH);
    await click('Nhập xuất');
    await click('Xuất kho');
    const modal = page.locator('.stock-move');
    const product = modal.getByRole('combobox',{name:'Mặt hàng',exact:true});
    await product.fill('VT-01');
    await product.press('Enter');
    // Chọn hàng xong, tiêu điểm chuyển sang số lượng ở khung hình sau. Chờ xong
    // mới gõ ngày, nếu không chữ gõ vào nhầm ô.
    await modal.locator('#stock-move-quantity:focus').waitFor();
    const date = modal.getByLabel('Ngày',{exact:true});
    await date.fill('10/12/2025');
    await date.press('Enter');
    await modal.getByLabel('Số lượng xuất',{exact:true}).fill('2');
    assert.equal(await modal.getByLabel('Số lô',{exact:true}).inputValue(),'0001');
    await click('Lưu');
    await click('Xác nhận ghi phiếu');
    await modal.waitFor({state:'detached'});
    await click('Kiểm kê');
    await click('+ Lập phiếu kiểm kê');
    const editor = page.locator('.stock-count');
    await editor.getByText('8',{exact:true}).waitFor();
    const field = editor.getByLabel('Thực đếm Dung dịch thử · 0001');
    assert.equal(await field.inputValue(),'');
    await click('Lưu nháp');
    await click('Sửa nháp');
    await field.fill('0');
    await editor.getByText('-8',{exact:true}).waitFor();
    await click('Huỷ');
    await click('Tiếp tục sửa');
    assert.equal(await field.inputValue(),'0');
    await field.fill('7');
    await editor.getByLabel('Giải trình Dung dịch thử · 0001').fill('Hư hỏng');
    await click('Lưu nháp');
    await editor.getByText('Hư hỏng',{exact:true}).waitFor();
    assert.equal(await button('Chốt kiểm kê').count(),0);
    await click('Đóng');
    await open(ADMIN);
    await click('Kiểm kê');
    await click('Xem nháp');
    await click('Chốt kiểm kê');
    await click('Xác nhận chốt');
    await editor.waitFor({state:'detached'});
    await click('Tồn kho');
    const balance = page.locator('.stock-lots tbody tr').first();
    assert.deepEqual((await balance.locator('td').allTextContents()).slice(5,10),['0','10','2','-1','7']);
    await click('Kiểm kê');
    await click('KK-000003');
    await editor.getByText('Đã chốt',{exact:true}).waitFor();
    assert.ok((await editor.innerText()).includes(TECH.name));
    assert.equal(await button('Sửa nháp').count(),0);
    const file = join(userDataDir,'count.xlsx');
    await app.evaluate(({session}, path) => {
      globalThis.__countDownload = new Promise(resolve => session.defaultSession.once('will-download', (_event,item) => {
        globalThis.__countExcelName = item.getFilename();
        item.setSavePath(path);
        item.once('done', (_event,state) => resolve(state));
      }));
    },file);
    await click('Thêm thao tác');
    await click('Xuất Excel');
    assert.equal(await app.evaluate(() => globalThis.__countDownload),'completed');
    const {default:ExcelJS} = await import('exceljs');
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(file);
    const sheet = book.getWorksheet('Phiếu kiểm kê');
    assert.equal(sheet.getCell('C4').value,'0001');
    assert.deepEqual(sheet.getRow(4).values.slice(6),[8,7,-1,'Hư hỏng']);
    const pdf = join(userDataDir,'count.pdf');
    await app.evaluate(({dialog},filePath) => {
      dialog.showSaveDialog = async (_win,options) => {
        globalThis.__countPdfName = options.defaultPath;
        return {canceled:false,filePath};
      };
    },pdf);
    await click('Thêm thao tác');
    await click('In PDF');
    for (let i=0;i<100;i++) {
      if (existsSync(pdf) && readFileSync(pdf).subarray(-16).toString().trimEnd().endsWith('%%EOF')) break;
      await page.waitForTimeout(100);
    }
    const [excelName,pdfName] = await app.evaluate(() => [globalThis.__countExcelName,globalThis.__countPdfName]);
    assert.match(pdfName,/^Phiếu kiểm kê - KK-000003 - \d{2}-\d{2}-\d{4}\.pdf$/);
    assert.equal(pdfName,excelName.replace(/\.xlsx$/,'.pdf'));
    const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({data:new Uint8Array(readFileSync(pdf)),useSystemFonts:true});
    try {
      const paper = await (await task.promise).getPage(1);
      const text = (await paper.getTextContent()).items.map(i => i.str).join(' ');
      assert.match(text,/0001/);
      assert.match(text,/Hư hỏng/);
    } finally { await task.destroy(); }
    await click('Huỷ chốt');
    assert.ok(await button('Huỷ chốt').isDisabled());
    await editor.getByLabel('Lý do huỷ chốt').fill('Đếm lại');
    await click('Huỷ chốt');
    await click('Xác nhận huỷ chốt');
    await page.locator('.stock-counts').getByText('Đã huỷ chốt').waitFor();
    await click('Tồn kho');
    assert.equal(await balance.locator('td').nth(8).innerText(),'8');
    assert.deepEqual(errors,[]);
  } finally { await app.close(); }
});

test('kiểm kê · giữ số đang đếm, không tự thêm lô mới và chặn duyệt nháp đã thay đổi', {timeout:60000}, async () => {
  const {app,page,errors} = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const receive = sequence => page.evaluate(async n => {
      const api = window.qcApi;
      const {data} = await api.getInventory();
      let revision = data.revision;
      let itemId = data.items[0]?.id;
      if (!itemId) {
        const result = await api.saveInventoryAdmin({requestId:'count-create',revision:revision++,draft:{
          kind:'item',id:'',name:'Vật tư',category:'Chung',unit:'Hộp',sourceCode:'VT',
          active:true,decimals:0,trackLot:true,trackExpiry:false,
        }});
        if (!result.ok) throw Error(result.error.message);
        itemId = result.data;
      }
      const lines = (n === 2 ? ['A','B'] : ['A']).map(lot => ({itemId,lot,quantity:'3',expiry:''}));
      const result = await api.saveInventory({requestId:'receipt-'+n,revision,draft:{
        kind:'in',day:data.today,number:'',recipient:'',note:'',lines,
      }});
      if (!result.ok) throw Error(result.error.message);
    },sequence);
    await receive(1);
    await openPage(page,'Kho vật tư & hoá chất');
    const button = name => page.getByRole('button',{name,exact:true});
    const click = name => button(name).click();
    await click('Kiểm kê');
    await click('+ Lập phiếu kiểm kê');
    const modal = page.locator('.stock-count');
    const field = modal.getByLabel('Thực đếm Vật tư · A');
    await field.fill('2');
    await modal.getByLabel('Giải trình Vật tư · A').fill('Hỏng');
    await receive(2);
    await click('Cập nhật tồn sổ');
    await modal.getByText('Cũ 3',{exact:true}).waitFor();
    assert.equal(await field.inputValue(),'2');
    assert.equal(await modal.getByLabel('Chọn Vật tư · B').isChecked(),false);
    const saveRevised = async () => {
      await click('Lưu nháp');
      await page.getByRole('dialog',{name:'Cập nhật bản nháp'}).getByRole('button',{name:'Lưu nháp'}).click();
      await button('Chốt kiểm kê').waitFor();
      assert.ok(await button('Chốt kiểm kê').isEnabled());
    };
    await saveRevised();
    await receive(3);
    await modal.getByText(/Sổ kho đã thay đổi/).waitFor();
    assert.ok(await button('Chốt kiểm kê').isDisabled());
    await click('Sửa nháp');
    // Khi ghi và đồng bộ cùng tải lại kho, cho lượt lấy tiêu điểm về sau cùng.
    // Chi tiết phải mở đúng phiên bản vừa lưu, vẫn chặn thay đổi thật ở bước sau.
    await app.evaluate(({ ipcMain }) => {
      const channel = 'inventory:read';
      const read = ipcMain._invokeHandlers.get(channel);
      let calls = 0;
      ipcMain._invokeHandlers.set(channel, async (event, ...args) => {
        const index = ++calls;
        const result = await read(event, ...args);
        if (index === 2) await event.sender.executeJavaScript("window.dispatchEvent(new Event('focus'))");
        if (index >= 3) {
          ipcMain._invokeHandlers.set(channel, read);
          await new Promise(resolve => setTimeout(resolve, 350));
        }
        return result;
      });
    });
    await saveRevised();
    await page.evaluate(async () => {
      const {data} = await window.qcApi.getInventory();
      const count = data.counts[0];
      const result = await window.qcApi.saveInventory({requestId:'count-other-user',revision:data.revision,draft:{
        kind:'countDraft',id:count.id,day:count.day,rows:[{lotId:count.rows[0].lot_id,quantity:'9',note:''}],
      }});
      if (!result.ok) throw Error(result.error.message);
    });
    await modal.getByText(/Phiếu vừa được cập nhật/).waitFor();
    assert.ok(await button('Chốt kiểm kê').isDisabled());
    await click('Đóng');
    await click('Xem nháp');
    assert.ok(await button('Chốt kiểm kê').isEnabled());
    assert.deepEqual(errors,[]);
  } finally { await app.close(); }
});
