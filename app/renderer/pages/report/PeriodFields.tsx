const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/** Biên bản và thao tác khoá cùng trỏ đến một kỳ. Giữ nguyên tháng khi đổi năm. */
export function PeriodFields({ prefix, ym, thisMonth, disabled, onChange }: {
  prefix: 'review' | 'report-lock'; ym: string; thisMonth: string; disabled?: boolean; onChange: (ym: string) => void;
}) {
  const [year, month] = ym.split('-');
  const years = Array.from({ length: 4 }, (_, i) => Number(thisMonth.slice(0, 4)) - 3 + i);
  return <>
    <div className="field">
      <label htmlFor={prefix + '-month'}>Tháng</label>
      <select id={prefix + '-month'} disabled={disabled} value={Number(month)}
        onChange={e => onChange(year + '-' + e.target.value.padStart(2, '0'))}>
        {MONTHS.map(m => <option value={m} key={m} disabled={year + '-' + String(m).padStart(2, '0') > thisMonth}>Tháng {m}</option>)}
      </select>
    </div>
    <div className="field">
      <label htmlFor={prefix + '-year'}>Năm</label>
      <select id={prefix + '-year'} disabled={disabled} value={year} onChange={e => {
        const next = e.target.value + '-' + month;
        onChange(next > thisMonth ? thisMonth : next);
      }}>
        {years.map(y => <option value={y} key={y}>{y}</option>)}
      </select>
    </div>
  </>;
}
