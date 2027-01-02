// Kiểu và hằng số nghiệp vụ của hồ sơ NCE (protocol 4) — xem
// `docs/Nghiệp vụ/NCE-REDESIGN-2026-10-12.md`. Đây là mô hình miền dùng chung cho các
// hàm thuần trong `domain/nce/`; hợp đồng IPC (dòng đọc từ SQLite) sẽ khai ở
// `app/shared/qc-api.d.ts` khi làm handler, không khai lại ở đây.
import type { RuleVerdict } from '../westgard-engine';
import type { NceRiskMatrix } from '../../../shared/qc-api';

export const NCE_STATUSES = ['open', 'released', 'pending_approval', 'closed', 'cancelled'] as const;
export type NceStatus = typeof NCE_STATUSES[number];

export const NCE_SOURCES = ['iqc', 'eqa', 'instrument', 'reagent', 'calibration', 'other'] as const;
export type NceSource = typeof NCE_SOURCES[number];

export const NCE_PHASES = ['pre', 'exam', 'post'] as const;
export type NcePhase = typeof NCE_PHASES[number];

/** `low` = xử lý nhanh; `capa` = bắt buộc nguyên nhân, hành động, hiệu lực (D-06). */
export const NCE_TIERS = ['low', 'capa'] as const;
export type NceTier = typeof NCE_TIERS[number];

export const NCE_RISK_LEVELS = ['low', 'medium', 'high', 'critical'] as const;
export type NceRiskLevel = typeof NCE_RISK_LEVELS[number];

export const NCE_CAUSE_STATUSES = ['identified', 'suspected', 'undetermined'] as const;
export type NceCauseStatus = typeof NCE_CAUSE_STATUSES[number];

export const NCE_CAUSE_CATEGORIES = ['qc_material', 'operator', 'instrument', 'reagent', 'calibration', 'environment', 'method', 'sample', 'information_system', 'other', 'eqa_administrative', 'eqa_technical', 'eqa_program'] as const;
export type NceCauseCategory = typeof NCE_CAUSE_CATEGORIES[number];

export const NCE_ACTION_KINDS = ['corrective', 'preventive', 'system_change'] as const;
export type NceActionKind = typeof NCE_ACTION_KINDS[number];

export const NCE_ACTION_STATUSES = ['open', 'done', 'cancelled'] as const;
export type NceActionStatus = typeof NCE_ACTION_STATUSES[number];

/** Kết luận ảnh hưởng kết quả bệnh nhân trong khoảng nghi ngờ (D-05). */
export const NCE_PATIENT_OUTCOMES = ['not_reported', 'reported_no_impact', 'reported_corrected', 'not_applicable'] as const;
export type NcePatientOutcome = typeof NCE_PATIENT_OUTCOMES[number];

/** `extend` = cần theo dõi thêm, chưa kết luận được. */
export const NCE_EFFECTIVENESS_RESULTS = ['effective', 'ineffective', 'extend'] as const;
export type NceEffectivenessResult = typeof NCE_EFFECTIVENESS_RESULTS[number];

export const NCE_CHECK_STATUSES = ['ok', 'abnormal', 'na', 'root'] as const;
export type NceCheckStatus = typeof NCE_CHECK_STATUSES[number];

export const NCE_TECHNICAL_ERROR_NATURES = ['systematic', 'random', 'mixed', 'undetermined'] as const;
export type NceTechnicalErrorNature = typeof NCE_TECHNICAL_ERROR_NATURES[number];

export const NCE_TECHNICAL_METRIC_MODES = ['calculated', 'new_lot', 'not_applicable'] as const;
export type NceTechnicalMetricMode = typeof NCE_TECHNICAL_METRIC_MODES[number];

export const NCE_MEAN_RESET_DECISIONS = ['not_applicable', 'not_allowed', 'eligible'] as const;
export type NceMeanResetDecision = typeof NCE_MEAN_RESET_DECISIONS[number];

export const NCE_CAPABILITIES = ['nce.release', 'nce.approve'] as const;
export type NceCapability = typeof NCE_CAPABILITIES[number];

/** Một lần chạy QC định danh bằng ngày + mã run (cùng khoá `qcRunKey()`). */
export interface NceRunKey { date: string; runId: string }

/** Một điểm trong snapshot lần chạy. `verdict` là kết luận Westgard tại thời
 * điểm chụp; `none` = mức chưa có Mean/SD hợp lệ nên không đánh giá được. */
