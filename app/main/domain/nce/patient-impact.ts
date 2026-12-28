// Khoảng nghi ngờ và quyết định ảnh hưởng kết quả bệnh nhân (D-05).
//
// Với sự cố phân tích, kết quả bệnh nhân bị nghi ngờ từ SAU lần chạy QC đạt
// cuối cùng trước sự cố cho tới lần rerun được chấp nhận (NCE-PLAN 7.5; ISO
// 15189:2022 7.5). QC chạy lại đạt không làm các kết quả trong khoảng đó mặc
// nhiên hợp lệ, nên phải có một quyết định có người chịu trách nhiệm.
import type { NceMissing, NcePatientImpact, NcePatientImpactCoverage, NceRunKey, NceSource, NceValidation } from './types';
import { isOneOf, NCE_PATIENT_OUTCOMES } from './types';
import { compareRun, runKeyOf, runLabel } from './format';
import type { NceDossier, NceEffectivenessReview, NcePatientOutcome, NceTechnicalAssessment } from './types';
import { uncorrectedPatientImpacts } from './tier';

/** Luật Westgard đã đánh dấu trên một mức của lần chạy: luật nổ tại điểm đó
 * và luật mà điểm đó là bằng chứng (điểm trước trong cùng chuỗi đếm). */
export interface NceRunMark {
  violations?: readonly string[];
  level: number; rules: readonly string[]; twoOfThreeRuns?: readonly string[];
  pointId?: string; evidenceRuns?: Record<string, string[]>;
}

export interface NceRunOutcome extends NceRunKey {
  rejected: boolean; complete: boolean; marks?: readonly NceRunMark[];
  rejectedPointIds?: readonly string[];
}

/** Luật LOẠI BỎ của lần chạy khởi đầu và các mức mang luật đó — dùng để lần
 * ngược chuỗi đếm nhiều lần chạy (10x, 4-1s, 2-2s…) về lần chạy đầu tiên. */
export interface NceSuspectChain {
  rules: readonly string[]; levels: readonly number[];
  twoOfThree?: readonly { level: number; runs: readonly string[] }[];
}

/** Chỉ lấy bằng chứng của chính lần bị loại, tránh ghép dấu của cửa sổ khác. */
export function twoOfThreeEvidence(runs: readonly NceRunOutcome[], trigger: NceRunKey, level: number, saved: readonly string[] = []) {
  const current = runs.find(run => runKeyOf(run) === runKeyOf(trigger));
  return new Set([...saved, ...(current?.marks ?? []).filter(mark => mark.level === level).flatMap(mark => mark.twoOfThreeRuns ?? [])]);
}

export interface NceSuspectWindow {
  /** Lần chạy đạt cuối cùng trước khi sai số bắt đầu; `null` khi không có lần đạt nào trước đó. */
  lastAccepted: NceRunKey | null;
  /** Lần chạy đầu tiên thuộc chuỗi vi phạm; bằng `trigger` khi luật chỉ xét một lần chạy. */
  onset: NceRunKey;
  /** Luật làm khoảng mở rộng về trước lần khởi đầu (rỗng nếu không mở rộng). */
  onsetRules: string[];
  trigger: NceRunKey;
  /** Lần rerun; `null` khi chưa cho chạy lại (khoảng còn mở). */
  rerun: NceRunKey | null;
  /** Các lần chạy nằm giữa `lastAccepted` và `rerun` (không gồm hai đầu mút). */
  runs: NceRunKey[];
}

const keyOf = (run: NceRunKey): NceRunKey => ({ date: run.date, runId: run.runId });

