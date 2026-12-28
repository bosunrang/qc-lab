import { discardDossierForm, useDossierForm } from '../../lib/dossier-drafts';
import { useState } from 'react';
import { DateField } from '../../components/DateField';
import { EmptyState } from '../../components/EmptyState';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useFormError } from '../../lib/useFormError';
import { useNceStore } from '../../store/nce-store';
import { usePageDay } from '../../lib/useBusinessDay';
import type { NceCapaFinding, NceDecisionRow } from '../../../shared/qc-api';
import { observationAt } from '../../../main/domain/nce/observation';
import { matrixLevel } from '../../../main/domain/nce/risk-matrix';
import { NCE_EFFECTIVENESS_RESULT_LABEL, NCE_RISK_LEVEL_LABEL } from '../../../main/domain/nce/labels';
import { nceRiskText, nceRunLabel } from '../../../main/domain/nce/presentation';
import { useEditor, useMissingEditor, type SectionProps } from './useDossierEditor';
import { dateText, Field, OptionSelect, ScaleSelect, Section, timeText } from './shared';
import { decisionPayload as payload } from './decision-data';

interface ReviewPayload { observationSummary?: string; observationReason?: string; observationKey?: string; result: string; reviewedAt: string; evidence: string; residualSeverity: number; residualProbability: number; residualLevel: string; residualBasis: string; eqaDateBasis?: string; qcReason?: string; qcFindings?: NceCapaFinding[] }

function CapaFindings({ items }: { items: NceCapaFinding[] }) {
  return <details>
    <summary>{items.length} lần QC bị loại trong thời gian theo dõi</summary>
    <ul className="nce-list">{items.map(item => <li key={item.point_ids.join(',')}>
      {nceRunLabel({ date: item.date, runId: item.run_id })} · Mức {item.levels.join(', ')} · {item.rules.join(', ')}
    </li>)}</ul>
  </details>;
}

/** Kết quả từng lần đánh giá giữ đúng bằng chứng và nguy cơ đã lưu. */
function EffectivenessRecord({ row }: { row: NceDecisionRow }) {
  const value = payload<ReviewPayload>(row);
  return <li className="nce-effectiveness-item">
    <div className="nce-effectiveness-item-head">
      <div><h4>Đánh giá ngày {dateText(value.reviewedAt ?? '')}</h4><p className="nce-note">{row.actor_name} · {timeText(row.decided_at)}</p></div>
      <span className={`tag ${value.result === 'effective' ? 'ok' : value.result === 'ineffective' ? 'rej' : value.result === 'extend' ? 'warn' : 'none'}`}>{NCE_EFFECTIVENESS_RESULT_LABEL[value.result ?? ''] ?? 'Chưa ghi nhận kết luận'}</span>
    </div>
    <dl className="nce-capa-details">
      <div><dt>Bằng chứng</dt><dd>{value.evidence || 'Chưa ghi nhận bằng chứng.'}</dd></div>
      {value.observationSummary && <div><dt>Theo dõi</dt><dd>{value.observationSummary}</dd></div>}
      {value.observationReason && <div><dt>Căn cứ theo SOP</dt><dd>{value.observationReason}</dd></div>}
      {value.qcReason && <div><dt>Đối chiếu vi phạm QC</dt><dd>{value.qcReason}
        {!!value.qcFindings?.length && <CapaFindings items={value.qcFindings} />}</dd></div>}
      <div><dt>Nguy cơ còn lại</dt><dd>{value.result === 'effective' ? <>{NCE_RISK_LEVEL_LABEL[value.residualLevel ?? ''] ?? '—'} · điểm {nceRiskText(value.residualSeverity ?? 0, value.residualProbability ?? 0)}<small>Mức độ {value.residualSeverity ?? '—'} × khả năng {value.residualProbability ?? '—'}</small></> : 'Chưa đánh giá lại.'}</dd></div>
      {value.residualBasis && <div><dt>Căn cứ đánh giá lại</dt><dd>{value.residualBasis}</dd></div>}
      {value.eqaDateBasis && <div><dt>Đối chiếu ngày phát hành ngoại kiểm</dt><dd>{value.eqaDateBasis}</dd></div>}
    </dl>
  </li>;
}

