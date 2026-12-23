// Phân trang dùng chung cho bảng (U9). Trước đây Nhật ký, Lịch sử Mean/SD và
// danh sách lô mỗi nơi tự dựng một kiểu: nút chữ "‹ Trước" ở hai nơi, nút
// icon vuông ở nơi còn lại, hai bộ CSS khác lề.
import type { ReactNode } from 'react';
import { RowActionButton } from './RowActionButton';

export interface PaginationProps {
  page: number;
  pageCount: number;
  /** Số thứ tự dòng đầu/cuối của trang đang xem (đếm từ 1). */
  from: number;
  to: number;
  total: number;
  /** Đơn vị đếm: "dòng", "điểm", "lô QC"… */
  unit: string;
  /** Tên vùng cho trình đọc màn hình: "Phân trang nhật ký". */
  label: string;
  onPageChange: (page: number) => void;
  /** Chân bảng có nút mũi tên và khoảng kết quả, kể cả khi chỉ có một trang. */
  footer?: boolean;
  footerContent?: ReactNode;
}

/** `from`/`to` của trang `page` khi chia `total` dòng theo cỡ `pageSize`. */
export function pageBounds(page: number, pageSize: number, total: number): { from: number; to: number } {
  const from = (page - 1) * pageSize + 1;
  return { from, to: Math.min(total, page * pageSize) };
}

export function Pagination({ page, pageCount, from, to, total, unit, label, onPageChange, footer, footerContent }: PaginationProps) {
  if (footer) {
    const format = (n: number) => n.toLocaleString('vi-VN');
    return <nav className="table-pagination is-footer" aria-label={label}>
      <span role="status">{format(total ? from : 0)}–{format(to)} / {format(total)} {unit}</span>
      {footerContent}
      <div>
        <RowActionButton kind="previous" label="Trang trước" disabled={page <= 1} onClick={() => onPageChange(page - 1)} />
        <span aria-current="page"><strong>{format(page)}</strong> / {format(pageCount)}</span>
        <RowActionButton kind="next" label="Trang sau" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)} />
      </div>
    </nav>;
  }
  if (pageCount <= 1) return null;
  return <nav className="table-pagination" aria-label={label}>
    <span className="hint" role="status">Hiển thị {from}–{to} / {total} {unit}</span>
    <div>
      <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>‹ Trước</button>
      <b aria-current="page">Trang {page}/{pageCount}</b>
      <button type="button" className="btn ghost sm" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>Sau ›</button>
    </div>
  </nav>;
}
