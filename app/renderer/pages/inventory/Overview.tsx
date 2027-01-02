import { useMemo, useState } from 'react';
import type { InventoryItem, InventoryVoucher } from '../../../shared/qc-api';
import { Pagination, pageBounds } from '../../components/Pagination';
import { StatCard } from '../../components/StatCard';
import { TableTitle } from '../../components/TableTitle';
import { date, groupStockLots, type LotBalance, type Movement, MovementTag, qty, Status } from './Shared';

type OverviewProps = {
  today: string;
  ledger: { lots: LotBalance[]; movements: Movement[]; origins: Map<string,InventoryVoucher> };
  activeCount: number;
  emptyItems: InventoryItem[];
  hasItems: boolean;
  openCatalog: (filter:'all' | 'active' | 'empty') => void;
  openStock: (alert:1 | 2) => void;
  openJournal: () => void;
  openLot: (lot:LotBalance) => void;
  inspect: (id:string) => void;
  detail: (id:string) => void;
};

// Đọc ngược sổ theo ngày nghiệp vụ. Mỗi phiếu chỉ hiện một lần, không cộng các đơn vị khác nhau.
function recentReceipts(movements: Movement[]) {
  const receipts = new Map<string,{ first:Movement; count:number }>();
  const reversed = new Set<string>();
  for (let i = movements.length - 1; i >= 0; i--) {
    const entry = movements[i];
    const v = entry.voucher;
    if (v.reverse_of) reversed.add(v.reverse_of);
    if ((v.kind !== 'in' && v.kind !== 'out') || reversed.has(v.id)) continue;
    const receipt = receipts.get(v.id);
    if (receipt) {
      receipt.first = entry;
      receipt.count++;
    } else {
      if (receipts.size === 8) break;
      receipts.set(v.id,{ first:entry, count:1 });
    }
  }
  return [...receipts.values()];
}

const pageSize = 20;

export function InventoryOverview({ today, ledger, activeCount, emptyItems, hasItems, openCatalog, openStock,
  openJournal, openLot, inspect, detail }: OverviewProps) {
  const [page,setPage] = useState(1);
  const recent = useMemo(() => recentReceipts(ledger.movements),[ledger.movements]);
  const { attention, expired, soon } = useMemo(() => {
    const attention: { item:InventoryItem; lot?:LotBalance }[] = [];
    const [,expired,soon] = groupStockLots(ledger.lots,today);
    for (const lot of expired.concat(soon)) attention.push({ item:lot.item, lot });
    for (const item of emptyItems) attention.push({ item });
    return { attention, expired:expired.length, soon:soon.length };
  },[ledger.lots,today,emptyItems]);
  const total = attention.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page,pageCount);
  const { from,to } = pageBounds(current,pageSize,total);
  const cards = [
    { label:'Mặt hàng đang quản lý', value:activeCount, tone:'success', click:() => openCatalog('active') },
    { label:'Mặt hàng hết tồn', value:emptyItems.length, tone:'danger', click:() => openCatalog('empty') },
    { label:'Lô sắp hết hạn', value:soon, tone:'warning', click:() => openStock(2), hint:'Còn 0–30 ngày' },
    { label:'Lô đã hết hạn', value:expired, tone:'danger', click:() => openStock(1) },
  ];
  return <>
    <div className="stock-summary">{cards.map(card =>
      <button key={card.label} data-tone={card.tone} onClick={card.click} title={card.hint}>
        <StatCard label={card.label} value={card.value} />
      </button>)}</div>
    <div className="stock-overview">
      <section className="config-shell-main" aria-label="Mặt hàng cần chú ý">
        <div className="rcfg-toolbar">
          <TableTitle>Mặt hàng cần chú ý</TableTitle>
          <span className="hint">{date(today)}</span>
        </div>
        <div className="rcfg-list" key={current}>
          {!total ? <div className="stock-empty">{hasItems ? 'Không có mặt hàng hết tồn hoặc lô cần chú ý.' : <>
            Chưa có mặt hàng trong kho.
            <button className="btn ghost sm" onClick={() => openCatalog('all')}>Mở danh mục</button>
          </>}</div> : <table aria-label="Mặt hàng cần chú ý">
            <thead><tr><th>Mặt hàng</th><th>Số lô</th><th>Hạn dùng</th><th>Tồn kho</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {attention.slice(from-1,to).map(({ item,lot }) => <tr key={lot ? 'lot-' + lot.id : 'item-' + item.id}>
                <td><button className="stock-link" onClick={() => lot ? openLot(lot) : inspect(item.id)}>{item.name}</button>
                  <div className="hint">{item.category}{!item.active && ' · Ngừng dùng'}</div></td>
                <td><span className="stock-code">{lot?.lot || '—'}</span></td><td>{date(lot?.expiry ?? '')}</td><td>{qty(lot?.end ?? 0)} {item.unit}</td>
                <td>{lot ? <Status lot={lot} day={today} /> : <span className="tag rej">Hết tồn</span>}</td>
              </tr>)}
            </tbody>
          </table>}
        </div>
        {pageCount > 1 && <Pagination footer page={current} pageCount={pageCount} from={from} to={to} total={total} unit="dòng"
          label="Phân trang mặt hàng cần chú ý" onPageChange={setPage} />}
      </section>
      <section className="config-shell-main" aria-label="Giao dịch gần nhất">
        <div className="rcfg-toolbar">
          <TableTitle>Giao dịch gần nhất</TableTitle>
          <button className="btn ghost sm" onClick={openJournal}>Xem tất cả</button>
        </div>
        <div className="rcfg-list">
          {!recent.length ? <div className="stock-empty">Chưa có phiếu nhập hoặc xuất kho.</div> :
            <table aria-label="Giao dịch gần nhất">
              <thead><tr><th>Số phiếu</th><th>Loại</th><th>Mặt hàng</th><th>Người thực hiện</th></tr></thead>
              <tbody>{recent.map(({ first:{ voucher:v,line,lot },count }) => {
                const origin = ledger.origins.get(v.id) ?? v;
                return <tr key={v.id}>
                  <td><button className="stock-link stock-code" onClick={() => detail(v.id)}>{v.number}</button>
                    <div className="hint">{date(v.day)}</div></td>
                  <td><MovementTag kind={v.kind} /></td>
                  <td>{line.item_name}<div className="hint">{count === 1 ? qty(Math.abs(line.delta)) + ' ' + lot.item.unit : '+' + (count-1) + ' dòng khác'}</div></td>
                  <td>{origin.actor || '—'}</td>
                </tr>;
              })}</tbody>
            </table>}
        </div>
      </section>
    </div>
  </>;
}
