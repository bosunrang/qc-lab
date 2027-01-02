import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { ADMIN, TECH, bootstrapAndLogin, launchApp, login, openPage, resizeAndWaitForLayout } from './helpers.mjs';
import { checkRowColors } from './ui-roles.mjs';
import { checkDropdownColors } from './dropdown-colors.mjs';
import { checkExportIcons } from './export-icons.mjs';

async function checkStockHeaders(dialog) {
  const header = dialog.locator('.modal-h');
  await header.waitFor();
  assert.equal(await header.locator('h3:first-child').count(),1);
  assert.equal(await header.locator('h3 > *').count(),0);
  assert.equal(await header.getByRole('button',{name:'Đóng hộp thoại'}).count(),1);
  assert.equal(await dialog.locator('.rcfg-title > *').count(),0);
}

// Đo phần tử chứa chữ đầu tiên để bắt cả ô có dòng phụ hoặc thẻ b bên trong.
async function checkStockEmphasis(table, ...names) {
  const fonts = await table.locator('tbody tr').first().evaluate((row, headers) => {
    const columns = [...row.closest('table').tHead.rows[0].cells].map(th => th.innerText);
    return headers.map(name => {
      const cell = row.cells[columns.indexOf(name)];
      if (!cell) return [name, 'Thiếu cột'];
      const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
      const style = getComputedStyle(text?.parentElement || cell);
      return [name, style.fontSize, style.fontWeight];
    });
  }, names);
  assert.deepEqual(fonts, names.map(name => [name, '13.5px', '700']));
}

