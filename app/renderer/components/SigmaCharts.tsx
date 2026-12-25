// Biểu đồ Six Sigma/MDC dựng bằng SVG React thuần. Không thao tác DOM toàn
// cục hoặc innerHTML; dữ liệu là SigmaPeriodView từ IPC/SQLite.
import { useMemo, useState, type ReactNode } from 'react';
import { mdcAxis, mdcBounds, mdcMarkers, mdcSectors } from '../lib/mdc-layout';
import { mdcRatios } from '../lib/sigma-workflow';
import { SIGMA_BOUND_LINES, formatSigma, sigmaLineColor } from '../lib/sigma-scale';
import { EmptyState } from './EmptyState';
import { levelDash } from '../lib/qc-marker';
import { chartLevelColor, CHART_SURFACE, SIGMA_CHART_COLORS } from '../lib/chart-colors';
import type { SigmaPeriodView } from '../../shared/qc-api';

// Hai biểu đồ dùng chung vùng vẽ. Lề ngoài dành cho số trên trục Y và nhãn 3σ, 6σ.
const W = 1000, H = 275, L = 45, R = 16, T = 23, B = 42;
const width = W - L - R, height = H - T - B;
const sidePadding = 32;
const chartViewBox = `${-sidePadding} 0 ${W + 2 * sidePadding} ${H}`;
const yTitleTransform = `translate(${L - 56},${T + height / 2}) rotate(-90)`;

function ChartFrame({ label, children }: { label: string; children: ReactNode }) {
  return <svg viewBox={chartViewBox} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label}>
    <rect x={L} y={T} width={width} height={height} fill={CHART_SURFACE} stroke={SIGMA_CHART_COLORS.frame} />
    {children}
  </svg>;
}

function ChartAxes({ xTitle, yTitle }: { xTitle?: string; yTitle: string }) {
  return <>
    <line x1={L} y1={H - B} x2={W - R} y2={H - B} stroke={SIGMA_CHART_COLORS.axis} strokeWidth=".9" />
    <line x1={L} y1={T} x2={L} y2={H - B} stroke={SIGMA_CHART_COLORS.axis} strokeWidth=".9" />
    {xTitle && <text x={L + width / 2} y={H - 7} fontSize="var(--text-xs)" fill={SIGMA_CHART_COLORS.axisText} textAnchor="middle" fontWeight="var(--weight-bold)">{xTitle}</text>}
    <text transform={yTitleTransform} fontSize="var(--text-xs)" fill={SIGMA_CHART_COLORS.axisText} textAnchor="middle" fontWeight="var(--weight-bold)">{yTitle}</text>
  </>;
}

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

function levelStroke(level: number) {
  return levelDash(level - 1).join(' ') || undefined;
}

function Legend({ level, index }: { level: number; index: number }) {
  const color = chartLevelColor(level);
  const x = 56 + index * 88;
  return <g><line x1={x} y1="10" x2={x + 25} y2="10" stroke={color} strokeWidth="2.5" strokeDasharray={levelStroke(level)} /><text x={x + 31} y="13" fontSize="var(--text-xs)" fill="var(--text-tertiary)" fontWeight="var(--weight-bold)">Mức {level}</text></g>;
}

// Phần màu của điểm trùng hoặc của vòng chỉ các mức gần nhau.
function levelSlices(levels: number[], x: number, y: number, r: number, ring = false) {
  return mdcSectors(levels).map(({ level, start, end }) => {
    const color = chartLevelColor(level);
    const arc = `${x + r * Math.cos(start)} ${y + r * Math.sin(start)} A${r} ${r} 0 0 1 ${x + r * Math.cos(end)} ${y + r * Math.sin(end)}`;
    return <path key={level} pointerEvents="none" d={ring ? 'M' + arc : `M${x} ${y} L${arc} Z`}
      fill={ring ? 'none' : color} stroke={ring ? color : undefined} strokeWidth={ring ? 2 : undefined} />;
  });
}

