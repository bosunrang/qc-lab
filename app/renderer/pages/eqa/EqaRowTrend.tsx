// Hình thu nhỏ dùng z chính thức, tách đường theo mẫu và giữ chỗ đợt thiếu.
import { useMemo } from 'react';
import type { EqaRoundRow } from '../../../shared/qc-api';
import { overviewSparkMarkers, overviewSparkline, type EqaGridSamples } from './overview-model';

export function EqaRowTrend({ name, samples, rounds, extent, onOpen }: {
  name: string; samples: EqaGridSamples; rounds: readonly EqaRoundRow[]; extent: number; onOpen: () => void;
}) {
  const lines = useMemo(() => overviewSparkline(samples, rounds, extent), [samples, rounds, extent]);
  const markers = useMemo(() => overviewSparkMarkers(lines), [lines]);
  return <button type="button" className="eqa-row-trend" onClick={onOpen} aria-label={`Phân tích diễn biến z của ${name}`}
    title="Mở phân tích xét nghiệm. Các dòng dùng cùng thang z; mỗi mẫu một đường, đợt thiếu không nối. Vành màu cho biết có mẫu trùng hoặc gần nhau.">
    <svg viewBox="0 0 112 40" aria-hidden="true">
      <line className="eqa-spark-zero" x1="4" x2="108" y1="20" y2="20" />
      {lines.map((series, index) => <g key={series.sample} data-eqa-sample={series.sample}>
        <path className={`eqa-spark-line${index ? ' is-secondary' : ''}`} d={series.path} />
      </g>)}
      {markers.map(point => <circle key={point.result_id} className={`eqa-spark-point is-${point.class}`}
        cx={point.x} cy={point.y} r={point.radius} />)}
    </svg>
  </button>;
}
