export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const t = 1 / (1 + p * ax);
  return sign * (1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-ax * ax));
}

export function normalCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

export function dpmoFromSigma(sigma: number): number {
  return Math.max(0, (1 - normalCdf(Number(sigma) - 1.5)) * 1e6);
}

export interface SigmaMetricResult { tea: number; bias: number; cv: number; sigma: number; dpmo: number; yieldPercent: number }

export interface SigmaQcDesign {
  /** `false` khi Sigma < 3: không có thiết kế QC nào hợp thức hoá được phương pháp. */
  capable: boolean;
  tier: '≥6' | '5–6' | '4–5' | '3–4' | '<3';
  /** Bảng nào được áp — 2 hoặc 3 mức QC. Hiện ra UI để người đọc biết căn cứ. */
  levels: 2 | 3;
  /** Số mức QC thật của xét nghiệm; khác `levels` khi có ≥4 mức (dùng bảng 3
   * mức). Một mức không có bảng nên `sigmaQualityDesign()` trả null (SG13b) —
   * Westgard chỉ công bố bảng cho 2 và 3 mức. */
  levelCount: number;
  rules: string[];
  /** N = tổng số phép đo QC mỗi lần chạy, R = số lần chạy trong ngày. */
  n: number;
  r: number;
  /** Phương án tương đương Westgard nêu kèm (vd N=2 R=2 thay cho N=4 R=1). */
  alternatives: { n: number; r: number; note?: string }[];
  risk: string;
  plan: string;
}

/** **Westgard Sigma Rules** — gợi ý thiết kế QC (không phải OPSpecs có Pfr/Ped). CHỈ là gợi ý: không
 * tự đổi cấu hình luật đang vận hành.
 *
 * Nguồn: https://www.westgard.com/lessons/westgard-rules/westgard-rules/westgard-sigma-rules.html
 * Westgard công bố HAI bảng khác nhau theo số mức QC, và chúng khác nhau cả ở
 * bộ luật lẫn ở N/R:
 *
 * | Sigma | 2 mức QC                          | 3 mức QC                                |
 * |-------|-----------------------------------|-----------------------------------------|
 * | 4–5   | +4-1s · N=4 R=1 (hoặc N=2 R=2)    | +3-1s · N=3 R=1                         |
 * | <4    | +8x · N=4 R=2 (hoặc N=2 R=4)      | +6x · N=6 R=1 (hoặc N=3 R=2); 9x thay 6x → N=3 R=3 |
 *
 * `levelCount` là số mức QC thật của xét nghiệm trong kỳ đang xét. Westgard
 * chỉ công bố bảng cho 2 và 3 mức: ≥3 mức dùng bảng 3 mức, đúng 2 mức dùng
 * bảng 2 mức, còn 1 mức thì KHÔNG đưa gợi ý. Thiếu `levelCount` giữ bảng 2
 * mức khi caller không cung cấp số mức. */
