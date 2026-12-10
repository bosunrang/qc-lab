// Biểu đồ Six Sigma/MDC dựng bằng SVG React thuần. Không thao tác DOM toàn
// cục hoặc innerHTML; dữ liệu là SigmaPeriodView từ IPC/SQLite.
import { useMemo, useState } from 'react';
import { mdcRatios } from '../lib/sigma-workflow';
import { SIGMA_BOUND_LINES, sigmaLineColor } from '../lib/sigma-scale';
import { EmptyState } from './EmptyState';
import { CHART_SURFACE, SIGMA_CHART_COLORS } from '../lib/chart-colors';
import type { SigmaLevelResult, SigmaPeriodView } from '../../shared/qc-api';

const LEVEL_COLORS = SIGMA_CHART_COLORS.levels;

/** Chỉ kỳ có ít nhất một mức đã tính Sigma mới xuất hiện trên biểu đồ; kỳ mới
 * chưa nhập CV/Bias không tạo một biểu đồ trống. */
function validPeriods(periods: SigmaPeriodView[]): SigmaPeriodView[] {
  return [...periods]
    .sort((a, b) => a.period.localeCompare(b.period))
    .filter((period) => period.levels.some((level) => Number.isFinite(level.sigma?.sigma)));
}

function levelsOf(periods: SigmaPeriodView[]): number[] {
  return Array.from(new Set(periods.flatMap((period) => period.levels
    .filter((level) => Number.isFinite(level.sigma?.sigma))
    .map((level) => level.level)))).sort((a, b) => a - b);
}

function periodLabel(period: string): string { return period.split('-').reverse().join('/'); }
function periodTitle(period: string): string { return `Kỳ ${period.slice(5)}/${period.slice(0, 4)}`; }

function EmptyChart({ kind }: { kind: 'trend' | 'mdc' }) {
  const trend = kind === 'trend';
  return <div role="status">
    <EmptyState title={trend ? 'Chưa có kỳ Sigma đủ điều kiện để vẽ xu hướng' : 'Chưa đủ dữ liệu để xác định vị trí MDC'}>
      {trend
        ? 'Nhập CV IQC và Bias EQA/EQC cho cùng một mức QC trong mục “Số liệu theo kỳ”.'
        : 'MDC cần TEa, CV IQC và Bias EQA/EQC đầy đủ trong cùng một kỳ và mức QC.'}
    </EmptyState>
  </div>;
}

function Legend({ level, index }: { level: number; index: number }) {
  const color = LEVEL_COLORS[index % LEVEL_COLORS.length];
  const x = 56 + index * 88;
  return <g><rect x={x} y="9" width="12" height="3" rx="1.5" fill={color} /><text x={x + 17} y="13" fontSize="var(--text-xs)" fill="var(--text-tertiary)" fontWeight="700">Mức {level}</text></g>;
}

