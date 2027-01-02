import { useState } from 'react';
import { viDate } from '../../../main/domain/local-date';
import { EmptyState } from '../../components/EmptyState';
import { QcProgress } from './QcProgress';
import { qcPassPeriod, qcPassRateText, type buildDashboardViewModel } from '../../view-models/dashboard-view-model';

type Days = ReturnType<typeof buildDashboardViewModel>['daily'];
const periodLabel = (days: number) => days === 1 ? 'Hôm nay' : days + ' ngày';

function Trend({ days }: { days: Days }) {
  const rates = days.flatMap(day => day.rate === null ? [] : [day.rate]);
  const trendLabel = 'Xu hướng ' + days.length + ' ngày gần nhất';
  if (!rates.length) return <EmptyState size="compact" title={trendLabel}>Chưa có điểm được đánh giá trong khoảng này</EmptyState>;
  const step = Math.max(2, Math.ceil((100 - Math.min(...rates)) / 2));
  const x = (i: number) => 100 * i / (days.length - 1);
  const y = (rate: number) => (100 - rate) * 50 / step;
  return <div className="dash-plot" role="group" aria-label={'Tỷ lệ đạt theo ngày trong ' + days.length + ' ngày gần nhất'}>
    <span className="dash-trend-caption">{trendLabel}</span>
    {[0, 1, 2].map(i => <div className="dash-guide" key={i} style={{ top: i * 50 + '%' }}><span>{100 - step * i}%</span></div>)}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {days.map(({ rate, date }, i) => {
        const prev = days[i - 1]?.rate;
        if (prev == null || rate == null) return null;
        return <line key={date} x1={x(i - 1)} x2={x(i)} y1={y(prev)} y2={y(rate)} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
    {days.map(({ rate, date, passed, evaluated, warnings, rejected }, i) => {
      const label = viDate(date).slice(0, 5);
      const caption = rate === null ? label + ' · Chưa có điểm đánh giá' : label + ' · ' + qcPassRateText(rate) + ' (' + passed + '/' + evaluated + ')'
        + (rejected === null ? '' : ' · Cảnh báo ' + warnings + ' · Bị loại ' + rejected);
      return <div className="dash-day" key={date} style={{ left: x(i) + '%' }}>
        {rate !== null ? <span className="dash-dot" style={{ top: y(rate) + '%' }} title={caption} role="img" aria-label={caption} />
          : <span className="sr-only">{caption}</span>}
        {(i === 0 || i === days.length - 1) &&
          <span className="dash-date">{label}</span>}
      </div>;
    })}
  </div>;
}

export function DailyPassChart({ daily }: { daily: Days }) {
  const [period, setPeriod] = useState(1);
  const { days, trendDays, rate, passed, evaluated, warnings, rejected } = qcPassPeriod(daily, period);
  const label = periodLabel(period);
  const summary = rate === null ? 'Chưa có điểm được đánh giá' : passed + '/' + evaluated + ' điểm đạt';
  const range = period === 1 ? viDate(days[0].date) : viDate(days[0].date) + ' – ' + viDate(days[days.length - 1].date);
  return <section className="panel dash-trend">
    <div className="panel-head">
      <h2 className="panel-title" title="Tỷ lệ trong kỳ bằng số điểm đạt chia cho tổng số điểm đã đánh giá của lô đang dùng. Điểm cảnh báo và điểm thuộc lần chạy bị loại không tính vào số đạt.">Tỷ lệ điểm QC đạt</h2>
      <div className="dayseg compact" role="group" aria-label="Khoảng theo dõi QC">
        {[1, 7, 14, 30].map(n => <button key={n} type="button" className={period === n ? 'on' : ''}
          title={n === 1 ? 'Tổng hợp hôm nay và xem xu hướng 7 ngày gần nhất' : undefined}
          aria-pressed={period === n} onClick={() => setPeriod(n)}>{periodLabel(n)}</button>)}
      </div>
    </div>
    <div className="dash-trend-body">
      <div className="dash-rate" aria-live="polite" aria-atomic="true">
        <strong title={label + ' · ' + summary}>{qcPassRateText(rate)}</strong>
        <span className="dash-rate-period" title={range}>{label}</span>
        {rate === null || rejected === null || warnings === null
          ? <span className="dash-rate-note">{summary}</span>
          : <QcProgress total={evaluated} periodLabel={label + ' · ' + range}
              counts={{ ok: passed, warn: warnings, rej: rejected, unevaluated: 0 }} />}
      </div>
      <Trend days={trendDays} />
    </div>
  </section>;
}
