// Danh mục dùng chung (máy, xét nghiệm, lô, nhóm lô, Panel, TEa tham chiếu,
// tóm tắt xét nghiệm) — tự nạp khi trang mở và tự nạp lại khi đúng bảng nó
// phụ thuộc đổi (kế hoạch kiến trúc D.3). Trước 2026-09-26 mỗi trang tự chép
// danh sách bảng cần nghe, và nhiều trang chép thiếu: Nhập QC chỉ nạp danh mục
// lô/nhóm lô/Panel một lần lúc mở, nên quản trị viên đổi lô trên máy chính
// thì cây và cột nhập của KTV ở máy trạm vẫn giữ dữ liệu cũ.
//
// State vẫn ở `manage-store`/`westgard-store`; hook này chỉ gom việc nạp và
// danh sách bảng về MỘT nơi.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useManageStore } from '../store/manage-store';
import { useWestgardStore } from '../store/westgard-store';
import { onStoreChanged } from './store-events';

/** Các bảng mà `listTestSummaries` đọc hoặc dùng để đánh giá Westgard: điểm,
 * xét nghiệm, Mean/SD, máy (tên hiển thị), lô, nhóm lô, Panel, chuyển lô,
 * thiết lập luật của xét nghiệm và mốc khắc phục (`nce_cuts`). */
export const SUMMARY_TABLES = ['qc_points', 'tests', 'tea_refs', 'test_levels', 'instruments', 'nce_cuts', 'qc_lots', 'lot_groups', 'qc_panels', 'qc_panel_tests', 'lot_transitions', 'app_meta'];

const CATALOG = {
  instruments: { tables: ['instruments'], load: () => useManageStore.getState().loadInstruments() },
  tests: { tables: ['tests'], load: () => useManageStore.getState().loadTests() },
  // Lưu nhóm lô ghi lại `qc_lots.group_id`, nên hai danh mục này nghe cả hai bảng.
  lots: { tables: ['qc_lots', 'lot_groups'], load: () => useManageStore.getState().loadLots() },
  lotGroups: { tables: ['lot_groups', 'qc_lots'], load: () => useManageStore.getState().loadLotGroups() },
  panels: { tables: ['qc_panels', 'qc_panel_tests'], load: () => useManageStore.getState().loadPanels() },
  teaRefs: { tables: ['tea_refs'], load: () => useManageStore.getState().loadTeaRefs() },
  lotTransitions: { tables: ['lot_transitions'], load: () => useManageStore.getState().loadLotTransitions() },
  plannedTargets: { tables: ['planned_targets', 'test_levels'], load: () => useManageStore.getState().loadPlannedTargets() },
  summaries: { tables: SUMMARY_TABLES, load: () => useWestgardStore.getState().loadSummaries() },
} satisfies Record<string, { tables: readonly string[]; load: () => unknown }>;

export type CatalogKey = keyof typeof CATALOG;

/** Bảng mà một danh mục phụ thuộc — để test và trang khác đối chiếu. */
export function catalogTables(key: CatalogKey): readonly string[] {
  return CATALOG[key].tables;
}

/** Danh mục đã nạp thành công ít nhất một lần trong phiên: quay lại trang thì
 * dữ liệu trong store đã có, không hiện "Đang tải…" lần nữa. */
const loadedOnce = new Set<CatalogKey>();

/** Trạng thái lần nạp đầu (và lần "Thử lại"). Trang dùng nó để không báo
 * "Chưa có xét nghiệm" khi dữ liệu còn đang về hoặc nạp lỗi (U30, đánh giá
 * 2026-11-09): store khởi tạo mảng rỗng nên không phân biệt được "rỗng thật"
 * với "chưa nạp".
 *
 * `error` chỉ là trạng thái khi CHƯA từng có đủ dữ liệu. Đã nạp đủ một lần thì
 * tải lại ngầm bị lỗi vẫn giữ `ready` kèm `error` khác rỗng: trang báo bằng
 * `RefreshNotice` và giữ nguyên nội dung, không gỡ hộp thoại đang nhập dở. */
export interface CatalogStatus {
  state: 'loading' | 'ready' | 'error';
  error: string;
  retry: () => void;
}

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

export function useCatalog(keys: readonly CatalogKey[]): CatalogStatus {
  const keysKey = keys.join(',');
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const [status, setStatus] = useState<{ state: CatalogStatus['state']; error: string }>(
    () => ({ state: keys.every((key) => loadedOnce.has(key)) ? 'ready' : 'loading', error: '' }));
  const attempt = useRef(0);
  const failures = useRef(new Map<CatalogKey, string>());
  const publish = useCallback(() => {
    const [error = ''] = failures.current.values();
    const complete = keysRef.current.every((key) => loadedOnce.has(key));
    setStatus({ state: complete ? 'ready' : error ? 'error' : 'loading', error });
  }, []);
  const loadAll = useCallback(async () => {
    const mine = ++attempt.current;
    const current = keysRef.current;
    if (!current.every((key) => loadedOnce.has(key))) setStatus({ state: 'loading', error: '' });
    const results = await Promise.allSettled(current.map(async (key) => { await CATALOG[key].load(); loadedOnce.add(key); }));
    if (mine !== attempt.current) return;
    failures.current.clear();
    results.forEach((result, index) => { if (result.status === 'rejected') failures.current.set(current[index], errorText(result.reason)); });
    publish();
  }, [publish]);
  useEffect(() => {
    void loadAll();
    const revisions = new Map<CatalogKey, number>();
    return onStoreChanged((payload) => {
      // Mỗi danh mục nạp lại đúng một lần cho một thông báo, và chỉ khi bảng
      // nó phụ thuộc có trong thông báo đó.
      for (const key of keysRef.current) {
        if (!payload.tables.includes('*') && !CATALOG[key].tables.some((table) => payload.tables.includes(table))) continue;
        const mine = attempt.current;
        const revision = (revisions.get(key) ?? 0) + 1;
        revisions.set(key, revision);
        const latest = () => mine === attempt.current && revisions.get(key) === revision;
        void CATALOG[key].load().then(() => {
          // Danh mục vừa lỗi nay đã tải lại được: tự bỏ thông báo.
          if (latest() && failures.current.delete(key)) { loadedOnce.add(key); publish(); }
        }, (error: unknown) => {
          if (!latest()) return;
          failures.current.set(key, errorText(error));
          publish();
        });
      }
    });
  }, [keysKey, loadAll, publish]);
  // Unmount giữa chừng: kết quả của lần nạp cũ không ghi vào state nữa.
  useEffect(() => () => { attempt.current++; }, []);
  return { ...status, retry: () => { void loadAll(); } };
}
