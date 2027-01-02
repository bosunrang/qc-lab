// Tự khoá phiên khi không thao tác: đồng hồ khoá, cổng quyền của máy chính và
// máy trạm, mở khoá bằng mật khẩu của chính người đang đăng nhập.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { listActivity } from './helpers/activity.mjs';
import { trustedTestTls } from './helpers/lan-tls.mjs';
const require = createRequire(import.meta.url);
const main = (name) => require(`../../app-dist/main/${name}.js`);
const { SessionLock } = main('domain/session-lock');
const { openDatabase } = main('db/open-database');
const { createAccessGate } = main('ipc/access-gate');
const { createAuthHandlers } = main('ipc/auth-handlers');
const { createSettingsHandlers } = main('ipc/settings-handlers');
const { createDesktopOperations, desktopActor } = main('ipc/desktop-operations');
const { createLanInvoker, registerIpcOperations, sessionContext } = main('ipc/operations');
const { LanHttpServer } = main('lan/http-server');
const { createSessionCheck } = main('lan/session-check');

const MINUTE = 60_000;
const PASSWORD = 'mat-khau-1';

test('khoá sau đúng thời gian không thao tác; đã khoá thì thao tác không mở lại', () => {
  let now = 0;
  let minutes = 15;
  const lock = new SessionLock(() => minutes, () => now);
  now = 14 * MINUTE;
  assert.deepEqual(lock.touch(), { locked: false, minutes: 15, idleMs: 0 });
  now = 28 * MINUTE;
  assert.deepEqual(lock.check(), { locked: false, minutes: 15, idleMs: 14 * MINUTE });
  now = 29 * MINUTE;
  assert.equal(lock.blocked, false, 'cổng quyền chờ thêm một phút cho màn khoá kịp hiện');
  now = 30 * MINUTE;
  assert.equal(lock.blocked, true, 'màn khoá không hiện thì cổng vẫn tự chặn');
  assert.equal(lock.touch().locked, true);
  minutes = 0;
  assert.equal(lock.check().locked, true, 'tắt tự khoá không mở phiên đang khoá');
  lock.open();
  now = 1000 * MINUTE;
  assert.equal(lock.check().locked, false, '0 phút là không tự khoá');
});

test('vặn lùi giờ máy không kéo dài phiên', (t) => {
  let clock = 0;
  let wall = Date.parse('2027-01-02T08:00:00Z');
  t.mock.method(performance, 'now', () => clock);
  t.mock.method(Date, 'now', () => wall);
  const lock = new SessionLock(() => 15);
  clock = 16 * MINUTE;
  wall -= 3 * 60 * MINUTE;
  assert.equal(lock.check().locked, true);
});

async function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const auth = createAuthHandlers(db);
  const created = await auth.bootstrapAdmin({ data: { username: 'admin', name: 'Quản trị', password: PASSWORD } });
  assert.equal(created.ok, true, JSON.stringify(created));
  return { db, auth, user: created.data, settings: createSettingsHandlers(db, ':memory:') };
}
const TABLE = {
  listTests: { channel: 'config:listTests', lan: true, run: () => ['du-lieu'] },
  saveTest: { channel: 'config:saveTest', lan: true, run: () => ({ ok: true, data: 1 }) },
  getBusinessClock: { channel: 'clock:businessDay', lan: true, run: () => ({ today: '2026-12-25' }) },
};

