import type { VoidedQcPointView } from '../../shared/qc-api';

type LevelLot = Pick<VoidedQcPointView, 'level' | 'lot'>;
const levelLotKey = ({ level, lot }: LevelLot) => `${level}:${lot || '—'}`;

/** Tra điểm huỷ theo đúng mức và lô của từng cột, kể cả khi đang xem lô cũ. */
export function indexVoidedPoints<T extends LevelLot>(points: readonly T[]) {
  const byLot = new Map<string, T[]>();
  for (const point of points) {
    const key = levelLotKey(point);
    const group = byLot.get(key);
    if (group) group.push(point);
    else byLot.set(key, [point]);
  }
  return (column: LevelLot) => byLot.get(levelLotKey(column)) ?? [];
}

/** Lấy mức gây loại từ kết quả của chính lần chạy đang xem. */
export function runExclusionLabel(levels: readonly number[] = []) {
  return levels.length ? `Bị loại ở ${levels.map(level => `Mức ${level}`).join(', ')}` : 'Bị loại ở mức khác';
}
