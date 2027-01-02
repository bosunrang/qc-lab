// Trục đợt của biểu đồ chuỗi: đợt của chương trình mà xét nghiệm chưa có kết quả
// vẫn giữ một vị trí trống, để đường nối không chạy qua đợt thiếu.
import type { EqaRoundRow, EqaSeriesView } from '../../../shared/qc-api';

type Point = EqaSeriesView['points'][number];
type Round = Pick<EqaRoundRow, 'id' | 'program_id' | 'year' | 'round_no' | 'round' | 'status'>;
export interface EqaSeriesSlot { point?: Point; round_id: string; round: string; year: number }

/** `points` đã xếp theo đợt rồi mẫu. Chỉ chèn giữa đợt đầu và đợt cuối đang xem. */
export function eqaSeriesSlots(points: readonly Point[], rounds: readonly Round[]): EqaSeriesSlot[] {
  if (!points.length) return [];
  const slots: EqaSeriesSlot[] = points.map(point => ({ point, round_id: point.round_id, round: point.round, year: point.year }));
  const program = points[0]?.program_id, byId = new Map(rounds.map(r => [r.id, r]));
  if (points.some(p => p.program_id !== program || !byId.has(p.round_id))) return slots;
  const order = (a: Round, b: Round) => a.year - b.year || a.round_no - b.round_no;
  const present = new Set(points.map(p => p.round_id));
  const missing = rounds.filter(r => r.status === 'open' && r.program_id === program && !present.has(r.id)).sort(order);
  if (!missing.length) return slots;
  const out: EqaSeriesSlot[] = [];
  let next = 0;
  for (const slot of slots) {
    const current = byId.get(slot.round_id)!;
    while (next < missing.length && order(missing[next], current) < 0) {
      const { id, round, year } = missing[next++];
      if (out.length) out.push({ round_id: id, round, year });
    }
    out.push(slot);
  }
  return out;
}
