import { qcMeasurement, qcZText } from '../../lib/westgard-view';
import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useManageStore } from '../../store/manage-store';
import { Modal } from '../../components/Modal';
import { Pagination, pageBounds } from '../../components/Pagination';
import { RowActionButton } from '../../components/RowActionButton';
import { SearchSelect } from '../../components/SearchSelect';
import type { SearchSelectOption } from '../../lib/search-options';
import type { HistoryQcPointView, Test, TestLevel, QcLot } from '../../../shared/qc-api';
import { vnDate } from '../../lib/format';
import { targetInputText } from '../../lib/target-range';
import { TableTitle } from '../../components/TableTitle';
import { EmptyState, testCatalogKey, useConfigPagination } from './shared';
import { observedStats } from '../../../main/domain/observed-stats';
import { pointTarget } from '../../../main/domain/westgard-engine';
import { compareQcPointOrder } from '../../../main/domain/sort-order';
import { historyQcConclusion } from '../../lib/history-qc-conclusion';
import { SUMMARY_TABLES } from '../../lib/useCatalog';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';

const HISTORY_POINT_PAGE = 50;
const EMPTY_POINTS: HistoryQcPointView[] = [];
const EMPTY_LEVELS: TestLevel[] = [];
const QC_CONCLUSION_FILTERS = [
  { value: 'all', label: 'Tất cả' },
  { value: 'ok', label: 'Đạt' },
  { value: 'warn', label: 'Cảnh báo' },
  { value: 'rej', label: 'Loại' },
] as const;

type HistoryEntry = {
  at?: string; mean: number | null; sd: number | null; qcLotId: string | null;
  lot?: string; low?: number | null; high?: number | null;
  effectiveFrom?: string; effectiveTo?: string; source?: 'lab' | 'mfg';
};

type HistoryRow = {
  level: number;
  lotId: string | null;
  lotNo: string;
  group: string;
  mean: number | null;
  sd: number | null;
  low: number | null;
  high: number | null;
  period: string;
  from: string;
  to: string;
  source: 'lab' | 'mfg';
  key: string;
};

/** Mỗi mức và số lô dùng chung một nhóm điểm, kể cả khi có nhiều mốc Mean/SD. */
function groupHistoryPoints(points: HistoryQcPointView[]) {
  const groups = new Map<string, HistoryQcPointView[]>();
  for (const point of points) {
    const key = `${point.level}:${point.lot || ''}`;
    const group = groups.get(key);
    if (group) group.push(point);
    else groups.set(key, [point]);
  }
  return (row: HistoryRow) => groups.get(`${row.level}:${row.lotNo}`) ?? EMPTY_POINTS;
}

/** Mean/SD mẫu/CV của một mảng giá trị — công thức chung ở
 * `main/domain/observed-stats.ts`. Trả `null` khi rỗng (hiện "—" thay vì 0,
 * tránh hiểu nhầm "SD bằng 0"). */
function statsOf(values: number[]): { mean: number; sd: number | null; cv: number | null } | null {
  const stats = observedStats(values.map((val) => ({ val })));
  return stats.mean == null ? null : { mean: stats.mean, sd: stats.sd, cv: stats.cv };
}

function parseHistory(json: string): HistoryEntry[] {
  try {
    const value: unknown = JSON.parse(json || '[]');
    return Array.isArray(value) ? value.filter(entry => entry && typeof entry === 'object') as HistoryEntry[] : [];
  } catch {
    return [];
  }
}

function hasCurrent(level: TestLevel) {
  return level.mean != null || level.sd != null;
}

export function historyRowCount(level: TestLevel) {
  return Number(hasCurrent(level)) + parseHistory(level.mean_sd_history_json).length;
}

/** Nhãn khoảng hiệu lực — hai đầu để trống thì ghi "Không giới hạn". */
function periodLabel(from: string, to: string): string {
  return `${from ? vnDate(from) : 'Không giới hạn'} → ${to ? vnDate(to) : 'Không giới hạn'}`;
}

