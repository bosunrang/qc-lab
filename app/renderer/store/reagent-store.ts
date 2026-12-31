// Zustand store cho trang So sánh hoá chất — chỉ ReagentPage.tsx dùng. Mọi
// hàm ghi trả `IpcResult` để form hiển thị đúng lỗi của chính nó.
import { create } from 'zustand';
import type { ReagentComparisonView, ReagentDetails, IpcResult } from '../../shared/qc-api';

interface ReagentState {
  comparisons: ReagentComparisonView[];
  load: () => Promise<void>;
  create: (data: ReagentDetails) => Promise<IpcResult<ReagentComparisonView>>;
  saveMetadata: (id: string, data: Record<string, unknown>, expectedVersion: string) => Promise<IpcResult<ReagentComparisonView>>;
  saveRows: (id: string, rows: [string, string][], expectedVersion: string) => Promise<IpcResult<ReagentComparisonView>>;
  reviewZones: (id: string, expectedVersion: string, reason: string) => Promise<IpcResult<ReagentComparisonView>>;
  finish: (id: string, expectedVersion: string, reason?: string) => Promise<IpcResult<ReagentComparisonView>>;
}

export const useReagentStore = create<ReagentState>((set, get) => {
  let readVersion = 0;

  // Chỉ thay hồ sơ vừa ghi. Phản hồi từ lượt đọc trước đó không được ghi đè
  // phiên bản mới, kể cả khi người dùng đã chuyển sang ô hoặc hồ sơ khác.
  async function applyWrite(write: Promise<IpcResult<ReagentComparisonView>>, creating = false) {
    const result = await write;
    if (result.ok) {
      ++readVersion;
      const row = result.data;
      set(({ comparisons }) => ({
        comparisons: creating
          ? [row, ...comparisons.filter(item => item.id !== row.id)]
          : comparisons.map(item => item.id === row.id ? row : item),
      }));
    }
    return result;
  }

  return {
    comparisons: [],
    load: async () => {
      const version = ++readVersion;
      try {
        const comparisons = await window.qcApi.listReagentComparisons();
        if (version === readVersion) set({ comparisons });
      } catch (error) {
        if (version === readVersion) throw error;
      }
    },
    create: data => applyWrite(window.qcApi.createReagentComparison({ data }), true),
    saveMetadata: (id, data, expectedVersion) =>
      applyWrite(window.qcApi.saveReagentMetadata({ id, data, expectedVersion })),
    saveRows: (id, rows, expectedVersion) =>
      applyWrite(window.qcApi.saveReagentRows({ id, rows, expectedVersion })),
    reviewZones: async (id, expectedVersion, reason) => {
      const result = await applyWrite(window.qcApi.reviewReagentZones({ id, expectedVersion, reason }));
      if (!result.ok && result.error.code === 'stale') await get().load();
      return result;
    },
    finish: async (id, expectedVersion, reason) => {
      const result = await applyWrite(reason === undefined
        ? window.qcApi.closeReagentComparison({ id, expectedVersion })
        : window.qcApi.removeReagentComparison({ id, expectedVersion, reason }));
      if (!result.ok && result.error.code === 'stale') await get().load();
      return result;
    },
  };
});
