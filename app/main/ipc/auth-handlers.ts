// IPC handler cho module Users/Auth. Đây là module mà mọi handler khác
// (config/entry/westgard/sigma/nce/reagent) đang chờ để thay TEMP_ACTOR
// (main/index.ts) bằng actor đăng nhập thật — xem ghi chú "Danh tính tạm
// thời" ở đó. Không có session token/cookie: app chạy 1 cửa sổ Electron duy
// nhất, main process tự giữ actor đang đăng nhập trong bộ nhớ (index.ts),
// module này chỉ lo xác thực + CRUD tài khoản.
import type { Db } from '../db/sqlite-like';
import { uid } from '../domain/text-utils';
import { PASSWORD_HASH_ITERATIONS, hashPasswordAsync, verifyPasswordAsync } from '../domain/password-hash';
import {
  validateUserCreate, validateUserUpdate, validateCapabilities, validateNewPassword, validateLoginInput, validateSetAvatar,
  type UserCreateInput, type UserUpdateInput, type LoginInput,
} from '../domain/auth-validation';
import { pageById, roleLabel, roleOf, userPageIds } from '../domain/page-roles';
import { createEqaHandlers } from './eqa-handlers';
import { parseUserCapabilities } from '../domain/capabilities';
import { type Actor, type IpcResult, type PermissionDenied, writeAudit, withTransaction } from './shared';
import { sha256Hex } from '../domain/sha256';
import { checkEditVersion, writeCommand, writeCommandAsync, type WriteTx } from './write-command';
import { DEFAULT_LOGIN_THROTTLE, LoginThrottle } from '../lan/login-throttle';

/** Hash giả cùng số vòng với hash thật, dùng khi tên đăng nhập không tồn tại
 * (A10). Trước đây trường hợp này bỏ qua bước băm nên trả lời nhanh hơn hẳn
 * vài trăm ms, đo thời gian là biết tài khoản có tồn tại. Không mật khẩu nào
 * khớp được dãy 0 này. */
const MISSING_USER_HASH = `pbkdf2$${PASSWORD_HASH_ITERATIONS}$${'0'.repeat(32)}$${'0'.repeat(64)}`;

/** Giới hạn nhập sai khi xác thực lại hoặc tự đổi mật khẩu (A10): 5 lần sai
 * trong 15 phút thì khoá 15 phút, tính theo tài khoản. Cùng ngưỡng với đăng
 * nhập qua LAN. Không có ngưỡng này, ai ngồi vào máy đang đăng nhập dở là dò
 * mật khẩu của chủ phiên được không giới hạn. */
const REAUTH_THROTTLE = { maxPerPair: 5, maxPerIp: Number.MAX_SAFE_INTEGER, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000 };

interface UserRow {
  id: string; username: string; name: string; initials: string; external_code: string;
  role: string; page_perms_json: string | null; pass_hash: string; active: number;
  must_change_password: number; avatar: string; capabilities_json: string;
}

// `PublicUser` (và các kiểu dữ liệu dùng chung khác) có NGUỒN DUY NHẤT là
// `shared/qc-api.d.ts` — hợp đồng IPC giữa 2 tiến trình. Trước 2026-09-10
// file này tự khai một `PublicUser` riêng với `role: string`, trong khi hợp
// đồng khai `role: 'admin'|'technician'|'viewer'`: hai khai báo song song
// cùng tên, âm thầm lệch nhau. Không gate nào thấy vì `ipcRenderer.invoke()`
// trả `Promise<any>`. Import type từ `.d.ts` KHÔNG emit gì nên `rootDir` của
// tsconfig.app-main.json không bị ảnh hưởng (đã kiểm chứng: file build ra
// vẫn ở đúng `app-dist/main/ipc/`).
import type { PublicUser } from '../../shared/qc-api';

export type { PublicUser };

/** Nơi đăng nhập cho dòng nhật ký: cột `client_id` không hiện ở trang Nhật
 * ký hay CSV, nên ghi kèm vào phần chi tiết. */
function clientLabel(clientId: string): string {
  return clientId.startsWith('lan:') ? `máy trạm LAN ${clientId.slice(4) || '?'}` : 'máy chính';
}

