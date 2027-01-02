// Khung "Biên bản xem xét QC tháng" của trang Báo cáo (GV4 mục 2, ISO 15189:2022
// 7.3.7.2): số liệu nội kiểm của tháng do main tính, người có quyền `qc.config`
// ký kết luận, in thành biểu mẫu có kiểm soát tài liệu.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useReportStore } from '../../store/report-store';
import { useAuthStore } from '../../store/auth-store';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { hasUserCapability } from '../../../main/domain/capabilities';
import { viDate } from '../../../main/domain/local-date';
import { reviewSnapshotKey, validateReviewSignature, REVIEW_CONCLUSIONS, REVIEW_CONCLUSION_LABELS } from '../../../main/domain/monthly-review';
import { buildMonthlyReviewPrintHtml } from '../../lib/monthly-review-print';
import { dateTimeText, machineLabel, monthLabel, nceStatusText, reviewForMachine, unevaluatedCount, type MonthlyReviewDocument } from '../../lib/monthly-review-document';
import { groupReviewRows } from '../../lib/monthly-review-groups';
import { loadPrintIdentity } from '../../lib/print-document';
import { downloadWorkbook, printHtmlToPdf } from '../../lib/export';
import { reportFilenames } from '../../lib/report-filenames';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { SpreadsheetIcon } from '../../components/BtnIcons';
import { PrintIcon } from '../../components/PrintIcon';
import { AsyncButton } from '../../components/AsyncButton';
import type { QcMonthlyReview, QcReviewConclusion } from '../../../shared/qc-api';
import { PeriodFields } from './PeriodFields';
import { isLanStation } from '../../lib/runtime';
import { useFormError } from '../../lib/useFormError';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { MonthlyReviewTable } from './MonthlyReviewTable';

function MonthlyReviewFollowup({ review }: { review: QcMonthlyReview }) {
  const { pending_runs: runs, nce, totals } = review;
  const legacySummary = runs ? '' : review.unreviewed_runs;
  const hasPending = !!runs?.length || !!legacySummary;
  return <details className="monthly-review-followup monthly-review-fold">
    <summary>
      <span>Hồ sơ NCE & việc còn tồn</span>
      <span className="monthly-review-followup-meta">{totals.nce} hồ sơ{totals.nce_open > 0 ? ` · ${totals.nce_open} chưa đóng` : ''}</span>
      {review.open_items && <span className="tag warn">Cần rà soát</span>}
    </summary>
    <div className="monthly-review-followup-body">
      {!nce.length && !review.open_items && <p className="hint">Không có hồ sơ NCE hoặc việc còn tồn trong tháng.</p>}
      {runs?.length ? <section className="monthly-review-pending">
        <h3 className="monthly-review-followup-title">
          Lần chạy bị loại chưa có hồ sơ NCE <span className="monthly-review-attention">{runs.length}</span>
        </h3>
        <ul className="monthly-review-run-list">
          {runs.map(run => <li key={JSON.stringify([run.test_id, run.date, run.run_id])}>
            <time dateTime={run.date}>{viDate(run.date)}</time>
            <span>{run.test_name}</span>
            <span>{machineLabel(run.instrument_name)}</span>
            <span>Mã lần chạy <b>{run.run_id}</b></span>
          </li>)}
        </ul>
      </section> : legacySummary && <p className="hint">{legacySummary}</p>}
      {nce.length > 0 && hasPending && <h3 className="monthly-review-followup-title">Hồ sơ NCE đã lập</h3>}
      {nce.length > 0 && <ul className="monthly-review-nce-list">
        {nce.map((row) => <li key={row.nce_id}>
          <span>{row.nce_id}</span><span>{[row.instrument_name, row.test_name].filter(Boolean).join(' · ')}</span><span>{nceStatusText(row.status)}</span>
        </li>)}
      </ul>}
    </div>
  </details>;
}

