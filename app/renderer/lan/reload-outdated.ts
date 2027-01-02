import { isLanStation } from '../lib/runtime';

const RELOADED_KEY = 'qclab-reloaded-for';

/** Máy chính đã lên phiên bản khác thì trang đang mở ở máy trạm vẫn chạy mã cũ:
 * tải lại để lấy trang mới. Chỉ gọi ở màn đăng nhập, khi chưa có gì đang nhập.
 * Mỗi phiên bản tải lại một lần, nên bộ đệm còn trả trang cũ cũng không lặp mãi. */
export async function reloadIfOutdated(current: string = import.meta.env.VITE_APP_VERSION): Promise<void> {
  if (!isLanStation()) return;
  try {
    const health = await (await fetch('/api/health', { cache: 'no-store' })).json() as { data?: { version?: string } };
    const version = health.data?.version;
    if (!version || version === current || sessionStorage.getItem(RELOADED_KEY) === version) return;
    sessionStorage.setItem(RELOADED_KEY, version);
    location.reload();
  } catch { /* mất kết nối: màn đăng nhập tự báo khi người dùng đăng nhập */ }
}
