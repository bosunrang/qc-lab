// Điều phối xét nghiệm, nguồn TEa và các thao tác theo kỳ của Six Sigma.
// Bảng, hộp thoại, lựa chọn kỳ và hàng đợi lưu nằm trong pages/sigma/.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useCatalog } from '../lib/useCatalog';
import { useNavigate } from 'react-router-dom';
import { useManageStore } from '../store/manage-store';
import { useSigmaStore, type SigmaSaveInput } from '../store/sigma-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { useAuthStore } from '../store/auth-store';
import { canWrite } from '../lib/permissions';
import { hasUserCapability } from '../../main/domain/capabilities';
import { ChevronDownIcon, InfoIcon } from '../components/BtnIcons';
import { useCanManage } from '../components/HostOnly';
import { PageHeader } from '../components/PageHeader';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { EmptyState } from '../components/EmptyState';
import { TestPicker } from '../components/TestPicker';
import { MachineFilter, useMachineFilter } from '../components/MachineFilter';
import { useTestSelection } from '../lib/useTestSelection';
import { printHtmlToPdf } from '../lib/export';
import { sigmaFilenames } from '../lib/report-filenames';
import { exportSigmaReportXlsx } from '../lib/sigma-summary-export';
import { buildSigmaComparisonPrintHtml, buildSigmaPeriodPrintHtml } from '../lib/sigma-print-report';
import { loadPrintIdentity } from '../lib/print-document';
import { confirmDialog, errorDialog } from '../state/dialog-store';
import type { SigmaCohortView, SigmaPeriodView, Test } from '../../shared/qc-api';
import { resolveSigmaTea, sigmaOperationalTeaSource, sigmaLabLevelTeas, teaCriterionText, type SigmaTeaSource } from '../lib/sigma-tea';
import { governingSigmaLevel, teaText } from '../lib/sigma-workflow';
import { AddSigmaPeriodModal } from './sigma/AddSigmaPeriodModal';
import { SigmaPeriodTable } from './sigma/SigmaPeriodTable';
import { createPercentCommit, levelPayload, levelsForCohorts, levelsPayloadFrom } from './sigma/sigma-period-changes';
import { useSigmaPeriodActions, type PeriodLevel } from './sigma/useSigmaPeriodActions';
import { SigmaPeriodHeader, useSigmaHistory } from './sigma/SigmaPeriodHeader';
import { SigmaTeaFields, type TeaConfigPatch } from './sigma/SigmaTeaFields';
import { BiasModal } from './sigma/BiasModal';
import { CohortModal } from './sigma/CohortModal';
import { MuModal } from './sigma/MuModal';
import { SigmaChartsPanel, SigmaMuPanel, SigmaQcDesignPanel, SigmaStatusPanel } from './sigma/SigmaPanels';
import { ImprovementCard } from './sigma/ImprovementCard';
import { TEA_SOURCES, isKnownTeaSource, vnPeriod } from './sigma/shared';

const STALE_MESSAGE = 'Chưa cập nhật được dữ liệu mới nhất. Vui lòng bấm Thử lại rồi lưu.';

