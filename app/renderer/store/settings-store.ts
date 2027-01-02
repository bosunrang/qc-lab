import { create } from 'zustand';
import type {
  LabProfile, IpcResult, LisGatewaySettings, LisImportAnswers, LisImportOutcome, LisQueueRecord, LisQueue, FirebaseSettings,
  FirebaseConnectResult, FirebaseSyncResult, StorageInfo, BackupFileSummary,
  BackupStatus, OperationModeState, AutoBackupStatus,
} from '../../shared/qc-api';
import { isLanStation } from '../lib/runtime';

/** Trang Cài đặt gom 5 nhóm dữ liệu backend độc lập: hồ sơ đơn vị, dung
 * lượng, backup, LIS Gateway, Firebase.
 *
 * Trước 2026-09-10 chỉ 2 nhóm đầu đi qua store, 3 nhóm còn lại được
 * `SettingsPage.tsx` gọi thẳng `window.qcApi` (20 chỗ) và giữ trong
 * `useState` cục bộ. Hệ quả: `useStoreInvalidation()` không chạm tới được —
 * dữ liệu đổi ở nơi khác (hoặc do chính thao tác backup/reset ở đây) không
 * làm trang tự cập nhật, và không có chỗ nào khác dùng lại được các thao tác
 * đó. Nay mọi lời gọi backend của trang này nằm ở đây.
 *
 * RANH GIỚI: store giữ DỮ LIỆU TỪ BACKEND và các thao tác gọi IPC; state của
 * FORM (tên đơn vị đang gõ, mật khẩu Firebase, ô URL LIS…) vẫn thuộc về
 * trang — đó là nháp của người dùng, không phải dữ liệu đã lưu. Hộp thoại
 * xác nhận cũng ở trang: chúng là UI, không phải dữ liệu. Hộp thoại chọn tệp
 * backup do main process mở.
 */
interface SettingsState {
  profile: LabProfile | null;
  storage: StorageInfo | null;
  backup: BackupStatus | null;
  /** `null` ở máy trạm: lịch sao lưu và thời gian tự khoá chỉ đặt trên máy chính. */
  autoBackup: AutoBackupStatus | null;
  lockMinutes: number | null;
  lis: LisGatewaySettings | null;
  lisError: string;
  lisQueue: LisQueue | null;
  firebase: FirebaseSettings | null;

  /** Nạp mọi dữ liệu trang Cài đặt cần, dùng khi mở trang và khi làm mới. */
  loadAll: () => Promise<void>;
  load: () => Promise<void>;
  loadStorage: () => Promise<void>;
  save: (data: { name: string; dept: string; address: string; brandTitle: string; brandSub: string; logoText?: string; logoData?: string; clearLogo?: boolean }) => Promise<IpcResult<LabProfile>>;

  loadBackupStatus: () => Promise<void>;
  loadHostSettings: () => Promise<void>;
  saveLockMinutes: (minutes: number) => Promise<IpcResult<{ minutes: number }>>;
  saveAutoBackup: (data: { enabled: boolean; hour: number; keep: number }) => Promise<IpcResult<AutoBackupStatus>>;
  chooseAutoBackupFolder: () => Promise<IpcResult<AutoBackupStatus | null>>;
  runAutoBackup: () => Promise<IpcResult<AutoBackupStatus>>;
  exportBackup: () => Promise<IpcResult<{ path: string; bytes: number; points: number } | null>>;
  chooseBackupFile: () => Promise<IpcResult<BackupFileSummary | null>>;
  importBackup: (keepAccounts: boolean) => Promise<IpcResult<{ preRestoreSnapshotPath: string; signedOut?: boolean }>>;
  resetOperationalData: () => Promise<IpcResult<{ preResetSnapshotPath: string; clearedTables: string[] }>>;
  enableOperationMode: () => Promise<IpcResult<OperationModeState>>;

  loadLis: () => Promise<void>;
  saveLis: (data: { enabled: boolean; url: string; token: string }) => Promise<IpcResult<LisGatewaySettings>>;
  pullLisQueue: () => Promise<IpcResult<LisQueue>>;
  importLisResult: (record: LisQueueRecord, answers?: LisImportAnswers) => Promise<IpcResult<LisImportOutcome>>;
  rejectLisResult: (messageId: string) => Promise<IpcResult<{ messageId: string }>>;

  loadFirebase: () => Promise<void>;
  connectFirebase: (data: { labCode?: string; email?: string; password?: string; config?: string }) => Promise<IpcResult<FirebaseConnectResult>>;
  syncFirebase: (direction: 'push' | 'pull' | 'retry') => Promise<IpcResult<FirebaseSyncResult>>;
  disconnectFirebase: () => Promise<IpcResult<null>>;
}

