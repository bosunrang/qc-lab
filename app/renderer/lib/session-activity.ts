// Báo main người dùng còn thao tác và hỏi lại khi sắp hết giờ. Main giữ đồng hồ
// và quyết định khoá; ở đây chỉ báo thưa (30 giây một lần) để không gửi một yêu
// cầu cho mỗi lần rê chuột.
import { useAuthStore } from '../store/auth-store';

const TOUCH_MS = 30_000;
const CHECK_MS = 60_000;
const TICK_MS = 5_000;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

export function watchSessionActivity(): () => void {
  let activeAt = 0;
  let touchedAt = 0;
  let contactAt = 0;
  let expiresAt = Infinity;
  let pending = false;
  const locked = () => useAuthStore.getState().locked;

  async function contact(touch: boolean): Promise<void> {
    if (pending) return;
    pending = true;
    contactAt = Date.now();
    if (touch) touchedAt = contactAt;
    try {
      const state = await (touch ? window.qcApi.touchSession() : window.qcApi.getSessionLock());
      expiresAt = state.minutes ? Date.now() + state.minutes * 60_000 - state.idleMs : Infinity;
      if (state.locked !== locked()) useAuthStore.getState().setLocked(state.locked);
    } catch { /* mất kết nối: máy chủ vẫn tự khoá, lần sau hỏi lại */ } finally { pending = false; }
  }
  function onActivity(): void {
    activeAt = Date.now();
    if (!locked() && activeAt - touchedAt >= TOUCH_MS) void contact(true);
  }
  function tick(): void {
    if (locked()) return;
    const now = Date.now();
    // Thao tác rơi giữa hai lần báo.
    if (activeAt > touchedAt && now - touchedAt >= TOUCH_MS) void contact(true);
    else if (now >= expiresAt || now - contactAt >= CHECK_MS) void contact(false);
  }
  // Máy vừa thức dậy, cửa sổ mở lại từ khay, hoặc thẻ khác của trình duyệt vừa mở khoá.
  const onResume = () => { if (!document.hidden) void contact(false); };

  for (const name of ACTIVITY) window.addEventListener(name, onActivity, { capture: true, passive: true });
  window.addEventListener('focus', onResume);
  document.addEventListener('visibilitychange', onResume);
  const timer = setInterval(tick, TICK_MS);
  onResume();
  return () => {
    for (const name of ACTIVITY) window.removeEventListener(name, onActivity, { capture: true });
    window.removeEventListener('focus', onResume);
    document.removeEventListener('visibilitychange', onResume);
    clearInterval(timer);
  };
}
