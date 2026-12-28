// Đánh giá kỹ thuật IQC theo hướng dẫn xử lý nội kiểm ngoài kiểm soát.
//
// App tính và lưu snapshot các đại lượng kỹ thuật; kết luận ảnh hưởng bệnh
// nhân vẫn là quyết định riêng có người chịu trách nhiệm. Không dùng một điểm
// rerun đơn lẻ làm ước lượng Bias nếu SOP không cho phép.
//
// SEobs đo độ dịch chuyển lúc sự cố so với CÙNG mốc Bias ổn định mà ΔSEcrit
// dùng: |Bias sự cố − Bias ổn định| / SD. Khi dịch chuyển cùng phía với Bias
// nền, SEobs ≥ ΔSEcrit tương đương |Bias sự cố| + 1,65·SD ≥ TEa — tức kết quả
// lúc sự cố có thể vượt sai số tổng cho phép. Khi độ phân tán cũng tăng, cộng
// cả hai phần (`incidentTotalError`) thay vì xét riêng từng phần. Mọi số liệu này có trước khi
// cho hoạt động trở lại; Bias sau khắc phục (cần nhiều lần chạy sau sửa) chỉ
// bắt buộc khi xét xây lại Mean/SD, không chặn release (D-02).
import type { NceDossier, NceMissing, NceTechnicalAssessment, NceValidation } from './types';
import type { NceTechnicalAssessmentInput as TechnicalForm, NceTechnicalPrefillView } from '../../../shared/qc-api';
import { canReviewNewLot, incidentTotalError, newLotContext, verificationGroup } from './technical-prefill';
import {
  isOneOf, NCE_MEAN_RESET_DECISIONS, NCE_TECHNICAL_ERROR_NATURES, NCE_TECHNICAL_METRIC_MODES,
} from './types';

export type NceTechnicalAssessmentInput = Omit<NceTechnicalAssessment, 'decidedAt' | 'actorUserId'>;

export const NCE_CONTROL_LABEL = {
  controlled: 'Đã kiểm soát', uncontrolled: 'Chưa kiểm soát', insufficient: 'Chưa đủ bằng chứng',
} as const;
const controlStatusOf = (value: unknown) =>
  value === 'controlled' || value === 'uncontrolled' || value === 'insufficient' ? value : undefined;

const LONG_SHIFT_RULES = new Set(['8x', '9x', '10x', '12x']);
const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
const written = (value: unknown, max: number) => typeof value === 'string' ? text(value, max) : '';
function newLotFields(v: Record<string, unknown>) {
  return {
    newLotSop: written(v.newLotSop, 500),
    newLotCriteria: written(v.newLotCriteria, 2000),
    newLotEvidence: written(v.newLotEvidence, 4000),
  };
}
// Không lưu các ô tính ngưỡng bị ẩn khi chuyển sang xác minh lô mới.
export const noMetrics = {
  unit: '', tea: null, teaSource: '', stableBias: null, incidentBias: null, postCorrectionBias: null,
  sd: null, sdSource: '', sampleCount: null, observedDispersion: null,
};
const finite = (value: unknown): number | null => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/** Luật chuỗi một phía dài cần quyết định riêng trước khi đặt Mean/SD mới. */
export function nceRequiresMeanResetReview(dossier: Pick<NceDossier, 'runs'>): boolean {
  return dossier.runs
    .filter((run) => run.role !== 'rerun')
    .some((run) => run.snapshot.points.some((point) => point.rules.some((rule) => LONG_SHIFT_RULES.has(rule))));
}

