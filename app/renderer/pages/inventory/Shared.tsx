import { lotExpiry } from './lot-expiry';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { JOURNAL_PAGE_SIZE, daysLeft, stockDay, stockKinds, stockLedger, stockTotals, validDay } from '../../../main/domain/inventory';
import { DateField } from '../../components/DateField';
import { Pagination, pageBounds } from '../../components/Pagination';
import { AsyncButton } from '../../components/AsyncButton';
import { SpreadsheetIcon } from '../../components/BtnIcons';
import { PrintIcon } from '../../components/PrintIcon';
import { exportTableXlsx, printHtmlToPdf } from '../../lib/export';
import { errorDialog } from '../../state/dialog-store';
import { inventoryPrint } from './print';
import { movementNote, newLotLabel } from './movement-note';

export type LotBalance = ReturnType<typeof stockLedger>['lots'][number];
type LedgerEntry = ReturnType<typeof stockLedger>['movements'][number];
export type Movement = Pick<LedgerEntry, 'voucher' | 'line'> & { lot: Pick<LotBalance,'id'|'item_id'|'lot'|'expiry'|'item'> };
export const qty = (n: number) => (n / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
export const date = (day: string) => day ? day.split('-').reverse().join('/') : '—';
export const movementIcons = {
  in: 'M12 2v14m-5-5 5 5 5-5M4 16v4h16v-4',
  out: 'M12 16V2m-5 5 5-5 5 5M4 16v4h16v-4',
  dispose: 'M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3',
};
export function Icon({ path }: { path: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

export function totals(lots: LotBalance[]) {
  const sum = stockTotals();
  for (const l of lots) {
    sum.start += l.start;
    sum.incoming += l.incoming;
    sum.outgoing += l.outgoing;
    sum.disposed += l.disposed;
    sum.adjustment += l.adjustment;
    sum.end += l.end;
  }
  return sum;
}

export function expiryStatus(l: LotBalance, day: string) {
  return lotExpiry(l.end, l.item.track_expiry, daysLeft(l.expiry, day));
}

// Dùng chung nhóm hạn dùng cho số đếm, danh sách lọc và trang tổng quan.
export function groupStockLots(lots: LotBalance[], day: string) {
  const groups: LotBalance[][] = [[],[],[],[]];
  for (const lot of lots) {
    if (!lot.end) continue;
    groups[0].push(lot);
    const { key } = expiryStatus(lot,day);
    if (key > 0) groups[key].push(lot);
  }
  return groups;
}

export function Status({ lot, day }: { lot: LotBalance; day: string }) {
  const state = expiryStatus(lot, day);
  return <span className={'tag ' + state.tone}>{state.label}</span>;
}

export const movementLabel = (kind: Movement['voucher']['kind']) =>
  kind === 'in' ? 'Nhập' : kind === 'out' ? 'Xuất' : stockKinds[kind];

export function MovementNote({ line, note }: { line: Movement['line']; note: string }) {
  const text = movementNote(line,note);
  if (!line.is_first_out) return text || '—';
  return <><span className="stock-new-lot">{text.slice(0,newLotLabel.length)}</span>{text.slice(newLotLabel.length)}</>;
}

export function MovementTag({ kind }: { kind: Movement['voucher']['kind'] }) {
  return <span className={kind === 'in' ? 'tag ok' : kind === 'out' ? 'pill info' : 'tag none'}>
    {movementLabel(kind)}
  </span>;
}

export type Period = { mode: 'today' | 'month' | 'year' | 'range' | 'all'; from: string; to: string };
function initialPeriod(today: string): Period {
  return { mode: 'month', from: today.slice(0,7) + '-01', to: today };
}
export function currentPeriod(mode: 'today' | 'all', today: string): Period {
  return { mode, from: mode === 'today' ? today : '', to: today };
}
export const periodLabel = (p: Period) => (p.from ? date(p.from) + ' – ' : 'Đến ') + date(p.to);
export const periodValid = (p: Period, today: string) => (p.mode === 'all' || validDay(p.from)) && validDay(p.to) && p.from <= p.to && p.to <= today;
export function PeriodPicker({ period, today, change, variant = 'standard' }: {
  period: Period; today: string; change: (p: Period) => void; variant?: 'standard' | 'journal' | 'stock';
}) {
  const { mode, from, to } = period;
  const label = mode === 'year' ? 'Năm ' + from.slice(0,4) : 'Tháng ' + from.slice(5,7) + '/' + from.slice(0,4);
  function pick(key: string) {
    const [year, month] = key.split('-').map(Number);
    const last = stockDay(new Date(year, month || 12, 0, 12));
    change({ mode: month ? 'month' : 'year', from: key + (month ? '-01' : '-01-01'), to: last > today ? today : last });
  }
  return <>
    <select aria-label="Kỳ xem" value={mode} onChange={e => {
      const m = e.target.value;
      if (m === 'today' || m === 'all') change(currentPeriod(m,today));
      if (m === 'range') change({ ...initialPeriod(today), mode: m });
      if (m === 'year' || m === 'month') pick(today.slice(0,m === 'year' ? 4 : 7));
    }}>
      {variant === 'journal' && <option value="today">Hôm nay</option>}
      {variant === 'stock' && <option value="all">Toàn bộ</option>}
      {variant === 'standard' && <>
        <option value="month">{mode === 'month' ? label : 'Theo tháng'}</option>
        <option value="year">{mode === 'year' ? label : 'Theo năm'}</option>
      </>}
      <option value="range">Khoảng ngày</option>
      {variant !== 'stock' && <option value="all">Toàn bộ</option>}
    </select>
    {variant === 'standard' && (mode === 'month' || mode === 'year') && <div className="stock-step">
      {[-1,1].map(step => <button type="button" className="row-action" key={step} aria-label={step < 0 ? 'Kỳ trước' : 'Kỳ sau'}
        disabled={step === 1 && to === today || step < 0 && from <= '1900-01-01'} onClick={() => {
          const start = new Date(from + 'T12:00:00');
          start.setMonth(start.getMonth() + step * (mode === 'year' ? 12 : 1));
          pick(stockDay(start).slice(0, mode === 'year' ? 4 : 7));
        }}><Icon path={step < 0 ? 'm15 18-6-6 6-6' : 'm9 6 6 6-6 6'} /></button>)}
    </div>}
    {mode === 'range' && <>
      <DateField ariaLabel="Từ ngày" value={from} onChange={v => change({ ...period, from: v })} />
      <DateField ariaLabel="Đến ngày" value={to} onChange={v => change({ ...period, to: v })} />
    </>}
    {to !== today && variant !== 'journal' && periodValid(period,today) && <span className="hint">Chốt {date(to)}</span>}
  </>;
}

export type StockRows = { length: number; render: (index: number) => ReactNode[] };
const emptyRows: StockRows = { length: 0, render: () => [] };

// Tính số dư và xuất báo cáo trên toàn bộ kết quả, chỉ dựng ô cho trang đang xem.
export function tableRows<T>(list: readonly T[], render: (value: T, index: number) => ReactNode[]): StockRows {
  return { length: list.length, render: index => render(list[index], index) };
}

export function StockTable({ headers, rows = emptyRows, unit, empty, active = -1, variant = '', numbered = true, hideSinglePage, onRowClick, selectAll, paging, clearSelection }: {
  paging?: { page:number; total?:number; change:(page:number) => void };
  clearSelection?: () => void;
  headers: string[]; rows?: StockRows;
  unit: string; empty?: ReactNode; active?: number; variant?: string;
  numbered?: boolean; hideSinglePage?: boolean; onRowClick?: (index: number) => void; selectAll?: ReactNode;
}) {
  const pageSize = JOURNAL_PAGE_SIZE;
  const [index, setIndex] = useState(() => 1 + Math.floor(Math.max(0,active) / pageSize));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active >= 0) ref.current?.querySelector('.stock-current')?.scrollIntoView({ block:'nearest' });
  },[active]);
  const total = paging?.total ?? rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(paging?.page ?? index, pageCount);
  const start = paging?.total !== undefined ? 0 : (page - 1) * pageSize;
  const pageRows = Array.from({ length: Math.min(pageSize, rows.length - start) }, (_, i) => rows.render(start + i));
  return <>
    <div className="panel rcfg-list" ref={ref}>
      <table className={'stock-table ' + variant}>
        <thead><tr>{numbered && <th className="num">STT</th>}{headers.map((h,i) => <th key={h} aria-label={h ? undefined : 'Chi tiết'}>{i === 0 && selectAll ? selectAll : h}</th>)}</tr></thead>
        <tbody>{pageRows.map((cells,i) => <tr key={start + i} className={active === start + i ? 'stock-current' : undefined}
          onClick={onRowClick ? () => onRowClick(start + i) : undefined}>
          {numbered && <td className="num">{start + i + 1}</td>}{cells.map((cell,j) => <td key={headers[j]}>{cell}</td>)}
        </tr>)}</tbody>
      </table>
      {!rows.length && <div className="stock-empty">{empty || 'Không có dữ liệu phù hợp với bộ lọc.'}</div>}
    </div>
    {(!hideSinglePage || pageCount > 1) && <Pagination footer page={page} pageCount={pageCount} {...pageBounds(page,pageSize,total)} total={total} unit={unit}
      label={'Phân trang ' + unit} onPageChange={n => {
        clearSelection?.();
        if (paging) paging.change(n);
        else setIndex(n);
        ref.current?.scrollTo(0,0);
      }} />}
  </>;
}

