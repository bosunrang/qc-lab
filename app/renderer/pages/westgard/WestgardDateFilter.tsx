import { useMemo, useRef } from 'react';
import { CalendarIcon, DateField } from '../../components/DateField';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import type { FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';
import { invalidWestgardRange, westgardDateRange, WESTGARD_DAY_PRESETS, type WestgardDateRange, type WestgardDatePreset, type WestgardPeriod } from '../../lib/westgard-date-range';
import { isoLocalDate } from '../../../main/domain/local-date';

type DateFilterProps = { range: WestgardDateRange; today?: string } & (
  | { entry: true; onChange: (range: WestgardDateRange, preset?: WestgardDatePreset) => void }
  | { entry?: false; cusum?: boolean; period: WestgardPeriod; onChange: (period: WestgardPeriod) => void }
);

export function WestgardDateFilter(props: DateFilterProps) {
  const { range, onChange, today = isoLocalDate() } = props;
  const entry = props.entry;
  const cusum = !entry && props.cusum;
  const custom = !entry && typeof props.period === 'object';
  const rootRef = useRef<HTMLDivElement>(null);
  const prefix = cusum ? 'wg-cusum' : 'wg-lj';
  const fromId = prefix + '-from', toId = prefix + '-to';
  const error = useMemo<FormError | null>(() => invalidWestgardRange(range)
    ? { message: 'Đến ngày phải bằng hoặc sau Từ ngày.', fields: [toId] } : null, [range, toId]);
  const errorId = useInvalidField(rootRef, error);
  return <div className={entry ? "wg-date-filter lj-filter" : "wg-date-filter"} role="group" aria-label={cusum ? 'Khoảng ngày CUSUM' : 'Khoảng ngày Levey-Jennings'} ref={rootRef}>
    {(entry || custom) && <>
      <label className="lj-date-field" htmlFor={fromId} data-field-container>
        <span className="hint">Từ ngày</span>
        <DateField id={fromId} ariaLabel="Từ ngày" value={range.from} onChange={(from) => { if (from !== range.from) onChange({ ...range, from }); }} />
      </label>
      <label className="lj-date-field" htmlFor={toId} data-field-container>
        <span className="hint">Đến ngày</span>
        <DateField id={toId} ariaLabel="Đến ngày" value={range.to} onChange={(to) => { if (to !== range.to) onChange({ ...range, to }); }} />
      </label>
    </>}
    {entry ? <div className="dayseg wg-date-presets" role="group" aria-label="Khoảng ngày của biểu đồ">
      {WESTGARD_DAY_PRESETS.map((days) => {
        const next = westgardDateRange(days, today);
        const active = next.from === range.from && next.to === range.to;
        return <button type="button" key={days} className={active ? 'on' : ''} aria-pressed={active}
          onClick={() => props.onChange(next, days)}>{days} ngày</button>;
      })}
    </div> : <div className="wg-period">
      <select aria-label="Chọn khoảng ngày" value={typeof props.period === 'object' ? 'custom' : props.period}
        onChange={event => {
          const value = event.target.value;
          if (value === 'custom') return props.onChange(range);
          if (value === 'all') return props.onChange('all');
          const days = WESTGARD_DAY_PRESETS.find(day => String(day) === value);
          if (days) props.onChange(days);
        }}>
        {WESTGARD_DAY_PRESETS.map(days => <option key={days} value={days}>{days} ngày</option>)}
        <option value="all">Toàn bộ</option>
        <option value="custom">Tuỳ chỉnh</option>
      </select>
      <CalendarIcon />
    </div>}
    <FormErrorMessage rootRef={rootRef} error={error} id={errorId} />
  </div>;
}
