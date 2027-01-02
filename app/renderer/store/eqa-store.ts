// Zustand store cho trang Phân tích ngoại kiểm. Mọi hàm ghi trả `IpcResult`
// để form hiện đúng lỗi của chính nó; không tự nạp lại sau khi ghi — main báo
// `eqa_rounds` sau commit và trang nạp lại qua `useStoreInvalidation`.
import { create } from 'zustand';
import type { EqaImportInput, EqaInstrumentGridRow, EqaImportPreview, EqaProgramOption, EqaRoundRow, EqaRoundView, EqaScheduleInput, EqaScheduleRow, EqaSubmissionChange, EqaSeriesView, IpcResult } from '../../shared/qc-api';

interface EqaState {
  rounds: EqaRoundRow[];
  /** Lịch đợt và hạn nộp; trạng thái do main suy ra. */
  schedule: EqaScheduleRow[];
  programs: EqaProgramOption[];
  /** Vị trí cuộn của danh sách xét nghiệm trong màn phân tích. */
  analysisListScroll: { scopeKey: string; top: number } | null;
  setAnalysisListScroll: (scopeKey: string, top: number) => void;
  loading: boolean;
  /** Đã nạp xong ít nhất một lần (thành công hay lỗi): trước đó danh sách rỗng
   * nghĩa là "chưa biết", không phải "chưa có kỳ nào". */
  loaded: boolean;
  error: string;
  load: () => Promise<void>;
  get: (id: string) => Promise<EqaRoundView | null>;
  series: (testId: string) => Promise<EqaSeriesView | null>;
  /** Lưới z của một máy trong một chương trình–năm (bản đồ z). */
  instrumentGrid: (programId: string, year: number, instrumentId: string) => Promise<EqaInstrumentGridRow[]>;
  preview: (data: EqaImportInput) => Promise<IpcResult<EqaImportPreview>>;
  importRound: (data: EqaImportInput) => Promise<IpcResult<EqaRoundView>>;
  cancel: (id: string, expectedVersion: number, reason: string) => Promise<IpcResult<EqaRoundView>>;
  saveSchedule: (data: EqaScheduleInput, row: EqaScheduleRow | null) => Promise<IpcResult<EqaScheduleRow>>;
  /** Mỗi máy gửi riêng trạng thái đã đổi; lịch không khai máy gửi một dòng có mã máy rỗng. */
  markSubmitted: (row: EqaScheduleRow, changes: EqaSubmissionChange[]) => Promise<IpcResult<EqaScheduleRow>>;
  removeSchedule: (row: EqaScheduleRow) => Promise<IpcResult<{ id: string }>>;
}

let loadRevision = 0;
export const useEqaStore = create<EqaState>((set) => ({
  rounds: [],
  schedule: [],
  programs: [],
  analysisListScroll: null,
  setAnalysisListScroll: (scopeKey, top) => set({ analysisListScroll: { scopeKey, top } }),
  loading: false,
  loaded: false,
  error: '',
  load: async () => {
    const revision = ++loadRevision;
    set({ loading: true, error: '' });
    try {
      const [rounds, schedule, programs] = await Promise.all([
        window.qcApi.listEqaRounds(), window.qcApi.listEqaSchedule(), window.qcApi.listEqaPrograms(),
      ]);
      // Lượt tải cũ không được thay dữ liệu hoặc hạ cờ của lượt đang chờ.
      if (revision !== loadRevision) return;
      set({ rounds, schedule, programs, loading: false, loaded: true });
    } catch (error) {
      if (revision === loadRevision) set({ loading: false, loaded: true, error: error instanceof Error ? error.message : 'Không tải được danh sách đợt ngoại kiểm.' });
    }
  },
  get: (id) => window.qcApi.getEqaRound(id),
  series: (testId) => window.qcApi.getEqaSeries(testId),
  instrumentGrid: (programId, year, instrumentId) => window.qcApi.getEqaInstrumentGrid({ programId, year, instrumentId }),
  preview: (data) => window.qcApi.previewEqaImport({ data }),
  importRound: (data) => window.qcApi.importEqaRound({ data }),
  cancel: (id, expectedVersion, reason) => window.qcApi.cancelEqaRound({ data: { id, expectedVersion, reason } }),
  saveSchedule: (data, row) => window.qcApi.saveEqaSchedule({ id: row?.id, expectedVersion: row?.edit_version, data }),
  markSubmitted: (row, changes) => window.qcApi.markEqaSubmitted({ data: row.instruments.length
    ? { id: row.id, changes } : { id: row.id, submitted: changes[0].submitted, submittedDate: changes[0].submittedDate, expectedSubmittedAt: changes[0].expectedSubmittedAt } }),
  removeSchedule: (row) => window.qcApi.removeEqaSchedule({ data: { id: row.id, expectedVersion: row.edit_version } }),
}));
