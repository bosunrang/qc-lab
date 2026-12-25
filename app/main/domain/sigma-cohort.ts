// Nhóm dữ liệu IQC phục vụ Six Sigma. CV phải được lấy từ các điểm QC cùng
// mức/cùng lô; không giới hạn theo tháng vì vòng đời lô có thể đi qua nhiều
// kỳ, nhưng một nhóm phải còn dữ liệu trong chính kỳ đang đánh giá.
import { sampleMoments } from './stable-stats';

export interface SigmaCohortPoint {
  id?: string;
  level: number; date: string; lot: string; val: number; voided?: number;
  qc_mean?: number | null; qc_sd?: number | null;
  runStatus: 'accepted' | 'rejected' | 'unevaluated';
}

export type SigmaCohortStatus = 'insufficient' | 'provisional' | 'eligible' | 'unstable' | 'out-of-control';
export interface SigmaCohort {
  level: number; lot: string; n: number; cv: number | null; start: string; end: string;
  targetMean: number | null; targetSd: number | null; issues: string[];
  /** `resolved`: điểm thuộc lần chạy bị loại có hồ sơ NCE đã đóng — bỏ khỏi CV
   * (SIGMA-REVIEW-2026-11-17 SB-9, cùng quy tắc WG-16 của thống kê Westgard). */
  excluded: { voided: number; invalidValue: number; resolved: number };
  /** Điểm thuộc lần chạy bị Westgard loại còn trong CV vì chưa có hồ sơ
   * khắc phục đã đóng. Các điểm này chặn nhóm. */
  outOfControl: { rejected: number; unresolved: number };
  status: SigmaCohortStatus;
}

/** `today` là THAM SỐ BẮT BUỘC, không có mặc định: mốc "hôm nay" phải theo
 * giờ địa phương (`main/domain/local-date.ts`), tránh lấy nhầm ngày UTC. */
export function periodCutoff(period: string, today: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  if (!match) return '';
  const end = new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).toISOString().slice(0, 10);
  return end < today ? end : today;
}

/** Ngày phải tồn tại thực trên lịch, không chỉ khớp `YYYY-MM-DD`. Một ngày
 * như `2026-02-31` làm `start`/`end` của cohort vô nghĩa và có thể kéo điểm
 * vào sai kỳ. */
function isCalendarDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** ISO/TS 20914 lấy u(Rw) từ dữ liệu IQC "đại diện cho hoạt động thường quy
 * ĐÃ ĐƯỢC thẩm định sau khi quản lý QC" — tức dữ liệu trong tầm kiểm soát,
 * mọi lần mất kiểm soát đã được điều tra và xử lý. Một nhóm 30 điểm có 1 điểm
 * +40 SD chưa ai đụng tới KHÔNG thoả điều kiện đó, nên không được `eligible`.
 *
 * KHÔNG tự loại điểm theo giá trị: loại vì lệch nhiều là selection bias, CV
 * đẹp giả. Điểm mất kiểm soát CHƯA xử lý vẫn nằm trong CV và chặn nhóm. Chỉ
 * điểm thuộc lần chạy bị loại mà hồ sơ NCE đã đóng (nguyên nhân đã xác định và
 * khắc phục) mới bỏ khỏi CV — CLSI C24, ISO/TS 20914 và WG-16 của app
 * (SIGMA-REVIEW-2026-11-17 SB-9, thay quyết định 22/09). */
export function cohortStatus(n: number, issues: string[], unresolvedOutOfControl = 0): SigmaCohortStatus {
  if (unresolvedOutOfControl > 0) return 'out-of-control';
  if (issues.length) return 'unstable';
  if (n < 20) return 'insufficient';
  if (n < 30) return 'provisional';
  return 'eligible';
}

function uniqueFinite(points: SigmaCohortPoint[], key: 'qc_mean' | 'qc_sd', positive = false): number[] {
  const values: number[] = [];
  for (const point of points) {
    // Snapshot CHƯA GHI (`NULL` trong `qc_points`) phải bị BỎ QUA, không
    // được đi qua `Number()`: `Number(null)` là 0 và 0 là số hữu hạn, nên
    // một điểm thiếu snapshot tự đẻ ra giá trị mục tiêu thứ hai và cả nhóm bị
    // dán nhãn "Mean mục tiêu thay đổi" → `unstable` → không dùng được cho
    // Sigma. Nó cũng làm Mean mục tiêu 0 THẬT (base excess) lẫn với "chưa ghi".
    const raw = point[key];
    if (raw == null || String(raw).trim() === '') continue;
    const value = Number(raw);
    if (Number.isFinite(value) && (!positive || value > 0) && !values.some((item) => Object.is(item, value))) values.push(value);
  }
  return values;
}

/** `resolvedPointIds` = id các điểm QC thuộc lần chạy gắn hồ sơ NCE đã đóng
 * và xử lý xong (D-11); các điểm này bỏ khỏi CV (SB-9). Truyền từ handler vì file này cố ý không import gì —
 * xem ghi chú của `periodCutoff()`. */
