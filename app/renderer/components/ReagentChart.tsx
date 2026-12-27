import type { ReactNode } from 'react';
import type { ReagentComparisonResult } from '../../shared/qc-api';
import { CHART_BIAS_TEXT, CHART_DANGER, CHART_GRID_SOFT, CHART_INK, CHART_LINE, CHART_MUTED_TEXT, CHART_SURFACE, CHART_TEAL, CHART_WARNING } from '../lib/chart-colors';

// Footprint gọn nhưng vẫn giữ đầy đủ trục/lưới.
// Ở desktop, mỗi biểu đồ rộng gần bằng một cột và cao xấp xỉ 280px.
const SIZE = { width: 760, height: 280 };
// Chừa đủ lề cho nhãn trục dọc và các tick có nhiều chữ số (vd. 143.17).
const PAD = { left: 72, right: 30, top: 18, bottom: 46 };
const COLOR = {
  teal: CHART_TEAL,
  ink: CHART_INK,
  muted: CHART_MUTED_TEXT,
  line: CHART_LINE,
  grid: CHART_GRID_SOFT,
  red: CHART_DANGER,
  amber: CHART_WARNING,
};

type Mode = 'scatter' | 'bland';
type Range = [number, number];
type Scale = { px: (value: number) => number; py: (value: number) => number };

export function ReagentChart({
  mode,
  result,
  lotOld,
  lotNew,
}: {
  mode: Mode;
  result: ReagentComparisonResult;
  lotOld?: string;
  lotNew?: string;
}) {
  const content = mode === 'scatter'
    ? scatterContent(result, lotOld, lotNew)
    : blandContent(result);

  return (
    <svg
      className="rc-chart-svg"
      viewBox={`0 0 ${SIZE.width} ${SIZE.height}`}
      shapeRendering="geometricPrecision"
      textRendering="geometricPrecision"
      role="img"
      aria-label={mode === 'scatter' ? 'Biểu đồ tương quan hai lô hoá chất' : 'Biểu đồ Bland-Altman hai lô hoá chất'}
    >
      {content}
    </svg>
  );
}

function chartRange(minimum: number, maximum: number): Range {
  // Lề 8% dải dữ liệu; kể cả khi mọi điểm bằng nhau thì vẫn có một dải để
  // trục và đường tham chiếu đọc được.
  const spread = (maximum - minimum) || Math.abs(maximum) || 1;
  const padding = spread * 0.08;
  return [minimum - padding, maximum + padding];
}

function makeScale(xRange: Range, yRange: Range, labelWidth = 0): Scale {
  const [xMin, xMax] = xRange;
  const [yMin, yMax] = yRange;
  const innerWidth = SIZE.width - PAD.left - PAD.right - labelWidth;
  const innerHeight = SIZE.height - PAD.top - PAD.bottom;
  return {
    px: (value) => PAD.left + ((value - xMin) / (xMax - xMin)) * innerWidth,
    py: (value) => SIZE.height - PAD.bottom - ((value - yMin) / (yMax - yMin)) * innerHeight,
  };
}

function minOf(values: number[]): number {
  return values.reduce((minimum, value) => Math.min(minimum, value), values[0]);
}

function maxOf(values: number[]): number {
  return values.reduce((maximum, value) => Math.max(maximum, value), values[0]);
}

function tick(value: number): string {
  return String(+value.toFixed(2));
}

function statistic(value: number): string {
  return String(+value.toFixed(3));
}

function Axis({ xRange, yRange, xLabel, yLabel, scale }: {
  xRange: Range;
  yRange: Range;
  xLabel: string;
  yLabel: string;
  scale: Scale;
}) {
  const [xMin, xMax] = xRange;
  const [yMin, yMax] = yRange;
  const grid: ReactNode[] = [];
  for (let index = 0; index <= 5; index += 1) {
    const xValue = xMin + ((xMax - xMin) * index) / 5;
    const yValue = yMin + ((yMax - yMin) * index) / 5;
    grid.push(
      <g key={index}>
        <line x1={scale.px(xValue)} y1={PAD.top} x2={scale.px(xValue)} y2={SIZE.height - PAD.bottom} stroke={COLOR.grid} />
        <line x1={PAD.left} y1={scale.py(yValue)} x2={scale.px(xMax)} y2={scale.py(yValue)} stroke={COLOR.grid} />
        <text x={scale.px(xValue)} y={SIZE.height - PAD.bottom + 19} className="rc-chart-tick" fill={COLOR.muted} textAnchor="middle">{tick(xValue)}</text>
        <text x={PAD.left - 7} y={scale.py(yValue) + 3} className="rc-chart-tick" fill={COLOR.muted} textAnchor="end">{tick(yValue)}</text>
      </g>,
    );
  }

  return (
    <>
      {grid}
      <line x1={PAD.left} y1={SIZE.height - PAD.bottom} x2={scale.px(xMax)} y2={SIZE.height - PAD.bottom} stroke={COLOR.ink} strokeWidth="1.3" />
      <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={SIZE.height - PAD.bottom} stroke={COLOR.ink} strokeWidth="1.3" />
      <text x={(PAD.left + scale.px(xMax)) / 2} y={SIZE.height - 7} className="rc-chart-axis-label" fill={COLOR.ink} textAnchor="middle">{xLabel}</text>
      <text transform={`translate(13, ${(PAD.top + SIZE.height - PAD.bottom) / 2}) rotate(-90)`} className="rc-chart-axis-label" fill={COLOR.ink} textAnchor="middle">{yLabel}</text>
    </>
  );
}