/** Lần chạy đầu tiên của chuỗi vi phạm. Luật đếm nhiều lần chạy (10x, 8x,
 * 4-1s, 2-2s qua lần chạy…) nổ ở lần chạy cuối, nhưng các lần trước trong
 * chuỗi đã mang sai số dù từng được chấp nhận; lấy "lần đạt cuối" ngay trước
 * lần khởi đầu sẽ bỏ sót kết quả bệnh nhân của các lần đó. Đi ngược từ lần
 * khởi đầu: lần chạy có điểm mang luật của chuỗi thì thuộc chuỗi; lần chạy có
 * điểm ở mức của chuỗi mà không mang luật thì chuỗi đã dừng; lần chạy không
 * đo mức đó thì bỏ qua (chuỗi đếm theo mức không tính lần chạy ấy). */
function chainOnset(sorted: readonly NceRunOutcome[], trigger: NceRunKey, chain: NceSuspectChain | undefined): { onset: NceRunKey; rules: string[] } {
  if (!chain?.rules.length) return { onset: keyOf(trigger), rules: [] };
  // Vi phạm độc lập không tạo thành chuỗi chỉ vì trùng tên luật.
  const chainRules = new Set(chain.rules.filter(rule => !['1-2s', '1-3s', 'R4s'].includes(rule)));
  const chainLevels = new Set(chain.levels);
  let onset = keyOf(trigger);
  const used = new Set<string>();
  const before = sorted.filter((run) => compareRun(run, trigger) < 0);
  if (chain.twoOfThree?.length) {
    chainRules.delete('2of3-2s');
    for (const item of chain.twoOfThree) {
      const evidence = twoOfThreeEvidence(sorted, trigger, item.level, item.runs);
      const first = before.find(run => evidence.has(runKeyOf(run)));
      if (first) {
        if (compareRun(first, onset) < 0) onset = keyOf(first);
        used.add('2of3-2s');
      }
    }
  }
  for (let i = before.length - 1; i >= 0; i--) {
    const marks = before[i].marks ?? [];
    const hits = marks.flatMap((mark) => mark.rules.filter((rule) => chainRules.has(rule)));
    if (hits.length) {
      if (compareRun(before[i], onset) < 0) onset = keyOf(before[i]);
      hits.forEach((rule) => used.add(rule));
      continue;
    }
    if (marks.some((mark) => chainLevels.has(mark.level))) break;
  }
  return { onset, rules: [...used].sort() };
}

export function nceSuspectWindow(allRuns: readonly NceRunOutcome[], trigger: NceRunKey, rerun: NceRunKey | null, chain?: NceSuspectChain): NceSuspectWindow {
  const sorted = [...allRuns].sort(compareRun);
  const { onset, rules: onsetRules } = chainOnset(sorted, trigger, chain);
  const before = sorted.filter((run) => compareRun(run, onset) < 0 && !run.rejected && run.complete);
  const lastAccepted = before.length ? keyOf(before.at(-1)!) : null;
  const runs = sorted
    .filter((run) => (!lastAccepted || compareRun(run, lastAccepted) > 0) && (!rerun || compareRun(run, rerun) < 0))
    .map(keyOf);
  return { lastAccepted, onset, onsetRules, trigger: keyOf(trigger), rerun, runs };
}

/** Phạm vi một quyết định ảnh hưởng bệnh nhân đã rà soát, chụp tại lúc ghi:
 * khoảng nghi ngờ hiện hành và lần chạy QC mới nhất khi đó. Khi đã cho chạy
 * lại, quyết định rà soát đúng tới lần rerun. */
export function ncePatientImpactCoverage(window: NceSuspectWindow, latestRun: NceRunKey | null): NcePatientImpactCoverage {
  const through = window.rerun ?? latestRun ?? window.trigger;
  const reviewedRuns = window.runs.filter(run => compareRun(run, through) <= 0).map(keyOf);
  return { lastAccepted: window.lastAccepted, onset: window.onset, through: keyOf(through), runCount: reviewedRuns.length,
    firstRun: reviewedRuns[0] ?? keyOf(window.trigger), reviewedRuns };
}

