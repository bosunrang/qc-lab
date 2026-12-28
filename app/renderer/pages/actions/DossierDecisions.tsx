import { discardDossierForm, useDossierForm, useDossierDraft } from '../../lib/dossier-drafts';
// Các phần QUYẾT ĐỊNH của hồ sơ (append-only, có người chịu trách nhiệm):
// ảnh hưởng kết quả bệnh nhân, cho phép hoạt động trở lại, đánh giá hiệu lực,
// nộp duyệt/duyệt/trả lại/huỷ. Điều kiện của từng bước do main kiểm.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DateField } from '../../components/DateField';
import { EmptyState } from '../../components/EmptyState';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { controlValue, findFieldControl, formErrorFrom, pickField, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';
import { useFormError } from '../../lib/useFormError';
import { useNceStore } from '../../store/nce-store';
import { confirmDialog, reasonDialog } from '../../state/dialog-store';
import { ChevronDownIcon, InfoIcon } from '../../components/BtnIcons';
import { usePageDay } from '../../lib/useBusinessDay';
import { patientReviewPrompt } from '../../../main/domain/nce/patient-impact';
import type { NceCapaFinding } from '../../../shared/qc-api';
import { matrixLevel } from '../../../main/domain/nce/risk-matrix';
import type { NceDecisionRow, NceReleasePreview, NceTechnicalAssessmentInput, NceTechnicalPrefillView } from '../../../shared/qc-api';
import {
  NCE_EFFECTIVENESS_RESULT_LABEL, NCE_MEAN_RESET_LABEL, NCE_PATIENT_OUTCOME_LABEL, NCE_RISK_LEVEL_LABEL,
  NCE_CONTROL_LABEL, NCE_TECHNICAL_ERROR_LABEL, NCE_TECHNICAL_SIGNAL_LABEL,
} from '../../../main/domain/nce/labels';
import { nceRerunChoices, nceRiskText, nceRunLabel, type NceRunChoice } from '../../../main/domain/nce/presentation';
import { NCE_PATIENT_OUTCOMES, type NcePatientOutcome } from '../../../main/domain/nce/types';
import { uncorrectedPatientImpacts } from '../../../main/domain/nce/tier';
import { canReviewNewLot, newLotContext, STABLE_POINTS, technicalCautions, verificationGroup } from '../../../main/domain/nce/technical-prefill';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { useEditor, useMissingEditor, type SectionProps } from './DossierContent';
import { dateText, Facts, Field, InlineFieldErrorContext, OptionSelect, runPoints, ScaleSelect, Section, SnapshotTable, timeText } from './shared';
import { decisionPayload as payload } from './decision-data';
import { ReleasePrerequisites, ReleasePreview } from './ReleasePreview';
import { stageForMissing } from './workflow';

// ------------------------------------------ 3. Xác minh kỹ thuật IQC

function TechnicalGuide({ source }: { source: NceTechnicalPrefillView | null }) {
  const notes = source?.notes ?? [];
  const guide = <>
    <p>Dùng cùng đơn vị và ghi rõ nguồn. Không dùng một kết quả chạy lại đơn lẻ để tính Bias.</p>
    {source && <>
      <p>Số liệu điền sẵn tính theo % so với Mean đích. Kiểm tra lại trước khi ghi.</p>
      <ul>
        {source.stableBias != null && <li>Bias ổn định tính từ {source.stableCount} điểm QC được chấp nhận trước sự cố.</li>}
        {source.provisionalBias != null && <li>Bias tạm tính {metricDisplay(source.provisionalBias, source.provisionalBias)}% từ {source.stableCount} điểm QC nền, chỉ để tham khảo.</li>}
        {source.incidentCount > 0 && <li>Bias lúc sự cố tính từ {source.incidentCount} điểm trong chuỗi vi phạm.</li>}
        <li>Cỡ dữ liệu xác minh là số điểm dùng tính độ phân tán. Cả hai ô dùng cùng nhóm điểm, mặc định là SD mẫu của Bias% trong chuỗi sự cố.</li>
        {source.sdSource && <li>Nguồn SD ban đầu · {source.sdSource}</li>}
        {source.teaCapturedAt && <li>TEa ghi nhận lúc nhập QC · {timeText(source.teaCapturedAt)}. Với điểm nhập hồi cứu, đối chiếu tiêu chuẩn ngày chạy.</li>}
        {source.tea == null && <li>Nhập TEa và nguồn có hiệu lực khi xảy ra sự cố.</li>}
      </ul>
    </>}
  </>;
  return (
    <details className="nce-technical-prefill">
      <summary>
        <InfoIcon />
        <span>{source ? `Số liệu điền sẵn · M${source.level} · Lô ${source.lot}` : 'Hướng dẫn đánh giá định lượng'}
          {notes.length > 0 && <span className="nce-prefill-count"> · {notes.length} lưu ý</span>}
        </span>
        <ChevronDownIcon />
      </summary>
      <div className="nce-prefill-body">
        {notes.length > 0 ? <>
          <ul>{notes.map(note => <li key={note}>{note}</li>)}</ul>
          <details className="nce-prefill-source">
            <summary>Cách tính và nguồn dữ liệu</summary>
            {guide}
          </details>
        </> : guide}
      </div>
    </details>
  );
}

interface TechnicalPayload extends NceTechnicalAssessmentInput {
  newLotContext?: string;
  stableBiasCount?: number;
  incidentBiasCount?: number;
  deltaSeCrit: number | null; deltaReCrit: number | null; seObs: number | null; reObs: number | null;
  technicalSignal: 'below_threshold' | 'exceeds_threshold' | 'not_calculated';
}

const METRIC_MODE_LABEL = { calculated: 'Tính ngưỡng TEa / Bias / SD', not_applicable: 'Không áp dụng định lượng' } as const;
const NEW_LOT_MODE = { ...METRIC_MODE_LABEL, new_lot: 'Lô mới chưa thiết lập được Bias nền' };

function TechnicalCautions({ items }: { items: readonly string[] }) {
  return items.length ? <div className="alert warn"><ul className="nce-list">{items.map(item => <li key={item}>{item}</li>)}</ul></div> : null;
}

function NewLotEvidence({ value }: { value: Partial<TechnicalPayload> }) {
  return <dl className="nce-technical-evidence">
    <div><dt>Lô mới chưa có Bias nền</dt><dd><b>{value.newLotContext}</b><p>{value.metricReason}</p></dd></div>
    <div><dt>SOP và phiên bản</dt><dd>{value.newLotSop}</dd></div>
    <div><dt>Tiêu chí thay thế</dt><dd>{value.newLotCriteria}</dd></div>
    <div><dt>Kết quả và bằng chứng</dt><dd>{value.newLotEvidence}</dd></div>
  </dl>;
}
const EMPTY_TECHNICAL: NceTechnicalAssessmentInput = {
  dispersionMode: 'automatic', dispersionSource: '',
  errorNature: 'undetermined', verificationMethod: '', correctiveEvidence: '', technicalConclusion: '',
  metricMode: 'not_applicable', metricReason: '', unit: '', tea: null, teaSource: '', stableBias: null,
  incidentBias: null, postCorrectionBias: null, sd: null, sdSource: '', observedDispersion: null, sampleCount: null,
  meanResetDecision: 'not_applicable', meanResetReason: '', meanResetEvidence: '',
};

const numberText = (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value) ? String(Number(value.toPrecision(10))) : '—';
const metricNumber = (value: string): number | null => value === '' ? null : Number(value);
// Ô điền sẵn hiển thị gọn. Chỉ thay giá trị gốc khi người dùng thực sự sửa ô đó.
function metricDisplay(value: number | null | undefined, original: number | null | undefined) {
  if (value == null || value !== original) return value ?? '';
  return Number(value.toFixed(3)) || value;
}

// Chỉ định vị lỗi main trả về, không lặp lại phép tính hay điều kiện nghiệp vụ.
const TECHNICAL_FIELD_ERRORS: FieldErrorMap = {
  'technical-error-nature': 'techNature', 'technical-method': 'techMethod',
  'technical-control': 'techControl', 'technical-classification': 'techClassification',
  'technical-stable-bias': 'techStableBias',
  'technical-new-lot': 'techMode', 'technical-new-lot-sop': 'techNewLotSop',
  'technical-new-lot-criteria': 'techNewLotCriteria', 'technical-new-lot-evidence': 'techNewLotEvidence',
  'technical-bias-source': 'techBiasSource',
  'technical-evidence': 'techEvidence', 'technical-conclusion': 'techConclusion',
  'technical-metric-mode': 'techMode', 'technical-metric-reason': 'techMetricReason',
  'technical-systematic-metrics': 'techMode', 'technical-unit': 'techUnit',
  'technical-tea': 'techTea', 'technical-tea-source': 'techTeaSource',
  'technical-bias': ['techStableBias', 'techIncidentBias'], 'technical-sd': 'techSd',
  'technical-sd-source': 'techSdSource', 'technical-dispersion': 'techDispersion',
  'technical-sample-count': 'techN', 'technical-mean-reset': 'techMean',
  'technical-dispersion-source': 'techDispersionSource',
  'technical-insufficient': 'techExternal', 'technical-source-changed': 'techExternal',
  'technical-verification': 'techVerificationTo',
  'technical-mean-reset-reason': 'techMeanReason',
  'technical-mean-reset-metrics': ['techTea', 'techPostBias', 'techMode'],
  'technical-mean-reset-bias': 'techPostBias', 'technical-mean-reset-evidence': 'techMeanEvidence',
};

export function TechnicalAssessmentSection(props: SectionProps) {
  const { record, decisions, runs, can } = props.dossier;
  const saveAssessment = useNceStore((s) => s.recordTechnicalAssessment);
  const assessments = decisions.filter((decision) => decision.type === 'technical_assessment');
  const [draftForm, setForm] = useState<NceTechnicalAssessmentInput | null>(null);
  const form = can.edit ? draftForm : null;
  const changed = useDossierForm(draftForm, 'technical');
  const [draftVersion, setDraftVersion] = useState(0);
  const formRoot = useRef<HTMLDivElement>(null);
  const [fieldError, setFieldError] = useState<FormError | null>(null);
  const errorId = useInvalidField(formRoot, fieldError);
  useEffect(() => {
    const field = fieldError?.fields[0];
    if (formRoot.current && field) findFieldControl(formRoot.current, field)?.scrollIntoView({ block: 'center' });
  }, [fieldError]);
  const requiresMeanReview = runs
    .filter((run) => run.role !== 'rerun')
    .some((run) => runPoints(run).some((point) => point.rules.some((rule) => ['8x', '9x', '10x', '12x'].includes(rule))));
  const latest = assessments.at(-1);
  const savedDraft = props.dossier.technical_draft;
  const biasWarning = props.dossier.missing.find(item => item.code === 'technical-bias-unverified');

  function set<K extends keyof NceTechnicalAssessmentInput>(key: K, value: NceTechnicalAssessmentInput[K]) {
    setFieldError(null);
    setForm((current) => current ? { ...current, [key]: value } : current);
  }

  // Số liệu main tính sẵn từ dữ liệu QC (đơn vị %, TEa vận hành, Bias, SD…):
  // điền vào form khi mở, người dùng xem lại và sửa nếu cần (đánh giá giao
  // diện 09/11/2026). Bản chất sai số gợi ý theo loại sai số của lần khởi đầu.
  const [prefilled, setPrefilled] = useState<NceTechnicalPrefillView | null>(null);
  const external = form?.dispersionMode === 'external';
  const verification = form?.dispersionMode === 'verification';
  const verificationSource = form?.verificationKey ? prefilled : props.dossier.technical_prefill;
  const points = verificationSource?.verificationPoints ?? [];
  const group = verification ? verificationGroup(verificationSource, form?.verificationFrom, form?.verificationTo) : null;
  const dispersion = verification ? group : prefilled;
  const currentSource = props.dossier.technical_prefill;
  const newLot = form?.metricMode === 'new_lot';
  const eligible = canReviewNewLot(currentSource);
  const independent = external && (form?.biasSource?.trim().length ?? 0) >= 5
    && form?.sdSource.trim() !== currentSource?.sdSource && form?.teaSource.trim() !== currentSource?.teaSource;
  const stale = newLot ? !eligible || form.evidenceKey !== currentSource.evidenceKey
    : form?.metricMode === 'calculated' && !independent && ((form.evidenceKey ?? '') !== (currentSource?.evidenceKey ?? '')
    || (verification && !!form.verificationKey && form.verificationKey !== verificationGroup(currentSource, form.verificationFrom, form.verificationTo)?.verificationKey));
  const offerNewLot = eligible && !stale && form?.evidenceKey === currentSource.evidenceKey;
  const insufficient = form?.metricMode === 'calculated' && !external && (dispersion?.observedDispersion == null || prefilled?.triggerVoided);
  const customBias = form && (!prefilled || prefilled.triggerVoided || form.unit !== prefilled.unit
    || form.stableBias !== prefilled.stableBias || form.incidentBias !== prefilled.incidentBias);
  const cautions = form?.metricMode === 'calculated' ? technicalCautions({
    tea: form.tea, sd: form.sd, stableBias: form.stableBias,
    sampleCount: external ? form.sampleCount : dispersion?.sampleCount,
    incidentBiasCount: prefilled && !prefilled.triggerVoided && form.unit === prefilled.unit
      && form.incidentBias === prefilled.incidentBias ? prefilled.incidentCount : null,
  }) : [];
  function changeMode(mode: NceTechnicalAssessmentInput['metricMode']) {
    if (!form || mode === form.metricMode) return;
    setFieldError(null);
    const base = { ...form, metricMode: mode, metricReason: '', controlStatus: undefined };
    if (mode === 'new_lot') base.meanResetDecision = requiresMeanReview ? 'not_allowed' : 'not_applicable';
    // Nháp lô mới không chứa số liệu ẩn của chế độ tính ngưỡng.
    setForm(mode === 'calculated' && !form.unit && prefilled ? withSource(base, prefilled) : base);
  }
  function withSource(base: NceTechnicalAssessmentInput, p: NceTechnicalPrefillView): NceTechnicalAssessmentInput {
    return { ...base, evidenceKey: p.evidenceKey, unit: p.unit, tea: p.tea, teaSource: p.teaSource,
      stableBias: p.stableBias, incidentBias: p.incidentBias, sd: p.sd, sdSource: p.sdSource,
      biasSource: '', controlStatus: undefined, verificationFrom: '', verificationTo: '', verificationKey: '',
      dispersionMode: base.dispersionMode === 'verification' ? 'automatic' : base.dispersionMode };
  }
  function startForm() {
    setFieldError(null);
    setDraftVersion(record.row_version);
    const base: NceTechnicalAssessmentInput = { ...EMPTY_TECHNICAL, meanResetDecision: requiresMeanReview ? 'not_allowed' : 'not_applicable' };
    const errorNature = record.error_class === 'SE' ? 'systematic' : record.error_class === 'RE' ? 'random' : base.errorNature;
    // Giữ nguồn và lưu ý khớp với số liệu lúc mở bản nháp.
    const prefill = props.dossier.technical_prefill;
    setPrefilled(prefill);
    if (savedDraft) { setForm({ ...savedDraft.assessment }); return; }
    if (!prefill) { setForm({ ...base, errorNature }); return; }
    setForm(withSource({ ...base, errorNature, metricMode: 'calculated' }, prefill));
  }

  async function save(advance = false, draft = false) {
    if (!form) return;
    const reviewAgain = newLot || (latest && payload<TechnicalPayload>(latest).metricMode === 'new_lot');
    if (!draft && record.status === 'released' && (reviewAgain || form.controlStatus === 'uncontrolled' || form.controlStatus === 'insufficient')
      && !await confirmDialog('Bản đánh giá mới sẽ tạm dừng hoạt động trở lại trong hồ sơ. Cần rà soát lại ảnh hưởng bệnh nhân và có QC mới trước khi cho phép lại. Quyết định và mốc QC cũ vẫn được lưu.', {
        title: 'Tạm dừng hoạt động trở lại', confirmLabel: 'Ghi và tạm dừng', cancelAsBack: true,
      })) return;
    setFieldError(null);
    const assessment = external ? form : {
      ...form, sampleCount: dispersion?.sampleCount ?? null, observedDispersion: dispersion?.observedDispersion ?? null,
      verificationKey: group?.verificationKey, dispersionSource: '',
    };
    if (await props.run((base) => saveAssessment({ ...base, expectedVersion: props.versionFor(draftVersion), assessment, draft }), {
      handleValidationError: (error) => {
        const root = formRoot.current;
        if (!root || root.closest('.nce-stage[hidden]')) return false;
        const mapped = formErrorFrom(error, TECHNICAL_FIELD_ERRORS);
        const field = pickField(mapped.fields, (id) => {
          const control = findFieldControl(root, id);
          return control ? controlValue(control) : null;
        });
        if (!field) return false;
        setFieldError({ message: mapped.message, fields: [field] });
        return true;
      },
    })) { setFieldError(null); setForm(null); if (!draft && advance && form.controlStatus === 'controlled') props.onContinue?.(); }
  }

  useMissingEditor(props, 'technical', can.edit && !form ? startForm : null);
  if (record.source !== 'iqc') {
    return <Section title="Xác minh kỹ thuật"><div className="nce-technical-na"><span className="tag none">Không áp dụng</span><p>Hồ sơ này không phát sinh từ nội kiểm. Bằng chứng kỹ thuật được ghi ở phần điều tra và hành động phù hợp với nguồn sự cố.</p></div></Section>;
  }

  return (
    <Section title="Xác minh kỹ thuật IQC" actions={can.edit && (savedDraft || latest) && !form ? <button type="button" className="btn ghost sm" onClick={startForm}>{savedDraft ? 'Tiếp tục bản nháp' : 'Ghi đánh giá mới'}</button> : null}>
      {savedDraft && !form && <p className="nce-note" role="status">Bản nháp của {savedDraft.actor_name} · {timeText(savedDraft.at)} · Chưa hoàn tất xác minh kỹ thuật.</p>}
      {latest && !form ? (() => {
        const value = payload<TechnicalPayload>(latest);
        const calculated = value.metricMode === 'calculated';
        const tone = value.technicalSignal === 'exceeds_threshold' ? 'warn' : value.technicalSignal === 'below_threshold' ? 'ok' : 'none';
        return <div className="nce-technical-record">
          {biasWarning && <p className="nce-editor-warning" role="alert">{biasWarning.message}</p>}
          <div className="nce-technical-record-head">
            <div><p className="nce-eyebrow">Kết luận kỹ thuật gần nhất</p><h3>{NCE_TECHNICAL_ERROR_LABEL[value.errorNature ?? ''] ?? 'Chưa ghi nhận bản chất sai số'}</h3><p className="nce-technical-conclusion">{value.technicalConclusion}</p><p className="nce-technical-record-meta">{latest.actor_name} · {timeText(latest.decided_at)}</p></div>
            <span className={`tag ${tone}`}>{value.metricMode === 'new_lot' ? 'Theo SOP · Không tính ngưỡng' : NCE_TECHNICAL_SIGNAL_LABEL[value.technicalSignal ?? ''] ?? 'Chưa tính'}</span>
          </div>
          <dl className="nce-technical-evidence">
            <div><dt>Trạng thái kiểm soát</dt><dd>{value.controlStatus ? NCE_CONTROL_LABEL[value.controlStatus] : 'Chưa ghi trạng thái riêng'}</dd></div>
            {value.classificationReason && <div><dt>Căn cứ phân loại lại</dt><dd>{value.classificationReason}</dd></div>}
            <div><dt>Phương pháp xác minh</dt><dd>{value.verificationMethod}</dd></div>
            <div><dt>Xử lý và bằng chứng</dt><dd>{value.correctiveEvidence}</dd></div>
          </dl>
          {calculated && <TechnicalCautions items={technicalCautions(value)} />}
          {calculated ? <details className="nce-technical-calculations">
          <summary>Số liệu và căn cứ định lượng</summary>
          <div className="nce-technical-metrics">
            <div><span>ΔSEcrit</span><b>{numberText(value.deltaSeCrit)}</b><small>(TEa − |Bias ổn định|) / SD − 1,65</small></div>
            <div><span>SEobs</span><b>{numberText(value.seObs)}</b><small>|Bias sự cố − Bias ổn định| / SD</small></div>
            <div><span>ΔREcrit</span><b>{numberText(value.deltaReCrit)}</b><small>(TEa − |Bias ổn định|) / (1,65 × SD)</small></div>
            <div><span>REobs</span><b>{numberText(value.reObs)}</b><small>Độ phân tán quan sát / SD</small></div>
          </div>
          <Facts items={[
            ['Đơn vị chung', value.unit], ['TEa / APS', numberText(value.tea)], ['Nguồn TEa / APS', value.teaSource],
            ['Bias ổn định trước sự cố', numberText(value.stableBias) + (value.stableBiasCount ? ` · ${value.stableBiasCount} điểm QC nền` : '')],
            ['Bias lúc sự cố', numberText(value.incidentBias)],
            ['SD nội bộ', numberText(value.sd)], ['Nguồn / khoảng dữ liệu SD', value.sdSource],
            ['Độ phân tán quan sát', numberText(value.observedDispersion)], ['Cỡ dữ liệu xác minh', numberText(value.sampleCount)],
            ['Nguồn dữ liệu xác minh', value.dispersionSource || 'Chưa ghi nguồn riêng'],
            ...(value.biasSource ? [['Căn cứ Bias nhập riêng', value.biasSource] as [string, string]] : []),
            ['Bias sau khắc phục', numberText(value.postCorrectionBias)],
          ]} />
          </details> : value.metricMode === 'new_lot' ? <NewLotEvidence value={value} /> : <dl className="nce-technical-evidence"><div><dt>Đánh giá định lượng</dt><dd><b>{value.metricMode === 'not_applicable' ? 'Không áp dụng' : 'Chưa ghi nhận'}</b><p>{value.metricReason}</p></dd></div></dl>}
          {requiresMeanReview && <div className="nce-technical-mean"><p className="nce-eyebrow">Xem xét Mean/SD mới</p><b>{NCE_MEAN_RESET_LABEL[value.meanResetDecision ?? ''] ?? 'Chưa ghi nhận'}</b><p>{value.meanResetReason}</p>{value.meanResetEvidence && <small>{value.meanResetEvidence}</small>}</div>}
        </div>;
      })() : !form && !savedDraft && <EmptyState size="compact" title="Chưa có đánh giá kỹ thuật" action={can.edit && <button type="button" className="btn ghost" onClick={startForm}>Ghi đánh giá</button>}>Ghi bản chất sai số, bằng chứng xử lý và kết luận xác minh.</EmptyState>}

      {form && <InlineFieldErrorContext.Provider value={fieldError ? { field: fieldError.fields[0], id: errorId, message: fieldError.message } : null}><div className="nce-technical-form" ref={formRoot}>
        {props.versionFor(draftVersion) !== record.row_version && <p className="nce-editor-warning">Hồ sơ đã được cập nhật ở nơi khác</p>}
        <section className="nce-technical-form-section" aria-label="Bản chất sai số và bằng chứng">
        <h3>Bản chất sai số và bằng chứng</h3>
        <div className="nce-technical-mode"><Field label="Bản chất sai số" htmlFor="techNature" required><OptionSelect id="techNature" required value={form.errorNature} options={NCE_TECHNICAL_ERROR_LABEL} onChange={(value) => set('errorNature', value as NceTechnicalAssessmentInput['errorNature'])} /></Field></div>
        {record.error_class === 'SE' && form.errorNature !== 'systematic' &&
          <Field label="Căn cứ thay đổi nhận định sai số hệ thống" htmlFor="techClassification" required wide>
            <input id="techClassification" aria-required="true" maxLength={2000} value={form.classificationReason ?? ''} onChange={e => set('classificationReason', e.target.value)} />
          </Field>}
        <div className="nce-form-grid">
          <Field label="Phương pháp xác minh" htmlFor="techMethod" required><textarea id="techMethod" aria-required="true" rows={2} value={form.verificationMethod} onChange={(event) => set('verificationMethod', event.target.value)} placeholder="Đối chiếu nhật ký máy, hiệu chuẩn, lô vật liệu, thao tác…" /></Field>
          <Field label="Xử lý kỹ thuật và bằng chứng sau khắc phục" htmlFor="techEvidence" required><textarea id="techEvidence" aria-required="true" rows={2} value={form.correctiveEvidence} onChange={(event) => set('correctiveEvidence', event.target.value)} /></Field>
        </div>
        </section>

        <section className="nce-technical-form-section" aria-label="Đánh giá định lượng">
        <h3>Đánh giá định lượng</h3>
        <div className="nce-technical-mode"><Field label="Cách đánh giá" htmlFor="techMode" required><OptionSelect id="techMode" required value={form.metricMode} options={eligible || newLot ? NEW_LOT_MODE : METRIC_MODE_LABEL} onChange={(value) => changeMode(value as NceTechnicalAssessmentInput['metricMode'])} /></Field></div>
        {newLot ? <div className="nce-technical-inputs">
          {stale ? <div className="nce-editor-warning" role="alert">
            {eligible ? <>Dữ liệu QC đã đổi. Đối chiếu lại lô và tiêu chí trước khi ghi.
              <button type="button" className="btn ghost sm" onClick={() => {
                setPrefilled(currentSource); setForm({ ...withSource(form, currentSource), newLotEvidence: '' }); setFieldError(null);
              }}>Cập nhật số liệu QC</button></> : 'Dữ liệu hiện tại không còn phù hợp với đánh giá lô mới. Chọn lại cách đánh giá.'}
          </div> : <p className="nce-note">{currentSource && newLotContext(currentSource)} · Không tính ngưỡng khi chưa có Bias nền.</p>}
          <div className="nce-form-grid">
            <Field label="Lý do chưa thiết lập được Bias nền" htmlFor="techMetricReason" required>
              <input id="techMetricReason" aria-required="true" maxLength={2000} value={form.metricReason} onChange={e => set('metricReason', e.target.value)} />
            </Field>
            <Field label="SOP đã phê duyệt và phiên bản" htmlFor="techNewLotSop" required>
              <input id="techNewLotSop" aria-required="true" maxLength={500} value={form.newLotSop ?? ''} onChange={e => set('newLotSop', e.target.value)} />
            </Field>
            <Field label="Tiêu chí chấp nhận thay thế" htmlFor="techNewLotCriteria" required>
              <textarea id="techNewLotCriteria" aria-required="true" rows={3} maxLength={2000} value={form.newLotCriteria ?? ''} onChange={e => set('newLotCriteria', e.target.value)} />
            </Field>
            <Field label="Kết quả đối chiếu và bằng chứng" htmlFor="techNewLotEvidence" required>
              <textarea id="techNewLotEvidence" aria-required="true" rows={3} maxLength={4000} value={form.newLotEvidence ?? ''} onChange={e => set('newLotEvidence', e.target.value)} />
            </Field>
          </div>
        </div> : form.metricMode === 'calculated' ? <div className="nce-technical-inputs">
          {stale && currentSource && <div className="nce-editor-warning" role="alert">
            Số liệu QC đã đổi. Kiểm tra lại trước khi thay các ô TEa, Bias và SD bằng số liệu hiện tại.
            <button type="button" className="btn ghost sm" onClick={() => {
              setPrefilled(currentSource); setForm(withSource(form, currentSource)); setFieldError(null);
            }}>Cập nhật số liệu QC</button>
          </div>}
          <TechnicalGuide source={prefilled} />
          <div className="nce-form-grid nce-technical-input-grid">
            <Field label="Đơn vị chung" htmlFor="techUnit" required><input id="techUnit" aria-required="true" value={form.unit} onChange={(event) => set('unit', event.target.value)} /></Field>
            <Field label="TEa / APS" htmlFor="techTea" required><input id="techTea" aria-required="true" type="number" step="any" value={metricDisplay(form.tea, prefilled?.tea)} onChange={(event) => set('tea', metricNumber(event.target.value))} /></Field>
            <Field label="SD nội bộ" htmlFor="techSd" required><input id="techSd" aria-required="true" type="number" min="0" step="any" value={metricDisplay(form.sd, prefilled?.sd)} onChange={(event) => set('sd', metricNumber(event.target.value))} /></Field>
            <Field label="Cỡ dữ liệu xác minh" htmlFor="techN" required={external}><input id="techN" aria-required={external} type="number" min="2" step="1" readOnly={!external} placeholder={insufficient ? 'Chưa đủ dữ liệu' : undefined} value={(external ? form.sampleCount : dispersion?.sampleCount) ?? ''} onChange={(event) => set('sampleCount', metricNumber(event.target.value))} /></Field>
            <Field label="Bias ổn định trước sự cố" htmlFor="techStableBias" required={!offerNewLot}>
              <input id="techStableBias" aria-required={!offerNewLot} type="number" step="any"
                placeholder={prefilled?.provisionalBias != null
                  ? `Tạm tính ${metricDisplay(prefilled.provisionalBias, prefilled.provisionalBias)}% · ${prefilled.stableCount}/${STABLE_POINTS}`
                  : prefilled?.stableBias == null ? 'Chưa có điểm nền' : undefined}
                value={metricDisplay(form.stableBias, prefilled?.stableBias)} onChange={event => set('stableBias', metricNumber(event.target.value))} />
              {offerNewLot && <button type="button" className="nce-bias-sop" aria-label="Đánh giá lô mới theo SOP"
                title="Đánh giá lô mới theo SOP khi chưa thiết lập được Bias nền" onClick={() => {
                  changeMode('new_lot');
                  requestAnimationFrame(() => formRoot.current?.querySelector<HTMLInputElement>('#techMetricReason')?.focus());
                }}><span>Theo </span>SOP</button>}
            </Field>
            <Field label="Bias lúc sự cố" htmlFor="techIncidentBias" required><input id="techIncidentBias" aria-required="true" type="number" step="any" value={metricDisplay(form.incidentBias, prefilled?.incidentBias)} onChange={(event) => set('incidentBias', metricNumber(event.target.value))} /></Field>
            <Field label="Bias sau khắc phục (khi xét Mean/SD)" htmlFor="techPostBias" required={requiresMeanReview && form.meanResetDecision === 'eligible'}><input id="techPostBias" aria-required={requiresMeanReview && form.meanResetDecision === 'eligible'} type="number" step="any" value={form.postCorrectionBias ?? ''} onChange={(event) => set('postCorrectionBias', metricNumber(event.target.value))} /></Field>
            <Field label="Độ phân tán quan sát" htmlFor="techDispersion" required={external}><input id="techDispersion" aria-required={external} type="number" min="0" step="any" readOnly={!external} placeholder={insufficient ? 'Chưa đủ dữ liệu' : undefined} value={external ? (form.observedDispersion ?? '') : metricDisplay(dispersion?.observedDispersion, dispersion?.observedDispersion)} onChange={(event) => set('observedDispersion', metricNumber(event.target.value))} /></Field>
            <Field label="Nguồn TEa / APS và phiên bản" htmlFor="techTeaSource" required><input id="techTeaSource" aria-required="true" value={form.teaSource} onChange={(event) => set('teaSource', event.target.value)} /></Field>
            <Field label="Nguồn / khoảng dữ liệu SD" htmlFor="techSdSource" required><input id="techSdSource" aria-required="true" value={form.sdSource} onChange={(event) => set('sdSource', event.target.value)} /></Field>
          </div>
          <TechnicalCautions items={cautions} />
          <div className="nce-dispersion-source">
            {(customBias || external) && <Field label="Căn cứ của Bias nhập riêng" htmlFor="techBiasSource" required={!!customBias}>
              <input id="techBiasSource" aria-required={!!customBias} maxLength={500} placeholder="Nguồn dữ liệu, mã phiếu hoặc khoảng thời gian đối chiếu" value={form.biasSource ?? ''} onChange={e => set('biasSource', e.target.value)} />
            </Field>}
            {insufficient && <p className="nce-note" role="status">{prefilled?.triggerVoided ? 'Điểm khởi đầu đã huỷ. Cần nguồn xác minh khác.' : 'Chưa đủ 2 điểm QC hợp lệ trong chuỗi sự cố. Bạn có thể lưu nháp và bổ sung bằng chứng sau.'}</p>}
            {!external && (points.length >= 2 || verification) && <>
              <label className="nce-check"><input type="checkbox" id="techVerification" checked={verification} onChange={event => {
                set('dispersionMode', event.target.checked ? 'verification' : 'automatic'); set('verificationKey', '');
              }} />Tính độ phân tán từ nhóm QC xác minh sau sự cố · M{prefilled?.level} · Lô {prefilled?.lot}</label>
              {verification && <div className="nce-form-grid">
                <Field label="Từ lần QC" htmlFor="techVerificationFrom" required>
                  <select id="techVerificationFrom" value={form.verificationFrom ?? ''} onChange={event => {
                    set('verificationFrom', event.target.value); set('verificationTo', ''); set('verificationKey', '');
                  }}>
                    <option value="">Chọn điểm đầu</option>
                    {points.slice(0, -1).map(p => <option key={p.id} value={p.id}>{nceRunLabel(p)} · Bias {numberText(p.bias)}%</option>)}
                  </select>
                </Field>
                <Field label="Đến lần QC" htmlFor="techVerificationTo" required>
                  <select id="techVerificationTo" disabled={!form.verificationFrom} value={form.verificationTo ?? ''} onChange={event => {
                    set('verificationTo', event.target.value); setPrefilled(verificationSource);
                    set('verificationKey', verificationGroup(verificationSource, form.verificationFrom, event.target.value)?.verificationKey ?? '');
                  }}>
                    <option value="">Chọn điểm cuối</option>
                    {points.slice(points.findIndex(p => p.id === form.verificationFrom) + 1).map(p => <option key={p.id} value={p.id}>{nceRunLabel(p)} · Bias {numberText(p.bias)}%</option>)}
                  </select>
                </Field>
                <p className="nce-note nce-field-wide">{group?.dispersionSource ?? 'Chọn các lần xác minh liên tiếp theo SOP. Bias lúc sự cố được giữ nguyên.'}</p>
              </div>}
            </>}
            {!verification && <label className="nce-check"><input type="checkbox" id="techExternal" checked={external} onChange={event => set('dispersionMode', event.target.checked ? 'external' : 'automatic')} />Dùng số liệu xác minh từ nguồn khác</label>}
            {fieldError?.fields[0] === 'techExternal' && <p className="field-error" id={errorId} role="alert">{fieldError.message}</p>}
            {external && <Field label="Nguồn và căn cứ của cỡ mẫu, độ phân tán" htmlFor="techDispersionSource" required>
              <input id="techDispersionSource" aria-required="true" maxLength={500} placeholder="Mã phiếu xác minh, nhóm dữ liệu, thời gian và đơn vị" value={form.dispersionSource ?? ''} onChange={event => set('dispersionSource', event.target.value)} />
            </Field>}
          </div>
        </div> : <Field label="Lý do không áp dụng TEa / Bias / SD" htmlFor="techMetricReason" required wide><textarea id="techMetricReason" aria-required="true" rows={2} value={form.metricReason} onChange={(event) => set('metricReason', event.target.value)} /></Field>}
        </section>

        {requiresMeanReview && <div className="nce-technical-mean-form">
          <div><p className="nce-eyebrow">Luật dịch chuyển dài</p><h3>Quyết định riêng về Mean/SD</h3><p>Chỉ xem xét Mean/SD mới khi có thay đổi hợp lệ, đủ số liệu và Bias sau khắc phục không vượt 1/4 TEa.</p></div>
          <div className="nce-form-grid">
            <Field label="Kết luận" htmlFor="techMean" required><OptionSelect id="techMean" required value={form.meanResetDecision} options={newLot ? { not_allowed: NCE_MEAN_RESET_LABEL.not_allowed } : NCE_MEAN_RESET_LABEL} onChange={(value) => set('meanResetDecision', value as NceTechnicalAssessmentInput['meanResetDecision'])} /></Field>
            <Field label="Căn cứ" htmlFor="techMeanReason" required><input id="techMeanReason" aria-required="true" value={form.meanResetReason} onChange={(event) => set('meanResetReason', event.target.value)} /></Field>
            {form.meanResetDecision === 'eligible' && <Field label="Bằng chứng thay đổi hợp lệ và tập dữ liệu" htmlFor="techMeanEvidence" required wide><textarea id="techMeanEvidence" aria-required="true" rows={2} value={form.meanResetEvidence} onChange={(event) => set('meanResetEvidence', event.target.value)} /></Field>}
          </div>
        </div>}

        <section className="nce-technical-form-section" aria-label="Kết luận kỹ thuật">
        <h3>Kết luận kỹ thuật</h3>
        <div className="nce-technical-mode"><Field label="Trạng thái kiểm soát" htmlFor="techControl" required>
          <OptionSelect id="techControl" required placeholder="Chọn trạng thái" value={form.controlStatus ?? ''} options={NCE_CONTROL_LABEL}
            onChange={value => set('controlStatus', (value || undefined) as NceTechnicalAssessmentInput['controlStatus'])} />
        </Field></div>
        <Field label="Nội dung kết luận" htmlFor="techConclusion" required wide><textarea id="techConclusion" aria-required="true" rows={3} value={form.technicalConclusion} onChange={(event) => set('technicalConclusion', event.target.value)} placeholder="Nêu sai số đã được kiểm soát hay chưa và căn cứ chuyển sang rà soát bệnh nhân." /></Field>
        </section>
        <div className="nce-form-actions nce-editor-actions">
          <button type="button" className="btn ghost sm" disabled={props.pending} onClick={() => void discardDossierForm(changed, () => { setFieldError(null); setForm(null); })}>Huỷ</button>
          <button type="button" className={insufficient ? 'btn' : 'btn ghost sm'} disabled={props.busy} onClick={() => void save(false, true)}>Lưu nháp</button>
          <button type="button" className={props.onContinue || insufficient ? 'btn ghost sm' : 'btn sm'} disabled={props.busy || insufficient || stale} onClick={() => void save()}>Ghi đánh giá kỹ thuật</button>
          {props.onContinue && (!form.controlStatus || form.controlStatus === 'controlled') && <button type="button" className={insufficient ? 'btn ghost sm' : 'btn'} disabled={props.busy || insufficient || stale} onClick={() => void save(true)}>Lưu và tiếp tục →</button>}
        </div>
      </div></InlineFieldErrorContext.Provider>}
    </Section>
  );
}

// ------------------------------------------------ Ảnh hưởng bệnh nhân

interface ImpactPayload { outcome: NcePatientOutcome | ''; description: string; resultCount: number | null; reference: string; notified: string; correctsDecisionId?: string; correctionReason?: string; reviewBasis?: string; heldHandling?: string; reviewedCount?: number | null }
const IMPACT_CHOICES: Record<NcePatientOutcome, [string, string]> = {
  not_reported: ['Chưa trả kết quả', 'Đã giữ kịp toàn bộ kết quả'],
  reported_no_impact: ['Đã trả kết quả', 'Không ảnh hưởng lâm sàng'],
  reported_corrected: ['Cần sửa báo cáo', 'Đã trả, cần sửa hoặc thông báo'],
  not_applicable: ['Không liên quan', 'Sự cố không liên quan đến kết quả bệnh nhân'],
};
interface ImpactCoverage { lastAccepted: { date: string; runId: string } | null; through: { date: string; runId: string }; runCount: number }

function coverageText(coverage: ImpactCoverage | null | undefined): string {
  if (!coverage?.through) return 'Chưa ghi phạm vi đã rà soát';
  const start = coverage.lastAccepted ? `Sau lần đạt ${nceRunLabel(coverage.lastAccepted)}` : 'Từ lần chạy đầu tiên';
  return `${start} tới lần ${nceRunLabel(coverage.through)}`;
}

function impactTone(outcome: string): 'ok' | 'warn' | 'none' {
  if (outcome === 'reported_corrected') return 'warn';
  if (outcome === 'not_applicable') return 'none';
  return 'ok';
}

const IMPACT_FIELD_ERRORS: FieldErrorMap = {
  'missing-impact-review': 'impReviewBasis', 'missing-held-handling': 'impHeld', 'missing-reviewed-count': 'impReviewed',
  'invalid-outcome': 'impOutcome', 'outcome-not-applicable': 'impOutcome',
  'missing-description': 'impDesc', 'invalid-count': 'impCount', 'missing-count': 'impCount',
  'missing-affected-count': 'impCount', 'missing-reference': 'impRef', 'missing-notified': 'impNotified',
  'invalid-impact-correction': 'impCorrects', 'missing-impact-correction-reason': 'impCorrectionReason',
};

/** Đọc nguyên quyết định và phạm vi đã chụp; không thay bằng khoảng hiện tại. */
function ImpactDecision({ row, numbers }: { row: NceDecisionRow; numbers: ReadonlyMap<string, number> }) {
  const value = payload<ImpactPayload & { coverage?: ImpactCoverage | null }>(row);
  const tone = impactTone(value.outcome ?? '');
  return <li className="nce-impact-decision">
    <div className="nce-impact-decision-head">
      <div><strong>{NCE_PATIENT_OUTCOME_LABEL[value.outcome ?? ''] ?? 'Chưa ghi nhận kết luận'}</strong><span className="nce-impact-decision-meta">#{numbers.get(row.id)} · {row.actor_name} · {timeText(row.decided_at)}</span></div>
      <span className={`tag ${tone}`}>{value.resultCount ?? '—'}{value.reviewedCount != null && `/${value.reviewedCount}`} kết quả</span>
    </div>
    <dl className="nce-impact-decision-details">
      <div><dt>Căn cứ / cách rà soát</dt><dd>{value.description || 'Chưa ghi căn cứ / cách rà soát.'}</dd></div>
      {value.reviewedCount != null && <div><dt>Số kết quả</dt><dd>{value.resultCount} bị ảnh hưởng trên {value.reviewedCount} đã rà soát</dd></div>}
      {value.heldHandling && <div><dt>Xử lý mẫu và kết quả đang giữ</dt><dd>{value.heldHandling}</dd></div>}
      {value.reviewBasis && <div><dt>Đối chiếu và giải trình</dt><dd>{value.reviewBasis}</dd></div>}
      <div><dt>Phạm vi đã rà soát</dt><dd>{coverageText(value.coverage)}</dd></div>
      {value.reference && <div><dt>Mã tham chiếu</dt><dd>{value.reference}</dd></div>}
      {value.notified && <div><dt>Đã thông báo</dt><dd>{value.notified}</dd></div>}
      {value.correctionReason && <div><dt>Đính chính quyết định #{numbers.get(value.correctsDecisionId ?? '') ?? '—'}</dt><dd>{value.correctionReason}</dd></div>}
    </dl>
  </li>;
}

export function PatientImpactSection(props: SectionProps) {
  const { record, decisions, suspect_window: window_, can } = props.dossier;
  const recordImpact = useNceStore((s) => s.recordPatientImpact);
  const impacts = decisions.filter((d) => d.type === 'patient_impact');
  const numbers = new Map(impacts.map((row, index) => [row.id, index + 1]));
  const correctable = uncorrectedPatientImpacts(impacts.map(row => ({
    ...payload<ImpactPayload>(row), decisionId: row.id, row,
  })));
  const [draftForm, setForm] = useState<ImpactPayload | null>(null);
  const form = can.patient_impact ? draftForm : null;
  const technical = decisions.filter(item => item.type === 'technical_assessment').at(-1);
  const assessment = technical && payload<TechnicalPayload>(technical);
  const reviewPrompt = record.source === 'iqc' ? patientReviewPrompt(form?.outcome ?? '', props.dossier.accepted_before_trigger ?? 0, assessment) : '';
  const reported = form?.outcome === 'reported_no_impact' || form?.outcome === 'reported_corrected';
  const countRequired = reported || record.source === 'iqc' || (!!record.eqa_result_id && form?.outcome !== 'not_applicable');
  const changed = useDossierForm(draftForm, 'impact');
  const [draftVersion, setDraftVersion] = useState(0);
  const formRoot = useRef<HTMLDivElement>(null);
  const [fieldError, setFieldError] = useState<FormError | null>(null);
  const errorId = useInvalidField(formRoot, fieldError);
  useEffect(() => {
    const field = fieldError?.fields[0];
    if (formRoot.current && field) findFieldControl(formRoot.current, field)?.scrollIntoView({ block: 'center' });
  }, [fieldError]);
  const outcomes = NCE_PATIENT_OUTCOMES.filter(key => record.source !== 'iqc' || key !== 'not_applicable');
  const extended = !!window_ && (window_.onset.date !== window_.trigger.date || window_.onset.runId !== window_.trigger.runId);
  const scopeProblems = props.dossier.missing.filter((item) => item.code.startsWith('patient-impact-'));
  function startForm() {
    setFieldError(null);
    setDraftVersion(record.row_version);
    setForm({ outcome: '', description: '', resultCount: null, reference: '', notified: '' });
  }
  function set<K extends keyof ImpactPayload>(key: K, value: ImpactPayload[K]) {
    setFieldError(null);
    setForm((current) => current ? { ...current, [key]: value } : current);
  }
  function chooseOutcome(outcome: NcePatientOutcome) {
    setFieldError(null);
    // Số kết quả bị ảnh hưởng và số đã rà soát là hai đại lượng khác nhau.
    setForm(current => current && {
      ...current, outcome, reviewBasis: '',
      ...(outcome === 'reported_corrected' && { correctsDecisionId: '', correctionReason: '' }),
      resultCount: (current.outcome === 'reported_corrected') !== (outcome === 'reported_corrected') ? null : current.resultCount,
      reviewedCount: outcome !== 'reported_corrected' ? null
        : current.outcome === 'reported_corrected' ? current.reviewedCount
        : current.outcome === 'reported_no_impact' ? current.resultCount : null,
    });
  }
  async function save(advance = false) {
    if (!form) return;
    setFieldError(null);
    // Giữ nội dung sửa báo cáo trong bản nháp, chỉ gửi khi chọn kết luận tương ứng.
    const impact = form.outcome === 'reported_corrected' ? form : { ...form, reference: '', notified: '' };
    const ok = await props.run((base) => recordImpact({ ...base, expectedVersion: props.versionFor(draftVersion), impact }), {
      handleValidationError: (error) => {
        const root = formRoot.current;
        if (!root || root.closest('.nce-stage[hidden]')) return false;
        const mapped = formErrorFrom(error, IMPACT_FIELD_ERRORS);
        const field = pickField(mapped.fields, (id) => {
          const control = findFieldControl(root, id);
          return control ? controlValue(control) : null;
        });
        if (!field) return false;
        setFieldError({ message: mapped.message, fields: [field] });
        return true;
      },
    });
    if (ok) { setFieldError(null); setForm(null); if (advance) props.onContinue?.(); }
  }
  useMissingEditor(props, 'impact', can.patient_impact && !form ? startForm : null);
  return (
    <Section title="Ảnh hưởng kết quả bệnh nhân"
      actions={can.patient_impact && impacts.length > 0 && !form ? <button type="button" className="btn ghost sm" onClick={startForm}>Ghi quyết định mới</button> : null}>
      <div className="nce-impact-layout">
        <div className="nce-impact-scope">
          <div className="nce-impact-heading">
            <h3>Phạm vi cần rà soát</h3>
            {window_ && <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h5l3-9 4 18 3-9h5" /></svg>{window_.runs.length} lần chạy QC</span>}
          </div>
          {window_ ? (
            <div className="nce-impact-window">
              <span title={window_.last_accepted?.runId || undefined}>{window_.last_accepted ? <>Sau lần QC đạt cuối <strong>{nceRunLabel(window_.last_accepted)}</strong></> : 'Từ lần chạy đầu tiên hiện có'}</span>
              <span aria-hidden="true">→</span>
              <span title={window_.rerun?.runId || undefined}>{window_.rerun ? <>Trước lần QC chạy lại <strong>{nceRunLabel(window_.rerun)}</strong></> : 'Đến khi cho phép hoạt động trở lại'}</span>
            </div>
          ) : <p className="nce-note">Chưa xác định được khoảng nghi ngờ từ dữ liệu QC của hồ sơ.</p>}
          <div className="nce-impact-caution" role="note">
            <InfoIcon />
            <div>
              {extended && window_ && <p>Luật {window_.onset_rules.join(', ')} đếm qua nhiều lần chạy: chuỗi vi phạm bắt đầu từ lần {nceRunLabel(window_.onset)}, nên các lần chạy từng được chấp nhận trong chuỗi cũng thuộc khoảng nghi ngờ.</p>}
              <p>QC chạy lại đạt không tự xác nhận tính hợp lệ của kết quả đã trả.</p>
            </div>
          </div>
        </div>
        {/* Quyết định nằm ngay dưới phạm vi; form ghi mở trong khung này. Chưa
            có quyết định thì chỉ một dòng nhắc, không chiếm nửa khung trống. */}
        <div className="nce-impact-decisions">
          {!form && impacts.length > 0 ? <>
            <h3>Quyết định gần nhất</h3>
            <ol className="nce-impact-decision-list"><ImpactDecision row={impacts.at(-1)!} numbers={numbers} /></ol>
            {impacts.length > 1 && <details className="nce-impact-history">
              <summary>Lịch sử quyết định ({impacts.length - 1})</summary>
              <ol className="nce-impact-decision-list">{impacts.slice(0, -1).reverse().map((row) => <ImpactDecision key={row.id} row={row} numbers={numbers} />)}</ol>
            </details>}
          </> : !form && <EmptyState size="compact" title="Chưa có quyết định" action={can.patient_impact && <button type="button" className="btn ghost" onClick={startForm}>Ghi quyết định</button>}>Ghi kết luận sau khi rà soát các kết quả trong phạm vi trên.</EmptyState>}
          {scopeProblems.length > 0 && <div className="alert warn"><ul className="nce-list">{scopeProblems.map((item) => <li key={item.code}>{item.message}</li>)}</ul></div>}
          {can.edit && !can.patient_impact && <p className="hint-inline">Bạn cần được cấp quyền đánh giá ảnh hưởng bệnh nhân để ghi quyết định. Liên hệ quản trị viên để cấp quyền.</p>}
          {form && <InlineFieldErrorContext.Provider value={fieldError ? { field: fieldError.fields[0], id: errorId, message: fieldError.message } : null}><div className="nce-impact-form" ref={formRoot}>
            {props.versionFor(draftVersion) !== record.row_version && <p className="nce-editor-warning">Hồ sơ đã được cập nhật ở nơi khác</p>}
            <fieldset className="nce-impact-outcome">
              <legend>Kết luận <span className="req" aria-hidden="true">*</span></legend>
              <div className="nce-impact-choices">
                {outcomes.map(outcome => {
                  const [title, detail] = IMPACT_CHOICES[outcome];
                  const selected = form.outcome === outcome;
                  return <label className={selected ? 'choice-card is-selected' : 'choice-card'} key={outcome}>
                    <input type="radio" name="impactOutcome" value={outcome} required
                      id={outcome === (form.outcome || outcomes[0]) ? 'impOutcome' : undefined}
                      checked={selected} onChange={() => chooseOutcome(outcome)} />
                    <span><strong>{title}</strong><small>{detail}</small></span>
                  </label>;
                })}
              </div>
              {fieldError?.fields[0] === 'impOutcome' && <p className="field-error" id={errorId} role="alert">{fieldError.message}</p>}
            </fieldset>
            <div className="nce-impact-form-grid">
              <Field label={form.outcome === 'reported_corrected' ? 'Số kết quả bị ảnh hưởng' : 'Số kết quả đã rà soát'} htmlFor="impCount" required={countRequired}><input id="impCount" aria-required={countRequired} type="number" min={reported ? 1 : 0} step={1} value={form.resultCount ?? ''} onChange={(e) => set('resultCount', e.target.value === '' ? null : Number(e.target.value))} /></Field>
              <Field label="Căn cứ và cách rà soát" htmlFor="impDesc" required>
                <textarea id="impDesc" aria-required="true" aria-describedby="impPrivacy" rows={1} value={form.description} onChange={(e) => set('description', e.target.value)} />
                <p className="nce-impact-privacy" id="impPrivacy">Chỉ ghi mã tham chiếu cần thiết. Không nhập thông tin định danh người bệnh.</p>
              </Field>
            </div>
            {form.outcome === 'not_reported' && !!form.resultCount && <Field label="Hướng xử lý mẫu và kết quả đang giữ" htmlFor="impHeld" required wide>
              <textarea id="impHeld" aria-required="true" rows={2} maxLength={2000} placeholder="Chạy lại sau khi QC đạt, lấy lại mẫu hoặc huỷ; người thực hiện…"
                value={form.heldHandling ?? ''} onChange={e => set('heldHandling', e.target.value)} />
            </Field>}
            {reviewPrompt && <Field label="Đối chiếu và giải trình" htmlFor="impReviewBasis" required wide>
              <p className="nce-note" id="impReviewHint">{reviewPrompt}</p>
              <textarea id="impReviewBasis" aria-required="true" aria-describedby="impReviewHint" rows={2} maxLength={2000}
                value={form.reviewBasis ?? ''} onChange={e => set('reviewBasis', e.target.value)} />
            </Field>}
            {!!correctable.length && form.outcome && form.outcome !== 'reported_corrected' && <div className="nce-impact-form-grid">
              <Field label="Đính chính quyết định nhập nhầm" htmlFor="impCorrects">
                <select id="impCorrects" value={form.correctsDecisionId ?? ''} onChange={e => { set('correctsDecisionId', e.target.value); set('correctionReason', ''); }}>
                  <option value="">Ghi quyết định mới, giữ yêu cầu CAPA</option>
                  {correctable.map(({ row, reference }) => <option key={row.id} value={row.id}>#{numbers.get(row.id)} · {timeText(row.decided_at)} · {row.actor_name} · {reference}</option>)}
                </select>
              </Field>
              {form.correctsDecisionId && <Field label="Căn cứ đính chính" htmlFor="impCorrectionReason" required>
                <input id="impCorrectionReason" aria-required="true" maxLength={2000} value={form.correctionReason ?? ''} onChange={e => set('correctionReason', e.target.value)} />
                <p className="nce-impact-privacy">Chỉ đính chính khi nhập nhầm. Hoàn tất sửa báo cáo vẫn cần CAPA.</p>
              </Field>}
            </div>}
            {form.outcome === 'reported_corrected' && <div className="nce-impact-form-grid">
              <Field label="Tổng số kết quả đã rà soát" htmlFor="impReviewed" required><input id="impReviewed" aria-required="true" type="number" min={1} step={1} value={form.reviewedCount ?? ''} onChange={(e) => set('reviewedCount', e.target.value === '' ? null : Number(e.target.value))} /></Field>
              <Field label="Mã phiếu sửa báo cáo / tham chiếu" htmlFor="impRef" required><input id="impRef" aria-required="true" value={form.reference} onChange={(e) => set('reference', e.target.value)} /></Field>
              <Field label="Người nhận, thời điểm và kênh thông báo" htmlFor="impNotified" required><input id="impNotified" aria-required="true" value={form.notified} onChange={(e) => set('notified', e.target.value)} /></Field>
            </div>}
            <div className="nce-form-actions nce-editor-actions">
              <button type="button" className="btn ghost sm" disabled={props.pending} onClick={() => void discardDossierForm(changed, () => { setFieldError(null); setForm(null); })}>Huỷ</button>
              <button type="button" className={props.onContinue ? 'btn ghost sm' : 'btn sm'} disabled={props.busy} onClick={() => void save()}>Ghi quyết định</button>
              {props.onContinue && <button type="button" className="btn" disabled={props.busy} onClick={() => void save(true)}>Lưu và tiếp tục →</button>}
            </div>
          </div></InlineFieldErrorContext.Provider>}
        </div>
      </div>
    </Section>
  );
}

// --------------------------------------- Cho phép hoạt động trở lại

interface ReleasePayload { newLotSop?: string; reason: string; notApplicable: boolean; rerun: { date: string; runId: string } | null; lotChangeNote: string; cutReason?: string; missingLevelReason?: string; verificationWarnings?: { code: string; message: string }[] }

/** Đếm số lần chạy theo từng lý do bị loại khỏi danh sách rerun. */
function reasonCounts(choices: readonly { exclusionReasons: string[] }[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const choice of choices) for (const reason of choice.exclusionReasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts];
}

function useRerunOptions(testId: string | null, failures: { date: string; runId: string }[], notBefore: string, enabled: boolean) {
  const [choices, setChoices] = useState<NceRunChoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  useStoreInvalidation(['qc_points', 'tests', 'test_levels', 'qc_lots', 'lot_groups', 'lot_transitions', 'instruments', 'qc_panels', 'qc_panel_tests', 'nce_records', 'nce_cuts', 'period_locks', 'app_meta'], testId ?? undefined, refresh);
  const failureKey = failures.map((f) => `${f.date}/${f.runId}`).join(',');
  useEffect(() => {
    if (!enabled || !testId) { setChoices([]); setLoading(false); return; }
    let alive = true;
    setLoading(true); setError('');
    void (async () => {
      try {
        const levels = (await window.qcApi.listTestLevels(testId)).filter((level) => level.operational);
        const points = (await Promise.all(levels.map((level) => window.qcApi.queryPoints(testId, level.level)))).flat();
        if (alive) setChoices(nceRerunChoices(points, failures, notBefore));
      } catch (error) {
        if (alive) { setChoices([]); setError(error instanceof Error ? error.message : 'Không tải được lần chạy QC.'); }
      } finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
    // `failures` dựng lại mỗi lần vẽ; khoá theo nội dung.
  }, [enabled, testId, failureKey, notBefore, revision]); // eslint-disable-line react-hooks/exhaustive-deps
  return { choices, loading, error, refresh, revision };
}

export function ReleaseSection(props: SectionProps & {
  onReady: (ready: boolean) => void;
  onMissing: (item: SectionProps['dossier']['missing'][number]) => void;
}) {
  const { record, runs, decisions, can } = props.dossier;
  const { release, previewRelease, attachRun } = useNceStore(useShallow((s) => ({ release: s.release, previewRelease: s.previewRelease, attachRun: s.attachRun })));
  const { trigger_additions: additions, rerun_review: review, rerun_confirmation: confirmed } = props.dossier;
  const decision = decisions.filter((d) => d.type === 'release').at(-1);
  const technical = decisions.filter(d => d.type === 'technical_assessment').at(-1);
  const assessment = technical && payload<TechnicalPayload>(technical);
  const newLotId = assessment?.metricMode === 'new_lot' ? technical?.id : undefined;
  const [confirmedNewLot, setConfirmedNewLot] = useState('');
  const activeRerun = decision ? payload<ReleasePayload>(decision).rerun : null;
  const rerunRun = runs.find((r) => r.role === 'rerun' && r.date === activeRerun?.date && r.run_id === activeRerun.runId);
  const failures = runs.filter((r) => r.role !== 'rerun').map((r) => ({ date: r.date, runId: r.run_id }));
  if (props.dossier.suspended_after) failures.push(props.dossier.suspended_after);
  const open = record.status === 'open';
  const candidates = useRerunOptions(record.test_id, failures, record.detected_at, open && can.release);
  const options = candidates.choices.filter((o) => !o.exclusionReasons.length);
  const excluded = candidates.choices.filter((o) => o.exclusionReasons.length);
  const [runKey, setRunKey] = useState('');
  const [preview, setPreview] = useState<NceReleasePreview | null>(null);
  const [lotChangeNote, setLotChangeNote] = useState('');
  const [missingLevelReason, setMissingLevelReason] = useState('');
  const [reason, setReason] = useState('');
  const [notApplicable, setNotApplicable] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const equipment = props.dossier.instrument_review;
  const [confirmedEquipment, setConfirmedEquipment] = useState('');
  const equipmentReady = !equipment || (!!equipment.fingerprint && confirmedEquipment === equipment.fingerprint);
  const modified = !!(runKey || reason || lotChangeNote || missingLevelReason || notApplicable || confirmedNewLot || confirmedEquipment);
  useEffect(() => { if (!modified) setDraftVersion(null); }, [modified]);
  useDossierDraft(open && modified, 'release');
  const releaseError = useFormError({ 'missing-rerun': 'relRun', 'invalid-rerun': 'relRun', 'missing-reason': 'relReason', 'rerun-lot-change': 'relLot', 'missing-level-reason': 'relLevels' });
  const missingLevels = !!preview?.warnings.some(w => w.code === 'rerun-operational-levels');
  const chosen = options.find((o) => o.key === runKey) ?? null;
  const iqc = record.source === 'iqc';
  const [showScope, setShowScope] = useState(false);
  const prerequisites = props.dossier.missing.filter((item) => item.code !== 'missing-rerun');
  const localIssues = prerequisites.filter(item => stageForMissing(item, !!record.eqa_result_id) === 'release');
  const chosenDate = chosen?.date, chosenRunId = chosen?.runId;

  // Tính lại preview khi QC đổi hoặc giải thích đổi lô đổi; bỏ phản hồi cũ
  // nếu người dùng chuyển ứng viên trong lúc yêu cầu trước còn đang chạy.
  useEffect(() => {
    let alive = true;
    setPreviewError('');
    if (!open || !can.release || !chosenDate || chosenRunId === undefined || candidates.loading) { setPreview(null); setPreviewLoading(false); return; }
    setPreviewLoading(true);
    void previewRelease(record.id, { date: chosenDate, runId: chosenRunId }, lotChangeNote).then((result) => {
      if (!alive) return;
      setPreviewLoading(false);
      if (result.ok) setPreview(result.data); else { setPreview(null); setPreviewError(result.error.message); }
    }).catch((error) => { if (alive) { setPreview(null); setPreviewLoading(false); setPreviewError(error instanceof Error ? error.message : 'Không đánh giá được lần QC.'); } });
    return () => { alive = false; };
  }, [record.id, record.row_version, open, can.release, chosenDate, chosenRunId, lotChangeNote, candidates.loading, candidates.revision, previewRelease]);

  const otherDrafts = props.dirtySteps.some(step => step !== 'release');
  const stale = modified && draftVersion !== null && props.versionFor(draftVersion) !== record.row_version;
  const ready = open && can.release && equipmentReady && !otherDrafts && !stale && !candidates.loading && !previewLoading && !prerequisites.length
    && (!newLotId || confirmedNewLot === newLotId) && (!missingLevels || missingLevelReason.trim().length >= 10)
    && reason.trim().length >= (iqc ? 5 : 10) && (!iqc || !!chosen) && (!runKey || !!chosen)
    && (!chosen || (preview?.ok === true && !preview.impact_problems.length));
  const { onReady } = props;
  useLayoutEffect(() => { onReady(ready); }, [ready, onReady]);
  function discard() {
    setRunKey(''); setLotChangeNote(''); setMissingLevelReason(''); setReason(''); setNotApplicable(false); setConfirmedEquipment(''); setConfirmedNewLot('');
    setDraftVersion(null); setPreview(null); releaseError.clear();
  }
  async function submit() {
    const target = chosen ? `Từ lần chạy ${chosen.label}, luật Westgard nhiều lần chạy và CUSUM bắt đầu chuỗi mới; ` : '';
    let cutReason = '';
    if (iqc && preview?.cut_fingerprint) {
      const basis = await reasonDialog({ title: 'Đối chiếu vi phạm trước khi cho hoạt động trở lại',
        message: `${target}các vi phạm đã nêu sẽ đổi kết luận. Ghi cách xử lý và căn cứ chấp nhận thay đổi. Hồ sơ không thể huỷ sau khi xác nhận.`,
        label: 'Căn cứ đối chiếu các lần QC', minLength: 10, confirmLabel: 'Cho phép hoạt động trở lại' });
      if (!basis) return;
      cutReason = basis;
    } else if (!(await confirmDialog(`${target}hồ sơ sẽ không huỷ được nữa. Cho phép hoạt động trở lại?`, { title: 'Cho phép hoạt động trở lại', confirmLabel: 'Cho phép', cancelAsBack: true }))) return;
    if (await props.run((base) => release({ ...base, expectedVersion: props.versionFor(draftVersion ?? record.row_version), release: { reason, rerun: chosen ? { date: chosen.date, runId: chosen.runId } : null, lotChangeNote, notApplicable: !chosen && notApplicable, confirmCut: preview?.cut_fingerprint, cutReason, missingLevelReason: missingLevels ? missingLevelReason : undefined, confirmNewLotId: newLotId ? confirmedNewLot : undefined, confirmInstrument: equipment ? confirmedEquipment : undefined } }), { handleValidationError: releaseError.handle })) discard();
  }

  async function addEvidence() {
    if (!additions || !await confirmDialog('Bổ sung các điểm này vào lần khởi đầu và đánh giá lại kỹ thuật, ảnh hưởng bệnh nhân?', { title: 'Bổ sung bằng chứng QC', confirmLabel: 'Bổ sung' })) return;
    await props.run(base => attachRun({ ...base, expectedVersion: record.row_version, run: additions.run, confirmTrigger: additions.fingerprint }));
  }
  async function confirmEvidence() {
    if (!review?.can_confirm) return;
    const basis = await reasonDialog({ title: 'Xác nhận lại bằng chứng QC', label: 'Căn cứ xác nhận', minLength: 10, confirmLabel: 'Xác nhận',
      message: 'Chỉ xác nhận khi đã đối chiếu các điểm QC còn hiệu lực với SOP và quyết định cho hoạt động trở lại vẫn phù hợp. Bản đã ký vẫn được lưu.' });
    if (basis) await props.run(base => release({ ...base, expectedVersion: record.row_version, release: { reason: basis, confirmEvidence: review.fingerprint } }));
  }
  const additionPanel = additions && <div className="nce-release-verification">
    <h3>Điểm nhập thêm vào lần khởi đầu · {nceRunLabel(additions.run)}</h3>
    <SnapshotTable points={additions.points} />
    {can.edit && <button type="button" className="btn" disabled={props.busy || otherDrafts} onClick={addEvidence}>Bổ sung vào hồ sơ</button>}
  </div>;

  const equipmentText = equipment?.checks.length ? 'Đã đối chiếu QC sau xử lý của tất cả xét nghiệm trên' : 'Sự cố không ảnh hưởng phép đo. Ghi căn cứ miễn xác minh QC trong quyết định.';
  const equipmentPanel = equipment && <div className="nce-release-verification">
    <h3>Phạm vi xác minh · {equipment.scope.instrument_name || 'Thiết bị khác'}</h3>
    {equipment.checks.map(item => <p key={item.test_id}>
      <strong>{item.test_name}</strong> · {item.run && nceRunLabel(item.run)} {item.levels.map(l => 'M' + l).join(', ')}
      {item.issue && <span className="nce-note"> {item.issue}</span>}
    </p>)}
    {open && can.release && !!equipment.fingerprint && <label className="nce-check">
      <input id="relEquipment" type="checkbox" checked={equipmentReady} onChange={event => {
        setDraftVersion(v => v ?? record.row_version);
        setConfirmedEquipment(event.target.checked ? equipment.fingerprint : '');
      }} />{equipmentText}
    </label>}
    {!open && equipment.confirmed && <p className="nce-note">{equipment.checks.length ? 'Đã xác minh QC' : 'Đã xác nhận không ảnh hưởng phép đo'} · {equipment.confirmed_by} · {timeText(equipment.confirmed_at ?? '')} · {equipment.reason}</p>}
    {!open && !equipment.confirmed && <p className="nce-note">Chưa có xác nhận hợp lệ cho phạm vi này.</p>}
    {equipment.can_confirm && <button className="btn sm" type="button" disabled={props.busy || otherDrafts} onClick={async () => {
      const basis = await reasonDialog({ title: 'Xác nhận lại phạm vi thiết bị', message: equipmentText, label: 'Căn cứ xác nhận', minLength: 10, confirmLabel: 'Xác nhận' });
      if (basis) await props.run(base => release({ ...base, expectedVersion: record.row_version, release: { reason: basis, confirmInstrument: equipment.fingerprint } }));
    }}>Xác nhận lại phạm vi</button>}
  </div>;
  if (decision && !open) {
    const p = payload<ReleasePayload>(decision);
    return (
      <Section title="Cho phép hoạt động trở lại" actions={<span className="tag ok">Đã cho phép</span>}>
        <div className="nce-release-record">
          <div className="nce-release-record-main">
            <div className="nce-release-record-head">
              <p className="nce-eyebrow">Quyết định đã ghi</p>
              <h3>Đã cho phép hoạt động trở lại</h3>
              <p>{decision.actor_name} · {timeText(decision.decided_at)}</p>
            </div>
            <div className="nce-release-record-field"><p className="nce-eyebrow">Căn cứ</p><p>{p.reason || 'Chưa ghi nhận căn cứ.'}</p></div>
            <div className="nce-release-record-field">
              <p className="nce-eyebrow">Lần chạy lại để xác minh</p>
              <p>{p.rerun ? <>{nceRunLabel(p.rerun)}<span className="nce-release-record-support">Mốc bắt đầu lại chuỗi Westgard/CUSUM</span></> : equipment?.checks.length ? 'Theo từng xét nghiệm' : p.notApplicable ? 'Không phải dừng dịch vụ' : 'Không dùng lần chạy QC'}</p>
            </div>
            {p.lotChangeNote && <div className="nce-release-record-field nce-release-lot-note"><p className="nce-eyebrow">Giải thích đổi lô</p><p>{p.lotChangeNote}</p></div>}
          </div>
          {props.dossier.missing.some(item => item.code.startsWith('recheck-')) && <div className="alert warn" role="alert">Bằng chứng đã lưu tại thời điểm quyết định. Dữ liệu QC hiện tại cần kiểm tra lại.<ul className="nce-list">{props.dossier.missing.filter(item => item.code.startsWith('recheck-')).map(item => <li key={item.message}>{item.message}</li>)}</ul></div>}
          {equipmentPanel}
          {additionPanel}
          {review && <div className="nce-release-verification">
            <h3>Dữ liệu QC hiện tại</h3>
            <SnapshotTable points={review.points} />
            {review.can_confirm && <button type="button" className="btn" disabled={props.busy || otherDrafts} onClick={confirmEvidence}>Xác nhận lại bằng chứng</button>}
          </div>}
          {confirmed && <div className="nce-release-evidence">
            <h3>Bằng chứng QC đã xác nhận lại</h3>
            <p>{confirmed.actor_name} · {timeText(confirmed.at)} · {confirmed.reason}</p>
            <SnapshotTable points={confirmed.points} />
            {rerunRun && <details><summary>Bằng chứng tại thời điểm cho hoạt động trở lại</summary><SnapshotTable points={runPoints(rerunRun)} /></details>}
          </div>}
          {rerunRun && !confirmed && (
            <div className="nce-release-evidence">
              <div><p className="nce-eyebrow">Bằng chứng QC xác minh</p><h3 title={rerunRun.run_id}>{nceRunLabel({ date: rerunRun.date, runId: rerunRun.run_id })}</h3></div>
              <div className="nce-release-evidence-table"><SnapshotTable points={runPoints(rerunRun)} /></div>
            </div>
          )}
        </div>
        {p.newLotSop && <p>Đã xác nhận đạt tiêu chí thay thế theo {p.newLotSop}.</p>}
        {!!p.verificationWarnings?.length && <div className="alert warn"><ul className="nce-list">{p.verificationWarnings.map((w) => <li key={w.code}>{w.message}</li>)}</ul></div>}
        {p.missingLevelReason && <p><strong>Căn cứ chấp nhận thiếu mức QC</strong> · {p.missingLevelReason}</p>}
        {p.cutReason && <p><strong>Căn cứ đối chiếu các lần QC</strong> · {p.cutReason}</p>}
      </Section>
    );
  }
  if (!open) {
    const cancelled = decisions.find(d => d.type === 'cancel');
    return <Section title="Cho phép hoạt động trở lại">
      <p className="nce-note">{record.status === 'cancelled' ? 'Hồ sơ đã huỷ trước khi có quyết định cho hoạt động trở lại.' : 'Hồ sơ chưa lưu quyết định cho hoạt động trở lại.'}</p>
      {cancelled && <Facts items={[[ 'Người huỷ', cancelled.actor_name ], ['Thời gian huỷ', timeText(cancelled.decided_at)], ['Lý do huỷ', payload<{ reason: string }>(cancelled).reason]]} />}
    </Section>;
  }
  return (
    <Section title="Cho phép hoạt động trở lại" group="release" actions={
      <button type="button" className="nce-release-help" aria-expanded={showScope} aria-controls="relScope" onClick={() => setShowScope(value => !value)}>
        <InfoIcon /> Phạm vi quyết định <ChevronDownIcon />
      </button>
    }>
      {showScope && <div id="relScope" className="nce-release-intro">
        {can.release && <strong className="nce-release-permission">Bạn có quyền quyết định cho hoạt động trở lại</strong>}
        <p>{record.source === 'eqa'
          ? 'Ngoại kiểm phản ánh lần chạy mẫu đã qua. Chỉ cho tiếp tục khi nội kiểm hiện tại đạt đủ các mức theo SOP. Ghi kết quả chạy lại mẫu lưu nếu còn.'
          : iqc ? 'QC sau xử lý phải đạt yêu cầu và đủ mức theo SOP. Lần QC được chọn sẽ bắt đầu chuỗi Westgard và CUSUM mới.'
          : 'Xem xét phạm vi sự cố. Nếu không phải dừng dịch vụ, chọn xác nhận bên dưới và ghi rõ lý do.'}</p>
        <p>Quyết định này không tự trả các kết quả đang giữ hoặc đóng hồ sơ CAPA.</p>
      </div>}
      {props.dossier.suspended_after && <div className="alert warn" role="alert">
        Đã tạm dừng sau kết luận kỹ thuật mới. Cần xác minh và đánh giá lại ảnh hưởng bệnh nhân, sau đó chọn lần QC mới sau {nceRunLabel(props.dossier.suspended_after)}. Mốc QC trước vẫn được lưu.
      </div>}
      {equipmentPanel}
      {additionPanel}
      {!can.release ? <p className="hint-inline">Bạn chưa được cấp quyền cho hoạt động trở lại. Chuyển hồ sơ cho người có thẩm quyền để xem xét.</p> : (
        <div className="nce-release-flow" ref={releaseError.rootRef}>
          <FormErrorMessage rootRef={releaseError.rootRef} error={releaseError.error} id={releaseError.errorId} />
          {record.test_id && (
            <div className="field nce-release-choice">
              <div className="nce-release-label">
                <label htmlFor="relRun">{iqc ? <>Lần chạy QC xác minh<span className="req" aria-hidden="true"> *</span></> : equipment ? `Mốc bắt đầu chuỗi mới cho ${record.test_name} (nếu cần)` : 'Lần chạy QC xác minh (nếu có)'}</label>
                <span className="nce-release-date">
                  <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" />
                  </svg>
                  Phát hiện ngày {dateText(record.detected_at)}
                </span>
              </div>
              <div className="nce-release-selector">
                <select id="relRun" title={chosen?.runId} aria-required={iqc} disabled={candidates.loading} value={chosen ? runKey : ''} onChange={(e) => { releaseError.clear(); setDraftVersion((v) => v ?? record.row_version); setPreview(null); setRunKey(e.target.value); }}>
                  <option value="">{candidates.loading ? 'Đang tải các lần QC…' : options.length ? 'Chọn lần QC để đánh giá' : 'Chưa có lần QC phù hợp để chọn'}</option>
                  {options.map((o) => <option key={o.key} value={o.key} title={o.runId}>{o.label} · {o.levels.map((l) => `M${l}`).join(', ')}</option>)}
                </select>
                <button type="button" className="btn ghost nce-release-refresh" aria-label="Cập nhật lần chạy QC" title="Cập nhật lần chạy QC" disabled={candidates.loading} onClick={candidates.refresh}>
                  <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5" />
                  </svg>
                </button>
              </div>
              {candidates.error && <div className="alert rej" role="alert">Không tải được danh sách QC: {candidates.error}</div>}
              {!candidates.loading && !candidates.error && !candidates.choices.length && <div className="alert info">Không tìm thấy điểm QC ở các mức đang vận hành của xét nghiệm này. Kiểm tra đúng xét nghiệm, mức và dữ liệu đã lưu.</div>}
            </div>
          )}
          {(chosen || previewLoading || previewError) && <div className="nce-release-verification" aria-busy={previewLoading}>
            {previewError && <div className="alert rej" role="alert">{previewError}</div>}
            {previewLoading && <p className="nce-release-helper" role="status">Đang đánh giá lại lần QC đã chọn…</p>}
            {preview && !previewLoading && <ReleasePreview preview={preview} testId={record.test_id} trigger={iqc ? runs.find(r => r.role === 'trigger') : undefined} />}
          </div>}
          {/* Chỉ giải thích khi không còn lần nào chọn được, và gom theo lý do
              thay vì liệt kê từng lần chạy (danh sách sẽ dài dần theo thời gian). */}
          {!candidates.loading && !options.length && excluded.length > 0 && (
            <div className="alert info nce-rerun-excluded" role="status">
              <p>Chưa có lần QC phù hợp. {excluded.length} lần QC hiện có không dùng được vì:</p>
              <ul className="nce-list">{reasonCounts(excluded).map(([reason, count]) => <li key={reason}>{reason}: {count} lần</li>)}</ul>
              {excluded.some((o) => o.date < record.detected_at) && <p>Nếu nhập nhầm ngày phát hiện, đính chính có căn cứ ở bước Ghi nhận sự cố.{props.onIdentity && <button type="button" className="btn ghost sm" onClick={props.onIdentity}>Đến phần ghi nhận</button>}</p>}
            </div>
          )}
          {preview && preview.lot_changed_levels.length > 0 && (
            <Field label="Giải thích dùng lô QC khác lần chạy khởi đầu" htmlFor="relLot" required wide><input id="relLot" aria-required="true" value={lotChangeNote} onChange={(e) => { releaseError.clear(); setDraftVersion((v) => v ?? record.row_version); setLotChangeNote(e.target.value); }} /></Field>
          )}
          {missingLevels && (
            <Field label="Căn cứ chấp nhận thiếu mức QC theo SOP" htmlFor="relLevels" required wide><input id="relLevels" aria-required="true" maxLength={2000} value={missingLevelReason} onChange={(e) => { releaseError.clear(); setDraftVersion((v) => v ?? record.row_version); setMissingLevelReason(e.target.value); }} /></Field>
          )}
          {!iqc && !chosen && (
            <label className="nce-check nce-field-wide"><input type="checkbox" checked={notApplicable} onChange={(e) => { setDraftVersion(v => v ?? record.row_version); setNotApplicable(e.target.checked); }} /> Không phải dừng dịch vụ (ghi lý do ở dưới)</label>
          )}
          {newLotId && assessment && <div className="nce-release-verification">
            <NewLotEvidence value={assessment} />
            <label className="nce-check"><input type="checkbox" id="relNewLot" checked={confirmedNewLot === newLotId}
              onChange={e => { setDraftVersion(v => v ?? record.row_version); setConfirmedNewLot(e.target.checked ? newLotId : ''); }} />
              Tôi đã đối chiếu bằng chứng và xác nhận lô mới đạt tiêu chí thay thế theo SOP đã phê duyệt.
            </label>
          </div>}
          <div className="nce-release-decision">
            <Field label="Căn cứ cho phép hoạt động trở lại" htmlFor="relReason" required><textarea id="relReason" aria-required="true" rows={2} placeholder={iqc ? 'Ghi kết quả xác minh sau xử lý và căn cứ theo SOP…' : 'Ghi căn cứ theo SOP hoặc lý do không cần dừng dịch vụ…'} value={reason} onChange={(e) => { releaseError.clear(); setDraftVersion((v) => v ?? record.row_version); setReason(e.target.value); }} /></Field>
            {localIssues.map(item => <p className="nce-draft-note" key={item.code + item.message}>{item.message}</p>)}
            {stale && <p className="nce-draft-note">Hồ sơ đã thay đổi ở nơi khác. Đối chiếu nội dung rồi bỏ thay đổi và chọn lại căn cứ.</p>}
            {otherDrafts && <p className="nce-draft-note">Lưu hoặc bỏ thay đổi ở các bước có bản nháp trước khi quyết định.</p>}
            {runKey && !chosen && !candidates.loading && <p className="nce-draft-note">Lần QC đã chọn không còn khả dụng. Chọn lại hoặc bỏ thay đổi.</p>}
            <div className="nce-form-actions nce-editor-actions nce-release-footer">
              <ReleasePrerequisites items={prerequisites} eqa={!!record.eqa_result_id} onMissing={props.onMissing} />
              {modified && <button type="button" className="btn ghost" disabled={props.pending} onClick={() => void discardDossierForm(modified, discard)}>Huỷ</button>}
              <button type="button" className="btn" disabled={props.busy || !ready} onClick={() => void submit()}>
                {!ready && <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" />
                </svg>}
                Cho phép hoạt động trở lại
              </button>
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}

// ---------------------------------------------- Đánh giá hiệu lực

interface ReviewPayload { result: string; reviewedAt: string; evidence: string; residualSeverity: number; residualProbability: number; residualLevel: string; residualBasis: string; eqaDateBasis?: string; qcReason?: string; qcFindings?: NceCapaFinding[] }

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
  const qcChanged = !!form?.qcReason && JSON.stringify(form.qcFindings) !== JSON.stringify(findings);
  const changed = useDossierForm(draftForm, 'capa');
  const [draftVersion, setDraftVersion] = useState(0);
  const reviewError = useFormError({
    'effectiveness-qc-reason': 'revQcReason',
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
    if (await props.run((base) => reviewStore({ ...base, expectedVersion: props.versionFor(draftVersion), review }), { handleValidationError: reviewError.handle })) { setForm(null); props.onSaved?.(); }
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
