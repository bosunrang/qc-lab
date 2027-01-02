// Cột lô song song của Nhập QC: lô mới của hồ sơ chuyển tiếp đang chạy song
// song. Dùng chung nguồn điểm cho trang Nhập QC và cổng N12. Chỉ khi thẩm
// định mới tính lại theo Mean/SD xin duyệt, không đổi lịch sử đã chốt.
import type { Db } from '../db/sqlite-like';
import { countOperationalLevels } from '../db/operational-levels';
import { evaluateInContext, markRuns } from '../db/run-context';
import { evaluateQcSets } from '../db/westgard-evaluation';
import { acceptedRunPoints, rejectedLevelsByRun } from '../domain/westgard-engine';
import { compareQcPointOrder, qcRunKey } from '../domain/sort-order';
import type { LotTransition, ParallelEntryColumn } from '../../shared/qc-api';
import type { ActivePoint } from './active-evaluation';

export type TransitionCriterion = { testId: string; level: number; mean: number; sd: number; low?: number | null; high?: number | null };

function readCriteria(json: string): TransitionCriterion[] {
  try {
    const rows = JSON.parse(json);
    if (Array.isArray(rows)) return rows.filter(item => item && typeof item.testId === 'string');
  } catch { /* Dữ liệu cũ hỏng không tạo cột nhập. */ }
  return [];
}

/** Hai lô nguồn cùng mức trong một Panel có thể dành cho hai tập xét nghiệm
 * riêng. Đối chiếu cả xét nghiệm đang gán lô và xét nghiệm đã kê ứng viên
 * để phát hiện hồ sơ cũ chưa đóng sau khi đổi lô nguồn. */
export function parallelTransitionConflict(db: Db, draft: Pick<LotTransition, 'id' | 'panel_id' | 'from_lot_id' | 'criteria_json'>, panelMembers?: readonly string[]): string | null {
  if (panelMembers && !panelMembers.length) return null;
  const members = panelMembers ? panelMembers.map(() => '?').join(',') : 'SELECT test_id FROM qc_panel_tests WHERE panel_id=?';
  const rows = db.prepare(`SELECT p.name panel, t.id test_id, t.name assay, src.level, src.lot_no source, dest.lot_no destination,
      tr.from_lot_id, tr.criteria_json, tl.qc_lot_id
    FROM lot_transitions tr
    JOIN qc_panels p ON p.id=tr.panel_id
    JOIN qc_panel_tests pt ON pt.panel_id=p.id
    JOIN tests t ON t.id=pt.test_id
    JOIN qc_lots src ON src.id=tr.from_lot_id
    JOIN qc_lots dest ON dest.id=tr.to_lot_id
    LEFT JOIN test_levels tl ON tl.test_id=t.id AND tl.level=src.level
    WHERE tr.status='active' AND src.level=(SELECT level FROM qc_lots WHERE id=?) AND tr.id<>?
      AND pt.test_id IN (${members})
    ORDER BY tr.rowid, pt.position`).all(draft.from_lot_id, draft.id, ...(panelMembers ?? [draft.panel_id])) as
    { panel: string; test_id: string; assay: string; level: number; source: string; destination: string;
      from_lot_id: string; criteria_json: string; qc_lot_id: string | null }[];
  const candidates = new Map<string, Set<string>>();
  const includes = (row: typeof rows[number], record: Pick<LotTransition, 'from_lot_id' | 'criteria_json'>) => {
    if (row.qc_lot_id === record.from_lot_id) return true;
    if (!candidates.has(record.criteria_json)) {
      candidates.set(record.criteria_json, new Set(readCriteria(record.criteria_json)
        .filter(item => Number(item.level) === row.level).map(item => item.testId)));
    }
    return candidates.get(record.criteria_json)!.has(row.test_id);
  };
  const conflict = rows.find(row => row.from_lot_id === draft.from_lot_id || (includes(row, draft) && includes(row, row)));
  return conflict
    ? `${conflict.assay} M${conflict.level} đã có hồ sơ chạy song song ${conflict.source} → ${conflict.destination} ở Panel ${conflict.panel}. Chỉ giữ một hồ sơ đang chạy cho mỗi xét nghiệm và mức QC.`
    : null;
}

export function pointsForLot(db: Db, testId: string, level: number, lot: string, cutoff?: string): ActivePoint[] {
  const rows = db.prepare(`SELECT * FROM qc_points WHERE test_id=? AND level=? AND voided=0 AND lot=?${cutoff ? ' AND date<=?' : ''} ORDER BY date,run_id`)
    .all(testId, level, lot, ...(cutoff ? [cutoff] : [])) as unknown as Omit<ActivePoint, 'runId' | 'qcMean' | 'qcSd'>[];
  return rows.map((point) => ({ ...point, runId: point.run_id, qcMean: point.qc_mean, qcSd: point.qc_sd })).sort(compareQcPointOrder);
}

/** Cột lô song song chỉ nhận hồ sơ active, đúng Panel chứa xét nghiệm, lô
 * cũ vẫn đang gán và criteria có Mean/SD hợp lệ. Dữ liệu cũ có hồ sơ trùng
 * vẫn đọc được cột đầu tiên, nhưng phải xử lý trùng trước khi duyệt.
 *
 * `override`: Mean/SD ứng viên đang được lưu cùng lúc với việc chấp nhận lô,
 * dùng thay cho bản đã lưu của đúng hồ sơ đó.
 * `ignorePanel`: báo cáo vẫn đọc được kết luận song song sau khi xét nghiệm bị
 * gỡ khỏi Panel, `criteria` đã đủ xác định hồ sơ thuộc xét nghiệm nào. */
