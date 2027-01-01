// Chỉ lọc và phân trang khi hiển thị. Thống kê, Excel và PDF vẫn dùng đủ điểm trong khoảng.
import type { LevelAnalysis } from '../../../shared/qc-api';

type Point = LevelAnalysis['points'][number];

export type PointFilter = 'warn' | 'rej' | 'all';

export const POINT_FILTERS: readonly { key: PointFilter; label: string }[] = [
  { key: 'warn', label: 'Cảnh báo' },
  { key: 'rej', label: 'Loại bỏ' },
  { key: 'all', label: 'Tất cả' },
];

export const POINT_PAGE_SIZE = 25;

/** Điểm thuộc lần chạy bị loại: tự nó Loại bỏ, hoặc mức khác cùng lần chạy
 * vi phạm (điểm không vào thống kê). */
const isRejected = (point: Point) => point.verdict === 'rej' || !!point.runRejected;
/** Cảnh báo không làm loại lần chạy, kể cả tín hiệu xu hướng CUSUM. */
const isWarning = (point: Point) => !isRejected(point) && (point.verdict === 'warn' || !!point.cusumSignal);

export function matchesFilter(point: Point, filter: PointFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'rej') return isRejected(point);
  return isWarning(point);
}

export function filterCounts(points: readonly Point[]): Record<PointFilter, number> {
  const counts: Record<PointFilter, number> = { warn: 0, rej: 0, all: points.length };
  for (const point of points) {
    if (isRejected(point)) counts.rej++;
    else if (isWarning(point)) counts.warn++;
  }
  return counts;
}

/** Lọc và chia trang theo lần chạy, mới nhất trước. */
export function pointRows(points: readonly Point[], filter: PointFilter, page: number, pageSize = POINT_PAGE_SIZE) {
  const matched = points.filter(point => matchesFilter(point, filter)).reverse();
  const pageCount = Math.max(1, Math.ceil(matched.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  return { rows: matched.slice((current - 1) * pageSize, current * pageSize), total: matched.length, page: current, pageCount };
}
