import { XLSX_COLOR } from '../../main/domain/report-palette';
// Báo cáo Six Sigma dạng bảng: một kỳ để lưu hồ sơ, hoặc nhiều kỳ để so sánh
// cùng một xét nghiệm. Dùng ExcelJS ở renderer để chạy được cả Electron và
// bản xem trước trên localhost.
import type { SigmaLevelResult, SigmaPeriodView, Test } from '../../shared/qc-api';
import { CHART_INK, CHART_MUTED_TEXT, CHART_SURFACE, SIGMA_CHART_COLORS, chartLevelColor } from './chart-colors';
import { levelDash } from './qc-marker';
import { mdcAxis, mdcBounds, mdcMarkers, mdcSectors } from './mdc-layout';
import { designBlockedReason, formatSigmaPeriod as periodLabel, levelAt, mdcRatios, savedTea, sigmaDesignEligible, sigmaLevels, sigmaOf, teaText } from './sigma-workflow';
export { levelAt, sigmaOf, teaText } from './sigma-workflow';
import { SIGMA_BOUND_LINES, SIGMA_NO_DATA, formatSigma, sigmaPresentation, sigmaGrade, sigmaLineColor } from './sigma-scale';
import { TEA_SOURCES } from './sigma-tea';
import { sigmaFilenames } from './report-filenames';
import { safeSheetName } from '../../main/domain/xlsx-sheet-name';

export interface SigmaReportInput {
  test: Pick<Test, 'name' | 'unit'>;
  instrumentName: string;
  periods: SigmaPeriodView[];
  mode: 'period' | 'comparison';
}

type Zone = { label: string; fill: string; ink: string };

/** Bậc Sigma kèm màu nền/chữ dạng ARGB, lấy từ thang chung `sigma-scale.ts`.
 * Bản in PDF (`sigma-print-report.ts`) dùng lại đúng các màu này để hai bản
 * báo cáo tô cùng một bậc. */
export function zone(value: number | null | undefined): Zone {
  const grade = sigmaGrade(value);
  return grade ? { label: grade.label, fill: grade.fill, ink: grade.ink }
    : { label: 'Chưa đủ dữ liệu', fill: SIGMA_NO_DATA.fill, ink: SIGMA_NO_DATA.ink };
}

function currentDate(): string { return new Intl.DateTimeFormat('vi-VN').format(new Date()); }

function columnName(index: number): string {
  let name = '';
  for (let value = index; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + (value - 1) % 26) + name;
  return name;
}

function numberOrBlank(value: number | null | undefined): number | '' { return Number.isFinite(value) ? Number(value) : ''; }

/** Nhãn bậc trên cả hai bản xuất. Số liệu chưa đủ điều kiện hoặc chưa rà soát
 * phải ghi rõ là ước tính như trên màn hình. */
export function gradeLabel(level: SigmaLevelResult | undefined): string {
  const sigma = sigmaOf(level);
  return `${level && sigma != null && !sigmaDesignEligible(level) ? 'Ước tính · ' : ''}${zone(sigma).label}`;
}

export function qcDesign(level: SigmaLevelResult | undefined): string {
  if (level?.cvIssue) return level.targetMean === 0 ? 'Mean đích = 0' : 'Rà soát CV';
  return level?.qualityDesign ? `N=${level.qualityDesign.n}, R=${level.qualityDesign.r}` : '—';
}

/** Bảng "Giải thích bậc Sigma": một giá trị mẫu của mỗi bậc (để lấy nhãn và
 * màu qua `zone()`) kèm khoảng Sigma. Excel và PDF cùng đọc danh sách này. */
export const SIGMA_GRADE_LEGEND: ReadonlyArray<{ sample: number; range: string }> = [
  { sample: 6, range: 'Sigma ≥ 6' }, { sample: 5, range: '5 ≤ Sigma < 6' }, { sample: 4, range: '4 ≤ Sigma < 5' },
  { sample: 3, range: '3 ≤ Sigma < 4' }, { sample: 2, range: 'Sigma < 3' },
];

/** Dùng cùng thang Sigma và thứ tự mức cho mọi nhóm kỳ trên cả hai bản xuất.
 * Đo chữ trước khi chia nhóm để cột và nhãn đều nằm trọn trong phần của mình. */
