// Đánh giá kết quả ngoại kiểm định lượng (docs/Nghiệp vụ/EQA-PLAN-2026-10-28.md).
//
// Hàm thuần, không phụ thuộc SQLite: điểm z, xếp loại theo ISO 13528, đối
// chiếu z do nhà cung cấp báo và so sánh nhóm đồng đẳng. Main gọi các hàm này
// khi xem trước và khi ghi; renderer chỉ trình bày kết quả đã tính.

/** Ngưỡng đánh giá theo ISO 13528:2022 mục 9.4.2 (z 2/3). */
export interface EqaConfig { zWarn: number; zReject: number }
export const EQA_DEFAULT_CONFIG: EqaConfig = { zWarn: 2, zReject: 3 };

/** Ngưỡng đối chiếu nội bộ của QC Lab, áp dụng khi hai z cùng xếp loại. */
const EQA_PROVIDER_Z_TOLERANCE = 0.02;

export type EqaClass = 'ok' | 'warn' | 'rej';
/** `match` khớp trong ngưỡng; `swapped` ngược chiều báo cáo (lỗi chặn E-14);
 * `mismatch` lệch quá ngưỡng hoặc khác xếp loại; `none` thiếu điểm z hoặc
 * cả hai gần 0 nên không phân biệt được chiều. */
export type EqaProviderCheck = 'match' | 'swapped' | 'mismatch' | 'none';

export const EQA_CLASS_LABEL: Readonly<Record<EqaClass, string>> = { ok: 'Chấp nhận', warn: 'Cảnh báo', rej: 'Không chấp nhận' };
export const EQA_PROVIDER_CHECK_LABEL: Readonly<Record<EqaProviderCheck, string>> = {
  match: 'Khớp nhà cung cấp', swapped: 'Ngược dấu nhà cung cấp', mismatch: 'Lệch nhà cung cấp', none: 'Không đối chiếu',
};

/** Ba cấp nhóm so sánh trong báo cáo của nhà cung cấp. */
export const EQA_PEER_LEVELS = ['all', 'method', 'instrument'] as const;
export type EqaPeerLevel = typeof EQA_PEER_LEVELS[number];
export const EQA_PEER_LABEL: Readonly<Record<EqaPeerLevel, string>> = { all: 'Tất cả phương pháp', method: 'Cùng phương pháp', instrument: 'Cùng thiết bị' };
export interface EqaPeerStats { mean: number | null; sd: number | null; cv: number | null; n: number | null }
export type EqaPeer = Partial<Record<EqaPeerLevel, EqaPeerStats>>;

/** Tách các số đã đọc thành hệ số nguyên và số mũ thập phân, kể cả dạng 1e-7. */
function decimalParts(value: number) {
  const [digits, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = digits.split('.');
  return { digits: BigInt(whole + fraction), power: Number(exponent) - fraction.length };
}

/** z = (x − X) / σp (ISO 13528:2022). `null` khi thiếu số hoặc σp ≤ 0. */
export function eqaZ(result: number | null, assigned: number | null, sigmaP: number | null): number | null {
  if (result === null || assigned === null || sigmaP === null || !(sigmaP > 0) || ![result, assigned, sigmaP].every(Number.isFinite)) return null;
  // Trừ trên cùng thang số nguyên trước khi chia. Nếu trừ số thực trực tiếp,
  // (140,599 − 140) / 0,2 bị hụt dưới 2,995 và xếp loại sai.
  const parts = [result, assigned, sigmaP].map(decimalParts);
  const power = Math.min(...parts.map(p => p.power));
  const [x, target, sd] = parts.map(p => p.digits * 10n ** BigInt(p.power - power));
  const numerator = Number(x - target), denominator = Number(sd);
  const z = Number.isFinite(numerator) && Number.isFinite(denominator) ? numerator / denominator : (result - assigned) / sigmaP;
  return Number.isFinite(z) ? z : null;
}

/** % lệch so với giá trị ấn định; `null` khi X = 0. */
export function eqaPct(result: number | null, assigned: number | null): number | null {
  if (result === null || assigned === null || assigned === 0) return null;
  const pct = (result - assigned) / Math.abs(assigned) * 100;
  return Number.isFinite(pct) ? pct : null;
}

/** |z| ≤ 2,0 chấp nhận; 2,0 < |z| < 3,0 cảnh báo; |z| ≥ 3,0 không chấp nhận.
 * So sánh trên z làm tròn 2 chữ số như báo cáo, để z = 2,004 không thành
 * cảnh báo chỉ vì phần thập phân không hiển thị. */
export function eqaClass(z: number, config: EqaConfig = EQA_DEFAULT_CONFIG): EqaClass {
  const a = Math.abs(eqaRoundZ(z));
  if (a >= config.zReject) return 'rej';
  return a > config.zWarn ? 'warn' : 'ok';
}

/** Hai số trên báo cáo bằng nhau (bỏ qua sai số dấu phẩy động). */
export function eqaSameValue(a: number | null, b: number | null): boolean {
  return a !== null && b !== null && Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-6);
}

