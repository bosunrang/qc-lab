// Hộp thoại lập hồ sơ NCE. Từ hàng chờ: nguồn là nội kiểm và chỉ gửi khoá lần
// chạy — main tự đọc xét nghiệm, mức, lô, luật và chụp snapshot. Từ nguồn
// khác: chọn nguồn, giai đoạn và (nếu có) xét nghiệm.
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BackButton } from '../../components/BackButton';
import { Modal } from '../../components/Modal';
import { useAsyncAction } from '../../components/AsyncButton';
import { DateField } from '../../components/DateField';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useNceStore } from '../../store/nce-store';
import { useManageStore } from '../../store/manage-store';
import { useAuthStore } from '../../store/auth-store';
import { defaultNceDueDate } from '../../../main/domain/nce/config';
import { vnDate } from '../../lib/format';
import { usePageDay } from '../../lib/useBusinessDay';
import { canUserAccessPage } from '../../lib/permissions';
import { withDeadline } from '../../lib/async-deadline';
import { sendClientError } from '../../lib/unhandled-errors';
import { useFormError } from '../../lib/useFormError';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { NCE_PHASE_LABEL, NCE_SOURCE_LABEL } from '../../../main/domain/nce/labels';
import type { EqaNceEvidence, NceConfigView, NceDossierView, NceQueueRowView, NceSource } from '../../../shared/qc-api';
import { nceRunLabel } from '../../../main/domain/nce/presentation';
import { AffectedTests, Field, OptionSelect, UserSelect } from './shared';
import { assertDossier } from './dossier-data';

export interface NceCreatePrefill { testId: string; testName: string; date: string; runId: string; summary: string; rejectedLevels: NceQueueRowView['rejected_levels'] }

const OTHER_SOURCES = Object.fromEntries(Object.entries(NCE_SOURCE_LABEL).filter(([key]) => key !== 'iqc'));
const CREATE_FIELDS = {
  'invalid-source': 'nceSource', 'missing-description': 'nceDescription', 'missing-correction': 'nceCorrection',
  'missing-hold': 'nceHold', 'invalid-detected': 'nceDetected', 'detected-before-run': 'nceDetected',
  'missing-owner': 'nceOwner', 'invalid-due-date': 'nceDue', 'due-before-detected': 'nceDue',
  'eqa-run-date': 'nceEqaRunDate', 'missing-scope': 'nceInstrument',
} as const;

function IncidentSummary({ run, evidence }: { run: NceCreatePrefill | null; evidence?: EqaNceEvidence }) {
  const machine = useManageStore(s => {
    if (!run) return '';
    const test = s.tests.find(t => t.id === run.testId);
    return s.instruments.find(item => item.id === test?.instrument_id)?.name;
  });
  if (evidence) {
    const { result, round } = evidence;
    return <div className="nce-create-summary">
      <div className="nce-create-line"><strong>{result.test_name}</strong><span className="tag none">Ngoại kiểm</span></div>
      <p className="nce-meta">{result.instrument_name} · {round.program_name} · {round.round}/{round.year} · Mẫu {result.sample || '—'}</p>
    </div>;
  }
  if (!run) return null;
  return <div className="nce-create-summary">
    <div className="nce-create-line"><strong>{run.testName}</strong><span className="tag rej">Bị loại</span></div>
    <p className="nce-meta">{machine && <>{machine} · </>}{nceRunLabel(run)}
      {run.rejectedLevels.map(item => <span key={item.point_id}> · Mức {item.level} · Lô {item.lot || '—'}
        {item.run_rejected_by?.length ? <> · Bổ sung do lần chạy bị loại ở mức {item.run_rejected_by.join(', ')}</>
          : item.rules.length > 0 && <> · Luật {item.rules.join(', ')}</>}</span>)}
    </p>
  </div>;
}

function describeEqa(e: EqaNceEvidence) {
  return `${e.result.test_name} · ${e.result.instrument_name} · ${e.round.round}/${e.round.year} · Mẫu ${e.result.sample || '—'} · z=${e.result.z_official}. ${e.reasons.join('; ')}.`;
}

