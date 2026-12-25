import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useUsersStore } from '../store/users-store';
import { useAuthStore } from '../store/auth-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { FormErrorMessage } from '../components/FormErrorMessage';
import { Modal } from '../components/Modal';
import { NavIcon } from '../components/NavIcon';
import { EmptyState } from '../components/EmptyState';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { PageHeader } from '../components/PageHeader';
import { Pagination, pageBounds } from '../components/Pagination';
import { RowActionButton } from '../components/RowActionButton';
import { reportFormError, confirmDialog, errorDialog } from '../state/dialog-store';
import { roleLabel } from '../lib/permissions';
import type { PublicUser } from '../../shared/qc-api';
import { AsyncButton } from '../components/AsyncButton';
import { formErrorFrom, type FormError } from '../lib/field-error';
import { useInvalidField } from '../lib/useInvalidField';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { showToast } from '../state/toast-store';
import { UserEditorModal } from './users/UserEditorModal';
import { userAccessSummary } from './users/user-access';

const PAGE_SIZE = 12;

function UserActions({ user, current, onEdit, onReset }: {
  user: PublicUser; current: boolean; onEdit: () => void; onReset: () => void;
}) {
  const { update, remove } = useUsersStore(useShallow((s) => ({ update: s.update, remove: s.remove })));

  async function toggle() {
    const result = await update(user.id, { active: !user.active }, user.edit_version);
    if (!result.ok) await errorDialog(result.error.message);
  }

  async function removeUser() {
    if (user.open_assignments?.length) {
      await errorDialog(`Cần bàn giao ${user.open_assignments.length} việc trước khi xoá tài khoản. ${user.open_assignments.map(item => item.label).join(' · ')}`);
      return;
    }
    if (!(await confirmDialog('Cần bàn giao hồ sơ, hành động NCE và lịch ngoại kiểm còn mở trước khi xoá. Tên đã lưu trong hồ sơ và nhật ký hoạt động vẫn được giữ lại.', { title: `Xoá tài khoản “${user.username}”?`, intent: 'delete', danger: true, confirmLabel: 'Xoá tài khoản' }))) return;
    const result = await remove(user.id, user.edit_version);
    if (!result.ok) await errorDialog(result.error.message);
  }

  const edit = <RowActionButton kind="edit" label={`Chỉnh sửa người dùng ${user.name || user.username}`} onClick={onEdit} />;
  if (current) {
    return <>{edit}<RowActionButton kind="key" className="user-password-action" label="Đổi mật khẩu của bạn" onClick={onReset} /></>;
  }
  const locked = user.active === false;
  return (
    <>
      {edit}
      <RowActionButton kind="key" className="user-password-action" label={`Đặt lại mật khẩu cho ${user.name}`} onClick={onReset} />
      <RowActionButton
        kind={locked ? 'unlock' : 'lock'}
        className={locked ? 'user-unlock-action' : 'user-lock-action'}
        label={locked ? `Mở khoá tài khoản ${user.name}` : `Khoá tài khoản ${user.name}`}
        onClick={toggle}
      />
      <RowActionButton kind="delete" label={`Xoá người dùng ${user.name}`} onClick={removeUser} />
    </>
  );
}

