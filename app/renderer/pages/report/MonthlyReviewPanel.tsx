// Khung "Biên bản xem xét QC tháng" của trang Báo cáo (GV4 mục 2, ISO 15189:2022
// 7.3.7.2): số liệu nội kiểm của tháng do main tính, người có quyền `qc.config`
// ký kết luận, in thành biểu mẫu có kiểm soát tài liệu.
import { useCallback, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useReportStore } from '../../store/report-store';
import { useAuthStore } from '../../store/auth-store';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { hasUserCapability } from '../../../main/domain/capabilities';
import { reviewSnapshotKey, validateReviewSignature, REVIEW_CONCLUSIONS, REVIEW_CONCLUSION_LABELS } from '../../../main/domain/monthly-review';
import { buildMonthlyReviewPrintHtml, buildMonthlyReviewSignedCopyHtml, dateTimeText, monthLabel, nceStatusText, REVIEW_HEADERS, reviewAttention, reviewRowCells, reviewRowGroups } from '../../lib/monthly-review-print';
import { loadPrintIdentity } from '../../lib/print-document';
import { printHtmlToPdf } from '../../lib/export';
import { errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { PrintIcon } from '../../components/PrintIcon';
import { AsyncButton } from '../../components/AsyncButton';
import type { QcReviewConclusion } from '../../../shared/qc-api';
import { PeriodFields } from './PeriodFields';
import { isLanStation } from '../../lib/runtime';
import { useFormError } from '../../lib/useFormError';
import { FormErrorMessage } from '../../components/FormErrorMessage';

const HEADER_HINTS: Record<string, string> = {
  'n': 'Số điểm QC chưa huỷ, kể cả điểm chưa đánh giá.',
  'Dùng TK': 'Số kết quả dùng thống kê: đã đánh giá Westgard và không thuộc lần chạy bị loại. Mean, SD, CV tính trên các kết quả này.',
  'Dịch (SD)': 'Dịch (SD) = (Mean − Mean đích) / SD đích.',
};

export function MonthlyReviewPanel({ thisMonth, ym, onChange, busy, setBusy }: {
  thisMonth: string; ym: string; onChange: (ym: string) => void;
  busy: boolean; setBusy: (busy: boolean) => void;
}) {
  const { review, reviewLoading, reviewError, loadReview, signReview } = useReportStore(useShallow((s) => ({ review: s.review, reviewLoading: s.reviewLoading, reviewError: s.reviewError, loadReview: s.loadReview, signReview: s.signReview })));
  const user = useAuthStore((s) => s.user);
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
  const [printSignatureId, setPrintSignatureId] = useState('');
  const [previousMonth, setPreviousMonth] = useState(ym);
  if (previousMonth !== ym) {
    setPreviousMonth(ym);
    setPrintSignatureId('');
    validation.clear();
  }

  // Store giữ lỗi đúng lượt, cả nút thử lại và thông báo thay đổi dùng chung đường tải.
  const reload = useCallback(() => { void loadReview(ym).catch(() => undefined); }, [ym, loadReview]);
  useEffect(reload, [reload]);
  // Tổng hợp một tháng tốn khoảng 1–2 giây ở dữ liệu nhiều năm, nên không tự
  // tính lại sau mỗi điểm nhập; chỉ nạp lại khi có lần ký mới, còn lại dùng nút
  // "Tải lại số liệu". Lúc ký, main luôn tính lại từ dữ liệu hiện tại.
  useStoreInvalidation(['qc_month_reviews'], undefined, reload);

  const shown = review?.ym === ym ? review : null;
  const rowGroups = shown ? reviewRowGroups(shown.rows) : [];
  const latest = shown?.signatures.at(-1);
  const printSignature = shown?.signatures.find(({ id }) => id === printSignatureId) ?? latest;

  async function sign() {
    if (!shown) return;
    const checked = validateReviewSignature({ ym, conclusion, note }, thisMonth + '-01');
    if (!checked.ok) {
      if (!validation.handle(checked)) await errorDialog(checked.message);
      return;
    }
    setBusy(true);
    try {
      const result = await signReview(ym, conclusion, note, reviewSnapshotKey(shown, latest?.id));
      if (!result.ok) { await errorDialog(result.error.message); return; }
      setDrafts(prev => { const next = { ...prev }; delete next[ym]; return next; });
      setPrintSignatureId('');
      showToast(`Đã ký biên bản xem xét QC tháng ${monthLabel(ym)}.`);
    } catch (error) {
      await errorDialog(error instanceof Error ? error.message : 'Không ký được biên bản.');
    } finally { setBusy(false); }
  }

  async function print() {
    if (!shown) return;
    setBusy(true);
    try {
      let html: string;
      let fileSuffix = 'chua-ky';
      if (printSignature) {
        const signed = await window.qcApi.getQcMonthlyReviewSignedCopy(shown.ym, printSignature.id);
        if (!signed.ok) { await errorDialog(signed.error.message); return; }
        html = buildMonthlyReviewSignedCopyHtml(signed.data);
        fileSuffix = `lan-${shown.signatures.indexOf(printSignature) + 1}`;
      } else {
        const [identity, current] = await Promise.all([loadPrintIdentity('review'), loadReview(ym)]);
        if (!current) return;
        if (current.signatures.length) {
          await errorDialog('Biên bản vừa được ký. Hãy chọn lần ký để in.');
          return;
        }
        html = buildMonthlyReviewPrintHtml(identity, current);
      }
      const error = await printHtmlToPdf(html, `bien-ban-xem-xet-qc-${shown.ym}-${fileSuffix}.pdf`, { pageNumbers: true });
      if (error) await errorDialog(error);
    } catch (error) {
      await errorDialog(error instanceof Error ? error.message : 'Không in được biên bản xem xét QC.');
    } finally { setBusy(false); }
  }

  return (
    <div className="panel">
      <h2 className="panel-title table-title">Biên bản xem xét QC tháng</h2>
      <div className="report-panel-body">
        <div className="report-lock-controls">
          <PeriodFields prefix="review" ym={ym} thisMonth={thisMonth} disabled={busy} onChange={onChange} />
          <div className="report-lock-action">
            <button className="btn ghost" disabled={busy || reviewLoading} onClick={reload}>{reviewLoading ? 'Đang tổng hợp…' : 'Tải lại số liệu'}</button>
            <AsyncButton className="btn teal" disabled={!shown || reviewLoading || !!reviewError || busy} busyLabel="Đang chuẩn bị bản in…" onClick={print}>
              <PrintIcon />{printSignature ? 'In bản đã ký' : 'In bản chưa ký'}
            </AsyncButton>
          </div>
          {shown && shown.signatures.length > 1 && <div className="field monthly-review-print-choice">
            <label htmlFor="review-print-signature">Lần ký để in</label>
            <select id="review-print-signature" disabled={busy} value={printSignature?.id} onChange={(e) => setPrintSignatureId(e.target.value)}>
              {shown.signatures.slice().reverse().map((signature, index) => <option key={signature.id} value={signature.id}>
                Lần {shown.signatures.length - index} · {signature.reviewer_name} · {dateTimeText(signature.reviewed_at)}
              </option>)}
            </select>
          </div>}
        </div>
        {reviewError && <div className="alert rej" role="alert">{reviewError} Hãy tải lại số liệu trước khi ký hoặc in.</div>}
        {!shown && reviewLoading && <p className="hint" role="status">Đang tổng hợp số liệu…</p>}
        {shown && <>
          {latest && <p className="hint">Bảng bên dưới hiển thị số liệu hiện tại. Bản in dùng nội dung của lần ký được chọn.</p>}
          <div className="monthly-review-table-wrap">
            <table className="monthly-review-table" aria-label="Số liệu QC tháng">
              <thead><tr>{REVIEW_HEADERS.map(header =>
                <th key={header} scope="col" title={HEADER_HINTS[header]}>{header}</th>)}</tr></thead>
              {rowGroups.length ? rowGroups.map((group, groupIndex) => <tbody key={groupIndex}>
                {group.map(({ row, machineSpan, testSpan }, rowIndex) => (
                  <tr key={JSON.stringify([row.test_id, row.level, row.lot])}>{reviewRowCells(row).map((cell, i) => {
                    const span = i === 0 ? machineSpan : i === 1 ? testSpan : undefined;
                    if (span === 0) return null;
                    const bottom = groupIndex === rowGroups.length - 1 && rowIndex + (span ?? 1) === group.length;
                    const tone = reviewAttention(row, i) ? 'num monthly-review-attention' : i >= 4 ? 'num' : i === 1 ? 'table-emphasis' : undefined;
                    return <td key={i} rowSpan={span} data-column={i} data-table-bottom={bottom || undefined} className={tone}>
                      {cell}
                      {i === 4 && row.unevaluated > 0 && <div className="hint">{row.unevaluated} chưa đánh giá</div>}
                    </td>;
                  })}</tr>
                ))}
              </tbody>) : <tbody><tr><td colSpan={REVIEW_HEADERS.length}>Không có kết quả QC trong tháng {monthLabel(ym)}.</td></tr></tbody>}
            </table>
          </div>
          {shown.rows.some(row => row.target_changed) && <p className="hint">* Mean/SD đích đổi trong tháng.</p>}
          {(shown.nce.length > 0 || shown.open_items) && <details className="monthly-review-followup" key={ym}>
            <summary>
              <span>Hồ sơ NCE & việc còn tồn</span>
              <span className="monthly-review-followup-meta">{shown.totals.nce} hồ sơ{shown.totals.nce_open > 0 ? ` · ${shown.totals.nce_open} chưa đóng` : ''}</span>
              {shown.open_items && <span className="tag warn">Cần rà soát</span>}
            </summary>
            <div className="monthly-review-followup-body">
              {shown.unreviewed_runs && <p className="monthly-review-pending">{shown.unreviewed_runs}</p>}
              {shown.nce.length > 0 && <ul className="monthly-review-nce-list">
                {shown.nce.map((row) => <li key={row.nce_id}>
                  <span>{row.nce_id}</span><span>{row.test_name}</span><span>{nceStatusText(row.status)}</span>
                </li>)}
              </ul>}
            </div>
          </details>}
          <div className="monthly-review-sign">
            <div className="monthly-review-sign-heading">
              <h3>Kết luận xem xét</h3>
              <span className="monthly-review-status" role="status">{latest ? `Đã ký · ${latest.reviewer_name} · ${dateTimeText(latest.reviewed_at)}${shown.signatures.length > 1 ? ` · ${shown.signatures.length} lần ký` : ''}` : `Chưa ký · tháng ${monthLabel(ym)}`}</span>
            </div>
            {latest && <p className="monthly-review-signed-conclusion"><b>{REVIEW_CONCLUSION_LABELS[latest.conclusion]}</b>{latest.note ? ` — ${latest.note}` : ''}</p>}
            {latest && shown.signature_stale && <p className="monthly-review-stale" role="alert"><span className="tag warn">Cần ký lại</span> Số liệu hiện tại đã đổi sau lần ký cuối. Bản in đã ký vẫn dùng số liệu lúc ký.</p>}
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
                <div className="report-lock-action"><button className="btn teal" disabled={busy || reviewLoading || !!reviewError || ym > thisMonth} onClick={() => void sign()}>{latest ? 'Ký lại' : 'Ký xem xét'}</button></div>
              </div>
            ) : null}
          </div>
        </>}
      </div>
    </div>
  );
}
