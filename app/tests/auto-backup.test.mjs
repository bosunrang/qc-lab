// Sao lưu tự động: lịch chạy và chạy bù, dọn bản cũ, tạo tệp có kiểm tra, và
// trạng thái/nhật ký của mỗi lần chạy. Dùng CSDL tệp thật vì bản sao được chụp
// bằng kết nối chỉ đọc riêng, đúng như tiến trình phụ của app.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { listActivity } from './helpers/activity.mjs';
const require = createRequire(import.meta.url);
const main = (name) => require(`../../app-dist/main/${name}.js`);
const { openDatabase, openExistingDatabase } = main('db/open-database');
const { createAutoBackupFile } = main('db/auto-backup-file');
const { autoBackupSourceId, createAutoBackupHandlers } = main('ipc/auto-backup-handlers');
const { createBackupHandlers } = main('ipc/backup-handlers');
const { MACHINE_LOCAL_META_KEYS } = main('domain/cloud-backup');
const { DEFAULT_AUTO_BACKUP, autoBackupDue, abandonedPartials, autoBackupFileName, autoBackupPrefix, autoBackupsToRemove, parseAutoBackupConfig } = main('domain/auto-backup');

const admin = { userId: 'a', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);

test('đến hạn theo giờ hẹn gần nhất đã qua, có chạy bù', () => {
  const due = (last, now, patch = {}) => autoBackupDue({ ...DEFAULT_AUTO_BACKUP, ...patch }, last && last.toISOString(), now);
  assert.equal(due(null, at(25, 8)), true, 'chưa có bản nào');
  assert.equal(due(at(24, 17, 1), at(25, 16, 59)), false, 'chưa tới giờ hẹn hôm nay');
  assert.equal(due(at(24, 17, 1), at(25, 17)), true, 'đúng giờ hẹn');
  assert.equal(due(at(25, 17, 1), at(25, 23)), false, 'hôm nay đã chạy');
  assert.equal(due(at(22, 17), at(25, 8)), true, 'máy tắt lúc hẹn: chạy bù buổi sáng');
  assert.equal(due(at(28, 17), at(25, 8)), true, 'mốc ở tương lai do đồng hồ sai không chặn sao lưu');
  assert.equal(due(null, at(25, 18), { enabled: false }), false, 'đã tắt');
});

test('cấu hình hỏng hoặc thiếu trường trở về mặc định', () => {
  assert.deepEqual(parseAutoBackupConfig(null), DEFAULT_AUTO_BACKUP);
  assert.deepEqual(parseAutoBackupConfig({ enabled: 'x', hour: 24, keep: 0, folder: 3 }), DEFAULT_AUTO_BACKUP);
  assert.deepEqual(parseAutoBackupConfig({ enabled: false, hour: 0, keep: 30, folder: 'D:/x' }), { enabled: false, hour: 0, keep: 30, folder: 'D:/x' });
});

test('F09 · chỉ dọn bản tự động của đúng nguồn, kể cả khi tên máy trùng nhau sau chuẩn hoá', () => {
  const prefix = (host, machine) => autoBackupPrefix(host, autoBackupSourceId(machine, 'C:/du-lieu'));
  for (const [a, b, machineB] of [['MAY-XN', 'MAY-XN-2', 'ma-B'], ['LAB_01', 'LAB01', 'ma-B'], ['MÁY-ĐO', 'MAY-O', 'ma-B'], ['LAB', 'LAB', 'ma-B'], ['LAB', 'LAB-1', 'ma-A']]) {
    const [mineId, otherId] = [prefix(a, 'ma-A'), prefix(b, machineB)];
    const mine = [21, 22, 23, 24].map((day) => autoBackupFileName(mineId, at(day, 17)));
    const other = [1, 2, 3].map((day) => autoBackupFileName(otherId, at(day, 17)));
    const old = 'qclab-tu-dong-' + a + '-20261101-170000.sqlite';
    const names = [...mine, ...other, old, 'QCLab-backup.sqlite', `${mineId}ghi-chu.sqlite`, `${mine[0]}.0123abcd.partial`];
    assert.deepEqual(autoBackupsToRemove(names, mineId, 2, mine.at(-1)), mine.slice(0, 2), a + ' / ' + b);
    assert.deepEqual(autoBackupsToRemove(names, mineId, 7, mine.at(-1)), []);
    assert.deepEqual(autoBackupsToRemove(names, otherId, 2, other.at(-1)), other.slice(0, 1));
  }
  assert.match(prefix('Máy phòng 1', 'ma-A'), /^qclab-tu-dong-[A-Za-z0-9-]+-[0-9a-f]{12}-$/);
});

