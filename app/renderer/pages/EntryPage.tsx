import { qcMeasurement, qcZText } from '../lib/westgard-view';
// Giữ tham chiếu cột và thao tác ổn định để mở hộp thoại không vẽ lại bảng và biểu đồ.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useBusinessDay } from '../lib/useBusinessDay';
import { invalidWestgardRange, westgardDateRange, type WestgardDateRange, type WestgardDatePreset } from '../lib/westgard-date-range';
import { useCatalog } from '../lib/useCatalog';
import { useManageStore } from '../store/manage-store';
import { useWestgardStore } from '../store/westgard-store';
import { useEntryStore } from '../store/entry-store';
import { useAuthStore } from '../store/auth-store';
import { canWrite, isAdmin } from '../lib/permissions';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { confirmDialog, errorDialog, reasonDialog } from '../state/dialog-store';
import { showToast } from '../state/toast-store';
import { meanSdOnDate } from '../../main/domain/manage-validation';
import { extremeQcPointDeviation } from '../../main/domain/entry-validation';
import { isoLocalDate, isoLocalDateAfter, validLocalDate } from '../../main/domain/local-date';
import { describeRunChanges, flipsRejection, RETRO_REASON_MIN } from '../../main/domain/run-conclusion-change';
import type { EntryWindow, EntryWindowRequest, QcPointView, TestLevel, TestSummary } from '../../shared/qc-api';
import { createOperationalCatalog } from './entry/operational';
import { EntryTree, TreeToggleIcon } from './entry/EntryTree';
import { cusumNotice } from '../lib/entry-verdict';
import { EntrySheet, type SheetJump } from './entry/EntrySheet';
import { EntryLjPanel } from './entry/EntryLjPanel';
import { EntryPointsPanel } from './entry/EntryPointsPanel';
import { EntryRangePanel } from './entry/EntryRangePanel';
import { VoidPointModal } from './entry/VoidPointModal';
import { RangeWorkflowModal, type RangeMode } from './entry/RangeWorkflowModal';
import { parseQcValueText, vnDate } from './entry/shared';
import { buildDisplayColumns, buildEntryColumns, type EntryColumn } from './entry/columns';

const EMPTY_LEVELS: TestLevel[] = [];
const EMPTY_LOT_SELECTION: Record<number, string> = {};
const EMPTY_WINDOW: EntryWindow = { current: {}, parallelColumns: [], previousLotSeries: [], voidedPoints: [] };
const ENTRY_TREE_COLLAPSE_KEY = 'qclab-entry-tree-collapsed';

function visibleContentTop(viewport: HTMLElement): number {
  return viewport.querySelector('.head')?.getBoundingClientRect().bottom ?? viewport.getBoundingClientRect().top;
}

export function EntryPage() {
  const { today, clockError, refreshDay } = useBusinessDay();
  if (!today) return <>
    <PageHeader title="Nhập QC & Biểu đồ" />
    <LoadNotice state={clockError ? 'error' : 'loading'} what="ngày làm việc" error={clockError} onRetry={() => void refreshDay()} />
  </>;
  return <EntryContent today={today} clockError={clockError} refreshDay={refreshDay} />;
}

