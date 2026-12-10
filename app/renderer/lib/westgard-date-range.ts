import type { displayedWestgardBlocks } from './westgard-view';

export type WestgardDateRange = { from: string; to: string };
export const WESTGARD_DAY_PRESETS = [7, 14, 30, 60, 90] as const;
export type WestgardDatePreset = typeof WESTGARD_DAY_PRESETS[number];

/** Tính theo ngày địa phương đã nhận từ màn hình; UTC chỉ dùng làm phép toán lịch. */
export function westgardDateRange(preset: WestgardDatePreset, today: string): WestgardDateRange {
  const [year, month, day] = today.split('-').map(Number);
  const dateAt = (m: number, d: number) => new Date(Date.UTC(year, m - 1, d)).toISOString().slice(0, 10);
  return { from: dateAt(month, day - preset + 1), to: today };
}

export function invalidWestgardRange(range: WestgardDateRange): boolean {
  return Boolean(range.from && range.to && range.from > range.to);
}

/** Chỉ chọn lại điểm đã đánh giá; giữ nguyên đối tượng, kết luận và bằng chứng từ main. */
export function filterWestgardPoints<T extends { date: string }>(points: readonly T[], range: WestgardDateRange): T[] {
  if (invalidWestgardRange(range)) return [];
  return points.filter((point) => (!range.from || point.date >= range.from) && (!range.to || point.date <= range.to));
}

export function filterWestgardBlocks(blocks: ReturnType<typeof displayedWestgardBlocks>, range: WestgardDateRange) {
  return blocks.map((block) => !block.analysis ? block : {
    ...block, analysis: { ...block.analysis, points: filterWestgardPoints(block.analysis.points, range) },
  });
}

export function westgardRangeText(range: WestgardDateRange): string {
  const format = (date: string) => date.split('-').reverse().join('/');
  if (!range.from && !range.to) return 'Toàn bộ lô';
  if (!range.from) return 'Đến ngày ' + format(range.to);
  if (!range.to) return 'Từ ngày ' + format(range.from);
  return format(range.from) + ' – ' + format(range.to);
}