/** Quyết định ảnh hưởng hiện hành có bao phủ khoảng nghi ngờ hiện tại không.
 * Bắt đầu: không muộn hơn lần đạt cuối hiện tính (dữ liệu QC đổi, chuỗi vi
 * phạm dài hơn đều làm khoảng lùi về trước). Kết thúc: đã rà tới ít nhất lần
 * rerun. `window` = `null` khi hồ sơ không có khoảng nghi ngờ (không phải IQC). */
export function ncePatientImpactCoverageMissing(impact: NcePatientImpact | undefined, window: NceSuspectWindow | null): NceMissing[] {
  if (!window || !impact) return [];
  const coverage = impact.coverage;
  if (!coverage?.through) return [{ code: 'patient-impact-scope', message: 'Quyết định ảnh hưởng bệnh nhân chưa ghi phạm vi khoảng nghi ngờ đã rà soát: ghi lại quyết định.' }];
  const missing: NceMissing[] = [];
  // Chưa có lần đạt đủ mức không có nghĩa đã rà soát vô hạn về trước.
  // Với bản cũ thiếu mốc đầu, chỉ có thể chứng minh đã xét từ đầu chuỗi.
  const first = window.runs[0] ?? window.trigger;
  const earlier = coverage.lastAccepted
    ? !window.lastAccepted || compareRun(coverage.lastAccepted, window.lastAccepted) > 0
    : compareRun(first, coverage.firstRun ?? coverage.onset) < 0;
  if (earlier) {
    const now = window.lastAccepted ? `sau lần đạt ${runLabel(window.lastAccepted)}` : `từ lần chạy ${runLabel(first)}`;
    missing.push({ code: 'patient-impact-start', message: `Khoảng nghi ngờ hiện bắt đầu ${now}, sớm hơn phạm vi đã rà soát. Ghi lại quyết định ảnh hưởng bệnh nhân.` });
  } else if (coverage.reviewedRuns) {
    const reviewed = new Set(coverage.reviewedRuns.map(runKeyOf));
    const added = window.runs.find(run => compareRun(run, coverage.through) <= 0 && !reviewed.has(runKeyOf(run)));
    if (added) missing.push({ code: 'patient-impact-scope', message: `Có thêm lần chạy ${runLabel(added)} trong khoảng đã rà soát. Ghi lại quyết định ảnh hưởng bệnh nhân.` });
  }
  if (window.rerun && compareRun(coverage.through, window.rerun) < 0) {
    missing.push({ code: 'patient-impact-end', message: `Quyết định ảnh hưởng bệnh nhân chỉ rà soát tới lần chạy ${runLabel(coverage.through)}, chưa tới lần chạy lại QC ${runLabel(window.rerun)}: ghi lại quyết định.` });
  }
  return missing;
}

export const NCE_PATIENT_OUTCOME_LABEL: Readonly<Record<string, string>> = {
  not_reported: 'Chưa trả kết quả nào trong khoảng nghi ngờ (đã giữ kịp)',
  reported_no_impact: 'Đã trả kết quả, rà soát không có ảnh hưởng lâm sàng',
  reported_corrected: 'Đã trả kết quả, phải sửa báo cáo / thông báo người sử dụng',
  not_applicable: 'Không liên quan kết quả bệnh nhân',
};

type ImpactContext = Partial<Pick<NceDossier, 'holdResults' | 'eqaLinked' | 'causeCategory' | 'causeStatus' | 'acceptedBeforeTrigger' | 'technicalAssessments'>>;
export type NcePatientImpactInput = Pick<NcePatientImpact, 'outcome' | 'description' | 'resultCount' | 'reference' | 'notified'
  | 'heldCount' | 'heldHandling' | 'reviewedCount' | 'reviewBasis' | 'reviewedSignal' | 'acceptedBeforeTrigger'>;

