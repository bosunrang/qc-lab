import type { MethodCalculation, MethodLevelPlan, MethodLevelResult, MethodPlan, MethodPrecision, MethodRun } from '../../shared/qc-api';

export const EP15_VERSION = 'EP15-A3 · QC Lab 1.0';
export const EP15_TEMPLATE = 'QC-EP15 v1.0';
export const EP15_RUNS = 5;
export const EP15_REPS = 5;
export const EP15_LEVELS = [0, 1] as const;

export function parseEp15Number(value: string): number {
  const trimmed = value.trim();
  return /^\d+(?:[.,]\d+)?$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : NaN;
}

export function blankEp15Runs(): MethodRun[] {
  return Array.from({ length: EP15_RUNS }, () => ({
    date: '', qc: '', note: '', values: [Array<string>(EP15_REPS).fill(''), Array<string>(EP15_REPS).fill('')],
  }));
}

export function blankEp15Plan(principle = '', reagent = ''): MethodPlan {
  const level = (): MethodLevelPlan => ({
    material: '', lot: '', supplier: '', sampleCode: '', claimKind: 'sd', repeatClaim: '', labClaim: '',
    precisionSource: '', target: '', targetSource: '', uncertaintyKind: 'standard', uncertainty: '', coverage: '',
    biasKind: 'absolute', biasLimit: '', biasSource: '',
  });
  return {
    scope: '', specimen: '', principle, reagent, reagentLot: '', calibration: '', ifu: '', sop: '',
    plannedDate: '', statisticalException: false, approvePlan: false, independentReviewer: false, levels: [level(), level()],
  };
}

export function validEp15Run(run: MethodRun): boolean {
  return !!run.date && run.qc === 'pass' && run.values.every((level) =>
    level.length === EP15_REPS && level.every((cell) => {
      const number = parseEp15Number(cell);
      return number > 0 && number <= 1e6;
    }));
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const square = (value: number) => value * value;

// Xấp xỉ Lanczos dùng cho các phân phối liên tục bên dưới.
function logGamma(value: number): number {
  const coefficients = [
    676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406,
    12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7,
  ];
  const z = value - 1;
  const sum = coefficients.reduce((total, coefficient, index) => total + coefficient / (z + index + 1), 0.9999999999998099);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

function gammaP(a: number, x: number): number {
  if (x === 0) return 0;
  const scale = Math.exp(a * Math.log(x) - x - logGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let i = 1; i <= 200; i++) {
      term *= x / (a + i);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-14) break;
    }
    return scale * sum;
  }
  let b = x + 1 - a;
  let c = 1e30;
  let d = 1 / b;
  let fraction = d;
  for (let i = 1; i <= 200; i++) {
    const numerator = -i * (i - a);
    b += 2;
    d = 1 / nonzero(b + numerator * d);
    c = nonzero(b + numerator / c);
    const delta = d * c;
    fraction *= delta;
    if (Math.abs(delta - 1) < 1e-14) break;
  }
  return 1 - scale * fraction;
}

function nonzero(value: number): number {
  return Math.abs(value) < 1e-30 ? (value < 0 ? -1e-30 : 1e-30) : value;
}

function betaFraction(a: number, b: number, x: number): number {
  let c = 1;
  let d = 1 / nonzero(1 - (a + b) * x / (a + 1));
  let result = d;
  for (let i = 1; i <= 200; i++) {
    const twice = 2 * i;
    const even = i * (b - i) * x / ((a + twice - 1) * (a + twice));
    d = 1 / nonzero(1 + even * d);
    c = nonzero(1 + even / c);
    result *= d * c;
    const odd = -(a + i) * (a + b + i) * x / ((a + twice) * (a + twice + 1));
    d = 1 / nonzero(1 + odd * d);
    c = nonzero(1 + odd / c);
    const delta = d * c;
    result *= delta;
    if (Math.abs(delta - 1) < 1e-14) break;
  }
  return result;
}

function betaI(a: number, b: number, x: number): number {
  const scale = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  return x < (a + 1) / (a + b + 2)
    ? scale * betaFraction(a, b, x) / a
    : 1 - scale * betaFraction(b, a, 1 - x) / b;
}

function positiveQuantile(cdf: (x: number) => number, probability: number, upper: number): number {
  let lower = 0;
  for (let i = 0; i < 55; i++) {
    const mid = (lower + upper) / 2;
    if (cdf(mid) < probability) lower = mid;
    else upper = mid;
  }
  return (lower + upper) / 2;
}

export const ep15ChiSquare = (p: number, df: number) => positiveQuantile((x) => gammaP(df / 2, x / 2), p, df * 10);
export function ep15Student(p: number, df: number): number {
  if (!Number.isFinite(df) || df > 1e6) {
    return positiveQuantile((x) => 0.5 + 0.5 * gammaP(0.5, square(x) / 2), p, 16);
  }
  return positiveQuantile((x) => 1 - 0.5 * betaI(df / 2, 0.5, df / (df + square(x))), p, 16);
}

function precision(observed: number, claim: number, df: number): MethodPrecision {
  const uvl = claim * Math.sqrt(ep15ChiSquare(0.975, df) / df);
  return { observed, claim, uvl, df, decision: observed <= claim ? 'claim' : observed <= uvl ? 'uvl' : 'fail' };
}

// EP15-A3, phụ lục B4. Bậc tự do trong phòng dùng thành phần phương sai theo tuyên bố.
function labDf(repeatClaim: number, labClaim: number): number {
  const withinFraction = square(repeatClaim / labClaim);
  const betweenTerm = 1 - 0.8 * withinFraction;
  const withinTerm = 0.8 * withinFraction;
  return 1 / (square(betweenTerm) / 4 + square(withinTerm) / 20);
}

