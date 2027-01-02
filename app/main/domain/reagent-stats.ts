import { decimalParts, decimalSum, type DecimalInput } from './decimal-sum';

// Tách ngưỡng hiển thị thống kê và ngưỡng đủ cỡ mẫu để sàng lọc.
export const RC_MIN_PAIRS = 5;
export const RC_SCREENING_PAIRS = 20;

export function reagentMax(values: readonly number[]): number | undefined {
  return values.reduce((max, value) => (value > max ? value : max), values[0]);
}
export function reagentMin(values: readonly number[]): number | undefined {
  return values.reduce((min, value) => (value < min ? value : min), values[0]);
}
// Cộng các số ở cùng thang thập phân. So ngưỡng bằng tích chéo trước khi
// đổi sang số thực để đảo thứ tự các cặp không thể làm đổi kết luận.
function relativeBias(oldValues: readonly DecimalInput[], newValues: readonly DecimalInput[], limit: number) {
  const x = decimalSum(oldValues), y = decimalSum(newValues);
  const power = Math.min(x.power, y.power);
  const left = x.integer * 10n ** BigInt(x.power - power);
  const right = y.integer * 10n ** BigInt(y.power - power);
  const base = left < 0n ? -left : left;
  const lower = right < left;
  if (base === 0n) return { bias: null, passBias: false, lower };
  const change = (left > right ? left - right : right - left) * 100n;
  const threshold = decimalParts(limit);
  const passBias = change * 10n ** BigInt(Math.max(0, -threshold.power))
    < base * threshold.integer * 10n ** BigInt(Math.max(0, threshold.power));
  // Tránh tràn khi trong cùng một dãy có hai thang đo rất xa nhau.
  const scale = Math.max(0, change.toString().length - 300, base.toString().length - 300);
  const bias = Number(change + 'e-' + scale) / Number(base + 'e-' + scale);
  return Number.isFinite(bias) ? { bias, passBias, lower } : { bias: null, passBias: false, lower };
}

// Bias gộp có thể bằng 0 khi lô mới lệch ngược chiều ở hai đầu nồng độ. Chia
// các cặp theo hạng nồng độ lô cũ. Các mẫu cùng nồng độ luôn ở chung một vùng,
// nên thứ tự nhập không làm đổi kết quả.
function zoneBiases(o: readonly number[], oldRaw: readonly DecimalInput[], newRaw: readonly DecimalInput[], limit: number) {
  const order = o.map((_, i) => i).sort((a, b) => o[a] - o[b]), count = order.length;
  const groups: number[][] = [[], [], []];
  for (let start = 0, end = 0; start < count; start = end) {
    while (end < count && o[order[end]] === o[order[start]]) end++;
    groups[Math.floor(3 * (start + end) / (2 * count))].push(...order.slice(start, end));
  }
  return groups.flatMap((group, i) => {
    if (!group.length) return [];
    const { bias, passBias, lower } = relativeBias(group.map(k => oldRaw[k]), group.map(k => newRaw[k]), limit);
    return [{
      zone: (['low', 'mid', 'high'] as const)[i], N: group.length, from: o[group[0]], to: o[group[group.length - 1]],
      bias: bias && lower ? -bias : bias, passBias,
    }];
  });
}