/** Dấu hiệu cần đối chiếu không cho biết đã trả bao nhiêu kết quả hay có thiệt hại lâm sàng. */
export function patientReviewPrompt(outcome: NcePatientOutcome | '', accepted: number,
  technical?: Partial<Pick<NceTechnicalAssessment, 'metricMode' | 'technicalSignal'>> | null): string {
  if (outcome === 'reported_no_impact' && technical?.metricMode === 'new_lot') return 'Lô mới chưa có Bias nền. Ghi căn cứ rà soát để kết luận không ảnh hưởng lâm sàng khi chưa tính được ngưỡng.';
  if (outcome === 'not_reported' && accepted) return `Trong khoảng rà soát có ${accepted} lần QC đủ mức từng được chấp nhận trước khi phát hiện vi phạm. Ghi nguồn và kết quả kiểm tra việc trả kết quả.`;
  // Không tính ngưỡng không đồng nghĩa với dưới ngưỡng.
  if (outcome === 'reported_no_impact' && technical?.metricMode === 'not_applicable') return 'Chưa tính ngưỡng kỹ thuật. Ghi căn cứ chuyên môn để kết luận không ảnh hưởng lâm sàng.';
  if (outcome === 'reported_no_impact' && technical?.technicalSignal === 'exceeds_threshold') return 'Tín hiệu kỹ thuật vượt ngưỡng. Ghi căn cứ chuyên môn để kết luận không ảnh hưởng lâm sàng.';
  return '';
}

function reviewContext(outcome: NcePatientOutcome, context?: ImpactContext) {
  const technical = context?.technicalAssessments?.at(-1);
  const accepted = context?.acceptedBeforeTrigger ?? [];
  const prompt = patientReviewPrompt(outcome, accepted.length, technical);
  if (!prompt) return null;
  const signal = technical && outcome === 'reported_no_impact'
    ? technical.metricMode !== 'calculated' ? JSON.stringify([technical.metricMode, technical.decisionId])
      : JSON.stringify([technical.tea, technical.unit, technical.stableBias, technical.incidentBias, technical.sd, technical.observedDispersion, technical.technicalSignal])
    : undefined;
  return { prompt, signal, runs: outcome === 'not_reported' ? accepted : undefined };
}

/** `recording`: đang ghi quyết định mới. Khi đọc lại quyết định đã lưu, không
 * đòi các trường được thêm sau thời điểm ghi. */
