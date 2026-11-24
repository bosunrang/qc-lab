import type { MethodCalculation, MethodLevelPlan, MethodLevelResult, MethodPlan, MethodPrecision, MethodRun } from '../../shared/qc-api';
import { viDate } from './local-date';

export const EP15_VERSION = 'EP15-A3 · QC Lab 1.1';
export const EP15_TEMPLATE = 'QC-EP15 v1.0';
export const EP15_RUNS = 5;
export const EP15_REPS = 5;
export const EP15_MIN_LEVELS = 2;
export const EP15_MAX_LEVELS = 3;
export const EP15_LIMIT = 1e6;

// Nhận số âm (ví dụ kiềm dư BE), dấu trừ Unicode và dấu phẩy hoặc chấm thập phân.
export function parseEp15Number(value: string): number {
  const trimmed = value.trim().replace(/^−/, '-');
  return /^-?\d+(?:[.,]\d+)?$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : NaN;
}

export function blankEp15Runs(levels = EP15_MIN_LEVELS): MethodRun[] {
  return Array.from({ length: EP15_RUNS }, () => ({
    date: '', qc: '', note: '', values: Array.from({ length: levels }, () => Array<string>(EP15_REPS).fill('')),
  }));
}

export function blankEp15Level(): MethodLevelPlan {
  return {
    material: '', lot: '', supplier: '', sampleCode: '', claimKind: 'sd', repeatClaim: '', labClaim: '',
    precisionSource: '', target: '', targetSource: '', uncertaintyKind: 'standard', uncertainty: '', coverage: '', peerCount: '',
    biasKind: 'absolute', biasLimit: '', biasSource: '',
  };
}

export function blankEp15Plan(principle = '', reagent = ''): MethodPlan {
  return {
    scope: '', specimen: '', principle, reagent, reagentLot: '', calibration: '', ifu: '', sop: '',
    plannedDate: '', statisticalException: false, approvePlan: false, independentReviewer: false,
    levels: Array.from({ length: EP15_MIN_LEVELS }, blankEp15Level),
  };
}

