import { useCallback, useState } from 'react';
import type { EqaReviewDraft, EqaReviewKind } from '../../../shared/qc-api';
import { hasUserCapability } from '../../../main/domain/capabilities';
import { useAuthStore } from '../../store/auth-store';
import { useEqaStore } from '../../store/eqa-store';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { BackButton } from '../../components/BackButton';
import { EmptyState } from '../../components/EmptyState';
import { PrintIcon } from '../../components/PrintIcon';
import { loadPrintIdentity } from '../../lib/print-document';
import { initialEqaReportDraft } from '../../lib/eqa-report-draft';
import { useEqaReportDrafts } from './useEqaReportDrafts';
import { useEqaReportExport } from './useEqaReportExport';
import { EQA_REVIEW_LABELS } from '../../lib/eqa-report-document';
import { EQA_IQC_TABLES, useEqaRead, useEqaRevision } from './useEqaRead';
import { EqaRoundControls, useEqaReportScope, useEqaScope } from './useEqaScope';
import { ReportBadge, reportName } from './EqaReportScopes';
import { EqaReviewEditor } from './EqaReviewEditor';
import { EqaReviewHeader } from './EqaReviewHistory';
import { EqaAnnualModal } from './EqaAnnualModal';

const NO_DRAFTS: readonly EqaReviewDraft[] = [];

