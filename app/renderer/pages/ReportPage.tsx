import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useBusinessDay } from '../lib/useBusinessDay';
import { useWestgardStore } from '../store/westgard-store';
import { useReportStore } from '../store/report-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { useAuthStore } from '../store/auth-store';
import { isAdmin } from '../lib/permissions';
import { isLanStation } from '../lib/runtime';
import { monthLabel, dateTimeText } from '../lib/monthly-review-document';
import { PeriodFields } from './report/PeriodFields';
import { TemplateFields } from './report/ReportFields';
import { Modal } from '../components/Modal';
import { confirmDialog, errorDialog, reauthDialog } from '../state/dialog-store';
import { showToast } from '../state/toast-store';
import { PageHeader } from '../components/PageHeader';
import { LoadNotice } from '../components/LoadNotice';
import { REPORT_FORM_KINDS } from '../../main/domain/report-template-validation';
import { AsyncButton } from '../components/AsyncButton';
import { DailyReportPanel } from './report/DailyReportPanel';
import { MonthlyReviewPanel } from './report/MonthlyReviewPanel';

export function ReportPage() {
  const { today, clockError, refreshDay } = useBusinessDay();
  if (!today) return <LoadNotice state={clockError ? 'error' : 'loading'} what="ngày làm việc" error={clockError} onRetry={refreshDay} />;
  return <>
    {clockError && <div className="alert rej" role="alert">{clockError} <button className="btn ghost sm" onClick={refreshDay}>Thử lại</button></div>}
    <ReportWorkspace today={today} />
  </>;
}

