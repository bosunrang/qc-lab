// Bảng điểm dùng chung cho lô đang vận hành, lô cũ và nhóm lô đã dừng hoặc lưu trữ.
import { qcMeasurement, qcZText } from '../../lib/westgard-view';
import { runExclusionLabel } from '../../lib/qc-point-rows';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createQcRunLabel, vnDate as formatVnDate } from '../../lib/format';
import type { LevelAnalysis, WestgardLotScope } from '../../../shared/qc-api';
import { compareQcRunKey, qcRunKey } from '../../../main/domain/sort-order';
import { alignPointCards } from '../../lib/align-point-cards';
import { Pagination, pageBounds } from '../../components/Pagination';
import { ResultFilterButton } from '../../components/ResultFilterButton';
import { POINT_FILTERS, POINT_PAGE_SIZE, filterCounts, matchesFilter, pointRows, type PointFilter, type PointRun } from './point-filter';

const VERDICT_LABEL: Record<string, string> = { ok: 'Đạt', warn: 'Cảnh báo', rej: 'Loại bỏ', none: 'Chưa đánh giá' };
/** Định dạng ngày ISO theo cách hiển thị tiếng Việt. */
export const vnDate = (iso: string) => formatVnDate(iso, '—');

type Point = LevelAnalysis['points'][number];
type PointCard = {
  key: string;
  level: number;
  archived: boolean;
  points: Point[];
  voidedPoints: WestgardLotScope['voidedPoints'];
  header: ReactNode;
  empty: ReactNode;
  notes: ReactNode;
};

// Lô song song có thể trùng ngày và mã lần với lô chính nhưng là lần chạy khác.
// Gộp chung sẽ đặt điểm Đạt của luồng này cạnh điểm bị loại của luồng kia.
const rowKey = (point: PointRun) => `${qcRunKey(point)}\u0000${point.runContext || ''}`;

// Mỗi lần chạy có một dòng chung. Chỉ chọn điểm đại diện để lọc và chia trang,
// còn số liệu, kết luận và bằng chứng luôn lấy từ đúng mức và lô.
function groupRuns(cards: PointCard[]) {
  const runs = new Map<string, PointRun>();
  const columns = cards.map(card => {
    // Giống Nhập QC, null là điểm đã huỷ, thiếu khoá là chưa nhập.
    const points = new Map<string, Point | null>();
    for (const point of card.points) {
      const key = rowKey(point);
      points.set(key, point);
      const current = runs.get(key);
      if (!current || matchesFilter(point, 'rej') || (!matchesFilter(current, 'rej') && matchesFilter(point, 'warn'))) {
        runs.set(key, point);
      }
    }
    for (const point of card.voidedPoints) {
      const run = { date: point.date, runId: point.run_id, runContext: point.run_context };
      const key = rowKey(run);
      if (points.has(key)) continue; // Đã nhập lại thì giữ điểm còn hiệu lực.
      points.set(key, null);
      if (!runs.has(key)) runs.set(key, run);
    }
    return { ...card, points };
  });
  const ordered = [...runs.keys()].sort(compareQcRunKey).map(key => runs.get(key)!);
  return { columns, ordered, counts: filterCounts(ordered), runLabel: createQcRunLabel(ordered) };
}

