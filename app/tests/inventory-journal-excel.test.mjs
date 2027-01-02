import { XLSX_COLOR } from '../main/domain/report-palette.ts';
import { contrastRatio } from './helpers/design-tokens.mjs';
import './helpers/renderer-imports.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
const { buildCatalogExcel, buildControlExcel, buildJournalExcel, buildStockExcel } = await import('../renderer/pages/inventory/inventory-excel.ts');
import { controlEntries, makeControlReport } from '../renderer/pages/inventory/control-report.ts';
const { reportFilenames } = await import('../renderer/lib/report-filenames.ts');

test('Tên PDF và Excel kho chỉ khác phần mở rộng, ghi ngày Việt Nam và giữ dấu', () => {
  const day = '2026-12-23';
  assert.equal(reportFilenames('Danh mục mặt hàng', day).xlsx, 'Danh mục mặt hàng - 23-12-2026.xlsx');
  for (const [title, period, detail, expected] of [
    ['Lịch sử xuất kho', {from:day,to:day}, '', 'Lịch sử xuất kho - 23-12-2026'],
    ['Tồn kho theo lô', {from:'2026-12-01',to:day}, '', 'Tồn kho theo lô - 01-12-2026 đến 23-12-2026'],
    ['Thẻ kho', {from:'',to:day}, 'Điện cực A/B', 'Thẻ kho - Điện cực A-B - Đến 23-12-2026'],
    ['Sổ kiểm soát VTTH', {from:'',to:day}, '', 'Sổ kiểm soát VTTH - Đến 23-12-2026'],
    ['Phiếu kiểm kê', day, 'Nháp', 'Phiếu kiểm kê - Nháp - 23-12-2026'],
    ['Phiếu kiểm kê', day, 'KK-000003', 'Phiếu kiểm kê - KK-000003 - 23-12-2026'],
  ]) {
    assert.deepEqual(reportFilenames(title, period, detail), {pdf:expected + '.pdf',xlsx:expected + '.xlsx'});
  }
});

function checkAlignment(sheet, firstRow, lastRow, columns) {
  for (let row = firstRow; row <= lastRow; row++) {
    for (let col = 1; col <= columns; col++) {
      const cell = sheet.getCell(row, col);
      assert.equal(cell.alignment.horizontal, col === 2 ? 'left' : 'center', sheet.name + '!' + cell.address);
    }
  }
}

test('Danh mục Excel giữ mẫu nhập, mã hàng dạng chữ, nhà cung cấp và tình trạng', async () => {
  const blob = await buildCatalogExcel([
    {name:'Điện cực',unit:'Cái',source_code:'00017',code:'VT01',category:'Điện giải',supplier:'Nhà cung cấp A',active:1},
    {name:'=1+1',unit:'Hộp',source_code:'',code:'VT02',category:'Hoá chất',supplier:'',active:0},
  ]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await blob.arrayBuffer()));
  const sheet = book.getWorksheet('Danh mục mặt hàng');
  assert.equal(sheet.autoFilter,'A1:G3');
  const header = sheet.getCell('B1');
  assert.equal(header.font.color.argb, XLSX_COLOR.paper);
  assert.equal(header.fill.fgColor.argb, XLSX_COLOR.inventoryHead);
  assert.equal(header.border.left.color.argb, XLSX_COLOR.inventoryBorder);
  assert.equal(sheet.getCell('B2').fill.fgColor.argb, XLSX_COLOR.inventoryStripe);
  assert.ok(contrastRatio('#' + header.font.color.argb.slice(2), '#' + header.fill.fgColor.argb.slice(2)) >= 4.5);
  assert.equal(sheet.views[0].ySplit,1);
  assert.deepEqual(sheet.getRow(1).values.slice(1),['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm','Đơn vị cung cấp','Tình trạng']);
  assert.deepEqual(sheet.getRow(2).values.slice(1),[1,'Điện cực','Cái','00017','Điện giải','Nhà cung cấp A','Đang dùng']);
  assert.deepEqual(sheet.getRow(3).values.slice(1),[2,'=1+1','Hộp','VT02','Hoá chất','','Ngừng dùng']);
  checkAlignment(sheet,1,3,7);
});