export function SigmaTrendChart({ periods }: { periods: SigmaPeriodView[] }) {
  const rows = useMemo(() => validPeriods(periods), [periods]);
  const levels = useMemo(() => levelsOf(rows), [rows]);
  if (!rows.length) return <EmptyChart kind="trend" />;

  const values = rows.flatMap(period => period.levels.flatMap(level => Number.isFinite(level.sigma?.sigma) ? [level.sigma!.sigma] : []));
  const minSigma = Math.min(0, Math.floor(Math.min(...values))), maxSigma = Math.max(8, Math.ceil(Math.max(...values)));
  const ticks = Array.from({ length: 5 }, (_, index) => minSigma + (maxSigma - minSigma) * index / 4);
  const chartPad = 34;
  const px = (index: number) => rows.length <= 1 ? L + width / 2 : L + chartPad + index / (rows.length - 1) * (width - chartPad * 2);
  const py = (sigma: number) => T + (maxSigma - sigma) / (maxSigma - minSigma) * height;
  // Tách nhãn ra ngoài khung, giữ nguyên đường ngưỡng và thang dọc.
  const label3 = py(3);
  const label6 = Math.min(py(6), label3 - 21);
  const columns = rows.map((row, index) => row.levels.flatMap(item => {
    const sigma = item.sigma?.sigma;
    return sigma != null && Number.isFinite(sigma)
      ? [{ x: px(index), y: py(sigma), level: item.level, sigma, period: row.period }] : [];
  }));
  const band = (from: number, to: number, fill: string) => <rect key={`${from}-${to}`} x={L} y={py(to)} width={width} height={py(from) - py(to)} fill={fill} />;

  return <div className="sg-svg-chart"><ChartFrame label="Xu hướng Sigma theo kỳ">
    {band(6, maxSigma, SIGMA_CHART_COLORS.bands.high)}{band(4, 6, SIGMA_CHART_COLORS.bands.good)}{band(3, 4, SIGMA_CHART_COLORS.bands.borderline)}{band(minSigma, 3, SIGMA_CHART_COLORS.bands.low)}
    {ticks.map((sigma) => <g key={sigma}><line x1={L} y1={py(sigma)} x2={W - R} y2={py(sigma)} stroke={SIGMA_CHART_COLORS.trendGrid} strokeWidth=".7" /><text x={L - 7} y={py(sigma) + 3} fontSize="var(--text-xs)" fill="var(--text-tertiary)" textAnchor="end">{Number(sigma.toFixed(1))}</text></g>)}
    {[3, 6].map(sigma => {
      const color = sigmaLineColor(sigma), y = py(sigma), labelY = sigma === 3 ? label3 : label6;
      return <g key={sigma}>
        <line x1={L} y1={y} x2={W - R} y2={y} stroke={color} strokeWidth=".85" strokeDasharray="4 4" />
        <line x1={W - R} y1={y} x2={W - R + 11} y2={labelY} stroke={color} />
        <text x={W - R + 14} y={labelY + 4} fontSize="var(--text-xs)" fill={color} fontWeight="var(--weight-bold)">{sigma}σ</text>
      </g>;
    })}
    {levels.map((level, levelIndex) => {
      const color = chartLevelColor(level);
      const points = columns.flatMap(column => column.filter(p => p.level === level));
      return <g key={level} data-qc-level={level}>
        {points.length > 1 && <polyline points={points.map(point => `${point.x},${point.y}`).join(' ')} fill="none" stroke={color} strokeDasharray={levelStroke(level)} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
        <Legend level={level} index={levelIndex} />
      </g>;
    })}
    {rows.map((period, index) => (rows.length <= 6 || index === 0 || index === rows.length - 1) && <text key={period.id} x={px(index)} y={H - B + 15} fontSize="var(--text-xs)" fill="var(--text-tertiary)" textAnchor="middle">{periodLabel(period.period)}</text>)}
    <ChartAxes yTitle="Sigma" />
    {columns.map((column, i) => column.map(point => {
      const same = column.filter(p => p.sigma === point.sigma);
      if (same[0] !== point) return null;
      const near = column.filter(p => Math.abs(p.y - point.y) < 8);
      const gap = Math.min(...column.filter(p => p.sigma !== point.sigma).map(p => Math.abs(p.y - point.y)));
      const r = same.length > 1 ? Math.max(4, Math.min(6, gap / 2)) : i === rows.length - 1 ? 3.7 : 3;
      const label = near.map(p => `${periodTitle(p.period)} · Mức ${p.level} · Sigma ${formatSigma(p.sigma)}`).join('\n');
      return <g key={point.level}>
        {same.length > 1 && levelSlices(same.map(p => p.level), point.x, point.y, r)}
        <circle cx={point.x} cy={point.y} r={r} fill={same.length > 1 ? 'transparent' : chartLevelColor(point.level)}
          stroke={CHART_SURFACE} strokeWidth="1.2" aria-label={label}><title>{label}</title></circle>
        {near.length > same.length && levelSlices(near.map(p => p.level), point.x, point.y, r + 1, true)}
      </g>;
    }))}
  </ChartFrame></div>;
}

export function SigmaMdcChart({ periods }: { periods: SigmaPeriodView[] }) {
  const rows = useMemo(() => validPeriods(periods), [periods]);
  const levels = useMemo(() => levelsOf(rows), [rows]);
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  if (!rows.length) return <EmptyChart kind="mdc" />;

  const series = levels.map(level => ({
    level, color: chartLevelColor(level), points: rows.flatMap((period, periodIndex) => {
      const levelData = period.levels.find(item => item.level === level);
      const ratios = levelData ? mdcRatios(levelData) : null;
      return levelData && ratios ? [{ ...ratios, level, periodIndex, period: period.period, levelData }] : [];
    }),
  }));
  const points = series.flatMap(s => s.points);
  const x = mdcAxis(Math.max(0, ...points.map(p => p.cvRatio)), 60);
  const y = mdcAxis(Math.max(0, ...points.map(p => p.biasRatio)), 100);
  const px = (value: number) => L + value / x.max * width;
  const py = (value: number) => H - B - value / y.max * height;
  const groups = mdcMarkers(points, rows.length, px, py);
  const tip = groups.find(group => group.key === (pinned ?? hover));
  const bounds = mdcBounds(SIGMA_BOUND_LINES, px, py, 13, groups);
  const toggle = (key: string) => setPinned(current => current === key ? null : key);
  return <div className="sg-svg-chart" onKeyDown={event => {
    if (event.key === 'Escape') { setPinned(null); setHover(null); }
  }}><ChartFrame label="Biểu đồ quyết định phương pháp MDC">
    {y.ticks.map((value) => <g key={value}><line x1={L} y1={py(value)} x2={W - R} y2={py(value)} stroke={SIGMA_CHART_COLORS.mdcGrid} strokeWidth=".7" /><text x={L - 7} y={py(value) + 3} fontSize="var(--text-xs)" fill="var(--text-tertiary)" textAnchor="end">{value}</text></g>)}
    {x.ticks.map((value) => <text key={value} x={px(value)} y={H - B + 15} fontSize="var(--text-xs)" fill="var(--text-tertiary)" textAnchor="middle">{value}</text>)}
    {bounds.map(({ sigma, color, endX, endY }) =>
      <line key={sigma} x1={px(0)} y1={py(100)} x2={endX} y2={endY} stroke={color} strokeWidth="1" strokeLinecap="round" />)}
    {series.map(({ level, color, points }, levelIndex) => <g key={level} data-qc-level={level}>
      {points.length > 1 && <polyline points={points.map(p => `${px(p.cvRatio)},${py(p.biasRatio)}`).join(' ')} fill="none" stroke={color} strokeWidth="1.4" strokeDasharray={levelStroke(level)} />}
      <Legend level={level} index={levelIndex} />
    </g>)}
    {bounds.map(({ sigma, color, label, x, y }) =>
      <text key={sigma} x={x} y={y} textAnchor="middle" fontSize="var(--text-xs)" fill={color} stroke={CHART_SURFACE} strokeWidth="3" paintOrder="stroke" strokeLinejoin="round" fontWeight="var(--weight-bold)">{label}</text>)}
    <ChartAxes xTitle="CV / TEa (%)" yTitle="|BIAS| / TEa (%)" />
    {groups.map(({ key, x, y, levels, nearbyLevels, results, radius: r }) => {
      const shared = levels.length > 1;
      return <g key={key}>
        {shared && levelSlices(levels, x, y, r)}
        <circle cx={x} cy={y} r={r} fill={shared ? 'transparent' : chartLevelColor(levels[0])}
          stroke={CHART_SURFACE} strokeWidth="1.2" className="sg-mdc-point" role="button" tabIndex={0}
          aria-label={`Mức ${nearbyLevels.join(', ')} · ${results.length} kết quả`} aria-pressed={pinned === key}
          onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(null)}
          onFocus={() => setHover(key)} onBlur={() => setHover(null)} onClick={() => toggle(key)}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(key); }
          }} />
      </g>;
    })}
    {groups.map(g => g.nearby && g.nearbyLevels.length > 1 &&
      <g key={'ring-' + g.key}>{levelSlices(g.nearbyLevels, g.x, g.y, g.radius + 1.5, true)}</g>)}
  </ChartFrame>
  {tip && <div className={`sg-chart-tooltip sg-mdc-tip${tip.x > W / 2 ? ' is-left' : ''}${pinned ? ' is-pinned' : ''}`}
    tabIndex={pinned ? 0 : undefined}>
    {pinned && <button type="button" className="sg-tip-close" onClick={() => { setPinned(null); setHover(null); }}>Đóng</button>}
    <b>{tip.nearby && 'Điểm gần nhau · '}Mức {tip.nearbyLevels.join(', ')} · {tip.results.length} kết quả</b>
    {!tip.nearby && <div>CV/TEa: {tip.cvRatio.toFixed(2)}% · |Bias|/TEa: {tip.biasRatio.toFixed(2)}%</div>}
    {!pinned && tip.results.length > 2 && <div>Bấm để xem tất cả các kỳ</div>}
    {(pinned ? tip.results : tip.results.slice(0, 2)).map(p =>
      <div key={p.period + '/' + p.level}>
        <b>{periodTitle(p.period)} · Mức {p.level} · Sigma {formatSigma(p.levelData.sigma?.sigma)}</b>
        {tip.nearby && <div>CV/TEa: {+p.cvRatio.toFixed(6)}% · |Bias|/TEa: {+p.biasRatio.toFixed(6)}%</div>}
        <div className="muted">CV {Number(p.levelData.cv).toFixed(2)}% · Bias {Number(p.levelData.biasEqa).toFixed(2)}%</div>
      </div>)}
  </div>}
  </div>;
}
