import { useMemo, useState } from 'react';
import type { InventoryCount, InventoryData } from '../../../shared/qc-api';
import { countLocks, stockAmount, stockLedger, validDay } from '../../../main/domain/inventory';
import { uid } from '../../../main/domain/text-utils';
import { useAsyncAction } from '../../components/AsyncButton';
import { DateField } from '../../components/DateField';
import { Modal } from '../../components/Modal';
import { confirmAmounts } from '../../lib/confirm-amount';
import { normalizeSearchText } from '../../lib/search-options';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { date, qty, StockTable, tableRows } from './Shared';

export const countHeaders = ['Mặt hàng','Số lô','Hạn dùng','ĐVT','Tồn sổ','Thực đếm','Chênh lệch','Giải trình'];

export function Difference({actual,book}:{actual:number|null;book:number}) {
  if (actual === null) return <>—</>;
  const delta = actual-book;
  if (!delta) return <>0</>;
  return <span className={delta < 0 ? 'tag rej' : 'tag warn'}>{delta > 0 ? '+' : ''}{qty(delta)}</span>;
}

type Input = { selected:boolean; quantity:string; note:string };

export function CountEditor({data,initial,close,saved}: {
  data:InventoryData; initial?:InventoryCount; close:()=>void; saved:(id:string)=>Promise<void>;
}) {
  const [day,setDay] = useState(initial?.day ?? data.today);
  const [requestId] = useState(() => uid()+uid());
  const [original] = useState(initial);
  const [query,search] = useState('');
  const [filter,setFilter] = useState('all');
  const [reviewed,setReviewed] = useState(data);
  const stale = reviewed.revision !== data.revision;
  const [editingLots,setEditingLots] = useState(new Set<string>());
  const [initialInputs] = useState(() => new Map<string,Input>(initial?.rows.map(r => [
    r.lot_id,{selected:true,quantity:r.actual === null ? '' : String(r.actual/1000).replace('.',','),note:r.note},
  ])));
  const [inputs,setInputs] = useState(initialInputs);
  const changed = original?.row_version !== initial?.row_version || !!initial?.voucher_id || !!initial?.cancelled_at;
  const valid = validDay(day) && day <= data.today;
  const locks = useMemo(() => countLocks(reviewed),[reviewed]);
  const lots = useMemo(() => valid ? stockLedger(reviewed,'',day).lots : [],[reviewed,valid,day]);
  const [previous,setPrevious] = useState(() => original && new Map(original.rows.map(r => [r.lot_id,r.book])));
  const rows = lots.map(lot => {
    const lock = locks.get(lot.id);
    const locked = lock && day <= lock.day ? lock : undefined;
    const input = inputs.get(lot.id) ?? {selected:!previous && lot.end > 0,quantity:'',note:''};
    const selected = !locked && input.selected;
    let actual = null;
    let error = '';
    if (selected && input.quantity.trim()) {
      try { actual = stockAmount(input.quantity,lot.item.decimals,true); }
      catch (e) { error = (e as Error).message; }
    }
    return {lot,locked,input,selected,error,actual,different:actual !== null && actual !== lot.end};
  });
  const selected = rows.filter(r => r.selected);
  const removed = new Set(previous?.keys());
  for (const [id,input] of inputs) {
    if (input.quantity.trim() || input.note.trim()) removed.add(id);
  }
  for (const {lot} of selected) removed.delete(lot.id);
  function refresh() {
    // Giữ phạm vi kiểm kê và mốc đối chiếu ban đầu qua cả những lần làm mới tiếp theo.
    if (inputs !== initialInputs) {
      const books = new Map(previous);
      const next = new Map(inputs);
      for (const {lot,input} of selected) {
        if (!books.has(lot.id)) books.set(lot.id,lot.end);
        next.set(lot.id,input);
      }
      setPrevious(books);
      setInputs(next);
    }
    setReviewed(data);
  }
  async function cancel() {
    if (inputs === initialInputs || await confirmDialog('Số thực đếm, giải trình và lựa chọn lô chưa lưu sẽ bị bỏ.', {
      title:'Bỏ thay đổi chưa lưu?',intent:'discard',confirmLabel:'Bỏ thay đổi',cancelLabel:'Tiếp tục sửa',
    })) close();
  }
  const counted = selected.filter(r => r.actual !== null).length;
  const differences = selected.filter(r => r.different).length;
  const term = normalizeSearchText(query);
  const visible = rows.filter(({lot,selected,different,actual}) => {
    if (filter === 'selected' && !selected) return false;
    // Không ẩn dòng khi người dùng vừa gõ chữ số đầu tiên trong ô đang lọc.
    if (filter === 'remaining' && (!selected || (actual !== null && !editingLots.has(lot.id)))) return false;
    if (filter === 'difference' && !different && !editingLots.has(lot.id)) return false;
    return !term || normalizeSearchText([lot.item.name,lot.item.code,lot.item.source_code,lot.lot,lot.item.category].join(' ')).includes(term);
  });
  const eligible = visible.filter(r => !r.locked);
  const all = !!eligible.length && eligible.every(r => r.selected);
  const update = (id:string, input:Input) => setInputs(current => new Map(current).set(id,input));
  const selectAll = <input type="checkbox" aria-label="Chọn tất cả lô sau lọc" title="Chọn các lô sau lọc trên mọi trang"
    disabled={!eligible.length} checked={all} ref={el => { if (el) el.indeterminate = !all && eligible.some(r => r.selected); }}
    onChange={e => {
      const next = new Map(inputs);
      for (const row of eligible) next.set(row.lot.id,{...row.input,selected:e.target.checked});
      setInputs(next);
    }} />;
  const {busy,run} = useAsyncAction(async () => {
    if (!valid || !selected.length || changed || stale) return;
    const invalid = selected.find(r => r.error);
    if (invalid) return errorDialog(invalid.lot.item.name + ' · Lô ' + (invalid.lot.lot || '—') + ' · ' + invalid.error,{title:'Kiểm tra số thực đếm'});
    if (!await confirmAmounts(selected.filter(({lot,input}) => input.quantity !== initialInputs.get(lot.id)?.quantity).map(({lot,input}) => ({
      text:input.quantity, decimals:lot.item.decimals, unit:lot.item.unit, label:lot.item.name + ' · Lô ' + (lot.lot || '—'),
    })))) return;
    const revised = selected.filter(({lot}) => previous?.has(lot.id) && previous.get(lot.id) !== lot.end).length;
    if ((removed.size || revised) && !(await confirmDialog([
      removed.size && removed.size + ' lô đã chọn hoặc đã nhập dữ liệu sẽ bị bỏ khỏi phiếu.',
      revised && revised + ' lô đã thay đổi tồn sổ. Kiểm tra lại số đếm và giải trình trước khi chốt.',
    ].filter(Boolean).join(' '),{ title:'Cập nhật bản nháp',confirmLabel:'Lưu nháp',cancelLabel:'Xem lại' }))) return;
    try {
      const result = await window.qcApi.saveInventory({requestId,revision:data.revision,draft:{
        kind:'countDraft',id:original?.id ?? '',day,
        rows:selected.map(({lot,input}) => ({lotId:lot.id,quantity:input.quantity,note:input.note})),
      }});
      if (!result.ok) throw Error(result.error.message);
      showToast('Đã lưu nháp kiểm kê.');
      await saved(result.data);
    } catch (e) { await errorDialog((e as Error).message,{title:'Chưa lưu được kiểm kê'}); }
  });
  return <Modal title={original ? 'Sửa nháp kiểm kê' : 'Lập phiếu kiểm kê'} size="xl" busy={busy}
    className="stock-card stock-control stock-count" guardUnsaved={false} onClose={cancel} footer={<>
      <span role="status">Đã đếm <b>{counted}/{selected.length}</b> lô · {differences} lô chênh lệch</span>
      <button className="btn ghost" disabled={busy} onClick={cancel}>Huỷ</button>
      {stale && !changed && <button className="btn ghost" disabled={busy} onClick={refresh}>Cập nhật tồn sổ</button>}
      <button className="btn teal" disabled={busy || !valid || changed || stale || !selected.length} onClick={() => run()}>Lưu nháp</button>
    </>}>
    {changed && <div role="alert">Phiếu đã được cập nhật. Đóng và mở lại để kiểm tra.</div>}
    {stale && !changed && <div role="alert">Kho vừa thay đổi. Cập nhật tồn sổ và kiểm tra lại các lô đã chọn trước khi lưu.</div>}
    {!changed && !stale && removed.size > 0 && <div role="alert">{removed.size} lô đã bị bỏ chọn, bị khoá hoặc không còn trong sổ. Các lô này sẽ không được lưu.</div>}
    <section className="config-shell-main stock-control-lines" inert={busy || changed}>
      <div className="rcfg-toolbar">
        <b>Ngày kiểm kê</b>
        <DateField ariaLabel="Ngày kiểm kê" value={day} disabled={!!original || inputs.size > 0} onChange={setDay} />
        <select aria-label="Lọc lô kiểm kê" value={filter} onChange={e => { setEditingLots(new Set()); setFilter(e.target.value); }}>
          <option value="all">Tất cả lô</option><option value="selected">Đã chọn</option>
          <option value="remaining">Chưa đếm</option><option value="difference">Chênh lệch</option>
        </select>
        <input type="search" aria-label="Tìm lô kiểm kê" className="search-input" placeholder="Tìm tên, mã, nhóm, số lô…" value={query} onChange={e => search(e.target.value)}/>
      </div>
      <StockTable variant="stock-count-grid" key={day + filter + query} numbered={false} selectAll={selectAll}
        unit="lô" hideSinglePage headers={['Chọn',...countHeaders]}
        empty={!valid ? 'Chọn ngày kiểm kê hợp lệ, không sau hôm nay.' : !lots.length ? 'Chưa có lô tại ngày kiểm kê.' : undefined}
        rows={tableRows(visible,({lot,locked,input,selected,actual,error,different}) => {
          const name = lot.item.name + (lot.lot ? ' · ' + lot.lot : '');
          const old = previous?.get(lot.id);
          return [
            <input type="checkbox" aria-label={'Chọn ' + name} checked={selected} disabled={!!locked}
              onChange={e => update(lot.id,{...input,selected:e.target.checked})}/>,
            <><b>{lot.item.name}</b><div className="hint">{locked ? 'Đã chốt ' + date(locked.day) : lot.item.source_code || lot.item.code}</div></>,
            lot.lot || '—',date(lot.expiry),lot.item.unit,
            <>{qty(lot.end)}{old !== undefined && old !== lot.end && <div className="hint">Cũ {qty(old)}</div>}</>,
            <><input type="text" inputMode="decimal" aria-label={'Thực đếm ' + name} placeholder="—" aria-invalid={!!error}
              disabled={!selected} value={input.quantity} onChange={e => {
                if (filter === 'remaining' || filter === 'difference') setEditingLots(ids => new Set(ids).add(lot.id));
                update(lot.id,{...input,quantity:e.target.value});
              }}/>
              {error && <div className="field-error" role="alert">{error}</div>}</>,
            <Difference actual={actual} book={lot.end}/>,
            <input type="text" disabled={!selected} aria-label={'Giải trình ' + name} maxLength={500} value={input.note}
              placeholder={different ? 'Cần giải trình' : 'Ghi chú'} onChange={e => update(lot.id,{...input,note:e.target.value})}/>,
          ];
        })}/>
    </section>
    <div className="hint">Chỉ lưu các lô đã chọn. Để trống nếu chưa đếm, nhập 0 nếu đã hết hàng.</div>
  </Modal>;
}
