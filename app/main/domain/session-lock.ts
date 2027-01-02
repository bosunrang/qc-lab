// Tự khoá phiên khi không thao tác. Mỗi phiên (cửa sổ máy chính, từng phiên
// HTTP của máy trạm) giữ một `SessionLock` ở phía máy chủ: màn khoá của
// renderer chỉ là phần nhìn thấy, chặn thật nằm ở cổng quyền và máy chủ LAN.

export const SESSION_LOCK_MINUTES = [0, 5, 10, 15, 30, 60] as const;
export const DEFAULT_SESSION_LOCK_MINUTES = 15;

/** `minutes` bằng 0 là không tự khoá. */
export interface SessionLockState { locked: boolean; minutes: number; idleMs: number }

/** Renderer báo thao tác thưa (khoảng 30 giây một lần) và tự xác nhận khoá khi
 * hết giờ. Cổng quyền chỉ chặn sau thêm một phút, để lần làm mới nền rơi đúng
 * lúc chuyển sang màn khoá không thành lỗi trên trang. */
const GATE_GRACE_MS = 60_000;

export function validLockMinutes(value: unknown): value is number {
  return (SESSION_LOCK_MINUTES as readonly unknown[]).includes(value);
}

export class SessionLock {
  private lastActiveAt: number;
  private locked = false;

  /** Đồng hồ đơn điệu: vặn lùi giờ máy không được kéo dài phiên. Trên Windows
   * đồng hồ này vẫn chạy khi máy ngủ. */
  constructor(private readonly minutes: () => number, private readonly now: () => number = () => performance.now()) {
    this.lastActiveAt = this.now();
  }

  private expired(graceMs: number): boolean {
    const minutes = this.minutes();
    return minutes > 0 && this.now() - this.lastActiveAt >= minutes * 60_000 + graceMs;
  }

  /** Lời gọi nghiệp vụ có bị chặn không. */
  get blocked(): boolean { return this.locked || this.expired(GATE_GRACE_MS); }

  /** Khoá hẳn nếu đã hết giờ, rồi trả trạng thái. */
  check(): SessionLockState {
    if (this.expired(0)) this.locked = true;
    return { locked: this.locked, minutes: this.minutes(), idleMs: Math.max(0, this.now() - this.lastActiveAt) };
  }

  /** Người dùng vừa thao tác. Phiên đã hết giờ thì không kéo dài được nữa. */
  touch(): SessionLockState {
    const state = this.check();
    if (state.locked) return state;
    this.lastActiveAt = this.now();
    return { ...state, idleMs: 0 };
  }

  /** Sau khi đăng nhập hoặc nhập đúng mật khẩu. */
  open(): void {
    this.locked = false;
    this.lastActiveAt = this.now();
  }
}
