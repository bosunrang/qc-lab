// Nạp điểm và kết luận của mọi mức trong một lượt, theo tháng nhập và
// khoảng biểu đồ. Main giữ toàn bộ ngữ cảnh đánh giá Westgard.
import { create } from 'zustand';
import type { TestLevel, EntryWindow, EntryWindowRequest, QcPointView, IpcResult, RangeCandidateView, QcRunConclusionChange, ApplyRangeChange, RangeChange } from '../../shared/qc-api';
import { useAuthStore } from './auth-store';

let rangeRequestSerial = 0;
let dataRequestSerial = 0;

// Trạng thái xem danh mục thuộc phiên đăng nhập, độc lập với bộ đệm điểm QC.
const initialTreeView = {
  selectedTestId: '',
  openTreeMachines: new Set<string>(),
  openTreeGroups: new Set<string>(),
};

export function toggleTreeKey(keys: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(keys);
  if (!next.delete(key)) next.add(key);
  return next;
}

interface EntryState {
  selectedTestId: string;
  openTreeMachines: ReadonlySet<string>;
  openTreeGroups: ReadonlySet<string>;
  selectTreeTest: (testId: string, reveal?: { machineKey: string; groupKey: string }) => void;
  toggleTreeMachine: (key: string) => void;
  toggleTreeGroup: (key: string) => void;
  activeTestId: string | null;
  entryWindow: EntryWindow | null;
  levels: TestLevel[] | null;
  loadedRequest: EntryWindowRequest | null;
  windowError: string | null;
  rangeCandidate: RangeCandidateView | null;
  rangeError: string | null;
  loadTestData: (testId: string, request: EntryWindowRequest) => Promise<void>;
  resetTestData: () => void;
  addPoint: (data: { testId: string; level: number; date: string; val: number; runId?: string; lotNo?: string; note?: string; operatorName?: string; retroReason?: string; expectedTarget?: { mean: number | null; sd: number | null } }) => Promise<IpcResult<QcPointView & { retroChanges: QcRunConclusionChange[] }>>;
  setDayNote: (testId: string, date: string, note: string, expectedNote: string, expectedNotes?: string[]) => Promise<IpcResult<{ note: string; updated: number }>>;
  voidPoint: (
    pointId: string, reason: string, kind: 'analytical' | 'data-entry' | 'other', openNce: boolean,
  ) => Promise<IpcResult<{ id: string; nceId: string | null; reusedAction: boolean; closedNce?: boolean; retroChanges: QcRunConclusionChange[] }>>;
  loadRangeCandidate: (testId: string, level: number) => Promise<void>;
  applyLabRange: (data: ApplyRangeChange) => Promise<IpcResult<RangeCandidateView>>;
  revertManufacturerRange: (data: RangeChange) => Promise<IpcResult<RangeCandidateView>>;
}

export const useEntryStore = create<EntryState>((set, get) => ({
  ...initialTreeView,
  selectTreeTest: (testId, reveal) => set((state) => reveal ? {
    selectedTestId: testId,
    openTreeMachines: new Set(state.openTreeMachines).add(reveal.machineKey),
    openTreeGroups: new Set(state.openTreeGroups).add(reveal.groupKey),
  } : { selectedTestId: testId }),
  toggleTreeMachine: (key) => set((state) => ({ openTreeMachines: toggleTreeKey(state.openTreeMachines, key) })),
  toggleTreeGroup: (key) => set((state) => ({ openTreeGroups: toggleTreeKey(state.openTreeGroups, key) })),

  activeTestId: null,
  entryWindow: null,
  levels: null,
  loadedRequest: null,
  windowError: null,
  rangeCandidate: null,
  rangeError: null,

  loadTestData: async (testId, request) => {
    const serial = ++dataRequestSerial;
    if (get().activeTestId !== testId) {
      ++rangeRequestSerial;
      set({ activeTestId: testId, entryWindow: null, loadedRequest: null, levels: null,
        rangeCandidate: null, rangeError: null, windowError: null });
    }
    try {
      // Chỉ công bố nhãn mức, lô và điểm của cùng lượt tải. Lượt cũ về chậm
      // không được ghép nhãn mức cũ với dữ liệu mới trên bảng nhập.
      const [entryWindow, levels] = await Promise.all([
        window.qcApi.getEntryWindow(testId, request), window.qcApi.listTestLevels(testId),
      ]);
      if (serial === dataRequestSerial) set({ entryWindow, levels, loadedRequest: request, windowError: null });
    } catch {
      if (serial === dataRequestSerial) set({ windowError: 'Không tải được dữ liệu QC trong khoảng xem.' });
    }
  },

  resetTestData: () => {
    dataRequestSerial += 1;
    rangeRequestSerial += 1;
    set({
      activeTestId: null, entryWindow: null, levels: null, loadedRequest: null, windowError: null,
      rangeCandidate: null, rangeError: null,
    });
  },

  // Ba lệnh ghi dưới đây KHÔNG tự nạp lại. Main báo `qc_points` đổi kèm
  // testId, và EntryPage nạp lại toàn bộ mức của xét nghiệm (một điểm mới có
  // thể kích hoạt luật chéo mức ở mức kia), dải QC và cây xét nghiệm qua
  // `useStoreInvalidation`. Trước 2026-09-26 store tự nạp thêm một lượt, kèm
  // một lần `listTestSummaries()` chỉ để lấy danh sách mức: mỗi điểm nhập vào
  // làm main tính Westgard cho mọi xét nghiệm hai lần.
  setDayNote: async (testId, date, note, expectedNote, expectedNotes) => window.qcApi.setDayNote({ data: { testId, date, note, expectedNote, expectedNotes } }),
  addPoint: async (data) => window.qcApi.addPoint({ data }),
  voidPoint: async (pointId, reason, kind, openNce) => window.qcApi.voidPoint({ data: { pointId, reason, kind, openNce } }),
  loadRangeCandidate: async (testId, level) => {
    const request = ++rangeRequestSerial;
    // Nạp lại cùng mức sau một lần ghi thì giữ dải đang hiện tới khi có kết
    // quả mới, để khung dải QC không chớp trống. Đổi mức thì mới xoá.
    const current = get().rangeCandidate;
    if (!current || current.testId !== testId || current.level !== level) set({ rangeCandidate: null, rangeError: null });
    try {
      const result = await window.qcApi.getRangeCandidate(testId, level);
      if (request !== rangeRequestSerial) return;
      set(result.ok ? { rangeCandidate: result.data, rangeError: null } : { rangeCandidate: null, rangeError: result.error.message });
    } catch {
      if (request === rangeRequestSerial) set({ rangeCandidate: null, rangeError: 'Không tải được dải kiểm soát.' });
    }
  },
  // Main phát thay đổi test_levels sau khi ghi. Dùng chung luồng tải với
  // các máy khác để kết quả ghi về muộn không thay dải của mức đang xem.
  applyLabRange: (data) => window.qcApi.applyLabRange({ data }),
  revertManufacturerRange: (data) => window.qcApi.revertManufacturerRange({ data }),
}));

useAuthStore.subscribe((state, previous) => {
  if (state.user?.id === previous.user?.id) return;
  useEntryStore.getState().resetTestData();
  useEntryStore.setState(initialTreeView);
});


