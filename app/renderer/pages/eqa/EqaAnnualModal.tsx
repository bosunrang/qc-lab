import { useCallback, useState } from 'react';
import type { EqaReportScope } from '../../../shared/qc-api';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import { PrintIcon } from '../../components/PrintIcon';
import { printHtmlToPdf } from '../../lib/export';
import { reportFilenames } from '../../lib/report-filenames';
import { DOCUMENT_CSS, LANDSCAPE_TABLE_CSS, documentHeader, escapeHtml, loadPrintIdentity, type PrintIdentity } from '../../lib/print-document';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { errorDialog } from '../../state/dialog-store';
import { usePageDay } from '../../lib/useBusinessDay';
import { useEqaRead } from './useEqaRead';
import { annualSummary } from './annual-model';

function annualDocument(model: ReturnType<typeof annualSummary>, identity: PrintIdentity) {
  const header = documentHeader({ ...identity, control: ['Tổng kết năm', 'Số liệu hiện hành'] }, model.title, model.subtitle, model.meta);
  const body = model.sections.map(section => `<h2>${escapeHtml(section.title)}</h2><table>
    <thead><tr>${section.headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
    <tbody>${section.rows.map(row => `<tr>${row.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(model.title)}</title>
    <style>${DOCUMENT_CSS}${LANDSCAPE_TABLE_CSS}h2{break-after:avoid;font-size:var(--report-size-section)}</style></head><body>${header}${body}</body></html>`;
}

export function EqaAnnualModal({ scope, onClose }: { scope: EqaReportScope; onClose: () => void }) {
  const { programId, year, instrumentId } = scope;
  const today = usePageDay();
  const [busy, setBusy] = useState(false);
  const read = useCallback(async () => {
    const annual = { programId, year, ...(instrumentId ? { instrumentId } : {}) };
    const [report, work] = await Promise.all([window.qcApi.getEqaReport(annual), window.qcApi.getEqaWorkload(annual)]);
    return report.totals.total ? annualSummary(report, work) : null;
  }, [programId, year, instrumentId]);
  const view = useEqaRead(JSON.stringify([programId, year, instrumentId, today]), read);
  useStoreInvalidation(['eqa_rounds', 'eqa_decisions', 'nce_records', 'tests', 'instruments'], undefined, view.retry);
  const model = view.data;
  async function print() {
    if (!model || busy) return;
    setBusy(true);
    try {
      const [latest, identity] = await Promise.all([read(), loadPrintIdentity('eqa')]);
      if (!latest || JSON.stringify(latest) !== JSON.stringify(model)) {
        view.retry();
        throw new Error('Dữ liệu đã thay đổi. Kiểm tra lại tổng kết trước khi in.');
      }
      const error = await printHtmlToPdf(annualDocument(model, identity), reportFilenames('Tổng kết ngoại kiểm', String(year), model.subtitle).pdf, { pageNumbers: true });
      if (error) throw new Error(error);
    } catch (error) { await errorDialog(error instanceof Error ? error.message : 'Không xuất được tổng kết năm.'); }
    finally { setBusy(false); }
  }
  return <Modal title={`Tổng kết ngoại kiểm năm ${year}`} size="xl" busy={busy} onClose={onClose} footer={<>
    <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>Đóng</button>
    <button type="button" className="btn" disabled={!model || busy || !!view.error} onClick={() => void print()}><PrintIcon />In / PDF</button>
  </>}>
    {view.error ? <EmptyState title="Không tải được tổng kết năm" action={<button className="btn ghost" onClick={view.retry}>Thử lại</button>}>{view.error}</EmptyState>
      : !model ? <EmptyState title={model === null ? 'Chưa có kết quả trong năm đã chọn' : 'Đang tổng hợp số liệu cả năm…'} />
      : <div className="eqa-panel-stack">
        <div><h3>{model.subtitle}</h3>{model.meta.map(line => <p key={line}>{line}</p>)}</div>
        {model.sections.map(section => <section key={section.title} className="panel">
          <div className="panel-head table-title"><h2>{section.title}</h2></div>
          <div className="eqa-section-body"><div className="eqa-table-wrap"><table className="eqa-table eqa-center-rest" aria-label={section.title}>
            <thead><tr>{section.headers.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{section.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className="eqa-wrap">{cell}</td>)}</tr>)}</tbody>
          </table></div></div>
        </section>)}
      </div>}
  </Modal>;
}
