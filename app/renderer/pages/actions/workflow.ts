// Điều hướng giao diện theo bước do main trả về; không tự tính điều kiện
// cho chạy lại, nộp duyệt hay đóng hồ sơ.
import type { NceDossierView, NceMissingItem, NceRecordRow } from '../../../shared/qc-api';
import { iqcContainmentMissing } from '../../../main/domain/nce/gates';
import { checklistKeys, checklistMissing, prepareChecklist } from '../../../main/domain/nce/checklist';

export type NceStage = 'identity' | 'check' | 'technical' | 'impact' | 'release' | 'capa' | 'review';

export const NCE_STAGES: readonly { id: NceStage; label: string; description: string }[] = [
  { id: 'identity', label: 'Ghi nhận sự cố', description: 'Thông tin sự cố' },
  { id: 'check', label: 'Kiểm tra nhanh', description: 'Vật liệu, máy & thao tác' },
  { id: 'technical', label: 'Xác minh kỹ thuật', description: 'Sai số, Bias & ngưỡng' },
  { id: 'impact', label: 'Ảnh hưởng bệnh nhân', description: 'Phạm vi & quyết định' },
  { id: 'release', label: 'Cho hoạt động trở lại', description: 'QC xác minh & thẩm quyền' },
  { id: 'capa', label: 'Điều tra & CAPA', description: 'Nguy cơ & hành động' },
  { id: 'review', label: 'Phê duyệt & lịch sử', description: 'Bằng chứng & duyệt' },
];

type NceStageInfo = { id: NceStage; label: string; description: string };
/** Hồ sơ ngoại kiểm có liên kết (N-10..N-13): bỏ bước xác minh kỹ thuật IQC;
 * rà soát và phân loại nguyên nhân đứng trước ảnh hưởng bệnh nhân vì phạm vi
 * rà soát phụ thuộc nhóm nguyên nhân (N-12). */
const EQA_STAGE_TEXT: Partial<Record<NceStage, Omit<NceStageInfo, 'id'>>> = {
  check: { label: 'Rà soát & phân loại nguyên nhân', description: 'Báo cáo, hành chính, kỹ thuật, chương trình' },
  impact: { label: 'Ảnh hưởng bệnh nhân', description: 'Phạm vi theo nhóm nguyên nhân' },
  release: { label: 'Cho hoạt động trở lại', description: 'Nội kiểm hiện tại & thẩm quyền' },
  capa: { label: 'Hành động khắc phục', description: 'Nguy cơ, hành động & hiệu lực' },
};
const EQA_STAGES: readonly NceStageInfo[] = NCE_STAGES.filter((stage) => stage.id !== 'technical')
  .map((stage) => ({ ...stage, ...EQA_STAGE_TEXT[stage.id] }));

export function nceStages(eqaLinked: boolean): readonly NceStageInfo[] {
  return eqaLinked ? EQA_STAGES : NCE_STAGES;
}

export const NEXT_STEP_TEXT: Readonly<Record<string, string>> = {
  release: 'Hoàn tất điều kiện cho hoạt động trở lại',
  submit: 'Hoàn thiện hồ sơ để nộp duyệt',
  approve: 'Rà soát bằng chứng và duyệt đóng hồ sơ',
};

export function stageForMissing(item: NceMissingItem, eqaLinked = false): NceStage {
  if (eqaLinked && item.code.startsWith('cause')) return 'check';
  if (['hold', 'hold-iqc', 'containment', 'containment-blank', 'owner', 'due-date'].includes(item.code)) return 'identity';
  if (item.code.startsWith('check-')) return 'check';
  if (item.code === 'recheck-rerun-before-verification' || item.code.startsWith('technical-')) return 'technical';
  if (item.code.startsWith('patient-')) return 'impact';
  if (item.code.startsWith('instrument-') || item.code.includes('rerun') || ['release', 'no-trigger'].includes(item.code)) return 'release';
  return 'capa';
}

export type CapaPart = 'tier' | 'cause' | 'actions' | 'effectiveness';
export interface MissingTarget {
  stage: NceStage;
  part?: CapaPart;
  editor?: 'identity' | 'check' | 'technical' | 'impact' | 'tier' | 'cause' | 'criteria' | 'effectiveness';
  field?: string;
  checkKey?: string;
  action?: 'complete' | 'add';
}

