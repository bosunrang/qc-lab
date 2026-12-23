// Vị trí đáy của chồng thông báo: mặc định sát góc dưới phải, nhưng khi một
// thanh nút (lưu hồ sơ, chân hộp thoại) nằm đúng chỗ đó thì đứng ngay phía trên
// để không che nút.
export interface Box { left: number; right: number; top: number; bottom: number }

/** Trả khoảng cách từ đáy cửa sổ, hoặc `margin` khi không vướng thanh nào. */
export function toastBottom(viewportHeight: number, margin: number, stack: { left: number; right: number; height: number }, bars: readonly Box[]): number {
  let edge = viewportHeight - margin;
  // Từ dưới lên: đứng trên thanh thấp có thể lại chạm thanh cao hơn.
  for (const bar of [...bars].sort((a, b) => b.bottom - a.bottom)) {
    if (bar.right <= stack.left || bar.left >= stack.right) continue;
    if (bar.top < edge && bar.bottom > edge - stack.height) edge = bar.top - margin / 2;
  }
  return edge - stack.height < 0 ? margin : viewportHeight - edge;
}
