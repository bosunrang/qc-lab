import { useDossierForm } from '../../lib/dossier-drafts';
// Phần 6 — hành động khắc phục nhiều dòng: mỗi dòng có loại, người chịu trách
// nhiệm (tài khoản), hạn; hoàn thành phải kèm bằng chứng, huỷ phải có lý do.
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BackButton } from '../../components/BackButton';
import { Modal } from '../../components/Modal';
import { DateField } from '../../components/DateField';
import { EmptyState } from '../../components/EmptyState';
import { RowActionButton } from '../../components/RowActionButton';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useNceStore } from '../../store/nce-store';
import { usePageDay } from '../../lib/useBusinessDay';
import { useFormError } from '../../lib/useFormError';
import type { NceActionRow } from '../../../shared/qc-api';
import { NCE_ACTION_KIND_LABEL } from '../../../main/domain/nce/labels';
import { actionCompletionCorrections } from '../../../main/domain/nce/presentation';
import type { SectionProps } from './useDossierEditor';
import { dateText, Field, OptionSelect, Section, UserSelect } from './shared';

interface ActionDraft { kind: string; description: string; ownerUserId: string; dueDate: string }

const STATUS: Record<NceActionRow['status'], { label: string; tone: string }> = {
  open: { label: 'Chưa xong', tone: 'warn' }, done: { label: 'Hoàn thành', tone: 'ok' }, cancelled: { label: 'Đã huỷ', tone: 'none' },
};
const ACTION_FIELDS = { 'invalid-kind': 'actKind', 'missing-description': 'actDesc', 'missing-owner': 'actOwner', 'invalid-due-date': 'actDue', 'due-before-detected': 'actDue' } as const;
const COMPLETION_FIELDS = { 'invalid-done-date': 'actDone', 'invalid-done-order': 'actDone', 'missing-evidence': 'actEvidence',
  'action-correction-reason': 'actReason', 'action-correction-mode': 'actMode', 'action-unchanged': 'actDone' } as const;
interface CompletionCorrection { mode: 'correct' | 'reopen'; reason: string }
const CANCEL_FIELDS = { 'missing-reason': 'actCancel' } as const;