export function MonthlyReviewPanel({ initialOpen, thisMonth, ym, onChange, busy, setBusy }: {
  initialOpen?: boolean;
  thisMonth: string; ym: string; onChange: (ym: string) => void;
  busy: boolean; setBusy: (busy: boolean) => void;
}) {
  const { review, reviewLoading, reviewError, loadReview, signReview } = useReportStore(useShallow(s => ({
    review: s.review, reviewLoading: s.reviewLoading, reviewError: s.reviewError,
    loadReview: s.loadReview, signReview: s.signReview,
  })));
  const user = useAuthStore((s) => s.user);
  const [opened, setOpened] = useState(initialOpen ?? false);
  const canSign = hasUserCapability(user, 'qc.config') && !isLanStation();
  const validation = useFormError({ 'note-required': 'review-note' });
  // Giữ riêng nhận xét chưa ký của từng kỳ khi chuyển tháng để đối chiếu.
  const [drafts, setDrafts] = useState<Record<string, { conclusion: QcReviewConclusion; note: string }>>({});
  const { conclusion, note } = drafts[ym] ?? { conclusion: 'ok', note: '' };
  function setNote(value: string) {
    setDrafts(prev => ({ ...prev, [ym]: { conclusion, note: value } }));
  }
  function setConclusion(value: QcReviewConclusion) {
    setDrafts(prev => ({ ...prev, [ym]: { conclusion: value, note } }));
  }
  const [exportSignatureId, setExportSignatureId] = useState('');
  const [previousMonth, setPreviousMonth] = useState(ym);
  if (previousMonth !== ym) {
    setPreviousMonth(ym);
    setExportSignatureId('');
    validation.clear();
  }

  // Store giữ lỗi đúng lượt, cả nút thử lại và thông báo thay đổi dùng chung đường tải.
  const reload = useCallback(() => {
    if (opened) void loadReview(ym).catch(() => undefined);
  }, [opened, ym, loadReview]);
  useEffect(reload, [reload]);
  // Tổng hợp một tháng tốn khoảng 1–2 giây ở dữ liệu nhiều năm, nên không tự
  // tính lại sau mỗi điểm nhập; chỉ nạp lại khi có lần ký mới, còn lại dùng nút
  // "Tải lại số liệu". Lúc ký, main luôn tính lại từ dữ liệu hiện tại.
  useStoreInvalidation(['qc_month_reviews'], undefined, reload);

  const shown = opened && review?.ym === ym ? review : null;
  // Bộ lọc áp dụng cho bảng và tệp xuất. Ký xem xét vẫn dùng toàn bộ số liệu tháng.
  const [selectedMachine, setSelectedMachine] = useState<string | null>(null);
  const groups = useMemo(() => groupReviewRows(shown?.rows ?? []), [shown?.rows]);
  const latest = shown?.signatures.at(-1);
  const exportSignature = shown?.signatures.find(({ id }) => id === exportSignatureId) ?? latest;
  const signatureId = exportSignature?.id;
  // Không suy ra máy lịch sử từ tên hiện tại. Một máy có thể đã đổi tên,
  // ngừng dùng hoặc chỉ còn trong bản ký trước của tháng đang xem.
  const [history, setHistory] = useState<{ id: string; names: Map<string, string>; legacy: boolean }>();
  useEffect(() => {
    if (!signatureId) return;
    let active = true;
    void window.qcApi.getQcMonthlyReviewSignedCopy(ym, signatureId).then(result => {
      if (!active || !result.ok) return;
      const names = new Map<string, string>();
      let legacy = false;
      const snapshot = result.data.data;
      for (const row of [...snapshot.rows, ...snapshot.nce, ...(snapshot.pending_runs ?? []), ...(snapshot.machine_summaries ?? [])]) {
        if (row.instrument_id == null) legacy = true;
        else names.set(row.instrument_id, row.instrument_name ?? '');
      }
      setHistory({ id: signatureId, names, legacy });
    }).catch(() => { /* Lệnh xuất đọc lại bản ký và báo lỗi nếu vẫn chưa đọc được. */ });
    return () => { active = false; };
  }, [ym, signatureId]);
  const signed = history?.id === signatureId ? history : undefined;
  const machines = useMemo(() => {
    const entries = [...(shown?.rows ?? []), ...(shown?.machine_summaries ?? [])];
    const names = new Map(entries.map(row => [row.instrument_id ?? row.instrument_name, row.instrument_name]));
    for (const [id, name] of signed?.names ?? []) if (!names.has(id)) names.set(id, name);
    return [...names.entries()];
  }, [shown?.rows, shown?.machine_summaries, signed]);
  const machineIndex = machines.findIndex(([id]) => id === selectedMachine);
  const machine = machines[machineIndex]?.[1] ?? null;
  const visibleGroups = machine === null ? groups : groups.filter(group => (group.id ?? group.name) === selectedMachine);
  const onlyHistorical = machine !== null && !visibleGroups.length && !shown?.machine_summaries?.some(item => item.instrument_id === selectedMachine);
  const unavailable = selectedMachine !== null && machine !== null && signed && (signed.legacy || !signed.names.has(selectedMachine));

  async function sign() {
    if (!shown) return;
    const checked = validateReviewSignature({ ym, conclusion, note }, thisMonth + '-01');
    if (!checked.ok) {
      if (!validation.handle(checked)) await errorDialog(checked.message);
      return;
    }
    setBusy(true);
    const unevaluated = unevaluatedCount(shown.rows);
    try {
      const confirmed = await confirmDialog([
        machine !== null ? 'Ký cho tất cả máy trong tháng.' : '',
        [`${shown.totals.points} điểm QC`, unevaluated > 0 && `${unevaluated} chưa đánh giá`,
          `${shown.totals.rejected} bị loại`, `${shown.totals.voided} huỷ`].filter(Boolean).join(' · '),
        shown.open_items,
        `Kết luận: ${REVIEW_CONCLUSION_LABELS[conclusion]}`,
        note.trim(),
      ].filter(Boolean).join('\n'), {
        title: `Ký biên bản QC tháng ${monthLabel(ym)}`,
        confirmLabel: latest ? 'Ký lại' : 'Ký xem xét',
        cancelLabel: 'Quay lại',
      });
      if (!confirmed) return;
      const result = await signReview(ym, conclusion, note, reviewSnapshotKey(shown, latest?.id));
      if (!result.ok) { await errorDialog(result.error.message); return; }
      setDrafts(prev => { const next = { ...prev }; delete next[ym]; return next; });
      setExportSignatureId('');
      showToast(`Đã ký biên bản xem xét QC tháng ${monthLabel(ym)}.`);
    } catch (error) {
      await errorDialog(error instanceof Error ? error.message : 'Không ký được biên bản.');
    } finally { setBusy(false); }
  }

  const missingSelection = selectedMachine !== null && machineIndex < 0;
  const exportDisabled = !shown || reviewLoading || !!reviewError || busy || !!unavailable || missingSelection;
  async function exportReview(format: 'pdf' | 'xlsx') {
    if (!shown) return;
    setBusy(true);
    try {
      let source: MonthlyReviewDocument;
      let status = 'Chưa ký';
      if (exportSignature) {
        const copy = await window.qcApi.getQcMonthlyReviewSignedCopy(shown.ym, exportSignature.id);
        if (!copy.ok) { await errorDialog(copy.error.message); return; }
        source = copy.data;
        status = 'Lần ký ' + (shown.signatures.indexOf(exportSignature) + 1);
      } else {
        const [identity, current] = await Promise.all([loadPrintIdentity('review'), loadReview(ym)]);
        if (!current) return;
        if (current.signatures.length) {
          await errorDialog('Biên bản vừa được ký. Hãy chọn lần ký để xuất biên bản.');
          return;
        }
        source = { identity, data: current };
      }
      const data = reviewForMachine(source.data, machine, machines[machineIndex]?.[0]);
      const report = { ...source, data };
      const files = reportFilenames('Biên bản xem xét QC tháng', shown.ym, [data.machineLabel, status].filter(Boolean).join(' - '));
      if (format === 'xlsx') {
        const { buildMonthlyReviewWorkbook } = await import('../../lib/monthly-review-workbook');
        const workbook = await buildMonthlyReviewWorkbook(report);
        await downloadWorkbook(workbook, files.xlsx);
        return;
      }
      const html = buildMonthlyReviewPrintHtml(report);
      const error = await printHtmlToPdf(html, files.pdf, { pageNumbers: true });
      if (error) await errorDialog(error);
    } catch (error) {
      await errorDialog(error instanceof Error ? error.message : 'Không xuất được biên bản xem xét QC.');
    } finally { setBusy(false); }
  }

  if (!opened) return (
    <div className="panel">
      <div className="panel-head table-title">
        <h2>Biên bản xem xét QC tháng</h2>
        <button className="btn ghost sm" type="button" onClick={() => setOpened(true)}>Xem số liệu</button>
      </div>
    </div>
  );

  return (
    <div className="panel" id="report-review">
      <div className="panel-head table-title monthly-review-heading">
        <h2>Biên bản xem xét QC tháng</h2>
        {shown && <span className={shown.signature_stale ? 'tag warn' : latest ? 'tag ok' : 'tag none'} role="status">
          {shown.signature_stale ? 'Cần ký lại' : latest ? 'Đã ký' : 'Chưa ký'}
        </span>}
      </div>
      <div className="report-panel-body">
        <div className="monthly-review-controls">
          <PeriodFields prefix="review" ym={ym} thisMonth={thisMonth} disabled={busy} onChange={onChange} />
          <div className="field monthly-review-machine-filter">
            <label htmlFor="review-machine">Máy xét nghiệm</label>
            <select id="review-machine" disabled={busy || reviewLoading || (!machines.length && !missingSelection)} value={machineIndex}
              onChange={event => setSelectedMachine(machines[Number(event.target.value)]?.[0] ?? null)}>
              {missingSelection && <option value={-1} disabled>Chọn lại máy</option>}
              <option value={missingSelection ? -2 : -1}>Tất cả máy</option>
              {machines.map(([id, name], index) => {
                const old = signed?.names.get(id);
                const suffix = old !== undefined && old !== name ? ' · Khi ký: ' + machineLabel(old)
                  : old !== undefined && !shown?.machine_summaries?.some(summary => summary.instrument_id === id) && !groups.some(group => group.id === id) ? ' · Chỉ có trong bản ký' : '';
                return <option key={id} value={index}>{machineLabel(name)}{suffix}</option>;
              })}
            </select>
          </div>
          <button className="btn ghost" type="button" title="Tải lại số liệu" aria-label="Tải lại số liệu" disabled={busy || reviewLoading} onClick={reload}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l3 4M20 15a8.5 8.5 0 0 1-14 3l-3-4" />
            </svg>
          </button>
          {reviewLoading && <span className="hint" role="status">Đang tổng hợp…</span>}
          <div className="monthly-review-actions">
            <AsyncButton className="btn teal" disabled={exportDisabled} busyLabel="Đang chuẩn bị bản in…" onClick={() => exportReview('pdf')}>
              <PrintIcon />{exportSignature ? 'In bản đã ký' : 'In bản chưa ký'}
            </AsyncButton>
            <AsyncButton className="btn ghost" aria-label="Xuất Excel biên bản xem xét QC tháng" disabled={exportDisabled}
              busyLabel="Đang xuất Excel…" onClick={() => exportReview('xlsx')}>
              <SpreadsheetIcon />Xuất Excel
            </AsyncButton>
          </div>
          {shown && shown.signatures.length > 1 && <div className="field monthly-review-print-choice">
            <label htmlFor="review-print-signature">Lần ký để in và xuất Excel</label>
            <select id="review-print-signature" disabled={busy} value={exportSignature?.id} onChange={(e) => setExportSignatureId(e.target.value)}>
              {shown.signatures.slice().reverse().map((signature, index) => <option key={signature.id} value={signature.id}>
                Lần {shown.signatures.length - index} · {signature.reviewer_name} · {dateTimeText(signature.reviewed_at)}
              </option>)}
            </select>
          </div>}
        </div>
        {reviewError && <div className="alert rej" role="alert">{reviewError} Hãy tải lại số liệu trước khi ký, in hoặc xuất Excel.</div>}
        {shown && <>
          {unavailable && <p className="hint" role="status">{signed?.legacy ? 'Bản ký cũ chưa lưu mã máy.' : 'Máy này không có trong lần ký đã chọn.'} Chọn Tất cả máy để xuất biên bản đã ký.</p>}
          {machine !== null && !unavailable && <p className="hint">PDF và Excel chỉ gồm máy đã chọn. Danh sách NCE trên màn hình và chữ ký áp dụng cho tất cả máy trong tháng.</p>}
          {latest && <p className="hint">Bảng bên dưới hiển thị số liệu hiện tại. PDF và Excel dùng nội dung của lần ký được chọn.</p>}
          {latest && shown.signature_stale && <p className="monthly-review-stale" role="alert">Số liệu đã đổi hoặc bản ký cuối không đọc được. Cần ký lại trước khi khoá kỳ.</p>}
          {onlyHistorical ? <p className="hint">Máy chỉ có số liệu trong bản ký đã chọn. Bạn có thể in hoặc xuất Excel để xem.</p>
            : <MonthlyReviewTable key={JSON.stringify([ym, selectedMachine])} ym={ym} machines={visibleGroups} />}
          <MonthlyReviewFollowup key={ym} review={shown} />
          <details className="monthly-review-sign monthly-review-fold" key={`sign-${ym}`}>
            <summary className="monthly-review-sign-heading">
              <span>Nhận xét & ký biên bản</span>
              <span className="monthly-review-status">{latest ? `${latest.reviewer_name} · ${dateTimeText(latest.reviewed_at)}${shown.signatures.length > 1 ? ` · ${shown.signatures.length} lần ký` : ''}` : 'Bản nháp'}</span>
            </summary>
            {latest && <p className="monthly-review-signed-conclusion"><b>{REVIEW_CONCLUSION_LABELS[latest.conclusion]}</b>{latest.note ? ` — ${latest.note}` : ''}</p>}
            {!canSign && <p className="monthly-review-status">Cần quyền cấu hình tiêu chí QC trên máy chính để ký xem xét.</p>}
            {canSign ? (
              <div className="monthly-review-sign-form" ref={validation.rootRef}>
                <FormErrorMessage rootRef={validation.rootRef} error={validation.error} id={validation.errorId} />
                <div className="field">
                  <label htmlFor="review-conclusion">Kết luận</label>
                  <select id="review-conclusion" disabled={busy} value={conclusion} onChange={e => { validation.clear(); setConclusion(e.target.value as QcReviewConclusion); }}>
                    {REVIEW_CONCLUSIONS.map((value) => <option key={value} value={value}>{REVIEW_CONCLUSION_LABELS[value]}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="review-note">Nhận xét {conclusion !== 'ok' && <span className="req">*</span>}</label>
                  <input id="review-note" disabled={busy} maxLength={2000} value={note} onChange={e => { validation.clear(); setNote(e.target.value); }} placeholder={conclusion === 'ok' ? 'Không bắt buộc' : 'Cần theo dõi hoặc khắc phục gì (tối thiểu 10 ký tự)'} />
                </div>
                <div className="report-lock-action"><button className="btn teal" disabled={busy || reviewLoading || !!reviewError || ym > thisMonth} onClick={() => void sign()}>Xem lại trước khi ký</button></div>
              </div>
            ) : null}
          </details>
        </>}
      </div>
    </div>
  );
}