test('Báo cáo có huỷ và điều chỉnh giữ đúng cột tồn cuối, trạng thái và ngày còn lại', async () => {
  const blob = await buildStockExcel({
    title:'Tồn kho',subtitle:'Tháng 01/2026',adjusted:true,disposed:true,
    headers:['Tên sản phẩm','ĐVT','Mã hàng','Nhóm','LOT','HSD','Tồn đầu','Nhập','Xuất','Huỷ','Điều chỉnh','Tồn cuối','Trạng thái','Số ngày'],
    rows:[['Vật tư','Hộp','00125','Nhóm A','007','2026-02-01',10,4,3,1,-2.5,7.5,'Còn 1 ngày',1]],
  }, {name:'Đơn vị thử',dept:'Khoa xét nghiệm'});
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await blob.arrayBuffer()));
  const sheet = book.getWorksheet('Tồn kho theo lô');
  assert.equal(sheet.autoFilter,'A4:O5');
  assert.equal(sheet.getCell('K4').value,'Huỷ');
  assert.equal(sheet.getCell('L4').value,'Điều chỉnh');
  assert.deepEqual(sheet.getRow(5).values.slice(8),[10,4,3,1,-2.5,7.5,'Còn 1 ngày',1]);
  assert.equal(sheet.getCell('L5').numFmt,'#,##0.###');
  assert.equal(sheet.getCell('M5').numFmt,'#,##0.###');
  checkAlignment(sheet,4,5,15);
});

test('Báo cáo tồn kho giữ số 0 đầu của lô, ngày Excel và số lượng lẻ, không tự điền hạn dùng', async () => {
  const blob = await buildStockExcel({
    title: 'Báo cáo tồn kho / HSD', subtitle: 'Đến 31/01/2026 · Tất cả lô', adjusted:false, disposed:false,
    headers: ['Tên sản phẩm','ĐVT','Mã hàng','Nhóm','LOT','HSD','Tồn đầu','Nhập','Xuất','Tồn cuối','Trạng thái','Số ngày'],
    rows: [
      ['=1+1','Kg','00125','Nhóm A','00017','2026-01-30',1.125,2.5,0.25,3.375,'Đã hết hạn',-1],
      ['Vật tư','Hộp','VT-00002','Nhóm B · Ngừng dùng','00018','',0,3,3,0,'Hết hàng',''],
    ],
  }, { name: 'Đơn vị thử', dept: 'Khoa xét nghiệm' });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await blob.arrayBuffer()));
  const sheet = book.getWorksheet('Tồn kho theo lô');
  assert.equal(sheet.views[0].ySplit, 4);
  assert.equal(sheet.pageSetup.orientation, 'landscape');
  assert.equal(sheet.pageSetup.printTitlesRow, '1:4');
  assert.equal(sheet.autoFilter, 'A4:M6');
  assert.match(sheet.getCell('A3').value, /Đơn vị thử/);
  assert.equal(sheet.getCell('B4').value, 'Tên sản phẩm');
  checkAlignment(sheet, 4, 6, 13);
  assert.equal(sheet.getCell('B5').value, '=1+1');
  assert.deepEqual(sheet.getRow(5).values.slice(3,6), ['Kg','00125','Nhóm A']);
  assert.equal(sheet.getCell('F5').value, '00017');
  assert.equal(sheet.getCell('G5').numFmt, 'dd/mm/yyyy');
  assert.equal(sheet.getCell('G5').value.toISOString().slice(0,10), '2026-01-30');
  assert.deepEqual(sheet.getRow(5).values.slice(8), [1.125,2.5,0.25,3.375,'Đã hết hạn',-1]);
  assert.equal(sheet.getCell('K6').value, 0);
  assert.ok(!sheet.getCell('G6').value && !sheet.getCell('M6').value);
});

