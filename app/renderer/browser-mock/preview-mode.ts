/** Chỉ mở kho dữ liệu mẫu khi người dùng chọn rõ bộ mẫu trên đường dẫn. */
export function previewMode({ search }: Pick<Location, 'search'>) {
  const selected = new URLSearchParams(search).get('demo');
  if (selected === 'lab' || selected === 'qc') return selected;
  return 'preview';
}

/** Chỉ dọn kho và phiên của bộ mẫu năm đã gỡ. Giữ nguyên kho gốc và mẫu tháng 11. */
export function removeRetiredYearSample(): void {
  const url = new URL(window.location.href);
  if (url.searchParams.get('demo') === 'year') {
    url.searchParams.delete('demo');
    window.history.replaceState(window.history.state, '', url);
  }
  try {
    window.sessionStorage.removeItem('qclab-lab-year-2026-session');
  } catch { /* Trình duyệt có thể chặn lưu phiên. */ }
  try {
    // Khi tab cũ còn giữ kết nối, trình duyệt sẽ xoá sau khi kết nối đó đóng.
    const request = window.indexedDB.deleteDatabase('qclab-lab-year-2026');
    request.onerror = () => console.warn('Chưa xoá được kho mẫu năm. Sẽ thử lại khi mở bản xem trước.');
  } catch { /* Vẫn cho phép mở bản xem trước khi IndexedDB bị chặn. */ }
}