/** Nháp chỉ chứa ô nhập, không nhận tín hiệu, quyết định hay thông tin người ghi từ máy trạm. */
export function validateTechnicalDraft(raw: unknown, source: NceDossier['source']): NceValidation<TechnicalForm> {
  if (source !== 'iqc') return { ok: false, code: 'technical-not-iqc', message: 'Chỉ lưu nháp xác minh cho hồ sơ nội kiểm.' };
  const v = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (!isOneOf(NCE_TECHNICAL_ERROR_NATURES, v.errorNature) || !isOneOf(NCE_TECHNICAL_METRIC_MODES, v.metricMode)
    || !isOneOf(NCE_MEAN_RESET_DECISIONS, v.meanResetDecision)
    || (v.dispersionMode !== undefined && v.dispersionMode !== 'automatic' && v.dispersionMode !== 'external' && v.dispersionMode !== 'verification')) {
    return { ok: false, code: 'technical-draft', message: 'Kiểm tra lựa chọn trong bản nháp kỹ thuật.' };
  }
  const newLot = v.metricMode === 'new_lot';
  const external = !newLot && v.dispersionMode === 'external';
  return { ok: true, data: {
    errorNature: v.errorNature, metricMode: v.metricMode, meanResetDecision: v.meanResetDecision,
    controlStatus: controlStatusOf(v.controlStatus), classificationReason: text(v.classificationReason, 2000),
    evidenceKey: text(v.evidenceKey, 64), biasSource: typeof v.biasSource === 'string' ? text(v.biasSource, 500) : '',
    verificationMethod: text(v.verificationMethod, 2000), correctiveEvidence: text(v.correctiveEvidence, 4000),
    technicalConclusion: text(v.technicalConclusion, 4000), metricReason: written(v.metricReason, 2000),
    unit: text(v.unit, 40), tea: finite(v.tea), teaSource: text(v.teaSource, 500),
    stableBias: finite(v.stableBias), incidentBias: finite(v.incidentBias), postCorrectionBias: finite(v.postCorrectionBias),
    sd: finite(v.sd), sdSource: text(v.sdSource, 500),
    dispersionMode: !newLot && v.dispersionMode === 'verification' ? 'verification' : external ? 'external' : 'automatic',
    ...(!newLot && v.dispersionMode === 'verification' ? { verificationFrom: text(v.verificationFrom, 200), verificationTo: text(v.verificationTo, 200),
      verificationKey: text(v.verificationKey, 64) } : {}),
    dispersionSource: external ? text(v.dispersionSource, 500) : '',
    sampleCount: external ? finite(v.sampleCount) : null, observedDispersion: external ? finite(v.observedDispersion) : null,
    ...(newLot ? { ...noMetrics, biasSource: '', ...newLotFields(v) } : {}),
    meanResetReason: text(v.meanResetReason, 2000), meanResetEvidence: text(v.meanResetEvidence, 4000),
  } };
}

