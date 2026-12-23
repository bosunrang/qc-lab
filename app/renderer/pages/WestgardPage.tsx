// Phân tích Westgard theo xét nghiệm và từng mức QC, gồm cấu hình luật,
// hướng dẫn, biểu đồ Levey-Jennings/CUSUM và lịch sử nhóm lô. Tab nhóm lô đã
// dừng/lưu trữ và bảng điểm dùng chung nằm ở `pages/westgard/`.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useCatalog } from '../lib/useCatalog';
import { useManageStore } from '../store/manage-store';
import { useWestgardStore } from '../store/westgard-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { useAuthStore } from '../store/auth-store';
import { canUserAccessPage, canWrite, isAdmin } from '../lib/permissions';
import { QcChart, QcChartLegend, QcMultiChart, QcMultiCusumChart, renderQcMultiChartPng, type QcMultiLevelSeries, type QcMultiCusumSeries } from '../components/QcChart';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { downloadBlob, printHtmlToPdf } from '../lib/export';
import { DOCUMENT_CSS, documentHeader, LANDSCAPE_TABLE_CSS, loadPrintIdentity, signatureBlock } from '../lib/print-document';
import { errorDialog } from '../state/dialog-store';
import { RestoreIcon, SpreadsheetIcon } from '../components/BtnIcons';
import { PrintIcon } from '../components/PrintIcon';
import { observedStats } from '../../main/domain/observed-stats';
import { displayedWestgardBlocks, statText, westgardExportRows, WESTGARD_EXPORT_HEADERS, escapeHtml } from '../lib/westgard-view';
import { WestgardPointTable } from './westgard/shared';
import { MachineFilter, useMachineFilter } from '../components/MachineFilter';
import { useArchivedWestgard } from './westgard/useArchivedWestgard';
import { usePreviousWestgard } from './westgard/usePreviousWestgard';
import { ArchivedGroupPicker, ArchivedGroupResults } from './westgard/ArchivedGroupView';
import { TestPicker } from '../components/TestPicker';
import { useTestSelection } from '../lib/useTestSelection';
import { isLanStation } from '../lib/runtime';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { useBusinessDay } from '../lib/useBusinessDay';
import { filterWestgardBlocks, filterWestgardPoints, invalidWestgardRange, westgardDateRange, westgardRangeText, type WestgardDateRange, type WestgardDatePreset } from '../lib/westgard-date-range';
import { WestgardDateFilter } from './westgard/WestgardDateFilter';

