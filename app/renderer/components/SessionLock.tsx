// Màn khoá phiên. Trang bên dưới vẫn giữ nguyên để không mất phần đang nhập;
// `<dialog>` dạng modal nằm trên mọi lớp khác và làm phần còn lại không bấm,
// không gõ được, kể cả hộp thoại đang mở.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useAuthStore } from '../store/auth-store';
import { useLoginBrand } from '../lib/useLoginBrand';
import { watchSessionActivity } from '../lib/session-activity';
import { AuthBrand } from '../pages/LoginPage';

export function SessionLock({ children }: { children: ReactNode }) {
  const locked = useAuthStore((s) => s.locked);
  // Tải lại cửa sổ khi đang khoá thì chưa dựng trang: chưa có gì để giữ, và mọi
  // lời gọi của trang đều bị chặn.
  const [opened, setOpened] = useState(!locked);
  if (!locked && !opened) setOpened(true);
  useEffect(() => watchSessionActivity(), []);
  return <>{opened && children}{locked && <LockScreen />}</>;
}

function LockScreen() {
  const user = useAuthStore((s) => s.user);
  const unlock = useAuthStore((s) => s.unlock);
  const logout = useAuthStore((s) => s.logout);
  const brand = useLoginBrand();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    inputRef.current?.focus();
    // Phím không được tới lớp bên dưới (Esc đóng hộp thoại, Tab của bẫy focus).
    // Chặn ở `window` trước mọi bộ nghe khác; ô nhập vẫn nhận chữ như thường.
    const onKeyDown = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      // Trả focus về ô đang nhập trước khi khoá.
      dialog?.close();
    };
  }, []);

  async function submit() {
    setBusy(true);
    setError('');
    const failure = await unlock(password).catch(() => 'Không kết nối được máy chủ. Thử lại sau.');
    if (!failure) return;
    setBusy(false);
    setPassword('');
    setError(failure);
    inputRef.current?.focus();
  }

  return (
    <dialog ref={dialogRef} className="auth-overlay session-lock" aria-labelledby="session-lock-title" onCancel={(e) => e.preventDefault()}>
      <div className="auth-card">
        <AuthBrand brand={brand} />
        <div className="auth-setup">
          <span id="session-lock-title" className="auth-kicker">Phiên đang khoá</span>
          <p>{user?.name || user?.username}</p>
        </div>
        <form className="auth-form" onSubmit={(event) => { event.preventDefault(); if (!busy) void submit(); }}>
          {/* Có tên đăng nhập thì trình duyệt không tự điền vào ô của trang bên dưới. */}
          <span className="sr-only" aria-hidden="true"><input type="text" name="username" autoComplete="username" defaultValue={user?.username} tabIndex={-1} /></span>
          <div className="field auth-field">
            <label htmlFor="unlock-password">Mật khẩu</label>
            <input ref={inputRef} id="unlock-password" type="password" autoComplete="current-password" value={password}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'unlock-error' : undefined}
              onChange={(event) => { setPassword(event.target.value); setError(''); }} />
            {error && <p id="unlock-error" className="field-error" role="alert">{error}</p>}
          </div>
          <div className="auth-actions"><button className="btn teal" type="submit" disabled={busy}>Mở khoá</button></div>
        </form>
        <div className="activation-secondary"><button type="button" className="btn ghost" onClick={() => void logout()}>Đăng xuất</button></div>
      </div>
    </dialog>
  );
}
