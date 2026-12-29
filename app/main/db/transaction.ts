import type { SqliteLike } from './sqlite-like';

let savepointSeq = 0;
const openDepth = new WeakMap<SqliteLike, number>();

/** Chỉ kết nối chính trên máy chủ có mốc nhật ký ngoài SQLite. */
interface AuditGuard {
  check(): string;
  beforeWrite(): void;
  prepareCommit(): (() => void) | undefined;
}
const guards = new WeakMap<SqliteLike, AuditGuard>();
export function registerAuditGuard(db: SqliteLike, guard: AuditGuard): void { guards.set(db, guard); }
export function auditCheckpointProblem(db: SqliteLike): string { return guards.get(db)?.check() ?? ''; }

/** Đang ở bên trong `withTransaction()` của kết nối này — dữ liệu đọc được
 * lúc này có thể bị huỷ theo, nên bộ nhớ đệm không được giữ lại. */
export function inTransaction(db: SqliteLike): boolean {
  return (openDepth.get(db) ?? 0) > 0;
}

/** Chạy `work` nguyên tử: lỗi ở bất kỳ bước nào thì mọi thay đổi bên trong bị
 * huỷ, kể cả dòng nhật ký. Dùng SAVEPOINT thay vì BEGIN để lồng được — gọi
 * bên trong một transaction đang mở (hoặc bên trong `writeAudit`) vẫn đúng.
 * ROLLBACK được bọc riêng để lỗi của nó không đè mất lỗi gốc.
 *
 * `work` phải đồng bộ: SQLite ở đây chạy đồng bộ, một `await` giữa chừng sẽ
 * để transaction mở trong khi lệnh khác chen vào. */
export function withTransaction<T>(db: SqliteLike, work: () => T): T {
  const name = `tx_${++savepointSeq}`;
  const guard = !inTransaction(db) ? guards.get(db) : undefined;
  db.exec(`SAVEPOINT ${name}`);
  openDepth.set(db, (openDepth.get(db) ?? 0) + 1);
  try {
    guard?.beforeWrite();
    const result = work();
    if (result && typeof (result as { then?: unknown }).then === 'function') {
      throw new Error('withTransaction chỉ nhận hàm đồng bộ.');
    }
    const finish = guard?.prepareCommit();
    db.exec(`RELEASE ${name}`);
    // Đã ghi xong SQLite. Hàm hoàn tất tự giữ cảnh báo nếu đổi tên tệp lỗi.
    finish?.();
    return result;
  } catch (error) {
    try {
      db.exec(`ROLLBACK TO ${name}`);
      db.exec(`RELEASE ${name}`);
    } catch { /* giữ lỗi gốc */ }
    throw error;
  } finally {
    openDepth.set(db, (openDepth.get(db) ?? 1) - 1);
  }
}