test('F09 · định danh nguồn theo máy và thư mục dữ liệu', () => {
  assert.equal(autoBackupSourceId('ma-A', 'C:/Du-Lieu'), autoBackupSourceId('ma-A', 'c:/du-lieu/'));
  assert.notEqual(autoBackupSourceId('ma-A', 'C:/du-lieu'), autoBackupSourceId('ma-B', 'C:/du-lieu'), 'chép cả thư mục sang máy khác');
  assert.notEqual(autoBackupSourceId('ma-A', 'C:/du-lieu'), autoBackupSourceId('ma-A', 'C:/du-lieu-2'), 'hai cơ sở dữ liệu trên một máy');
  assert.notEqual(autoBackupSourceId('', 'C:/du-lieu'), autoBackupSourceId('', 'C:/du-lieu'), 'không đọc được mã máy thì không nhận tệp cũ để dọn');
});

test('F10 · tệp chép dở của máy khác không bị coi là bỏ lại', () => {
  const [a, b] = [autoBackupPrefix('LAB', '0123456789ab'), autoBackupPrefix('LAB-1', 'ba9876543210')];
  const partial = (prefix) => autoBackupFileName(prefix, at(24, 17)) + '.0123abcd.partial';
  const names = [partial(a), partial(b), autoBackupFileName(a, at(23, 17)), 'qclab-tu-dong-LAB-20261224-170000.sqlite.partial', 'ghi-chu.partial'];
  assert.deepEqual(abandonedPartials(names, a), [names[0]]);
  assert.deepEqual(abandonedPartials(names, b), [names[1]]);
});

test('F09, F10 · hai tiến trình sao lưu đồng thời vào một thư mục đều giữ đủ bản', { timeout: 60_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qclab-hai-nguon-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const folder = join(dir, 'chung');
  const script = `const { createAutoBackupFile } = require(${JSON.stringify(require.resolve('../../app-dist/main/db/auto-backup-file.js'))});
    const { autoBackupFileName } = require(${JSON.stringify(require.resolve('../../app-dist/main/domain/auto-backup.js'))});
    const [dbPath, workDir, folder, prefix] = process.argv.slice(1);
    (async () => { for (let i = 0; i < 9; i++) {
      const r = await createAutoBackupFile({ dbPath, workDir, folder, prefix, keep: 7, fileName: autoBackupFileName(prefix, new Date(2026, 11, i + 1, 17)) });
      if (!r.ok) throw Error(r.message);
    } })().catch((e) => { console.error(e); process.exitCode = 1; });`;
  const sources = ['LAB', 'LAB-1'].map((host, i) => {
    const base = join(dir, host), id = autoBackupPrefix(host, autoBackupSourceId('ma-' + i, base));
    require('node:fs').mkdirSync(base);
    const db = openDatabase(join(base, 'qclab.sqlite'));
    db.prepare('INSERT INTO instruments(id,name) VALUES (?,?)').run('m', host);
    db.close();
    return { host, id, args: [join(base, 'qclab.sqlite'), join(base, 'work'), folder, id] };
  });
  // Tệp máy thứ ba đang chép khi cả hai chạy tới bước dọn.
  require('node:fs').mkdirSync(folder);
  const foreign = autoBackupFileName(autoBackupPrefix('LAB-2', autoBackupSourceId('ma-khac', dir)), at(1, 17)) + '.0123abcd.partial';
  writeFileSync(join(folder, foreign), 'đang chép');
  await Promise.all(sources.map(({ args }) => promisify(execFile)(process.execPath, ['-e', script, ...args])));
  const names = readdirSync(folder);
  assert.ok(names.includes(foreign), 'không xoá tệp đang chép của máy khác');
  assert.equal(names.length, 15, 'mỗi nguồn 7 bản và không để lại tệp dở');
  for (const { host, id } of sources) {
    const mine = names.filter((name) => name.startsWith(id)).sort();
    assert.equal(mine.length, 7);
    assert.ok(mine[0].includes('20261203'));
    const copy = openExistingDatabase(join(folder, mine.at(-1)), { readOnly: true });
    assert.equal(copy.prepare('SELECT name FROM instruments').get().name, host);
    copy.close();
  }
});

