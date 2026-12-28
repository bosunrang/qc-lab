// Chỉ điều phối phần đang xem. Điều kiện hợp lệ và các mục thiếu vẫn lấy
// từ main; thu gọn giữ component trong DOM để không làm mất bản nháp.
import { useLayoutEffect, useState } from 'react';
import { NCE_CAUSE_STATUS_LABEL, NCE_EFFECTIVENESS_RESULT_LABEL, NCE_RISK_LEVEL_LABEL, NCE_TIER_LABEL } from '../../../main/domain/nce/labels';
import { ActionsSection } from './DossierActions';
import { InvestigationSection, TierRiskSection, useTierRiskEditor } from './DossierInvestigation';
import type { SectionProps } from './useDossierEditor';
import { EffectivenessSection } from './DossierEffectiveness';
import { decisionPayload } from './decision-data';
import { tierIncomplete, type CapaPart as Part } from './workflow';

export function CapaWorkflow(props: SectionProps & { showAll: boolean; activeStage: boolean }) {
  const { showAll, activeStage, ...sectionProps } = props;
  const { record, actions, decisions, missing } = props.dossier;
  const [selected, setSelected] = useState<Part | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (props.jump?.stage !== 'capa' || !props.jump.part) return;
    setSelected(props.jump.part);
  }, [props.jump]);
  const full = record.tier === 'capa';
  // Hồ sơ ngoại kiểm phân loại nguyên nhân ở bước Rà soát (trước ảnh hưởng bệnh nhân, N-12).
  const eqaLinked = record.source === 'eqa';
  const hasMissing = (prefix: string) => missing.some((item) => item.code.startsWith(prefix));
  const openActions = actions.filter((action) => action.status === 'open').length;
  const liveActions = actions.filter((action) => action.status !== 'cancelled');
  const reviews = decisions.filter((row) => row.type === 'effectiveness');
  const lastReview = reviews.at(-1);
  const result = lastReview ? decisionPayload<{ result: string }>(lastReview).result ?? '' : '';
  const effectivenessMissing = hasMissing('criteria') || hasMissing('effectiveness') || hasMissing('residual-');
  // Phần chưa có dữ liệu được gợi ý trước. Các mã thiếu của main ưu tiên
  // mở lại phần cần rà soát, kể cả khi phần đó đã từng được ghi.
  const tierMissing = tierIncomplete(record, missing, props.dossier.classification_missing);
  const recommended: Part | null = !full && openActions > 0 ? 'actions'
    : !record.tier || !record.risk_level || tierMissing ? 'tier'
    : full && !eqaLinked && (!record.cause_status || hasMissing('cause')) ? 'cause'
      : openActions > 0 || (full && (!liveActions.length || hasMissing('corrective'))) ? 'actions'
        : effectivenessMissing || (full && (!lastReview || result !== 'effective')) ? 'effectiveness' : null;
  const active = selected === undefined ? recommended : selected;
  const showEffectiveness = showAll || full || active === 'effectiveness' || effectivenessMissing
    || actions.length > 0 || !!record.effectiveness_criteria || !!record.effectiveness_review_due || reviews.length > 0;
  const summaries: Record<Part, string> = {
    tier: `${NCE_TIER_LABEL[record.tier] || 'Chưa phân tầng'} · Nguy cơ ${NCE_RISK_LEVEL_LABEL[record.risk_level]?.toLocaleLowerCase('vi') || 'chưa đánh giá'}`,
    cause: hasMissing('cause') ? 'Cần bổ sung nguyên nhân' : record.cause_status ? NCE_CAUSE_STATUS_LABEL[record.cause_status] : 'Chưa ghi nhận',
    actions: actions.length ? `${actions.filter((action) => action.status === 'done').length} hoàn thành · ${openActions} đang theo dõi` : 'Chưa có hành động',
    effectiveness: lastReview ? `${NCE_EFFECTIVENESS_RESULT_LABEL[result] || 'Đã ghi đánh giá'}${effectivenessMissing ? ' · Cần rà soát lại' : ''}` : record.effectiveness_criteria ? 'Đã đặt tiêu chí · Chưa đánh giá' : 'Chưa đặt tiêu chí đánh giá',
  };
  function group(part: Part): SectionProps {
    return {
      ...sectionProps,
      headingLevel: 3,
      onSaved: () => setSelected(undefined),
      disclosure: showAll || (part === 'tier' && !full) ? undefined : {
        expanded: active === part,
        summary: summaries[part],
        onToggle: () => setSelected(active === part ? null : part),
        // Khi đang thao tác, ghim phần này đến lúc lưu thành công; cập nhật
        // từ cửa sổ khác không được tự thu gọn biểu mẫu đang nhập.
        onInteract: () => setSelected(part),
      },
    };
  }
  const title = eqaLinked ? 'Hành động khắc phục' : 'Điều tra & CAPA';
  const tier = group('tier');
  const editor = useTierRiskEditor(tier);
  const assessing = props.dossier.can.edit && editor.changed;
  const status = assessing ? 'Đang đánh giá' : !record.tier ? 'Chưa phân tầng' : tierMissing ? 'Cần bổ sung' : 'Đã phân tầng';
  return <section className="panel nce-capa-shell" aria-label={title}>
    <div className="panel-head">
      <h2>{title}</h2>
      <div className="nce-section-actions">
        <span className={`tag ${assessing ? 'none' : record.tier && !tierMissing ? 'ok' : 'warn'}`} role="status">{status}</span>
        {!tier.disclosure && editor.actions(props.dossier.can.edit)}
      </div>
    </div>
    <div className="nce-capa-workflow">
      <TierRiskSection {...tier} editor={editor} autoEdit={activeStage && !showAll && !record.tier} />
      <div className="nce-capa-steps">
        {!eqaLinked && <InvestigationSection {...group('cause')} />}
        <ActionsSection {...group('actions')} />
        <div hidden={!showEffectiveness}><EffectivenessSection {...group('effectiveness')} /></div>
      </div>
    </div>
  </section>;
}
