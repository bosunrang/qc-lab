// Nghe `store:changed` có tạm dừng khi phiên đang khoá: main chặn mọi lời gọi
// lúc đó, nên trang nạp lại sẽ chỉ nhận lỗi. Mở khoá thì báo nạp lại một lần.
type Payload = { tables: string[]; testIds: string[] };
type Listener = (payload: Payload) => void;

const listeners = new Set<Listener>();
let paused = false;

export function onStoreChanged(callback: Listener): () => void {
  listeners.add(callback);
  const remove = window.qcApi.onStoreChanged((payload) => { if (!paused) callback(payload); });
  return () => { listeners.delete(callback); remove(); };
}

export function pauseStoreEvents(): void { paused = true; }

/** `refresh`: báo các trang đang mở nạp lại phần có thể đã lỡ. */
export function resumeStoreEvents(refresh: boolean): void {
  if (!paused) return;
  paused = false;
  if (refresh) for (const listener of listeners) listener({ tables: ['*'], testIds: [] });
}
