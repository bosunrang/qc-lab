
export interface TargetFromLimits { low: number; high: number; mean: number; sd: number; k: number }
export interface LimitsFromTarget { mean: number; sd: number; low: number; high: number; k: number }

export function targetFromLimits(low: unknown, high: unknown, k = 2): TargetFromLimits | null {
  if (low == null || high == null || String(low).trim() === '' || String(high).trim() === '') return null;
  const lo = Number(low), hi = Number(high), kk = Number(k);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo || !Number.isFinite(kk) || kk <= 0) return null;
  // Cộng, trừ trên cùng thang số nguyên trước khi chia. Ví dụ 3,40–4,00
  // cho SD = 60/400, tránh lưu phần dư nhị phân của phép trừ 4 - 3,4.
  // Chỉ dùng thang khôi phục đúng cả hai giới hạn, độc lập số lẻ hiển thị.
  for (let scale = 1; scale <= 1e15; scale *= 10) {
    const a = Math.round(lo * scale), b = Math.round(hi * scale);
    if (!Number.isSafeInteger(a + b) || !Number.isSafeInteger(b - a)) break;
    if (a / scale !== lo || b / scale !== hi) continue;
    return { low: lo, high: hi, mean: (a + b) / (2 * scale), sd: (b - a) / (2 * kk * scale), k: kk };
  }
  return { low: lo, high: hi, mean: (lo + hi) / 2, sd: (hi - lo) / (2 * kk), k: kk };
}

export function limitsFromTarget(mean: unknown, sd: unknown, k = 2): LimitsFromTarget | null {
  if (mean == null || sd == null || String(mean).trim() === '' || String(sd).trim() === '') return null;
  const m = Number(mean), s = Number(sd), kk = Number(k);
  if (!Number.isFinite(m) || !Number.isFinite(s) || s <= 0 || !Number.isFinite(kk) || kk <= 0) return null;
  return { mean: m, sd: s, low: m - kk * s, high: m + kk * s, k: kk };
}

export interface NormalizedTargetPick { use: true; mean: number; sd: number; low: number | null; high: number | null }
export interface TargetPickError { error: string; message: string }


export function normalizeTargetPick(input: {
  meanRaw?: string; lowRaw?: string; highRaw?: string; sdRaw?: string; k?: number; deriveLimits?: boolean;
}): NormalizedTargetPick | TargetPickError {
  const meanRaw = String(input.meanRaw || '').trim();
  const lowRaw = String(input.lowRaw || '').trim();
  const highRaw = String(input.highRaw || '').trim();
  const sdRaw = String(input.sdRaw || '').trim();
  const k = input.k && input.k > 0 ? input.k : 2;

  let mean: number | null = meanRaw === '' ? null : parseFloat(meanRaw);
  let low: number | null = lowRaw === '' ? null : parseFloat(lowRaw);
  let high: number | null = highRaw === '' ? null : parseFloat(highRaw);
  let sd: number | null = sdRaw === '' ? null : parseFloat(sdRaw);

  const fromLimits = targetFromLimits(low, high, k);
  if (fromLimits) {
    if (mean == null || !Number.isFinite(mean)) mean = fromLimits.mean;
    if (sd == null || !Number.isFinite(sd) || sd <= 0) sd = fromLimits.sd;
  }
  const fromTarget = input.deriveLimits === false ? null : limitsFromTarget(mean, sd, k);
  if (fromTarget && lowRaw === '' && highRaw === '') { low = fromTarget.low; high = fromTarget.high; }

  if (mean == null || !Number.isFinite(mean)) {
    return { error: 'invalid-mean', message: 'Các xét nghiệm được chọn phải có trung bình mục tiêu hợp lệ.' };
  }
  if ((lowRaw !== '' && (low == null || !Number.isFinite(low))) || (highRaw !== '' && (high == null || !Number.isFinite(high)))) {
    return { error: 'invalid-limits', message: 'Giới hạn dưới/trên phải là số hợp lệ.' };
  }
  if ((lowRaw !== '' || highRaw !== '') && (low == null || high == null || !Number.isFinite(low) || !Number.isFinite(high) || high <= low)) {
    return {
      error: 'invalid-range',
      message: 'Nếu nhập giới hạn, cần nhập đủ giới hạn dưới và trên; giới hạn trên phải lớn hơn giới hạn dưới.',
    };
  }
  if (sdRaw !== '' && (sd == null || !Number.isFinite(sd) || sd <= 0)) {
    return { error: 'invalid-sd', message: 'Độ lệch chuẩn phải là số lớn hơn 0.' };
  }
  if (sd == null || !Number.isFinite(sd) || sd <= 0) {
    return { error: 'missing-sd', message: 'Các xét nghiệm được chọn cần có SD, hoặc có đủ giới hạn dưới/trên để suy ra SD.' };
  }
  return { use: true, mean, sd, low, high };
}


