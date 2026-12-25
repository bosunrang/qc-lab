// Hộp thoại dùng chung cho cả màn hình đăng nhập, kích hoạt và các trang nghiệp vụ.
import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDialogState, closeDialog, type OpenDialog, type ReasonOptions } from '../state/dialog-store';
import { useFocusTrap } from './useFocusTrap';
import { useAuthStore } from '../store/auth-store';
import { BackButton } from './BackButton';

const icons = {
  delete: <path d="M3.5 6h17M9 6V4.2A1.2 1.2 0 0 1 10.2 3h3.6A1.2 1.2 0 0 1 15 4.2V6M5.5 6l1 13a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7" />,
  discard: <path d="M12 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8l5 5v3M13 3v6h6M8 12h4m-4 4h2M14 20l.6-2.7 5.6-5.5a1 1 0 0 1 1.4 0l.6.6a1 1 0 0 1 0 1.4l-5.5 5.6z" />,
  error: <><circle cx="12" cy="12" r="9.25" /><path d="m9 9 6 6m0-6-6 6" /></>,
  warn: <path d="M10.3 4.6a2 2 0 0 1 3.4 0l8 13.7a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v5m0 3.5h.01" />,
  info: <><circle cx="12" cy="12" r="9.25" /><path d="M10.5 11h1.6v5.5m-1.8 0H14M12 7.4h.01" /></>,
  success: <><circle cx="12" cy="12" r="9.25" /><path d="m7.8 12.2 2.8 2.8 5.9-6" /></>,
  reauth: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></>,
};
const defaultTitles = {
  delete: 'Xác nhận xoá', discard: 'Bỏ thay đổi chưa lưu?', error: 'Thao tác không hoàn tất',
  warn: 'Lưu ý', info: 'Thông tin', success: 'Thành công', reauth: 'Xác thực lại',
};

function dialogIcon(dialog: OpenDialog): keyof typeof icons {
  switch (dialog.kind) {
    case 'confirm': return dialog.opts.intent ?? (dialog.opts.qcWarning || dialog.opts.danger !== false ? 'warn' : 'info');
    case 'info': return dialog.opts.type ?? 'info';
    case 'reauth': return 'reauth';
    case 'choice': return dialog.opts.options.some(option => option.variant === 'danger') ? 'warn' : 'info';
    case 'reason': return 'warn';
  }
}

export function DialogHost() {
  const dialog = useDialogState();
  const boxRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialog.kind !== 'none', closeDialog, boxRef);
  const root = document.getElementById('dialogRoot');
  if (!root || dialog.kind === 'none') return null;

  const icon = dialogIcon(dialog);
  const title = dialog.opts.title || defaultTitles[icon];
  const message = dialog.kind === 'info' ? dialog.message : dialog.opts.message ?? 'Thao tác này cần xác thực lại mật khẩu.';
  const qc = dialog.kind === 'confirm' ? dialog.opts.qcWarning : undefined;
  return createPortal(
    <div className="modal-bg" role="presentation" onMouseDown={e => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      closeDialog();
    }}>
      <div className={`modal confirm-modal${dialog.kind === 'info' ? ' info-modal' : ''}`} data-icon={icon}
        ref={boxRef} role={icon === 'error' || qc ? 'alertdialog' : 'dialog'} aria-modal="true"
        aria-labelledby="dialog-title" aria-describedby={qc ? 'dialog-message dialog-qc' : 'dialog-message'} tabIndex={-1}
        onKeyDown={e => {
          // Sau khi bấm vào nội dung thông báo, chính khung có thể nhận phím thay cho nút.
          if (dialog.kind !== 'info' || e.target !== e.currentTarget || e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          closeDialog();
        }}>
        <div className="confirm-modal-h">
          <button type="button" className="modal-close" aria-label="Đóng hộp thoại" onClick={closeDialog}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19" /></svg>
          </button>
        </div>
        <div className="confirm-modal-body">
          <div className="confirm-modal-icon" aria-hidden="true"><svg viewBox="0 0 24 24">{icons[icon]}</svg></div>
          <h3 className="confirm-modal-title" id="dialog-title">{title}</h3>
          <p className="confirm-modal-text" id="dialog-message">{message}</p>
        </div>
        {qc && <dl className="dialog-qc" id="dialog-qc">
          <div><dt>Mức QC</dt><dd>Mức {qc.level}</dd></div>
          <div><dt>Giá trị nhập</dt><dd>{qc.value}</dd></div>
          <div><dt>Độ lệch</dt><dd>{qc.deviation}</dd></div>
        </dl>}
        <DialogControls dialog={dialog} />
      </div>
    </div>, root,
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="confirm-modal-actions">{children}</div>;
}

