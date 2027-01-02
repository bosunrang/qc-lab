import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { InventoryData, InventoryLineDraft } from '../../../shared/qc-api';
import { countLocks, expiryDependencies, movementBalances, outgoingLots, selectedLotOnDay, stockAmount, stockKinds, stockLedger, validDay } from '../../../main/domain/inventory';
import { lotKey } from '../../../main/domain/lot-code';
import { reagentZonePending } from '../../../main/domain/reagent-validation';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import type { useReagentLots } from '../../lib/useReagentLots';
import { stockLotStatus } from '../../view-models/lot-comparison';
import { formError, type FormError } from '../../lib/field-error';
import type { indexCatalog } from './catalog';
import { useInventoryForm } from './useInventoryForm';
import { useAsyncAction } from '../../components/AsyncButton';
import { DateField } from '../../components/DateField';
import { Modal } from '../../components/Modal';
import { SearchSelect, SuggestionField } from '../../components/SearchSelect';
import { confirmAmounts } from '../../lib/confirm-amount';
import { confirmDialog, reasonDialog } from '../../state/dialog-store';
import { date, qty } from './Shared';

export type MovementStart = {
  kind: 'in' | 'out' | 'dispose'; day: string; line?: InventoryLineDraft; note?: string; after?: string;
  edit?: {voucherId:string; lineId:string; lotId:string; position:number; number:string; multiple:boolean};
};

