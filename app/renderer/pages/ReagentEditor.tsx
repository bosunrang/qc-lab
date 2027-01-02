import { useEffect, useMemo, useRef, useState } from 'react';
import { normalizeTeaKey, teaReferenceRows } from '../lib/tea-reference-rows';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { SearchSelect, SuggestionField } from '../components/SearchSelect';
import { confirmScopeChange, ReagentScopeField, ReagentScopePicker, useTestChoices } from './ReagentScopePicker';
import { ReagentLotReview, reviewKey, type OpenComparison } from './ReagentLotReview';
import { matchingComparisons } from '../lib/reagent-view';
import { confirmDialog } from '../state/dialog-store';
import { useReagentLots } from '../lib/useReagentLots';
import { useReagentStore } from '../store/reagent-store';
import { filterSearchOptions, normalizeSearchText } from '../lib/search-options';
import { reagentLotIssue } from '../../main/domain/reagent-validation';
import type { ReagentComparisonView, ReagentDetails } from '../../shared/qc-api';
import { useCatalog } from '../lib/useCatalog';
import { FIELD_EDIT_EVENT } from '../lib/modal-close';
import { vnDate } from '../lib/format';
import { useManageStore } from '../store/manage-store';
import { useAuthStore } from '../store/auth-store';
import { DateField } from '../components/DateField';
import { Modal } from '../components/Modal';
import { useAsyncAction } from '../components/AsyncButton';
import { DecimalInput } from '../components/DecimalInput';

