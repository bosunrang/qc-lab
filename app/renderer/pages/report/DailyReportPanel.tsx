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
import { downloadBlob, printHtmlToPdf } from '../../lib/export';
import { loadPrintIdentity } from '../../lib/print-document';
import { buildIqcPrintHtml, iqcChartSeries } from '../../lib/iqc-report';
import { vnDate } from '../../lib/format';
import { useManageStore } from '../../store/manage-store';
import { errorDialog } from '../../state/dialog-store';
import { ReportDate } from './ReportFields';
import { useIqcLotGroup } from './useIqcLotGroup';

const allTestsLabel = 'Tất cả xét nghiệm';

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

  const { machineFilter, filtered: machineTests } = useMachineFilter(instruments, summaries);
  const machineId = machineFilter.value;
  const panelOptions = panels.filter(p => p.active && (!machineId || p.instrument_id === machineId));
  const panel = panelId === null && machineId && panelOptions.length === 1
    ? panelOptions[0] : panelOptions.find(p => p.id === panelId);
  const dailyTests = useMemo(() => {
    if (!panel) return machineTests;
    const byId = new Map(machineTests.map(test => [test.testId, test]));
    return panel.testIds.map(id => byId.get(id))
      .filter((test): test is TestSummary => test?.instrumentId === panel.instrument_id);
  }, [machineTests, panel]);
  const { selectedId, select } = useTestSelection({ items: dailyTests, idOf: t => t.testId, allowAll: true });
  const allTests = !selectedId;
  const scopeKey = panel ? 'panel:' + panel.id : machineId;
  const lotGroup = useIqcLotGroup(selectedId, scopeKey, dailyTests);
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
    setBusy(true);
    try {
      const [identity] = await Promise.all([loadPrintIdentity('iqc'), document.fonts.ready]);
      if (format === 'pdf') {
        if (!selected || !group) return;
        const name = selected.testName.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'xet-nghiem';
        const filename = `bao-cao-${name}-${today}`;
        const html = buildIqcPrintHtml({ identity, ...await collect(selected, group) });
        const error = await printHtmlToPdf(html, `${filename}.pdf`, { pageNumbers: true });
        if (error) await errorDialog(error);
        return;
      }

      const { buildIqcWorkbook, iqcExcelFilename, iqcSheetNames } = await import('../../lib/iqc-workbook');
      // Dựng lần lượt để không giữ đồng thời dữ liệu thô và biểu đồ của mọi xét nghiệm.
      async function* sheets() {
        const names = allTests ? iqcSheetNames(exportTests) : [];
        for (const [index, test] of exportTests.entries()) {
          const scope = await lotGroup.scopeFor(test.testId);
          if (!scope) throw new Error(`Chưa tải được nhóm lô QC của ${reportTestLabel(test)}.`);
          yield { identity, sheetName: names[index], ...await collect(test, scope) };
        }
      }
      const workbook = await buildIqcWorkbook(sheets());
      const machine = machineFilter.options.find(item => item.id === (panel?.instrument_id || machineId));
      const scope = selected?.testName ?? [allTestsLabel, machine?.name, panel?.name, lotGroup.label].filter(Boolean).join(' - ');
      const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
      downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), iqcExcelFilename(scope, start, end));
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
              {panelOptions.map(item => {
                const duplicate = !machineId && panelOptions.some(other => other.id !== item.id && other.name === item.name);
                const machine = duplicate && machineFilter.options.find(m => m.id === item.instrument_id);
                return <option key={item.id} value={item.id}>{machine ? `${item.name} · ${machine.name}` : item.name}</option>;
              })}
            </select>
          </div>
          <TestPicker items={dailyTests} allLabel={allTestsLabel} selectedId={selectedId}
            onSelect={select} idOf={t => t.testId} labelOf={t => t.testName}
            keywordsOf={t => [t.instrumentName, ...t.levels.map(level => level.lot)].join(' ')}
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
            <button className="btn teal" disabled={disabled || allTests} title={allTests ? 'Chọn một xét nghiệm để in PDF' : undefined}
              onClick={() => exportReport('pdf')}><PrintIcon />In PDF</button>
            <button className="btn ghost" disabled={disabled} onClick={() => exportReport('xlsx')}><SpreadsheetIcon />Xuất Excel</button>
          </div>
        </div>
      </div>
    </div>
  );
}