export function sigmaQualityDesign(value: unknown, levelCount?: unknown): SigmaQcDesign | null {
  // `Number(null)` và `Number("")` đều bằng 0, vì vậy phải loại giá trị rỗng
  // trước khi phân bậc; thiếu CV/Bias không đồng nghĩa phương pháp dưới 3σ.
  if (value == null || (typeof value === "string" && value.trim() === "")) return null;
  const sigma = Number(value);
  if (!Number.isFinite(sigma)) return null;
  const countRaw = Number(levelCount);
  const count = Number.isFinite(countRaw) && countRaw > 0 ? Math.trunc(countRaw) : 2;
  // Không giả vờ rằng một mức đang vận hành là thiết kế 2 mức. Bảng Westgard
  // Sigma Rules không công bố khuyến nghị N/R cho trường hợp này.
  if (count === 1) return null;
  const levels: 2 | 3 = count >= 3 ? 3 : 2;
  const base = { levels, levelCount: count };

  if (levels === 3) {
    if (sigma >= 6) return { ...base, capable: true, tier: '≥6', rules: ['1-3s'], n: 3, r: 1, alternatives: [], risk: 'Thấp', plan: 'Một quy tắc là đủ. Vẫn thiết kế tần suất QC theo đánh giá nguy cơ, không tự động giảm.' };
    if (sigma >= 5) return { ...base, capable: true, tier: '5–6', rules: ['1-3s', '2of3-2s', 'R4s'], n: 3, r: 1, alternatives: [], risk: 'Thấp–trung bình', plan: 'Xác nhận bằng dữ liệu ổn định và SOP trước khi đơn giản hoá QC.' };
    if (sigma >= 4) return { ...base, capable: true, tier: '4–5', rules: ['1-3s', '2of3-2s', 'R4s', '3-1s'], n: 3, r: 1, alternatives: [], risk: 'Trung bình', plan: 'Đa quy tắc là bắt buộc; tăng giám sát theo nguy cơ lâm sàng.' };
    if (sigma >= 3) return { ...base, capable: true, tier: '3–4', rules: ['1-3s', '2of3-2s', 'R4s', '3-1s', '6x'], n: 6, r: 1, alternatives: [{ n: 3, r: 2 }, { n: 3, r: 3, note: 'dùng 9x thay 6x' }], risk: 'Cao', plan: 'Tăng số phép đo QC và ưu tiên cải thiện phương pháp.' };
    return { ...base, capable: false, tier: '<3', rules: ['1-3s', '2of3-2s', 'R4s', '3-1s', '6x'], n: 6, r: 1, alternatives: [{ n: 3, r: 2 }], risk: 'Rất cao', plan: 'Không dùng Sigma để hợp thức hoá vận hành; phải khắc phục phương pháp.' };
  }

  if (sigma >= 6) return { ...base, capable: true, tier: '≥6', rules: ['1-3s'], n: 2, r: 1, alternatives: [], risk: 'Thấp', plan: 'Một quy tắc là đủ. Vẫn thiết kế tần suất QC theo đánh giá nguy cơ, không tự động giảm.' };
  if (sigma >= 5) return { ...base, capable: true, tier: '5–6', rules: ['1-3s', '2-2s', 'R4s'], n: 2, r: 1, alternatives: [], risk: 'Thấp–trung bình', plan: 'Xác nhận bằng dữ liệu ổn định và SOP trước khi đơn giản hoá QC.' };
  if (sigma >= 4) return { ...base, capable: true, tier: '4–5', rules: ['1-3s', '2-2s', 'R4s', '4-1s'], n: 4, r: 1, alternatives: [{ n: 2, r: 2 }], risk: 'Trung bình', plan: 'Đa quy tắc là bắt buộc; tăng giám sát theo nguy cơ lâm sàng.' };
  if (sigma >= 3) return { ...base, capable: true, tier: '3–4', rules: ['1-3s', '2-2s', 'R4s', '4-1s', '8x'], n: 4, r: 2, alternatives: [{ n: 2, r: 4 }], risk: 'Cao', plan: 'Tăng số phép đo QC và ưu tiên cải thiện phương pháp.' };
  return { ...base, capable: false, tier: '<3', rules: ['1-3s', '2-2s', 'R4s', '4-1s', '8x'], n: 4, r: 2, alternatives: [{ n: 2, r: 4 }], risk: 'Rất cao', plan: 'Không dùng Sigma để hợp thức hoá vận hành; phải khắc phục phương pháp.' };
}

/** Đưa các số thập phân về cùng đơn vị trước khi trừ, ví dụ 5,2 − 5
 * thành 52 − 50. Chỉ đổi khi có thể khôi phục chính xác từng số đã nhập. */
function decimalScale(...values: number[]): number {
  const digits = Math.max(0, ...values.map(value => {
    const [mantissa, exponent = '0'] = String(value).split('e');
    return (mantissa.split('.')[1]?.length ?? 0) - Number(exponent);
  }));
  const scale = 10 ** digits;
  return values.every(value => {
    const units = Math.round(value * scale);
    return Number.isSafeInteger(units) && units / scale === value;
  }) ? scale : 1;
}

