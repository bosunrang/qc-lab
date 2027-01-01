import { qcZScore, westgard } from './westgard-engine';
import { observedStats } from './observed-stats';
import { WG_RULE_BY_ID } from './westgard-rules';
import type { RangeCandidateView } from '../../shared/qc-api';

export interface RangeCandidatePoint {
  date: string;
  val: number;
  verdict: 'ok' | 'warn' | 'rej';
  /** Lần chạy chứa điểm này có bị loại không — KỂ CẢ khi chính điểm này đạt
   * mà một MỨC KHÁC trong cùng lần chạy vi phạm. Bỏ trống thì rơi về verdict
   * riêng của điểm (hợp đồng cũ). */
  runRejected?: boolean;
}

export interface RangeCandidateStats {
  n: number;
  m: number;
  sd: number | null;
  cv: number | null;
  /** Số ngày độc lập của các điểm ĐƯỢC TÍNH (không thuộc lần chạy bị loại). */
  days: number;
  /** Số điểm thuộc lần chạy bị loại — đã bỏ khỏi phép tính. */
  rejected: number;
  warnings: number;
  eligible: boolean;
}

/** Dải PXN đề xuất (CLSI C24-Ed4): Mean/SD tính trên kết quả của các lần chạy
 * KHÔNG bị loại; lần chạy bị loại chỉ bị bỏ khỏi phép tính, không chặn việc
 * lập dải. Vẫn đòi ≥ 20 kết quả trên ≥ 20 ngày độc lập, đếm trên chính các
 * điểm được tính. Cảnh báo (1-2s) là dao động bình thường nên vẫn được tính.
 *
 * Trước 2026-11-02 một lần chạy bị loại bất kỳ chặn lập dải vĩnh viễn (N10),
 * đẩy người dùng sang huỷ điểm để "làm sạch" dữ liệu (N4). */
export function evaluateRangeCandidate(points: readonly RangeCandidatePoint[]): RangeCandidateStats | null {
  const isRejected = (point: RangeCandidatePoint) => point.runRejected || point.verdict === 'rej';
  const included = points.filter((point) => !isRejected(point));
  const { n, mean, sd, cv, days } = observedStats(included);
  if (mean == null) return null;
  return {
    n, m: mean, sd, cv, days,
    rejected: points.length - included.length,
    warnings: included.filter((point) => point.verdict === 'warn').length,
    eligible: n >= 20 && days >= 20 && sd != null && Number.isFinite(sd) && sd > 0,
  };
}

/** Ngưỡng cảnh báo khi Mean/SD nhập tay lệch khỏi dải đề xuất (tính từ dữ
 * liệu quan sát). Đây là ngưỡng nội bộ để làm nổi bật, không phải giá trị
 * của chuẩn nào: CLSI C24-Ed4 chỉ yêu cầu giới hạn kiểm soát dựa trên SD quan
 * sát, và SD tay rộng hơn nhiều làm luật Westgard gần như không còn bắt lỗi. */
export const MANUAL_SD_RATIO_LIMIT = 1.5;
export const MANUAL_MEAN_SHIFT_LIMIT_SD = 1;

export interface ManualRangeDeviation {
  /** SD tay / SD quan sát. */
  sdRatio: number;
  /** |Mean tay − Mean quan sát| tính theo số SD quan sát. */
  meanShiftSd: number;
  exceeds: boolean;
}

export function manualRangeDeviation(proposed: { mean: number; sd: number | null }, manual: { mean: number; sd: number | null }): ManualRangeDeviation | null {
  if (proposed.sd == null || manual.sd == null || !(proposed.sd > 0) || !(manual.sd > 0) || !Number.isFinite(proposed.mean) || !Number.isFinite(manual.mean)) return null;
  // Cùng thang thập phân với Z để không vượt giả tại đúng 1 SD hoặc 1,5 lần.
  const sdRatio = qcZScore(manual.sd, 0, proposed.sd);
  const meanShiftSd = Math.abs(qcZScore(manual.mean, proposed.mean, proposed.sd));
  return { sdRatio, meanShiftSd, exceeds: sdRatio > MANUAL_SD_RATIO_LIMIT || meanShiftSd > MANUAL_MEAN_SHIFT_LIMIT_SD };
}

