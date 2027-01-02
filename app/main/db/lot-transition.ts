// Cascade khi CHẤP NHẬN lô mới của hồ sơ chuyển tiếp lô (kế hoạch kiến trúc
// C.1, tách khỏi `ipc/config-lot-handlers.ts`): chuyển các mức QC sang lô
// mới với Mean/SD của hồ sơ. Khi không còn xét nghiệm nào dùng lô cũ thì đánh
// dấu lô đó hết dùng và tách ra một nhóm lưu trữ. Gọi BÊN TRONG transaction
// của handler.
import type { Db } from './sqlite-like';
import { appendMeanSdHistory, rangeStartForLot } from '../domain/manage-validation';
import { isoLocalDate } from '../domain/local-date';
import { cleanId, uid } from '../domain/text-utils';

export interface TransitionLot { id: string; lot_no: string; opened: string }
export interface TransitionCriterion { testId: string; level: number; mean: number; sd: number; low?: number | null; high?: number | null }

export function applyLotTransitionCascade(db: Db, input: {
  fromLot: TransitionLot & { group_id: string | null }; toLot: TransitionLot;
  startDate: string; criteria: readonly TransitionCriterion[]; at: string;
}): { retired: boolean } {
  const { fromLot, toLot, startDate, criteria, at } = input;
  const today = isoLocalDate(new Date(at));
  const fromLotId = fromLot.id, toLotId = toLot.id;
  for (const item of criteria) {
    const level = db.prepare('SELECT * FROM test_levels WHERE test_id=? AND level=?').get(item.testId, item.level) as
      { id: string; qc_lot_id: string | null; mean: number | null; sd: number | null; low: number | null; high: number | null; applied: 'mfg' | 'lab'; mean_sd_history_json: string | null; mean_sd_effective_from: string } | undefined;
    if (!level || level.qc_lot_id !== fromLotId) throw new Error('Lô đang dùng đã thay đổi. Hãy kiểm tra lại hồ sơ chuyển lô.');
    // Nguồn 'mfg' (NSX) — KHÔNG phải 'lab' (PXN). Mean/SD ứng viên nhập
    // trong modal chuyển lô là số của NHÀ SẢN XUẤT cho lô mới, không đi
    // qua luồng "Xây dựng dải PXN" riêng (`rangeCandidate()`/
    // `applyLabRange()` ở trang Nhập QC & Biểu đồ), nên app luôn ghi
    // `source:'mfg'` cho Mean/SD nhập trong modal chuyển lô. Ghi 'lab' ở
    // đây là bug thật (người dùng phát hiện qua cột "Nguồn" của tab Lịch
    // sử dữ liệu hiện PXN cho lô vừa chuyển tiếp, dù chưa hề qua trang
    // Nhập QC).
    db.prepare('UPDATE test_levels SET qc_lot_id=?, mean=?, sd=?, low=?, high=?, applied=?, mfg_mean=?, mfg_sd=?, mean_sd_history_json=?, mean_sd_effective_from=? WHERE id=?')
      .run(toLotId, item.mean, item.sd, item.low ?? null, item.high ?? null, 'mfg', item.mean, item.sd,
        appendMeanSdHistory(level.mean_sd_history_json, {
          mean: level.mean, sd: level.sd, low: level.low, high: level.high,
          qcLotId: level.qc_lot_id || '', lot: fromLot.lot_no,
          effectiveFrom: level.mean_sd_effective_from || fromLot.opened || '',
          // Lô cũ còn chạy chính tới ngày duyệt, không dừng ở ngày bắt đầu chạy song song.
          effectiveTo: today, source: level.applied,
        }, at),
        rangeStartForLot(level.mean_sd_history_json, toLot, item, toLot.opened || startDate || today, startDate || today), level.id);
    db.prepare('DELETE FROM planned_targets WHERE test_id=? AND level=? AND qc_lot_id=?')
      .run(item.testId, item.level, toLotId);
  }
  // Xét nghiệm của Panel khác có thể còn dùng lô cũ: giữ lô trong nhóm đang chạy.
  const retired = !db.prepare('SELECT 1 FROM test_levels WHERE qc_lot_id=? LIMIT 1').get(fromLotId);
  if (retired) db.prepare('UPDATE qc_lots SET depleted=1 WHERE id=?').run(fromLotId);
  if (!fromLot.group_id) return { retired };
  const group = db.prepare('SELECT * FROM lot_groups WHERE id=?').get(fromLot.group_id) as
    { id: string; name: string; manufacturer: string; material: string; catalog: string } | undefined;
  if (!group) return { retired };
  const autoName = (lots: readonly { lot_no: string }[]) => lots.map(lot => lot.lot_no).join('/');
  const rows = db.prepare('SELECT id, lot_no FROM qc_lots WHERE group_id=?').all(group.id) as { id: string; lot_no: string }[];
  // Tên tự sinh sau một lần chuyển lô xếp theo vị trí lô cũ, khác thứ tự tạo lô.
  const order = group.name.split('/');
  const members = group.name === autoName(rows) ? rows : [...rows].sort((a, b) => order.indexOf(a.lot_no) - order.indexOf(b.lot_no));
  const autoNamed = !group.name || group.name === autoName(members);
  db.prepare('UPDATE qc_lots SET group_id=? WHERE id=?').run(group.id, toLotId);
  if (retired) {
    // Các lô đã thay cho lô cũ ở lần duyệt của Panel khác không phải thành viên của nhóm cũ.
    const successors = new Set((db.prepare("SELECT to_lot_id AS id FROM lot_transitions WHERE from_lot_id=? AND status='accepted'")
      .all(fromLotId) as { id: string }[]).map(row => row.id));
    const old = members.filter(lot => !successors.has(lot.id));
    const archivedId = cleanId(uid());
    db.prepare(`INSERT INTO lot_groups(id,name,manufacturer,material,catalog,note,active,status,stopped_at,archived_lot_ids_json)
      VALUES (?,?,?,?,?,?,0,'stopped',?,?)`)
      .run(archivedId, autoNamed ? autoName(old) : group.name, group.manufacturer, group.material, group.catalog,
        `Đã dùng khi chuyển tiếp lô ${fromLot.lot_no} sang ${toLot.lot_no}`, at, JSON.stringify(old.map(lot => lot.id)));
    db.prepare('UPDATE qc_lots SET group_id=? WHERE id=?').run(archivedId, fromLotId);
  }
  if (autoNamed) {
    // Lô mới đứng ở chỗ lô cũ. Khi lô cũ còn được dùng thì tên có cả hai lô.
    const others = members.filter(lot => lot.id !== toLotId);
    const newName = autoName(others.flatMap(lot => lot.id !== fromLotId ? [lot] : retired ? [toLot] : [fromLot, toLot]));
    if (newName !== group.name) db.prepare('UPDATE lot_groups SET name=? WHERE id=?').run(newName, group.id);
  }
  return { retired };
}
