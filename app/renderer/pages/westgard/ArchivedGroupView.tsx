// Tab "Nhóm lô đã dừng/lưu trữ" của trang Phân tích Westgard: phần chọn nằm
// trong panel "Thiết lập phân tích", phần kết quả nằm bên dưới. Cả hai đọc
// cùng trạng thái của `useArchivedWestgard`.
import { QcChartLegend, QcMultiChart } from '../../components/QcChart';
import { EmptyState } from '../../components/EmptyState';
import { WestgardPointTable, vnDate } from './shared';
import { MachineFilter } from '../../components/MachineFilter';
import { statText } from '../../lib/westgard-view';
import type { ArchivedWestgardState } from './useArchivedWestgard';

export function ArchivedGroupPicker({ state }: { state: ArchivedWestgardState }) {
  const {
    archivedQuery, setArchivedQuery, archivedTestCount, archivedTestId, setArchivedTestId,
    archivedTestsLoading, archivedTestOptions, archivedGroupOptions, archivedGroups, archivedGroupId, setArchivedGroupId,
  } = state;
  return (
    <>
      <div className="wg-test-picker wg-test-picker-archived">
        <MachineFilter id="wg-archived-machine" {...state.machineFilter} />
        <div className="field"><label htmlFor="wg-archived-test">Chọn xét nghiệm <span className="hint">({archivedTestOptions.length}/{archivedTestCount})</span></label>
          <select id="wg-archived-test" value={archivedTestId} disabled={archivedTestsLoading || !archivedTestOptions.length} onChange={(e) => setArchivedTestId(e.target.value)}>
            {!archivedTestOptions.length && <option value="">{archivedTestsLoading ? 'Đang nạp xét nghiệm…' : state.error ? 'Chưa tải được xét nghiệm' : 'Không có xét nghiệm phù hợp'}</option>}
            {archivedTestOptions.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="wg-archived-search">Tìm nhanh</label>
          <input id="wg-archived-search" type="search" placeholder="Tên xét nghiệm hoặc số lô..." value={archivedQuery} onChange={(e) => setArchivedQuery(e.target.value)} />
        </div>
        <div className="field"><label htmlFor="wg-archived-group">Nhóm lô đã dừng/lưu trữ <span className="hint">({archivedGroupOptions.length}/{archivedGroups.length})</span></label>
          <select id="wg-archived-group" value={archivedGroupId} disabled={archivedTestsLoading || !archivedGroupOptions.length} onChange={(e) => setArchivedGroupId(e.target.value)}>
            {!archivedGroupOptions.length && <option value="">Không có nhóm lô phù hợp</option>}
            {archivedGroupOptions.map((g) => <option key={g.id} value={g.id}>{g.name} · {g.active === 0 ? 'đã lưu trữ' : 'đã dừng'}{g.stopped_at ? ` ${vnDate(g.stopped_at)}` : ''}</option>)}
          </select>
        </div>
      </div>
      <p className="hint wg-archive-note">Dùng Mean/SD lưu tại từng điểm QC; điểm cũ chưa lưu thì dùng dải lịch sử của lô. Kết luận tính lại theo bộ luật Westgard đang bật, không theo cấu hình lúc nhóm lô còn hoạt động.</p>
    </>
  );
}

export function ArchivedGroupResults({ state }: { state: ArchivedWestgardState }) {
  if (state.error) return <div className="panel" role="alert">
    <EmptyState action={<button className="btn ghost sm" onClick={state.retry}>Thử lại</button>}>{state.error}</EmptyState>
  </div>;
  const { archivedGroupId, archivedTestsLoading, archivedTestId, archivedBlocksLoading, archivedBlocks, archivedDecimals, archivedStatusLabel } = state;
  return (
    <>
      {archivedTestsLoading && (
        <div className="panel"><EmptyState>Đang nạp xét nghiệm và dữ liệu lịch sử của nhóm lô…</EmptyState></div>
      )}

      {!archivedTestsLoading && !archivedGroupId && (
        <div className="panel"><EmptyState title="Không tìm thấy kết quả">Thử đổi máy xét nghiệm hoặc xoá nội dung tìm nhanh.</EmptyState></div>
      )}

      {archivedGroupId && !archivedTestsLoading && !archivedTestId && (
        <div className="panel"><EmptyState title="Không tìm thấy xét nghiệm nào">Nhóm lô này không gắn với xét nghiệm/mức nào có Mean/SD lịch sử hợp lệ.</EmptyState></div>
      )}

      {archivedTestId && archivedBlocksLoading && (
        <div className="panel"><EmptyState>Đang đánh giá Westgard cho dữ liệu lịch sử…</EmptyState></div>
      )}

      {archivedTestId && !archivedBlocksLoading && !archivedBlocks.length && (
        <div className="panel"><EmptyState title="Chưa có dữ liệu phân tích">Không có lô nào của nhóm này có Mean/SD lịch sử hợp lệ cho xét nghiệm đã chọn.</EmptyState></div>
      )}

      {archivedTestId && archivedBlocks.length >= 2 && (
        <div className="panel wg-multi-panel">
          <h2 className="panel-title">Levey-Jennings tổng hợp</h2>
          <div className="hint wg-panel-intro">Các mức quy về Z-score theo Mean/SD đã chốt của lô; kết luận tính lại theo bộ luật Westgard đang bật.</div>
          <div className="chart-scroll"><QcMultiChart className="wgLJMultiArchived" height={300} responsiveHeight decimals={archivedDecimals}
            series={archivedBlocks.map((b) => ({ level: b.level, lot: b.lotNo, points: b.analysis.points }))} /></div>
          <QcChartLegend />
        </div>
      )}

      {archivedTestId && archivedBlocks.map((b) => (
        <div className={`panel wg-level-panel${b.analysis.points.length ? ' wg-prev-lot' : ''}`} key={`${b.level}-${b.lotId}`}>
          <h3 className="table-title">
            <div className="wg-level-title"><span>Mức {b.level}</span><span className="wg-lot-name">Lô {b.lotNo}</span></div>
            <div className="wg-level-meta"><span className="tag none">{archivedStatusLabel}</span><span>Mean {statText(b.mean, archivedDecimals)}</span><span>SD {statText(b.sd, archivedDecimals)}</span><span>{b.analysis.points.length} điểm</span></div>
          </h3>
          {!b.analysis.points.length ? (
            <EmptyState title="Chưa có dữ liệu">Không tìm thấy điểm QC nào cho lô này.</EmptyState>
          ) : (
            <WestgardPointTable points={b.analysis.points} decimals={archivedDecimals} label={`mức ${b.level} lô ${b.lotNo}`} />
          )}
        </div>
      ))}
    </>
  );
}
