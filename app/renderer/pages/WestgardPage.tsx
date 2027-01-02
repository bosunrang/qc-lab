// Phân tích Westgard theo máy, xét nghiệm và nhóm lô QC.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LevelAnalysis, TestSummary, RuleSetting, TestRuleSettings } from '../../shared/qc-api';
import { useShallow } from 'zustand/react/shallow';
import { useCatalog } from '../lib/useCatalog';
import { useManageStore } from '../store/manage-store';
import { useWestgardStore } from '../store/westgard-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { useInstrumentEvents } from '../lib/useInstrumentEvents';
import { eventsWithin, eventSummaryText } from '../../main/domain/instrument-events';
import { useAuthStore } from '../store/auth-store';
import { canUserAccessPage, canWrite, isAdmin } from '../lib/permissions';
import { QcChart, QcChartLegend, QcMultiChart, QcMultiCusumChart, renderQcMultiChartPng, type QcMultiLevelSeries, type QcMultiCusumSeries } from '../components/QcChart';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { downloadWorkbook, printHtmlToPdf } from '../lib/export';
import { analysisScope, reportFilenames } from '../lib/report-filenames';
import { DOCUMENT_CSS, documentHeader, LANDSCAPE_TABLE_CSS, loadPrintIdentity, signatureBlock } from '../lib/print-document';
import { errorDialog } from '../state/dialog-store';
import { NOT_RUNNABLE_TEXT, TestRuleEditor, actionLabels } from './westgard/TestRuleEditor';
import { Modal } from '../components/Modal';
import { InfoIcon, SpreadsheetIcon } from '../components/BtnIcons';
import { PrintIcon } from '../components/PrintIcon';
import { RowActionButton } from '../components/RowActionButton';
import { observedStats } from '../../main/domain/observed-stats';
import { displayedWestgardBlocks, statText, westgardExportRows, WESTGARD_EXPORT_HEADERS, escapeHtml } from '../lib/westgard-view';
import { WestgardPointTable } from './westgard/shared';
import { MachineFilter, useMachineFilter } from '../components/MachineFilter';
import { useWestgardLotScope } from './westgard/useWestgardLotScope';
import { usePreviousWestgard } from './westgard/usePreviousWestgard';
import { TestPicker } from '../components/TestPicker';
import { useTestSelection } from '../lib/useTestSelection';
import { indexVoidedPoints } from '../lib/qc-point-rows';
import { isLanStation } from '../lib/runtime';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { useBusinessDay } from '../lib/useBusinessDay';
import { filterWestgardBlocks, filterWestgardPoints, invalidWestgardRange, visibleAnalysis, westgardDateRange, westgardRangeText, type WestgardDateRange, type WestgardPeriod } from '../lib/westgard-date-range';
import { WestgardDateFilter } from './westgard/WestgardDateFilter';

function westgardTestOption(test: TestSummary) {
  return {
    value: test.testId, label: test.testName,
    keywords: [test.testAbbreviation, ...test.levels.map(level => level.lot)].filter(Boolean).join(' '),
  };
}

function CusumPlot(props: { series: QcMultiCusumSeries[] } | { analysis: LevelAnalysis }) {
  const summary = 'series' in props;
  return <>
    <div className="chart-scroll wg-cusum-plot">
      {summary
        ? <QcMultiCusumChart className="wgCusumMulti" series={props.series} height={300} responsiveHeight />
        : <QcChart className="cusumChart" mode="cusum" points={props.analysis.points} cusum={props.analysis.cusum} height={300} responsiveHeight />}
    </div>
    <div className="hint wg-cusum-note">{summary
      ? 'Mỗi mức tính CUSUM riêng theo Mean/SD của mức đó. Lọc ngày giữ nguyên giá trị cộng dồn. Dấu +/− trong chú giải chỉ nhánh CUSUM. Tam giác vàng báo đạt ngưỡng h, cần rà soát xu hướng. Tín hiệu này không tự loại điểm QC.'
      : 'CUSUM+ và CUSUM− cộng dồn độ lệch z-score. Tam giác vàng báo chạm hoặc vượt vạch đỏ ±h, cần rà soát xu hướng. Tín hiệu này không tự loại điểm QC. Đường xám nét đứt là trung bình động 5 điểm.'}</div>
  </>;
}

function useChartRange(today: string, initial: WestgardPeriod) {
  const [period, setPeriod] = useState(initial);
  const range = useMemo(() => {
    if (typeof period === 'object') return period;
    if (period === 'all' || !today) return { from: '', to: '' };
    return westgardDateRange(period, today);
  }, [period, today]);
  return { period, range, onChange: setPeriod };
}

function EmptyChartRange({ range }: { range: WestgardDateRange }) {
  const invalid = invalidWestgardRange(range);
  return <EmptyState title={invalid ? 'Khoảng ngày chưa hợp lệ' : 'Không có điểm QC trong khoảng ngày đã chọn'}>
    {invalid ? 'Kiểm tra lại Từ ngày và Đến ngày.' : 'Mở rộng khoảng ngày để xem dữ liệu.'}
  </EmptyState>;
}