function useOperatorNames() {
  const [names, setNames] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision(n => n + 1);
  useStoreInvalidation(['users'], undefined, reload);
  useEffect(() => {
    let active = true;
    window.qcApi.listReagentOperators().then(result => {
      if (active) { setNames(result); setFailed(false); }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [revision]);
  return { names, failed, reload };
}

export type ReagentEditorMode = 'new' | 'edit' | 'copy';

export function ReagentEditor({ mode, source, today, onClose, onSave, onRemove, initialLot, reviewedKey, onOpen }: {
  initialLot?: string;
  reviewedKey?: string;
  onOpen: OpenComparison;
  mode: ReagentEditorMode;
  source?: ReagentComparisonView;
  today: string;
  onClose: () => void;
  onSave: (details: ReagentDetails) => Promise<void>;
  onRemove?: () => Promise<void>;
}) {
  const editing = mode === 'edit';
  const stock = useReagentLots('comparison');
  const lockedLot = editing && !!source?.inventory_lot_id;
  const [lotId, setLotId] = useState((editing && source?.inventory_lot_id) || initialLot || '');
  const lots = stock.data?.lots ?? [];
  const stockLot = lots.find(item => item.value === lotId);
  const user = useAuthStore(s => s.user);
  const [draft, setDraft] = useState(() => ({
    reagent: source?.reagent ?? '', unit: source?.unit ?? '',
    lotOld: (editing ? source?.lot_old : source?.lot_new) ?? '', lotNew: editing ? source?.lot_new ?? '' : '',
    operator: (editing ? source?.operator : user?.name) ?? '', date: editing ? source?.date ?? '' : today,
    sampleType: source?.sample_type ?? 'Mẫu bệnh nhân',
    biasTarget: String(source?.bias_target ?? 6), alpha: String(source?.alpha ?? 0.05),
  }));
  const operators = useOperatorNames();
  const records = useReagentStore(s => s.comparisons);
  const [acknowledged, setAcknowledged] = useState(reviewedKey);
  const [reviewing, setReviewing] = useState(!!initialLot && !reviewedKey);
  const matches = useMemo(() => editing ? [] : matchingComparisons(records, stockLot?.code ?? draft.lotNew,
    lotId, draft.reagent), [records, editing, stockLot, draft.lotNew, lotId, draft.reagent]);
  const showReview = reviewing && matches.length > 0 && (!lotId || !!stockLot);
  const changed = useRef(false);
  const previous = useReagentStore(s => s.comparisons.find(row => row.review?.state === 'closed'
    && row.reagent === draft.reagent && row.unit === draft.unit && row.bias_target != null));
  // "Dùng lại" lấy cả phạm vi của hồ sơ trước, như tên hoá chất và ngưỡng.
  const [testIds, setTestIds] = useState<ReadonlySet<string>>(() => new Set(source?.scope.map(item => item.id)));
  const [pickingTests, setPickingTests] = useState(false);
  const catalog = useCatalog(['teaRefs', 'tests', 'instruments']);
  const testChoices = useTestChoices(editing ? source : undefined);
  const refs = useManageStore(s => s.teaRefs);
  const options = useMemo(() => {
    const choices = teaReferenceRows(refs).map(row => {
      const abbr = ('abbr' in row ? row.abbr : row.abbreviation) || '';
      const label = 'abbr' in row && abbr && normalizeTeaKey(abbr) !== normalizeTeaKey(row.name) ? `${row.name} (${abbr})` : row.name;
      return { value: row.id, label, detail: row.unit, keywords: [abbr, row.section, row.unit].join(' '), abbr };
    });
    // Giữ nguyên tên cũ khi sửa hoặc dùng lại hồ sơ ngoài danh mục hiện tại.
    if (source?.reagent && !choices.some(c => c.label === source.reagent)) {
      choices.unshift({ value: 'saved', label: source.reagent, detail: source.unit, keywords: source.reagent, abbr: '' });
    }
    return choices;
  }, [refs, source]);
  // Ưu tiên mã trùng hoàn toàn để Enter khi gõ GLU chọn Glucose, không chọn Gamma-glutamyl transferase.
  const filterTea = useMemo(() => {
    const codes = new Map(options.map(item => [item.value, normalizeSearchText(item.abbr)]));
    const filter: typeof filterSearchOptions = (items, query) => {
      const key = normalizeSearchText(query);
      const matches = filterSearchOptions(items, query);
      if (!key) return matches;
      const rank = (item: typeof matches[number]) => codes.get(item.value) === key ? 0
        : normalizeSearchText(item.label).startsWith(key) ? 1 : 2;
      return matches.sort((a, b) => rank(a) - rank(b));
    };
    return filter;
  }, [options]);
  const selected = options.find(c => c.label === draft.reagent && c.detail === draft.unit)
    ?? options.find(c => c.label === draft.reagent);
  const savedOperator = editing && source?.operator && !operators.names.includes(source.operator) ? source.operator : '';
  const operatorNames = savedOperator ? [savedOperator, ...operators.names] : operators.names;

  const [error, setError] = useState('');
  const [invalidDate, setInvalidDate] = useState(false);
  const editor = useRef<HTMLDivElement>(null);
  const criteria = useRef<HTMLDetailsElement>(null);
  const change = (values: Partial<typeof draft>, pickingLot = false) => {
    if (values.date !== undefined) {
      setInvalidDate(false);
      if (values.date === draft.date) return;
    }
    if (!pickingLot) changed.current = true;
    setError('');
    setDraft(previous => ({ ...previous, ...values }));
    editor.current?.dispatchEvent(new Event(FIELD_EDIT_EVENT, { bubbles: true }));
  };
  const { busy, run } = useAsyncAction(async (remove = false) => {
    try {
      if (remove) return await onRemove?.();
      if (!selected) return setError('Chọn hoá chất trong bảng TEa tham chiếu.');
      if (invalidDate) return setError('Kiểm tra lại ngày thực hiện.');
      if (lotId && !stockLot && !lockedLot) return setError('Chọn lại lô mới trong kho.');
      const lotNew = stockLot?.code ?? draft.lotNew;
      if (draft.lotOld.trim() && lotNew.trim()) {
        const issue = reagentLotIssue(draft.lotOld, lotNew);
        if (issue) return setError(issue);
      }
      const biasTarget = Number(draft.biasTarget), alpha = Number(draft.alpha);
      if (!(biasTarget > 0 && Number.isFinite(biasTarget) && alpha > 0 && alpha < 0.5)) {
        if (criteria.current) criteria.current.open = true;
        return setError('Bias phải lớn hơn 0 và α phải nằm giữa 0 và 0,5.');
      }
      if (!editing && lotNew.trim()) {
        await useReagentStore.getState().load();
        const latest = matchingComparisons(useReagentStore.getState().comparisons, lotNew, lotId, draft.reagent);
        if (latest.length && acknowledged !== reviewKey(lotId, latest)) {
          setReviewing(true);
          return;
        }
      }
      if (editing && !lockedLot && stockLot) {
        if (!await confirmDialog(stockLot.label + ' · Mã hàng ' + stockLot.detail
          + '\nKiểm tra đúng mặt hàng và số lô. Sau khi lưu, không thể thay liên kết. Cần xác nhận lại độ bao phủ mẫu.',
        { title: 'Liên kết lô kho với hồ sơ này?', confirmLabel: 'Xác nhận liên kết', danger: false })) return;
      } else if (editing && source?.coverage_confirmed &&
        (source.scope.length !== testIds.size || source.scope.some(item => !testIds.has(item.id))) && !await confirmScopeChange()) return;
      await onSave({ ...draft, lotNew, inventoryLotId: lotId, biasTarget, alpha,
        testIds: testChoices.filter(item => testIds.has(item.id)).map(item => item.id) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được hồ sơ.');
    }
  });

  function textField(key: 'unit' | 'lotOld' | 'lotNew' | 'sampleType', id: string,
    label: string, placeholder: string, maxLength: number) {
    return <div className="field rc-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} disabled={busy} maxLength={maxLength} value={draft[key]}
        placeholder={placeholder} onChange={e => change({ [key]: e.target.value })} />
    </div>;
  }
  return <>
    <Modal title={editing ? 'Sửa thông tin so sánh' : 'Tạo so sánh'} onClose={onClose} busy={busy}
      className={pickingTests || showReview ? 'rc-editor-paused' : undefined}
      footer={close => <>
        {onRemove && <button className="btn danger rc-delete-btn" disabled={busy} onClick={() => void run(true)}>Huỷ hồ sơ</button>}
        <button className="btn ghost" disabled={busy} onClick={close}>Đóng</button>
        <button className="btn teal rc-save-btn" disabled={busy} onClick={() => void run()}>{editing ? 'Lưu thay đổi' : 'Tạo hồ sơ'}</button>
      </>}>
      <div className="rc-editor" ref={editor}>
        <div className="rc-form-row">
          <div className="field rc-field">
            <label htmlFor="rc-reagent">Tên hoá chất</label>
            <SearchSelect id="rc-reagent" ariaLabel="Tên hoá chất" subject="hoá chất" placeholder="Tìm trong bảng TEa…"
              options={options} filterOptions={filterTea} value={selected?.value ?? ''} disabled={busy} clearOnEdit required
              onChange={key => {
                const choice = options.find(item => item.value === key);
                change({ reagent: choice?.label ?? '', unit: choice?.detail ?? '' });
              }} />
          </div>
          {textField('unit', 'rc-unit', 'Đơn vị', 'mmol/L', 40)}
        </div>
        {catalog.error && <div className="field-error" role="alert">Chưa tải được danh mục. <button className="btn ghost sm" onClick={catalog.retry}>Thử lại</button></div>}
        {stock.enabled && (lotId || lots.length || stock.error) ? <div className="field rc-field">
          <label htmlFor="rc-inventory">Lô mới từ kho</label>
          <SearchSelect id="rc-inventory" ariaLabel="Lô mới từ kho" placeholder="Tìm mặt hàng, mã hàng, số lô…" subject="lô"
            options={lots} value={lotId} disabled={busy || lockedLot || !stock.data}
            clearOnEdit onChange={id => {
              setLotId(id);
              setAcknowledged(undefined);
              setReviewing(!editing && !!id);
              change({ lotNew: '' }, true);
            }} />
          {stock.error && <span role="alert">{stock.error} <button type="button" className="btn ghost sm" onClick={stock.retry}>Thử lại</button></span>}
        </div> : null}
        <div className="rc-form-row rc-editor-lots">
          {stockLot ? <SuggestionField name="lotOld" label="Số lô cũ" value={draft.lotOld} maxLength={80}
            choices={lots.filter(l => l.itemId === stockLot.itemId && l.value !== lotId).map(l => l.code)}
            placeholder="Chọn hoặc nhập lô cũ" onChange={lotOld => change({ lotOld })} />
            : textField('lotOld', 'rc-lot-old', 'Số lô cũ', 'Nhập lô cũ', 80)}
          <span aria-hidden="true">→</span>
          {lotId ? <label className="field rc-field">Số lô mới<input readOnly value={stockLot?.code ?? draft.lotNew} /></label>
            : textField('lotNew', 'rc-lot-new', 'Số lô mới', 'Nhập lô mới', 80)}
        </div>
        {!!matches.length && <div className="rc-review-note">
          <span>Có {matches.length} hồ sơ cùng số lô mới.{acknowledged === reviewKey(lotId, matches) && ' Đã chọn tạo riêng.'}</span>
          <button className="btn ghost sm" disabled={busy} onClick={() => setReviewing(true)}>Đối chiếu hồ sơ</button>
        </div>}
        <ReagentScopeField options={testChoices} selected={testIds} disabled={busy}
          open={() => setPickingTests(true)} />
        <details>
          <summary><span>Thông tin thực hiện<small>{[vnDate(draft.date, ''), draft.operator, draft.sampleType].filter(Boolean).join(' · ') || 'Chưa nhập'}</small></span></summary>
          <div className="rc-form-row rc-execution">
            <div className="field rc-field"><label htmlFor="rc-date">Ngày thực hiện</label>
              <DateField id="rc-date" disabled={busy} value={draft.date} onChange={date => change({ date })}
                invalid={invalidDate} onInvalidText={() => setInvalidDate(true)} />
            </div>
            <div className="field rc-field">
              <label htmlFor="rc-operator">Người thực hiện</label>
              <select id="rc-operator" disabled={busy} value={draft.operator} onChange={e => change({ operator: e.target.value })}>
                <option value="">Chọn người thực hiện</option>
                {draft.operator && !operatorNames.includes(draft.operator) && <option value={draft.operator}>{draft.operator}</option>}
                {operatorNames.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
            {textField('sampleType', 'rc-sample-type', 'Loại mẫu', 'Nhập loại mẫu', 120)}
          </div>
          {operators.failed && <div className="field-error" role="alert">Chưa tải được danh sách người dùng. <button className="btn ghost sm" onClick={operators.reload}>Thử lại</button></div>}
        </details>
        <details ref={criteria}>
          <summary><span>Tiêu chí đánh giá<small>Bias &lt; {draft.biasTarget}% · α = {draft.alpha}</small></span></summary>
          <div className="hint">Đối chiếu ngưỡng Bias với SOP của xét nghiệm trước khi áp dụng.
            {previous?.bias_target != null && <button type="button" className="btn ghost sm" disabled={busy}
              onClick={() => change({ biasTarget: String(previous.bias_target) })}>Dùng ngưỡng {previous.bias_target}% của hồ sơ {vnDate(previous.date)}</button>}
          </div>
          <div className="rc-form-row">
            <div className="field rc-field"><label htmlFor="rc-bias-target">Bias mong muốn (%)</label>
              <DecimalInput id="rc-bias-target" disabled={busy} value={draft.biasTarget} onChange={e => change({ biasTarget: e.target.value })} />
            </div>
            <div className="field rc-field"><label htmlFor="rc-alpha">Mức ý nghĩa (α)</label>
              <DecimalInput id="rc-alpha" disabled={busy} value={draft.alpha} onChange={e => change({ alpha: e.target.value })} />
            </div>
          </div>
        </details>
        {error && <div role="alert" className="field-error">{error}</div>}
      </div>
    </Modal>
    {showReview && <ReagentLotReview key={JSON.stringify(stockLot)} lot={stockLot} matches={matches}
      open={async (row, link) => {
        if (changed.current && !await confirmDialog('Thông tin vừa nhập trên biểu mẫu tạo mới sẽ không được lưu.',
          { title: 'Chuyển sang hồ sơ đã có?', confirmLabel: 'Chuyển hồ sơ', danger: false })) return;
        await onOpen(row, link);
      }}
      close={() => setReviewing(false)} separate={key => { setAcknowledged(key); setReviewing(false); }} />}
    {pickingTests && <ReagentScopePicker options={testChoices} selected={testIds}
      close={() => setPickingTests(false)} apply={next => {
        setPickingTests(false);
        if (next.size === testIds.size && [...next].every(id => testIds.has(id))) return;
        setTestIds(next);
        change({});
      }} />}
  </>;
}
