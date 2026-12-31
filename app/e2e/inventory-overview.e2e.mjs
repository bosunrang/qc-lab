import { checkColors, checkRoles } from './ui-roles.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';

test('Tồn kho · giữ trọn số nhập, xuất và cuối kỳ khi thay đổi độ rộng bảng', { timeout:60000 }, async () => {
  const { app,page,errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const api = window.qcApi;
      const { data } = await api.getInventory();
      let revision = data.revision;
      async function save(draft) {
        const request = { requestId:'stock-width-' + revision,revision:revision++,draft };
        const result = draft.kind === 'item' ? await api.saveInventoryAdmin(request) : await api.saveInventory(request);
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      }
      const itemId = await save({kind:'item',id:'',name:'Đầu côn 200 µL',category:'Vật tư tiêu hao',
        unit:'Cái',sourceCode:'DC200',active:true,trackLot:true,trackExpiry:true,decimals:0});
      const expiry = new Date(Date.parse(data.today) + 26 * 86400000).toISOString().slice(0,10);
      for (const kind of ['in','out']) {
        await save({kind,day:data.today,number:'',recipient:'',note:'',
          lines:[{itemId,lot:'001126',expiry,quantity:kind === 'in' ? '1000' : '220'}]});
      }
    });
    await page.setViewportSize({width:1280,height:720});
    await openPage(page,'Kho vật tư & hoá chất');
    await page.getByRole('button',{name:'Tồn kho',exact:true}).click();
    const table = page.locator('.stock-lots');
    await table.getByRole('button',{name:/Thẻ kho/}).waitFor();
    assert.deepEqual(await table.locator('thead th').allTextContents(),
      ['STT','Mặt hàng','ĐVT','Số lô','Hạn dùng','Đầu kỳ','Nhập','Xuất','Cuối kỳ','Trạng thái','Thẻ kho']);
    assert.equal(await table.locator('tbody td').count(),11);
    assert.deepEqual((await table.locator('tbody td').allTextContents()).slice(2,4),['Cái','001126']);
    assert.deepEqual((await table.locator('tbody td').allTextContents()).slice(5,9),['0','1.000','220','780']);
    for (const width of [1280,1024]) {
      await page.setViewportSize({width,height:720});
      const layout = await table.evaluate(t => {
        const clipped = [];
        const offCenter = [];
        for (const row of t.rows) {
          for (const cell of Array.from(row.cells).slice(5,9)) {
            const range = document.createRange();
            range.selectNodeContents(cell);
            const rect = range.getBoundingClientRect();
            const box = cell.getBoundingClientRect();
            if (Math.abs(rect.left + rect.width / 2 - box.left - box.width / 2) > 1) offCenter.push(cell.innerText);
            if (rect.height > parseFloat(getComputedStyle(cell).lineHeight) + 1 ||
                rect.left < box.left - 1 || rect.right > box.right + 1) clipped.push(cell.innerText);
          }
        }
        return {clipped,offCenter,overflow:t.parentElement.scrollWidth - t.parentElement.clientWidth};
      });
      assert.deepEqual(layout.clipped,[], 'Số liệu hoặc tiêu đề bị ngắt ở ' + width + ' px');
      assert.deepEqual(layout.offCenter,[], 'Số liệu hoặc tiêu đề chưa căn giữa ở ' + width + ' px');
      if (width === 1280) assert.equal(layout.overflow,0);
    }
    assert.deepEqual(errors,[]);
  } finally {
    await app.close();
  }
});

