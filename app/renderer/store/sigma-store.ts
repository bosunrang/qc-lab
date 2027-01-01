// Zustand store cho trang Six Sigma. Bản nháp giữ dấu phiên bản của kỳ
// đang sửa, kể cả khi danh sách kỳ được tải lại trong lúc người dùng nhập.
import { create } from 'zustand';
import type { QcApi, TestLevel, SigmaPeriodView, SigmaCohortView, IpcResult } from '../../shared/qc-api';

export type SigmaSaveInput = Parameters<QcApi['saveSigmaPeriod']>[0];
export type SigmaLevelSaveInput = SigmaSaveInput['levels'][number];

interface SigmaState {
  testId: string;
  loading: boolean;
  /** Đã có dữ liệu của `testId`: lỗi tải lại chỉ báo, không xoá màn hình. */
  ready: boolean;
  error: string;
  saveTeaConfig: QcApi['saveSigmaTeaConfig'];
  levels: TestLevel[];
  periods: SigmaPeriodView[];
  loadPeriods: (testId: string) => Promise<void>;
  loadCohorts: (testId: string, period: string, levels: number[]) => Promise<SigmaCohortView[]>;
  savePeriod: (input: SigmaSaveInput) => Promise<IpcResult<SigmaPeriodView>>;
  removePeriod: (period: SigmaPeriodView) => Promise<IpcResult<{ id: string }>>;
}

let requestRevision = 0;
/** Lần tải mới nhất. Lần tải bị thay thế chờ nó xong, để thao tác đang đợi số
 * liệu vừa lưu không đối chiếu với danh sách cũ rồi bị bỏ qua. */
let latestLoad: Promise<void> = Promise.resolve();
export const useSigmaStore = create<SigmaState>((set, get) => ({
  testId: '', loading: false, ready: false, error: '',
  /** Nguồn + giá trị TEa: đổi TEa làm mọi kỳ Sigma tính lại, nên nạp lại
   * danh sách kỳ ngay sau khi lưu. */
  saveTeaConfig: async (input) => {
    const result = await window.qcApi.saveSigmaTeaConfig(input);
    if (result.ok && get().testId === input.testId) await get().loadPeriods(input.testId);
    return result;
  },

  levels: [], periods: [],

  loadPeriods: (testId) => latestLoad = (async () => {
    const revision = ++requestRevision;
    // Nạp lại cùng xét nghiệm (sau khi lưu, hay khi QC đổi) thì giữ danh sách
    // kỳ đang hiện: xoá trắng làm vùng làm việc unmount và mất chữ đang gõ.
    if (get().testId !== testId || !get().ready) set({ testId, loading: !!testId, ready: false, error: '', levels: [], periods: [] });
    if (!testId) return;
    try {
      // Công bố cùng lượt để tránh ghép kỳ mới với mức QC từ cấu hình cũ.
      const [periods, levels] = await Promise.all([
        window.qcApi.listSigmaPeriods(testId, 'operational'),
        window.qcApi.listTestLevels(testId),
      ]);
      if (revision === requestRevision) set({ levels, periods: periods.filter(period => period.testId === testId), loading: false, ready: true, error: '' });
    } catch {
      if (revision === requestRevision) set({ loading: false, error: 'Không tải được dữ liệu Sigma. Vui lòng thử lại.' });
    }
    if (revision !== requestRevision) await latestLoad;
  })(),
  loadCohorts: (testId, period, levels) => window.qcApi.listSigmaCohorts(testId, period, levels),

  removePeriod: async ({ id, testId, revision }) => {
    const result = await window.qcApi.removeSigmaPeriod({ data: { id, expectedRevision: revision } });
    if ((result.ok || result.error.code === 'stale-sigma-period') && get().testId === testId) await get().loadPeriods(testId);
    return result;
  },
  savePeriod: async (input) => {
    const result = await window.qcApi.saveSigmaPeriod(input);
    if ((result.ok || result.error.code === 'stale-sigma-period') && get().testId === input.testId) await get().loadPeriods(input.testId);
    return result;
  },
}));


