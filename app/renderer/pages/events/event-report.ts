import type { Workbook } from 'exceljs';
import type { InstrumentEventRow, LabProfile } from '../../../shared/qc-api';
import { afterRunText, eventLotText, eventScopeText, INSTRUMENT_EVENT_LABEL } from '../../../main/domain/instrument-events';
import { fillTableWorkbook } from '../../../main/domain/table-workbook';
import { vnDate } from '../../lib/format';
import { reportFilenames } from '../../lib/report-filenames';
import { DOCUMENT_CSS, LANDSCAPE_TABLE_CSS, documentHeader, escapeHtml, printedDate, signatureBlock } from '../../lib/print-document';
import type { EventFilters } from './event-list';

const title = 'Sổ sự kiện máy';
const headers = ['STT', 'Ngày', 'Thời điểm', 'Máy', 'Loại sự kiện', 'Phạm vi', 'Nội dung', 'Người thực hiện', 'Trạng thái'];
const widths = [6, 14, 22, 21, 18, 27, 37, 24, 24];

export function eventReport(events: InstrumentEventRow[], filters: EventFilters, lab: LabProfile) {
  if (!events.length) throw new Error('Không còn sự kiện phù hợp với bộ lọc.');
  const { machine, from, to, status, kind, query } = filters;
  const scope = machine ? events[0].instrument_name : 'Tất cả máy';
  const period = from === to ? (from ? vnDate(from) : 'Tất cả thời gian')
    : [from && 'Từ ' + vnDate(from), to && 'đến ' + vnDate(to)].filter(Boolean).join(' ');
  const subtitle = scope + ' · ' + period;
  const meta = [
    kind ? INSTRUMENT_EVENT_LABEL[events[0].kind] : 'Tất cả loại sự kiện',
    status ? (status === 'voided' ? 'Đã huỷ' : 'Còn hiệu lực') : 'Tất cả trạng thái',
    query.trim() && 'Tìm kiếm “' + query.trim() + '”', events.length + ' sự kiện',
  ].filter(Boolean);
  const rows = events.map((e, index) => [
    index + 1, vnDate(e.event_date), afterRunText(e.after_run), e.instrument_name, INSTRUMENT_EVENT_LABEL[e.kind],
    eventScopeText(e.tests),
    [eventLotText(e), e.note, e.exemption_reason && 'Không yêu cầu so sánh · ' + e.exemption_reason].filter(Boolean).join('\n') || '—',
    [e.performed_by, e.created_by_name && e.created_by_name !== e.performed_by && 'Người ghi: ' + e.created_by_name].filter(Boolean).join('\n'),
    e.voided ? ['Đã huỷ', e.void_reason && 'Lý do: ' + e.void_reason, e.voided_by_name && 'Người huỷ: ' + e.voided_by_name].filter(Boolean).join('\n') : 'Còn hiệu lực',
  ]);
  const files = reportFilenames(title, { from, to }, scope);
  return { subtitle, meta, rows, files, lab };
}

type Report = ReturnType<typeof eventReport>;

export function eventPrint({ lab, subtitle, meta, rows }: Report) {
  const header = documentHeader({ labName:lab.name, labDept:lab.dept, labAddress:lab.address,
    logoData:lab.logo_data, control:[] }, title.toUpperCase(), subtitle, meta);
  const total = widths.reduce((a,b) => a+b, 0);
  const cols = widths.map(w => '<col style="width:' + (w * 100 / total) + '%">').join('');
  const head = headers.map(h => '<th>' + escapeHtml(h) + '</th>').join('');
  const body = rows.map(row => '<tr>' + row.map(cell => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('');
  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>' + title + '</title><style>'
    + DOCUMENT_CSS + LANDSCAPE_TABLE_CSS
    + 'table{table-layout:fixed;font-size:var(--report-size-dense)}td{white-space:pre-line}td:nth-child(6),td:nth-child(7){text-align:left}'
    + '</style></head><body>' + header + '<table><colgroup>' + cols + '</colgroup><thead><tr>' + head
    + '</tr></thead><tbody>' + body + '</tbody></table>' + signatureBlock() + '</body></html>';
}

export function fillEventWorkbook(book: Workbook, { lab, subtitle, meta, rows }: Report) {
  const heading = [title.toUpperCase(), [lab.name, lab.dept, lab.address].filter(Boolean).join(' · '),
    subtitle, [...meta, 'Ngày xuất: ' + printedDate()].join(' · ')].filter(Boolean);
  fillTableWorkbook(book, { sheetName:title, heading, headers, rows });
  const sheet = book.worksheets[0];
  widths.forEach((width, i) => { sheet.getColumn(i + 1).width = width; });
  const headerRow = heading.length + 1;
  sheet.autoFilter = { from: { row:headerRow, column:1 }, to: { row:headerRow + rows.length, column:headers.length } };
  sheet.pageSetup.printTitlesRow = headerRow + ':' + headerRow;
  sheet.getRow(headerRow).height = 27;
  sheet.getRow(headerRow).alignment = { vertical:'middle', horizontal:'center', wrapText:true };
  rows.forEach((cells, index) => {
    const lines = cells.map((text, i) => String(text).split('\n').reduce((n,line) =>
      n + Math.max(1, Math.ceil(line.length / (widths[i] - 2))), 0));
    sheet.getRow(headerRow + index + 1).height = Math.min(409, 10 + 15 * Math.max(...lines));
  });
}