export function WestgardPage() {
  const { today, clockError, refreshDay } = useBusinessDay();
  const instruments = useManageStore(s => s.instruments);
  const { summaries, assayRules, ruleSettings: loadedRules, rulesError, rulesLoading, loadedCount, analysisKey, loadRuleSettings, analysisByLevel: loadedAnalysis, loadAnalysis, analysisTestId, analysisLoading, analysisError } = useWestgardStore(useShallow((s) => ({
    analysisKey: s.analysisKey, rulesError: s.rulesError, rulesLoading: s.rulesLoading, loadedCount: s.ruleLevelCount,
    summaries: s.summaries, assayRules: s.assayRules, ruleSettings: s.ruleSettings, loadRuleSettings: s.loadRuleSettings,
    analysisByLevel: s.analysisByLevel, loadAnalysis: s.loadAnalysis,
    analysisTestId: s.analysisTestId, analysisLoading: s.analysisLoading, analysisError: s.analysisError,
  })));
  const user = useAuthStore(s => s.user);
  const role = user?.role;
  const canEnterQc = canWrite(role) && canUserAccessPage('entry', user);
  const admin = isAdmin(role);
  // Cả hai bảng chỉ cho quản trị viên sửa trên máy chính.
  const lanStation = isLanStation();
  const ruleSettingsEditable = admin && !lanStation;
  const { machineFilter, filtered: filteredSummaries } = useMachineFilter(instruments, summaries);
  const selection = useTestSelection({ machineId: machineFilter.value, items: filteredSummaries, idOf: s => s.testId });
  const testId = selection.selectedId;
  const [testEditor, setTestEditor] = useState<TestRuleSettings | null>(null);
  const group = useWestgardLotScope(machineFilter.value, testId);
  const operating = group.selected?.kind === 'current';
  const [mode, setChartMode] = useState<'lj' | 'cusum'>('lj');
  const chartMode = operating ? mode : 'lj';
  const historyDates = useChartRange(today, 'all');
  const currentDates = useChartRange(today, 30);
  const cusumDates = useChartRange(today, 'all');
  const ljDates = operating ? currentDates : historyDates;
  const ljRange = ljDates.range;
  const cusumRange = cusumDates.range;
  // Công tắc "Xem lô cũ" theo từng mức; khoá `testId|level` để lựa chọn của xét nghiệm này
  // không dính sang xét nghiệm khác cùng số mức.
  const [prevOpen, setPrevOpen] = useState<ReadonlySet<string>>(new Set());
  // Khi có từ hai mức, CUSUM có thể xem chung để so sánh hoặc tách theo mức
  // để rà soát. Dù ở cách xem nào, chuỗi CUSUM luôn được tính độc lập ở main.
  const [cusumView, setCusumView] = useState<'summary' | 'levels'>('summary');

  const catalog = useCatalog(['instruments', 'summaries']);
  const currentSummary = filteredSummaries.find((s) => s.testId === testId);
  // Tóm tắt đã chứa chính xác các mức đang vận hành, số lô và Mean/SD.
  // Giữ khoá theo giá trị để điểm của xét nghiệm khác không làm tải lại phân tích.
  const allLevels = useMemo(() => currentSummary?.levels ?? [], [currentSummary]);
  const levels = useMemo(() => allLevels.filter(l => l.qcLotId && group.data?.lotIds.includes(l.qcLotId)), [allLevels, group.data]);
  const levelKey = allLevels.map(l => l.level).join(',');
  const levelNums = useMemo(() => levelKey ? levelKey.split(',').map(Number) : [], [levelKey]);
  const targetKey = JSON.stringify(allLevels.map(l => [l.level, l.qcLotId, l.lot, l.mean, l.sd]));
  const sameSelection = analysisTestId === testId && analysisKey === targetKey;
  const isPrevOpen = useCallback((level: number) => operating && prevOpen.has(`${testId}|${level}`), [operating, testId, prevOpen]);
  // Đang đối chiếu lô cũ thì mức dùng chung lô phải hiện cả điểm của các lần
  // chạy trước khi đổi lô, nếu không sẽ thiếu đúng điểm cùng gây loại.
  const comparing = operating && chartMode === 'lj' && levelNums.some(isPrevOpen);
  const excluded = useMemo(() => new Set(comparing ? [] : group.data?.excludedPointIds), [comparing, group.data]);
  const analysisByLevel = useMemo(() => sameSelection
    ? Object.fromEntries(Object.entries(loadedAnalysis).map(([level, analysis]) => [level, visibleAnalysis(analysis, { excluded })]))
    : {}, [sameSelection, loadedAnalysis, excluded]);
  const analysisReady = !!group.data && (!operating || (sameSelection && !analysisError && levelNums.every(level => !!analysisByLevel[level])));
  const viewingLj = operating && chartMode === 'lj';
  const previous = usePreviousWestgard(testId, viewingLj, analysisReady && comparing);
  const { blocks: previousLotBlocks, refresh: refreshPrevious } = previous;
  // Bộ luật mặc định theo số mức của xét nghiệm đang xem (WG-26).
  const ruleLevelCount = levelNums.length || 2;
  const ruleSettings = loadedCount === ruleLevelCount ? loadedRules : [];
  const rulesPending = rulesLoading || loadedCount !== ruleLevelCount;
  const assay = !rulesPending && !rulesError && assayRules?.testId === testId ? assayRules : null;
  const enabledRules = assay?.rules.filter(rule => rule.action !== 'inactive' && rule.runnable) ?? [];
  const rulePills = enabledRules.map(rule => (
    <span className="pill" key={rule.id}
      title={[rule.id, actionLabels[rule.action], rule.custom ? 'Đặt riêng' : 'Mặc định Westgard'].join(' · ')}>{rule.id}</span>
  ));
  const customCount = assay?.rules.filter(rule => rule.custom).length ?? 0;
  const noOperationalLevels = !!group.data && !group.selected;
  const reloadAnalysis = useCallback(() => {
    void loadAnalysis(testId, levelNums, targetKey);
  }, [testId, levelNums, targetKey, loadAnalysis]);
  const reloadRules = useCallback(() => {
    if (testId) void loadRuleSettings(ruleLevelCount, testId);
  }, [testId, ruleLevelCount, loadRuleSettings]);
  useEffect(reloadRules, [reloadRules]);
  useEffect(reloadAnalysis, [reloadAnalysis]);
  useStoreInvalidation(['tests', 'test_levels', 'qc_points', 'qc_lots', 'lot_groups', 'nce_cuts', 'app_meta', 'qc_panels', 'qc_panel_tests', 'lot_transitions'], testId || undefined, () => {
    reloadAnalysis();
    refreshPrevious();
    group.refresh();
  });
  useStoreInvalidation(['tests', 'instruments', 'rule_config_history'], testId || undefined, reloadRules);

  const navigate = useNavigate();
  const prevBlocksFor = (level: number) => previousLotBlocks.filter((b) => b.level === level);
  const togglePrevLot = (level: number) => setPrevOpen((current) => {
    const next = new Set(current), key = `${testId}|${level}`;
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  // Bật "Xem lô cũ" thêm một đường cho lô đã chuyển tiếp (không thay đường
  // hiện hành); riêng bảng của mức thì
  // THAY hẳn sang lô cũ. Hai hành vi khác nhau có chủ đích.
  const fullDisplayBlocks = useMemo(() => operating
    ? displayedWestgardBlocks(levels, analysisByLevel, previousLotBlocks, isPrevOpen)
    : (group.data?.blocks ?? []).map(b => ({ level: b.level, lot: b.lotNo, mean: b.mean, sd: b.sd,
      analysis: visibleAnalysis(b.analysis, { excluded }), previous: false })),
    [operating, levels, analysisByLevel, previousLotBlocks, isPrevOpen, group.data, excluded]);
  const displayBlocks = useMemo(() => filterWestgardBlocks(fullDisplayBlocks, ljRange), [fullDisplayBlocks, ljRange]);
  const voidedFor = useMemo(() => {
    const points = filterWestgardPoints(group.data?.voidedPoints ?? [], ljRange);
    return indexVoidedPoints(points.filter(point => !excluded.has(point.id)));
  }, [group.data, ljRange, excluded]);
  const multiSeries: QcMultiLevelSeries[] = useMemo(
    () => !operating ? displayBlocks.map(block => ({ level: block.level, lot: block.lot, points: block.analysis.points })) : levels.flatMap((l) => {
      const current = { level: l.level, lot: l.lot || '—', points: filterWestgardPoints(analysisByLevel[l.level]?.points || [], ljRange) };
      if (!prevOpen.has(`${testId}|${l.level}`)) return [current];
      return [current, ...previousLotBlocks.filter((b) => b.level === l.level).map((b) => ({
        level: l.level, lot: b.lotNo, label: `M${l.level}·cũ ${b.lotNo}`, points: filterWestgardPoints(b.analysis.points, ljRange),
      }))];
    }),
    [operating, displayBlocks, levels, analysisByLevel, prevOpen, previousLotBlocks, testId, ljRange],
  );
  // Sự kiện máy có vạch trên biểu đồ chung, theo khoảng ngày của các điểm đang hiện.
  const { events: machineEvents, ready: eventsReady, error: eventError, reload: reloadEvents } = useInstrumentEvents(testId);
  const shownEvents = useMemo(() => eventsWithin(multiSeries.flatMap((series) => series.points), machineEvents), [multiSeries, machineEvents]);
  // Đếm số đường chứ không đếm số mức — một xét nghiệm một mức đang
  // mở lô cũ cũng có 2 đường để so sánh.
  const showMultiChart = multiSeries.length >= 2;
  const ljTitle = showMultiChart ? 'Levey-Jennings tổng hợp' : 'Levey-Jennings';
  // Chuỗi CUSUM của từng mức đã được main tính ĐỘC LẬP. Cấu trúc này chỉ
  // ghép chúng vào một khung vẽ chung, không trộn dữ liệu giữa các mức.
  const missingTargets = levels.filter(l => !Number.isFinite(l.mean) || l.sd == null || !Number.isFinite(l.sd) || l.sd <= 0);
  const cusumByLevel = useMemo(() => Object.fromEntries(Object.entries(analysisByLevel)
    .map(([level, analysis]) => [level, visibleAnalysis(analysis, { range: cusumRange })])), [analysisByLevel, cusumRange]);
  const multiCusumSeries: QcMultiCusumSeries[] = useMemo(
    () => levels.flatMap(l => {
      const analysis = cusumByLevel[l.level];
      return analysis && analysis.points.some(point => Number.isFinite(point.z))
        ? [{ level: l.level, points: analysis.points, cusum: analysis.cusum }] : [];
    }),
    [levels, cusumByLevel],
  );
  // CUSUM là cấu hình CHUNG của cả xét nghiệm (`tests.cusum_on`), không theo
  // từng mức — mọi mức cùng trả về đúng 1 giá trị `cusumOn`.
  const cusumOn = !!analysisByLevel[levels[0]?.level]?.cusumOn;
  const showCusum = operating && analysisReady && chartMode === 'cusum';
  const showCusumLevels = showCusum && cusumOn && (levels.length < 2 || cusumView === 'levels');

  const missingHistory = displayBlocks.some(block => isPrevOpen(block.level) && !block.previous);
  // Danh mục hoặc ngày chưa cập nhật được thì không xuất từ dữ liệu có thể đã cũ.
  const exportReady = !group.loading && !catalog.error && !clockError && analysisReady && (!operating || !analysisLoading) && !previous.loading && !previous.error && eventsReady && !eventError
    && !missingHistory && !invalidWestgardRange(ljRange) && displayBlocks.some(block => block.analysis?.points.length);
  const rangeText = westgardRangeText(ljRange);

  const [exporting, setExporting] = useState(false);
  async function exportReport(format: 'xlsx' | 'pdf') {
    if (!exportReady || exporting) return;
    setExporting(true);
    try {
      const [identity] = await Promise.all([loadPrintIdentity('westgard'), document.fonts.ready]);
      const title = 'Phân tích Westgard';
      const testName = currentSummary?.testName || '';
      const label = [testName, currentSummary?.instrumentName, group.selected?.label].filter(Boolean).join(' · ');
      const filename = reportFilenames(title, ljRange, analysisScope(testName || 'Xét nghiệm', currentSummary?.instrumentName, group.selected?.label))[format];
      const note = `Khoảng hiển thị: ${rangeText}. Kết luận Westgard giữ theo toàn bộ chuỗi dữ liệu; Mean/SD đích giữ nguyên. Thống kê chỉ dùng các lần chạy được chấp nhận trong khoảng.`;
      // Cả hai định dạng dùng cùng biểu đồ, kể cả đường lô cũ khi đang đối chiếu.
      const chartPng = renderQcMultiChartPng(multiSeries, shownEvents);
      const chartNote = 'Các mức quy về Z-score trên cùng trục. Tròn: đạt · tam giác: cảnh báo · vuông: loại bỏ theo luật Westgard · hình rỗng: lần chạy bị loại, không vào thống kê.';
      // Bản xuất không rê chuột được nên ghi nội dung từng vạch bằng chữ.
      const eventNotes = shownEvents.length ? ['Vạch đứt là sự kiện máy:', ...[...shownEvents].reverse().map(eventSummaryText)] : [];
      if (format === 'xlsx') {
        const { buildWestgardWorkbook } = await import('../lib/westgard-workbook');
        const workbook = await buildWestgardWorkbook({ identity, title, label, note, chartPng, chartNote, eventNotes, blocks: displayBlocks });
        await downloadWorkbook(workbook, filename);
        return;
      }

      const rows = westgardExportRows(displayBlocks, 'pdf');
      const body = rows.map(row => '<tr>' + row.map(cell => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('');
      const chart = chartPng ? `<figure class="lj"><img src="${chartPng}" alt="Biểu đồ Levey-Jennings tổng hợp">
        <figcaption>${escapeHtml(chartNote)}</figcaption></figure>` : '';
      const events = eventNotes.length ? `<p class="note events">${escapeHtml(eventNotes.join('\n'))}</p>` : '';
      const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(`${title} — ${label}`)}</title>
      <style>${LANDSCAPE_TABLE_CSS}
      p.note{margin:0 0 8px;color:var(--report-muted-text)}p.events{white-space:pre-line}figure.lj{margin:0 0 10px;break-inside:avoid}figure.lj img{display:block;width:100%;height:auto}
      figure.lj figcaption{margin-top:4px;color:var(--report-muted-text);font-size:var(--report-size-note);text-align:center}${DOCUMENT_CSS}</style></head>
      <body>${documentHeader(identity, title, label, [])}<p class="note">${escapeHtml(note)}</p>
      ${chart}${events}<table><thead><tr>${WESTGARD_EXPORT_HEADERS.map(header => '<th>' + escapeHtml(header) + '</th>').join('')}</tr></thead><tbody>${body}</tbody></table>${signatureBlock()}</body></html>`;
      const error = await printHtmlToPdf(html, filename, { pageNumbers: true });
      if (error) await errorDialog(error);
    } catch {
      await errorDialog('Không thể tạo báo cáo Westgard. Hãy kiểm tra kết nối và thử lại.', {
        title: format === 'xlsx' ? 'Chưa xuất được Excel' : 'Chưa xuất được PDF',
      });
    } finally {
      setExporting(false);
    }
  }

  // Đã có ngày làm việc và danh mục thì lỗi tải lại chỉ báo bằng dải phía trên.
  if (catalog.state !== 'ready' || !today) {
    const clockIssue = !today;
    const loadError = clockIssue ? clockError : catalog.error;
    return <>
      <PageHeader title="Phân tích Westgard" />
      <LoadNotice state={loadError ? 'error' : 'loading'}
        what={clockIssue ? 'ngày làm việc' : 'danh mục nội kiểm'} error={loadError}
        onRetry={clockIssue ? () => void refreshDay() : catalog.retry} />
    </>;
  }

  // Khi chưa có bất kỳ xét nghiệm nào, không dựng một panel thiết lập toàn
  // ô disabled rồi thêm dòng nhắc mỏng bên dưới. Giữ cùng cấu trúc trạng
  // thái rỗng của trang Sigma để hai màn phân tích có một ngôn ngữ UI.
  if (!summaries.length) {
    return <>
      <PageHeader title="Phân tích Westgard" />
      <div className="panel"><EmptyState
        title="Chưa có xét nghiệm nào để phân tích Westgard"
        action={admin && <button className="btn teal" onClick={() => navigate('/manage', { state: { tab: 'tests' } })}>Mở Cấu hình chung</button>}
      >{admin ? 'Hãy thêm xét nghiệm trong Cấu hình chung để bắt đầu phân tích.' : 'Liên hệ quản trị viên để thêm xét nghiệm từ Cấu hình chung.'}</EmptyState></div>
    </>;
  }

  const chartSwitch = operating && (
    <div className="dayseg wg-chart-mode" role="group" aria-label="Chế độ biểu đồ">
      <button type="button" className={chartMode === 'lj' ? 'on' : ''} aria-pressed={chartMode === 'lj'} onClick={() => setChartMode('lj')}>Levey-Jennings</button>
      <button type="button" className={chartMode === 'cusum' ? 'on' : ''} aria-pressed={chartMode === 'cusum'} onClick={() => setChartMode('cusum')}>Xu hướng CUSUM</button>
    </div>
  );
  const ljPanel = analysisReady && chartMode === 'lj' && displayBlocks.length > 0;
  // Khi đổi xét nghiệm, danh sách mức có thể đến trước kết quả phân tích.
  const pointTotal = displayBlocks.reduce((total, block) => total + (block.analysis?.points.length ?? 0), 0);
  const incomplete = displayBlocks.some(b => b.analysis?.evaluationNote || (operating && !b.previous && missingTargets.some(l => l.level === b.level)));
  return (
    <div>
      <PageHeader title="Phân tích Westgard" />
      {testEditor && ruleSettingsEditable && <TestRuleEditor initial={testEditor} live={assay} error={rulesError}
        reload={reloadRules} onClose={() => setTestEditor(null)} />}
      <RefreshNotice error={catalog.error} what="danh mục nội kiểm" onRetry={catalog.retry} />
      <RefreshNotice error={clockError} what="ngày làm việc" onRetry={() => void refreshDay()} />

      <div className="panel wg-setup-panel has-popover">
        <div className="panel-head">
          <h2>Thiết lập phân tích</h2>
          {operating && assay && <WestgardGuide key={assay.testId} assay={assay} rules={ruleSettings} />}
        </div>
        <div className="wg-test-picker">
          <MachineFilter id="wgMachineSelect" {...machineFilter} />
          <TestPicker items={filteredSummaries} selectedId={testId} onSelect={selection.select} optionOf={westgardTestOption}
            id="wgTestSelect" label="Chọn xét nghiệm" countId="wgTestCount" />
          <div className="field">
            <label htmlFor="wgLotGroup">Nhóm lô QC</label>
            <select id="wgLotGroup" title={group.selected?.label} value={group.value}
              disabled={!group.options.length} onChange={event => { group.select(event.target.value); setPrevOpen(new Set()); }}>
              {!group.options.length && <option value="">{group.loading ? 'Đang tải nhóm lô…' : group.error ? 'Chưa tải được nhóm lô' : 'Chưa có nhóm lô QC'}</option>}
              {group.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </div>
          {chartMode === 'lj' && (
            <div className="wg-export-actions">
              <button className="btn teal" disabled={!exportReady || exporting || noOperationalLevels} title="In bảng điểm, lô, Mean/SD và bằng chứng đang xem" onClick={() => exportReport('pdf')}><PrintIcon />In PDF</button>
              <button className="btn ghost" disabled={!exportReady || exporting || noOperationalLevels} title="Xuất báo cáo Westgard kèm biểu đồ và bảng điểm" onClick={() => exportReport('xlsx')}><SpreadsheetIcon />Xuất Excel</button>
            </div>
          )}
        </div>
        {operating && <div className="wg-rules">
          {rulesError ? <span role="alert">{rulesError} <button className="btn ghost sm" onClick={reloadRules}>Thử lại</button></span>
            : !assay ? <span role="status">Đang tải cấu hình luật…</span>
            : <>
              <div className="wg-rule-summary">
                <span className="hint">Luật áp dụng · {assay.levelCount} mức QC{customCount > 0 && ' · ' + customCount + ' luật đặt riêng'}</span>
                <span className="wg-rule-chips">
                  {rulePills.slice(0, -1)}
                  <span className="wg-rule-tail">
                    {rulePills.at(-1) ?? 'Chưa bật luật'}
                    {ruleSettingsEditable && <RowActionButton kind="edit" className="wg-rule-edit"
                      label="Cấu hình xét nghiệm" title="Chỉnh sửa luật áp dụng cho xét nghiệm này"
                      aria-haspopup="dialog" disabled={exporting} onClick={() => setTestEditor(assay)} />}
                  </span>
                </span>
              </div>
              {!ruleSettingsEditable && <span className="hint">{lanStation ? 'Chỉ đổi được trên máy chính.' : 'Chỉ quản trị viên đổi được.'}</span>}
            </>}
        </div>}
        {group.selected?.kind === 'history' && <p className="hint wg-archive-note">Dùng Mean/SD đã chốt của lô và bộ luật Westgard có hiệu lực khi nhập từng lần chạy.</p>}
        {group.selected?.kind === 'parallel' && <p className="hint wg-archive-note">Dùng Mean/SD của lô chạy song song, đánh giá độc lập với lô đang vận hành.</p>}
      </div>

      {operating && !ljPanel && !(showCusum && cusumOn) &&
        <div className="wg-chart-control">{chartSwitch}</div>}
      {group.error && <div className="panel" role="alert"><EmptyState action={<button className="btn ghost sm" onClick={group.refresh}>Thử lại</button>}>Không tải được phân tích của nhóm lô.</EmptyState></div>}
      {(group.loading || (operating && !analysisReady)) && <div className="panel"><EmptyState action={operating && analysisError ? <button className="btn ghost sm" onClick={reloadAnalysis}>Thử lại</button> : undefined}>{operating && analysisError || 'Đang tải phân tích…'}</EmptyState></div>}
      {group.selected && !operating && !displayBlocks.length && <div className="panel"><EmptyState title="Chưa có dữ liệu phân tích">Nhóm lô này chưa có mức QC với Mean/SD hợp lệ.</EmptyState></div>}
      {viewingLj && previous.availabilityError && !previous.error && <div className="panel"><EmptyState
        action={<button className="btn ghost sm" onClick={refreshPrevious}>Thử lại</button>}
      >Không tải được danh sách lô cũ.</EmptyState></div>}
      {viewingLj && previous.error && <div className="panel"><EmptyState
        action={<button className="btn ghost sm" onClick={refreshPrevious}>Thử lại</button>}
      >Không tải được phân tích lô cũ.</EmptyState></div>}
      {noOperationalLevels && <div className="panel"><EmptyState
        title="Chưa có mức QC đang vận hành"
        action={admin && <button className="btn teal" onClick={() => navigate('/manage', { state: { tab: 'targets' } })}>Mở Cấu hình chung</button>}
      >Xét nghiệm này chưa có mức QC nào gắn với nhóm lô đang hoạt động, nên chưa có gì để phân tích.</EmptyState></div>}

      {/* CUSUM vẫn tính riêng từng mức (không quy đổi chung một trục như LJ)
          và chỉ hiện khi xét nghiệm đã bật CUSUM. */}
      {showCusum && !cusumOn && (
        <div className="panel"><EmptyState
          title="Chưa bật CUSUM cho xét nghiệm này"
          // Cấu hình chung chỉ quản trị viên vào được — cùng cách trang Sigma, Báo cáo.
          action={admin && <button className="btn teal" onClick={() => navigate('/manage', { state: { tab: 'tests', editTestId: testId } })}>Mở cấu hình xét nghiệm</button>}
        >{admin ? 'Bật trong cấu hình xét nghiệm để xem biểu đồ xu hướng CUSUM.' : 'Liên hệ quản trị viên để bật CUSUM cho xét nghiệm này.'}</EmptyState></div>
      )}
      {showCusum && cusumOn && (
        <div className="panel wg-multi-panel">
          <div className="wg-cusum-heading">
            {chartSwitch}
            <h2 className="sr-only">{showCusumLevels ? 'Xu hướng CUSUM theo từng mức' : 'Xu hướng CUSUM tổng hợp'}</h2>
            {levels.length >= 2 && <select className="wg-cusum-view-mode" aria-label="Cách xem biểu đồ CUSUM"
              value={cusumView} onChange={event => setCusumView(event.target.value === 'levels' ? 'levels' : 'summary')}>
              <option value="summary">Tổng hợp</option>
              <option value="levels">Từng mức</option>
            </select>}
            <WestgardDateFilter cusum today={today} {...cusumDates} />
          </div>
          {invalidWestgardRange(cusumRange) ? <EmptyChartRange range={cusumRange} /> : !showCusumLevels && <>
            {missingTargets.length > 0 && <div className="alert warn wg-target-warning">
              Chưa tính được CUSUM vì thiếu Mean/SD hợp lệ ở mức {missingTargets.map(l => l.level).join(', ')}.
            </div>}
            {multiCusumSeries.length ? <CusumPlot series={multiCusumSeries} />
              : cusumRange.from || cusumRange.to ? <EmptyChartRange range={cusumRange} /> : <EmptyState title="Chưa có điểm để tính CUSUM" />}
          </>}
        </div>
      )}
      {showCusumLevels && !invalidWestgardRange(cusumRange) && levels.map((l) => {
        const analysis = cusumByLevel[l.level];
        return (
          <div className="panel wg-level-panel" key={l.level}>
            <h3><div className="wg-level-title"><span>Mức {l.level}</span><span className="wg-lot-name is-current">Lô {l.lot || '—'}</span></div></h3>
            {missingTargets.includes(l) ? <EmptyState title="Chưa tính được CUSUM">Mức {l.level} chưa có Mean/SD hợp lệ.</EmptyState>
              : !analysisByLevel[l.level]?.points.length ? <EmptyState title="Chưa có dữ liệu">Lô đang dùng chưa có điểm QC.</EmptyState>
              : !analysis.points.length ? <EmptyChartRange range={cusumRange} />
              : <CusumPlot analysis={analysis} />}
          </div>
        );
      })}

      {/* Biểu đồ dùng chung trục Z cho các mức và lô đang mở. Chỉ
          chiều cao/co giãn được đồng bộ với biểu đồ trang Nhập QC. */}
      {ljPanel && (
        <div className="panel wg-multi-panel">
          <div className="wg-lj-heading">
            {chartSwitch}
            <h2 className={operating ? 'sr-only' : 'panel-title'}>{ljTitle}</h2>
            <WestgardDateFilter today={today} {...ljDates} />
          </div>
          {multiSeries.some((series) => series.points.length) ? <>
            <RefreshNotice error={eventError} what="sự kiện máy trên biểu đồ" onRetry={() => { void reloadEvents(); }} />
            <div className="chart-scroll"><QcMultiChart className="wgLJMulti" chartTitle={operating && showMultiChart ? ljTitle : undefined}
              series={multiSeries} events={shownEvents} height={300} responsiveHeight decimals={currentSummary?.decimalPlaces ?? 2} /></div>
            <QcChartLegend events={shownEvents} ruleNames={false} />
          </> : <EmptyChartRange range={ljRange} />}
        </div>
      )}
      {ljPanel && !invalidWestgardRange(ljRange) && (
        <section className="panel wg-points" aria-labelledby="wg-points-heading">
          <WestgardPointTable decimals={currentSummary?.decimalPlaces ?? 2}
            summary={<>
              <span className="hint">· {pointTotal} điểm</span>
              {incomplete && <span className="tag warn">Có mức chưa đánh giá đầy đủ</span>}
            </>}
            key={JSON.stringify([testId, group.value, ljRange.from, ljRange.to, displayBlocks.map(b => [b.level, b.lot, b.previous])])}
            cards={displayBlocks.map((block, index) => {
              const { level, analysis } = block;
              const open = isPrevOpen(level);
              const hasPrevious = operating && (previous.levels.includes(level) || prevBlocksFor(level).length > 0);
              const noTarget = operating && !block.previous && missingTargets.some(l => l.level === level);
              const pointCount = analysis?.points.length || 0;
              const fullPointCount = fullDisplayBlocks[index].analysis?.points.length || 0;
              const meanText = statText(block.mean, currentSummary?.decimalPlaces);
              const sdText = statText(block.sd, currentSummary?.decimalPlaces);
              // Chỉ điểm main đã chấp nhận mới vào thống kê quan sát.
              const observed = observedStats((analysis?.points || []).filter((point) => point.accepted));
              const missingPrevious = open && !block.previous && !previous.loading;
              return {
                key: level + ':' + block.lot,
                level, points: missingPrevious ? [] : analysis?.points ?? [],
                voidedPoints: missingPrevious ? [] : voidedFor(block),
                archived: block.previous || group.selected?.kind === 'history',
                header: (
                  <h3 className="table-title">
                    <div className="wg-level-title"><span>Mức {level}</span><span className={operating && !block.previous ? 'wg-lot-name is-current' : 'wg-lot-name'}>{block.previous ? 'Lô cũ ' : 'Lô '}{block.lot || '—'}</span></div>
                    <div className="wg-level-meta">
                      {block.previous && <span className="tag none">Đã chuyển tiếp</span>}
                      <span>Mean {meanText}</span><span>SD {sdText}</span><span>{pointCount} điểm</span>
                      {open && previous.loading && <span role="status">Đang tải lô cũ…</span>}
                      {(hasPrevious || open) && (
                        <button className="btn ghost sm wg-prev-toggle" aria-pressed={open} onClick={() => togglePrevLot(level)}>
                          {open ? 'Xem lô mới' : 'Xem lô cũ'}
                        </button>
                      )}
                    </div>
                    <span className="wg-observed-meta" title="Thống kê mô tả trên các lần chạy được chấp nhận trong khoảng xem; không tự thay Mean/SD đích. Mẫu dưới 20 điểm hoặc 10 ngày chỉ là tạm tính.">Thực tế trong khoảng (n={observed.n}{observed.n < 2 ? ', chưa đủ tính SD' : observed.provisional ? ', tạm tính' : ''}): Mean {statText(observed.mean, currentSummary?.decimalPlaces)} · SD {statText(observed.sd, currentSummary?.decimalPlaces)} · CV {observed.cv == null ? '—' : `${statText(observed.cv)}%`}</span>
                  </h3>
                ),
                empty: missingPrevious ? <EmptyState>Không có phân tích lô cũ để hiển thị. Chọn Xem lô mới để trở về lô đang dùng.</EmptyState> : fullPointCount > 0 ? <EmptyState title="Không có điểm QC trong khoảng ngày đã chọn">Mở rộng khoảng ngày để xem dữ liệu của mức này.</EmptyState> : (
                    <EmptyState
                      title="Chưa có dữ liệu"
                      action={canEnterQc && operating && !block.previous && <button className="btn teal" onClick={() => navigate('/entry', { state: { testId, level } })}>Nhập QC</button>}
                    >{block.previous ? 'Lô cũ chưa có điểm QC.' : 'Lô này chưa có điểm QC.'}</EmptyState>
                ),
                notes: !!pointCount && !missingPrevious && <>
                  {analysis?.evaluationNote && <div className="alert warn wg-target-warning">{analysis.evaluationNote}</div>}
                  {noTarget && <div className="alert warn wg-target-warning"><b>Mức {level} chưa có Mean/SD hợp lệ</b> — điểm QC mức này không được đánh giá Westgard.</div>}
                </>,
              };
            })} />
        </section>
      )}
    </div>
  );
}

function WestgardGuide({ assay, rules }: { assay: TestRuleSettings; rules: RuleSetting[] }) {
  const [open, setOpen] = useState(false);
  const title = 'Hướng dẫn nhanh luật Westgard';
  const context = [assay.testName, assay.instrumentName, assay.levelCount + ' mức QC'].filter(Boolean).join(' · ');
  return <>
    <button type="button" className="wg-guide-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <InfoIcon />{title}
    </button>
    {open && (
      <Modal size="lg" placement="right" className="wg-guide" title={title}
        subtitle={<span className="hint">{context}</span>} onClose={() => setOpen(false)}>
        <div className="hint wg-guide-note">↩ Điểm cũ góp phần làm luật vi phạm. Kết luận của điểm cũ được giữ nguyên.</div>
        <div className="wg-rule-scroll">
          <table aria-label={title}>
            <thead><tr><th scope="col">Luật</th><th scope="col">Điều kiện</th><th scope="col">Kết luận</th><th scope="col">Gợi ý xử lý</th></tr></thead>
            <tbody>
              {assay.rules.map(rule => (
                <tr key={rule.id}>
                  <td>{rule.id}</td>
                  <td>{rule.desc}</td>
                  <td>{rule.action === 'inactive' ? 'Không dùng' : !rule.runnable ? NOT_RUNNABLE_TEXT :
                    <span className={rule.action === 'alert' ? 'warn' : 'rej'}>{actionLabels[rule.action]}</span>}</td>
                  <td><span className="wg-rule-caption hint" aria-hidden="true">Gợi ý xử lý</span>{rules.find(item => item.id === rule.id)?.fix}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>
    )}
  </>;
}