let queueVersion = 0;
let lisVersion = 0;
let profileVersion = 0;
export const useSettingsStore = create<SettingsState>((set, get) => ({
  profile: null,
  storage: null,
  backup: null,
  autoBackup: null,
  lockMinutes: null,
  lis: null,
  lisQueue: null, lisError: '',
  firebase: null,

  loadAll: async () => {
    await Promise.all([
      get().load(), get().loadStorage(), get().loadBackupStatus(), get().loadHostSettings(),
      get().loadLis(), get().loadFirebase(),
    ]);
  },

  load: async () => {
    const request = ++profileVersion;
    const profile = await window.qcApi.getLabProfile();
    if (request === profileVersion) set({ profile });
  },
  loadStorage: async () => set({ storage: await window.qcApi.getStorageInfo() }),
  save: async (data) => {
    const result = await window.qcApi.saveLabProfile({ data });
    if (result.ok) { ++profileVersion; set({ profile: result.data }); }
    return result;
  },

  loadBackupStatus: async () => set({ backup: await window.qcApi.backupStatus() }),
  loadHostSettings: async () => {
    if (isLanStation()) return;
    const [autoBackup, lock] = await Promise.all([window.qcApi.getAutoBackup(), window.qcApi.getSessionLock()]);
    set({ autoBackup: autoBackup.ok ? autoBackup.data : null, lockMinutes: lock.minutes });
  },
  saveLockMinutes: async (minutes) => {
    const result = await window.qcApi.saveSessionLock({ data: { minutes } });
    if (result.ok) set({ lockMinutes: result.data.minutes });
    return result;
  },
  saveAutoBackup: async (data) => {
    const result = await window.qcApi.saveAutoBackup({ data });
    if (result.ok) set({ autoBackup: result.data });
    return result;
  },
  chooseAutoBackupFolder: async () => {
    const result = await window.qcApi.chooseAutoBackupFolder();
    if (result.ok && result.data) set({ autoBackup: result.data });
    return result;
  },
  runAutoBackup: async () => {
    const result = await window.qcApi.runAutoBackup();
    // Lần lỗi cũng đổi trạng thái đã lưu.
    await Promise.all([get().loadHostSettings(), get().loadBackupStatus()]);
    return result;
  },
  exportBackup: async () => {
    const result = await window.qcApi.exportBackup();
    // Mốc "sao lưu gần nhất" đổi ngay sau khi xuất — nạp lại để lời nhắc sao
    // lưu không còn nói "chưa sao lưu trên máy này".
    if (result.ok && result.data) await get().loadBackupStatus();
    return result;
  },
  chooseBackupFile: async () => window.qcApi.chooseBackupFile(),
  importBackup: async (keepAccounts) => {
    const result = await window.qcApi.importBackup({ keepAccounts });
    // Phục hồi thay gần như MỌI bảng: nạp lại cả hồ sơ đơn vị lẫn dung lượng.
    // Main đã kết thúc phiên (`signedOut`) thì không nạp: các kênh đọc sẽ ném
    // "Chưa đăng nhập." và nuốt mất kết quả có đường dẫn bản an toàn.
    if (result.ok) {
      if (result.data.signedOut) {
        ++profileVersion; ++lisVersion; ++queueVersion;
        set({ profile: null, lis: null, lisQueue: null, firebase: null });
      } else await get().loadAll();
    }
    return result;
  },
  resetOperationalData: async () => {
    const result = await window.qcApi.resetOperationalData();
    if (result.ok) await get().loadAll();
    return result;
  },
  enableOperationMode: async () => {
    const result = await window.qcApi.enableOperationMode();
    if (result.ok) await get().loadBackupStatus();
    return result;
  },

  loadLis: async () => {
    const request = ++lisVersion;
    const lis = await window.qcApi.getLisSettings();
    if (request !== lisVersion) return;
    const prev = get().lis;
    if (prev?.enabled !== lis.enabled || prev.url !== lis.url || prev.token !== lis.token) {
      ++queueVersion;
      set({ lis, lisQueue: null, lisError: '' });
    }
  },
  saveLis: async (data) => {
    const result = await window.qcApi.saveLisSettings({ data });
    if (result.ok) {
      ++lisVersion;
      ++queueVersion;
      set({ lis: result.data, lisQueue: null, lisError: '' });
    }
    return result;
  },
  pullLisQueue: async () => {
    // Không đưa hàng chờ của Gateway cũ trở lại sau khi đổi cấu hình hoặc tắt LIS.
    const version = ++queueVersion;
    const result = await window.qcApi.pullLisQueue().catch(() => ({
      ok: false as const, error: { code: 'offline', message: 'Không tải được hàng chờ LIS. Kiểm tra kết nối và thử lại.' },
    }));
    if (version !== queueVersion) return { ok: false, error: { code: 'superseded', message: 'Yêu cầu đã được thay thế.' } };
    set({ lisQueue: result.ok ? result.data : null, lisError: result.ok ? '' : result.error.message });
    return result;
  },
  importLisResult: async (record, answers) => {
    const result = await window.qcApi.importLisResult({ data: { record, ...answers } });
    // Làm mới hàng chờ TỪ NGUỒN THẬT thay vì tự suy đoán trạng thái mới.
    if (result.ok || result.error.code === 'lis-target-changed' || result.error.code === 'lis-decision-conflict') await get().pullLisQueue();
    return result;
  },
  rejectLisResult: async (messageId) => {
    const result = await window.qcApi.rejectLisResult({ data: { messageId } });
    if (result.ok) await get().pullLisQueue();
    return result;
  },

  loadFirebase: async () => set({ firebase: await window.qcApi.getFirebaseSettings() }),
  connectFirebase: async (data) => {
    const result = await window.qcApi.connectFirebase({ data });
    if (result.ok && result.data.preRestoreSnapshotPath) await get().loadAll();
    else await get().loadFirebase();
    return result;
  },
  syncFirebase: async (direction) => {
    const result = await window.qcApi.syncFirebase({ data: { direction } });
    // Kéo về (`pull`) thay dữ liệu cục bộ → nạp lại mọi thứ trang này hiển thị.
    if (result.ok && direction === 'pull') await get().loadAll();
    else await get().loadFirebase();
    return result;
  },
  disconnectFirebase: async () => {
    const result = await window.qcApi.disconnectFirebase();
    if (result.ok) await get().loadFirebase();
    return result;
  },
}));

