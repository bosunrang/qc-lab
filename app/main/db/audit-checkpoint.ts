import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyAuditChain } from '../domain/audit-chain';
import type { StringSealer } from '../lan/tls-store';
import { rowToAuditEntry } from './audit-row';
import { dataVersion, type Db } from './sqlite-like';
import { registerAuditGuard, withTransaction } from './transaction';

const mismatch = 'Nhật ký không khớp với mốc đối chiếu đã lưu trên máy này.';
const unavailable = 'Không đọc hoặc ghi được mốc đối chiếu nhật ký trên máy này.';

function state(db: Db) {
  const meta = db.prepare('SELECT value FROM app_meta WHERE key=?');
  const head = db.prepare('SELECT seq,id,hash FROM activity ORDER BY seq DESC LIMIT 1').get();
  return {
    token: String(meta.get('auditCheckpointId')?.value ?? ''),
    anchor: String(meta.get('activityAnchor')?.value ?? ''),
    seq: head?.seq ?? 0, id: head?.id ?? '', hash: head?.hash ?? '',
  };
}

function validChain(db: Db, previous: string): boolean {
  const statement = db.prepare('SELECT * FROM activity ORDER BY seq');
  for (const row of statement.iterate?.() ?? statement.all()) {
    const entry = rowToAuditEntry(row as Record<string, unknown>);
    if (!verifyAuditChain([entry], previous).ok) return false;
    if (entry.hash) previous = entry.hash;
  }
  return true;
}

/** Mốc thuộc máy chủ, không đồng bộ theo bản sao. Chỉ chấp nhận tệp chờ nếu
 * mã giao dịch của nó đã được ghi cùng nhật ký trong SQLite. Khi có bất
 * thường, giữ nguyên mốc cũ kể cả khi đăng nhập tạo thêm dòng nhật ký. */
export function installAuditCheckpoint(db: Db, dir: string, sealer: StringSealer, warn: (reason: string) => void) {
  const file = join(dir, 'audit-checkpoint.bin');
  const pending = file + '.pending';
  let problem = '';
  let expected = '';
  let version = dataVersion(db);
  let sealed: Buffer | undefined;
  function fail(message: string) {
    if (problem) return;
    problem = message;
    warn(message);
  }
  function check() {
    if (problem) return problem;
    try {
      const current = state(db);
      const now = dataVersion(db);
      if (expected !== JSON.stringify(current) || (sealed && !readFileSync(file).equals(sealed))
          || (now !== version && !validChain(db, current.anchor))) fail(mismatch);
      version = now;
    } catch { fail(unavailable); }
    return problem;
  }
  function prepareCommit() {
    if (problem) return;
    const next = state(db);
    if (sealed && JSON.stringify(next) === expected) return;
    next.token = randomUUID();
    db.prepare("INSERT INTO app_meta(key,value) VALUES('auditCheckpointId',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(next.token);
    const plain = JSON.stringify(next);
    const bytes = sealer.encryptString(plain);
    writeFileSync(pending, bytes, { flush: true });
    return () => {
      try {
        renameSync(pending, file);
        sealed = bytes;
        expected = plain;
      } catch { fail(unavailable); }
    };
  }

  registerAuditGuard(db, { check, beforeWrite: check, prepareCommit });
  try {
    if (!sealer.isEncryptionAvailable()) return fail(unavailable);
    const current = state(db);
    expected = JSON.stringify(current);
    if (!validChain(db, current.anchor)) return fail(mismatch);
    if (!current.token && !existsSync(file)) {
      // Lần đầu bảo vệ dữ liệu cũ hoặc khởi tạo máy mới.
      withTransaction(db, () => {});
      return;
    }
    for (const path of [file, pending]) {
      if (!existsSync(path)) continue;
      const bytes = readFileSync(path);
      if (sealer.decryptString(bytes) !== expected) continue;
      if (path === pending) renameSync(pending, file);
      sealed = bytes;
      return;
    }
    fail(mismatch);
  } catch { fail(unavailable); }
}
