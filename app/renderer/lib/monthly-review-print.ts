// Bản in biên bản xem xét dữ liệu QC tháng (GV4 mục 2): biểu mẫu có kiểm soát
// tài liệu. Bản đã ký nhận số liệu, nhận diện đơn vị và kết luận của lần ký được chọn.
import type { QcMonthlyReviewRow } from '../../shared/qc-api';
import { REVIEW_CONCLUSION_LABELS } from '../../main/domain/monthly-review';
import { groupReviewRows } from './monthly-review-groups';
import { DOCUMENT_CSS, documentHeader, escapeHtml, signatureBlock } from './print-document';
import {
  conclusionTitle, dateTimeText, errorClassText, fixed, reviewSubtitle, nceStatusText, totalsText, type MonthlyReviewDocument,
  MISSING_REVIEW_IDENTITY, MISSING_MACHINE_DETAILS, NO_REVIEW_CONCLUSION, NO_REVIEW_NCE, NO_REVIEW_RESULTS,
  pendingRunDetails, reviewDetail, REVIEW_HEADERS, REVIEW_NOTE, REVIEW_TITLE, REVIEW_POINTS_INDEX, REVIEW_REJECTED_INDEX, REVIEW_VOIDED_INDEX,
} from './monthly-review-document';

/** Một dòng số liệu chi tiết trên bản in. */
export function reviewRowCells(row: QcMonthlyReviewRow): string[] {
  const { prefix, values } = reviewDetail(row);
  return [
    ...prefix.map((value, i) => i === REVIEW_POINTS_INDEX && row.unevaluated ? `${value} (${row.unevaluated} chưa đánh giá)` : String(value)),
    ...values.map(({ value, digits, changed }) => fixed(value, digits) + (changed ? ' *' : '')),
    String(row.rejected), row.voided_rejected ? `${row.voided} (${row.voided_rejected} lần chạy loại)` : String(row.voided),
  ];
}

function reviewPrintBody(rows: QcMonthlyReviewRow[]): string {
  const html: string[] = [];
  for (const machine of groupReviewRows(rows)) {
    html.push('<tbody class="review-group">');
    for (const [testIndex, test] of machine.tests.entries()) {
      for (const [levelIndex, row] of test.levels.entries()) {
        const cells = reviewRowCells(row);
        html.push('<tr>');
        if (levelIndex === 0) {
          if (testIndex === 0) html.push(`<td rowspan="${machine.rowCount}">${escapeHtml(cells[0])}</td>`);
          html.push(`<td rowspan="${test.levels.length}">${escapeHtml(cells[1])}</td>`);
        }
        html.push(`<td>${escapeHtml(cells[2])}</td><td class="lot">${escapeHtml(cells[3])}</td>`);
        for (let i = 4; i < cells.length; i++) {
          const status = i === REVIEW_REJECTED_INDEX && row.rejected > 0 ? 'rejected'
            : i === REVIEW_VOIDED_INDEX && row.voided > 0 ? 'voided' : '';
          html.push(`<td${status ? ` class="${status}"` : ''}>${escapeHtml(cells[i])}</td>`);
        }
        html.push('</tr>');
      }
    }
    html.push('</tbody>');
  }
  return html.join('');
}

export function buildMonthlyReviewPrintHtml({ identity, data: review, signature }: MonthlyReviewDocument): string {
  const rows = reviewPrintBody(review.rows);
  const nce = review.nce.length
    ? `<table><thead><tr><th>Hồ sơ</th><th>Xét nghiệm</th><th>Loại sai số</th><th>Trạng thái</th></tr></thead><tbody>${review.nce.map((row) => `<tr><td>${escapeHtml(row.nce_id)}</td><td>${escapeHtml([row.instrument_name, row.test_name].filter(Boolean).join(' · '))}</td><td>${escapeHtml(errorClassText(row.error_class))}</td><td>${escapeHtml(nceStatusText(row.status))}</td></tr>`).join('')}</tbody></table>`
    : `<p class="meta">${NO_REVIEW_NCE}</p>`;
  const conclusion = signature
    ? `<p><b>Kết luận:</b> ${escapeHtml(REVIEW_CONCLUSION_LABELS[signature.conclusion])}${signature.note ? ` — ${escapeHtml(signature.note)}` : ''}</p><p class="meta">Người xem xét: ${escapeHtml(signature.reviewer_name)} · ${escapeHtml(dateTimeText(signature.reviewed_at))}</p>`
    : `<p class="meta">${NO_REVIEW_CONCLUSION}</p>`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Biên bản xem xét QC tháng</title>
  <style>
    @page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}
    body{color:var(--report-body-text);margin:0;}
    h2{color:var(--report-heading-text);margin:12px 0 5px;break-after:avoid;}
    p{margin:4px 0}p.meta{color:var(--report-muted-text);}
    table{width:100%;border-collapse:collapse;} table:has(.review-group){font-size:var(--report-size-dense)} th,td{border:1px solid var(--report-table-border);padding:3px 5px;text-align:center;vertical-align:middle;overflow-wrap:anywhere;}
    th{background:var(--report-table-head);print-color-adjust:exact;-webkit-print-color-adjust:exact;} thead{display:table-header-group} tr{break-inside:avoid}
    td.rejected{background:var(--report-rej-surface);color:var(--report-rej-text);print-color-adjust:exact}
    td.voided{background:var(--report-warn-surface);color:var(--report-warn-text);print-color-adjust:exact}
    table:has(.review-group) th,.review-group td{overflow-wrap:break-word}
    .review-group td[rowspan],.review-group td.lot{overflow-wrap:anywhere}
    .review-group{break-inside:avoid;}
    ${DOCUMENT_CSS}
  </style></head><body>
  ${documentHeader(identity, REVIEW_TITLE, reviewSubtitle(review, !!signature), [totalsText(review)], { showPrintDate: !signature })}
  ${signature && !identity ? `<p class="meta">${MISSING_REVIEW_IDENTITY}</p>` : ''}
  ${review.open_items ? `<p><b>Việc còn tồn:</b> ${escapeHtml(review.open_items)}</p>` : ''}
  ${(review.pending_runs?.length ?? 0) > 0 ? '<h2>Lần chạy chưa lập hồ sơ tại thời điểm xem xét</h2>' + pendingRunDetails(review).map(line => '<p>' + escapeHtml(line) + '</p>').join('') : ''}
  <h2>Số liệu theo xét nghiệm, mức và lô</h2>
  <table><thead><tr>${REVIEW_HEADERS.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead>${rows || `<tbody><tr><td colspan="${REVIEW_HEADERS.length}">${NO_REVIEW_RESULTS}</td></tr></tbody>`}</table>
  <p class="meta">${REVIEW_NOTE}</p>
  <h2>Hồ sơ khắc phục sự cố (NCE)</h2>${review.missingMachineDetails ? `<p class="meta">${MISSING_MACHINE_DETAILS}</p>` : nce}
  <h2>${conclusionTitle(review)}</h2>${conclusion}
  ${signatureBlock()}</body></html>`;
}
