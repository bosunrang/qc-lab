import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';
import { guardUnload } from './unload-guard';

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
  useEffect(() => guardUnload(() => latest.current.isDirty()), []);
}
