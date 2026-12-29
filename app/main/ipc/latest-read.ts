import { dataVersion, type Db } from '../db/sqlite-like';
import { inTransaction } from '../db/transaction';
import { addChangeListener } from './shared';

// Bản xem trước có thể mở lại kết nối khi xuất SQLite, làm bộ đếm ghi trở về 0.
let revision = 0;
addChangeListener(() => { revision++; });

/** Chỉ giữ một kết quả đọc. Kiểm tra cả ghi trực tiếp và ghi từ máy khác.
 * Không lưu kết quả tạm trong giao dịch vì dữ liệu có thể bị hoàn tác. */
export function latestRead<T>(db: Db) {
  let last: { key: string; stamp: string; value: T } | undefined;
  const stamp = () => `${revision}/${dataVersion(db)}/${db.prepare('SELECT total_changes() AS n').get().n}`;
  return (key: string, read: () => T, retain: (value: T) => boolean = () => true): T => {
    if (inTransaction(db) || ('isTransaction' in db && db.isTransaction === true)) return read();
    const before = stamp();
    if (last?.key === key && last.stamp === before) return last.value;
    last = undefined;
    const value = read();
    if (retain(value) && stamp() === before) last = { key, stamp: before, value };
    return value;
  };
}