export function validateNceTechnicalAssessment(
  raw: unknown,
  dossier: Pick<NceDossier, 'source' | 'runs'>,
  // Khi đọc lại quyết định đã chốt, giữ nguyên số liệu và nguồn tại thời điểm ghi.
  current?: { prefill: NceTechnicalPrefillView | null; errorClass?: string },
): NceValidation<NceTechnicalAssessmentInput> {
  const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (dossier.source !== 'iqc') return { ok: false, code: 'technical-not-iqc', message: 'Đánh giá định lượng này chỉ áp dụng cho hồ sơ nội kiểm (IQC).' };
  if (!isOneOf(NCE_TECHNICAL_ERROR_NATURES, input.errorNature)) return { ok: false, code: 'technical-error-nature', message: 'Chọn bản chất sai số kỹ thuật.' };
  const verificationMethod = text(input.verificationMethod, 2000);
  const correctiveEvidence = text(input.correctiveEvidence, 4000);
  const technicalConclusion = text(input.technicalConclusion, 4000);
  if (verificationMethod.length < 10) return { ok: false, code: 'technical-method', message: 'Ghi phương pháp xác minh kỹ thuật (ít nhất 10 ký tự).' };
  if (correctiveEvidence.length < 10) return { ok: false, code: 'technical-evidence', message: 'Ghi xử lý kỹ thuật và bằng chứng sau khắc phục (ít nhất 10 ký tự).' };
  if (technicalConclusion.length < 10) return { ok: false, code: 'technical-conclusion', message: 'Ghi kết luận kỹ thuật (ít nhất 10 ký tự).' };
  if (!isOneOf(NCE_TECHNICAL_METRIC_MODES, input.metricMode)) return { ok: false, code: 'technical-metric-mode', message: 'Chọn cách đánh giá kỹ thuật.' };

  const metricReason = written(input.metricReason, 2000);
  const newLot = input.metricMode === 'new_lot';
  const alternative = newLotFields(input);
  const unit = text(input.unit, 40);
  const tea = finite(input.tea);
  const teaSource = text(input.teaSource, 500);
  const stableBias = finite(input.stableBias);
  const incidentBias = finite(input.incidentBias);
  const postCorrectionBias = finite(input.postCorrectionBias);
  const sd = finite(input.sd);
  const sdSource = text(input.sdSource, 500);
  const calculated = input.metricMode === 'calculated';
  const controlStatus = controlStatusOf(input.controlStatus);
  const classificationReason = text(input.classificationReason, 2000);
  const biasSource = typeof input.biasSource === 'string' ? text(input.biasSource, 500) : '';
  let independentMetrics = false;
  const observedDispersion = calculated ? finite(input.observedDispersion) : null;
  const sampleCount = calculated ? finite(input.sampleCount) : null;
  const dispersionMode = input.dispersionMode === 'verification' ? 'verification' : input.dispersionMode === 'external' ? 'external' : 'automatic';
  const group = current && calculated && dispersionMode === 'verification'
    ? verificationGroup(current.prefill, text(input.verificationFrom, 200), text(input.verificationTo, 200)) : null;
  let dispersionSource = text(input.dispersionSource, 500);

  let deltaSeCrit: number | null = null;
  let deltaReCrit: number | null = null;
  let seObs: number | null = null;
  let reObs: number | null = null;
  let technicalSignal: NceTechnicalAssessmentInput['technicalSignal'] = 'not_calculated';

  if (newLot) {
    if (current && !canReviewNewLot(current.prefill)) return { ok: false, code: 'technical-new-lot', message: 'Chỉ áp dụng cho lô QC mới thiếu điểm nền, có lô và điểm khởi đầu còn hiệu lực.' };
    if (current && input.evidenceKey !== current.prefill?.evidenceKey) return { ok: false, code: 'technical-basis-changed', message: 'Dữ liệu QC đã thay đổi. Đối chiếu lại trước khi ghi.' };
    if (metricReason.length < 10) return { ok: false, code: 'technical-metric-reason', message: 'Ghi lý do lô mới chưa thiết lập được Bias nền (ít nhất 10 ký tự).' };
    if (alternative.newLotSop.length < 5) return { ok: false, code: 'technical-new-lot-sop', message: 'Ghi mã và phiên bản SOP đã được phê duyệt (ít nhất 5 ký tự).' };
    if (alternative.newLotCriteria.length < 10) return { ok: false, code: 'technical-new-lot-criteria', message: 'Ghi tiêu chí chấp nhận thay thế theo SOP (ít nhất 10 ký tự).' };
    if (alternative.newLotEvidence.length < 10) return { ok: false, code: 'technical-new-lot-evidence', message: 'Ghi kết quả đối chiếu tiêu chí và bằng chứng xác minh (ít nhất 10 ký tự).' };
  } else if (input.metricMode === 'not_applicable') {
    if (metricReason.length < 10) return { ok: false, code: 'technical-metric-reason', message: 'Ghi lý do không áp dụng đánh giá TEa/Bias/SD (ít nhất 10 ký tự).' };
    if (input.errorNature === 'systematic') return { ok: false, code: 'technical-systematic-metrics', message: 'Sai số hệ thống cần đánh giá định lượng TEa, Bias và SD.' + (canReviewNewLot(current?.prefill ?? null) ? ' Với lô mới chưa có Bias nền, chọn đánh giá theo SOP thay thế.' : '') };
  } else {
    if (!unit) return { ok: false, code: 'technical-unit', message: 'Ghi đơn vị chung của TEa, Bias, SD và độ phân tán.' };
    if (tea === null || tea <= 0) return { ok: false, code: 'technical-tea', message: 'TEa phải là số lớn hơn 0.' };
    if (teaSource.length < 5) return { ok: false, code: 'technical-tea-source', message: 'Ghi nguồn TEa/APS và phiên bản áp dụng.' };
    if (stableBias === null && current && current.prefill?.stableBias == null) {
      return { ok: false, code: 'technical-stable-bias', message: 'Nhập Bias ổn định có căn cứ hoặc lưu nháp.' + (canReviewNewLot(current.prefill) ? ' Với lô mới, có thể chọn đánh giá theo SOP thay thế.' : '') };
    }
    if (stableBias === null || incidentBias === null) return { ok: false, code: 'technical-bias', message: 'Nhập Bias ổn định trước sự cố và Bias lúc sự cố.' };
    if (sd === null || sd <= 0) return { ok: false, code: 'technical-sd', message: 'SD nội bộ phải là số lớn hơn 0.' };
    if (sdSource.length < 5) return { ok: false, code: 'technical-sd-source', message: 'Ghi nguồn và khoảng dữ liệu SD/CV nội bộ.' };
    if (current && dispersionMode === 'automatic') {
      const p = current.prefill;
      if (!p || p.triggerVoided || p.sampleCount == null || p.observedDispersion == null) {
        return { ok: false, code: 'technical-insufficient', message: 'Chưa đủ dữ liệu tính độ phân tán. Lưu nháp hoặc bổ sung số liệu xác minh có nguồn.' };
      }
      if (unit !== p.unit || sampleCount !== p.sampleCount || observedDispersion !== p.observedDispersion) {
        return { ok: false, code: 'technical-source-changed', message: 'Số liệu không khớp chuỗi QC hoặc đơn vị %. Mở lại biểu mẫu để kiểm tra hoặc dùng nguồn xác minh khác.' };
      }
      dispersionSource = `Chuỗi sự cố · M${p.level} · Lô ${p.lot} · SD của Bias% từ ${sampleCount} điểm`;
    }
    if (current && dispersionMode === 'verification') {
      if (!group || unit !== '%' || input.verificationKey !== group.verificationKey
        || sampleCount !== group.sampleCount || observedDispersion !== group.observedDispersion) {
        return { ok: false, code: 'technical-verification', message: 'Chọn lại ít nhất hai điểm QC xác minh liên tiếp cùng mức, lô và đích. Kiểm tra đơn vị %.' };
      }
      dispersionSource = group.dispersionSource;
    }
    if (observedDispersion === null || observedDispersion < 0) return { ok: false, code: 'technical-dispersion', message: 'Độ phân tán quan sát phải là số không âm.' };
    if (sampleCount === null || !Number.isSafeInteger(sampleCount) || sampleCount < 2) return { ok: false, code: 'technical-sample-count', message: 'Cỡ dữ liệu xác minh phải là số nguyên từ 2 trở lên.' };
    if (dispersionMode === 'external' && dispersionSource.length < 5) return { ok: false, code: 'technical-dispersion-source', message: 'Ghi nguồn và căn cứ của nhóm dữ liệu xác minh (ít nhất 5 ký tự).' };
    const p = current?.prefill;
    // Chỉ tách khỏi dữ liệu QC khi có căn cứ độc lập cho tất cả đại lượng.
    // Máy trạm không được tự gán cờ này trên quyết định.
    independentMetrics = dispersionMode === 'external' && biasSource.length >= 5 &&
      sdSource !== p?.sdSource && teaSource !== p?.teaSource && !!current;
    if (!independentMetrics && p?.evidenceKey && input.evidenceKey !== p.evidenceKey) {
      return { ok: false, code: 'technical-basis-changed', message: 'Nguồn số liệu QC đã thay đổi. Mở lại biểu mẫu và đối chiếu số liệu mới trước khi ghi.' };
    }
    if (p && (unit !== p.unit || sd !== p.sd) && sdSource === p.sdSource)
      return { ok: false, code: 'technical-sd-source', message: 'SD hoặc đơn vị đã thay đổi. Ghi nguồn và khoảng dữ liệu SD tương ứng.' };
    if (p && (unit !== p.unit || tea !== p.tea) && teaSource === p.teaSource)
      return { ok: false, code: 'technical-tea-source', message: 'TEa hoặc đơn vị đã thay đổi. Ghi nguồn TEa / APS tương ứng.' };
    if (current && (!p || p.triggerVoided || p.unit !== unit || stableBias !== p.stableBias || incidentBias !== p.incidentBias)
      && biasSource.length < 5) {
      return { ok: false, code: 'technical-bias-source', message: 'Ghi căn cứ của các giá trị Bias nhập riêng (ít nhất 5 ký tự).' };
    }
    // Giữ nguyên độ chính xác của cả tín hiệu và ngưỡng trong hồ sơ.
    deltaSeCrit = (tea - Math.abs(stableBias)) / sd - 1.65;
    deltaReCrit = (tea - Math.abs(stableBias)) / (1.65 * sd);
    seObs = Math.abs(incidentBias - stableBias) / sd;
    reObs = observedDispersion / sd;
    if (![deltaSeCrit, deltaReCrit, seObs, reObs].every(Number.isFinite)) return { ok: false, code: 'technical-sd', message: 'Kiểm tra lại đơn vị và SD. Không tính được các đại lượng kỹ thuật hữu hạn.' };
    // So sánh trên cùng thang TEa. Tránh chia rồi trừ làm lệch ngưỡng đúng
    // bằng, ví dụ TEa 8,3 và SD 2 cho 8,3 / 2 − 1,65 = 2,5000000000000004.
    const observed = incidentTotalError({ stableBias, incidentBias, sd, observedDispersion });
    technicalSignal = observed >= tea || tea - observed <= 4 * Number.EPSILON * tea ? 'exceeds_threshold' : 'below_threshold';
  }

  const requiresMeanReview = nceRequiresMeanResetReview(dossier);
  const meanResetDecision = isOneOf(NCE_MEAN_RESET_DECISIONS, input.meanResetDecision) ? input.meanResetDecision : 'not_applicable';
  const meanResetReason = text(input.meanResetReason, 2000);
  const meanResetEvidence = text(input.meanResetEvidence, 4000);
  if (requiresMeanReview && meanResetDecision === 'not_applicable') return { ok: false, code: 'technical-mean-reset', message: 'Luật dịch chuyển dài yêu cầu kết luận có được xây lại Mean/SD hay không.' };
  if (requiresMeanReview && meanResetReason.length < 10) return { ok: false, code: 'technical-mean-reset-reason', message: 'Ghi căn cứ quyết định về Mean/SD mới (ít nhất 10 ký tự).' };
  if (meanResetDecision === 'eligible') {
    if (input.metricMode !== 'calculated' || tea === null || postCorrectionBias === null) return { ok: false, code: 'technical-mean-reset-metrics', message: 'Chỉ xem xét Mean/SD mới khi đã có TEa và Bias sau khắc phục.' };
    if (Math.abs(postCorrectionBias) > tea / 4) return { ok: false, code: 'technical-mean-reset-bias', message: 'Bias sau khắc phục vượt 1/4 TEa nên không đủ điều kiện xây lại Mean/SD theo hướng dẫn.' };
    if (meanResetEvidence.length < 10) return { ok: false, code: 'technical-mean-reset-evidence', message: 'Ghi bằng chứng thay đổi hợp lệ và số liệu dùng xây lại Mean/SD.' };
  }

  if (current && !controlStatus) return { ok: false, code: 'technical-control', message: 'Chọn trạng thái kiểm soát sau xác minh.' };
  if (current?.errorClass === 'SE' && input.errorNature !== 'systematic' && classificationReason.length < 10) {
    return { ok: false, code: 'technical-classification', message: 'Ghi căn cứ thay đổi nhận định sai số hệ thống (ít nhất 10 ký tự).' };
  }
  return { ok: true, data: {
    errorNature: input.errorNature, verificationMethod, correctiveEvidence, technicalConclusion,
    controlStatus, classificationReason,
    ...(calculated && current ? { biasSource, independentMetrics,
      ...(!independentMetrics && current.prefill && !current.prefill.triggerVoided && unit === current.prefill.unit
        && stableBias === current.prefill.stableBias ? { stableBiasCount: current.prefill.stableCount } : {}),
      ...(!independentMetrics && current.prefill && !current.prefill.triggerVoided && unit === current.prefill.unit
        && incidentBias === current.prefill.incidentBias ? { incidentBiasCount: current.prefill.incidentCount } : {}),
      ...(independentMetrics ? {} :
      { evidenceKey: current.prefill?.evidenceKey,
        prefillTea: current.prefill ? { tea: current.prefill.tea, teaSource: current.prefill.teaSource } : undefined,
        evidencePointIds: group ? [...(current.prefill?.evidencePointIds ?? []), ...group.ids] : current.prefill?.evidencePointIds }) } : {}),
    ...(group ? { verificationFrom: group.verificationFrom, verificationTo: group.verificationTo,
      verificationKey: group.verificationKey, verificationEnd: group.verificationEnd } : {}),
    metricMode: input.metricMode, metricReason, unit,
    tea, teaSource, stableBias, incidentBias, postCorrectionBias, sd, sdSource, observedDispersion, sampleCount,
    ...(!calculated ? noMetrics : {}),
    ...(newLot ? { ...alternative, ...(current?.prefill ? {
      newLotContext: newLotContext(current.prefill), evidenceKey: current.prefill.evidenceKey,
      evidencePointIds: current.prefill.evidencePointIds,
      prefillTea: { tea: current.prefill.tea, teaSource: current.prefill.teaSource },
    } : {}) } : {}),
    ...(calculated && (current || input.dispersionMode) ? { dispersionMode, dispersionSource } : {}),
    deltaSeCrit, deltaReCrit, seObs, reObs, technicalSignal,
    meanResetDecision, meanResetReason, meanResetEvidence,
  } };
}