export function sigmaMetric(tea: unknown, bias: unknown, cv: unknown): SigmaMetricResult | null {
  const teaN = Number(tea);
  const biasN = Number(bias);
  const cvN = Number(cv);
  if (!Number.isFinite(teaN) || teaN <= 0 || !Number.isFinite(biasN) || !Number.isFinite(cvN) || cvN <= 0) return null;
  const scale = decimalScale(teaN, biasN, cvN);
  const raw = scale === 1 ? (teaN - Math.abs(biasN)) / cvN
    : (Math.round(teaN * scale) - Math.abs(Math.round(biasN * scale))) / Math.round(cvN * scale);
  if (!Number.isFinite(raw)) return null;
  // CV từ SD mẫu và Bias nhiều vòng vẫn có thể lệch vài đơn vị ở chữ
  // số cuối. Chuẩn hoá một lần trước khi tính DPMO, phân bậc và xuất.
  const edge = Math.round(raw);
  const sigma = edge >= 3 && edge <= 6 && Math.abs(raw - edge) <= 4 * Number.EPSILON * edge ? edge : raw;
  const dpmo = dpmoFromSigma(sigma);
  return { tea: teaN, bias: biasN, cv: cvN, sigma, dpmo, yieldPercent: 100 - dpmo / 1e4 };
}

export type SigmaErrorDriver = 'imprecision' | 'inaccuracy' | 'both';
export interface SigmaImprovement {
  /** CV cần đạt để Sigma chạm `targetSigma` khi giữ nguyên Bias: (TEa − |Bias|) / σ. */
  cvTarget: number;
  /** |Bias| cần đạt khi giữ nguyên CV: TEa − σ · CV. Âm nghĩa là chỉ giảm Bias là không đủ. */
  biasTarget: number;
  /** Quality Goal Index = |Bias| / (1,5 · CV); null khi CV không dương. */
  qgi: number | null;
  driver: SigmaErrorDriver;
}

/** Gợi ý cải thiện cho mức có Sigma thấp. Phân nhóm nguyên nhân theo Quality
 * Goal Index của Parry (bài trên Westgard QC, "Quality Goal Index: Its Use in
 * Benchmarking and Improving Sigma Quality Performance"): QGI < 0,8 do độ chụm
 * (CV), 0,8–1,2 do cả hai, > 1,2 do độ chệch (Bias).
 *
 * Trước 2026-09-25 phép tính này chỉ nằm ở renderer (SigmaPage), không có
 * test, và dùng tỉ lệ |Bias| / (|Bias| + 1,65 · CV) với ngưỡng 0,6/0,4 — tương
 * đương QGI khoảng 0,73 và 1,65, lệch ngưỡng đã công bố. */
export function sigmaImprovement(tea: number, bias: number, cv: number, targetSigma = 4): SigmaImprovement {
  const absBias = Math.abs(bias);
  const qgi = cv > 0 ? absBias / (1.5 * cv) : null;
  // Dung sai nhỏ cho sai số dấu phẩy động: 1,2 / 1,5 tính ra 0,7999… nhưng
  // theo bảng công bố, QGI bằng đúng 0,8 hoặc 1,2 thuộc nhóm "cả hai".
  const EPS = 1e-9;
  const driver: SigmaErrorDriver = qgi == null ? 'both' : qgi < 0.8 - EPS ? 'imprecision' : qgi > 1.2 + EPS ? 'inaccuracy' : 'both';
  const scale = decimalScale(tea, absBias, cv);
  const units = (value: number) => scale === 1 ? value : Math.round(value * scale);
  return {
    cvTarget: (units(tea) - units(absBias)) / targetSigma / scale,
    biasTarget: (units(tea) - targetSigma * units(cv)) / scale,
    qgi, driver,
  };
}

/** Giới hạn trên phải đạt được khi nhập lại số đã hiển thị. Với ngưỡng
 * nhỏ hơn độ phân giải hiển thị, giữ nguyên số thay vì chỉ dẫn CV ≤ 0. */
const limitOptions = { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 6, roundingMode: 'floor' } as const;
const limitFormat = new Intl.NumberFormat('en-US', limitOptions);
export function formatImprovementLimit(limit: number): string {
  return limit > 0 && limit < 1e-6 ? String(limit) : limitFormat.format(limit);
}

/** Bias% của một vòng EQA/EQC: (KQ PXN − giá trị đích) / |giá trị đích| × 100.
 * Dùng chung cho lúc lưu (main) và phần xem trước trong hộp nhập (renderer). */
