// Nạp sự kiện máy và tự nạp lại khi sổ, danh mục máy hoặc xét nghiệm đổi.
// Trang sổ bỏ trống `testId` để lấy cả sổ; biểu đồ truyền xét nghiệm đang mở.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { InstrumentEventRow } from '../../shared/qc-api';
import { useStoreInvalidation } from './useStoreInvalidation';

const NONE: InstrumentEventRow[] = [];
const NO_TABLES: string[] = [];

interface Loaded { key: string; rows: InstrumentEventRow[]; ready: boolean; error: string }

/** `testId` rỗng nghĩa là chưa chọn xét nghiệm nên chưa nạp gì. Khi đổi xét
 * nghiệm, vạch của xét nghiệm trước được bỏ ngay, không chờ kết quả mới. */
export function useInstrumentEvents(testId?: string) {
  const key = testId ?? '*';
  const [loaded, setLoaded] = useState<Loaded>({ key: '', rows: NONE, ready: false, error: '' });
  const request = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++request.current;
    if (!key) return;
    try {
      const rows = await window.qcApi.listInstrumentEvents(key === '*' ? {} : { testId: key });
      if (mine === request.current) setLoaded({ key, rows, ready: true, error: '' });
    } catch (error) {
      if (mine !== request.current) return;
      const message = error instanceof Error ? error.message : String(error);
      setLoaded(previous => previous.key === key ? { ...previous, error: message } : { key, rows: NONE, ready: false, error: message });
    }
  }, [key]);
  useEffect(() => { void reload(); }, [reload]);
  // Gỡ trang giữa chừng thì kết quả đang về không ghi vào state nữa.
  useEffect(() => () => { request.current++; }, []);
  useStoreInvalidation(['instrument_events', 'instruments', 'tests'], undefined, () => { void reload(); });
  // Vạch đặt theo các lần chạy trong ngày, nên nhập hoặc huỷ điểm phải đọc lại.
  useStoreInvalidation(testId ? ['qc_points'] : NO_TABLES, testId, () => { void reload(); });
  const current = loaded.key === key;
  return { events: current ? loaded.rows : NONE, ready: current && loaded.ready, error: current ? loaded.error : '', reload };
}
