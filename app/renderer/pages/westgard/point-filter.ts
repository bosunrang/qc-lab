// Chỉ lọc và phân trang khi hiển thị. Thống kê, Excel và PDF vẫn dùng đủ điểm trong khoảng.
import type { LevelAnalysis } from '../../../shared/qc-api';

type Point = LevelAnalysis['points'][number];
// Lần chạy chỉ còn điểm đã huỷ hiện trong “Tất cả”, không có kết luận để lọc theo luật.
export type PointRun = Pick<Point, 'date' | 'runId' | 'runContext'> &
  Partial<Pick<Point, 'verdict' | 'runRejected' | 'cusumSignal'>>;

export type PointFilter = 'warn' | 'rej' | 'all';

export const POINT_FILTERS: readonly { key: PointFilter; label: string }[] = [
  { key: 'warn', label: 'Cảnh báo' },
  { key: 'rej', label: 'Loại bỏ' },
  { key: 'all', label: 'Tất cả' },
];

export const POINT_PAGE_SIZE = 25;

/** Điểm thuộc lần chạy bị loại: tự nó Loại bỏ, hoặc mức khác cùng lần chạy
 * vi phạm (điểm không vào thống kê). */
const isRejected = (point: PointRun) => point.verdict === 'rej' || !!point.runRejected;
/** Cảnh báo không làm loại lần chạy, kể cả tín hiệu xu hướng CUSUM. */
const isWarning = (point: PointRun) => !isRejected(point) && (point.verdict === 'warn' || !!point.cusumSignal);

export function matchesFilter(point: PointRun, filter: PointFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'rej') return isRejected(point);
  return isWarning(point);
}

export function filterCounts(points: readonly PointRun[]): Record<PointFilter, number> {
  const counts: Record<PointFilter, number> = { warn: 0, rej: 0, all: points.length };
  for (const point of points) {
    if (isRejected(point)) counts.rej++;
    else if (isWarning(point)) counts.warn++;
  }
  return counts;
}

/** Lọc và chia trang theo lần chạy, mới nhất trước. */
export function pointRows(points: readonly PointRun[], filter: PointFilter, page: number, pageSize = POINT_PAGE_SIZE) {
  const matched = points.filter(point => matchesFilter(point, filter)).reverse();
  const pageCount = Math.max(1, Math.ceil(matched.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  return { rows: matched.slice((current - 1) * pageSize, current * pageSize), total: matched.length, page: current, pageCount };
}