function regressionLine(fit: ReagentComparisonResult['pb'], [low, high]: Range, scale: Scale) {
  if (!fit) return null;
  const { a, b } = fit;
  // Hai trục dùng chung miền giá trị. Cắt cả hoành độ tại giao điểm với
  // cạnh trên và dưới để giữ nguyên độ dốc của đường Passing–Bablok.
  let start = low, end = high;
  if (b === 0) {
    if (a < low || a > high) return null;
  } else {
    const atLow = (low - a) / b, atHigh = (high - a) / b;
    start = Math.max(low, Math.min(atLow, atHigh));
    end = Math.min(high, Math.max(atLow, atHigh));
    if (start >= end) return null;
  }
  // Chặn sai số dấu phẩy động tại hai mép khung.
  const y = (x: number) => scale.py(Math.min(high, Math.max(low, a + b * x)));
  return <line data-reference="passing-bablok" x1={scale.px(start)} y1={y(start)}
    x2={scale.px(end)} y2={y(end)} stroke={COLOR.teal} strokeWidth="2" />;
}

function scatterContent(result: ReagentComparisonResult, lotOld?: string, lotNew?: string) {
  const values = result.o.concat(result.n);
  const range = chartRange(minOf(values), maxOf(values));
  const scale = makeScale(range, range);
  const [low, high] = range;

  return (
    <>
      <Axis
        xRange={range}
        yRange={range}
        scale={scale}
        xLabel={`Lô cũ (${lotOld || 'cũ'})`}
        yLabel={`Lô mới (${lotNew || 'mới'})`}
      />
      <line x1={scale.px(low)} y1={scale.py(low)} x2={scale.px(high)} y2={scale.py(high)} stroke={COLOR.muted} strokeWidth="1.4" strokeDasharray="5 4" />
      {regressionLine(result.pb, range, scale)}
      {result.o.map((value, index) => (
        <circle key={index} cx={scale.px(value)} cy={scale.py(result.n[index])} r="4.5" fill={COLOR.teal} fillOpacity="0.78" stroke={CHART_SURFACE} strokeWidth="1.2" />
      ))}
    </>
  );
}

function blandContent(result: ReagentComparisonResult) {
  const averages = result.o.map((value, index) => (value + result.n[index]) / 2);
  const upper = result.md + 1.96 * result.sdd;
  const lower = result.md - 1.96 * result.sdd;
  const xRange = chartRange(minOf(averages), maxOf(averages));
  const yRange = chartRange(minOf(result.d.concat(lower)), maxOf(result.d.concat(upper)));
  // Dành cột riêng cho nhãn để chữ không che điểm đo. Khi các đường
  // sát nhau chỉ điều chỉnh nhãn và đoạn nối, giữ nguyên tung độ thật.
  const scale = makeScale(xRange, yRange, 165);
  const [xLow, xHigh] = xRange;
  const right = scale.px(xHigh);
  const equal = upper === lower;
  const bias = { value: result.md, color: COLOR.amber, ink: CHART_BIAS_TEXT, label: equal ? 'Bias = hai giới hạn' : 'Bias' };
  const refs = equal ? [bias] : [
    { value: upper, color: COLOR.red, ink: COLOR.red, label: '+1.96SD' },
    bias,
    { value: lower, color: COLOR.red, ink: COLOR.red, label: '−1.96SD' },
  ];
  const gap = 19;
  const middle = Math.max(PAD.top + gap, Math.min(SIZE.height - PAD.bottom - gap, scale.py(result.md)));

  return (
    <>
      <Axis xRange={xRange} yRange={yRange} scale={scale} xLabel="Trung bình (cũ + mới)/2" yLabel="Hiệu số (cũ − mới)" />
      {yRange[0] <= 0 && yRange[1] >= 0 && !equal &&
        <line x1={scale.px(xLow)} y1={scale.py(0)} x2={right} y2={scale.py(0)} stroke={COLOR.line} />}
      {refs.map(({ value, label, color, ink }, i) => {
        const y = scale.py(value);
        const labelY = equal || i === 1 ? middle : i === 0 ? Math.min(y, middle - gap) : Math.max(y, middle + gap);
        return <g key={label} data-reference={label}>
          <line x1={scale.px(xLow)} y1={y} x2={right} y2={y} stroke={color} strokeWidth="1.6" strokeDasharray={value === result.md ? undefined : '5 4'} />
          <line x1={right} y1={y} x2={right + 12} y2={labelY} stroke={color} />
          <text x={right + 16} y={labelY + 4} className="rc-chart-tick" fill={ink}>
            {equal ? <>{label}<tspan x={right + 16} dy="16">{statistic(value)}</tspan></> : `${label} ${statistic(value)}`}
          </text>
        </g>;
      })}
      {averages.map((value, index) => (
        <circle key={index} cx={scale.px(value)} cy={scale.py(result.d[index])} r="4.5" fill={COLOR.amber} stroke={CHART_SURFACE} strokeWidth="1.2" />
      ))}
    </>
  );
}
