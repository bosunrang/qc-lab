/** Trình duyệt hỏi trước khi tải lại hoặc đóng thẻ còn nội dung chưa lưu. Cửa sổ
 * Electron được ẩn xuống khay khi đóng nên không cần. Trả hàm gỡ. */
export function guardUnload(isDirty: () => boolean): () => void {
  if (typeof window === 'undefined' || location.protocol === 'file:') return () => {};
  const warn = (event: BeforeUnloadEvent) => {
    if (!isDirty()) return;
    event.preventDefault();
    event.returnValue = true;
  };
  window.addEventListener('beforeunload', warn);
  return () => window.removeEventListener('beforeunload', warn);
}
