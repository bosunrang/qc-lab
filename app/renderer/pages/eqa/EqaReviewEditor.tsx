import { useRef, useState } from 'react';
import type { EqaCarDecision, EqaReportView, EqaReviewAssessment, EqaReviewDraft, EqaReviewKind } from '../../../shared/qc-api';
import { EQA_ASSESSMENT_LABELS, EQA_CAR_LABELS, EQA_PAPER_LIMITS, usesCarReference } from '../../../main/domain/eqa/report-form';
import { useFormError } from '../../lib/useFormError';
import { eqaReviewDateError, eqaReviewDateNotice } from '../../../main/domain/eqa/report-source';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { DateField } from '../../components/DateField';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';

export function EqaReviewEditor({ label, report, draft, dirty, stale, canSign, busy, pendingPreliminary, readOnly = false, onChange, onKind, onBusy, onSaved, onReset, onRefresh }: {
  label: string; report: EqaReportView; draft: EqaReviewDraft; dirty: boolean; stale: boolean; canSign: boolean; busy: boolean;
  readOnly?: boolean; pendingPreliminary: boolean;
  onChange: (patch: Partial<EqaReviewDraft>) => void; onKind: (kind: EqaReviewKind) => void;
  onBusy: (busy: boolean) => void; onSaved: () => void; onReset: () => Promise<boolean>; onRefresh: () => void;
}) {
  const signing = useRef(false);
  const extra = useRef<HTMLDetailsElement>(null);
  const [editingId, setEditingId] = useState('');
  const signed = report.reviews.find(r => r.current && r.kind === draft.kind);
  const summary = !readOnly && !dirty && signed && signed.id !== editingId;
  const signLabel = report.scope.instrumentId ? 'Ký phiếu ' + label.replace(/^Máy /u, 'máy ') : 'Ký phiếu tổng hợp';
  const map: Record<string, string | string[]> = { conclusion: 'conclusion', communication: 'communication', warningNote: 'warningNote', receivedDate: 'receivedDate', nextReviewDate: 'nextReviewDate', assessment: 'assessment', carDecision: 'carDecision', carReference: 'carReference', communicationDate: 'communicationDate' };
  for (const r of report.coverage.missing) map[`alternative-${r.test_id}`] = ['method', 'reason', 'result'].map((field) => `${field}-${r.test_id}`);
  const { rootRef, error, errorId, handle, clear } = useFormError(map);
  const needsPreliminary = draft.kind === 'analysis_review' && (pendingPreliminary || !report.reviews.some(r => r.kind === 'preliminary_review' && r.current));
  const fieldsDisabled = readOnly || busy || !canSign;
  const update = (patch: Partial<EqaReviewDraft>) => { if (!readOnly) { onChange(patch); clear(); } };

  function showIssue(issue: { code?: string; message: string }) {
    if (extra.current && ['communication', 'communicationDate', 'carDecision', 'carReference', 'nextReviewDate'].includes(issue.code ?? '')) {
      extra.current.open = true;
    }
    return handle(issue);
  }

  async function sign() {
    if (readOnly || busy || signing.current || stale || !canSign || needsPreliminary) return;
    // Báo ngay tại ô ngày trước khi khoá biểu mẫu. Main vẫn kiểm lại trên số liệu hiện hành.
    if (report.scope.roundId && report.rounds.length === 1) {
      const issue = eqaReviewDateError(report.rounds[0], draft.receivedDate, draft.communicationDate);
      if (issue && showIssue(issue)) return;
    }
    for (const key of ['conclusion', 'communication'] as const) {
      if (draft[key].trim().length >= 10) continue;
      showIssue({ code: key, message: 'Ghi ' + (key === 'conclusion' ? 'kết luận' : 'nội dung truyền đạt cho nhân viên')
        + ' từ 10 đến ' + EQA_PAPER_LIMITS[key] + ' ký tự để phiếu gọn một trang.' });
      return;
    }
    signing.current = true; onBusy(true); clear();
    try {
      // Ngày tạo tệp chỉ là căn cứ tham khảo, người ký quyết định ngày nhận thật.
      const notice = report.scope.roundId && report.rounds.length === 1 ? eqaReviewDateNotice(report.rounds[0], draft.receivedDate) : null;
      const period = report.scope.roundId ? report.rounds[0].round.round + ' / ' + report.scope.year : 'Cả năm ' + report.scope.year;
      const step = draft.kind === 'system_review' ? 'Xem xét hệ thống' : draft.kind === 'analysis_review' ? 'Phân tích' : 'Sơ khởi';
      const context = [label, period, step, report.program_name].join(' · ');
      if (!notice && !await confirmDialog(context, { title: signLabel + '?', confirmLabel: 'Xác nhận ký', danger: false })) return;
      if (notice && !await confirmDialog(context + '\n' + notice, { title: 'Kiểm tra ngày nhận báo cáo', confirmLabel: 'Ký với ngày này', cancelLabel: 'Sửa ngày', danger: false })) return;
      const result = await window.qcApi.reviewEqaReport({ data: draft });
      if (!result.ok) {
        if (result.error.code === 'stale') onRefresh();
        if (!showIssue(result.error)) await errorDialog(result.error.message);
        return;
      }
      showToast('Đã ghi xem xét báo cáo ngoại kiểm.'); onSaved();
    } catch (e) { await errorDialog(e instanceof Error ? e.message : 'Không ghi được xem xét.'); }
    finally { signing.current = false; onBusy(false); }
  }

  return <section className="panel eqa-report-editor" role="complementary" aria-label={readOnly ? 'Thông tin phiếu xem xét đã lưu' : 'Chỉnh sửa nội dung xem xét'}>
    <div className="panel-head"><h2>{label}</h2>
      {readOnly ? <span className="tag none">Chỉ xem</span> : dirty ? <span className="tag warn">Bản nháp</span>
        : signed ? <span className="tag ok">Đã ký</span> : <span className="tag none">Chưa ký</span>}
    </div>
    <div className="eqa-report-editor-body">
      {report.scope.roundId ? <div className="dayseg eqa-review-phases" role="group" aria-label="Phần xem xét">
        <button type="button" className={draft.kind === 'preliminary_review' ? 'on' : ''} aria-pressed={draft.kind === 'preliminary_review'} disabled={busy || readOnly} onClick={() => onKind('preliminary_review')}>Sơ khởi{report.reviews.some(r => r.current && r.kind === 'preliminary_review') && <span aria-hidden="true"> ✓</span>}</button>
        <button type="button" className={draft.kind === 'analysis_review' ? 'on' : ''} aria-pressed={draft.kind === 'analysis_review'} disabled={busy || readOnly} onClick={() => onKind('analysis_review')}>Phân tích{report.reviews.some(r => r.current && r.kind === 'analysis_review') && <span aria-hidden="true"> ✓</span>}</button>
      </div> : <p className="eqa-note">Xem xét hệ thống cả năm</p>}
      {readOnly && <p className="eqa-note">Đang xem thông tin phiếu đã lưu. Trở về bản đang sửa để tiếp tục nhập.</p>}
      {!readOnly && !canSign && <p className="eqa-note">Bạn có thể xem phiếu. Cần quyền duyệt hồ sơ để sửa và ký xem xét.</p>}
      {!readOnly && needsPreliminary && <p className="eqa-note">Ký xem xét sơ khởi trước khi ký phân tích. Nội dung đang nhập vẫn được giữ.</p>}
      {summary ? <div className="eqa-signed-summary">
        <div><b>{signed.actor_name}</b> · {new Date(signed.decided_at).toLocaleDateString('vi-VN')}
          <p>{EQA_ASSESSMENT_LABELS[signed.assessment]}</p></div>
        <div><b>{draft.kind === 'preliminary_review' ? 'Nhận xét sơ khởi' : 'Nhận định và hướng xử lý'}</b>
          <p>{signed.conclusion}</p></div>
      </div> : <div ref={rootRef} className="eqa-review-form">
        <fieldset className="eqa-review-fields" disabled={fieldsDisabled}>
          {report.scope.roundId && <DateField name="receivedDate" label="Ngày nhận báo cáo" disabled={fieldsDisabled} value={draft.receivedDate} onChange={(receivedDate) => update({ receivedDate })} />}
          <div className="field"><label htmlFor="eqa-review-assessment">Đánh giá sau xem xét</label><select id="eqa-review-assessment" name="assessment" value={draft.assessment} onChange={(e) => update({ assessment: e.target.value as EqaReviewAssessment })}>{Object.entries(EQA_ASSESSMENT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          <div className="field"><label htmlFor="eqa-review-conclusion">{draft.kind === 'preliminary_review' ? 'Nhận xét sơ khởi' : 'Nhận định và hướng xử lý'}</label><textarea id="eqa-review-conclusion" name="conclusion" rows={3} maxLength={EQA_PAPER_LIMITS.conclusion} value={draft.conclusion} onChange={(e) => update({ conclusion: e.target.value })} /><span className="eqa-note">{draft.conclusion.length}/{EQA_PAPER_LIMITS.conclusion} ký tự</span></div>
          {report.totals.warn > 0 && <div className="field"><label htmlFor="eqa-review-warning">Xử lý cảnh báo / lý do không điều tra</label><textarea id="eqa-review-warning" name="warningNote" rows={3} maxLength={EQA_PAPER_LIMITS.warningNote} value={draft.warningNote} onChange={(e) => update({ warningNote: e.target.value })} /></div>}
          <details className="eqa-review-extra" ref={extra} open={readOnly || draft.kind === 'system_review' || undefined}>
            <summary>Truyền đạt &amp; đề xuất CAR</summary>
            <div className="eqa-review-form">
              <div className="field"><label htmlFor="eqa-review-communication">Truyền đạt cho nhân viên</label><textarea id="eqa-review-communication" name="communication" rows={3} maxLength={EQA_PAPER_LIMITS.communication} value={draft.communication} onChange={(e) => update({ communication: e.target.value })} /></div>
              <DateField name="communicationDate" label="Ngày truyền đạt (nếu đã thực hiện)" disabled={fieldsDisabled} value={draft.communicationDate || ''} onChange={(communicationDate) => update({ communicationDate })} />
              <div className="field"><label htmlFor="eqa-review-car">Đề xuất CAR</label><select id="eqa-review-car" name="carDecision" value={draft.carDecision} onChange={(e) => update({ carDecision: e.target.value as EqaCarDecision,
                ...(!usesCarReference(e.target.value) && { carReference: '' }) })}>{Object.entries(EQA_CAR_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
              {(draft.carDecision === 'recorded' || draft.carDecision === 'proposed') && <div className="field"><label htmlFor="eqa-review-car-reference">Mã hồ sơ CAR / NCE{draft.carDecision === 'proposed' ? ' (nếu có)' : ''}</label><input id="eqa-review-car-reference" name="carReference" maxLength={EQA_PAPER_LIMITS.carReference} value={draft.carReference || ''} onChange={(e) => update({ carReference: e.target.value })} /></div>}
              <DateField name="nextReviewDate" label={draft.kind === 'system_review' ? 'Ngày hẹn xem xét tiếp theo' : 'Ngày hẹn xem xét tiếp theo (nếu có)'} disabled={fieldsDisabled} value={draft.nextReviewDate} onChange={(nextReviewDate) => update({ nextReviewDate })} />
            </div>
          </details>
          {draft.kind === 'system_review' && report.coverage.missing.map((r) => <fieldset key={r.test_id} className="eqa-coverage-fields"><legend>{r.test_name} · {r.instrument_name}</legend>{(['method', 'reason', 'result'] as const).map((field, index) => <div className="field" key={field}><label htmlFor={`${field}-${r.test_id}`}>{['Phương pháp thay thế', 'Lý do', 'Kết quả'][index]}</label><input id={`${field}-${r.test_id}`} name={`${field}-${r.test_id}`} maxLength={2000} value={draft.alternatives.find((a) => a.testId === r.test_id)?.[field] || ''} onChange={(e) => {
            const entry = draft.alternatives.find((a) => a.testId === r.test_id) || { testId: r.test_id, method: '', reason: '', result: '' };
            update({ alternatives: [...draft.alternatives.filter((a) => a.testId !== r.test_id), { ...entry, [field]: e.target.value }] });
          }} /></div>)}</fieldset>)}
        </fieldset>
        <FormErrorMessage rootRef={rootRef} error={error} id={errorId} />
      </div>}
    </div>
    {!readOnly && canSign && <div className="eqa-editor-footer">
      {summary ? <button type="button" className="btn ghost" disabled={busy} onClick={() => setEditingId(signed.id)}>Chỉnh sửa</button> : <>
        <button type="button" className="btn ghost" disabled={busy || (!dirty && !signed)}
          onClick={async () => { if (!dirty || await onReset()) setEditingId(''); }}>Bỏ thay đổi</button>
        <button type="button" className="btn teal" disabled={busy || stale || needsPreliminary} onClick={() => void sign()}>
          {signing.current ? 'Đang ký…' : signLabel}
        </button>
      </>}
    </div>}
  </section>;
}
