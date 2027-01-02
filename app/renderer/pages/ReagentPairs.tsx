import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { completePair } from '../lib/reagent-view';
import type { ReagentComparisonView } from '../../shared/qc-api';
import { Pagination, pageBounds } from '../components/Pagination';
import { RowActionButton } from '../components/RowActionButton';
import { formatPair } from '../lib/reagent-format';
import { confirmDialog } from '../state/dialog-store';
import { DecimalInput } from '../components/DecimalInput';
import { finishDecimalText } from '../lib/decimal-text';

const pageSize = 5;
type Rows = ReagentComparisonView['rows'];

export function ReagentPairs({ current, rows, writable, stale, updateCell, commitRows, removePair }: {
  current: ReagentComparisonView;
  rows: Rows;
  writable: boolean;
  stale: boolean;
  updateCell: (index: number, column: 0 | 1, value: string) => void;
  commitRows: (rows: Rows) => Promise<void>;
  removePair: (index: number) => Promise<void>;
}) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const active = Math.min(page, pages);
  const bounds = pageBounds(active, pageSize, rows.length);
  const table = useRef<HTMLDivElement>(null);
  const nextRow = useRef<number | null>(null);
  const edited = useRef(false);
  useLayoutEffect(() => {
    if (nextRow.current == null) return;
    table.current?.querySelector<HTMLInputElement>(`[data-rc-row="${nextRow.current}"] input`)?.focus();
    nextRow.current = null;
  }, [active, rows.length]);

  function addRow() {
    // Enter ở ô cuối lưu cả giá trị vừa gõ và hàng mới trong cùng một lần ghi.
    edited.current = false;
    nextRow.current = rows.length;
    setPage(Math.floor(rows.length / pageSize) + 1);
    void commitRows([...rows, ['', '']]);
  }
  function advance(event: KeyboardEvent<HTMLInputElement>, index: number, col: number) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.repeat) return;
    event.preventDefault();
    const input = event.currentTarget;
    if (col === 0) {
      input.parentElement?.querySelector<HTMLInputElement>('input:last-of-type')?.focus();
    } else if (index + 1 === rows.length) {
      if (completePair(rows[index])) addRow();
      else input.blur();
    } else if (index + 1 === bounds.to) {
      // Lưu khi ô còn trên màn hình, trước khi React thay các hàng của trang cũ.
      input.blur();
      nextRow.current = index + 1;
      setPage(active + 1);
    } else {
      table.current?.querySelector<HTMLInputElement>(`[data-rc-row="${index + 1}"] input`)?.focus();
    }
  }
  async function clearRows() {
    if (await confirmDialog('Xoá toàn bộ dữ liệu đã nhập của phép so sánh này?', {
      title: 'Xoá dữ liệu', intent: 'delete', danger: true, confirmLabel: 'Xoá dữ liệu',
    })) {
      setPage(1);
      await commitRows(Array.from({ length: pageSize }, () => ['', '']));
    }
  }
  return <>
    <div className="rc-pair-wrap" ref={table}>
      <div className="rc-pair-head">
        <div>Mẫu</div>
        <div>Lô cũ<small>{current.lot_old || '—'}</small></div>
        <div>Lô mới<small>{current.lot_new || '—'}</small></div>
        <div>Trung bình</div>
        <div>Hiệu số<small>Cũ − mới</small></div>
        <div />
      </div>
      {rows.slice(bounds.from - 1, bounds.to).map((row, offset) => {
        const i = bounds.from - 1 + offset;
        const pair = formatPair(...row);
        return <div className="rc-pair-row" data-rc-row={i} key={i}>
          <div className="rc-idx">{i + 1}</div>
          {([0, 1] as const).map(col =>
            <DecimalInput key={col} disabled={!writable || stale} placeholder="–"
              aria-label={`Mẫu ${i + 1} – lô ${col === 0 ? 'cũ' : 'mới'}`} value={row[col]}
              onChange={e => { edited.current = true; updateCell(i, col, e.target.value); }} onKeyDown={e => advance(e, i, col)}
              onBlur={() => {
                if (!edited.current) return;
                edited.current = false;
                void commitRows(rows.map((pair, index) => index === i
                  ? [finishDecimalText(pair[0]), finishDecimalText(pair[1])] : pair));
              }} />)}
          <div className={pair ? 'rc-calc' : 'rc-calc is-empty'}>{pair?.mean ?? '–'}</div>
          <div className={pair ? 'rc-calc dif' : 'rc-calc is-empty'}>{pair?.difference ?? '–'}</div>
          {writable ? <RowActionButton kind="delete" label={`Xoá dòng mẫu ${i + 1}`}
            disabled={stale || (rows.length === 1 && !row[0] && !row[1])} onClick={() => void removePair(i)} /> : <span />}
        </div>;
      })}
    </div>
    <div className="rc-pair-actions">
      {writable && <>
        <button className="btn ghost" disabled={stale} onClick={addRow}>+ Thêm mẫu</button>
        <button className="btn ghost" disabled={stale || !rows.some(row => row.some(Boolean))} onClick={clearRows}>Xoá dữ liệu</button>
      </>}
      <Pagination footer page={active} pageCount={pages} {...bounds} total={rows.length} unit="mẫu"
        label="Phân trang mẫu đo" onPageChange={setPage} />
    </div>
  </>;
}
