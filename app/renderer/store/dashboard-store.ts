import { create } from 'zustand';
import { dashboardNceOverdue, operationalDashboardSummaries, type OverdueAction } from '../view-models/dashboard-view-model';
import type { TestSummary } from '../../shared/qc-api';

let loadRevision = 0;

interface DashboardState {
  asOf: string;
  updatedAt: number | null;
  testSummaries: TestSummary[];
  overdueActions: OverdueAction[];
  loading: boolean;
  /** Lỗi của lần nạp gần nhất; trang hiện thông báo kèm nút Thử lại. */
  error: string | null;
  load: (day?: string) => Promise<void>;
}

export const useDashboardStore = create<DashboardState>((set) => ({
  asOf: '',
  updatedAt: null,
  testSummaries: [],
  overdueActions: [],
  loading: true,
  error: null,

  // Bắt lỗi tại đây: `loading` khởi tạo `true`, nên nếu một lệnh IPC lỗi mà
  // không hạ cờ này thì Tổng quan treo mãi ở màn hình "Đang chuẩn bị dữ liệu".
  load: async (day = '') => {
    const revision = ++loadRevision;
    // Thông báo đổi dữ liệu có thể đến liên tiếp; chỉ lượt mới nhất được
    // thay dữ liệu hoặc lỗi để phản hồi chậm không đưa Tổng quan về bản cũ.
    const commit = (partial: Partial<DashboardState>) => { if (revision === loadRevision) set(partial); };
    try {
      const data = await loadDashboard();
      commit({ ...data, asOf: day, updatedAt: Date.now(), loading: false, error: null });
    } catch (error) {
      commit({ loading: false, error: error instanceof Error && error.message ? error.message : 'Không rõ nguyên nhân.' });
    }
  },
}));

async function loadDashboard() {
  const [allSummaries, nceRecords, tests, panels] = await Promise.all([
    window.qcApi.listTestSummaries(),
    window.qcApi.listNceSummary(),
    window.qcApi.listTests(),
    window.qcApi.listPanels(),
  ]);
  const testSummaries = operationalDashboardSummaries(allSummaries, tests, panels);
  const testNameById = new Map(tests.map(t => [t.id, t.name]));
  const overdueActions = nceRecords
    .map(record => ({ record, info: dashboardNceOverdue(record) }))
    .filter(item => item.info.overdue || item.record.review_due_today)
    .sort((a, b) => b.info.days - a.info.days)
    .map(({ record, info }) => ({
      ...record,
      testName: (record.test_id && testNameById.get(record.test_id)) || '—',
      overdueDays: info.days,
      overdueLabel: info.label,
      owner: info.owner,
    }));
  return { testSummaries, overdueActions };
}


