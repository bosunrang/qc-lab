// Phân tích Westgard theo xét nghiệm và từng mức QC, gồm cấu hình luật,
// hướng dẫn, biểu đồ Levey-Jennings/CUSUM và lịch sử nhóm lô. Tab nhóm lô đã
// dừng/lưu trữ và bảng điểm dùng chung nằm ở `pages/westgard/`.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useCatalog } from '../lib/useCatalog';
import { useManageStore } from '../store/manage-store';
import { useWestgardStore } from '../store/westgard-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { useAuthStore } from '../store/auth-store';
import { isAdmin } from '../lib/permissions';
import { QcChart, QcChartLegend, QcMultiChart, QcMultiCusumChart, renderQcMultiChartPng, type QcMultiLevelSeries, type QcMultiCusumSeries } from '../components/QcChart';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { exportTableXlsx, printHtmlToPdf } from '../lib/export';
import { DOCUMENT_CSS, documentHeader, loadPrintIdentity, signatureBlock } from '../lib/print-document';
import { errorDialog } from '../state/dialog-store';
import { DownloadIcon, PrintIcon, RestoreIcon } from '../components/BtnIcons';
import { observedStats } from '../../main/domain/observed-stats';
import { displayedWestgardBlocks, statText, westgardExportRows, WESTGARD_EXPORT_HEADERS, escapeHtml } from '../lib/westgard-view';
import { WestgardPointTable } from './westgard/shared';
import { useArchivedWestgard } from './westgard/useArchivedWestgard';
import { usePreviousWestgard } from './westgard/usePreviousWestgard';
import { ArchivedGroupPicker, ArchivedGroupResults } from './westgard/ArchivedGroupView';
import { TestPicker } from '../components/TestPicker';
import { useTestSelection } from '../lib/useTestSelection';
import { isLanStation } from '../lib/runtime';
import { lotNoOfLevel } from '../lib/lot-label';
import { isoLocalDate } from '../../main/domain/local-date';
import { filterWestgardBlocks, filterWestgardPoints, invalidWestgardRange, westgardDateRange, westgardRangeText } from '../lib/westgard-date-range';
import { WestgardDateFilter } from './westgard/WestgardDateFilter';

