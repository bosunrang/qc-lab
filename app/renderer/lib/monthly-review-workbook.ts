import type { QcMonthlyReviewRow } from '../../shared/qc-api';
import { REVIEW_CONCLUSION_LABELS } from '../../main/domain/monthly-review';
import { REPORT_STATUS_COLOR } from '../../main/domain/report-palette';
import { groupReviewRows } from './monthly-review-groups';
import {
  conclusionTitle, dateTimeText, errorClassText, unevaluatedCount, reviewSubtitle, nceStatusText, totalsText, MISSING_REVIEW_IDENTITY, MISSING_MACHINE_DETAILS,
  pendingRunDetails, reviewDetail, REVIEW_HEADERS, REVIEW_NOTE, REVIEW_TITLE, type MonthlyReviewDocument,
  REVIEW_POINTS_INDEX, REVIEW_REJECTED_INDEX, REVIEW_VOIDED_INDEX,
  NO_REVIEW_CONCLUSION, NO_REVIEW_NCE, NO_REVIEW_RESULTS,
} from './monthly-review-document';
import { createReportSheet, reportCellColor } from './report-sheet';

const decimal = (digits: number) => digits ? '0.' + '0'.repeat(digits) : '0';
const numeric = (value: number | null) => value != null && Number.isFinite(value) ? value : '—';
const countColumns = [
  { key: 'rejected', index: REVIEW_REJECTED_INDEX, tone: 'rej' },
  { key: 'voided', index: REVIEW_VOIDED_INDEX, tone: 'warn' },
] as const;

// Lưu giá trị số gốc, dùng định dạng ô để thể hiện độ chính xác và chú thích.
function detailRow(row: QcMonthlyReviewRow) {
  const { prefix, values } = reviewDetail(row);
  const formats: Record<number, string> = {};
  values.forEach(({ digits, changed }, i) => {
    formats[prefix.length + i + 1] = decimal(digits) + (changed ? '" *"' : '');
  });
  if (row.unevaluated) formats[REVIEW_POINTS_INDEX + 1] = `0" (${row.unevaluated})"`;
  formats[REVIEW_VOIDED_INDEX + 1] = row.voided_rejected ? `0" (${row.voided_rejected})"` : '0';
  return {
    values: [...prefix, ...values.map(({ value }) => numeric(value)), row.rejected, row.voided],
    formats,
  };
}

export async function buildMonthlyReviewWorkbook({ data, identity, signature }: MonthlyReviewDocument) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'QC Lab';
  const { sheet, header, table, note, emptySection, finish } = createReportSheet(book, 'Biên bản QC tháng', {
    widths: [18, 29, 7, 16, 10, 10, 11, 12, 11, 10, 11, 11, 10, 9, 13],
    labEnd: 6, controlStart: 11, signatureStarts: [1, 5, 11], dense: true,
  });
  header(identity, REVIEW_TITLE, reviewSubtitle(data, !!signature),
    totalsText(data), { showPrintDate: !signature });
  if (!identity) note(MISSING_REVIEW_IDENTITY);
  if (data.open_items) note('Việc còn tồn: ' + data.open_items);

  if ((data.pending_runs?.length ?? 0) > 0) {
    note('Lần chạy chưa lập hồ sơ tại thời điểm xem xét');
    for (const line of pendingRunDetails(data)) note(line);
  }
  const title = 'Số liệu theo xét nghiệm, mức và lô';
  const headerRow = table(title, REVIEW_HEADERS, data.rows.map(detailRow), 34);
  if (headerRow) {
    let first = headerRow + 1;
    for (const machine of groupReviewRows(data.rows)) {
      if (machine.rowCount > 1) sheet.mergeCells(first, 1, first + machine.rowCount - 1, 1);
      for (const test of machine.tests) {
        if (test.levels.length > 1) sheet.mergeCells(first, 2, first + test.levels.length - 1, 2);
        for (const row of test.levels) {
          for (const { key, index, tone } of countColumns) {
            if (!row[key]) continue;
            const cell = sheet.getCell(first, index + 1);
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: reportCellColor(REPORT_STATUS_COLOR[`${tone}-surface`]) };
            cell.font = { ...cell.font, color: reportCellColor(REPORT_STATUS_COLOR[`${tone}-text`]) };
          }
          first++;
        }
      }
    }
  } else emptySection(title, NO_REVIEW_RESULTS);
  note(REVIEW_NOTE);
  if (unevaluatedCount(data.rows)) note('Trong cột Điểm QC, số trong ngoặc là số điểm chưa đánh giá.');
  if (data.totals.voided_rejected) note('Trong cột Huỷ, số trong ngoặc là số điểm huỷ thuộc lần chạy bị loại.');

  const appendix = 'Hồ sơ khắc phục sự cố (NCE)';
  if (data.missingMachineDetails) emptySection(appendix, MISSING_MACHINE_DETAILS);
  else if (data.nce.length) {
    table(appendix, ['Hồ sơ', 'Xét nghiệm', 'Loại sai số', 'Trạng thái'], data.nce.map(row => ({
      values: [row.nce_id, [row.instrument_name, row.test_name].filter(Boolean).join(' · '), errorClassText(row.error_class), nceStatusText(row.status)],
    })), 24, [1, 3, 9, 12]);
  } else emptySection(appendix, NO_REVIEW_NCE);

  emptySection(conclusionTitle(data), signature ? 'Kết luận: ' + REVIEW_CONCLUSION_LABELS[signature.conclusion] : NO_REVIEW_CONCLUSION);
  if (signature) {
    if (signature.note) {
      // Tách nhận xét nhiều dòng để không vượt chiều cao tối đa của một hàng Excel.
      const lines = ('Nhận xét: ' + signature.note).split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 10) note(lines.slice(i, i + 10).join('\n'));
    }
    note(`Người xem xét: ${signature.reviewer_name} · ${dateTimeText(signature.reviewed_at)}`);
  }
  finish();
  return book;
}
