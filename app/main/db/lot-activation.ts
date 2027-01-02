// Kích hoạt một nhóm lô QC: tìm các mức cần chuyển sang lô của nhóm và áp
// Mean/SD (kế hoạch kiến trúc C.1, tách khỏi `ipc/config-lot-handlers.ts`).
// Handler lo kiểm dữ liệu, transaction, nhật ký; module này lo truy vấn.
import type { Db } from './sqlite-like';
import { appendMeanSdHistory, rangeStartForLot } from '../domain/manage-validation';
import { isoLocalDate } from '../domain/local-date';
import { lotTargetSnapshot, type LotTarget } from '../domain/lot-target';
import { isLotGroupInUse } from './lot-groups';
import { usedLotHistory } from './lot-correction';

export interface GroupLot { id: string; lot_no: string; level: number; opened: string; exp: string; depleted: number }

export interface ActivationCandidate {
  levelId: string; testId: string; lotId: string; lotNo: string; level: number;
  mean: number; sd: number; low: number | null; high: number | null; prevLotId: string | null;
  prevMean: number | null; prevSd: number | null; prevLow: number | null; prevHigh: number | null;
  prevApplied: 'mfg' | 'lab'; prevEffectiveFrom: string; historyJson: string | null;
  source: 'mfg' | 'lab'; mfgMean: number | null; mfgSd: number | null;
}

/** Mọi mức QC (của mọi xét nghiệm) cùng mức với một lô của nhóm, chưa dùng lô
 * đó, và có Mean/SD cho lô đó — từ Mean/SD dự kiến hoặc lịch sử. */
export function activationCandidates(db: Db, lots: readonly GroupLot[], plannedOnly = false): ActivationCandidate[] {
  const candidates: ActivationCandidate[] = [];
  for (const lot of lots) {
    // Mức mới có thể chỉ có bản dự kiến. Chưa tạo cấu hình vận hành trước khi kích hoạt.
    const levels = db.prepare(`SELECT tl.id, tl.test_id, tl.qc_lot_id, tl.mean, tl.sd, tl.low, tl.high, tl.applied, tl.mean_sd_effective_from, tl.mean_sd_history_json
      FROM test_levels tl WHERE tl.level=?
      UNION ALL
      SELECT p.test_id || ':' || p.level, p.test_id, NULL, NULL, NULL, NULL, NULL, 'mfg', '', '[]'
      FROM planned_targets p WHERE p.level=? AND p.qc_lot_id=?
        AND NOT EXISTS (SELECT 1 FROM test_levels t WHERE t.test_id=p.test_id AND t.level=p.level)`).all(lot.level, lot.level, lot.id) as {
        id: string; test_id: string; qc_lot_id: string | null; mean: number | null; sd: number | null;
        low: number | null; high: number | null; applied: 'mfg' | 'lab'; mean_sd_effective_from: string; mean_sd_history_json: string | null }[];
    for (const level of levels) {
      if (level.qc_lot_id === lot.id) continue; // đã dùng đúng lô này
      // Ưu tiên số ĐÃ NHẬP DỰ KIẾN cho đúng (xét nghiệm, mức, lô) này; chỉ
      // khi không có mới tìm ngược trong lịch sử (nhóm từng dùng rồi quay
      // lại). Ngược thứ tự sẽ áp số CŨ đè lên số người dùng vừa chuẩn bị.
      const plannedRow = db.prepare('SELECT mean, sd, low, high FROM planned_targets WHERE test_id=? AND level=? AND qc_lot_id=?')
        .get(level.test_id, lot.level, lot.id) as { mean: number | null; sd: number | null; low: number | null; high: number | null } | undefined;
      const snapshot: LotTarget | null = plannedRow && plannedRow.mean != null && plannedRow.sd != null && plannedRow.sd > 0
        ? { mean: plannedRow.mean, sd: plannedRow.sd, low: plannedRow.low, high: plannedRow.high }
        : plannedOnly ? null : lotTargetSnapshot(level, lot.id);
      if (!snapshot || !(snapshot.sd > 0)) continue;
      const manufacturer = snapshot.source === 'lab' ? snapshot.manufacturer : snapshot;
      candidates.push({
        source: snapshot.source ?? 'mfg', mfgMean: manufacturer?.mean ?? null, mfgSd: manufacturer?.sd ?? null,
        levelId: level.id, testId: level.test_id, lotId: lot.id, lotNo: lot.lot_no, level: lot.level,
        mean: snapshot.mean, sd: snapshot.sd, low: snapshot.low, high: snapshot.high,
        prevLotId: level.qc_lot_id, prevMean: level.mean, prevSd: level.sd, prevLow: level.low, prevHigh: level.high,
        prevApplied: level.applied, prevEffectiveFrom: level.mean_sd_effective_from, historyJson: level.mean_sd_history_json,
      });
    }
  }
  return candidates;
}

