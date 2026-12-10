import { useCallback, useEffect, useRef, useState } from 'react';
import type { MethodCommand, MethodDetail, MethodPlan, MethodPolicy, MethodReview, MethodRun, MethodSummary } from '../../../shared/qc-api';
import { EP15_RUNS, EP15_REPS } from '../../../main/domain/ep15';
import { EP15_EVIDENCE_MAX } from '../../../main/domain/ep15-input';
import { EP15_HEADERS, EP15_SHEET, EP15_WORKBOOK_MAX } from '../../../main/domain/ep15-workbook';
import { DateField } from '../../components/DateField';
import { Modal } from '../../components/Modal';
import { confirmDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { downloadBlob, exportTableXlsx, printHtmlToPdf } from '../../lib/export';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { useSettingsStore } from '../../store/settings-store';
import { MethodPlanForm } from './MethodPlanForm';
import { MethodResults } from './MethodResults';
import { MethodRunTable } from './MethodRunTable';
import { methodReportHtml } from './method-report';
import { methodDay, methodDecision, MethodPanel, MethodStatusTag, MethodText, methodTime } from './method-ui';

type Tab = 'plan' | 'data' | 'result' | 'review';
type ExistingCommand = Exclude<MethodCommand, { action: 'create' }>;
type WithoutVersion<T> = T extends ExistingCommand ? Omit<T, 'id' | 'rowVersion'> : never;
type Command = WithoutVersion<ExistingCommand>;
type ReasonAction = 'return' | 'cancel' | 'revise';
type Preview = { name: string; content: string; runs: MethodRun[]; replaced: number; added: number };

const tabs: readonly [Tab, string][] = [['plan', 'Kế hoạch'], ['data', 'Dữ liệu'], ['result', 'Kết quả'], ['review', 'Phê duyệt']];
const stepDescriptions = ['Thiết lập tiêu chí', '5 phiên × 5 lần đo', 'Độ chụm và Bias', 'Xem xét kết luận'];
const stepCompleted = ['Đã chốt', 'Đã gửi xem xét', 'Đã tính kết quả', 'Đã ký'];
const actions = { return: 'Trả về thực hiện', cancel: 'Huỷ hồ sơ', revise: 'Tạo phiên bản mới' };
const saveMessages: Partial<Record<Command['action'], string>> = {
  'save-plan': 'Đã lưu nháp kế hoạch.',
  'save-runs': 'Đã lưu số đo EP15.',
  import: 'Đã nhập số đo từ Excel.',
  attach: 'Đã lưu tài liệu căn cứ.',
};
const initialReview: MethodReview = { decision: 'inconclusive', rationale: '', action: '', nceRef: '' };
const initialIdentity = { name: '', dept: '', address: '', logo_data: '' };
const defaultTab = (status: MethodSummary['status']): Tab => status === 'draft' ? 'plan' : status === 'collecting' ? 'data' : 'review';

async function fileBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let chars = '';
  for (const byte of bytes) chars += String.fromCharCode(byte);
  return btoa(chars);
}

// Chọn nhanh mức vật liệu; số mức lấy từ chính bảng số đo đang hiển thị.
function LevelSwitch({ count, value, onChange, label }: { count: number; value: number; onChange: (level: number) => void; label: string }) {
  return <div className="dayseg" role="group" aria-label={label}>
    {Array.from({ length: count }, (_, i) => <button type="button" key={i} aria-pressed={value === i} className={value === i ? 'on' : ''} onClick={() => onChange(i)}>Mức {i + 1}</button>)}
  </div>;
}