export function drawPeriodCharts(periods: SigmaPeriodView[], levels: number[]) {
  const charts: { png: string; width: number; height: number; range: string }[] = [];
  if (typeof document === 'undefined' || !periods.length || !levels.length) return charts;

  const rows = periods.map(period => ({
    label: periodLabel(period.period),
    values: levels.map(level => sigmaOf(levelAt(period, level))),
  }));
  const values = rows.flatMap(row => row.values).filter((n): n is number => n !== null);
  if (!values.length) return charts;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return charts;

  const valueFont = 'bold 13px Arial', axisFont = '12px Arial';
  const labelOf = (value: number) => formatSigma(value, true);
  const height = 380, top = 46, bottom = height - 40, right = 20, renderScale = 4;
  const min = Math.min(0, Math.min(...values));
  const max = Math.max(8, Math.max(...values));
  const step = Math.max(1, Math.ceil((max - min) / 8));
  // Làm tròn ra ngoài theo bước chia để giá trị âm nhỏ vẫn có một khoảng dưới mốc 0.
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  // Giữ chỗ cho nhãn ở hai đầu. Nửa âm nằm trên hàng tháng, không tràn xuống dưới.
  const plotBottom = bottom - (low < 0 ? 24 : 0);
  const y = (n: number) => plotBottom - (n - low) / (high - low) * (plotBottom - top - 24);
  const zero = y(0);
  const ticks = Array.from({ length: (high - low) / step + 1 }, (_, i) => low + i * step);

  ctx.font = axisFont;
  const left = Math.max(46, ...ticks.map(tick => Math.ceil(ctx.measureText(String(tick)).width) + 18));
  ctx.font = valueFont;
  const pitch = Math.max(32, ...values.map(n => Math.ceil(ctx.measureText(labelOf(n)).width) + 10));
  const groupWidth = pitch * levels.length;
  const slot = Math.max(96, groupWidth + 20);
  const capacity = Math.max(1, Math.floor((1080 - left - right) / slot));
  const parts = Math.ceil(rows.length / capacity);
  const barWidth = Math.min(36, pitch - 10);
  const { bands, axis, trendGrid } = SIGMA_CHART_COLORS;

  for (let part = 0; part < parts; part++) {
    const group = rows.slice(Math.floor(part * rows.length / parts), Math.floor((part + 1) * rows.length / parts));
    const width = Math.max(620, left + right + slot * group.length);
    const plotWidth = width - left - right;
    canvas.width = width * renderScale;
    canvas.height = height * renderScale;
    ctx.scale(renderScale, renderScale);
    ctx.fillStyle = CHART_SURFACE;
    ctx.fillRect(0, 0, width, height);

    const band = (from: number, to: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(left, from, plotWidth, to - from);
    };
    band(top, y(6), bands.high);
    band(y(6), y(4), bands.good);
    band(y(4), y(3), bands.borderline);
    band(y(3), bottom, bands.low);

    const line = (at: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(left, at);
      ctx.lineTo(width - right, at);
      ctx.stroke();
    };
    ctx.font = axisFont;
    ctx.fillStyle = CHART_MUTED_TEXT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const tick of ticks) {
      if (tick !== 0) line(y(tick), trendGrid);
      ctx.fillText(String(tick), left - 8, y(tick));
    }
    ctx.setLineDash([5, 4]);
    for (const threshold of [3, 6]) line(y(threshold), sigmaLineColor(threshold));
    ctx.setLineDash([]);
    ctx.strokeStyle = axis;
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(left, bottom);
    ctx.stroke();
    line(zero, axis);

    ctx.textAlign = 'center';
    group.forEach((row, i) => {
      const center = left + (i + .5) * plotWidth / group.length;
      ctx.font = valueFont;
      row.values.forEach((value, j) => {
        if (value == null) return;
        const x = center - groupWidth / 2 + (j + .5) * pitch;
        const end = y(value);
        ctx.fillStyle = chartLevelColor(levels[j]);
        ctx.fillRect(x - barWidth / 2, Math.min(zero, end), barWidth, Math.abs(end - zero));
        // Viền trắng tách nhãn khỏi đường lưới và các ngưỡng 3σ, 6σ.
        const label = labelOf(value), labelY = end + (value < 0 ? 12 : -12);
        ctx.strokeStyle = CHART_SURFACE;
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.strokeText(label, x, labelY);
        ctx.fillStyle = CHART_INK;
        ctx.fillText(label, x, labelY);
      });
      ctx.font = axisFont;
      ctx.fillStyle = CHART_MUTED_TEXT;
      ctx.fillText(row.label, center, bottom + 20);
    });
    let legendX = left;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = valueFont;
    for (const level of levels) {
      const label = `Mức ${level}`;
      ctx.fillStyle = chartLevelColor(level);
      ctx.fillRect(legendX, 14, 12, 12);
      ctx.fillStyle = CHART_INK;
      ctx.fillText(label, legendX + 18, 25);
      legendX += 18 + ctx.measureText(label).width + 22;
    }
    const range = parts === 1 ? '' : group.length === 1 ? group[0].label : `${group[0].label} – ${group[group.length - 1].label}`;
    const png = canvas.toDataURL('image/png').split(',')[1];
    if (png) charts.push({ png, width, height, range });
  }
  return charts;
}

