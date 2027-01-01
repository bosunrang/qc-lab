import { create } from 'zustand';
import type { TestSummary, LevelAnalysis, RuleSetting, TestRuleSettings } from '../../shared/qc-api';

// `analysisByLevel` + `loadAnalysis(testId, levels)` nạp MỌI mức của một xét
// nghiệm trong 1 lượt — cùng quy ước `entry-store.ts` đã dùng, vì trang
// Phân tích Westgard hiển thị 1 panel cho mỗi mức chứ không phải 1 mức đang
// chọn. Luật áp dụng gắn với xét nghiệm và số mức QC đang vận hành.
interface WestgardState {
  summaries: TestSummary[];
  analysisTestId: string;
  analysisKey: string;
  analysisLoading: boolean;
  analysisError: string;
  analysisByLevel: Record<number, LevelAnalysis>;
  ruleSettings: RuleSetting[];
  assayRules: TestRuleSettings | null;
  rulesError: string;
  rulesLoading: boolean;
  /** Số mức QC của xét nghiệm đang xem: luật chưa đặt riêng theo mặc định của nhóm số mức này (WG-26). */
  ruleLevelCount: number;
  loadSummaries: () => Promise<void>;
  loadAnalysis: (testId: string, levels: number[], key?: string) => Promise<void>;
  loadRuleSettings: (levelCount?: number, testId?: string) => Promise<void>;
}

let analysisRevision = 0;
let summaryRevision = 0;
let rulesRevision = 0;

export const useWestgardStore = create<WestgardState>((set, get) => ({
  summaries: [],
  analysisTestId: '', analysisKey: '',
  analysisLoading: false,
  analysisError: '',
  analysisByLevel: {},
  assayRules: null, ruleSettings: [], ruleLevelCount: 2, rulesError: '', rulesLoading: false,

  loadSummaries: async () => {
    const revision = ++summaryRevision;
    const summaries = await window.qcApi.listTestSummaries();
    if (revision === summaryRevision) set({ summaries });
  },
  loadAnalysis: async (testId, levels, key = levels.join(',')) => {
    const revision = ++analysisRevision;
    // Nạp lại CÙNG xét nghiệm (vừa có điểm mới, đổi luật…) thì giữ phân tích
    // đang hiện cho tới khi bản mới về: xoá trắng làm cả trang đổi sang
    // "Đang tải phân tích…" và mất vị trí cuộn. Chỉ xoá khi đổi xét nghiệm.
    const keep = get().analysisTestId === testId && get().analysisKey === key && !get().analysisError;
    const loading = !!testId && levels.length > 0;
    set({ analysisTestId: testId, analysisKey: key, analysisLoading: loading, analysisError: '',
      analysisByLevel: loading && keep ? get().analysisByLevel : {} });
    if (!loading) return;
    try {
      const results = await Promise.all(levels.map((level) => window.qcApi.analyzeLevel(testId, level)));
      if (revision !== analysisRevision) return;
      const analysisByLevel: Record<number, LevelAnalysis> = {};
      levels.forEach((level, i) => { analysisByLevel[level] = results[i]; });
      set({ analysisByLevel, analysisLoading: false });
    } catch {
      if (revision === analysisRevision) set({ analysisByLevel: {}, analysisLoading: false, analysisError: 'Không tải được phân tích. Vui lòng thử lại.' });
    }
  },
  loadRuleSettings: async (levelCount, testId) => {
    const count = levelCount ?? get().ruleLevelCount;
    const revision = ++rulesRevision;
    set({ ruleLevelCount: count, rulesLoading: true, rulesError: '', assayRules: null, ruleSettings: [] });
    try {
      const { rules, assay } = await window.qcApi.listRuleSettings(count, testId);
      if (testId && assay?.testId !== testId) throw new Error('Không khớp xét nghiệm.');
      if (revision === rulesRevision) set({ assayRules: assay ?? null, ruleSettings: rules, rulesLoading: false });
    } catch {
      if (revision === rulesRevision) set({ rulesLoading: false, rulesError: 'Không tải được cấu hình luật Westgard.' });
    }
  },
}));


