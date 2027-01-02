import { useCallback, type Ref } from 'react';
import type { EqaAttentionRow } from '../../../shared/qc-api';
import { EmptyState } from '../../components/EmptyState';
import { ClassTag, numText, roundLabel, TrendTags } from './shared';
import { useEqaRead } from './useEqaRead';
import type { useEqaScope } from './useEqaScope';

export function useOverviewAttention({ programId, year, instrumentId }: ReturnType<typeof useEqaScope>, revision: string) {
  const read = useCallback(() => programId && instrumentId
    ? window.qcApi.listEqaAttention({ programId, year, instrumentId })
    : Promise.resolve([]), [programId, year, instrumentId]);
  return useEqaRead(JSON.stringify([programId, year, instrumentId, revision]), read);
}

export function EqaAttentionLink({ rows, onClick }: { rows?: EqaAttentionRow[]; onClick: () => void }) {
  // Một kết quả bị loại đơn lẻ vẫn nằm trong bảng chi tiết, nhưng chưa hẳn có tín hiệu chuỗi.
  const chain = rows?.filter(({ latest }) => latest.chain);
  if (!chain?.length) return null;
  const failed = chain.filter(({ latest }) => latest.unsuccessful).length;
  const note = failed ? ` ${failed} xét nghiệm không thành công.` : '';
  return <button type="button" className="tag warn" onClick={onClick}
    title={`Tín hiệu ở đợt mới nhất trong phạm vi, đánh giá trên toàn bộ lịch sử chương trình.${note} Xem chi tiết tín hiệu.`}>
    {chain.length} xét nghiệm cần xem xét chuỗi
  </button>;
}

export function EqaAttentionPanel({ panelRef, view, onAnalyze }: {
  panelRef: Ref<HTMLElement>;
  view: ReturnType<typeof useOverviewAttention>;
  onAnalyze: (row: EqaAttentionRow) => void;
}) {
  const { data, error, retry } = view;
  if (!error && data?.length === 0) return null;
  return <section ref={panelRef} className="panel eqa-attention-panel" aria-label="Xét nghiệm cần chú ý">
    <div className="panel-head table-title">
      <h2>Tín hiệu ở đợt mới nhất <span className="count">{data?.length ?? '—'}</span></h2>
    </div>
    <div className="eqa-section-body">
      {error ? <EmptyState size="compact" title="Không tải được tín hiệu chuỗi"
        action={<button className="btn ghost sm" onClick={retry}>Thử lại</button>}>{error}</EmptyState>
        : !data ? <EmptyState size="compact" title="Đang tải tín hiệu chuỗi…" />
        : <>
          <p className="eqa-note">Đánh giá đợt mới nhất theo lịch sử cùng chương trình. Chưa kết luận nguyên nhân hoặc tình trạng xử lý.</p>
          <div className="eqa-table-wrap">
            <table className="eqa-table">
              <thead><tr>
                <th>Xét nghiệm</th><th>Đợt / mẫu</th><th className="eqa-center">z</th>
                <th className="eqa-center">Đánh giá</th><th className="eqa-center">Tín hiệu</th><th aria-label="Thao tác" />
              </tr></thead>
              <tbody>{data.map(row => {
                const { latest } = row;
                return <tr key={row.test_id}>
                  <td><b>{row.test_name}</b></td>
                  <td>{roundLabel(latest)}{latest.sample && <span className="eqa-sub">Mẫu {latest.sample}</span>}</td>
                  <td className="eqa-center table-emphasis">{numText(latest.z)}</td>
                  <td className="eqa-center"><ClassTag cls={latest.class} /></td>
                  <td className="eqa-center"><TrendTags signals={latest.signals} unsuccessful={latest.unsuccessful} /></td>
                  <td><button type="button" className="btn ghost sm" onClick={() => onAnalyze(row)}>Phân tích</button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        </>}
    </div>
  </section>;
}