function EntryContent({ today, clockError, refreshDay }: ReturnType<typeof useBusinessDay>) {
  const { instruments, lots, lotGroups, tests, panels } = useManageStore(useShallow((s) => ({
    instruments: s.instruments, lots: s.lots, lotGroups: s.lotGroups, tests: s.tests, panels: s.panels,
  })));
  const summaries = useWestgardStore(s => s.summaries);
  const { activeTestId, levels: loadedLevels, entryWindow, loadedRequest, windowError, rangeCandidate, rangeError, loadTestData, resetTestData, loadRangeCandidate, addPoint, setDayNote } = useEntryStore(useShallow((s) => ({
    activeTestId: s.activeTestId, levels: s.levels, entryWindow: s.entryWindow, loadedRequest: s.loadedRequest, windowError: s.windowError,
    rangeCandidate: s.rangeCandidate, rangeError: s.rangeError,
    loadTestData: s.loadTestData, resetTestData: s.resetTestData, loadRangeCandidate: s.loadRangeCandidate, addPoint: s.addPoint, setDayNote: s.setDayNote,
  })));
  const selectedTestId = useEntryStore((s) => s.selectedTestId);
  const selectTreeTest = useEntryStore((s) => s.selectTreeTest);
  // Vai trò "chỉ xem" vẫn mở được trang này nhưng không
  // thấy ô nhập/nút huỷ — main process cũng chặn (requireWrite), đây chỉ để
  // không hiện nút rồi mới báo lỗi.
  const role = useAuthStore((s) => s.user)?.role;
  const admin = isAdmin(role);

  /** Mức của "Thống kê toàn bộ & Dải kiểm soát". Thẻ biểu đồ là các khối
   * thông tin đồng thời, không giả làm lựa chọn rồi âm thầm không đổi dữ liệu. */
  const [rangeLevel, setRangeLevel] = useState<number | null>(null);
  const [rangeMode, setRangeMode] = useState<RangeMode | null>(null);
  const [treeCollapsed, setTreeCollapsed] = useState(() => {
    if (!selectedTestId) return false;
    try { return localStorage.getItem(ENTRY_TREE_COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const [currentYear, currentMonth] = today.split('-').map(Number);
  const [period, setPeriod] = useState<{ year: number; month: number } | null>(null);
  const { year: viewYear, month: viewMonth } = period ?? { year: currentYear, month: currentMonth };
  const changePeriod = useCallback((year: number, month: number) => {
    setPeriod(year === currentYear && month === currentMonth ? null : { year, month });
  }, [currentYear, currentMonth]);
  const [sheetJump, setSheetJump] = useState<SheetJump | null>(null);
  const [panelAnchor, setPanelAnchor] = useState<{ testId: string; section: string; offset: number } | null>(null);
  const entryMainRef = useRef<HTMLDivElement>(null);
  const [voiding, setVoiding] = useState<QcPointView | null>(null);
  // Mỗi mức chỉ mở một chuỗi lô cũ trên biểu đồ/bảng chi tiết. Worksheet vẫn
  // hiện mọi điểm lô cũ theo ngày ở dạng chỉ đọc để lịch sử tháng liền mạch.
  const [lotSelection, setLotSelection] = useState({ testId: '', lots: EMPTY_LOT_SELECTION });
  const [chartPeriod, setChartPeriod] = useState<WestgardDatePreset | WestgardDateRange>(30);
  const chartRange = useMemo(() => typeof chartPeriod === 'number'
    ? westgardDateRange(chartPeriod, today) : chartPeriod, [chartPeriod, today]);
  const { from: ljFrom, to: ljTo } = chartRange;
  const invalidRange = invalidWestgardRange(chartRange);
  const changeRange = useCallback((range: WestgardDateRange, preset?: WestgardDatePreset) => {
    setChartPeriod(preset ?? range);
  }, []);

  function setTreeVisibility(collapsed: boolean) {
    setTreeCollapsed(collapsed);
    try { localStorage.setItem(ENTRY_TREE_COLLAPSE_KEY, collapsed ? '1' : '0'); } catch { /* Vẫn giữ trạng thái trong phiên nếu không ghi được vào trình duyệt. */ }
  }
  const collapseTree = useCallback(() => setTreeVisibility(true), []);

  // Danh mục tự nạp lại khi quản trị viên đổi máy, xét nghiệm, lô, nhóm lô
  // hay Panel ở máy khác. Nhãn Đạt/Cảnh báo/Loại trên cây lấy từ `summaries`
  // của MỌI xét nghiệm, nên không lọc theo testId.
  const catalogStatus = useCatalog(['instruments', 'lots', 'lotGroups', 'summaries', 'tests', 'panels']);
  // Lô hoặc nhóm lô có thể đã đổi mà chưa tải lại được: chỉ cho xem.
  const writable = canWrite(role) && !catalogStatus.error;
  const catalog = useMemo(() => createOperationalCatalog(tests, panels, lots, lotGroups), [tests, panels, lots, lotGroups]);
  const operationalSummaries = useMemo(() => catalog.orderedSummaries(summaries), [summaries, catalog]);
  const currentSummary = operationalSummaries.find((s) => s.testId === selectedTestId);
  const machineId = currentSummary && catalog.machineKeyOf(currentSummary);
  const instrument = instruments.find(i => i.id === machineId);
  const testId = currentSummary?.testId || '';
  const testName = currentSummary?.testName || '';
  const decimals = currentSummary?.decimalPlaces ?? 2;
  const unit = currentSummary?.unit?.trim();
  const previousLotOpen = lotSelection.testId === testId ? lotSelection.lots : EMPTY_LOT_SELECTION;
  // Khoảng biểu đồ sai không được làm gián đoạn việc nhập theo tháng.
  const windowRequest = useMemo<EntryWindowRequest>(() => {
    const worksheetFrom = isoLocalDate(new Date(viewYear, viewMonth - 1, 1));
    const worksheetTo = isoLocalDate(new Date(viewYear, viewMonth, 0));
    return { worksheetFrom, worksheetTo, chartFrom: invalidRange ? worksheetFrom : ljFrom,
      chartTo: invalidRange ? worksheetTo : ljTo, previousLots: previousLotOpen };
  }, [viewYear, viewMonth, invalidRange, ljFrom, ljTo, previousLotOpen]);
  const sameTest = activeTestId === testId;
  const windowReady = sameTest && !windowError && loadedRequest === windowRequest;
  const worksheetReady = sameTest && !windowError && loadedRequest?.worksheetFrom === windowRequest.worksheetFrom
    && loadedRequest.worksheetTo === windowRequest.worksheetTo;
  const data = sameTest && entryWindow ? entryWindow : EMPTY_WINDOW;
  const { previousLotSeries, voidedPoints } = data;
  // Bảng cấu hình giữ cả mức đã dừng. Chỉ dựng cột và đếm tiến độ
  // cho các mức đang vận hành, cùng tập với điểm trả về từ main.
  const allLevels = sameTest && loadedLevels ? loadedLevels : EMPTY_LEVELS;
  const levels = useMemo(() => allLevels.filter((l) => l.operational !== 0), [allLevels]);
  // Giữ danh sách mức ổn định khi chỉ cập nhật điểm.
  const levelKey = levels.map((l) => l.level).join(',');
  const levelNums = useMemo(() => (levelKey ? levelKey.split(',').map(Number) : []), [levelKey]);
  const testDataReady = !!levelKey && windowReady;
  // Giữ mức đang xem nếu xét nghiệm mới có mức đó, chờ nạp danh mục mức trước khi chọn lại.
  useEffect(() => {
    if (testId && allLevels === EMPTY_LEVELS) return;
    if (!levelNums.length) { setRangeLevel(null); return; }
    setRangeLevel((cur) => (cur != null && levelNums.includes(cur) ? cur : levelNums[0]));
  }, [testId, allLevels, levelNums]);
  useEffect(() => {
    if (testId) void loadTestData(testId, windowRequest);
    else resetTestData();
  }, [testId, windowRequest, loadTestData, resetTestData]);
  const reloadRange = useCallback(() => {
    if (testId && rangeLevel != null && levelNums.includes(rangeLevel)) void loadRangeCandidate(testId, rangeLevel);
  }, [testId, rangeLevel, levelNums, loadRangeCandidate]);
  useEffect(reloadRange, [reloadRange]);
  useStoreInvalidation(['nce_records', 'nce_runs', 'tea_refs', 'tea_ref_level_defaults', 'tea_ref_versions'], testId || undefined, reloadRange);
  useStoreInvalidation(['qc_points', 'test_levels', 'lot_transitions', 'qc_lots', 'lot_groups', 'tests', 'app_meta', 'nce_cuts', 'qc_panels', 'qc_panel_tests'], testId || undefined, () => {
    if (testId) void loadTestData(testId, windowRequest);
    reloadRange();
  });

  const selectLeaf = useCallback((summary: TestSummary, { resetMonth = true, reveal = false } = {}) => {
    setSheetJump(null);
    setPanelAnchor(null);
    setLotSelection((selection) => selection.testId === summary.testId ? selection : { testId: summary.testId, lots: EMPTY_LOT_SELECTION });
    // Chỉ liên kết từ bên ngoài cần mở nhánh. Chọn kết quả tìm kiếm giữ nguyên cây trước khi tìm.
    selectTreeTest(summary.testId, reveal ? {
      machineKey: catalog.machineKeyOf(summary), groupKey: catalog.lotGroupOf(summary).key,
    } : undefined);
    if (resetMonth) setPeriod(null);
  }, [selectTreeTest, catalog]);
  const selectFromTree = useCallback((summary: TestSummary) => {
    const content = entryMainRef.current;
    const viewport = content?.closest('main');
    const top = viewport ? visibleContentTop(viewport) : 0;
    const sections = Array.from(content?.querySelectorAll<HTMLElement>(':scope > [data-entry-section]') ?? []);
    const atBottom = viewport && viewport.scrollTop > 0 && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop < 2;
    const panel = atBottom ? sections.at(-1) : sections.find((section) => section.getBoundingClientRect().bottom > top);
    const section = panel?.dataset.entrySection;
    const inWorksheet = !section || section === 'worksheet';
    const anchor = panel && section && !inWorksheet && summary.testId !== testId
      ? { testId: summary.testId, section, offset: top - panel.getBoundingClientRect().top }
      : null;
    selectLeaf(summary, { resetMonth: inWorksheet });
    if (inWorksheet) setSheetJump({ testId: summary.testId });
    else if (anchor) setPanelAnchor(anchor);
  }, [selectLeaf, testId]);
  const clearSheetJump = useCallback(() => setSheetJump(null), []);
  const jumpToToday = useCallback(() => {
    setPeriod(null);
    setSheetJump({ testId });
  }, [testId]);

  useLayoutEffect(() => {
    if (!panelAnchor || panelAnchor.testId !== testId) return;
    const content = entryMainRef.current;
    const viewport = content?.closest('main');
    const panel = content?.querySelector<HTMLElement>(`[data-entry-section="${panelAnchor.section}"]`);
    if (!viewport || !panel) return;

    const restorePanel = () => {
      const bounds = panel.getBoundingClientRect();
      const offset = panelAnchor.offset < bounds.height ? panelAnchor.offset : 0;
      viewport.scrollTop += bounds.top - visibleContentTop(viewport) + offset;
    };

    // Các khung phía trên có thể đổi chiều cao khi nạp mức và vẽ biểu đồ mới.
    restorePanel();
    if (!testDataReady) return;
    const frame = requestAnimationFrame(() => {
      restorePanel();
      setPanelAnchor((current) => current === panelAnchor ? null : current);
    });
    return () => cancelAnimationFrame(frame);
  }, [panelAnchor, testId, testDataReady, data, treeCollapsed]);

  // Đầu phiên để trống bảng nhập cho tới khi người dùng chọn xét nghiệm
  // trong danh mục hoặc mở một kết quả cụ thể từ Tổng quan.
  // Chỉ áp `location.state` MỘT lần cho mỗi lần điều hướng (theo
  // `location.key`): `summaries` nạp lại sau mỗi lần lưu, nếu áp lại thì
  // trang kéo người dùng về xét nghiệm lúc mới vào dù họ đã chọn cái khác.
  const location = useLocation();
  const navState = location.state as {
    testId?: string; level?: number; chartDate?: string; sheetDate?: string; pointId?: string;
  } | null;
  const handledNavKey = useRef<string | null>(null);
  const handledNavLevelKey = useRef<string | null>(null);
  useEffect(() => {
    if (catalogStatus.state !== 'ready') return;
    const wanted = handledNavKey.current !== location.key
      ? operationalSummaries.find((s) => s.testId === navState?.testId)
      : undefined;
    if (wanted) {
      handledNavKey.current = location.key;
      const sheetDate = validLocalDate(navState?.sheetDate);
      const date = validLocalDate(navState?.chartDate);
      selectLeaf(wanted, { resetMonth: !sheetDate && !date, reveal: true });
      if (sheetDate) {
        const [year, month] = sheetDate.split('-').map(Number);
        changePeriod(year, month);
        setSheetJump({ testId: wanted.testId, date: sheetDate, level: navState?.level, pointId: navState?.pointId });
      } else if (date) {
        // Mở đúng khoảng 30 ngày kết thúc tại ngày đã xem trên Tổng quan.
        const end = new Date(date + 'T12:00:00');
        setPeriod({ year: end.getFullYear(), month: end.getMonth() + 1 });
        setChartPeriod({ from: isoLocalDateAfter(-29, end), to: date });
        setPanelAnchor({ testId: wanted.testId, section: 'charts', offset: 0 });
      }
    }
  }, [catalogStatus.state, operationalSummaries, navState, location.key, selectLeaf, changePeriod]);
  // Mức được yêu cầu cũng chỉ áp một lần; `levelNums` đổi sau khi đặt dải PXN
  // thì không kéo dải QC đang xem về lại mức đó.
  useEffect(() => {
    const wantedLevel = Number(navState?.level);
    if (handledNavLevelKey.current === location.key) return;
    if (navState?.testId === testId && Number.isFinite(wantedLevel) && levelNums.includes(wantedLevel)) {
      handledNavLevelKey.current = location.key;
      setRangeLevel(wantedLevel);
    }
  }, [testId, levelNums, navState?.testId, navState?.level, location.key]);

  const entryColumns = useMemo(() => buildEntryColumns(levels, lots, data), [levels, lots, data]);
  const displayColumns = useMemo(() => windowReady && !invalidRange
    ? buildDisplayColumns(entryColumns, previousLotSeries, previousLotOpen, chartRange) : [],
  [windowReady, invalidRange, entryColumns, previousLotSeries, previousLotOpen, chartRange]);

  const togglePreviousLot = useCallback((level: number) => {
    setLotSelection((selection) => {
      const lots = selection.testId === testId ? selection.lots : EMPTY_LOT_SELECTION;
      if (lots[level]) { const next = { ...lots }; delete next[level]; return { testId, lots: next }; }
      const previous = previousLotSeries.find((series) => series.level === level);
      return previous ? { testId, lots: { ...lots, [level]: previous.lotId } } : selection;
    });
  }, [previousLotSeries, testId]);

  // Chỉ xoá ô nhập khi lưu thành công; nếu thất bại thì hiển thị lỗi trả về.
  const commitRun = useCallback(async (column: EntryColumn, date: string, runId: string, raw: string): Promise<{ saved: boolean; fieldError?: string }> => {
    if (clockError) return { saved: false, fieldError: clockError };
    const val = parseQcValueText(raw);
    if (val == null) return { saved: false };
    if (Number.isNaN(val)) {
      return { saved: false, fieldError: `"${raw.trim()}" không phải một giá trị số. Dùng dấu chấm hoặc dấu phẩy cho phần thập phân, ví dụ 5.25 hoặc 5,25.` };
    }
    // Ngày đã chạy QC bằng lô trước khi đổi: hỏi lại để kết quả không ghi nhầm lô.
    const oldLots = column.parallel || column.points.some(point => !point.voided && point.date === date) ? []
      : previousLotSeries.filter(series => series.level === column.level && series.points.some(point => !point.voided && point.date === date));
    if (oldLots.length && !await confirmDialog(
      `Mức ${column.level} ngày ${vnDate(date)} đã có kết quả của lô ${oldLots.map(series => series.lot).join(', ')}. Kết quả này sẽ ghi cho lô ${column.lot} đang dùng.`,
      { title: 'Ngày này đã có QC của lô cũ', confirmLabel: 'Vẫn lưu', cancelLabel: 'Kiểm tra lại', danger: false },
    )) return { saved: false };
    // Điểm nhập lùi ngày phải được hỏi theo đúng dải sẽ ghi vào điểm QC.
    const level = column.parallel ? undefined : levels.find(item => item.level === column.level);
    const { mean, sd } = level ? meanSdOnDate(level.mean_sd_history_json, level.qc_lot_id || '', date,
      { mean: level.mean, sd: level.sd, effectiveFrom: level.mean_sd_effective_from }) : column;
    const deviation = extremeQcPointDeviation(val, mean, sd);
    if (deviation != null) {
      const confirmed = await confirmDialog(
        `Kiểm tra lại đơn vị, dấu thập phân và mức QC trước khi lưu kết quả ${testName}.`,
        {
          title: 'Giá trị QC vượt ngưỡng ±5 SD', confirmLabel: 'Vẫn lưu', cancelLabel: 'Kiểm tra lại', danger: false,
          qcWarning: {
            level: column.level,
            value: [qcMeasurement(val, decimals), unit].filter(Boolean).join(' '),
            deviation: qcZText(deviation, 'SD').replace(/SD$/, ' SD'),
          },
        },
      );
      if (!confirmed) return { saved: false };
    }
    const input = { testId, level: column.level, date, val, runId, lotNo: column.lot, expectedTarget: { mean, sd } };
    let result = await addPoint(input);
    // N27: điểm nhập lùi ngày làm đổi trạng thái loại bỏ của lần chạy đã có —
    // main đã huỷ phần ghi và nói rõ lần chạy nào; hỏi lý do rồi gửi lại.
    if (!result.ok && result.error.code === 'retro-reason-required') {
      const retroReason = await reasonDialog({
        title: 'Điểm này đổi kết luận lần chạy đã có',
        message: result.error.message,
        label: 'Lý do nhập điểm',
        minLength: RETRO_REASON_MIN,
        confirmLabel: 'Lưu điểm',
        placeholder: 'VD: Bổ sung kết quả chạy ngày 05/10 bị sót, đối chiếu sổ máy…',
      });
      if (retroReason == null) return { saved: false };
      result = await addPoint({ ...input, retroReason });
    }
    if (!result.ok) {
      await errorDialog(result.error.message, { title: 'Chưa lưu được kết quả QC' });
      return { saved: false };
    }
    const rules = result.data.rules.join(', ');
    const lotSuffix = column.parallel ? ` · lô song song ${column.lot}` : '';
    // Lần chạy khác đổi kết luận (kể cả chỉ Đạt ↔ Cảnh báo) phải hiện ra, không
    // chỉ nằm trong nhật ký.
    const retro = result.data.retroChanges.length ? ` Đổi kết luận lần chạy khác: ${describeRunChanges(result.data.retroChanges)}.` : '';
    const retroRejects = result.data.retroChanges.some(flipsRejection);
    if (result.data.verdict === 'rej') showToast(`Mức ${column.level}${lotSuffix} vi phạm${rules ? ` — ${rules}` : ''}${retro}`, 'rej');
    else if (result.data.verdict === 'warn' || retroRejects) showToast(`${result.data.verdict === 'warn' ? `Mức ${column.level}${lotSuffix} cảnh báo${rules ? ` — ${rules}` : ''}.` : `Đã lưu Mức ${column.level}${lotSuffix} ngày ${vnDate(date)}.`}${retro}`, 'warn');
    else showToast(`Đã lưu Mức ${column.level}${lotSuffix} ngày ${vnDate(date)}.${retro}`);
    return { saved: true };
  }, [testId, testName, decimals, unit, addPoint, clockError, levels, previousLotSeries]);

  const saveDayNote = useCallback(async (date: string, note: string, expectedNote: string, expectedNotes?: string[]) => {
    try {
      if (expectedNotes && !await confirmDialog(
        'Các ghi chú đang có trong ngày\n' + expectedNotes.map(value => '• ' + (value || '(trống)')).join('\n')
          + '\n\nThay tất cả bằng nội dung sau?\n' + (note || '(trống)'),
        { title: 'Thống nhất ghi chú ngày', confirmLabel: 'Thay ghi chú', cancelLabel: 'Quay lại' },
      )) return false;
      const result = await setDayNote(testId, date, note, expectedNote, expectedNotes);
      if (result.ok) return true;
      await errorDialog(result.error.message, { title: 'Chưa lưu được ghi chú' });
    } catch {
      await errorDialog('Kiểm tra lại ghi chú sau khi kết nối được khôi phục.', { title: 'Chưa xác nhận được ghi chú' });
    }
    return false;
  }, [testId, setDayNote]);

  const openVoid = useCallback((point: QcPointView) => setVoiding(point), []);
  const closeVoid = useCallback(() => setVoiding(null), []);
  const onVoided = useCallback((message: string) => {
    showToast(message, 'warn');
    setVoiding(null);
  }, []);
  const closeRange = useCallback(() => setRangeMode(null), []);
  const selectedRange = rangeCandidate?.testId === testId && rangeCandidate.level === rangeLevel ? rangeCandidate : null;

  // Hai trạng thái rỗng thay toàn bộ thân trang: chưa khai báo xét nghiệm và
  // đã có xét nghiệm nhưng chưa sẵn sàng nhập (thiếu Panel QC, nhóm lô đang
  // hoạt động hoặc Mean/SD). Mỗi trạng thái có hướng dẫn riêng.
  const emptyState = !tests.length
    ? { title: 'Chưa có xét nghiệm', message: 'Cần khai báo xét nghiệm và mức QC trước khi nhập kết quả.', linkLabel: 'Thêm xét nghiệm', tab: 'tests' }
    : !operationalSummaries.length
      ? { title: 'Chưa có xét nghiệm sẵn sàng nhập', message: 'Cần đưa xét nghiệm vào Panel QC, ghép Nhóm lô QC và gán Mean/SD trước khi nhập kết quả.', linkLabel: 'Cấu hình Mean/SD', tab: 'targets' }
      : null;

  return (
    <div>
      <PageHeader title="Nhập QC & Biểu đồ" />
      {clockError && <LoadNotice state="error" what="ngày làm việc" error={clockError} onRetry={() => void refreshDay()} />}
      {catalogStatus.state === 'ready' && <RefreshNotice error={catalogStatus.error} what="danh mục nội kiểm" onRetry={catalogStatus.retry} />}
      {catalogStatus.state !== 'ready' ? (
        <LoadNotice state={catalogStatus.state} error={catalogStatus.error} what="danh mục nội kiểm" onRetry={catalogStatus.retry} />
      ) : emptyState ? (
        <div className="panel">
          <EmptyState
            title={emptyState.title}
            action={admin && <Link className="btn teal" to="/manage" state={{ tab: emptyState.tab }}>{emptyState.linkLabel}</Link>}
          >{emptyState.message}</EmptyState>
        </div>
      ) : (
        <div className={`entrygrid${treeCollapsed ? ' tree-collapsed' : ''}`}>
          <button type="button" className="btn teal entry-tree-expand" onClick={() => setTreeVisibility(false)}
            title="Hiện danh mục nội kiểm" aria-label="Hiện danh mục nội kiểm" aria-controls="entryTreePanel" aria-expanded={!treeCollapsed}>
            <TreeToggleIcon />
          </button>

          <EntryTree summaries={operationalSummaries} instruments={instruments} catalog={catalog} testId={testId} today={today}
            treeCollapsed={treeCollapsed} onSelect={selectFromTree} onCollapse={collapseTree} />

          <div className="entry-main" ref={entryMainRef} aria-busy={!!testId && !windowReady && !windowError}>
            {!testId ? (
              <div className="panel entry-empty-panel">
                <EmptyState>Chọn xét nghiệm trong danh mục để xem bảng nhập và biểu đồ.</EmptyState>
              </div>
            ) : (
              <>
                {sameTest && windowError && <LoadNotice state="error" error={windowError} what="dữ liệu QC" onRetry={() => void loadTestData(testId, windowRequest)} />}
                <EntrySheet key={testId} worksheetVoids={data.worksheetVoids} dayNotes={data.dayNotes} testName={testName} instrument={instrument} trendNotice={cusumNotice(currentSummary)} entryColumns={entryColumns}
                  previousLotSeries={previousLotSeries} decimals={decimals} writable={writable && worksheetReady}
                  jump={worksheetReady && levelNums.length && sheetJump?.testId === testId ? sheetJump : null}
                  onJumpHandled={clearSheetJump} onToday={jumpToToday}
                  todayStr={today} viewYear={viewYear} viewMonth={viewMonth} onPeriod={changePeriod}
                  onCommitRun={commitRun} onSaveNote={saveDayNote} />
                <EntryLjPanel key={`charts:${testId}`} testId={testId} displayColumns={displayColumns} levelCount={levels.length}
                  previousLotSeries={previousLotSeries} decimals={decimals}
                  range={chartRange} today={today} onChange={changeRange} ready={windowReady} error={sameTest && !!windowError}
                  onTogglePreviousLot={togglePreviousLot} />
                {!invalidRange && windowReady && <EntryPointsPanel key={`points:${testId}`} displayColumns={displayColumns} voidedPoints={voidedPoints} decimals={decimals}
                  writable={writable} range={chartRange} onVoid={openVoid} />}
                <EntryRangePanel rangeCandidate={selectedRange} rangeError={sameTest ? rangeError : null} onRetry={reloadRange} levelNums={levelNums} rangeLevel={rangeLevel}
                  decimals={decimals} writable={writable} onRangeLevel={setRangeLevel} onOpen={setRangeMode} />
              </>
            )}
          </div>
        </div>
      )}

      {voiding && <VoidPointModal point={voiding} decimals={decimals} onClose={closeVoid} onVoided={onVoided} />}
      {rangeMode && selectedRange && (
        <RangeWorkflowModal key={`${testId}:${rangeLevel}:${rangeMode}`} mode={rangeMode} testId={testId} testName={testName} rangeCandidate={selectedRange}
          decimals={decimals} unit={currentSummary?.unit} onClose={closeRange} />
      )}
    </div>
  );
}