/** Dùng mã điều kiện của main để mở đúng biểu mẫu, kể cả khi cùng bước có nhiều nhóm. */
export function missingTarget(item: NceMissingItem, record: NceRecordRow): MissingTarget {
  const { code } = item;
  const stage = stageForMissing(item, (record.source === 'eqa' || !!record.eqa_result_id));
  if (stage === 'identity') {
    const field = code.startsWith('hold') ? 'idHold' : code === 'owner' ? 'idOwner' : code === 'due-date' ? 'idDue' : 'idContainment';
    return { stage, editor: 'identity', field };
  }
  if (code.startsWith('check-')) {
    const note = code.startsWith('check-note-');
    const checkKey = code.slice(note ? 'check-note-'.length : 'check-'.length);
    return { stage, editor: 'check', checkKey, field: (note ? 'nce-note-' : 'nce-choice-') + checkKey };
  }
  if (code.startsWith('cause')) {
    const field = code === 'cause-plan' ? 'causePlan' : code === 'cause-eqa-category' || (code === 'cause-text' && !record.cause_category)
      ? 'causeCat' : code === 'cause-text' ? 'causeText' : 'causeStatus';
    return { stage, part: 'cause', editor: 'cause', field };
  }
  if (stage === 'technical') return { stage, editor: 'technical', field: 'techNature' };
  if (stage === 'impact') return { stage, editor: 'impact', field: 'impOutcome' };
  if (stage === 'release') return { stage, field: 'relRun' };
  if (code.startsWith('risk') || code.startsWith('tier')) {
    const field = code === 'risk-basis' ? 'riskB' : code === 'tier-reason' ? 'tierReason'
      : code === 'risk' ? (!record.risk_severity ? 'riskS' : !record.risk_probability ? 'riskP' : 'riskL') : 'tierSel';
    return { stage, part: 'tier', editor: 'tier', field };
  }
  if (code === 'actions-open' || code === 'corrective') return { stage, part: 'actions', action: code === 'actions-open' ? 'complete' : 'add' };
  if (code === 'criteria') return { stage, part: 'effectiveness', editor: 'criteria', field: 'effCrit' };
  if (code === 'effectiveness-invalid-due') return { stage, part: 'effectiveness', editor: 'criteria', field: 'effDue' };
  return { stage, part: 'effectiveness', editor: 'effectiveness', field: 'revResult' };
}

export function nextStage(record: NceRecordRow, missing: readonly NceMissingItem[]): NceStage {
  const eqaLinked = (record.source === 'eqa' || !!record.eqa_result_id);
  if (record.next_step === 'approve' || !record.next_step) return 'review';
  // Danh sách cổng từ main không có thứ tự thao tác; ưu tiên bước còn thiếu
  // sớm nhất trên thanh điều hướng để không bỏ qua ảnh hưởng bệnh nhân.
  if (missing.length) {
    const stages = new Set(missing.map((item) => stageForMissing(item, eqaLinked)));
    return nceStages(eqaLinked).find((stage) => stages.has(stage.id))!.id;
  }
  return record.next_step === 'release' ? 'release' : 'review';
}

export function gateAction(record: NceRecordRow) {
  return record.next_step === 'release' ? 'cho hoạt động trở lại'
    : record.next_step === 'submit' ? 'nộp duyệt' : 'duyệt đóng hồ sơ';
}

export function gateLabel(record: NceRecordRow, count: number) {
  return `Còn ${count} điều kiện trước khi ${gateAction(record)}`;
}

export function savedChecklist(source: NceRecordRow['source'], json: string, eqa: boolean) {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { raw = {}; }
  return prepareChecklist(source, raw, eqa);
}

export function checkCounts(record: NceRecordRow, checks: ReturnType<typeof prepareChecklist>) {
  const eqa = Boolean(record.eqa_result_id);
  const items = Object.values(checks);
  const notes = checklistMissing(record.source, checks, eqa).filter(item => item.code.startsWith('check-note-')).length;
  return { assessed: items.filter(item => item.status).length, notes, abnormal: items.filter(item => item.status === 'abnormal').length };
}

export function tierIncomplete(record: NceRecordRow, missing: readonly NceMissingItem[], classification?: readonly NceMissingItem[]) {
  if (classification) return classification.length > 0;
  // Dự phòng cho bản đọc cũ chưa có danh sách phân tầng riêng.
  return missing.some(item => item.code.startsWith('tier') || item.code.startsWith('risk')) || (record.status === 'open' && (
    !record.risk_severity || !record.risk_probability || !record.risk_level ||
    (record.risk_basis?.trim().length ?? 0) < 5 || (record.tier === 'low' && (record.risk_level !== 'low' || (record.tier_reason?.trim().length ?? 0) < 10))
  ));
}