export function SigmaTrendChart({ periods }: { periods: SigmaPeriodView[] }) {
  const rows = useMemo(() => validPeriods(periods), [periods]);
  const levels = useMemo(() => levelsOf(rows), [rows]);
  if (!rows.length) return <EmptyChart kind="trend" />;

  const values = rows.flatMap(period => period.levels.flatMap(level => Number.isFinite(level.sigma?.sigma) ? [level.sigma!.sigma] : []));
  const minSigma = Math.min(0, Math.floor(Math.min(...values))), maxSigma = Math.max(8, Math.ceil(Math.max(...values)));
  const ticks = Array.from({ length: 5 }, (_, index) => minSigma + (maxSigma - minSigma) * index / 4);
  const W = 1000, H = 245, L = 42, R = 16, T = 23, B = 34, chartPad = 34;
  const px = (index: number) => rows.length <= 1 ? L + (W - L - R) / 2 : L + chartPad + index / (rows.length - 1) * (W - L - R - chartPad * 2);
  const py = (sigma: number) => T + (maxSigma - sigma) / (maxSigma - minSigma) * (H - T - B);
  const width = W - L - R;
  const height = H - T - B;
  const band = (from: number, to: number, fill: string) => <rect key={`${from}-${to}`} x={L} y={py(to)} width={width} height={py(from) - py(to)} fill={fill} />;

  return <div className="sg-svg-chart"><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Xu hướng Sigma theo kỳ">
    <rect x={L} y={T} width={width} height={height} fill={CHART_SURFACE} stroke={SIGMA_CHART_COLORS.frame} />
    {band(6, maxSigma, SIGMA_CHART_COLORS.bands.high)}{band(4, 6, SIGMA_CHART_COLORS.bands.good)}{band(3, 4, SIGMA_CHART_COLORS.bands.borderline)}{band(minSigma, 3, SIGMA_CHART_COLORS.bands.low)}
    {ticks.map((sigma) => <g key={sigma}><line x1={L} y1={py(sigma)} x2={W - R} y2={py(sigma)} stroke={SIGMA_CHART_COLORS.trendGrid} strokeWidth=".7" /><text x={L - 7} y={py(sigma) + 3} fontSize="var(--text-xs)" fill="var(--text-tertiary)" textAnchor="end">{Number(sigma.toFixed(1))}</text></g>)}
    {[3, 6].map((sigma) => <g key={`reference-${sigma}`}><line x1={L} y1={py(sigma)} x2={W - R} y2={py(sigma)} stroke={sigmaLineColor(sigma)} strokeWidth=".85" strokeDasharray="4 4" /><text x={W - R - 4} y={py(sigma) - 4} fontSize="var(--text-xs)" fill={sigmaLineColor(sigma)} textAnchor="end" fontWeight="700">{sigma}σ</text></g>)}
    {levels.map((level, levelIndex) => {
      const color = LEVEL_COLORS[levelIndex % LEVEL_COLORS.length];
      const points = rows.flatMap((period, index) => {
        const sigma = period.levels.find((item) => item.level === level)?.sigma?.sigma;
        return Number.isFinite(sigma) ? [{ x: px(index), y: py(Number(sigma)), sigma: Number(sigma), period: period.period }] : [];
      });
      return <g key={level}>
        {points.length > 1 && <polyline points={points.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
        {points.map((point, pointIndex) => <circle key={`${point.x}-${point.y}`} cx={point.x} cy={point.y} r={pointIndex === points.length - 1 ? 3.7 : 3} fill={color} stroke={CHART_SURFACE} strokeWidth="1.2"><title>{`${periodTitle(point.period)} · Mức ${level} · Sigma ${point.sigma.toFixed(2)}`}</title></circle>)}
        <Legend level={level} index={levelIndex} />
      </g>;
    })}
    {rows.map((period, index) => (rows.length <= 6 || index === 0 || index === rows.length - 1) && <text key={period.id} x={px(index)} y={H - B + 14} fontSize="var(--text-xs)" fill="var(--text-tertiary)" textAnchor="middle">{periodLabel(period.period)}</text>)}
    <line x1={L} y1={H - B} x2={W - R} y2={H - B} stroke={SIGMA_CHART_COLORS.axis} strokeWidth=".9" /><line x1={L} y1={T} x2={L} y2={H - B} stroke={SIGMA_CHART_COLORS.axis} strokeWidth=".9" />
    <text transform={`translate(13,${(T + H - B) / 2}) rotate(-90)`} fontSize="var(--text-xs)" fill={SIGMA_CHART_COLORS.axisText} textAnchor="middle" fontWeight="700">Sigma</text>
  </svg></div>;
}

interface MdcPoint { x: number; y: number; index: number; level: number; period: string; levelData: SigmaLevelResult; cvRatio: number; biasRatio: number }

export function SigmaMdcChart({ periods }: { periods: SigmaPeriodView[] }) {
  const rows = useMemo(() => validPeriods(periods), [periods]);
  const levels = useMemo(() => levelsOf(rows), [rows]);
  const [tip, setTip] = useState<MdcPoint | null>(null);
  if (!rows.length) return <EmptyChart kind="mdc" />;

  const W = 1000, H = 275, L = 45, R = 16, T = 23, B = 42;
  // Thang THÍCH ỨNG, không kẹp điểm về mép. Bản trước vẽ tại
  // `min(60, cvRatio)` / `min(100, biasRatio)`, nên một phương pháp
  // CV/TEa 95% · |Bias|/TEa 130% (Sigma −0,32) nằm đúng trên đường 0σ của
  // hình — đọc ra một Sigma khác hẳn Sigma thật. Biểu đồ xu hướng đã bỏ kẹp
  // thang từ lượt trước; đây là chỗ còn sót.
  const ratioRows = rows.flatMap((period) => period.levels.flatMap((level) => {
    const value = mdcRatios(level);
    return value ? [value] : [];
  }));
  const axis = (observed: number, floor: number) => {
    const target = Math.max(floor, observed);
    const raw = target / 6;
    const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((candidate) => candidate >= raw) ?? 10 * pow;
    return { max: Math.ceil(target / step) * step, step };
  };
  const x = axis(Math.max(0, ...ratioRows.map((item) => item.cvRatio)), 60);
  const y = axis(Math.max(0, ...ratioRows.map((item) => item.biasRatio)), 100);
  const xMax = x.max, yMax = y.max;
  const ticks = ({ max, step }: { max: number; step: number }) => Array.from({ length: Math.round(max / step) + 1 }, (_, index) => Number((index * step).toFixed(4)));
  const px = (value: number) => L + value / xMax * (W - L - R);
  const py = (value: number) => H - B - value / yMax * (H - T - B);
  const pointGroups = levels.map((level, levelIndex) => ({
    level, color: LEVEL_COLORS[levelIndex % LEVEL_COLORS.length], points: rows.flatMap((period, index): MdcPoint[] => {
      const levelData = period.levels.find((item) => item.level === level);
      const ratios = levelData ? mdcRatios(levelData) : null;
      if (!levelData || !ratios) return [];
      const { cvRatio, biasRatio } = ratios;
      return [{ x: px(cvRatio), y: py(biasRatio), index, level, period: period.period, levelData, cvRatio, biasRatio }];
    }),
  }));

  return <div className="sg-svg-chart"><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Biểu đồ quyết định phương pháp MDC">
    <rect x={L} y={T} width={W - L - R} height={H - T - B} fill={CHART_SURFACE} stroke={SIGMA_CHART_COLORS.frame} />
    {ticks(y).map((value) => <g key={value}><line x1={L} y1={py(value)} x2={W - R} y2={py(value)} stroke={SIGMA_CHART_COLORS.mdcGrid} strokeWidth=".7" /><text x={L - 7} y={py(value) + 3} fontSize="var(--text-xs)" fill="var(--text-tertiary)" textAnchor="end">{value}</text></g>)}
    {ticks(x).map((value) => <text key={value} x={px(value)} y={H - B + 15} fontSize="var(--text-xs)" fill="var(--text-tertiary)" textAnchor="middle">{value}</text>)}
    {SIGMA_BOUND_LINES.map(([sigma, color]) => {
      const x2 = Math.min(xMax, 100 / sigma), y2 = 100 - sigma * x2;
      return <g key={sigma}><line x1={px(0)} y1={py(100)} x2={px(x2)} y2={py(y2)} stroke={color} strokeWidth="1" strokeLinecap="round" opacity=".88" /><text x={px(x2) + 3} y={py(y2) - 6} fontSize="var(--text-xs)" fill={CHART_SURFACE} stroke={CHART_SURFACE} strokeWidth="3" strokeLinejoin="round" fontWeight="700">{sigma}σ</text><text x={px(x2) + 3} y={py(y2) - 6} fontSize="var(--text-xs)" fill={color} fontWeight="700">{sigma}σ</text></g>;
    })}
    {pointGroups.map(({ level, color, points }, levelIndex) => <g key={level}>
      {points.length > 1 && <polyline points={points.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke={color} strokeOpacity=".3" strokeWidth=".9" strokeDasharray="3 3" />}
      {points.map((point) => <circle key={`${point.period}-${point.level}`} cx={point.x} cy={point.y} r={point.index === rows.length - 1 ? 4.8 : 3.2} fill={color} fillOpacity={point.index === rows.length - 1 ? .95 : .62} stroke={CHART_SURFACE} strokeWidth="1.2" className="sg-mdc-point" onMouseEnter={() => setTip(point)} onMouseLeave={() => setTip(null)} />)}
      <Legend level={level} index={levelIndex} />
    </g>)}
    <line x1={L} y1={H - B} x2={W - R} y2={H - B} stroke={SIGMA_CHART_COLORS.axis} strokeWidth=".9" /><line x1={L} y1={T} x2={L} y2={H - B} stroke={SIGMA_CHART_COLORS.axis} strokeWidth=".9" />
    <text x={(L + W - R) / 2} y={H - 7} fontSize="var(--text-xs)" fill={SIGMA_CHART_COLORS.axisText} textAnchor="middle" fontWeight="700">CV / TEA (%)</text>
    <text transform={`translate(13,${(T + H - B) / 2}) rotate(-90)`} fontSize="var(--text-xs)" fill={SIGMA_CHART_COLORS.axisText} textAnchor="middle" fontWeight="700">|BIAS| / TEA (%)</text>
  </svg>
  {tip && <div className="sg-chart-tooltip"><b>{periodTitle(tip.period)} · Mức {tip.level}</b><div>Sigma: <strong>{Number(tip.levelData.sigma?.sigma).toFixed(2)}</strong></div><div>CV/TEa: {tip.cvRatio.toFixed(1)}% · |Bias|/TEa: {tip.biasRatio.toFixed(1)}%</div><div className="muted">CV {Number(tip.levelData.cv).toFixed(2)}% · Bias {Number(tip.levelData.biasEqa).toFixed(2)}%</div></div>}
  </div>;
}