function levelResult(plan: MethodLevelPlan, runs: MethodRun[], index: 0 | 1, allowException: boolean): MethodLevelResult {
  const values = runs.map((run) => run.values[index].map(parseEp15Number));
  const runMeans = values.map(mean);
  const grandMean = mean(runMeans);
  const ssWithin = values.reduce((sum, run, day) => sum + run.reduce((within, value) => within + square(value - runMeans[day]), 0), 0);
  const ssBetween = 5 * runMeans.reduce((sum, value) => sum + square(value - grandMean), 0);
  const msWithin = ssWithin / 20;
  const msBetween = ssBetween / 4;
  const truncatedBetween = msBetween < msWithin;
  const betweenVariance = Math.max(0, (msBetween - msWithin) / 5);
  const sdRepeat = Math.sqrt(msWithin);
  const sdLab = Math.sqrt(msWithin + betweenVariance);
  const cvRepeat = 100 * sdRepeat / grandMean;
  const cvLab = 100 * sdLab / grandMean;
  const repeatClaim = parseEp15Number(plan.repeatClaim);
  const labClaim = parseEp15Number(plan.labClaim);
  const repeat = precision(plan.claimKind === 'cv' ? cvRepeat : sdRepeat, repeatClaim, 20);
  const lab = precision(plan.claimKind === 'cv' ? cvLab : sdLab, labClaim, labDf(repeatClaim, labClaim));
  const target = parseEp15Number(plan.target);
  const bias = grandMean - target;
  const biasPercent = 100 * bias / target;
  const limit = parseEp15Number(plan.biasLimit);
  const biasLimit = plan.biasKind === 'percent' ? target * (limit / 100) : limit;
  const biasWithinLimit = Math.abs(bias) <= biasLimit;
  // Phương trình 8 và 11 đã đính chính. Bất định được tính theo đơn vị gốc.
  const meanVariance = betweenVariance / 5 + msWithin / 25;
  const seMean = Math.sqrt(meanVariance);
  const seTarget = parseEp15Number(plan.uncertainty) / (plan.uncertaintyKind === 'expanded' ? parseEp15Number(plan.coverage) : 1);
  const combinedVariance = meanVariance + square(seTarget);
  const df = meanVariance > 0 ? 4 * square(combinedVariance / meanVariance) : Infinity;
  const halfWidth = ep15Student(0.9875, df) * Math.sqrt(combinedVariance);
  const biasInterval = plan.uncertaintyKind === 'unsupported' ? null : {
    lower: target - halfWidth, upper: target + halfWidth, halfWidth, seMean, seTarget,
    df: Number.isFinite(df) ? df : null, detected: Math.abs(bias) > halfWidth, sensitive: halfWidth <= biasLimit,
  };
  const n = 25;
  const sampleSd = Math.sqrt((ssWithin + ssBetween) / (n - 1));
  // Cờ Grubbs 99% cho 25 phép đo. Giữ nguyên toàn bộ số đo để xem xét theo SOP.
  const t = ep15Student(1 - 0.01 / (2 * n), n - 2);
  const grubbs = ((n - 1) / Math.sqrt(n)) * Math.sqrt(square(t) / (n - 2 + square(t)));
  const flaggedRuns = values.flatMap((run, day) =>
    run.some((value) => Math.abs(value - grandMean) > grubbs * sampleSd) ? [day + 1] : []);
  const needsRationale = Boolean(biasInterval?.detected && biasWithinLimit && biasInterval.sensitive && allowException);
  let decision: MethodLevelResult['decision'] = 'pass';
  if (flaggedRuns.length || sdRepeat === 0) decision = 'inconclusive';
  else if (repeat.decision === 'fail' || lab.decision === 'fail' || !biasWithinLimit) decision = 'fail';
  else if (!biasInterval?.sensitive || (biasInterval.detected && !allowException)) decision = 'inconclusive';
  return {
    level: index + 1, n, mean: grandMean, runMeans, ssWithin, ssBetween, msWithin, msBetween,
    betweenVariance, truncatedBetween, sdRepeat, sdLab, cvRepeat, cvLab, repeat, lab, bias, biasPercent,
    biasLimit, biasWithinLimit, biasInterval, flaggedRuns, decision, needsRationale,
  };
}

export function calculateEp15(plan: MethodPlan, runs: MethodRun[], frozen: boolean): MethodCalculation {
  const validRuns = new Set(runs.filter(validEp15Run).map((run) => run.date)).size;
  const issues: string[] = [];
  if (!frozen) issues.push('Chốt kế hoạch để bắt đầu đánh giá.');
  else if (runs.length !== EP15_RUNS || validRuns !== EP15_RUNS) issues.push('Cần 5 ngày khác nhau, QC đạt và 5 số đo hợp lệ cho mỗi mức mỗi ngày.');
  const levels = issues.length ? [] : EP15_LEVELS.map((index) => levelResult(plan.levels[index], runs, index, plan.statisticalException));
  for (const result of levels) {
    if (result.flaggedRuns.length) issues.push('Mức ' + result.level + ' có số đo cần xem xét ở phiên ' + result.flaggedRuns.join(', ') + '.');
    if (!result.sdRepeat) issues.push('Mức ' + result.level + ' có SD lặp lại bằng 0. Kiểm tra độ phân giải và dữ liệu gốc.');
  }
  return {
    version: EP15_VERSION, validRuns, issues, levels,
    decision: !levels.length || issues.length ? 'inconclusive'
      : levels.some((level) => level.decision === 'fail') ? 'fail'
        : levels.some((level) => level.decision === 'inconclusive') ? 'inconclusive' : 'pass',
    needsRationale: levels.some((level) => level.needsRationale),
  };
}
