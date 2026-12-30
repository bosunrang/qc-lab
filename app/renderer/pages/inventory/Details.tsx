import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { canUserAccessPage, canWrite } from '../../lib/permissions';
import { useAuthStore } from '../../store/auth-store';
import { stockLotStatus, type lotLinks } from '../../view-models/lot-comparison';
import type { InventoryData, InventoryItem, InventoryVoucher } from '../../../shared/qc-api';
import { availableStock, countLocks, isStockAdjustment, stockKinds, stockLedger } from '../../../main/domain/inventory';
import { uid } from '../../../main/domain/text-utils';
import { reportFilenames } from '../../lib/report-filenames';
import { inventorySheets } from '../../../main/domain/inventory-report-names';
import { useAsyncAction } from '../../components/AsyncButton';
import { RowActionIcon } from '../../components/RowActionButton';
import { confirmDialog, errorDialog, reasonDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { Modal } from '../../components/Modal';
import { StatCard } from '../../components/StatCard';
import type { EditorDraft } from './Editor';
import type { MovementStart } from './MovementEditor';
import { movementNote } from './movement-note';
import { TableTitle } from '../../components/TableTitle';
import { date, Exports, type LotBalance, MovementNote, MovementTag, type Period, periodLabel, PeriodPicker, periodValid, qty, Status, StockTable, tableRows, totals } from './Shared';

export function StockCard({ data, item, initialLotId, initial, close, detail, admin, links, reload }: {
  admin: boolean; links?: ReturnType<typeof lotLinks>; reload: () => void;
  data: InventoryData; item: InventoryItem; initialLotId: string; initial: Period; close: () => void; detail: (id: string, lineId: string) => void;
}) {
  const [lotId,choose] = useState(initialLotId);
  const navigate = useNavigate();
  const canCompare = useAuthStore(s => canUserAccessPage('reagent', s.user) && canWrite(s.user?.role));
  const [period,set] = useState(initial);
  const p = period.mode === 'all' ? { ...period,to:data.today } : period;
  const valid = periodValid(p,data.today);
  const ledger = useMemo(() => stockLedger(data,p.from,valid ? p.to : ''), [data,p.from,p.to,valid]);
  const filter = (l: LotBalance) => l.item_id === item.id && (!lotId || l.id === lotId);
  const lots = ledger.lots.filter(filter);
  const lot = lots[0];
  const status = lotId && lot && links ? stockLotStatus(lot, links) : undefined;
  // Miễn theo số tồn hiện tại, kể cả khi thẻ kho đang lọc một kỳ cũ.
  const canExempt = admin && canCompare && !!item.active && !!lot?.legacy_issue && status &&
    !status.row && !status.eventExempt && !status.notRequired &&
    data.lines.reduce((sum, line) => line.lot_id === lotId ? sum + line.delta : sum, 0) > 0;
  const {busy: savingExemption, run: exempt} = useAsyncAction(async () => {
    if (!canExempt) return;
    const reason = await reasonDialog({
      title: 'Không yêu cầu so sánh', label: 'Lý do miễn so sánh', minLength: 5, confirmLabel: 'Xác nhận',
      message: `${item.name} · Lô ${lot.lot} đã xuất trước khi nâng cấp. Tổng quan sẽ ngừng nhắc so sánh riêng lô này. Lý do sẽ được ghi vào nhật ký.`,
    });
    if (!reason) return;
    try {
      const result = await window.qcApi.saveInventoryAdmin({requestId: uid() + uid(), revision: data.revision,
        draft: {kind: 'exemptLegacyLot', lotId, reason}});
      if (!result.ok) throw Error(result.error.message);
      showToast(`Đã ghi nhận lô ${lot.lot} không yêu cầu so sánh.`);
      reload();
    } catch (error) {
      await errorDialog((error as Error).message, {title: 'Chưa ghi nhận được miễn so sánh'});
    }
  });
  const sum = totals(lots);
  // Tính tồn liên tục qua các trang. Chỉ dựng đủ các dòng báo cáo khi bấm xuất.
  let balance = sum.start;
  const entries = ledger.movements.filter(e => filter(e.lot)).map(entry => {
    balance += entry.line.delta;
    const author = ledger.origins.get(entry.voucher.id) ?? entry.voucher;
    return { ...entry, balance:balance/1000, actor:author.actor };
  });
  const adjusted = entries.some(e => isStockAdjustment(e.voucher.kind));
  const disposed = entries.some(e => e.voucher.kind === 'dispose');
  const headers = ['Ngày','Số phiếu',...(!lotId ? ['Số lô'] : []),'Nhập','Xuất',...(disposed ? ['Huỷ'] : []),
    ...(adjusted ? ['Điều chỉnh'] : []),'Tồn','Ghi chú','Người tạo'];
  const title = inventorySheets.card + ' · ' + item.name;
  function movementCells({voucher,lot,line}: typeof entries[number]) {
    const amount = line.delta / 1000;
    return [
      ...(!lotId ? [lot.lot || '—'] : []),
      voucher.kind === 'in' ? amount : '—', voucher.kind === 'out' ? -amount : '—',
      ...(disposed ? [voucher.kind === 'dispose' ? -amount : '—'] : []),
      ...(adjusted ? [isStockAdjustment(voucher.kind) ? amount : '—'] : []),
    ];
  }
  function buildSheet() {
    const prefix = [item.name,item.unit,sum.start/1000,...(lotId ? [lot?.lot || '—'] : [])];
    return {
      title, subtitle:periodLabel(p),
      headers:['Mặt hàng','ĐVT','Tồn đầu kỳ',...(lotId ? ['Số lô'] : []),...headers],
      rows:entries.map(entry => [
        ...prefix,date(entry.voucher.day),entry.voucher.number,...movementCells(entry),
        entry.balance,movementNote(entry.line,entry.voucher.note),entry.actor,
      ]),
    };
  }
  const rows = tableRows(entries, entry => [
    date(entry.voucher.day),
    <button className="stock-link" onClick={() => detail(entry.voucher.id,entry.line.id)}>{entry.voucher.number}</button>,
    ...movementCells(entry).map(value => value.toLocaleString('vi-VN')),
    <b>{entry.balance.toLocaleString('vi-VN')}</b>,
    <MovementNote line={entry.line} note={entry.voucher.note} />,entry.actor,
  ]);
  return <Modal size="xl" placement="right" className="rcfg-history-detail-modal stock-card" title={title} guardUnsaved={false} onClose={close}>
    <div className="stock-meta">{lotId && lot && <><Status lot={lot} day={p.to} /><span>Hạn dùng {date(lot.expiry)}</span></>}
      <span className="hint">Đơn vị tính</span><b>{item.unit}</b>
      {canCompare && !!item.active && lotId && lot?.lot &&
        <button type="button" className="btn ghost sm" onClick={() => navigate('/reagent?lot=' + encodeURIComponent(lotId))}>Lập so sánh</button>}
      {canExempt && <button type="button" className="btn ghost sm" disabled={savingExemption}
        onClick={() => exempt()}>Không yêu cầu so sánh</button>}
      {status?.notRequired && <span className={status.style}>{status.label}</span>}
      {disposed && <span className="hint">Huỷ trong kỳ {qty(sum.disposed)} {item.unit}</span>}
      {adjusted && <span className="hint">Điều chỉnh trong kỳ {qty(sum.adjustment)} {item.unit}</span>}
      <span className="hint">Có thể xuất {qty(lots.reduce((s,l) => s + availableStock(l,p.to),0))} {item.unit}</span></div>
    <div className="stock-summary">
      <StatCard label="Tồn đầu kỳ" value={qty(sum.start)} /><StatCard label="Nhập trong kỳ" value={qty(sum.incoming)} />
      <StatCard label="Xuất trong kỳ" value={qty(sum.outgoing)} /><StatCard label="Tồn cuối kỳ" value={qty(sum.end)} tone="accent" />
    </div>
    <section className="config-shell-main">
      <div className="rcfg-toolbar">
        <TableTitle>Biến động trong kỳ</TableTitle>
        <select aria-label="Chọn lô thẻ kho" value={lotId} onChange={e => choose(e.target.value)}><option value="">Tất cả lô</option>
          {data.lots.filter(l => l.item_id === item.id).map(l => <option key={l.id} value={l.id}>Lô {l.lot || '—'}</option>)}</select>
        <PeriodPicker period={p} today={data.today} change={set} />
        <Exports buildSheet={buildSheet} disabled={!entries.length} sheetName={inventorySheets.card}
          files={reportFilenames(inventorySheets.card,p,item.name)} />
      </div>
      <StockTable key={lotId + periodLabel(p)} variant="stock-ledger" headers={headers} rows={rows} unit="giao dịch"
        empty={valid ? 'Không có biến động trong kỳ.' : 'Kiểm tra khoảng ngày.'} />
    </section>
  </Modal>;
}

export function VoucherDetail({ data, voucher:v, origin, admin, write, close, edit, detail, lineId, repeat, revise, removed }: {
  data: InventoryData; voucher: InventoryVoucher; origin: InventoryVoucher; admin: boolean; write: boolean;
  close: () => void; edit: (d: EditorDraft) => void; detail: (id: string, lineId?: string) => void;
  lineId: string; repeat: (next: MovementStart) => void; revise: (next: MovementStart) => void; removed: () => void;
}) {
  const linked = data.vouchers.find(a => a.reverse_of === v.id || a.id === v.reverse_of);
  const prior = data.vouchers.find(a => a.id === v.replaces_id);
  const next = data.vouchers.find(a => a.replaces_id === v.id);
  const lines = data.lines.filter(l => l.voucher_id === v.id);
  const multiple = lines.length > 1;
  const ordinary = v.kind === 'in' || v.kind === 'out';
  const lineIds = new Set(lines.map(line => line.id));
  const used = data.usages.some(u => lineIds.has(u.line_id));
  const index = multiple ? lines.findIndex(l => l.id === lineId) : 0;
  const original = lines[index];
  const lots = new Map(data.lots.map(l => [l.id, l]));
  const items = new Map(data.items.map(i => [i.id, i]));
  const lot = original && lots.get(original.lot_id);
  const item = lot && items.get(lot.item_id);
  const compact = !multiple && ordinary && !!item && !!lot;
  const canCopy = write && ordinary && !!item?.active && !!lot;
  const correct = write && !linked && !used && (admin || !v.correction);
  const locks = countLocks(data);
  const lock = (ordinary || v.kind === 'dispose' || v.kind === 'opening') && lot && locks.get(lot.id);
  const locked = lock && v.day <= lock.day;
  const canChange = correct && admin && ordinary && !!lot && !locked;
  const canSelect = multiple && ordinary && write;
  const canRequest = correct && !admin && (ordinary || v.kind === 'dispose' || v.kind === 'opening') &&
    !lines.some(l => v.day <= (locks.get(l.lot_id)?.day ?? ''));
  // Phiếu xuất huỷ được huỷ tại ngày gốc nên cũng tuân theo mốc chốt kiểm kê.
  const canReverse = correct && admin && (v.kind === 'opening' || (v.kind === 'dispose' && !locked));
  const target = multiple ? 'dòng ' + original?.position : 'phiếu';

  function prepare(editing: boolean) {
    if (!lot || (v.kind !== 'in' && v.kind !== 'out')) return;
    const usable = editing || v.kind === 'in' || stockLedger(data,'',data.today).lots.some(l => l.id === lot.id && availableStock(l,data.today) > 0);
    const start: MovementStart = { kind:v.kind,day:editing ? v.day : data.today,note:v.note,line:{
      itemId:lot.item_id,lot:usable ? lot.lot : '',expiry:usable ? lot.expiry : '',quantity:String(Math.abs(original.delta)/1000),
    }};
    if (editing) revise({...start,edit:{
      voucherId:v.id, lineId:original.id, lotId:lot.id, position:original.position, number:v.number, multiple,
    }});
    else repeat(start);
  }

  const { busy:resolving,run:resolve } = useAsyncAction(async (outcome: 'rejected' | 'adjustment') => {
    if (!admin || !v.correction) return;
    const adjustment = outcome === 'adjustment';
    const label = adjustment ? 'Chuyển sang phiếu bù' : 'Từ chối';
    const reason = await reasonDialog({title:label + ' · ' + v.number,label:'Lý do xử lý',minLength:1,confirmLabel:label,
      message:adjustment ? 'Đóng đề nghị và giữ nguyên phiếu gốc. Cần lập phiếu bù riêng để điều chỉnh tồn kho.'
        : 'Từ chối đề nghị sửa và giữ nguyên phiếu gốc?'});
    if (!reason) return;
    try {
      const result = await window.qcApi.saveInventoryAdmin({requestId:uid() + uid(),revision:data.revision,
        draft:{kind:'resolveRequest',voucherId:v.id,outcome,reason}});
      if (!result.ok) throw Error(result.error.message);
      showToast('Đã xử lý đề nghị sửa phiếu ' + v.number + '.');
      removed();
    } catch (e) { await errorDialog((e as Error).message,{title:'Chưa xử lý được đề nghị sửa phiếu'}); }
  });
  const { busy:removing,run:remove } = useAsyncAction(async () => {
    if (!canChange || !item || !lot) return;
    const confirmed = await confirmDialog(
      `Xoá giao dịch ${v.kind === 'in' ? 'nhập' : 'xuất'} ${qty(Math.abs(original.delta))} ${item.unit} ${original.item_name}${lot.lot ? ' · Lô ' + lot.lot : ''}? ` +
        (multiple ? 'Các dòng khác vẫn được giữ. ' : '') + 'Kho sẽ tính lại số dư và lưu phiếu gốc để tra cứu.',
      {title:'Xoá ' + target + ' · ' + v.number, intent:'delete', confirmLabel:'Xác nhận xoá', danger:true},
    );
    if (!confirmed) return;
    try {
      const result = await window.qcApi.saveInventoryAdmin({requestId:uid() + uid(),revision:data.revision,
        draft:{kind:'deleteMovement',voucherId:v.id,lineId:original.id}});
      if (!result.ok) return errorDialog(result.error.message,{title:'Chưa xoá được giao dịch'});
      showToast('Đã xoá giao dịch trên phiếu ' + v.number + '.');
      removed();
    } catch (e) { await errorDialog((e as Error).message,{title:'Chưa xoá được giao dịch'}); }
  });

  const busy = resolving || removing;
  const recorded = new Date(origin.created_at).toLocaleString('vi-VN');
  const authors = <>
    <div><dt>Người tạo phiếu</dt><dd>{origin.actor || '—'}</dd></div>
    <div><dt>Thời gian tạo</dt><dd><time dateTime={origin.created_at}>{recorded}</time></dd></div>
    {origin.id !== v.id && <>
      <div><dt>Người sửa gần nhất</dt><dd>{v.actor || '—'}</dd></div>
      <div><dt>Thời gian sửa gần nhất</dt><dd><time dateTime={v.created_at}>{new Date(v.created_at).toLocaleString('vi-VN')}</time></dd></div>
    </>}
  </>;
  const links = <>
    {prior && <button className="stock-link" onClick={() => detail(prior.id)}>Thay cho phiếu {prior.number}</button>}
    {next && <button className="stock-link" onClick={() => detail(next.id)}>Phiếu thay thế · {next.number}</button>}
    {linked && <button className="stock-link" onClick={() => detail(linked.id)}>{v.reverse_of ? 'Phiếu gốc' : linked.kind === 'void' ? 'Phiếu huỷ' : 'Phiếu đảo'} · {linked.number}</button>}
  </>;
  return <Modal title={stockKinds[v.kind] + ' · ' + v.number} size={compact ? 'md' : 'xl'} placement="right"
    className={'rcfg-history-detail-modal stock-card stock-voucher' + (compact ? ' stock-item-detail' : '')}
    guardUnsaved={false} busy={busy} onClose={close} footer={(canChange || canRequest || canReverse || canCopy) && <>
      {canChange && <button className="btn ghost stock-item-remove" disabled={busy} onClick={() => remove()}>
        <RowActionIcon kind="delete" />Xoá {target}
      </button>}
      {(canRequest || canReverse) && <button className="btn ghost" onClick={() => edit({kind:canReverse ? 'reverse' : 'request',voucherId:v.id,reason:''})}>
        {canReverse ? v.kind === 'dispose' ? 'Huỷ phiếu' : 'Đảo phiếu' : 'Đề nghị sửa phiếu'}
      </button>}
      {canCopy && <button className={canChange ? 'btn ghost' : 'btn teal'} disabled={busy} onClick={() => prepare(false)}>
        {multiple ? 'Lập mới từ dòng ' + original.position : 'Lập mới tương tự'}
      </button>}
      {canChange && <button className="btn teal" disabled={busy} onClick={() => prepare(true)}>
        <RowActionIcon kind="edit" />Sửa {target}
      </button>}
    </>}>
    {compact ? <section className="config-shell-main">
      <div className="rcfg-toolbar"><TableTitle>{original.item_name}</TableTitle><MovementTag kind={v.kind} /></div>
      <dl className="stock-item-info">
        <div><dt>Ngày</dt><dd>{date(v.day)}</dd></div>
        <div><dt>Số lượng</dt><dd>{qty(Math.abs(original.delta))} {item.unit}</dd></div>
        <div><dt>Mã hàng</dt><dd>{item.source_code || item.code}</dd></div>
        <div><dt>Nhóm</dt><dd>{item.category}</dd></div>
        {!!item.track_lot && <div><dt>Số lô</dt><dd>{lot.lot || '—'}</dd></div>}
        {!!item.track_expiry && <div><dt>Hạn dùng</dt><dd>{date(original.expiry_snapshot ?? lot.expiry)}</dd></div>}
        {authors}
        <div className="stock-wide"><dt>Ghi chú</dt><dd><MovementNote line={original} note={v.note} /></dd></div>
        {v.recipient && <div className="stock-wide"><dt>Nơi nhận</dt><dd>{v.recipient}</dd></div>}
      </dl>
    </section> : <>
      <div className="stock-meta"><b>{date(v.day)}</b>
        {!ordinary && <><span>{v.actor}</span><span>Ghi lúc {recorded}</span></>}
        {v.recipient && <span>Nơi nhận · {v.recipient}</span>}{v.note && <span>Ghi chú · {v.note}</span>}
      </div>
      {ordinary && <dl className="stock-item-info stock-voucher-authors">{authors}</dl>}
    </>}
    {(prior || next || linked) && <div className="stock-meta">{links}</div>}
    {linked?.kind === 'void' && <div className="hint">{v.kind === 'count' ? 'Đã huỷ chốt' : v.kind === 'dispose' ? 'Đã huỷ phiếu' : next ? 'Đã thay thế' : 'Đã xoá'} · {linked.actor}{linked.note && ' · ' + linked.note}</div>}
    {lock && locked && !linked && <div className="hint">Lô đã chốt kiểm kê ngày {date(lock.day)} · {lock.number}</div>}
    {v.kind === 'count' && !linked && <div className="hint">Xem số thực đếm và quản lý phiếu tại thẻ Kiểm kê.</div>}
    {v.source_id && <div className="hint">Excel · Dòng {v.source_row} · {v.source_name} · {v.source_id}</div>}
    {v.correction_result && <div className="hint" style={{whiteSpace:'pre-line'}}>Kết quả xử lý · {v.correction_result}</div>}
    {v.correction && <div className="stock-meta">Đề nghị sửa · {v.correction}
      {admin && <>
        <button className="btn ghost" disabled={busy} onClick={() => resolve('rejected')}>Từ chối</button>
        <button className="btn ghost" disabled={busy} onClick={() => resolve('adjustment')}>Chuyển sang phiếu bù</button>
      </>}
    </div>}
    {used && <div className="hint">Phiếu đã ghi sổ sử dụng nên không thể sửa hoặc xoá.</div>}
    {!compact && <section className="config-shell-main">
      <StockTable key={v.id} active={index} clearSelection={() => detail(v.id)}
        headers={['Mặt hàng','Số lô','Hạn dùng','ĐVT','Biến động']} unit="dòng" rows={tableRows(lines, l => {
        const lot = lots.get(l.lot_id)!;
        const item = items.get(lot.item_id)!;
        const name = canSelect ? <button className="stock-link" aria-pressed={l.id === lineId}
          aria-label={'Chọn dòng ' + l.position + ' · ' + l.item_name} disabled={busy}
          onClick={() => detail(v.id,l.id)}>{l.item_name}</button> : <b>{l.item_name}</b>;
        const lotCell = l.is_first_out ? <>{lot.lot}<div><MovementNote line={l} note="" /></div></> : lot.lot || '—';
        return [name,lotCell,date(l.expiry_snapshot ?? lot.expiry),item.unit,<b>{qty(l.delta)}</b>];
      })} />
    </section>}
  </Modal>;
}
