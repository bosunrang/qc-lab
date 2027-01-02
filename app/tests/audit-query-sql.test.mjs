// `audit.query` lọc và phân trang bằng SQL (kế hoạch E.2). Trước đây mỗi lần
// lật trang Nhật ký nạp cả bảng (tới 50.000 dòng) rồi lọc bằng JS. Kết quả
// phải trùng đúng cách cũ — `filterActivity` + `paginateActivity` trên toàn bộ
// bảng — nên test lấy cách cũ làm chuẩn đối chiếu.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
// Lọc ngày theo giờ địa phương: cố định giờ Việt Nam (UTC+7) để ca sát nửa
// đêm có nghĩa ở mọi máy chạy test. Đặt TRƯỚC khi nạp module (bộ định dạng
// giờ được dựng lúc nạp).
process.env.TZ = 'Asia/Ho_Chi_Minh';

const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createAuditHandlers } = require('../../app-dist/main/ipc/audit-handlers.js');
const { rowToAuditEntry } = require('../../app-dist/main/ipc/shared.js');
const { filterActivity, paginateActivity } = require('../../app-dist/main/domain/audit-filter.js');
const { formatAuditDateTimeVN } = require('../../app-dist/main/domain/audit-format.js');

const admin = { userId: 'u-admin', username: 'admin', name: 'Quản trị viên', role: 'admin', clientId: 'test' };

