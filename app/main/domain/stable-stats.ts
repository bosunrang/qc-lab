/** Tính trên độ lệch so với điểm đầu để chuỗi hằng luôn có SD bằng 0. */
export function sampleMoments(values: readonly number[]): { mean: number; sd: number | null } {
  const n = values.length;
  if (n === 0) return { mean: 0, sd: null };
  const origin = values[0]!;
  let sum = 0;
  for (const value of values) sum += value - origin;
  const center = sum / n;
  const mean = origin + center;
  if (n < 2) return { mean, sd: null };
  let squares = 0;
  for (const value of values) squares += ((value - origin) - center) ** 2;
  return { mean, sd: Math.sqrt(squares / (n - 1)) };
}
