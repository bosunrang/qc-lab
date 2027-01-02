import { lotKey } from './lot-code';
import { cleanText } from './text-utils';
import type { ReagentComparisonResult, ReagentComparisonView, ReagentScope } from '../../shared/qc-api';
import { validLocalDate } from './local-date';
import { reagentFiniteCell, RC_SCREENING_PAIRS } from './reagent-stats';
import { TEA_CATALOG } from './tea-catalog';

export interface ReagentMetadataInput {
  reagent?: unknown; lotOld?: unknown; lotNew?: unknown; date?: unknown; operator?: unknown;
  sampleType?: unknown; unit?: unknown; biasTarget?: unknown; alpha?: unknown; coverageConfirmed?: unknown;
}
export interface PreparedReagentMetadata {
  reagent: string; lotOld: string; lotNew: string; date: string; operator: string;
  sampleType: string; unit: string; biasTarget: number; alpha: number; coverageConfirmed: boolean;
}

export type ReagentMetadataValidation =
  | { ok: true; data: PreparedReagentMetadata }
  | { ok: false; error: { code: 'invalid-bias-target' | 'invalid-alpha' | 'invalid-coverage' | 'invalid-date'; message: string } };

export function prepareReagentMetadata(input: ReagentMetadataInput, existing?: Partial<PreparedReagentMetadata>): PreparedReagentMetadata {
  const biasTargetNum = Number(input.biasTarget);
  const alphaNum = Number(input.alpha);
  // Xác nhận bao phủ được lưu riêng. Trường vắng mặt giữ dữ liệu hiện có,
  // trường có mặt với chuỗi rỗng mới là yêu cầu xoá giá trị đó.
  const has = (field: keyof ReagentMetadataInput) => Object.prototype.hasOwnProperty.call(input, field);
  const text = (field: 'reagent' | 'lotOld' | 'lotNew' | 'date' | 'operator' | 'sampleType' | 'unit', max: number, fallback = '') =>
    has(field) ? cleanText(input[field], max).trim() : String(existing?.[field] ?? fallback);
  return {
    reagent: text('reagent', 120) || existing?.reagent || DEFAULT_REAGENT_NAME,
    lotOld: text('lotOld', 80),
    lotNew: text('lotNew', 80),
    date: text('date', 20),
    operator: text('operator', 120),
    sampleType: text('sampleType', 120, 'Mẫu bệnh nhân') || 'Mẫu bệnh nhân',
    unit: text('unit', 40),
    biasTarget: input.biasTarget == null || input.biasTarget === '' || !Number.isFinite(biasTargetNum) ? (existing?.biasTarget ?? 6) : biasTargetNum,
    alpha: input.alpha == null || input.alpha === '' || !Number.isFinite(alphaNum) ? (existing?.alpha ?? 0.05) : alphaNum,
    coverageConfirmed: has('coverageConfirmed') ? input.coverageConfirmed === true : existing?.coverageConfirmed === true,
  };
}

/** Rào chắn ở domain, không chỉ dựa vào `<input type=number>`: API/import
 * vẫn có thể gửi 0, số âm hoặc alpha không dùng được cho t-test. Chuỗi rỗng
 * giữ nguyên cấu hình cũ để phù hợp cơ chế lưu từng ô khi blur. `tc1` được
 * suy ra từ p-value hai phía ở mức `2 × alpha`, do đó alpha phải nhỏ hơn .5.
 */
export function validateReagentMetadata(input: ReagentMetadataInput, existing?: Partial<PreparedReagentMetadata>): ReagentMetadataValidation {
  const has = (field: keyof ReagentMetadataInput) => Object.prototype.hasOwnProperty.call(input, field);
  const positive = (value: unknown) => (reagentFiniteCell(value) ?? 0) > 0;
  if (has('coverageConfirmed') && typeof input.coverageConfirmed !== 'boolean') {
    return { ok: false, error: { code: 'invalid-coverage', message: 'Trạng thái xác nhận độ bao phủ không hợp lệ.' } };
  }
  if (has('date') && input.date !== '' && (typeof input.date !== 'string' || !validLocalDate(input.date))) {
    return { ok: false, error: { code: 'invalid-date', message: 'Ngày thực hiện không hợp lệ.' } };
  }
  if (has('biasTarget') && input.biasTarget !== '' && input.biasTarget != null && !positive(input.biasTarget)) {
    return { ok: false, error: { code: 'invalid-bias-target', message: 'Bias mong muốn phải là số lớn hơn 0.' } };
  }
  if (has('alpha') && input.alpha !== '' && input.alpha != null) {
    const alpha = reagentFiniteCell(input.alpha);
    if (alpha == null || alpha <= 0 || alpha >= 0.5) {
      return { ok: false, error: { code: 'invalid-alpha', message: 'Mức ý nghĩa α phải lớn hơn 0 và nhỏ hơn 0,5.' } };
    }
  }
  return { ok: true, data: prepareReagentMetadata(input, existing) };
}

export function reagentScopeText(scope: readonly ReagentScope[]): string {
  return scope.map(item => item.name + ' · ' + item.instrument_name).join(', ');
}