function DialogControls({ dialog }: { dialog: OpenDialog }) {
  switch (dialog.kind) {
    case 'info':
      return <Actions><button type="button" className="btn teal" autoFocus onClick={closeDialog}>Đã hiểu</button></Actions>;
    case 'confirm': {
      const { confirmLabel = 'Xác nhận', cancelLabel, cancelAsBack, danger = true, qcWarning } = dialog.opts;
      const accept = () => dialog.resolve(true);
      // Khi giá trị vượt ngưỡng, Enter phải đưa về kiểm tra, không tự lưu điểm.
      if (qcWarning) return <Actions>
        <button type="button" className="btn ghost" onClick={accept}>{confirmLabel}</button>
        <button type="button" className="btn teal" autoFocus onClick={closeDialog}>{cancelLabel ?? 'Kiểm tra lại'}</button>
      </Actions>;
      return <Actions>
        {cancelAsBack ? <BackButton label={cancelLabel} onBack={closeDialog} />
          : <button type="button" className="btn ghost" onClick={closeDialog}>{cancelLabel ?? 'Huỷ'}</button>}
        <button type="button" className={`btn ${danger ? 'danger' : 'teal'}`} onClick={accept}>{confirmLabel}</button>
      </Actions>;
    }
    case 'choice':
      return <>
        {dialog.opts.options.map(option => option.hint && (
          <p key={option.key} className="dialog-hint"><strong>{option.label}</strong> — {option.hint}</p>
        ))}
        <Actions>
          <button type="button" className="btn ghost" onClick={closeDialog}>{dialog.opts.cancelLabel ?? 'Huỷ'}</button>
          {dialog.opts.options.map(option => (
            <button key={option.key} type="button" className={`btn ${option.variant || 'teal'}`}
              onClick={() => dialog.resolve(option.key)}>{option.label}</button>
          ))}
        </Actions>
      </>;
    case 'reason':
      return <ReasonForm opts={dialog.opts} onResolve={dialog.resolve} />;
    case 'reauth':
      return <ReauthForm onResolve={dialog.resolve} />;
  }
}

function ReasonForm({ opts, onResolve }: { opts: ReasonOptions; onResolve: (value: string | null) => void }) {
  const { label = 'Lý do', minLength, confirmLabel = 'Lưu', placeholder } = opts;
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const value = reason.trim();
    if (value.length < minLength) { setError(`Cần ghi lý do tối thiểu ${minLength} ký tự.`); return; }
    onResolve(value);
  }

  return (
    <>
      <div className="field dialog-field">
        <label htmlFor="dialog-reason">{label} (bắt buộc, tối thiểu {minLength} ký tự)</label>
        <textarea id="dialog-reason" autoFocus rows={3} value={reason} placeholder={placeholder}
          aria-invalid={error ? true : undefined} aria-describedby={error ? 'dialog-reason-error' : undefined}
          onChange={(e) => { setReason(e.target.value); if (error) setError(null); }} />
        {error && <p className="field-error" id="dialog-reason-error" role="alert">{error}</p>}
      </div>
      <Actions>
        <button type="button" className="btn ghost" onClick={closeDialog}>Huỷ</button>
        <button type="button" className="btn teal" onClick={submit}>{confirmLabel}</button>
      </Actions>
    </>
  );
}

function ReauthForm({ onResolve }: { onResolve: (ok: boolean) => void }) {
  const currentUser = useAuthStore((s) => s.user);
  const accountLabel = currentUser?.name || currentUser?.username || '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    // Xác thực lại mật khẩu: một phép kiểm, không phải dữ liệu — không có
    // gì để giữ trong store.
    const result = await window.qcApi.verifyOwnPassword({ data: { password } });
    setBusy(false);
    setPassword('');
    if (!result.ok) { setError(result.error.message); inputRef.current?.focus(); return; }
    onResolve(true);
  }

  return (
    <>
      <p className="dialog-hint">Tài khoản: <strong>{accountLabel}</strong></p>
      <form id="reauth-form" className="dialog-field" onSubmit={(e) => { e.preventDefault(); if (!busy) submit(); }}>
        {/* Giữ ô tên đăng nhập để trình duyệt không tự điền vào ô tìm kiếm phía sau.
         * Ẩn phần bao để chiều rộng mặc định của input không làm tràn hộp thoại. */}
        <span className="sr-only" aria-hidden="true">
          <input type="text" name="username" autoComplete="username" defaultValue={currentUser?.username || ''} tabIndex={-1} />
        </span>
        <div className="field">
          <label htmlFor="reauth-password">Mật khẩu hiện tại</label>
          <input
            ref={inputRef} id="reauth-password" name="current-password" type="password" autoComplete="current-password" autoFocus value={password}
            aria-invalid={error ? true : undefined} aria-describedby={error ? 'reauth-password-error' : undefined}
            onChange={(e) => { setPassword(e.target.value); if (error) setError(null); }}
          />
          {error && <p className="field-error" id="reauth-password-error" role="alert">{error}</p>}
        </div>
      </form>
      <Actions>
        <button type="button" className="btn ghost" onClick={closeDialog}>Huỷ</button>
        <button type="submit" form="reauth-form" className="btn teal" disabled={busy}>Xác thực</button>
      </Actions>
    </>
  );
}