export function MovementEditor({ initial, data, products, comparisons, issuedLots, close, saved, refreshDay }: {
  issuedLots: ReadonlyMap<string, string>;
  comparisons: ReturnType<typeof useReagentLots>;
  refreshDay: () => Promise<string>;
  initial: MovementStart; data: InventoryData; products: ReturnType<typeof indexCatalog>['products']; close: () => void;
  saved: (id: string, day: string, again: boolean, message: string, serverDay: string) => void;
}) {
  const { kind,edit } = initial;
  // Xuất huỷ dùng chung cách chọn lô của xuất kho nhưng nhận cả lô hết hạn và hàng ngừng dùng.
  const disposal = kind === 'dispose';
  const outgoing = kind !== 'in';
  const verb = disposal ? 'huỷ' : outgoing ? 'xuất' : 'nhập';
  const quantityLabel = 'Số lượng ' + verb;
  const [day,setDay] = useState(initial.day);
  const [openedOn] = useState(data.today);
  const [itemId,setItemId] = useState(initial.line?.itemId || '');
  const [lot,setLot] = useState(initial.line?.lot ?? null);
  const [expiry,setExpiry] = useState<string | null>(null);
  const [quantity,setQuantity] = useState(initial.line?.quantity || '');
  const [note,setNote] = useState(initial.note || '');
  const [skipComparisonLotId, setSkipComparisonLotId] = useState('');
  const { form, report, stale, review, requestId, revision } = useInventoryForm(data.revision);
  const lotInput = useRef<HTMLInputElement>(null);
  const qtyInput = useRef<HTMLInputElement>(null);
  const valid = validDay(day) && day <= data.today;
  const item = data.items.find(i => i.id === itemId && (i.active || disposal));
  const lotChoices = useMemo(() => outgoing || !itemId ? [] : data.lots.filter(l => l.item_id === itemId).map(l => l.lot),
    [data.lots, itemId, outgoing]);
  const ledger = useMemo(() => stockLedger(data,'',data.today),[data]);
  const locks = useMemo(() => countLocks(data),[data]);
  const options = useMemo(() => {
    if (!disposal) return products;
    const stocked = new Set(ledger.lots.filter(l => l.end > 0).map(l => l.item_id));
    return data.items.filter(i => stocked.has(i.id)).map(i => ({
      value:i.id, label:i.name, detail:i.source_code || i.code, keywords:[i.code,i.source_code,i.category].join(' '),
    }));
  },[disposal,products,ledger,data.items]);
  const balances = useMemo(() => valid ? movementBalances(ledger,day,edit?.lineId) : undefined,[ledger,day,valid,edit]);
  const available = useMemo(() => outgoing && balances ? outgoingLots(ledger,balances,itemId,day,disposal)
    : [],[outgoing,disposal,balances,ledger,itemId,day]);
  // null là chưa chọn lô. Chuỗi rỗng là lô thực của mặt hàng không quản lý theo lô.
  const code = item?.track_lot ? (lot?.trim() ?? (outgoing ? available[0]?.lot : '')) || '' : '';
  // Sửa phiếu nhập chỉ đổi hoa thường của số lô thì vẫn là lô đang sửa.
  const existing = data.lots.find(l => l.item_id === itemId && l.lot === code)
    ?? (edit && !outgoing ? data.lots.find(l => l.id === edit.lotId && l.item_id === itemId && lotKey(l.lot) === lotKey(code)) : undefined);
  const allowed = available.some(l => l.lot === code);
  const showComparison = kind === 'out' && comparisons.enabled && allowed && existing && code;
  const status = showComparison && comparisons.data ? stockLotStatus(existing, comparisons.data) : undefined;
  // Phiếu mới đứng cuối ngày đã chọn. Lần xuất đầu tiên ở ngày sau không làm mất dấu Lô mới.
  const firstDay = existing && issuedLots.get(existing.id);
  const firstIssue = !edit && (!firstDay || day < firstDay);
  // Nhập bù có thể đổi dòng mang dấu Lô mới, nhưng không hỏi lại một lô đã xuất.
  const canChoose = !!status && !edit && !firstDay && !status.row;
  const skip = canChoose && skipComparisonLotId === existing?.id;
  const lock = existing && locks.get(existing.id);
  const originalBalance = edit && !outgoing ? balances?.get(edit.lotId) : undefined;
  const balance = existing && balances?.get(existing.id);
  const { onHand = 0, before = 0, minimum = 0 } = balance ?? {};
  const dependencies = useMemo(() => !outgoing && existing && item?.track_expiry
    ? expiryDependencies(data,existing.id,edit?.lineId) : [],[outgoing,existing,item,data,edit]);
  const expiryLocked = outgoing || !item?.track_expiry || !!dependencies.length;
  const due = (expiryLocked ? null : expiry) ?? existing?.expiry ?? '';
  const showStock = item && valid && (!item.track_lot || code);
  let amount = 0;
  let problem: FormError | null = null;
  if (valid && lock && day <= lock.day) {
    problem = formError('Lô đã chốt kiểm kê ngày ' + date(lock.day) + '. Hãy chọn ngày sau mốc chốt.', 'day');
  } else if (originalBalance?.shortBefore) {
    problem = formError('Dời ngày nhập làm âm tồn trước ngày mới. Hãy kiểm tra ngày đã xuất hàng.', 'day');
  } else if (item && originalBalance && originalBalance.minimum < 0 && edit?.lotId !== existing?.id) {
    problem = formError('Đổi mặt hàng hoặc số lô làm âm tồn lô cũ.', itemId !== initial.line?.itemId ? 'stock-move-item' : 'lot');
  } else if (item && outgoing && valid && !allowed) {
    problem = available.length ? formError('Hãy chọn lại lô còn tồn.', 'lot')
      : formError(disposal ? 'Không còn lô có tồn để huỷ vào ngày đã chọn. Kiểm tra tồn và mốc kiểm kê.'
        : 'Không còn lô đủ điều kiện xuất vào ngày đã chọn. Kiểm tra tồn, hạn dùng và mốc kiểm kê.', 'stock-move-item');
  } else if (item && !outgoing && valid && due && due < day) {
    problem = formError('Hạn dùng phải từ ngày nhập trở đi.', expiryLocked ? 'lot' : 'expiry');
  } else if (item && quantity.trim()) {
    try { amount = stockAmount(quantity, item.decimals); }
    catch (e) { problem = formError((e as Error).message, 'quantity'); }
    if (!outgoing && amount > 0 && minimum + amount < 0)
      problem = formError('Số lượng mới làm âm tồn lô sau khi sửa.', 'quantity');
    if (outgoing && valid && amount > minimum)
      problem = formError((code ? 'Lô ' + code : 'Mặt hàng') + ' có thể ' + verb + ' tối đa ' + qty(minimum) + ' ' + item.unit +
        (minimum < before ? ' do còn giao dịch sau đó' : '') +
        (available.length > 1 ? '. Hãy giảm số lượng hoặc chọn lô khác.' : '.'), 'quantity');
  }
  function choose(id: string) {
    setItemId(id); setLot(null); setExpiry(null); setQuantity(''); setSkipComparisonLotId(''); form.clear();
    if (!id) return;
    const enterLot = !outgoing && data.items.find(i => i.id === id)?.track_lot;
    requestAnimationFrame(() => (enterLot ? lotInput : qtyInput).current?.focus());
  }
  function submit(again: boolean) {
    if (busy || stale) return;
    if (!item) return form.set(formError('Hãy chọn mặt hàng từ danh sách.', 'stock-move-item'));
    if (!valid) return form.set(formError('Chọn ngày giao dịch hợp lệ, không sau hôm nay.', 'day'));
    if (problem) return form.set(problem);
    if (item.track_lot && !code) return form.set(formError('Hãy nhập số lô.', 'lot'));
    if (item.track_expiry && !due) return form.set(formError('Hãy chọn hạn dùng của lô.', 'expiry'));
    if (!amount) return form.set(formError('Hãy nhập số lượng.', 'quantity'));
    if (disposal && !note.trim()) return form.set(formError('Cần nhập lý do huỷ.', 'note'));
    form.clear();
    void run(again);
  }
  const { busy, run } = useAsyncAction(async (again: boolean) => {
    if (!item) return;
    try {
      // Số điền sẵn từ phiếu cũ là số lẻ đã ghi, không cần hỏi lại.
      if (quantity !== initial.line?.quantity && !await confirmAmounts([{ text:quantity, decimals:item.decimals, unit:item.unit }])) return;
      const expectedToday = edit ? data.today : await refreshDay();
      if (!expectedToday) return form.set(formError('Không xác nhận được ngày máy chủ. Hãy thử lại.', 'day'));
      if (kind === 'out' && due && due < expectedToday) {
        const ok = await confirmDialog('Lô ' + code + ' còn hạn vào ngày ' + date(day) + ' nhưng đã hết hạn ngày ' + date(due) +
          '. Chỉ ghi nhận nếu đã xuất thực tế vào ngày trên phiếu.', {
          title:'Xác nhận ngày xuất thực tế', confirmLabel:'Xác nhận ghi phiếu', cancelLabel:'Kiểm tra lại',
        });
        if (!ok) return;
      } else if (!edit && openedOn !== expectedToday && day !== expectedToday) {
        const keep = await confirmDialog('Hôm nay là ' + date(expectedToday) + '. Bạn muốn lưu phiếu vào ngày ' + date(day) + '?', {
          title: 'Kiểm tra ngày giao dịch', confirmLabel: 'Giữ ngày trên phiếu', cancelLabel: 'Kiểm tra lại',
        });
        if (!keep) return;
      }
      const line: InventoryLineDraft = {itemId,lot:code,expiry:due,quantity};
      if (skip) line.comparisonNotRequired = true;
      if (!outgoing && existing && due !== existing.expiry) {
        const reason = await reasonDialog({title:'Xác nhận sửa hạn dùng',label:'Lý do sửa hạn dùng',minLength:1,
          message:'Đổi hạn dùng lô ' + code + ' từ ' + date(existing.expiry) + ' sang ' + date(due) +
            '? Lịch sử giữ lại hạn cũ và người sửa.',confirmLabel:'Sửa hạn và lưu'});
        if (!reason) return;
        line.expiryReason = reason;
      }
      const revise = (target: NonNullable<typeof edit>, leaveLinks?: true) => window.qcApi.saveInventoryAdmin({requestId,revision,
        draft:{kind:'editMovement',voucherId:target.voucherId,lineId:target.lineId,day,note,line,...(leaveLinks && { leaveLinks })},
      });
      let result = edit ? await revise(edit) : await (disposal ? window.qcApi.saveInventoryAdmin : window.qcApi.saveInventory)({requestId,revision,expectedToday,
        draft:{kind,day,number:'',recipient:'',note,lines:[line]},
      });
      if (edit && !result.ok && result.error.code === 'inventory.linkedLot') {
        if (!await confirmDialog(result.error.message, {
          title:'Đổi lô đã có hồ sơ?', confirmLabel:'Vẫn đổi lô', cancelLabel:'Kiểm tra lại',
        })) return;
        result = await revise(edit, true);
      }
      if (!result.ok) return report(result.error);
      if (edit) return saved(result.data,day,false,'Đã sửa giao dịch trên phiếu ' + edit.number + '.',expectedToday);
      const message = 'Đã ' + verb + ' ' + qty(amount) + ' ' + item.unit + ' ' + item.name;
      saved(result.data,day,again,message + (code ? ' · Lô ' + code : ''),expectedToday);
    } catch (e) { return report(e as Error); }
  });
  function continueOnEnter(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' || !e.ctrlKey || e.altKey || e.shiftKey || e.nativeEvent.isComposing || e.repeat) return;
    e.preventDefault();
    submit(!edit);
  }
  const title = edit ? (outgoing ? 'Sửa phiếu xuất' : 'Sửa phiếu nhập') + ' · ' + edit.number : stockKinds[kind];
  return <Modal title={title} busy={busy}
    className="stock-modal stock-move rcfg-modal" onClose={close} footer={<>
      {!edit && showStock && amount > 0 && !problem ? <span className="stock-after" role="status">
        Tồn sau {verb} {qty(before + (outgoing ? -amount : amount))} {item.unit}
      </span> : initial.after && !itemId && <span className="stock-after" role="status">
        Đã lưu {data.vouchers.find(v => v.id === initial.after)?.number}
      </span>}
      <button className="btn ghost" disabled={busy} onClick={close}>Huỷ</button>
      {stale ? <button className="btn ghost" disabled={busy} onClick={review}>Đã kiểm tra lại</button>
        : !edit && <button className="btn ghost" title="Ctrl + Enter" aria-keyshortcuts="Control+Enter" disabled={busy} onClick={() => submit(true)}>Lưu và tiếp tục</button>}
      <button className="btn teal" disabled={stale || busy} onClick={() => submit(false)}>{edit ? 'Lưu thay đổi' : 'Lưu'}</button>
    </>}>
    <div className="stock-fields stock-move-fields" ref={form.rootRef} inert={busy && !form.error} onChangeCapture={form.clear}>
      <div className="field stock-wide">
        <label htmlFor="stock-move-item">Mặt hàng</label>
        <SearchSelect id="stock-move-item" subject="mặt hàng" ariaLabel="Mặt hàng" placeholder="Tìm tên hoặc mã hàng…"
          clearOnEdit value={itemId} options={options} onChange={choose} />
      </div>
      <DateField name="day" label="Ngày" value={day} disabled={edit?.multiple} onChange={value => {
        if (day !== value && outgoing && lot !== null && item?.track_lot && validDay(value) && value <= data.today) {
          const nextBalances = movementBalances(ledger,value,edit?.lineId);
          setLot(selectedLotOnDay(lot,outgoingLots(ledger,nextBalances,itemId,value,disposal)));
        }
        setDay(value); form.clear();
      }} />
      {outgoing ? <label className="field">Số lô
        <select name="lot" aria-label="Số lô" disabled={!item?.track_lot || !available.length} value={allowed ? code : ''} onChange={e => {
          setLot(e.target.value); setSkipComparisonLotId('');
        }}>
          {!allowed && <option value="">{!item ? 'Chọn lô' : !item.track_lot ? 'Không chia lô' : available.length ? 'Chọn lại lô' : 'Không có lô'}</option>}
          {available.map(l => <option key={l.id} value={l.lot}>{l.lot || 'Không chia lô'}</option>)}
        </select>
      </label> : <SuggestionField name="lot" inputRef={lotInput} label="Số lô" disabled={!item?.track_lot}
        value={lot ?? ''} choices={lotChoices} placeholder={item && !item.track_lot ? 'Không chia lô' : 'Nhập hoặc chọn lô'}
        onChange={next => { setLot(next); setExpiry(null); }} />}
      <DateField name="expiry" label="Hạn dùng" value={due} disabled={expiryLocked} onChange={value => { setExpiry(value); form.clear(); }} />
      <label className="field">Nhóm<input readOnly value={item?.category || '—'} /></label>
      <div className="field">
        <label htmlFor="stock-move-quantity">{quantityLabel}</label>
        <input name="quantity" ref={qtyInput} id="stock-move-quantity" inputMode="decimal" placeholder="0"
          value={quantity} onKeyDown={continueOnEnter} onChange={e => {
            // Giữ lô đã thấy khi nhập số lượng, kể cả khi máy khác vừa bổ sung lô có hạn gần hơn.
            if (outgoing && lot === null && allowed) setLot(code);
            setQuantity(e.target.value);
          }} />
      </div>
      <label className="field">Số lượng tồn<input disabled value={showStock ? qty(onHand) : '—'} /></label>
      {showComparison && <div className="stock-wide stock-issue-comparison" role="group" aria-label="So sánh lô">
        <strong>So sánh lô</strong>
        {firstIssue && <span className="pill info">Lô mới</span>}
        {!skip && <span role="status">{comparisons.error || status?.label || 'Đang kiểm tra hồ sơ…'}</span>}
        {canChoose && <div className="dayseg" role="group" aria-label="Yêu cầu so sánh">
          <button type="button" className={skip ? '' : 'on'} aria-pressed={!skip}
            onClick={() => setSkipComparisonLotId('')}>So sánh</button>
          <button type="button" className={skip ? 'on' : ''} aria-pressed={skip}
            onClick={() => setSkipComparisonLotId(existing.id)}>Không yêu cầu so sánh</button>
        </div>}
        {skip ? <div className="hint">Áp dụng riêng cho lô {code}. Các lần xuất sau sẽ không hỏi lại.</div>
          : status && !status.notRequired && <div className="hint">
            {status.row?.review?.state === 'closed' && status.row.result?.passScreen && !reagentZonePending(status.row)
              ? status.row.reagent : 'Kiểm tra căn cứ trước khi dùng thường quy.'}</div>}
      </div>}
      <label className="field stock-wide">{disposal ? 'Lý do huỷ' : 'Ghi chú'}<input name="note" value={note} disabled={edit?.multiple} maxLength={1000} placeholder={disposal ? 'Bắt buộc' : 'Không bắt buộc'} onKeyDown={continueOnEnter} onChange={e => setNote(e.target.value)} /></label>
    </div>
    {!!dependencies.length && edit && <div className="hint">Hạn dùng đã khoá. Cần đối chiếu {dependencies.join(', ')}.</div>}
    {edit?.multiple && <div className="hint">Giữ nguyên ngày, ghi chú và các dòng khác.</div>}
    {stale && <p role="alert">Dữ liệu kho vừa thay đổi. Hãy kiểm tra lại số dư trước khi lưu.</p>}
    <FormErrorMessage rootRef={form.rootRef} error={form.error ?? problem} id={form.errorId} live={!form.error} />
  </Modal>;
}