function movement(id, kind, quantity, unit = 'Hộp', status = '') {
  return {
    voucher: { id, kind, number: 'P-' + id, day: '2026-12-15', note: '=1+1' },
    line: { id, item_name: 'Vật tư thử' },
    lot: { lot: '00001', expiry: '2027-01-31', item: { unit, source_code: '00125', code: 'VT-01', category: 'Chung' } },
    actor: 'Người tạo', label: kind === 'in' ? 'Nhập' : 'Xuất', quantity, status, active: !status,
  };
}

async function exportBook(rows, options = {}) {
  const blob = await buildJournalExcel({ title: 'Lịch sử nhập xuất', subtitle: 'Tháng 12/2026', rows, ...options });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await blob.arrayBuffer()));
  return book;
}

test('Excel nhập xuất chỉ ghi Lô mới một lần và giữ ghi chú gốc', async () => {
  const notes = ['', 'Giao ca', 'Lô mới · Giao ca', 'Giao ca'];
  const rows = notes.map((note,i) => {
    const entry = movement(String(i),'out',1000);
    entry.line.is_first_out = i < 3;
    entry.voucher.note = note;
    return entry;
  });
  const sheet = (await exportBook(rows)).worksheets[0];
  assert.deepEqual(rows.map((_,i) => sheet.getCell('J' + (5+i)).value),
    ['Lô mới','Lô mới · Giao ca','Lô mới · Giao ca','Giao ca']);
  assert.deepEqual(rows.map(r => r.voucher.note),notes);
});

test('Excel nhập xuất giữ nguyên mã, kiểu số và ngày, tách tổng theo loại phiếu và đơn vị tính', async () => {
  const book = await exportBook([
    movement('1', 'in', 2000), movement('2', 'out', 1250), movement('3', 'in', 4000, 'Cái'),
    movement('4', 'out', 8500, 'Hộp', 'Đã thay thế'), movement('5', 'in', 375),
  ]);
  assert.deepEqual(book.worksheets.map(s => s.name), ['Lịch sử nhập xuất']);
  const sheet = book.worksheets[0];
  assert.equal(sheet.getCell('A1').value, 'LỊCH SỬ NHẬP XUẤT');
  assert.equal(sheet.getCell('A2').value, 'Tháng 12/2026');
  assert.equal(sheet.views[0].ySplit, 4);
  assert.equal(sheet.autoFilter, 'A4:M9');
  assert.equal(sheet.getCell('B4').value, 'Tên sản phẩm');
  checkAlignment(sheet, 4, 9, 13);
  for (const n of [10, 11, 12]) {
    assert.equal(sheet.getCell('B' + n).alignment.horizontal, 'left');
    assert.equal(sheet.getCell('I' + n).alignment.horizontal, 'center');
  }
  assert.equal(sheet.getCell('A5').value.toISOString().slice(0, 10), '2026-12-15');
  assert.equal(sheet.getCell('H5').numFmt, 'dd/mm/yyyy');
  assert.equal(sheet.getCell('D5').value, '00125');
  assert.equal(sheet.getCell('G5').value, '00001');
  assert.equal(sheet.getCell('I6').value, 1.25);
  assert.equal(sheet.getCell('J5').value, '=1+1');
  assert.equal(sheet.getCell('K5').value, 'Người tạo');
  assert.equal(sheet.getCell('M8').value, 'Đã thay thế');
  assert.deepEqual([10, 11, 12].map(n => sheet.getCell('I' + n).result), [2.375, 1.25, 4]);
  assert.match(sheet.getCell('I11').formula, /M5:M9,"Có hiệu lực"/);
});

const identity = { labName:'Bệnh viện thử', labDept:'Khoa Xét nghiệm', form:{ formCode:'VT-02', version:'2.1', effectiveDate:'2026-12-01' } };

