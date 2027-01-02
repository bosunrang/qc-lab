// Cài đặt: hồ sơ đơn vị, sao lưu/phục hồi, LIS Gateway và đồng bộ Firebase.
import { backupStatusText } from '../lib/backup-status';
import { lisDetails } from '../lib/lis-details';
import { askRetroReason, confirmExtremeValue, showPointSaved } from '../lib/entry-dialogs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '../store/settings-store';
import { useAuthStore } from '../store/auth-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { choiceDialog, confirmDialog, infoDialog, errorDialog, reauthDialog } from '../state/dialog-store';
import { showToast } from '../state/toast-store';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { HostOnly } from '../components/HostOnly';
import { LoadNotice } from '../components/LoadNotice';
import { EmptyState } from '../components/EmptyState';
import { BrandIdentity } from '../components/BrandIdentity';
import { ImagePlusIcon } from '../components/BtnIcons';
import type { LisImportAnswers, LisQueueRecord } from '../../shared/qc-api';
import { NceConfigPanel } from './settings/NceConfigPanel';
import { AutoBackupPanel } from './settings/AutoBackupPanel';
import { SessionLockPanel } from './settings/SessionLockPanel';
import { ReminderPanel } from './settings/ReminderPanel';
import { isLanStation } from '../lib/runtime';
import { auditSizeWarning } from '../../main/domain/audit-filter';
import { formatAuditDateTimeVN } from '../../main/domain/audit-format';

const LOGO_SIZE = 96;

const LIS_POLL_MS = 5 * 60 * 1000;
const LIS_STATUS_LABEL: Record<string, string> = { off: 'Đang tắt', idle: 'Chưa kiểm tra', ok: 'Đã kết nối', error: 'Lỗi kết nối' };
const FIREBASE_CONFIG_PLACEHOLDER = `const firebaseConfig = {
  apiKey: "...",
  authDomain: "yourapp.firebaseapp.com",
  databaseURL: "https://yourapp-default-rtdb.firebaseio.com",
  projectId: "yourapp",
  appId: "..."
};`;

