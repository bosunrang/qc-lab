import { decimalSum } from './decimal-sum';

/** Tính trên độ lệch so với điểm đầu để chuỗi hằng luôn có SD bằng 0. */
export function sampleMoments(values: readonly number[]): { mean: number; sd: number | null } {
  const n = values.length;
  if (n === 0) return { mean: 0, sd: null };
  const origin = values[0]!;
  let sum = 0;
  for (const value of values) sum += value - origin;
  const center = sum / n;
  let mean = origin + center;
  // Chỉ tính lại khi có khả năng triệt tiêu. Biên sai số chỉ chọn cách cộng,
  // không dùng để ép Mean về 0 hay loại Mean rất nhỏ có ý nghĩa.
  if (values.some(x => x < 0) && values.some(x => x > 0)
      && values.every(Number.isFinite)) {
    const scale = values.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    if (Math.abs(mean) <= 8 * Number.EPSILON * n * scale) {
      const { integer, power } = decimalSum(values);
      mean = Number(integer + 'e' + power) / n;
    }
  }
  if (n < 2) return { mean, sd: null };
  let squares = 0;
  for (const value of values) squares += ((value - origin) - center) ** 2;
  return { mean, sd: Math.sqrt(squares / (n - 1)) };
}
