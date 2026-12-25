import type { QcMonthlyReviewRow } from '../../shared/qc-api';
import { REVIEW_CONCLUSION_LABELS } from '../../main/domain/monthly-review';
import { REPORT_STATUS_COLOR } from '../../main/domain/report-palette';
import { groupReviewRows } from './monthly-review-groups';
import {
  conclusionTitle, dateTimeText, reviewSubtitle, nceStatusText, totalsText, MISSING_REVIEW_IDENTITY, MISSING_MACHINE_DETAILS,
  pendingRunDetails, REVIEW_HEADERS, REVIEW_NOTE, REVIEW_TITLE, type MonthlyReviewDocument,
  NO_REVIEW_CONCLUSION, NO_REVIEW_NCE, NO_REVIEW_RESULTS,
} from './monthly-review-document';
import { createReportSheet, reportCellColor } from './report-sheet';

const decimal = (digits: number) => digits ? '0.' + '0'.repeat(digits) : '0';
const numeric = (value: number | null) => value != null && Number.isFinite(value) ? value : '—';

// Lưu giá trị số gốc, dùng định dạng ô để thể hiện độ chính xác và chú thích.
function detailRow(row: QcMonthlyReviewRow) {
  const mean = decimal(row.decimal_places);
  return {
    values: [
      row.instrument_name, row.unit ? `${row.test_name} (${row.unit})` : row.test_name, `M${row.level}`, (row.lot || '—') + (row.target_changed ? ' · Đã đổi đích' : ''), row.n, row.accepted, row.rejected,
      numeric(row.mean), numeric(row.sd), numeric(row.cv), numeric(row.target_mean), numeric(row.target_cv),
      numeric(row.shift_sd), numeric(row.bias_pct), row.voided,
    ],
    formats: {
      8: mean, 9: decimal(row.decimal_places + 1), 10: '0.00', 11: row.target_changed ? mean + '" *"' : mean,
      12: '0.00', 13: '0.00', 14: '0.00',
      15: row.voided_rejected ? `0" (${row.voided_rejected})"` : '0',
    },
  };
}

export async function buildMonthlyReviewWorkbook({ data, identity, signature }: MonthlyReviewDocument) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'QC Lab';
  const { sheet, header, table, note, emptySection, finish } = createReportSheet(book, 'Biên bản QC tháng', {
    widths: [18, 29, 7, 16, 9, 12, 9, 11, 11, 10, 12, 11, 11, 10, 13],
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
  const headers = [...REVIEW_HEADERS];
  headers[4] = 'Số điểm QC';
  headers[5] = 'Dùng thống kê';
  const headerRow = table(title, headers, data.rows.map(detailRow), 34);
  if (headerRow) {
    let first = headerRow + 1;
    for (const machine of groupReviewRows(data.rows)) {
      if (machine.rowCount > 1) sheet.mergeCells(first, 1, first + machine.rowCount - 1, 1);
      for (const test of machine.tests) {
        if (test.levels.length > 1) sheet.mergeCells(first, 2, first + test.levels.length - 1, 2);
        for (const row of test.levels) {
          for (const column of [7, 15]) {
            if (!(column === 7 ? row.rejected : row.voided)) continue;
            const cell = sheet.getCell(first, column);
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: reportCellColor(REPORT_STATUS_COLOR['warn-surface']) };
            cell.font = { ...cell.font, color: reportCellColor(REPORT_STATUS_COLOR['warn-text']) };
          }
          first++;
        }
      }
    }
  } else emptySection(title, NO_REVIEW_RESULTS);
  note(REVIEW_NOTE);
  if (data.totals.voided_rejected) note('Trong cột Huỷ, số trong ngoặc là số điểm huỷ thuộc lần chạy bị loại.');

  const appendix = 'Hồ sơ khắc phục sự cố (NCE)';
  if (data.missingMachineDetails) emptySection(appendix, MISSING_MACHINE_DETAILS);
  else if (data.nce.length) {
    table(appendix, ['Hồ sơ', 'Xét nghiệm', 'Loại sai số', 'Trạng thái'], data.nce.map(row => ({
      values: [row.nce_id, [row.instrument_name, row.test_name].filter(Boolean).join(' · '), row.error_class || '—', nceStatusText(row.status)],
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
