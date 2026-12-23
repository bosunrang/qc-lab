// Giữ xét nghiệm đang chọn cho Báo cáo và Phân tích Westgard (kế hoạch kiến
// trúc D.8). Phần tìm kiếm nằm trong ô chọn (`TestPicker` → `SearchSelect`),
// nên ở đây chỉ còn bảo đảm lựa chọn luôn là một mục đang có trong danh sách.
import { useEffect, useState } from 'react';

/** Chuẩn hoá để tìm: bỏ dấu tiếng Việt (kể cả đ/Đ), hạ chữ thường. */
export function normalizeSearch(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

export interface TestSelectionOptions<T> {
  items: readonly T[];
  idOf: (item: T) => string;
  allowAll?: boolean;
}

export function useTestSelection<T>({ items, idOf, allowAll = false }: TestSelectionOptions<T>) {
  const [chosenId, setChosenId] = useState('');
  // Khi đổi bộ lọc, quay về tất cả nếu màn hình cho phép, nếu không chọn mục đầu.
  const selectedId = items.some((item) => idOf(item) === chosenId)
    ? chosenId
    : !allowAll && items.length ? idOf(items[0]) : '';
  useEffect(() => { if (selectedId !== chosenId) setChosenId(selectedId); }, [selectedId, chosenId]);
  return { selectedId, select: setChosenId };
}
