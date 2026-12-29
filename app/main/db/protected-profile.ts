import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, isAbsolute, sep } from 'node:path';
import type { StringSealer } from '../lan/tls-store';
import { openCipherDatabase, openExistingDatabase } from './open-database';
import { quoteIdent } from './sql-ident';
import { readSchemaVersion, SCHEMA_VERSION } from './schema';
import { writeSafetySnapshot } from './sqlite-backup';
import { withBackupContent } from './data-protection';
import type { Db } from './sqlite-like';

const activeName = 'qc-protection-v1.bin';
const pendingName = activeName + '.pending';
const databaseName = 'qclab.protected.sqlite';
const recoveryPrefix = 'QC-LAB-RECOVERY-V1.';
const missing = 'Thiếu khoá hoặc tệp dữ liệu bảo vệ. Đã dừng để tránh mở nhầm dữ liệu cũ.';

export function profileStatus(dir: string) {
  if (existsSync(join(dir, activeName))) return 'active';
  if (existsSync(join(dir, pendingName))) return 'pending';
  return 'plain';
}

function parseKey(value: string): Buffer {
  if (!value.startsWith(recoveryPrefix)) throw new Error('Tệp khoá không đúng định dạng QC Lab.');
  const text = value.slice(recoveryPrefix.length);
  const key = Buffer.from(text, 'base64url');
  if (key.length !== 32 || key.toString('base64url') !== text) throw new Error('Khoá khôi phục không hợp lệ.');
  return key;
}

export function readRecovery(path: string) {
  if (statSync(path).size > 256) throw new Error('Tệp khoá không đúng định dạng QC Lab.');
  return parseKey(readFileSync(path, 'utf8').trim());
}

export function createRecovery(dir: string, path: string) {
  const rel = relative(dir, path);
  if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) throw new Error('Hãy chọn nơi lưu khoá tách khỏi thư mục dữ liệu.');
  const key = randomBytes(32);
  writeFileSync(path, recoveryPrefix + key.toString('base64url'), { flag: 'wx', mode: 0o600, flush: true });
  if (!key.equals(readRecovery(path))) throw new Error('Không xác nhận được khoá đã lưu.');
  return key;
}

// Chỉ thực hiện chuyển đổi lúc khởi động, trước khi mở máy chủ hay tác vụ nền.
export function stageProtection(dir: string, root: Buffer, sealer: StringSealer) {
  if (!sealer.isEncryptionAvailable() || profileStatus(dir) !== 'plain' || existsSync(join(dir, databaseName))) {
    throw new Error('Không thể khởi tạo bảo vệ cho hồ sơ này.');
  }
  const secret = sealer.encryptString(recoveryPrefix + root.toString('base64url'));
  if (!parseKey(sealer.decryptString(secret)).equals(root)) throw new Error('Không xác minh được kho lưu khoá của Windows.');
  const temp = join(dir, randomUUID() + '.tmp');
  try {
    writeFileSync(temp, secret, { flag: 'wx', mode: 0o600, flush: true });
    renameSync(temp, join(dir, pendingName));
  } finally { rmSync(temp, { force: true }); }
}

function checkCopy(db: Db) {
  const checks = db.prepare('PRAGMA integrity_check').all();
  if (checks.length !== 1 || checks[0].integrity_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
    throw new Error('Dữ liệu không đạt kiểm tra toàn vẹn hoặc khoá ngoại.');
  }
}

function compareTables(db: Db, schema: string) {
  const tables = db.prepare('SELECT name FROM ' + schema + ".sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  for (const { name } of tables) {
    if (schema === 'snapshot' && name === 'backup_info') continue;
    const table = quoteIdent(name);
    for (const [a, b] of [[schema, 'main'], ['main', schema]]) {
      const query = 'SELECT * FROM ' + a + '.' + table + ' EXCEPT SELECT * FROM ' + b + '.' + table + ' LIMIT 1';
      if (db.prepare(query).get()) throw new Error('Bảng chưa khớp sau chuyển đổi: ' + name);
    }
    const counts = db.prepare('SELECT (SELECT COUNT(*) FROM ' + schema + '.' + table + ') AS old, COUNT(*) AS current FROM main.' + table).get();
    if (counts.old !== counts.current) throw new Error('Số dòng không khớp khi chuyển đổi.');
  }
}