export function WestgardPointTable({ cards, decimals, summary }: { cards: PointCard[]; decimals: number; summary: ReactNode }) {
  const [filter, setFilter] = useState<PointFilter>('all');
  const grid = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const filterRef = useRef<HTMLDivElement>(null);
  const changePage = (next: number) => {
    setPage(next);
    // Khi trang cuối chỉ còn vài điểm, giữ người xem ở đầu các bảng.
    filterRef.current?.scrollIntoView({ block: 'nearest' });
  };
  const { columns, ordered, counts, runLabel } = useMemo(() => groupRuns(cards), [cards]);
  const view = pointRows(ordered, filter, page);
  useLayoutEffect(() => {
    if (grid.current && columns.length > 1) {
      return alignPointCards(grid.current, ':scope > .panel', 'h3.table-title, .wg-point-notes, tr');
    }
  }, [columns, filter, view.page, decimals]);
  return (
    <>
      <div className="panel-head table-title wg-table-filter" ref={filterRef}>
        <div className="wg-points-title">
          <h2 id="wg-points-heading">Bảng điểm QC</h2>
          {summary}
        </div>
        {!!ordered.length && <div className="dayseg compact" role="group" aria-label="Lọc lần chạy QC">
          {POINT_FILTERS.map(({ key, label }) => (
            <ResultFilterButton key={key} label={label} tone={key} count={counts[key]} active={filter === key}
              onClick={() => { setFilter(key); setPage(1); }} />
          ))}
        </div>}
      </div>
      <div className="chart-scroll">
        <div ref={grid} className="wg-point-grid">
          {columns.map(card => (
            <div key={card.key} className={card.archived ? 'panel wg-prev-lot' : 'panel'}>
              {card.header}
              <div className="wg-point-notes">{card.notes}</div>
              {!card.points.size ? card.empty : (
                <div className="chart-scroll">
                  <table className="wg-table" aria-label={'Điểm QC mức ' + card.level}>
                    <thead><tr>
                      <th>Ngày</th><th className="num">Giá trị</th><th className="num">Z</th>
                      <th className="wg-verdict-head">Kết luận</th>
                      <th className="wg-evidence-head" title="Luật / bằng chứng">Luật<span className="wg-heading-detail"> / bằng chứng</span></th>
                      <th title="Loại sai số"><span className="wg-heading-detail">Loại </span>sai số</th>
                    </tr></thead>
                    <tbody>
                      {!view.rows.length && <tr><td colSpan={6} className="hint wg-table-empty">Không có lần chạy nào thuộc nhóm "{POINT_FILTERS.find((item) => item.key === filter)?.label}".</td></tr>}
                      {view.rows.map(run => {
                        const key = rowKey(run);
                        const p = card.points.get(key);
                        const { text, detail } = runLabel(run);
                        const identity = (
                          <td title={'Mã lần chạy: ' + run.runId}>
                            {text}{detail && <small className="hint wg-run-label">{detail}</small>}
                          </td>
                        );
                        if (!p) return (
                          <tr key={key} className="hint" title={p === null ? 'Điểm QC đã huỷ' : 'Lô đang xem của mức này không có điểm trong lần chạy'}>
                            {identity}<td>—</td><td>—</td><td>{p === null ? 'Đã huỷ' : '—'}</td><td>—</td><td>—</td>
                          </tr>
                        );
                        return (
                          <tr key={key}>
                            {identity}
                            <td className="num">{qcMeasurement(p.val, decimals)}</td>
                            <td className="num">{qcZText(p.z, 's')}</td>
                            <td className="wg-verdict-cell">
                              <span className={`tag ${p.verdict}`}>{VERDICT_LABEL[p.verdict]}</span>
                              {p.runRejected && p.verdict !== 'rej' && <span className="qc-run-excluded" title="Điểm này không được dùng cho thống kê vì một mức khác trong cùng lần chạy bị loại">{runExclusionLabel(p.runRejectedBy)}</span>}
                              {p.cusumSignal && <span className="tag warn" title="Tín hiệu xu hướng CUSUM; không tự loại điểm QC">Cảnh báo CUSUM</span>}
                            </td>
                            <td className="wg-evidence-cell">
                              <div className="wg-rule-chips">
                                {p.rules.map((r) => <span className="pill" key={r}>{r}</span>)}
                                {p.cusumSignal && <span className="pill warn" title="CUSUM đạt ngưỡng h; cần rà soát xu hướng">{p.cusumSignal}</span>}
                                {p.supportRules.map((r) => <span className="pill wg-support-rule" key={`s-${r}`} title="Điểm lịch sử cấu thành quy tắc — chỉ là bằng chứng" aria-label={`Bằng chứng lịch sử cho luật ${r}`}><span aria-hidden="true">↩</span><span>{r}</span></span>)}
                                {!p.rules.length && !p.cusumSignal && !p.supportRules.length && '—'}
                              </div>
                            </td>
                            <td>{p.errorType !== '—' ? <div className="wg-error-type"><b>{p.errorType}</b><small>{p.errorDesc}</small></div> : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      {!!ordered.length && <Pagination footer page={view.page} pageCount={view.pageCount} {...pageBounds(view.page, POINT_PAGE_SIZE, view.total)} total={view.total}
        unit="lần chạy" label="Phân trang các lần chạy QC" onPageChange={changePage} />}
    </>
  );
}
