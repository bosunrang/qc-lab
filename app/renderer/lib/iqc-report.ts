// Dữ liệu và trang in nội kiểm. Chỉ nhóm/lọc để trình bày; Z, luật và kết
// luận lấy nguyên từ main, không đánh giá lại Westgard trong renderer.
import type { ReportNceRow, ReportPointRow } from '../../shared/qc-api';
import type { QcMultiLevelSeries } from '../components/QcChart';
import { compareQcPointOrder } from '../../main/domain/sort-order';
import { ERROR_CLASS_LABEL } from '../../main/domain/westgard-rules';
import { NCE_SOURCE_LABEL, NCE_STATUS_LABEL, NCE_TIER_LABEL } from '../../main/domain/nce/labels';
import { vnDate } from './format';
import { qcZText } from './westgard-view';
import { qcLegendHtml } from './qc-legend';
import QC_CHART_CSS from '../print/qc-chart.css?raw';
import { DOCUMENT_CSS, documentHeader, escapeHtml as esc, signatureBlock, type PrintIdentity } from './print-document';

export const NCE_HEADERS = ['Mã NCE', 'Ngày phát hiện', 'Nguồn', 'Mô tả', 'Loại sai số', 'Tầng xử lý', 'Hạn xử lý', 'Trạng thái'];
export const DETAIL_HEADERS = ['Ngày', 'Lô', 'Lần chạy', 'Giá trị', 'Z', 'Kết luận Westgard', 'Người thực hiện', 'Trạng thái dữ liệu'];
const VERDICTS = { ok: 'Đạt', warn: 'Cảnh báo', rej: 'Loại bỏ', none: 'Chưa đánh giá' };

export function nceRow(r: ReportNceRow): string[] {
  return [r.nce_id || '—', vnDate(r.detected_at), NCE_SOURCE_LABEL[r.source] || r.source, r.description || '—',
    ERROR_CLASS_LABEL[r.error_class] ?? ERROR_CLASS_LABEL[''], NCE_TIER_LABEL[r.tier] || '—',
    r.due_date ? vnDate(r.due_date) : '—', NCE_STATUS_LABEL[r.status] || r.status];
}

/** Giữ mọi dòng, kể cả đã huỷ; sắp ngày/lần chạy tự nhiên trong từng mức. */
export function iqcLevelGroups(points: readonly ReportPointRow[], from = '', to = '') {
  const groups = new Map<number, ReportPointRow[]>();
  for (const point of points) {
    if ((from && point.date < from) || (to && point.date > to)) continue;
    const group = groups.get(point.level) ?? [];
    group.push(point);
    groups.set(point.level, group);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([level, rows]) => ({ level, points: rows.sort(compareQcPointOrder) }));
}

// Ảnh và ghi chú phải cùng xác định điểm nào có Z để vẽ, kể cả Z bằng 0.
function chartZ(point: ReportPointRow) {
  return !point.voided && point.verdict !== 'none' && Number.isFinite(point.z) ? point.z : null;
}

/** Tách mức/lô để không nối hai lô khác nhau thành một đường QC. */
export function iqcChartSeries(points: readonly ReportPointRow[], from = '', to = ''): QcMultiLevelSeries[] {
  const series: QcMultiLevelSeries[] = [];
  for (const group of iqcLevelGroups(points, from, to)) {
    const lots = new Map<string, QcMultiLevelSeries>();
    for (const point of group.points) {
      const z = chartZ(point);
      if (z === null) continue;
      let item = lots.get(point.lot);
      if (!item) {
        item = { level: group.level, lot: point.lot, label: `Mức ${group.level} · ${point.lot || 'Chưa rõ lô'}`, points: [] };
        lots.set(point.lot, item);
      }
      item.points.push({ date: point.date, runId: point.run_id, val: point.val, z,
        verdict: point.verdict, rules: point.rules, accepted: point.accepted, runRejectedBy: point.run_rejected_by });
    }
    series.push(...lots.values());
  }
  return series;
}

function verdictText(point: ReportPointRow): string {
  if (point.voided) return '—';
  const rules = point.rules.length ? ` · ${point.rules.join(', ')}` : '';
  const excluded = !point.accepted && point.verdict !== 'rej' && point.run_rejected_by.length
    ? ` · Lần chạy bị loại ở ${point.run_rejected_by.map((level) => `Mức ${level}`).join(', ')}` : '';
  return `${excluded ? 'Loại bỏ' : VERDICTS[point.verdict]}${rules}${excluded}`;
}

export function iqcRangeText(from: string, to: string) {
  return `Khoảng thời gian: ${from ? vnDate(from) : '(không giới hạn)'} — ${to ? vnDate(to) : '(không giới hạn)'}`;
}

export interface IqcReportInput {
  identity: PrintIdentity; label: string; from: string; to: string;
  points: readonly ReportPointRow[]; nce: ReportNceRow[] | null; charts: readonly string[];
  other_lots?: { points: number; nce: number };
}

export function detailRow(point: ReportPointRow) {
  const z = point.voided ? '—' : qcZText(point.z);
  return [vnDate(point.date), point.lot || '—', point.run_id || '—', point.val, z, verdictText(point), point.operator_name || '—', point.voided ? `Đã huỷ: ${point.void_reason}` : 'Còn hiệu lực'];
}

