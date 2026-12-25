// Zustand store cho trang So sánh hoá chất — chỉ ReagentPage.tsx dùng. Mọi
// hàm ghi trả `IpcResult` để form hiển thị đúng lỗi của chính nó.
import { create } from 'zustand';
import type { ReagentComparisonView, IpcResult } from '../../shared/qc-api';

interface ReagentState {
  comparisons: ReagentComparisonView[];
  load: () => Promise<void>;
  create: (name: string, unit: string) => Promise<IpcResult<ReagentComparisonView>>;
  saveMetadata: (id: string, data: Record<string, unknown>, expectedVersion: string) => Promise<IpcResult<ReagentComparisonView>>;
  saveRows: (id: string, rows: [string, string][], expectedVersion: string) => Promise<IpcResult<ReagentComparisonView>>;
  remove: (id: string, expectedVersion: string) => Promise<IpcResult<{ id: string }>>;
}

let readVersion = 0;
export const useReagentStore = create<ReagentState>((set, get) => ({
  comparisons: [],

  load: async () => {
    const version = ++readVersion;
    const comparisons = await window.qcApi.listReagentComparisons();
    if (version === readVersion) set({ comparisons });
  },
  create: async (name, unit) => {
    const result = await window.qcApi.createReagentComparison({ data: { name, unit } });
    if (result.ok) await get().load();
    return result;
  },
  // Không tự nạp lại sau khi ghi (kế hoạch kiến trúc D.1): main báo `reagent_tests`
  // sau commit và trang So sánh hoá chất nạp lại qua `useStoreInvalidation` — tự nạp ở đây làm
  // danh sách nạp HAI lần. Không chỗ gọi nào đọc danh sách ngay sau `await`.
  // Riêng `create` vẫn tự nạp: trang chọn ngay phép so sánh mới theo id.
  saveMetadata: async (id, data, expectedVersion) => {
    const result = await window.qcApi.saveReagentMetadata({ id, data, expectedVersion });
    if (result.ok) set(state => ({ comparisons: state.comparisons.map(item => item.id === id ? result.data : item) }));
    return result;
  },
  saveRows: async (id, rows, expectedVersion) => {
    const result = await window.qcApi.saveReagentRows({ id, rows, expectedVersion });
    // Phản ánh ngay cặp đã lưu khi người dùng chuyển nhanh sang ô tiếp theo.
    if (result.ok) set(state => ({ comparisons: state.comparisons.map(item => item.id === id ? result.data : item) }));
    return result;
  },
  remove: async (id, expectedVersion) => {
    const result = await window.qcApi.removeReagentComparison({ id, expectedVersion });
    if (result.ok) set(state => ({ comparisons: state.comparisons.filter(item => item.id !== id) }));
    else if (result.error.code === 'stale') await get().load();
    return result;
  },
}));