export function buildSigmaCohorts(points: SigmaCohortPoint[], period: string, levels: number[], today: string, resolvedPointIds?: ReadonlySet<string>): SigmaCohort[] {
  const cutoff = periodCutoff(period, today);
  const start = `${period}-01`;
  if (!cutoff) return [];
  const wanted = new Set(levels);
  const groups = new Map<string, SigmaCohortPoint[]>();
  for (const point of points) {
    if (!wanted.has(point.level) || !isCalendarDate(String(point.date || '')) || point.date > cutoff) continue;
    const lot = String(point.lot || '').trim();
    const key = `${point.level}\u0000${lot}`;
    const rows = groups.get(key) || [];
    rows.push(point); groups.set(key, rows);
  }
  const out: SigmaCohort[] = [];
  for (const [key, rows] of groups) {
    const [levelText, lot] = key.split('\u0000');
    const excluded = { voided: 0, invalidValue: 0, resolved: 0 };
    const valid: SigmaCohortPoint[] = [];
    for (const point of rows) {
      if (point.voided) { excluded.voided++; continue; }
      if (point.id && resolvedPointIds?.has(String(point.id))) { excluded.resolved++; continue; }
      // `Number('')` là 0 nên một giá trị rỗng sẽ lọt vào CV như một điểm 0
      // thật; phải loại trước khi kiểm tra số hữu hạn.
      if (point.val == null || String(point.val).trim() === '' || !Number.isFinite(Number(point.val))) { excluded.invalidValue++; continue; }
      valid.push(point);
    }
    valid.sort((a, b) => a.date.localeCompare(b.date));
    // Nhóm chỉ liên quan tới kỳ nếu có ít nhất một điểm từ đầu kỳ tới cutoff.
    if (!valid.some((point) => point.date >= start)) continue;
    const values = valid.map((point) => Number(point.val));
    const { mean, sd } = sampleMoments(values);
    // Main đã đánh giá đủ các mức của lần chạy trước khi tách nhóm theo lô.
    // Điểm của lần chạy bị loại vẫn nằm trong CV mô tả nếu NCE chưa xử lý.
    const unresolved = valid.filter(point => point.runStatus === 'rejected').length;
    const outOfControl = { rejected: unresolved, unresolved };
    const targetMeans = uniqueFinite(valid, 'qc_mean');
    const targetSds = uniqueFinite(valid, 'qc_sd', true);
    const issues: string[] = [];
    const targetMean = targetMeans.length === 1 ? targetMeans[0] : null;
    const cv = sd != null && sd > 0 && mean !== 0 && targetMean !== 0 ? sd / Math.abs(mean) * 100 : null;
    if (sd == null) issues.push('Cần ít nhất 2 điểm để tính SD mẫu và CV');
    else if (sd === 0) issues.push('Dữ liệu không có biến thiên. Kiểm tra độ phân giải trước khi tính Sigma');
    else if (mean === 0) issues.push('Mean quan sát bằng 0, không tính được CV');
    else if (targetMean === 0) issues.push('Mean mục tiêu bằng 0, không áp dụng CV và Sigma theo phần trăm');
    else if (!Number.isFinite(cv) || !cv) issues.push('Không tính được CV hữu hạn, dương');
    if (!lot) issues.push('Thiếu mã lô QC');
    if (valid.some(point => point.qc_mean == null || point.qc_sd == null || String(point.qc_mean).trim() === '' || String(point.qc_sd).trim() === '' || !Number.isFinite(Number(point.qc_mean)) || !Number.isFinite(Number(point.qc_sd)) || Number(point.qc_sd) <= 0)) issues.push('Thiếu snapshot Mean/SD hợp lệ; chưa xác định được trạng thái kiểm soát');
    if (targetMeans.length > 1) issues.push('Mean mục tiêu thay đổi');
    if (targetSds.length > 1) issues.push('SD mục tiêu thay đổi');
    if (valid.some(point => point.runStatus === 'unevaluated')) issues.push('Có điểm chưa có kết luận Westgard cho lần chạy');
    if (unresolved > 0) issues.push(`${unresolved} điểm thuộc lần chạy bị Westgard loại, chưa có hồ sơ khắc phục hiệu quả`);
    out.push({
      level: Number(levelText), lot, n: values.length,
      cv: Number.isFinite(cv) && cv ? cv : null,
      start: valid[0]?.date || '', end: valid[valid.length - 1]?.date || '',
      targetMean,
      targetSd: targetSds.length === 1 ? targetSds[0] : null,
      issues, excluded, outOfControl, status: cohortStatus(values.length, issues, outOfControl.unresolved),
    });
  }
  return out.sort((a, b) => a.level - b.level || a.start.localeCompare(b.start) || a.lot.localeCompare(b.lot, 'vi'));
}


