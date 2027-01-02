// Bảng tổng hợp z-score của một máy trong một chương trình–năm: mỗi dòng một xét nghiệm,
// mỗi cột một mẫu của một đợt, ô tô màu theo xếp loại do main tính. Nhìn một
// lượt thấy xét nghiệm nào lặp lại cảnh báo hoặc lệch dần về một phía.
import { useLayoutEffect, useRef } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { vnDate } from '../../lib/format';
import { EQA_CLASS_LABEL } from '../../../main/domain/eqa/evaluation';
import type { EqaInstrumentGridRow, EqaRoundRow } from '../../../shared/qc-api';
import { numText, roundAxisLabel } from './shared';
import { EqaRowTrend } from './EqaRowTrend';
import type { overviewGrid } from './overview-model';
import type { EqaSelection } from './useEqaScope';

export function EqaZMap({ rounds, matrix, visibleRows, selected, onSelect, onOpenTest, disableEmpty = false }: {
  /** Đợt đang dùng của chương trình–năm, đã xếp theo số đợt. */
  rounds: readonly EqaRoundRow[]; matrix: ReturnType<typeof overviewGrid>;
  visibleRows: readonly EqaInstrumentGridRow[]; selected?: EqaSelection;
  onSelect: (selection: EqaSelection) => void; onOpenTest: (testId: string) => void; disableEmpty?: boolean;
}) {
  const { byTest, columns, extent } = matrix;
  const viewport = useRef<HTMLDivElement>(null);
  const inspecting = !!selected && !disableEmpty;
  useLayoutEffect(() => {
    const wrap = viewport.current;
    if (!wrap || !inspecting) return;
    // Giữ ô đang chọn giữa cột tên cố định và ngăn trượt, không cuộn cả trang.
    function reveal() {
      const cell = wrap?.querySelector<HTMLElement>('.eqa-cell-button[aria-pressed=true]');
      const label = wrap?.querySelector('thead .eqa-zmap-test');
      if (!wrap || !cell || !label) return;
      const left = label.getBoundingClientRect().right;
      const right = wrap.getBoundingClientRect().left + wrap.clientLeft + wrap.clientWidth;
      const box = cell.getBoundingClientRect();
      if (box.width > right - left) wrap.scrollLeft += (box.left + box.right - left - right) / 2;
      else if (box.right > right) wrap.scrollLeft += box.right - right;
      else if (box.left < left) wrap.scrollLeft += box.left - left;
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [inspecting, selected?.testId, selected?.roundId, selected?.resultId, selected?.sample, columns]);

  if (!visibleRows.length || !columns.length) return <EmptyState size="compact" title={rounds.length ? 'Máy chưa có kết quả trong chương trình này' : 'Chưa có dữ liệu ngoại kiểm'} />;

  return (
    <div ref={viewport} className={'eqa-zmap-wrap' + (inspecting ? ' is-inspecting' : '')} tabIndex={0} role="region" aria-label="Vùng cuộn bảng tổng hợp z-score">
      <table className="eqa-zmap">
        <thead>
          <tr>
            <th scope="col" className="eqa-zmap-test">Xét nghiệm</th>
            {columns.map(({ round, sample, date, multi }) => (
              <th key={`${round.id}-${sample}`} scope="col" title={`${round.round} / ${round.year}${sample ? ` · Mẫu ${sample}` : ''} · ${vnDate(date, '—')}`}>
                <span className="eqa-zmap-round">{roundAxisLabel(round)}</span>
                {multi && <span className="eqa-zmap-meta">Mẫu {sample}</span>}
              </th>
            ))}
            <th scope="col" className="eqa-zmap-trend">Diễn biến z</th>
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => {
            const samples = byTest.get(row.test_id)!;
            return <tr key={row.test_id}>
              <th scope="row" className="eqa-zmap-test">
                <button type="button" className="eqa-test-link" aria-current={selected?.testId === row.test_id || undefined} onClick={() => onOpenTest(row.test_id)}>{row.test_name}</button>
                {row.unit && <span className="eqa-zmap-meta">{row.unit}</span>}
              </th>
              {columns.map(({ round, sample }) => {
                const cell = samples.get(sample)?.get(round.id);
                const active = selected?.testId === row.test_id && selected.roundId === round.id && (selected.resultId ? selected.resultId === cell?.result_id : selected.sample === sample);
                const label = `${row.test_name} · ${round.round}${sample ? ` · mẫu ${sample}` : ''}: ${cell ? `z = ${numText(cell.z)} · ${EQA_CLASS_LABEL[cell.class]}` : 'chưa có kết quả'}`;
                return <td key={`${round.id}-${sample}`} className={`eqa-zcell is-${cell?.class ?? 'empty'}`}>
                  <button type="button" className="eqa-cell-button" title={label} aria-label={label} aria-pressed={active} disabled={disableEmpty && !cell}
                    onClick={() => onSelect({ testId: row.test_id, roundId: round.id, resultId: cell?.result_id, sample })}>{cell ? numText(cell.z) : '—'}</button>
                </td>;
              })}
              <td className="eqa-zmap-trend"><EqaRowTrend name={row.test_name} samples={samples} rounds={rounds} extent={extent} onOpen={() => onOpenTest(row.test_id)} /></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}