function setup(t, run = createAutoBackupFile) {
  const dir = mkdtempSync(join(tmpdir(), 'qclab-auto-backup-'));
  const dbPath = join(dir, 'qclab.sqlite');
  const db = openDatabase(dbPath);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  db.prepare("INSERT INTO users(id,username,name,role,active) VALUES ('a','admin','Quản trị','admin',1)").run();
  const clock = { now: at(25, 8) };
  const requests = [];
  const handlers = createAutoBackupHandlers(db, {
    dbPath, userDataDir: dir, hostName: 'MAY-XN', machineCode: 'ma-A', now: () => clock.now,
    run: (request) => { requests.push(request); return run(request); },
  });
  const status = () => handlers.getAutoBackup(admin).data;
  const audits = (type) => listActivity(db).filter((row) => row.type === type);
  return { dir, dbPath, db, clock, handlers, requests, status, audits };
}

test('chạy theo lịch: tạo tệp dùng phục hồi được, ghi trạng thái, không chạy lại trong ngày', async (t) => {
  const x = setup(t);
  // Dữ liệu vừa ghi còn nằm trong tệp -wal vẫn phải có trong bản sao.
  x.db.prepare("INSERT INTO instruments(id,name) VALUES ('m1','Máy A')").run();
  const result = await x.handlers.runIfDue();
  assert.equal(result.ok, true, JSON.stringify(result));
  const folder = join(x.dir, 'auto-backup');
  assert.deepEqual(readdirSync(folder), [autoBackupFileName(autoBackupPrefix('MAY-XN', autoBackupSourceId('ma-A', x.dir)), at(25, 8))]);
  assert.equal(existsSync(join(x.dir, 'auto-backup-work')), false, 'không để lại thư mục tạm');
  assert.equal(x.status().lastPath, join(folder, readdirSync(folder)[0]));
  assert.equal(x.status().lastAt, x.clock.now.toISOString());
  assert.equal(x.audits('Sao lưu tự động').length, 1);

  const backup = createBackupHandlers(x.db, x.dir);
  assert.equal(backup.backupStatus().lastBackupAt, x.clock.now.toISOString(), 'mốc sao lưu gần nhất tính cả bản tự động');
  const verified = backup.verifyBackupFile(x.status().lastPath, admin);
  assert.equal(verified.ok, true, JSON.stringify(verified));
  const copy = openExistingDatabase(x.status().lastPath, { readOnly: true });
  assert.equal(copy.prepare("SELECT name FROM instruments WHERE id='m1'").get().name, 'Máy A');
  copy.close();

  assert.equal(await x.handlers.runIfDue(), null);
  x.clock.now = at(25, 17);
  assert.equal((await x.handlers.runIfDue()).ok, true, 'tới giờ hẹn thì chạy');
  assert.equal(readdirSync(folder).length, 2);
});

test('giữ đúng số bản đã đặt và không chạm tệp khác trong thư mục', async (t) => {
  const x = setup(t);
  const folder = join(x.dir, 'o-ngoai');
  assert.equal(x.handlers.setAutoBackupFolder(folder, admin).error.code, 'folder-unwritable', 'thư mục không có thật');
  require('node:fs').mkdirSync(folder);
  writeFileSync(join(folder, 'tai-lieu.sqlite'), 'giữ nguyên');
  assert.equal(x.handlers.setAutoBackupFolder(folder, admin).ok, true);
  assert.deepEqual(readdirSync(folder), ['tai-lieu.sqlite'], 'tệp thử quyền ghi đã được xoá');
  assert.equal(x.handlers.saveAutoBackup({ data: { enabled: true, hour: 6, keep: 7 } }, admin).ok, true);
  for (let day = 1; day <= 9; day++) {
    x.clock.now = at(day, 6);
    assert.equal((await x.handlers.runIfDue()).ok, true);
  }
  const kept = readdirSync(folder).filter((name) => name.startsWith('qclab-tu-dong-'));
  assert.equal(kept.length, 7);
  assert.ok(kept[0].includes('20261203'), 'bản cũ nhất còn lại là ngày 03');
  assert.ok(existsSync(join(folder, 'tai-lieu.sqlite')));
});

