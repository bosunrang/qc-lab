import { useEffect } from 'react';
import { useQcSelection } from './useQcSelection';

/** Chuẩn hoá để tìm: bỏ dấu tiếng Việt (kể cả đ/Đ), hạ chữ thường. */
export function normalizeSearch(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

export interface TestSelectionOptions<T> {
  machineId: string;
  items: readonly T[];
  idOf: (item: T) => string;
  allowAll?: boolean;
}

export function useTestSelection<T>({ machineId, items, idOf, allowAll = false }: TestSelectionOptions<T>) {
  const shared = useQcSelection();
  const sameMachine = shared.machineId === machineId;
  const chosenId = sameMachine && !(allowAll && shared.reportAll) ? shared.testId : '';
  const selectedId = items.some((item) => idOf(item) === chosenId)
    ? chosenId
    : !allowAll && items.length ? idOf(items[0]) : '';
  const { testId, selectTest } = shared;
  // Hai thẻ phân tích dùng chung xét nghiệm đầu tiên, báo cáo vẫn mặc định xem tất cả.
  useEffect(() => {
    if (sameMachine && !testId && selectedId) selectTest(machineId, selectedId, true);
  }, [sameMachine, machineId, testId, selectedId, selectTest]);
  return { selectedId, select: (id: string) => selectTest(machineId, id) };
}
