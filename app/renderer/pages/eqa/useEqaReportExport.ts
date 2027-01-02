import { useMemo, useRef, useState } from 'react';
import type { EqaReportView, EqaReviewDraft } from '../../../shared/qc-api';
import { staleEqaDraft } from '../../lib/eqa-report-draft';
import { buildEqaReportDocx, buildEqaReportHtml, prepareEqaPaper } from '../../lib/eqa-report-document';
import { loadPrintIdentity, type PrintIdentity } from '../../lib/print-document';
import { downloadBlob, printHtmlToPdf } from '../../lib/export';
import { reportFilenames } from '../../lib/report-filenames';
import { errorDialog } from '../../state/dialog-store';

type ExportContext = {
  report?: EqaReportView | null;
  identity?: PrintIdentity;
  drafts: readonly EqaReviewDraft[];
  selectedId: string;
  blocked: boolean;
  read: () => Promise<EqaReportView | null>;
  refresh: () => void;
};

export function useEqaReportExport({ report, identity, drafts, selectedId, blocked, read, refresh }: ExportContext) {
  const [exporting, setExporting] = useState(false);
  const exportLock = useRef(false);
  const preview = useMemo(() => report && identity && prepareEqaPaper(identity, report, drafts), [identity, report, drafts]);
  const canExport = !blocked && !exporting && !!preview?.model.canExport && !!report?.totals.total;
  async function exportReport(format: 'pdf' | 'word') {
    if (!canExport || !preview || !report || exportLock.current) return;
    exportLock.current = true;
    setExporting(true);
    try {
      const outputDrafts = structuredClone(drafts);
      const [current, printIdentity] = await Promise.all([read(), loadPrintIdentity('eqa')]);
      if (!current?.totals.total) {
        refresh();
        throw new Error('Không còn kết quả trong phạm vi báo cáo.');
      }
      if (outputDrafts.some(d => staleEqaDraft(d, current))) {
        refresh();
        throw new Error('Dữ liệu nguồn đã thay đổi. Đối chiếu số liệu mới trước khi xuất bản nháp.');
      }
      // Đổi thông tin đơn vị, mẫu in, chữ ký hay nội dung phụ lục đều cần đối chiếu lại,
      // kể cả khi số liệu ngoại kiểm và kết luận trên phiếu không đổi.
      const paper = prepareEqaPaper(printIdentity, current, outputDrafts, true);
      if (current.fingerprint !== report.fingerprint || current.evidence_key !== report.evidence_key
        || current.reviews[0]?.id !== report.reviews[0]?.id || paper.body !== preview.body) {
        refresh();
        throw new Error('Phiếu xem xét đã thay đổi. Kiểm tra lại bản xem trước khi xuất.');
      }
      if (format === 'pdf') {
        const { scope, rounds } = current;
        const round = scope.roundId ? rounds[0].round : null;
        const instrument = scope.instrumentId
          ? rounds.flatMap(row => row.instruments).find(item => item.instrument_id === scope.instrumentId) : null;
        const machine = scope.instrumentId ? instrument?.instrument_name || 'Máy đã chọn' : 'Tất cả máy';
        const period = (round && (instrument?.report_date || round.report_date)) || String(scope.year);
        // Bản chụp chỉ chứa các lần ký đến thời điểm lập phiếu đang xem.
        const detail = [round ? 'Đợt ' + round.round_no : 'Tổng hợp', outputDrafts.length && 'Bản nháp',
          selectedId && 'Lần ký ' + current.reviews.length, machine, current.program_name].filter(Boolean).join(' - ');
        const files = reportFilenames('Báo cáo ngoại kiểm', period, detail);
        const error = await printHtmlToPdf(buildEqaReportHtml(paper), files.pdf, { pageNumbers: !!round });
        if (error) throw new Error(error);
      } else {
        const filename = `bao-cao-ngoai-kiem-${current.scope.year}${current.scope.roundId ? `-${current.rounds[0].round.round_no}` : '-tong-hop'}${current.scope.instrumentId ? `-may-${current.scope.instrumentId}` : '-tat-ca-may'}${selectedId ? `-lich-su-${selectedId}` : ''}${outputDrafts.length ? '-ban-nhap' : ''}`;
        downloadBlob(await buildEqaReportDocx(paper), `${filename}.docx`);
      }
    } catch (e) {
      await errorDialog(e instanceof Error ? e.message : 'Không xuất được báo cáo ngoại kiểm.');
    } finally {
      exportLock.current = false;
      setExporting(false);
    }
  }
  return { preview, exporting, canExport, exportReport };
}
