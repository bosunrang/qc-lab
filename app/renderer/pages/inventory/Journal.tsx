import { useEffect, useState, type ReactNode } from 'react';
import type { InventoryData, InventoryVoucher } from '../../../shared/qc-api';
import { daysLeft, stockLedger } from '../../../main/domain/inventory';
import { reportFilenames } from '../../lib/report-filenames';
import { type JournalKind, journalNames, journalTitle } from '../../../main/domain/inventory-report-names';
import { RowActionButton } from '../../components/RowActionButton';
import { MoreActions } from '../../components/MoreActions';
import { SpreadsheetIcon } from '../../components/BtnIcons';
import { PrintIcon } from '../../components/PrintIcon';
import { downloadBlob, printHtmlToPdf } from '../../lib/export';
import { loadPrintIdentity, type PrintIdentity } from '../../lib/print-document';
import { errorDialog } from '../../state/dialog-store';
import { normalizeSearchText } from '../../lib/search-options';
import { TableTitle } from '../../components/TableTitle';
import { inventoryPrint } from './print';
import { ControlReportDrawer } from './ControlReportDrawer';
import { controlEntries } from './control-report';
import { movementNote } from './movement-note';
import { date, Icon, type Movement, movementLabel, MovementNote, MovementTag, type Period, periodLabel, PeriodPicker, qty, StockTable } from './Shared';

const columns = ['Ngày','Người thực hiện','Mặt hàng','ĐVT','Mã hàng','Nhóm','Loại','Số lô','Hạn dùng','Số lượng','Ghi chú',''];
const filters = [['','Tất cả'],['in','Nhập'],['out','Xuất'],['dispose','Huỷ']] as const;
type JournalFormat = 'excel' | 'pdf' | 'control';

function JournalExports({ disabled, controlCount, onExport }: {
  disabled: boolean; controlCount?: number; onExport: (format: JournalFormat) => Promise<void>;
}) {
  return <MoreActions label="Xuất báo cáo nhập xuất" items={[
    { label: 'In PDF', icon: <PrintIcon />, disabled, run: () => onExport('pdf') },
    { label: 'Xuất Excel', title: 'Xuất tất cả giao dịch sau lọc', icon: <SpreadsheetIcon />, disabled, run: () => onExport('excel') },
    ...(controlCount === undefined ? [] : [{
      label: 'Sổ kiểm soát VTTH', separate: true, disabled: disabled || !controlCount,
      icon: <Icon path="M5 3h15v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm-2 16a2 2 0 0 1 2-2h15M8 7h7M8 11h5" />,
      title: controlCount ? 'Lập sổ theo các phiếu xuất đã lọc' : 'Không có phiếu xuất còn hiệu lực',
      run: () => onExport('control'),
    }]),
  ]} />;
}

function journalView(data: InventoryData, entries: Movement[], archive: Movement[], originOf: (v:InventoryVoucher) => InventoryVoucher, query:string, kind:JournalKind) {
  const reversed = new Set(data.vouchers.map(v => v.reverse_of));
  const archived = new Set(data.vouchers.filter(v => v.kind === 'void').map(v => v.reverse_of));
  const replaced = new Set(data.vouchers.map(v => v.replaces_id));
  function statusOf(v: Movement['voucher']) {
    if (replaced.has(v.id)) return 'Đã thay thế';
    if (archived.has(v.id)) return v.kind === 'count' ? 'Đã huỷ chốt' : v.kind === 'dispose' ? 'Đã huỷ phiếu' : 'Đã xoá';
    if (reversed.has(v.id)) return 'Đã đảo';
    return v.correction ? 'Đề nghị sửa' : v.correction_result ? 'Đã xử lý đề nghị' : '';
  }
  // Chỉ tra phiếu cũ khi tìm đúng số phiếu hoặc trạng thái, tránh lẫn vào giao dịch đang có hiệu lực.
  const term = normalizeSearchText(query);
  const history = term ? entries.concat(archive.filter(({voucher}) =>
    normalizeSearchText(voucher.number) === term || normalizeSearchText(statusOf(voucher)) === term)) : entries;
  // Giữ thứ tự các dòng trong cùng phiếu khi xuất báo cáo.
  const visible = history.filter(({voucher}) => !kind || kind === voucher.kind)
    .sort((a,b) => b.voucher.day.localeCompare(a.voucher.day) || b.voucher.seq-a.voucher.seq || a.line.position-b.line.position);
  const outgoing = kind === 'out' ? controlEntries(visible,reversed) : undefined;
  function journalRow(entry: Movement) {
    const v = entry.voucher;
    const ordinary = v.kind === 'in' || v.kind === 'out' || v.kind === 'dispose';
    return {
      ...entry, actor: originOf(v).actor, label: movementLabel(v.kind),
      quantity: ordinary ? Math.abs(entry.line.delta) : entry.line.delta,
      status: statusOf(v), active: !reversed.has(v.id),
    };
  }
  return { visible, outgoing, journalRow };
}

