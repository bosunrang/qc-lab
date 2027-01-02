// Đính chính Mean/SD khai sai: phân biệt với đổi dải dựa trên việc lô đã có
// điểm QC ở đúng xét nghiệm và mức hay chưa.
import type { Db } from './sqlite-like';
import { lastLotRange, withoutLotHistory } from '../domain/manage-validation';

/** Tính cả điểm đã huỷ: điểm đó vẫn giữ Mean/SD lúc nhập để truy xuất. */
export function hasLevelLotPoints(db: Db, testId: string, level: number, lotNo: string): boolean {
  return !!db.prepare(`SELECT 1 WHERE EXISTS (SELECT 1 FROM qc_points WHERE test_id=? AND level=? AND lot=? AND voided=0)
    OR EXISTS (SELECT 1 FROM qc_points INDEXED BY idx_qc_points_voided WHERE test_id=? AND voided=1 AND level=? AND lot=?)`)
    .get(testId, level, lotNo, testId, level, lotNo);
}

/** Lịch sử Mean/SD dùng để gán lô vào mức. Lô quay lại với số khác khi chưa có
 * điểm QC nào là khai lại cho đúng, không giữ số cũ làm dải của các ngày trước. */
export function usedLotHistory(db: Db, testId: string, level: number, lot: { id: string; lot_no: string },
  target: { mean: number | null; sd: number | null }, historyJson: string | null | undefined): string {
  const last = lastLotRange(historyJson, lot.id);
  return last && (last.mean !== target.mean || last.sd !== target.sd) && !hasLevelLotPoints(db, testId, level, lot.lot_no)
    ? withoutLotHistory(historyJson, lot.id) : historyJson || '[]';
}

/** Kỳ đã khoá đầu tiên mà khoảng ngày chạm tới, rỗng khi không có. */
export function lockedPeriodWithin(db: Db, from: string, to: string): string {
  return (db.prepare('SELECT ym FROM period_locks WHERE ym BETWEEN ? AND ? ORDER BY ym LIMIT 1')
    .get(from.slice(0, 7), to.slice(0, 7)) as { ym: string } | undefined)?.ym ?? '';
}
