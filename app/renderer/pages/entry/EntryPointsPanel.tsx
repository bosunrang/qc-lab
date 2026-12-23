import { entryVerdict } from '../../lib/entry-verdict';
import { westgardRangeText } from '../../lib/westgard-date-range';
import { qcMeasurement } from '../../lib/westgard-view';
// "Điểm trong khoảng xem": bảng chi tiết từng cột kèm thống kê tích luỹ, nút
// huỷ điểm và danh sách điểm đã huỷ trong khoảng xem.
import { memo } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { TrashIcon, VERDICT_LABEL, inLjWindow, runExcludedNote, vnDate, zText, type DisplayColumn } from './shared';
import type { QcPointView, VoidedQcPointView } from '../../../shared/qc-api';

export const EntryPointsPanel = memo(function EntryPointsPanel({ displayColumns, voidedPoints, decimals, writable, ljFrom, ljTo, onVoid }: {
  displayColumns: DisplayColumn[];
  voidedPoints: VoidedQcPointView[];
  decimals: number;
  writable: boolean;
  ljFrom: string;
  ljTo: string;
  onVoid: (point: QcPointView) => void;
}) {
  const valText = (val: number) => qcMeasurement(val, decimals);
  const voidedInWindow = inLjWindow(voidedPoints, ljFrom, ljTo);
  return (
    <section className="panel entry-secondary-panel" data-entry-section="points">
      <div className="entry-secondary-summary"><span>Điểm trong khoảng xem</span><small>Tra cứu chi tiết, luật vi phạm và điểm đã huỷ</small></div>
      <div className="entry-secondary-body">
        <div className="hint qc-cumulative-note">Thống kê tích luỹ tính từ đầu lô đến {ljTo ? vnDate(ljTo) : 'điểm cuối cùng'} trên các lần chạy được chấp nhận. Khoảng xem {westgardRangeText({ from: ljFrom, to: ljTo })}.</div>
        <div className="qc-table-grid">
          {displayColumns.map((column) => {
            const active = inLjWindow(column.points.filter(p => !p.voided), ljFrom, ljTo);
            const cumulative = column.cumulative;
            const excluded = cumulative?.excluded ?? 0;
            return (
              <div className={`qc-table-card${column.parallel ? ' qc-parallel-card' : ''}`} key={column.key}>
                <h4><span>Mức {column.level} · {column.previous ? 'Lô cũ ' : 'Lô '}{column.lot}{column.parallel && <span className="qc-parallel-label">Song song</span>}<span className="qc-table-count">{active.length} điểm trong khoảng</span></span></h4>
                <div className="qc-cumulative">
                  <div><span>N dùng thống kê</span><b>{cumulative?.n ?? '—'}</b></div>
                  <div><span>Mean tích luỹ</span><b>{cumulative?.mean?.toFixed(decimals) ?? '—'}</b></div>
                  <div><span>SD tích luỹ</span><b>{cumulative?.sd?.toFixed(4) ?? '—'}</b></div>
                  <div><span>CV tích luỹ</span><b>{cumulative?.cv == null ? '—' : cumulative.cv.toFixed(2) + '%'}</b></div>
                </div>
                <div className="hint qc-cumulative-source">Tổng ghi nhận {cumulative?.recorded ?? '—'}{excluded ? ` · ${excluded} điểm thuộc lần chạy bị loại, không vào thống kê` : ''}</div>
                {active.length ? (
                  <table>
                    <thead><tr><th>Ngày</th><th className="num">Giá trị</th><th className="num">Z</th><th>Kết luận</th><th>Luật</th><th>Thao tác</th></tr></thead>
                    <tbody>
                      {active.map((p) => {
                        const verdict = entryVerdict(p);
                        const excludedNote = runExcludedNote(p);
                        return (
                          <tr key={p.id} className={verdict === 'rej' ? 'qc-point-rej' : verdict === 'warn' ? 'qc-point-warn' : ''}>
                            <td>{vnDate(p.date)}</td><td className="num">{valText(p.val)}</td><td className="num">{zText(p, column)}</td>
                            <td>
                              <span className={`tag ${verdict}`}>{VERDICT_LABEL[verdict]}</span>
                              {excludedNote && <span className="qc-run-excluded" title="Lần chạy bị loại thì mọi mức trong lần chạy đó phải chạy lại; kết quả cũ không vào Mean/SD/CV thực.">{excludedNote}</span>}
                            </td>
                            <td>{p.rules.length ? p.rules.map((r) => <span className="pill" key={r}>{r}</span>) : '—'}</td>
                            <td className="qc-row-actions">{writable ? <button type="button" className="qc-row-void" title="Huỷ điểm QC" aria-label={`Huỷ điểm QC ngày ${vnDate(p.date)}`} onClick={() => onVoid(p)}><TrashIcon /></button> : <span className="hint">—</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : <EmptyState className="qc-table-empty">Chưa có điểm nào trong mức này.</EmptyState>}
              </div>
            );
          })}
        </div>
        {voidedInWindow.length > 0 && (
          <div className="qc-voided-box">
            <h4>Điểm đã huỷ trong khoảng</h4>
            <table className="qc-voided-table">
              <thead><tr><th>Ngày</th><th>Mức / lô</th><th className="num">Giá trị</th><th>Lần chạy</th><th>Người huỷ</th><th>Lý do</th></tr></thead>
              <tbody>{voidedInWindow.map((point) => (
                <tr key={point.id}>
                  <td>{vnDate(point.date)}</td><td>Mức {point.level} · Lô {point.lot || '—'}</td>
                  <td className="num">{valText(point.val)}</td><td>{point.run_id || '—'}</td>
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