test('Sổ kiểm soát VTTH xuất riêng theo mẫu, loại phiếu mất hiệu lực, không gộp các dòng cùng lô', async () => {
  const rows = [movement('1', 'out', 3000), movement('2', 'out', 1000), movement('3', 'out', 2000), movement('4', 'in', 5000)];
  const issued = controlEntries(rows, new Set(['2']));
  assert.deepEqual(issued.map(row => row.line.id), ['1','3']);
  const options = { room:'Sinh hoá', kind:'Nguồn hàng', operator:'Người thử', useIssueDate:true, notes:new Map([['3','=1+1']]) };
  const blob = await buildControlExcel(makeControlReport(identity, issued, options));
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(await blob.arrayBuffer()));
  assert.deepEqual(book.worksheets.map(s => s.name), ['Sổ kiểm soát VTTH']);
  const sheet = book.worksheets[0];
  assert.equal(sheet.pageSetup.orientation, 'landscape');
  assert.equal(sheet.pageSetup.printTitlesRow, '1:9');
  assert.equal(sheet.getCell('B9').value, 'Tên mặt hàng');
  assert.equal(sheet.getCell('B9').alignment.horizontal, 'center');
  checkAlignment(sheet, 10, 11, 9);
  assert.equal(sheet.getCell('G2').value,'Mã tài liệu: VT-02');
  assert.equal(sheet.getCell('G3').value,'Phiên bản: 2.1');
  assert.equal(sheet.getCell('G4').value,'Ngày hiệu lực: 01/12/2026');
  assert.equal(sheet.getCell('B3').value, identity.labName);
  assert.equal(sheet.getCell('B4').value, identity.labDept);
  assert.equal(sheet.getCell('A7').value, 'Phòng xét nghiệm: Sinh hoá');
  assert.equal(sheet.getCell('G7').value, '☒ Nguồn hàng');
  assert.equal(sheet.getCell('C10').value, '00001');
  assert.equal(sheet.getCell('D10').value.toISOString().slice(0, 10), '2026-12-15');
  assert.equal(sheet.getCell('E10').value.toISOString().slice(0, 10), '2027-01-31');
  assert.equal(sheet.getCell('G10').value, options.operator);
  assert.equal(sheet.getCell('I11').value, '=1+1');
  for (const cell of ['F10','H10','I10','F11','H11']) assert.ok(!sheet.getCell(cell).value);
  assert.equal(sheet.getCell('B13').value, 'Kiểm tra bởi:');
  assert.equal(sheet.getCell('F13').value, 'Trưởng PXN:');
  assert.equal(sheet.getCell('B15').value, 'Ngày:');
  assert.equal(sheet.getCell('F15').value, 'Ngày:');
});

test('Tên phòng trên sổ VTTH có thể sửa hoặc xoá riêng mà vẫn giữ tên khoa', () => {
  const options = { kind:'', operator:'', useIssueDate:false, notes:new Map() };
  const report = makeControlReport(identity, [], { ...options, room:'  Sinh hoá  ' });
  assert.equal(report.department,identity.labDept);
  assert.equal(report.room,'Sinh hoá');
  assert.match(makeControlReport(identity, [], { ...options, room:'' }).room,/^\.+$/);
});

test('Không tự điền ngày mở hộp, kết quả QC, người thực hiện hay ghi chú từ phiếu xuất', () => {
  const row = movement('1','out',2000);
  row.lot.expiry = '';
  const report = makeControlReport({...identity,labName:'  ',labDept:''}, [row], {
    room:'', kind:'', operator:'', useIssueDate:false, notes:new Map(),
  });
  assert.equal(report.facility,'');
  assert.match(report.room,/^\.+$/);
  assert.deepEqual(report.rows[0],[1, 'Vật tư thử', '00001', null, null, '', '', '', '']);
  assert.equal(report.kinds.some(k => k.checked), false);
});