export function CreateNceModal({ prefill, eqaPrefill: originalEvidence, onClose, onCreated }: { prefill: NceCreatePrefill | null; eqaPrefill?: EqaNceEvidence; onClose: () => void; onCreated: (dossier: NceDossierView) => void }) {
  const [eqaPrefill, setEqaPrefill] = useState(originalEvidence);
  const today = usePageDay();
  const { users, create, load } = useNceStore(useShallow((s) => ({ users: s.users, create: s.create, load: s.load })));
  const tests = useManageStore((s) => s.tests);
  const instruments = useManageStore(s => s.instruments);
  const [instrumentId, setInstrumentId] = useState('');
  const [affected, setAffected] = useState<string[]>([]);
  const me = useAuthStore((s) => s.user);
  const [source, setSource] = useState<NceSource>(eqaPrefill ? 'eqa' : prefill ? 'iqc' : 'instrument');
  const scoped = ['instrument', 'reagent', 'calibration'].includes(source);
  const [lotNo, setLotNo] = useState('');
  const [phase, setPhase] = useState<'pre' | 'exam' | 'post'>('exam');
  const [testId, setTestId] = useState(eqaPrefill?.result.test_id || prefill?.testId || '');
  const [description, setDescription] = useState(eqaPrefill ? describeEqa(eqaPrefill) : prefill ? prefill.summary : '');
  const [eqaRunDate, setEqaRunDate] = useState(eqaPrefill?.run_date || '');
  const [correction, setCorrection] = useState('');
  const [hold, setHold] = useState<'' | 'yes' | 'no'>('');
  const [pastDate, setPastDate] = useState('');
  const [retrospective, setRetrospective] = useState(false);
  const [ownerUserId, setOwnerUserId] = useState(users.some((u) => u.id === me?.id) ? me!.id : '');
  const [dueDate, setDueDate] = useState('');
  const [invalidDue, setInvalidDue] = useState(false);
  const canReadConfig = canUserAccessPage('settings', me);
  const [config, setConfig] = useState<NceConfigView | null>();
  useEffect(() => {
    // Cấu hình thuộc quyền Cài đặt. Người lập hồ sơ vẫn dùng hạn do máy chính tính khi lưu.
    if (!canReadConfig) return;
    let active = true;
    void withDeadline(() => window.qcApi.getNceConfig(), 30_000).then(data => {
      if (active) setConfig(data);
    }).catch(error => {
      if (!active) return;
      sendClientError(error);
      setConfig(null);
    });
    return () => { active = false; };
  }, [canReadConfig]);
  const scopeRequired = (source === 'reagent' || source === 'calibration') && hold === 'yes';
  const detectedAt = retrospective ? pastDate : today;
  // Chỉ kết quả ngoại kiểm liên kết mới được phân CAPA lúc lập. Để main
  // tính lại theo cấu hình khi lưu nếu người dùng chưa chọn hạn riêng.
  const suggestedDue = canReadConfig && config ? defaultNceDueDate(detectedAt, eqaPrefill ? 'capa' : '', config) : '';
  const [operationError, setOperationError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const formError = useFormError(CREATE_FIELDS);

  const { busy: saving, run: submit } = useAsyncAction(async () => {
    if (uncertain) return;
    if (invalidDue) { formError.rootRef.current?.querySelector<HTMLInputElement>('#nceDue')?.focus(); return; }
    if (!hold) { formError.handle({ code: 'missing-hold', message: 'Chọn có dừng/giữ kết quả liên quan hay không.' }); return; }
    formError.clear();
    setOperationError('');
    let created: NceDossierView;
    try {
      const result = await withDeadline(() => create({
        source, phase: source === 'iqc' ? 'exam' : phase,
        ...(scoped ? { instrumentId, testIds: affected, lotNo } : { testId: testId || undefined }),
        trigger: prefill ? { date: prefill.date, runId: prefill.runId } : undefined,
        ...(eqaPrefill ? { eqaResultId: eqaPrefill.result.id, expectedEqaFingerprint: eqaPrefill.fingerprint, eqaRunDate } : {}),
        description, correction, holdResults: hold === 'yes', detectedAt, ownerUserId, dueDate: dueDate || undefined,
      }), 30_000);
      if (!result.ok) {
        if (result.error.code === 'eqa-stale' && eqaPrefill) {
          try {
            const fresh = await withDeadline(() => window.qcApi.getEqaCorrectiveEvidence({ resultId: eqaPrefill.result.id, runDate: eqaRunDate }), 30_000);
            if (!fresh.reasons.length) { setOperationError('Kết quả này không còn tín hiệu cần điều tra. Kiểm tra lại hàng chờ.'); return; }
            if (await confirmDialog(`${describeEqa(fresh)}\n\nKiểm tra lại mô tả trước khi lập hồ sơ. Các nội dung đã nhập được giữ lại.`,
              { title: 'Căn cứ ngoại kiểm đã thay đổi', confirmLabel: 'Dùng căn cứ mới' })) {
              setDescription(previous => previous.replace(describeEqa(eqaPrefill), describeEqa(fresh)));
              setEqaPrefill(fresh);
              setOperationError(`Đã cập nhật căn cứ. ${fresh.reasons.join('. ')}. Kiểm tra lại mô tả rồi bấm Lập hồ sơ.`);
            }
          } catch (error) { setOperationError(error instanceof Error ? error.message : result.error.message); }
          return;
        }
        if (result.error.code === 'internal-error') throw new Error(result.error.message);
        if (formError.handle(result.error)) return;
        await errorDialog(result.error.message, { title: 'Chưa lập được hồ sơ' });
        return;
      }
      created = result.data;
      assertDossier(created);
    } catch (error) {
      sendClientError(error);
      setUncertain(true);
      setOperationError('Chưa xác nhận được hồ sơ đã được lập hay chưa. Về danh sách để đối chiếu trước khi lập lại; nội dung đang nhập vẫn được giữ trong biểu mẫu này.');
      // Đây là đọc để đối chiếu một lệnh chưa rõ kết quả, không tự gửi lại lệnh ghi.
      void load();
      return;
    }
    onCreated(created);
  });

  return (
    <Modal title={eqaPrefill ? 'Lập hồ sơ ngoại kiểm' : prefill ? 'Lập hồ sơ NCE' : 'Lập hồ sơ NCE từ nguồn khác'} size="lg" className="nce-create-modal" onClose={onClose} busy={saving}
      footer={requestClose => <>
        {uncertain
          ? <BackButton label="Về danh sách" disabled={saving} onBack={onClose} />
          : <button type="button" className="btn ghost" disabled={saving} onClick={requestClose}>Huỷ</button>}
        <button type="button" className="btn teal" disabled={saving || uncertain} onClick={() => void submit()}>{saving ? 'Đang lưu…' : 'Lập hồ sơ'}</button>
      </>}>
      <div className="nce-create" ref={formError.rootRef}>
        {operationError && <div className="alert rej" role="alert">{operationError}</div>}
        <FormErrorMessage rootRef={formError.rootRef} error={formError.error} id={formError.errorId} />
        {prefill || eqaPrefill ? <div className="nce-create-origin">
          <IncidentSummary run={prefill} evidence={eqaPrefill} />
          {eqaPrefill && <Field label="Ngày chạy mẫu ngoại kiểm" htmlFor="nceEqaRunDate" required>
            <DateField id="nceEqaRunDate" required value={eqaRunDate} onChange={(v) => { formError.clear(); setEqaRunDate(v); }} />
          </Field>}
        </div> : <div className="nce-create-columns">
          <Field label="Nguồn phát hiện" htmlFor="nceSource" required>
            <OptionSelect id="nceSource" required value={source} options={OTHER_SOURCES} onChange={(v) => { formError.clear(); setSource(v as NceSource); setAffected([]); setInstrumentId(''); setLotNo(''); setTestId(''); }} />
          </Field>
          <Field label="Giai đoạn quá trình" htmlFor="ncePhase" required>
            <OptionSelect id="ncePhase" required value={phase} options={NCE_PHASE_LABEL} onChange={(v) => setPhase(v as typeof phase)} />
          </Field>
          {scoped ? <Field label="Máy xét nghiệm" htmlFor="nceInstrument" required={scopeRequired}>
            <select id="nceInstrument" aria-required={scopeRequired} value={instrumentId} onChange={event => {
              setInstrumentId(event.target.value); setAffected([]); formError.clear();
            }}>
              <option value="">{source === 'instrument' ? 'Thiết bị khác' : '— Chọn máy —'}</option>
              {instruments.map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
            </select>
          </Field> : <Field label="Xét nghiệm liên quan (nếu có)" htmlFor="nceTest">
            <select id="nceTest" value={testId} onChange={(e) => setTestId(e.target.value)}>
              <option value="">— Không gắn xét nghiệm —</option>
              {tests.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>}
        </div>}
        {scoped && instrumentId && <AffectedTests tests={tests.filter(test => test.instrument_id === instrumentId)} selected={affected}
          onChange={ids => { formError.clear(); setAffected(ids); }}>
          {!affected.length && !scopeRequired && <p className="nce-note">Chỉ để trống nếu sự cố không ảnh hưởng phép đo.</p>}
        </AffectedTests>}
        {scoped && source !== 'instrument' && <Field label={source === 'reagent' ? 'Lô hoá chất' : 'Lô chất hiệu chuẩn'} htmlFor="nceLot">
          <input id="nceLot" maxLength={120} value={lotNo} onChange={e => setLotNo(e.target.value)} />
        </Field>}
        <Field label="Mô tả sự cố" htmlFor="nceDescription" required>
          <textarea id="nceDescription" aria-required="true" rows={2} value={description} onChange={(e) => { formError.clear(); setDescription(e.target.value); }}
            placeholder="Mô tả sự kiện và yêu cầu chưa được đáp ứng…" />
        </Field>
        <Field label="Xử lý tức thời đã thực hiện" htmlFor="nceCorrection" required>
          <textarea id="nceCorrection" aria-required="true" rows={2} value={correction} onChange={(e) => { formError.clear(); setCorrection(e.target.value); }}
            placeholder="Nhập nội dung xử lý thực tế…" />
        </Field>
        <div className="field" role="radiogroup" aria-required="true" aria-labelledby="nceHoldLabel">
          <label id="nceHoldLabel">Kiểm soát kết quả bệnh nhân<span className="req" aria-hidden="true"> *</span></label>
          <div className="nce-radio-row">
            <label><input type="radio" name="nceHold" checked={hold === 'yes'} onChange={() => { formError.clear(); setHold('yes'); }} /> Đã dừng/giữ kết quả</label>
            <label><input type="radio" name="nceHold" checked={hold === 'no'} onChange={() => { formError.clear(); setHold('no'); }} /> {prefill ? 'Chưa dừng/giữ' : 'Không cần'}</label>
          </div>
          {prefill && hold === 'no' && <p className="nce-create-warning" role="status">Vẫn có thể lập hồ sơ. Cần dừng/giữ kết quả liên quan trước khi cho hoạt động trở lại.</p>}
        </div>
        <section className="nce-create-management" aria-labelledby="nceManagementTitle">
          <div className="nce-create-line">
            <strong id="nceManagementTitle">Thông tin quản lý hồ sơ</strong>
            <label className="nce-check"><input type="checkbox" checked={retrospective} onChange={e => {
              formError.clear(); setRetrospective(e.target.checked); setPastDate('');
            }} /> Nhập hồi cứu</label>
          </div>
          {retrospective && <p className="nce-note">Nhập ngày phát hiện thực tế. Ngày lập hồ sơ được ghi khi lưu.</p>}
          <div className="nce-create-columns">
            <Field label="Ngày phát hiện" htmlFor="nceDetected" required>
              <DateField id="nceDetected" required disabled={!retrospective} value={detectedAt} onChange={value => { formError.clear(); setPastDate(value); }} />
            </Field>
            <Field label="Người phụ trách" htmlFor="nceOwner" required>
              <UserSelect id="nceOwner" required value={ownerUserId} users={users} onChange={(value) => { formError.clear(); setOwnerUserId(value); }} />
            </Field>
            <div className="field">
              <label htmlFor="nceDue">Hạn hoàn thành <span className="nce-note">{dueDate ? '(tự chọn)' : '(theo cấu hình)'}</span></label>
              <DateField id="nceDue" value={dueDate} suggestedValue={suggestedDue}
                onInvalidText={() => { setInvalidDue(true); formError.clear(); }}
                invalid={invalidDue} describedBy={invalidDue ? 'nceDueError' : undefined} onChange={value => { formError.clear(); setInvalidDue(false); setDueDate(value); }} />
              {invalidDue && <p className="field-error" id="nceDueError" role="alert">Nhập ngày hợp lệ hoặc xoá để dùng hạn mặc định.</p>}
              {(!canReadConfig || config === null) && !dueDate && !invalidDue && <span className="nce-note" role="status">
                {canReadConfig && 'Chưa tải được cấu hình. '}Hệ thống sẽ tính hạn khi lưu.
              </span>}
              {dueDate && !invalidDue && <span className="nce-note">Xoá ngày để dùng hạn mặc định</span>}
            </div>
          </div>
          {prefill && prefill.date < detectedAt && <p className="nce-create-warning" role="status">Lần QC xảy ra trước ngày phát hiện. Chỉ dùng QC từ {vnDate(detectedAt)} để xác minh.</p>}
        </section>
      </div>
    </Modal>
  );
}