export function levelSummary(points: readonly ReportPointRow[]) {
  const voided = points.filter(point => point.voided).length;
  return `${points.length - voided} điểm còn hiệu lực${voided ? ` · ${voided} điểm đã huỷ` : ''}`;
}

export const NO_POINTS = 'Không có dữ liệu QC trong khoảng ngày đã chọn.';
export const noNceText = ({ other_lots }: Pick<IqcReportInput, 'other_lots'>) =>
  `Không có hồ sơ khắc phục nào${other_lots ? ' của nhóm lô này' : ''} trong khoảng ngày này.`;

export function iqcReportContent(input: IqcReportInput) {
  const { from, to } = input;
  const groups = iqcLevelGroups(input.points, from, to);
  let hasVoided = false, unevaluated = 0;
  for (const { points } of groups) {
    for (const point of points) {
      if (point.voided) hasVoided = true;
      else if (chartZ(point) === null) unevaluated++;
    }
  }
  const charts = input.charts.filter((png) => png.startsWith('data:image/png;base64,'));
  const notes: string[] = [];
  if (!charts.length) notes.push('Không có điểm QC còn hiệu lực và đủ Mean/SD để vẽ biểu đồ trong khoảng ngày này.');
  if (hasVoided) notes.push('Điểm đã huỷ chỉ hiển thị trong bảng chi tiết.');
  if (unevaluated) notes.push(`Có ${unevaluated} điểm chưa đủ dữ liệu đánh giá, chỉ hiển thị trong bảng chi tiết.`);
  // Báo cáo một nhóm lô phải nói rõ phần cùng khoảng ngày không nằm trong đó.
  const { points = 0, nce = 0 } = input.other_lots ?? {};
  const other = [points && `${points} điểm QC`, nce && `${nce} hồ sơ NCE`].filter(Boolean).join(' và ');
  if (other) notes.push(`Ngoài nhóm lô này còn ${other} trong cùng khoảng ngày.`);
  return { groups, charts, notes };
}

export function buildIqcPrintHtml(input: IqcReportInput): string {
  const { identity, label, from, to, nce } = input;
  const { groups, charts, notes } = iqcReportContent(input);
  const graph = charts.map((png) => `<figure class="lj"><img src="${esc(png)}" alt="Biểu đồ Levey-Jennings tổng hợp trong khoảng ngày báo cáo">${qcLegendHtml()}</figure>`).join('');
  const details = groups.length ? groups.map((group) => {
    const rows = group.points.map((point) => {
      const cells = detailRow(point);
      return `<tr${point.voided ? ' class="voided"' : ''}>${cells.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`;
    }).join('');
    // Nhãn mức nằm trong thead để được lặp lại khi bảng sang trang mới.
    return `<section class="iqc-level" data-qc-level="${group.level}"><table><colgroup><col style="width:9%"><col style="width:8%"><col style="width:14%"><col style="width:7%"><col style="width:6%"><col style="width:22%"><col style="width:14%"><col style="width:20%"></colgroup><thead><tr><th class="level-heading" colspan="${DETAIL_HEADERS.length}"><h2>Mức ${group.level}</h2><span>${levelSummary(group.points)}</span></th></tr><tr>${DETAIL_HEADERS.map((header) => `<th scope="col">${header}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></section>`;
  }).join('') : `<p class="meta">${NO_POINTS}</p>`;
  const appendix = nce ? `<section class="iqc-appendix${nce.length ? ' has-records' : ''}"><h2>Phụ lục NCE</h2>${nce.length
    ? `<table><thead><tr>${NCE_HEADERS.map((header) => `<th scope="col">${esc(header)}</th>`).join('')}</tr></thead><tbody>${nce.map((row) => `<tr>${nceRow(row).map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : `<p class="meta">${noNceText(input)}</p>`}</section>` : '';
  const range = iqcRangeText(from, to);
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo nội kiểm</title><style>
  @page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{color:var(--report-body-text);margin:0}
  h2{color:var(--report-heading-text);margin:16px 0 6px;break-after:avoid}p.meta{color:var(--report-muted-text);margin:8px 0}
  table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid var(--report-table-border);padding:4px 6px;text-align:center;vertical-align:middle;overflow-wrap:anywhere}
  th{background:var(--report-table-head);print-color-adjust:exact;-webkit-print-color-adjust:exact}thead{display:table-header-group}tr{break-inside:avoid}
  .iqc-level{margin-top:14px}.iqc-level th.level-heading{background:var(--report-table-group);padding:7px 8px;text-align:left}.level-heading h2{display:inline;margin:0 14px 0 0}.level-heading span{font-weight:400;color:var(--report-muted-text)}
  .iqc-level tbody td:nth-child(4),.iqc-level tbody td:nth-child(5){white-space:nowrap}
  tr.voided td{color:var(--report-muted-text);text-decoration:line-through}tr.voided td:last-child{text-decoration:none}
  .iqc-appendix.has-records{break-before:page}.iqc-appendix h2{margin-top:16px}
  ${DOCUMENT_CSS}${QC_CHART_CSS}</style></head><body>${documentHeader(identity, 'Báo cáo nội kiểm', label, [range])}
  ${graph}${notes.map(note => `<p class="meta">${esc(note)}</p>`).join('')}
  ${details}${appendix}${signatureBlock()}</body></html>`;
}