test('máy chính: phiên khoá chặn mọi thao tác nghiệp vụ, mở lại bằng đúng mật khẩu', async (t) => {
  const { db, auth, user } = await setup(t);
  let now = 0;
  let actor = desktopActor(user);
  const lock = new SessionLock(() => 15, () => now);
  const session = { get: () => actor, set: (next) => { actor = next; }, lock };
  const desktop = createDesktopOperations({ db, auth }, { session });
  const handlers = new Map();
  registerIpcOperations({ handle: (channel, fn) => handlers.set(channel, fn) }, [TABLE, desktop],
    sessionContext(() => actor, () => lock.blocked), createAccessGate(db));
  const call = async (channel, input) => handlers.get(channel)({}, input);

  assert.deepEqual(await call('config:listTests'), ['du-lieu']);
  now = 15 * MINUTE;
  assert.equal((await call('auth:sessionLock')).locked, true);
  await assert.rejects(call('config:listTests'), /Phiên đang khoá/);
  assert.equal((await call('config:saveTest')).error.code, 'session-locked');
  assert.equal((await call('auth:verifyPassword', { data: { password: PASSWORD } }).catch((error) => error) instanceof Error
    || !handlers.has('auth:verifyPassword')), true);
  assert.equal((await call('clock:businessDay')).today, '2026-12-25', 'đồng hồ ngày vẫn đọc được');
  assert.equal((await call('auth:touch')).locked, true);

  const wrong = await call('auth:unlock', { data: { password: 'sai' } });
  assert.equal(wrong.error.code, 'wrong-password');
  assert.equal(lock.blocked, true);
  const opened = await call('auth:unlock', { data: { password: PASSWORD } });
  assert.equal(opened.data.username, 'admin');
  assert.deepEqual(await call('config:listTests'), ['du-lieu']);
  const types = listActivity(db).map((row) => row.type);
  assert.ok(types.includes('Mở khoá phiên') && types.includes('Mở khoá phiên thất bại'));

  // Tài khoản bị khoá trong lúc phiên đang khoá: kết thúc phiên, không mở lại.
  now += 16 * MINUTE;
  db.prepare('UPDATE users SET active=0').run();
  assert.equal((await call('auth:unlock', { data: { password: PASSWORD } })).error.code, 'unauthenticated');
  assert.equal(actor, null);
});

test('mở khoá sai quá nhiều lần thì phải chờ', async (t) => {
  const { auth, user } = await setup(t);
  const codes = [];
  for (let i = 0; i < 12; i++) {
    const result = await auth.unlockSession({ data: { password: 'sai' } }, desktopActor(user));
    codes.push(result.error.code);
    if (result.error.code === 'too-many-attempts') break;
  }
  assert.equal(codes.at(-1), 'too-many-attempts');
});

test('thời gian khoá: mặc định 15 phút, chỉ quản trị viên đổi, chỉ nhận mức cho phép', async (t) => {
  const { db, user, settings } = await setup(t);
  const actor = desktopActor(user);
  assert.equal(settings.getSessionLockMinutes(), 15);
  assert.equal(settings.saveSessionLock({ data: { minutes: 5 } }, { ...actor, role: 'technician' }).error.code, 'forbidden');
  for (const minutes of [1, -5, '10', null]) assert.equal(settings.saveSessionLock({ data: { minutes } }, actor).error.code, 'invalid-minutes');
  assert.deepEqual(settings.saveSessionLock({ data: { minutes: 0 } }, actor).data, { minutes: 0 });
  assert.equal(settings.getSessionLockMinutes(), 0);
  settings.saveSessionLock({ data: { minutes: 0 } }, actor);
  assert.equal(listActivity(db).filter((row) => row.type === 'Đổi thời gian tự khoá phiên').length, 1, 'lưu lại giá trị cũ không ghi nhật ký');
});