export function UsersPage() {
  const { users, load, loadState, loadError } = useUsersStore(useShallow((s) => ({ users: s.users, load: s.load, loadState: s.loadState, loadError: s.loadError })));
  const me = useAuthStore(s => s.user);
  const [editor, setEditor] = useState<{ user?: PublicUser } | null>(null);
  const [page, setPage] = useState(1);
  const [resetFor, setResetFor] = useState<PublicUser | null>(null);

  useEffect(() => { load(); }, [load]);
  useStoreInvalidation(['users', 'nce_records', 'nce_actions', 'eqa_schedule', 'eqa_rounds'], undefined, load);

  if (loadState !== 'ready') return <LoadNotice state={loadState} what="danh sách tài khoản" error={loadError} onRetry={load} />;
  const pageCount = Math.max(1, Math.ceil(users.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const { from, to } = pageBounds(currentPage, PAGE_SIZE, users.length);

  return (
    <>
      <PageHeader title="Người dùng" subtitle="Phân quyền truy cập và quản lý tài khoản" />
      <RefreshNotice error={loadError} what="danh sách tài khoản" onRetry={load} />
      <div className="users-layout">
        <section className="panel users-toolbar" aria-labelledby="users-heading">
          <div className="users-toolbar-copy">
            <span className="users-toolbar-icon" aria-hidden="true"><NavIcon id="users" /></span>
            <div>
              <h2 id="users-heading">Tài khoản người dùng</h2>
              <p className="hint">{users.length} tài khoản</p>
            </div>
          </div>
          <button type="button" className="btn teal" onClick={() => setEditor({})}>+ Thêm người dùng</button>
        </section>
        <section aria-label="Danh sách người dùng" className="users-list-panel">
          {users.length === 0 ? <div className="panel"><EmptyState size="compact" title="Chưa có tài khoản trong danh sách" /></div> : <div className="user-table-wrap">
            <table className="user-table">
              <thead><tr>
                <th scope="col">Người dùng</th>
                <th scope="col">Tên đăng nhập</th>
                <th scope="col">Vai trò</th>
                <th scope="col">Thẻ được truy cập</th>
                <th scope="col">Trạng thái</th>
                <th scope="col">Thao tác</th>
              </tr></thead>
              <tbody>
                {users.slice(from - 1, to).map((user) => {
                  const { pages, pageNames, capabilities } = userAccessSummary(user);
                  const current = user.id === me?.id;
                  return (
                    <tr key={user.id}>
                      <td><b>{user.name || user.username}</b>{current && <div className="hint">Đang đăng nhập</div>}</td>
                      <td>{user.username}{user.initials && <div className="hint">{user.initials}</div>}</td>
                      <td>{roleLabel(user.role)}</td>
                      <td><span title={pageNames}>{pages}</span>{capabilities && <div className="hint">{capabilities}</div>}</td>
                      <td>{user.active === false ? <span className="tag rej">Đã khoá</span> : <span className="tag ok">Đang hoạt động</span>}</td>
                      <td><div className="user-row-actions">
                        <UserActions user={user} current={current} onEdit={() => setEditor({ user })} onReset={() => setResetFor(user)} />
                      </div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>}
          <Pagination page={currentPage} pageCount={pageCount} from={from} to={to} total={users.length} unit="người dùng" label="Phân trang người dùng" onPageChange={setPage} />
        </section>
      </div>

      {editor && <UserEditorModal user={editor.user} current={!!editor.user && editor.user.id === me?.id} onClose={() => setEditor(null)} />}
      {resetFor && (resetFor.id === me?.id
        ? <OwnPasswordModal onClose={() => setResetFor(null)} />
        : <ResetPasswordModal user={resetFor} onClose={() => setResetFor(null)} />)}
    </>
  );
}

/** Tự đổi mật khẩu của chính mình: cần mật khẩu hiện tại, không bật cờ phải
 * đổi mật khẩu như khi admin đặt lại cho người khác. */
function OwnPasswordModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Đổi mật khẩu của bạn" size="sm" onClose={onClose}>
      <ChangePasswordForm onDone={() => { showToast('Đã đổi mật khẩu.'); onClose(); }} />
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const resetPassword = useUsersStore(s => s.resetPassword);
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<FormError | null>(null);
  const [done, setDone] = useState(false);
  const fieldRef = useRef<HTMLDivElement>(null);
  const errorId = useInvalidField(fieldRef, err);

  async function submit() {
    const result = await resetPassword(user.id, password);
    if (!result.ok) { await reportFormError(formErrorFrom(result.error, { 'weak-password': 'password' }), setErr); return; }
    setDone(true);
  }

  return (
    <Modal title={`Đặt lại mật khẩu — ${user.username}`} onClose={onClose}
      footer={done ? <button className="btn teal" onClick={onClose}>Đóng</button> : <><button className="btn ghost" onClick={onClose}>Huỷ</button><AsyncButton className="btn teal" onClick={submit}>Đặt lại</AsyncButton></>}>
      <FormErrorMessage rootRef={fieldRef} error={err} id={errorId} />
      {done ? <p>Đã đặt lại mật khẩu — người dùng phải đổi mật khẩu ở lần đăng nhập kế tiếp.</p> : (
        <div className="field" ref={fieldRef}>
          <label htmlFor="resetUserPassword">Mật khẩu mới (≥8 ký tự)</label>
          <input id="resetUserPassword" data-field="password" autoFocus type="password" autoComplete="new-password"
            value={password} onChange={e => setPassword(e.target.value)} />
        </div>
      )}
    </Modal>
  );
}