function ReportWorkspace({ today }: { today: string }) {
  const thisMonth = today.slice(0, 7);
  const summaries = useWestgardStore(s => s.summaries);
  const { locks, locksLoading, locksError, template, templateError, loadLocks, loadTemplate, lock, unlock } = useReportStore(useShallow(s => ({
    locks: s.locks, locksLoading: s.locksLoading, locksError: s.locksError, template: s.template, templateError: s.templateError,
    loadLocks: s.loadLocks, loadTemplate: s.loadTemplate, lock: s.lock, unlock: s.unlock,
  })));
  const admin = isAdmin(useAuthStore(s => s.user)?.role) && !isLanStation();

  const { state } = useLocation();
  const [lockYm, setLockYm] = useState<string>(state?.ym || thisMonth);
  useEffect(() => {
    if (state?.focus === 'review' || state?.focus === 'lock') {
      document.getElementById('report-' + state.focus)?.scrollIntoView({block:'start'});
    }
  }, [state]);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [unlocking, setUnlocking] = useState<string | null>(null);

  useEffect(() => { void loadLocks(); if (admin) void loadTemplate(); }, [admin, loadLocks, loadTemplate]);
  useStoreInvalidation(['period_locks'], undefined, loadLocks);
  useStoreInvalidation(['report_templates'], undefined, () => { if (admin) void loadTemplate(); });
  const already = locks.some(l => l.ym === lockYm);

  async function submitLock() {
    const label = monthLabel(lockYm);
    if (!(await confirmDialog(
      'Sau khi khoá, không ai (kể cả quản trị viên) có thể thêm, sửa hoặc huỷ điểm QC trong kỳ này ở bất kỳ xét nghiệm nào cho tới khi mở khoá. Chỉ nên khoá sau khi đã xuất xong báo cáo chính thức của kỳ.',
      { title: `Khoá kỳ ${label}?`, confirmLabel: 'Khoá kỳ', cancelLabel: 'Huỷ', danger: false },
    ))) return;
    if (!(await reauthDialog({ title: 'Xác thực khoá kỳ', message: `Nhập lại mật khẩu để khoá kỳ ${label}.` }))) return;
    let result = await lock(lockYm, '');
    // Kỳ còn lần chạy bị loại chưa có NCE hoặc NCE chưa đóng (GV4): main trả
    // danh sách; người khoá xem rồi mới quyết định, và danh sách vào nhật ký.
    while (!result.ok && result.error.code === 'period-open-items' && result.error.reviewKey) {
      if (!(await confirmDialog(result.error.message, { title: `Kỳ ${label} còn việc chưa xem xét`, confirmLabel: 'Vẫn khoá kỳ', cancelLabel: 'Để xem xét trước', danger: true }))) return;
      result = await lock(lockYm, '', result.error.reviewKey);
    }
    if (!result.ok) { await errorDialog(result.error.message); return; }
    showToast(`Đã khoá kỳ ${label}.`);
  }

  return (
    <>
      <PageHeader title="Báo cáo & Biểu mẫu" />

      <DailyReportPanel today={today} summaries={summaries} admin={admin} />

      <MonthlyReviewPanel initialOpen={state?.focus === 'review'} thisMonth={thisMonth} ym={lockYm} onChange={setLockYm} busy={reviewBusy} setBusy={setReviewBusy} />

      <div className="panel" id="report-lock">
        <h2 className="panel-title">Khoá kỳ báo cáo</h2>
        <div className="report-panel-body">
          <div className="report-lock-description">Khoá tháng đang xem sẽ chặn thêm, sửa và huỷ điểm QC của <b>mọi xét nghiệm</b> trong kỳ. Nên xuất báo cáo trước khi khoá.</div>
          <div className="report-lock-controls">
            <PeriodFields prefix="report-lock" ym={lockYm} thisMonth={thisMonth} disabled={!admin || reviewBusy} onChange={setLockYm} />
            <div className="report-lock-action">
              {admin ? <AsyncButton className={already ? 'btn ghost' : 'btn teal'} disabled={already || reviewBusy || locksLoading || !!locksError} onClick={submitLock}>
                {already ? 'Kỳ này đã khoá' : 'Khoá kỳ này'}
              </AsyncButton> : <span className="hint">Chỉ quản trị viên trên máy chính mới có thể khoá và mở khoá kỳ.</span>}
            </div>
          </div>
          <div className="report-lock-list-wrap">
            {locksError ? <div className="alert rej" role="alert">{locksError} <button className="btn ghost sm" onClick={loadLocks}>Thử lại</button></div>
              : locksLoading ? <span className="hint" role="status">Đang tải danh sách kỳ khoá…</span> : locks.length ? (
              <div className="period-lock-list">
                {locks.map((l) => (
                  <div className="period-lock-row" key={l.ym}>
                    <div><b>Kỳ {monthLabel(l.ym)}</b><span className="hint"> · Khoá bởi {l.locked_by || '—'}{l.locked_at ? ` lúc ${dateTimeText(l.locked_at)}` : ''}</span></div>
                    {admin ? <button className="btn ghost sm" onClick={() => setUnlocking(l.ym)}>Mở khoá</button> : null}
                  </div>
                ))}
              </div>
            ) : <div className="report-empty-note" role="status">Chưa khoá kỳ nào</div>}
          </div>
        </div>
      </div>

      {/* Cài đặt dùng một lần (mã biểu mẫu, phiên bản, ngày hiệu lực in ở đầu PDF):
          để cuối trang và thu gọn mặc định, nhường màn hình đầu cho việc lập báo
          cáo hằng ngày (đánh giá giao diện 09/11/2026). */}
      {admin && <details className="panel report-template-panel">
        <summary className="report-template-summary"><span className="report-template-summary-text"><span role="heading" aria-level={2}>Biểu mẫu báo cáo PDF và Excel</span><small>Thông tin in ở đầu báo cáo.</small></span></summary>
        <div className="report-template-body">
          {templateError && <div className="alert rej" role="alert">{templateError} <button className="btn ghost sm" onClick={loadTemplate}>Thử lại</button></div>}
          {template ? REPORT_FORM_KINDS.map(kind => <TemplateFields key={kind} kind={kind} saved={template[kind]} disabled={!!templateError} />)
            : !templateError && <span className="hint" role="status">Đang tải biểu mẫu…</span>}
        </div>
      </details>}

      {unlocking && <UnlockModal ym={unlocking} onClose={() => setUnlocking(null)}
        onDone={async (note) => {
          if (!(await reauthDialog({ title: 'Xác thực mở khoá', message: `Nhập lại mật khẩu để mở khoá kỳ ${monthLabel(unlocking)}.` }))) return false;
          const result = await unlock(unlocking, note);
          if (!result.ok) { await errorDialog(result.error.message); return false; }
          showToast(`Đã mở khoá kỳ ${monthLabel(unlocking)}.`);
          return true;
        }} />}
    </>
  );
}

/** Mở khoá đi qua modal nhập lý do (bắt buộc có lý do); main cũng đòi ghi
 * chú ≥5 ký tự, nên đây là cùng một cổng ở 2 tầng. */
function UnlockModal({ ym, onClose, onDone }: { ym: string; onClose: () => void; onDone: (note: string) => Promise<boolean> }) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    if (note.trim().length < 5) { setErr('Nhập lý do mở khoá (ít nhất 5 ký tự) để lưu vào nhật ký.'); return; }
    if (await onDone(note.trim())) onClose();
  }

  return (
    <Modal title={`Mở khoá kỳ ${monthLabel(ym)}`} onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Đóng</button><AsyncButton className="btn danger" onClick={submit}>Xác nhận mở khoá</AsyncButton></>}>
      <div className="hint">Mở khoá kỳ {monthLabel(ym)} sẽ cho phép sửa/huỷ lại điểm QC của kỳ này ở mọi xét nghiệm. Lý do được ghi vào nhật ký hoạt động.</div>
      <div className="field">
        <label htmlFor="unlockReasonInput">Lý do mở khoá</label>
        <textarea id="unlockReasonInput" maxLength={500} autoFocus rows={3} value={note} aria-invalid={!!err || undefined} aria-describedby={err ? 'unlock-reason-error' : undefined} onChange={(e) => { setNote(e.target.value); setErr(null); }} />
        {err && <p id="unlock-reason-error" className="field-error" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}