test('kho chung · thêm hàng, 51 lô, xuất theo hạn, thẻ kho và bảo toàn lịch sử sử dụng', { timeout:120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    // Duy trì tốc độ vẽ trong lúc đo màu và nhập liên tục nhiều lô ở cửa sổ nền.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
    await bootstrapAndLogin(page);
    await openPage(page,'Báo cáo & Biểu mẫu');
    await page.locator('.report-template-summary').click();
    const vtth = page.locator('.report-template-fields').filter({hasText:'Sổ kiểm soát VTTH'});
    await page.waitForFunction(() => document.getElementById('reportFormCode-vtth')?.value === 'BMQL 05-13-25');
    await vtth.getByLabel('Mã biểu mẫu',{exact:true}).fill('BM-VT-02');
    await vtth.getByLabel('Phiên bản',{exact:true}).fill('2.1');
    await vtth.getByLabel('Ngày hiệu lực',{exact:true}).fill('01/12/2026');
    await vtth.getByRole('button',{name:'Lưu',exact:true}).click();
    await page.waitForFunction(async () => (await window.qcApi.getReportTemplateSettings()).vtth.effectiveDate === '2026-12-01');
    await openPage(page,'Kho vật tư & hoá chất');
    const click = name => page.getByRole('button',{ name,exact:true }).last().click();
    const modal = page.locator('.stock-modal');
    const inQty = modal.getByLabel('Số lượng nhập',{exact:true});
    const outQty = modal.getByLabel('Số lượng xuất',{exact:true});
    const onHand = modal.getByLabel('Số lượng tồn',{exact:true});
    const table = page.locator('.stock-page .stock-table');
    const drawer = page.getByRole('dialog',{name:'Chi tiết mặt hàng',exact:true});
    const edit = drawer.getByRole('button',{name:'Sửa mặt hàng',exact:true});
    const remove = drawer.getByRole('button',{name:'Xoá mặt hàng',exact:true});
    await click('Danh mục');
    assert.deepEqual(await table.locator('thead th').allInnerTexts(),['STT','Mặt hàng','ĐVT','Mã hàng','Nhóm','Đơn vị cung cấp','Tình trạng','']);
    assert.equal(await table.getByRole('columnheader',{name:'Chi tiết'}).count(),1);
    await click('+ Thêm mặt hàng');
    await checkStockHeaders(modal);
    await click('Lưu');
    const invalidName = modal.locator('input[name="name"][aria-invalid="true"]:focus');
    await invalidName.waitFor();
    await modal.locator('.field').filter({has:page.locator('input[name="name"]')}).getByRole('alert').waitFor();
    await invalidName.fill('Vật tư thử');
    await modal.getByRole('alert').waitFor({state:'detached'});
    const advanced = modal.getByRole('button',{name:'Thiết lập nâng cao'});
    const decimals = modal.getByLabel('Số chữ số thập phân');
    assert.equal(await advanced.getAttribute('aria-expanded'),'false');
    assert.equal(await modal.getByLabel('Mã nội bộ').count(),0);
    assert.equal(await modal.locator('input:visible').count(),5);
    const fields = await modal.locator('.stock-item-fields input').evaluateAll(inputs => inputs.map(i => {
      const { x,y,width } = i.getBoundingClientRect();
      return { x,y,width };
    }));
    assert.equal(fields[1].y,fields[2].y);
    assert.equal(fields[3].y,fields[4].y);
    assert.ok(fields[0].y < fields[1].y && fields[1].y < fields[3].y);
    assert.ok(fields[0].width > fields[1].width * 1.9);
    assert.equal(await decimals.isVisible(),false);
    await advanced.press('Enter');
    assert.equal(await decimals.inputValue(),'0');
    assert.equal(await modal.locator('input[type=checkbox]:checked').count(),3);
    await decimals.selectOption('2');
    await advanced.click();
    for (const [name,value] of [['Tên mặt hàng','Vật tư thử'],['Nhóm','Tiêu hao'],['ĐVT','Hộp'],['Mã hàng','00125'],['Đơn vị cung cấp','Nhà cung cấp Ánh Dương']]) {
      await modal.getByLabel(name,{ exact:true }).fill(value);
    }
    await click('Lưu');
    await table.getByText('Vật tư thử',{exact:true}).waitFor();
    assert.deepEqual((await table.locator('tbody td').allInnerTexts()).slice(0,7),['1','Vật tư thử','Hộp','00125','Tiêu hao','Nhà cung cấp Ánh Dương','Đang dùng']);
    await click('Chi tiết Vật tư thử');
    await edit.click();
    assert.equal(await advanced.getAttribute('aria-expanded'),'false');
    assert.equal(await modal.locator('input:visible').count(),5);
    for (const label of ['ĐVT','Nhóm','Đơn vị cung cấp']) {
      const input = modal.getByRole('combobox',{name:label,exact:true});
      await input.click();
      const selected = modal.getByRole('option',{selected:true}).filter({visible:true}).first();
      await selected.waitFor();
      assert.equal(await selected.innerText(),await input.inputValue());
      await selected.hover();
      await checkDropdownColors(selected, '--accent', '--on-accent');
      await input.press('Escape');
      assert.equal(await modal.getByRole('listbox').count(),0);
    }
    await advanced.click();
    assert.equal(await decimals.inputValue(),'2');
    await modal.getByLabel('Đang dùng',{exact:true}).uncheck();
    await advanced.click();
    await modal.getByLabel('Đơn vị cung cấp',{exact:true}).fill('Nhà cung cấp Đại Phát');
    await modal.getByLabel('Mã hàng',{exact:true}).fill('');
    await click('Lưu');
    await table.getByText('Nhà cung cấp Đại Phát',{exact:true}).waitFor();
    assert.equal(await table.locator('tbody td').nth(3).innerText(),'VT-00001');
    const status = table.locator('tbody td:nth-child(7)');
    assert.equal(await status.innerText(),'Ngừng dùng');
    await drawer.getByText('Ngừng dùng',{exact:true}).waitFor();
    await drawer.getByText('Nhà cung cấp Đại Phát',{exact:true}).waitFor();
    await edit.click();
    await advanced.click();
    await modal.getByLabel('Đang dùng',{exact:true}).check();
    await click('Lưu');
    await status.getByText('Đang dùng',{exact:true}).waitFor();
    await drawer.getByText('Đang dùng',{exact:true}).waitFor();
    await drawer.getByRole('button',{name:'Đóng hộp thoại'}).click();
    const savedItem = await page.evaluate(async () => (await window.qcApi.getInventory()).data.items[0]);
    assert.equal(savedItem.code,'VT-00001');
    assert.equal(savedItem.decimals,2);
    await page.getByLabel('Tìm trong kho').fill('dai phat');
    assert.equal(await table.locator('tbody tr').count(),1);
    await page.getByLabel('Tìm trong kho').fill('anh duong');
    await table.locator('tbody tr').waitFor({ state:'detached' });
    assert.equal(await table.locator('tbody tr').count(),0);
    await page.getByLabel('Tìm trong kho').fill('');
    await click('+ Thêm mặt hàng');
    await modal.getByLabel('Tên mặt hàng',{exact:true}).fill('Mặt hàng nhập nhầm');
    const unit = modal.getByLabel('ĐVT',{exact:true});
    await unit.fill('hop');
    const suggested = modal.getByRole('listbox').getByRole('option',{name:'Hộp'});
    await checkDropdownColors(suggested, '--surface', '--text-primary');
    await unit.press('ArrowDown');
    await checkDropdownColors(suggested, '--surface-subtle', '--accent');
    await unit.press('Enter');
    assert.equal(await unit.inputValue(),'Hộp');
    await unit.fill('H');
    await unit.press('Escape');
    assert.equal(await unit.inputValue(),'H','Giữ nguyên chữ vừa gõ khi đóng gợi ý');
    await modal.getByLabel('ĐVT',{exact:true}).fill('Cái');
    await modal.getByLabel('Nhóm',{exact:true}).fill('Nhóm thử');
    await click('Lưu');
    await table.getByText('Mặt hàng nhập nhầm',{exact:true}).waitFor();
    const category = page.getByLabel('Nhóm mặt hàng');
    await category.selectOption('Nhóm thử');
    const inspect = table.getByRole('button',{name:'Chi tiết Mặt hàng nhập nhầm'});
    assert.equal(await table.locator('tbody button').count(),1);
    await inspect.click();
    await drawer.getByText('Chưa có lô hàng.').waitFor();
    assert.equal(await drawer.locator('..').getAttribute('data-placement'),'right');
    assert.equal(await drawer.locator('.stock-item-info').getByText('Cái',{exact:true}).count(),1);
    assert.deepEqual(await drawer.locator('.stat-value').allInnerTexts(),['0','0','0']);
    await page.keyboard.press('Escape');
    await drawer.waitFor({state:'detached'});
    assert.equal(await category.inputValue(),'Nhóm thử');
    assert.ok(await inspect.evaluate(el => el === document.activeElement));
    await inspect.click();
    await edit.click();
    await modal.getByLabel('Nhóm',{exact:true}).fill('Nhóm đổi tên');
    await click('Lưu');
    await drawer.getByText('Nhóm đổi tên',{exact:true}).waitFor();
    await drawer.getByRole('button',{name:'Đóng hộp thoại'}).click();
    assert.equal(await category.inputValue(),'');
    assert.equal(await table.locator('tbody tr').count(),2);
    await category.selectOption('Nhóm đổi tên');
    await inspect.click();
    await remove.click();
    await click('Huỷ');
    assert.ok(await drawer.isVisible());
    assert.equal((await page.evaluate(async () => (await window.qcApi.getInventory()).data.items)).length,2);
    await remove.click();
    await page.getByRole('dialog',{name:'Xoá mặt hàng',exact:true}).getByRole('button',{name:'Xoá mặt hàng'}).click();
    await drawer.waitFor({state:'detached'});
    await table.getByText('Vật tư thử',{exact:true}).waitFor();
    await inspect.waitFor({state:'detached'});
    assert.equal(await category.inputValue(),'');
    assert.equal(await table.locator('tbody tr').count(),1);
    assert.equal((await page.evaluate(async () => (await window.qcApi.getInventory()).data.items)).length,1);
    const result = await page.evaluate(async () => {
      const {data} = await window.qcApi.getInventory();
      const lines = Array.from({length:51},(_,i) => ({
        itemId:data.items[0].id,lot:'00'+(100+i),quantity:'5',expiry:i === 1 ? '2098-12-31' : '2099-12-31',
      }));
      return window.qcApi.saveInventory({ requestId:'test-in-0001',revision:data.revision,
        draft:{kind:'in',lines,number:'PN-01',day:data.today,recipient:'',note:''} });
    });
    assert.ok(result.ok,result.error?.message);
    await click('Tồn kho');
    await table.getByText('00101',{exact:true}).waitFor();
    const stockPeriod = page.locator('.stock-page').getByLabel('Kỳ xem',{exact:true});
    assert.deepEqual(await stockPeriod.locator('option').allTextContents(),['Toàn bộ','Khoảng ngày']);
    assert.equal(await stockPeriod.inputValue(),'all');
    const lotFilter = page.getByLabel('Tình trạng tồn kho',{exact:true});
    assert.deepEqual(await lotFilter.locator('option').allTextContents(),['Lô còn tồn','Lô hết tồn','Tất cả lô']);
    assert.equal(await lotFilter.inputValue(),'inStock');
    assert.deepEqual(await page.locator('.stock-page .rcfg-toolbar > button.btn').allTextContents(),['In PDF','Xuất Excel']);
    await checkExportIcons(page.locator('.stock-page .rcfg-toolbar'), { spreadsheet: 1, print: 1 });
    assert.equal(await page.getByRole('button',{name:/^(Nhập kho|Xuất kho)$/}).count(),0);
    assert.equal(await page.locator('.stock-page .stock-step, .stock-page .datebox').count(),0);
    await checkStockEmphasis(table, 'STT', 'Mặt hàng', 'Cuối kỳ');
    await click('Danh mục');
    await checkStockEmphasis(table, 'Mặt hàng');
    await page.getByLabel('Tìm trong kho').fill('dai phat');
    await click('Chi tiết Vật tư thử');
    await remove.click();
    await page.getByText('Không thể xoá mặt hàng',{exact:true}).waitFor();
    await click('Đã hiểu');
    await drawer.getByText('Nhà cung cấp Đại Phát').waitFor();
    await checkStockHeaders(drawer);
    assert.equal(await drawer.locator('.stock-item-info').getByText('Hộp',{exact:true}).count(),1);
    assert.deepEqual(await drawer.locator('.stat-value').allInnerTexts(),['255','255','51']);
    const lotTable = drawer.locator('.stock-item-lots');
    const recent = drawer.locator('.stock-item-recent');
    assert.equal(await lotTable.locator('tbody tr').count(),50);
    assert.equal(await recent.locator('tbody tr').count(),1);
    assert.deepEqual((await recent.locator('tbody td').allInnerTexts()).slice(1),['PN-01','Nhập','51 lô','255']);
    await lotTable.getByRole('button',{name:'Trang sau'}).click();
    await lotTable.getByRole('button',{name:'Thẻ kho lô 00150'}).click();
    const card = page.getByRole('dialog',{name:'Thẻ kho · Vật tư thử',exact:true});
    await card.waitFor();
    await checkExportIcons(card, { spreadsheet: 1, print: 1 });
    assert.equal(await card.getByLabel('Chọn lô thẻ kho').locator('option:checked').innerText(),'Lô 00150');
    await page.keyboard.press('Escape');
    await card.waitFor({state:'detached'});
    assert.equal(await lotTable.locator('tbody tr').count(),1);
    await click('Xem thẻ kho');
    await card.waitFor();
    assert.equal(await card.getByLabel('Chọn lô thẻ kho').inputValue(),'');
    assert.equal(await card.getByLabel('Kỳ xem').inputValue(),'all');
    await page.keyboard.press('Escape');
    await card.waitFor({state:'detached'});
    await recent.getByRole('button',{name:'PN-01'}).click();
    const voucher = page.getByRole('dialog',{name:'Nhập kho · PN-01',exact:true});
    await voucher.waitFor();
    await page.keyboard.press('Escape');
    await voucher.waitFor({state:'detached'});
    await drawer.getByRole('button',{name:'Đóng hộp thoại'}).click();
    assert.equal(await page.getByLabel('Tìm trong kho').inputValue(),'dai phat');
    await click('Tồn kho');
    assert.equal(await table.locator('tbody tr').count(),50);
    await page.locator('.stock-page .table-pagination button').last().click();
    assert.equal(await table.locator('tbody td').first().innerText(),'51');
    await table.locator('.row-action').first().click();
    await page.locator('.stock-card').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.stock-card').waitFor({state:'detached'});
    assert.equal(await table.locator('tbody td').first().innerText(),'51');
    await page.getByLabel('Tìm trong kho').fill('00101');
    assert.equal(await table.locator('tbody td').first().innerText(),'1');
    await click('Nhập xuất');
    await click('Xuất kho');
    await checkStockHeaders(modal);
    await modal.locator('.search-select input').fill('vat tu');
    assert.equal(await modal.locator('[role=option] small').first().innerText(),'VT-00001');
    await page.getByRole('option',{name:'Vật tư thử'}).first().click();
    const outgoingLot = modal.getByLabel('Số lô',{exact:true});
    assert.equal(await outgoingLot.inputValue(),'00101');
    assert.equal(await outgoingLot.locator('option:checked').innerText(),'00101');
    assert.equal(await onHand.isDisabled(),true);
    assert.equal(await onHand.inputValue(),'5');
    assert.doesNotMatch(await modal.locator('.stock-move-fields').innerText(),/Hộp/);
    assert.equal(await modal.getByLabel('Hạn dùng',{exact:true}).inputValue(),'31/12/2098');
    await outQty.fill('6');
    await click('Lưu');
    await modal.locator('input[name="quantity"][aria-invalid="true"]:focus').waitFor();
    await modal.locator('.field').filter({has:page.locator('input[name="quantity"]')}).getByRole('alert').waitFor();
    await outQty.fill('2');
    await modal.getByRole('alert').waitFor({state:'detached'});
    assert.match(await modal.getByRole('status').filter({hasText:'Tồn sau xuất'}).innerText(),/Tồn sau xuất 3 Hộp/);
    await click('Lưu');
    await modal.waitFor({state:'detached'});
    await click('Tồn kho');
    await page.getByLabel('Tìm trong kho').fill('00101');
    await table.getByText('3',{exact:true}).waitFor();
    await table.locator('.row-action').first().click();
    await page.locator('.stock-card .stock-link').last().click();
    const issue = page.locator('.stock-voucher');
    await issue.getByRole('button',{name:'Sửa phiếu',exact:true}).waitFor();
    assert.equal(await issue.getByRole('button',{name:'Ghi sổ sử dụng'}).count(),0);
    assert.equal(await issue.getByRole('button',{name:'Xoá phiếu'}).count(),1);
    assert.equal(await issue.getByRole('button',{name:'Lập mới tương tự'}).count(),1);
    // Mô phỏng phiếu cũ đã ghi sử dụng để kiểm tra khoá sửa, xoá và xuất Excel.
    const legacyUsage = await page.evaluate(async () => {
      const {data} = await window.qcApi.getInventory();
      const line = data.lines.find(l => l.delta < 0);
      return window.qcApi.saveInventory({requestId:'test-legacy-usage',revision:data.revision,draft:{
        kind:'usage',id:'',lineId:line.id,quantity:'1',opened:data.today,ended:'',operator:'Thủ kho',result:'',evidence:'',note:'',
      }});
    });
    assert.ok(legacyUsage.ok,legacyUsage.error?.message);
    const data = await page.evaluate(async () => (await window.qcApi.getInventory()).data);
    assert.equal(data.usages.length,1);
    assert.equal(data.usages[0].result,'');
    assert.equal(data.lines.length,52);
    await page.locator('.stock-card .modal-close').last().click();
    await page.locator('.stock-card .modal-close').last().click();
    await click('Nhập xuất');
    assert.equal(await page.locator('.stock-log-toolbar .rcfg-title').innerText(),'Lịch sử nhập xuất');
    assert.equal(await page.locator('.stock-log-toolbar .rcfg-title > *').count(),0);
    const actions = page.locator('.stock-log-actions');
    for (const name of ['Xuất huỷ', 'Nhập kho', 'Xuất kho', 'Thêm thao tác']) {
      assert.equal(await actions.getByRole('button', { name, exact: true }).locator('svg').count(), 1, name);
    }
    assert.equal(await page.getByRole('button',{name:'Nhập từ Excel'}).count(),0);
    const more = page.getByRole('button',{name:'Thêm thao tác',exact:true});
    const period = page.locator('.stock-period select');
    assert.deepEqual(await period.locator('option').allTextContents(),['Hôm nay','Khoảng ngày','Toàn bộ']);
    assert.equal(await period.inputValue(),'today');
    assert.equal(await page.locator('.stock-period .datebox, .stock-period .stock-step').count(),0);
    await period.click();
    const hovered = period.locator('option:enabled:not(:checked)').first();
    await hovered.waitFor();
    const rect = await hovered.boundingBox();
    await page.mouse.move(rect.x + rect.width/2, rect.y + rect.height/2);
    await checkDropdownColors(hovered, '--surface-subtle', '--accent');
    await checkDropdownColors(period.locator('option:checked'), '--accent', '--on-accent');
    await page.keyboard.press('Escape');
    const options = page.getByRole('group',{name:'Xuất báo cáo nhập xuất'});
    const exportButton = page.getByRole('button',{name:'Xuất Excel',exact:true});
    const printButton = page.getByRole('button',{name:'In PDF',exact:true});
    assert.equal(await options.count(),0);
    await more.click();
    assert.deepEqual(await options.getByRole('button').allTextContents(),['In PDF','Xuất Excel']);
    await checkExportIcons(options, { spreadsheet: 1, print: 1 });
    await checkDropdownColors(printButton, '--surface', '--text-primary');
    await page.keyboard.press('Tab');
    assert.ok(await printButton.evaluate(el => el === document.activeElement));
    await checkDropdownColors(printButton, '--surface-subtle', '--accent');
    await exportButton.hover();
    await checkDropdownColors(exportButton, '--surface-subtle', '--accent');
    await page.keyboard.press('Tab');
    assert.ok(await exportButton.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');
    assert.equal(await options.count(),0);
    assert.ok(await more.evaluate(el => el === document.activeElement));
    const exportNames = new Map();
    function checkName(name, filename, extension) {
      assert.ok(filename.endsWith(extension),filename);
      const base = filename.slice(0,-extension.length);
      assert.match(base,/\d{2}-\d{2}-\d{4}$/);
      if (exportNames.has(name)) assert.equal(base,exportNames.get(name));
      exportNames.set(name,base);
    }
    async function exportExcel(name, drawer) {
      const file = join(userDataDir, name + '.xlsx');
      await app.evaluate(({session}, path) => {
        globalThis.__stockDownload = new Promise(resolve => session.defaultSession.once('will-download', (_event,item) => {
          globalThis.__stockFilename = item.getFilename();
          item.setSavePath(path);
          item.once('done', (_event,state) => resolve(state));
        }));
      }, file);
      if (!drawer && await more.count()) await more.click();
      await (drawer ? drawer.getByRole('button',{name:'Xuất Excel'}) : exportButton).click();
      await options.waitFor({state:'detached'});
      assert.equal(await app.evaluate(() => globalThis.__stockDownload), 'completed');
      const {default:ExcelJS} = await import('exceljs');
      const book = new ExcelJS.Workbook();
      await book.xlsx.readFile(file);
      const filename = await app.evaluate(() => globalThis.__stockFilename);
      assert.ok(filename.startsWith(book.worksheets[0].name + ' - '),filename);
      checkName(name,filename,'.xlsx');
      return book;
    }
    async function exportPdf(name, drawer) {
      const file = join(userDataDir,name + '.pdf');
      await app.evaluate(({dialog},filePath) => {
        dialog.showSaveDialog = async (_win,options) => {
          globalThis.__stockPdfName = options.defaultPath;
          return {canceled:false,filePath};
        };
      },file);
      if (!drawer && await more.count()) await more.click();
      await (drawer ? drawer.getByRole('button',{name:'In PDF'}) : printButton).click();
      await options.waitFor({state:'detached'});
      // Electron có thể đã tạo tệp nhưng vẫn đang ghi nội dung PDF.
      let bytes;
      for (let i=0; i<100; i++) {
        if (existsSync(file)) {
          const content = readFileSync(file);
          if (content.subarray(-16).toString().trimEnd().endsWith('%%EOF')) {
            bytes = new Uint8Array(content);
            break;
          }
        }
        await page.waitForTimeout(100);
      }
      assert.ok(bytes,'Chưa ghi xong tệp ' + name + '.pdf');
      checkName(name,await app.evaluate(() => globalThis.__stockPdfName),'.pdf');
      const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = getDocument({data:bytes,useSystemFonts:true});
      try {
        const pdf = await task.promise;
        const pages = [];
        for (let n=1; n<=pdf.numPages; n++) {
          const paper = await pdf.getPage(n);
          assert.ok(paper.view[2] > paper.view[3], 'Báo cáo kho in ngang');
          pages.push((await paper.getTextContent()).items.map(item => item.str).join(' '));
        }
        return pages;
      } finally { await task.destroy(); }
    }
    const columns = ['Ngày','Người thực hiện','Mặt hàng','ĐVT','Mã hàng','Nhóm','Loại','Số lô','Hạn dùng','Số lượng','Ghi chú',''];
    assert.deepEqual(await table.locator('thead th').allInnerTexts(),columns);
    await checkStockEmphasis(table, 'Mặt hàng', 'Số lượng');
    assert.equal(await table.locator('tbody tr').count(),50);
    const fullReport = await exportExcel('tat-ca');
    assert.equal(fullReport.worksheets.length,1);
    assert.equal(fullReport.worksheets[0].getCell('A1').value,'LỊCH SỬ NHẬP XUẤT');
    assert.equal(fullReport.getWorksheet('Lịch sử nhập xuất').autoFilter,'A4:M56');
    assert.equal(fullReport.worksheets[0].getCell('G56').value,'00150');
    const printed = await exportPdf('tat-ca');
    assert.ok(printed.length > 1);
    assert.match(printed[0],/Lịch sử nhập xuất/);
    assert.match(printed.join(' '),/00150/);
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    for (const width of [1050, 1366, 1680]) {
      await resizeAndWaitForLayout(page, width, viewport.height);
      const sizes = await table.evaluate(el => {
        const row = el.tBodies[0].rows[0];
        return {
          item: row.cells[2].offsetWidth, unit: row.cells[3].offsetWidth,
          quantityVisible: row.cells[9].getBoundingClientRect().right <= row.cells[11].getBoundingClientRect().left + 1,
          metadataVisible: row.cells[4].offsetWidth > 0 || row.querySelector('.stock-journal-meta').offsetWidth > 0,
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      assert.ok(sizes.quantityVisible && sizes.metadataVisible, `Số lượng, mã và nhóm hàng phải đọc được ngay ở ${width}px: ${JSON.stringify(sizes)}`);
      assert.ok(sizes.item >= 150 && sizes.item > sizes.unit * 2, `Cột mặt hàng quá hẹp ở ${width}px`);
      assert.equal(sizes.pageOverflow, 0, 'Cuộn ngang trong bảng, giữ nguyên bề rộng trang');
      await more.click();
      await printButton.click({trial:true});
      await page.locator('.stock-log-toolbar .rcfg-title').click();
      assert.equal(await options.count(),0);
    }
    await page.setViewportSize(viewport);
    const search = page.getByLabel('Tìm trong kho');
    await search.fill('không có phiếu này');
    await more.click();
    assert.equal(await exportButton.isDisabled(),true);
    assert.equal(await printButton.isDisabled(),true);
    await exportButton.hover();
    await checkDropdownColors(exportButton, '--surface', '--text-disabled');
    await search.fill('lo moi');
    assert.deepEqual(await table.locator('tbody td:nth-child(11)').allInnerTexts(),['Lô mới\nChưa so sánh']);
    await search.fill('quan tri e2e 00101');
    assert.equal(await options.count(),0);
    assert.deepEqual(await table.locator('tbody td:nth-child(2)').allInnerTexts(),[ADMIN.name,ADMIN.name]);
    await click('Nhập');
    await more.click();
    assert.deepEqual(await options.getByRole('button').allTextContents(),['In PDF','Xuất Excel']);
    await page.keyboard.press('Escape');
    const receiptPdf = await exportPdf('nhap');
    assert.match(receiptPdf[0],/Lịch sử nhập kho/);
    assert.match(receiptPdf[0],/quan tri e2e 00101/);
    await click('Xuất');
    const outReport = await exportExcel('xuat');
    assert.equal(outReport.worksheets[0].getCell('A1').value,'LỊCH SỬ XUẤT KHO');
    assert.doesNotMatch(outReport.worksheets[0].getCell('A2').value,/Xuất kho/);
    assert.equal(outReport.getWorksheet('Lịch sử xuất kho').autoFilter,'A4:M5');
    assert.match(outReport.worksheets[0].getCell('A2').value,/quan tri e2e 00101/);
    assert.equal(outReport.worksheets[0].getCell('J5').value,'Lô mới');
    assert.equal(outReport.worksheets[0].getCell('K5').value,ADMIN.name);
    assert.deepEqual(outReport.worksheets.map(s => s.name),['Lịch sử xuất kho']);
    const savedLab = await page.evaluate(() => window.qcApi.saveLabProfile({data:{name:'Bệnh viện An Bình',dept:'Khoa Xét nghiệm'}}));
    assert.ok(savedLab.ok,savedLab.error?.message);
    await more.click();
    assert.deepEqual(await options.getByRole('button').allTextContents(),['In PDF','Xuất Excel','Sổ kiểm soát VTTH']);
    await options.getByRole('button',{name:'Sổ kiểm soát VTTH'}).click();
    const form = page.getByRole('dialog',{name:'Sổ kiểm soát VTTH'});
    await form.waitFor();
    await checkExportIcons(form, { spreadsheet: 1, print: 1 });
    assert.equal(await form.locator('..').getAttribute('data-placement'),'right');
    assert.equal(await form.locator('tbody tr').count(),1);
    assert.match(await form.innerText(), /quan tri e2e 00101/);
    assert.equal(await form.locator('.stock-control-unit dd').innerText(),'Bệnh viện An Bình');
    assert.equal(await form.locator('.stock-control-settings .tag').innerText(),'BM-VT-02');
    const selectAll = form.getByRole('checkbox',{name:'Chọn tất cả các dòng xuất'});
    await selectAll.uncheck();
    await checkRowColors(page, '.stock-control-table tbody tr');
    assert.ok(await form.getByRole('button',{name:'In PDF'}).isDisabled());
    assert.ok(await form.getByRole('button',{name:'Xuất Excel'}).isDisabled());
    await form.locator('tbody input[type=checkbox]').check();
    await checkRowColors(page, '.stock-control-table tbody tr', '--table-row-selected-bg');
    const useDay = form.getByLabel('Dùng ngày xuất làm ngày mở hộp');
    assert.ok(!await useDay.isChecked());
    await useDay.check();
    const room = form.getByRole('combobox',{name:'Phòng xét nghiệm',exact:true});
    assert.equal(await room.inputValue(),'');
    assert.equal(await room.getAttribute('maxlength'),'120');
    // Đổi khoa khi sổ đang mở để kiểm tra thông tin được lấy tại thời điểm xuất.
    const updatedLab = await page.evaluate(() => window.qcApi.saveLabProfile({data:{name:'Bệnh viện An Bình',dept:'Sinh hoá'}}));
    assert.ok(updatedLab.ok,updatedLab.error?.message);
    const defaultBook = await exportExcel('so-kiem-soat-mac-dinh',form);
    assert.equal(defaultBook.worksheets[0].getCell('B4').value,'Sinh hoá');
    assert.match(defaultBook.worksheets[0].getCell('A7').value,/^Phòng xét nghiệm: \.+$/);
    await room.fill('  Huyết học  ');
    await room.press('Tab');
    await room.fill('Phòng số 2');
    await form.getByLabel('Loại vật tư').selectOption({label:'Thuốc thử'});
    const operator = form.getByRole('combobox',{name:'Người thực hiện'});
    const operatorList = form.getByRole('listbox',{name:'Gợi ý Người thực hiện'});
    assert.equal(await operator.inputValue(),'');
    await operator.fill('  Nguyễn Minh An  ');
    await operator.press('Tab');
    await operator.fill('Người thử');
    await form.locator('tbody input[type=text]').fill('Ghi chú thử');
    const book = await exportExcel('so-kiem-soat',form);
    assert.deepEqual(book.worksheets.map(s => s.name),['Sổ kiểm soát VTTH']);
    const control = book.worksheets[0];
    assert.equal(control.getCell('G2').value,'Mã tài liệu: BM-VT-02');
    assert.equal(control.getCell('G3').value,'Phiên bản: 2.1');
    assert.equal(control.getCell('G4').value,'Ngày hiệu lực: 01/12/2026');
    assert.equal(control.getCell('B3').value,'Bệnh viện An Bình');
    assert.equal(control.getCell('B4').value,'Sinh hoá');
    assert.equal(control.getCell('A7').value,'Phòng xét nghiệm: Phòng số 2');
    assert.equal(control.getCell('C10').value,'00101');
    assert.ok(control.getCell('D10').value instanceof Date);
    assert.ok(!control.getCell('F10').value && !control.getCell('H10').value);
    assert.equal(control.getCell('G10').value,'Người thử');
    assert.equal(control.getCell('I10').value,'Ghi chú thử');
    assert.equal(control.getCell('E7').value,'☒ Thuốc thử');
    const [controlPage] = await exportPdf('so-kiem-soat',form);
    for (const label of ['Mã tài liệu: BM-VT-02','Phiên bản: 2.1','Ngày hiệu lực: 01/12/2026','Bệnh viện An Bình','Sinh hoá','Phòng xét nghiệm: Phòng số 2','00101','Người thử','Ghi chú thử','TRƯỞNG PXN']) {
      assert.ok(controlPage.includes(label),label);
    }
    assert.equal(await page.evaluate(async () => (await window.qcApi.getLabProfile()).dept),'Sinh hoá');
    await form.getByRole('button',{name:'Đóng hộp thoại'}).click();
    await form.waitFor({state:'detached'});
    await more.click();
    await options.getByRole('button',{name:'Sổ kiểm soát VTTH'}).click();
    assert.equal(await room.inputValue(),'');
    await room.click();
    const roomList = form.getByRole('listbox',{name:'Gợi ý Phòng xét nghiệm'});
    await roomList.waitFor();
    assert.deepEqual(await roomList.getByRole('option').allTextContents(),['Phòng số 2','Huyết học']);
    await room.fill('huyet');
    await roomList.getByRole('option',{name:'Huyết học'}).click();
    assert.equal(await room.inputValue(),'Huyết học');
    await room.press('Tab');
    await room.click();
    await roomList.waitFor();
    assert.deepEqual(await roomList.getByRole('option').allTextContents(),['Huyết học','Phòng số 2']);
    await room.press('Escape');
    assert.equal(await operator.inputValue(),'');
    await operator.click();
    await operatorList.waitFor();
    const suggestions = await operatorList.getByRole('option').allTextContents();
    assert.deepEqual(suggestions.slice(0,2),['Người thử','Nguyễn Minh An']);
    assert.ok(suggestions.includes(ADMIN.name));
    assert.ok(!suggestions.includes('Huyết học'));
    await operator.fill('nguyen minh');
    await operatorList.getByRole('option',{name:'Nguyễn Minh An',exact:true}).click();
    assert.equal(await operator.inputValue(),'Nguyễn Minh An');
    await operator.press('Tab');
    await operator.fill(ADMIN.name.toUpperCase());
    await operator.press('Tab');
    await operator.click();
    await operatorList.waitFor();
    const recentOperators = await operatorList.getByRole('option').allTextContents();
    assert.deepEqual(recentOperators.slice(0,3),[ADMIN.name.toUpperCase(),'Nguyễn Minh An','Người thử']);
    assert.equal(recentOperators.filter(name => name.toLowerCase() === ADMIN.name.toLowerCase()).length,1);
    await operator.press('Escape');
    await form.getByRole('button',{name:'Đóng hộp thoại'}).click();
    await form.waitFor({state:'detached'});
    assert.equal((await page.evaluate(async () => (await window.qcApi.getInventory()).data)).revision,data.revision);
    const filteredPdf = await exportPdf('xuat');
    assert.match(filteredPdf[0],/Lịch sử xuất kho/);
    assert.match(filteredPdf[0],/quan tri e2e 00101/);
    assert.match(filteredPdf[0],/Vật tư thử/);
    assert.match(filteredPdf[0],/Lô\s+mới/);
    assert.doesNotMatch(filteredPdf[0],/PN-01|00150/);
    await search.clear();
    assert.equal(await table.locator('tbody tr').count(),1);
    const compactJournal = await table.locator('.stock-journal-meta').isVisible();
    const itemFields = compactJournal ? ['Vật tư thử\nVT-00001 · Tiêu hao','Hộp'] : ['Vật tư thử','Hộp','VT-00001','Tiêu hao'];
    assert.deepEqual((await table.locator('tbody td:visible').allInnerTexts()).slice(1),
      [ADMIN.name,...itemFields,'Xuất','00101','31/12/2098','2','Lô mới\nChưa so sánh','']);
    await table.getByRole('button',{name:/Chi tiết .*00101/}).click();
    await page.getByText('Phiếu đã ghi sổ sử dụng nên không thể sửa hoặc xoá.').waitFor();
    assert.equal(await page.locator('.stock-voucher .stock-new-lot').innerText(),'Lô mới');
    assert.equal(await page.locator('.stock-voucher .stock-item-remove').count(),0);
    await click('Lập mới tương tự');
    assert.equal(await onHand.inputValue(),'3');
    assert.equal(await outQty.inputValue(),'2');
    await click('Huỷ');
    await click('Nhập');
    await page.locator('.stock-page .table-pagination button').last().click();
    assert.equal(await table.locator('tbody tr').count(),1);
    const inReport = await exportExcel('nhap');
    assert.equal(inReport.worksheets[0].name,'Lịch sử nhập kho');
    assert.equal(inReport.worksheets.length,1);
    assert.equal(inReport.worksheets[0].getCell('A1').value,'LỊCH SỬ NHẬP KHO');
    assert.equal(inReport.worksheets[0].autoFilter,'A4:M55');
    assert.equal(inReport.worksheets[0].getCell('I56').result,255);
    assert.equal(await table.locator('tbody td').nth(columns.indexOf('Số lô')).innerText(),'00150');
    await table.getByText('00150').click();
    await page.locator('.stock-card tr.stock-current').getByText('00150').waitFor();
    await click('Lập mới từ dòng 51');
    assert.equal(await modal.getByLabel('Số lô').inputValue(),'00150');
    await click('Huỷ');
    await page.getByLabel('Tìm trong kho').fill('PN-01 00101');
    assert.equal(await table.locator('tbody tr').count(),1);
    await click('Nhập kho');
    await checkStockHeaders(modal);
    const offset = await modal.evaluate(el => el.querySelector('.modal-h h3').getBoundingClientRect().left
      - el.querySelector('.stock-move-fields').getBoundingClientRect().left);
    assert.ok(Math.abs(offset) < 1, 'Tiêu đề Nhập kho thẳng lề với các ô nhập');
    async function chooseItem() {
      const input = modal.getByRole('combobox',{name:'Mặt hàng',exact:true});
      await input.fill('VT-00001');
      await input.press('Enter');
    }
    await chooseItem();
    const incomingLot = modal.getByRole('combobox',{name:'Số lô',exact:true});
    await incomingLot.fill('0010');
    const lotChoice = modal.getByRole('listbox').getByRole('option',{name:'00101',exact:true});
    await lotChoice.hover();
    await checkDropdownColors(lotChoice, '--surface-subtle', '--accent');
    await lotChoice.click();
    assert.equal(await incomingLot.inputValue(),'00101');
    assert.equal(await modal.getByLabel('Hạn dùng',{exact:true}).isDisabled(),true);
    await inQty.fill('1,25');
    await modal.getByLabel('Ghi chú').fill('Bổ sung');
    await click('Lưu và tiếp tục');
    await modal.locator('#stock-move-item:placeholder-shown').waitFor();
    await chooseItem();
    await modal.getByLabel('Số lô').fill('00101');
    assert.equal(await onHand.inputValue(),'4,25');
    assert.doesNotMatch(await modal.locator('.stock-move-fields').innerText(),/Hộp/);
    assert.equal(await modal.getByLabel('Ghi chú').inputValue(),'');
    await incomingLot.fill('00002');
    const expiry = modal.getByLabel('Hạn dùng',{exact:true});
    assert.equal(await expiry.inputValue(),'');
    await expiry.fill('31/10/2099');
    await inQty.fill('3');
    assert.equal(await onHand.inputValue(),'0');
    await click('Lưu');
    await modal.waitFor({state:'detached'});
    await table.getByText('00002',{exact:true}).waitFor();
    await click('Tất cả');
    await page.getByLabel('Tìm trong kho').fill('bo sung');
    assert.equal(await table.locator('tbody tr').count(),1);
    assert.equal(await table.locator('tbody td').nth(columns.indexOf('Số lượng')).innerText(),'1,25');
    assert.equal(await page.locator('.stock-log-toolbar').getByRole('button',{name:/^(Tuỳ chọn khác|Tồn đầu|Kiểm kê)$/}).count(),0);
    assert.equal(await page.getByRole('navigation',{name:'Quản lý kho'}).getByRole('button',{name:'Kiểm kê',exact:true}).count(),1);
    assert.equal(await page.getByLabel(/^(Người ghi|Loại phiếu khác)$/).count(),0);
    await click('Xuất');
    assert.equal(await table.locator('tbody tr').count(),0);
    await click('Tất cả');
    assert.equal(await table.locator('tbody tr').count(),1);
    await click('Xuất kho');
    await chooseItem();
    const lotOptions = await outgoingLot.locator('option').allTextContents();
    assert.deepEqual(lotOptions.slice(0,3),['00101','00002','00100'],'Lô có hạn gần nhất đứng đầu, không kèm số lượng tồn');
    await outgoingLot.selectOption('00002');
    assert.equal(await outgoingLot.locator('option:checked').innerText(),'00002');
    assert.equal(await onHand.inputValue(),'3');
    await outQty.fill('1');
    await outQty.press('Control+Enter');
    await modal.locator('#stock-move-item:placeholder-shown').waitFor();
    await click('Huỷ');
    await click('Xuất');
    assert.equal(await table.locator('tbody tr').count(),2);
    assert.equal(await table.locator('tbody td').nth(columns.indexOf('Số lô')).innerText(),'00002');
    await table.getByRole('button',{name:/Chi tiết .*Lô 00002$/}).click();
    await click('Sửa phiếu');
    assert.equal(await onHand.inputValue(),'2');
    assert.equal(await onHand.isDisabled(),true);
    await outQty.fill('3');
    assert.equal(await modal.getByRole('alert').count(),0);
    assert.equal(await modal.getByText(/Tồn sau|Khi lưu, kho/).count(),0);
    await outQty.fill('4');
    await modal.getByRole('alert').filter({hasText:/tối đa 3/}).waitFor();
    await click('Huỷ');
    await page.locator('.stock-voucher .modal-close').click();
    const after = await page.evaluate(async () => (await window.qcApi.getInventory()).data);
    assert.equal(after.lines.length,55);
    assert.equal(after.vouchers.length,5);
    await click('Tất cả');
    await page.getByLabel('Kỳ xem').selectOption('all');
    await click('Nhập kho');
    await chooseItem();
    const yesterday = new Date(Date.parse(after.today) - 86400000).toISOString().slice(0,10).split('-').reverse().join('/');
    await modal.getByLabel('Ngày',{exact:true}).fill(yesterday);
    await modal.getByLabel('Số lô').fill('00003');
    await expiry.fill('01/11/2099');
    await inQty.fill('2');
    await inQty.press('Enter');
    await modal.waitFor({state:'detached'});
    await table.locator('tr.stock-current').getByText('00003').waitFor();
    assert.equal(await table.locator('tbody tr').count(),6);
    assert.equal(await table.locator('tbody tr').last().locator('td').first().innerText(),yesterday);
    const journalCount = page.getByRole('navigation',{name:'Phân trang giao dịch'}).getByRole('status');
    await period.selectOption('today');
    assert.match(await journalCount.innerText(),/\/ 55 giao dịch$/,'Hôm nay không hiện phiếu hôm qua');
    await period.selectOption('range');
    const startDay = page.getByLabel('Từ ngày',{exact:true});
    const endDay = page.getByLabel('Đến ngày',{exact:true});
    await startDay.fill(yesterday);
    await startDay.press('Enter');
    await endDay.fill(yesterday);
    await endDay.press('Enter');
    assert.equal(await table.locator('tbody tr').count(),1);
    assert.equal(await table.locator('tbody td').first().innerText(),yesterday);
    await period.selectOption('all');
    assert.equal(await page.locator('.stock-period .datebox').count(),0);
    assert.match(await journalCount.innerText(),/\/ 56 giao dịch$/);
    await click('Tồn kho');
    const previousLot = table.locator('tbody tr').filter({hasText:'00003'});
    const balances = async () => (await previousLot.locator('td').allInnerTexts()).slice(5,9);
    assert.deepEqual(await balances(),['0','2','0','2']);
    await stockPeriod.selectOption('range');
    assert.equal(await page.locator('.stock-page .stock-step').count(),0);
    const today = after.today.split('-').reverse().join('/');
    assert.equal(await endDay.inputValue(),today);
    await startDay.fill(today);
    await startDay.press('Enter');
    assert.deepEqual(await balances(),['2','0','0','2'],'Lô nhập hôm qua trở thành tồn đầu kỳ hôm nay');
    await startDay.fill(yesterday);
    await startDay.press('Enter');
    await endDay.fill(yesterday);
    await endDay.press('Enter');
    assert.equal(await table.locator('tbody tr').count(),1,'Loại các lô nhập sau ngày kết thúc');
    assert.deepEqual(await balances(),['0','2','0','2']);
    const pastStock = (await exportExcel('ton-theo-ngay')).getWorksheet('Tồn kho theo lô');
    assert.equal(pastStock.autoFilter,'A4:M5');
    assert.ok(pastStock.getCell('A2').value.includes(yesterday));
    assert.equal(pastStock.getCell('F5').value,'00003');
    assert.deepEqual(pastStock.getRow(5).values.slice(8,12),[0,2,0,2]);
    assert.equal(pastStock.getCell('M5').value,(Date.parse('2099-11-01') - Date.parse(after.today)) / 86400000 + 1);
    await click('Nhập xuất');
    assert.equal(await period.inputValue(),'all','Nhập xuất giữ kỳ riêng');
    await click('Tồn kho');
    assert.equal(await endDay.inputValue(),yesterday);
    await stockPeriod.selectOption('all');
    assert.equal(await page.locator('.stock-page .datebox').count(),0);
    assert.equal(await table.locator('tbody tr').count(),50);
    const stockSheet = (await exportExcel('ton-tat-ca')).getWorksheet('Tồn kho theo lô');
    assert.deepEqual(stockSheet.getRow(4).values.slice(1),['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm','LOT','HSD','Tồn đầu','Nhập','Xuất','Tồn cuối','Trạng thái','Số ngày']);
    assert.equal(stockSheet.autoFilter,'A4:M57');
    assert.equal(stockSheet.getCell('F57').value,'00150');
    const stockPages = await exportPdf('ton-tat-ca');
    assert.ok(stockPages.length > 1);
    assert.match(stockPages[0],/Báo cáo tồn kho/i);
    assert.match(stockPages.join(' '),/00150/);
    await table.getByRole('button',{name:/Thẻ kho Vật tư thử/}).first().click();
    await card.waitFor();
    const cardReport = await exportExcel('the-kho',card);
    assert.equal(cardReport.worksheets[0].name,'Thẻ kho');
    await exportPdf('the-kho',card);
    await page.keyboard.press('Escape');
    await card.waitFor({state:'detached'});
    await click('Danh mục');
    await click('Chi tiết Vật tư thử');
    await drawer.waitFor();
    assert.equal(await recent.locator('tbody tr').count(),5);
    assert.equal(await recent.locator('tbody td').nth(2).innerText(),'Xuất');
    assert.equal(await recent.getByText(yesterday).count(),0);
    await page.keyboard.press('Escape');
    await drawer.waitFor({state:'detached'});
    await click('Nhập xuất');
    await page.getByLabel('Kỳ xem').selectOption('all');
    await search.fill('00003');
    const inspectLot = table.getByRole('button',{name:/Chi tiết .*Lô 00003$/});
    const originalNumber = (await inspectLot.getAttribute('aria-label')).split(' · ')[0].replace('Chi tiết ','');
    await inspectLot.click();
    const detail = page.locator('.stock-voucher');
    await detail.getByRole('button',{name:'Sửa phiếu'}).click();
    assert.equal(await inQty.inputValue(),'2');
    assert.equal(await onHand.isDisabled(),true);
    const box = await inQty.boundingBox();
    const stockBox = await onHand.boundingBox();
    assert.ok(box.x < stockBox.x && box.y === stockBox.y);
    await inQty.fill('4');
    assert.equal(await onHand.inputValue(),'2');
    assert.equal(await modal.getByText(/Tồn sau|Khi lưu, kho/).count(),0);
    await modal.getByLabel('Ghi chú').fill('Đã cập nhật');
    assert.equal(await modal.getByLabel(/Lý do/).count(),0);
    await click('Lưu thay đổi');
    await modal.waitFor({state:'detached'});
    await table.getByText('Đã cập nhật').waitFor();
    assert.equal(await table.locator('tbody tr').filter({hasText:'Đã cập nhật'}).locator('td').nth(columns.indexOf('Số lượng')).innerText(),'4');
    await inspectLot.click();
    const deleteVoucher = detail.getByRole('button',{name:'Xoá phiếu'});
    await deleteVoucher.click();
    const confirmation = page.getByRole('dialog',{name:/^Xoá phiếu · /});
    await confirmation.getByText(/Lô 00003/).waitFor();
    assert.equal(await confirmation.locator('textarea,input').count(),0);
    await confirmation.getByRole('button',{name:'Huỷ'}).click();
    await confirmation.waitFor({state:'detached'});
    await deleteVoucher.click();
    await confirmation.getByRole('button',{name:'Xác nhận xoá'}).click();
    await detail.waitFor({state:'detached'});
    await search.fill('Đã cập nhật');
    await table.locator('tbody tr').waitFor({state:'detached'});
    await search.fill('00003');
    assert.equal(await inspectLot.count(),0);
    await search.fill(originalNumber);
    assert.equal(await inspectLot.count(),1);
    await table.getByText('Đã thay thế',{exact:true}).waitFor();
    await search.fill('da thay the');
    assert.equal(await inspectLot.count(),1);
    await search.fill('Đã xoá');
    assert.equal(await inspectLot.count(),1);
    await table.getByText('Đã xoá',{exact:true}).waitFor();
    await search.clear();
    assert.equal(await inspectLot.count(),0);
    await click('Xuất kho');
    await chooseItem();
    await modal.getByLabel('Số lô').selectOption('00100');
    await outQty.fill('5');
    await click('Lưu');
    await modal.waitFor({state:'detached'});
    await click('Tồn kho');
    await search.fill('0010');
    await table.getByText('00100',{exact:true}).waitFor({state:'detached'});
    assert.equal(await table.locator('tbody tr').count(),9);
    await lotFilter.selectOption('empty');
    assert.deepEqual(await table.locator('tbody td:nth-child(4)').allInnerTexts(),['00100']);
    assert.equal(await table.locator('tbody td:nth-child(9)').innerText(),'0');
    const emptyStock = (await exportExcel('lo-het-ton')).getWorksheet('Tồn kho theo lô');
    assert.match(emptyStock.getCell('A2').value,/Lô hết tồn.*0010/);
    assert.equal(emptyStock.autoFilter,'A4:M5');
    assert.equal(emptyStock.getCell('K5').value,0);
    const emptyPdf = await exportPdf('lo-het-ton');
    assert.match(emptyPdf[0],/00100/);
    assert.doesNotMatch(emptyPdf[0],/00101/);
    await lotFilter.selectOption('all');
    assert.equal(await table.locator('tbody tr').count(),10);
    await page.locator('.stock-summary').getByRole('button',{name:/Đã hết hạn/}).click();
    assert.equal(await lotFilter.inputValue(),'inStock');
    assert.equal(await table.locator('tbody tr').count(),0);
    assert.ok(await exportButton.isDisabled() && await printButton.isDisabled());
    await lotFilter.selectOption('all');
    assert.equal(await table.locator('tbody tr').count(),10);
    await lotFilter.selectOption('inStock');
    assert.equal(await table.locator('tbody tr').count(),9);
    const tabs = page.getByRole('navigation',{name:'Quản lý kho'}).getByRole('button');
    assert.deepEqual(await tabs.allInnerTexts(),['Tổng quan','Nhập xuất','Tồn kho','Kiểm kê','Danh mục']);
    assert.deepEqual(errors,[]);
  } finally {
    await app.close();
  }
});

test('kho chung · không tự đổi lô sau khi nhập số lượng nếu có lô mới hạn gần hơn', async () => {
  const {app,page,errors} = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const addLot = (lot,expiry) => page.evaluate(async ({lot,expiry}) => {
      const api = window.qcApi;
      const {data} = await api.getInventory();
      let revision = data.revision;
      let itemId = data.items[0]?.id;
      if (!itemId) {
        const result = await api.saveInventoryAdmin({requestId:'test-lot-item',revision:revision++,draft:{
          kind:'item',id:'',name:'Vật tư thử',category:'Chung',unit:'Hộp',sourceCode:'VT-01',
          active:true,decimals:0,trackLot:true,trackExpiry:true,
        }});
        if (!result.ok) throw Error(result.error.message);
        itemId = result.data;
      }
      const posted = await api.saveInventory({requestId:'test-lot-' + lot,revision,draft:{
        kind:'in',day:data.today,number:'',recipient:'',note:'',lines:[{itemId,quantity:'5',lot,expiry}],
      }});
      if (!posted.ok) throw Error(posted.error.message);
    },{lot,expiry});
    await addLot('001','2099-01-01');
    await openPage(page,'Kho vật tư & hoá chất');
    const click = name => page.getByRole('button',{name,exact:true}).click();
    await click('Nhập xuất');
    await click('Xuất kho');
    const modal = page.locator('.stock-move');
    const product = modal.getByRole('combobox',{name:'Mặt hàng',exact:true});
    await product.fill('VT-01');
    await product.press('Enter');
    const lot = modal.getByLabel('Số lô',{exact:true});
    assert.equal(await lot.inputValue(),'001');
    await modal.getByLabel('Số lượng xuất',{exact:true}).fill('2');
    await addLot('002','2098-01-01');
    await modal.getByRole('button',{name:'Đã kiểm tra lại'}).waitFor();
    assert.deepEqual(await lot.locator('option').allTextContents(),['002','001']);
    assert.equal(await lot.inputValue(),'001');
    await click('Đã kiểm tra lại');
    await click('Lưu');
    await modal.waitFor({state:'detached'});
    const data = await page.evaluate(async () => (await window.qcApi.getInventory()).data);
    assert.equal(data.lines.find(l => l.delta === -2000).lot_id,data.lots.find(l => l.lot === '001').id);
    assert.deepEqual(errors,[]);
  } finally {
    await app.close();
  }
});

async function chooseInventoryExcel(page) {
  await page.getByRole('button',{name:'Thêm thao tác',exact:true}).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button',{name:'Nhập từ Excel',exact:true}).click();
  const dialog = await chooser;
  assert.equal(await page.locator('.stock-modal').count(),0);
  return dialog;
}

test('kho chung · chọn trực tiếp tệp danh mục, đổi tệp và huỷ xem trước không ghi vào kho', async () => {
  const {default:ExcelJS} = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Product_Master');
  sheet.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm']);
  sheet.addRow([1,'Sản phẩm A','Hộp','001','Chung']);
  const {app,page,errors} = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page,'Kho vật tư & hoá chất');
    await page.getByRole('button',{name:'Danh mục',exact:true}).click();
    const modal = page.locator('.stock-modal');
    await (await chooseInventoryExcel(page)).setFiles([]);
    assert.equal(await modal.count(),0);
    await (await chooseInventoryExcel(page)).setFiles({name:'danh-muc.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:await book.xlsx.writeBuffer()});
    await modal.getByText('Sản phẩm A',{exact:true}).waitFor();
    assert.ok(await modal.getByRole('button',{name:'Nhập danh mục'}).isEnabled());
    sheet.getCell('B2').value = 'Sản phẩm B';
    const chooser = page.waitForEvent('filechooser');
    await modal.getByRole('button',{name:'Đổi tệp'}).click();
    await (await chooser).setFiles({name:'moi.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:await book.xlsx.writeBuffer()});
    await modal.getByText('Sản phẩm B',{exact:true}).waitFor();
    assert.equal(await modal.getByText('Sản phẩm A',{exact:true}).count(),0);
    await modal.getByRole('button',{name:'Huỷ'}).click();
    await modal.waitFor({state:'detached'});
    assert.equal(await page.evaluate(async () => (await window.qcApi.getInventory()).data.items.length),0);
    assert.deepEqual(errors,[]);
  } finally {
    await app.close();
  }
});

test('kho chung · chỉ thẻ Danh mục cho nhập Excel, giữ xuất báo cáo và không sinh phiếu', async () => {
  const {default:ExcelJS} = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Product_Master');
  sheet.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm']);
  sheet.addRow([1,'Điện cực','Cái','0001','Điện giải']);
  const {app,page,errors} = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page,'Kho vật tư & hoá chất');
    const button = name => page.getByRole('button',{name,exact:true});
    await button('Nhập xuất').click();
    await page.locator('.stock-log-toolbar').waitFor();
    assert.equal(await button('Nhập từ Excel').count(),0);
    assert.equal(await page.locator('.stock-page input[type=file]').count(),0);
    await button('Thêm thao tác').click();
    const options = page.getByRole('group',{name:'Xuất báo cáo nhập xuất'});
    assert.deepEqual(await options.getByRole('button').allTextContents(),['In PDF','Xuất Excel']);
    await page.keyboard.press('Escape');
    await button('Danh mục').click();
    assert.equal(await button('Nhập từ Excel').count(),0);
    assert.equal(await button('Xuất Excel').count(),0);
    await button('Thêm thao tác').click();
    const catalog = page.getByRole('group',{name:'Thao tác danh mục'});
    assert.deepEqual(await catalog.getByRole('button').allTextContents(),['Nhập từ Excel','Xuất Excel']);
    assert.equal(await button('Nhập từ Excel').locator('[data-icon="spreadsheet-import"]').count(),1);
    assert.equal(await button('Xuất Excel').locator('[data-icon="spreadsheet"]').count(),1);
    assert.ok(await button('Xuất Excel').isDisabled());
    await page.keyboard.press('Escape');
    await (await chooseInventoryExcel(page)).setFiles({
      name:'danh-muc.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:await book.xlsx.writeBuffer(),
    });
    const modal = page.getByRole('dialog',{name:'Nhập danh mục từ Excel'});
    await modal.getByText('Điện cực',{exact:true}).waitFor();
    await modal.getByRole('button',{name:'Nhập danh mục'}).click();
    await page.getByRole('dialog',{name:'Xác nhận nhập danh mục'}).getByRole('button',{name:'Nhập danh mục'}).click();
    await button('Hoàn tất').click();
    await page.locator('.stock-catalog').getByText('Điện cực',{exact:true}).waitFor();
    await button('Thêm thao tác').click();
    assert.ok(await button('Xuất Excel').isEnabled());
    const data = await page.evaluate(async () => (await window.qcApi.getInventory()).data);
    assert.equal(data.items[0].source_code,'0001');
    assert.equal(data.vouchers.length,0);
    assert.deepEqual(errors,[]);
  } finally {
    await app.close();
  }
});

test('kho chung · kỹ thuật viên tạo phiếu, quản trị sửa, lịch sử vẫn tìm theo người tạo', {timeout:90_000}, async () => {
  const {app,page,errors} = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const tech = {...TECH};
    const created = await page.evaluate(user => window.qcApi.createUser({data:{
      ...user,role:'technician',pagePerms:['inventory'],
    }}),tech);
    assert.ok(created.ok,created.error?.message);
    const product = await page.evaluate(async () => {
      const {data} = await window.qcApi.getInventory();
      return window.qcApi.saveInventoryAdmin({requestId:'test-creator-item',revision:data.revision,draft:{
        kind:'item',id:'',name:'Vật tư kiểm tra',category:'Chung',sourceCode:'VT-01',unit:'Hộp',
        active:true,decimals:0,trackLot:false,trackExpiry:false,
      }});
    });
    assert.ok(product.ok,product.error?.message);
    const logout = page.getByRole('button',{name:'Đăng xuất',exact:true});
    await logout.click();
    await login(page,tech);
    await openPage(page,'Kho vật tư & hoá chất');
    await page.getByRole('button',{name:'Danh mục',exact:true}).click();
    await page.getByRole('button',{name:'Thêm thao tác',exact:true}).click();
    const catalog = page.getByRole('group',{name:'Thao tác danh mục'});
    assert.deepEqual(await catalog.getByRole('button').allTextContents(),['Xuất Excel']);
    assert.equal(await page.locator('.stock-page input[type=file]').count(),0);
    await page.keyboard.press('Escape');
    const posted = await page.evaluate(async itemId => {
      const {data} = await window.qcApi.getInventory();
      return window.qcApi.saveInventory({requestId:'test-creator-voucher',revision:data.revision,draft:{
        kind:'in',day:data.today,number:'PN-01',recipient:'',note:'',lines:[{itemId,quantity:'2',lot:'',expiry:''}],
      }});
    },product.data);
    assert.ok(posted.ok,posted.error?.message);
    await logout.click();
    await login(page,ADMIN);
    await openPage(page,'Kho vật tư & hoá chất');
    await page.getByRole('button',{name:'Nhập xuất',exact:true}).click();
    const table = page.locator('.stock-journal');
    const detail = page.locator('.stock-voucher');
    const inspect = table.getByRole('button',{name:/^Chi tiết /});
    await inspect.click();
    assert.equal(await detail.getByText('Người sửa gần nhất').count(),0);
    await detail.getByRole('button',{name:'Sửa phiếu'}).click();
    await page.getByLabel('Số lượng nhập',{exact:true}).fill('4');
    await page.getByRole('button',{name:'Lưu thay đổi'}).click();
    await table.getByText('4',{exact:true}).waitFor();
    assert.equal(await table.locator('tbody td:nth-child(2)').innerText(),tech.name);
    const search = page.getByLabel('Tìm trong kho');
    await search.fill('quan tri');
    assert.equal(await inspect.count(),0);
    await search.fill('ky thuat vien');
    await inspect.click();
    const vouchers = await page.evaluate(async () => (await window.qcApi.getInventory()).data.vouchers);
    const original = vouchers.find(v => v.id === posted.data);
    const revised = vouchers.find(v => v.replaces_id === original.id);
    const field = name => detail.locator('dt').filter({hasText:name}).locator('..').locator('dd');
    assert.equal(await field('Người tạo phiếu').innerText(),tech.name);
    assert.equal(await field('Người sửa gần nhất').innerText(),ADMIN.name);
    assert.equal(await field('Thời gian tạo').locator('time').getAttribute('datetime'),original.created_at);
    assert.equal(await field('Thời gian sửa gần nhất').locator('time').getAttribute('datetime'),revised.created_at);
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'detached'});
    await page.getByRole('navigation',{name:'Quản lý kho'}).getByRole('button',{name:'Tồn kho'}).click();
    await page.locator('.stock-lots').getByRole('button',{name:/Thẻ kho/}).click();
    const card = page.locator('.stock-card');
    await card.getByRole('columnheader',{name:'Người tạo'}).waitFor();
    assert.equal(await card.locator('tbody tr td:last-child').innerText(),tech.name);
    assert.deepEqual(errors,[]);
  } finally {
    await app.close();
  }
});
