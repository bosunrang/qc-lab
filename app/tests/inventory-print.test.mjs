import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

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

test('báo cáo tồn kho ghi đơn vị, mã hàng, dấu ngừng dùng; câu hỏi lại nêu rõ số sẽ ghi', async t => {
  const server = await createServer({ configFile:false, root:fileURLToPath(new URL('../renderer', import.meta.url)), logLevel:'error',
    appType:'custom', server:{ middlewareMode:true, hmr:false, ws:false }, optimizeDeps:{ noDiscovery:true, include:[] } });
  t.after(() => server.close());
  const { stockReport } = await server.ssrLoadModule('/pages/inventory/reports.ts');
  const { unclearAmounts } = await server.ssrLoadModule('/lib/confirm-amount.ts');
  const balance = (item, amounts = {}) => ({ lot:'A1', expiry:'2027-01-31', start:0, incoming:1250, outgoing:0, disposed:0, adjustment:0, end:1250, ...amounts,
    item:{ name:'Hoá chất A', unit:'Kg', source_code:'', code:'VT-00001', category:'Sinh hoá', active:1, track_expiry:1, ...item } });
  const report = stockReport([balance({}), balance({ source_code:'00125', active:0 })], { mode:'all', from:'', to:'2027-01-02' }, 'Tất cả lô');
  assert.deepEqual(report.headers.slice(0,6), ['Tên sản phẩm','ĐVT','Mã hàng','Nhóm','LOT','HSD']);
  assert.deepEqual(report.rows.map(r => r.slice(1,5)), [['Kg','VT-00001','Sinh hoá','A1'], ['Kg','00125','Sinh hoá · Ngừng dùng','A1']]);
  assert.ok(report.rows.every(r => r.length === report.headers.length));
  // Mỗi bộ độ rộng phải phủ đúng số cột, gồm cả STT, và vừa khổ giấy.
  const source = readFileSync(new URL('../renderer/pages/inventory/StockExports.tsx', import.meta.url), 'utf8');
  const widths = JSON.parse(/pdfWidths = (\[[\s\S]*?\n\]);/.exec(source.replace(/\r/g,''))[1].replace(/,(\s*\])/g,'$1'));
  widths.forEach((set, extra) => {
    const amounts = { disposed:extra ? 1 : 0, adjustment:extra > 1 ? 1 : 0 };
    assert.equal(set.length, stockReport([balance({}, amounts)], { mode:'all', from:'', to:'2027-01-02' }, '').headers.length + 1);
    assert.equal(set.reduce((a, b) => a + b), 100);
  });
  assert.deepEqual(unclearAmounts([{ text:'1,250', decimals:3, unit:'kg' }, { text:'1,5', decimals:3, unit:'kg' }, { text:'1.000', decimals:3, unit:'Hộp', label:'Găng tay' }]),
    ['“1,250” sẽ được ghi là 1,25 kg, không phải 1250 kg.', 'Găng tay: “1.000” sẽ được ghi là 1 Hộp, không phải 1000 Hộp.']);
});
