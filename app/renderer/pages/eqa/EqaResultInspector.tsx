// Chi tiết đọc từ đúng kỳ báo cáo; không suy diễn giá trị cho ô còn thiếu.
import { useLayoutEffect, useRef } from 'react';
import { EqaInspector } from './EqaInspector';
import { teaDisplay } from './tea-display';
import { EmptyState } from '../../components/EmptyState';
import { vnDate } from '../../lib/format';
import { EQA_PROVIDER_CHECK_LABEL } from '../../../main/domain/eqa/evaluation';
import { eqaShownSignals } from '../../../main/domain/eqa/investigation';
import { eqaReportSource } from '../../../main/domain/eqa/report-source';
import { ClassTag, Facts, numText, rawNum, TrendTags } from './shared';
import { useEqaRound } from './useEqaRead';
import type { EqaSelection } from './useEqaScope';

export function EqaResultInspector({ selection, onOpenRound, onOpenTest, onClose }: {
  selection: EqaSelection; onOpenRound: (id: string, resultId?: string) => void; onOpenTest: () => void; onClose: () => void;
}) {
  function close(restoreFocus: boolean) {
    if (restoreFocus) document.querySelector<HTMLButtonElement>('.eqa-zmap .eqa-cell-button[aria-pressed=true]')?.focus({ preventScroll: true });
    onClose();
  }

  // Mở bằng bàn phím thì chuyển tiêu điểm vào ngăn để đọc tiếp, đóng ngăn sẽ về lại ô.
  const body = useRef<HTMLDivElement>(null);
  const cellKey = JSON.stringify([selection.testId, selection.roundId, selection.resultId, selection.sample]);
  useLayoutEffect(() => {
    if (document.activeElement?.matches('.eqa-zmap .eqa-cell-button:focus-visible')) body.current?.focus({ preventScroll: true });
  }, [cellKey]);

  const { data: view, error, retry } = useEqaRound(selection.roundId);
  const result = view?.results.find((r) => r.test_id === selection.testId && (selection.resultId ? r.id === selection.resultId : r.sample === (selection.sample ?? '')));
  const source = view && result ? eqaReportSource(view, result.instrument_id, result.sample) : null;
  const unit = (value: string) => (result?.unit && value !== '—' ? `${value} ${result.unit}` : value);
  const tea = result ? teaDisplay(result, 1) : { deviation: '—', limit: '—' };
  const teaText = !result || result.tea_pct === null ? result?.tea_note || 'Chưa khai TEa'
    : `${tea.limit} · ${result.within_tea === null ? 'chưa đủ dữ liệu đối chiếu' : result.within_tea ? 'trong TEa' : 'vượt TEa'}`;
  const zDiscrepancy = result?.provider_check === 'mismatch' || result?.provider_check === 'swapped';
  const signals = result ? eqaShownSignals(result) : [];
  const hasSignals = signals.length > 0 || !!result?.trend?.unsuccessful;
  return <EqaInspector title="Kết quả đang chọn" closeLabel="Đóng chi tiết kết quả"
    keepOpenOn=".eqa-zmap-wrap, .eqa-zmap-actions" onClose={close}>
    <div ref={body} className="modal-b" role="region" aria-label="Nội dung chi tiết" aria-live="polite" tabIndex={0} key={cellKey}>
      {error ? <EmptyState size="compact" title="Không tải được kết quả" action={<button className="btn ghost sm" onClick={retry}>Thử lại</button>}>{error}</EmptyState>
        : view === undefined ? <EmptyState size="compact" title="Đang tải kết quả…" />
        : !view ? <EmptyState size="compact" title="Không tìm thấy đợt báo cáo" /> : <>
          <div className="eqa-facts-group">
            <div className="eqa-inspector-title"><h4>{result?.test_name ?? 'Chưa có kết quả'}</h4>
              {result && <span className="hint-inline">{result.instrument_name}</span>}
            </div>
            <span className="hint-inline">{view.round.round} / {view.round.year}{(result?.sample || selection.sample) ? ` · Mẫu ${result?.sample || selection.sample}` : ''}</span>
            {result && <div className="eqa-result-score"><b>{numText(result.z_official)}</b><span className="eqa-score-label">z-score</span><ClassTag cls={result.class} /></div>}
            {result && zDiscrepancy && <p className="eqa-note eqa-z-discrepancy" role="status">z tính lại: {numText(result.z)} · {EQA_PROVIDER_CHECK_LABEL[result.provider_check]}</p>}
          </div>
          {result ? <>
            {/* Số liệu của báo cáo tách khỏi phần đối chiếu nội bộ với TEa (N-05). */}
            <div className="eqa-facts-group"><h4 className="eqa-facts-title">Số liệu báo cáo</h4>
              <Facts items={[
                ['Kết quả', unit(rawNum(result.result))], ['Giá trị ấn định', unit(rawNum(result.assigned))],
                ['σp', unit(rawNum(result.sigma_p))],
              ]} /></div>
            <div className="eqa-facts-group"><h4 className="eqa-facts-title">So với TEa của PXN</h4>
              <Facts items={[['% lệch', tea.deviation], ['TEa', teaText]]} />
              {result.tea_pct !== null && result.tea_note && <p className="eqa-note">{result.tea_note}</p>}
            </div>
            <div className="eqa-facts-group"><h4 className="eqa-facts-title">Xu hướng</h4>
              {hasSignals && <TrendTags signals={signals} unsuccessful={result.trend?.unsuccessful ?? false} />}
              {!result.trend ? <span className="hint-inline">Chưa có dữ liệu đánh giá chuỗi</span>
                : !result.trend.enough ? <span className="hint-inline">Chưa đủ số đợt để kết luận về xu hướng</span>
                : !hasSignals ? <span className="hint-inline">Không có tín hiệu chuỗi</span> : null}
            </div>
            <div className="eqa-facts-group">
              <h4 className="eqa-facts-title">Đối chiếu và nhóm so sánh</h4>
              <Facts items={[
                ['z nhà cung cấp', numText(result.z_provider)], ['z tính lại', numText(result.z)],
                ['Phương pháp', result.method || '—'], ['Nhóm so sánh', result.peer_group || '—'],
              ]} />
              {!zDiscrepancy && <p className="eqa-note">{EQA_PROVIDER_CHECK_LABEL[result.provider_check]}</p>}
              {result.assigned_check?.uncertain && <p className="eqa-note">Giá trị ấn định kém chắc chắn · z′ = {numText(result.assigned_check.z_prime)}.</p>}
              {result.warnings.length > 0 && <ul className="eqa-list">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            </div>
          </> : <EmptyState size="compact" title="Chưa ghi nhận kết quả ở ô này">Kiểm tra báo cáo của đợt trước khi kết luận thiếu mẫu hoặc chưa tham gia.</EmptyState>}
          {source && <div className="eqa-facts-group eqa-inspector-source">
            <h4 className="eqa-facts-title">Nguồn kết quả</h4>
            <Facts items={[
              [source.report_code ? 'Mã báo cáo' : 'Chương trình', source.report_code || view.round.program_name],
              ['Ngày báo cáo', vnDate(source.report_date, 'Chưa ghi ngày')],
              ['Tệp báo cáo', source.source_name || 'Chưa ghi tên tệp'],
            ]} />
          </div>}
        </>}
    </div>
    {view && <div className="modal-f">
      <button type="button" className="btn ghost" onClick={() => onOpenRound(view.round.id, result?.id)}>Mở đợt báo cáo</button>
      {result && <button type="button" className="btn" onClick={onOpenTest}>Phân tích xét nghiệm</button>}
    </div>}
  </EqaInspector>;
}
