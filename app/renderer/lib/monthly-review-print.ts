// Bản in biên bản xem xét dữ liệu QC tháng (GV4 mục 2): biểu mẫu có kiểm soát
// tài liệu. Bản đã ký nhận số liệu, nhận diện đơn vị và kết luận của lần ký được chọn.
import type { QcMonthlyReviewData, QcMonthlyReviewSignature, QcMonthlyReviewSignedCopy } from '../../shared/qc-api';
import { REVIEW_CONCLUSION_LABELS } from '../../main/domain/monthly-review';
import { NCE_STATUS_LABEL } from '../../main/domain/nce/labels';
import { DOCUMENT_CSS, documentHeader, escapeHtml, signatureBlock, type PrintIdentity } from './print-document';

export const fixed = (value: number | null | undefined, digits: number) => (value == null || !Number.isFinite(value) ? '—' : value.toFixed(digits));
export const monthLabel = (ym: string) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
const reviewDateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
export function dateTimeText(iso: string): string {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? reviewDateTime.format(time) : '';
}

export const nceStatusText = (status: string) => (NCE_STATUS_LABEL as Record<string, string>)[status] || status;

export const REVIEW_HEADERS = ['Máy', 'Xét nghiệm', 'Mức', 'Lô', 'n', 'Dùng TK', 'Bị loại', 'Mean', 'SD', 'CV%', 'Mean đích', 'CV đích %', 'Dịch (SD)', 'Bias %', 'Huỷ'];

/** Một dòng số liệu dùng chung cho bảng trên trang và bản in. */
export function reviewRowCells(row: QcMonthlyReviewData['rows'][number]): string[] {
  const d = row.decimal_places;
  return [
    row.instrument_name, row.test_name, `M${row.level}`, row.lot || '—', String(row.n), String(row.accepted), String(row.rejected),
    fixed(row.mean, d), fixed(row.sd, d + 1), fixed(row.cv, 2), `${fixed(row.target_mean, d)}${row.target_changed ? ' *' : ''}`, fixed(row.target_cv, 2),
    fixed(row.shift_sd, 2), fixed(row.bias_pct, 2), row.voided ? `${row.voided}${row.voided_rejected ? ` (${row.voided_rejected} lần chạy loại)` : ''}` : '0',
  ];
}

export function totalsText(review: QcMonthlyReviewData): string {
  const t = review.totals;
  return `${t.points} kết quả · ${t.accepted} dùng thống kê · ${t.rejected_runs} lần chạy bị loại · ${t.voided} điểm huỷ${t.voided_rejected ? ` (${t.voided_rejected} thuộc lần chạy bị loại)` : ''} · ${t.nce} hồ sơ NCE, ${t.nce_open} chưa đóng`;
}

/** Dùng chung cách gộp ô trên màn hình và bản in; giữ định danh xét nghiệm
 * để không gộp nhầm hai xét nghiệm trùng tên. Không sửa thứ tự số liệu. */
export function reviewRowGroups(rows: QcMonthlyReviewData['rows']) {
  const groups: { row: QcMonthlyReviewData['rows'][number]; machineSpan: number; testSpan: number }[][] = [];
  for (let start = 0; start < rows.length;) {
    const first = rows[start];
    let end = start + 1;
    while (end < rows.length && rows[end].instrument_name === first.instrument_name
      && (first.instrument_name !== '' || rows[end].test_id === first.test_id)) end++;
    const group: (typeof groups)[number] = [];
    for (let index = start; index < end; index++) {
      const row = rows[index];
      let testSpan = 0;
      if (index === start || rows[index - 1].test_id !== row.test_id) {
        let next = index + 1;
        while (next < end && rows[next].test_id === row.test_id) next++;
        testSpan = next - index;
      }
      group.push({ row, machineSpan: index === start ? end - start : 0, testSpan });
    }
    groups.push(group);
    start = end;
  }
  return groups;
}

export function reviewAttention(row: QcMonthlyReviewData['rows'][number], column: number) {
  return (column === 6 && row.rejected > 0) || (column === 14 && row.voided > 0);
}

