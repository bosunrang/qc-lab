// Hộp ghi và sửa một sự kiện máy. Dữ liệu do main kiểm
// (`domain/instrument-events.ts`), form chỉ chỉ ra ô sai theo mã lỗi.
import { useRef, useState } from 'react';
import { DateField } from '../../components/DateField';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { Modal } from '../../components/Modal';
import { SearchSelect } from '../../components/SearchSelect';
import { TestChecklist } from '../../components/TestChecklist';
import { useReagentLots } from '../../lib/useReagentLots';
import { lotBadge } from '../../view-models/lot-comparison';
import { vnDate } from '../../lib/format';
import { useAsyncAction } from '../../components/AsyncButton';
import { formError, formErrorFrom, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';
import { reportFormError } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { useAuthStore } from '../../store/auth-store';
import { useManageStore } from '../../store/manage-store';
import { reagentZonePending } from '../../../main/domain/reagent-validation';
import { afterRunText, INSTRUMENT_EVENT_KINDS, INSTRUMENT_EVENT_LABEL, MAX_AFTER_RUN } from '../../../main/domain/instrument-events';
import type { InstrumentEventKind, InstrumentEventRow } from '../../../shared/qc-api';
import { FieldRow, RequiredMark } from '../manage/shared';

const FIELD_ERRORS: FieldErrorMap = {
  'missing-instrument': 'instrumentId', 'invalid-kind': 'kind', 'invalid-date': 'date', 'future-date': 'date', 'period-locked': 'date', 'invalid-after-run': 'afterRun',
  'invalid-tests': 'testIds', 'missing-lot': 'lotNew', 'same-lot': 'lotNew', 'missing-note': 'note', 'note-too-long': 'note', 'missing-performer': 'performedBy',
};
type Scope = 'machine' | 'tests';
// Hiệu chuẩn và lô hoá chất thuộc từng xét nghiệm; bảo trì, sửa chữa thường chạm cả máy.
const defaultScope = (kind: InstrumentEventKind): Scope => kind === 'calibration' || kind === 'reagent_lot' ? 'tests' : 'machine';

export function InstrumentEventModal({ event, machineId, today, onClose, initialLot, expectedRecord }: {
  event: InstrumentEventRow | null; machineId: string; today: string; onClose: () => void;
  initialLot: string; expectedRecord: string;
}) {
  const instruments = useManageStore((s) => s.instruments);
  const tests = useManageStore((s) => s.tests);
  const user = useAuthStore((s) => s.user);
  const [kind, setKind] = useState<InstrumentEventKind>(event?.kind ?? (initialLot ? 'reagent_lot' : 'calibration'));
  const lockedLot = !!event?.inventory_lot_id;
  const [lotId, setLotId] = useState(event?.inventory_lot_id || initialLot);
  const [recordId, setRecordId] = useState(expectedRecord);
  const stock = useReagentLots(kind === 'reagent_lot' && !lockedLot ? 'event' : null);
  const lot = stock.data?.lots.find(item => item.value === lotId);
  const comparison = stock.data?.byLot.get(lotId);
  const linked = kind === 'reagent_lot' && !!lotId;
  const changedRecord = (comparison?.id ?? '') !== recordId;
  const canExempt = !comparison && user?.role === 'admin' && !changedRecord;
  const linkProblem = !linked || lockedLot ? '' : !lot ? 'Chọn lại lô trong kho.'
    : changedRecord ? 'Hồ sơ mới nhất đã thay đổi. Hãy mở lại từ So sánh hoá chất.'
    : canExempt ? '' : comparison?.review?.state !== 'closed' || !comparison.result?.passScreen ? 'Cần hồ sơ so sánh đã chốt và đạt sàng lọc.'
    : reagentZonePending(comparison) ? 'Quản trị viên cần xem xét Bias theo vùng nồng độ trong hồ sơ so sánh trước.'
    : comparison.scope.length ? '' : 'Hồ sơ so sánh chưa ghi xét nghiệm áp dụng. Hãy lập hồ sơ mới.';
  // Hồ sơ so sánh giới hạn máy và xét nghiệm được chọn; main kiểm lại khi ghi.
  const covered = linked && !lockedLot && comparison?.scope.length ? comparison.scope : null;
  const machines = instruments.filter((item) => covered ? covered.some(test => test.instrument_id === item.id)
    : lockedLot ? item.id === event.instrument_id : item.active === 1 || item.id === event?.instrument_id);
  const [chosenMachine, setInstrumentId] = useState(event?.instrument_id ?? machineId);
  const instrumentId = (machines.find((item) => item.id === chosenMachine) ?? machines[0])?.id ?? '';
  const [date, setDate] = useState(event?.event_date ?? today);
  // `null`: người dùng chưa chọn phạm vi, lấy theo loại sự kiện.
  const [chosenScope, setChosenScope] = useState<Scope | null>(event ? event.tests.length ? 'tests' : 'machine' : null);
  // Căn cứ đã gắn không cho mở rộng từ một số xét nghiệm thành toàn máy.
  const testsOnly = !!covered || (lockedLot && event.tests.length > 0);
  const scope = testsOnly ? 'tests' : chosenScope ?? defaultScope(kind);
  const [testIds, setTestIds] = useState<ReadonlySet<string>>(() => new Set(event?.tests.map((test) => test.id)));
  const [err, setErr] = useState<FormError | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorId = useInvalidField(formRef, err);

  // Xét nghiệm đã ghi mà nay không còn trên máy vẫn hiện để giữ đúng phạm vi cũ.
  const options = lockedLot && testsOnly ? [...event.tests]
    : tests.filter((test) => test.instrument_id === instrumentId && (!covered || covered.some(item => item.id === test.id))).map(({ id, name }) => ({ id, name }));
  if (event?.instrument_id === instrumentId && !covered) {
    const currentIds = new Set(options.map(test => test.id));
    options.push(...event.tests.filter(test => !currentIds.has(test.id)));
  }
  const selected = options.filter(test => testIds.has(test.id)).map(test => test.id);

  async function submit(form: HTMLFormElement) {
    if (linkProblem) { setErr(formError(linkProblem, 'lotNew')); return; }
    if (scope === 'tests' && !selected.length) { setErr(formError('Chọn ít nhất một xét nghiệm.', 'testIds')); return; }
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '');
    const result = await window.qcApi.saveInstrumentEvent({
      ...(event && { id: event.id, expectedVersion: event.row_version }),
      data: {
        instrumentId, kind, date, afterRun: Number(text('afterRun')), testIds: scope === 'tests' ? selected : [],
        lotOld: text('lotOld'), lotNew: text('lotNew'), note: text('note'), performedBy: text('performedBy'),
        ...(linked && !lockedLot && { inventoryLotId: lotId, comparisonId: comparison?.id, exemptionReason: text('exemptionReason') }),
      },
    });
    if (!result.ok) { await reportFormError(formErrorFrom(result.error, FIELD_ERRORS), setErr); return; }
    showToast(event ? 'Đã lưu sự kiện máy.' : 'Đã ghi sự kiện máy.');
    onClose();
  }
  const saving = useAsyncAction(submit);

  return (
    <Modal busy={saving.busy} title={event ? 'Sửa sự kiện máy' : 'Ghi sự kiện máy'} placement="right" className="event-drawer" onClose={onClose}
      footer={<><button type="button" className="btn ghost" onClick={onClose}>Huỷ</button><button className="btn teal" type="submit" form="instrument-event-form" disabled={saving.busy}>{saving.busy ? 'Đang lưu…' : event ? 'Lưu thay đổi' : 'Ghi sự kiện'}</button></>}>
      <form id="instrument-event-form" ref={formRef} onSubmit={(e) => { e.preventDefault(); void saving.run(e.currentTarget); }}>
        <FormErrorMessage rootRef={formRef} error={err} id={errorId} />
        <FieldRow>
          <div className="field"><label htmlFor="event-kind">Loại sự kiện<RequiredMark /></label>
            <select id="event-kind" name="kind" autoFocus disabled={lockedLot} value={kind} onChange={(e) => setKind(e.target.value as InstrumentEventKind)}>
              {INSTRUMENT_EVENT_KINDS.map((item) => <option key={item} value={item}>{INSTRUMENT_EVENT_LABEL[item]}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="event-instrument">Máy xét nghiệm<RequiredMark /></label>
            <select id="event-instrument" name="instrumentId" value={instrumentId} onChange={(e) => { setInstrumentId(e.target.value); setTestIds(new Set()); }}>
              {!machines.length && <option value="">Chưa có máy xét nghiệm</option>}
              {machines.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
        </FieldRow>
        <FieldRow>
          <DateField id="event-date" name="date" label="Ngày xảy ra" required value={date} onChange={setDate} />
          <div className="field"><label htmlFor="event-after-run">Thời điểm trong ngày</label>
            <select id="event-after-run" name="afterRun" defaultValue={event?.after_run ?? 0}>
              {Array.from({ length: MAX_AFTER_RUN + 1 }, (_, index) => <option key={index} value={index}>{afterRunText(index)}</option>)}
            </select>
          </div>
        </FieldRow>
        {kind === 'reagent_lot' && <>
          {stock.enabled && <div className="field">
            <label htmlFor="event-stock">Lô mới từ kho</label>
            <SearchSelect id="event-stock" ariaLabel="Lô mới từ kho" placeholder="Tìm mặt hàng, mã hàng, số lô…" subject="lô"
              options={stock.data?.lots ?? []} value={lotId} disabled={!stock.data} clearOnEdit onChange={id => {
                setLotId(id);
                setRecordId(stock.data?.byLot.get(id)?.id ?? '');
                setErr(null);
              }} />
            {!lotId && <div className="hint">Chỉ nhập tay bên dưới khi ghi sự kiện ngoài kho. Số lô nhập tay không liên kết hồ sơ.</div>}
            {stock.error && <span role="alert">{stock.error} <button type="button" className="btn ghost sm" onClick={stock.retry}>Thử lại</button></span>}
            {lot && <div className="hint" role="status">{lotBadge(comparison).label}
              {comparison && ' · ' + comparison.reagent + ' · ' + vnDate(comparison.date, 'Chưa có ngày')}
            </div>}
            {stock.data && linkProblem && <div className="field-error">{linkProblem}</div>}
          </div>}
          {lot && canExempt && <div className="field">
            <label htmlFor="event-exemption">Lý do SOP không yêu cầu so sánh<RequiredMark /></label>
            <input key={lotId} id="event-exemption" name="exemptionReason" minLength={5} maxLength={500} required placeholder="Ghi căn cứ nếu được miễn so sánh" />
          </div>}
          <FieldRow>
            <div className="field"><label htmlFor="event-lot-old">Lô hoá chất cũ</label>
              <input key={lotId + (comparison?.id ?? '')} id="event-lot-old" name="lotOld" readOnly={lockedLot || !!comparison}
                defaultValue={comparison?.lot_old ?? event?.lot_old ?? ''} /></div>
            <div className="field"><label htmlFor="event-lot-new">Lô hoá chất mới<RequiredMark /></label>
              <input key={lot?.value ?? ''} id="event-lot-new" name="lotNew" aria-required="true" readOnly={linked}
                defaultValue={lot?.code ?? (event?.kind === kind ? event.lot_new : '')} /></div>
          </FieldRow>
        </>}
        {kind === 'calibration' && <div className="field"><label htmlFor="event-calibrator">Lô calibrator</label><input id="event-calibrator" name="lotNew" defaultValue={event?.kind === kind ? event.lot_new : ''} /></div>}
        <div className="field"><label htmlFor="event-note">Nội dung{(kind === 'maintenance' || kind === 'repair') && <RequiredMark />}</label>
          <textarea id="event-note" name="note" rows={2} defaultValue={event?.note ?? ''} /></div>
        <FieldRow>
          <div className="field"><label htmlFor="event-performer">Người thực hiện<RequiredMark /></label>
            <input id="event-performer" name="performedBy" aria-required="true" defaultValue={event?.performed_by ?? (user?.name || user?.username || '')} /></div>
          <div className="field"><label htmlFor="event-scope">Phạm vi ảnh hưởng</label>
            <select id="event-scope" value={scope} disabled={testsOnly} onChange={(e) => setChosenScope(e.target.value as Scope)}>
              <option value="machine">Toàn máy</option><option value="tests">Một số xét nghiệm</option>
            </select>
          </div>
        </FieldRow>
        {scope === 'tests' && <TestChecklist key={instrumentId} id="event-tests" title={<>Xét nghiệm chịu ảnh hưởng<RequiredMark /></>}
          options={options} selected={testIds} onChange={setTestIds} empty="Máy chưa có xét nghiệm." />}
      </form>
    </Modal>
  );
}