export function eqaRoundBias(lab: number, target: number): number {
  const scale = decimalScale(lab, target);
  const measured = scale === 1 ? lab : Math.round(lab * scale);
  const assigned = scale === 1 ? target : Math.round(target * scale);
  return (measured - assigned) * 100 / Math.abs(assigned);
}

export interface EqaRoundsStats { rms: number; mean: number; n: number; biasSem: number | null; mixedSigns: boolean }

/** Bias% từ nhiều vòng EQA/EQC (docs/Nghiệp vụ/SIGMA-REVIEW-2026-11-17.md SB-1):
 * `mean` — trung bình có dấu — là Bias dùng tính Sigma, vì Sigma cần sai số
 * hệ thống còn phần dao động giữa các vòng đã nằm trong CV. `rms` gộp cả độ
 * phân tán nên CHỈ dùng cho ngân sách MU (Nordtest TR 537). `mixedSigns` báo
 * Bias đổi dấu giữa các vòng (sai số hệ thống không ổn định).
 * `biasSem` = SD giữa các vòng / căn(n) — sai số chuẩn của CHÍNH ước lượng
 * bias của phòng xét nghiệm, null khi chỉ có 1 vòng. **Đây KHÔNG phải
 * u(Cref).** Nordtest TR 537 định nghĩa u(Cref) là độ không đảm bảo của
 * GIÁ TRỊ GÁN (chứng chỉ CRM: U(Cref)/2; kết quả EQA/PT theo ISO 13528:
 * U/2 của giá trị gán vòng đó) — một con số do nhà cung cấp công bố, không
 * suy được từ chuỗi bias của chính mình. `biasSem` chỉ là chỉ số tham khảo
 * về độ ổn định của ước lượng Bias; `u(Cref)` được nhập riêng vào. */
export function eqaRoundsStats(rounds: readonly unknown[]): EqaRoundsStats | null {
  const values = rounds.map(Number).filter((v) => Number.isFinite(v));
  if (!values.length) return null;
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  // Một vòng duy nhất giữ nguyên dấu. Sigma và MU đều lấy |bias| nên giá trị
  // độ lớn không đổi, nhưng bảng Bias EQA% phải cho thấy phương
  // pháp lệch về phía nào — `sqrt(v²)` sẽ biến −2% thành +2% và mất thông tin đó.
  // Từ 2 vòng trở lên mới dùng RMS, vì lúc đó dấu trái nhau có thể triệt tiêu.
  const rms = n === 1 ? values[0] : Math.sqrt(values.reduce((s, v) => s + v * v, 0) / n);
  const mixedSigns = values.some((v) => v > 0) && values.some((v) => v < 0);
  let biasSem: number | null = null;
  if (n > 1) {
    const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1);
    biasSem = Math.sqrt(variance) / Math.sqrt(n);
  }
  return { rms, mean, n, biasSem, mixedSigns };
}

export interface UncertaintyBudgetInput {
  cv?: unknown; k?: unknown; includeBias?: unknown; bias?: unknown; uCref?: unknown; uCal?: unknown;
  tea?: unknown; target?: unknown;
}

export interface UncertaintyBudgetResult {
  k: number; uRw: number; uBias: number | null; uCal: number | null; bias: number | null; uCref: number | null;
  includeBias: boolean; uc: number; U: number; shares: Record<string, number | null>; complete: boolean; missing: string[];
  target: number | null; absoluteUc: number | null; absoluteU: number | null;
  tea: number | null; teaRatio: number | null; withinTea: boolean | null;
}

