// Giữ vùng thông báo trong DOM để trình đọc màn hình nhận biết dòng mới.
import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { toastBottom } from '../lib/toast-position';
import { dismissToast, useToasts } from '../state/toast-store';

const ACTION_BARS = '.nce-editor-actions, .nce-stage-footer, .modal-f';

export function ToastHost() {
  const toasts = useToasts();
  const stackRef = useRef<HTMLDivElement>(null);
  const showing = toasts.length > 0;
  // Chỉ theo dõi trong vài giây có thông báo: cuộn, đổi bước hồ sơ hay mở hộp
  // thoại đều có thể đưa thanh nút vào hoặc ra khỏi góc màn hình.
  useLayoutEffect(() => {
    const stack = stackRef.current;
    if (!stack || !showing) return;
    const margin = parseFloat(getComputedStyle(stack).bottom);
    let frame = 0;
    const place = () => {
      const { left, right, height } = stack.getBoundingClientRect();
      const bars = Array.from(document.querySelectorAll(ACTION_BARS), (bar) => bar.getBoundingClientRect()).filter((box) => box.height > 0);
      stack.style.bottom = `${toastBottom(window.innerHeight, margin, { left, right, height }, bars)}px`;
      frame = requestAnimationFrame(place);
    };
    place();
    return () => { cancelAnimationFrame(frame); stack.style.bottom = ''; };
  }, [showing]);
  const root = document.getElementById('dialogRoot');
  if (!root) return null;
  return createPortal(
    <div className="toast-stack" ref={stackRef} role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={toast.kind === 'ok' ? 'toast' : `toast toast-${toast.kind}`}
          data-toast-kind={toast.kind}
        >
          <span className="toast-icon" aria-hidden="true">{toast.kind === 'ok' ? '✓' : '⚠'}</span>
          <span className="toast-text">{toast.message}</span>
          <button type="button" className="toast-close" aria-label="Đóng thông báo" onClick={() => dismissToast(toast.id)}>✕</button>
        </div>
      ))}
    </div>,
    root,
  );
}
