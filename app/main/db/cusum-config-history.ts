// Lịch sử ngưỡng k, h của CUSUM: đổi ngưỡng không làm đổi tín hiệu của các
// lần chạy đã có, cùng nguyên tắc với cấu hình luật Westgard
// (`rule-config-history.ts`). Mốc cũng theo thứ tự nhập của lần chạy.
//
// Lần chạy nhập sau khi đổi được xét trên CẢ chuỗi bằng ngưỡng mới, như luật
// Westgard mới nhìn lại các điểm trước đó. Không cộng tiếp từ tổng tính bằng
// k cũ vì hai tổng không cùng nghĩa, cũng không bắt đầu lại từ 0 vì sẽ mất
// dấu vết của đợt trôi đang diễn ra.
import type { Db } from './sqlite-like';
import { cusumParameters } from '../domain/cusum-parameters';
import type { QcPointLike } from '../domain/westgard-engine';
import { uid } from '../domain/text-utils';
import { ruleVersionIndexOf, runEntrySnapshots } from './rule-config-history';

export type CusumConfig = { cusum_on: number; cusum_k: number; cusum_h: number };
export type CusumLimit = ReturnType<typeof cusumParameters>;

/** Ghi trong giao dịch lưu xét nghiệm, trước khi cập nhật dòng `tests`. Trả
 * `true` khi có lần chạy giữ ngưỡng cũ.
 *
 * CUSUM chưa từng bật thì chưa có tín hiệu nào để giữ nên không ghi. Khi tắt
 * vẫn phải ghi dòng gốc, để lần bật lại với ngưỡng khác không đổi phần cũ. */
export function recordCusumChange(db: Db, testId: string, before: CusumConfig, after: CusumConfig, changedBy: string, at: Date = new Date()): boolean {
  const hasHistory = !!db.prepare('SELECT 1 FROM cusum_config_history WHERE test_id=? LIMIT 1').get(testId);
  if (!before.cusum_on && !hasHistory) return false;
  const old = cusumParameters(before.cusum_k, before.cusum_h), next = cusumParameters(after.cusum_k, after.cusum_h);
  const changed = old.k !== next.k || old.h !== next.h;
  if (!changed && after.cusum_on) return false;
  const insert = (limit: CusumLimit, boundary: number | null) => db.prepare(`INSERT INTO cusum_config_history(id,seq,test_id,cusum_k,cusum_h,boundary_entry_seq,changed_at,changed_by)
    VALUES (?,(SELECT COALESCE(MAX(seq),0)+1 FROM cusum_config_history),?,?,?,?,?,?)`)
    .run(uid(), testId, limit.k, limit.h, boundary, boundary === null ? '' : at.toISOString(), boundary === null ? '' : changedBy);
  if (!hasHistory) insert(old, null);
  if (!changed) return false;
  insert(next, Number((db.prepare('SELECT COALESCE(MAX(entry_seq),0) AS n FROM qc_points').get() as { n: number }).n));
  return true;
}

/** Ngưỡng theo lần chạy của một xét nghiệm. Ngưỡng mới nhất lấy từ cấu hình
 * hiện hành; các ngưỡng trước lấy từ lịch sử. */
export function cusumLimitResolver(db: Db, testId: string, current: Pick<CusumConfig, 'cusum_k' | 'cusum_h'>) {
  const latest = cusumParameters(current.cusum_k, current.cusum_h);
  const rows = db.prepare('SELECT cusum_k, cusum_h, boundary_entry_seq FROM cusum_config_history WHERE test_id=? ORDER BY seq').all(testId) as
    { cusum_k: number; cusum_h: number; boundary_entry_seq: number | null }[];
  const versions = rows.map((row, index) => ({
    afterEntrySeq: row.boundary_entry_seq,
    limit: index === rows.length - 1 ? latest : cusumParameters(row.cusum_k, row.cusum_h),
  }));
  if (versions.length < 2) return { latest, at: (_run: QcPointLike) => latest };
  const snapshotOf = runEntrySnapshots(db, testId);
  return { latest, at: (run: QcPointLike) => versions[ruleVersionIndexOf(versions, snapshotOf(run)?.seq)].limit };
}