export interface NceRunPoint {
  teaSnapshot?: { tea: number | null; teaSource: string; capturedAt?: string };
  pointId: string; level: number; lot: string; voided: boolean; voidRequiresRerun?: boolean;
  /** Nhóm lô lúc nhập để không lấy nhiều luồng làm một lần xác minh.
   * Ảnh chụp trước khi lưu thông tin luồng có thể thiếu trường này. */
  runContext?: string;
  /** Lô thuộc lần chạy đang xét. Điểm ngoài luồng vẫn lưu để đối chiếu. */
  inScope?: boolean;
  twoOfThreeRuns?: readonly string[];
  verdict: RuleVerdict | 'none'; rules: readonly string[];
  /** Luật thực sự gây loại sau ghi đè hành động; snapshot cũ có thể chưa lưu. */
  rejectRules?: readonly string[];
  val: number; mean: number | null; sd: number | null; z: number | null;
}

export interface NceRunSnapshot extends NceRunKey {
  testId: string; points: readonly NceRunPoint[];
  /** Hồ sơ bổ sung giữ toàn bộ bối cảnh nhưng chỉ đánh giá các điểm chưa xử lý. */
  supplementalPointIds?: readonly string[];
  lateEvidence?: boolean;
  /** Chỉ tính trong bộ nhớ sau khi kiểm lại các điểm đã huỷ và bản đính chính. */
  correctedEntry?: boolean;
  /** Thiết kế đầy đủ, kể cả các mức chưa nhập lúc xảy ra sự cố. */
  design?: readonly Pick<NceRunPoint, 'level' | 'lot' | 'mean' | 'sd'>[];
}

export type NceRunRole = 'trigger' | 'repeat_reject' | 'rerun';

export interface NceChecklistItem { status: NceCheckStatus | ''; note: string }

export interface NceAction {
  createdAt?: string;
  id: string; kind: NceActionKind; description: string; ownerUserId: string; dueDate: string;
  status: NceActionStatus; doneAt: string; doneByUserId: string; evidence: string; cancelReason: string;
}

/** Phạm vi khoảng nghi ngờ mà một quyết định ảnh hưởng bệnh nhân đã rà soát
 * (main chụp lúc ghi, không nhận từ client). */
export interface NcePatientImpactCoverage {
  lastAccepted: NceRunKey | null; onset: NceRunKey; through: NceRunKey; runCount: number;
  firstRun?: NceRunKey;
  reviewedRuns?: readonly NceRunKey[];
}

export interface NcePatientImpact {
  /** Hướng xử lý mẫu và kết quả đang giữ khi chưa trả kết quả. */
  heldCount?: number;
  heldHandling?: string;
  /** Tổng số kết quả đã rà soát khi có sửa báo cáo; `resultCount` là số bị ảnh hưởng. */
  reviewedCount?: number;
  reviewBasis?: string;
  reviewedSignal?: string;
  acceptedBeforeTrigger?: readonly NceRunKey[];
  decisionId?: string;
  correctsDecisionId?: string;
  correctionReason?: string;
  lateEvidenceCount?: number;
  outcome: NcePatientOutcome; description: string; resultCount: number | null;
  reference: string; notified: string; decidedAt: string; actorUserId: string;
  /** Không có ở quyết định ghi trước khi ràng buộc phạm vi: phải ghi lại. */
  coverage?: NcePatientImpactCoverage | null;
}

/** Đánh giá kỹ thuật IQC được lưu append-only. Các đại lượng định lượng phải
 * dùng cùng đơn vị; kết quả so ngưỡng chỉ là tín hiệu kỹ thuật, không tự thay
 * quyết định ảnh hưởng lâm sàng của người có thẩm quyền. */
export interface NceTechnicalAssessment {
  decisionId?: string;
  newLotContext?: string;
  newLotSop?: string;
  newLotCriteria?: string;
  newLotEvidence?: string;
  controlStatus?: 'controlled' | 'uncontrolled' | 'insufficient';
  classificationReason?: string;
  biasSource?: string;
  /** Chỉ ghi cho Bias nền do máy chính tính từ đủ điểm QC trước sự cố. */
  stableBiasCount?: number;
  incidentBiasCount?: number;
  evidenceKey?: string;
  evidencePointIds?: readonly string[];
  independentMetrics?: boolean;
  dispersionMode?: 'automatic' | 'external' | 'verification';
  verificationFrom?: string;
  verificationTo?: string;
  verificationKey?: string;
  verificationEnd?: NceRunKey;
  prefillTea?: { tea: number | null; teaSource: string };
  dispersionSource?: string;
  lateEvidenceCount?: number;
  errorNature: NceTechnicalErrorNature;
  verificationMethod: string;
  correctiveEvidence: string;
  technicalConclusion: string;
  metricMode: NceTechnicalMetricMode;
  metricReason: string;
  unit: string;
  tea: number | null;
  teaSource: string;
  stableBias: number | null;
  incidentBias: number | null;
  postCorrectionBias: number | null;
  sd: number | null;
  sdSource: string;
  observedDispersion: number | null;
  sampleCount: number | null;
  deltaSeCrit: number | null;
  deltaReCrit: number | null;
  seObs: number | null;
  reObs: number | null;
  technicalSignal: 'below_threshold' | 'exceeds_threshold' | 'not_calculated';
  meanResetDecision: NceMeanResetDecision;
  meanResetReason: string;
  meanResetEvidence: string;
  decidedAt: string;
  actorUserId: string;
}