/** Nhóm lô đang giữ các mức sắp bị thay thế (trừ chính nhóm được kích hoạt). */
export function replacedGroupsOf(db: Db, candidates: readonly ActivationCandidate[], groupId: string): Set<string> {
  const replaced = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate.prevLotId) continue;
    const owner = db.prepare('SELECT group_id FROM qc_lots WHERE id=?').get(candidate.prevLotId) as { group_id: string | null } | undefined;
    if (owner && owner.group_id && owner.group_id !== groupId) replaced.add(owner.group_id);
  }
  return replaced;
}

/** Áp Mean/SD cho từng mức, dừng nhóm cũ không còn dùng, gỡ nhãn "đã dừng"
 * của nhóm được kích hoạt. Gọi BÊN TRONG transaction của handler. Trả về các
 * nhóm lô vừa bị dừng. */
export function applyLotGroupActivation(db: Db, input: {
  groupId: string; lots: readonly GroupLot[]; candidates: readonly ActivationCandidate[]; replacedGroupIds: ReadonlySet<string>; at: string;
}): Set<string> {
  const { groupId, lots, candidates, replacedGroupIds, at } = input;
  const stoppedIds = new Set<string>();
  for (const candidate of candidates) {
    const oldLot = candidate.prevLotId ? db.prepare('SELECT lot_no, opened FROM qc_lots WHERE id=?').get(candidate.prevLotId) as
      { lot_no: string; opened: string } | undefined : undefined;
    const today = isoLocalDate(new Date(at));
    const opened = lots.find((lot) => lot.id === candidate.lotId)?.opened || today;
    const history = usedLotHistory(db, candidate.testId, candidate.level, { id: candidate.lotId, lot_no: candidate.lotNo }, candidate, candidate.historyJson);
    const nextFrom = rangeStartForLot(history, { id: candidate.lotId }, candidate, opened, today);
    db.prepare(`INSERT INTO test_levels(id,test_id,level) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING`)
      .run(candidate.levelId, candidate.testId, candidate.level);
    db.prepare('UPDATE test_levels SET qc_lot_id=?, mean=?, sd=?, low=?, high=?, applied=?, mfg_mean=?, mfg_sd=?, mean_sd_history_json=?, mean_sd_effective_from=? WHERE id=?')
      .run(candidate.lotId, candidate.mean, candidate.sd, candidate.low, candidate.high, candidate.source, candidate.mfgMean, candidate.mfgSd,
        appendMeanSdHistory(history,
          { mean: candidate.prevMean, sd: candidate.prevSd, low: candidate.prevLow, high: candidate.prevHigh,
            qcLotId: candidate.prevLotId || '', lot: oldLot?.lot_no || '',
            effectiveFrom: candidate.prevEffectiveFrom || oldLot?.opened || '', effectiveTo: today,
            source: candidate.prevApplied }, at),
        nextFrom, candidate.levelId);
    // Đã áp rồi thì hàng dự kiến hết vai trò; giữ lại sẽ áp lại đúng số
    // đó ở lần kích hoạt sau, đè lên mọi thay đổi Mean/SD ở giữa.
    db.prepare('DELETE FROM planned_targets WHERE test_id=? AND level=? AND qc_lot_id=?')
      .run(candidate.testId, candidate.level, candidate.lotId);
  }
  for (const replacedId of replacedGroupIds) {
    const lotIds = (db.prepare('SELECT id FROM qc_lots WHERE group_id=?').all(replacedId) as { id: string }[]).map((r) => r.id);
    if (isLotGroupInUse(db, lotIds)) continue; // còn xét nghiệm khác dùng → vẫn đang chạy
    db.prepare("UPDATE lot_groups SET status='stopped', stopped_at=? WHERE id=?").run(at, replacedId);
    stoppedIds.add(replacedId);
  }
  db.prepare("UPDATE lot_groups SET status='', stopped_at='' WHERE id=?").run(groupId);
  return stoppedIds;
}
