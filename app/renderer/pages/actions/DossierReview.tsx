import { discardDossierForm, useDossierDraft } from '../../lib/dossier-drafts';
// Bước cuối của hồ sơ: quyết định và lịch sử trong cùng một khung. Quyền,
// điều kiện còn thiếu và phiên bản ghi vẫn lấy từ phiên hồ sơ/main.
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { NceMissingItem } from '../../../shared/qc-api';
import { useNceStore } from '../../store/nce-store';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useFormError } from '../../lib/useFormError';
import { confirmDialog } from '../../state/dialog-store';
import { textLength } from '../../../main/domain/nce/format';
import type { SectionProps } from './useDossierEditor';
import { DossierHistorySection } from './DossierTimeline';
import { gateLabel } from './workflow';
import { decisionPayload } from './decision-data';
import { Field, Section, timeText } from './shared';

interface ReviewProps extends SectionProps {
  onViewEvidence?: () => void;
  onMissing: (item: NceMissingItem) => void;
}

export function ReviewSection(props: ReviewProps) {
  const { record, decisions, can, approve_block: approveBlock, missing } = props.dossier;
  const { submit, approve, returnForRevision, cancel } = useNceStore(useShallow((s) => ({ submit: s.submit, approve: s.approve, returnForRevision: s.returnForRevision, cancel: s.cancel })));
  const [note, setNote] = useState('');
  const [noteVersion, setNoteVersion] = useState<number | null>(null);
  useDossierDraft(!!note, 'review');
  const reviewError = useFormError({ 'missing-note': 'revNote' });
  const cancelError = useFormError({ 'missing-reason': 'cancelReason' });
  const approval = decisions.find((d) => d.type === 'approve');
  const lastReturn = decisions.filter((d) => d.type === 'return').at(-1);
  const submitted = decisions.filter((d) => d.type === 'submit').at(-1);
  const cancelled = decisions.find((d) => d.type === 'cancel');
  const otherDrafts = props.dirtySteps.some(stage => stage !== 'review');
  const pending = record.status === 'pending_approval';
  const terminal = record.status === 'closed' || record.status === 'cancelled';
  const ready = record.status === 'released' && !missing.length && !props.dirtySteps.length;
  const title = record.status === 'closed' ? 'Đã đóng'
    : record.status === 'cancelled' ? 'Đã huỷ'
      : pending ? missing.length ? 'Cần rà soát lại' : 'Chờ phê duyệt'
        : ready ? 'Sẵn sàng nộp duyệt' : lastReturn && record.status === 'released' ? 'Đã trả lại' : 'Chưa đủ điều kiện';
  const actor = record.status === 'closed' ? approval : record.status === 'cancelled' ? cancelled : pending ? submitted : undefined;
  const savedNote = approval ? decisionPayload<{ note: string }>(approval).note : cancelled ? decisionPayload<{ reason: string }>(cancelled).reason : '';

  async function decide(write: Parameters<SectionProps['run']>[0], handleValidationError?: (error: { code: string; message: string }) => boolean) {
    // Mỗi vòng duyệt có bản nháp riêng. Lỗi giữ lại nội dung và phiên bản.
    if (await props.run(write, { handleValidationError })) { setNote(''); setNoteVersion(null); }
  }

  async function doCancel() {
    const expectedVersion = props.versionFor(noteVersion ?? record.row_version);
    if (!(await confirmDialog('Huỷ hồ sơ này? Hồ sơ vẫn được lưu để truy xuất.', { title: 'Huỷ hồ sơ NCE', danger: true, confirmLabel: 'Huỷ hồ sơ', cancelAsBack: true }))) return;
    await decide((base) => cancel({ ...base, expectedVersion, reason: note }), cancelError.handle);
  }

  async function confirmReview(action: 'submit' | 'return' | 'approve') {
    if (action === 'return' && textLength(note) < 10) {
      reviewError.handle({ code: 'missing-note', message: 'Trả lại phải ghi lý do (ít nhất 10 ký tự).' });
      return;
    }
    // Giữ phiên bản đã xem trước khi hỏi xác nhận, kể cả khi trạm khác vừa ghi.
    const expectedVersion = props.versionFor(noteVersion ?? record.row_version);
    const label = { submit: 'Nộp duyệt', return: 'Trả lại', approve: 'Duyệt đóng hồ sơ' }[action];
    const question = { submit: 'Nộp duyệt hồ sơ', return: 'Trả lại hồ sơ', approve: 'Duyệt đóng hồ sơ' }[action];
    if (!await confirmDialog(`${question} ${record.nce_id}?${note.trim() ? '\n\n' + note.trim() : ''}`,
      { title: label, confirmLabel: 'Xác nhận', cancelAsBack: true, danger: false })) return;
    if (action === 'submit') await decide(base => submit({ ...base, expectedVersion }));
    else if (action === 'return') await decide(base => returnForRevision({ ...base, expectedVersion, note }), reviewError.handle);
    else await decide(base => approve({ ...base, expectedVersion, note }));
  }

  function editNote(value: string) {
    reviewError.clear();
    cancelError.clear();
    setNoteVersion((version) => version ?? record.row_version);
    setNote(value);
  }

  return <Section title="Phê duyệt & lịch sử" actions={<span role="status" className={`tag ${record.status === 'closed' || ready ? 'ok' : record.status === 'cancelled' ? 'none' : 'warn'}`}>{title}</span>}>
    <section className="nce-review-decision" aria-label="Nộp duyệt và phê duyệt">
      <div className="nce-review-meta">
        <div className="nce-review-status">
          {actor ? <>
            <strong>{actor.actor_name} {pending ? 'đã nộp' : record.status === 'closed' ? 'đã duyệt đóng' : 'đã huỷ hồ sơ'}</strong>
            <time dateTime={actor.decided_at}>{timeText(actor.decided_at)}</time>
          </> : <strong>Phụ trách · {record.owner_name || 'Chưa phân công'}</strong>}
        </div>
        {props.onViewEvidence && <button type="button" className="nce-review-link" onClick={props.onViewEvidence}>Xem toàn bộ bằng chứng</button>}
      </div>
      {savedNote && <p className="nce-review-saved-note">{savedNote}</p>}
      {record.status === 'released' && !can.submit && <p className="nce-note">Người phụ trách hoặc người báo cáo thực hiện nộp duyệt.</p>}

      {otherDrafts && !terminal && <p className="nce-draft-note">Lưu hoặc bỏ thay đổi ở các bước có bản nháp trước khi quyết định.</p>}
      {!terminal && missing.length > 0 && <details className="nce-review-missing" open={pending || record.status === 'released'}>
        <summary>{gateLabel(record, missing.length)}</summary>
        <ul>{missing.map((item) => <li key={item.code + item.message}><button type="button" onClick={() => props.onMissing(item)}><span>{item.message}</span><span aria-hidden="true">→</span></button></li>)}</ul>
      </details>}

      {lastReturn && record.status === 'released' && <div className="nce-review-return" role="note">
        <p><b>Yêu cầu bổ sung</b><span>{lastReturn.actor_name} · {timeText(lastReturn.decided_at)}</span></p>
        <p>{decisionPayload<{ note: string }>(lastReturn).note}</p>
      </div>}

      {record.status === 'released' && can.submit && <div className="nce-form-actions">
        <button type="button" className="btn" disabled={props.busy || !ready} onClick={() => void confirmReview('submit')}>Nộp duyệt</button>
      </div>}
      {pending && <>
        {approveBlock && <div className="alert info">{approveBlock}</div>}
        {(can.approve || can.return) ? <div className="nce-form-grid" ref={reviewError.rootRef}>
          <FormErrorMessage rootRef={reviewError.rootRef} error={reviewError.error} id={reviewError.errorId} />
          <Field label="Ghi chú duyệt / Lý do trả lại" htmlFor="revNote" wide><textarea id="revNote" rows={2} maxLength={2000} placeholder="Nếu trả lại, ghi lý do ít nhất 10 ký tự" value={note} onChange={(e) => editNote(e.target.value)} /></Field>
          {noteVersion !== null && props.versionFor(noteVersion) !== record.row_version && <p className="nce-editor-warning nce-field-wide">Hồ sơ đã được cập nhật ở nơi khác</p>}
          <div className="nce-form-actions nce-field-wide">
            {can.return && <button type="button" className="btn ghost" disabled={props.busy} onClick={() => void confirmReview('return')}>Trả lại</button>}
            {can.approve && <button type="button" className="btn" disabled={props.busy || missing.length > 0 || otherDrafts} onClick={() => void confirmReview('approve')}>Duyệt đóng hồ sơ</button>}
          </div>
        </div> : !approveBlock && <p className="nce-note">Hồ sơ đang chờ người có quyền duyệt.</p>}
      </>}
    </section>

    <DossierHistorySection dossier={props.dossier} />
    {props.dossier.cancel_block && <p className="nce-note">{props.dossier.cancel_block}</p>}

    {record.status === 'open' && can.cancel && <details className="nce-review-cancel">
      <summary>Huỷ hồ sơ lập nhầm</summary>
      <div className="nce-form-grid" ref={cancelError.rootRef}>
        <FormErrorMessage rootRef={cancelError.rootRef} error={cancelError.error} id={cancelError.errorId} />
        <Field label="Lý do huỷ (hồ sơ lập nhầm, trùng)" htmlFor="cancelReason" required wide><input id="cancelReason" aria-required="true" value={note} onChange={(e) => editNote(e.target.value)} /></Field>
        <div className="nce-form-actions nce-field-wide"><button type="button" className="btn ghost sm" disabled={props.pending || !note} onClick={() => void discardDossierForm(!!note, () => { setNote(''); setNoteVersion(null); cancelError.clear(); })}>Huỷ</button><button type="button" className="btn danger sm" disabled={props.busy || otherDrafts} onClick={() => void doCancel()}>Huỷ hồ sơ</button></div>
      </div>
    </details>}
  </Section>;
}