function reviewPrintBody(rows: QcMonthlyReviewData['rows']): string {
  return reviewRowGroups(rows).map((group) => `<tbody class="review-group">${group.map(({ row, machineSpan, testSpan }) => {
    const cells = reviewRowCells(row);
    const machineCell = machineSpan ? `<td rowspan="${machineSpan}">${escapeHtml(cells[0])}</td>` : '';
    const testCell = testSpan ? `<td rowspan="${testSpan}">${escapeHtml(cells[1])}</td>` : '';
    return `<tr>${machineCell}${testCell}${cells.slice(2).map((cell, index) => `<td${reviewAttention(row, index + 2) ? ' class="attention"' : ''}>${escapeHtml(cell)}</td>`).join('')}</tr>`;
  }).join('')}</tbody>`).join('');
}

function renderMonthlyReview(identity: PrintIdentity | null, review: QcMonthlyReviewData, signature?: QcMonthlyReviewSignature): string {
  const rows = reviewPrintBody(review.rows);
  const nce = review.nce.length
    ? `<table><thead><tr><th>Hồ sơ</th><th>Xét nghiệm</th><th>Loại sai số</th><th>Trạng thái</th></tr></thead><tbody>${review.nce.map((row) => `<tr><td>${escapeHtml(row.nce_id)}</td><td>${escapeHtml(row.test_name)}</td><td>${escapeHtml(row.error_class || '—')}</td><td>${escapeHtml(nceStatusText(row.status))}</td></tr>`).join('')}</tbody></table>`
    : '<p class="meta">Không có hồ sơ NCE nào có lần chạy trong tháng.</p>';
  const conclusion = signature
    ? `<p><b>Kết luận:</b> ${escapeHtml(REVIEW_CONCLUSION_LABELS[signature.conclusion])}${signature.note ? ` — ${escapeHtml(signature.note)}` : ''}</p><p class="meta">Người xem xét: ${escapeHtml(signature.reviewer_name)} · ${escapeHtml(dateTimeText(signature.reviewed_at))}</p>`
    : '<p class="meta">Chưa có kết luận xem xét.</p>';
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Biên bản xem xét QC tháng</title>
  <style>
    @page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}
    body{color:var(--report-body-text);margin:0;}
    h2{color:var(--report-heading-text);margin:12px 0 5px;break-after:avoid;}
    p{margin:4px 0}p.meta{color:var(--report-muted-text);}
    table{width:100%;border-collapse:collapse;} table:has(.review-group){font-size:var(--report-size-dense)} th,td{border:1px solid var(--report-table-border);padding:3px 5px;text-align:center;vertical-align:middle;overflow-wrap:anywhere;}
    th{background:var(--report-table-head);print-color-adjust:exact;-webkit-print-color-adjust:exact;} thead{display:table-header-group} tr{break-inside:avoid}
    td.attention{background:var(--report-warn-surface);color:var(--report-warn-text);print-color-adjust:exact}
    .review-group{break-inside:avoid;}
    ${DOCUMENT_CSS}
  </style></head><body>
  ${documentHeader(identity, 'Biên bản xem xét dữ liệu nội kiểm', `Tháng ${monthLabel(review.ym)}${signature ? '' : ' · Bản chưa ký'}`, [totalsText(review)], { showPrintDate: !signature })}
  ${signature && !identity ? '<p class="meta">Lần ký này chưa lưu thông tin đơn vị và mẫu biểu. Bản in chỉ dùng nội dung đã lưu.</p>' : ''}
  ${review.open_items ? `<p><b>Việc còn tồn:</b> ${escapeHtml(review.open_items)}</p>` : ''}
  <h2>Số liệu theo xét nghiệm, mức và lô</h2>
  <table><thead><tr>${REVIEW_HEADERS.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead>${rows || `<tbody><tr><td colspan="${REVIEW_HEADERS.length}">Không có kết quả QC trong tháng.</td></tr></tbody>`}</table>
  <p class="meta">Mean, SD, CV tính trên kết quả dùng thống kê (không thuộc lần chạy bị loại). Dịch (SD) = (Mean − Mean đích) / SD đích. * Mean/SD đích đổi trong tháng.</p>
  <h2>Hồ sơ khắc phục sự cố (NCE)</h2>${nce}
  <h2>Kết luận xem xét</h2>${conclusion}
  ${signatureBlock()}</body></html>`;
}

export function buildMonthlyReviewPrintHtml(identity: PrintIdentity, review: QcMonthlyReviewData): string {
  return renderMonthlyReview(identity, review);
}

export function buildMonthlyReviewSignedCopyHtml({ data, identity, signature }: QcMonthlyReviewSignedCopy): string {
  return renderMonthlyReview(identity, data, signature);
}
