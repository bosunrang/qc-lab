import { EQA_UNMAPPED_ERROR, eqaPairKey, type EqaParsedSource } from '../../../main/domain/eqa/import';
import type { EqaCheckedRowDraft, EqaImportInput, EqaImportPreview } from '../../../shared/qc-api';

export const IMPORT_TITLE = 'Nhập báo cáo ngoại kiểm';
export interface EqaBatchItem { key: string; source: EqaParsedSource; sourceName: string }

/** Xem trước và ghi đợt đơn hoặc hàng loạt phải cùng dùng một bộ tệp nguồn. */
export function importInput({ source, sourceName }: EqaBatchItem, drafts: Record<string, MappingDraft> = {}): EqaImportInput {
  const mappings = Object.values(drafts).filter(m => m.testId).map(({ code, instrument, testId }) => ({ code, instrument, testId }));
  return { round: source.round, rows: source.rows, source: 'pdf', sourceName, sourceFiles: source.files, mappings };
}

export function suggestedMappings(pairs: EqaImportPreview['pairs']) {
  const initial: Record<string, MappingDraft> = {};
  for (const pair of pairs) {
    // Ánh xạ cũ sai máy hoặc đã ngừng dùng phải được người nhập chọn lại.
    if (pair.test_id || pair.mappingIssue || pair.suggestions.length !== 1) continue;
    initial[eqaPairKey(pair.code, pair.instrument)] = { code: pair.code, instrument: pair.instrument, testId: pair.suggestions[0], origin: 'auto' };
  }
  return initial;
}

/** Nguồn chọn chỉ mô tả bản nháp hiện tại. Cặp do máy chủ trả về mà
 * không có trong bản nháp dùng lại ánh xạ đã lưu của chương trình. */
export type MappingDraft = NonNullable<EqaImportInput['mappings']>[number] & { origin: 'auto' | 'manual' };

/** Phần người dùng đã nhập ở bước xem trước của một đợt, giữ ở hộp cha để quay
 * lại chọn máy hoặc sang đợt khác không mất. */
export interface ImportDraft { mappings: Record<string, MappingDraft>; replaceReason: string }
export const EMPTY_IMPORT_DRAFT: ImportDraft = { mappings: {}, replaceReason: '' };
export type ImportDraftUpdate = (key: string, change: (draft: ImportDraft) => ImportDraft) => void;

/** Một lựa chọn áp dụng cho tất cả mẫu cùng mã và máy. Xếp loại trên PDF
 * độc lập với việc đã chọn xét nghiệm và lỗi kiểm tra dữ liệu nhập. */
export function groupImportMappings(preview: EqaImportPreview) {
  const rowsByPair = new Map<string, EqaCheckedRowDraft[]>();
  const unpaired: EqaCheckedRowDraft[] = [];
  for (const row of preview.rows) {
    if (!row.code || !row.instrument) {
      unpaired.push(row);
      continue;
    }
    const key = eqaPairKey(row.code, row.instrument);
    const rows = rowsByPair.get(key) ?? [];
    rows.push(row);
    rowsByPair.set(key, rows);
  }

  const pairs = preview.pairs.map((pair) => {
    const key = eqaPairKey(pair.code, pair.instrument);
    const rows = rowsByPair.get(key) ?? [];
    const issues = rows.flatMap(({ ref, sample, errors, warnings }) => {
      const dataErrors = errors.filter((message) => message !== EQA_UNMAPPED_ERROR);
      return dataErrors.length || warnings.length ? [{ ref, sample, errors: dataErrors, warnings }] : [];
    });
    const hasError = issues.some((issue) => issue.errors.length > 0);
    const hasWarning = issues.some((issue) => issue.warnings.length > 0);
    return { key, pair, rows, issues, hasError, hasWarning, needsAction: !pair.test_id || hasError };
  });
  return {
    pairs, unpaired,
    mapped: pairs.filter(({ pair }) => pair.test_id && !pair.mappingIssue).length,
    needsAction: pairs.filter((item) => item.needsAction).length,
    needsReview: pairs.filter((item) => item.hasWarning).length,
  };
}