function fmt(value: number | null, decimals: number): string {
  return value == null ? '—' : value.toFixed(decimals);
}

function testKeywords(test: Test, levels: TestLevel[], lotById: ReadonlyMap<string, QcLot>, instrumentLabel = '') {
  const values = [test.unit, instrumentLabel, test.section];
  for (const level of levels) {
    values.push(`M${level.level}`, `Mức ${level.level}`, lotById.get(level.qc_lot_id ?? '')?.lot_no ?? '');
    for (const entry of parseHistory(level.mean_sd_history_json)) {
      values.push(entry.lot ?? '', lotById.get(entry.qcLotId ?? '')?.lot_no ?? '');
    }
  }
  return values.join(' ');
}

export function HistoryTab() {
  const { tests, instruments, panels, lots, lotGroups, levelsByTestId, loadLevels, loadHistoryPoints } =
    useManageStore(useShallow(s => ({
      tests: s.tests, instruments: s.instruments, panels: s.panels, lots: s.lots, lotGroups: s.lotGroups,
      levelsByTestId: s.levelsByTestId, loadLevels: s.loadLevels, loadHistoryPoints: s.loadHistoryPoints,
    })));
  const [testId, setTestId] = useState('');
  const [panelId, setPanelId] = useState('');
  const [levelFilter, setLevelFilter] = useState<number | null>(null);
  const points = useManageStore(s => s.historyPointsByTestId[testId]) ?? EMPTY_POINTS;
  const [detail, setDetail] = useState<HistoryRow | null>(null);
  const [detailPage, setDetailPage] = useState(1);
  const [conclusionFilter, setConclusionFilter] = useState<typeof QC_CONCLUSION_FILTERS[number]['value']>('all');
  useStoreInvalidation(SUMMARY_TABLES, testId || undefined, () => { if (testId) void loadHistoryPoints(testId); });
  useStoreInvalidation(['test_levels'], testId || undefined, () => { if (testId) void loadLevels(testId); });
  // Mở một lô khác thì hiện tất cả điểm từ trang đầu của lô đó.
  useEffect(() => { setDetailPage(1); setConclusionFilter('all'); }, [detail?.key]);

  useEffect(() => {
    if (!tests.some(test => test.id === testId)) {
      setTestId(tests[0]?.id || '');
      setPanelId('');
      setLevelFilter(null);
      setDetail(null);
    }
  }, [testId, tests]);
  useEffect(() => { tests.forEach((test) => loadLevels(test.id)); }, [tests, loadLevels]);

  const levels = levelsByTestId[testId] ?? EMPTY_LEVELS;
  const selectedTest = tests.find((test) => test.id === testId);
  const selectedInstrument = instruments.find((instrument) => instrument.id === selectedTest?.instrument_id);
  const decimals = selectedTest?.decimal_places ?? 2;

  // Lấy TOÀN BỘ điểm theo xét nghiệm, gồm cả lô đã dừng. `queryPoints()` chỉ
  // trả lô đang chạy nên dùng nó ở đây sẽ làm dữ liệu lô cũ trông như bị
  // xoá ngay sau khi chấp nhận chuyển tiếp.
  useEffect(() => { if (testId) void loadHistoryPoints(testId); }, [testId, loadHistoryPoints]);

  const lotById = useMemo(() => new Map(lots.map(lot => [lot.id, lot])), [lots]);
  const groupByLot = useMemo(() => {
    const names = new Map<string, string>();
    for (const group of lotGroups) {
      for (const id of group.lotIds) if (!names.has(id)) names.set(id, group.name);
    }
    return names;
  }, [lotGroups]);

  const rows = useMemo<HistoryRow[]>(() => levels.flatMap((level) => {
    const build = (entry: HistoryEntry, from: string, to: string, index: number | 'now'): HistoryRow => {
      const lot = lotById.get(entry.qcLotId ?? '');

      return {
        level: level.level,
        lotId: entry.qcLotId,
        lotNo: lot?.lot_no || entry.lot || '',
        group: groupByLot.get(entry.qcLotId ?? '') ?? 'Chưa thuộc nhóm',
        mean: entry.mean,
        sd: entry.sd,
        // In giới hạn dưới/trên ĐÚNG như đã lưu ở mức (`level.low`/
        // `level.high`), để trống thì "—" — KHÔNG suy từ Mean ± k·SD, vì đó là
        // dải hiển thị chứ không phải giới hạn đã được phê duyệt.
        low: entry.low ?? null,
        high: entry.high ?? null,
        period: periodLabel(from, to),
        from,
        to,
        source: entry.source || (level.applied === 'lab' ? 'lab' : 'mfg'),
        key: `${level.level}:${entry.qcLotId || ''}:${index}`,
      };
    };
    const currentLot = lotById.get(level.qc_lot_id ?? '');
    const history = parseHistory(level.mean_sd_history_json);
    const lastHistoryAt = history.at(-1)?.at ?? '';
    // Mỗi lần đổi dải có mốc riêng dù giá trị trùng với một dải trước đó.
    const activeFrom = level.mean_sd_effective_from || currentLot?.opened || lastHistoryAt;
    const currentRow = hasCurrent(level)
      ? [build({ mean: level.mean, sd: level.sd, qcLotId: level.qc_lot_id, low: level.low, high: level.high,
        source: level.applied }, activeFrom, currentLot?.exp || '', 'now')]
      : [];
    const past = history.map((entry, index) => {
      const lot = lotById.get(entry.qcLotId ?? '');
      const from = entry.effectiveFrom || lot?.opened || history[index - 1]?.at || '';
      const to = entry.effectiveTo || entry.at || lot?.exp || '';
      return build(entry, from, to, index);
    });
    // Giữ lô đang dùng đầu mỗi mức; các mốc cũ xếp theo ngày bắt đầu hiệu lực
    // giảm dần. Khi trùng/thiếu ngày, mốc ghi sau trong lịch sử đứng trước.
    return [...currentRow, ...past.reverse().sort((a, b) => b.from.localeCompare(a.from))];
  }), [levels, lotById, groupByLot]);

  // Lấy máy theo xét nghiệm đang xem, kể cả máy đã ngừng dùng nhưng còn lịch sử.
  const machines = useMemo(() => {
    const ids = new Set(tests.map(test => test.instrument_id));
    const options = instruments.filter(machine => ids.has(machine.id));
    for (const machine of options) ids.delete(machine.id);
    return [...options, ...Array.from(ids, id => ({ id, name: 'Máy không còn tồn tại' }))];
  }, [instruments, tests]);
  const machineId = selectedTest?.instrument_id;
  // Tất cả panel bao gồm cả xét nghiệm ngoài panel. Khi lọc, giữ thứ tự đã cấu hình.
  const { machineTests, machinePanels } = useMemo(() => {
    const machineTests = tests.filter(test => test.instrument_id === machineId);
    const byId = new Map(machineTests.map(test => [test.id, test]));
    const machinePanels = panels.filter(panel => panel.instrument_id === machineId).map(panel => ({
      ...panel, tests: panel.testIds.map(id => byId.get(id)).filter(test => test !== undefined),
    }));
    return { machineTests, machinePanels };
  }, [machineId, tests, panels]);
  const panel = machinePanels.find(item => item.id === panelId && item.testIds.includes(testId));
  const scope = panel?.tests ?? machineTests;
  const testOptions = useMemo<SearchSelectOption[]>(() => {
    const counts = new Map<string, number>();
    for (const test of scope) counts.set(test.name, (counts.get(test.name) ?? 0) + 1);
    return scope.map(test => ({
      value: test.id,
      label: counts.get(test.name) === 1 || !test.unit ? test.name : `${test.name} · ${test.unit}`,
      keywords: testKeywords(test, levelsByTestId[test.id] ?? EMPTY_LEVELS, lotById, selectedInstrument?.name),
    }));
  }, [scope, selectedInstrument, levelsByTestId, lotById]);

  function selectTest(id: string) {
    setTestId(id);
    setLevelFilter(null);
    setDetail(null);
  }

  function selectMachine(id: string) {
    setPanelId('');
    const scope = tests.filter(test => test.instrument_id === id);
    const key = selectedTest && testCatalogKey(selectedTest);
    const matching = scope.find(test => testCatalogKey(test) === key);
    selectTest(matching?.id ?? scope[0]?.id ?? '');
  }

  function selectPanel(id: string) {
    const next = machinePanels.find(item => item.id === id);
    setPanelId(id);
    selectTest(next && !next.testIds.includes(testId) ? next.tests[0]?.id ?? testId : testId);
  }

  const historyLevels = [...new Set(rows.map((row) => row.level))].sort((a, b) => a - b);
  const activeLevel = levelFilter != null && historyLevels.includes(levelFilter) ? levelFilter : null;
  const visibleRows = activeLevel == null ? rows : rows.filter((row) => row.level === activeLevel);
  const list = useConfigPagination(visibleRows, 'mốc', 'Phân trang lịch sử dữ liệu', `${testId}:${panel?.id ?? ''}:${activeLevel}`);

  // Sắp xếp khi dữ liệu thay đổi, chuyển trang chỉ cần lấy đoạn đang xem.
  const pointsOf = useMemo(() => groupHistoryPoints(points), [points]);
  const detailPoints = useMemo(() => detail
    ? pointsOf(detail).slice().sort((a, b) => compareQcPointOrder(b, a))
    : EMPTY_POINTS, [pointsOf, detail]);
  // Lọc trên toàn bộ lô theo kết luận hiển thị, giữ nguyên số liệu tích luỹ.
  const filteredPoints = useMemo(() => conclusionFilter === 'all' ? detailPoints
    : detailPoints.filter((point) => historyQcConclusion(point).tone === conclusionFilter), [detailPoints, conclusionFilter]);

  return (
    <>
      <div className="panel target-matrix-panel">
        <div className="target-selector history-selector">
          <TableTitle>Lịch sử dữ liệu QC</TableTitle>
          <select aria-label="Máy xét nghiệm" value={machineId ?? ''}
            disabled={!machines.length} onChange={event => selectMachine(event.target.value)}>
            {!machines.length && <option value="">Máy xét nghiệm</option>}
            {machines.map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
          </select>
          <select aria-label="Panel QC" disabled={!machinePanels.length}
            title={panel?.name ?? 'Tất cả panel'} value={panel?.id ?? ''} onChange={event => selectPanel(event.target.value)}>
            <option value="">Tất cả panel</option>
            {machinePanels.map(item => <option key={item.id} value={item.id} disabled={!item.tests.length}>{item.name}</option>)}
          </select>
          <div className="field">
            <SearchSelect key={panel?.id ?? machineId} id="history-test" value={testId} options={testOptions}
              disabled={!testOptions.length} onChange={selectTest}
              ariaLabel="Tìm xét nghiệm" placeholder="Tìm xét nghiệm, số lô…" />
          </div>
          <select aria-label="Lọc theo mức QC" value={activeLevel ?? ''}
            disabled={!historyLevels.length} onChange={event => setLevelFilter(event.target.value ? Number(event.target.value) : null)}>
            <option value="">Tất cả mức</option>
            {historyLevels.map(level => <option key={level} value={level}>Mức {level}</option>)}
          </select>
        </div>
        <div className="rcfg-list" ref={list.scrollRef}>
          {!tests.length ? <EmptyState title="Chưa có xét nghiệm">Tạo xét nghiệm trước, sau đó cấu hình lô và Mean/SD.</EmptyState> : rows.length ? (
            <table className="history-table">
              <thead><tr><th scope="col" className="num">STT</th><th>Mức</th><th>Lô QC / Nhóm lô</th><th className="num">Mean</th><th className="num">Giới hạn dưới</th><th className="num">Giới hạn trên</th><th className="num">SD</th><th>Hiệu lực</th><th>Nguồn</th><th className="num">Điểm QC</th><th scope="col" aria-label="Chi tiết" /></tr></thead>
              <tbody>{list.rows.map((row, index) => (
                <tr key={row.key}>
                  <td className="num">{index + list.from}</td>
                  <td><span className="pill">M{row.level}</span></td>
                  <td><b>{row.lotNo || '—'}</b><div className="hint">{row.group}</div></td>
                  <td className="num">{targetInputText(row.mean, decimals) || '—'}</td>
                  <td className="num">{targetInputText(row.low, decimals) || '—'}</td>
                  <td className="num">{targetInputText(row.high, decimals) || '—'}</td>
                  <td className="num">{targetInputText(row.sd, decimals) || '—'}</td>
                  <td>{row.period}</td>
                  <td><span className={`tag ${row.source === 'lab' ? 'warn' : 'ok'}`}>{row.source === 'lab' ? 'PXN' : 'NSX'}</span></td>
                  <td className="num">{pointsOf(row).length}</td>
                  <td>
                    <RowActionButton kind="detail" title="Xem chi tiết" aria-haspopup="dialog"
                      aria-expanded={detail?.key === row.key}
                      label={`Xem chi tiết mức ${row.level}${row.lotNo ? `, lô ${row.lotNo}` : ''}`}
                      onClick={() => setDetail(row)} />
                  </td>
                </tr>
              ))}</tbody>
            </table>
          ) : <EmptyState title="Chưa có dữ liệu lịch sử">Thiết lập Mean/SD cho xét nghiệm để bắt đầu theo dõi thay đổi.</EmptyState>}
        </div>
      </div>
      {list.footer}
      {detail && (() => {
        const historyEntries = rows.filter(row => row.level === detail.level
          && (detail.lotId ? row.lotId === detail.lotId : !row.lotId && row.lotNo === detail.lotNo));
        const detailPageCount = Math.max(1, Math.ceil(filteredPoints.length / HISTORY_POINT_PAGE));
        const detailPageClamped = Math.min(Math.max(1, detailPage), detailPageCount);
        const detailBounds = pageBounds(detailPageClamped, HISTORY_POINT_PAGE, filteredPoints.length);
        return (
          <Modal
            title={`${selectedTest?.name || ''}${selectedInstrument?.name ? ` · ${selectedInstrument.name}` : ''} · Mức ${detail.level}${detail.lotNo ? ` · Lô ${detail.lotNo}` : ''}`}
            onClose={() => setDetail(null)} size="xl" placement="right" className="rcfg-history-detail-modal"
          >
            <section className="history-detail-block history-meansd-block">
              <h4 id="history-meansd-heading" className="history-detail-heading">Mean/SD đã dùng</h4>
              <div className="history-detail-scroll" role="region" aria-labelledby="history-meansd-heading" tabIndex={0}>
                {historyEntries.length ? (
                  <table className="history-detail-table hist-meansd-table">
                    <thead><tr><th scope="col" className="num">STT</th><th>Lô QC</th><th className="num">Mean</th><th className="num">SD</th><th className="num">Mean tích luỹ</th><th className="num">SD tích luỹ</th><th className="num">CV tích luỹ</th><th>Hiệu lực</th><th>Nguồn</th></tr></thead>
                    <tbody>{historyEntries.map((row, index) => {
                      const vals = pointsOf(row).filter(p => !row.to || p.date <= row.to).map(p => p.val);
                      const st = statsOf(vals);
                      return (
                        <tr key={row.key}>
                          <td className="num">{index + 1}</td>
                          <td><b>{row.lotNo || '—'}</b></td>
                          <td className="num">{targetInputText(row.mean, decimals) || '—'}</td>
                          <td className="num">{targetInputText(row.sd, decimals) || '—'}</td>
                          <td className="num">{st ? fmt(st.mean, decimals) : '—'}</td>
                          <td className="num">{st && st.sd != null ? fmt(st.sd, decimals) : '—'}</td>
                          <td className="num">{st && st.cv != null ? `${st.cv.toFixed(2)}%` : '—'}</td>
                          <td>{row.period}</td>
                          <td><span className={`tag ${row.source === 'lab' ? 'warn' : 'ok'}`}>{row.source === 'lab' ? 'PXN' : 'NSX'}</span></td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                ) : <EmptyState title="Chưa có mốc Mean/SD">Không tìm thấy lịch sử Mean/SD cho lô này.</EmptyState>}
              </div>
            </section>
            <section className="history-detail-block history-points-block">
              <div className="history-points-toolbar">
                <h4 id="history-points-heading">Điểm QC đã nhập ({filteredPoints.length}{conclusionFilter !== 'all' ? `/${detailPoints.length}` : ''})</h4>
                <div className="dayseg compact history-status-filter" role="group" aria-label="Lọc kết luận QC">
                  {QC_CONCLUSION_FILTERS.map((filter) => <button type="button" key={filter.value} className={conclusionFilter === filter.value ? 'on' : ''} aria-pressed={conclusionFilter === filter.value} onClick={() => { setConclusionFilter(filter.value); setDetailPage(1); }}>{filter.label}</button>)}
                </div>
              </div>
              <div className="history-detail-scroll" role="region" aria-labelledby="history-points-heading" tabIndex={0}
                key={`${conclusionFilter}-${detailPageClamped}`}>
                {filteredPoints.length ? (
                  <table className="history-detail-table hist-points-table">
                    <thead><tr><th scope="col" className="num">STT</th><th>Ngày</th><th>Lần chạy</th><th className="num">Giá trị</th><th className="num">Z</th><th className="num">Mean</th><th className="num">SD</th><th>Kết luận QC</th><th>Người thực hiện</th></tr></thead>
                    <tbody>{filteredPoints.slice(detailBounds.from - 1, detailBounds.to).map((point, index) => {
                      // Cùng quy tắc với kết luận Westgard: Mean/SD chốt lúc nhập chỉ
                      // dùng khi có đủ cả cặp. Trước đây lấy `qc_mean` và `qc_sd`
                      // độc lập, nên cùng một điểm có thể ra Z khác trang Nhập QC.
                      const target = pointTarget({ val: point.val, qcMean: point.qc_mean, qcSd: point.qc_sd }, detail.mean, detail.sd);
                      const z = target.z;
                      const mean = target.key ? target.mean : null;
                      const sd = target.key ? target.sd : null;
                      const conclusion = historyQcConclusion(point);
                      return (
                        <tr key={point.id}>
                          <td className="num">{detailBounds.from + index}</td>
                          <td>{vnDate(point.date)}</td>
                          <td>{point.run_id}</td>
                          <td className="num">{qcMeasurement(point.val, decimals)}</td>
                          <td className="num">{qcZText(z, 's')}</td>
                          <td className="num">{mean != null ? fmt(mean, decimals) : '—'}</td>
                          <td className="num">{sd ? fmt(sd, decimals) : '—'}</td>
                          <td><span title={conclusion.title} className={`tag ${conclusion.tone}`}>{conclusion.label}</span>
                            {conclusion.details.map((reason) => <div className="hint" key={reason}>{reason}</div>)}
                          </td>
                          <td>{point.operator_name?.trim() || point.operator_username || '—'}</td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                ) : detailPoints.length ? <EmptyState title="Không có điểm QC phù hợp">Không có điểm QC mang kết luận đã chọn trong lô/mức này.</EmptyState> : <EmptyState title="Chưa có điểm QC">Không có điểm QC nào khớp với lô/mức này.</EmptyState>}
              </div>
              <Pagination footer page={detailPageClamped} pageCount={detailPageCount} {...detailBounds}
                total={filteredPoints.length} unit="điểm" label="Phân trang điểm QC" onPageChange={setDetailPage} />
            </section>
          </Modal>
        );
      })()}
    </>
  );
}


