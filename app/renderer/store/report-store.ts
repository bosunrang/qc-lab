import { create } from 'zustand';
import type { PeriodLockRow, IpcResult, QcMonthlyReview, QcMonthlyReviewSignature, QcReviewConclusion, ReportForm, ReportFormKind, ReportTemplateSettings } from '../../shared/qc-api';

let reviewRequestSerial = 0;
let lockRequest = 0;
let templateRequest = 0;

interface ReportState {
  locks: PeriodLockRow[];
  locksLoading: boolean;
  locksError: string;
  templateError: string;
  template: ReportTemplateSettings | null;
  loadLocks: () => Promise<void>;
  loadTemplate: () => Promise<void>;
  saveTemplate: (data: ReportForm & { kind: ReportFormKind }) => Promise<IpcResult<ReportTemplateSettings>>;
  lock: (ym: string, note: string, reviewKey?: string) => Promise<IpcResult<PeriodLockRow>>;
  unlock: (ym: string, note: string) => Promise<IpcResult<{ ym: string }>>;
  /** Biên bản xem xét QC tháng đang xem (GV4 mục 2). */
  review: QcMonthlyReview | null;
  reviewLoading: boolean;
  reviewError: string;
  loadReview: (ym: string) => Promise<QcMonthlyReview | null>;
  signReview: (ym: string, conclusion: QcReviewConclusion, note: string, expectedReview: string) => Promise<IpcResult<QcMonthlyReviewSignature>>;
}

export const useReportStore = create<ReportState>((set, get) => ({
  locks: [],
  locksLoading: true,
  locksError: '',
  templateError: '',
  template: null,
  review: null,
  reviewLoading: false,
  reviewError: '',

  loadLocks: async () => {
    const request = ++lockRequest;
    set({ locksLoading: true, locksError: '' });
    try {
      const locks = await window.qcApi.listPeriodLocks();
      if (request === lockRequest) set({ locks, locksLoading: false });
    } catch (error) {
      if (request === lockRequest) set({ locksLoading: false, locksError: error instanceof Error ? error.message : 'Không tải được danh sách kỳ khoá.' });
    }
  },
  loadTemplate: async () => {
    const request = ++templateRequest;
    set({ templateError: '' });
    try {
      const template = await window.qcApi.getReportTemplateSettings();
      if (request === templateRequest) set({ template });
    } catch (error) {
      if (request === templateRequest) set({ templateError: error instanceof Error ? error.message : 'Không tải được biểu mẫu.' });
    }
  },
  saveTemplate: async (data) => {
    const result = await window.qcApi.saveReportTemplateSettings({ data });
    if (result.ok) { ++templateRequest; set({ template: result.data, templateError: '' }); }
    return result;
  },
  // Không tự nạp lại sau khi ghi (kế hoạch kiến trúc D.1): main báo `period_locks`
  // sau commit và trang Báo cáo nạp lại qua `useStoreInvalidation` — tự nạp ở đây làm
  // danh sách nạp HAI lần. Không chỗ gọi nào đọc danh sách ngay sau `await`.
  lock: async (ym, note, reviewKey) => {
    const result = await window.qcApi.lockPeriod({ data: { ym, note, ...(reviewKey ? { acknowledge: true, reviewKey } : {}) } });
    return result;
  },
  unlock: async (ym, note) => {
    const result = await window.qcApi.unlockPeriod({ data: { ym, note } });
    return result;
  },
  loadReview: async (ym) => {
    // Đổi tháng khi lượt trước chưa xong: chỉ lượt mới nhất được hiện.
    const request = ++reviewRequestSerial;
    set({ reviewLoading: true, reviewError: '', ...(get().review?.ym === ym ? {} : { review: null }) });
    try {
      const review = await window.qcApi.getQcMonthlyReview(ym);
      if (request !== reviewRequestSerial) return null;
      set({ review });
      return review;
    } catch (error) {
      if (request === reviewRequestSerial) set({ reviewError: error instanceof Error ? error.message : 'Không tải được biên bản tháng.' });
      throw error;
    } finally {
      if (request === reviewRequestSerial) set({ reviewLoading: false });
    }
  },
  // Main báo `qc_month_reviews` sau khi ký; trang nạp lại qua `useStoreInvalidation`.
  signReview: async (ym, conclusion, note, expectedReview) => window.qcApi.signQcMonthlyReview({ data: { ym, conclusion, note, expectedReview } }),
}));


