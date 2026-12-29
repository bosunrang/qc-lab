// "Thống kê toàn bộ & Dải kiểm soát": dải đang dùng, điều kiện lập dải PXN
// của mức đang chọn, và nút mở hộp thoại thiết lập / hoàn dải.
import { memo } from 'react';
import { EmptyState } from '../../components/EmptyState';
import type { RangeMode } from './RangeWorkflowModal';
import type { RangeCandidateView } from '../../../shared/qc-api';

/** Lần chạy bị loại chỉ bị bỏ khỏi phép tính dải (CLSI C24), không chặn. */
const excludedText = (rejected: number) => rejected > 0 ? `, đã bỏ ${rejected} điểm thuộc lần chạy bị loại` : '';

export const EntryRangePanel = memo(function EntryRangePanel({ rangeCandidate, rangeError, onRetry, levelNums, rangeLevel, decimals, writable, onRangeLevel, onOpen }: {
  rangeCandidate: RangeCandidateView | null;
  rangeError: string | null;
  onRetry: () => void;
  levelNums: number[];
  rangeLevel: number | null;
  decimals: number;
  writable: boolean;
  onRangeLevel: (level: number) => void;
  onOpen: (mode: RangeMode) => void;
}) {
  const p = rangeCandidate?.proposed;
  const cvText = p?.cv == null ? '—' : `${p.cv.toFixed(2)}%`;
  const missing = p?.sd == null ? ' Cần ít nhất 2 kết quả để tính SD và CV.' : p.mean === 0 ? ' Không tính được CV khi Mean bằng 0.' : '';
  const evidence = rangeCandidate?.evidence;
  const emptyText = evidence?.total
    ? `Chưa có điểm đủ điều kiện thống kê · ${evidence.excluded} bị loại · ${evidence.voided} đã huỷ`
    : 'Chưa có dữ liệu của lô đang vận hành';
  const rangeSummaryText = p
    ? `N=${p.n} · Mean thực=${p.mean.toFixed(decimals)} · SD thực=${p.sd?.toFixed(4) ?? '—'} · CV=${cvText}${missing}`
    : rangeCandidate ? emptyText : '';
  return (
    <section className="panel entry-secondary-panel range-summary-panel" data-entry-section="range">
      <div className="entry-secondary-summary range-summary-header">
        <span>Thống kê toàn bộ &amp; Dải kiểm soát</span>
        {rangeSummaryText && <small>{rangeSummaryText}</small>}
        {levelNums.length > 1 && (
          <div className="dayseg" role="group" aria-label="Chọn mức QC cho thống kê và dải kiểm soát">
            {levelNums.map((level) => <button type="button" key={level} aria-pressed={rangeLevel === level}
              className={rangeLevel === level ? 'on' : ''} onClick={() => onRangeLevel(level)}>Mức {level}</button>)}
          </div>
        )}
      </div>
      <div className="entry-secondary-body">
        {rangeCandidate ? (
          <>
            <div className="range-band-note">
              <div className="range-band-copy">
                <div className="range-band-label">Dải đang dùng:</div>
                <div className="range-band-source">{rangeCandidate.source === 'lab' ? 'PXN tự xây dựng' : 'Nhà sản xuất'}</div>
                <div className="range-band-body">· Mức {rangeCandidate.level}: Mean={rangeCandidate.current.mean != null ? rangeCandidate.current.mean.toFixed(decimals) : '—'} SD={rangeCandidate.current.sd != null ? rangeCandidate.current.sd.toFixed(4) : '—'}.
                  {rangeCandidate.proposed
                    ? rangeCandidate.eligible
                      ? ` Đủ dữ liệu thống kê (${rangeCandidate.proposed.n} kết quả / ${rangeCandidate.proposed.days} ngày độc lập${excludedText(rangeCandidate.proposed.rejected)}). Dải đề xuất: Mean=${rangeCandidate.proposed.mean.toFixed(decimals)} SD=${rangeCandidate.proposed.sd?.toFixed(4) ?? '—'} CV=${cvText}.${missing}`
                      : ` Cần ≥20 kết quả trên ≥20 ngày độc lập và SD > 0, không tính lần chạy bị loại. Hiện có ${rangeCandidate.proposed.n} kết quả / ${rangeCandidate.proposed.days} ngày${excludedText(rangeCandidate.proposed.rejected)}.`
                    : ' ' + emptyText + '.'}
                </div>
              </div>
              {rangeCandidate.eligible && writable && <button type="button" className="btn teal range-band-action" onClick={() => onOpen('apply')}>Thiết lập dải PXN</button>}
            </div>
            {rangeCandidate.canRevert && writable && (
              <div className="range-workflow-actions">
                <button type="button" className="btn ghost" onClick={() => onOpen('revert')}>↶ Hoàn dải nhà sản xuất</button>
              </div>
            )}
          </>
        ) : <EmptyState action={rangeError && <button type="button" className="btn ghost sm" onClick={onRetry}>Thử lại</button>}>{rangeError || 'Đang kiểm tra điều kiện dải kiểm soát…'}</EmptyState>}
      </div>
    </section>
  );
});
