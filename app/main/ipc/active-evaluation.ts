// Đánh giá Westgard của các mức ĐANG VẬN HÀNH một xét nghiệm — nguồn chung
// cho Nhập QC (`queryPoints`, `rangeCandidate`) và Phân tích Westgard
// (`analyzeLevel`, `listTestSummaries`). Sau mỗi lần nhập điểm, renderer gọi
// các endpoint này cho từng mức gần như cùng lúc (2026-11-03: 7 lời gọi, mỗi
// lời gọi tự đánh giá lại TOÀN BỘ các mức), nên kết quả được giữ lại để dùng
// chung trong lượt nạp đó.
//
// Kết quả chỉ được dùng lại khi chắc chắn CSDL chưa đổi: cùng số dòng đã ghi
// của kết nối (`total_changes()` đếm cả lệnh SQL ghi thẳng không qua
// `notifyChanged`), chưa có lời báo thay đổi nào, và chưa quá `MAX_AGE_MS`.
// Kết quả tính giữa một transaction không được giữ: transaction có thể bị
// huỷ mà `total_changes()` không lùi lại.
// Không cố giữ qua các lần ghi như bộ nhớ đệm tóm tắt: nhóm lời gọi cần gộp
// luôn nằm sát nhau, nên ngắn hạn là đủ và không phải liệt kê bảng nào ảnh
// hưởng tới kết quả.
import { dataVersion, type Db } from '../db/sqlite-like';
import { listOperationalLevels, isTestInActivePanel, type OperationalLevel } from '../db/operational-levels';
import { evaluateInContext } from '../db/run-context';
import { ruleResolver } from '../db/westgard-evaluation';
import { inTransaction } from '../db/transaction';
import type { CombinedPointFlag } from '../domain/westgard-engine';
import { compareQcPointOrder } from '../domain/sort-order';
import { addChangeListener } from './shared';

export interface QcPointRow {
  id: string; test_id: string; level: number; date: string; run_id: string; val: number;
  run_context: string; run_level_count: number;
  note: string; operator_name: string; operator_code: string;
  /** Cột INTEGER trong SQLite nhưng chỉ nhận 0/1 — khai hẹp cho khớp hợp
   * đồng `shared/qc-api.d.ts`, nơi renderer đọc nó như cờ nhị phân. */
  voided: 0 | 1;
  void_reason: string;
}
interface StoredPoint extends QcPointRow {
  lot: string; qc_mean: number | null; qc_sd: number | null; operator_id: string; operator_username: string;
  value_decimals: number; entry_seq: number; void_kind: string; void_requires_rerun: number;
  voided_at: string; voided_by: string; void_rejection_json: string;
}
export type ActivePoint = QcPointRow & { value_decimals: number; lot: string; qc_mean: number | null; qc_sd: number | null; runId: string; qcMean: number | null; qcSd: number | null };
export type ActiveLevel = OperationalLevel & { pts: ActivePoint[] };
export interface ActiveEvaluation {
  levels: ActiveLevel[];
  byPoint: Map<ActivePoint, CombinedPointFlag>;
  /** Hàm luật theo LẦN CHẠY (GV2, không hồi tố), cùng phép phân giải đã dùng
   * để đánh giá — xem `ruleResolver()`. */
  rules: ReturnType<typeof ruleResolver>;
}

/** Đủ dài cho một lượt nạp lại (vài chục tới vài trăm ms), đủ ngắn để tránh
 * giữ lâu mảng điểm sau khi người dùng chuyển sang xét nghiệm khác. */
const MAX_AGE_MS = 2000;
/** Vài xét nghiệm gần nhất là đủ; `listTestSummaries` duyệt mọi xét nghiệm
 * nên không giữ hết để khỏi tốn bộ nhớ. */
const MAX_ENTRIES = 8;
const MAX_CACHED_POINTS = 100_000;

function computeActiveEvaluation(db: Db, testId: string, withPoints: boolean, cutoff?: string): ActiveEvaluation {
  const levels: ActiveLevel[] = listOperationalLevels(db, testId).map((config) => {
    if (!withPoints) return { ...config, pts: [] };
    const stmt = db.prepare(`SELECT * FROM qc_points WHERE test_id=? AND level=? AND voided=0 AND lot=?${cutoff ? ' AND date<=?' : ''}`);
    const args = [testId, config.level, config.lot_no, ...(cutoff ? [cutoff] : [])];
    const rows = stmt.iterate ? stmt.iterate(...args) : stmt.all(...args);
    // Chuẩn hoá một lượt sang các đối tượng cùng cấu trúc để đọc nhiều lần
    // và tránh sao chép hàng SQLite dạng từ điển trong từng phép phân tích.
    const pts = Array.from(rows as Iterable<StoredPoint>, p => ({
      id:p.id, test_id:p.test_id, level:p.level, date:p.date, run_id:p.run_id, val:p.val, lot:p.lot,
      run_context:p.run_context, run_level_count:p.run_level_count,
      qc_mean:p.qc_mean, qc_sd:p.qc_sd, note:p.note, operator_name:p.operator_name, operator_code:p.operator_code,
      operator_id:p.operator_id, operator_username:p.operator_username, value_decimals:p.value_decimals,
      voided:p.voided, void_reason:p.void_reason, void_kind:p.void_kind, void_requires_rerun:p.void_requires_rerun,
      voided_at:p.voided_at, voided_by:p.voided_by, entry_seq:p.entry_seq, void_rejection_json:p.void_rejection_json,
      runId:p.run_id, qcMean:p.qc_mean, qcSd:p.qc_sd,
    })).sort(compareQcPointOrder);
    return { ...config, pts };
  });
  const rules = ruleResolver(db, testId, levels.length);
  return { levels, byPoint: evaluateInContext(db, testId, levels, levels.length, cutoff, [], rules), rules };
}