export function reagentMean(values: readonly number[]): number {
  if (values.some(v => !Number.isFinite(v))) return NaN;
  if (values.every(v => v === values[0])) return values[0] ?? NaN;
  const { integer, power } = decimalSum(values);
  return Number(integer + 'e' + power) / values.length;
}
export function reagentVariance(values: readonly number[]): number {
  const mean = reagentMean(values);
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
}
export function reagentOls(x: readonly number[], y: readonly number[]) {
  const meanX = reagentMean(x), meanY = reagentMean(y);
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < x.length; i++) {
    const dx = x[i] - meanX, dy = y[i] - meanY;
    xy += dx * dy;
    xx += dx * dx;
    yy += dy * dy;
  }
  const b = xx > 0 && Number.isFinite(xy / xx) ? xy / xx : null;
  const a = b === null ? null : meanY - b * meanX;
  const correlation = xy / Math.sqrt(xx) / Math.sqrt(yy);
  const r = Number.isFinite(correlation) ? Math.max(-1, Math.min(1, correlation)) : null;
  const squared = xy ** 2 / (xx * yy);
  const r2 = r === null ? null : Math.min(1, Number.isFinite(squared) ? squared : r * r);
  return { a, b, r, r2 };
}
export function reagentPearson(x: readonly number[], y: readonly number[]) {
  return reagentOls(x, y).r;
}
export function reagentMedian(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right), count = sorted.length;
  return count % 2 ? sorted[(count - 1) / 2] : (sorted[count / 2 - 1] + sorted[count / 2]) / 2;
}
export function reagentPassingBablok(x: readonly number[], y: readonly number[]) {
  const slopes: number[] = [], count = x.length;
  // Theo Passing và Bablok (1983): chỉ bỏ cặp trùng cả x lẫn y và cặp có độ dốc
  // −1. Cặp cùng x khác y có độ dốc ±vô cực, vẫn giữ chỗ trong dãy xếp hạng.
  // Độ dốc bằng −1 khi hai tổng x+y bằng nhau. So sánh ở cùng thang
  // thập phân trước phép chia để không sinh đường giả cho 0,8 và 2,6.
  if (x.length !== y.length || x.some(v => !Number.isFinite(v)) || y.some(v => !Number.isFinite(v))) return null;
  const sums = x.map((value, i) => decimalSum([value, y[i]]));
  const power = sums.reduce((min, sum) => Math.min(min, sum.power), 0);
  const scaled = sums.map(sum => sum.integer * 10n ** BigInt(sum.power - power));
  let k = 0;
  for (let left = 0; left < count; left++) {
    for (let right = left + 1; right < count; right++) {
      const dx = x[right] - x[left], dy = y[right] - y[left];
      if (scaled[right] === scaled[left]) continue;
      if (dx === 0 ? dy < 0 : (scaled[right] < scaled[left]) === (dx > 0)) k++;
      slopes.push(dy / dx);
    }
  }
  if (!slopes.length) return null;
  slopes.sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
  const countSlopes = slopes.length;
  if (Math.floor(countSlopes / 2) + k >= countSlopes) return null;
  const b = countSlopes % 2
    ? slopes[(countSlopes + 1) / 2 - 1 + k]
    : (slopes[countSlopes / 2 - 1 + k] + slopes[countSlopes / 2 + k]) / 2;
  const a = reagentMedian(x.map((value, index) => y[index] - b * value));
  return Number.isFinite(a) && Number.isFinite(b) ? { a, b } : null;
}

export function reagentLogGamma(value: number): number {
  const coefficients = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = value, x = value + 5.5;
  x -= (value + 0.5) * Math.log(x);
  let sum = 1.000000000190015;
  for (let index = 0; index < 6; index++) { y++; sum += coefficients[index] / y; }
  return -x + Math.log((2.5066282746310005 * sum) / value);
}
export function reagentBetaContinuedFraction(a: number, b: number, x: number): number {
  const maxIterations = 200, epsilon = 3e-12, floor = 1e-300;
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < floor) d = floor;
  d = 1 / d;
  let h = d;
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const twice = 2 * iteration;
    let aa = (iteration * (b - iteration) * x) / ((qam + twice) * (a + twice));
    d = 1 + aa * d; if (Math.abs(d) < floor) d = floor;
    c = 1 + aa / c; if (Math.abs(c) < floor) c = floor;
    d = 1 / d; h *= d * c;
    aa = (-(a + iteration) * (qab + iteration) * x) / ((a + twice) * (qap + twice));
    d = 1 + aa * d; if (Math.abs(d) < floor) d = floor;
    c = 1 + aa / c; if (Math.abs(c) < floor) c = floor;
    d = 1 / d;
    const delta = d * c; h *= delta;
    if (Math.abs(delta - 1) < epsilon) break;
  }
  return h;
}
export function reagentRegularizedBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const factor = Math.exp(reagentLogGamma(a + b) - reagentLogGamma(a) - reagentLogGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2)
    ? (factor * reagentBetaContinuedFraction(a, b, x)) / a
    : 1 - (factor * reagentBetaContinuedFraction(b, a, 1 - x)) / b;
}
export function reagentTwoSidedPValue(t: number, degreesOfFreedom: number): number {
  return reagentRegularizedBeta(degreesOfFreedom / 2, 0.5, degreesOfFreedom / (degreesOfFreedom + t * t));
}
export function reagentTCritical(degreesOfFreedom: number, alpha: number): number | null {
  if (!(alpha > 0 && alpha < 1 && degreesOfFreedom > 0)) return null;
  let low = 0, high = 1;
  while (reagentTwoSidedPValue(high, degreesOfFreedom) > alpha) {
    low = high;
    high *= 2;
    if (!Number.isFinite(high)) return null;
  }
  for (let iteration = 0; iteration < 200; iteration++) {
    const middle = (low + high) / 2;
    if (reagentTwoSidedPValue(middle, degreesOfFreedom) > alpha) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

function collectPairs(rows: ReagentComparisonDataset['rows']) {
  const oldRaw: DecimalInput[] = [], newRaw: DecimalInput[] = [];
  const o: number[] = [], n: number[] = [];
  (rows || []).forEach(row => {
    const oldValue = reagentFiniteCell(row?.[0]), newValue = reagentFiniteCell(row?.[1]);
    if (!row || oldValue == null || newValue == null) return;
    o.push(oldValue);
    n.push(newValue);
    // Giữ chuỗi số đã nhập đến lúc so ngưỡng. Đổi sang số thực rồi
    // chuyển lại thành chữ có thể mất chữ số cuối khi có nhiều chữ số.
    oldRaw.push(typeof row[0] === 'string' ? row[0] : oldValue);
    newRaw.push(typeof row[1] === 'string' ? row[1] : newValue);
  });
  return { o, n, oldRaw, newRaw };
}

export function reagentValidPairs(rows: ReagentComparisonDataset['rows']) {
  const { o, n } = collectPairs(rows);
  return { o, n };
}

/** Chỉ nhận một số hoàn chỉnh, hữu hạn. `parseFloat('12abc')` và
 * `parseFloat('Infinity')` từng biến dữ liệu lỗi thành cặp hợp lệ, làm sai
 * n, Bias và quyết định sàng lọc khi dữ liệu đến từ IPC/import thay vì ô số. */
export function reagentFiniteCell(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())) return null;
  const number = Number(value);
  if (number === 0 && /[1-9]/.test(value.split(/[eE]/)[0])) return null;
  return Number.isFinite(number) ? number : null;
}