test('tổng quan kho · đếm đúng mặt hàng, hạn dùng theo lô và mở đúng danh sách', { timeout:60000 }, async () => {
  const { app,page,errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const api = window.qcApi;
      const { data } = await api.getInventory();
      let revision = data.revision;
      async function save(draft) {
        const request = { requestId:'overview-check-' + revision,revision:revision++,draft };
        const result = draft.kind === 'item' ? await api.saveInventoryAdmin(request) : await api.saveInventory(request);
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      }
      const day = delta => new Date(Date.parse(data.today) + delta * 86400000).toISOString().slice(0,10);
      const item = (name,active = true) => save({kind:'item',id:'',name,category:'Chung',unit:'Hộp',
        sourceCode:'VT-' + revision,active,trackLot:true,trackExpiry:true,decimals:0});
      const a = await item('Nhiều lô');
      const b = await item('Đã xuất hết');
      await item('Chưa nhập');
      await item('Ngừng dùng',false);
      const line = (itemId,lot,delta) => ({itemId,lot,expiry:day(delta),quantity:'1'});
      const depleted = [line(a,'A0',1),line(b,'B0',1)];
      await save({kind:'in',day:day(-10),number:'PN-01',recipient:'',note:'',
        lines:[...depleted,line(a,'A1',-1),line(a,'A2',0),line(a,'A3',30),line(a,'A4',31)]});
      await save({kind:'out',day:day(-5),number:'PX-01',recipient:'',note:'',lines:depleted});
    });
    await openPage(page,'Kho vật tư & hoá chất');
    const overview = page.locator('.stock-overview');
    const tabs = page.getByRole('navigation',{name:'Quản lý kho'});
    const back = () => tabs.getByRole('button',{name:'Tổng quan'}).click();
    const cards = page.locator('.stock-summary');
    const cardHeights = () => cards.locator('button > .stat-card').evaluateAll(nodes => nodes.map(el => el.offsetHeight));
    await overview.waitFor();
    for (const width of [1024, 1100, 1200, 1280]) {
      await page.setViewportSize({ width, height: 768 });
      const gap = await overview.locator(':scope > section').evaluateAll(([attention, recent]) =>
        recent.getBoundingClientRect().top - attention.getBoundingClientRect().bottom);
      assert.ok(Math.abs(gap - 16) <= .5, `Hai bảng kho ở ${width}px cách nhau ${gap}px`);
      assert.equal(await overview.locator('.rcfg-list').evaluateAll(lists => lists.filter(el => el.scrollHeight > el.clientHeight + 1).length), 0,
        `Bảng kho ở ${width}px không có thanh cuộn dọc lồng trong trang`);
    }
    // Hai bảng phải chạm đáy khung kho cả khi chỉ có vài dòng.
    await page.setViewportSize({width:1600,height:900});
    assert.deepEqual(await cardHeights(),[64,64,64,64]);
    const bottom = await page.locator('.stock-page').evaluate(el => el.getBoundingClientRect().bottom);
    const edges = await overview.locator('section').evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().bottom));
    assert.equal(edges.length,2);
    assert.ok(edges.every(edge => Math.abs(bottom-edge) < 1));
    assert.deepEqual(await cards.locator('.stat-value').allTextContents(),['3','2','2','1']);
    const attention = overview.getByRole('table',{name:'Mặt hàng cần chú ý'});
    assert.equal(await attention.locator('tbody tr').count(),5);
    assert.deepEqual(await overview.getByRole('table',{name:'Giao dịch gần nhất'}).locator('button').allTextContents(),['PX-01','PN-01']);
    await overview.getByRole('button',{name:'PX-01'}).click();
    const voucher = page.locator('.stock-voucher');
    await voucher.waitFor();
    assert.equal(await voucher.getByRole('button',{name:/Đảo phiếu|Xoá dòng|Sửa dòng/}).count(),0);
    await voucher.getByRole('button',{name:/Chọn dòng 2/}).click();
    await voucher.getByRole('button',{name:'Sửa dòng 2'}).waitFor();
    await voucher.getByRole('button',{name:'Xoá dòng 2'}).waitFor();
    await voucher.getByRole('button',{name:/Chọn dòng 1/}).click();
    await voucher.getByRole('button',{name:'Sửa dòng 1'}).waitFor();
    assert.equal(await voucher.getByRole('button',{name:'Xoá dòng 2'}).count(),0);
    await page.keyboard.press('Escape');
    await attention.getByRole('button',{name:'Chưa nhập'}).click();
    await page.locator('.stock-item-detail').waitFor();
    await checkRoles(page, 'inventory');
    await page.keyboard.press('Escape');
    await attention.getByRole('button',{name:'Nhiều lô'}).first().click();
    await page.locator('.stock-card').waitFor();
    await page.locator('.stock-card').getByRole('button',{name:'PN-01'}).click();
    await voucher.getByRole('button',{name:'Sửa dòng 3'}).waitFor();
    await page.keyboard.press('Escape');
    await voucher.waitFor({state:'detached'});
    await page.keyboard.press('Escape');
    for (const [label,expected] of [
      ['Mặt hàng đang quản lý',['Chưa nhập','Nhiều lô','Đã xuất hết']],
      ['Mặt hàng hết tồn',['Chưa nhập','Đã xuất hết']],
      ['Lô sắp hết hạn',['A2','A3']],
      ['Lô đã hết hạn',['A1']],
    ]) {
      await cards.getByRole('button',{name:new RegExp(label)}).click();
      const cells = page.locator(label.startsWith('Lô') ? '.stock-lots tbody td:nth-child(4)' : '.stock-catalog tbody td:nth-child(2)');
      await cells.first().waitFor();
      assert.deepEqual((await cells.allTextContents()).sort(),expected.sort());
      await back();
    }
    await tabs.getByRole('button', { name: 'Tồn kho' }).click();
    await cards.locator('[data-tone=info]').click();
    assert.deepEqual(await cardHeights(),[64,64,64,64]);
    const tag = page.locator('.stock-lots .tag.info');
    await tag.waitFor();
    assert.equal(await tag.innerText(), 'Còn 31 ngày');
    await checkColors(page, '.stock-lots .tag.info', { color: '--info-text', 'background-color': '--info-surface', 'border-top-color': '--info-border' });
    await back();
    await overview.getByRole('button',{name:'Xem tất cả'}).click();
    await page.locator('.stock-journal').waitFor();
    assert.equal(await page.getByLabel('Kỳ xem',{exact:true}).inputValue(),'all');
    assert.equal(await page.locator('.stock-journal tbody tr').count(),8);
    // A0 còn trên sổ tại ngày nhập bù, nhưng toàn bộ lô đã được xuất ở giao dịch sau.
    const earlier = await page.evaluate(async () => {
      const { data } = await window.qcApi.getInventory();
      return new Date(Date.parse(data.today) - 6 * 86400000).toISOString().slice(0,10).split('-').reverse().join('/');
    });
    await page.getByRole('button',{name:'Xuất kho',exact:true}).click();
    const editor = page.locator('.stock-move');
    await editor.getByLabel('Ngày',{exact:true}).fill(earlier);
    const item = editor.getByRole('combobox',{name:'Mặt hàng',exact:true});
    await item.fill('Nhiều lô');
    await item.press('Enter');
    const available = editor.getByLabel('Số lô',{exact:true});
    await available.locator('option[value="A2"]').waitFor({state:'attached'});
    // A1 đã hết hạn hôm qua nhưng còn hạn tại ngày xuất bù.
    assert.deepEqual(await available.locator('option').allTextContents(),['A1','A2','A3','A4']);
    assert.equal(await available.inputValue(),'A1');
    await editor.getByRole('button',{name:'Huỷ',exact:true}).click();
    await editor.waitFor({state:'detached'});
    const result = await page.evaluate(async () => {
      const { data } = await window.qcApi.getInventory();
      const itemId = data.items.find(i => i.name === 'Nhiều lô').id;
      const lines = Array.from({length:20},(_,i) => ({itemId,lot:'L-'+i,quantity:'1',expiry:data.today}));
      return window.qcApi.saveInventory({requestId:'overview-pagination',revision:data.revision,
        draft:{kind:'in',day:data.today,number:'PN-02',recipient:'',note:'',lines}});
    });
    assert.ok(result.ok,JSON.stringify(result));
    await back();
    const pager = overview.getByRole('navigation',{name:'Phân trang mặt hàng cần chú ý'});
    await pager.waitFor();
    const bounds = await pager.boundingBox();
    assert.equal(await attention.locator('tbody tr').count(),20);
    await pager.getByRole('button',{name:'Trang sau'}).click();
    assert.equal(await attention.locator('tbody tr').count(),5);
    assert.deepEqual(await pager.boundingBox(),bounds);
    const counted = await page.evaluate(async () => {
      const { data } = await window.qcApi.getInventory();
      const lot = data.lots.find(l => l.lot === 'A3');
      return window.qcApi.saveInventoryAdmin({requestId:'overview-counted',revision:data.revision,
        draft:{kind:'count',day:data.today,number:'',recipient:'',note:'Kiểm kê',
          lines:[{itemId:lot.item_id,lot:lot.lot,expiry:lot.expiry,quantity:'4'}]}});
    });
    assert.ok(counted.ok,JSON.stringify(counted));
    await tabs.getByRole('button',{name:'Tồn kho'}).click();
    const stock = page.locator('.stock-lots');
    await stock.getByRole('columnheader',{name:'Điều chỉnh'}).waitFor();
    const row = stock.locator('tbody tr').filter({has:page.getByText('A3',{exact:true})});
    assert.deepEqual((await row.locator('td').allTextContents()).slice(5,10),['0','1','0','3','4']);
    await row.getByRole('button',{name:/Thẻ kho/}).click();
    const card = page.locator('.stock-card');
    await card.getByRole('columnheader',{name:'Điều chỉnh'}).waitFor();
    assert.deepEqual(await card.locator('.stat-value').allTextContents(),['0','1','0','4']);
    await card.getByText('Điều chỉnh trong kỳ 3 Hộp').waitFor();
    await page.keyboard.press('Escape');
    await card.waitFor({state:'detached'});
    // Mất kết nối khi làm mới tồn kho không được xuất số dư cũ.
    await app.evaluate(({ipcMain}) => {
      const handlers = ipcMain._invokeHandlers;
      const read = handlers.get('inventory:read');
      handlers.set('inventory:read', () => {
        handlers.set('inventory:read', read);
        return {ok:false,error:{message:'Lỗi đọc lại tồn kho'}};
      });
    });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const retry = page.getByRole('alert').getByRole('button',{name:'Tải lại'});
    await retry.waitFor();
    const pdf = page.getByRole('button',{name:'In PDF',exact:true});
    const excel = page.getByRole('button',{name:'Xuất Excel',exact:true});
    assert.ok(await pdf.isDisabled() && await excel.isDisabled());
    await retry.click();
    await retry.waitFor({state:'detached'});
    assert.ok(await pdf.isEnabled() && await excel.isEnabled());
    assert.deepEqual(errors,[]);
  } finally {
    await app.close();
  }
});
