// Hàng chờ sự cố NCE tính theo LẦN CHẠY (D-01, D-14; sửa R-07, R-17).
// Mỗi dòng là một lần chạy có ít nhất một mức bị loại; cảnh báo không vào hàng
// chờ. Lần chạy đã thuộc hồ sơ ĐÃ ĐÓNG thì rời hàng chờ; thuộc hồ sơ đang xử
// lý thì vẫn hiện để mở tiếp; hồ sơ đã huỷ coi như chưa có hồ sơ.
import type { RuleVerdict } from '../westgard-engine';
import type { NceRunKey, NceStatus } from './types';
import { compareRun, runKeyOf, sameRun } from './format';

export interface NceQueuePoint extends NceRunKey {
  pointId: string; testId: string; level: number; lot: string;
  verdict: RuleVerdict | 'none'; rules: readonly string[];
  runRejectedBy?: readonly number[];
}

export interface NceQueueRecord {
  id: string; nceId: string; status: NceStatus; testId: string | null;
  runs: readonly (NceRunKey & { pointIds?: ReadonlySet<string> | null })[];
  rerun?: NceRunKey;
}

export interface NceQueueRow extends NceRunKey {
  testId: string;
  rejectedLevels: { level: number; lot: string; rules: readonly string[]; pointId: string; runRejectedBy?: readonly number[] }[];
  /** Hồ sơ đang xử lý đã chứa lần chạy này. */
  record: { id: string; nceId: string } | null;
  /** Hồ sơ cùng xét nghiệm có thể gắn lần hỏng trước mốc khôi phục (D-01). */
  attachTo: { id: string; nceId: string } | null;
}

export function buildNceQueue(points: readonly NceQueuePoint[], records: readonly NceQueueRecord[]): NceQueueRow[] {
  const byRun = new Map<string, NceQueueRow>();
  for (const point of points) {
    if (point.verdict !== 'rej' && !point.runRejectedBy?.length) continue;
    const key = `${point.testId}\u0001${runKeyOf(point)}`;
    let row = byRun.get(key);
    if (!row) { row = { testId: point.testId, date: point.date, runId: point.runId, rejectedLevels: [], record: null, attachTo: null }; byRun.set(key, row); }
    const reason = point.verdict === 'rej' ? { rules: point.rules } : { rules: [], runRejectedBy: point.runRejectedBy };
    row.rejectedLevels.push({ level: point.level, lot: point.lot, pointId: point.pointId, ...reason });
  }

  const live = records.filter((record) => record.status !== 'cancelled' && record.testId);
  const rows: NceQueueRow[] = [];
  for (const row of byRun.values()) {
    const owners = live.filter(record => record.testId === row.testId && record.runs.some(run => sameRun(run, row)));
    const closed = owners.filter(record => record.status === 'closed').flatMap(record => record.runs.filter(run => sameRun(run, row)));
    // Lần đầu chỉ hiện các mức tự vi phạm. Khi hồ sơ đã đóng, còn phải
    // rà soát các mức cùng bị loại nhưng chưa có trong ảnh chụp đã ký.
    if (!row.rejectedLevels.some(level => !level.runRejectedBy)) continue;
    row.rejectedLevels = row.rejectedLevels.filter(level => (!level.runRejectedBy || closed.length > 0)
      && !closed.some(run => !run.pointIds || run.pointIds.has(level.pointId)));
    if (!row.rejectedLevels.length) continue;
    const owner = owners.find(record => record.status !== 'closed');
    row.rejectedLevels.sort((a, b) => a.level - b.level);
    if (owner) row.record = { id: owner.id, nceId: owner.nceId };
    else {
      // Lần nhập bổ sung trước mốc khôi phục vẫn thuộc sự kiện cũ.
      const candidate = live
        .filter((record) => (record.status === 'open' || (record.status === 'released' && record.rerun && compareRun(row, record.rerun) < 0))
          && record.testId === row.testId && record.runs.some((run) => compareRun(run, row) < 0))
        .sort((a, b) => compareRun(latest(b.runs), latest(a.runs)))[0];
      if (candidate) row.attachTo = { id: candidate.id, nceId: candidate.nceId };
    }
    rows.push(row);
  }
  return rows.sort((a, b) => compareRun(b, a) || a.testId.localeCompare(b.testId));
}

function latest(runs: readonly NceRunKey[]): NceRunKey {
  return runs.reduce((max, run) => compareRun(run, max) > 0 ? run : max, runs[0]);
}
