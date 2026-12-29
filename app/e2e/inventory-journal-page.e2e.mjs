import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';

test('kho · phân trang phiếu nhiều dòng, xem đúng dòng và xuất đủ cả kỳ', {timeout:90000}, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const api = window.qcApi;
      const { data } = await api.getInventory();
      let revision = data.revision;
      async function save(draft) {
        const request = { requestId:'journal-range-' + revision, revision:revision++, draft };
        const result = draft.kind === 'item' ? await api.saveInventoryAdmin(request) : await api.saveInventory(request);
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      }
      const itemId = await save({kind:'item',id:'',name:'Vật tư kiểm thử',category:'Chung',unit:'Hộp',
        sourceCode:'VT-01',active:true,trackLot:true,trackExpiry:false,decimals:0});
      for (const kind of ['in','out']) {
        const lines = Array.from({length:105}, (_, index) => ({itemId, lot:'L01', expiry:'', quantity:String(index+1)}));
        await save({kind,day:data.today,number:'',recipient:'',note:'Giao ca',lines});
      }
    });
    await openPage(page,'Kho vật tư & hoá chất');
    const click = name => page.getByRole('button',{name,exact:true}).click();
    await click('Nhập xuất');
    const table = page.locator('.stock-journal');
    const rows = table.locator('tbody tr');
    const firstQuantity = rows.first().locator('td').nth(9);
    await rows.nth(49).waitFor();
    await resizeAndWaitForLayout(page, 1366, 768);
    assert.ok(await table.evaluate(el => el.scrollWidth <= el.parentElement.clientWidth + 1),
      'Bảng nhập xuất đủ chỗ cho ghi chú và nút chi tiết ở 1366px');
    await click('Xuất');
    await rows.nth(49).waitFor();
    const note = rows.first().locator('td').nth(10);
    assert.equal(await note.locator(':scope > span').textContent(),'Lô mới · Giao ca');
    await note.getByRole('button',{name:'Chưa so sánh'}).waitFor();
    assert.equal(await table.locator('.stock-comparison').count(),1);
    assert.equal(await table.locator('.stock-new-lot').count(),1);
    await click('Trang sau');
    await firstQuantity.getByText('51',{exact:true}).waitFor();
    assert.equal(await rows.first().locator('td').nth(10).textContent(),'Giao ca');
    assert.equal(await table.locator('.stock-comparison').count(),0);
    assert.equal(await rows.count(),50);
    await rows.first().getByRole('button',{name:/Chi tiết/}).click();
    const drawer = page.locator('.stock-voucher');
    await drawer.getByRole('button',{name:'Lập mới từ dòng 51'}).waitFor();
    await drawer.getByRole('button',{name:'Trang sau'}).click();
    assert.equal(await drawer.getByRole('button',{name:/Sửa dòng|Xoá dòng|Đảo phiếu|Lập mới từ dòng/}).count(),0);
    await drawer.getByRole('button',{name:/Chọn dòng 101 /}).click();
    await drawer.getByRole('button',{name:'Sửa dòng 101'}).waitFor();
    await drawer.locator('.modal-close').click();
    await drawer.waitFor({state:'detached'});
    await firstQuantity.getByText('51',{exact:true}).waitFor();
    async function exportSheet(name, scope = page) {
      const file = join(userDataDir,name + '.xlsx');
      await app.evaluate(({session}, path) => {
        globalThis.__journalDownload = new Promise(resolve => session.defaultSession.once('will-download', (_event,item) => {
          item.setSavePath(path);
          item.once('done', (_event,state) => resolve(state));
        }));
      },file);
      await scope.getByRole('button',{name:'Xuất Excel',exact:true}).click();
      assert.equal(await app.evaluate(() => globalThis.__journalDownload),'completed');
      const {default:ExcelJS} = await import('exceljs');
      const book = new ExcelJS.Workbook();
      await book.xlsx.readFile(file);
      assert.deepEqual(book.worksheets.map(sheet => sheet.name),[name]);
      return book.worksheets[0];
    }
    await click('Thêm thao tác');
    const sheet = await exportSheet('Lịch sử xuất kho');
    assert.equal(sheet.autoFilter,'A4:M109');
    assert.equal(sheet.getCell('I109').value,105);
    assert.equal(sheet.getCell('J5').value,'Lô mới · Giao ca');
    assert.equal(sheet.getCell('J55').value,'Giao ca');
    await click('Thêm thao tác');
    await click('Sổ kiểm soát VTTH');
    const form = page.getByRole('dialog',{name:'Sổ kiểm soát VTTH'});
    await form.getByText('105 / 105',{exact:true}).waitFor();
    await form.locator('.modal-close').click();
    await form.waitFor({state:'detached'});
    await firstQuantity.getByText('51',{exact:true}).waitFor();
    await rows.nth(2).getByRole('button',{name:/Chi tiết/}).click();
    await drawer.getByRole('button',{name:'Sửa dòng 53',exact:true}).click();
    assert.equal(await page.getByLabel('Ghi chú',{exact:true}).inputValue(),'Giao ca');
    await page.getByLabel('Số lượng xuất',{exact:true}).fill('42');
    await click('Lưu thay đổi');
    await table.locator('tr.stock-current td').nth(9).getByText('42',{exact:true}).waitFor();
    assert.equal(await firstQuantity.innerText(),'51');
    assert.equal(await rows.nth(2).locator('td').nth(9).innerText(),'42');
    await click('Tồn kho');
    await page.locator('.stock-lots').getByRole('button',{name:/Thẻ kho/}).click();
    const card = page.locator('.stock-card');
    const ledger = card.locator('.stock-ledger');
    await ledger.waitFor();
    assert.deepEqual((await ledger.locator('th').allTextContents()).slice(-3),['Tồn','Ghi chú','Người tạo']);
    assert.ok(await ledger.evaluate(el => el.scrollWidth <= el.parentElement.clientWidth + 1));
    assert.ok(await ledger.locator('th').nth(1).evaluate(el => el.offsetWidth <= 112));
    assert.equal(await ledger.locator('.stock-new-lot').count(),0);
    // Sau 105 dòng nhập, lần xuất đầu tiên nằm ở dòng thứ sáu của trang 3.
    const next = card.getByRole('button',{name:'Trang sau'});
    await next.click();
    await next.click();
    const notes = ledger.locator('tbody td:nth-last-child(2)');
    assert.equal(await ledger.locator('.stock-new-lot').count(),1);
    assert.equal(await notes.nth(5).innerText(),'Lô mới · Giao ca');
    assert.equal(await notes.nth(6).innerText(),'Giao ca');
    const report = await exportSheet('Thẻ kho',card);
    assert.equal(report.rowCount,211);
    const columns = report.getRow(1).values;
    const balance = columns.indexOf('Tồn');
    assert.equal(columns[balance+1],'Ghi chú');
    assert.equal(report.getRow(107).getCell(balance+1).value,'Lô mới · Giao ca');
    assert.equal(report.getRow(108).getCell(balance+1).value,'Giao ca');
    assert.equal(report.lastRow.getCell(balance).value,11);
    assert.deepEqual(errors,[]);
  } finally {
    await app.close();
  }
});
