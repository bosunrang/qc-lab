import { useMemo, useState } from 'react';
import type { InventoryCount, InventoryData, InventoryVoucher } from '../../../shared/qc-api';
import { affectedCountDrafts, countIssue } from '../../../main/domain/inventory-count';
import { reportFilenames } from '../../lib/report-filenames';
import { inventorySheets } from '../../../main/domain/inventory-report-names';
import { uid } from '../../../main/domain/text-utils';
import { useAsyncAction } from '../../components/AsyncButton';
import { SpreadsheetIcon } from '../../components/BtnIcons';
import { Modal } from '../../components/Modal';
import { MoreActions } from '../../components/MoreActions';
import { PrintIcon } from '../../components/PrintIcon';
import { TableTitle } from '../../components/TableTitle';
import { normalizeSearchText } from '../../lib/search-options';
import { downloadBlob, printHtmlToPdf } from '../../lib/export';
import { confirmDialog, errorDialog, reasonDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { CountEditor, countHeaders as headers, Difference } from './CountEditor';
import { inventoryPrint } from './print';
import { date, qty, StockTable, tableRows } from './Shared';

type Props = { data:InventoryData; admin:boolean; write:boolean; reload:() => Promise<void> };
const labels = { draft:'Nháp', discarded:'Đã huỷ nháp', closed:'Đã chốt', cancelled:'Đã huỷ chốt' };
const tones = { draft:'warn', discarded:'none', closed:'ok', cancelled:'none' };
const time = (s:string) => new Date(s).toLocaleString('vi-VN');

function describe(count: InventoryCount, voucher?: InventoryVoucher, cancelled?: InventoryVoucher) {
  const state: keyof typeof labels = count.cancelled_at ? 'discarded' : cancelled ? 'cancelled' : voucher ? 'closed' : 'draft';
  const number = voucher?.number ?? 'Nháp · ' + date(count.day);
  const counted = count.rows.filter(r => r.actual !== null);
  const differences = counted.filter(r => r.actual !== r.book);
  return { count,voucher,cancelled,state,number,done:counted.length,differences:differences.length };
}
type RecordView = ReturnType<typeof describe>;

function CountStatus({ state }: { state: RecordView['state'] }) {
  return <span className={'tag ' + tones[state]}>{labels[state]}</span>;
}

export function StockCounts({ data, admin, write, reload }: Props) {
  const [selected,select] = useState('');
  const [editing,edit] = useState(false);
  const [query,search] = useState('');
  const [status,filter] = useState('');
  const records = useMemo(() => {
    const vouchers = new Map(data.vouchers.map(v => [v.id,v]));
    const cancelled = new Map(data.vouchers.map(v => [v.reverse_of,v]));
    return data.counts.map(c => describe(c,c.voucher_id ? vouchers.get(c.voucher_id) : undefined,
      c.voucher_id ? cancelled.get(c.voucher_id) : undefined))
      .sort((a,b) => b.count.day.localeCompare(a.count.day) || b.count.updated_at.localeCompare(a.count.updated_at));
  },[data]);
  const term = normalizeSearchText(query);
  const visible = records.filter(({count,state,number,voucher}) => (!status || status === state) &&
    (!term || normalizeSearchText([number,count.created_by,count.updated_by,voucher?.actor,count.cancelled_by,count.cancel_reason].join(' ')).includes(term) ||
      count.rows.some(r => normalizeSearchText(r.item_name + ' ' + r.lot).includes(term))));
  const current = records.find(r => r.count.id === selected);
  function close() { select(''); edit(false); }
  return <section className="config-shell-main">
    <div className="rcfg-toolbar">
      <TableTitle>Phiếu kiểm kê</TableTitle>
      <select aria-label="Trạng thái kiểm kê" value={status} onChange={e => filter(e.target.value)}>
        <option value="">Tất cả trạng thái</option>
        {Object.entries(labels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <input type="search" className="search-input" aria-label="Tìm phiếu kiểm kê" placeholder="Tìm số phiếu, mặt hàng, số lô…" value={query} onChange={e => search(e.target.value)} />
      {write && <button className="btn teal" disabled={!data.lots.length} onClick={() => edit(true)}>+ Lập phiếu kiểm kê</button>}
    </div>
    <StockTable variant="stock-counts" key={status + query} headers={['Ngày kiểm kê','Số phiếu','Đã đếm','Lô chênh lệch','Người kiểm kê','Người duyệt','Trạng thái']}
      unit="phiếu" empty={records.length ? undefined : data.lots.length ? 'Chưa có phiếu kiểm kê.' : 'Chưa có lô hàng. Hãy nhập kho trước khi kiểm kê.'}
      onRowClick={i => select(visible[i].count.id)}
      rows={tableRows(visible,({ count,state,done,differences,voucher }) => [
        date(count.day),<button className="stock-link" onClick={e => { e.stopPropagation(); select(count.id); }}>{voucher?.number || 'Xem nháp'}</button>,
        done + '/' + count.rows.length,differences || '—',
        <>{count.updated_by}<div className="hint">{time(count.updated_at)}</div></>,
        voucher?.actor || '—',<CountStatus state={state} />,
      ])} />
    {editing && write && <CountEditor data={data} initial={current?.count} close={close}
      saved={async id => { await reload(); edit(false); select(id); search(''); filter(''); }} />}
    {!editing && current && <CountDetail key={current.count.id} record={current} admin={admin} write={write}
      data={data} edit={() => edit(true)} close={close} reload={reload} />}
  </section>;
}

function CountDetail({record,admin,write,data,edit,close,reload}:Props & {
  record:RecordView; edit:()=>void; close:()=>void;
}) {
  const {count,voucher,cancelled,number,state,done,differences} = record;
  const [openedVersion] = useState(count.row_version);
  const [cancelling,setCancelling] = useState(false);
  const [reason,setReason] = useState('');
  const [requestId] = useState(() => uid()+uid());
  const issue = useMemo(() => {
    if (count.cancelled_at || cancelled || (voucher && !admin)) return '';
    if (count.row_version !== openedVersion) return 'Phiếu vừa được cập nhật. Đóng và mở lại để kiểm tra trước khi xác nhận.';
    return countIssue(data,count);
  },[data,count,openedVersion,cancelled,voucher,admin]);
  const {busy,run} = useAsyncAction(async (discard = false) => {
    if (count.cancelled_at || count.row_version !== openedVersion) return;
    if (discard) {
      if (!write || voucher) return;
      const why = await reasonDialog({title:'Huỷ nháp kiểm kê',label:'Lý do huỷ nháp',minLength:1,confirmLabel:'Huỷ nháp',
        message:'Huỷ nháp ngày ' + date(count.day) + ' của ' + count.updated_by + '? Phiếu vẫn được lưu để tra cứu, tồn kho giữ nguyên.'});
      if (!why) return;
      try {
        const result = await window.qcApi.saveInventory({requestId,revision:data.revision,
          draft:{kind:'cancelCountDraft',id:count.id,reason:why}});
        if (!result.ok) throw Error(result.error.message);
        showToast('Đã huỷ nháp kiểm kê.');
        await reload();
        close();
      } catch (e) { await errorDialog((e as Error).message,{title:'Chưa huỷ được nháp kiểm kê'}); }
      return;
    }
    if (!admin || cancelled || issue || (voucher && !reason.trim())) return;
    const affected = voucher ? [] : affectedCountDrafts(data,count);
    const warning = affected.length ? ' Các nháp cần đối chiếu sau khi chốt gồm ' +
      affected.map(c => date(c.day) + ' · ' + c.updated_by + ' · ' + time(c.updated_at)).join(', ') + '.' : '';
    const confirm = await confirmDialog(voucher
      ? 'Huỷ điều chỉnh của ' + number + ' từ ngày kiểm kê và tính lại các giao dịch sau đó?'
      : 'Chốt ' + count.rows.length + ' lô, trong đó ' + differences + ' lô chênh lệch. Kho sẽ điều chỉnh theo thực đếm và khoá giao dịch của các lô này đến hết ngày ' + date(count.day) + '.' + warning, {
      title:voucher ? 'Huỷ chốt kiểm kê' : 'Chốt kiểm kê', danger:!!voucher,
      confirmLabel:voucher ? 'Xác nhận huỷ chốt' : 'Xác nhận chốt',cancelLabel:'Xem lại',
    });
    if (!confirm) return;
    try {
      const result = await window.qcApi.saveInventoryAdmin({requestId,revision:data.revision,draft:voucher
        ? {kind:'reverse',voucherId:voucher.id,reason} : {kind:'closeCount',id:count.id}});
      if (!result.ok) throw Error(result.error.message);
      showToast(voucher ? 'Đã huỷ chốt kiểm kê.' : 'Đã chốt kiểm kê và cập nhật tồn kho.');
      await reload();
      close();
    } catch (e) { await errorDialog((e as Error).message,{title:'Chưa cập nhật được phiếu kiểm kê'}); }
  });
  const creator = count.created_by !== count.updated_by && 'Lập phiếu · ' + count.created_by + ' · ' + time(count.created_at);
  const discarded = count.cancelled_at && 'Huỷ nháp · ' + count.cancelled_by + ' · ' + time(count.cancelled_at) + ' · ' + count.cancel_reason;
  const info = [discarded,
    'Ngày kiểm kê ' + date(count.day), labels[state], creator, 'Người kiểm kê ' + count.updated_by + ' · ' + time(count.updated_at),
    voucher && 'Duyệt bởi ' + voucher.actor + ' · ' + time(voucher.created_at),
    cancelled && 'Huỷ bởi ' + cancelled.actor + ' · ' + time(cancelled.created_at) + ' · ' + cancelled.note,
  ].filter(Boolean).join('  •  ');
  async function output(pdf:boolean) {
    const title = 'Phiếu kiểm kê · ' + number;
    const files = reportFilenames(inventorySheets.count, count.day, voucher?.number ?? 'Nháp');
    try {
      if (pdf) {
        const html = await inventoryPrint({title,subtitle:info,headers,signatures:['NGƯỜI KIỂM KÊ','NGƯỜI DUYỆT'],
          rows:count.rows.map(r => [r.item_name,r.lot || '—',date(r.expiry),r.unit,r.book/1000,
            r.actual === null ? '' : r.actual/1000,r.actual === null ? '' : (r.actual-r.book)/1000,r.note]),
        },[4,23,10,11,7,9,9,10,17]);
        const error = await printHtmlToPdf(html,files.pdf,{pageNumbers:true});
        if (error) throw Error(error);
      } else {
        const { buildCountExcel } = await import('./inventory-excel');
        downloadBlob(await buildCountExcel(count,title,info,headers),files.xlsx);
      }
    } catch (e) { await errorDialog((e as Error).message,{title:'Chưa xuất được phiếu kiểm kê'}); }
  }
  return <Modal size="xl" className="stock-card stock-control stock-count" title={'Phiếu kiểm kê · ' + number}
    guardUnsaved={cancelling} onClose={close} busy={busy} footer={<>
      <span>{done}/{count.rows.length} lô đã đếm · {differences} lô chênh lệch</span>
      {cancelling && !cancelled ? <>
        <button className="btn ghost" disabled={busy} onClick={() => setCancelling(false)}>Quay lại</button>
        <button className="btn ghost stock-item-remove" disabled={busy || !!issue || !reason.trim()} onClick={() => run()}>Huỷ chốt</button>
      </> : <>
        <button className="btn ghost" disabled={busy} onClick={close}>Đóng</button>
        {write && state === 'draft' && <button className="btn ghost stock-item-remove" disabled={busy || count.row_version !== openedVersion} onClick={() => run(true)}>Huỷ nháp</button>}
        {write && state === 'draft' && <button className="btn ghost" disabled={busy} onClick={edit}>Sửa nháp</button>}
        {admin && state === 'draft' && <button className="btn teal" disabled={busy || !!issue} onClick={() => run()}>Chốt kiểm kê</button>}
        {admin && voucher && !cancelled && <button className="btn ghost stock-item-remove" disabled={busy || !!issue} onClick={() => setCancelling(true)}>Huỷ chốt</button>}
      </>}
    </>}>
    <div className="stock-meta">
      <CountStatus state={state}/><b>{date(count.day)}</b>
      {creator && <span>{creator}</span>}
      <span>Kiểm kê · {count.updated_by} · {time(count.updated_at)}</span>
      {voucher && <span>Duyệt · {voucher.actor} · {time(voucher.created_at)}</span>}
      <MoreActions label="Xuất phiếu kiểm kê" items={[
        { label:'Xuất Excel',icon:<SpreadsheetIcon />,run:()=>output(false) },
        { label:'In PDF',icon:<PrintIcon />,run:()=>output(true) },
      ]}/>
    </div>
    {discarded && <div className="hint">{discarded}</div>}
    {cancelled ? <div className="hint">Huỷ chốt · {cancelled.actor} · {time(cancelled.created_at)} · {cancelled.note}</div>
      : cancelling && <label className="field">Lý do huỷ chốt<input maxLength={1000} disabled={busy} value={reason} onChange={e => setReason(e.target.value)} /></label>}
    {issue && <div role="alert" className="hint">{issue}</div>}
    <section className="config-shell-main stock-control-lines">
      <StockTable headers={headers} unit="lô" hideSinglePage rows={tableRows(count.rows,r => [
        <b>{r.item_name}</b>,r.lot || '—',date(r.expiry),r.unit,qty(r.book),
        r.actual === null ? '—' : qty(r.actual),<Difference actual={r.actual} book={r.book}/>,r.note || '—',
      ])}/>
    </section>
  </Modal>;
}

