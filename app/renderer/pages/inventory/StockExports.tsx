import { useAsyncAction } from '../../components/AsyncButton';
import { inventoryExcelFilename, inventorySheets } from '../../../main/domain/inventory-excel-names';
import { SpreadsheetIcon } from '../../components/BtnIcons';
import { PrintIcon } from '../../components/PrintIcon';
import { downloadBlob, printHtmlToPdf } from '../../lib/export';
import { errorDialog } from '../../state/dialog-store';
import { date, type LotBalance, type Period } from './Shared';
import { inventoryPrint } from './print';
import { stockReport } from './reports';

// Độ rộng cột theo số cột số lượng thêm vào: không có, có Huỷ hoặc Điều chỉnh, có cả hai.
const pdfWidths = [
  [4, 21, 12, 10, 9, 7, 7, 7, 7, 10, 6],
  [4, 18, 10, 9, 9, 7, 7, 7, 7, 7, 9, 6],
  [4, 15, 9, 8, 9, 7, 7, 7, 7, 7, 7, 8, 5],
];

export function StockExports({ lots, period, valid, group, query, filter }: {
  lots: LotBalance[]; period: Period; valid: boolean; group: string; query: string; filter: string;
}) {
  const { busy, run } = useAsyncAction(async (format: 'excel' | 'pdf') => {
    if (!valid || !lots.length) return;
    try {
      const scope = [filter, group && 'Nhóm ' + group, query.trim() && 'Tìm kiếm “' + query.trim() + '”'].filter(Boolean).join(' · ');
      const report = stockReport(lots, period, scope);
      if (format === 'pdf') {
        const file = 'Tồn kho - ' + (period.from ? period.from + ' - ' : 'đến ') + period.to;
        const html = await inventoryPrint({
          ...report,
          rows: report.rows.map(([name, category, lot, expiry, ...rest]) => [name, category, lot, date(expiry), ...rest]),
        }, pdfWidths[(report.disposed ? 1 : 0) + (report.adjusted ? 1 : 0)]);
        const message = await printHtmlToPdf(html, file + '.pdf', { pageNumbers: true });
        if (message) throw new Error(message);
      } else {
        const { buildStockExcel } = await import('./inventory-excel');
        const lab = await window.qcApi.getLabProfile();
        downloadBlob(await buildStockExcel(report, lab), inventoryExcelFilename(inventorySheets.stock, period));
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
