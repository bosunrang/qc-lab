import { useAsyncAction } from '../../components/AsyncButton';
import { reportFilenames } from '../../lib/report-filenames';
import { inventorySheets } from '../../../main/domain/inventory-report-names';
import { SpreadsheetIcon } from '../../components/BtnIcons';
import { PrintIcon } from '../../components/PrintIcon';
import { downloadBlob, printHtmlToPdf } from '../../lib/export';
import { errorDialog } from '../../state/dialog-store';
import { date, type LotBalance, type Period } from './Shared';
import { inventoryPrint } from './print';
import { stockReport } from './reports';

// Độ rộng cột theo số cột số lượng thêm vào: không có, có Huỷ hoặc Điều chỉnh, có cả hai.
const pdfWidths = [
  [4, 18, 6, 9, 10, 9, 8, 6, 6, 6, 6, 8, 4],
  [4, 16, 5, 8, 9, 9, 8, 6, 6, 6, 6, 6, 7, 4],
  [4, 14, 5, 8, 8, 8, 7, 6, 6, 6, 6, 6, 6, 6, 4],
];

export function StockExports({ lots, period, valid, group, query, filter }: {
  lots: LotBalance[]; period: Period; valid: boolean; group: string; query: string; filter: string;
}) {
  const { busy, run } = useAsyncAction(async (format: 'excel' | 'pdf') => {
    if (!valid || !lots.length) return;
    try {
      const scope = [filter, group && 'Nhóm ' + group, query.trim() && 'Tìm kiếm “' + query.trim() + '”'].filter(Boolean).join(' · ');
      const report = stockReport(lots, period, scope);
      const files = reportFilenames(inventorySheets.stock, period);
      if (format === 'pdf') {
        const html = await inventoryPrint({
          ...report,
          rows: report.rows.map(([name, unit, itemCode, category, lot, expiry, ...rest]) => [name, unit, itemCode, category, lot, date(expiry), ...rest]),
        }, pdfWidths[(report.disposed ? 1 : 0) + (report.adjusted ? 1 : 0)]);
        const message = await printHtmlToPdf(html, files.pdf, { pageNumbers: true });
        if (message) throw new Error(message);
      } else {
        const { buildStockExcel } = await import('./inventory-excel');
        const lab = await window.qcApi.getLabProfile();
        downloadBlob(await buildStockExcel(report, lab), files.xlsx);
      }
    } catch (e) {
      await errorDialog(e instanceof Error ? e.message : 'Không tạo được tệp báo cáo.', { title: 'Chưa xuất được báo cáo' });
    }
  });
  const disabled = busy || !valid || !lots.length;
  return <>
    <button type="button" className="btn ghost" disabled={disabled} onClick={() => run('pdf')}>
      <PrintIcon />In PDF
    </button>
    <button type="button" className="btn teal" disabled={disabled} onClick={() => run('excel')}>
      <SpreadsheetIcon />Xuất Excel
    </button>
  </>;
}