export function validateNcePatientImpact(raw: unknown, source: NceSource, context?: ImpactContext, recording = false): NceValidation<NcePatientImpactInput> {
  const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (!isOneOf(NCE_PATIENT_OUTCOMES, input.outcome)) return { ok: false, code: 'invalid-outcome', message: 'Chọn kết luận ảnh hưởng kết quả bệnh nhân.' };
  // Sự cố IQC luôn có thể chạm tới kết quả bệnh nhân của khoảng nghi ngờ.
  if (input.outcome === 'not_applicable' && source === 'iqc') return { ok: false, code: 'outcome-not-applicable', message: 'Sự cố nội kiểm không được kết luận "không liên quan kết quả bệnh nhân".' };
  if (input.outcome === 'not_applicable' && source === 'eqa' && context?.causeCategory === 'eqa_technical') return { ok: false, code: 'outcome-not-applicable', message: 'Lỗi kỹ thuật phải rà soát kết quả bệnh nhân; không được chọn Không liên quan.' };
  // N-12: chỉ lỗi hành chính ở khâu ngoại kiểm hoặc vấn đề chương trình/mẫu mới được
  // kết luận không ảnh hưởng; chưa phân loại hoặc chưa xác định nguyên nhân thì phải rà soát.
  if (input.outcome === 'not_applicable' && source === 'eqa' && (!context?.causeStatus || context.causeStatus === 'undetermined' || !['eqa_administrative', 'eqa_program'].includes(context.causeCategory ?? ''))) return { ok: false, code: 'outcome-not-applicable', message: 'Chỉ lỗi hành chính ở khâu ngoại kiểm hoặc vấn đề chương trình/mẫu mới được chọn Không liên quan. Phân loại nguyên nhân ở bước Rà soát trước.' };
  const description = String(input.description ?? '').trim().slice(0, 4000);
  if (description.length < 5) return { ok: false, code: 'missing-description', message: 'Ghi căn cứ/cách rà soát kết quả (ít nhất 5 ký tự).' };
  let resultCount: number | null = null;
  if (input.resultCount !== undefined && input.resultCount !== null && input.resultCount !== '') {
    const n = Number(input.resultCount);
    if (!['number', 'string'].includes(typeof input.resultCount) || !String(input.resultCount).trim() || !Number.isSafeInteger(n) || n < 0) return { ok: false, code: 'invalid-count', message: 'Số kết quả cần rà soát phải là số nguyên không âm.' };
    resultCount = n;
  }
  if (source === 'iqc' && resultCount === null) return { ok: false, code: 'missing-count', message: 'Ghi số kết quả bệnh nhân đã rà soát trong khoảng nghi ngờ.' };
  if (source === 'eqa' && input.outcome !== 'not_applicable' && resultCount === null) return { ok: false, code: 'missing-count', message: 'Ghi số kết quả bệnh nhân đã rà soát đối với sự cố ngoại kiểm.' };
  const reference = String(input.reference ?? '').trim().slice(0, 200);
  const notified = String(input.notified ?? '').trim().slice(0, 1000);
  if (input.outcome === 'reported_no_impact' && !resultCount) return { ok: false, code: 'invalid-count', message: 'Khi đã trả kết quả, số kết quả đã rà soát phải lớn hơn 0. Nếu chưa trả kết quả nào, chọn kết luận tương ứng.' };
  const pending = input.outcome === 'not_reported';
  if (pending && resultCount === null && (recording || context?.holdResults)) {
    return { ok: false, code: 'missing-count', message: 'Ghi số kết quả đã rà soát. Ghi 0 nếu chưa có kết quả.' };
  }
  // Dừng dịch vụ có thể xảy ra trước khi nhận mẫu. Không suy số mẫu đang giữ từ số kết quả đã rà soát.
  const heldCount = pending ? input.heldCount : undefined;
  // Quyết định nội kiểm đã lưu trước khi có ô này vẫn giữ nguyên giá trị.
  const heldRequired = pending && (source === 'iqc' ? recording : !!context?.holdResults);
  if ((heldCount != null || heldRequired)
      && (typeof heldCount !== 'number' || !Number.isSafeInteger(heldCount) || heldCount < 0)) {
    return { ok: false, code: 'missing-held-count', message: 'Ghi số mẫu hoặc kết quả đang giữ. Ghi 0 nếu không có.' };
  }
  const handlingRequired = pending && (!!resultCount || !!heldCount);
  const heldHandling = handlingRequired && typeof input.heldHandling === 'string' ? input.heldHandling.trim().slice(0, 2000) : '';
  if ((recording || (source !== 'iqc' && context?.holdResults)) && handlingRequired && heldHandling.length < 10) {
    return { ok: false, code: 'missing-held-handling', message: 'Ghi hướng xử lý mẫu và kết quả đang giữ: chạy lại, lấy lại mẫu hoặc huỷ (ít nhất 10 ký tự).' };
  }
  let reviewedCount: number | undefined;
  if (input.outcome === 'reported_corrected') {
    if (!resultCount) return { ok: false, code: 'missing-affected-count', message: 'Kết luận có sửa báo cáo phải ghi số kết quả bị ảnh hưởng lớn hơn 0.' };
    const total = input.reviewedCount;
    if (typeof total === 'number' && Number.isSafeInteger(total) && total >= resultCount) reviewedCount = total;
    else if (recording) return { ok: false, code: 'missing-reviewed-count', message: 'Ghi tổng số kết quả đã rà soát, không nhỏ hơn số bị ảnh hưởng.' };
    if (reference.length < 2) return { ok: false, code: 'missing-reference', message: 'Ghi mã phiếu sửa báo cáo / tham chiếu kết quả đã sửa.' };
    if (notified.length < 5) return { ok: false, code: 'missing-notified', message: 'Ghi người sử dụng đã được thông báo, thời điểm và kênh thông báo.' };
  }
  const check = source === 'iqc' ? reviewContext(input.outcome, context) : null;
  const reviewBasis = typeof input.reviewBasis === 'string' ? input.reviewBasis.trim().slice(0, 2000) : '';
  if (check && reviewBasis.length < 10) return { ok: false, code: 'missing-impact-review', message: check.prompt + ' Ít nhất 10 ký tự.' };
  return { ok: true, data: { outcome: input.outcome, description, resultCount, reference, notified,
    ...(typeof heldCount === 'number' ? { heldCount } : {}), ...(heldHandling ? { heldHandling } : {}), ...(reviewedCount !== undefined ? { reviewedCount } : {}),
    ...(check ? { reviewBasis, reviewedSignal: check.signal, acceptedBeforeTrigger: check.runs } : {}) } };
}