function parsePagePerms(value: string | null): string[] | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String).filter(id => pageById(id)) : null;
  } catch { return null; }
}

function pageAssignment(role: string, pagePerms: string[] | null) {
  const ids = userPageIds({ role, pagePerms });
  return `${roleLabel(role)} · ${pagePerms === null ? 'mặc định theo vai trò' : 'chọn đích danh'} [${ids.join(', ')}]`;
}

class PendingAssignments extends Error {}

function toPublicUser(row: UserRow): PublicUser {
  return {
    edit_version: sha256Hex(JSON.stringify([row.id, row.name, row.role, row.active, row.page_perms_json, row.capabilities_json])),
    id: row.id, username: row.username, name: row.name, initials: row.initials || '',
    // `users.role` trong SQLite là TEXT tự do; hợp đồng khai union 3 vai trò.
    // `roleOf()` đưa mọi giá trị lạ/rỗng về 'viewer' (hẹp nhất) thay vì ép
    // kiểu bừa — cùng quy tắc mà renderer dùng, xem `page-roles.ts`.
    role: roleOf(row.role),
    pagePerms: parsePagePerms(row.page_perms_json), active: !!row.active, mustChangePassword: !!row.must_change_password,
    avatar: row.avatar || '',
    capabilities: parseUserCapabilities(row.capabilities_json),
  };
}

function forbidden(message = 'Chỉ quản trị viên mới được thực hiện thao tác này.'): IpcResult<never> {
  return { ok: false, error: { code: 'forbidden', message } };
}

