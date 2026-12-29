// Xác thực dữ liệu thêm và huỷ điểm QC tại cổng ghi của module Nhập QC.
import { qcZScore } from './westgard-engine';
import { cleanId, cleanText, finiteNumber } from './text-utils';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function isRealDate(text: string): boolean {
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export interface QcPointInput {
  testId?: unknown;
  level?: unknown;
  date?: unknown;
  val?: unknown;
  runId?: unknown;
  /** Số lô được chọn trong worksheet. Rỗng = lô đang vận hành; giá trị khác
   * chỉ được main process chấp nhận nếu là lô song song của hồ sơ chuyển lô
   * đang active — validation thuần chỉ làm sạch, không tự tin dữ liệu này. */
  lotNo?: unknown;
  expectedTarget?: { mean: number | null; sd: number | null };
  note?: unknown;
  operatorName?: unknown;
  /** Lý do khi điểm làm đổi trạng thái loại bỏ của lần chạy đã có (nhập lùi
   * ngày, N27). Chỉ main biết có cần hay không — sau khi đánh giá lại chuỗi. */
  retroReason?: unknown;
}

export interface PreparedQcPoint {
  testId: string;
  level: number;
  date: string;
  val: number;
  runId: string;
  lotNo: string;
  note: string;
  operatorName: string;
  retroReason: string;
}

export type ValidationResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

/** Một CHUỖI SỐ đầy đủ, không có phần thừa phía sau. Cho phép dấu, phần thập
 * phân và ký hiệu mũ (một số máy gửi `1.2e5` cho đếm tế bào). */
const QC_VALUE_RE = /^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/;

/** Đọc giá trị QC từ dữ liệu THÔ của mọi nguồn ghi. KHÔNG dùng `parseFloat()`:
 * hàm đó đọc tới đâu hay tới đó rồi bỏ phần còn lại, nên `"12,5"` thành 12,
 * `"12.5abc"` thành 12.5 và `"12 5"` thành 12 — client LAN gõ dấu phẩy thập
 * phân sẽ lưu 12 thay vì 12,5 mà không có lấy một cảnh báo. Đây là cổng ghi
 * DUY NHẤT của điểm QC nên nó phải từ chối chuỗi không phải số, không được
 * tự đoán ý người gõ. Renderer đã gửi `number` nên nhánh này chỉ áp cho LIS
 * và các lời gọi IPC/LAN trực tiếp. */
export function parseQcValue(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  const text = value.trim();
  return QC_VALUE_RE.test(text) ? Number(text) : NaN;
}

/** Cảnh báo dữ liệu bất thường trước khi lưu: chỉ cảnh báo khi |Z| > 5, còn
 * đúng ±5SD vẫn được lưu bình thường. Đây là
 * cảnh báo có thể xác nhận "Vẫn lưu", không phải luật Westgard hay lỗi
 * validation chặn cứng. */
export function extremeQcPointDeviation(value: unknown, mean: unknown, sd: unknown): number | null {
  if (value == null || mean == null || sd == null || value === '' || mean === '' || sd === '') return null;
  const valueN = Number(value), meanN = Number(mean), sdN = Number(sd);
  if (!Number.isFinite(valueN) || !Number.isFinite(meanN) || !Number.isFinite(sdN) || sdN <= 0) return null;
  const z = qcZScore(valueN, meanN, sdN);
  return Math.abs(z) > 5 ? z : null;
}

export const QC_NOTE_LIMIT = 1000;

export function validateQcPointInput(input: QcPointInput, knownLevels: readonly number[]): ValidationResult<PreparedQcPoint> {
  const testId = cleanId(input.testId);
  if (!testId) return { ok: false, code: 'missing-test', message: 'Thiếu mã xét nghiệm.' };
  const level = typeof input.level === 'number' || typeof input.level === 'string' ? finiteNumber(input.level, NaN) : NaN;
  if (!Number.isInteger(level) || !knownLevels.includes(level)) return { ok: false, code: 'invalid-level', message: 'Mức QC không tồn tại cho xét nghiệm này.' };
  const date = cleanText(input.date, 20).trim();
  // Kiểm cả tính hợp lệ trên LỊCH, không chỉ định dạng: `2026-02-31` khớp
  // regex nhưng không tồn tại, và một điểm QC như vậy làm mốc thời gian của
  // cohort Sigma/báo cáo thành vô nghĩa, nên chặn ngay tại cổng ghi.
  if (!DATE_RE.test(date) || !isRealDate(date)) return { ok: false, code: 'invalid-date', message: 'Ngày không hợp lệ (định dạng YYYY-MM-DD).' };
  const val = parseQcValue(input.val);
  if (!Number.isFinite(val)) return { ok: false, code: 'invalid-value', message: 'Giá trị QC không hợp lệ.' };
  const note = String(input.note ?? '').trim();
  if (note.length > QC_NOTE_LIMIT) return { ok: false, code: 'note-too-long', message: 'Ghi chú tối đa 1.000 ký tự.' };
  const runId = cleanText(input.runId, 300).trim() || `${date}-1`;
  if (typeof input.runId === 'string' && input.runId.trim().length > 120 &&
      !/^(.{1,120}|.{1,143}~\d{6}~.{1,120})~QC[1-9]\d{0,19}$|^.{1,143}~\d{6}~.{1,120}$/.test(input.runId.trim())) {
    return { ok: false, code: 'invalid-run-id', message: 'Mã lần chạy quá dài.' };
  }
  return {
    ok: true,
    data: { testId, level, date, val, runId, lotNo: cleanText(input.lotNo, 80).trim(), note: cleanText(note, QC_NOTE_LIMIT).trim(), operatorName: cleanText(input.operatorName, 120).trim(), retroReason: cleanText(input.retroReason, 1000).trim() },
  };
}

export type VoidKind = 'analytical' | 'data-entry' | 'other';
export interface VoidPointInput { pointId?: unknown; reason?: unknown; kind?: unknown; openNce?: unknown }
export interface PreparedVoid { pointId: string; reason: string; kind: VoidKind; openNce: boolean }

function cleanVoidKind(value: unknown): VoidKind {
  return value === 'analytical' || value === 'data-entry' ? value : 'other';
}

/** Hai kind đầu khoá cứng việc mở/không mở NCE: người dùng chỉ chọn nguyên
 * nhân, không tự quyết định có mở hồ sơ hay không. Chúng không bắt buộc lý do
 * vì bản thân "kind" đã là
 * một mô tả. Chỉ `other` mới để người dùng tự bật/tắt `openNce` VÀ bắt buộc
 * gõ lý do ≥5 ký tự — đây là nhánh "cần điều tra" nên không thể để trống. */
export function voidNceChoice(kind: VoidKind): { openNce: boolean; forced: boolean; reasonRequired: boolean } {
  if (kind === 'analytical') return { openNce: true, forced: true, reasonRequired: false };
  if (kind === 'data-entry') return { openNce: false, forced: true, reasonRequired: false };
  return { openNce: false, forced: false, reasonRequired: true };
}

/** Huỷ một điểm thuộc lần chạy bị loại (điểm Loại bỏ, hoặc mức khác của lần
 * chạy đó vi phạm) cần lý do ≥ 10 ký tự với MỌI loại huỷ, kể cả "nhập sai dữ
 * liệu" (ISO 15189:2022 7.3.7.2, 8.4; N4). Không có cổng này thì huỷ rồi nhập
 * lại là lần chạy "Đạt", hàng chờ NCE trống, chỉ còn một dòng nhật ký. Loại
 * "nhập sai dữ liệu" vẫn không mở NCE — đó là thiết kế, không phải lỗ hổng. */
export const REJECTED_RUN_VOID_REASON_MIN = 10;

export function voidReasonMinimum(kind: VoidKind, runRejected: boolean): number {
  if (runRejected) return REJECTED_RUN_VOID_REASON_MIN;
  return voidNceChoice(kind).reasonRequired ? 5 : 0;
}

export function rejectedRunVoidReasonError(reason: string): { code: string; message: string } | null {
  if (reason.trim().length >= REJECTED_RUN_VOID_REASON_MIN) return null;
  return { code: 'reason-required-rejected-run', message: `Điểm này thuộc lần chạy bị loại: cần ghi lý do huỷ tối thiểu ${REJECTED_RUN_VOID_REASON_MIN} ký tự (vd. bằng chứng nhập sai).` };
}

export function validateVoidInput(input: VoidPointInput): ValidationResult<PreparedVoid> {
  const pointId = cleanId(input.pointId);
  if (!pointId) return { ok: false, code: 'missing-point', message: 'Thiếu mã điểm QC.' };
  const kind = cleanVoidKind(input.kind);
  const choice = voidNceChoice(kind);
  const reason = cleanText(input.reason, 1000).trim();
  if (choice.reasonRequired && reason.length < 5) return { ok: false, code: 'reason-too-short', message: 'Lý do huỷ phải có ít nhất 5 ký tự.' };
  const openNce = choice.forced ? choice.openNce : !!input.openNce;
  return { ok: true, data: { pointId, reason, kind, openNce } };
}


