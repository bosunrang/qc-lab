import { useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { MIN_PASSWORD_LENGTH } from '../../../main/domain/auth-validation';
import type { PublicUser } from '../../../shared/qc-api';
import { AsyncButton } from '../../components/AsyncButton';
import { InfoIcon } from '../../components/BtnIcons';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { Modal } from '../../components/Modal';
import { NavIcon } from '../../components/NavIcon';
import { formError, formErrorFrom, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { ROLE_LIST, roleLabel, roleOf, rolePageIds, selectUserPermissions, userPageIds, type Role } from '../../lib/permissions';
import { useInvalidField } from '../../lib/useInvalidField';
import { reportFormError } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { useAuthStore } from '../../store/auth-store';
import { useUsersStore } from '../../store/users-store';
import { CAPABILITY_OPTIONS, userAccessChanges, userPageAccess } from './user-access';

const USER_FIELD_ERRORS: FieldErrorMap = {
  'missing-username': 'username', 'invalid-username': 'username', 'duplicate-username': 'username',
  'missing-name': 'name', 'weak-password': 'password', 'missing-page-perms': 'pagePerms',
};

function PasswordField({ field, label, value, onChange }: {
  field: 'password' | 'confirmation'; label: string; value: string; onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const id = field === 'password' ? 'uPass' : 'uConfirm';
  const action = (visible ? 'Ẩn ' : 'Hiện ') + (field === 'password' ? 'mật khẩu tạm' : 'mật khẩu xác nhận');
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="user-input-wrap">
        <input id={id} data-field={field} type={visible ? 'text' : 'password'} autoComplete="new-password" required
          spellCheck={false} value={value} onChange={e => onChange(e.target.value)} />
        <button type="button" className="user-eye" aria-label={action} title={action} aria-controls={id} onClick={() => setVisible(!visible)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d="M3 3l18 18" />}
          </svg>
        </button>
      </div>
    </div>
  );
}

function withChecked(previous: Set<string>, id: string, checked: boolean) {
  const next = new Set(previous);
  if (checked) next.add(id); else next.delete(id);
  return next;
}

function PageAccess({ role, selected, onChange }: {
  role: Role; selected: Set<string>; onChange: (next: Set<string>) => void;
}) {
  const { allowed, groups } = useMemo(() => userPageAccess(role), [role]);
  const partial = selected.size > 0 && selected.size < allowed.length;
  return (
    <section className="user-access-section">
      <div className="user-perm-heading">
        <h4 id="userPermsLabel">Thẻ được truy cập</h4>
        <span className="user-perm-count" aria-live="polite">Đã chọn <b>{selected.size}</b>/{allowed.length} thẻ</span>
        <label className="user-check">
          <input type="checkbox" ref={input => { if (input) input.indeterminate = partial; }} checked={selected.size === allowed.length}
            onChange={e => onChange(new Set(e.target.checked ? allowed : []))} />
          Chọn tất cả
        </label>
      </div>
      <div className="user-perm-grid" role="group" aria-labelledby="userPermsLabel">
        {groups.map(group => (
          <section key={group.title} className="user-access-card" data-system={group.system || undefined}>
            <h5><span aria-hidden="true"><NavIcon id={group.icon} /></span>{group.title}</h5>
            <div className="user-check-list">
              {group.pages.map(page => (
                <label key={page.id} className="user-check">
                  <input type="checkbox" data-field="pagePerms" value={page.id} checked={selected.has(page.id)}
                    onChange={e => onChange(withChecked(selected, page.id, e.target.checked))} />
                  {page.label}
                </label>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}

export function UserEditorModal({ user, current = false, onClose }: { user?: PublicUser; current?: boolean; onClose: () => void }) {
  const { create, update } = useUsersStore(useShallow(s => ({ create: s.create, update: s.update })));
  const refreshUser = useAuthStore(s => s.refreshUser);
  const [username, setUsername] = useState(user?.username ?? '');
  const [name, setName] = useState(user?.name ?? '');
  const [role, setRole] = useState<Role>(user?.role ?? 'technician');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [selected, setSelected] = useState(() => new Set(user ? userPageIds(user) : rolePageIds(role)));
  const [granted, setGranted] = useState(() => new Set<string>(user?.capabilities));
  const [err, setErr] = useState<FormError | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const errorId = useInvalidField(formRef, err);

  function changeSelection(next: Set<string>) {
    setSelected(next);
    if (next.size && err?.fields.includes('pagePerms')) setErr(null);
  }

  function changeRole(next: Role) {
    setRole(next);
    // Chỉ giữ các thẻ vẫn hợp lệ, không tự cấp thêm khi nâng vai trò.
    changeSelection(new Set(selectUserPermissions([...selected], rolePageIds(next))));
    if (next === 'viewer') setGranted(new Set());
  }

  async function submit() {
    if (!user && password !== confirmation) {
      setErr(formError('Mật khẩu xác nhận chưa khớp.', 'confirmation'));
      return;
    }
    const access = current ? {} : userAccessChanges(user, role, selected, granted);
    if (access.pagePerms?.length === 0) {
      setErr(formError('Cần chọn ít nhất một thẻ được phép dùng.', 'pagePerms'));
      return;
    }
    const data = { name: name.trim(), role, ...access };
    const result = user
      ? await update(user.id, { ...data, active: user.active }, user.edit_version)
      : await create({ ...data, username: username.trim().toLowerCase(), password });
    if (!result.ok) { await reportFormError(formErrorFrom(result.error, USER_FIELD_ERRORS), setErr); return; }
    if (current) await refreshUser();
    showToast(user ? 'Đã cập nhật người dùng.' : 'Đã tạo tài khoản.');
    onClose();
  }

  return (
    <Modal title={user ? 'Chỉnh sửa người dùng' : 'Thêm người dùng'} size={current ? 'md' : 'lg'} onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Huỷ</button>
        <AsyncButton className="btn teal" onClick={submit}>{user ? 'Lưu thay đổi' : 'Lưu tài khoản'}</AsyncButton></>}>
      <div className="user-editor" ref={formRef}>
        <FormErrorMessage rootRef={formRef} error={err} id={errorId} />
        <div className="user-account-fields">
          <div className="field">
            <label htmlFor="uName">Họ tên</label>
            <input id="uName" data-field="name" maxLength={200} autoFocus autoComplete="off" required placeholder="Nhập họ tên" value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="uUser">Tên đăng nhập</label>
            <div className="user-input-wrap">
              <input id="uUser" data-field="username" autoComplete="off" readOnly={!!user} required={!user} placeholder="VD: lan.nt"
                value={username} onChange={e => setUsername(e.target.value)} />
              {user && <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <rect x="4" y="8.5" width="12" height="9" rx="2" /><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5M10 12v2" />
              </svg>}
            </div>
          </div>
          <div className="field">
            <label htmlFor="uRole">Vai trò</label>
            {current ? <input id="uRole" readOnly value={roleLabel(role)} /> :
              <select id="uRole" required value={role} onChange={e => changeRole(roleOf(e.target.value))}>
                {ROLE_LIST.map(id => <option key={id} value={id}>{roleLabel(id)}</option>)}
              </select>}
          </div>
        </div>
        {!user && <div className="user-password-fields">
          <PasswordField field="password" label="Mật khẩu tạm" value={password} onChange={setPassword} />
          <PasswordField field="confirmation" label="Xác nhận mật khẩu" value={confirmation} onChange={setConfirmation} />
          <p className="hint"><InfoIcon />Tối thiểu {MIN_PASSWORD_LENGTH} ký tự. Người dùng phải đổi mật khẩu ở lần đăng nhập đầu tiên.</p>
        </div>}
        {!current && <>
          <PageAccess role={role} selected={selected} onChange={changeSelection} />
          {!selected.has('actions') && user?.open_assignments?.some(item => item.type === 'nce') &&
            <p className="alert warn" role="status">Tài khoản đang nhận việc NCE nhưng không mở được thẻ Khắc phục sự cố với lựa chọn này. Cần bàn giao hoặc bố trí người ghi thay theo SOP.</p>}
          <section className="user-access-card user-capabilities">
            <h4><span aria-hidden="true"><NavIcon id="manage" /></span><span id="userCapLabel">Quyền nghiệp vụ</span>
              {role === 'technician' && <small className="hint">Mỗi tác vụ cần quyền mở thẻ tương ứng.</small>}
            </h4>
            {role === 'admin' ? <p className="hint">Quản trị viên có tất cả quyền nghiệp vụ.</p>
              : role === 'viewer' ? <p className="hint">Tài khoản chỉ xem không có quyền nghiệp vụ.</p>
              : <div className="user-check-list" role="group" aria-labelledby="userCapLabel">
                  {CAPABILITY_OPTIONS.map(([id, label]) => (
                    <label key={id} className="user-check">
                      <input type="checkbox" checked={granted.has(id)} onChange={e => setGranted(withChecked(granted, id, e.target.checked))} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>}
          </section>
        </>}
      </div>
    </Modal>
  );
}
