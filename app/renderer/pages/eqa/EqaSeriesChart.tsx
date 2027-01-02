// Ngoại kiểm chỉ ánh xạ dữ liệu sang QcChart dùng ở Nhập QC. Toàn bộ khung
// canvas, dải nền, đường nối, hình điểm và xử lý kích thước dùng chung.
import { teaDisplay, teaTone } from './tea-display';
import { useMemo, type ReactNode } from 'react';
import { useEqaStore } from '../../store/eqa-store';
import { eqaSeriesSlots, type EqaSeriesSlot } from './series-slots';
import type { EqaSeriesView } from '../../../shared/qc-api';
import { QcChart, type QcChartPoint } from '../../components/QcChart';
import { EmptyState } from '../../components/EmptyState';
import { vnDate } from '../../lib/format';
import { EQA_CLASS_LABEL } from '../../../main/domain/eqa/evaluation';
import { EQA_SIGNAL_LABEL } from '../../../main/domain/eqa/series';
import { rawNum, roundAxisLabel, roundLabel, signedZ } from './shared';

type EqaSeriesPoint = EqaSeriesView['points'][number];

// Tách dữ liệu trục và điểm vẽ khỏi thao tác tô sáng, lọc bảng.
function prepareChart(slots: EqaSeriesSlot[], mode: 'z' | 'pct') {
  const chartPoints: QcChartPoint[] = slots.map(({ point: p, round_id }) => {
    if (!p) return { date: '', runId: round_id, val: NaN, z: NaN, verdict: 'none', rules: [] };
    return {
      date: p.report_date, runId: p.result_id, val: p.result,
      // Trục % giữ nguyên đơn vị. NaN ngắt đường tại mẫu thiếu dữ liệu.
      z: mode === 'z' ? p.z : p.pct ?? NaN,
      verdict: mode === 'z' ? p.class : teaTone(p.within_tea),
      rules: mode === 'z' ? [EQA_CLASS_LABEL[p.class]] : p.within_tea === false ? ['Vượt TEa'] : [],
    };
  });
  const hasValues = chartPoints.some(p => Number.isFinite(p.z));
  const hasAssessment = mode === 'z' || slots.some(({ point: p }) => p && p.pct !== null && p.within_tea !== null);
  const unrated = mode === 'pct' && slots.some(({ point: p }) => p && p.pct !== null && p.within_tea === null);
  // Mỗi đợt một vị trí trên trục X, kể cả khi có nhiều mẫu.
  const groups: number[] = [], groupLabels: string[] = [], groupBreaks: number[] = [];
  slots.forEach((slot, i) => {
    if (slot.round_id !== slots[i - 1]?.round_id) {
      if (i && slot.year !== slots[i - 1].year) groupBreaks.push(groupLabels.length);
      groupLabels.push(roundAxisLabel(slot));
    }
    groups.push(groupLabels.length - 1);
  });
  const labels = slots.map(slot => {
    const sample = slot.point ? slot.point.sample : 'Chưa có kết quả';
    return sample ? `${roundLabel(slot)} · ${sample}` : roundLabel(slot);
  });
  const limits = mode === 'pct' ? slots.map(({ point }) => point?.tea_pct ?? null) : undefined;
  return { chartPoints, hasValues, hasAssessment, unrated, groups, groupLabels, groupBreaks, labels, limits };
}