export interface NceRelease {
  confirmNewLotId?: string;
  notApplicable: boolean; reason: string; rerun: NceRunKey | null; lotChangeNote: string;
  decidedAt: string; actorUserId: string;
}

export interface NceEffectivenessReview {
  observationReason?: string;
  observationKey?: string;
  /** Ký sau khi QC theo dõi được đọc theo lô tại thời điểm chạy. */
  qcByLot?: boolean;
  /** Quyết định ảnh hưởng bệnh nhân hiện hành khi ký đánh giá. */
  impactDecisionId?: string;
  /** Xét nghiệm chưa có lần QC đủ mức tại thời điểm ký đánh giá. */
  observationGaps?: string[];
  observationSummary?: string;
  qcReason?: string;
  qcFindings?: import('../../../shared/qc-api').NceCapaFinding[];
  decidedAt?: string;
  result: NceEffectivenessResult; evidence: string; reviewedAt: string; reviewerUserId: string;
  residualSeverity: number; residualProbability: number; residualLevel: NceRiskLevel | ''; residualBasis: string;
  /** Nội dung thực sự được đánh giá; không lấy dấu vân tay do client gửi. */
  basis: string;
}

/** Toàn bộ hồ sơ ở dạng miền: bản ghi chính + các tập nhiều dòng. Các mảng
 * quyết định xếp theo thời gian tăng dần; phần tử cuối là quyết định hiện hành. */
export interface NceDossier {
  /** Lần gần nhất đã có khi phải tạm dừng lại, không dùng nó làm xác minh mới. */
  suspendedAfter?: NceRunKey;
  acceptedBeforeTrigger?: readonly NceRunKey[];
  observation?: import('../../../shared/qc-api').NceObservation;
  /** QC theo dõi đọc theo lô đang gán, chỉ có khi đánh giá ký trước `qcByLot`. */
  signedObservation?: import('../../../shared/qc-api').NceObservation;
  /** Ngày muộn nhất của QC xác minh và giờ sửa xong đã ghi nhận. */
  verifiedOn?: string;
  capaFindings?: import('../../../shared/qc-api').NceCapaFinding[];
  linkedRepeat?: boolean;
  lateEvidenceCount?: number;
  containmentConfirmers?: readonly string[];
  evidenceConfirmers?: readonly string[];
  checklistConfirmers?: readonly string[];
  capaCorrectors?: readonly string[];
  unconfirmedCapaDowngrade?: boolean;
  previousSubmitters?: readonly string[];
  previousReleasers?: readonly string[];
  previousOwners?: readonly string[];
  contentAuthors?: readonly string[];
  /** Người từng được giao hành động còn hiệu lực trước khi đổi sang người khác. */
  previousActionOwners?: readonly string[];
  actionCorrectionCount?: number;
  riskMatrix?: NceRiskMatrix | null;
  /** Hồ sơ ngoại kiểm có kết quả nguồn và ảnh chụp, áp dụng checklist N-10. */
  eqaLinked?: boolean;
  status: NceStatus; source: NceSource; testId: string | null;
  reportedByUserId: string; ownerUserId: string; detectedAt: string; dueDate: string;
  /** `null` = chưa xác định (hồ sơ tự mở khi huỷ điểm); phải chọn trước khi cho chạy lại. */
  description: string; correction: string; holdResults: boolean | null;
  containmentNote: string; occurredNote: string;
  tier: NceTier | ''; tierReason: string;
  riskSeverity: number; riskProbability: number; riskLevel: NceRiskLevel | ''; riskBasis: string;
  checklist: Readonly<Record<string, NceChecklistItem>>;
  causeStatus: NceCauseStatus | ''; causeCategory: NceCauseCategory | ''; causeText: string; causeCheckPlan: string;
  effectivenessCriteria: string; effectivenessReviewDue: string;
  runs: readonly { role: NceRunRole; snapshot: NceRunSnapshot }[];
  actions: readonly NceAction[];
  patientImpacts: readonly NcePatientImpact[];
  technicalAssessments: readonly NceTechnicalAssessment[];
  technicalDraftPending?: boolean;
  technicalBasisChanged?: boolean;
  technicalBiasUnverified?: boolean;
  release: NceRelease | null;
  effectivenessReviews: readonly NceEffectivenessReview[];
  /** Có hồ sơ cùng xét nghiệm, cùng loại sai số trong cửa sổ tái diễn (tính ở `tier.ts`). */
  recurrence: boolean;
}

/** Thiếu gì để qua một cổng: mã máy đọc + câu tiếng Việt cho người dùng. */
export interface NceMissing { code: string; message: string }

export type NceValidation<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

export function isOneOf<T extends readonly string[]>(values: T, value: unknown): value is T[number] {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}
