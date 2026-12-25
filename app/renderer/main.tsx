import { createRoot } from 'react-dom/client';
import { AppRouter } from './router';
import { installBrowserMockIfNeeded } from './browser-mock/install';
import { createLanHttpApi } from './lan/http-api';
import { PageErrorBoundary } from './components/ErrorBoundary';
import { installUnhandledErrorReporting } from './lib/unhandled-errors';
import { setLanStation } from './lib/runtime';
import { SoftwareLicenseBoundary } from './components/SoftwareLicense';
import { DialogHost } from './components/DialogHost';
import { ToastHost } from './components/ToastHost';
import { showToast } from './state/toast-store';
import { installSelectFocusHandling } from './lib/select-focus';

const rootEl = document.getElementById('root');

async function start(): Promise<void> {
  if (!rootEl) return;
  // Máy trạm LAN: bản đã build (không phải Vite dev) được phục vụ qua HTTP và
  // không có preload của Electron. Không dựa vào số cổng: trước 2026-09-26
  // điều kiện là `location.port === '3200'`, nên máy chủ chạy ở cổng khác
  // (test end-to-end) mở nhầm bản xem trước sql.js và bị CSP chặn WASM.
  const lan = !import.meta.env.DEV && location.protocol.startsWith('http') && typeof window.qcApi === 'undefined';
  if (lan) window.qcApi = createLanHttpApi(undefined, undefined, () => {
    showToast('Đã kết nối lại. Dữ liệu có thể đã thay đổi. Hãy đối chiếu bản nháp trước khi lưu.', 'warn');
  });
  setLanStation(lan);
  // Chờ bản xem trước mở SQLite bằng WASM. Electron đã có API từ preload.
  const preview = !lan && await installBrowserMockIfNeeded();
  if (preview) rootEl.textContent = '';
  installUnhandledErrorReporting();
  installSelectFocusHandling();
  window.qcApi.onUpdateInstalled((version) => showToast(`Đã cập nhật thành công lên phiên bản ${version}.`));
  // Lớp chặn ngoài cùng cho lỗi ở màn hình đăng nhập hoặc khung app; lỗi của
  // từng trang đã có lớp riêng trong `AppShell`.
  createRoot(rootEl).render(
    <PageErrorBoundary>
      <SoftwareLicenseBoundary><AppRouter /></SoftwareLicenseBoundary>
      {/* Hộp thoại và thông báo dùng chung cả trước và sau khi đăng nhập. */}
      <DialogHost />
      <ToastHost />
    </PageErrorBoundary>,
  );
}

// Chỉ hiện khi thật sự phải chờ nạp WASM (chế độ xem trước); trong Electron
// `start()` đi qua nhánh `false` gần như tức thời nên không ai thấy dòng này.
if (rootEl && typeof window.qcApi === 'undefined') {
  rootEl.textContent = 'Đang khởi tạo bản xem trước…';
}

void start();