export function Journal({ data, pending, page, changePage, setControlOpen, savedLineId, entries, archive, originOf, selectedLine, period, setPeriod, valid, query, setQuery, kind, setKind, actions, detail, comparisonLink }: {
  comparisonLink: (lot: Movement['lot']) => ReactNode;
  data: InventoryData; savedLineId?: string; entries: Movement[]; archive: Movement[]; period: Period; setPeriod: (p: Period) => void; valid: boolean;
  originOf: (v: InventoryVoucher) => InventoryVoucher;
  query: string; setQuery: (v: string) => void; kind: JournalKind; setKind: (v: JournalKind) => void;
  actions: ReactNode; pending: boolean; page:number; changePage: (page:number) => void; setControlOpen: (open:boolean) => void;
  selectedLine: string; detail: (voucher: string, line: string) => void;
}) {
  const [lastHighlight, setLastHighlight] = useState('');
  const highlight = savedLineId === lastHighlight ? '' : savedLineId;
  const [controlIdentity,setControlIdentity] = useState<PrintIdentity>();
  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setLastHighlight(highlight),3200);
    return () => window.clearTimeout(timer);
  },[highlight]);
  const { visible, outgoing, journalRow } = journalView(data,entries,archive,originOf,query,kind);
  function open(index: number) {
    const { voucher, line } = visible[index];
    detail(voucher.id,line.id);
  }
  async function exportReport(format: JournalFormat) {
    if (!valid || !visible.length) return;
    try {
      if (format === 'control') {
        if (kind === 'out' && (data.journal?.active ?? outgoing?.length)) {
          setControlIdentity(await loadPrintIdentity('vtth'));
          setControlOpen(true);
        }
        return;
      }
      // Báo cáo phải bao gồm toàn bộ bộ lọc và đúng phiên bản đang xem.
      let rows;
      if (data.journal) {
        const result = await window.qcApi.getInventory();
        if (!result.ok) throw new Error(result.error.message);
        if (result.data.revision !== data.revision || result.data.today !== data.today)
          throw new Error('Kho hoặc ngày làm việc đã thay đổi. Hãy tải lại trước khi xuất.');
        const ledger = stockLedger(result.data,period.from,period.to);
        const all = journalView(result.data,ledger.movements,ledger.archived,v => ledger.origins.get(v.id) ?? v,'',kind);
        rows = all.visible.map(all.journalRow);
      } else rows = visible.map(journalRow);
      const dates = periodLabel(period);
      const search = query.trim();
      const title = journalTitle(journalNames[kind]);
      const files = reportFilenames(title, period);
      const subtitle = search ? dates + ' · Tìm kiếm “' + search + '”' : dates;
      if (format === 'pdf') {
        const html = await inventoryPrint({
          title, subtitle,
          headers: [columns[0], 'Số phiếu', ...columns.slice(1, -1)],
          rows: rows.map(({ voucher, actor, line, lot, label, status, quantity }) => [
            date(voucher.day), voucher.number, actor, line.item_name, lot.item.unit,
            lot.item.source_code || lot.item.code, lot.item.category, [label, status].filter(Boolean).join(' · '),
            lot.lot || '—', date(lot.expiry), qty(quantity), movementNote(line,voucher.note),
          ]),
        }, [4, 8, 9, 10, 15, 5, 7, 7, 7, 7, 8, 6, 7]);
        const message = await printHtmlToPdf(html, files.pdf, { pageNumbers: true });
        if (message) throw new Error(message);
        return;
      }
      const { buildJournalExcel } = await import('./inventory-excel');
      const report = await buildJournalExcel({ title, subtitle, rows });
      downloadBlob(report, files.xlsx);
    } catch (e) {
      await errorDialog(e instanceof Error ? e.message : 'Không tạo được tệp báo cáo.', { title: 'Chưa xuất được báo cáo' });
    }
  }
  function render(index: number) {
    const { voucher:v, line, lot, actor, quantity, status } = journalRow(visible[index]);
    const left = daysLeft(lot.expiry,data.today);
    return [
      date(v.day),actor || '—',
      <><b>{line.item_name}</b>
        <div className="hint stock-journal-meta">{[lot.item.source_code || lot.item.code, lot.item.category].filter(Boolean).join(' · ')}</div>
        {status && <div className="hint">{status}</div>}</>,
      lot.item.unit,lot.item.source_code || lot.item.code,lot.item.category,
      <MovementTag kind={v.kind} />,
      lot.lot || '—',
      <span className={left === null || left > 30 ? undefined : left < 0 ? 'stock-expired' : 'stock-soon'}>{date(lot.expiry)}</span>,
      <b>{qty(quantity)}</b>,
      <><span><MovementNote line={line} note={v.note} /></span>{line.is_first_out && comparisonLink(lot)}</>,
      <RowActionButton kind="detail" className="stock-inspect" aria-haspopup="dialog" aria-expanded={selectedLine === line.id}
        label={`Chi tiết ${v.number} · ${line.item_name}${lot.lot ? ' · Lô ' + lot.lot : ''}`}
        onClick={e => { e.stopPropagation(); open(index); }} />,
    ];
  }
  return <>
    <div className="rcfg-toolbar stock-log-toolbar">
      <TableTitle>Lịch sử nhập xuất</TableTitle>
      <div className="stock-log-filters">
        <div className="dayseg" role="group" aria-label="Lọc giao dịch">
          {filters.map(([value,label]) => <button key={value} className={kind === value ? 'on' : ''} aria-pressed={kind === value}
            onClick={() => setKind(value)}>{label}</button>)}
        </div>
        <div className="stock-period"><PeriodPicker variant="journal" period={period} today={data.today} change={setPeriod} /></div>
        <input type="search" className="search-input" aria-label="Tìm trong kho" placeholder="Tìm tên, mã, số lô, số phiếu…" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      <div className="stock-log-actions">
        {actions}
        <JournalExports disabled={!valid || !visible.length} controlCount={kind === 'out' ? data.journal?.active ?? outgoing?.length : undefined} onExport={exportReport} />
      </div>
    </div>
    <StockTable key={JSON.stringify([period,query,kind])} variant="stock-journal" numbered={false} onRowClick={open}
      paging={{ page, ...(!pending && data.journal), change:changePage }}
      active={highlight ? visible.findIndex(e => e.line.id === highlight) : -1}
      headers={columns} rows={{length:valid ? visible.length : 0,render}} unit="giao dịch" empty={pending ? 'Đang tải giao dịch…' : !valid ? 'Kiểm tra khoảng ngày. Ngày kết thúc không được sau hôm nay.'
        : !data.journal && !data.lines.length ? 'Chưa có giao dịch nhập xuất.' : undefined} />
    {!data.journal && controlIdentity && outgoing && <ControlReportDrawer identity={controlIdentity} entries={outgoing} period={period}
      query={query.trim()} vouchers={data.vouchers} close={() => { setControlIdentity(undefined); setControlOpen(false); }} />}
  </>;
}
