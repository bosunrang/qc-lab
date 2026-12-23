import { useMemo, useRef } from 'react';
import { DateField } from '../../components/DateField';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import type { FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';
import { invalidWestgardRange, westgardDateRange, WESTGARD_DAY_PRESETS, type WestgardDateRange, type WestgardDatePreset } from '../../lib/westgard-date-range';
import { isoLocalDate } from '../../../main/domain/local-date';

export function WestgardDateFilter({ range, onChange, today = isoLocalDate(), entry = false }: {
  range: WestgardDateRange; onChange: (range: WestgardDateRange, preset?: WestgardDatePreset) => void;
  today?: string; entry?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fromId = 'wg-lj-from', toId = 'wg-lj-to';
  const error = useMemo<FormError | null>(() => invalidWestgardRange(range)
    ? { message: 'Đến ngày phải bằng hoặc sau Từ ngày.', fields: [toId] } : null, [range, toId]);
  const errorId = useInvalidField(rootRef, error);
  return <div className={entry ? "wg-date-filter lj-filter" : "wg-date-filter"} role="group" aria-label="Khoảng ngày Levey-Jennings" ref={rootRef}>
    <label className="lj-date-field" htmlFor={fromId} data-field-container>
      <span className="hint">Từ ngày</span>
      <DateField id={fromId} ariaLabel="Từ ngày" value={range.from} onChange={(from) => { if (from !== range.from) onChange({ ...range, from }); }} />
    </label>
    <label className="lj-date-field" htmlFor={toId} data-field-container>
      <span className="hint">Đến ngày</span>
      <DateField id={toId} ariaLabel="Đến ngày" value={range.to} onChange={(to) => { if (to !== range.to) onChange({ ...range, to }); }} />
    </label>
    <div className="dayseg wg-date-presets" role="group" aria-label={entry ? "Khoảng ngày của biểu đồ" : "Chọn nhanh khoảng ngày"}>
      {WESTGARD_DAY_PRESETS.map((days) => {
        const next = westgardDateRange(days, today);
        const active = next.from === range.from && next.to === range.to;
        return <button type="button" key={days} className={active ? 'on' : ''} aria-pressed={active}
          onClick={() => onChange(next, days)}>{days} ngày</button>;
      })}
    </div>
    <FormErrorMessage rootRef={rootRef} error={error} id={errorId} />
  </div>;
}