export function WestgardPage() {
  const { today, clockError, refreshDay } = useBusinessDay();
  const { tests, instruments, lots, lotGroups } = useManageStore(useShallow((s) => ({
    tests: s.tests, instruments: s.instruments, lots: s.lots, lotGroups: s.lotGroups,
  })));
  const { summaries, ruleSettings: loadedRules, rulesError, rulesLoading, loadedCount, analysisKey, loadRuleSettings, saveRuleSetting, resetRuleSettings, analysisByLevel: loadedAnalysis, loadAnalysis, analysisTestId, analysisLoading, analysisError } = useWestgardStore(useShallow((s) => ({
    analysisKey: s.analysisKey, rulesError: s.rulesError, rulesLoading: s.rulesLoading, loadedCount: s.ruleLevelCount,
    summaries: s.summaries, ruleSettings: s.ruleSettings, loadRuleSettings: s.loadRuleSettings,
    saveRuleSetting: s.saveRuleSetting, resetRuleSettings: s.resetRuleSettings, analysisByLevel: s.analysisByLevel, loadAnalysis: s.loadAnalysis,
    analysisTestId: s.analysisTestId, analysisLoading: s.analysisLoading, analysisError: s.analysisError,
  })));
  const user = useAuthStore(s => s.user);
  const role = user?.role;
  const canEnterQc = canWrite(role) && canUserAccessPage('entry', user);
  const admin = isAdmin(role);
  // Bật/tắt luật ghi vào cấu hình CHUNG (`app_meta.westgardRules`): chỉ quản
  // trị viên, chỉ trên máy chính (main dùng `requireAdmin` và `lan: false`).
  // Người khác vẫn thấy trạng thái từng luật.
  const lanStation = isLanStation();
  const ruleSettingsEditable = admin && !lanStation;
  const [view, setView] = useState<'current' | 'archived'>('current');
  const { machineFilter, filtered: filteredSummaries } = useMachineFilter(instruments, summaries);
  const selection = useTestSelection({ items: filteredSummaries, idOf: (s) => s.testId });
  const testId = selection.selectedId;
  const [savingRules, setSavingRules] = useState(false);
  const [chartMode, setChartMode] = useState<'lj' | 'cusum'>('lj');
  const [period, setPeriod] = useState<WestgardDatePreset | WestgardDateRange>(30);
  const ljRange = useMemo(() => typeof period === 'number'
    ? today ? westgardDateRange(period, today) : { from: '', to: '' }
    : period, [period, today]);
  // Công tắc "Xem lô cũ" theo từng mức; khoá `testId|level` để lựa chọn của xét nghiệm này
  // không dính sang xét nghiệm khác cùng số mức.
  const [prevOpen, setPrevOpen] = useState<ReadonlySet<string>>(new Set());
  // Khi có từ hai mức, CUSUM có thể xem chung để so sánh hoặc tách theo mức
  // để rà soát. Dù ở cách xem nào, chuỗi CUSUM luôn được tính độc lập ở main.
  const [cusumView, setCusumView] = useState<'summary' | 'levels'>('summary');

  const catalog = useCatalog(['tests', 'instruments', 'lots', 'lotGroups', 'summaries']);
  const currentSummary = filteredSummaries.find((s) => s.testId === testId);
  // Tóm tắt đã chứa chính xác các mức đang vận hành, số lô và Mean/SD.
  // Giữ khoá theo giá trị để điểm của xét nghiệm khác không làm tải lại phân tích.
  const levels = useMemo(() => currentSummary?.levels ?? [], [currentSummary]);
  const levelKey = levels.map(l => l.level).join(',');
  const levelNums = useMemo(() => levelKey ? levelKey.split(',').map(Number) : [], [levelKey]);
  const targetKey = JSON.stringify(levels.map(l => [l.level, l.qcLotId, l.lot, l.mean, l.sd]));
  const sameSelection = analysisTestId === testId && analysisKey === targetKey;
  const analysisByLevel = useMemo(() => sameSelection ? loadedAnalysis : {}, [sameSelection, loadedAnalysis]);
  const analysisReady = sameSelection && !analysisError && levelNums.every(level => !!analysisByLevel[level]);
  const viewingLj = view === 'current' && chartMode === 'lj';
  const isPrevOpen = useCallback((level: number) => prevOpen.has(`${testId}|${level}`), [testId, prevOpen]);
  const previous = usePreviousWestgard(testId, viewingLj, viewingLj && analysisReady && levelNums.some(isPrevOpen));
  const { blocks: previousLotBlocks, refresh: refreshPrevious } = previous;
  // Panel cấu hình chung hiện mặc định theo số mức của xét nghiệm đang xem (WG-26).
  const ruleLevelCount = levelNums.length || 2;
  const ruleSettings = loadedCount === ruleLevelCount ? loadedRules : [];
  const rulesPending = rulesLoading || loadedCount !== ruleLevelCount;
  const noOperationalLevels = !!testId && !levels.length;
  const reloadAnalysis = useCallback(() => {
    if (view === 'current') void loadAnalysis(testId, levelNums, targetKey);
  }, [view, testId, levelNums, targetKey, loadAnalysis]);
  const hasSelection = !!testId;
  const reloadRules = useCallback(() => {
    if (view === 'current' && hasSelection) void loadRuleSettings(ruleLevelCount);
  }, [view, hasSelection, ruleLevelCount, loadRuleSettings]);
  useEffect(reloadRules, [reloadRules]);
  useEffect(reloadAnalysis, [reloadAnalysis]);
  useStoreInvalidation(['tests', 'test_levels', 'qc_points', 'qc_lots', 'lot_groups', 'nce_cuts', 'app_meta', 'qc_panels', 'qc_panel_tests', 'lot_transitions'], testId || undefined, () => {
    reloadAnalysis();
    refreshPrevious();
  });
  useStoreInvalidation(['app_meta'], undefined, reloadRules);

  const archived = useArchivedWestgard({ active: view === 'archived', lotGroups, lots, tests, instruments });
  const { archivedGroups } = archived;
  useEffect(() => {
    if (catalog.state === 'ready' && !archivedGroups.length && view === 'archived') setView('current');
  }, [catalog.state, archivedGroups.length, view]);
  /** Nhãn xét nghiệm trong ô chọn: LOT phân biệt dải QC, còn tên máy phân biệt
   * cùng một xét nghiệm được gán cho nhiều máy. */
  const testPickerLabel = (s: typeof summaries[number]) => {
    const lots = Array.from(new Set(s.levels.map((lv) => lv.lot).filter(Boolean)));
    const label = lots.length ? `${s.testName} · LOT ${lots.join('/')}` : s.testName;
    return s.instrumentName ? `${label} · ${s.instrumentName}` : label;
  };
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
  const multiSeries: QcMultiLevelSeries[] = useMemo(
    () => levels.flatMap((l) => {
      const current = { level: l.level, lot: l.lot || '—', points: filterWestgardPoints(analysisByLevel[l.level]?.points || [], ljRange) };
      if (!prevOpen.has(`${testId}|${l.level}`)) return [current];
      return [current, ...previousLotBlocks.filter((b) => b.level === l.level).map((b) => ({
        level: l.level, lot: b.lotNo, label: `M${l.level}·cũ ${b.lotNo}`, points: filterWestgardPoints(b.analysis.points, ljRange),
      }))];
    }),
    [levels, analysisByLevel, prevOpen, previousLotBlocks, testId, ljRange],
  );
  // Đếm số đường chứ không đếm số mức — một xét nghiệm một mức đang
  // mở lô cũ cũng có 2 đường để so sánh.
  const showMultiChart = multiSeries.length >= 2;
  // Chuỗi CUSUM của từng mức đã được main tính ĐỘC LẬP. Cấu trúc này chỉ
  // ghép chúng vào một khung vẽ chung, không trộn dữ liệu giữa các mức.
  const missingTargets = levels.filter(l => !Number.isFinite(l.mean) || l.sd == null || !Number.isFinite(l.sd) || l.sd <= 0);
  const multiCusumSeries: QcMultiCusumSeries[] = useMemo(
    () => levels.flatMap(l => {
      const analysis = analysisByLevel[l.level];
      return analysis && analysis.points.some(point => Number.isFinite(point.z))
        ? [{ level: l.level, points: analysis.points, cusum: analysis.cusum }] : [];
    }),
    [levels, analysisByLevel],
  );
  // CUSUM là cấu hình CHUNG của cả xét nghiệm (`tests.cusum_on`), không theo
  // từng mức — mọi mức cùng trả về đúng 1 giá trị `cusumOn`.
  const cusumOn = !!analysisByLevel[levels[0]?.level]?.cusumOn;

  async function updateRules(write: () => Promise<void>) {
    if (savingRules || rulesPending || rulesError || !ruleSettingsEditable) return;
    setSavingRules(true);
    try { await write(); }
    catch (error) { await errorDialog(error instanceof Error ? error.message : 'Không lưu được cấu hình.'); }
    finally { setSavingRules(false); }
  }

  const fullDisplayBlocks = useMemo(() => displayedWestgardBlocks(levels, analysisByLevel, previousLotBlocks, isPrevOpen),
    [levels, analysisByLevel, previousLotBlocks, isPrevOpen]);
  const displayBlocks = useMemo(() => filterWestgardBlocks(fullDisplayBlocks, ljRange), [fullDisplayBlocks, ljRange]);
  const missingHistory = displayBlocks.some(block => isPrevOpen(block.level) && !block.previous);
  // Danh mục hoặc ngày chưa cập nhật được thì không xuất từ dữ liệu có thể đã cũ.
  const exportReady = !catalog.error && !clockError && analysisReady && !analysisLoading && !savingRules && !previous.loading && !previous.error
    && !missingHistory && !invalidWestgardRange(ljRange) && displayBlocks.some(block => block.analysis?.points.length);
  const rangeText = westgardRangeText(ljRange);

  const [exporting, setExporting] = useState(false);
  async function exportReport(format: 'xlsx' | 'pdf') {
    if (!exportReady || exporting) return;
    setExporting(true);
    try {
      const [identity] = await Promise.all([loadPrintIdentity('westgard'), document.fonts.ready]);
      const title = 'Phân tích Westgard';
      const label = currentSummary?.testName || '';
      const filename = `westgard-${label || 'xet-nghiem'}-${ljRange.from || 'dau-lo'}-${ljRange.to || 'cuoi-lo'}.${format}`;
      const note = `Khoảng hiển thị: ${rangeText}. Kết luận Westgard giữ theo toàn bộ chuỗi dữ liệu; Mean/SD đích giữ nguyên. Thống kê chỉ dùng các lần chạy được chấp nhận trong khoảng.`;
      // Cả hai định dạng dùng cùng biểu đồ, kể cả đường lô cũ khi đang đối chiếu.
      const chartPng = renderQcMultiChartPng(multiSeries);
      const chartNote = 'Các mức quy về Z-score trên cùng trục. Tròn: đạt · tam giác: cảnh báo · vuông: loại bỏ theo luật Westgard · hình rỗng: lần chạy bị loại, không vào thống kê.';
      if (format === 'xlsx') {
        const { buildWestgardWorkbook } = await import('../lib/westgard-workbook');
        const workbook = await buildWestgardWorkbook({ identity, title, label, note, chartPng, chartNote, blocks: displayBlocks });
        const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
        downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
        return;
      }

      const rows = westgardExportRows(displayBlocks, 'pdf');
      const body = rows.map(row => '<tr>' + row.map(cell => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('');
      const chart = chartPng ? `<figure class="lj"><img src="${chartPng}" alt="Biểu đồ Levey-Jennings tổng hợp">
        <figcaption>${escapeHtml(chartNote)}</figcaption></figure>` : '';
      const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(`${title} — ${label}`)}</title>
      <style>${LANDSCAPE_TABLE_CSS}
      p.note{margin:0 0 8px;color:var(--report-muted-text)}figure.lj{margin:0 0 10px;break-inside:avoid}figure.lj img{display:block;width:100%;height:auto}
      figure.lj figcaption{margin-top:4px;color:var(--report-muted-text);font-size:var(--report-size-note);text-align:center}${DOCUMENT_CSS}</style></head>
      <body>${documentHeader(identity, title, label, [])}<p class="note">${escapeHtml(note)}</p>
      ${chart}<table><thead><tr>${WESTGARD_EXPORT_HEADERS.map(header => '<th>' + escapeHtml(header) + '</th>').join('')}</tr></thead><tbody>${body}</tbody></table>${signatureBlock()}</body></html>`;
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
      <PageHeader title="Phân tích Westgard" subtitle="Đối chiếu luật theo mức QC, lô và lần chạy" />
      <LoadNotice state={loadError ? 'error' : 'loading'}
        what={clockIssue ? 'ngày làm việc' : 'danh mục nội kiểm'} error={loadError}
        onRetry={clockIssue ? () => void refreshDay() : catalog.retry} />
    </>;
  }

  // Khi chưa có bất kỳ xét nghiệm nào, không dựng một panel thiết lập toàn
  // ô disabled rồi thêm dòng nhắc mỏng bên dưới. Giữ cùng cấu trúc trạng
  // thái rỗng của trang Sigma để hai màn phân tích có một ngôn ngữ UI.
  if (!summaries.length && !archivedGroups.length) {
    return <>
      <PageHeader title="Phân tích Westgard" subtitle="Đối chiếu luật theo mức QC, lô và lần chạy" />
      <div className="panel"><EmptyState
        title="Chưa có xét nghiệm nào để phân tích Westgard"
        action={admin && <button className="btn teal" onClick={() => navigate('/manage', { state: { tab: 'tests' } })}>Mở Cấu hình chung</button>}
      >{admin ? 'Hãy thêm xét nghiệm trong Cấu hình chung để bắt đầu phân tích.' : 'Liên hệ quản trị viên để thêm xét nghiệm từ Cấu hình chung.'}</EmptyState></div>
    </>;
  }

  return (
    <div>
      <PageHeader title="Phân tích Westgard" subtitle={view === 'archived' ? 'Xem lại Westgard theo nhóm lô đã dừng/lưu trữ' : 'Đối chiếu luật theo mức QC, lô và lần chạy'} />
      <RefreshNotice error={catalog.error} what="danh mục nội kiểm" onRetry={catalog.retry} />
      <RefreshNotice error={clockError} what="ngày làm việc" onRetry={() => void refreshDay()} />

      <div className="panel wg-setup-panel has-popover">
        <h2 className="panel-title">Thiết lập phân tích</h2>
        {archivedGroups.length > 0 && (
          <div className="dayseg wg-archive-view-mode" role="group" aria-label="Phạm vi phân tích">
            <button type="button" className={view === 'current' ? 'on' : ''} aria-pressed={view === 'current'} onClick={() => setView('current')}>Xét nghiệm đang vận hành</button>
            <button type="button" className={view === 'archived' ? 'on' : ''} aria-pressed={view === 'archived'} onClick={() => setView('archived')}>Nhóm lô đã dừng/lưu trữ ({archivedGroups.length})</button>
          </div>
        )}

        {view === 'current' && (
          <>
            <div className="wg-test-picker wg-test-picker-current">
              <MachineFilter id="wgMachineSelect" {...machineFilter} />
              <TestPicker items={filteredSummaries} selectedId={testId} onSelect={selection.select} idOf={(s) => s.testId} labelOf={testPickerLabel}
                keywordsOf={(s) => s.levels.map((lv) => lv.lot).filter(Boolean).join(' ')}
                id="wgTestSelect" label="Chọn xét nghiệm" countId="wgTestCount" />
              {chartMode === 'lj' && (
                <div className="wg-export-actions">
                  <button className="btn teal" disabled={!exportReady || exporting || noOperationalLevels} title="Xuất báo cáo Westgard kèm biểu đồ và bảng điểm" onClick={() => exportReport('xlsx')}><SpreadsheetIcon />Xuất Excel</button>
                  <button className="btn teal" disabled={!exportReady || exporting || noOperationalLevels} title="In bảng điểm, lô, Mean/SD và bằng chứng đang xem" onClick={() => exportReport('pdf')}><PrintIcon />In PDF</button>
                </div>
              )}
            </div>

            {testId && (
              <>
                <div className="wg-rules">
                  <b>Cấu hình chung của luật</b>
                  <div className="flow-note">
                    {rulesPending && <span role="status">Đang tải cấu hình luật…</span>}
                    {rulesError && <span role="alert">{rulesError} <button className="btn ghost sm" onClick={reloadRules}>Thử lại</button></span>}
                    {ruleSettings.map((r) => (
                      <span className="wg-rule-item" key={r.id} title={r.custom ? 'Đã đặt riêng ở cấu hình chung' : `Mặc định cho xét nghiệm ${ruleLevelCount} mức`}>
                        <label><input type="checkbox" checked={r.on} disabled={!ruleSettingsEditable || savingRules} onChange={(e) => { const on = e.target.checked; void updateRules(() => saveRuleSetting(r.id, on)); }} /><span className="pill">{r.id}</span></label>
                      </span>
                    ))}
                    {!ruleSettingsEditable && <span className="hint-inline">{lanStation ? 'Chỉ đổi được trên máy chính.' : 'Chỉ quản trị viên đổi được.'}</span>}
                    {ruleSettingsEditable && <span className="wg-rule-reset"><button className="btn ghost sm restore compact" title="Khôi phục mặc định" aria-label="Khôi phục mặc định" disabled={savingRules || rulesPending || !!rulesError} onClick={() => updateRules(resetRuleSettings)}><RestoreIcon />Khôi phục</button></span>}
                  </div>
                </div>

                <details className="analysis-guide wg-guide">
                  <summary>Hướng dẫn nhanh luật Westgard</summary>
                  <div className="alert info">
                    <span>↩ đánh dấu điểm cũ góp phần làm luật vi phạm. Cảnh báo/loại chỉ gắn cho lần chạy phát hiện, không đổi kết luận của điểm cũ.</span>
                  </div>
                  <div className="chart-scroll">
                    <table>
                      <thead><tr><th>Luật</th><th>Điều kiện</th><th>Kết luận</th><th>Gợi ý xử lý</th></tr></thead>
                      <tbody>
                        {ruleSettings.map((r) => (
                          <tr key={r.id}><td>{r.id}</td><td>{r.desc}</td><td>{r.alert ? <span className="warn">Cảnh báo</span> : <span className="rej">Loại bỏ</span>}</td><td>{r.fix}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>

                <div className="wg-chart-control">
                  <span className="wg-chart-mode-label">Chế độ biểu đồ</span>
                  <div className="dayseg wg-chart-mode" role="group" aria-label="Chế độ biểu đồ">
                    <button type="button" className={chartMode === 'lj' ? 'on' : ''} aria-pressed={chartMode === 'lj'} onClick={() => setChartMode('lj')}>Levey-Jennings</button>
                    <button type="button" className={chartMode === 'cusum' ? 'on' : ''} aria-pressed={chartMode === 'cusum'} onClick={() => setChartMode('cusum')}>Xu hướng CUSUM</button>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {view === 'archived' && <ArchivedGroupPicker state={archived} />}
      </div>

      {view === 'current' && !testId && <div className="panel"><EmptyState>Chưa có xét nghiệm đang vận hành. Chọn nhóm lô đã dừng để xem lịch sử.</EmptyState></div>}

      {view === 'current' && testId && !analysisReady && <div className="panel"><EmptyState action={analysisError ? <button className="btn ghost sm" onClick={reloadAnalysis}>Thử lại</button> : undefined}>{analysisError || 'Đang tải phân tích…'}</EmptyState></div>}
      {viewingLj && previous.availabilityError && !previous.error && <div className="panel"><EmptyState
        action={<button className="btn ghost sm" onClick={refreshPrevious}>Thử lại</button>}
      >Không tải được danh sách lô cũ.</EmptyState></div>}
      {viewingLj && previous.error && <div className="panel"><EmptyState
        action={<button className="btn ghost sm" onClick={refreshPrevious}>Thử lại</button>}
      >Không tải được phân tích lô cũ.</EmptyState></div>}
      {view === 'current' && testId && analysisReady && noOperationalLevels && <div className="panel"><EmptyState
        title="Chưa có mức QC đang vận hành"
        action={admin && <button className="btn teal" onClick={() => navigate('/manage', { state: { tab: 'targets' } })}>Mở Cấu hình chung</button>}
      >Xét nghiệm này chưa có mức QC nào gắn với nhóm lô đang hoạt động, nên chưa có gì để phân tích.</EmptyState></div>}

      {/* CUSUM vẫn tính riêng từng mức (không quy đổi chung một trục như LJ)
          và chỉ hiện khi xét nghiệm đã bật CUSUM. */}
      {view === 'current' && testId && analysisReady && !noOperationalLevels && chartMode === 'cusum' && !cusumOn && (
        <div className="panel"><EmptyState
          title="Chưa bật CUSUM cho xét nghiệm này"
          // Cấu hình chung chỉ quản trị viên vào được — cùng cách trang Sigma, Báo cáo.
          action={admin && <button className="btn teal" onClick={() => navigate('/manage', { state: { tab: 'tests', editTestId: testId } })}>Mở cấu hình xét nghiệm</button>}
        >{admin ? 'Bật trong cấu hình xét nghiệm để xem biểu đồ xu hướng CUSUM.' : 'Liên hệ quản trị viên để bật CUSUM cho xét nghiệm này.'}</EmptyState></div>
      )}
      {view === 'current' && testId && analysisReady && chartMode === 'cusum' && cusumOn && levels.length >= 2 && (
        <div className="panel wg-multi-panel">
          <div className="wg-cusum-heading">
            <h2 className="panel-title">{cusumView === 'summary' ? 'Xu hướng CUSUM tổng hợp' : 'Xu hướng CUSUM theo từng mức'}</h2>
            <div className="dayseg wg-cusum-view-mode" role="group" aria-label="Cách xem biểu đồ CUSUM">
              <button type="button" className={cusumView === 'summary' ? 'on' : ''} aria-pressed={cusumView === 'summary'} onClick={() => setCusumView('summary')}>Tổng hợp</button>
              <button type="button" className={cusumView === 'levels' ? 'on' : ''} aria-pressed={cusumView === 'levels'} onClick={() => setCusumView('levels')}>Từng mức</button>
            </div>
          </div>
          {cusumView === 'summary' && <>
            <div className="hint wg-panel-intro">Mỗi mức tính CUSUM riêng theo Mean/SD của mức đó, hiển thị toàn bộ chuỗi. Dấu +/− trong chú giải chỉ nhánh CUSUM. Tam giác vàng báo vượt h, cần rà soát xu hướng. Tín hiệu này không tự loại điểm QC.</div>
            {missingTargets.length > 0 && <div className="alert warn wg-target-warning">
              Chưa tính được CUSUM vì thiếu Mean/SD hợp lệ ở mức {missingTargets.map(l => l.level).join(', ')}.
            </div>}
            {multiCusumSeries.length ? <div className="chart-scroll"><QcMultiCusumChart className="wgCusumMulti" series={multiCusumSeries} height={300} responsiveHeight /></div>
              : <EmptyState title="Chưa có điểm để tính CUSUM" />}
          </>}
        </div>
      )}
      {view === 'current' && testId && analysisReady && chartMode === 'cusum' && cusumOn && (levels.length < 2 || cusumView === 'levels') && levels.map((l) => {
        const analysis = analysisByLevel[l.level];
        const pointCount = analysis?.points.length || 0;
        return (
          <div className="panel wg-level-panel" key={l.level}>
            <h3><div className="wg-level-title"><span>Mức {l.level}</span><span className="wg-lot-name is-current">Lô {l.lot || '—'}</span></div></h3>
            {missingTargets.includes(l) ? <EmptyState title="Chưa tính được CUSUM">Mức {l.level} chưa có Mean/SD hợp lệ.</EmptyState> : !pointCount ? (
              <EmptyState title="Chưa có dữ liệu">LOT đang dùng chưa có điểm QC.</EmptyState>
            ) : (
              <>
                <div className="hint wg-panel-intro">CUSUM+ và CUSUM− cộng dồn độ lệch z-score. Tam giác vàng báo vượt vạch đỏ ±h, cần rà soát xu hướng. Tín hiệu này không tự loại điểm QC. Đường xám nét đứt là trung bình động 5 điểm.</div>
                <div className="chart-scroll"><QcChart className="cusumChart" mode="cusum" points={analysis?.points || []} cusum={analysis?.cusum} height={300} responsiveHeight /></div>
              </>
            )}
          </div>
        );
      })}

      {/* Biểu đồ dùng chung trục Z cho các mức và lô đang mở. Chỉ
          chiều cao/co giãn được đồng bộ với biểu đồ trang Nhập QC. */}
      {view === 'current' && testId && analysisReady && chartMode === 'lj' && levels.length > 0 && (
        <div className="panel wg-multi-panel">
          <div className="wg-lj-heading">
            <h2 className="panel-title">{showMultiChart ? 'Levey-Jennings tổng hợp' : 'Levey-Jennings'}</h2>
            <WestgardDateFilter today={today} range={ljRange} onChange={(range, preset) => setPeriod(preset ?? range)} />
          </div>
          <div className="hint wg-panel-intro">Khoảng xem dùng chung cho biểu đồ, bảng điểm và file xuất. Kết luận Westgard giữ theo toàn bộ chuỗi; Mean/SD đích giữ nguyên.</div>
          {multiSeries.some((series) => series.points.length) ? <>
            <div className="chart-scroll"><QcMultiChart className="wgLJMulti" series={multiSeries} height={300} responsiveHeight decimals={currentSummary?.decimalPlaces ?? 2} /></div>
            <QcChartLegend />
          </> : <EmptyState title={invalidWestgardRange(ljRange) ? 'Khoảng ngày chưa hợp lệ' : 'Không có điểm QC trong khoảng ngày đã chọn'}>
            {invalidWestgardRange(ljRange) ? 'Kiểm tra lại Từ ngày và Đến ngày.' : 'Mở rộng khoảng ngày để xem dữ liệu.'}
          </EmptyState>}
        </div>
      )}
      {view === 'current' && testId && analysisReady && chartMode === 'lj' && !invalidWestgardRange(ljRange) && levels.map((l) => {
        // Mở "Xem lô cũ" thì bảng của mức THAY hẳn sang lô đã chuyển tiếp
        // (Mean/SD, điểm và kết luận đều của lô đó). Chỉ lấy lô gần nhất;
        // các lô xa hơn vẫn nằm ở tab
        // "Nhóm lô đã dừng".
        const prevBlocks = prevBlocksFor(l.level);
        const open = isPrevOpen(l.level);
        const hasPrevious = previous.levels.includes(l.level) || prevBlocks.length > 0;
        const prevBlock = open ? prevBlocks[0] : undefined;
        const block = displayBlocks.find(item => item.level === l.level)!;
        const analysis = block.analysis;
        const noTarget = !prevBlock && missingTargets.includes(l);
        const pointCount = analysis?.points.length || 0;
        const fullPointCount = fullDisplayBlocks.find((item) => item.level === l.level)?.analysis?.points.length || 0;
        const meanText = statText(block.mean, currentSummary?.decimalPlaces);
        const sdText = statText(block.sd, currentSummary?.decimalPlaces);
        // Chỉ điểm main đã chấp nhận mới vào thống kê quan sát.
        const observed = observedStats((analysis?.points || []).filter((point) => point.accepted));
        return (
          <div className={`panel${prevBlock ? ' wg-level-panel wg-prev-lot' : ''}`} key={l.level}>
            <h3 className="table-title">
              <div className="wg-level-title"><span>Mức {l.level}</span><span className={`wg-lot-name${prevBlock ? '' : ' is-current'}`}>{prevBlock ? `Lô cũ ${prevBlock.lotNo}` : `Lô ${l.lot || '—'}`}</span></div>
              <div className="wg-level-meta">
                {prevBlock && <span className="tag none">Đã chuyển tiếp</span>}
                <span>Mean {meanText}</span><span>SD {sdText}</span><span>{pointCount} điểm</span>
                <span className="wg-observed-meta" title="Thống kê mô tả trên các lần chạy được chấp nhận trong khoảng xem; không tự thay Mean/SD đích. Mẫu dưới 20 điểm hoặc 10 ngày chỉ là tạm tính.">Thực tế trong khoảng (n={observed.n}{observed.n < 2 ? ', chưa đủ tính SD' : observed.provisional ? ', tạm tính' : ''}): Mean {statText(observed.mean, currentSummary?.decimalPlaces)} · SD {statText(observed.sd, currentSummary?.decimalPlaces)} · CV {observed.cv == null ? '—' : `${statText(observed.cv)}%`}</span>
                {open && previous.loading && <span role="status">Đang tải lô cũ…</span>}
                {(hasPrevious || open) && (
                  <button className="btn ghost sm wg-prev-toggle" aria-pressed={open} onClick={() => togglePrevLot(l.level)}>
                    {open ? 'Xem lô mới' : 'Xem lô cũ'}
                  </button>
                )}
              </div>
            </h3>
            {open && !prevBlock && !previous.loading ? <EmptyState>Không có phân tích lô cũ để hiển thị. Chọn Xem lô mới để trở về lô đang dùng.</EmptyState> : !pointCount && fullPointCount > 0 ? <EmptyState title="Không có điểm QC trong khoảng ngày đã chọn">Mở rộng khoảng ngày để xem dữ liệu của mức này.</EmptyState> : !pointCount ? (
              <EmptyState
                title="Chưa có dữ liệu"
                action={canEnterQc && !prevBlock && <button className="btn teal" onClick={() => navigate('/entry', { state: { testId, level: l.level } })}>Nhập QC</button>}
              >{prevBlock ? 'Lô cũ chưa có điểm QC.' : 'Lô đang dùng chưa có điểm QC.'}</EmptyState>
            ) : (
              <>
                {analysis?.evaluationNote && <div className="alert warn wg-target-warning">{analysis.evaluationNote}</div>}
                {noTarget && <div className="alert warn wg-target-warning"><b>Mức {l.level} chưa có Mean/SD hợp lệ</b> — điểm QC mức này không được đánh giá Westgard.</div>}
                <WestgardPointTable key={[testId, l.level, block.lot, ljRange.from, ljRange.to].join('|')} points={analysis?.points || []} decimals={currentSummary?.decimalPlaces ?? 2} label={`mức ${l.level}`} />
              </>
            )}
          </div>
        );
      })}

      {view === 'archived' && <ArchivedGroupResults state={archived} />}
    </div>
  );
}