/** Nhóm so sánh có trung bình trùng giá trị ấn định; ưu tiên nhóm hẹp nhất
 * khi nhiều nhóm trùng. `null` khi không nhóm nào trùng. */
export function eqaAssignedLevel(peer: EqaPeer, assigned: number | null): EqaPeerLevel | null {
  return (['instrument', 'method', 'all'] as const).find((level) => eqaSameValue(peer[level]?.mean ?? null, assigned)) ?? null;
}

/** So sánh bằng số nguyên để hai điểm cách nhau đúng 0,02 trên báo cáo
 * không vượt ngưỡng do sai số dấu phẩy động. Làm tròn đối xứng qua 0. */
function zHundredths(z: number): number {
  if (!Number.isFinite(z)) return z;
  const { digits, power } = decimalParts(Math.abs(z));
  if (power >= -2) return Math.sign(z) * Number(digits * 10n ** BigInt(power + 2));
  const scale = 10n ** BigInt(-power - 2);
  return Math.sign(z) * Number((digits + scale / 2n) / scale);
}

/** Dùng cùng cách làm tròn ở cả hai phía của 0 cho xếp loại, chuỗi và hiển thị. */
export function eqaRoundZ(z: number) {
  return zHundredths(z) / 100;
}

/** Chỉ bù sai số phép toán dấu phẩy động ngay tại ranh giới TEa. */
export function eqaWithinTea(pct: number | null, tea: number | null): boolean | null {
  if (pct === null || tea === null || !Number.isFinite(pct) || !Number.isFinite(tea) || tea < 0) return null;
  return Math.abs(pct) <= tea + 4 * Number.EPSILON * Math.max(100, tea);
}

export function eqaProviderCheck(z: number | null, zProvider: number | null, config: EqaConfig = EQA_DEFAULT_CONFIG): EqaProviderCheck {
  if (z === null || zProvider === null) return 'none';
  // Kiểm tra đảo chiều trên số gốc trước khi làm tròn (E-14).
  const tolerance = EQA_PROVIDER_Z_TOLERANCE;
  if (Math.abs(z - zProvider) > tolerance && Math.abs(z + zProvider) <= tolerance) {
    return Math.abs(zProvider) > tolerance ? 'swapped' : 'none';
  }
  if (Math.abs(z) > tolerance && Math.abs(zProvider) > tolerance && Math.sign(z) !== Math.sign(zProvider)) return 'swapped';
  // Ngay cả khi chỉ lệch 0,01, vẫn cần đối chiếu nếu vượt ranh giới xếp loại.
  if (eqaClass(z, config) !== eqaClass(zProvider, config)) return 'mismatch';
  const difference = Math.abs(zHundredths(z) - zHundredths(zProvider)) / 100;
  return difference <= tolerance ? 'match' : 'mismatch';
}

export interface EqaPeerComparison { level: EqaPeerLevel; mean: number; sd: number | null; sdi: number | null; pct: number | null; cv: number | null; n: number | null }