export function SigmaPage() {
  const { tests: catalogTests, teaRefs, loadTests, instruments } = useManageStore(useShallow((s) => ({
    tests: s.tests, teaRefs: s.teaRefs, loadTests: s.loadTests, instruments: s.instruments,
  })));
  const { testId: loadedTestId, levels, periods, ready, error: loadError, loadPeriods, loadCohorts,
    savePeriod, removePeriod, saveTeaConfig: saveTeaConfigStore } = useSigmaStore(useShallow((s) => ({
      testId: s.testId, levels: s.levels, periods: s.periods, ready: s.ready, error: s.error,
      loadPeriods: s.loadPeriods, loadCohorts: s.loadCohorts, savePeriod: s.savePeriod,
      removePeriod: s.removePeriod, saveTeaConfig: s.saveTeaConfig,
    })));
  // Vai trò chỉ-xem: vẫn đọc được bảng kỳ/Sigma/MU, không sửa được (main
  // chặn bằng requireWrite ở sigma-handlers.savePeriod).
  const currentUser = useAuthStore((s) => s.user);
  const writable = canWrite(currentUser?.role);
  // Nguồn và giá trị TEa là tiêu chí chất lượng: main chặn bằng `qc.config`
  // ở `sigma-handlers.saveTeaConfig`, nên KTV không có quyền này chỉ xem.
  const teaEditable = hasUserCapability(currentUser, 'qc.config');
  const { machineFilter, filtered: tests, instrumentName } = useMachineFilter(instruments, catalogTests);
  const sigmaTestOption = useCallback((item: Test) => ({
    value: item.id, label: item.name,
    keywords: [instrumentName, item.unit, item.section].filter(Boolean).join(' '),
  }), [instrumentName]);
  const { selectedId: testId, select: setTestId } = useTestSelection({ machineId: machineFilter.value, items: tests, idOf: item => item.id });
  const currentTest = useRef(testId);
  currentTest.current = testId;
  const history = useSigmaHistory(testId, periods);
  const displayPeriod = history.selected;
  const { beginEdit, afterEdit, afterViewing, afterAllEdits, afterLevelEdit, isDisplayed } = useSigmaPeriodActions(testId, displayPeriod,
    () => void errorDialog(STALE_MESSAGE));
  const [biasModal, setBiasModal] = useState<PeriodLevel | null>(null);
  const [muModal, setMuModal] = useState<PeriodLevel | null>(null);
  const [cohortModal, setCohortModal] = useState<{ period: SigmaPeriodView; cohorts: SigmaCohortView[] } | null>(null);
  const [addPeriodOpen, setAddPeriodOpen] = useState(false);
  const [teaSaving, setTeaSaving] = useState(false);
  const [teaReset, setTeaReset] = useState(0);
  // Không giữ hộp thoại của xét nghiệm trước khi đổi máy hoặc xét nghiệm.
  useEffect(() => {
    setBiasModal(null); setMuModal(null); setCohortModal(null); setAddPeriodOpen(false);
  }, [testId]);
  const navigate = useNavigate();

  const catalog = useCatalog(['tests', 'teaRefs', 'instruments']);
  useEffect(() => { void loadPeriods(testId); }, [testId, loadPeriods]);
  useStoreInvalidation([
    'sigma_data', 'qc_points', 'eqa_rounds', 'eqa_results', 'nce_records', 'nce_runs', 'nce_cuts', 'app_meta', 'rule_config_history',
    'tests', 'tea_refs', 'test_levels', 'qc_lots', 'lot_groups', 'lot_transitions', 'qc_panels', 'qc_panel_tests',
  ], testId || undefined, () => { if (testId) void loadPeriods(testId); });

  /** Tải lại ngầm bị lỗi: vẫn xem và giữ phần nhập dở, nhưng không lưu hay
   * xuất từ TEa, mức QC hoặc kỳ có thể đã cũ. */
  const stale = !!catalog.error || !!loadError;
  const staleView = { ok: false as const, error: { code: 'stale-sigma-view', message: STALE_MESSAGE } };

  const test = tests.find((t) => t.id === testId);
  // Cả hai màn hình đọc cùng nguồn đã lưu; không giữ lựa chọn so sánh riêng.
  const savedTeaSource = useMemo(() => test ? sigmaOperationalTeaSource(test, teaRefs) : '', [test, teaRefs]);
  const teaSource = savedTeaSource || 'lab';
  const sourceTargetMean = levels.find((level) => Number.isFinite(level.mean) && level.mean !== 0)?.mean;
  const teaResolution = useMemo(
    () => test ? resolveSigmaTea(test, teaRefs, teaSource, sourceTargetMean) : null,
    [test, teaRefs, teaSource, sourceTargetMean],
  );
  const canManage = useCanManage();
  // Chỉ xét hồ sơ TEa PXN khớp ĐÚNG xét nghiệm đang xem, không phải cả bảng.
  const labTeaByLevel = useMemo(() => test ? sigmaLabLevelTeas(test, teaRefs) : [], [test, teaRefs]);
  const teaSourceValueText = (source: string): string => {
    if (!test) return 'Chưa có';
    const resolution = source === teaSource && teaResolution
      ? teaResolution : resolveSigmaTea(test, teaRefs, source as SigmaTeaSource, sourceTargetMean);
    const text = teaCriterionText(resolution);
    if (source === 'lab' && labTeaByLevel.length) {
      return `theo mức QC (${labTeaByLevel.map((item) => `M${item.level} ${item.tea.toFixed(2)}%`).join(' · ')}; mức khác: ${text})`;
    }
    return /^chưa /i.test(text) ? 'Chưa có' : text;
  };
  const configuredTea = teaResolution?.value ?? null;
  const targetMeanForLevel = (levelNumber: number) => levels.find((level) => level.level === levelNumber)?.mean ?? null;
  const teaForLevel = (levelNumber: number) => {
    return test ? resolveSigmaTea(test, teaRefs, teaSource, targetMeanForLevel(levelNumber), levelNumber).value : null;
  };

  async function saveTeaConfig(patch: TeaConfigPatch, version = test?.tea_version) {
    if (!test || teaSaving) return;
    if (stale) { setTeaReset(n => n + 1); await errorDialog(staleView.error.message); return; }
    setTeaSaving(true);
    try {
      const nextSource = patch.source ?? teaSource;
      const resolved = resolveSigmaTea(test, teaRefs, nextSource, sourceTargetMean);
      const result = await saveTeaConfigStore({
        testId: test.id, source: patch.source, expectedVersion: version ?? '',
        // EFLM do người dùng nhập; catalog/hồ sơ Lab không được tái dùng số
        // TEa của nguồn khác khi đổi nguồn.
        tea: patch.tea === undefined ? (nextSource === 'eflm' ? undefined : (resolved.value ?? 0)) : (patch.tea === '' ? 0 : Number(patch.tea)),
        // Main giữ các trường không có trong bản vá, kể cả khi máy khác vừa sửa.
        eflmAnalyte: patch.eflmAnalyte, eflmAps: patch.eflmAps,
        eflmLookupDate: patch.eflmLookupDate, eflmRef: patch.eflmRef,
      });
      if (!result.ok) {
        setTeaReset(n => n + 1);
        if (result.error.code === 'stale') await loadTests();
        await errorDialog(result.error.message);
        return;
      }
      await loadTests();
    } catch {
      setTeaReset(n => n + 1);
      catalog.retry();
      await errorDialog('Chưa xác nhận được cấu hình TEa. Vui lòng kiểm tra lại dữ liệu sau khi tải lại.');
    } finally { setTeaSaving(false); }
  }

  // Chỉ mức thuộc thiết kế QC ĐANG VẬN HÀNH mới được tạo dòng trong kỳ Sigma:
  // số dòng đó là đầu vào chọn bảng Westgard Sigma Rules (2 mức hay 3 mức),
  // nên phải cùng một định nghĩa "mức đang chạy" với Nhập QC và Westgard.
  const operationalLevels = levels.filter((l) => l.operational !== 0).map((l) => l.level).sort((a, b) => a - b);
  const hasSingleOperationalLevel = operationalLevels.length === 1;
  // Thiết kế QC chung phải lấy mức IQC hợp lệ có Sigma thấp nhất: đó là mức
  // chi phối nguy cơ. Không lấy CV nhập tay hay cohort chưa đủ 30 điểm.
  const governingLevel = governingSigmaLevel(displayPeriod, operationalLevels);

  function saveOwnedPeriod(period: SigmaPeriodView, levels: SigmaSaveInput['levels'],
    sharedEqaRounds?: SigmaSaveInput['sharedEqaRounds'], eqaWindowMonths?: number) {
    if (stale) return Promise.resolve(staleView);
    const view = useSigmaStore.getState();
    if (period.testId !== currentTest.current || view.loading || view.error) {
      return Promise.resolve({ ok: false as const, error: {
        code: 'stale-sigma-view', message: 'Xét nghiệm hoặc dữ liệu đang xem đã thay đổi. Vui lòng tải lại kỳ trước khi lưu.',
      } });
    }
    // Nếu mã nguồn TEa đã lưu không còn hợp lệ, dùng nguồn cấu hình hiện hành
    // để tiếp tục sửa kỳ. Snapshot TEa hợp lệ của kỳ vẫn được giữ nguyên.
    const saved = period.savedTea ?? { tea: period.tea, source: period.teaSource };
    const periodSource = isKnownTeaSource(saved.source) ? saved.source : teaSource;
    return savePeriod({ testId: period.testId, period: period.period, expectedRevision: period.revision,
      tea: saved.tea ?? undefined, teaSource: periodSource, levels, sharedEqaRounds, eqaWindowMonths });
  }

  function periodTeaText(period: SigmaPeriodView): string {
    const tea = teaText(period);
    return typeof tea === 'number' ? tea.toFixed(2) + '%' : tea.charAt(0).toLowerCase() + tea.slice(1);
  }

  async function removePeriodRow(period: SigmaPeriodView) {
    if (!(await confirmDialog(`Xoá kỳ ${vnPeriod(period.period)}? Số liệu CV/Bias của kỳ này sẽ mất.`, { title: 'Xoá kỳ Six Sigma', intent: 'delete', danger: true, confirmLabel: 'Xoá kỳ' }))) return;
    const result = await removePeriod(period);
    if (!result.ok) await errorDialog(result.error.message);
  }

  async function exportPeriod(period: SigmaPeriodView) {
    if (!test) return;
    const error = await exportSigmaReportXlsx({ test, instrumentName, periods: [period], mode: 'period' });
    if (error) await errorDialog(error, { title: 'Không xuất được báo cáo kỳ' });
  }
  async function exportAllPeriods(periods: SigmaPeriodView[]) {
    if (!test) return;
    const error = await exportSigmaReportXlsx({ test, instrumentName, periods, mode: 'comparison' });
    if (error) await errorDialog(error, { title: 'Không xuất được báo cáo các kỳ' });
  }

  async function printPeriod(period: SigmaPeriodView) {
    if (!test) return;
    // Đọc ngay trước lúc mở hộp in để tên bệnh viện/khoa luôn là hồ sơ đã
    // đồng bộ hiện hành, kể cả khi Cài đặt vừa được chỉnh ở cửa sổ khác.
    const identity = await loadPrintIdentity('sigma');
    const error = await printHtmlToPdf(buildSigmaPeriodPrintHtml({
      ...identity,
      title: `Báo cáo Six Sigma — Kỳ ${vnPeriod(period.period)}`,
      testName: test.name,
      unit: test.unit,
      instrumentName,
      // In đúng nguồn và các kết quả đang xem, đã tính ở main process.
      teaSource: TEA_SOURCES.find((source) => source.value === (period.teaSource || teaSource))?.label || period.teaSource || teaSource,
      teaCriterion: teaSourceValueText(period.teaSource || teaSource),
      period,
    }), sigmaFilenames(test.name, [period], 'period', instrumentName).pdf, { pageNumbers: true });
    if (error) await errorDialog(error);
  }
  async function printAllPeriods(periods: SigmaPeriodView[]) {
    if (!test) return;
    const identity = await loadPrintIdentity('sigma');
    const error = await printHtmlToPdf(buildSigmaComparisonPrintHtml({
      ...identity,
      title: 'Báo cáo tổng hợp theo dõi Six Sigma — so sánh các kỳ',
      testName: test.name,
      unit: test.unit,
      instrumentName,
      periods,
    }), sigmaFilenames(test.name, periods, 'comparison', instrumentName).pdf, { pageNumbers: true });
    if (error) await errorDialog(error);
  }

  const commitPercent = createPercentCommit(saveOwnedPeriod, confirmDialog, errorDialog);

  /** Kỳ mới chụp cấu hình đang hiệu lực tại thời điểm tạo. Người dùng có thể
   * chọn trực tiếp một kỳ trước đó, thay vì phải thêm kỳ hiện tại rồi đổi tên
   * bản ghi. Hành vi lưu/snapshot vẫn đi qua cùng IPC transaction như trước. */
  async function addPeriod(period: string) {
    if (stale) return staleView;
    if (periods.some((item) => item.period === period)) {
      return { ok: false as const, error: { code: 'duplicate-period', message: `Đã có kỳ Sigma ${period}. Hãy cập nhật kỳ hiện có.` } };
    }
    // Giới hạn CLIA tuyệt đối cho mỗi nồng độ một TEa%, nên không có số chung
    // của kỳ để mức chưa khai Mean mượn.
    const sharedTea = teaResolution?.criterionDetail?.absoluteUsable ? undefined : configuredTea ?? undefined;
    return savePeriod({ testId, period, tea: sharedTea, teaSource, createOnly: true,
      levels: operationalLevels.map((level) => ({ level, tea: teaForLevel(level) ?? undefined, targetMean: targetMeanForLevel(level) ?? undefined })),
    });
  }


  const header = <>
    <PageHeader title="Six Sigma & Sai số" />
    {catalog.state === 'ready' && <RefreshNotice error={catalog.error} what="danh mục Six Sigma" onRetry={catalog.retry} />}
    {ready && loadedTestId === testId && <RefreshNotice error={loadError} what="dữ liệu Sigma và mức QC" onRetry={() => loadPeriods(testId)} />}
  </>;
  if (catalog.state !== 'ready') {
    return <>{header}<LoadNotice state={catalog.state} error={catalog.error} what="danh mục Six Sigma" onRetry={catalog.retry} /></>;
  }
  if (!tests.length) {
    return <>{header}
      <div className="panel"><EmptyState
        title="Chưa có xét nghiệm nào để đánh giá Six Sigma"
        action={canManage && <button className="btn teal" onClick={() => navigate('/manage', { state: { tab: 'tests' } })}>Mở Cấu hình chung</button>}
      >{canManage ? 'Hãy thêm xét nghiệm trong Cấu hình chung để bắt đầu đánh giá.' : 'Liên hệ quản trị viên để thêm xét nghiệm từ Cấu hình chung.'}</EmptyState></div>
    </>;
  }

  if (!test || loadedTestId !== testId || !ready) {
    return <>{header}<LoadNotice state={loadedTestId === testId && loadError ? 'error' : 'loading'}
      error={loadError} what="dữ liệu Sigma và mức QC" onRetry={() => loadPeriods(testId)} /></>;
  }
  const noLevels = !operationalLevels.length && !periods.length;
  const pickerId = noLevels ? 'sgTestSelectNoLevel' : 'sgTestSelect';
  const testPicker = (
    <div className="sg-control-row">
      <MachineFilter id="sgMachineSelect" {...machineFilter} />
      <TestPicker items={tests} selectedId={testId} onSelect={setTestId} optionOf={sigmaTestOption}
        id={pickerId} label="Chọn xét nghiệm" title={test.name} countId="sgTestCount" />
      <div className="field sg-unit-field"><label htmlFor="sg-unit">Đơn vị</label><input id="sg-unit" value={test.unit} aria-label="Đơn vị" readOnly /></div>
    </div>
  );
  if (noLevels) {
    return <>{header}
      <div className="panel sg-no-level-panel has-popover">
        {testPicker}
        <div className="alert warn sg-no-level-alert">Xét nghiệm này chưa có mức QC hoặc dữ liệu IQC lịch sử để tính Sigma. Hãy kiểm tra Panel QC, nhóm lô QC, Mean/SD và dữ liệu QC trong Cấu hình chung.
          {canManage && <button className="btn teal sm" onClick={() => navigate('/manage', { state: { tab: 'targets' } })}>Cấu hình Mean/SD</button>}
        </div>
      </div>
    </>;
  }

  const openAddPeriod = writable && operationalLevels.length > 0 ? () => setAddPeriodOpen(true) : undefined;

  async function openCohorts(period: SigmaPeriodView) {
    try {
      const cohorts = await loadCohorts(period.testId, period.period, period.levels.map((level) => level.level));
      if (isDisplayed(period)) setCohortModal({ period, cohorts });
    } catch {
      if (isDisplayed(period)) await errorDialog('Không tải được dữ liệu IQC theo lô. Vui lòng thử lại.');
    }
  }

  return (
    <div>
      {header}
      <div className="sg-top-grid">
        <div className="panel has-popover">
          <div className="sg-setup-heading">
            <h2 className="panel-title">Thiết lập phân tích</h2>
          </div>
          {testPicker}
          <SigmaTeaFields key={test.id + ':' + teaReset} test={test} source={teaSource}
            valueText={teaSourceValueText(teaSource)} writable={writable} editable={teaEditable}
            saving={teaSaving} onSave={saveTeaConfig} />
          <details className="sg-tea-guide">
            <summary><InfoIcon />Hướng dẫn đọc kết quả Sigma<ChevronDownIcon /></summary>
            <div className="sg-sigma-note-list">
              <p>Kết quả, biểu đồ và báo cáo được tính theo nguồn TEa vận hành đang chọn, dùng CV/Bias của từng kỳ.</p>
              <ul>
                <li>Mỗi mức dùng <b>CV từ IQC</b> và <b>Bias từ EQA/EQC</b>.</li>
                <li>Nhiều vòng EQA được tổng hợp bằng <b>trung bình có dấu</b> (sai số hệ thống); RMS chỉ dùng cho ngân sách MU. Bias lấy được từ kết quả ngoại kiểm đã nhập; dữ liệu IQC không được dùng để tính Bias.</li>
                <li>Quy tắc thận trọng: &lt;20 điểm chỉ hiển thị ước tính, 20–29 điểm là tạm thời, ≥30 điểm mới dùng để gợi ý QC.</li>
                <li>DPMO/Yield chỉ là quy đổi tham khảo với dịch 1,5σ.</li>
              </ul>
            </div>
          </details>
        </div>
        <SigmaStatusPanel writable={writable} filteredEmpty={periods.length > 0 && !displayPeriod} period={displayPeriod} testName={test?.name || ''} teaText={displayPeriod ? periodTeaText(displayPeriod) : '—'} />
      </div>
      {displayPeriod && <ImprovementCard levels={displayPeriod.levels} />}

      <div className="panel">
        <SigmaPeriodHeader history={history} stale={stale}
          onFilter={change => void afterViewing(() => history.filterBy(change))}
          onAdd={openAddPeriod && (() => void afterViewing(openAddPeriod))}
          onRemove={canManage ? () => afterEdit(removePeriodRow) : undefined}
          onPrint={() => afterEdit(printPeriod)} onExport={() => afterEdit(exportPeriod)}
          onPrintAll={() => afterAllEdits(printAllPeriods)} onExportAll={() => afterAllEdits(exportAllPeriods)} />
        {operationalLevels.length === 0 && (
          <div className="alert warn sg-historical-level-note">
            Chỉ còn dữ liệu Sigma lịch sử; xét nghiệm hiện không có mức QC đang vận hành. Không thể tạo kỳ mới để tránh sinh mức QC giả.
            {canManage && <button className="btn teal sm" onClick={() => navigate('/manage', { state: { tab: 'targets' } })}>Cấu hình Mean/SD</button>}
          </div>
        )}
        {displayPeriod ? <SigmaPeriodTable periods={history.visible} selected={displayPeriod} writable={writable} unit={test.unit}
          beginEdit={beginEdit} onCommit={commitPercent}
          onSelect={id => void afterViewing(() => history.select(id))}
          onCohorts={() => void afterEdit(openCohorts)}
          onBias={number => void afterLevelEdit(number, setBiasModal)} />
          : periods.length > 0 ? <EmptyState size="compact" title="Không có kỳ phù hợp"
            action={<button className="btn ghost sm" onClick={history.clear}>Xoá bộ lọc</button>}>
            Chọn tháng hoặc năm khác để xem số liệu.
          </EmptyState> : <EmptyState
            title="Chưa có kỳ đánh giá"
            action={openAddPeriod && <button className="btn teal" onClick={openAddPeriod}>+ Thêm kỳ</button>}>
            {writable
              ? 'Thêm kỳ đánh giá để ghi nhận CV IQC, Bias EQA/EQC và theo dõi Sigma.'
              : 'Liên hệ người có quyền ghi để thêm kỳ đánh giá.'}
          </EmptyState>}
      </div>

      {displayPeriod && <>
        <SigmaQcDesignPanel period={displayPeriod} governingLevel={governingLevel} hasSingleOperationalLevel={hasSingleOperationalLevel} />
        <SigmaMuPanel period={displayPeriod} unit={test.unit} writable={writable}
          onEdit={level => void afterLevelEdit(level.level, setMuModal)} />
      </>}

      {history.hasPeriods && <SigmaChartsPanel periods={periods} />}

      {biasModal && (
        <BiasModal
          initialRounds={biasModal.level.eqaRounds}
          initialWindowMonths={biasModal.level.eqaWindowMonths}
          source={{ testId: biasModal.period.testId, period: biasModal.period.period, level: biasModal.level.level }}
          onClose={() => setBiasModal(null)}
          onSubmit={async (rounds, windowMonths) => {
            // Mẫu ngoại kiểm: Bias chung cho mọi mức (SB-4). Vòng nhập tay (EQC có
            // target riêng từng mức) chỉ lưu cho đúng mức đang mở (SB-4b).
            const result = rounds.some((round) => round.eqaResultId)
              ? await saveOwnedPeriod(biasModal.period, biasModal.period.levels.map(levelPayload), rounds, windowMonths)
              : await saveOwnedPeriod(biasModal.period, levelsPayloadFrom(biasModal.period, biasModal.level.level, {
                eqaRounds: rounds, biasEqa: undefined, replaceEqaWithManual: biasModal.level.eqaRounds.some(r => r.eqaResultId),
              }));
            if (result.ok) setBiasModal(null);
            return result;
          }}
        />
      )}

      {addPeriodOpen && (
        <AddSigmaPeriodModal
          periods={periods.map((period) => period.period)}
          onClose={() => setAddPeriodOpen(false)}
          onSubmit={async (period) => {
            const result = await addPeriod(period);
            if (result.ok && currentTest.current === testId) {
              history.selectAdded(result.data);
              setAddPeriodOpen(false);
            }
            return result;
          }}
        />
      )}

      {muModal && (
        <MuModal
          level={muModal.level}
          onClose={() => setMuModal(null)}
          onSubmit={async (uCref, uCal, muBiasMode) => {
            const result = await saveOwnedPeriod(muModal.period,
              levelsPayloadFrom(muModal.period, muModal.level.level, { uCref, uCal, muBiasMode }));
            if (result.ok) setMuModal(null);
            return result;
          }}
        />
      )}
      {cohortModal && (
        <CohortModal period={cohortModal.period} cohorts={cohortModal.cohorts} onClose={() => setCohortModal(null)} onSubmit={async (choices, cohortReviewed) => {
          const levels = levelsForCohorts(cohortModal.period, choices, cohortReviewed);
          const result = await saveOwnedPeriod(cohortModal.period, levels);
          if (result.ok) setCohortModal(null);
          return result;
        }} />
      )}
    </div>
  );
}