/** Bỏ đuôi sai số dấu phẩy động khi số khớp với độ chính xác đã cấu hình.
 * Giữ các chữ số có nghĩa vượt cấu hình, nhất là khi SD rất nhỏ. */
export function targetInputText(value: number | null | undefined, decimals: number): string {
  if (value == null || !Number.isFinite(value)) return '';
  const text = String(value);
  if (/e/i.test(text)) return text;
  const fixed = value.toFixed(decimals);
  return Math.abs(value - Number(fixed)) <= Number.EPSILON * Math.abs(value) ? fixed : text;
}


export type TargetNumberField = 'mean' | 'low' | 'high' | 'sd';

export function targetFieldSelector(field: TargetNumberField | 'use'): string {
  return `[data-target-field="${field}"]`;
}

/** Chỉ lấy dữ liệu từ cặp ô vừa chỉnh. Các ô tính tự động có thể đã làm tròn. */
export function readTarget(row: HTMLElement, saved?: Partial<Record<TargetNumberField, number | null>>): NormalizedTargetPick | TargetPickError | null {
  const source = row.dataset.source;
  const read = (field: TargetNumberField) => {
    // Dòng chưa chỉnh giữ nguyên giá trị gốc khi lưu các dòng khác hoặc chuyển lô.
    if (!source && saved?.[field] != null) return String(saved[field]);
    return row.querySelector<HTMLInputElement>(targetFieldSelector(field))?.value.trim() || '';
  };
  const meanRaw = source === 'limits' ? '' : read('mean');
  const sdRaw = source === 'limits' ? '' : read('sd');
  const lowRaw = source === 'target' ? '' : read('low');
  const highRaw = source === 'target' ? '' : read('high');
  if (!meanRaw && !sdRaw && !lowRaw && !highRaw) return null;
  if (source === 'limits' && (!lowRaw || !highRaw || Number(highRaw) <= Number(lowRaw))) {
    return { error: 'invalid-range', message: 'Nhập đủ hai giới hạn, giới hạn trên phải lớn hơn giới hạn dưới.' };
  }
  return normalizeTargetPick({ meanRaw, sdRaw, lowRaw, highRaw, k: Number(row.dataset.k) || 2 });
}

export function syncTargetRange(input: HTMLInputElement, source: 'limits' | 'target'): boolean {
  const row = input.closest<HTMLElement>('.target-row');
  if (!row) return false;
  row.dataset.source = source;
  const result = readTarget(row);
  const valid = result && !('error' in result) ? result : null;
  // Xoá số tự tính khi thiếu dữ liệu. Giữ đủ chữ số để SD nhỏ không hiện thành 0.
  const fields: TargetNumberField[] = source === 'target' ? ['low', 'high'] : ['mean', 'sd'];
  for (const field of fields) {
    const derived = row.querySelector<HTMLInputElement>(targetFieldSelector(field));
    const value = valid?.[field];
    if (derived) derived.value = value == null ? '' : targetInputText(Number(value.toPrecision(15)), Number(row.dataset.decimals ?? 2));
  }
  return !!valid;
}