/** Tạo bản mới trực tiếp trong SQLite đã mã hoá. Sao chép cả rowid trước
 * khi tạo chỉ mục và trigger để giữ nguyên thứ tự, số lần chạy và dấu vết. */
function convert(dir: string, original: string, output: string, root: Buffer) {
  const tmp = output + '.tmp-' + randomUUID();
  const source = openExistingDatabase(original, { readOnly: true });
  try {
    const version = readSchemaVersion(source);
    if (version !== SCHEMA_VERSION) throw new Error('Cần hoàn tất nâng cấp dữ liệu trước khi bật bảo vệ.');
    checkCopy(source);
    const db = openCipherDatabase(tmp, root, false, true);
    try {
      db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=OFF");
      db.prepare("ATTACH DATABASE ? AS original KEY ''").run(original);
      db.exec('BEGIN');
      const entries = db.prepare("SELECT name,type,sql FROM original.sqlite_master WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY type='table' DESC, rowid").all() as { name: string; type: string; sql: string }[];
      for (const entry of entries) {
        db.prepare(entry.sql).run();
        if (entry.type === 'table') {
          const name = quoteIdent(entry.name);
          const cols = db.prepare('PRAGMA main.table_info(' + name + ')').all() as { name: string }[];
          const fields = ['rowid', ...cols.map(c => quoteIdent(c.name))].join(',');
          db.exec('INSERT INTO main.' + name + '(' + fields + ') SELECT ' + fields + ' FROM original.' + name);
        }
      }
      for (const setting of ['user_version', 'application_id']) {
        const value = Number(db.pragma('original.' + setting, { simple: true }));
        db.pragma(setting + '=' + value);
      }
      compareTables(db, 'original');
      db.exec('COMMIT; DETACH original; PRAGMA foreign_keys=ON');
      checkCopy(db);
    } finally { db.close(); }
    // Kiểm tra độc lập bản đã đóng và thử mở lại bản sao an toàn trước khi đổi tên.
    const reopened = openCipherDatabase(tmp, root, false);
    try {
      checkCopy(reopened);
      const backup = writeSafetySnapshot(reopened, dir, 'before-protection');
      withBackupContent(backup, dir, root, (inner, key) => {
        if (!key) throw new Error('Bản sao chưa được bảo vệ.');
        const verify = openCipherDatabase(inner, key, true);
        try { checkCopy(verify); } finally { verify.close(); }
        reopened.prepare('ATTACH DATABASE ? AS snapshot').run(inner);
        try { compareTables(reopened, 'snapshot'); } finally { reopened.exec('DETACH snapshot'); }
      });
    } finally { reopened.close(); }
    renameSync(tmp, output);
  } finally {
    source.close();
    rmSync(tmp, { force: true });
  }
}

export function prepareProfile(dir: string, sealer: StringSealer): { dbPath: string; key?: Buffer } {
  const plain = join(dir, 'qclab.sqlite');
  const dbPath = join(dir, databaseName);
  const status = profileStatus(dir);
  if (status === 'plain') {
    if (existsSync(dbPath)) throw new Error(missing);
    return { dbPath: plain };
  }
  if (!sealer.isEncryptionAvailable()) throw new Error(missing);
  const active = join(dir, activeName);
  const pending = join(dir, pendingName);
  const key = parseKey(sealer.decryptString(readFileSync(status === 'active' ? active : pending)));
  if (status === 'pending') {
    if (!existsSync(plain)) throw new Error(missing);
    if (!existsSync(dbPath)) convert(dir, plain, dbPath, key);
    const copy = openCipherDatabase(dbPath, key, true);
    try {
      checkCopy(copy);
      copy.prepare("ATTACH DATABASE ? AS original KEY ''").run(plain);
      compareTables(copy, 'original');
    } finally { copy.close(); }
    renameSync(pending, active);
  }
  if (!existsSync(dbPath) || !statSync(dbPath).size) throw new Error(missing);
  return { dbPath, key };
}