function seed(count) {
  const db = openDatabase(':memory:');
  const insert = db.prepare('INSERT INTO activity(id,seq,ts,user,username,user_id,role,type,detail,target,client_id,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const people = [['Nguyễn Văn Ánh', 'ktv1', 'technician'], ['Trần Thị Đào', 'admin', 'admin'], ['Lê Xem', 'xem', 'viewer']];
  const types = ['Thêm điểm QC', 'Huỷ điểm QC', 'Đăng nhập', 'Sửa lô QC'];
  const start = Date.parse('2026-01-01T16:30:00Z'); // 23:30 giờ Việt Nam: sát ranh giới ngày
  db.exec('BEGIN');
  for (let i = 1; i <= count; i++) {
    const [user, username, role] = people[i % people.length];
    insert.run(`a${i}`, i, new Date(start + i * 5 * 3600_000).toISOString(), user, username, `u-${username}`, role,
      types[i % types.length], `Glucose mức ${(i % 3) + 1} giá trị ${(5 + (i % 7)).toFixed(1)} mmol/L`, i % 2 ? 'Glucose' : 'Cholesterol',
      'app-desktop', `p${i}`, `h${i}`);
  }
  db.exec('COMMIT');
  return db;
}

test('tìm nhiều từ trên cùng bộ lọc chỉ đọc nhật ký một lần, cập nhật khi có thay đổi', t => {
  const db = seed(50);
  t.after(() => db.close());
  let reads = 0;
  const audit = createAuditHandlers({
    prepare(sql) {
      if (sql.includes('user_id AS userId')) reads++;
      return db.prepare(sql);
    },
  });
  const count = query => audit.query({ query }, admin).data.filteredCount;
  assert.equal(count('glucose'), 50);
  assert.equal(count('cholesterol'), 25);
  assert.equal(count('#23'), 1);
  assert.equal(count('#023'), 0);
  assert.equal(reads, 1);
  db.exec("UPDATE activity SET detail='Mẫu mới' WHERE seq=1");
  assert.equal(count('mau moi'), 1);
  assert.equal(reads, 2);
});

function oracle(db, input) {
  const all = db.prepare('SELECT * FROM activity ORDER BY seq ASC').all().map(rowToAuditEntry);
  const filtered = filterActivity(all, String(input.query || ''), String(input.from || ''), String(input.to || ''));
  const page = paginateActivity(filtered, Number(input.page) || 1, Number(input.pageSize) || 25);
  return { ...page, total: all.length };
}

test('kết quả trùng cách lọc cũ trên mọi tổ hợp tìm chữ, khoảng ngày và trang', () => {
  const db = seed(700);
  const audit = createAuditHandlers(db);
  const queries = ['', 'glucose', 'GLUCOSE MUC 2', 'nguyen van anh', 'Đào', 'ktv', 'quản trị', 'chỉ xem', 'huy diem', '42', '5.0', 'không có dòng nào', '  '];
  const ranges = [['', ''], ['2026-01-10', ''], ['', '2026-02-01'], ['2026-01-05', '2026-01-20'], ['2026-03-01', '2026-02-01'], ['2027-01-01', ''],
    ['2026-01-07', '2026-01-07'], ['2026-02-30', ''], ['', 'abc'], ['2026-1-5', '2026-01-20']];
  const pages = [[1, 25], [3, 25], [999, 25], [1, 1], [2, 1000], [0, 0], [-4, 10]];
  let checked = 0;
  for (const query of queries) for (const [from, to] of ranges) for (const [page, pageSize] of pages) {
    const input = { query, from, to, page, pageSize };
    const actual = audit.query(input, admin);
    assert.equal(actual.ok, true);
    assert.deepEqual(actual.data, oracle(db, input), JSON.stringify(input));
    checked++;
  }
  assert.ok(checked > 500);
});

test('lọc ngày theo ngày giờ Việt Nam mà bảng hiển thị, không theo ngày UTC', () => {
  const db = openDatabase(':memory:');
  const insert = db.prepare("INSERT INTO activity(id,seq,ts,user,username,user_id,role,type,detail,target,client_id,prev_hash,hash) VALUES (?,?,?,'A','a','u','admin','Thêm điểm QC','','','t','','')");
  insert.run('late', 1, '2026-09-25T16:59:59.999Z'); // 23:59:59 ngày 25/09 giờ Việt Nam
  insert.run('early', 2, '2026-09-25T17:00:00.000Z'); // 00:00 ngày 26/09
  insert.run('dawn', 3, '2026-09-25T23:30:00.000Z'); // 06:30 ngày 26/09, ngày UTC vẫn là 25/09
  const audit = createAuditHandlers(db);
  const seqs = (from, to) => audit.query({ from, to, page: 1, pageSize: 25 }, admin).data.rows.map((r) => r.seq);
  assert.equal(formatAuditDateTimeVN('2026-09-25T23:30:00.000Z'), '06:30 26/09/2026', 'bảng hiện 26/09');
  assert.deepEqual(seqs('2026-09-26', '2026-09-26'), [3, 2]);
  assert.deepEqual(seqs('2026-09-25', '2026-09-25'), [1]);
  assert.deepEqual(seqs('', '2026-09-25'), [1]);
  assert.deepEqual(seqs('2026-09-26', ''), [3, 2]);
  for (const [from, to] of [['2026-09-26', '2026-09-26'], ['2026-09-25', '2026-09-25']]) {
    assert.deepEqual(audit.query({ from, to, page: 1, pageSize: 25 }, admin).data, oracle(db, { from, to, page: 1, pageSize: 25 }));
  }
});

test('tìm theo giờ hiển thị (giờ Việt Nam) vẫn khớp', () => {
  const db = seed(40);
  const audit = createAuditHandlers(db);
  const row = rowToAuditEntry(db.prepare('SELECT * FROM activity WHERE seq=7').get());
  const shown = formatAuditDateTimeVN(row.ts);
  const result = audit.query({ query: shown, page: 1, pageSize: 25 }, admin);
  assert.ok(result.data.rows.some((r) => r.seq === 7), `tìm "${shown}" phải ra dòng 7`);
  assert.deepEqual(result.data, oracle(db, { query: shown, page: 1, pageSize: 25 }));
});

test('định dạng giờ nhật ký dùng bộ định dạng dựng sẵn cho kết quả như toLocale*', () => {
  const start = Date.parse('2025-12-31T16:59:00Z');
  for (let i = 0; i < 500; i++) {
    const date = new Date(start + i * 7_919_000);
    const expected = `${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })} ${date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
    assert.equal(formatAuditDateTimeVN(date.toISOString()), expected);
  }
  assert.equal(formatAuditDateTimeVN('2027-01-02T02:05:00.000Z'), '09:05 02/01/2027', 'dd/mm/yyyy như các trang khác');
  assert.equal(formatAuditDateTimeVN('không phải ngày'), '');
});

test('lọc đúng tài khoản qua nhiều trang, kể cả khi đổi tên hoặc trùng tên', () => {
  const db = seed(165);
  try {
    db.exec("UPDATE activity SET user = 'Lê Xem' WHERE seq = 165");
    const audit = createAuditHandlers(db);
    const input = { actorKey: 'id:u-ktv1', pageSize: 50, page: 2, includeOptions: true };
    const page = audit.query(input, admin).data;
    assert.equal(page.total, 165);
    assert.equal(page.filteredCount, 55);
    assert.equal(page.actors.length, 3);
    assert.equal(page.actors.find(a => a.actor_key === input.actorKey).user, 'Lê Xem');
    assert.deepEqual(page.rows.map(r => r.seq), [15, 12, 9, 6, 3]);
    const filtered = audit.query({ ...input, from: '2026-01-02', to: '2026-01-02', query: 'nguyen van anh' }, admin).data;
    assert.deepEqual(filtered.rows.map(r => r.seq), [3]);
    assert.equal(filtered.page, 1);
    assert.deepEqual(filtered.actors, page.actors);
    assert.equal(audit.query({ actorKey: 'id:khong-ton-tai' }, admin).data.filteredCount, 0);
    db.exec("UPDATE activity SET user_id = '' WHERE seq = 3");
    assert.deepEqual(audit.query({ actorKey: 'login:ktv1' }, admin).data.rows.map(r => r.seq), [3]);
  } finally { db.close(); }
});

test('tìm theo nhãn kho và số phiếu khi thiếu dữ liệu kho, giữ nguyên dòng nhật ký gốc', () => {
  const db = seed(3);
  try {
    db.exec(`UPDATE activity SET type='inventory.item', target='ma-thu', detail='Lưu mặt hàng · Điện cực' WHERE seq=1;
      UPDATE activity SET type='inventory.out', target='ma-phieu', detail='Xuất kho · XK-000123' WHERE seq=2;`);
    const audit = createAuditHandlers(db);
    const { rows, targetLabels } = audit.query({ query: 'cap nhat mat hang' }, admin).data;
    assert.deepEqual(targetLabels, { a1: 'Điện cực' });
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], rowToAuditEntry(db.prepare('SELECT * FROM activity WHERE seq=1').get()));
    assert.deepEqual(audit.query({ query: 'inventory.out' }, admin).data.targetLabels, { a2: 'XK-000123' });
    assert.deepEqual(audit.query({ query: 'XK-000123' }, admin).data.rows.map(r => r.seq), [2]);
  } finally { db.close(); }
});

test('NCE, dải QC và LIS hiện đúng tên xét nghiệm, tìm theo tên hoặc mã trước phân trang mà không đổi nhật ký', () => {
  const db = seed(8);
  try {
    db.exec(`INSERT INTO instruments(id,name) VALUES ('m1','EasyLyte');
      INSERT INTO tests(id,name,instrument_id) VALUES ('n11es0s','Sodium (Na)','m1');
      INSERT INTO qc_points(id,test_id,level,date,val) VALUES ('point-1','n11es0s',1,'2026-12-25',140);
      UPDATE activity SET target='n11es0s', detail='NCE-20261225-01: xác minh' WHERE seq<=6;
      UPDATE activity SET type='Cho phép hoạt động trở lại NCE' WHERE seq=1;
      UPDATE activity SET type='Tạo hồ sơ NCE', detail='Mở hồ sơ NCE-20261225-01' WHERE seq=2;
      UPDATE activity SET type='Xác minh kỹ thuật IQC' WHERE seq=3;
      UPDATE activity SET type='Thiết lập dải QC mới' WHERE seq=4;
      UPDATE activity SET type='Hoàn dải QC' WHERE seq=5;
      UPDATE activity SET type='Gắn lần chạy vào NCE' WHERE seq=6;
      UPDATE activity SET type='Nhận QC từ LIS', target='point-1' WHERE seq=7;
      UPDATE activity SET type='Xác nhận nhận QC với LIS', target='point-1' WHERE seq=8;`);
    const audit = createAuditHandlers(db);
    const csv = audit.exportCsv({}, admin).data;
    const page = audit.query({}, admin).data;
    assert.equal(page.rows.length, 8);
    for (const row of page.rows) {
      assert.equal(page.targetLabels[row.id], 'Sodium (Na)');
      assert.equal(row.target, row.seq <= 6 ? 'n11es0s' : 'point-1');
    }
    const filtered = audit.query({ query: 'sodium', pageSize: 3, page: 2 }, admin).data;
    assert.equal(filtered.filteredCount, 8);
    assert.deepEqual(filtered.rows.map(r => r.seq), [5, 4, 3]);
    assert.deepEqual(filtered.targetLabels, { a5: 'Sodium (Na)', a4: 'Sodium (Na)', a3: 'Sodium (Na)' });
    assert.equal(audit.query({ query: 'n11es0s' }, admin).data.filteredCount, 6);
    assert.equal(audit.query({ query: 'point-1' }, admin).data.filteredCount, 2);
    assert.equal(audit.exportCsv({}, admin).data, csv);
    assert.match(csv, /Cho phép hoạt động trở lại NCE,n11es0s,/);
  } finally { db.close(); }
});

test('giữ nguyên tên đã ghi, mã bản tin LIS và mã không tra được dù có giá trị trùng mã xét nghiệm', () => {
  const db = seed(6);
  try {
    db.exec(`INSERT INTO instruments(id,name) VALUES ('m1','EasyLyte');
      INSERT INTO tests(id,name,instrument_id) VALUES ('na','Sodium (Na)','m1');
      UPDATE activity SET target='na';
      UPDATE activity SET type='Tạo hồ sơ NCE', detail='Mở hồ sơ NCE-20261225-01 từ huỷ điểm QC' WHERE seq=1;
      UPDATE activity SET type='Gắn lần chạy vào NCE', detail='Gắn lần QC A ngày 2026-12-25 trước khi huỷ điểm vào NCE-20261225-01' WHERE seq=2;
      UPDATE activity SET type='Bỏ kết quả QC từ LIS' WHERE seq=3;
      UPDATE activity SET type='Đăng nhập' WHERE seq=4;
      UPDATE activity SET type='Huỷ hồ sơ NCE', target='missing' WHERE seq=5;
      UPDATE activity SET type='Nhận QC từ LIS' WHERE seq=6;`);
    const audit = createAuditHandlers(db);
    assert.equal(audit.query({}, admin).data.targetLabels, undefined);
    assert.equal(audit.query({ query: 'sodium' }, admin).data.filteredCount, 0);
    assert.equal(audit.query({ query: 'missing' }, admin).data.rows[0].target, 'missing');
  } finally { db.close(); }
});

test('sửa hạn dùng và huỷ nháp kiểm kê hiện mặt hàng, lô và ngày kiểm kê thay cho mã nội bộ', () => {
  const db = seed(2);
  try {
    db.exec(`UPDATE activity SET type='inventory.correctExpiry', target='lot-id', detail='Sửa hạn dùng · Điện cực · lô A01 · 2026-02-03 → 2026-03-04 · sửa nhầm' WHERE seq=1;
      UPDATE activity SET type='inventory.cancelCountDraft', target='count-id', detail='Huỷ nháp kiểm kê · 2026-12-25 · nhập nhầm' WHERE seq=2;`);
    const audit = createAuditHandlers(db);
    assert.deepEqual(audit.query({}, admin).data.targetLabels, { a1: 'Điện cực · lô A01', a2: 'Kiểm kê 25/12/2026' });
    db.exec("UPDATE activity SET type='inventory.correctLot', detail='Sửa số lô · Điện cực · lô a01 → A01' WHERE seq=1");
    assert.equal(audit.query({}, admin).data.targetLabels.a1, 'Điện cực · lô a01');
    assert.equal(audit.query({ query: 'kiem ke 25/12/2026' }, admin).data.filteredCount, 1);
  } finally { db.close(); }
});

test('nhật ký yêu cầu so sánh hiện tên vật tư và số lô lúc ghi', () => {
  const db = seed(1);
  try {
    db.exec("UPDATE activity SET type='inventory.comparison',target='lot-id',detail='Không yêu cầu so sánh · Điện cực Ca++ · lô 25189' WHERE seq=1");
    const audit = createAuditHandlers(db);
    assert.deepEqual(audit.query({}, admin).data.targetLabels, { a1: 'Điện cực Ca++ · lô 25189' });
    assert.equal(audit.query({query:'dien cuc'}, admin).data.filteredCount, 1);
  } finally { db.close(); }
});

test('không phải admin thì không đọc được nhật ký', () => {
  const audit = createAuditHandlers(seed(3));
  assert.equal(audit.query({}, { ...admin, role: 'technician' }).ok, false);
  assert.equal(audit.query({ includeOptions: true }, { ...admin, role: 'technician' }).ok, false);
});

test('N4.7: lọc loại thao tác trước phân trang, khớp số đếm và không đổi phạm vi kiểm, xuất', () => {
  const db = seed(165);
  try {
    db.exec("UPDATE activity SET type = CASE seq % 3 WHEN 0 THEN 'inventory.in' WHEN 1 THEN 'Nhập QC' ELSE 'Huỷ điểm QC' END");
    const audit = createAuditHandlers(db);
    const csv = audit.exportCsv({}, admin).data, chain = audit.verifyChainNow(admin).data;
    const pages = [1, 2, 3].map(page => audit.query({ type: 'inventory.in', page, pageSize: 25, includeOptions: true }, admin).data);
    assert.deepEqual(pages.map(p => [p.filteredCount, p.pageCount, p.total, p.rows.length]), [[55, 3, 165, 25], [55, 3, 165, 25], [55, 3, 165, 5]]);
    assert.deepEqual(pages.flatMap(p => p.rows.map(r => r.seq)), Array.from({ length: 55 }, (_, i) => 165 - i * 3));
    assert.deepEqual([...pages[0].types].sort(), ['Huỷ điểm QC', 'Nhập QC', 'inventory.in'].sort(), 'lựa chọn lấy từ toàn bộ nhật ký');
    // Kết hợp với người dùng và từ khoá, cả nhánh tìm chữ lẫn tìm theo số dòng.
    const row = pages[0].rows[0];
    const text = audit.query({ type: 'inventory.in', query: 'nhap kho', pageSize: 25, page: 3 }, admin).data;
    assert.deepEqual([text.filteredCount, text.rows.length], [55, 5]);
    assert.equal(audit.query({ type: 'inventory.in', query: '#' + row.seq }, admin).data.filteredCount, 1);
    assert.equal(audit.query({ type: 'Nhập QC', query: '#' + row.seq }, admin).data.filteredCount, 0);
    assert.equal(audit.query({ type: 'Nhập', pageSize: 25 }, admin).data.filteredCount, 0, 'khớp đúng loại, không khớp một phần');
    assert.equal(audit.query({ type: { a: 1 } }, admin).data.filteredCount, 165, 'giá trị lạ bị bỏ qua');
    assert.equal(audit.exportCsv({ type: 'inventory.in' }, admin).data, csv);
    assert.deepEqual(audit.verifyChainNow(admin).data, chain);
  } finally { db.close(); }
});
