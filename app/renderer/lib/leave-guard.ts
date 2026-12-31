import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';

/** Hỏi trước khi rời màn hình còn thay đổi chưa lưu, kể cả nút quay lại. */
export function useLeaveGuard(isDirty: () => boolean, ask: () => boolean | Promise<boolean>) {
  const blocker = useBlocker(isDirty);
  const asking = useRef(false);
  const latest = useRef({ isDirty, ask });
  useEffect(() => { latest.current = { isDirty, ask }; });
  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    void Promise.resolve(latest.current.ask()).then(leave => {
      asking.current = false;
      if (leave) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker]);
  useEffect(() => {
    // Cửa sổ Electron được ẩn xuống khay khi đóng. Trình duyệt cần
    // cảnh báo riêng khi tải lại trang hoặc đóng thẻ.
    if (location.protocol === 'file:') return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!latest.current.isDirty()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
}
