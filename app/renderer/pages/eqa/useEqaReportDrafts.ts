import { useMemo } from 'react';
import type { EqaReportView, EqaReviewDraft, EqaReviewKind } from '../../../shared/qc-api';
import { eqaReportDraftKey, initialEqaReportDraft, rebaseEqaReportDraft, sameEqaReportDraft, staleEqaDraft } from '../../lib/eqa-report-draft';
import { confirmDialog } from '../../state/dialog-store';
import { useEqaReportDraftStore } from '../../store/eqa-report-draft-store';

export function useEqaReportDrafts(report: EqaReportView | null | undefined, userId: string, kind: EqaReviewKind, editable: boolean) {
  const put = useEqaReportDraftStore(s => s.put);
  const remove = useEqaReportDraftStore(s => s.remove);
  const draftKey = report ? eqaReportDraftKey(userId, report.scope, kind) : '';
  const other = kind === 'preliminary_review' ? 'analysis_review' : 'preliminary_review';
  const otherKey = report && kind !== 'system_review' ? eqaReportDraftKey(userId, report.scope, other) : '';
  const entry = useEqaReportDraftStore(s => editable ? s.drafts[otherKey] : undefined);
  const active = useEqaReportDraftStore(s => editable ? s.drafts[draftKey] : undefined);
  const base = useMemo(() => report && initialEqaReportDraft(report, kind), [report, kind]);
  const draft = active || base;

  // Phần đang sửa đứng cuối để phiếu dùng đúng ngày nhận, truyền đạt và đề xuất CAR.
  const previewDrafts = useMemo(() => {
    if (!report || !base) return [];
    const edits: EqaReviewDraft[] = [];
    if (entry && !sameEqaReportDraft(entry, initialEqaReportDraft(report, other))) edits.push(entry);
    if (active && !sameEqaReportDraft(active, base)) edits.push(active);
    return edits;
  }, [report, other, entry, active, base]);
  const dirty = previewDrafts.at(-1)?.kind === kind;
  const stale = !!report && previewDrafts.some(d => staleEqaDraft(d, report));

  function update(patch: Partial<EqaReviewDraft>) {
    if (!base || !editable) return;
    const current = useEqaReportDraftStore.getState().drafts[draftKey] || base;
    const next = { ...current, ...patch };
    if (sameEqaReportDraft(next, base)) remove(draftKey); else put(draftKey, next);
  }
  function acceptFreshData() {
    if (!report || !editable) return;
    for (const entry of previewDrafts) {
      if (!staleEqaDraft(entry, report)) continue;
      const key = eqaReportDraftKey(userId, report.scope, entry.kind);
      const next = rebaseEqaReportDraft(entry, report);
      if (sameEqaReportDraft(next, initialEqaReportDraft(report, entry.kind))) remove(key);
      else put(key, next);
    }
  }
  async function resetDraft() {
    if (!editable || !await confirmDialog('Bỏ các thay đổi chưa ký của phần xem xét đang mở?', {
      title: 'Bỏ bản nháp', intent: 'discard', confirmLabel: 'Bỏ thay đổi',
    })) return false;
    remove(draftKey);
    return true;
  }
  return { draftKey, draft, dirty, stale, previewDrafts, update, acceptFreshData, resetDraft, clearDraft: () => remove(draftKey) };
}
