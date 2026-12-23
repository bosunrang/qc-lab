import type { Workbook } from 'exceljs';
import type { TestSummary } from '../../shared/qc-api';
import { createReportSheet, textHeight } from './report-sheet';
import { safeSheetName } from '../../main/domain/xlsx-sheet-name';
import { vnDate } from './format';
import {
  DETAIL_HEADERS, NCE_HEADERS, NO_NCE, NO_POINTS, detailRow,
  iqcRangeText, iqcReportContent, levelSummary, nceRow, type IqcReportInput,
} from './iqc-report';

const appendixTitle = 'Phụ lục NCE';
const widths = [15, 14, 22, 12, 11, 31, 21, 29];

export function iqcExcelFilename(name: string, from: string, to: string) {
  const scope = name.normalize('NFC').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 150) || 'Xét nghiệm';
  const start = vnDate(from).replaceAll('/', '-'), end = vnDate(to).replaceAll('/', '-');
  const period = start && end ? (start === end ? start : start + ' đến ' + end)
    : start ? 'Từ ' + start : end ? 'Đến ' + end : 'Toàn bộ thời gian';
  return 'Báo cáo nội kiểm - ' + scope + ' - ' + period + '.xlsx';
}

// Ưu tiên giữ tên máy khi hai xét nghiệm trùng tên và vượt giới hạn 31 ký tự.
export function iqcSheetNames(tests: readonly TestSummary[]) {
  const keys = tests.map(test => test.testName.trim().normalize('NFC').toLowerCase());
  const seen = new Set<string>(), duplicates = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return tests.map(({ testName, testAbbreviation, instrumentName }, index) => {
    if (!duplicates.has(keys[index]) || !instrumentName) return testName;
    const name = testName + ' · ' + instrumentName;
    if (name.length <= 31) return name;
    const short = testAbbreviation?.trim() || testName;
    const machine = instrumentName.length > 20 ? '…' + instrumentName.slice(-19) : instrumentName;
    const limit = 31 - machine.length - 3;
    return (short.length > limit ? short.slice(0, limit - 1).trimEnd() + '…' : short) + ' · ' + machine;
  });
}

type IqcSheet = IqcReportInput & { sheetName?: string };

export async function buildIqcWorkbook(inputs: Iterable<IqcSheet> | AsyncIterable<IqcSheet>) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'QC Lab';
  // Excel dành riêng tên History và không phân biệt chữ hoa, chữ thường.
  const names = new Set(['history']);
  for await (const input of inputs) {
    const base = safeSheetName(input.sheetName?.normalize('NFC') ?? 'Báo cáo nội kiểm', 'Xét nghiệm')
      .replace(/^'+|'+$/g, '') || 'Xét nghiệm';
    let name = base;
    for (let i = 2; names.has(name.toLowerCase()); i++) {
      const suffix = ' (' + i + ')';
      name = base.slice(0, 31 - suffix.length).trimEnd() + suffix;
    }
    names.add(name.toLowerCase());
    await addIqcSheet(book, name, input);
  }
  return book;
}

async function addIqcSheet(book: Workbook, sheetName: string, input: IqcReportInput) {
  const { header, note, chart, table, emptySection, finish, pageBreak } = createReportSheet(book, sheetName, {
    widths, labEnd: 5, controlStart: 7, signatureStarts: [1, 4, 7],
  });
  const { identity, label, from, to, nce } = input;
  const { groups, charts, chartNote, missingNote } = iqcReportContent(input);
  const nceRows = nce?.map(nceRow);
  header(identity, 'Báo cáo nội kiểm', label, iqcRangeText(from, to));
  for (const [index, png] of charts.entries()) {
    await chart(png, index === charts.length - 1 ? chartNote : '');
  }
  if (!charts.length) note(chartNote);
  if (missingNote) note(missingNote);

  if (!groups.length) note(NO_POINTS);
  for (const group of groups) {
    table(`Mức ${group.level}      ${levelSummary(group.points)}`, DETAIL_HEADERS,
      group.points.map(point => ({ values: detailRow(point), voided: !!point.voided })), 23);
  }
  if (nceRows?.length) {
    pageBreak();
    table(appendixTitle, NCE_HEADERS, nceRows.map(row => {
      const description = row[3];
      if (textHeight(description, widths[3]) <= 85) return { values: row };
      // Mô tả dài được ghi đầy đủ ở các dòng ngay dưới hồ sơ.
      const values = row.slice();
      values[3] = 'Xem bên dưới';
      return { values, description };
    }), 36);
  } else if (nceRows) {
    emptySection(appendixTitle, NO_NCE);
  }
  finish();
}