export function validEp15Run(run: MethodRun, levels: number): boolean {
  return !!run.date && run.qc === 'pass' && run.values.length === levels && run.values.every((level) =>
    level.length === EP15_REPS && level.every((cell) => Math.abs(parseEp15Number(cell)) <= EP15_LIMIT));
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
// Cận trên 1000 đủ cho bậc tự do nhỏ của nhóm đồng đẳng (t₀,₉₉₂,₁ ≈ 38).
export function ep15Student(p: number, df: number): number {
  if (!Number.isFinite(df) || df > 1e6) {
    return positiveQuantile((x) => 0.5 + 0.5 * gammaP(0.5, square(x) / 2), p, 16);
  }
  return positiveQuantile((x) => 1 - 0.5 * betaI(df / 2, 0.5, df / (df + square(x))), p, 1000);
}

// Hiệu chỉnh Bonferroni theo số mức L: UVL dùng phân vị 1 − 0,05/L của χ²,
// khoảng xác minh Bias dùng phân vị 1 − 0,05/(2L) của Student (EP15-A3).
const uvlProbability = (levels: number) => 1 - 0.05 / levels;
const biasProbability = (levels: number) => 1 - 0.05 / (2 * levels);

function precision(observed: number, claim: number, df: number, levels: number): MethodPrecision {
  const uvl = claim * Math.sqrt(ep15ChiSquare(uvlProbability(levels), df) / df);
  return { observed, claim, uvl, df, decision: observed <= claim ? 'claim' : observed <= uvl ? 'uvl' : 'fail' };
}

// EP15-A3, phụ lục B4. Bậc tự do trong phòng dùng thành phần phương sai theo tuyên bố.
function labDf(repeatClaim: number, labClaim: number): number {
  const withinFraction = square(repeatClaim / labClaim);
  const betweenTerm = 1 - 0.8 * withinFraction;
  const withinTerm = 0.8 * withinFraction;
  return 1 / (square(betweenTerm) / 4 + square(withinTerm) / 20);
}

// Sai số chuẩn và bậc tự do của giá trị ấn định. Vật liệu chuẩn có chứng chỉ coi
// bậc tự do vô hạn; nhóm đồng đẳng hoặc ngoại kiểm dùng SD nhóm / √n với n − 1 bậc tự do.
function targetUncertainty(plan: MethodLevelPlan): { se: number; df: number } {
  const value = parseEp15Number(plan.uncertainty);
  if (plan.uncertaintyKind === 'expanded') return { se: value / parseEp15Number(plan.coverage), df: Infinity };
  if (plan.uncertaintyKind === 'peer') {
    const count = parseEp15Number(plan.peerCount ?? '');
    return { se: value / Math.sqrt(count), df: count - 1 };
  }
  return { se: value, df: Infinity };
}

function levelResult(plan: MethodLevelPlan, runs: MethodRun[], index: number, levels: number, allowException: boolean): MethodLevelResult {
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
  // CV chỉ có nghĩa khi trung bình dương (không dùng cho pH, kiềm dư…).
  const cvRepeat = grandMean > 0 ? 100 * sdRepeat / grandMean : null;
  const cvLab = grandMean > 0 ? 100 * sdLab / grandMean : null;
  const repeatClaim = parseEp15Number(plan.repeatClaim);
  const labClaim = parseEp15Number(plan.labClaim);
  const cv = plan.claimKind === 'cv';
  const repeat = precision(cv ? cvRepeat ?? NaN : sdRepeat, repeatClaim, 20, levels);
  const lab = precision(cv ? cvLab ?? NaN : sdLab, labClaim, labDf(repeatClaim, labClaim), levels);
  const target = parseEp15Number(plan.target);
  const bias = grandMean - target;
  const biasPercent = target !== 0 ? 100 * bias / target : null;
  const limit = parseEp15Number(plan.biasLimit);
  const biasLimit = plan.biasKind === 'percent' ? Math.abs(target) * (limit / 100) : limit;
  const biasWithinLimit = Math.abs(bias) <= biasLimit;
  // Phương trình 8 và 11 đã đính chính. Bất định được tính theo đơn vị gốc.
  const meanVariance = betweenVariance / 5 + msWithin / 25;
  const seMean = Math.sqrt(meanVariance);
  const reference = targetUncertainty(plan);
  const seTarget = reference.se;
  const combinedVariance = meanVariance + square(seTarget);
  // Satterthwaite: sai số chuẩn của trung bình có 4 bậc tự do, giá trị ấn định theo nguồn.
  const dfDenominator = square(meanVariance) / 4 + (Number.isFinite(reference.df) ? square(square(seTarget)) / reference.df : 0);
  const df = dfDenominator > 0 ? square(combinedVariance) / dfDenominator : Infinity;
  const halfWidth = ep15Student(biasProbability(levels), df) * Math.sqrt(combinedVariance);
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
  // Bias vượt khoảng xác minh nhưng còn trong giới hạn chỉ đạt khi SOP cho phép và có giải trình.
  const needsRationale = Boolean(biasInterval?.detected && biasWithinLimit && allowException);
  // Khoảng xác minh rộng hơn giới hạn Bias ("chưa đủ độ nhạy") chỉ là cảnh báo:
  // theo EP15-A3, trung bình nằm trong khoảng xác minh là đã xác minh độ chệch.
  let decision: MethodLevelResult['decision'] = 'pass';
  if (flaggedRuns.length || sdRepeat === 0 || (cv && cvRepeat == null)) decision = 'inconclusive';
  else if (repeat.decision === 'fail' || lab.decision === 'fail' || !biasWithinLimit) decision = 'fail';
  else if (!biasInterval || (biasInterval.detected && !allowException)) decision = 'inconclusive';
  return {
    level: index + 1, n, mean: grandMean, runMeans, ssWithin, ssBetween, msWithin, msBetween,
    betweenVariance, truncatedBetween, sdRepeat, sdLab, cvRepeat, cvLab, repeat, lab, bias, biasPercent,
    biasLimit, biasWithinLimit, biasInterval, flaggedRuns, decision, needsRationale,
  };
}

/** `frozenOn` là ngày địa phương chốt kế hoạch (`YYYY-MM-DD`), dùng để cảnh báo phiên chạy trước khi chốt. */
export function calculateEp15(plan: MethodPlan, runs: MethodRun[], frozen: boolean, frozenOn = ''): MethodCalculation {
  const levelCount = plan.levels.length;
  const validRuns = new Set(runs.filter((run) => validEp15Run(run, levelCount)).map((run) => run.date)).size;
  const issues: string[] = [];
  if (!frozen) issues.push('Chốt kế hoạch để bắt đầu đánh giá.');
  else if (levelCount < EP15_MIN_LEVELS || levelCount > EP15_MAX_LEVELS) issues.push('Kế hoạch cần 2 hoặc 3 mức.');
  else if (runs.length !== EP15_RUNS || validRuns !== EP15_RUNS) {
    issues.push('Cần 5 ngày khác nhau, QC đạt và 5 số đo hợp lệ cho mỗi mức mỗi ngày.');
  }
  const levels = issues.length ? [] : plan.levels.map((level, index) => levelResult(level, runs, index, levelCount, plan.statisticalException));
  for (const result of levels) {
    if (result.flaggedRuns.length) issues.push('Mức ' + result.level + ' có số đo cần xem xét ở phiên ' + result.flaggedRuns.join(', ') + '.');
    if (!result.sdRepeat) issues.push('Mức ' + result.level + ' có SD lặp lại bằng 0. Kiểm tra độ phân giải và dữ liệu gốc.');
    if (plan.levels[result.level - 1].claimKind === 'cv' && result.cvRepeat == null) {
      issues.push('Mức ' + result.level + ' có trung bình không dương nên không đánh giá được theo CV.');
    }
  }
  const early = frozenOn ? runs.flatMap((run, index) => run.date && run.date < frozenOn ? [index + 1] : []) : [];
  const notices = early.length ? ['Phiên ' + early.join(', ') + ' chạy trước ngày chốt kế hoạch ' + viDate(frozenOn) + '.'] : [];
  return {
    version: EP15_VERSION, validRuns, issues, levels, notices,
    decision: !levels.length || issues.length ? 'inconclusive'
      : levels.some((level) => level.decision === 'fail') ? 'fail'
        : levels.some((level) => level.decision === 'inconclusive') ? 'inconclusive' : 'pass',
    needsRationale: levels.some((level) => level.needsRationale),
  };
}
