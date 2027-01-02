import { useState } from 'react';
import { pageBounds } from '../../components/Pagination';

/** Chỉ thu trang khi đã nhận danh sách mới. Đang tải lại khác với danh sách rỗng. */
export function useEqaListPage<T>(rows: readonly T[] | undefined, pageSize: number) {
  const [requested, setPage] = useState(1);
  const total = rows?.length ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requested, pageCount);
  if (rows && page !== requested) setPage(page);
  const { from, to } = pageBounds(page, pageSize, total);
  return {
    visible: rows?.slice(from - 1, to) ?? [],
    pagination: { page, pageCount, from, to, total },
    setPage,
  };
}
