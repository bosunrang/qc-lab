type Fields = Record<string, unknown>;

/** So với lúc mở, kể cả khi bước khác vừa đổi hạn. Không lấy bản nháp đã
 * ghép dữ liệu mới làm nguồn ghi. Giá trị null là ô chưa chọn trên biểu mẫu. */
export function dossierEditorPatch(opened: Fields, values: Fields, currentDueDate: string) {
  const patch = Object.fromEntries(Object.entries(values).filter(([key, value]) => {
    if (value === null || Object.is(opened[key], value)) return false;
    return typeof value !== 'object' || JSON.stringify(opened[key]) !== JSON.stringify(value);
  }));
  const dueConflict = typeof patch.dueDate === 'string' && opened.dueDate !== currentDueDate && patch.dueDate !== currentDueDate;
  return { patch, dueConflict };
}