export function validateRangeReason(value: unknown, minimum: number): string | null {
  const reason = typeof value === 'string' ? value.trim() : '';
  return reason.length >= minimum ? reason.slice(0, 1000) : null;
}

type RangeEvidence = RangeCandidateView['evidence'];

/** Đọc theo thứ tự ngày và lần chạy. Chỉ rà soát bổ sung, không thay kết
 * luận Westgard, không ghép hai đoạn ở hai phía của một lần chạy bị loại. */
export function rangeEvidence(points: readonly (RangeCandidatePoint & {
  rules: readonly string[]; target: string; epoch: number; z: number;
})[], levelCount: number, voided: number): RangeEvidence {
  const shiftRule = levelCount >= 3 ? '12x' : '10x';
  const trendDates = new Set<string>(), shiftDates = new Set<string>(), systematic = new Set<string>();
  let from = '', to = '', used = 0, noTarget = 0, longestSeries = 0;
  let series: { val: number; date: string }[] = [];
  const finish = () => {
    longestSeries = Math.max(longestSeries, series.length);
    if (series.length >= 7) {
      // Z đã theo Mean/SD của chính điểm đó. Chỉ dùng hai luật sàng lọc.
      const { F } = westgard(series, 0, 1, id => id === '7T' || id === shiftRule);
      F.forEach(({ rules }, i) => {
        if (rules.includes('7T')) trendDates.add(series[i].date);
        if (rules.includes(shiftRule)) shiftDates.add(series[i].date);
      });
    }
    series = [];
  };
  for (const [i, point] of points.entries()) {
    for (const rule of point.rules) if (WG_RULE_BY_ID[rule]?.err === 'SE') systematic.add(rule);
    if (point.runRejected || point.verdict === 'rej') { finish(); continue; }
    used++;
    if (!from) from = point.date;
    to = point.date;
    if (!Number.isFinite(point.z)) { noTarget++; finish(); continue; }
    if (i && (points[i - 1].target !== point.target || points[i - 1].epoch !== point.epoch)) finish();
    series.push({ val: point.z, date: point.date });
  }
  finish();
  return { from, to, total: points.length + voided, voided, excluded: points.length - used, used,
    trendDates: [...trendDates], shiftDates: [...shiftDates], shiftRule,
    systematicRules: [...systematic].sort(), noTarget, longestSeries };
}

export function needsStabilityReview(evidence: RangeEvidence): boolean {
  return !!(evidence.trendDates.length || evidence.shiftDates.length || evidence.systematicRules.length
    || evidence.noTarget || evidence.longestSeries < parseInt(evidence.shiftRule, 10));
}

/** Số điền sẵn vào ô chỉnh tay. Số lẻ tính theo SD chứ không theo số lẻ hiển
 * thị của xét nghiệm, để chỉ sửa SD không vô tình làm lệch Mean. */
export function editableRange(proposed: { mean: number; sd: number | null } | null | undefined): { mean: string; sd: string } {
  if (!proposed) return { mean: '', sd: '' };
  const { mean, sd } = proposed;
  const digits = sd != null && sd > 0 ? Math.min(12, Math.max(0, 3 - Math.floor(Math.log10(sd)))) : 6;
  const text = (value: number) => String(Number(value.toFixed(digits)));
  return { mean: text(mean), sd: sd != null ? text(sd) : '' };
}

/** Dùng cùng ngưỡng nội bộ cho cả thay đổi so với dải hiện hành và
 * chỉnh tay so với số liệu quan sát. Không làm tròn trước khi so sánh. */
export function rangeDeviations(candidate: RangeCandidateView, manual?: { mean: number; sd: number }) {
  const { current, proposed } = candidate;
  const againstCurrent = (next: { mean: number; sd: number | null } | null) =>
    next && current.mean != null && current.sd != null ? manualRangeDeviation({ mean: current.mean, sd: current.sd }, next) : null;
  const proposal = againstCurrent(proposed);
  const chosen = manual ? againstCurrent(manual) : null;
  const adjusted = manual && proposed ? manualRangeDeviation(proposed, manual) : null;
  return { proposal, chosen, adjusted, exceeds: !!(proposal?.exceeds || chosen?.exceeds || adjusted?.exceeds) };
}


