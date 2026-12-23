import { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react';

// Trang lấy ngày một lần, các biểu mẫu con dùng lại cùng mốc của máy chủ.
export const BusinessDayContext = createContext('');
export function usePageDay() {
  return useContext(BusinessDayContext);
}

// Hẹn đúng nửa đêm của máy chủ. Kiểm tra nhẹ định kỳ để nhận cả thay đổi
// đồng hồ và máy vừa thức dậy mà không cần tải lại toàn bộ dữ liệu mỗi phút.
export function useBusinessDay() {
  const [today, setToday] = useState('');
  const [clockError, setError] = useState('');
  const pending = useRef<Promise<string> | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const active = useRef(false);
  const refreshDay = useCallback(function check(): Promise<string> {
    if (pending.current) return pending.current;
    window.clearTimeout(timer.current);
    let delay = 15000;
    pending.current = window.qcApi.getBusinessClock().then(clock => {
      delay = Math.min(clock.untilMidnight + 50, 60000);
      setToday(clock.today);
      setError('');
      return clock.today;
    }).catch(() => {
      setError('Chưa xác nhận được ngày làm việc với máy chủ.');
      return '';
    }).finally(() => {
      pending.current = undefined;
      if (active.current) timer.current = window.setTimeout(check, delay);
    });
    return pending.current;
  }, []);

  useEffect(() => {
    active.current = true;
    const resume = () => { if (!document.hidden) void refreshDay(); };
    void refreshDay();
    window.addEventListener('focus', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      active.current = false;
      window.clearTimeout(timer.current);
      window.removeEventListener('focus', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [refreshDay]);
  return { today, clockError, refreshDay };
}