export function EqaSeriesChart({ points, selectedId, onSelect, mode = 'z', config, compact, children }: {
  points: readonly EqaSeriesPoint[]; selectedId?: string; onSelect: (point: EqaSeriesPoint) => void;
  mode?: 'z' | 'pct'; config: EqaSeriesView['config']; compact?: boolean; children: ReactNode;
}) {
  const rounds = useEqaStore((s) => s.rounds);
  const slots = useMemo(() => eqaSeriesSlots(points, rounds), [points, rounds]);
  const { chartPoints, hasValues, hasAssessment, unrated, groups, groupLabels, groupBreaks, labels, limits } =
    useMemo(() => prepareChart(slots, mode), [slots, mode]);
  const selectedIndex = slots.findIndex(({ point }) => !!point && point.result_id === selectedId);
  const selected = slots[selectedIndex]?.point;
  return <div className="eqa-series-plot" role="group" aria-label={`${mode === 'z' ? 'z-score' : '% lệch'} qua các đợt ngoại kiểm`} data-eqa-chart={mode}>
    {!hasValues ? <EmptyState size="compact" title={mode === 'z' ? 'Chưa có điểm z trong phạm vi này' : 'Chưa có phần trăm lệch trong phạm vi này'} /> : <div className={groupLabels.length === 1 ? 'eqa-series-canvas is-single' : 'eqa-series-canvas'}>
      <QcChart mode="lj" height="100%" points={chartPoints} comparison={{
        title: mode === 'z' ? 'Biểu đồ z-score ngoại kiểm' : 'Độ lệch so với giá trị ấn định (%)',
        xTitle: 'Đợt / mẫu ngoại kiểm', unit: mode === 'z' ? 'z' : '%',
        warning: mode === 'z' ? config.z_warn : null, rejection: mode === 'z' ? config.z_reject : null,
        labels, groups, groupLabels, groupBreaks, limits, selectedIndex, compact,
        selectedLabel: compact && selected ? mode === 'z' ? signedZ(selected.z) : teaDisplay(selected).deviation : undefined,
        onSelect: (index) => { const point = slots[index]?.point; if (point) onSelect(point); },
        tooltip: (index) => {
          const p = slots[index]?.point;
          if (!p) return null;
          const pair = teaDisplay(p);
          return <>
            <b>{p.round} / {p.year}{p.sample ? ` · Mẫu ${p.sample}` : ''}</b>
            <div>Ngày báo cáo: {vnDate(p.report_date, '—')}</div>
            <div>Kết quả: <strong>{rawNum(p.result)} {p.unit}</strong></div>
            <div>Giá trị ấn định: {rawNum(p.assigned)} {p.unit}</div>
            <div>z-score: <strong>{signedZ(p.z)}</strong></div>
            <div>% lệch: {pair.deviation} · TEa: {pair.limit}</div>
            <div>Đánh giá ngoại kiểm: {EQA_CLASS_LABEL[p.class]}</div>
            {mode === 'pct' && <div>Đối chiếu TEa: {p.tea_pct === null ? p.tea_note || 'Chưa khai TEa' : p.within_tea === null ? 'Chưa đủ dữ liệu đối chiếu' : p.within_tea ? 'Trong TEa' : 'Vượt TEa'}</div>}
            {p.unsuccessful && <div>Chuỗi xét nghiệm: Không thành công</div>}
            {!!p.signals.length && <div className="muted">Tín hiệu: {p.signals.map((s) => EQA_SIGNAL_LABEL[s]).join('; ')}</div>}
          </>;
        },
      }} />
    </div>}
    <div className="eqa-series-caption">
      {hasValues && <ul className="qc-legend eqa-chart-legend" aria-label="Chú giải hình điểm ngoại kiểm">
        {hasAssessment && <li><span className="qc-mark ok" aria-hidden="true" />{mode === 'z' ? 'Chấp nhận' : 'Trong TEa'}</li>}
        {hasAssessment && <li><span className="qc-mark warn" aria-hidden="true" />{mode === 'z' ? 'Cảnh báo' : 'Vượt TEa'}</li>}
        {mode === 'z' && <li><span className="qc-mark rej" aria-hidden="true" />Không chấp nhận</li>}
        {unrated && <li><span className="qc-mark eqa-chart-unrated" aria-hidden="true" />Chưa có đối chiếu TEa</li>}
      </ul>}
      {children}
    </div>
  </div>;
}
