import { randomBytes } from 'node:crypto';
import type { SessionLock } from '../domain/session-lock';
import type { Actor } from '../ipc/shared';

/** Phiên HTTP chỉ sống tại máy chủ; trình duyệt chỉ giữ mã ngẫu nhiên trong
 * cookie HttpOnly. Không đưa Actor, quyền hay mật khẩu xuống phía client.
 * `stamp` là dấu vân tay mật khẩu lúc đăng nhập (GV5): máy chủ so lại ở mỗi
 * yêu cầu để thu hồi phiên khi mật khẩu đổi. `actor` được làm mới theo CSDL
 * ở mỗi yêu cầu, không giữ vai trò lúc đăng nhập. */
export interface LanSession { token: string; actor: Actor; stamp?: string; signedInAt: number; expiresAt: number; lock?: SessionLock; }

export class LanSessionStore {
  private readonly sessions = new Map<string, LanSession>();

  /** Hết `ttlMs` không thao tác thì phiên kết thúc; còn thao tác thì kéo dài tới
   * `maxMs` kể từ lần nhập mật khẩu gần nhất. Đồng hồ đơn điệu như `SessionLock`. */
  constructor(private readonly ttlMs = 8 * 60 * 60 * 1000, private readonly now = () => performance.now(),
    private readonly onRevoke?: (token: string) => void, private readonly maxMs = 3 * ttlMs) {}

  create(actor: Actor, stamp?: string, lock?: SessionLock): LanSession {
    this.purge();
    const signedInAt = this.now();
    const session: LanSession = { token: randomBytes(32).toString('base64url'), actor, stamp, signedInAt, expiresAt: signedInAt + this.ttlMs, lock };
    this.sessions.set(session.token, session);
    return session;
  }

  get(token: string | undefined): LanSession | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session || session.expiresAt <= this.now()) { this.revoke(token); return null; }
    return session;
  }

  /** Người dùng còn thao tác, hoặc vừa nhập đúng mật khẩu (`signedIn`). */
  extend(session: LanSession, signedIn = false): void {
    if (signedIn) session.signedInAt = this.now();
    session.expiresAt = Math.min(this.now() + this.ttlMs, session.signedInAt + this.maxMs);
  }

  remainingMs(session: LanSession): number { return Math.max(0, session.expiresAt - this.now()); }

  revoke(token: string | undefined): void { if (token && this.sessions.delete(token)) this.onRevoke?.(token); }
  purge(): void { for (const [token, session] of this.sessions) if (session.expiresAt <= this.now()) this.revoke(token); }
}


