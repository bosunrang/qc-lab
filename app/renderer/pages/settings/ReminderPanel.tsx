import { useEffect, useMemo, useState } from 'react';
import type { ReminderKind, ReminderOption } from '../../../shared/qc-api';
import { ALL_MINIMUM_ITEMS } from '../../../main/domain/inventory';
import { viDate } from '../../../main/domain/local-date';
import { DateField } from '../../components/DateField';
import { SearchSelect } from '../../components/SearchSelect';
import { showToast } from '../../state/toast-store';

function optionDetail(row: ReminderOption, defaultMinimum?: string) {
  if (row.kind === 'maintenance') return row.value ? viDate(row.value) : 'Chưa đặt';
  if (row.id === ALL_MINIMUM_ITEMS) return row.value || 'Chưa đặt';
  if (row.value) return row.value + ' ' + row.unit;
  return defaultMinimum ? 'Chung · ' + defaultMinimum + ' ' + row.unit : 'Chưa đặt';
}

export function ReminderPanel() {
  const [rows, setRows] = useState<ReminderOption[] | null>(null);
  const [kind, setKind] = useState<ReminderKind>('maintenance');
  const [id, setId] = useState('');
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const machine = kind === 'maintenance';
  const targetLabel = machine ? 'Máy xét nghiệm' : 'Mặt hàng';
  const selected = rows?.find(r => r.kind === kind && r.id === id);
  const value = draft ?? selected?.value ?? '';
  const common = !machine && id === ALL_MINIMUM_ITEMS;
  const defaultMinimum = rows?.find(r => r.kind === 'minimum' && r.id === ALL_MINIMUM_ITEMS)?.value;
  const options = useMemo(() => rows?.filter(r => r.kind === kind).map(r => ({
    value: r.id, label: r.name, detail: optionDetail(r, defaultMinimum),
  })) ?? [], [rows, kind, defaultMinimum]);

  function hint() {
    if (machine) return 'Nhắc trước 7 ngày. Khi có sự kiện bảo trì từ ngày hẹn, lời nhắc sẽ ẩn. Đặt ngày mới cho lần tiếp theo.';
    if (common) return 'Nhập số nguyên theo đơn vị của từng mặt hàng. Mốc chung áp dụng cho cả hàng mới, giữ nguyên các mốc riêng.';
    if (selected && defaultMinimum) {
      const amount = defaultMinimum + ' ' + selected.unit;
      return selected.value ? 'Bỏ mốc riêng để dùng mốc chung ' + amount + '.'
        : 'Đang dùng mốc chung ' + amount + '. Nhập số lượng để đặt mốc riêng.';
    }
    return 'Nhắc khi tổng tồn còn dùng được của tất cả các lô thấp hơn số lượng đã đặt.';
  }

  useEffect(() => {
    let active = true;
    void window.qcApi.getReminderOptions().then(list => {
      if (active) setRows(list);
    }).catch(() => { if (active) setError('Không tải được danh sách nhắc việc.'); });
    return () => { active = false; };
  }, [revision]);

  function choose(next: string) {
    setId(next); setDraft(undefined); setError('');
  }
  function selectKind(next: ReminderKind) {
    setKind(next);
    choose(next === 'minimum' ? ALL_MINIMUM_ITEMS : '');
  }

  function reload() {
    setRows(null);
    selectKind(kind);
    setRevision(n => n + 1);
  }

  async function save(next: string) {
    if (!rows || !selected || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.qcApi.saveReminderOption({data:{kind, id, value:next, expectedValue:selected.value}});
      if (!result.ok) return setError(result.error.message);
      setRows(rows.map(r => r === selected ? {...r, value:result.data} : r));
      setDraft(undefined);
      showToast(result.data ? 'Đã lưu mốc nhắc việc.' : 'Đã bỏ mốc nhắc việc.');
    } catch { setError('Không lưu được mốc nhắc việc.'); }
    finally { setBusy(false); }
  }
  return <section className="panel settings-reminder-panel" inert={busy}>
    <h2 className="panel-title">Nhắc việc trên Tổng quan</h2>
    <div className="settings-fields settings-reminder-fields">
      <div className="field">
        <label htmlFor="reminder-kind">Loại nhắc việc</label>
        <select id="reminder-kind" value={kind} disabled={!rows} onChange={e => selectKind(e.target.value as ReminderKind)}>
          <option value="maintenance">Bảo trì máy</option><option value="minimum">Tồn tối thiểu</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="reminder-target">{targetLabel}</label>
        <SearchSelect key={kind} id="reminder-target" value={id} disabled={!rows} subject={targetLabel.toLowerCase()} ariaLabel={targetLabel}
          placeholder={machine ? 'Tìm máy…' : 'Tìm mặt hàng…'} options={options} onChange={choose} clearOnEdit />
      </div>
      <div className="field settings-reminder-value">
        {machine ? <>
          <label htmlFor="reminder-date">Ngày bảo trì tiếp theo</label>
          <DateField key={id} id="reminder-date" value={value} disabled={!selected} onChange={setDraft} />
        </> : <>
          <label htmlFor="reminder-min">Tồn tối thiểu{selected?.unit && ' (' + selected.unit + ')'}</label>
          <input id="reminder-min" disabled={!selected} value={value} inputMode={common ? 'numeric' : 'decimal'}
            placeholder={selected && !common ? defaultMinimum : undefined} onChange={e => setDraft(e.target.value)} />
        </>}
      </div>
      <div className="hint settings-wide">{hint()}</div>
      {error && <div className="settings-wide" role="alert">{error} <button className="btn ghost sm" onClick={reload}>Tải lại</button></div>}
    </div>
    <div className="settings-panel-actions">
      <button className="btn ghost" disabled={!selected?.value} onClick={() => void save('')}>Bỏ mốc</button>
      <button className="btn teal" disabled={!selected || !value.trim() || selected.value === value} onClick={() => void save(value)}>Lưu mốc nhắc</button>
    </div>
  </section>;
}