export type Sheet = { title: string; subtitle: string; headers: string[]; rows: (string | number)[][]; usage?: boolean; signatures?: string[] };
export function Exports({ buildSheet, disabled, sheetName, excelFilename }: {
  buildSheet: () => Sheet; disabled: boolean; sheetName: string; excelFilename: string;
}) {
  async function run(print: boolean) {
    try {
      const sheet = buildSheet();
      const file = sheet.title.replace(/[<>:"/\\|?*]/g, '-').slice(0,110);
      const message = print ? await printHtmlToPdf(await inventoryPrint(sheet), file + '.pdf', { pageNumbers: true })
        : await exportTableXlsx(sheetName, ['STT',...sheet.headers], sheet.rows.map((r,i) => [i + 1,...r]), excelFilename);
      if (message) await errorDialog(message, { title: 'Chưa xuất được báo cáo' });
    } catch (e) { await errorDialog((e as Error).message, { title: 'Chưa xuất được báo cáo' }); }
  }
  return <>
    <AsyncButton className="btn ghost" disabled={disabled} onClick={() => run(false)}><SpreadsheetIcon />Xuất Excel</AsyncButton>
    <AsyncButton className="btn teal" disabled={disabled} onClick={() => run(true)}><PrintIcon />In PDF</AsyncButton>
  </>;
}