function mdcPoints(periods: SigmaPeriodView[], levels: number[]) {
  return levels.flatMap(level => periods.flatMap((period, periodIndex) => {
    const levelData = levelAt(period, level);
    const ratios = levelData ? mdcRatios(levelData) : null;
    return ratios ? [{ ...ratios, level, periodIndex }] : [];
  }));
}

function mdcLayout(periods: SigmaPeriodView[], levels: number[]) {
  const points = mdcPoints(periods, levels);
  const width = 760, height = 380, left = 58, right = 18, top = 42, bottom = 50, renderScale = 4;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const xAxis = mdcAxis(Math.max(0, ...points.map(point => point.cvRatio)), 60);
  const yAxis = mdcAxis(Math.max(0, ...points.map(point => point.biasRatio)), 100);
  const px = (value: number) => left + value / xAxis.max * plotWidth;
  const py = (value: number) => height - bottom - value / yAxis.max * plotHeight;
  const groups = mdcMarkers(points, periods.length, px, py);
  return { points, groups, width, height, left, right, top, bottom, renderScale, plotWidth, plotHeight, xAxis, yAxis, px, py };
}

export function mdcNotes(periods: SigmaPeriodView[], levels: number[]) {
  const percent = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 6 }) + '%';
  const { groups } = mdcLayout(periods, levels);
  const notes = groups.filter(group => group.levels.length > 1)
    .map(group => `Điểm trùng · Mức ${group.levels.join(', ')} · CV/TEa ${percent(group.cvRatio)} · |Bias|/TEa ${percent(group.biasRatio)} · ${group.members.length} kết quả`);
  const near = new Set(groups.filter(g => g.nearby).map(g => g.nearbyLevels.join(', ')));
  for (const ids of near) notes.push(`Điểm gần nhau · Mức ${ids} · Đối chiếu từng kỳ trong bảng kết quả.`);
  return notes;
}