export function EqaReports() {
  const scope = useEqaScope();
  const revision = useEqaRevision();
  const storeError = useEqaStore((s) => s.error);
  const loaded = useEqaStore((s) => s.loaded);
  const load = useEqaStore((s) => s.load);
  const { params } = scope;
  const requested = params.get('reportRound');
  // Chỉ mặc định khi chưa chọn đợt. Nếu đợt đang xem bị huỷ, không thay bằng phiếu khác.
  const roundId = requested ?? scope.rounds.at(-1)?.id ?? '';
  const missingRound = !!roundId && !scope.rounds.some(r => r.id === roundId);
  const instrumentId = params.get('reportMachine') || '';
  const { query: reportScope, scopeKey } = useEqaReportScope(scope, roundId, instrumentId);
  const read = useCallback(() => reportScope.programId && !missingRound
    ? window.qcApi.getEqaReport(reportScope) : Promise.resolve(null), [reportScope, missingRound]);
  const view = useEqaRead(`${scopeKey}:${revision}:${scope.today}`, read);
  const identity = useEqaRead('eqa-paper-identity', useCallback(() => loadPrintIdentity('eqa'), []));
  useStoreInvalidation(['eqa_decisions', 'tests', 'instruments', 'tea_refs', 'eqa_schedule', 'nce_records', 'nce_actions', 'nce_decisions', ...EQA_IQC_TABLES], undefined, view.retry);
  useStoreInvalidation(['lab', 'report_templates'], undefined, identity.retry);
  const report = view.data;
  const [selection, setSelection] = useState<{ scopeKey: string; id: string } | null>(null);
  const selectedId = !missingRound && selection?.scopeKey === scopeKey ? selection.id : '';
  const readSelected = useCallback(() => selectedId
    ? window.qcApi.getEqaReport(reportScope, selectedId) : Promise.resolve(null), [reportScope, selectedId]);
  const saved = useEqaRead(`${scopeKey}:${selectedId}`, readSelected);
  const selectedReview = report?.reviews.find((r) => r.id === selectedId);
  const user = useAuthStore((s) => s.user);
  const canSign = hasUserCapability(user, 'nce.approve');
  const [phase, setPhase] = useState<'preliminary_review' | 'analysis_review'>('preliminary_review');
  const kind: EqaReviewKind = roundId ? phase : 'system_review';
  const { draftKey, draft, dirty, stale, previewDrafts, update, acceptFreshData, resetDraft, clearDraft } =
    useEqaReportDrafts(report, user?.id || '', kind, canSign && !selectedId);
  const [saving, setSaving] = useState(false);
  const [annual, setAnnual] = useState(false);
  const previewReport = selectedId ? saved.data : report;
  const savedReview = saved.data?.reviews.find((r) => r.id === selectedId);
  // Chỉ đưa thông tin của lần ký đang chọn vào khung chỉ xem, không lấy
  // thông tin chung của lần ký khác hoặc ghi đè kho bản nháp đang sửa.
  const editorDraft = selectedId ? saved.data && savedReview
    ? initialEqaReportDraft({ ...saved.data, reviews: [savedReview] }, savedReview.kind) : null : draft;
  const previewEdits = selectedId ? NO_DRAFTS : previewDrafts;
  const { preview, exporting, canExport, exportReport } = useEqaReportExport({
    report: previewReport, identity: identity.data, drafts: previewEdits, selectedId,
    blocked: saving || (selectedId ? !!saved.error || !editorDraft : stale),
    read: selectedId ? readSelected : read,
    refresh: () => { if (selectedId) saved.retry(); else view.retry(); identity.retry(); },
  });
  const busy = saving || exporting;
  const [expanded, setExpanded] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const label = reportName(scope, instrumentId);
  const signed = report?.reviews.find(r => r.current && r.kind === kind);
  const status = selectedId ? <span className="tag none">Phiếu đã lưu</span> : report && <ReportBadge report={report} draft={previewDrafts.length > 0} />;
  // Router có thể cập nhật URL trễ một nhịp. Gỡ ngay biểu mẫu cũ khi người dùng đổi phạm vi.
  const [changingFrom, setChangingFrom] = useState<URLSearchParams | null>(null);
  if (changingFrom && changingFrom !== params) setChangingFrom(null);
  const resetView = () => {
    setChangingFrom(params);
    setSelection(null);
    setExpanded(false);
    setHistoryOpen(false);
  };

  return <div className="eqa-reports">
    <EqaRoundControls scope={scope} mode="report" roundId={roundId} instrumentId={instrumentId} disabled={busy} onChange={resetView}
      action={<button type="button" className="btn ghost" disabled={!scope.programId || busy || !!storeError || !!selectedId}
        title="Tổng hợp các đợt hiện hành trong năm của chương trình và máy đã chọn" onClick={() => setAnnual(true)}>Tổng kết năm</button>} />
    {annual && <EqaAnnualModal scope={{ programId: scope.programId, year: scope.year, instrumentId }} onClose={() => setAnnual(false)} />}
    {storeError || (scope.programId && (view.error || identity.error)) ? <div className="alert rej" role="alert">{storeError || view.error || identity.error}<button type="button" className="btn ghost sm" onClick={() => { void load(); view.retry(); identity.retry(); }}>Thử lại</button></div>
      : loaded && missingRound ? <EmptyState title="Đợt báo cáo không còn trong phạm vi">Chọn lại đợt báo cáo hoặc xem xét hệ thống cả năm.</EmptyState>
      : changingFrom === params || !loaded || (scope.programId && (!report || !identity.data)) ? <EmptyState size="compact" title="Đang tổng hợp báo cáo…" />
      : !scope.programId || !report?.totals.total || !identity.data || !draft ? <EmptyState title="Chưa có kết quả để lập báo cáo">{instrumentId ? 'Máy đã chọn chưa có kết quả trong phạm vi này. Chọn máy khác hoặc Phiếu tổng hợp để xem báo cáo.' : 'Nhập báo cáo PDF ở tab Tổng quan để bắt đầu xem xét.'}</EmptyState>
      : <>
        {stale && !selectedId && <div className="alert warn" role="alert">Dữ liệu nguồn hoặc chữ ký đã thay đổi. Đối chiếu bản nháp với phiếu mới trước khi ký hoặc xuất.<button type="button" className="btn ghost sm" disabled={busy} onClick={acceptFreshData}>Giữ nội dung, dùng số liệu mới</button></div>}
        <div className={'eqa-report-workspace' + (expanded ? ' is-expanded' : '')}>
          <section className="panel eqa-report-editor" hidden={expanded} role="complementary"
            aria-label={selectedId ? 'Thông tin phiếu xem xét đã lưu' : 'Chỉnh sửa nội dung xem xét'}>
            <EqaReviewHeader label={scope.machines.find(m => m.id === instrumentId)?.name || label}
              status={status} open={historyOpen} onToggle={() => setHistoryOpen(v => !v)}
              reviews={report.reviews} selectedId={selectedId} disabled={busy} onSelect={id => setSelection({ scopeKey, id })} />
            {previewReport && editorDraft ? <EqaReviewEditor label={label} key={selectedId || draftKey} report={previewReport} draft={editorDraft}
              signed={selectedId ? savedReview : signed} readOnly={!!selectedId} dirty={!selectedId && dirty} stale={!selectedId && stale}
              canSign={canSign} busy={busy} onChange={update} pendingPreliminary={previewEdits.some(d => d.kind === 'preliminary_review')}
              onKind={(k) => { if (!selectedId && k !== 'system_review') setPhase(k); }} onBusy={setSaving} onSaved={() => { clearDraft(); view.retry(); }} onReset={resetDraft} onRefresh={view.retry} />
              : <div className="eqa-report-editor-body"><EmptyState size="compact" title={saved.error ? 'Không tải được thông tin phiếu đã lưu' : 'Đang tải thông tin phiếu…'} /></div>}
          </section>
          <section className="panel eqa-report-preview" aria-label="Xem trước báo cáo">
            <div className="panel-head eqa-preview-heading">
              <div className="eqa-preview-title">
                <h2>Xem trước · {label}</h2>
                <p className="eqa-paper-status" role="status">{status}</p>
              </div>
              <div className="eqa-report-actions">
                <button type="button" className="btn ghost" aria-pressed={expanded} onClick={() => setExpanded(v => !v)}>
                  <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={expanded ? 'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
                  </svg>{expanded ? 'Thu nhỏ' : 'Phóng to'}
                </button>
                <button type="button" className="btn ghost" disabled={!canExport} onClick={() => void exportReport('pdf')}><PrintIcon />In PDF</button>
                <button type="button" className="btn ghost" disabled={!canExport} onClick={() => void exportReport('word')}>Xuất Word</button>
              </div>
            </div>
            {selectedId && <div className="eqa-preview-context">
              <p className="eqa-paper-status" role="status">{selectedReview && <span>{EQA_REVIEW_LABELS[selectedReview.kind]} · {selectedReview.actor_name} · {new Date(selectedReview.decided_at).toLocaleString('vi-VN')}{!selectedReview.current && ' · Căn cứ cũ'}</span>}</p>
              <BackButton label="Trở về bản đang sửa" disabled={busy} onBack={() => setSelection(null)} />
            </div>}
            {preview && !preview.model.canExport && <div className="alert warn">Nội dung đang dài hơn giới hạn một trang. Rút gọn phần nhận xét trước khi xuất; hồ sơ cũ vẫn được giữ đầy đủ trong Lịch sử.</div>}
            {selectedId && saved.error ? <div className="alert rej" role="alert">{saved.error}<button type="button" className="btn ghost sm" onClick={saved.retry}>Thử lại</button></div>
              : !preview ? <EmptyState size="compact" title="Đang tải phiếu đã lưu…" />
              : <div key={selectedId || 'draft'} className="eqa-paper-viewport"><article className={preview.className} aria-label="Phiếu xem xét ngoại kiểm" dangerouslySetInnerHTML={{ __html: preview.body }} /></div>}
          </section>
        </div>
      </>}
  </div>;
}
