import type { InventoryItem, InventoryVoucher } from '../../../shared/qc-api';
import { availableStock, type stockLedger } from '../../../main/domain/inventory';
import { Modal } from '../../components/Modal';
import { RowActionIcon } from '../../components/RowActionButton';
import { StatCard } from '../../components/StatCard';
import { TableTitle } from '../../components/TableTitle';
import { date, type Movement, MovementTag, qty, Status, StockTable, tableRows } from './Shared';

export function ItemStatus({ item }: { item: InventoryItem }) {
  return <span className={`tag ${item.active ? 'ok' : 'none'}`}>{item.active ? 'Đang dùng' : 'Ngừng dùng'}</span>;
}

// Sổ đã xếp theo ngày và thứ tự ghi. Một phiếu có thể chứa nhiều lô và cả mặt hàng khác.
function recentVouchers(movements: Movement[], itemId: string) {
  const recent = new Map<string, { voucher: InventoryVoucher; lots: Set<string>; amount: number }>();
  const reversed = new Set<string>();
  for (let i = movements.length - 1; i >= 0; i--) {
    const { voucher, lot, line } = movements[i];
    if (lot.item_id !== itemId) continue;
    if (voucher.reverse_of) reversed.add(voucher.reverse_of);
    if (voucher.kind !== 'in' && voucher.kind !== 'out') continue;
    let entry = recent.get(voucher.id);
    if (!entry) {
      if (recent.size === 5) break;
      entry = { voucher, lots:new Set(), amount:0 };
      recent.set(voucher.id,entry);
    }
    entry.amount += Math.abs(line.delta);
    entry.lots.add(lot.lot);
  }
  return { recent:[...recent.values()], reversed };
}

export function CatalogDetail({ item, ledger, today, close, openCard, detail, actions }: {
  item: InventoryItem; ledger: { lots:ReturnType<typeof stockLedger>['lots']; movements:Movement[] }; today: string; close: () => void;
  openCard: (lotId: string) => void; detail: (voucherId: string) => void;
  actions?: { edit: () => void; remove: () => void; deleting: boolean };
}) {
  const lots = ledger.lots.filter(l => l.item_id === item.id)
    .sort((a,b) => Number(!a.end) - Number(!b.end));
  const total = lots.reduce((sum,l) => sum + l.end,0);
  const available = lots.reduce((sum,l) => sum + availableStock(l,today),0);
  const { recent, reversed } = recentVouchers(ledger.movements,item.id);

  return <Modal title="Chi tiết mặt hàng" placement="right" className="rcfg-history-detail-modal stock-item-detail"
    guardUnsaved={false} onClose={close} busy={actions?.deleting}
    footer={actions && <>
      <button className="btn ghost stock-item-remove" disabled={actions.deleting} onClick={actions.remove}>
        <RowActionIcon kind="delete" />Xoá mặt hàng
      </button>
      <button className="btn teal" disabled={actions.deleting} onClick={actions.edit}>
        <RowActionIcon kind="edit" />Sửa mặt hàng
      </button>
    </>}>
    <section className="config-shell-main">
      <div className="rcfg-toolbar"><TableTitle>{item.name}</TableTitle><ItemStatus item={item} /></div>
      <dl className="stock-item-info">
        <div><dt>Mã hàng</dt><dd>{item.source_code || item.code}</dd></div>
        <div><dt>Đơn vị tính</dt><dd>{item.unit}</dd></div>
        <div><dt>Nhóm</dt><dd>{item.category || '—'}</dd></div>
        <div><dt>Đơn vị cung cấp</dt><dd>{item.supplier || '—'}</dd></div>
      </dl>
      <div className="stock-item-totals">
        <StatCard label="Tổng tồn" value={qty(total)} />
        <StatCard label="Có thể xuất" value={qty(available)} tone="accent" />
        {!!item.track_lot && <StatCard label="Lô còn hàng" value={lots.filter(l => l.end > 0).length} />}
      </div>
    </section>
    {!!item.track_lot && <section className="config-shell-main stock-item-lots">
      <div className="rcfg-toolbar">
        <TableTitle>Danh sách lô</TableTitle>
      </div>
      <StockTable variant="stock-item-grid" numbered={false} hideSinglePage unit="lô" empty="Chưa có lô hàng."
        headers={['Số lô','Hạn dùng','Tồn','Trạng thái']} rows={tableRows(lots, lot => [
          <button className="stock-link" aria-label={'Thẻ kho lô ' + lot.lot} onClick={() => openCard(lot.id)}>{lot.lot}</button>,
          date(lot.expiry),<b>{qty(lot.end)}</b>,<Status lot={lot} day={today} />,
        ])} />
    </section>}
    <section className="config-shell-main stock-item-recent">
      <div className="rcfg-toolbar">
        <TableTitle>Giao dịch gần nhất</TableTitle>
        <button className="btn ghost" onClick={() => openCard('')}>Xem thẻ kho</button>
      </div>
      <StockTable variant="stock-item-grid" numbered={false} hideSinglePage unit="giao dịch" empty="Chưa có phiếu nhập hoặc xuất."
        headers={['Ngày','Số phiếu','Loại',...(item.track_lot ? ['Số lô'] : []),'Số lượng']}
        rows={tableRows(recent, ({voucher:v,lots:codes,amount}) => [
          date(v.day),
          <><button className="stock-link" onClick={() => detail(v.id)}>{v.number}</button>
            {reversed.has(v.id) && <div className="hint">Đã đảo</div>}</>,
          <MovementTag kind={v.kind} />,
          ...(item.track_lot ? [codes.size > 1 ? codes.size + ' lô' : [...codes][0]] : []),
          <b>{qty(amount)}</b>,
        ])} />
    </section>
  </Modal>;
}
