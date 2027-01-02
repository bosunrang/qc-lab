import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { LanSessionStore } = require('../../app-dist/main/lan/session-store.js');

let clock = 1000;
const store = new LanSessionStore(100, () => clock);
const actor = { userId: 'u1', username: 'ktv', name: 'KTV', role: 'user', clientId: 'lan:test' };
const session = store.create(actor);
assert.match(session.token, /^[A-Za-z0-9_-]{40,}$/);
assert.equal(store.get(session.token)?.actor.username, 'ktv');
clock += 101;
assert.equal(store.get(session.token), null, 'phiên hết hạn không được tái sử dụng');
const next = store.create(actor);
store.revoke(next.token);
assert.equal(store.get(next.token), null, 'đăng xuất phải thu hồi phiên ngay');
const kept = store.create(actor);
clock += 90; store.extend(kept); clock += 90;
assert.ok(store.get(kept.token), 'còn thao tác thì phiên được kéo dài');
for (let i = 0; i < 5; i++) { clock += 40; store.extend(kept); }
assert.equal(store.get(kept.token), null, 'không kéo dài quá mốc an toàn kể từ lần nhập mật khẩu');
console.log('app LAN session store tests passed');


