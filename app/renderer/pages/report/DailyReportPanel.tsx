import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { IqcReportLotGroup, TestSummary } from '../../../shared/qc-api';
import { TestPicker } from '../../components/TestPicker';
import { MachineFilter, useMachineFilter } from '../../components/MachineFilter';
import { PrintIcon } from '../../components/PrintIcon';
import { SpreadsheetIcon } from '../../components/BtnIcons';
import { EmptyState } from '../../components/EmptyState';
import { LoadNotice, RefreshNotice } from '../../components/LoadNotice';
import { renderQcMultiChartPng } from '../../components/QcChart';
import { useCatalog } from '../../lib/useCatalog';
import { useTestSelection } from '../../lib/useTestSelection';
import { downloadWorkbook, printHtmlToPdf } from '../../lib/export';
import { analysisScope, reportFilenames } from '../../lib/report-filenames';
import { loadPrintIdentity } from '../../lib/print-document';
import { buildIqcPrintHtml, iqcChartSeries } from '../../lib/iqc-report';
import { vnDate } from '../../lib/format';
import { useManageStore } from '../../store/manage-store';
import { errorDialog, infoDialog } from '../../state/dialog-store';
import { ReportDate } from './ReportFields';
import { useIqcLotGroup } from './useIqcLotGroup';

const allTestsLabel = 'Tất cả xét nghiệm';

function reportTestOption(test: TestSummary) {
  return {
    value: test.testId, label: test.testName,
    keywords: [test.instrumentName, ...test.levels.map(level => level.lot)].join(' '),
  };
}

function reportTestLabel(test: TestSummary): string {
  return [test.testName, test.instrumentName].filter(Boolean).join(' · ');
}

type DailyReportProps = {
  today: string;
  summaries: TestSummary[];
  admin: boolean;
};

