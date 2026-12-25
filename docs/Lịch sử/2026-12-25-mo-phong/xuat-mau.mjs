// Chỉ đóng gói bản sao lưu của phòng mô phỏng vừa chạy. Không mở DB của người dùng.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, readFileSync, writeFileSync, constants } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
const { hashPassword }=createRequire(import.meta.url)('../../../app-dist/main/domain/password-hash-browser.js');

export async function makeLabSample(userDataDir){
  assert.equal(path.dirname(userDataDir),os.tmpdir());
  assert.match(path.basename(userDataDir),/^qclab-e2e-[a-zA-Z0-9]+$/);
  const file=path.join(userDataDir,'phong-xet-nghiem.sqlite');
  copyFileSync(path.join(userDataDir,'ban-sao-thu.sqlite'),file,constants.COPYFILE_EXCL);
  const db=new DatabaseSync(file);
  try{
    assert.equal(db.prepare('SELECT name FROM lab').get().name,'PHÒNG XÉT NGHIỆM MÔ PHỎNG');
    assert.deepEqual(db.prepare('SELECT serial FROM instruments ORDER BY serial').all().map(r=>r.serial),['SIM-BIO','SIM-ION']);
    assert.equal(db.prepare('SELECT count(*) AS n FROM tests').get().n,8);
    assert.equal(db.prepare("SELECT count(*) AS n FROM qc_points WHERE date LIKE '2026-11-%'").get().n,483);
    const users=db.prepare('SELECT username FROM users ORDER BY username').all().map(r=>r.username);
    assert.deepEqual(users,['admin','ktv','xem']);
    // Không để thông tin kết nối, thông tin tệp sao lưu hoặc mật khẩu thử Electron trong bản trình duyệt.
    db.exec("PRAGMA secure_delete=ON; DELETE FROM app_meta WHERE key <> 'schemaVersion'; DROP TABLE backup_info;");
    for(const u of users)db.prepare('UPDATE users SET pass_hash=? WHERE username=?').run(hashPassword('Mau-QC-2611'),u);
    db.exec('VACUUM');
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  } finally {db.close();}
  const buffer=readFileSync(file);
  assert.ok(!buffer.includes(Buffer.from(os.homedir())));
  const dest=new URL('../../../app/renderer/browser-mock/phong-xet-nghiem.sqlite.gz',import.meta.url);
  writeFileSync(dest,gzipSync(buffer,{level:9}));
  console.log('Đã tạo hồ sơ mô phỏng dành riêng cho Vite.');
}