export function EffectivenessSection(props: SectionProps) {
  const today = usePageDay();
  const { record, decisions, can } = props.dossier;
  const matrix = props.dossier.risk_matrix;
  const reviewStore = useNceStore((s) => s.reviewEffectiveness);
  const reviews = decisions.filter((d) => d.type === 'effectiveness');
  const editor = useEditor(props, 'capa', () => ({ effectivenessCriteria: record.effectiveness_criteria, effectivenessReviewDue: record.effectiveness_review_due }), { 'invalid-review-due': 'effDue' });
  const [draftForm, setForm] = useState<ReviewPayload | null>(null);
  const form = can.review_effectiveness ? draftForm : null;
  const findings = (props.dossier.capa_findings ?? []).filter(run => run.date <= (form?.reviewedAt || today));
  const observed = observationAt(props.dossier.observation, form?.reviewedAt || today, record.effectiveness_review_due);
  const qcChanged = !!form?.qcReason && JSON.stringify(form.qcFindings) !== JSON.stringify(findings);
  const changed = useDossierForm(draftForm, 'capa');
  const [draftVersion, setDraftVersion] = useState(0);
  const reviewError = useFormError({
    'observation-reason': 'revObservation', 'effectiveness-qc-reason': 'revQcReason',
    'review-before-previous': 'revDate', 'review-new-action': 'revResult',
    'invalid-result': 'revResult', 'invalid-review-date': 'revDate', 'review-before-action': 'revDate',
    'missing-evidence': 'revEvidence', 'missing-residual': ['revS', 'revP', 'revL', 'revB'],
    'residual-above-initial': ['revS', 'revP'],
    'residual-level-above-initial': 'revL',
    'residual-matrix': 'revL',
    'effectiveness-eqa-date': 'revDate', 'effectiveness-eqa-source': 'revEqaDateBasis',
  });
  const d = can.edit ? editor.draft : null;
  async function save() {
    if (!form) return;
    const review = form.result === 'effective' && findings.length ? form : { ...form, qcFindings: undefined, qcReason: undefined };
    const signed = review.result === 'effective' ? { ...review, observationKey: observed.key } : review;
    if (await props.run((base) => reviewStore({ ...base, expectedVersion: props.versionFor(draftVersion), review: signed }), { handleValidationError: reviewError.handle })) { setForm(null); props.onSaved?.(); }
  }
  const startReview = () => { reviewError.clear(); setDraftVersion(record.row_version); setForm({ result: '', reviewedAt: today, evidence: '', residualSeverity: 0, residualProbability: 0, residualLevel: '', residualBasis: '' }); };
  useMissingEditor(props, 'criteria', can.edit && !d ? editor.begin : null);
  useMissingEditor(props, 'effectiveness', can.review_effectiveness && !form ? startReview : null);
  const reviewAction = can.review_effectiveness && !form
    ? <button type="button" className="btn ghost sm" onClick={startReview}>Ghi đánh giá hiệu lực</button>
    : null;
  return (
    <Section group="effectiveness" title="Đánh giá hiệu lực và nguy cơ còn lại" actions={<>{editor.actions(can.edit)}{reviews.length > 0 && reviewAction}</>} disclosure={props.disclosure} headingLevel={props.headingLevel}>
      {props.dossier.capa_triggers.some(t => t.code === 'ineffective') && <div className="alert warn">Hoàn thành hành động khắc phục bổ sung rồi ghi đánh giá mới. Ngày đánh giá phải từ ngày đánh giá trước và ngày hoàn thành hành động trở đi.</div>}
      {props.dossier.missing.some((item) => item.code === 'effectiveness-basis-changed') && <div className="alert warn">Đánh giá cũ vẫn lưu trong lịch sử nhưng không còn khớp nội dung hiện tại. Rà soát tiêu chí, nguy cơ, hành động rồi ghi đánh giá mới.</div>}
      {props.dossier.missing.some(item => item.code === 'effectiveness-qc-changed') && <div className="alert warn">Vi phạm QC trong kỳ theo dõi đã thay đổi. Đối chiếu lại trước khi kết luận hiệu quả.</div>}
      {d ? (
        <div className="nce-capa-form" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          <Field label="Tiêu chí đánh giá hiệu lực (đặt trước khi đánh giá)" htmlFor="effCrit" required={record.tier === 'capa'} wide><textarea id="effCrit" aria-required={record.tier === 'capa'} rows={2} value={d.effectivenessCriteria} onChange={(e) => editor.set('effectivenessCriteria', e.target.value)} /></Field>
          <DateField label="Ngày dự kiến đánh giá" id="effDue" value={d.effectivenessReviewDue} onChange={(v) => editor.set('effectivenessReviewDue', v)} />
          {editor.formActions()}
        </div>
      ) : (
        <dl className="nce-capa-details">
          <div><dt>Tiêu chí đánh giá</dt><dd>{record.effectiveness_criteria || 'Chưa đặt tiêu chí'}</dd></div>
          <div><dt>Ngày dự kiến đánh giá</dt><dd className={record.overdue_review_days ? 'nce-overdue' : undefined}>
            {record.effectiveness_review_due ? dateText(record.effectiveness_review_due) : 'Chưa lên lịch'}
            {!!record.overdue_review_days && ` · quá hạn ${record.overdue_review_days} ngày`}{record.review_due_today && ' · đến hạn hôm nay'}
          </dd></div>
        </dl>
      )}
      {!form && (reviews.length > 0 ? <>
        <ol className="nce-effectiveness-list"><EffectivenessRecord row={reviews.at(-1)!} /></ol>
        {reviews.length > 1 && <details className="nce-effectiveness-history">
          <summary>Các lần đánh giá trước ({reviews.length - 1})</summary>
          <ol className="nce-effectiveness-list">{reviews.slice(0, -1).reverse().map((row) => <EffectivenessRecord key={row.id} row={row} />)}</ol>
        </details>}
      </> : <EmptyState size="compact" title="Chưa đánh giá hiệu lực" action={reviewAction}>Ghi bằng chứng theo tiêu chí đã đặt và kết luận hiệu quả của hành động.</EmptyState>)}
      {form && (
        <div className="nce-capa-form nce-subform" ref={reviewError.rootRef}>
          <FormErrorMessage rootRef={reviewError.rootRef} error={reviewError.error} id={reviewError.errorId} />
          <h4>Ghi đánh giá hiệu lực</h4>
          {props.versionFor(draftVersion) !== record.row_version && <p className="nce-editor-warning">Hồ sơ đã được cập nhật ở nơi khác</p>}
          <div className="nce-form-grid">
          <Field label="Kết luận" htmlFor="revResult" required><OptionSelect id="revResult" required value={form.result} options={NCE_EFFECTIVENESS_RESULT_LABEL} placeholder="— Chọn —" onChange={(v) => setForm({ ...form, result: v })} /></Field>
          <DateField required label="Ngày đánh giá" id="revDate" value={form.reviewedAt} onChange={(v) => setForm({ ...form, reviewedAt: v })} />
          </div>
          <Field label="Bằng chứng theo tiêu chí đã đặt" htmlFor="revEvidence" required wide><textarea id="revEvidence" aria-required="true" rows={2} value={form.evidence} onChange={(e) => setForm({ ...form, evidence: e.target.value })} /></Field>
          {observed.summary && <p className="nce-note nce-field-wide">{observed.summary}</p>}
          {form.result === 'effective' && observed.needsReason && <Field label="Căn cứ đánh giá theo SOP" htmlFor="revObservation" required wide>
            <textarea id="revObservation" aria-required="true" rows={2} maxLength={2000} value={form.observationReason ?? ''}
              placeholder="Giải trình việc đánh giá sớm, thiếu QC hoặc có vi phạm. Nếu chưa đủ bằng chứng, chọn theo dõi thêm."
              onChange={e => setForm({ ...form, observationReason: e.target.value })} />
          </Field>}
          {!!findings.length && <div className="alert warn"><CapaFindings items={findings} /></div>}
          {form.result === 'effective' && !!findings.length && <Field label="Căn cứ kết luận hiệu quả sau khi đối chiếu vi phạm QC" htmlFor="revQcReason" required wide>
            {qcChanged && <p className="nce-editor-warning">Danh sách QC đã thay đổi. Cập nhật giải trình theo các lần chạy hiện tại.</p>}
            <textarea id="revQcReason" aria-required="true" rows={2} maxLength={2000} value={form.qcReason ?? ''}
              onChange={e => setForm({ ...form, qcReason: e.target.value, qcFindings: findings })} />
          </Field>}
          {form.result === 'effective' && <>
            {!!props.dossier.eqa_followup?.date_checks?.length && <Field label="Căn cứ đối chiếu ngày phát hành thực tế" required htmlFor="revEqaDateBasis" wide>
              <p className="nce-note">{props.dossier.eqa_followup.date_checks.join(' ')}</p>
              <input id="revEqaDateBasis" aria-required="true" maxLength={2000} value={form.eqaDateBasis ?? ''} onChange={e => setForm({ ...form, eqaDateBasis: e.target.value })} />
            </Field>}
            <div className="nce-form-grid nce-capa-risk-grid">
            <Field label="Mức độ còn lại (1–5)" htmlFor="revS" required><ScaleSelect id="revS" required value={form.residualSeverity} onChange={(v) => setForm({ ...form, residualSeverity: v, residualLevel: matrix ? matrixLevel(matrix, v, form.residualProbability) : form.residualLevel })} /></Field>
            <Field label="Khả năng xảy ra còn lại (1–5)" htmlFor="revP" required><ScaleSelect id="revP" required value={form.residualProbability} onChange={(v) => setForm({ ...form, residualProbability: v, residualLevel: matrix ? matrixLevel(matrix, form.residualSeverity, v) : form.residualLevel })} /></Field>
            <Field label="Phân loại nguy cơ còn lại" htmlFor="revL" required>
              <OptionSelect id="revL" required value={form.residualLevel} options={NCE_RISK_LEVEL_LABEL} placeholder="— Chọn —" onChange={(v) => setForm({ ...form, residualLevel: v })} />
              {matrix && <p className="nce-note">{matrix.sopRef} · {NCE_RISK_LEVEL_LABEL[matrixLevel(matrix, form.residualSeverity, form.residualProbability)]}</p>}
            </Field>
            </div>
            <Field label="Căn cứ đánh giá lại" htmlFor="revB" required><input id="revB" aria-required="true" value={form.residualBasis} onChange={(e) => setForm({ ...form, residualBasis: e.target.value })} /></Field>
          </>}
          <div className="nce-form-actions nce-editor-actions nce-field-wide">
            <button type="button" className="btn ghost sm" disabled={props.pending} onClick={() => void discardDossierForm(changed, () => setForm(null))}>Huỷ</button>
            <button type="button" className="btn sm" disabled={props.busy} onClick={() => void save()}>Ghi đánh giá</button>
          </div>
        </div>
      )}
    </Section>
  );
}