function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function SettingsPage() {
  const {
    profile, backup: backupInfo, lis, lisQueue, lisError, firebase,
    loadAll, loadStorage, save,
    exportBackup, chooseBackupFile, importBackup, resetOperationalData, enableOperationMode,
    saveLis, pullLisQueue, importLisResult, rejectLisResult,
    connectFirebase: connectFirebaseApi, syncFirebase, disconnectFirebase: disconnectFirebaseApi,
  } = useSettingsStore(useShallow((s) => ({ profile: s.profile, backup: s.backup, lis: s.lis, lisQueue: s.lisQueue, lisError: s.lisError, firebase: s.firebase, loadAll: s.loadAll, loadStorage: s.loadStorage, save: s.save, exportBackup: s.exportBackup, chooseBackupFile: s.chooseBackupFile, importBackup: s.importBackup, resetOperationalData: s.resetOperationalData, enableOperationMode: s.enableOperationMode, saveLis: s.saveLis, pullLisQueue: s.pullLisQueue, importLisResult: s.importLisResult, rejectLisResult: s.rejectLisResult, connectFirebase: s.connectFirebase, syncFirebase: s.syncFirebase, disconnectFirebase: s.disconnectFirebase })));
  const [name, setName] = useState('');
  const [dept, setDept] = useState('');
  const [address, setAddress] = useState('');
  const [brandTitle, setBrandTitle] = useState('');
  const [brandSub, setBrandSub] = useState('');
  const [seeded, setSeeded] = useState(false);
  const [pendingLogo, setPendingLogo] = useState<string | null>(null);
  const [logoText, setLogoText] = useState('');
  const [logoFileName, setLogoFileName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const logoVersion = useRef(0);
  const [restoring, setRestoring] = useState(false);
  const [lisEnabled, setLisEnabled] = useState(false);
  const [lisUrl, setLisUrl] = useState('');
  const [lisToken, setLisToken] = useState('');
  const [lisUrlErr, setLisUrlErr] = useState<string | null>(null);
  const [lisQueueOpen, setLisQueueOpen] = useState(false);
  const [fbCode, setFbCode] = useState('khoaXN');
  const [fbEmail, setFbEmail] = useState('');
  const [fbPassword, setFbPassword] = useState('');
  const [fbConfig, setFbConfig] = useState('');
  const [fbAction, setFbAction] = useState<'connect' | 'resolve' | 'disconnect' | null>(null);
  const fbBusy = fbAction !== null;

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const loadVersion = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      await loadAll();
      if (version !== loadVersion.current) return;
      setLoaded(true);
      setLoadError('');
    } catch {
      if (version === loadVersion.current) setLoadError('Không tải đủ thông tin cài đặt. Kiểm tra kết nối và thử lại.');
    }
  }, [loadAll]);
  useEffect(() => { void refresh(); }, [refresh]);

  // Trang này đọc hồ sơ đơn vị (`lab`) và các mốc trong `app_meta` (sao lưu
  // gần nhất, cấu hình LIS/Firebase) — đổi ở nơi khác thì phải tự cập nhật,
  // đúng như các trang còn lại. Trước 2026-09-10 trang gọi thẳng
  // `window.qcApi` nên invalidation không có đường nào chạm tới.
  useStoreInvalidation(['lab', 'app_meta'], undefined, refresh);

  // Ô nhập LIS/Firebase là NHÁP của người dùng: chỉ seed MỘT LẦN từ giá trị
  // đã lưu, sau đó form thuộc về người gõ — cùng cờ `seeded` mà hồ sơ đơn vị
  // đang dùng.
  const [lisSeeded, setLisSeeded] = useState(false);
  useEffect(() => {
    if (!loaded || lisSeeded || !lis) return;
    setLisEnabled(lis.enabled); setLisUrl(lis.url); setLisToken(lis.token); setLisSeeded(true);
  }, [loaded, lis, lisSeeded]);
  const [fbSeeded, setFbSeeded] = useState(false);
  useEffect(() => {
    if (!loaded || fbSeeded || !firebase) return;
    setFbCode(firebase.labCode || 'khoaXN'); setFbEmail(firebase.email); setFbConfig(firebase.config); setFbSeeded(true);
  }, [loaded, firebase, fbSeeded]);

  // Bật LIS = TỰ ĐỘNG kiểm tra hàng chờ mỗi 5 phút, đúng như nhãn trên trang
  // hứa (`LIS_POLL_MS`). Trước đây app chỉ lấy hàng chờ khi bấm nút, nên
  // nhãn đó là lời hứa suông — nay có bộ đếm thật.
  // Chạy theo cấu hình ĐÃ LƯU (`lis.enabled`), không theo ô tick đang sửa:
  // tick mà chưa lưu thì main vẫn coi Gateway là tắt, và trước 2026-09-26 vòng
  // hỏi chạy ngay rồi báo lỗi "LIS Gateway chưa được bật" (kế hoạch D.10).
  const lisSavedEnabled = loaded && !!lis?.enabled;
  const lisStatus = !lisSavedEnabled ? { kind: 'off', detail: 'Chưa bật' }
    : lisError ? { kind: 'error', detail: lisError }
    : lisQueue ? { kind: 'ok', detail: `${lisQueue.pending.length} chờ nhận · ${lisQueue.unresolved.length} chưa khớp` }
    : { kind: 'idle', detail: '' };
  useEffect(() => {
    setLisQueueOpen(false);
    if (!lisSavedEnabled) return;
    const tick = () => { if (!useAuthStore.getState().locked) void pullLisQueue(); };
    tick();
    const timer = setInterval(tick, LIS_POLL_MS);
    return () => clearInterval(timer);
  }, [lisSavedEnabled, lis, pullLisQueue]);
  useEffect(() => { if (lisError) setLisQueueOpen(false); }, [lisError]);

  // Nạp giá trị đã lưu vào form đúng 1 lần khi profile về — sau đó form là
  // của người dùng gõ, không bị ghi đè lại mỗi khi store re-render.
  useEffect(() => {
    if (loaded && profile && !seeded) {
      setName(profile.name); setDept(profile.dept); setAddress(profile.address);
      setBrandTitle(profile.brand_title); setBrandSub(profile.brand_sub); setLogoText(profile.logo_text);
      setSeeded(true);
    }
  }, [loaded, profile, seeded]);

  if (!profile || !loaded) return <LoadNotice state={loadError ? 'error' : 'loading'} what="cài đặt" error={loadError} onRetry={refresh} />;

  const showError = (message: string) => errorDialog(message);

  const hasDraft = seeded && (name !== profile.name || dept !== profile.dept || address !== profile.address
    || brandTitle !== profile.brand_title || brandSub !== profile.brand_sub || logoText !== profile.logo_text || !!logoFileName || !!pendingLogo);
  const discardNotice = hasDraft ? ' Thay dữ liệu cũng sẽ bỏ các thay đổi chưa lưu trong thông tin đơn vị và logo.' : '';
  function resetProfileDraft() {
    ++logoVersion.current;
    setSeeded(false);
    setPendingLogo(null);
    setLogoFileName('');
    setLisQueueOpen(false);
  }

  async function submit() {
    const result = await save({ name, dept, address, brandTitle, brandSub, logoText, logoData: pendingLogo || undefined });
    if (!result.ok) { await showError(result.error.message); return; }
    setPendingLogo(null);
    setLogoFileName('');
    showToast('Đã lưu cài đặt.');
  }

  function pickLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const version = ++logoVersion.current;
    setLogoFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        if (version !== logoVersion.current) return;
        const canvas = document.createElement('canvas');
        canvas.width = LOGO_SIZE; canvas.height = LOGO_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        // Fit-cover: cắt vuông chính giữa ảnh rồi thu về đúng LOGO_SIZE, giữ
        // đúng tỉ lệ khung vuông của logo hiển thị trên sidebar/báo cáo in.
        const side = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, LOGO_SIZE, LOGO_SIZE);
        setPendingLogo(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function clearLogo() {
    if (!(await confirmDialog('Logo hiện tại sẽ bị gỡ khỏi cấu hình của đơn vị.', { title: 'Xoá logo hiện tại?', intent: 'delete', confirmLabel: 'Xoá logo', danger: true }))) return;
    const result = await save({ name, dept, address, brandTitle, brandSub, logoText, clearLogo: true });
    if (!result.ok) { await showError(result.error.message); return; }
    ++logoVersion.current;
    setPendingLogo(null);
    setLogoFileName('');
  }

  const currentLogo = pendingLogo || profile.logo_data;

  // Hộp thoại lưu/mở tệp do main process mở; `data` là null khi người dùng huỷ.
  async function exportBackupFile() {
    const result = await exportBackup();
    if (!result.ok) { await showError(result.error.message); return; }
    if (!result.data) return;
    await infoDialog(`Đã xuất bản sao lưu ${formatMb(result.data.bytes)} (${result.data.points} điểm QC) tại:\n${result.data.path}`, { type: 'success' });
  }

  /** Log và tệp crash chỉ lưu tại máy; người quản trị mở thư mục để gửi kèm
   * khi báo lỗi. */
  async function openLogs() {
    const result = await window.qcApi.openLogFolder();
    if (!result.ok) await showError(result.error.message);
  }

  async function exportLogs() {
    const result = await window.qcApi.exportLogBundle();
    if (!result.ok) { await showError(result.error.message); return; }
    if (!result.data) return;
    await infoDialog(`Đã xuất gói log (${result.data.files} tệp, ${formatMb(result.data.bytes)}) tại:\n${result.data.path}`, { type: 'success' });
  }

  async function pickBackupFile() {
    const verified = await chooseBackupFile();
    if (!verified.ok) { await errorDialog(`Tệp sao lưu KHÔNG hợp lệ: ${verified.error.message}`); return; }
    if (!verified.data) return;
    const created = verified.data.createdAt ? ` tạo lúc ${new Date(verified.data.createdAt).toLocaleString('vi-VN')}` : '';
    // Bản sao lưu cũ thường mang tài khoản và mật khẩu cũ: mặc định giữ tài
    // khoản của máy này để phục hồi xong vẫn đăng nhập được.
    const mode = await choiceDialog({
      title: 'Phục hồi từ bản sao lưu',
      message: `Tệp ${verified.data.fileName} hợp lệ (${verified.data.rows} dòng, ${verified.data.points} điểm QC${created}). Phục hồi sẽ thay thế toàn bộ dữ liệu hiện có. Một bản sao lưu an toàn được tạo trước khi ghi đè.${discardNotice}`,
      options: [
        { key: 'all', label: 'Thay cả tài khoản', variant: 'danger', hint: 'danh sách tài khoản lấy theo bản sao lưu; phải đăng nhập bằng mật khẩu của bản sao lưu.' },
        { key: 'keep', label: 'Giữ tài khoản hiện tại', variant: 'teal', hint: 'chỉ thay dữ liệu; tài khoản và mật khẩu đang dùng trên máy này giữ nguyên.' },
      ],
    });
    if (!mode) return;
    if (!(await reauthDialog({ title: 'Xác thực trước khi phục hồi', message: 'Phục hồi từ bản sao lưu là thao tác không thể huỷ ngang — xác thực lại mật khẩu.' }))) return;
    setRestoring(true);
    const result = await importBackup(mode === 'keep').finally(() => setRestoring(false));
    if (!result.ok) {
      await showError(result.error.message);
      if (result.error.code === 'backup-changed') await pickBackupFile();
      return;
    }
    resetProfileDraft();
    if (result.data.signedOut) {
      await useAuthStore.getState().endSession(`Đã phục hồi thành công. Tài khoản vừa dùng không có trong bản sao lưu: đăng nhập bằng tài khoản của bản sao lưu, hoặc tạo quản trị mới nếu bản sao lưu không kèm tài khoản. Bản an toàn trước khi phục hồi: ${result.data.preRestoreSnapshotPath}`);
      return;
    }
    await infoDialog(`Đã phục hồi thành công. Bản sao lưu dữ liệu trước khi phục hồi được lưu tại:\n${result.data.preRestoreSnapshotPath}`, { type: 'success' });
  }

  // Lưu cấu hình LIS Gateway (xem main/ipc/lis-handlers.ts).
  async function saveLisSettings() {
    setLisUrlErr(null);
    const result = await saveLis({ enabled: lisEnabled, url: lisUrl, token: lisToken });
    if (!result.ok) {
      if (result.error.code === 'invalid-url') setLisUrlErr(result.error.message);
      else await errorDialog(result.error.message, { title: 'Chưa lưu được cấu hình LIS' });
      return;
    }
    setLisUrl(result.data.url); setLisToken(result.data.token);
    showToast('Đã lưu cấu hình LIS Gateway.');
  }

  async function chooseFirebaseDirection() {
    const direction = await choiceDialog({
      title: 'Chọn hướng đồng bộ Firebase',
      message: 'Dữ liệu trên máy và Firebase khác nhau. Đồng bộ tự động đang tạm dừng.',
      cancelLabel: 'Để sau',
      options: [
        { key: 'push', label: 'Đẩy dữ liệu máy', variant: 'danger', hint: 'Thay dữ liệu trên Firebase bằng dữ liệu của máy này.' },
        { key: 'pull', label: 'Tải từ Firebase', variant: 'danger', hint: 'Thay dữ liệu trên máy bằng dữ liệu từ Firebase. Ứng dụng tạo bản sao lưu trước khi thay.' },
      ],
    });
    if (direction !== 'push' && direction !== 'pull') return;
    if (direction === 'push') {
      if (!await confirmDialog('Ghi đè dữ liệu trên Firebase bằng dữ liệu của máy này?', {
        title: 'Xác nhận đẩy dữ liệu', confirmLabel: 'Ghi đè Firebase',
      })) return;
    } else if (!await reauthDialog({
      title: 'Xác thực trước khi tải Firebase',
      message: 'Dữ liệu từ Firebase sẽ thay thế dữ liệu trên máy. Nhập lại mật khẩu QC Lab để xác nhận tải.' + discardNotice,
    })) return;

    const result = await syncFirebase(direction);
    if (!result.ok) { await showError(result.error.message); return; }
    if (direction === 'pull') resetProfileDraft();
    if (result.data.warning) {
      await infoDialog(`${result.data.warning}\nBản an toàn trước khi tải nằm tại ${result.data.preRestoreSnapshotPath}\nChọn Thử đẩy lại để tiếp tục mà không tải lại dữ liệu.`, { type: 'warn' });
      return;
    }
    if (direction === 'push') showToast('Đã ghi dữ liệu trên máy lên Firebase.');
    else await infoDialog('Đã tải dữ liệu từ Firebase. Tài khoản trên máy được giữ nguyên; tài khoản chỉ có trên đám mây được thêm ở trạng thái khoá — mở ở trang Người dùng nếu cần.', { type: 'success' });
  }

  async function resumeFirebaseChoice() {
    setFbAction('resolve');
    try { await chooseFirebaseDirection(); } finally { setFbAction(null); }
  }

  async function retryFirebase() {
    setFbAction('resolve');
    try {
      const result = await syncFirebase('retry');
      if (!result.ok) await showError(result.error.message);
      else showToast('Đã đẩy bản gộp lên Firebase.');
    } finally { setFbAction(null); }
  }

  async function connectFirebase() {
    if (hasDraft && !await confirmDialog('Nếu máy chưa có dữ liệu, kết nối có thể tự tải bản sao từ Firebase.' + discardNotice, {
      title: 'Tiếp tục kết nối Firebase?', confirmLabel: 'Tiếp tục',
    })) return;
    setFbAction('connect');
    try {
      const result = await connectFirebaseApi({ labCode: fbCode, email: fbEmail, password: fbPassword, config: fbConfig });
      setFbPassword('');
      if (!result.ok) { await showError(result.error.message); return; }
      if (result.data.preRestoreSnapshotPath) resetProfileDraft();
      if (result.data.warning) {
        await infoDialog(`${result.data.warning}\nBản an toàn trước khi tải nằm tại ${result.data.preRestoreSnapshotPath}\nChọn Thử đẩy lại để tiếp tục mà không tải lại dữ liệu.`, { type: 'warn' });
        return;
      }
      if (result.data.state === 'conflict') {
        setFbAction('resolve');
        await chooseFirebaseDirection();
      } else {
        showToast(result.data.state === 'pushed' ? 'Đã kết nối và đưa dữ liệu hiện tại lên Firebase.' : 'Đã kết nối Firebase; dữ liệu đã đồng bộ.');
      }
    } finally { setFbAction(null); }
  }

  async function disconnectFirebase() {
    setFbAction('disconnect');
    try {
      if (!(await confirmDialog('Ngắt Firebase? Dữ liệu vẫn được giữ nguyên trên máy.', { title: 'Ngắt đồng bộ đám mây', confirmLabel: 'Ngắt đồng bộ', danger: false }))) return;
      const result = await disconnectFirebaseApi();
      if (!result.ok) { await showError(result.error.message); return; }
      showToast('Đã ngắt Firebase.');
    } finally { setFbAction(null); }
  }


  async function openLisQueue() {
    if (!lisSavedEnabled || !lisEnabled || lisUrl.trim() !== lis?.url || lisToken.trim() !== lis?.token) {
      await infoDialog('Hãy bật và lưu cấu hình LIS Gateway trước khi xem hàng chờ.', { title: 'Kiểm tra cấu hình LIS', type: 'warn' });
      return;
    }
    const result = await pullLisQueue();
    if (result.ok) setLisQueueOpen(true);
  }

  async function importLisRecord(record: LisQueueRecord) {
    // `importLisResult` của store tự làm mới hàng chờ TỪ NGUỒN THẬT sau khi
    // ghi thành công (không tự suy đoán trạng thái mới) — xem settings-store.
    let answers: LisImportAnswers = {};
    let result = await importLisResult(record);
    // Máy chủ chưa ghi gì khi còn điều phải hỏi; hỏi như nhập tay rồi nhận tiếp.
    while (!result.ok) {
      const { code, message, deviation } = result.error;
      if (code === 'extreme-value' && deviation != null) {
        if (!await confirmExtremeValue(record.resolved.displayName || 'QC', Number(record.resolved.level), `${record.message.value} ${record.message.unit || ''}`.trim(), deviation)) return;
        answers = { ...answers, confirmedDeviation: deviation };
      } else if (code === 'retro-reason-required') {
        const retroReason = await askRetroReason(message);
        if (retroReason == null) return;
        answers = { ...answers, retroReason };
      } else { await errorDialog(message); return; }
      result = await importLisResult(record, answers);
    }
    if (result.data.point) showPointSaved(result.data.point, '', `${record.resolved.displayName || 'Kết quả LIS'} `);
    if (result.data.gatewayWarning) await infoDialog(result.data.gatewayWarning, { type: 'warn' });
  }

  async function rejectLisRecord(record: LisQueueRecord) {
    const target = record.resolved?.ok ? `${record.resolved.displayName} · Mức ${record.resolved.level} · Lô ${record.resolved.lot}` : record.resolved?.reason;
    if (!(await confirmDialog(`Bỏ kết quả QC này khỏi hàng chờ LIS?\n${target || ''} · ${record.message.value} ${record.message.unit || ''}\n${lisDetails(record)}`, { title: 'Hàng chờ LIS', confirmLabel: 'Bỏ khỏi hàng chờ', danger: true }))) return;
    const result = await rejectLisResult(record.message.messageId);
    if (!result.ok) await errorDialog(result.error.message);
  }

  function backupCapacityText(): string {
    return backupInfo?.lastBackupBytes ? `Bản sao lưu gần nhất ${formatMb(backupInfo.lastBackupBytes)}.` : '';
  }

  /** "Xoá sạch dữ liệu thử" — xoá dữ liệu vận hành, GIỮ tài khoản + nhật ký.
   * Không thể hoàn tác nên đi qua đủ confirm + reauth, và main tự chốt 1 bản
   * an toàn ra đĩa trước. */
  async function resetAll() {
    if (!(await confirmDialog(
      'Toàn bộ dữ liệu vận hành, bao gồm nội kiểm, ngoại kiểm, hồ sơ NCE, hoá chất, kho và thông tin đơn vị sẽ bị xoá. Tài khoản người dùng và nhật ký hoạt động được giữ lại. Một bản sao lưu an toàn sẽ được tạo tự động trước khi xoá.' + discardNotice + ' Tiếp tục?',
      { title: 'Xoá sạch dữ liệu thử', intent: 'delete', danger: true, confirmLabel: 'Xoá sạch' },
    ))) return;
    if (!(await reauthDialog({ title: 'Xác thực trước khi xoá', message: 'Xoá sạch dữ liệu là thao tác không thể huỷ ngang — xác thực lại mật khẩu.' }))) return;
    setRestoring(true);
    const result = await resetOperationalData().finally(() => setRestoring(false));
    if (!result.ok) { await showError(result.error.message); return; }
    resetProfileDraft();
    await loadStorage();
    await infoDialog(`Đã xoá ${result.data.clearedTables.length} bảng dữ liệu vận hành.\n\nBản sao lưu trước khi xoá: ${result.data.preResetSnapshotPath}`, { type: 'success' });
  }

  /** Bật chế độ vận hành: một chiều, nên đi qua confirm + reauth như xoá sạch. */
  async function turnOnOperationMode() {
    if (!(await confirmDialog(
      'Sau khi bật, "Xoá sạch dữ liệu thử" bị khoá vĩnh viễn trên máy này; dữ liệu QC chỉ còn thay đổi qua các quy trình có nhật ký (huỷ điểm, lưu trữ nhật ký…). Phục hồi bản sao lưu hay tải từ Firebase cũng không tắt được chế độ này. Chỉ bật khi đã bắt đầu dùng dữ liệu QC thật. Tiếp tục?',
      { title: 'Bật chế độ vận hành', danger: true, confirmLabel: 'Bật chế độ vận hành' },
    ))) return;
    if (!(await reauthDialog({ title: 'Xác thực bật chế độ vận hành', message: 'Bật chế độ vận hành là thao tác không thể huỷ ngang — xác thực lại mật khẩu.' }))) return;
    const result = await enableOperationMode();
    if (!result.ok) { await showError(result.error.message); return; }
    await infoDialog('Đã bật chế độ vận hành. "Xoá sạch dữ liệu thử" không còn dùng được.', { type: 'success' });
  }
  const operationMode = backupInfo?.operationMode ?? null;
  const auditWarning = backupInfo ? auditSizeWarning(backupInfo.activityRows) : null;

  return (
    <>
      <PageHeader title="Cài đặt & Kết nối" />
      {loadError && <div className="alert rej" role="alert">{loadError} <button className="btn ghost sm" onClick={refresh}>Thử lại</button></div>}
      <HostOnly><div className="settings-profile-grid" inert={restoring || fbBusy || !seeded}>
        <div className="panel">
          <h2 className="panel-title">Thông tin đơn vị</h2>
          <div className="settings-unit-fields">
            <div className="field"><label htmlFor="labName">Tên bệnh viện / đơn vị</label><input id="labName" aria-label="Tên bệnh viện / đơn vị" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><label htmlFor="labDept">Khoa / phòng</label><input id="labDept" aria-label="Khoa / phòng" value={dept} onChange={(e) => setDept(e.target.value)} /></div>
            <div className="field"><label htmlFor="labAddr">Địa chỉ</label><input id="labAddr" aria-label="Địa chỉ" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
          </div>
          <div className="settings-panel-actions"><button className="btn teal" onClick={submit}>Lưu thông tin</button></div>
        </div>

        <div className="panel">
          <h2 className="panel-title">Logo &amp; tên phần mềm</h2>
          <div className="grid2">
            <div className="settings-brand-fields">
              <div className="field"><label htmlFor="brandTitle">Tên hiển thị</label><input id="brandTitle" aria-label="Tên hiển thị" value={brandTitle} onChange={(e) => setBrandTitle(e.target.value)} /></div>
              <div className="field"><label htmlFor="brandSub">Dòng phụ</label><input id="brandSub" aria-label="Dòng phụ" value={brandSub} onChange={(e) => setBrandSub(e.target.value)} /></div>
              <div className="field"><label htmlFor="logoText">Chữ trong logo khi chưa dùng ảnh</label><input id="logoText" aria-label="Chữ trong logo khi chưa dùng ảnh" maxLength={4} value={logoText} onChange={(e) => setLogoText(e.target.value)} /></div>
            </div>
            <div className="settings-logo-fields">
              <div className="field">
                <label>Logo hiện tại</label>
                <div className="brand brand-preview">
                  <BrandIdentity
                    title={brandTitle.trim()}
                    subtitle={brandSub.trim()}
                    logoText={logoText.trim() || profile.logo_text}
                    logoData={currentLogo}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="logoFilePick">Chọn ảnh logo</label>
                <div className="file-pick">
                  <button id="logoFilePick" type="button" className="btn ghost" onClick={() => fileInputRef.current?.click()}>
                    <ImagePlusIcon />
                    Chọn tệp
                  </button>
                  <span id="logoFileName" className="hint">{logoFileName || 'Chưa chọn tệp'}</span>
                </div>
                <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={pickLogo} />
                <div className="hint settings-brand-note">Khuyến nghị ảnh vuông PNG/JPG, dung lượng nhỏ.</div>
              </div>
            </div>
          </div>
          <div className="settings-panel-actions">
            <button className="btn teal" onClick={submit}>Lưu logo</button>
            <button className="btn ghost" onClick={clearLogo}>Bỏ ảnh logo</button>
          </div>
        </div>
      </div></HostOnly>

      <div className="panel settings-admin-panel">
        <h2 className="panel-title">Quản trị dữ liệu</h2>
        {auditWarning && <div className="alert warn" role="status">{auditWarning} Mở trang Nhật ký hoạt động để lưu trữ.</div>}
        <HostOnly><div className="admin-tools">
          <div className="admin-tool">
            <b>Xuất bản sao lưu</b>
            <span>Lưu toàn bộ dữ liệu ra một tệp .sqlite. {backupStatusText(backupInfo?.lastBackupAt)} {backupCapacityText()}</span>
            <button className="btn ghost" onClick={exportBackupFile}>Xuất bản sao lưu</button>
          </div>
          <div className="admin-tool">
            <b>Nhập bản sao lưu</b>
            <span>Tệp được kiểm tra trước khi khôi phục. Chỉ quản trị viên được nhập.</span>
            <button className="btn ghost" onClick={pickBackupFile}>Chọn tệp sao lưu</button>
          </div>
          <div className="admin-tool">
            <b>Nhật ký lỗi của ứng dụng</b>
            <span>Nhật ký lỗi chỉ lưu trên máy này. Khi báo lỗi, xuất gói log (.zip) để gửi kèm; gói không chứa mật khẩu, token hay dữ liệu QC.</span>
            <div className="admin-tool-actions">
              <button className="btn ghost" onClick={exportLogs}>Xuất gói log…</button>
              <button className="btn ghost" onClick={openLogs}>Mở thư mục log</button>
            </div>
          </div>
          {operationMode ? (
            <div className="admin-tool">
              <b>Chế độ vận hành</b>
              <span>Đã bật lúc {formatAuditDateTimeVN(operationMode.enabledAt)}{operationMode.enabledBy ? ` bởi ${operationMode.enabledBy}` : ''}. "Xoá sạch dữ liệu thử" đã bị khoá; dữ liệu QC chỉ thay đổi qua các quy trình có nhật ký.</span>
            </div>
          ) : (
            <>
              <div className="admin-tool">
                <b>Xoá sạch dữ liệu thử</b>
                <span>Xoá toàn bộ dữ liệu, giữ lại tài khoản đang đăng nhập.</span>
                <button className="btn danger" onClick={resetAll}>Xoá sạch dữ liệu</button>
              </div>
              <div className="admin-tool">
                <b>Chế độ vận hành</b>
                <span>Bật khi bắt đầu dùng dữ liệu QC thật: khoá vĩnh viễn "Xoá sạch dữ liệu thử". Không thể tắt lại.</span>
                <button className="btn ghost" onClick={turnOnOperationMode}>Bật chế độ vận hành</button>
              </div>
            </>
          )}
        </div></HostOnly>
      </div>

      {!isLanStation() && <div className="settings-operations" inert={restoring || fbBusy}>
        <div className="settings-operations-grid">
          <SessionLockPanel />
          <AutoBackupPanel />
          {!restoring && <ReminderPanel />}
        </div>
      </div>}

      <HostOnly><NceConfigPanel /></HostOnly>

      <div className="settings-cloud-grid">
        <HostOnly><div className="panel firebase-sync-panel">
          <h2 className="panel-title">Đồng bộ đám mây (Firebase Realtime Database)</h2>
          <div className="firebase-body">
            <div className="firebase-auth-grid">
              <div className="field"><label htmlFor="fbCode">Mã phòng</label><input id="fbCode" value={fbCode} onChange={(e) => setFbCode(e.target.value)} /></div>
              <div className="field"><label htmlFor="fbEmail">Email Firebase Authentication</label><input id="fbEmail" type="email" autoComplete="username" value={fbEmail} onChange={(e) => setFbEmail(e.target.value)} /></div>
              <div className="field"><label htmlFor="fbPassword">Mật khẩu Firebase</label><input id="fbPassword" type="password" autoComplete="current-password" value={fbPassword} onChange={(e) => setFbPassword(e.target.value)} placeholder="Chỉ dùng để đăng nhập, không lưu" /></div>
            </div>
            <div className="field">
              <label htmlFor="fbConfig">Firebase config (dán nguyên đoạn từ tab Config của Firebase console)</label>
              <textarea id="fbConfig" className="firebase-config-input" value={fbConfig} onChange={(e) => setFbConfig(e.target.value)} placeholder={FIREBASE_CONFIG_PLACEHOLDER} />
            </div>
            <div className={`alert${firebase?.conflictPending ? ' warn' : firebase?.connected ? ' ok' : ''}`} role="status">
              {firebase?.pendingMergePath
                ? `Đã phục hồi trên máy. Bản gộp đang chờ đẩy. Bản an toàn nằm tại ${firebase.pendingMergePath}`
                : firebase?.conflictPending
                ? `Đồng bộ tự động đang tạm dừng. ${firebase.connected ? 'Chọn hướng đồng bộ để tiếp tục.' : 'Kết nối lại để chọn hướng đồng bộ.'}`
                : firebase?.status || 'Chưa kết nối'} · {firebase?.dataPath || 'qclab-shared/{mã-phòng}'}
            </div>
          </div>
          <div className="firebase-actions settings-panel-actions">
            <button className="btn teal" disabled={fbBusy} onClick={connectFirebase}>{fbAction === 'connect' ? 'Đang kết nối…' : 'Lưu & kết nối'}</button>
            {firebase?.pendingMergePath && firebase.connected && <button className="btn ghost" disabled={fbBusy} onClick={retryFirebase}>Thử đẩy lại</button>}
            {firebase?.conflictPending && firebase.connected && <button className="btn ghost" disabled={fbBusy} onClick={resumeFirebaseChoice}>
              {fbAction === 'resolve' ? 'Đang xử lý…' : 'Chọn hướng đồng bộ'}
            </button>}
            <button className="btn ghost" disabled={fbBusy} onClick={disconnectFirebase}>Ngắt đám mây</button>
          </div>
        </div></HostOnly>

        <div className="panel">
          <h2 className="panel-title">LIS Gateway</h2>
          <div className="lis-gateway-body">
            <HostOnly><div className="lis-gateway-grid">
              <div className="field"><label htmlFor="lisGatewayUrl">Địa chỉ Gateway cục bộ</label><input id="lisGatewayUrl" value={lisUrl} aria-invalid={!!lisUrlErr || undefined} aria-describedby={lisUrlErr ? 'lis-url-error' : undefined} onChange={(e) => { setLisUrl(e.target.value); setLisUrlErr(null); }} placeholder="http://127.0.0.1:8787" />{lisUrlErr && <p id="lis-url-error" className="field-error" role="alert">{lisUrlErr}</p>}</div>
              <div className="field"><label htmlFor="lisGatewayToken">Bearer token{lisToken ? ' (đã lưu)' : ''}</label><input id="lisGatewayToken" type="password" autoComplete="off" value={lisToken} onChange={(e) => setLisToken(e.target.value)} placeholder="Nhập token kết nối QC Lab do quản trị Gateway cấp" /></div>
              <label className="lis-gateway-toggle"><input id="lisGatewayEnabled" type="checkbox" checked={lisEnabled} onChange={(e) => setLisEnabled(e.target.checked)} /><span>Tự động kiểm tra hàng chờ mỗi 5 phút khi mở Cài đặt</span></label>
            </div></HostOnly>
            <div id="lisGatewayStatus" role="status" className={`lis-gateway-status${lisStatus.kind === 'ok' ? ' ok' : lisStatus.kind === 'error' ? ' rej' : ''}`}>
              {LIS_STATUS_LABEL[lisStatus.kind]}{lisStatus.detail ? ` · ${lisStatus.detail}` : ''}
            </div>
            <div className="hint">Chỉ tiếp nhận kết quả QC. Kết quả được ghi nhận sau khi xác nhận trong hàng chờ.</div>
          </div>
          <div className="settings-panel-actions">
            <HostOnly><button className="btn teal" onClick={saveLisSettings}>Lưu &amp; kiểm tra</button></HostOnly>
            <button className="btn ghost" onClick={openLisQueue}>Xem hàng chờ QC</button>
          </div>
        </div>
      </div>

      <p className="settings-firebase-help"><a href="./firebase-guide.html" target="_blank" rel="noreferrer">Mở hướng dẫn thiết lập Firebase và Firebase Rules</a></p>

      {lisQueueOpen && lisQueue && (
        <Modal
          title="Hàng chờ QC từ LIS Gateway"
          size="xl"
          onClose={() => setLisQueueOpen(false)}
          footer={<>
            <button className="btn ghost sm" onClick={() => void pullLisQueue()}>Làm mới</button>
            <button className="btn ghost sm" onClick={() => setLisQueueOpen(false)}>Đóng</button>
          </>}
        >
          {lisQueue.warnings?.map((warning, index) => <div className="alert warn" role="alert" key={index}>{warning}</div>)}
          {lisQueue.pending.some(row => row.resolved.ok && !row.resolved.mappingVersion) && (
            <div className="alert warn" role="alert">
              Gateway chưa hỗ trợ giữ bản tin theo phiên bản ánh xạ. Chỉ xử lý trên một máy và giữ nguyên ánh xạ trong khi nhận. Cập nhật Gateway trước khi dùng đồng thời nhiều máy.
            </div>
          )}
          <h4>Sẵn sàng nhận ({lisQueue.pending.length})</h4>
          {lisQueue.pending.length === 0
            ? <EmptyState size="compact">Không có kết quả nào chờ nhận.</EmptyState>
            : (
              <table>
                <thead><tr><th>Xét nghiệm</th><th>Mức</th><th>Lô</th><th>Giá trị</th><th>Thông tin phép đo</th><th></th></tr></thead>
                <tbody>
                  {lisQueue.pending.map((r) => (
                    <tr key={r.id}>
                      <td className="table-emphasis">{r.resolved.displayName}</td><td>{r.resolved.level}</td><td>{r.resolved.lot}</td><td className="table-emphasis">{r.message.value}</td>
                      <td className="lis-measurement">{lisDetails(r)}</td>
                      <td style={{ display: 'flex', gap: 'var(--space-1-5)' }}>
                        <button className="btn teal sm" onClick={() => importLisRecord(r)}>Nhận</button>
                        <button className="btn ghost sm" onClick={() => rejectLisRecord(r)}>Bỏ</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          <h4 style={{ marginTop: 'var(--space-2-5)' }}>Chưa khớp cấu hình ({lisQueue.unresolved.length})</h4>
          {lisQueue.unresolved.length === 0
            ? <EmptyState size="compact">Không có bản ghi nào chưa khớp.</EmptyState>
            : (
              <table>
                <thead><tr><th>Thông tin phép đo</th><th>Giá trị</th><th>Lý do</th><th></th></tr></thead>
                <tbody>
                  {lisQueue.unresolved.map((r) => (
                    <tr key={r.id}>
                      <td className="lis-measurement">{lisDetails(r)}</td><td>{r.message.value}</td><td>{r.resolved?.reason}</td>
                      <td><button className="btn ghost sm" onClick={() => rejectLisRecord(r)}>Bỏ</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </Modal>
      )}
    </>
  );
}