export function createAuthHandlers(db: Db, now: () => number = () => Date.now()) {
  const localLogin = new LoginThrottle(DEFAULT_LOGIN_THROTTLE, now);
  const reauthThrottle = new LoginThrottle(REAUTH_THROTTLE, now);
  // Tên đăng nhập không phân biệt hoa thường, cùng quy tắc chống trùng khi tạo.
  // Dữ liệu cũ lỡ có hai tên chỉ khác hoa thường thì lấy đúng tên đã gõ.
  const findLogin = db.prepare('SELECT * FROM users WHERE username=? COLLATE NOCASE ORDER BY username=? DESC LIMIT 1');
  /** Kiểm mật khẩu của chính tài khoản đang đăng nhập, có đếm lần sai. */
  async function checkOwnPassword(row: UserRow, password: string): Promise<'ok' | 'wrong' | { retryAfterMs: number }> {
    const gate = reauthThrottle.begin(`reauth:${row.id}`, row.id);
    if ('retryAfterMs' in gate) return gate;
    if (!await verifyPasswordAsync(password, row.pass_hash)) return 'wrong';
    gate.attempt.succeed();
    return 'ok';
  }
  const tooManyAttempts = ({ retryAfterMs }: { retryAfterMs: number }): IpcResult<never> => ({
    ok: false, error: { code: 'too-many-attempts', message: `Nhập sai mật khẩu quá nhiều lần. Thử lại sau ${Math.ceil(retryAfterMs / 60000)} phút.` },
  });

  function hasAnyUsers(): boolean {
    return (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c > 0;
  }

  /** Đọc lại 1 tài khoản từ DB theo id — dùng cho `auth:currentUser`. Phải
   * đọc DB, KHÔNG dựng object từ `sessionActor`: `Actor` chỉ có id/username/
   * name/role, thiếu `pagePerms`, nên dựng tay sẽ làm renderer tưởng tài
   * khoản không bị thu hẹp quyền và hiện đủ menu sau mỗi lần reload cửa sổ.
   * Đọc DB cũng khiến admin sửa quyền của ai đó có hiệu lực ngay ở lần
   * renderer nạp lại, không cần đăng xuất. */
  function getUser(id: string): PublicUser | null {
    const row = db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined;
    return row ? toPublicUser(row) : null;
  }

  function listUsers(actor: Actor): IpcResult<PublicUser[]> {
    if (actor.role !== 'admin') return forbidden();
    const rows = db.prepare('SELECT * FROM users ORDER BY username').all() as unknown as UserRow[];
    const assignments = pendingAssignments();
    return { ok: true, data: rows.map(row => ({ ...toPublicUser(row), open_assignments: assignments.get(row.id) ?? [] })) };
  }

  /** Chỉ tên việc cần bàn giao, không trả nội dung hồ sơ cho thẻ Người dùng. */
  function pendingAssignments() {
    const byOwner = new Map<string, NonNullable<PublicUser['open_assignments']>>();
    const add = (id: string, type: 'nce' | 'eqa', label: string) => {
      if (!id) return;
      const work = byOwner.get(id) ?? [];
      work.push({ type, label });
      byOwner.set(id, work);
    };
    const rows = db.prepare(`SELECT owner_user_id, nce_id, 0 AS action FROM nce_records WHERE status NOT IN ('closed','cancelled')
      UNION ALL SELECT a.owner_user_id, n.nce_id, 1 FROM nce_actions a JOIN nce_records n ON n.id=a.nce_record_id
      WHERE a.status='open' AND n.status NOT IN ('closed','cancelled') ORDER BY nce_id, action`).all() as { owner_user_id: string; nce_id: string; action: number }[];
    for (const row of rows) add(row.owner_user_id, 'nce', `${row.action ? 'Hành động' : 'Hồ sơ'} ${row.nce_id}`);
    for (const schedule of createEqaHandlers(db).listEqaSchedule()) {
      if (schedule.status === 'planned' || schedule.status === 'overdue') add(schedule.assignee_id, 'eqa', `Ngoại kiểm ${schedule.program_name} · ${schedule.round}/${schedule.year}`);
    }
    return byOwner;
  }

  /** Chỉ dùng đúng 1 lần khi bảng `users` còn rỗng — tạo tài khoản quản trị
   * đầu tiên mà KHÔNG cần actor có sẵn (chưa ai đăng nhập được vì chưa có
   * user nào). Actor ghi audit chính là tài khoản vừa tạo.
   *
   * Mọi hàm băm mật khẩu dưới đây đều bất đồng bộ (xem `login`) và băm TRƯỚC
   * khi mở transaction để transaction ngắn. Trong lúc chờ băm, lời gọi khác
   * có thể chen vào, nên điều kiện đã kiểm trước đó được kiểm lại sau `await`. */
  const adminOnly = (actor: Actor): PermissionDenied | null => (actor.role === 'admin' ? null : forbidden() as PermissionDenied);
  const signedIn = (): null => null;

  async function bootstrapAdmin(input: { data: UserCreateInput }): Promise<IpcResult<PublicUser>> {
    const already: IpcResult<never> = { ok: false, error: { code: 'already-bootstrapped', message: 'Hệ thống đã có tài khoản, không thể khởi tạo lại.' } };
    if (hasAnyUsers()) return already;
    const result = validateUserCreate(input.data, []);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { username, name, initials, password } = result.data;
    const id = uid();
    const passHash = await hashPasswordAsync(password);
    // Hai lần bấm "Khởi tạo" dồn nhau không được tạo hai tài khoản quản trị.
    if (hasAnyUsers()) return already;
    // eslint-disable-next-line no-restricted-syntax -- thao tác trước đăng nhập
    const row = withTransaction(db, () => {
      db.prepare('INSERT INTO users(id,username,name,initials,role,pass_hash,active,must_change_password) VALUES (?,?,?,?,?,?,1,0)')
        .run(id, username, name, initials, 'admin', passHash);
      // Ghi trước khi có phiên đăng nhập: không có actor để qua writeCommand(),
      // người thực hiện là chính tài khoản vừa tạo.
      // eslint-disable-next-line no-restricted-syntax -- thao tác trước đăng nhập
      writeAudit(db, { userId: id, username, name, role: 'admin', clientId: 'bootstrap' }, 'Khởi tạo tài khoản quản trị', `Tạo tài khoản quản trị đầu tiên "${username}"`, username);
      return db.prepare('SELECT * FROM users WHERE id=?').get(id) as unknown as UserRow;
    });
    return { ok: true, data: toPublicUser(row) };
  }

  /** Bất đồng bộ vì đây là cổng KHÔNG cần đăng nhập, mở cả qua LAN: mỗi lần
   * thử phải băm 600.000 vòng, chạy đồng bộ thì vài yêu cầu dồn dập đủ làm đơ
   * main process. Chỉ phần băm là chờ; đọc và ghi SQLite vẫn đồng bộ.
   *
   * `clientId` là nơi đăng nhập: `app-desktop` cho máy chính, `lan:<ip>` cho
   * máy trạm (`lan/http-server.ts`). Lần đăng nhập sai cũng ghi nhật ký kèm
   * nơi thử (GV3); máy trạm LAN đã có bộ đếm chặn thử dồn dập trước bước này. */
  async function login(input: { data: LoginInput }, clientId = 'app-desktop'): Promise<IpcResult<PublicUser>> {
    const result = validateLoginInput(input.data);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { username, password } = result.data;
    // Máy trạm đã được đếm tại máy chủ HTTP. Máy chính và bản xem
    // trước giữ bộ đếm riêng, kể cả khi có nhiều yêu cầu cùng lúc.
    const gate = clientId.startsWith('lan:') ? null : localLogin.begin('desktop', username);
    if (gate && 'retryAfterMs' in gate) return tooManyAttempts(gate);
    const stored = findLogin.get(username, username) as UserRow | undefined;
    // Tên không tồn tại vẫn băm đủ vòng để thời gian trả lời như sai mật khẩu.
    const passwordOk = await verifyPasswordAsync(password, stored?.pass_hash ?? MISSING_USER_HASH) && !!stored;
    // Đọc lại SAU khi chờ băm: trong lúc đó admin có thể vừa khoá tài khoản
    // hoặc đổi mật khẩu, nên kết luận phải dựa trên hàng hiện tại.
    const row = findLogin.get(username, username) as UserRow | undefined;
    const failed = (reason: string) => {
      // Không có phiên: người thực hiện là tài khoản bị thử (hoặc chỉ tên đã
      // gõ khi tài khoản không tồn tại). Không bao giờ ghi mật khẩu.
      const actor: Actor = row
        ? { userId: row.id, username: row.username, name: row.name, role: row.role, clientId }
        : { userId: '', username, name: username, role: '', clientId };
      // eslint-disable-next-line no-restricted-syntax -- thao tác trước đăng nhập
      writeAudit(db, actor, 'Đăng nhập thất bại', `${reason} · ${clientLabel(clientId)}`, username);
    };
    if (!row || !passwordOk || row.pass_hash !== stored?.pass_hash) {
      failed(row ? 'Sai mật khẩu' : 'Tài khoản không tồn tại');
      return { ok: false, error: { code: 'invalid-credentials', message: 'Sai tên đăng nhập hoặc mật khẩu.' } };
    }
    if (!row.active) {
      failed('Tài khoản đã bị khoá');
      return { ok: false, error: { code: 'inactive', message: 'Tài khoản đã bị khoá.' } };
    }
    const user = toPublicUser(row);
    if (user.pagePerms?.length === 0) {
      failed('Tài khoản không còn thẻ được phép dùng');
      return { ok: false, error: { code: 'forbidden', message: 'Tài khoản chưa có thẻ được phép dùng. Vui lòng liên hệ quản trị viên để cấp quyền.' } };
    }
    // Đăng nhập chưa có phiên nên không qua writeCommand(); chỉ ghi nhật ký.
    // eslint-disable-next-line no-restricted-syntax -- thao tác trước đăng nhập
    writeAudit(db, { userId: row.id, username: row.username, name: row.name, role: row.role, clientId }, 'Đăng nhập', `Đăng nhập thành công · ${clientLabel(clientId)}`, row.username);
    gate?.attempt.succeed();
    return { ok: true, data: user };
  }

  /** Dòng nhật ký đăng xuất, dùng chung cho cửa sổ máy chính và máy trạm LAN. */
  function recordLogout(actor: Actor): void {
    // eslint-disable-next-line no-restricted-syntax -- phiên đang kết thúc, không có dữ liệu nào để ghi cùng
    writeAudit(db, actor, 'Đăng xuất', `Đăng xuất khỏi ứng dụng · ${clientLabel(actor.clientId)}`, actor.username);
  }

  // Ghi quyền trong cùng giao dịch với thông tin tài khoản, giữ nhật ký cấp/thu riêng.
  function saveCapabilities(tx: WriteTx, id: string, username: string, before: string[], after: string[]) {
    db.prepare('UPDATE users SET capabilities_json=? WHERE id=?').run(JSON.stringify(after), id);
    const list = (items: string[]) => (items.length ? items.join(', ') : 'không có quyền riêng');
    tx.audit('Phân quyền nghiệp vụ', `"${username}" (${id}) · ${list(before)} → ${list(after)}`, username);
  }

  const createUser = writeCommandAsync(db, 'createUser', adminOnly, async (w, input: { data: UserCreateInput }): Promise<IpcResult<PublicUser>> => {
    const existingUsernames = () => (db.prepare('SELECT username FROM users').all() as { username: string }[]).map(r => r.username);
    const result = validateUserCreate(input.data, existingUsernames());
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { username, name, initials, role, password, pagePerms, capabilities } = result.data;
    const id = uid();
    const passHash = await hashPasswordAsync(password);
    // Kiểm trùng tên lần nữa: một lần tạo khác cùng tên có thể vừa xong.
    const recheck = validateUserCreate(input.data, existingUsernames());
    if (!recheck.ok) return { ok: false, error: { code: recheck.code, message: recheck.message } };
    w.commit((tx) => {
      db.prepare('INSERT INTO users(id,username,name,initials,role,page_perms_json,pass_hash,active,must_change_password) VALUES (?,?,?,?,?,?,?,1,1)')
        .run(id, username, name, initials, role, JSON.stringify(pagePerms), passHash);
      tx.audit('Thêm người dùng', `Tạo tài khoản "${username}" (${id}) · ${pageAssignment(role, input.data.pagePerms == null ? null : pagePerms)} · yêu cầu đổi mật khẩu`, username);
      if (capabilities.length) saveCapabilities(tx, id, username, [], capabilities);
      tx.changed(['users']);
    });
    return { ok: true, data: toPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id) as unknown as UserRow) };
  });

  /** Chặn tự khoá/tự hạ quyền chính mình khỏi admin nếu đó là admin ACTIVE
   * cuối cùng — tránh khoá cứng, không còn ai vào sửa lại được (không có
   * đường "quên mật khẩu" nào khác trong app 1-cửa-sổ này). */
  function wouldRemoveLastActiveAdmin(db_: Db, targetId: string, nextRole: string, nextActive: boolean): boolean {
    if (nextRole === 'admin' && nextActive) return false;
    const target = db_.prepare('SELECT role, active FROM users WHERE id=?').get(targetId) as { role: string; active: number } | undefined;
    if (!target || target.role !== 'admin' || !target.active) return false;
    const otherActiveAdmins = (db_.prepare("SELECT COUNT(*) as c FROM users WHERE role='admin' AND active=1 AND id != ?").get(targetId) as { c: number }).c;
    return otherActiveAdmins === 0;
  }

  const updateUser = writeCommand(db, 'updateUser', adminOnly, (w, input: { id: unknown; expectedVersion: unknown; data: UserUpdateInput }): IpcResult<PublicUser> => {
    const actor = w.actor;
    const id = String(input.id || '');
    const existing = db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy người dùng.' } };
    const toggleOnly = typeof input.data?.active === 'boolean' && Object.keys(input.data).length === 1;
    const result = validateUserUpdate(toggleOnly ? { name: existing.name, role: existing.role, active: input.data.active } : input.data);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { name, role, active, initials, pagePerms, capabilities } = result.data;
    if (wouldRemoveLastActiveAdmin(db, id, role, active)) {
      return { ok: false, error: { code: 'last-admin', message: 'Phải còn ít nhất 1 quản trị viên đang hoạt động.' } };
    }
    // Tự sửa quyền của CHÍNH MÌNH bị chặn — một admin hạ quyền chính mình rồi
    // mất luôn trang Người dùng là không tự cứu được. Đổi tên/khoá thì không rơi vào đây.
    if (id === actor.userId && (pagePerms !== undefined || capabilities !== undefined || role !== existing.role)) {
      return { ok: false, error: { code: 'self-perms', message: 'Không thể tự sửa quyền của tài khoản đang đăng nhập. Hãy dùng tài khoản quản trị khác nếu cần thay đổi.' } };
    }
    const current = toPublicUser(existing);
    checkEditVersion(input.expectedVersion, current.edit_version);
    const beforePages = current.pagePerms;
    const pagesChanged = pagePerms !== undefined && (beforePages === null || beforePages.length !== pagePerms.length || pagePerms.some(p => !beforePages.includes(p)));
    const beforeCapabilities = [...current.capabilities].sort();
    const capabilitiesChanged = capabilities !== undefined && beforeCapabilities.join() !== capabilities.join();
    if (current.active === active && (toggleOnly || (name === existing.name && role === existing.role && !pagesChanged && !capabilitiesChanged))) return w.noChange(current);
    const permsText = pagesChanged || role !== existing.role
      ? `${pageAssignment(existing.role, beforePages)} → ${pageAssignment(role, pagesChanged ? pagePerms : beforePages)}`
      : roleLabel(role);
    w.commit((tx) => {
      checkEditVersion(input.expectedVersion, getUser(id)?.edit_version);
      if (toggleOnly) db.prepare('UPDATE users SET active=? WHERE id=?').run(active ? 1 : 0, id);
      else db.prepare('UPDATE users SET name=?, initials=?, role=?, active=? WHERE id=?').run(name, initials, role, active ? 1 : 0, id);
      // `pagePerms` là field tuỳ chọn: thiếu field nghĩa là giữ nguyên, không phải xoá.
      if (pagesChanged) db.prepare('UPDATE users SET page_perms_json=? WHERE id=?').run(JSON.stringify(pagePerms), id);
      tx.audit('Sửa người dùng', `Cập nhật "${existing.username}" (${id}) · ${existing.name !== name ? existing.name + " → " + name + " · " : ""}${permsText}, ${active ? 'hoạt động' : 'đã khoá'}`, existing.username);
      if (capabilitiesChanged) saveCapabilities(tx, id, existing.username, beforeCapabilities, capabilities);
      tx.changed(['users']);
    });
    return { ok: true, data: toPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id) as unknown as UserRow) };
  });

  /** Cấp/thu quyền nghiệp vụ (`nce.release`, `nce.approve`, `qc.config` — xem
   * `domain/capabilities.ts`) cho một tài khoản. Tên IPC giữ từ lúc chỉ có
   * quyền NCE. Người chỉ xem không được cấp: mọi capability đều là quyền ghi.
   * Quản trị viên mặc nhiên có tất cả, nên lưu cho tài khoản quản trị không đổi
   * gì thực tế nhưng vẫn được ghi để giữ lựa chọn khi vai trò đổi. */
  const setNceCapabilities = writeCommand(db, 'setNceCapabilities', adminOnly, (w, input: { id: unknown; capabilities: unknown }): IpcResult<PublicUser> => {
    const id = String(input?.id || '');
    const existing = db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy người dùng.' } };
    const checked = validateCapabilities(input.capabilities, existing.role);
    if (!checked.ok) return { ok: false, error: { code: checked.code, message: checked.message } };
    const capabilities = checked.data;
    const before = parseUserCapabilities(existing.capabilities_json).sort();
    if (JSON.stringify(before) === JSON.stringify(capabilities)) return w.noChange(toPublicUser(existing));
    w.commit((tx) => {
      saveCapabilities(tx, id, existing.username, before, capabilities);
      tx.changed(['users']);
    });
    return { ok: true, data: toPublicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id) as unknown as UserRow) };
  });

  /** Admin đặt lại mật khẩu cho người khác — luôn bật must_change_password
   * để buộc đổi lại ở lần đăng nhập kế tiếp, không âm thầm giữ mật khẩu admin
   * vừa gõ làm mật khẩu lâu dài của người dùng. */
  const resetPassword = writeCommandAsync(db, 'resetPassword', adminOnly, async (w, input: { id: unknown; data: { newPassword?: unknown } }): Promise<IpcResult<{ id: string }>> => {
    const id = String(input.id || '');
    const notFound: IpcResult<never> = { ok: false, error: { code: 'not-found', message: 'Không tìm thấy người dùng.' } };
    const existing = db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined;
    if (!existing) return notFound;
    const result = validateNewPassword(input.data?.newPassword);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const passHash = await hashPasswordAsync(result.data);
    // Tài khoản có thể vừa bị xoá trong lúc băm.
    if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(id)) return notFound;
    w.commit((tx) => {
      db.prepare('UPDATE users SET pass_hash=?, must_change_password=1 WHERE id=?').run(passHash, id);
      tx.audit('Đặt lại mật khẩu', `Đặt lại mật khẩu cho "${existing.username}"`, existing.username);
      tx.changed(['users']);
    });
    return { ok: true, data: { id } };
  });


  async function verifyOwnPassword(input: { data: { password?: unknown } }, actor: Actor): Promise<IpcResult<{ ok: true }>> {
    const row = db.prepare('SELECT * FROM users WHERE id=?').get(actor.userId) as UserRow | undefined;
    const wrong: IpcResult<never> = { ok: false, error: { code: 'wrong-password', message: 'Mật khẩu không đúng.' } };
    if (!row) return wrong;
    const checked = await checkOwnPassword(row, String(input.data?.password || ''));
    if (checked === 'wrong') return wrong;
    if (checked !== 'ok') return tooManyAttempts(checked);
    return { ok: true, data: { ok: true } };
  }

  /** Mở lại phiên đang khoá bằng mật khẩu của chính người đang đăng nhập. Tài
   * khoản vừa bị khoá hoặc xoá thì phiên kết thúc, không mở lại được. */
  const unlockSession = writeCommandAsync(db, 'unlockSession', signedIn, async (w, input: { data: { password?: unknown } }): Promise<IpcResult<PublicUser>> => {
    const read = () => db.prepare('SELECT * FROM users WHERE id=?').get(w.actor.userId) as UserRow | undefined;
    const ended: IpcResult<never> = { ok: false, error: { code: 'unauthenticated', message: 'Tài khoản không còn dùng được. Vui lòng đăng nhập lại.' } };
    const row = read();
    if (!row?.active) return ended;
    const checked = await checkOwnPassword(row, String(input?.data?.password || ''));
    if (checked === 'wrong') {
      w.commit((tx) => { tx.audit('Mở khoá phiên thất bại', `Sai mật khẩu · ${clientLabel(w.actor.clientId ?? '')}`, row.username); tx.changed(['activity']); });
      return { ok: false, error: { code: 'wrong-password', message: 'Mật khẩu không đúng.' } };
    }
    if (checked !== 'ok') return tooManyAttempts(checked);
    // Trong lúc băm, admin có thể vừa khoá tài khoản hoặc đặt lại mật khẩu.
    const current = read();
    if (!current?.active || current.pass_hash !== row.pass_hash) return ended;
    w.commit((tx) => { tx.audit('Mở khoá phiên', `Tiếp tục phiên đã tự khoá · ${clientLabel(w.actor.clientId ?? '')}`, row.username); tx.changed(['activity']); });
    return { ok: true, data: toPublicUser(current) };
  });

  const changeOwnPassword = writeCommandAsync(db, 'changeOwnPassword', signedIn, async (w, input: { data: { oldPassword?: unknown; newPassword?: unknown } }): Promise<IpcResult<{ id: string }>> => {
    const actor = w.actor;
    const row = db.prepare('SELECT * FROM users WHERE id=?').get(actor.userId) as UserRow | undefined;
    if (!row) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy tài khoản.' } };
    const wrong: IpcResult<never> = { ok: false, error: { code: 'wrong-password', message: 'Mật khẩu hiện tại không đúng.' } };
    const checked = await checkOwnPassword(row, String(input.data?.oldPassword || ''));
    if (checked === 'wrong') return wrong;
    if (checked !== 'ok') return tooManyAttempts(checked);
    const result = validateNewPassword(input.data?.newPassword);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const passHash = await hashPasswordAsync(result.data);
    // Mật khẩu có thể vừa bị admin đặt lại trong lúc băm: mật khẩu cũ vừa
    // kiểm không còn là mật khẩu hiện hành, không được ghi đè.
    const current = db.prepare('SELECT pass_hash FROM users WHERE id=?').get(row.id) as { pass_hash: string } | undefined;
    if (current?.pass_hash !== row.pass_hash) return wrong;
    w.commit((tx) => {
      db.prepare('UPDATE users SET pass_hash=?, must_change_password=0 WHERE id=?').run(passHash, row.id);
      tx.audit('Đổi mật khẩu', `Tự đổi mật khẩu`, row.username);
      // Trước đây thiếu: danh sách người dùng đang mở vẫn thấy cờ "phải đổi mật khẩu".
      tx.changed(['users']);
    });
    return { ok: true, data: { id: row.id } };
  });

  /** Đổi/xoá ảnh đại diện — LUÔN tự phục vụ (chỉ trên `actor.userId`, không
   * nhận id người khác): avatar chỉ đổi được cho chính tài khoản đang đăng
   * nhập, không phải thao tác quản trị. Renderer đã resize về canvas 160×160
   * trước khi gửi lên (đúng lời hứa "Ảnh sẽ được cắt vuông và thu nhỏ tự
   * động" trong `AvatarModal.tsx`) — main không resize lại, chỉ validate hình
   * dạng data URL. */
  const setAvatar = writeCommand(db, 'setAvatar', signedIn, (w, input: { data: { dataUrl?: unknown } }): IpcResult<{ avatar: string }> => {
    const actor = w.actor;
    const result = validateSetAvatar(input.data?.dataUrl);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    w.commit((tx) => {
      db.prepare('UPDATE users SET avatar=? WHERE id=?').run(result.data, actor.userId);
      tx.audit('Cập nhật ảnh đại diện', 'Đổi ảnh đại diện cá nhân', actor.username);
      tx.changed(['users']);
    });
    return { ok: true, data: { avatar: result.data } };
  });

  const clearAvatar = writeCommand(db, 'clearAvatar', signedIn, (w): IpcResult<{ avatar: string }> => {
    const actor = w.actor;
    w.commit((tx) => {
      db.prepare("UPDATE users SET avatar='' WHERE id=?").run(actor.userId);
      tx.audit('Cập nhật ảnh đại diện', 'Xoá ảnh đại diện cá nhân', actor.username);
      tx.changed(['users']);
    });
    return { ok: true, data: { avatar: '' } };
  });


  const deleteUser = writeCommand(db, 'deleteUser', adminOnly, (w, input: { id: unknown; expectedVersion: unknown }): IpcResult<{ id: string }> => {
    const actor = w.actor;
    const id = String(input.id || '');
    const existing = db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy người dùng.' } };
    if (id === actor.userId) {
      return { ok: false, error: { code: 'self-delete', message: 'Không thể tự xoá tài khoản đang đăng nhập.' } };
    }
    if (wouldRemoveLastActiveAdmin(db, id, 'viewer', false)) {
      return { ok: false, error: { code: 'last-admin', message: 'Phải còn ít nhất 1 quản trị viên đang hoạt động.' } };
    }
    try {
      w.commit((tx) => {
        checkEditVersion(input.expectedVersion, getUser(id)?.edit_version);
        // Việc được giao có thể đổi dù phiên bản tài khoản vẫn khớp.
        const pending = pendingAssignments().get(id);
        if (pending?.length) throw new PendingAssignments(`Cần bàn giao ${pending.length} việc trước khi xoá tài khoản. ${pending.map(item => item.label).join(' · ')}`);
        db.prepare('DELETE FROM users WHERE id=?').run(id);
        tx.audit('Xoá người dùng', `Xoá tài khoản "${existing.username}" (${id}) · ${roleLabel(existing.role)}`, existing.username);
        tx.changed(['users']);
      });
    } catch (error) {
      if (error instanceof PendingAssignments) return { ok: false, error: { code: 'pending-assignments', message: error.message } };
      throw error;
    }
    return { ok: true, data: { id } };
  });

  return { hasAnyUsers, getUser, listUsers, bootstrapAdmin, login, recordLogout, createUser, updateUser, deleteUser, resetPassword, setNceCapabilities, changeOwnPassword, verifyOwnPassword, unlockSession, setAvatar, clearAvatar };
}

export type AuthHandlers = ReturnType<typeof createAuthHandlers>;


