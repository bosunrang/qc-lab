// Nguồn kết luận dùng chung cho báo cáo và lịch sử dữ liệu QC.
import type { Db } from '../db/sqlite-like';
import type { ReportPointRow } from '../../shared/qc-api';
import { acceptedRunPoints, pointTarget, rejectedLevelsByRun } from '../domain/westgard-engine';
import { qcRunKey } from '../domain/sort-order';
import { activeEvaluationOf } from './active-evaluation';
import { historicalPointEvaluations } from './historical-evaluation';
import { listParallelColumns } from './parallel-columns';

type PointEvaluation = Pick<ReportPointRow, 'target_mean' | 'target_sd' | 'z' | 'verdict' | 'rules' | 'accepted' | 'run_rejected_by'>;

/** Giữ ngữ cảnh đầy đủ của chuỗi Westgard rồi mới chọn điểm cần trả về.
 * Khi xét một kỳ Sigma, chỉ nhìn chuỗi từ đầu lô đến hết kỳ để lần chạy
 * sau kỳ không thể thay kết luận của kỳ đó. Đánh giá theo lô, không xét Panel:
 * tắt Panel hay gỡ xét nghiệm là việc vận hành, không xoá kết luận đã có. */
export function pointEvaluationsOf(db: Db, testId: string, rows: readonly Pick<ReportPointRow, 'id' | 'level' | 'lot'>[], cutoff?: string): Map<string, PointEvaluation> {
  const out = new Map<string, PointEvaluation>();
  const needed = new Set(rows.map((point) => point.id));
  if (!needed.size) return out;
  const covered = () => [...needed].every((id) => out.has(id));
  const active = activeEvaluationOf(db, testId, cutoff, true);
  const accepted = acceptedRunPoints(active.byPoint);
  const rejectedBy = rejectedLevelsByRun(active.levels, active.byPoint);
  for (const level of active.levels) for (const point of level.pts) {
    if (!needed.has(point.id)) continue;
    const flag = active.byPoint.get(point);
    if (!flag || level.mean === null || level.sd === null) continue;
    const target = pointTarget(point, level.mean, level.sd);
    out.set(point.id, {
      target_mean: target.mean, target_sd: target.sd, z: Number.isFinite(flag.z) ? flag.z : null,
      verdict: flag.level, rules: [...flag.rules], accepted: accepted.has(point),
      run_rejected_by: flag.runRejectedBy ?? rejectedBy.get(qcRunKey(point)) ?? [],
    });
  }
  if (!covered()) for (const column of listParallelColumns(db, testId, undefined, cutoff, true)) for (const point of column.points) {
    if (!needed.has(point.id) || out.has(point.id)) continue;
    const target = pointTarget({ val: point.val, qcMean: point.qc_mean, qcSd: point.qc_sd }, column.mean, column.sd);
    out.set(point.id, {
      target_mean: target.mean, target_sd: target.sd, z: Number.isFinite(target.z) ? target.z : null,
      verdict: point.verdict, rules: [...point.rules], accepted: point.accepted === true,
      run_rejected_by: point.runRejectedBy || [],
    });
  }
  if (!covered()) {
    for (const [id, point] of historicalPointEvaluations(db, testId, rows, cutoff)) {
      out.set(id, {
        target_mean: point.targetMean, target_sd: point.targetSd, z: Number.isFinite(point.z) ? point.z : null,
        verdict: point.verdict, rules: [...point.rules], accepted: point.accepted,
        run_rejected_by: point.runRejectedBy || [],
      });
    }
  }
  return out;
}