/** Quyết định ảnh hưởng hiện hành có đủ để cho chạy lại không. */
export function ncePatientImpactMissing(impacts: readonly NcePatientImpact[], source: NceSource, context?: ImpactContext): NceMissing[] {
  const latest = impacts.at(-1);
  if (!latest) return [{ code: 'patient-impact', message: 'Chưa có quyết định ảnh hưởng kết quả bệnh nhân cho khoảng nghi ngờ.' }];
  const checked = validateNcePatientImpact(latest, source, context);
  if (checked.ok && (checked.data.reviewedSignal && checked.data.reviewedSignal !== latest.reviewedSignal
    || checked.data.acceptedBeforeTrigger?.some(run => !latest.acceptedBeforeTrigger?.some(previous => compareRun(previous, run) === 0)))) {
    return [{ code: 'patient-impact-review', message: 'Dữ liệu QC hoặc tín hiệu kỹ thuật cần đối chiếu đã đổi. Ghi lại quyết định ảnh hưởng bệnh nhân.' }];
  }
  return checked.ok ? [] : [{ code: 'patient-impact-invalid', message: checked.message }];
}

/** Ảnh hưởng bệnh nhân nặng hơn sau khi ký đánh giá hiệu lực: thêm kết quả bị
 * ảnh hưởng, thêm phiếu sửa báo cáo hoặc mở rộng phạm vi rà soát. Bản ký cũ
 * chưa lưu mã quyết định thì đối chiếu theo thời điểm ghi. */
export function patientImpactWorsened(impacts: readonly NcePatientImpact[], review: Pick<NceEffectivenessReview, 'impactDecisionId' | 'decidedAt'>): boolean {
  const { impactDecisionId, decidedAt } = review;
  if (!impactDecisionId && !decidedAt) return false;
  const later = impactDecisionId
    ? impacts.slice(impacts.findIndex(impact => impact.decisionId === impactDecisionId) + 1)
    : impacts.filter(impact => impact.decidedAt > decidedAt!);
  if (!later.length) return false;
  const before = impacts.slice(0, impacts.length - later.length);
  const reference = (impact: NcePatientImpact) => (impact.reference ?? '').trim().toLowerCase();
  const known = uncorrectedPatientImpacts(before);
  const references = new Set(known.map(reference));
  const most = Math.max(0, ...known.map(impact => impact.resultCount ?? 0));
  // Quyết định ghi nhầm đã được đính chính thì không tính.
  if (uncorrectedPatientImpacts(impacts).some(impact => later.includes(impact)
    && ((impact.resultCount ?? 0) > most || !references.has(reference(impact))))) return true;
  const signed = before.at(-1)?.coverage?.reviewedRuns;
  const reviewed = new Set(signed?.map(runKeyOf));
  return !!signed && !!later.at(-1)?.coverage?.reviewedRuns?.some(run => !reviewed.has(runKeyOf(run)));
}

export function ncePatientImpactLabel(impact: Pick<NcePatientImpact, 'outcome'> | null | undefined): string {
  return impact ? NCE_PATIENT_OUTCOME_LABEL[impact.outcome] ?? impact.outcome : '—';
}