export function MethodStudy({ id, writable, approver, policy, open, hasNewer }: {
  id: string; writable: boolean; approver: boolean; policy: MethodPolicy; open: (id: string) => void; hasNewer: (study: MethodSummary) => boolean;
}) {
  const [detail, setDetail] = useState<MethodDetail | null>(null);
  const [tab, setTab] = useState<Tab>('plan');
  const [planDraft, setPlanDraft] = useState<MethodPlan | null>(null);
  const [runDraft, setRunDraft] = useState<MethodRun[] | null>(null);
  const [reason, setReason] = useState('');
  const [review, setReview] = useState(initialReview);
  const [effectiveDate, setEffectiveDate] = useState('');
  const [evidence, setEvidence] = useState('');
  const [init, setInit] = useState(true);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [level, setLevel] = useState(0);
  const [reasonAction, setReasonAction] = useState<ReasonAction | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewLevel, setPreviewLevel] = useState(0);
  const [importReason, setImportReason] = useState('');
  const [modalError, setModalError] = useState('');
  const [report, setReport] = useState<string | null>(null);
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [attachmentNote, setAttachmentNote] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const attachmentInput = useRef<HTMLInputElement>(null);
  const current = useRef<MethodDetail | null>(null);
  const mutation = useRef(false);
  const identity = useSettingsStore((state) => state.profile) ?? initialIdentity;

  const accept = useCallback((next: MethodDetail, navigate = false) => {
    current.current = next;
    setDetail(next);
    setPlanDraft(null);
    setRunDraft(null);
    setStale(false);
    setReason('');
    setReview(initialReview);
    if (navigate) setTab(defaultTab(next.study.status));
  }, []);

  const load = useCallback(async (reset: boolean) => {
    try {
      const next = await window.qcApi.getMethodStudy(id);
      if (reset) {
        if (next) accept(next, true);
        else setError('Hồ sơ không còn trong cơ sở dữ liệu.');
      } else if ((!next || next.study.row_version !== current.current?.study.row_version) && !mutation.current) {
        setStale(true);
      } else if (next && current.current && !mutation.current && JSON.stringify(next.form) !== JSON.stringify(current.current.form)) {
        // Đổi cấu hình biểu mẫu chỉ cập nhật phần đầu báo cáo, giữ các ô nháp đang nhập.
        current.current = { ...current.current, form: next.form };
        setDetail((previous) => previous ? { ...previous, form: next.form } : previous);
      }
    } catch {
      if (reset) setError('Không tải được hồ sơ. Vui lòng thử lại.');
    } finally {
      if (reset) setInit(false);
    }
  }, [id, accept]);
  useEffect(() => { void load(true); }, [load]);
  useStoreInvalidation(['method_studies', 'report_templates'], undefined, () => { if (!mutation.current) void load(false); });

  function editTab(next: Tab) {
    setTab(next);
    setError('');
  }
  const dirty = !!(planDraft || runDraft || review.rationale || review.action || review.nceRef || evidence);

  async function navigateAway() {
    if (busy) return;
    if (!dirty || await confirmDialog('Rời hồ sơ và bỏ thay đổi chưa lưu?')) open('');
  }

  async function reload() {
    if (busy) return;
    if (dirty && !(await confirmDialog('Tải lại hồ sơ và bỏ thay đổi chưa lưu?'))) return;
    setError('');
    await load(true);
  }

  async function save(command: Command, inModal = false) {
    if (mutation.current || stale || !current.current) return false;
    mutation.current = true;
    setBusy(true);
    const errorTarget = inModal ? setModalError : setError;
    errorTarget('');
    try {
      const result = await window.qcApi.saveMethodStudy({
        ...command, id, rowVersion: current.current.study.row_version,
      } as ExistingCommand);
      if (!result.ok) {
        errorTarget(result.error.message);
        if (result.error.code === 'stale') setStale(true);
        return false;
      }
      const advance = ['freeze', 'submit', 'return', 'sign', 'cancel'].includes(command.action);
      if (command.action === 'revise') open(result.data.study.id);
      else if (command.action === 'attach') {
        current.current = result.data;
        setDetail(result.data);
      } else accept(result.data, advance);
      setError('');
      const message = saveMessages[command.action];
      if (message) showToast(message);
      return true;
    } catch {
      errorTarget('Không lưu được hồ sơ. Vui lòng thử lại.');
      return false;
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  async function template() {
    if (!detail) return;
    setError('');
    try {
      const rows = Array.from({ length: EP15_RUNS }, (_, day) => detail.plan.levels.flatMap((material, index) =>
        Array.from({ length: EP15_REPS }, (_, col) => ['', day + 1, index + 1, material.sampleCode, col + 1, '', detail.study.unit, '', ''])))
        .flat();
      setError((await exportTableXlsx(EP15_SHEET, EP15_HEADERS, rows, detail.study.study_code + '-mau-v' + detail.study.revision + '.xlsx')) ?? '');
    } catch {
      setError('Không tải được mẫu Excel.');
    }
  }

  async function readWorkbook(file?: File) {
    if (!file || !detail || busy || runDraft) return;
    setError('');
    if (file.size > EP15_WORKBOOK_MAX || !/\.xlsx$/i.test(file.name)) {
      setError('Chọn mẫu .xlsx có dung lượng tối đa 256 KB.');
      return;
    }
    setBusy(true);
    try {
      const content = await fileBase64(file);
      const result = await window.qcApi.previewMethodWorkbook({ id, content });
      if (!result.ok) { setError(result.error.message); return; }
      setModalError('');
      setImportReason('');
      setPreviewLevel(0);
      setPreview({ name: file.name, content, ...result.data });
    } catch {
      setError('Không đọc được mẫu Excel.');
    } finally {
      setBusy(false);
    }
  }

  async function attachEvidence() {
    if (!attachment || busy || stale) return;
    if (attachment.size > EP15_EVIDENCE_MAX || !/\.pdf$/i.test(attachment.name)) {
      setModalError('Chọn tệp PDF dung lượng tối đa 512 KB.');
      return;
    }
    try {
      const content = await fileBase64(attachment);
      if (await save({ action: 'attach', name: attachment.name, content, reason: attachmentNote }, true)) setAttachmentOpen(false);
    } catch {
      setModalError('Không đọc được tệp PDF.');
    }
  }

  function downloadSource(eventId: string) {
    void (async () => {
      try {
        const result = await window.qcApi.getMethodEvidence({ id, eventId });
        if (!result.ok) { setError(result.error.message); return; }
        const bytes = Uint8Array.from(atob(result.data.content), (character) => character.charCodeAt(0));
        const type = /\.pdf$/i.test(result.data.name) ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        downloadBlob(new Blob([bytes], { type }), result.data.name);
      } catch {
        setError('Không tải được tệp nguồn.');
      }
    })();
  }

  function showReason(action: ReasonAction) {
    setModalError('');
    setActionNote('');
    setReasonAction(action);
  }

  const buttonsDisabled = stale || busy;
  if (init) return <p className="hint" role="status">Đang tải hồ sơ…</p>;
  if (!detail) return <MethodPanel title="Hồ sơ xác minh">
    <p className="method-error" role="alert">{error}</p><div className="method-toolbar">
      <button type="button" className="btn ghost" onClick={() => open('')}>Về danh sách</button>
      <button type="button" className="btn ghost" onClick={() => void reload()}>Tải lại</button>
    </div>
  </MethodPanel>;

  const { study, calculation, signed, release } = detail;
  const plan = planDraft ?? detail.plan;
  const runs = runDraft ?? detail.runs;
  const levelCount = runs[0]?.values.length ?? detail.plan.levels.length;
  const shownLevel = Math.min(level, levelCount - 1);
  const editPlan = writable && study.status === 'draft';
  const editRuns = writable && study.status === 'collecting';
  const signable = approver && study.status === 'review';
  const releaseable = approver && signed?.review.decision === 'pass' && !release && !hasNewer(study);
  const cancellable = writable && (study.status === 'draft' || study.status === 'collecting' || signable);
  const revisable = writable && (study.status === 'signed' || study.status === 'cancelled') && !hasNewer(study);
  const chosenReview = signed?.review ?? review;
  // Tiến trình chỉ phản ánh trạng thái hồ sơ đã lưu, không suy diễn từ ô nhập nháp.
  const completedSteps = study.status === 'signed' ? 4 : study.status === 'review' ? 3 : study.status === 'collecting' ? 1 : 0;
  const currentStep = study.status === 'draft' ? 0 : study.status === 'collecting' ? 1 : study.status === 'review' ? 3 : -1;
  const attachments = detail.events.filter((event) => event.source && /\.pdf$/i.test(event.source.name));
  const actionButtons = <div className="method-toolbar">
    {cancellable && <button type="button" className="btn ghost sm" disabled={buttonsDisabled} onClick={() => showReason('cancel')}>Huỷ hồ sơ</button>}
    {revisable && <button type="button" className="btn ghost sm" disabled={buttonsDisabled} onClick={() => showReason('revise')}>Tạo phiên bản mới</button>}
    {study.previous_id && <button type="button" className="btn ghost sm" disabled={busy} onClick={async () => {
      if (!dirty || await confirmDialog('Mở phiên bản trước và bỏ thay đổi chưa lưu?')) open(study.previous_id);
    }}>Phiên bản trước</button>}
  </div>;

  return <>
    <section className="method-study-header" aria-label="Thông tin và tiến trình hồ sơ">
      <div className="method-study-top">
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void navigateAway()}>‹ Hồ sơ EP15</button>
        <div className="method-study-identity">
          <div className="method-study-title">
            <h2>{study.test_name}</h2>
            <MethodStatusTag status={study.status} />
          </div>
          <div className="method-study-meta">
            <span>{study.instrument_name}{study.unit && ' · ' + study.unit}</span>
            <span>{study.study_code} · Phiên bản {study.revision}</span>
          </div>
        </div>
        <div className="method-study-actions">{actionButtons}</div>
      </div>
      <div className="method-tabs" role="group" aria-label="Hồ sơ xác minh">
        {tabs.map(([key, label], index) => <button type="button" key={key} aria-label={label} aria-pressed={tab === key}
          aria-current={currentStep === index ? 'step' : undefined}
          title={index < completedSteps ? stepCompleted[index] : stepDescriptions[index]}
          aria-description={index < completedSteps ? stepCompleted[index] : stepDescriptions[index]}
          className={'method-step' + (tab === key ? ' on' : '') + (index < completedSteps ? ' is-complete' : '')} onClick={() => editTab(key)}>
          <span className="method-step-index" aria-hidden="true">{index < completedSteps ? '✓' : index + 1}</span>
          <span>{label}</span>
        </button>)}
      </div>
    </section>
    {stale && <div className="method-error method-toolbar" role="status"><span>Hồ sơ đã thay đổi ở phiên khác.</span>
      <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void reload()}>Tải lại hồ sơ</button></div>}
    {error && <p className="method-error" role="alert">{error}</p>}

    {tab === 'plan' && <><MethodPlanForm plan={plan} unit={study.unit} disabled={!editPlan || buttonsDisabled}
      onChange={(next) => setPlanDraft(JSON.stringify(next) === JSON.stringify(detail.plan) ? null : next)}
      actions={editPlan && <div className="method-toolbar">
        <button type="button" className="btn ghost" disabled={buttonsDisabled || !planDraft} onClick={() => void save({ action: 'save-plan', plan })}>Lưu nháp</button>
        <button type="button" className="btn teal" disabled={buttonsDisabled || (policy.approvePlan && !approver)} title={policy.approvePlan && !approver ? 'Cần người có quyền duyệt theo SOP' : undefined} onClick={async () => {
          if (await confirmDialog('Chốt kế hoạch và các tiêu chí cho phiên bản này?', { confirmLabel: 'Chốt kế hoạch' })) void save({ action: 'freeze', plan });
        }}>Chốt kế hoạch</button>
      </div>} />
      <MethodPanel title="Tài liệu căn cứ" tools={(editPlan || editRuns) && <button type="button" className="btn ghost"
        disabled={buttonsDisabled} onClick={() => {
          setAttachment(null); setAttachmentNote(''); setModalError(''); setAttachmentOpen(true);
        }}>Thêm tệp PDF</button>}>
        {attachments.length ? <ol className="method-history">{attachments.map((event) => <li key={event.id}>
          <button type="button" className="btn ghost sm" onClick={() => downloadSource(event.id)}>{event.source!.name}</button>
          <p className="hint">{event.note}</p>
        </li>)}</ol> : <p className="hint">Chưa đính kèm SOP, IFU hoặc chứng chỉ vật liệu.</p>}
      </MethodPanel>
    </>}

    {tab === 'data' && <MethodPanel title="Số đo EP15" tools={editRuns && <div className="method-toolbar">
      <button type="button" className="btn ghost" disabled={busy} onClick={() => void template()}>Tải mẫu Excel</button>
      <button type="button" className="btn ghost" disabled={buttonsDisabled || !!runDraft} title={runDraft ? 'Lưu phiên đang sửa trước khi nhập Excel' : undefined} onClick={() => fileInput.current?.click()}>Chọn tệp Excel</button>
      <input type="file" ref={fileInput} accept=".xlsx" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        void readWorkbook(file);
      }} />
    </div>}>
      <div className="method-stack">
        <div className="method-toolbar">
          <LevelSwitch count={levelCount} value={shownLevel} onChange={setLevel} label="Mức vật liệu" />
          <span className="hint">{[detail.plan.levels[shownLevel]?.sampleCode, study.unit].filter(Boolean).join(' · ')}</span>
        </div>
        {study.status === 'draft' && <p className="hint">Chốt kế hoạch để nhập số đo.</p>}
        <MethodRunTable runs={runs} level={shownLevel} disabled={!editRuns || buttonsDisabled}
          onChange={(next) => setRunDraft(JSON.stringify(next) === JSON.stringify(detail.runs) ? null : next)} />
        {editRuns && <>
          <MethodText label="Lý do sửa dữ liệu hoặc giải trình khi gửi xem xét" value={reason} onChange={setReason} disabled={buttonsDisabled} multiline maxLength={1000} />
          <div className="method-toolbar method-end">
            <button type="button" className="btn ghost" disabled={buttonsDisabled || !runDraft} onClick={() => void save({ action: 'save-runs', runs, reason })}>Lưu số đo</button>
            <button type="button" className="btn teal" disabled={buttonsDisabled} onClick={() => void save({ action: 'submit', runs, reason })}>Gửi xem xét</button>
          </div>
        </>}
      </div>
    </MethodPanel>}

    {tab === 'result' && <>
      {runDraft && <p className="hint method-result-note">Kết quả dùng số đo đã lưu.</p>}
      <MethodResults detail={detail} />
    </>}

    {tab === 'review' && <>
      <MethodPanel title="Xem xét và phê duyệt" tools={<div className="method-toolbar">
        <button type="button" className="btn ghost" onClick={() => setReport(methodReportHtml(detail, identity, chosenReview))}>Xem báo cáo</button>
        {signed && <button type="button" className="btn ghost" onClick={() => void printReport(methodReportHtml(detail, identity, chosenReview))}>In / PDF</button>}
      </div>}>
        <div className="method-stack">
          {signed ? <div className="method-signature">
            <b>{methodDecision[signed.review.decision]}</b>
            <p className="hint">{signed.signer} · {methodTime(signed.signedAt)}</p>
            <p>{signed.review.rationale}</p>
            {signed.review.action && <p><b>Hướng xử lý</b> · {signed.review.action}</p>}
            {signed.review.nceRef && <p><b>Hồ sơ NCE</b> · {signed.review.nceRef}</p>}
          </div> : <>
            {study.status === 'review' && <p className="hint">Đánh giá theo tiêu chí đã chốt · {methodDecision[calculation.decision]}</p>}
            {signable ? <>
              <div className="method-fields method-review-fields">
                <label className="field"><span>Kết luận</span><select value={review.decision} disabled={buttonsDisabled} onChange={(event) => setReview({ ...review, decision: event.target.value as MethodReview['decision'] })}>
                  {Object.entries(methodDecision).map(([key, label]) => <option key={key} value={key} disabled={key === 'pass' && calculation.decision !== 'pass'}>{label}</option>)}
                </select></label>
                <MethodText label="Mã hồ sơ NCE (nếu có)" value={review.nceRef} disabled={buttonsDisabled} maxLength={120} onChange={(nceRef) => setReview({ ...review, nceRef })} />
                <MethodText label="Căn cứ kết luận" value={review.rationale} disabled={buttonsDisabled} maxLength={1000} multiline onChange={(rationale) => setReview({ ...review, rationale })} />
                <MethodText label="Hướng xử lý" value={review.action} disabled={buttonsDisabled} maxLength={1000} multiline onChange={(action) => setReview({ ...review, action })} />
              </div>
              <div className="method-toolbar method-end">
                <button type="button" className="btn ghost" disabled={buttonsDisabled} onClick={() => showReason('return')}>Trả về thực hiện</button>
                <button type="button" className="btn teal" disabled={buttonsDisabled} onClick={async () => {
                  if (await confirmDialog('Ký kết luận và lưu phiên bản báo cáo hiện tại?', { confirmLabel: 'Ký kết luận' })) void save({ action: 'sign', review });
                }}>Ký kết luận</button>
              </div>
            </> : <p className="hint">{study.status === 'review' ? 'Hồ sơ đang chờ người có quyền duyệt.' : 'Hồ sơ chưa có kết luận đã ký.'}</p>}
          </>}
        </div>
      </MethodPanel>
      {(releaseable || release) && <MethodPanel title="Đưa phương pháp vào sử dụng">
        {release ? <div className="method-stack">
          <p><b>Ngày áp dụng</b> · {methodDay(release.effectiveDate)} · {release.by}</p>
          <p>{release.evidence}</p>
        </div> : <div className="method-stack">
          <div className="method-fields method-review-fields">
            <DateField label="Ngày áp dụng" value={effectiveDate} onChange={setEffectiveDate} disabled={buttonsDisabled} />
            <MethodText label="Căn cứ đưa vào sử dụng" value={evidence} onChange={setEvidence} disabled={buttonsDisabled} multiline maxLength={1000} />
          </div>
          <div className="method-toolbar method-end"><button type="button" className="btn teal" disabled={buttonsDisabled} onClick={async () => {
            if (await save({ action: 'release', effectiveDate, evidence })) { setEvidence(''); setEffectiveDate(''); }
          }}>Ghi nhận ngày áp dụng</button></div>
        </div>}
      </MethodPanel>}
      <MethodPanel title="Lịch sử hồ sơ">
        <ol className="method-history">
          {[...detail.events].reverse().map((event) => <li key={event.id}>
            <div className="method-toolbar"><b>{event.kind}</b><span className="hint">{event.actor_name} · {methodTime(event.created_at)}</span></div>
            {event.note && <p>{event.note}</p>}
            {event.source && <button type="button" className="btn ghost sm" onClick={() => downloadSource(event.id)}>{event.source.name}</button>}
            {event.previous_runs && <details className="method-disclosure"><summary>Xem số đo trước khi thay đổi</summary>
              <div className="method-stack">{event.previous_runs[0]?.values.map((_, i) => <div key={i}><h3>Mức {i + 1}</h3><MethodRunTable runs={event.previous_runs!} level={i} disabled tight /></div>)}</div>
            </details>}
          </li>)}
        </ol>
      </MethodPanel>
    </>}

    {attachmentOpen && <Modal title="Thêm tài liệu căn cứ" onClose={() => setAttachmentOpen(false)} busy={busy} footer={<>
      <button type="button" className="btn ghost" disabled={busy} onClick={() => setAttachmentOpen(false)}>Đóng</button>
      <button type="button" className="btn teal" disabled={buttonsDisabled || !attachment || !attachmentNote.trim()} onClick={() => void attachEvidence()}>Lưu tệp</button>
    </>}>
      <div className="field">
        <label htmlFor="method-evidence-pick">Tệp PDF · tối đa 512 KB</label>
        <div className="file-pick">
          <button type="button" id="method-evidence-pick" className="btn ghost" disabled={buttonsDisabled} onClick={() => attachmentInput.current?.click()}>Chọn tệp</button>
          <span className="hint">{attachment?.name ?? 'Chưa chọn tệp'}</span>
        </div>
        <input ref={attachmentInput} type="file" accept=".pdf,application/pdf" hidden onChange={(event) => {
          setAttachment(event.currentTarget.files?.[0] ?? null);
          event.currentTarget.value = '';
        }} />
      </div>
      <MethodText label="Tên tài liệu · phiên bản" value={attachmentNote} onChange={setAttachmentNote} disabled={buttonsDisabled} />
      {modalError && <p className="method-error" role="alert">{modalError}</p>}
    </Modal>}
    {reasonAction && <Modal title={actions[reasonAction]} onClose={() => setReasonAction(null)} busy={busy} footer={<>
      <button type="button" className="btn ghost" disabled={busy} onClick={() => setReasonAction(null)}>Đóng</button>
      <button type="button" className={reasonAction === 'cancel' ? 'btn danger' : 'btn teal'} disabled={buttonsDisabled || !actionNote.trim()} onClick={async () => {
        if (await save({ action: reasonAction, reason: actionNote }, true)) setReasonAction(null);
      }}>{actions[reasonAction]}</button>
    </>}>
      <MethodText label="Lý do" value={actionNote} onChange={setActionNote} disabled={buttonsDisabled} multiline maxLength={1000} />
      {modalError && <p className="method-error" role="alert">{modalError}</p>}
    </Modal>}
    {preview && <Modal title="Xem trước dữ liệu Excel" size="xl" onClose={() => setPreview(null)} busy={busy} footer={<>
      <button type="button" className="btn ghost" disabled={busy} onClick={() => setPreview(null)}>Đóng</button>
      <button type="button" className="btn teal" disabled={buttonsDisabled || !(preview.added + preview.replaced) || (preview.replaced > 0 && !importReason.trim())} onClick={async () => {
        if (await save({ action: 'import', name: preview.name, content: preview.content, reason: importReason }, true)) setPreview(null);
      }}>Nhập dữ liệu</button>
    </>}>
      <div className="method-stack">
        <p>{preview.name} · Thêm {preview.added} phiên · Thay {preview.replaced} phiên</p>
        <div className="method-toolbar"><LevelSwitch count={preview.runs[0]?.values.length ?? 0} value={previewLevel} onChange={setPreviewLevel} label="Mức trong tệp Excel" /></div>
        <MethodRunTable runs={preview.runs} level={previewLevel} disabled tight />
        {preview.replaced > 0 && <MethodText label="Lý do thay phiên đã lưu" value={importReason} onChange={setImportReason} disabled={buttonsDisabled} multiline maxLength={1000} />}
        {modalError && <p className="method-error" role="alert">{modalError}</p>}
      </div>
    </Modal>}
    {report && <Modal title="Xem trước báo cáo EP15" size="xl" onClose={() => setReport(null)} guardUnsaved={false} footer={<>
      <button type="button" className="btn ghost" onClick={() => setReport(null)}>Đóng</button>
      <button type="button" className="btn teal" onClick={() => void printReport(report)}>In / PDF</button>
    </>}>
      <iframe title="Phiếu xác nhận giá trị sử dụng của phương pháp" className="method-report" sandbox="" srcDoc={report} />
    </Modal>}
  </>;

  async function printReport(html: string) {
    if (!current.current) return;
    try {
      const { study: row, signed: snapshot } = current.current;
      const errorMessage = await printHtmlToPdf(html, row.study_code + '-v' + row.revision + (snapshot ? '' : '-nhap') + '.pdf', { pageNumbers: true });
      if (errorMessage) showToast(errorMessage, 'rej');
    } catch {
      showToast('Không in được báo cáo EP15.', 'rej');
    }
  }
}
