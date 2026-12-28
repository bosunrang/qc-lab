import { discardDossierForm, useDossierForm } from '../../lib/dossier-drafts';
import { useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { type FieldErrorMap } from '../../lib/field-error';
import { useNceStore } from '../../store/nce-store';
import { confirmDialog } from '../../state/dialog-store';
import { ChevronDownIcon, InfoIcon } from '../../components/BtnIcons';
import type { NceTechnicalAssessmentInput, NceTechnicalPrefillView } from '../../../shared/qc-api';
import { NCE_MEAN_RESET_LABEL, NCE_CONTROL_LABEL, NCE_TECHNICAL_ERROR_LABEL, NCE_TECHNICAL_SIGNAL_LABEL } from '../../../main/domain/nce/labels';
import { nceRunLabel } from '../../../main/domain/nce/presentation';
import { canReviewNewLot, newLotContext, STABLE_POINTS, technicalCautions, verificationGroup } from '../../../main/domain/nce/technical-prefill';
import { useMissingEditor, useDecisionError, type SectionProps } from './useDossierEditor';
import { Facts, Field, InlineFieldErrorContext, OptionSelect, runPoints, Section, timeText } from './shared';
import { NewLotEvidence } from './NewLotEvidence';
import { decisionPayload as payload, type TechnicalPayload } from './decision-data';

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

const METRIC_MODE_LABEL = { calculated: 'Tính ngưỡng TEa / Bias / SD', not_applicable: 'Không áp dụng định lượng' } as const;
const NEW_LOT_MODE = { ...METRIC_MODE_LABEL, new_lot: 'Lô mới chưa thiết lập được Bias nền' };

function TechnicalCautions({ items }: { items: readonly string[] }) {
  return items.length ? <div className="alert warn"><ul className="nce-list">{items.map(item => <li key={item}>{item}</li>)}</ul></div> : null;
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
  const { formRoot, fieldError, errorId, clearFieldError, handleValidationError } = useDecisionError(TECHNICAL_FIELD_ERRORS);
  const requiresMeanReview = runs
    .filter((run) => run.role !== 'rerun')
    .some((run) => runPoints(run).some((point) => point.rules.some((rule) => ['8x', '9x', '10x', '12x'].includes(rule))));
  const latest = assessments.at(-1);
  const savedDraft = props.dossier.technical_draft;
  const biasWarning = props.dossier.missing.find(item => item.code === 'technical-bias-unverified');

  function set<K extends keyof NceTechnicalAssessmentInput>(key: K, value: NceTechnicalAssessmentInput[K]) {
    clearFieldError();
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
    clearFieldError();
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
    clearFieldError();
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
    clearFieldError();
    const assessment = external ? form : {
      ...form, sampleCount: dispersion?.sampleCount ?? null, observedDispersion: dispersion?.observedDispersion ?? null,
      verificationKey: group?.verificationKey, dispersionSource: '',
    };
    if (await props.run((base) => saveAssessment({ ...base, expectedVersion: props.versionFor(draftVersion), assessment, draft }), {
      handleValidationError,
    })) { clearFieldError(); setForm(null); if (!draft && advance && form.controlStatus === 'controlled') props.onContinue?.(); }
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
                setPrefilled(currentSource); setForm({ ...withSource(form, currentSource), newLotEvidence: '' }); clearFieldError();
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
              setPrefilled(currentSource); setForm(withSource(form, currentSource)); clearFieldError();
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
          <button type="button" className="btn ghost sm" disabled={props.pending} onClick={() => void discardDossierForm(changed, () => { clearFieldError(); setForm(null); })}>Huỷ</button>
          <button type="button" className={insufficient ? 'btn' : 'btn ghost sm'} disabled={props.busy} onClick={() => void save(false, true)}>Lưu nháp</button>
          <button type="button" className={props.onContinue || insufficient ? 'btn ghost sm' : 'btn sm'} disabled={props.busy || insufficient || stale} onClick={() => void save()}>Ghi đánh giá kỹ thuật</button>
          {props.onContinue && (!form.controlStatus || form.controlStatus === 'controlled') && <button type="button" className={insufficient ? 'btn ghost sm' : 'btn'} disabled={props.busy || insufficient || stale} onClick={() => void save(true)}>Lưu và tiếp tục →</button>}
        </div>
      </div></InlineFieldErrorContext.Provider>}
    </Section>
  );
}
