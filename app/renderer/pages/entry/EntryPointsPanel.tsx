import { entryVerdict } from '../../lib/entry-verdict';
import { qcMeasurement } from '../../lib/westgard-view';
// "Điểm trong khoảng xem": bảng chi tiết từng cột kèm thống kê tích luỹ, nút
// huỷ điểm và danh sách điểm đã huỷ trong khoảng xem.
import { memo, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pagination, pageBounds } from '../../components/Pagination';
import { EmptyState } from '../../components/EmptyState';
import { RowActionButton } from '../../components/RowActionButton';
import { VERDICT_LABEL, runExcludedNote, vnDate, zText } from './shared';
import type { DisplayColumn } from './columns';
import { groupPointRuns } from './point-runs';
import type { WestgardDateRange } from '../../lib/westgard-date-range';
import type { QcPointView, VoidedQcPointView } from '../../../shared/qc-api';

const RUNS_PER_PAGE = 10;
type PointRuns = ReturnType<typeof groupPointRuns>;

type PointTableProps = {
  decimals: number;
  writable: boolean;
  onVoid: (point: QcPointView) => void;
};

function EntryPointCard({ card, rows, decimals, writable, onVoid }: PointTableProps & {
  card: PointRuns['cards'][number]; rows: PointRuns['rows'];
}) {
  const headingId = useId();
  const { column, points, count } = card;
  const cumulative = column.cumulative;
  const excluded = cumulative?.excluded ?? 0;
  return (
    <div className={`qc-table-card${column.parallel ? ' qc-parallel-card' : ''}`}>
      <h4 id={headingId}><span>Mức {column.level} · {column.previous ? 'Lô cũ ' : 'Lô '}{column.lot}{column.parallel && <span className="qc-parallel-label">Song song</span>}<span className="qc-table-count">{count} điểm trong khoảng</span></span></h4>
      <div className="qc-cumulative">
        <div><span>N dùng thống kê</span><b>{cumulative?.n ?? '—'}</b></div>
        <div><span>Mean tích luỹ</span><b>{cumulative?.mean?.toFixed(decimals) ?? '—'}</b></div>
        <div><span>SD tích luỹ</span><b>{cumulative?.sd?.toFixed(4) ?? '—'}</b></div>
        <div><span>CV tích luỹ</span><b>{cumulative?.cv == null ? '—' : cumulative.cv.toFixed(2) + '%'}</b></div>
      </div>
      <div className="hint qc-cumulative-source">Tổng ghi nhận {cumulative?.recorded ?? '—'}{excluded ? ` · ${excluded} điểm thuộc lần chạy bị loại, không vào thống kê` : ''}</div>
      {rows.length ? (
        <table aria-labelledby={headingId}>
          <thead><tr><th scope="col">Ngày</th><th scope="col" className="num">Giá trị</th><th scope="col" className="num">Z</th><th scope="col">Kết luận</th><th scope="col">Luật</th><th scope="col">Thao tác</th></tr></thead>
          <tbody>
            {rows.map(run => {
              const p = points.get(run.key);
              const date = <td title={run.runId}>{vnDate(run.date)}{run.label && <span className="hint qc-point-run">{run.label}</span>}</td>;
              if (!p) return (
                <tr key={run.key} className="qc-point-empty">
                  {date}<td className="num">—</td><td className="num">—</td>
                  <td>{p === null ? 'Đã huỷ' : '—'}</td><td>—</td><td>—</td>
                </tr>
              );
              const verdict = entryVerdict(p);
              const excludedNote = runExcludedNote(p);
              return (
                <tr key={p.id} className={verdict === 'rej' ? 'qc-point-rej' : verdict === 'warn' ? 'qc-point-warn' : ''}>
                  {date}<td className="num">{qcMeasurement(p.val, decimals)}</td><td className="num">{zText(p, column)}</td>
                  <td>
                    <span className={`tag ${verdict}`}>{VERDICT_LABEL[verdict]}</span>
                    {excludedNote && <span className="qc-run-excluded" title="Lần chạy bị loại thì mọi mức trong lần chạy đó phải chạy lại; kết quả cũ không vào Mean/SD/CV thực.">{excludedNote}</span>}
                  </td>
                  <td>{p.rules.length ? p.rules.map((r) => <span className="pill" key={r}>{r}</span>) : '—'}</td>
                  <td className="qc-row-actions">{writable
                    ? <RowActionButton kind="delete" title="Huỷ điểm QC" label={`Huỷ điểm QC ngày ${vnDate(p.date)}${run.label ? ' · ' + run.label : ''}`} onClick={() => onVoid(p)} />
                    : <span className="hint">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <EmptyState className="qc-table-empty">Chưa có điểm nào trong mức này.</EmptyState>}
    </div>
  );
}

// Luật, ghi chú loại và tên lô có thể xuống dòng ở một mức. Chỉ đồng bộ
// các thẻ nằm cạnh nhau, đo chiều cao tự nhiên trước khi áp cho cả hàng.
function alignPointCards(container: HTMLDivElement) {
  const cards = Array.from(container.querySelectorAll<HTMLElement>('.qc-table-card'), card => ({
    card, rows: Array.from(card.querySelectorAll<HTMLElement>('h4, .qc-cumulative, .qc-cumulative-source, tr')),
  }));
  let width = 0;
  function align() {
    width = container.clientWidth;
    for (const { rows } of cards) for (const row of rows) row.style.removeProperty('height');
    const lines = new Map<number, HTMLElement[][]>();
    for (const { card, rows } of cards) {
      const top = card.offsetTop;
      const line = lines.get(top) ?? [];
      line.push(rows);
      lines.set(top, line);
    }
    const updates = new Map<HTMLElement, number>();
    for (const line of lines.values()) {
      if (line.length < 2) continue;
      line[0].forEach((_, index) => {
        const heights = line.map(rows => rows[index].getBoundingClientRect().height);
        const max = Math.max(...heights);
        line.forEach((rows, i) => {
          if (heights[i] < max) updates.set(rows[index], max);
        });
      });
    }
    updates.forEach((height, row) => { row.style.height = `${height}px`; });
  }
  align();
  const observer = new ResizeObserver(() => {
    if (container.clientWidth !== width) align();
  });
  observer.observe(container);
  document.fonts.addEventListener('loadingdone', align);
  return () => {
    observer.disconnect();
    document.fonts.removeEventListener('loadingdone', align);
  };
}

function PointTables({ cards, rows, ...props }: PointTableProps & Pick<PointRuns, 'cards' | 'rows'>) {
  const grid = useRef<HTMLDivElement>(null);
  const [selectedPage, setSelectedPage] = useState<number | null>(null);
  const pageCount = Math.max(1, Math.ceil(rows.length / RUNS_PER_PAGE));
  const page = Math.min(selectedPage ?? pageCount, pageCount);
  const bounds = pageBounds(page, RUNS_PER_PAGE, rows.length);
  const visible = rows.slice(bounds.from - 1, bounds.to);

  useLayoutEffect(() => {
    const container = grid.current;
    if (!container || cards.length < 2) return;
    return alignPointCards(container);
  }, [cards, page, props.decimals, props.writable]);

  return (
    <>
      <div className="qc-table-grid" ref={grid}>
        {cards.map(card => <EntryPointCard key={card.column.key} card={card} rows={visible} {...props} />)}
      </div>
      {pageCount > 1 && (
        <Pagination footer page={page} pageCount={pageCount} {...bounds} total={rows.length} unit="lần chạy"
          label="Phân trang các lần chạy QC" onPageChange={next => setSelectedPage(next === pageCount ? null : next)} />
      )}
    </>
  );
}

export const EntryPointsPanel = memo(function EntryPointsPanel({ displayColumns, voidedPoints, decimals, writable, range, onVoid }: PointTableProps & {
  displayColumns: DisplayColumn[];
  voidedPoints: VoidedQcPointView[];
  range: WestgardDateRange;
}) {
  const { cards, rows } = useMemo(
    () => groupPointRuns(displayColumns, voidedPoints),
    [displayColumns, voidedPoints],
  );
  return (
    <section className="panel entry-secondary-panel" data-entry-section="points">
      <div className="entry-secondary-summary"><span>Điểm trong khoảng xem</span></div>
      <div className="entry-secondary-body">
        <div className="hint qc-cumulative-note">Tích luỹ từ đầu lô đến {range.to ? vnDate(range.to) : 'điểm cuối cùng'}, chỉ tính các lần chạy được chấp nhận.</div>
        <PointTables key={JSON.stringify([range.from, range.to, ...displayColumns.map(c => c.key)])}
          cards={cards} rows={rows} decimals={decimals} writable={writable} onVoid={onVoid} />
        {voidedPoints.length > 0 && (
          <div className="qc-voided-box">
            <h4>Điểm đã huỷ trong khoảng</h4>
            <table className="qc-voided-table" aria-label="Điểm đã huỷ trong khoảng">
              <thead><tr><th scope="col">Ngày</th><th scope="col">Mức / lô</th><th scope="col" className="num">Giá trị</th><th scope="col">Lần chạy</th><th scope="col">Người huỷ</th><th scope="col">Lý do</th></tr></thead>
              <tbody>{voidedPoints.map((point) => (
                <tr key={point.id}>
                  <td>{vnDate(point.date)}</td><td>Mức {point.level} · Lô {point.lot || '—'}</td>
                  <td className="num">{qcMeasurement(point.val, decimals)}</td><td>{point.run_id || '—'}</td>
                  <td>{point.voided_by_name || point.voided_by || '—'}</td><td>{point.void_reason || '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
});
