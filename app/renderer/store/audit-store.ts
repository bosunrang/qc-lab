import { create } from 'zustand';
import type { ActivityArchivePreview, ActivityPage, IpcResult } from '../../shared/qc-api';

const AUDIT_PAGE_SIZE = 50;
const EMPTY_PAGE: ActivityPage = { page: 1, pageCount: 1, offset: 0, rows: [], resultFrom: 0, resultTo: 0, filteredCount: 0, total: 0 };

/** Kết luận chuỗi hash, không phải kết quả cổng quyền. Các hàm đọc nhật ký
 * đều chỉ dành cho quản trị ở main nên trả `IpcResult<T>` bọc ngoài. */
export type ChainVerifyView = { ok: boolean; checked: number; unhashed: number; brokenIndex: number; reason: string };
export type AuditPeriod = 'all' | 'today' | 'range';
let loadEpoch = 0;
let refreshOptions = true;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

interface AuditState {
  result: ActivityPage;
  filtering: boolean;
  revision: number;
  /** Thông báo khi main từ chối đọc nhật ký (vai trò không phải quản trị).
   * Giữ ở store thay vì nuốt lỗi: trang phải NÓI RA vì sao bảng trống, không
   * hiện "Không có dữ liệu phù hợp" cho một lỗi phân quyền. */
  error: string;
  query: string;
  actors: NonNullable<ActivityPage['actors']>;
  actorKey: string;
  types: string[];
  type: string;
  period: AuditPeriod;
  from: string;
  to: string;
  page: number;
  load: (refresh?: boolean) => Promise<void>;
  setQuery: (query: string) => void;
  setActor: (actorKey: string) => void;
  setType: (type: string) => void;
  setRange: (period: AuditPeriod, from: string, to: string) => void;
  setPage: (page: number) => void;
  clearFilters: () => void;
  exportCsv: () => Promise<IpcResult<string>>;
  previewArchive: (months: 12 | 24 | 36) => Promise<IpcResult<ActivityArchivePreview>>;
  verifyChainNow: () => Promise<IpcResult<ChainVerifyView>>;
  archive: (months: 12 | 24 | 36, previewId: string) => Promise<IpcResult<{ removedCount: number; retainedCount: number; cutoffIso: string }>>;
}

export const useAuditStore = create<AuditState>((set, get) => ({
  result: EMPTY_PAGE,
  filtering: false,
  revision: 0,
  error: '',
  query: '',
  actors: [],
  actorKey: '',
  types: [],
  type: '',
  period: 'all',
  from: '',
  to: '',
  page: 1,

  load: async (refresh = false) => {
    clearTimeout(searchTimer);
    const epoch = ++loadEpoch;
    refreshOptions ||= refresh;
    const { query, actorKey, type, from, to, page } = get();
    try {
      const result = await window.qcApi.queryActivity({ query, actorKey, type, from, to, page, pageSize: AUDIT_PAGE_SIZE, includeOptions: refreshOptions });
      if (epoch !== loadEpoch) return;
      if (!result.ok) {
        refreshOptions = true;
        set({ result: EMPTY_PAGE, filtering: false, actors: [], types: [], error: result.error.message });
        return;
      }
      const { actors, types, ...data } = result.data;
      const revision = get().revision + (refreshOptions ? 1 : 0);
      refreshOptions = false;
      set({ result: data, filtering: false, revision, actors: actors ?? get().actors, types: types ?? get().types, page: data.page, error: '' });
    } catch {
      if (epoch !== loadEpoch) return;
      refreshOptions = true;
      set({ result: EMPTY_PAGE, filtering: false, actors: [], types: [], error: 'Không tải được nhật ký hoạt động.' });
    }
  },
  setQuery: (query) => {
    // Tránh quét toàn bộ nhật ký theo từng phím và bỏ kết quả cũ ngay khi đổi từ khoá.
    ++loadEpoch;
    clearTimeout(searchTimer);
    set({ query, page: 1, filtering: true, result: { ...EMPTY_PAGE, total: get().result.total }, error: '' });
    if (query) searchTimer = setTimeout(() => get().load(), 220);
    else void get().load();
  },
  setActor: (actorKey) => { set({ actorKey, page: 1, filtering: true }); void get().load(); },
  setType: (type) => { set({ type, page: 1, filtering: true }); void get().load(); },
  setRange: (period, from, to) => { set({ period, from, to, page: 1, filtering: true }); void get().load(); },
  setPage: (page) => { set({ page, filtering: true }); void get().load(); },
  clearFilters: () => { set({ query: '', actorKey: '', type: '', period: 'all', from: '', to: '', page: 1, filtering: true }); void get().load(); },
  // Bản CSV nghiệp vụ là toàn bộ chuỗi audit, không theo bộ lọc đang xem.
  exportCsv: () => window.qcApi.exportActivityCsv({}),
  previewArchive: (months) => window.qcApi.previewArchiveActivity({ data: { months } }),
  verifyChainNow: () => window.qcApi.verifyActivityChainNow(),
  archive: async (months, previewId) => {
    const result = await window.qcApi.archiveActivity({ data: { months, previewId } });
    if (result.ok) await get().load(true);
    return result;
  },
}));