test('máy trạm: mỗi phiên khoá riêng, chặn ở máy chủ, mở khoá qua tuyến riêng', async (t) => {
  const { db, auth } = await setup(t);
  // Một mức phút rất nhỏ thay cho việc chờ thật; 0 là không khoá.
  let minutes = 0;
  const server = new LanHttpServer({
    login: (input, clientId) => auth.login(input, clientId),
    actorOf: (row, clientId) => ({ userId: row.id, username: row.username, name: row.name, role: row.role, clientId }),
    currentUser: (actor) => auth.getUser(actor.userId),
    sessionCheck: createSessionCheck(db),
    sessionLock: { minutes: () => minutes, unlock: (input, actor) => auth.unlockSession(input, actor) },
    invoke: createLanInvoker([TABLE], createAccessGate(db)),
    tls: trustedTestTls().source,
  });
  const port = await server.start(0, '127.0.0.1');
  t.after(() => server.stop());
  const call = async (cookie, path, body) => {
    const response = await fetch(`https://127.0.0.1:${port}${path}`, { headers: { cookie }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const login = async () => (await call('', '/api/auth/login', { data: { username: 'admin', password: PASSWORD } })).cookie;
  const rpc = (cookie, method) => call(cookie, '/api/rpc', { method, args: [] });
  const a = await login();
  const b = await login();
  assert.deepEqual((await rpc(a, 'listTests')).body, ['du-lieu']);

  minutes = 0.0001;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((await call(a, '/api/session/lock')).body.data.locked, true);
  minutes = 0;
  const read = await rpc(a, 'listTests');
  assert.equal(read.status, 200, 'phiên khoá không phải phiên hết hạn');
  assert.equal(read.body.error.code, 'session-locked');
  assert.equal(read.body.readFailed, true);
  assert.equal((await rpc(a, 'saveTest')).body.error.code, 'session-locked');
  assert.equal((await rpc(a, 'getBusinessClock')).body.today, '2026-12-25');
  assert.deepEqual((await rpc(b, 'listTests')).body, ['du-lieu'], 'phiên khác không bị khoá theo');

  assert.equal((await call(a, '/api/session/unlock', { data: { password: 'sai' } })).body.error.code, 'wrong-password');
  assert.equal((await call(a, '/api/session/touch', {})).body.data.locked, true);
  assert.equal((await call(a, '/api/session/unlock', { data: { password: PASSWORD } })).body.ok, true);
  assert.deepEqual((await rpc(a, 'listTests')).body, ['du-lieu']);
  assert.equal((await call('', '/api/session/unlock', { data: { password: PASSWORD } })).status, 401, 'không có phiên thì không mở được');
});

test('máy trạm: còn thao tác thì phiên được gia hạn, quá mốc an toàn phải nhập lại mật khẩu; đăng xuất có nhật ký', async (t) => {
  const { db, auth } = await setup(t);
  const server = new LanHttpServer({
    login: (input, clientId) => auth.login(input, clientId),
    onLogout: auth.recordLogout,
    appVersion: '9.9.9',
    actorOf: (row, clientId) => ({ userId: row.id, username: row.username, name: row.name, role: row.role, clientId }),
    currentUser: (actor) => auth.getUser(actor.userId),
    sessionCheck: createSessionCheck(db),
    sessionLock: { minutes: () => 0, unlock: (input, actor) => auth.unlockSession(input, actor) },
    invoke: createLanInvoker([TABLE], createAccessGate(db)),
    tls: trustedTestTls().source,
  });
  const port = await server.start(0, '127.0.0.1');
  t.after(() => server.stop());
  const call = (cookie, path, body) => fetch(`https://127.0.0.1:${port}${path}`, { headers: { cookie }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  assert.equal((await (await call('', '/api/health')).json()).data.version, '9.9.9');
  const cookie = (await call('', '/api/auth/login', { data: { username: 'admin', password: PASSWORD } })).headers.get('set-cookie').split(';')[0];
  const session = server.sessions.get(cookie.split('=')[1]);
  const HOUR = 60 * MINUTE;
  const age = (hours) => { session.signedInAt -= hours * HOUR; session.expiresAt -= hours * HOUR; };

  age(7);
  const touched = await call(cookie, '/api/session/touch', {});
  assert.match(touched.headers.get('set-cookie') ?? '', /Max-Age=28800/, 'cookie được gia hạn cùng phiên');
  age(7);
  assert.equal((await call(cookie, '/api/session')).status, 200, '14 giờ sau khi đăng nhập vẫn làm tiếp được');
  await call(cookie, '/api/session/touch', {});
  age(7);
  await call(cookie, '/api/session/touch', {});
  assert.ok(server.sessions.remainingMs(session) <= 3 * HOUR, 'không vượt 24 giờ kể từ lần nhập mật khẩu');
  assert.equal((await (await call(cookie, '/api/session/unlock', { data: { password: PASSWORD } })).json()).ok, true);
  assert.ok(server.sessions.remainingMs(session) > 7 * HOUR, 'nhập lại mật khẩu thì tính lại từ đầu');

  assert.equal((await call(cookie, '/api/auth/logout', {})).status, 200);
  assert.equal((await call(cookie, '/api/session')).status, 401);
  const logouts = () => listActivity(db).filter((row) => row.type === 'Đăng xuất');
  assert.equal(logouts().length, 1);
  assert.match(logouts()[0].detail, /máy trạm LAN 127\.0\.0\.1/);
  await call(cookie, '/api/auth/logout', {});
  assert.equal(logouts().length, 1, 'phiên đã kết thúc thì không ghi thêm');
});