export function DailyReportPanel({ today, summaries, admin }: DailyReportProps) {
  const catalogStatus = useCatalog(['summaries', 'instruments', 'panels']);
  const instruments = useManageStore(s => s.instruments);
  const panels = useManageStore(s => s.panels);
  const [start, setStart] = useState(`${today.slice(0, 7)}-01`);
  const [end, setEnd] = useState(today);
  const [withNce, setWithNce] = useState(true);
  const [busy, setBusy] = useState(false);
  // null tự chọn khi máy chỉ có một Panel, chuỗi rỗng là chủ động xem tất cả.
  const [panelId, setPanelId] = useState<string | null>(null);
  const [invalidStart, setInvalidStart] = useState(false);
  const [invalidEnd, setInvalidEnd] = useState(false);

  const { machineFilter, filtered: machineTests, instrumentName } = useMachineFilter(instruments, summaries);
  const machineId = machineFilter.value;
  const { selectedId, select } = useTestSelection({ machineId, items: machineTests, idOf: t => t.testId, allowAll: true });
  const panelOptions = panels.filter(p => p.active && p.instrument_id === machineId);
  const candidate = panelId === null && panelOptions.length === 1
    ? panelOptions[0] : panelOptions.find(p => p.id === panelId);
  // Mở tất cả Panel nếu xét nghiệm từ thẻ phân tích nằm ngoài Panel mặc định.
  const panel = selectedId && !candidate?.testIds.includes(selectedId) ? undefined : candidate;
  const dailyTests = useMemo(() => {
    if (!panel) return machineTests;
    const byId = new Map(machineTests.map(test => [test.testId, test]));
    return panel.testIds.map(id => byId.get(id))
      .filter((test): test is TestSummary => test?.instrumentId === panel.instrument_id);
  }, [machineTests, panel]);
  const allTests = !selectedId;
  const scopeKey = panel ? 'panel:' + panel.id : machineId;
  const ready = catalogStatus.state === 'ready';
  const lotGroup = useIqcLotGroup(machineId, ready ? selectedId : '', ready ? scopeKey : '', dailyTests);
  const { selected: group, exportTests } = lotGroup;
  const selected = allTests ? undefined : exportTests[0];
  // Chặn khoảng ngày đảo ngược để tránh xuất nhầm một báo cáo trống.
  const rangeInvalid = !!start && !!end && start > end;
  // Danh sách chưa cập nhật được thì không xuất từ dữ liệu có thể đã cũ.
  const disabled = !!catalogStatus.error || !exportTests.length || lotGroup.disabled || busy || rangeInvalid || invalidStart || invalidEnd;

  async function collect(test: TestSummary, scope: IqcReportLotGroup) {
    const data = await window.qcApi.queryIqcReport({
      testId: test.testId, from: start, to: end, withNce, lotGroupId: scope.id,
    });
    const label = `${reportTestLabel(test)} · Nhóm lô QC: ${scope.label}`;
    // Hai định dạng dùng cùng biểu đồ, chia tối đa bốn chuỗi mỗi khung để đọc rõ chú giải lô.
    const series = iqcChartSeries(data.points, start, end);
    const charts: string[] = [];
    for (let i = 0; i < series.length; i += 4) {
      const png = renderQcMultiChartPng(series.slice(i, i + 4));
      if (!png) throw new Error('Không dựng được biểu đồ Levey-Jennings cho báo cáo.');
      charts.push(png);
    }
    return { ...data, label, from: start, to: end, charts };
  }

  async function exportReport(format: 'pdf' | 'xlsx') {
    if (disabled) return;
    // Báo cáo PDF chỉ dựng cho một xét nghiệm. Nút vẫn bấm được để nói rõ việc cần làm.
    if (format === 'pdf' && allTests) {
      await infoDialog('Chọn một xét nghiệm để in PDF. Muốn lấy tất cả xét nghiệm, dùng Xuất Excel.', { title: 'Chưa chọn xét nghiệm', type: 'warn' });
      return;
    }
    setBusy(true);
    try {
      const [identity] = await Promise.all([loadPrintIdentity('iqc'), document.fonts.ready]);
      const scope = selected ? analysisScope(selected.testName, instrumentName, group?.label) : [allTestsLabel, instrumentName, panel?.name, lotGroup.label].filter(Boolean).join(' - ');
      const files = reportFilenames('Báo cáo nội kiểm', { from: start, to: end }, scope);
      if (format === 'pdf') {
        if (!selected || !group) return;
        const html = buildIqcPrintHtml({ identity, ...await collect(selected, group) });
        const error = await printHtmlToPdf(html, files.pdf, { pageNumbers: true });
        if (error) await errorDialog(error);
        return;
      }

      const { buildIqcWorkbook, iqcSheetNames } = await import('../../lib/iqc-workbook');
      // Dựng lần lượt để không giữ đồng thời dữ liệu thô và biểu đồ của mọi xét nghiệm.
      async function* sheets() {
        const names = allTests ? iqcSheetNames(exportTests) : [];
        for (const [index, test] of exportTests.entries()) {
          const scope = lotGroup.scopeFor(test.testId);
          if (!scope) throw new Error(`Chưa tải được nhóm lô QC của ${reportTestLabel(test)}.`);
          yield { identity, sheetName: names[index], ...await collect(test, scope) };
        }
      }
      const workbook = await buildIqcWorkbook(sheets());
      await downloadWorkbook(workbook, files.xlsx);
    } catch (error) {
      await errorDialog(error instanceof Error ? error.message : 'Không tạo được báo cáo.', { title: 'Chưa xuất được báo cáo' });
    } finally {
      setBusy(false);
    }
  }

  if (catalogStatus.state !== 'ready') {
    return <LoadNotice state={catalogStatus.state} error={catalogStatus.error} what="danh sách xét nghiệm" onRetry={catalogStatus.retry} />;
  }
  if (!summaries.length) {
    return (
      <div className="panel"><EmptyState
        title="Chưa có xét nghiệm đang vận hành"
        action={admin && <Link className="btn teal" to="/manage" state={{ tab: 'targets' }}>Cấu hình Mean/SD</Link>}
      >Cần có Panel QC, Nhóm lô QC, Mean/SD và dữ liệu QC trước khi tạo báo cáo.</EmptyState></div>
    );
  }

  return (
    <div className="panel has-popover">
      <h2 className="panel-title">Báo cáo nội kiểm theo ngày</h2>
      <div className="report-panel-body report-daily">
        <RefreshNotice error={catalogStatus.error} what="danh sách xét nghiệm" onRetry={catalogStatus.retry} />
        <div className="report-filter-grid">
          <MachineFilter id="rMachineSelect" {...machineFilter} onChange={id => {
            machineFilter.onChange(id);
            setPanelId(null);
          }} />
          <div className="field">
            <label htmlFor="rPanelSelect">Panel QC</label>
            <select id="rPanelSelect" value={panel?.id ?? ''} title={panel?.name} disabled={!panelOptions.length}
              onChange={event => { setPanelId(event.target.value); select(''); }}>
              <option value="">Tất cả Panel</option>
              {panelOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
          <TestPicker items={dailyTests} allLabel={allTestsLabel} selectedId={selectedId}
            onSelect={id => { setPanelId(panel?.id ?? ''); select(id); }} optionOf={reportTestOption}
            id="rTest" label="Xét nghiệm" countId="reportTestCount" />
          <div className="field">
            <label htmlFor="rLotGroup">Nhóm lô QC</label>
            <select id="rLotGroup" value={lotGroup.value} title={lotGroup.label}
              disabled={lotGroup.disabled} onChange={event => lotGroup.select(event.target.value)}>
              {lotGroup.disabled
                ? <option value="">{lotGroup.error ? 'Không tải được nhóm lô' : 'Đang tải…'}</option>
                : lotGroup.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
            {lotGroup.error && <button className="btn ghost sm" onClick={lotGroup.retry}>Thử lại</button>}
          </div>
          <ReportDate id="rStartDate" label="Từ ngày" value={start} onChange={setStart} invalid={invalidStart} onInvalid={setInvalidStart} />
          <ReportDate id="rEndDate" label="Đến ngày" value={end} onChange={setEnd} invalid={invalidEnd} onInvalid={setInvalidEnd}
            error={!invalidStart && rangeInvalid ? `Từ ngày (${vnDate(start)}) đang sau Đến ngày (${vnDate(end)}). Hãy đổi lại khoảng ngày.` : undefined} />
        </div>
        <div className="report-export-bar">
          <label className="report-nce-option">
            <input id="reportNceAppendix" type="checkbox" checked={withNce} onChange={(e) => setWithNce(e.target.checked)} />
            <span><b>Kèm phụ lục NCE</b><small>{allTests ? 'Excel · Mỗi xét nghiệm một trang tính' : 'Áp dụng cho PDF và Excel'}</small></span>
          </label>
          <div className="report-actions">
            <button className="btn teal" disabled={disabled} onClick={() => exportReport('pdf')}><PrintIcon />In PDF</button>
            <button className="btn ghost" disabled={disabled} onClick={() => exportReport('xlsx')}><SpreadsheetIcon />Xuất Excel</button>
          </div>
        </div>
      </div>
    </div>
  );
}
