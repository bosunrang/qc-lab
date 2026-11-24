import type { MethodRun } from '../../../shared/qc-api';
import { DateField } from '../../components/DateField';
import { methodDay } from './method-ui';

export function MethodRunTable({ runs, level, onChange, disabled, tight = false }: {
  runs: MethodRun[]; level: 0 | 1; onChange?: (runs: MethodRun[]) => void; disabled?: boolean; tight?: boolean;
}) {
  function change(index: number, run: MethodRun) {
    onChange?.(runs.map((entry, i) => i === index ? run : entry));
  }
  return <div className={'method-table ' + (tight ? '' : 'method-run-scroll')} tabIndex={0} role="region" aria-label={'Dữ liệu mức ' + (level + 1)}>
    <table className={'method-centered ' + (disabled ? '' : 'method-run-grid')}>
      <thead><tr><th scope="col">Phiên</th><th scope="col">Ngày chạy</th><th scope="col">QC phiên</th>
        {[1, 2, 3, 4, 5].map((i) => <th scope="col" key={i}>Lần {i}</th>)}<th scope="col">Ghi chú phiên</th>
      </tr></thead>
      <tbody>{runs.map((run, index) => {
        const prefix = 'Phiên ' + (index + 1);
        return <tr key={index}>
          <td>{index + 1}</td>
          <td>{disabled ? methodDay(run.date) : <DateField label={'Ngày chạy phiên ' + (index + 1)} className="method-run-date" value={run.date}
            onChange={(date) => change(index, { ...run, date })} />}</td>
          <td>{disabled ? (run.qc === 'pass' ? 'Đạt' : run.qc === 'fail' ? 'Không đạt' : '—') : <select aria-label={prefix + ' QC'} value={run.qc} onChange={(event) => change(index, { ...run, qc: event.target.value as MethodRun['qc'] })}>
            <option value="">Chọn</option><option value="pass">Đạt</option><option value="fail">Không đạt</option>
          </select>}</td>
          {run.values[level].map((value, col) => <td key={col}>
            {disabled ? value || '—' : <input aria-label={prefix + ' mức ' + (level + 1) + ' lần ' + (col + 1)} value={value} inputMode="decimal" maxLength={24}
              onChange={(event) => {
                const values: MethodRun['values'] = [...run.values];
                values[level] = values[level].map((cell, i) => i === col ? event.target.value : cell);
                change(index, { ...run, values });
              }} />}
          </td>)}
          <td>{disabled ? run.note || '—' : <textarea aria-label={prefix + ' ghi chú'} value={run.note} maxLength={500} rows={1} onChange={(event) => change(index, { ...run, note: event.target.value })} />}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