export type ReagentComparisonDataset = {
  rows?: readonly (readonly unknown[] | null | undefined)[] | null;
  test?: { biasTarget?: unknown; alpha?: unknown; coverageConfirmed?: unknown } | null;
};

export function calculateReagentComparison(dataset: ReagentComparisonDataset | null | undefined, minimumPairs: number = RC_MIN_PAIRS) {
  const { o, n, oldRaw, newRaw } = collectPairs(dataset?.rows);
  if (o.length < minimumPairs) return null;
  const test = dataset?.test || {};
  const N = o.length, df = N - 1, d = o.map((value, index) => value - n[index]);
  const mO = reagentMean(o), mN = reagentMean(n), vO = reagentVariance(o), vN = reagentVariance(n);
  const md = reagentMean(d), sdd = Math.sqrt(reagentVariance(d));
  if (![mO, mN, vO, vN, md, sdd].every(Number.isFinite)) return null;
  const dRange = reagentMax(d)! - reagentMin(d)!;
  const degenerate = dRange <= 8 * Number.EPSILON * Math.max(Math.abs(mO), Math.abs(mN), Math.abs(md));
  const t = md / (sdd / Math.sqrt(N));
  const tStat = degenerate || !Number.isFinite(t) ? null : t;
  const fit = reagentOls(o, n), r = fit.r;
  const requestedAlpha = Number(test.alpha);
  // Cũng bảo vệ dữ liệu cũ/import trực tiếp chưa đi qua metadata validation.
  const alpha = Number.isFinite(requestedAlpha) && requestedAlpha > 0 && requestedAlpha < 0.5 ? requestedAlpha : 0.05;
  const p2 = tStat === null ? null : reagentTwoSidedPValue(tStat, df);
  const target = Number(test.biasTarget);
  const biasT = Number.isFinite(target) && target > 0 ? target : 6;
  const { bias, passBias } = relativeBias(oldRaw, newRaw, biasT);
  const coverage = test.coverageConfirmed === true, enoughN = N >= RC_SCREENING_PAIRS;
  const pb = reagentPassingBablok(o, n);
  const loaLower = md - 1.96 * sdd, loaUpper = md + 1.96 * sdd;
  const relPairs = o
    .map((value, index) => { const midpoint = (value + n[index]) / 2; return midpoint !== 0 ? Math.abs((value - n[index]) / midpoint) : null; })
    .filter((value): value is number => value != null && Number.isFinite(value));
  const meanRelative = reagentMean(relPairs) * 100;
  const mard = Number.isFinite(meanRelative) ? meanRelative : null;
  const passP = p2 !== null && p2 > alpha;
  const passR2 = fit.r2 !== null && fit.r2 >= 0.95;
  const passSlope = fit.b !== null && fit.b >= 0.9 && fit.b <= 1.1;
  const passScreen = enoughN && coverage && passBias;
  const zones = enoughN ? zoneBiases(o, oldRaw, newRaw, biasT) : [];
  // Không đổi kết luận sàng lọc, chỉ đòi xem xét trước khi dùng làm căn cứ đổi lô.
  const needsReview = passScreen && zones.some(zone => !zone.passBias);
  const level: 'ok' | 'mid' | 'no' = bias === null ? 'mid' : !passBias ? 'no' : passScreen ? 'ok' : 'mid';
  return {
    o, n, N, df, d, mO, mN, vO, vN, md, sdd, tStat, r, alpha, p2, p1: p2 === null ? null : p2 / 2,
    tc2: reagentTCritical(df, alpha), tc1: reagentTCritical(df, 2 * alpha),
    bias, biasT, fit, pb, loaLower, loaUpper, mard, passP, passBias, passR2, passSlope, coverage, enoughN, passScreen, level, zones, needsReview,
  };
}
export type ReagentComparisonResult = ReturnType<typeof calculateReagentComparison>;