/** Dùng cùng tỷ lệ CV/TEa và |Bias|/TEa với biểu đồ MDC trong ứng dụng. */
export function drawMdcChart(periods: SigmaPeriodView[], levels: number[]): string | null {
  if (typeof document === 'undefined') return null;
  const { points, groups, width, height, left, right, top, bottom, renderScale, plotWidth, plotHeight, xAxis, yAxis, px, py } = mdcLayout(periods, levels);
  if (!points.length) return null;
  const canvas = document.createElement('canvas'); canvas.width = width * renderScale; canvas.height = height * renderScale;
  const context = canvas.getContext('2d'); if (!context) return null;
  context.scale(renderScale, renderScale); context.fillStyle = CHART_SURFACE; context.fillRect(0, 0, width, height);
  context.fillStyle = CHART_SURFACE; context.strokeStyle = SIGMA_CHART_COLORS.frame; context.strokeRect(left, top, plotWidth, plotHeight);
  context.strokeStyle = SIGMA_CHART_COLORS.mdcGrid; context.lineWidth = .7; context.fillStyle = CHART_MUTED_TEXT; context.font = '10px Arial'; context.textAlign = 'right';
  yAxis.ticks.forEach((value) => { const y = py(value); context.beginPath(); context.moveTo(left, y); context.lineTo(width - right, y); context.stroke(); context.fillText(value.toLocaleString('vi-VN'), left - 7, y + 3); });
  context.textAlign = 'center'; xAxis.ticks.forEach((value) => context.fillText(value.toLocaleString('vi-VN'), px(value), height - bottom + 15));

  context.font = 'bold 10px Arial';
  const bounds = mdcBounds(SIGMA_BOUND_LINES, px, py, 10, groups, text => context.measureText(text).width);
  context.save();
  context.beginPath(); context.rect(left, top, plotWidth, plotHeight); context.clip();
  for (const { color, endX, endY } of bounds) {
    context.strokeStyle = color; context.lineWidth = 1;
    context.beginPath(); context.moveTo(px(0), py(100)); context.lineTo(endX, endY); context.stroke();
  }
  for (const level of levels) {
    const series = points.filter(point => point.level === level);
    if (series.length < 2) continue;
    context.strokeStyle = chartLevelColor(level);
    context.lineWidth = 1.4;
    context.setLineDash(levelDash(level - 1));
    context.beginPath();
    series.forEach((point, index) => index ? context.lineTo(px(point.cvRatio), py(point.biasRatio)) : context.moveTo(px(point.cvRatio), py(point.biasRatio)));
    context.stroke();
  }
  context.restore();
  context.textAlign = 'center';
  context.lineJoin = 'round';
  context.strokeStyle = CHART_SURFACE;
  context.lineWidth = 3;
  for (const { label, x, y, color } of bounds) {
    context.strokeText(label, x, y);
    context.fillStyle = color;
    context.fillText(label, x, y);
  }
  context.strokeStyle = SIGMA_CHART_COLORS.axis; context.lineWidth = .9;
  context.beginPath(); context.moveTo(left, top); context.lineTo(left, height - bottom); context.lineTo(width - right, height - bottom); context.stroke();

  // Vẽ điểm sau khi bỏ vùng cắt và vẽ trục để giữ trọn cả điểm ở góc.
  for (const { x, y, levels: ids, radius } of groups) {
    for (const { level, start, end } of mdcSectors(ids)) {
      context.fillStyle = chartLevelColor(level);
      context.beginPath();
      if (ids.length > 1) context.moveTo(x, y);
      context.arc(x, y, radius, start, end);
      context.fill();
    }
    context.beginPath(); context.arc(x, y, radius, 0, 2 * Math.PI);
    context.strokeStyle = CHART_SURFACE; context.lineWidth = 1.2; context.stroke();
  }
  // Vòng chia màu cho biết có điểm kề bên. Tâm điểm vẫn nằm đúng số đo.
  for (const g of groups) {
    if (!g.nearby || g.nearbyLevels.length < 2) continue;
    context.lineWidth = 2;
    for (const { level, start, end } of mdcSectors(g.nearbyLevels)) {
      context.strokeStyle = chartLevelColor(level);
      context.beginPath(); context.arc(g.x, g.y, g.radius + 1.5, start, end); context.stroke();
    }
  }
  context.textAlign = 'left';
  let legendX = left;
  for (const level of levels) {
    const label = `Mức ${level}`;
    context.strokeStyle = chartLevelColor(level);
    context.lineWidth = 2.5;
    context.setLineDash(levelDash(level - 1));
    context.beginPath(); context.moveTo(legendX, 20); context.lineTo(legendX + 28, 20); context.stroke();
    context.fillStyle = CHART_INK;
    context.fillText(label, legendX + 34, 24);
    legendX += 34 + context.measureText(label).width + 18;
  }
  context.setLineDash([]);
  context.fillStyle = SIGMA_CHART_COLORS.axisText; context.font = 'bold 10px Arial'; context.textAlign = 'center'; context.fillText('CV / TEa (%)', left + plotWidth / 2, height - 7);
  context.save(); context.translate(14, top + plotHeight / 2); context.rotate(-Math.PI / 2); context.fillText('|BIAS| / TEa (%)', 0, 0); context.restore();
  return canvas.toDataURL('image/png').split(',')[1] || null;
}

function download(bytes: ArrayBuffer, filename: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename;
  document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
}

