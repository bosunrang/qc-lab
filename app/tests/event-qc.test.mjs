import './helpers/renderer-imports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { compareEventQc, eventPeriod, eventQcRows } = await import('../renderer/view-models/event-qc.ts');
const { eventPrint, eventReport } = await import('../renderer/pages/events/event-report.ts');
const { eventScope, filterEvents } = await import('../renderer/pages/events/event-list.ts');

const day = '2026-05-15';
const event = { event_date:day, after_run:1 };
const point = (run, val, extra={}) => ({
  level:1, lot:'A', date:day, run_id:day+'-'+run, val, qc_mean:100, qc_sd:2,
  accepted:true, voided:0, ...extra,
});

test('Đối chiếu QC dùng cửa sổ biểu đồ, tách theo thứ tự lần chạy và loại điểm huỷ', () => {
  assert.deepEqual(eventPeriod(day,day),{from:'2026-04-16',to:day});
  assert.deepEqual(eventPeriod(day,'2026-07-10'),{from:'2026-04-30',to:'2026-05-29'});
  const [group] = compareEventQc([
    point(3,104), point(1,98), point(2,102), point(4,100,{voided:1}),
    point(1,98,{date:'2026-04-15'}), point(1,92,{date:'2026-05-16'}),
    point(5,109,{accepted:false}),
  ],event,day);
  assert.deepEqual(group.left,{n:1,mean:98,z:-1});
  assert.deepEqual(group.right,{n:2,mean:103,z:1.5});
  assert.equal(group.deltaMean,5);
  assert.equal(group.deltaZ,2.5);
  assert.deepEqual(group.after.map(r => r.point.val),[102,104,109]);
});

test('Đối chiếu QC không ghép mức, lô hoặc bù Z khi thiếu dải cũ, không trừ Z khác dải', () => {
  const [a,b,c,d] = compareEventQc([
    point(1,100), point(2,101,{qc_mean:101}),
    point(2,104,{lot:'B'}), point(1,20,{level:2,qc_mean:20}), point(2,22,{level:2,qc_sd:null}),
    point(1,10,{level:3,accepted:false}),
  ],event,day);
  assert.equal(a.changed,true);
  assert.equal(a.deltaZ,null);
  assert.equal(a.deltaMean,1);
  assert.equal(b.left.n,0);
  assert.equal(b.deltaMean,null);
  assert.equal(c.right.z,null);
  assert.equal(c.deltaZ,null);
  assert.equal(d.left.n,0);
  assert.equal(d.before.length,1);
  assert.equal(d.after.length,0);
});

test('Lần LIS cùng ngày chỉ đếm một lần cho mọi mức, ngày không chạy vẫn tách đúng', () => {
  const first = point(1,100,{run_id:'LIS-1'});
  const second = point(2,101,{run_id:'LIS-2'});
  const [a,b] = compareEventQc([second,first,{...first,level:2},{...second,level:2}],event,day);
  for (const group of [a,b]) assert.deepEqual([group.left.n,group.right.n],[1,1]);
  const noRun = compareEventQc([{...first,date:'2026-05-14'},{...second,date:'2026-05-16'}],event,'2026-05-16')[0];
  assert.equal(noRun.deltaMean,1);
  const beforeFirst = compareEventQc([first],{...event,after_run:0},day)[0];
  assert.equal(beforeFirst.left.n,0);
  assert.equal(beforeFirst.right.n,1);
});

test('Điểm QC lọc theo mức trên mọi lô, xếp ngày và lần chạy mới trước, giữ cặp gần sự kiện', () => {
  const groups = compareEventQc([
    point(1,98,{date:'2026-05-14'}), point(1,99), point(2,100),
    point(10,101,{accepted:false}), point(2,102,{level:2}), point(2,103,{lot:'B'}),
  ], event, day);
  const values = (level, all) => eventQcRows(groups,level,all).map(r => r.point.val);
  assert.deepEqual(values(null,true),[101,100,103,102,99,98]);
  assert.deepEqual(values(1,true),[101,100,103,99,98]);
  assert.deepEqual(values(1,false),[99,100,103]);
  assert.deepEqual(values(2,false),[102]);
  assert.deepEqual(values(null,false),[99,100,103,102]);
  assert.equal(groups[0].before.length,2);
});

