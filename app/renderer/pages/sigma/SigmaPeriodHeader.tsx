import { useEffect, useMemo, useState } from 'react';
import type { SigmaPeriodView } from '../../../shared/qc-api';
import { ChevronDownIcon, DownloadIcon, SpreadsheetIcon, TrashIcon } from '../../components/BtnIcons';
import { PrintIcon } from '../../components/PrintIcon';
import { MoreActions } from '../../components/MoreActions';
import { vnPeriod } from './shared';

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
const ALL = { month: '', year: '' };

/** Bộ lọc chỉ giới hạn các dòng trong bảng. Kỳ được chọn điều khiển cả
 * Tình trạng, Thiết kế QC và MU. Biểu đồ và báo cáo tổng hợp giữ đủ lịch sử. */
export function useSigmaHistory(testId: string, periods: SigmaPeriodView[]) {
  const [selectedId, select] = useState<string | null>(null);
  const [filters, setFilters] = useState<typeof ALL | null>(null);
  const { month, year } = filters ?? ALL;
  const years = useMemo(() => {
    const values = new Set(periods.map(p => p.period.slice(0, 4)));
    // Năm đang lọc có thể vừa bị xoá kỳ cuối cùng từ máy khác.
    if (year) values.add(year);
    return [...values].sort().reverse();
  }, [periods, year]);
  const visible = useMemo(() => !month && !year ? periods : periods.filter(p =>
    (!month || p.period.slice(5) === month) && (!year || p.period.startsWith(year + '-'))
  ), [periods, month, year]);
  const selected = visible.find(p => p.id === selectedId) ?? visible.at(-1);
  const shownId = selected?.id;
  useEffect(() => { select(null); setFilters(null); }, [testId]);
  useEffect(() => {
    if (shownId && shownId !== selectedId) select(shownId);
  }, [shownId, selectedId]);

  function selectAdded(added: SigmaPeriodView) {
    select(added.id);
    setFilters(old => old && {
      month: old.month === added.period.slice(5) ? old.month : '',
      year: old.year === added.period.slice(0, 4) ? old.year : '',
    });
  }
  return { hasPeriods: periods.length > 0, visible, selected, select, selectAdded, filters, setFilters, years, clear: () => setFilters(ALL) };
}

interface HeaderProps {
  history: ReturnType<typeof useSigmaHistory>;
  stale: boolean;
  onAdd?: () => void;
  onRemove?: () => Promise<void>;
  onPrint: () => Promise<void>;
  onExport: () => Promise<void>;
  onPrintAll: () => Promise<void>;
  onExportAll: () => Promise<void>;
}

export function SigmaPeriodHeader({ history, stale, onAdd, onRemove, onPrint, onExport, onPrintAll, onExportAll }: HeaderProps) {
  const { selected, years, filters, setFilters } = history;
  const label = selected && vnPeriod(selected.period);
  return <div className="sg-data-head">
    <h2 className="panel-title">Số liệu theo kỳ</h2>
    {history.hasPeriods && <div className="sg-data-head-actions">
      {filters && <div className="sg-period-history-filter">
        <select value={filters.month} onChange={e => setFilters({ ...filters, month: e.target.value })} aria-label="Lọc lịch sử theo tháng" title="Lọc theo tháng">
          <option value="">Tất cả tháng</option>
          {MONTHS.map(month => <option key={month} value={month}>Tháng {month}</option>)}
        </select>
        <select value={filters.year} onChange={e => setFilters({ ...filters, year: e.target.value })} aria-label="Lọc lịch sử theo năm" title="Lọc theo năm">
          <option value="">Tất cả năm</option>
          {years.map(year => <option key={year} value={year}>{year}</option>)}
        </select>
      </div>}
      <MoreActions label="Xuất báo cáo" items={[
        ...(selected ? [
          { label: `PDF kỳ ${label}`, icon: <PrintIcon />, disabled: stale, run: onPrint },
          { label: `Excel kỳ ${label}`, icon: <SpreadsheetIcon />, disabled: stale, run: onExport },
        ] : []),
        { label: 'PDF tổng hợp các kỳ', icon: <PrintIcon />, separate: !!selected, disabled: stale, run: onPrintAll },
        { label: 'Excel tổng hợp các kỳ', icon: <SpreadsheetIcon />, disabled: stale, run: onExportAll },
      ]}><DownloadIcon />Xuất báo cáo<ChevronDownIcon /></MoreActions>
      {onAdd && <button className="btn teal" onClick={onAdd}>+ Thêm kỳ</button>}
      <MoreActions label="Tuỳ chọn kỳ Sigma" items={[
        { label: filters ? 'Đóng bộ lọc và xem tất cả' : 'Lọc theo tháng và năm', icon: <ChevronDownIcon />,
          run: () => setFilters(filters ? null : ALL) },
        ...(onRemove && selected ? [{
          label: `Xoá kỳ ${label}`, icon: <TrashIcon />, separate: true, danger: true, run: onRemove,
        }] : []),
      ]} />
    </div>}
  </div>;
}
