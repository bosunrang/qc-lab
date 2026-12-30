import { SpreadsheetIcon } from '../../components/BtnIcons';
import { MoreActions } from '../../components/MoreActions';
import { PrintIcon } from '../../components/PrintIcon';
import { downloadWorkbook, printHtmlToPdf } from '../../lib/export';
import { errorDialog } from '../../state/dialog-store';
import { eventScope, filterEvents, type EventFilters } from './event-list';
import { eventPrint, eventReport, fillEventWorkbook } from './event-report';

export function EventExports({ filters, disabled }: { filters: EventFilters; disabled: boolean }) {
  async function run(format: 'pdf' | 'xlsx') {
    try {
      const api = window.qcApi;
      // Chỉ cần danh mục hiện tại khi tìm theo tên xét nghiệm của sự kiện toàn máy.
      const [events, tests, lab] = await Promise.all([
        api.listInstrumentEvents({}), filters.query.trim() ? api.listTests() : [], api.getLabProfile(),
      ]);
      const report = eventReport(filterEvents(events, eventScope(tests), filters), filters, lab);
      if (format === 'pdf') {
        const error = await printHtmlToPdf(eventPrint(report), report.files.pdf, { pageNumbers: true });
        if (error) throw new Error(error);
      } else {
        const { default: ExcelJS } = await import('exceljs');
        const book = new ExcelJS.Workbook();
        fillEventWorkbook(book, report);
        await downloadWorkbook(book, report.files.xlsx);
      }
    } catch (error) {
      await errorDialog(error instanceof Error ? error.message : String(error), { title: 'Chưa xuất được sổ sự kiện máy' });
    }
  }

  return <MoreActions label="Xuất sổ sự kiện máy" items={[
    { label: 'In PDF', icon: <PrintIcon />, disabled, run: () => run('pdf') },
    { label: 'Xuất Excel', icon: <SpreadsheetIcon />, disabled, run: () => run('xlsx') },
  ]} />;
}