test('Đối chiếu chuỗi hằng không sinh chênh lệch do làm tròn, thiếu dải vẫn giữ Mean', () => {
  const points = [1, 2, 3, 4].map(run => point(run, 0.1, { qc_mean: 0.1, qc_sd: 0.01 }));
  const [group] = compareEventQc(points, event, day);
  assert.equal(group.deltaMean, 0);
  assert.equal(group.deltaZ, 0);
  points[2].qc_sd = null;
  const [missing] = compareEventQc(points, event, day);
  assert.deepEqual(missing.right, { n: 3, mean: 0.1, z: null });
  assert.equal(missing.deltaZ, null);
});

test('Danh sách và báo cáo phân biệt phạm vi lúc ghi với danh mục toàn máy hiện tại', () => {
  const testsFor = eventScope([
    { id: 't1', name: 'Điện giải đồ', instrument_id: 'm1' },
    { id: 't2', name: 'Glucose', instrument_id: 'm2' },
  ]);
  const machine = { ...event, instrument_id: 'm1', kind: 'maintenance', tests: [], voided: 0 };
  const named = { ...machine, tests: [{ id: 't1', name: 'Natri' }], voided: 1 };
  const filters = { machine: 'm1', kind: 'maintenance', status: '', from: day, to: day, query: '' };
  const find = changes => filterEvents([machine, named], testsFor, { ...filters, ...changes });
  assert.deepEqual(find({ query: ' dien   GIAI ' }), [machine]);
  assert.deepEqual(find({ query: 'Natri', status: 'voided' }), [named]);
  assert.deepEqual(find({ query: 'Glucose' }), []);
  assert.deepEqual(find({ status: 'active' }), [machine]);
  assert.deepEqual(find({ to: '2026-05-14' }), []);
  assert.deepEqual(find({ machine: 'm2' }), []);
  assert.throws(() => eventReport([], filters, {}), /Không còn sự kiện/);
});

test('Sổ in giữ thông tin lô, người ghi, lý do huỷ và mã hoá ký tự trong dữ liệu nhập', () => {
  const row = { ...event, kind:'reagent_lot', instrument_name:'Máy A', tests:[{name:'Na & K'}],
    lot_old:'1101',lot_new:'1102',note:'<script>ghi chú</script>',performed_by:'A',created_by_name:'B',
    voided:1,void_reason:'Nhầm lô',voided_by_name:'C',exemption_reason:'SOP 1' };
  const report = eventReport([row],{from:day,to:day,kind:'reagent_lot',machine:'m',status:'voided',query:'<lọc>'},
    {name:'PXN',dept:'',address:'',logo_data:''});
  const html = eventPrint(report);
  assert.match(html,/1101 → 1102/);
  assert.match(html,/Người ghi: B/);
  assert.match(html,/Người huỷ: C/);
  assert.match(html,/Nhầm lô/);
  assert.match(html,/Na &amp; K/);
  assert.match(html,/&lt;lọc&gt;/);
  assert.doesNotMatch(html,/<script>/);
  assert.match(report.files.xlsx,/Máy A - 15-05-2026.xlsx$/);
});

test('Cửa sổ hẹp: cột Thao tác của sổ sự kiện ghim bên phải nên đủ nút, cửa sổ rộng không đổi', () => {
  const css = readFileSync(new URL('../renderer/styles/pages/events.css', import.meta.url), 'utf8');
  const width = Number(/\.events-table\{[^}]*min-width:(\d+)px/.exec(css)[1]);
  const narrow = /@container qc-wide-table \(max-width:(\d+)px\)\{([^@]*?position:sticky;right:0[^@]*)\}/.exec(css);
  assert.equal(Number(narrow?.[1]), width, 'chỉ ghim khi khung hẹp hơn bảng');
  assert.match(narrow[2], /td:nth-child\(9\)\{[^}]*background:inherit/, 'nội dung cuộn không lộ dưới nút');
});
