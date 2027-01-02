// Mean/SD đã có của một mức QC cho MỘT lô cụ thể (kế hoạch kiến trúc C.1,
// tách khỏi `ipc/config-lot-handlers.ts`), và điều kiện đưa lô vào vận hành.
// Hàm thuần: chỉ đọc hàng truyền vào, không truy vấn CSDL.

import { viDate } from './local-date';

/** Lý do lô chưa thể đưa vào vận hành hôm nay, null khi dùng được. Dùng chung
 * cho kích hoạt nhóm lô, duyệt chuyển lô và gán Mean/SD để không dừng lô cũ
 * khi lô mới chưa nhập được kết quả. */
export function lotUnavailable(lot: { lot_no: string; opened: string; exp: string; depleted: number }, today: string): { code: string; message: string } | null {
  if (lot.depleted) return { code: 'depleted-lot', message: `Lô ${lot.lot_no} đã hết dùng. Hãy chọn lại lô.` };
  if (lot.opened && lot.opened > today) return { code: 'lot-not-open', message: `Lô ${lot.lot_no} mở từ ngày ${viDate(lot.opened)}, chưa dùng được hôm nay.` };
  if (lot.exp && lot.exp < today) return { code: 'lot-expired', message: `Lô ${lot.lot_no} đã hết hạn ngày ${viDate(lot.exp)}. Hãy chọn lô còn hạn.` };
  return null;
}

export interface LotTargetLevel {
  qc_lot_id?: string | null; mean: number | null; sd: number | null; low: number | null; high: number | null;
  mean_sd_history_json?: string | null;
}
export interface LotTarget {
  mean: number; sd: number; low: number | null; high: number | null;
  source?: 'lab' | 'mfg'; manufacturer?: { mean: number; sd: number } | null;
}

/** Mức đang dùng đúng lô này thì lấy Mean/SD hiện hành; nếu không, tìm NGƯỢC
 * trong lịch sử Mean/SD của mức (nhóm lô từng dùng rồi quay lại). */
export function lotTargetSnapshot(level: LotTargetLevel, lotId: string): LotTarget | null {
  const finite = (value: unknown) => value != null && Number.isFinite(Number(value));
  if (level.qc_lot_id === lotId && finite(level.mean) && finite(level.sd)) {
    return { mean: Number(level.mean), sd: Number(level.sd), low: level.low, high: level.high };
  }
  let history: { qcLotId?: string; mean?: number | null; sd?: number | null; low?: number | null; high?: number | null; source?: 'mfg' | 'lab' }[] = [];
  try { const parsed = JSON.parse(level.mean_sd_history_json || '[]'); if (Array.isArray(parsed)) history = parsed; } catch { history = []; }
  const snapshots = history.reverse().filter(entry => entry?.qcLotId === lotId && finite(entry.mean) && finite(entry.sd) && Number(entry.sd) > 0);
  const found = snapshots[0];
  if (!found) return null;
  const target = { mean: Number(found.mean), sd: Number(found.sd), low: found.low ?? null, high: found.high ?? null };
  if (found.source !== 'lab') return target;
  // Khi quay lại dải PXN, chỉ cho hoàn về mốc NSX của chính lô đó.
  const mfg = snapshots.find(entry => entry.source === 'mfg');
  return { ...target, source: 'lab', manufacturer: mfg ? { mean: Number(mfg.mean), sd: Number(mfg.sd) } : null };
}