// ISO 15189:2022 §7.3.4 — mô hình TOP-DOWN.
//
// u_c = √(u(Rw)² + u(bias)² + u(cal)²), với u(bias) = √(bias² + u(Cref)²)
// (Nordtest TR 537) và U = k·u_c, k = 2.
//
// Đây là mô hình HỖN HỢP có chủ đích, không phải một chuẩn duy nhất:
//   - ISO/TS 20914 lấy u_c = √(u(Rw)² + u(cal)²) và yêu cầu bias phải được
//     HIỆU CHỈNH chứ không cộng vào ngân sách; nó cũng không hướng dẫn dùng
//     dữ liệu EQA cho MU.
//   - Nordtest TR 537 cộng u(bias) khi bias KHÔNG được hiệu chỉnh.
// Cờ `includeBias` chính là chỗ chọn giữa hai nhánh đó, và nó là quyết định
// của người phụ trách — phần mềm không tự chọn.
//
// Ba điểm KHÔNG được đơn giản hoá:
//   (1) bật/tắt nhánh bias là quyết định của người phụ trách;
//   (2) thiếu CoA thì u(cal) VẮNG MẶT và ngân sách bị đánh dấu chưa đủ —
//       tuyệt đối không thay bằng 0;
//   (3) u(Cref) là độ không đảm bảo của GIÁ TRỊ GÁN do nhà cung cấp EQA/CRM
//       công bố (U(Cref)/2, hoặc U/2 của giá trị gán PT theo ISO 13528).
//       KHÔNG được suy nó từ SD của chuỗi bias quan sát — đó là sai số chuẩn
//       của ước lượng bias, một đại lượng khác hẳn (xem `eqaRoundsStats()`).
//       Chưa có thì cũng vắng mặt, không đọc là 0.
export function uncertaintyBudget(input: UncertaintyBudgetInput): UncertaintyBudgetResult | null {
  const o = input && typeof input === 'object' ? input : {};
  const pct = (v: unknown): number | null => {
    const n = Number(v);
    return String(v == null ? '' : v).trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null;
  };
  const uRw = pct(o.cv);
  if (uRw == null || uRw <= 0) return null;
  const k = Number.isFinite(+(o.k as number)) && +(o.k as number) > 0 ? +(o.k as number) : 2;
  const includeBias = o.includeBias !== false;
  const biasRaw = Number(o.bias);
  const bias = String(o.bias == null ? '' : o.bias).trim() !== '' && Number.isFinite(biasRaw) ? Math.abs(biasRaw) : null;
  const uCref = pct(o.uCref);
  const uCal = pct(o.uCal);
  const uBias = includeBias && bias != null ? Math.sqrt(bias * bias + (uCref || 0) * (uCref || 0)) : null;
  const parts = Object.entries({ uRw, uBias, uCal }).filter(([, v]) => v != null && v > 0) as [string, number][];
  const variance = parts.reduce((s, [, v]) => s + v * v, 0);
  const uc = Math.sqrt(variance);
  const U = k * uc;
  const missing: string[] = [];
  if (includeBias && bias == null) missing.push('u(bias)');
  // u(Cref) chỉ có nghĩa khi nhánh bias được cộng vào ngân sách; ở chế độ
  // ISO/TS 20914 (bias đã hiệu chỉnh) thì không đòi.
  if (includeBias && bias != null && uCref == null) missing.push('u(Cref)');
  if (uCal == null) missing.push('u(cal)');
  const shares: Record<string, number | null> = Object.fromEntries(parts.map(([key, v]) => [key, variance > 0 ? (v * v) / variance : null]));
  const teaRaw = Number(o.tea);
  const tea = Number.isFinite(teaRaw) && teaRaw > 0 ? teaRaw : null;
  const targetRaw = Number(o.target);
  const target = Number.isFinite(targetRaw) && targetRaw !== 0 ? Math.abs(targetRaw) : null;
  return {
    // `uCref` chỉ đi vào ngân sách QUA nhánh `u(bias)`; chưa có bias thì nó
    // không đóng góp gì vào `u_c`. Trả nguyên giá trị như bản trước làm bảng
    // MU in ra một con số u(Cref) trông như đang được tính. Số ĐÃ NHẬP vẫn
    // nằm ở `SigmaLevelResult.uCref` cho phần hồ sơ/xuất file.
    k, uRw, uBias, uCal, bias: includeBias ? bias : null, uCref: uBias != null ? uCref : null, includeBias,
    uc, U, shares, complete: !missing.length, missing,
    target, absoluteUc: target != null ? (uc * target) / 100 : null, absoluteU: target != null ? (U * target) / 100 : null,
    tea, teaRatio: tea != null && !missing.length ? U / tea : null,
    // Cùng dung sai tương đối như tín hiệu NCE, giữ nguyên U khi hiển thị và xuất.
    withinTea: tea != null && !missing.length ? U - tea <= 4 * Number.EPSILON * tea : null,
  };
}