export function ActionsSection(props: SectionProps) {
  const today = usePageDay();
  const { actions, can } = props.dossier;
  const amendments = actionCompletionCorrections(props.dossier.revisions);
  const store = useNceStore(useShallow((s) => ({ addAction: s.addAction, updateAction: s.updateAction, completeAction: s.completeAction, cancelAction: s.cancelAction })));
  const [onlyOpen, setOnlyOpen] = useState(false);
  const openActions = actions.filter(item => item.status === 'open');
  const filtered = onlyOpen && openActions.length > 0;
  const [editing, setEditing] = useState<{ id: string | null; version: number; draft: ActionDraft } | null>(null);
  const [completing, setCompleting] = useState<{ id: string; version: number; description: string; doneAt: string; evidence: string; correction?: CompletionCorrection } | null>(null);
  const [cancelling, setCancelling] = useState<{ id: string; version: number; description: string; reason: string } | null>(null);
  useDossierForm(editing, 'capa');
  useDossierForm(completing, 'capa');
  useDossierForm(cancelling, 'capa');
  const editError = useFormError(ACTION_FIELDS);
  const completeError = useFormError(COMPLETION_FIELDS);
  const cancelError = useFormError(CANCEL_FIELDS);
  const startAction = () => { editError.clear(); setEditing({ id: null, version: props.dossier.record.row_version, draft: { kind: 'corrective', description: '', ownerUserId: '', dueDate: '' } }); };

  async function saveDraft() {
    if (!editing) return;
    const ok = editing.id
      ? await props.run((base) => store.updateAction({ ...base, expectedVersion: editing.version, actionId: editing.id!, action: editing.draft }), { handleValidationError: editError.handle })
      : await props.run((base) => store.addAction({ ...base, expectedVersion: editing.version, action: editing.draft }), { handleValidationError: editError.handle });
    if (ok) { setEditing(null); props.onSaved?.(); }
  }
  async function complete() {
    if (!completing) return;
    if (await props.run((base) => store.completeAction({ ...base, expectedVersion: completing.version, actionId: completing.id,
      doneAt: completing.doneAt, evidence: completing.evidence, correction: completing.correction }), { handleValidationError: completeError.handle })) { setCompleting(null); props.onSaved?.(); }
  }
  async function cancelAction() {
    if (!cancelling) return;
    if (await props.run((base) => store.cancelAction({ ...base, expectedVersion: cancelling.version, actionId: cancelling.id, reason: cancelling.reason }), { handleValidationError: cancelError.handle })) { setCancelling(null); props.onSaved?.(); }
  }

  return (
    <Section group="actions" title="Hành động khắc phục và phòng ngừa" disclosure={props.disclosure} headingLevel={props.headingLevel}
      actions={can.edit && actions.length > 0 ? <button type="button" className="btn ghost sm" disabled={props.busy} data-nce-action="add" onClick={startAction}>Thêm hành động</button> : null}>
      {actions.length ? (
        <><p className="nce-note">{actions.length} hành động · {actions.filter((action) => action.status === 'done').length} hoàn thành · {openActions.length} đang theo dõi{actions.some((action) => action.status === 'cancelled') && ` · ${actions.filter((action) => action.status === 'cancelled').length} đã huỷ`}</p>
        {actions.length > openActions.length && openActions.length > 0 && <div className="nce-filters" role="group" aria-label="Lọc hành động">
          <button type="button" className={filtered ? '' : 'on'} aria-pressed={!filtered} onClick={() => setOnlyOpen(false)}>Tất cả <span className="count">{actions.length}</span></button>
          <button type="button" className={filtered ? 'on' : ''} aria-pressed={filtered} onClick={() => setOnlyOpen(true)}>Đang theo dõi <span className="count">{openActions.length}</span></button>
        </div>}
        <div className="nce-capa-actions-table"><table className="nce-table">
          <thead><tr><th scope="col">Loại</th><th scope="col">Nội dung</th><th scope="col">Chịu trách nhiệm / hạn</th><th scope="col">Trạng thái</th><th scope="col" className="nce-col-action">Thao tác</th></tr></thead>
          <tbody>{(filtered ? openActions : actions).map((action) => (
            <tr key={action.id} className={action.status === 'cancelled' ? 'nce-row-muted' : undefined}>
              <td title={NCE_ACTION_KIND_LABEL[action.kind]}>{action.kind === 'corrective' ? 'Khắc phục' : action.kind === 'preventive' ? 'Phòng ngừa' : NCE_ACTION_KIND_LABEL[action.kind] ?? action.kind}</td>
              <td className="nce-col-text">{action.description}
                {action.status === 'done' && <div className="nce-sub">Bằng chứng: {action.evidence}</div>}
                {amendments.has(action.id) && <div className="nce-sub">Đính chính bởi {amendments.get(action.id)?.actor_name}</div>}
                {action.status === 'cancelled' && <div className="nce-sub">Lý do huỷ: {action.cancel_reason}</div>}
              </td>
              <td>{action.owner_name || '—'}<div className={`nce-sub${action.overdue_days > 0 ? ' nce-overdue' : ''}`}>hạn {dateText(action.due_date)}{action.overdue_days > 0 ? ` · quá hạn ${action.overdue_days} ngày` : ''}</div></td>
              <td><span className={`tag ${STATUS[action.status].tone}`}>{STATUS[action.status].label}</span>{action.status === 'done' && <div className="nce-sub">{dateText(action.done_at)} · {action.done_by_name}</div>}</td>
              <td className="nce-col-action">{can.edit && action.status === 'open' && (
                <div className="nce-row-actions">
                  <button type="button" className="btn sm" disabled={props.busy} data-nce-action="complete" onClick={() => { completeError.clear(); setCompleting({ id: action.id, version: props.dossier.record.row_version, description: action.description, doneAt: today, evidence: '' }); }}>Hoàn thành</button>
                  <RowActionButton kind="edit" label="Sửa" disabled={props.busy} onClick={() => { editError.clear(); setEditing({ id: action.id, version: props.dossier.record.row_version, draft: { kind: action.kind, description: action.description, ownerUserId: action.owner_user_id, dueDate: action.due_date } }); }} />
                  <RowActionButton kind="delete" label="Huỷ" disabled={props.busy} onClick={() => { cancelError.clear(); setCancelling({ id: action.id, version: props.dossier.record.row_version, description: action.description, reason: '' }); }} />
                </div>
              )}
              {can.correct_action && action.status === 'done' && <button type="button" className="btn ghost sm" disabled={props.busy} onClick={() => {
                completeError.clear();
                setCompleting({ id: action.id, version: props.dossier.record.row_version, description: action.description,
                  doneAt: action.done_at, evidence: action.evidence, correction: { mode: 'correct', reason: '' } });
              }}>Đính chính</button>}</td>
            </tr>
          ))}</tbody>
        </table></div></>
      ) : <EmptyState size="compact" title="Chưa có hành động" action={can.edit && <button type="button" className="btn ghost" disabled={props.busy} data-nce-action="add" onClick={startAction}>Thêm hành động</button>}>Ghi hành động, người phụ trách và hạn hoàn thành để theo dõi.</EmptyState>}

      {editing && (
        <Modal busy={props.pending} title={editing.id ? 'Sửa hành động' : 'Thêm hành động'} onClose={() => setEditing(null)}
          footer={requestClose => <><button type="button" className="btn ghost" disabled={props.pending} onClick={requestClose}>Huỷ</button><button type="button" className="btn teal" disabled={props.busy} onClick={() => void saveDraft()}>Lưu</button></>}>
          {props.error?.kind === 'uncertain' && <div className="alert rej" role="alert">{props.error.message}</div>}
          <div className="nce-form-grid" ref={editError.rootRef}>
            <FormErrorMessage rootRef={editError.rootRef} error={editError.error} id={editError.errorId} />
            <Field label="Loại hành động" htmlFor="actKind" required wide><OptionSelect id="actKind" required value={editing.draft.kind} options={NCE_ACTION_KIND_LABEL} onChange={(v) => { editError.clear(); setEditing({ ...editing, draft: { ...editing.draft, kind: v } }); }} /></Field>
            <Field label="Nội dung hành động" htmlFor="actDesc" required wide><textarea id="actDesc" aria-required="true" rows={3} value={editing.draft.description} onChange={(e) => { editError.clear(); setEditing({ ...editing, draft: { ...editing.draft, description: e.target.value } }); }} /></Field>
            <Field label="Người chịu trách nhiệm" htmlFor="actOwner" required><UserSelect id="actOwner" required value={editing.draft.ownerUserId} users={props.users} onChange={(v) => { editError.clear(); setEditing({ ...editing, draft: { ...editing.draft, ownerUserId: v } }); }} /></Field>
            <DateField required label="Hạn hoàn thành" id="actDue" value={editing.draft.dueDate} onChange={(v) => { editError.clear(); setEditing({ ...editing, draft: { ...editing.draft, dueDate: v } }); }} />
          </div>
        </Modal>
      )}
      {completing && (
        <Modal busy={props.pending} title={completing.correction ? 'Đính chính hành động đã hoàn thành' : 'Hoàn thành hành động'} onClose={() => setCompleting(null)}
          footer={requestClose => <><button type="button" className="btn ghost" disabled={props.pending} onClick={requestClose}>Huỷ</button><button type="button" className="btn teal" disabled={props.busy} onClick={() => void complete()}>{completing.correction ? completing.correction.mode === 'reopen' ? 'Mở lại hành động' : 'Lưu đính chính' : 'Xác nhận hoàn thành'}</button></>}>
          <p className="nce-note">Hành động đang xác nhận: {completing.description}</p>
          {props.error?.kind === 'uncertain' && <div className="alert rej" role="alert">{props.error.message}</div>}
          {completing.version !== props.dossier.record.row_version && <p className="nce-editor-warning" role="alert">Hồ sơ đã được cập nhật ở nơi khác. Đóng hộp thoại và rà soát nội dung mới trước khi xác nhận.</p>}
          <div className="nce-form-grid" ref={completeError.rootRef}>
            <FormErrorMessage rootRef={completeError.rootRef} error={completeError.error} id={completeError.errorId} />
            {completing.correction && <Field label="Cách đính chính" required htmlFor="actMode" wide>
              <OptionSelect id="actMode" required value={completing.correction.mode} options={{ correct: 'Sửa ngày và bằng chứng', reopen: 'Mở lại do ghi nhầm trạng thái' }}
                onChange={mode => { completeError.clear(); setCompleting({ ...completing, correction: { mode: mode === 'reopen' ? 'reopen' : 'correct', reason: completing.correction?.reason ?? '' } }); }} />
            </Field>}
            {completing.correction?.mode !== 'reopen' && <>
            <DateField required label="Ngày hoàn thành" id="actDone" value={completing.doneAt} onChange={(v) => { completeError.clear(); setCompleting({ ...completing, doneAt: v }); }} />
            <Field label="Bằng chứng (mã phiếu, tài liệu, kết quả…)" htmlFor="actEvidence" required wide><textarea id="actEvidence" aria-required="true" rows={3} value={completing.evidence} onChange={(e) => { completeError.clear(); setCompleting({ ...completing, evidence: e.target.value }); }} /></Field>
            </>}
            {completing.correction && <Field label="Lý do đính chính" required htmlFor="actReason" wide>
              <textarea id="actReason" aria-required="true" rows={2} maxLength={2000} value={completing.correction.reason} onChange={e => {
                completeError.clear();
                setCompleting({ ...completing, correction: { mode: completing.correction?.mode ?? 'correct', reason: e.target.value } });
              }} />
              <p className="nce-note">Giữ bản gốc trong lịch sử. Nếu đã đánh giá hiệu lực, cần đánh giá lại.</p>
            </Field>}
          </div>
        </Modal>
      )}
      {cancelling && (
        <Modal busy={props.pending} title="Huỷ hành động" size="sm" onClose={() => setCancelling(null)}
          footer={requestClose => <>
            <BackButton disabled={props.pending} onBack={requestClose} />
            <button type="button" className="btn danger" disabled={props.busy} onClick={() => void cancelAction()}>Huỷ hành động</button>
          </>}>
          <p className="nce-note">Hành động đang xác nhận: {cancelling.description}</p>
          {props.error?.kind === 'uncertain' && <div className="alert rej" role="alert">{props.error.message}</div>}
          {cancelling.version !== props.dossier.record.row_version && <p className="nce-editor-warning" role="alert">Hồ sơ đã được cập nhật ở nơi khác. Đóng hộp thoại và rà soát nội dung mới trước khi xác nhận.</p>}
          <div ref={cancelError.rootRef}>
            <FormErrorMessage rootRef={cancelError.rootRef} error={cancelError.error} id={cancelError.errorId} />
            <Field label="Lý do huỷ" htmlFor="actCancel" required><textarea id="actCancel" aria-required="true" rows={3} value={cancelling.reason} onChange={(e) => { cancelError.clear(); setCancelling({ ...cancelling, reason: e.target.value }); }} /></Field>
          </div>
        </Modal>
      )}
    </Section>
  );
}
