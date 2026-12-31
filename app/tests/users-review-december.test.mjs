// Người dùng và phân công ngày 24/12/2026. Mỗi ca có CSDL riêng.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { must } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { applySchema } = require('../../app-dist/main/db/schema.js');
const { dumpAllTables, restoreAllTables } = require('../../app-dist/main/db/table-io.js');
const { createAuthHandlers } = require('../../app-dist/main/ipc/auth-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { createEqaHandlers } = require('../../app-dist/main/ipc/eqa-handlers.js');
const { addChangeListener } = require('../../app-dist/main/ipc/shared.js');
const admin = { userId: 'admin', name: 'Quản trị', username: 'quantri', role: 'admin', clientId: 'test' };
const staff = { userId: 'ktv-cu', name: 'Kỹ thuật viên thử', username: 'ktv', role: 'technician' };
const action = { kind: 'corrective', description: 'Rà soát phiếu nhận mẫu', ownerUserId: staff.userId, dueDate: '2026-09-26' };
const ref = d => ({ id: d.record.id, expectedVersion: d.record.row_version });

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const auth = createAuthHandlers(db), nce = createNceHandlers(db);
  const seed = user => db.prepare('INSERT INTO users(id,username,name,role) VALUES(?,?,?,?)').run(user.userId, user.username, user.name, user.role);
  seed(admin); seed(staff);
  const get = () => auth.getUser(staff.userId);
  const edit = (extra, expectedVersion = get().edit_version) => auth.updateUser({ id: staff.userId, expectedVersion,
    data: { name: get().name, role: staff.role, active: true, ...extra } }, admin);
  const remove = (expectedVersion = get().edit_version) => auth.deleteUser({ id: staff.userId, expectedVersion }, admin);
  const assign = () => {
    const created = must(nce.createNce({ data: { source: 'other', phase: 'pre', detectedAt: '2026-09-23',
      description: 'Thiếu thông tin mẫu thử', correction: 'Liên hệ nơi gửi mẫu', holdResults: true, ownerUserId: staff.userId } }, admin));
    return must(nce.addNceAction({ data: { ...ref(created), action } }, admin));
  };
  return { db, auth, nce, get, edit, remove, seed, assign };
}

test('ND01: bàn giao hết việc mới được xoá, giữ tên lúc nhận và lịch sử đổi người phụ trách', t => {
  const { auth, nce, get, edit, remove, assign, seed } = setup(t);
  const version = get().edit_version;
  let d = assign();
  const blocked = remove(version);
  assert.equal(blocked.error.code, 'pending-assignments');
  assert.ok(blocked.error.message.includes(d.record.nce_id));
  assert.deepEqual(must(auth.listUsers(admin)).find(u => u.id === staff.userId).open_assignments.map(item => item.type), ['nce', 'nce']);
  must(edit({ name: 'Người vừa đổi tên' }));
  const history = assign();
  must(nce.cancelNce({ data: { ...ref(history), reason: 'Lập trùng hồ sơ cũ' } }, admin));
  d = must(nce.updateNce({ data: { ...ref(d), patch: { ownerUserId: admin.userId } } }, admin));
  assert.match(remove().error.message, /Hành động/);
  d = must(nce.updateNceAction({ data: { ...ref(d), actionId: d.actions[0].id, action: { ...action, ownerUserId: admin.userId } } }, admin));
  must(remove());
  seed({ ...staff, userId: 'ktv-moi', name: 'Tài khoản mới cùng tên đăng nhập' });
  const old = nce.getNce(history.record.id, admin);
  assert.equal(old.record.owner_name, 'Người vừa đổi tên');
  assert.equal(old.actions[0].owner_name, 'Người vừa đổi tên');
  assert.deepEqual(JSON.parse(d.revisions.at(-2).changes_json).ownerName, [staff.name, admin.name]);
  assert.equal(JSON.parse(d.revisions.at(-1).changes_json)['action:' + d.actions[0].id][0].ownerName, staff.name);
});

test('ND01: nâng cấp và phục hồi hồ sơ cũ chỉ nối theo mã, hiển thị mã nếu không còn tên', t => {
  const { db, assign } = setup(t);
  const dossier = assign();
  db.exec(`ALTER TABLE nce_records DROP COLUMN owner_name_snapshot;
    ALTER TABLE nce_actions DROP COLUMN owner_name_snapshot;
    UPDATE nce_actions SET owner_user_id='khong-con-tai-khoan';
    UPDATE app_meta SET value='25' WHERE key='schemaVersion'`);
  const backup = dumpAllTables(db);
  const restored = openDatabase(':memory:');
  t.after(() => restored.close());
  restoreAllTables(restored, backup);
  applySchema(db);
  for (const opened of [db, restored]) {
    const view = createNceHandlers(opened).getNce(dossier.record.id, admin);
    assert.equal(view.record.owner_name_snapshot, staff.name);
    assert.match(view.actions[0].owner_name, /khong-con-tai-khoan.*đối chiếu/);
  }
});

