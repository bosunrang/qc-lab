import { useCallback, useRef, useState } from 'react';
import type { EqaReviewDraft, EqaReviewKind } from '../../../shared/qc-api';
import { hasUserCapability } from '../../../main/domain/capabilities';
import { eqaPaperModel } from '../../../main/domain/eqa/report-form';
import { useAuthStore } from '../../store/auth-store';
import { useEqaStore } from '../../store/eqa-store';
import { useEqaReportDraftStore } from '../../store/eqa-report-draft-store';
import { eqaReportDraftKey, initialEqaReportDraft, sameEqaReportDraft, staleEqaDraft } from '../../lib/eqa-report-draft';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { BackButton } from '../../components/BackButton';
import { EmptyState } from '../../components/EmptyState';
import { PrintIcon } from '../../components/PrintIcon';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { downloadBlob, printHtmlToPdf } from '../../lib/export';
import { reportFilenames } from '../../lib/report-filenames';
import { loadPrintIdentity } from '../../lib/print-document';
import { buildEqaPaperBody, buildEqaReportDocx, buildEqaReportHtml, EQA_REVIEW_LABELS } from '../../lib/eqa-report-document';
import { useEqaRead, useEqaRevision } from './useEqaRead';
import { EqaRoundControls, useEqaReportScope, useEqaScope } from './useEqaScope';
import { ReportBadge, reportName } from './EqaReportScopes';
import { EqaReviewEditor } from './EqaReviewEditor';
import { EqaReviewHistory } from './EqaReviewHistory';
import { EqaAnnualModal } from './EqaAnnualModal';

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
  useStoreInvalidation(['eqa_decisions', 'tests', 'instruments'], undefined, view.retry);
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
  const drafts = useEqaReportDraftStore((s) => s.drafts);
  const put = useEqaReportDraftStore((s) => s.put);
  const remove = useEqaReportDraftStore((s) => s.remove);
  const draftKey = report ? eqaReportDraftKey(user?.id || '', report.scope, kind) : '';
  const base = report ? initialEqaReportDraft(report, kind) : null;
  const draft = drafts[draftKey] || base;
  const kinds: EqaReviewKind[] = roundId ? ['preliminary_review', 'analysis_review'] : ['system_review'];
  // Giữ cả hai bản nháp trên phiếu; thông tin chung phản ánh bước đang sửa.
  const previewDrafts = report ? kinds.map((k) => drafts[eqaReportDraftKey(user?.id || '', report.scope, k)])
    .filter((d): d is EqaReviewDraft => !!d && !sameEqaReportDraft(d, initialEqaReportDraft(report, d.kind)))
    .sort((a, b) => Number(a.kind === kind) - Number(b.kind === kind)) : [];
  const dirty = previewDrafts.some((d) => d.kind === kind);
  const stale = !!report && previewDrafts.some(d => staleEqaDraft(d, report));
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [annual, setAnnual] = useState(false);
  const busy = saving || exporting;
  const exportLock = useRef(false);

  function update(patch: Partial<EqaReviewDraft>) {
    if (!base || !canSign || selectedId) return;
    const current = useEqaReportDraftStore.getState().drafts[draftKey] || base;
    const next = { ...current, ...patch };
    if (sameEqaReportDraft(next, base)) remove(draftKey); else put(draftKey, next);
  }
  async function resetDraft() {
    if (!await confirmDialog('Bỏ các thay đổi chưa ký của phần xem xét đang mở?', { title: 'Bỏ bản nháp', intent: 'discard', confirmLabel: 'Bỏ thay đổi' })) return false;
    remove(draftKey);
    return true;
  }
  function useFreshData() {
    if (!report) return;
    for (const d of previewDrafts) put(eqaReportDraftKey(user?.id || '', report.scope, d.kind),
      { ...d, expectedFingerprint: report.fingerprint, expectedReviewId: report.reviews[0]?.id ?? '' });
  }
  async function exportReport(format: 'pdf' | 'word') {
    if (!report || !previewReport || !model || exportLock.current || (!selectedId && stale)) return;
    exportLock.current = true; setExporting(true);
    const outputDrafts = selectedId ? [] : structuredClone(previewDrafts);
    try {
      const [current, printIdentity] = await Promise.all([selectedId ? readSelected() : read(), loadPrintIdentity('eqa')]);
      if (!current?.totals.total) throw new Error('Không còn kết quả trong phạm vi báo cáo.');
      if (outputDrafts.some(d => staleEqaDraft(d, current))) {
        view.retry(); throw new Error('Dữ liệu nguồn đã thay đổi. Đối chiếu số liệu mới trước khi xuất bản nháp.');
      }
      // Một lần ký khác có thể đổi nhận xét mà dấu dữ liệu nguồn vẫn giữ nguyên.
      if (current.fingerprint !== previewReport.fingerprint
        || JSON.stringify(eqaPaperModel(current, outputDrafts)) !== JSON.stringify(model)) {
        if (selectedId) saved.retry(); else view.retry();
        throw new Error('Phiếu xem xét đã thay đổi. Kiểm tra lại bản xem trước khi xuất.');
      }
      if (format === 'pdf') {
        const { scope, rounds } = current;
        const round = scope.roundId ? rounds[0].round : null;
        const instrument = scope.instrumentId
          ? rounds.flatMap(row => row.instruments).find(item => item.instrument_id === scope.instrumentId) : null;
        const machine = scope.instrumentId ? instrument?.instrument_name || 'Máy đã chọn' : 'Tất cả máy';
        const period = (round && (instrument?.report_date || round.report_date)) || String(scope.year);
        // Bản chụp chỉ chứa các lần ký đến thời điểm lập phiếu đang xem.
        const detail = [round ? 'Đợt ' + round.round_no : 'Tổng hợp', outputDrafts.length && 'Bản nháp',
          selectedId && 'Lần ký ' + current.reviews.length, machine, current.program_name].filter(Boolean).join(' - ');
        const files = reportFilenames('Báo cáo ngoại kiểm', period, detail);
        const error = await printHtmlToPdf(buildEqaReportHtml(printIdentity, current, outputDrafts), files.pdf);
        if (error) throw new Error(error);
      } else {
        const filename = `bao-cao-ngoai-kiem-${current.scope.year}${current.scope.roundId ? `-${current.rounds[0].round.round_no}` : '-tong-hop'}${current.scope.instrumentId ? `-may-${current.scope.instrumentId}` : '-tat-ca-may'}${selectedId ? `-lich-su-${selectedId}` : ''}${outputDrafts.length ? '-ban-nhap' : ''}`;
        downloadBlob(await buildEqaReportDocx(printIdentity, current, outputDrafts), `${filename}.docx`);
      }
    } catch (e) { await errorDialog(e instanceof Error ? e.message : 'Không xuất được báo cáo ngoại kiểm.'); }
    finally { exportLock.current = false; setExporting(false); }
  }
  const previewReport = selectedId ? saved.data : report;
  const savedReview = saved.data?.reviews.find((r) => r.id === selectedId);
  // Chỉ đưa thông tin của lần ký đang chọn vào khung chỉ xem, không lấy
  // thông tin chung của lần ký khác hoặc ghi đè kho bản nháp đang sửa.
  const editorDraft = selectedId ? saved.data && savedReview
    ? initialEqaReportDraft({ ...saved.data, reviews: [savedReview] }, savedReview.kind) : null : draft;
  const previewEdits = selectedId ? [] : previewDrafts;
  const model = previewReport ? eqaPaperModel(previewReport, previewEdits) : null;
  const ready = loaded && !storeError && !!report && !!previewReport && !!identity.data && !view.error && !identity.error && (!selectedId || !saved.error);
  const [expanded, setExpanded] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const label = reportName(scope, instrumentId);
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
        {stale && !selectedId && <div className="alert warn" role="alert">Dữ liệu nguồn hoặc chữ ký đã thay đổi. Đối chiếu bản nháp với phiếu mới trước khi ký hoặc xuất.<button type="button" className="btn ghost sm" disabled={busy} onClick={useFreshData}>Giữ nội dung, dùng số liệu mới</button></div>}
        <div className={'eqa-report-workspace' + (expanded ? ' is-expanded' : '')}>
          <div className="eqa-report-side" hidden={expanded}>
          {previewReport && editorDraft ? <EqaReviewEditor label={label} key={selectedId || draftKey} report={previewReport} draft={editorDraft} readOnly={!!selectedId} dirty={!selectedId && dirty} stale={!selectedId && stale} canSign={canSign} busy={busy} onChange={update}
            pendingPreliminary={previewEdits.some(d => d.kind === 'preliminary_review')}
            onKind={(k) => { if (!selectedId && k !== 'system_review') setPhase(k); }} onBusy={setSaving} onSaved={() => { remove(draftKey); view.retry(); }} onReset={resetDraft} onRefresh={view.retry} />
            : <section className="panel eqa-report-editor" role="complementary" aria-label="Thông tin phiếu xem xét đã lưu"><div className="panel-head"><h2>Thông tin phiếu đã lưu</h2><span className="tag none">Chỉ xem</span></div><div className="eqa-report-editor-body"><EmptyState size="compact" title={saved.error ? 'Không tải được thông tin phiếu đã lưu' : 'Đang tải thông tin phiếu…'} /></div></section>}
          <EqaReviewHistory label={label} open={historyOpen} onToggle={() => setHistoryOpen(v => !v)}
            reviews={report.reviews} selectedId={selectedId} disabled={busy} onSelect={id => setSelection({ scopeKey, id })} />
          </div>
          <section className="panel eqa-report-preview" aria-label="Xem trước báo cáo">
            <div className="panel-head eqa-preview-heading">
              <div className="eqa-preview-title">
                <h2>Xem trước · {label}</h2>
                <p className="eqa-paper-status" role="status">{selectedId ? <span className="tag none">Phiếu đã lưu</span>
                  : previewDrafts.length ? <span className="tag warn">Bản nháp · chưa ký</span> : <ReportBadge report={report} />}</p>
              </div>
              <div className="eqa-report-actions">
                <button type="button" className="btn ghost" aria-pressed={expanded} onClick={() => setExpanded(v => !v)}>
                  <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={expanded ? 'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
                  </svg>{expanded ? 'Thu nhỏ' : 'Phóng to'}
                </button>
                <button type="button" className="btn ghost" disabled={busy || !ready || !previewReport?.totals.total || !model?.canExport || (!selectedId && stale)} onClick={() => void exportReport('pdf')}><PrintIcon />In PDF</button>
                <button type="button" className="btn ghost" disabled={busy || !ready || !previewReport?.totals.total || !model?.canExport || (!selectedId && stale)} onClick={() => void exportReport('word')}>Xuất Word</button>
              </div>
            </div>
            {selectedId && <div className="eqa-preview-context">
              <p className="eqa-paper-status" role="status">{selectedReview && <span>{EQA_REVIEW_LABELS[selectedReview.kind]} · {selectedReview.actor_name} · {new Date(selectedReview.decided_at).toLocaleString('vi-VN')}{!selectedReview.current && ' · Căn cứ cũ'}</span>}</p>
              <BackButton label="Trở về bản đang sửa" disabled={busy} onBack={() => setSelection(null)} />
            </div>}
            {previewReport && !model?.canExport && <div className="alert warn">Nội dung đang dài hơn giới hạn một trang. Rút gọn phần nhận xét trước khi xuất; hồ sơ cũ vẫn được giữ đầy đủ trong Lịch sử.</div>}
            {selectedId && saved.error ? <div className="alert rej" role="alert">{saved.error}<button type="button" className="btn ghost sm" onClick={saved.retry}>Thử lại</button></div>
              : !previewReport ? <EmptyState size="compact" title="Đang tải phiếu đã lưu…" />
              : <div key={selectedId || 'draft'} className="eqa-paper-viewport"><article className="eqa-paper" aria-label="Phiếu xem xét ngoại kiểm một trang" dangerouslySetInnerHTML={{ __html: buildEqaPaperBody(identity.data, previewReport, previewEdits) }} /></div>}
          </section>
        </div>
      </>}
  </div>;
}