// Các điều kiện của main chỉ xét quyết định kế tiếp. Những bước còn lại
// mô tả bằng chứng đã lưu, không suy ra hoàn tất từ việc không có lỗi.
export function stageProgress({ record, missing, decisions, technical_draft, classification_missing }: NceDossierView, ready = false, draftChecks?: ReturnType<typeof checkCounts> | null) {
  const eqa = (record.source === 'eqa' || !!record.eqa_result_id);
  const has = (type: string) => decisions.some(d => d.type === type);
  const keys = checklistKeys(record.source, !!record.eqa_result_id);
  const { assessed, notes } = draftChecks ?? checkCounts(record, savedChecklist(record.source, record.checklist_json, !!record.eqa_result_id));
  const neutral = (hint: string) => ({ hint, tone: 'neutral' });
  const warning = (hint: string) => ({ hint, tone: 'warning' });
  const confirmed = (hint: string) => ({ hint, tone: 'confirmed' });
  function status(id: NceStage, blocked: boolean) {
    switch (id) {
      case 'identity': return blocked ? warning('Cần bổ sung') : neutral('Đã ghi nhận');
      case 'check': {
        if (!keys.length) return blocked ? warning('Cần bổ sung') : neutral('Không áp dụng');
        const label = assessed + '/' + keys.length + ' mục đã đánh giá';
        if (notes) return warning(label + ' · Thiếu bằng chứng ' + notes);
        if (assessed < keys.length) return warning(label);
        if (draftChecks) return neutral(label);
        return blocked ? warning(label + ' · Cần bổ sung nguyên nhân') : confirmed(label);
      }
      case 'technical':
        if (record.source !== 'iqc') return neutral('Không áp dụng');
        if (technical_draft) return warning('Đã lưu nháp');
        if (!has('technical_assessment')) return neutral('Chưa xác minh');
        return blocked ? warning('Cần rà soát') : neutral('Đã ghi đánh giá');
      case 'impact':
        if (!has('patient_impact')) return neutral('Chưa đánh giá');
        return blocked ? warning('Cần rà soát lại') : neutral('Đã ghi quyết định');
      case 'release':
        if (record.status === 'cancelled') return neutral('Không áp dụng');
        if (ready && record.status === 'open') return { hint: 'Đủ điều kiện, chờ xác nhận', tone: 'info' };
        if (record.suspended) return warning('Tạm dừng lại');
        if (blocked) return warning(has('release') ? 'Cần kiểm tra lại' : 'Chưa đủ điều kiện');
        if (has('release')) return confirmed('Đã có quyết định');
        if (record.next_step !== 'release') return neutral('Chưa có quyết định');
        return missing.length ? warning('Chưa đủ điều kiện') : neutral('Chờ quyết định');
      case 'capa':
        if (!record.tier) return neutral('Chưa phân tầng');
        if (record.open_actions) return warning(`${record.open_actions} hành động đang mở`);
        return blocked ? warning('Cần bổ sung') : neutral(record.tier === 'capa' ? 'Theo dõi CAPA' : 'Xử lý nhanh');
      case 'review':
        if (record.status === 'cancelled') return neutral('Đã huỷ');
        if (record.status === 'closed') return confirmed('Đã duyệt đóng');
        if (record.status === 'pending_approval') return neutral('Chờ duyệt');
        return record.next_step === 'submit' && !missing.length ? neutral('Sẵn sàng nộp duyệt') : neutral('Chưa nộp duyệt');
    }
  }
  const identitySaved = !!record.description && !!record.correction && record.hold_results != null
    && !!record.owner_user_id && !!record.due_date && (record.source !== 'iqc' || !iqcContainmentMissing({
      holdResults: record.hold_results === 1, containmentNote: record.containment_note || '',
    }).length);
  return nceStages(eqa).map(stage => {
    const blocked = missing.some(item => stageForMissing(item, eqa) === stage.id)
      || (stage.id === 'capa' && tierIncomplete(record, missing, classification_missing));
    const progress = status(stage.id, blocked);
    // Chỉ đánh dấu từ dữ liệu đã ghi. Không suy ra hoàn thành khi cổng
    // hiện tại chưa kiểm tra bước đó, hoặc khi QC chỉ mới được xem trước.
    const evidence = progress.tone === 'confirmed'
      || (stage.id === 'identity' && identitySaved)
      || (stage.id === 'technical' && record.source === 'iqc' && !technical_draft && has('technical_assessment'))
      || (stage.id === 'impact' && has('patient_impact'))
      || (stage.id === 'capa' && !!record.tier && !record.open_actions
          && (record.status === 'pending_approval' || record.status === 'closed' || (record.next_step === 'submit' && !missing.length)));
    const done = !blocked && record.status !== 'cancelled' && evidence && !(stage.id === 'check' && draftChecks);
    return { ...stage, ...progress, done };
  });
}

/** Tìm theo tiếng Việt không dấu, mã hồ sơ và người phụ trách. */
export function nceSearchText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[đĐ]/g, 'd').toLocaleLowerCase('vi')
    .replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim();
}
