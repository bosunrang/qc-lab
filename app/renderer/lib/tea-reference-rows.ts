import { TEA_CATALOG } from '../../main/domain/tea-catalog';
import type { TeaRef } from '../../shared/qc-api';

export function normalizeTeaKey(value: string) { return value.trim().toLocaleLowerCase('vi'); }

const catalogIds = new Set(TEA_CATALOG.map(item => item.id));
const catalogNames = new Set(TEA_CATALOG.map(item => normalizeTeaKey(item.name)));
const orderedCatalog = [...TEA_CATALOG].sort((left, right) =>
  left.section.localeCompare(right.section, 'vi') || left.name.localeCompare(right.name, 'vi'));

/** Cấu hình chung và So sánh hoá chất dùng cùng danh mục, kể cả mục tự thêm của phòng xét nghiệm. */
export function teaReferenceRows(refs: readonly TeaRef[]) {
  return [...orderedCatalog, ...refs.filter(ref => !catalogNames.has(normalizeTeaKey(ref.name)))];
}

/** Bảng TEa hiện cả dòng tự thêm trùng tên danh mục, để người dùng thấy số và xoá được. */
export function teaTableRows(refs: readonly TeaRef[]) {
  return [...orderedCatalog, ...refs.filter(ref => ref.analyte_id ? !catalogIds.has(ref.analyte_id) : !catalogNames.has(normalizeTeaKey(ref.name)))];
}