test('giờ máy lùi về trước các bản đang có: giữ bản vừa tạo, không dọn bản mang ngày sau, báo rõ', async (t) => {
  const x = setup(t);
  assert.equal(x.handlers.saveAutoBackup({ data: { enabled: true, hour: 6, keep: 7 } }, admin).ok, true);
  for (let day = 10; day <= 17; day++) { x.clock.now = at(day, 6); await x.handlers.runIfDue(); }
  const folder = join(x.dir, 'auto-backup');
  const before = readdirSync(folder);
  assert.equal(before.length, 7);

  x.clock.now = at(1, 6);
  const result = await x.handlers.runAutoBackup(admin);
  assert.equal(result.error?.code, 'clock-behind', JSON.stringify(result));
  assert.match(result.error.message, /giờ máy đang sớm hơn/);
  assert.ok(existsSync(x.status().lastPath), 'bản vừa báo phải còn trên đĩa');
  assert.ok(x.status().lastPath.includes('20261201'));
  assert.equal(x.status().failure, result.error.message, 'Cài đặt và Tổng quan đều thấy');
  for (const name of before) assert.ok(existsSync(join(folder, name)), name);
  assert.equal(await x.handlers.runIfDue(), null, 'đã có bản của hôm nay thì không tạo lại mỗi 30 phút');
  // Sai giờ kéo dài thì số bản mới vẫn theo mức đã đặt.
  for (let day = 2; day <= 9; day++) { x.clock.now = at(day, 6); await x.handlers.runIfDue(); }
  assert.equal(readdirSync(folder).length, 14);
  assert.ok(existsSync(x.status().lastPath));
});

test('lỗi thì giữ nguyên bản cũ, báo trạng thái, chờ 30 phút rồi thử lại', async (t) => {
  const x = setup(t);
  assert.equal((await x.handlers.runIfDue()).ok, true);
  const good = x.status().lastPath;
  // Đường dẫn thư mục trở thành một tệp: giống ổ ngoài không dùng được.
  const blocked = join(x.dir, 'o-ngoai');
  require('node:fs').mkdirSync(blocked);
  assert.equal(x.handlers.setAutoBackupFolder(blocked, admin).ok, true);
  rmSync(blocked, { recursive: true });
  writeFileSync(blocked, '');
  x.clock.now = at(25, 17);
  const failed = await x.handlers.runIfDue();
  assert.equal(failed.error.code, 'backup-failed');
  assert.notEqual(x.status().failure, '');
  assert.equal(x.status().lastPath, good, 'vẫn chỉ tới bản tốt gần nhất');
  assert.ok(existsSync(good));

  x.clock.now = at(25, 17, 29);
  assert.equal(await x.handlers.runIfDue(), null, 'chưa hết 30 phút');
  x.clock.now = at(25, 17, 31);
  assert.equal((await x.handlers.runIfDue()).ok, false);
  assert.equal(x.audits('Sao lưu tự động lỗi').length, 1, 'cùng một lỗi trong ngày chỉ ghi nhật ký một lần');

  rmSync(blocked);
  require('node:fs').mkdirSync(blocked);
  x.clock.now = at(25, 18, 5);
  assert.equal((await x.handlers.runIfDue()).ok, true);
  assert.equal(x.status().failure, '');
});

test('chỉ quản trị viên, kiểm dữ liệu, không chạy chồng', async (t) => {
  let release;
  const x = setup(t, () => new Promise((resolve) => { release = () => resolve({ ok: true, path: 'x', bytes: 1 }); }));
  const tech = { ...admin, role: 'technician' };
  assert.equal(x.handlers.getAutoBackup(tech).error.code, 'forbidden');
  assert.equal(x.handlers.saveAutoBackup({ data: { enabled: false, hour: 1, keep: 7 } }, tech).error.code, 'forbidden');
  assert.equal(x.handlers.setAutoBackupFolder(x.dir, tech).error.code, 'forbidden');
  assert.equal((await x.handlers.runAutoBackup(tech)).error.code, 'forbidden');
  for (const data of [{ enabled: true, hour: 24, keep: 7 }, { enabled: true, hour: 1, keep: 8 }, { enabled: 1, hour: 1, keep: 7 }, undefined]) {
    assert.equal(x.handlers.saveAutoBackup({ data }, admin).error.code, 'invalid-schedule');
  }
  const first = x.handlers.runAutoBackup(admin);
  assert.equal((await x.handlers.runAutoBackup(admin)).error.code, 'busy');
  assert.equal(await x.handlers.runIfDue(), null);
  release();
  assert.equal((await first).ok, true);
  assert.equal(x.requests.length, 1);
});

test('máy chưa có tài khoản thì chưa sao lưu; lịch là của riêng từng máy', async (t) => {
  const x = setup(t);
  x.db.prepare('DELETE FROM users').run();
  assert.equal(await x.handlers.runIfDue(), null);
  assert.ok(MACHINE_LOCAL_META_KEYS.includes('autoBackup') && MACHINE_LOCAL_META_KEYS.includes('autoBackupState'));
});
