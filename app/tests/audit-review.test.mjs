// Hồi quy nhật ký NK01 và NK03–07, chỉ dùng SQLite trong bộ nhớ.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';

const require = createRequire(import.meta.url);
const { Workbook } = require('exceljs');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { writeAudit } = require('../../app-dist/main/ipc/shared.js');
const { createAuditHandlers } = require('../../app-dist/main/ipc/audit-handlers.js');
const { auditActorKey, auditActorLabels, auditRoleLabel, formatAuditDetailVN } = require('../../app-dist/main/domain/audit-format.js');
const admin = { userId: 'admin', name: 'Quản trị', username: 'admin', role: 'admin', clientId: 'test' };
const staff = { userId: 'ktv-cu', name: 'Nguyễn A', username: 'ktv-thu', role: 'technician', clientId: 'may-thu' };
function fixture(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const audit = createAuditHandlers(db);
  const query = (query = '') => audit.query({ query, includeOptions: true }, admin).data;
  return { db, audit, query };
}

test('NK01 · CSV toàn bộ và bản lưu trữ đọc ngược đủ từng cột gốc trước khi gỡ', async t => {
  const { db, audit } = fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2020-10-25T03:04:05.678Z') });
  writeAudit(db, staff, 'Nhận mẫu', 'Ca sáng, ghi "đủ"\r\nmã 2026-02-01', 'Mẫu A');
  writeAudit(db, staff, 'Nhập QC', 'Điểm QC mức 1, ngày 2020-10-25, giá trị 5', 'Mẫu B');
  t.mock.timers.reset();
  const rows = db.prepare('SELECT * FROM activity ORDER BY seq').all();
  const preview = audit.previewArchive({ data: { months: 12 } }, admin).data;
  assert.equal(preview.removedCount, 2);
  assert.equal(audit.exportCsv({}, admin).data, preview.csv);
  const sheet = await new Workbook().csv.read(Readable.from([preview.csv]), { map: value => value });
  assert.equal(sheet.rowCount, rows.length + 1);
  const header = sheet.getRow(1).values.slice(1);
  rows.forEach((row, index) => {
    const cells = sheet.getRow(index + 2).values.slice(1);
    const csv = Object.fromEntries(header.map((column, i) => [column, cells[i]]));
    assert.equal(csv.format_version, '2');
    assert.deepEqual({ id: csv.id, seq: Number(csv.Seq), ts: csv.ts, user: csv['Người dùng'], username: csv['Tên đăng nhập'],
      user_id: csv.user_id, role: csv.role, type: csv['Hành động'], detail: csv.detail, target: csv['Đối tượng'],
      client_id: csv.client_id, prev_hash: csv.PrevHash, hash: csv.Hash }, { ...row });
  });
  const archived = audit.archive({ data: { months: 12, previewId: preview.previewId } }, admin);
  assert.equal(archived.data.removedCount, 2);
});

test('NK03 · Tên trùng trên bộ lọc và từng dòng được phân biệt theo mã tài khoản', t => {
  const { db, audit, query } = fixture(t);
  writeAudit(db, staff, 'Nhận mẫu', 'Ca sáng', 'Mẫu A');
  writeAudit(db, { ...staff, userId: 'ktv-moi' }, 'Nhận mẫu', 'Ca chiều', 'Mẫu B');
  const { actors, rows } = query();
  const { labels, codes } = auditActorLabels(actors);
  assert.equal(new Set(labels.values()).size, 2);
  for (const row of rows) {
    const key = auditActorKey(row);
    assert.ok(labels.get(key).includes(row.userId));
    assert.ok(codes.get(key).includes(row.userId));
    assert.deepEqual(audit.query({ actorKey: key }, admin).data.rows, [row]);
  }
});

test('NK04 · Phân biệt hệ thống, chưa xác định và chỉ xem trên bảng, tìm kiếm và CSV', t => {
  const { db, audit, query } = fixture(t);
  writeAudit(db, { userId: '', username: 'activation', name: 'Kích hoạt tại máy chính', role: '', clientId: 'app-desktop' }, 'Kích hoạt phần mềm', 'Thử');
  writeAudit(db, { ...staff, role: '' }, 'Sự kiện cũ', 'Thử');
  writeAudit(db, { ...staff, role: 'viewer' }, 'Đăng nhập', 'Thử');
  for (const [term, label] of [['he thong', 'Hệ thống'], ['chua xac dinh', 'Chưa xác định'], ['chi xem', 'Chỉ xem']]) {
    const page = query(term);
    assert.equal(page.filteredCount, 1);
    assert.equal(auditRoleLabel(page.rows[0]), label);
    assert.ok(audit.exportCsv({}, admin).data.includes(',' + label + ','));
  }
});

test('NK05 · Ngày trong mã máy, mã lô hoặc nội dung tự do được giữ nguyên', t => {
  const { db, audit, query } = fixture(t);
  for (const code of ['X-2026-13-40-A', 'X-2026-12-24-A', '2026-12-24']) {
    const detail = 'Thêm máy ' + code;
    writeAudit(db, staff, 'Thêm máy', detail);
    assert.equal(formatAuditDetailVN(detail), detail);
    assert.ok(audit.exportCsv({}, admin).data.includes(detail));
  }
  assert.equal(query('40/13/2026').filteredCount, 0);
  assert.equal(query('X-24/12/2026-A').filteredCount, 0);
  assert.equal(query('X-2026-12-24-A').filteredCount, 1);
  assert.equal(formatAuditDetailVN('Điểm QC mức 1, ngày 2026-02-30, giá trị 1'), 'Điểm QC mức 1, ngày 2026-02-30, giá trị 1');
});

test('NK06 · Tìm đúng #1 và @ktv-thu, không lẫn #10 hoặc @ktv-thu2', t => {
  const { db, query } = fixture(t);
  writeAudit(db, staff, 'Nhận mẫu', 'Ca sáng');
  for (let i = 2; i <= 10; i++) writeAudit(db, { ...staff, username: 'ktv-thu2' }, 'Đăng nhập', 'Thử');
  for (const term of ['#1', '@ktv-thu', 'nhan mau']) assert.deepEqual(query(term).rows.map(row => row.seq), [1]);
});

test('NK07 · Đổi từ khoá che kết quả cũ ngay và bỏ qua phản hồi đến muộn', async t => {
  const { db, query } = fixture(t);
  writeAudit(db, staff, 'Nhận mẫu', 'Ca sáng', 'Mẫu A');
  writeAudit(db, staff, 'Nhận mẫu', 'Ca chiều', 'Mẫu B');
  const ts = require('typescript');
  const source = readFileSync(new URL('../renderer/store/audit-store.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const out = {}, pending = Promise.withResolvers();
  const qcApi = { queryActivity: async params => {
    if (params.query === 'Ca chiều') await pending.promise;
    return { ok: true, data: query(params.query) };
  } };
  new Function('exports', 'require', 'window', js)(out, require, { qcApi });
  const read = out.useAuditStore.getState;
  await read().load(true);
  assert.equal(read().result.filteredCount, 2);
  read().setQuery('Ca chiều');
  const previous = read().load();
  read().setQuery('Ca sáng');
  assert.ok(read().filtering);
  assert.equal(read().result.rows.length, 0);
  await read().load();
  pending.resolve();
  await previous;
  assert.equal(read().filtering, false);
  assert.deepEqual(read().result.rows.map(row => row.target), ['Mẫu A']);
});
