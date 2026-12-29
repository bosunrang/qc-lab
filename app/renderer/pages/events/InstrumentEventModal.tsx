// Hộp ghi và sửa một sự kiện máy. Dữ liệu do main kiểm
// (`domain/instrument-events.ts`), form chỉ chỉ ra ô sai theo mã lỗi.
import { useRef, useState } from 'react';
import { DateField } from '../../components/DateField';
import { EmptyState } from '../../components/EmptyState';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { Modal } from '../../components/Modal';
import { useAsyncAction } from '../../components/AsyncButton';
import { formError, formErrorFrom, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';
import { normalizeSearch } from '../../lib/useTestSelection';
import { reportFormError } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { useAuthStore } from '../../store/auth-store';
import { useManageStore } from '../../store/manage-store';
import { afterRunText, INSTRUMENT_EVENT_KINDS, INSTRUMENT_EVENT_LABEL, MAX_AFTER_RUN } from '../../../main/domain/instrument-events';
import type { InstrumentEventKind, InstrumentEventRow } from '../../../shared/qc-api';
import { FieldRow, RequiredMark } from '../manage/shared';

const FIELD_ERRORS: FieldErrorMap = {
  'missing-instrument': 'instrumentId', 'invalid-kind': 'kind', 'invalid-date': 'date', 'future-date': 'date', 'period-locked': 'date', 'invalid-after-run': 'afterRun',
  'invalid-tests': 'testIds', 'missing-lot': 'lotNew', 'same-lot': 'lotNew', 'missing-note': 'note', 'missing-performer': 'performedBy',
};
type Scope = 'machine' | 'tests';
// Hiệu chuẩn và lô hoá chất thuộc từng xét nghiệm; bảo trì, sửa chữa thường chạm cả máy.
const defaultScope = (kind: InstrumentEventKind): Scope => kind === 'calibration' || kind === 'reagent_lot' ? 'tests' : 'machine';

export function InstrumentEventModal({ event, machineId, today, onClose }: { event: InstrumentEventRow | null; machineId: string; today: string; onClose: () => void }) {
  const instruments = useManageStore((s) => s.instruments);
  const tests = useManageStore((s) => s.tests);
  const user = useAuthStore((s) => s.user);
  const machines = instruments.filter((item) => item.active === 1 || item.id === event?.instrument_id);
  const [instrumentId, setInstrumentId] = useState(event?.instrument_id ?? (machines.find((item) => item.id === machineId) ?? machines[0])?.id ?? '');
  const [kind, setKind] = useState<InstrumentEventKind>(event?.kind ?? 'calibration');
  const [date, setDate] = useState(event?.event_date ?? today);
  // `null`: người dùng chưa chọn phạm vi, lấy theo loại sự kiện.
  const [chosenScope, setChosenScope] = useState<Scope | null>(event ? event.tests.length ? 'tests' : 'machine' : null);
  const scope = chosenScope ?? defaultScope(kind);
  const [testIds, setTestIds] = useState<ReadonlySet<string>>(() => new Set(event?.tests.map((test) => test.id)));
  const [query, setQuery] = useState('');
  const [err, setErr] = useState<FormError | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorId = useInvalidField(formRef, err);

  // Xét nghiệm đã ghi mà nay không còn trên máy vẫn hiện để giữ đúng phạm vi cũ.
  const options = tests.filter((test) => test.instrument_id === instrumentId).map(({ id, name }) => ({ id, name }));
  if (event?.instrument_id === instrumentId) {
    const currentIds = new Set(options.map(test => test.id));
    options.push(...event.tests.filter(test => !currentIds.has(test.id)));
  }
  const searchable = options.length > 10;
  const needle = searchable ? normalizeSearch(query) : '';
  const visible = needle ? options.filter(test => normalizeSearch(test.name).includes(needle)) : options;
  const selected = options.filter(test => testIds.has(test.id)).map(test => test.id);
  const checkedCount = needle ? visible.filter(test => testIds.has(test.id)).length : selected.length;
  const partial = checkedCount > 0 && checkedCount < visible.length;

  // Chỉ thay đổi các dòng đang hiển thị, giữ lựa chọn ngoài kết quả tìm kiếm.
  function checkTests(items: typeof options, checked: boolean) {
    setTestIds(previous => {
      const next = new Set(previous);
      for (const { id } of items) {
        if (checked) next.add(id); else next.delete(id);
      }
      return next;
    });
  }

  async function submit(form: HTMLFormElement) {
    if (scope === 'tests' && !selected.length) { setErr(formError('Chọn ít nhất một xét nghiệm.', 'testIds')); return; }
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '');
    const result = await window.qcApi.saveInstrumentEvent({
      ...(event && { id: event.id, expectedVersion: event.row_version }),
      data: {
        instrumentId, kind, date, afterRun: Number(text('afterRun')), testIds: scope === 'tests' ? selected : [],
        lotOld: text('lotOld'), lotNew: text('lotNew'), note: text('note'), performedBy: text('performedBy'),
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
            <select id="event-kind" name="kind" autoFocus value={kind} onChange={(e) => setKind(e.target.value as InstrumentEventKind)}>
              {INSTRUMENT_EVENT_KINDS.map((item) => <option key={item} value={item}>{INSTRUMENT_EVENT_LABEL[item]}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="event-instrument">Máy xét nghiệm<RequiredMark /></label>
            <select id="event-instrument" name="instrumentId" value={instrumentId} onChange={(e) => { setInstrumentId(e.target.value); setTestIds(new Set()); setQuery(''); }}>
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
        {kind === 'reagent_lot' && <FieldRow>
          <div className="field"><label htmlFor="event-lot-old">Lô hoá chất cũ</label><input id="event-lot-old" name="lotOld" defaultValue={event?.lot_old ?? ''} /></div>
          <div className="field"><label htmlFor="event-lot-new">Lô hoá chất mới<RequiredMark /></label><input id="event-lot-new" name="lotNew" aria-required="true" defaultValue={event?.kind === kind ? event.lot_new : ''} /></div>
        </FieldRow>}
        {kind === 'calibration' && <div className="field"><label htmlFor="event-calibrator">Lô calibrator</label><input id="event-calibrator" name="lotNew" defaultValue={event?.kind === kind ? event.lot_new : ''} /></div>}
        <div className="field"><label htmlFor="event-note">Nội dung{(kind === 'maintenance' || kind === 'repair') && <RequiredMark />}</label>
          <textarea id="event-note" name="note" rows={2} defaultValue={event?.note ?? ''} /></div>
        <FieldRow>
          <div className="field"><label htmlFor="event-performer">Người thực hiện<RequiredMark /></label>
            <input id="event-performer" name="performedBy" aria-required="true" defaultValue={event?.performed_by ?? (user?.name || user?.username || '')} /></div>
          <div className="field"><label htmlFor="event-scope">Phạm vi ảnh hưởng</label>
            <select id="event-scope" value={scope} onChange={(e) => setChosenScope(e.target.value as Scope)}>
              <option value="machine">Toàn máy</option><option value="tests">Một số xét nghiệm</option>
            </select>
          </div>
        </FieldRow>
        {scope === 'tests' && <div role="group" aria-labelledby="event-tests-title" data-field="testIds" tabIndex={-1} className="event-tests">
          <div className="event-tests-heading">
            <h4 id="event-tests-title">Xét nghiệm chịu ảnh hưởng<RequiredMark /></h4>
            <span role="status">Đã chọn <b>{selected.length}</b>/{options.length}</span>
            <label>
              <input type="checkbox" ref={input => { if (input) input.indeterminate = partial; }}
                disabled={!visible.length} checked={visible.length > 0 && checkedCount === visible.length}
                onChange={e => checkTests(visible, e.target.checked)} />
              {needle ? 'Chọn kết quả' : 'Chọn tất cả'}
            </label>
          </div>
          {searchable && <input type="search" aria-label="Tìm xét nghiệm" placeholder="Tìm xét nghiệm…" value={query}
            onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />}
          {!visible.length ? <EmptyState size="compact">{options.length ? 'Không tìm thấy xét nghiệm phù hợp.' : 'Máy chưa có xét nghiệm.'}</EmptyState>
          : <div className="event-tests-list">{visible.map(test => <label key={test.id}>
            <input type="checkbox" checked={testIds.has(test.id)} onChange={e => checkTests([test], e.target.checked)} />
            <span>{test.name}</span>
          </label>)}</div>}
        </div>}
      </form>
    </Modal>
  );
}