const ZONE_NAMES = { low: 'Thấp', mid: 'Giữa', high: 'Cao' };

/** Bias có dấu của từng vùng nồng độ, dùng chung cho màn hình, bản in và nhật ký. */
export function reagentZoneText({ zones }: Pick<ReagentComparisonResult, 'zones'>): string {
  const show = (value: number) => String(Number(value.toFixed(3)));
  return zones.map(({ zone, N, from, to, bias, passBias }) =>
    `${ZONE_NAMES[zone]} (${show(from)} đến ${show(to)}, ${N} cặp) `
    + (bias === null ? 'không tính được' : (bias > 0 ? '+' : '') + show(bias) + '%' + (passBias ? '' : ', chạm hoặc vượt ngưỡng'))).join('; ');
}

/** Đạt Bias gộp nhưng có vùng nồng độ chưa đạt và chưa có quyết định của quản trị viên. */
export function reagentZonePending(row: Pick<ReagentComparisonView, 'result' | 'zone_review'>): boolean {
  return !!row.result?.needsReview && !row.zone_review;
}

export function reagentLotIssue(oldLot: string, newLot: string): string {
  const a = lotKey(oldLot), b = lotKey(newLot);
  if (!a || !b) return 'Nhập đủ số lô cũ và số lô mới trước khi xác nhận độ bao phủ.';
  return a === b ? 'Số lô cũ và số lô mới phải khác nhau.' : '';
}

// Danh mục ghi đơn vị trống cho đại lượng không có đơn vị, như pH.
const unitless = new Set(TEA_CATALOG.filter(item => !item.unit).map(item => item.name.toLowerCase()));

/** Chốt hồ sơ là giữ lại cả kết quả không đạt. Không đồng nghĩa duyệt dùng lô. */
export function reagentCloseIssue(row: ReagentComparisonView, today: string): string {
  const issue = reagentLotIssue(row.lot_old, row.lot_new);
  if (issue) return issue;
  const missing = [
    !row.reagent.trim() && 'tên hoá chất',
    !row.unit.trim() && !unitless.has(row.reagent.trim().toLowerCase()) && 'đơn vị',
    !validLocalDate(row.date) && 'ngày thực hiện',
    !row.operator.trim() && 'người thực hiện',
    !row.sample_type.trim() && 'loại mẫu',
  ].filter(Boolean);
  if (missing.length) return `Nhập ${missing.join(', ')} trước khi chốt.`;
  if (row.date > today) return 'Ngày thực hiện không được sau hôm nay.';
  if (row.rows.some(pair => pair.some(value => value.trim()) && pair.some(value => reagentFiniteCell(value) === null))) {
    return 'Còn mẫu nhập thiếu hoặc sai số liệu.';
  }
  if (!row.result?.enoughN) return `Cần ít nhất ${RC_SCREENING_PAIRS} cặp hợp lệ để chốt hồ sơ.`;
  if (row.result.bias === null) return 'Chưa tính được Bias.';
  // Chỉ hồ sơ gắn lô kho mới dùng làm căn cứ ghi đổi lô trên máy.
  if (row.inventory_lot_id && !row.scope.length) return 'Chọn xét nghiệm áp dụng trước khi chốt.';
  if (!row.coverage_confirmed) return 'Cần xác nhận độ bao phủ mẫu.';
  return '';
}

export type QuickValueType = 'operator' | 'sampleType';
export const DEFAULT_SAMPLE_TYPES: readonly string[] = ['Mẫu bệnh nhân', 'Mẫu nội kiểm (IQC)', 'Mẫu ngoại kiểm (EQA)'];

function searchKey(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

export function cleanQuickValueType(value: unknown): QuickValueType | null {
  return value === 'operator' || value === 'sampleType' ? value : null;
}

/** Thêm giá trị mới vào danh sách — không thêm trùng (so khớp không phân
 * biệt hoa/thường/dấu qua `searchKey()`), trả lại giá trị đã có nếu trùng
 * thay vì tạo thêm 1 dòng giống nhau. */
export function addQuickValue(list: readonly string[], value: unknown): { items: string[]; value: string; added: boolean } | { error: 'empty-value' } {
  const clean = cleanText(value, 120).trim();
  if (!clean) return { error: 'empty-value' };
  const existing = list.find(item => searchKey(item) === searchKey(clean));
  if (existing) return { items: [...list], value: existing, added: false };
  return { items: [...list, clean], value: clean, added: true };
}

export type ReagentRow = [string, string];

/** Tên của phép so sánh mới tạo, khi người dùng chưa đặt tên. */
export const DEFAULT_REAGENT_NAME = 'Hoá chất mới';

export function prepareReagentRows(rows: unknown): ReagentRow[] {
  if (!Array.isArray(rows) || !rows.length) return [['', ''], ['', ''], ['', ''], ['', ''], ['', '']];
  return rows.map(row => {
    const r = Array.isArray(row) ? row : ['', ''];
    return [String(r[0] ?? ''), String(r[1] ?? '')] as ReagentRow;
  });
}