export function WestgardPage() {
  const { tests, instruments, lots, levelsByTestId, loadLevels, lotGroups } = useManageStore(useShallow((s) => ({
    tests: s.tests, instruments: s.instruments, lots: s.lots, levelsByTestId: s.levelsByTestId, lotGroups: s.lotGroups,
    loadLevels: s.loadLevels, })));
  const { summaries, ruleSettings, loadRuleSettings, saveRuleSetting, resetRuleSettings, analysisByLevel: loadedAnalysis, loadAnalysis, analysisTestId, analysisLoading, analysisError } = useWestgardStore(useShallow((s) => ({
    summaries: s.summaries, ruleSettings: s.ruleSettings, loadRuleSettings: s.loadRuleSettings,
    saveRuleSetting: s.saveRuleSetting, resetRuleSettings: s.resetRuleSettings, analysisByLevel: s.analysisByLevel, loadAnalysis: s.loadAnalysis,
    analysisTestId: s.analysisTestId, analysisLoading: s.analysisLoading, analysisError: s.analysisError,
  })));
  const role = useAuthStore((s) => s.user)?.role;
  const admin = isAdmin(role);
  // Bật/tắt luật ghi vào cấu hình CHUNG (`app_meta.westgardRules`): chỉ quản
  // trị viên, chỉ trên máy chính (main dùng `requireAdmin` và `lan: false`).
  // Người khác vẫn thấy trạng thái từng luật.
  const lanStation = isLanStation();
  const ruleSettingsEditable = admin && !lanStation;
  const [view, setView] = useState<'current' | 'archived'>('current');
  const selection = useTestSelection({ items: summaries, idOf: (s) => s.testId });
  const testId = selection.selectedId;
  const selectedTestRef = useRef(testId);
  selectedTestRef.current = testId;
  const [chartMode, setChartMode] = useState<'lj' | 'cusum'>('lj');
  const [ljRange, setLjRange] = useState(() => westgardDateRange(30, isoLocalDate()));
  // Công tắc "Xem lô cũ" theo từng mức; khoá `testId|level` để lựa chọn của xét nghiệm này
  // không dính sang xét nghiệm khác cùng số mức.
  const [prevOpen, setPrevOpen] = useState<ReadonlySet<string>>(new Set());
  // Khi có từ hai mức, CUSUM có thể xem chung để so sánh hoặc tách theo mức
  // để rà soát. Dù ở cách xem nào, chuỗi CUSUM luôn được tính độc lập ở main.
  const [cusumView, setCusumView] = useState<'summary' | 'levels'>('summary');

  useCatalog(['tests', 'instruments', 'lots', 'lotGroups', 'summaries']);
  const currentSummary = summaries.find((s) => s.testId === testId);
  // Ghi nhớ các mảng/đối tượng dẫn xuất: chúng là phụ thuộc của useMemo dựng
  // dữ liệu biểu đồ bên dưới. Tạo mới mỗi lần render thì biểu đồ bị dựng lại
  // ở mọi lần render (ESLint exhaustive-deps phát hiện).
  const levels = useMemo(() => (levelsByTestId[testId] || []).filter(level => currentSummary?.levels.some(active => active.level === level.level)), [levelsByTestId, testId, currentSummary]);
  const analysisByLevel = useMemo(() => (analysisTestId === testId ? loadedAnalysis : {}), [analysisTestId, testId, loadedAnalysis]);
  const levelNums = useMemo(() => levels.map((l) => l.level), [levels]);
  const analysisReady = analysisTestId === testId && !analysisLoading && !analysisError
    && levelsByTestId[testId] !== undefined && levelNums.every(level => !!analysisByLevel[level]);
  const viewingLj = view === 'current' && chartMode === 'lj';
  const isPrevOpen = (level: number) => prevOpen.has(`${testId}|${level}`);
  const previous = usePreviousWestgard(testId, viewingLj, viewingLj && analysisReady && levelNums.some(isPrevOpen));
  const { blocks: previousLotBlocks, refresh: refreshPrevious } = previous;
  // Panel cấu hình chung hiện mặc định theo số mức của xét nghiệm đang xem (WG-26).
  const ruleLevelCount = levelNums.length || 2;
  useEffect(() => {
    useWestgardStore.setState({ ruleLevelCount });
    void loadRuleSettings(ruleLevelCount);
  }, [ruleLevelCount, loadRuleSettings]);
  // Đã nạp danh sách mức (khác `undefined`) mà không còn mức nào vận hành.
  const noOperationalLevels = !!testId && levelsByTestId[testId] !== undefined && !levels.length;
  useEffect(() => { if (testId) loadLevels(testId); }, [testId, loadLevels]);
  useEffect(() => { loadAnalysis(testId, levelNums); }, [testId, levelNums.join(','), loadAnalysis]); // eslint-disable-line react-hooks/exhaustive-deps
  // Cấu hình dải hoặc đổi lô ở trang Cấu hình chung cũng làm thay z-score,
  // tập điểm đang vận hành và nhãn LOT. Không chỉ nghe `qc_points`: nếu không
  // thẻ này sẽ tiếp tục hiện phân tích cũ cho đến khi người dùng tự đổi trang.
  // Lọc theo xét nghiệm đang xem: điểm QC mới của xét nghiệm KHÁC không được
  // làm trang này nạp lại. Lời báo toàn cục (luật chung, lô, nhóm lô) không
  // kèm `testIds` nên vẫn lọt qua bộ lọc.
  useStoreInvalidation(['tests', 'test_levels', 'qc_points', 'qc_lots', 'lot_groups', 'nce_cuts', 'app_meta', 'qc_panels', 'qc_panel_tests', 'lot_transitions'], testId || undefined, () => {
    // Danh mục (xét nghiệm, lô, nhóm lô, tóm tắt) do `useCatalog` nạp lại.
    void loadRuleSettings();
    // Lọc theo cờ `operational` đúng như tập mức đang render: `listTestLevels()`
    // cố ý trả về đủ mọi mức (Bảng Mean/SD và Lịch sử cần mức đã dừng), nên
    // truyền thẳng danh sách thô vào đây là gọi `analyzeLevel` cho cả những
    // mức không bao giờ được vẽ, và nhét vào `analysisByLevel` các khoá không
    // ai đọc.
    if (testId) void loadLevels(testId).then(async () => {
      if (selectedTestRef.current !== testId) return;
      const operational = (useManageStore.getState().levelsByTestId[testId] || []).filter(level => level.operational !== 0);
      await loadAnalysis(testId, operational.map(level => level.level));
      if (selectedTestRef.current === testId) refreshPrevious();
    });
  });

  const archived = useArchivedWestgard({ active: view === 'archived', lotGroups, lots, tests, instruments });
  const { archivedGroups } = archived;
  /** Nhãn xét nghiệm trong ô chọn: LOT phân biệt dải QC, còn tên máy phân biệt
   * cùng một xét nghiệm được gán cho nhiều máy. */
  const testPickerLabel = (s: typeof summaries[number]) => {
    const lots = Array.from(new Set(s.levels.map((lv) => lv.lot).filter(Boolean)));
    const label = lots.length ? `${s.testName} · LOT ${lots.join('/')}` : s.testName;
    return s.instrumentName ? `${label} · ${s.instrumentName}` : label;
  };
  const lotLabelFor = useCallback((level: number) => lotNoOfLevel(levels, lots, level), [levels, lots]);
  const navigate = useNavigate();
  // Vẫn là MỘT biểu đồ tổng hợp hai mức: dữ liệu quy đổi về Z-score chung,
  // chỉ đồng bộ kích thước/co giãn với biểu đồ ở trang Nhập QC.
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
      const current = { level: l.level, lot: lotLabelFor(l.level), points: filterWestgardPoints(analysisByLevel[l.level]?.points || [], ljRange) };
      if (!prevOpen.has(`${testId}|${l.level}`)) return [current];
      return [current, ...previousLotBlocks.filter((b) => b.level === l.level).map((b) => ({
        level: l.level, lot: b.lotNo, label: `M${l.level}·cũ ${b.lotNo}`, points: filterWestgardPoints(b.analysis.points, ljRange),
      }))];
    }),
    [levels, lotLabelFor, analysisByLevel, prevOpen, previousLotBlocks, testId, ljRange],
  );
  // Đếm số đường chứ không đếm số mức — một xét nghiệm một mức đang
  // mở lô cũ cũng có 2 đường để so sánh.
  const showMultiChart = multiSeries.length >= 2;
  // Chuỗi CUSUM của từng mức đã được main tính ĐỘC LẬP. Cấu trúc này chỉ
  // ghép chúng vào một khung vẽ chung, không trộn dữ liệu giữa các mức.
  const multiCusumSeries: QcMultiCusumSeries[] = useMemo(
    () => levels.map((l) => ({ level: l.level, points: analysisByLevel[l.level]?.points || [], cusum: analysisByLevel[l.level]?.cusum || { cPos: [], cNeg: [], flags: [], k: 0.5, h: 4, ma: [] } })),
    [levels, analysisByLevel],
  );
  // CUSUM là cấu hình CHUNG của cả xét nghiệm (`tests.cusum_on`), không theo
  // từng mức — mọi mức cùng trả về đúng 1 giá trị `cusumOn`.
  const cusumOn = !!analysisByLevel[levels[0]?.level]?.cusumOn;

  /** Khôi phục đúng trạng thái mặc định của từng luật theo `WG_RULE_REGISTRY`.
   * Đây là cấu hình
   * CHUNG (toàn phòng xét nghiệm), không riêng xét nghiệm đang chọn. */
  async function resetRules() {
    try {
      await resetRuleSettings();
      if (selectedTestRef.current === testId) await loadAnalysis(testId, levelNums);
    } catch (error) { await errorDialog(error instanceof Error ? error.message : 'Không lưu được cấu hình.'); }
  }

  const fullDisplayBlocks = displayedWestgardBlocks(
    levels.map(level => ({ ...level, lot: lotLabelFor(level.level) })),
    analysisByLevel, previousLotBlocks, isPrevOpen,
  );
  const displayBlocks = filterWestgardBlocks(fullDisplayBlocks, ljRange);
  const exportReady = analysisReady && !previous.loading && !previous.error && !invalidWestgardRange(ljRange);
  const rangeText = westgardRangeText(ljRange);

  /** Excel và PDF lấy cùng lô, cùng điểm như bảng đang hiển thị. */
  async function exportXlsx() {
    if (!exportReady) return;
    const error = await exportTableXlsx('Westgard', WESTGARD_EXPORT_HEADERS, westgardExportRows(displayBlocks),
      `westgard-${currentSummary?.testName || 'xet-nghiem'}-${ljRange.from || 'dau-lo'}-${ljRange.to || 'cuoi-lo'}.xlsx`);
    if (error) await errorDialog(error);
  }
  async function printPdf() {
    if (!exportReady) return;
    const rows = westgardExportRows(displayBlocks);
    const body = rows.map(row => '<tr>' + row.map(cell => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('');
    const title = `Phân tích Westgard — ${currentSummary?.testName || ''}`;
    // Biểu đồ L-J tổng hợp đặt trên bảng, cùng các đường đang xem trên màn
    // hình (kể cả lô cũ khi bật "Xem lô cũ"). Chú giải hình điểm viết bằng
    // chữ vì chú giải trên màn hình là HTML, không nằm trong ảnh.
    const chartPng = multiSeries.some((s) => s.points.length) ? renderQcMultiChartPng(multiSeries) : null;
    const chart = chartPng ? `<figure class="lj"><img src="${chartPng}" alt="Biểu đồ Levey-Jennings tổng hợp">
      <figcaption>Các mức quy về Z-score trên cùng trục. Tròn: đạt · tam giác: cảnh báo · vuông: loại bỏ theo luật Westgard · hình rỗng: lần chạy bị loại, không vào thống kê.</figcaption></figure>` : '';
    const identity = await loadPrintIdentity('westgard');
    const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
      <style>@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{color:#183843;margin:0}
      table{border-collapse:collapse;width:100%}th,td{border:1px solid #c9d9d6;padding:4px 5px;text-align:center;vertical-align:middle;overflow-wrap:anywhere}
      thead{display:table-header-group}tr{break-inside:avoid}th{background:#e9f1f2;print-color-adjust:exact;-webkit-print-color-adjust:exact}
      p.note{margin:0 0 8px;color:#455f69}figure.lj{margin:0 0 10px;break-inside:avoid}figure.lj img{display:block;width:100%;height:auto}
      figure.lj figcaption{margin-top:4px;color:#455f69;font-size:var(--report-size-note);text-align:center}${DOCUMENT_CSS}</style></head>
      <body>${documentHeader(identity, 'Phân tích Westgard', currentSummary?.testName || '', [])}<p class="note">Khoảng hiển thị: ${escapeHtml(rangeText)}. Kết luận Westgard giữ theo toàn bộ chuỗi dữ liệu; Mean/SD đích giữ nguyên. Thống kê chỉ dùng các lần chạy được chấp nhận trong khoảng.</p>
      ${chart}<table><thead><tr>${WESTGARD_EXPORT_HEADERS.map(header => '<th>' + escapeHtml(header) + '</th>').join('')}</tr></thead><tbody>${body}</tbody></table>${signatureBlock()}</body></html>`;
    const error = await printHtmlToPdf(html, `westgard-${currentSummary?.testName || 'xet-nghiem'}-${ljRange.from || 'dau-lo'}-${ljRange.to || 'cuoi-lo'}.pdf`, { pageNumbers: true });
    if (error) await errorDialog(error);
  }

  async function onToggleRule(ruleId: string, on: boolean) {
    try {
      await saveRuleSetting(ruleId, on);
      if (selectedTestRef.current === testId) await loadAnalysis(testId, levelNums);
    } catch (error) { await errorDialog(error instanceof Error ? error.message : 'Không lưu được cấu hình.'); }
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
              <TestPicker items={summaries} selectedId={testId} onSelect={selection.select} idOf={(s) => s.testId} labelOf={testPickerLabel}
                keywordsOf={(s) => s.levels.map((lv) => lv.lot).filter(Boolean).join(' ')}
                id="wgTestSelect" label="Chọn xét nghiệm" countId="wgTestCount" />
              {chartMode === 'lj' && (
                  <div className="wg-export-actions">
                    <button className="btn teal" disabled={!exportReady || noOperationalLevels} title="Xuất bảng điểm, lô, Mean/SD và bằng chứng đang xem" onClick={exportXlsx}><DownloadIcon />Xuất Excel</button>
                    <button className="btn teal" disabled={!exportReady || noOperationalLevels} title="In bảng điểm, lô, Mean/SD và bằng chứng đang xem" onClick={printPdf}><PrintIcon />In PDF</button>
                  </div>
              )}
            </div>

            {testId && (
              <>
                <div className="wg-rules">
                  <b>Cấu hình chung của luật</b>
                  <div className="flow-note">
                    {ruleSettings.map((r) => (
                      <span className="wg-rule-item" key={r.id} title={r.custom ? 'Đã đặt riêng ở cấu hình chung' : `Mặc định cho xét nghiệm ${ruleLevelCount} mức`}>
                        <label><input type="checkbox" checked={r.on} disabled={!ruleSettingsEditable} onChange={(e) => onToggleRule(r.id, e.target.checked)} /><span className="pill">{r.id}</span></label>
                      </span>
                    ))}
                    {!ruleSettingsEditable && <span className="hint-inline">{lanStation ? 'Chỉ đổi được trên máy chính.' : 'Chỉ quản trị viên đổi được.'}</span>}
                    {ruleSettingsEditable && <span className="wg-rule-reset"><button className="btn ghost sm restore compact" title="Khôi phục mặc định" aria-label="Khôi phục mặc định" onClick={resetRules}><RestoreIcon />Khôi phục</button></span>}
                  </div>
                </div>

                <details className="wg-guide">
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

      {view === 'current' && !testId && <div className="panel"><EmptyState>Chọn 1 xét nghiệm ở panel phía trên.</EmptyState></div>}

      {view === 'current' && testId && !analysisReady && <div className="panel"><EmptyState action={analysisError ? <button className="btn ghost sm" onClick={() => loadAnalysis(testId, levelNums)}>Thử lại</button> : undefined}>{analysisError || 'Đang tải phân tích…'}</EmptyState></div>}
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
      {view === 'current' && testId && analysisReady && chartMode === 'cusum' && !cusumOn && (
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
            <div className="hint wg-panel-intro">Mỗi mức tính CUSUM riêng theo Mean/SD của mức đó, hiển thị toàn bộ chuỗi. Dấu +/− trong chú giải chỉ nhánh CUSUM.</div>
            <div className="chart-scroll"><QcMultiCusumChart className="wgCusumMulti" series={multiCusumSeries} height={300} responsiveHeight /></div>
          </>}
        </div>
      )}
      {view === 'current' && testId && analysisReady && chartMode === 'cusum' && cusumOn && (levels.length < 2 || cusumView === 'levels') && levels.map((l) => {
        const analysis = analysisByLevel[l.level];
        const pointCount = analysis?.points.length || 0;
        return (
          <div className="panel wg-level-panel" key={l.level}>
            <h3><div className="wg-level-title"><span>Mức {l.level}</span><span className="wg-lot-name is-current">Lô {lotLabelFor(l.level)}</span></div></h3>
            {!pointCount ? (
              <EmptyState title="Chưa có dữ liệu">LOT đang dùng chưa có điểm QC.</EmptyState>
            ) : (
              <>
                <div className="hint wg-panel-intro">CUSUM+ và CUSUM− cộng dồn độ lệch z-score; vượt vạch đỏ ±h là dấu hiệu trôi hoặc dịch chuyển kéo dài. Đường xám nét đứt là trung bình động 5 điểm.</div>
                <div className="chart-scroll"><QcChart className="cusumChart" mode="cusum" points={analysis?.points || []} cusum={analysis?.cusum} height={300} responsiveHeight /></div>
              </>
            )}
          </div>
        );
      })}

      {/* Một biểu đồ tổng hợp hai mức — giữ nguyên nghiệp vụ Westgard. Chỉ
          chiều cao/co giãn được đồng bộ với biểu đồ trang Nhập QC. */}
      {view === 'current' && testId && analysisReady && chartMode === 'lj' && levels.length > 0 && (
        <div className="panel wg-multi-panel">
          <div className="wg-lj-heading">
            <h2 className="panel-title">{showMultiChart ? 'Levey-Jennings tổng hợp' : 'Levey-Jennings'}</h2>
            <WestgardDateFilter range={ljRange} onChange={setLjRange} />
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
      {view === 'current' && testId && chartMode === 'lj' && levels.map((l) => {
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
        const noTarget = !prevBlock && (l.mean == null || l.sd == null);
        const pointCount = analysis?.points.length || 0;
        const fullPointCount = fullDisplayBlocks.find((item) => item.level === l.level)?.analysis?.points.length || 0;
        const meanText = statText(block.mean, currentSummary?.decimalPlaces);
        const sdText = statText(block.sd, currentSummary?.decimalPlaces);
        // Chỉ điểm main đã chấp nhận mới vào thống kê quan sát.
        const observed = observedStats((analysis?.points || []).filter((point) => point.accepted));
        return (
          <div className={`panel${prevBlock ? ' wg-level-panel wg-prev-lot' : ''}`} key={l.level}>
            <h3>
              <div className="wg-level-title"><span>Mức {l.level}</span><span className={`wg-lot-name${prevBlock ? '' : ' is-current'}`}>{prevBlock ? `Lô cũ ${prevBlock.lotNo}` : `Lô ${lotLabelFor(l.level)}`}</span></div>
              <div className="wg-level-meta">
                {prevBlock && <span className="tag rej">Đã chuyển tiếp</span>}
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
            {!pointCount && fullPointCount > 0 ? <EmptyState title="Không có điểm QC trong khoảng ngày đã chọn">Mở rộng khoảng ngày để xem dữ liệu của mức này.</EmptyState> : !pointCount ? (
              <EmptyState
                title="Chưa có dữ liệu"
                action={<button className="btn teal" onClick={() => navigate('/entry', { state: { testId } })}>Nhập QC</button>}
              >LOT đang dùng chưa có điểm QC. Bạn có thể {hasPrevious ? 'chọn LOT cũ hoặc nhập điểm mới' : 'nhập điểm mới'}.</EmptyState>
            ) : (
              <>
                {analysis?.evaluationNote && <div className="alert warn wg-target-warning">{analysis.evaluationNote}</div>}
                {noTarget && <div className="alert warn wg-target-warning"><b>Mức {l.level} chưa có Mean/SD hợp lệ</b> — điểm QC mức này không được đánh giá Westgard.</div>}
                <WestgardPointTable points={analysis?.points || []} decimals={currentSummary?.decimalPlaces ?? 2} label={`mức ${l.level}`} />
              </>
            )}
          </div>
        );
      })}

      {view === 'archived' && <ArchivedGroupResults state={archived} />}
    </div>
  );
}


