import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    return next(specifier + '.ts', context);
  }
  return next(specifier, context);
} });
const { inventoryPrint, controlPrint } = await import('../renderer/pages/inventory/print.ts');
const { makeControlReport } = await import('../renderer/pages/inventory/control-report.ts');
const { LANDSCAPE_TABLE_CSS, signatureBlock } = await import('../renderer/lib/print-document.ts');
const lab = { name:'Đơn vị A & B', dept:'Khoa xét nghiệm', address:'Địa chỉ thử', logo_data:'data:image/png;base64,AA==' };
const vtth = { formCode:'VT & 07', version:'2.0', effectiveDate:'' };
globalThis.window = { qcApi:{ getLabProfile:async () => lab, getReportTemplateSettings:async () => ({vtth}) } };

test('PDF kho dùng khung in chung và chỉ căn trái tiêu đề, dữ liệu tên sản phẩm', async () => {
  for (const name of ['Tên sản phẩm','Mặt hàng','Tên mặt hàng']) {
    const html = await inventoryPrint({
      title:'Tồn kho', subtitle:'Lô còn tồn', headers:['Ngày',name,'LOT','Tồn cuối','Ghi chú'],
      rows:[['16/12/2026','Vật tư <A>','00123',1.25,'Thử']],
    });
    assert.ok(html.includes(LANDSCAPE_TABLE_CSS));
    assert.ok(html.includes(signatureBlock()));
    assert.match(html, /class="lab-logo"/);
    assert.match(html, /Đơn vị A &amp; B/);
    assert.match(html, /Địa chỉ thử/);
    assert.doesNotMatch(html, /Mã biểu mẫu:|Phiên bản:/);
    assert.match(html, /th,td\{[^}]*text-align:center/);
    assert.match(html, /\.product\{[^}]*text-align:left/);
    assert.equal(html.match(/class="product"/g).length, 2);
    assert.ok(html.includes(`<th scope="col" class="product">${name}</th>`));
    assert.ok(html.includes('<td class="product">Vật tư &lt;A&gt;</td><td>00123</td><td class="balance">1,25</td><td>Thử</td>'));
  }
});

test('PDF sổ kiểm soát giữ mã và hai vị trí ký riêng của biểu mẫu kho', async () => {
  const html = await inventoryPrint({ title:'Sổ kiểm soát', subtitle:'', usage:true, headers:['Tên mặt hàng'], rows:[['Mẫu thử']] });
  assert.match(html, /Mã biểu mẫu: VT &amp; 07/);
  assert.match(html, /KIỂM TRA BỞI.*TRƯỞNG PXN/);
  assert.equal(html.match(/Ký, ghi rõ họ tên/g).length, 2);
});

test('Bản in VTTH dùng đúng thông tin đã chọn, thoát ký tự nhập tay và để trống các cột chưa xác nhận', () => {
  const row = { voucher: { day:'2026-12-16' }, lot: { lot:'0008', expiry:'2027-01-31' }, line:{ id:'abc', item_name:'Vật tư <A>' } };
  const report = makeControlReport({labName:lab.name, labDept:lab.dept, form:vtth},[row],{
    room:'Sinh hoá', kind:'Thuốc thử', operator:'Người thử', useIssueDate:false, notes:new Map([['abc','<Ghi chú>']]),
  });
  const html = controlPrint(report);
  assert.match(html,/Mã tài liệu: VT &amp; 07/);
  assert.match(html,/Phiên bản: 2.0/);
  assert.doesNotMatch(html,/Ngày hiệu lực/);
  assert.match(html,/Đơn vị A &amp; B/);
  assert.ok(html.includes('Phòng xét nghiệm: Sinh hoá'));
  assert.ok(html.includes('<i>×</i>Thuốc thử'));
  assert.equal(html.match(/<th scope="col"/g).length,9);
  assert.ok(html.includes('<td class="product">Vật tư &lt;A&gt;</td><td>0008</td><td></td><td>31/01/2027</td><td></td><td>Người thử</td><td></td><td>&lt;Ghi chú&gt;</td>'));
  assert.doesNotMatch(html,/16\/12\/2026|<Ghi chú>/);
  assert.match(html,/KIỂM TRA BỞI.*TRƯỞNG PXN/);
});