test('ND01: lịch ngoại kiểm chưa nộp cũng cần bàn giao', t => {
  const { db, remove } = setup(t);
  const eqa = createEqaHandlers(db);
  must(eqa.saveEqaSchedule({ data: { programName: 'Sinh hoá', year: 2026, round: 'ĐỢT 01', dueDate: '2026-09-24', assigneeId: staff.userId } }, admin));
  assert.match(remove().error.message, /Ngoại kiểm.*Sinh hoá/);
});

test('ND02: hiển thị cảnh báo khi KTV không thể mở thẻ, vẫn cho phép phân công ghi thay', t => {
  const { nce, edit, assign } = setup(t);
  const allowed = () => nce.listNceUsers().find(u => u.id === staff.userId).can_access_actions;
  assert.equal(allowed(), true);
  must(edit({ pagePerms: ['dash'] }));
  assert.equal(allowed(), false);
  const d = assign();
  assert.equal(d.record.owner_user_id, staff.userId);
  assert.equal(d.actions[0].owner_user_id, staff.userId);
});

test('ND02, ND03: cảnh báo ngay trên ô giao việc và mô tả trách nhiệm ký, đánh giá đi kèm', async t => {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)),
    logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
  t.after(() => server.close());
  const { UserSelect } = await server.ssrLoadModule('/pages/actions/shared.tsx');
  const field = canAccess => renderToStaticMarkup(createElement(UserSelect, { id: 'owner', value: staff.userId,
    users: [{ id: staff.userId, name: staff.name, username: staff.username, can_access_actions: canAccess }], onChange() {} }));
  assert.match(field(false), /aria-describedby="owner-warning".*bố trí người ghi thay/);
  assert.doesNotMatch(field(true), /owner-warning|ghi thay/);
  const { userAccessSummary, userPageAccess } = await server.ssrLoadModule('/pages/users/user-access.ts');
  const { ROLE_LIST, rolePageIds } = await server.ssrLoadModule('/lib/permissions.ts');
  await t.test('Mỗi thẻ được cấp xuất hiện đúng một lần theo vai trò', () => {
    for (const role of ROLE_LIST) {
      const { groups, allowed } = userPageAccess(role);
      const visible = groups.flatMap(group => group.pages.map(page => page.id));
      assert.deepEqual(visible.sort(), rolePageIds(role).sort(), role);
      assert.deepEqual(allowed.slice().sort(), visible, role);
      assert.equal(groups.some(group => group.system), role === 'admin');
    }
  });
  for (const [id, expected] of [['qc.config', /ký xem xét nội kiểm tháng.*máy chính/], ['nce.approve', /ký xem xét ngoại kiểm/], ['nce.release', /ảnh hưởng bệnh nhân/]]) {
    assert.match(userAccessSummary({ ...staff, capabilities: [id] }).capabilities, expected);
  }
});

test('ND04, ND05, NK02: bỏ qua bản giống nhau, ghi mã thẻ trước sau và từ chối xoá từ bản cũ', t => {
  const { db, get, auth, edit, remove } = setup(t);
  const before = get().edit_version;
  const log = () => db.prepare("SELECT detail FROM activity WHERE type='Sửa người dùng' ORDER BY seq").all();
  const changes = [];
  const dispose = addChangeListener(p => changes.push(...p.tables));
  try {
    must(edit({}));
    assert.deepEqual(changes, []);
    assert.equal(log().length, 0);
    must(edit({ pagePerms: ['entry'] }));
    must(edit({ pagePerms: ['sigma'] }));
    assert.ok(changes.includes('users'));
    assert.match(log()[0].detail, /ktv-cu.*mặc định theo vai trò.*→.*chọn đích danh.*\[entry\]/);
    assert.match(log()[1].detail, /ktv-cu.*\[entry\].*→.*\[sigma\]/);
    assert.equal(edit({ pagePerms: ['sigma'] }, before).error.code, 'stale');
    assert.equal(remove(before).error.code, 'stale');
    assert.equal(auth.deleteUser({ id: staff.userId }, admin).error.code, 'stale');
    assert.equal(log().length, 2);
    must(remove());
    assert.equal(get(), null);
  } finally { dispose(); }
});

test('F11 · Tổng quan chỉ đưa nội dung hồ sơ NCE cho người mở được Khắc phục sự cố', t => {
  const { nce, edit, seed, assign } = setup(t);
  const viewer = { userId: 'xem', name: 'Người chỉ xem', username: 'xem', role: 'viewer' };
  seed(viewer);
  const { record } = assign();
  const [full] = nce.listNceSummary(staff);
  assert.equal(full.description, record.description);

  must(edit({ pagePerms: ['dash', 'inventory'] }));
  for (const user of [staff, viewer]) {
    const [row] = nce.listNceSummary(user);
    // Liệt kê đủ khoá: thêm trường vào tóm tắt phải là quyết định có chủ ý.
    assert.deepEqual(Object.keys(row).sort(), ['description', 'due_date', 'id', 'nce_id', 'overdue_action_days', 'overdue_days',
      'overdue_review_days', 'owner_name', 'review_due_today', 'status', 'test_id']);
    assert.deepEqual(row, { ...full, description: '' });
    assert.ok(!JSON.stringify(row).includes(record.correction));
  }
  must(edit({ pagePerms: null }));
  assert.equal(nce.listNceSummary(staff)[0].description, record.description, 'cấp lại quyền thì đọc được ngay');
});