export function parallelLotTargets(db: Db, testId: string, override?: { transitionId: string; startDate?: string; criteria: readonly TransitionCriterion[] }, ignorePanel = false) {
  const rows = db.prepare(`SELECT tr.id transition_id,tr.start_date,tr.criteria_json,tl.level,
      ql.id lot_id,ql.lot_no,ql.exp
    FROM lot_transitions tr
    ${ignorePanel ? 'LEFT ' : ''}JOIN qc_panel_tests pt ON pt.panel_id=tr.panel_id AND pt.test_id=?
    JOIN test_levels tl ON tl.test_id=? AND tl.qc_lot_id=tr.from_lot_id
    JOIN qc_lots ql ON ql.id=tr.to_lot_id AND ql.level=tl.level
    WHERE tr.status='active' ORDER BY pt.test_id IS NULL, tr.rowid`)
    .all(testId, testId) as { transition_id: string; start_date: string; criteria_json: string; level: number; lot_id: string; lot_no: string; exp: string }[];
  const seen = new Set<number>();
  const columns: { row: typeof rows[number]; target: { mean: number; sd: number; low?: number | null; high?: number | null } }[] = [];
  for (const row of rows) {
    if (seen.has(row.level)) continue;
    const criteria = override?.transitionId === row.transition_id ? override.criteria : readCriteria(row.criteria_json);
    const target = criteria.find((item) => item.testId === testId && Number(item.level) === row.level && Number.isFinite(Number(item.mean)) && Number(item.sd) > 0);
    if (!target) continue;
    columns.push({ row, target: { ...target, mean: Number(target.mean), sd: Number(target.sd) } });
    seen.add(row.level);
  }
  return columns;
}

export function listParallelColumns(db: Db, testId: string, override?: { transitionId: string; startDate?: string; criteria: readonly TransitionCriterion[] }, cutoff?: string, ignorePanel = false): ParallelEntryColumn[] {
  const test = db.prepare('SELECT rule_actions_json,rule_scopes_json FROM tests WHERE id=?').get(testId) as { rule_actions_json: string; rule_scopes_json: string } | undefined;
  if (!test) return [];
  const columns = parallelLotTargets(db, testId, override, ignorePanel).map(({ row, target }) => {
    const start = override?.transitionId === row.transition_id ? override.startDate ?? row.start_date : row.start_date;
    const history = pointsForLot(db, testId, row.level, row.lot_no, cutoff).filter(point => point.date >= start);
    // Westgard ưu tiên qcMean/qcSd đã chốt trên điểm. Thẩm định trên bản
    // sao của đúng lô xin duyệt, kể cả khi dải mới đã được lưu từ trước.
    const pts = override ? history.map(point => ({
      ...point, run_level_count: 0,
      ...(override.transitionId === row.transition_id ? { qcMean: target.mean, qcSd: target.sd } : {}),
    })) : history;
    return { row, target, pts };
  });
  if (!columns.length) return [];
  // Phạm vi within/across phải giống mọi nơi khác của xét nghiệm này.
  const levelCount = countOperationalLevels(db, testId);
  // Đánh giá CẢ BỘ cột song song qua cùng một đường với chuỗi đang vận hành
  // và tab lô lịch sử. Bản trước gọi `westgardByPoint()` cho TỪNG cột, tức
  // chỉ kênh trong-mức: hai mức của lô mới đo cùng một lần chạy mà một mức
  // +2,5SD còn mức kia −2,5SD thì R4s/2-2s liên mức không bao giờ nổ, và
  // mốc "đã khắc phục xong" cũng không được áp. Lô đang chạy thẩm định là
  // lúc CẦN bắt sai số ngẫu nhiên lớn nhất, không phải lúc nới cổng.
  //
  // Chỉ gộp các cột song song với NHAU: chúng là các mức của cùng một lô
  // mới trong cùng lần chạy. Không trộn với lô đang vận hành — đó là hai
  // dòng dữ liệu khác nhau, kết luận thẩm định lô mới không được lẫn với
  // kết luận thường quy.
  const parallelSets = columns.map((column) => ({ level: column.row.level, key: `${column.row.level}:${column.row.lot_no}`, pts: column.pts, mean: column.target.mean, sd: column.target.sd }));
  const byPoint = override
    ? markRuns(db, testId, parallelSets, evaluateQcSets(db, testId, parallelSets, levelCount))
    : evaluateInContext(db, testId, parallelSets, levelCount, cutoff);
  const accepted = acceptedRunPoints(byPoint);
  const rejectedBy = rejectedLevelsByRun(parallelSets, byPoint);
  return columns.map(({ row, target, pts }) => ({
    transitionId: row.transition_id, level: row.level, lotId: row.lot_id, lot: row.lot_no, startDate: row.start_date,
    mean: target.mean, sd: target.sd, low: target.low ?? null, high: target.high ?? null, exp: row.exp || '',
    points: pts.map((point) => {
      const flag = byPoint.get(point);
      return { ...point, chartZ: flag && Number.isFinite(flag.z) ? flag.z : null,
        verdict: flag?.level || 'ok', rules: flag?.rules || [], accepted: accepted.has(point),
        runRejectedBy: flag?.runRejectedBy ?? rejectedBy.get(qcRunKey(point)) ?? [] };
    }),
  }));
}