/** Mẫu báo cáo giống file Six Sigma người dùng cung cấp. `comparison` giữ một
 * xét nghiệm, nhưng mỗi dòng là một kỳ để bảng và biểu đồ cho thấy xu hướng. */
/** Một số khi mọi mức lưu cùng TEa, nếu khác nhau thì ghi từng mức để in ra
 * vẫn đọc được. */
function savedTeaCell(levels: ReturnType<typeof savedTea>['levels']): string | number {
  const values = new Set(levels.map(item => item.tea));
  if (values.size > 1) return levels.map(item => `Mức ${item.level}: ${item.tea == null ? '—' : item.tea.toFixed(2).replace('.', ',')}`).join('\n');
  return levels[0]?.tea ?? '—';
}

export async function exportSigmaReportXlsx(input: SigmaReportInput): Promise<string | null> {
  try {
    const { default: ExcelJS } = await import('exceljs');
    const periods = [...input.periods].sort((left, right) => left.period.localeCompare(right.period));
    const levels = sigmaLevels(periods);
    if (!periods.length || !levels.length) return 'Chưa có dữ liệu Six Sigma để xuất báo cáo.';
    const workbook = new ExcelJS.Workbook(); workbook.creator = 'QC Lab'; workbook.created = new Date();
    const columnsPerLevel = 7, baseColumns = 4, lastColumn = baseColumns + levels.length * columnsPerLevel, lastName = columnName(lastColumn);
    const onePeriod = input.mode === 'period';
    const displayedPeriod = periodLabel(periods[0].period);
    const sheetName = onePeriod ? `Kỳ ${displayedPeriod.replace('/', '-')}` : 'So sánh các kỳ';
    const sheet = workbook.addWorksheet(safeSheetName(sheetName), { views: [{ state: 'frozen', ySplit: 3, activeCell: 'A4', showGridLines: false }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: .25, right: .25, top: .35, bottom: .35, header: .2, footer: .2 } } });
    const title = onePeriod ? `BÁO CÁO THEO DÕI SIX SIGMA – KỲ ${displayedPeriod}` : 'BÁO CÁO TỔNG HỢP THEO DÕI SIX SIGMA – SO SÁNH CÁC KỲ';
    sheet.mergeCells(`A1:${lastName}1`); sheet.getCell('A1').value = title;
    sheet.getCell('A1').font = { name: 'Arial', size: 13, bold: true, color: { argb: XLSX_COLOR.paper } }; sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XLSX_COLOR.sigmaHead } }; sheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' }; sheet.getRow(1).height = 28;
    sheet.mergeCells(`A2:${lastName}2`); sheet.getCell('A2').value = `Xét nghiệm: ${input.test.name}${input.test.unit ? ` (${input.test.unit})` : ''}${input.instrumentName ? ` · Máy: ${input.instrumentName}` : ''} · Xuất ngày ${currentDate()} · ${periods.length} kỳ`;
    sheet.getCell('A2').font = { name: 'Arial', size: 9, color: { argb: XLSX_COLOR.sigmaSubtitle }, italic: true }; sheet.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' }; sheet.getRow(2).height = 17;
    const headers = ['Xét nghiệm', onePeriod ? 'Kỳ' : 'Kỳ đánh giá', 'TEa (%)', 'TEa lúc lưu kỳ (%)'];
    levels.forEach((level) => headers.push(`Mức ${level}\nSigma`, `Mức ${level}\nXếp loại`, `Mức ${level}\nCV (%)`, `Mức ${level}\nBias (%)`, `Mức ${level}\nDPMO (quy đổi, dịch 1,5σ)`, `Mức ${level}\nYield (%)`, `Mức ${level}\nThiết kế QC`));
    const header = sheet.getRow(3); header.values = headers; header.height = 40;
    header.eachCell({ includeEmpty: true }, (cell) => { cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: XLSX_COLOR.paper } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XLSX_COLOR.sigmaHead } }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = { top: { style: 'thin', color: { argb: XLSX_COLOR.sigmaHeadBorder } }, bottom: { style: 'thin', color: { argb: XLSX_COLOR.sigmaHeadBorder } }, left: { style: 'thin', color: { argb: XLSX_COLOR.sigmaHeadBorder } }, right: { style: 'thin', color: { argb: XLSX_COLOR.sigmaHeadBorder } } }; });
    periods.forEach((period, index) => {
      const saved = savedTea(period);
      const row = sheet.getRow(index + 4); const values: (string | number)[] = [onePeriod || index === 0 ? input.test.name : '', periodLabel(period.period), teaText(period), savedTeaCell(saved.levels)];
      levels.forEach((level) => { const item = levelAt(period, level), sigma = sigmaOf(item); values.push(numberOrBlank(sigma), gradeLabel(item), numberOrBlank(item?.cv), numberOrBlank(item?.biasEqa), numberOrBlank(item?.sigma?.dpmo), numberOrBlank(item?.sigma?.yieldPercent), qcDesign(item)); });
      row.values = values;
      // Mỗi dòng chữ 9pt cần khoảng 12pt khi TEa ghi theo từng mức.
      row.height = Math.max(28, String(values[3]).split('\n').length * 12 + 4);
      if (saved.levels.some(item => item.tea != null)) {
        row.getCell(4).note = 'Nguồn TEa lúc lưu kỳ: ' + (TEA_SOURCES.find(item => item.value === saved.source)?.label ?? saved.source);
      }
      // Giữ bố cục báo cáo và cho phép đối chiếu TEa thực dùng của từng mức.
      if (typeof values[2] === 'string' && period.levels.length) {
        row.getCell(3).note = period.levels.map(level =>
          'Mức ' + level.level + ': ' + (level.tea == null ? 'Chưa có TEa' : level.tea.toFixed(2) + '%')
        ).join('\n');
      }
      levels.forEach((level, levelIndex) => {
        const item = levelAt(period, level);
        if (item && sigmaOf(item) != null && !sigmaDesignEligible(item)) {
          row.getCell(baseColumns + levelIndex * columnsPerLevel + 2).note = 'Ước tính: ' + designBlockedReason(item);
        }
      });
      row.eachCell({ includeEmpty: true }, (cell) => { cell.font = { name: 'Arial', size: 9, color: { argb: XLSX_COLOR.sigmaText } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: index % 2 ? XLSX_COLOR.paper : XLSX_COLOR.sigmaStripe } }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = { bottom: { style: 'thin', color: { argb: XLSX_COLOR.sigmaBorder } }, left: { style: 'thin', color: { argb: XLSX_COLOR.sigmaBorder } }, right: { style: 'thin', color: { argb: XLSX_COLOR.sigmaBorder } } }; });
      row.getCell(1).font = { name: 'Arial', size: 9, bold: true, color: { argb: XLSX_COLOR.sigmaAssay } };
      levels.forEach((level, levelIndex) => { const sigmaColumn = baseColumns + levelIndex * columnsPerLevel + 1, gradeColumn = sigmaColumn + 1, grade = zone(sigmaOf(levelAt(period, level))); [sigmaColumn, gradeColumn].forEach((column) => { row.getCell(column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: grade.fill } }; row.getCell(column).font = { name: 'Arial', size: 9, bold: true, color: { argb: grade.ink } }; }); });
    });
    if (!onePeriod && periods.length > 1) {
      sheet.mergeCells(4, 1, periods.length + 3, 1);
      sheet.getCell(4, 1).fill = { type: 'pattern', pattern: 'none' };
    }
    const widths = [26, 13, 15, 15]; levels.forEach(() => widths.push(10, 20, 10, 13, 12, 11, 15)); widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
    for (let row = 4; row <= periods.length + 3; row++) {
      levels.forEach((_, index) => {
        const start = baseColumns + index * columnsPerLevel + 1;
        const cell = sheet.getCell(row, start);
        if (typeof cell.value === 'number') cell.numFmt = sigmaPresentation(cell.value).numFmt;
        for (const offset of [2, 3, 5]) sheet.getCell(row, start + offset).numFmt = '0.00';
        const dpmo = sheet.getCell(row, start + 4);
        dpmo.numFmt = typeof dpmo.value === 'number' && dpmo.value < 10 ? '0.00' : '#,##0';
      });
      for (const column of [3, 4]) if (typeof sheet.getCell(row, column).value === 'number') sheet.getCell(row, column).numFmt = '0.00';
    }
    const legendStart = periods.length + 5;
    sheet.mergeCells(`A${legendStart}:C${legendStart}`);
    sheet.getCell(`A${legendStart}`).value = 'GIẢI THÍCH BẬC SIGMA';
    sheet.getCell(`A${legendStart}`).font = { name: 'Arial', size: 10, bold: true, color: { argb: XLSX_COLOR.paper } };
    sheet.getCell(`A${legendStart}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XLSX_COLOR.sigmaHead } };
    sheet.getCell(`A${legendStart}`).alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(legendStart).height = 22;
    const legend = SIGMA_GRADE_LEGEND;
    legend.forEach(({ sample, range }, index) => {
      const row = legendStart + index + 1;
      const grade = zone(sample);
      sheet.mergeCells(row, 2, row, 3);
      sheet.getCell(row, 1).value = grade.label;
      sheet.getCell(row, 2).value = range;
      sheet.getRow(row).height = 22;
      for (let column = 1; column <= 3; column++) {
        const cell = sheet.getCell(row, column);
        cell.border = {
          top: { style: 'thin', color: { argb: XLSX_COLOR.sigmaLegendBorder } }, bottom: { style: 'thin', color: { argb: XLSX_COLOR.sigmaLegendBorder } },
          left: { style: 'thin', color: { argb: XLSX_COLOR.sigmaLegendBorder } }, right: { style: 'thin', color: { argb: XLSX_COLOR.sigmaLegendBorder } },
        };
      }
      const labelCell = sheet.getCell(row, 1), explanationCell = sheet.getCell(row, 2);
      labelCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: grade.fill } };
      labelCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: grade.ink } };
      labelCell.alignment = { horizontal: 'center', vertical: 'middle' };
      explanationCell.font = { name: 'Arial', size: 10, color: { argb: XLSX_COLOR.sigmaSubtitle } };
      explanationCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    });
    let chartRow = legendStart + legend.length + 3;
    for (const { png, width, height, range } of drawPeriodCharts(periods, levels)) {
      sheet.mergeCells(chartRow, 1, chartRow, lastColumn);
      sheet.getCell(chartRow, 1).value = 'BIỂU ĐỒ SIGMA – SO SÁNH CÁC MỨC QC' + (range ? ' · ' + range : '');
      sheet.getCell(chartRow, 1).font = { name: 'Arial', size: 10, bold: true, color: { argb: XLSX_COLOR.sigmaHead } };
      const image = workbook.addImage({ base64: png, extension: 'png' });
      sheet.addImage(image, { tl: { col: 0, row: chartRow }, ext: { width, height } });
      // Excel tính chiều cao hàng bằng point, kích thước ảnh bằng pixel ở 96 dpi.
      chartRow += Math.ceil(height * 72 / 96 / sheet.properties.defaultRowHeight) + 2;
    }
    const mdcChart = drawMdcChart(periods, levels);
    if (mdcChart) {
      sheet.mergeCells(chartRow, 1, chartRow, lastColumn);
      sheet.getCell(chartRow, 1).value = 'BIỂU ĐỒ QUYẾT ĐỊNH PHƯƠNG PHÁP (MDC)';
      sheet.getCell(chartRow, 1).font = { name: 'Arial', size: 10, bold: true, color: { argb: XLSX_COLOR.sigmaHead } };
      const image = workbook.addImage({ base64: mdcChart, extension: 'png' });
      sheet.addImage(image, { tl: { col: 0, row: chartRow }, ext: { width: 760, height: 380 } });
      chartRow += Math.ceil(380 * 72 / 96 / sheet.properties.defaultRowHeight) + 2;
      for (const note of mdcNotes(periods, levels)) {
        sheet.mergeCells(chartRow, 1, chartRow, lastColumn);
        const cell = sheet.getCell(chartRow, 1);
        cell.value = note;
        cell.font = { name: 'Arial', size: 10, color: { argb: XLSX_COLOR.sigmaHead } };
        chartRow++;
      }
    }
    const bytes = await workbook.xlsx.writeBuffer();
    download(bytes, sigmaFilenames(input.test.name, periods, input.mode, input.instrumentName).xlsx);
    return null;
  } catch (error) { return error instanceof Error ? error.message : 'Không tạo được báo cáo Six Sigma.'; }
}