/** SDI và % lệch của kết quả PXN so với trung bình từng nhóm đồng đẳng. */
export function eqaPeerComparison(result: number, peer: EqaPeer): EqaPeerComparison[] {
  return EQA_PEER_LEVELS.flatMap((level) => {
    const stats = peer[level];
    if (!stats || stats.mean === null) return [];
    const sdi = eqaZ(result, stats.mean, stats.sd);
    const pct = eqaPct(result, stats.mean);
    return [{ level, mean: stats.mean, sd: stats.sd, sdi, pct, cv: stats.cv, n: stats.n }];
  });
}

export interface EqaCounts { total: number; ok: number; warn: number; rej: number; acceptPct: number | null }

/** Đếm theo xếp loại. Tỷ lệ chấp nhận chỉ là chỉ số tổng hợp của đợt/máy,
 * không phải tiêu chí đạt/không đạt (EQA-REVIEW N-06: đánh giá theo từng xét
 * nghiệm qua các đợt). */
export function eqaCounts(classes: readonly EqaClass[]): EqaCounts {
  const ok = classes.filter((c) => c === 'ok').length, warn = classes.filter((c) => c === 'warn').length, rej = classes.filter((c) => c === 'rej').length;
  return { total: classes.length, ok, warn, rej, acceptPct: classes.length ? ok / classes.length * 100 : null };
}

/** Bỏ dấu tiếng Việt và viết thường, giữ nguyên các ký tự khác. */
export function eqaFold(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
}

/** Bỏ dấu, chữ thường, chỉ giữ chữ và số — để so mã thông số/máy của chương
 * trình với danh mục mà không phụ thuộc cách viết. */
export function eqaNormalize(value: unknown): string {
  return eqaFold(value).replace(/[^a-z0-9]+/g, '');
}

/** Các từ của một mã thông số: "ALT(GPT)" → alt, gpt. */
function tokensOf(value: unknown): string[] {
  return eqaFold(value).split(/[^a-z0-9]+/).filter(Boolean);
}

export interface EqaCatalogTest {
  id: string; name: string; display_name: string; standard_name: string; abbreviation: string; aliases: readonly string[];
  instrument_id: string; instrument_name: string; instrument_model: string; active: boolean;
}

/** Gợi ý xét nghiệm cho một cặp mã thông số × tên máy của chương trình. Chỉ
 * là gợi ý: người dùng xác nhận ánh xạ trước khi ghi. */
export function eqaSuggestTests(code: string, instrument: string, tests: readonly EqaCatalogTest[], instrumentId?: string): string[] {
  const codeKeys = new Set([eqaNormalize(code), ...tokensOf(code)].filter(Boolean));
  const device = eqaNormalize(instrument);
  // Máy đã được chọn ở bước đọc PDF. Không mở rộng sang máy cùng model hoặc tên gần giống.
  const deviceMatch = (test: EqaCatalogTest) => !!device && eqaNormalize(test.instrument_name) === device
    && (!instrumentId || test.instrument_id === instrumentId);
  const nameMatch = (test: EqaCatalogTest) => [test.abbreviation, test.name, test.display_name, test.standard_name, ...test.aliases]
    .map(eqaNormalize).filter(Boolean).some((key) => codeKeys.has(key));
  return tests.filter((test) => test.active && nameMatch(test) && deviceMatch(test)).map((test) => test.id);
}

/** Chỉ chuẩn hoá định danh RIQAS có đủ hai số. Giữ mã báo cáo gốc để truy xuất. */
export function canonicalEqaRound(round: string): string {
  return round.trim().replace(/^CYCLE\s+0*(\d+)\s+SAMPLE\s+0*(\d+)$/i, 'CYCLE $1 SAMPLE $2');
}

/** "ĐỢT 02" → 2; dùng để xếp thứ tự các đợt trong năm. RIQAS đánh số theo
 * cycle rồi sample ("CYCLE 23 SAMPLE 7" → 2307), để sample cuối của một cycle
 * vắt sang năm sau vẫn đứng trước sample đầu của cycle kế tiếp (N-16). */
export function eqaRoundNumber(round: string): number {
  const riqas = String(round ?? '').match(/CYCLE\s*(\d+)\D+?SAMPLE\s*(\d+)/i);
  if (riqas) return Number(riqas[1]) * 100 + Number(riqas[2]);
  const match = String(round ?? '').match(/\d+/);
  return match ? Number(match[0]) : 0;
}