export function nceTechnicalAssessmentMissing(
  dossier: Pick<NceDossier, 'source' | 'runs' | 'technicalAssessments' | 'technicalDraftPending' | 'technicalBasisChanged' | 'technicalBiasUnverified'>,
): NceMissing[] {
  if (dossier.source !== 'iqc') return [];
  if (dossier.technicalDraftPending) return [{ code: 'technical-draft', message: 'Xác minh kỹ thuật đang lưu nháp. Bổ sung bằng chứng và ghi đánh giá chính thức.' }];
  const latest = dossier.technicalAssessments.at(-1);
  if (!latest) return [{ code: 'technical-assessment', message: 'Chưa có đánh giá xác minh kỹ thuật IQC.' }];
  if (dossier.technicalBasisChanged) return [{ code: 'technical-basis-changed', message: 'Bằng chứng QC hoặc TEa đã đổi. Đối chiếu và ghi lại đánh giá kỹ thuật.' }];
  if (dossier.technicalBiasUnverified) return [{ code: 'technical-bias-unverified', message: 'Đánh giá cũ dùng Bias nền khi chưa đủ điểm QC. Cần ghi lại đánh giá với Bias có căn cứ.' }];
  if (latest.controlStatus !== 'controlled') return [{ code: 'technical-control', message: 'Chưa có kết luận đã kiểm soát sự cố. Cần xác minh kỹ thuật lại.' }];
  const checked = validateNceTechnicalAssessment(latest, dossier);
  return checked.ok ? [] : [{ code: 'technical-assessment-invalid', message: checked.message }];
}

export const NCE_TECHNICAL_ERROR_LABEL: Readonly<Record<string, string>> = {
  systematic: 'Sai số hệ thống', random: 'Sai số ngẫu nhiên', mixed: 'Hỗn hợp', undetermined: 'Chưa xác định',
};

export const NCE_TECHNICAL_SIGNAL_LABEL: Readonly<Record<string, string>> = {
  below_threshold: 'Dưới ngưỡng kỹ thuật', exceeds_threshold: 'Vượt ngưỡng kỹ thuật', not_calculated: 'Không tính định lượng',
};

export const NCE_MEAN_RESET_LABEL: Readonly<Record<string, string>> = {
  not_applicable: 'Không áp dụng', not_allowed: 'Không được xây lại Mean/SD', eligible: 'Đủ điều kiện xem xét Mean/SD mới',
};