interface Entry { value: ActiveEvaluation; changes: number; version: number; at: number }
interface DbCache { entries: Map<string, Entry>; revision: number; timer?: ReturnType<typeof setTimeout> }
const caches = new WeakMap<Db, DbCache>();
let revision = 0;
addChangeListener(() => { revision++; });

// Hết hạn kể cả khi người dùng rời màn hình và không có lượt đọc tiếp.
function expireLater(cache: DbCache) {
  if (cache.timer) clearTimeout(cache.timer);
  cache.timer = setTimeout(() => cache.entries.clear(), MAX_AGE_MS + 1);
  if (typeof cache.timer === 'object') cache.timer.unref();
}

function totalChanges(db: Db): number {
  return Number((db.prepare('SELECT total_changes() AS n').get() as { n: number }).n);
}

/** Một phép tổng hợp có thể tự kéo dài hơn thời hạn của bộ nhớ đệm.
 * Chỉ nối tiếp lượt đọc của đúng kết quả vừa dùng. Các mốc ghi vẫn phải khớp. */
export function finishSummary(db: Db, testId: string, value: ActiveEvaluation) {
  const cache = caches.get(db);
  const entry = cache?.entries.get(testId);
  if (cache && entry && entry.value === value) {
    entry.at = Date.now();
    expireLater(cache);
  }
}

/** Kết quả dùng chung, KHÔNG được sửa: nơi gọi chỉ đọc hoặc chép ra đối tượng mới.
 * Panel tắt thì màn hình vận hành vẫn liệt kê mức nhưng không mức nào có điểm
 * (lý do ở `db/operational-levels.ts`). Báo cáo, biên bản tháng và Sigma truyền
 * `ignorePanel`: điểm đã chạy phải giữ kết luận dù Panel bị tắt hay xoá về sau. */
export function activeEvaluationOf(db: Db, testId: string, cutoff?: string, ignorePanel = false): ActiveEvaluation {
  const inActivePanel = isTestInActivePanel(db, testId), withPoints = inActivePanel || ignorePanel;
  if (cutoff) return computeActiveEvaluation(db, testId, withPoints, cutoff);
  // Panel đang chạy thì hai cách đọc cho cùng kết quả nên dùng chung một ô nhớ.
  const cacheKey = withPoints && !inActivePanel ? `${testId}\u0000lot` : testId;
  let cache = caches.get(db);
  if (!cache || cache.revision !== revision) {
    cache = { entries: new Map(), revision };
    caches.set(db, cache);
  }
  const changes = totalChanges(db), now = Date.now();
  const version = dataVersion(db);
  const hit = cache.entries.get(cacheKey);
  if (hit && hit.changes === changes && hit.version === version && now >= hit.at && now - hit.at <= MAX_AGE_MS) return hit.value;
  for (const [key, entry] of cache.entries) if (entry.changes !== changes || entry.version !== version || now < entry.at || now - entry.at > MAX_AGE_MS) cache.entries.delete(key);
  for (const [key, entry] of cache.entries) if (entry.value.byPoint.size > MAX_CACHED_POINTS) cache.entries.delete(key);
  const value = computeActiveEvaluation(db, testId, withPoints);
  // Chỉ tính tuổi sau khi hoàn tất. Không giữ kết quả nếu kết nối khác vừa ghi trong khi tính.
  if (inTransaction(db) || dataVersion(db) !== version) return value;
  cache.entries.delete(cacheKey);
  cache.entries.set(cacheKey, { value, changes, version, at: Date.now() });
  // Vẫn cho Nhập QC dùng lại một xét nghiệm rất lớn ngay sau Tổng quan.
  let count = 0;
  for (const entry of cache.entries.values()) count += entry.value.byPoint.size;
  while (cache.entries.size > 1 && (cache.entries.size > MAX_ENTRIES || count > MAX_CACHED_POINTS)) {
    const [key, oldest] = cache.entries.entries().next().value!;
    count -= oldest.value.byPoint.size;
    cache.entries.delete(key);
  }
  expireLater(cache);
  return value;
}
