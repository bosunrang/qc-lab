// Hộp thoại chọn CV IQC theo lô (cohort) và xác nhận rà soát của trang Six Sigma.
import { useMemo, useState } from 'react';
import { Modal } from '../../components/Modal';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { cohortStatusLabel, cohortStatusTone, vnDate, vnPeriod } from './shared';
import type { SigmaCohortView, SigmaPeriodView } from '../../../shared/qc-api';
import { AsyncButton } from '../../components/AsyncButton';
import type { CohortChoices } from './sigma-period-changes';

function usable(cohort: SigmaCohortView): cohort is SigmaCohortView & { cv: number } {
  return cohort.n >= 2 && cohort.cv != null && Number.isFinite(cohort.cv) && cohort.cv > 0;
}

export function CohortModal({ period, cohorts, onClose, onSubmit }: {
  period: SigmaPeriodView; cohorts: SigmaCohortView[]; onClose: () => void;
  onSubmit: (choices: CohortChoices, cohortReviewed: boolean) => Promise<{ ok: boolean; error?: { message: string } }>;
}) {
  const byLevel = useMemo(() => new Map(period.levels.map((level) => [level.level, cohorts.filter((cohort) => cohort.level === level.level)])), [period.levels, cohorts]);
  const [choices, setChoices] = useState<Record<number, string | undefined>>(() => Object.fromEntries(period.levels.map(level => {
    // CV nhập tay chỉ bị thay khi người dùng chủ động chọn lô cho mức đó.
    if (level.cvSource !== 'iqc-cohort' && level.cv != null) return [level.level, undefined];
    const available = byLevel.get(level.level)?.filter(usable);
    const choice = level.sourceLot ? available?.find(c => c.lot === level.sourceLot) : available?.at(-1);
    return [level.level, choice?.lot];
  })));
  const selected: CohortChoices = {};
  const changed: string[] = [], kept: string[] = [];
  for (const { level } of period.levels) {
    const cohort = byLevel.get(level)?.find(c => c.lot === choices[level]);
    if (cohort && usable(cohort)) {
      selected[level] = cohort;
      changed.push(`Mức ${level} (lô ${cohort.lot || '—'})`);
    } else kept.push(`Mức ${level}`);
  }
  const summary = changed.length ? `Nạp CV cho ${changed.join(', ')}.${kept.length ? ` Giữ nguyên ${kept.join(', ')}.` : ''}` : 'Chưa chọn lô nào để nạp CV.';
  async function submit() {
    if (!changed.length) return;
    const confirmed = await confirmDialog(
      `${summary}\n\nXác nhận bạn đã rà soát biểu đồ IQC/Westgard, xử lý các sự cố liên quan và chọn các lô đại diện theo SOP. Hệ thống sẽ lưu tên và thời điểm xác nhận.`,
      { title: 'Xác nhận rà soát IQC', confirmLabel: 'Xác nhận và dùng dữ liệu', cancelAsBack: true, danger: false },
    );
    if (!confirmed) return;
    const result = await onSubmit(selected, true);
    if (!result.ok) await errorDialog(result.error?.message || 'Không thể nạp CV từ IQC.', { title: 'Không thể dùng dữ liệu IQC' });
  }
  return <Modal title={`Chọn dữ liệu CV IQC theo lô — Kỳ ${vnPeriod(period.period)}`} onClose={onClose} size="lg" placement="right" className="sg-data-drawer"
    footer={<><button className="btn ghost" onClick={onClose}>Huỷ</button><AsyncButton className="btn teal" disabled={!changed.length} onClick={submit}>Dùng dữ liệu đã chọn</AsyncButton></>}>
    <div className="sg-cohort-table-wrap"><table className="sg-cohort-table"><thead><tr><th className="sg-cohort-level">Mức</th><th>Lô QC</th><th>Khoảng dữ liệu</th><th className="num">n</th><th className="num">CV</th><th>Trạng thái</th></tr></thead><tbody>
      {period.levels.flatMap((level) => {
        const rows = byLevel.get(level.level) || [];
        if (!rows.length) return <tr key={level.level}><td className="table-emphasis">Mức {level.level}</td><td colSpan={5} className="hint">Chưa có điểm IQC hợp lệ theo lô trong kỳ này.</td></tr>;
        const keep = <tr key={level.level + ':keep'}>
          <td className="sg-cohort-level">Mức {level.level}</td>
          <td>
            <label>
              <input type="radio" name={`cohort-${level.level}`} checked={choices[level.level] == null}
                onChange={() => setChoices((old) => ({ ...old, [level.level]: undefined }))} />
              Giữ nguyên
            </label>
          </td>
          <td>{level.cvSource === 'iqc-cohort' ? `Lô ${level.sourceLot || '—'}` : level.cv != null ? 'Nhập tay' : '—'}</td>
          <td className="num">{level.cohortN ?? '—'}</td>
          <td className="num">{level.cv != null ? `${level.cv.toFixed(2)}%` : '—'}</td>
          <td />
        </tr>;
        return [keep, ...rows.map((cohort) => (
          <tr key={`${level.level}:${cohort.lot}:${cohort.start}`}>
            <td className="sg-cohort-level" />
            <td>
              <label>
                <input type="radio" disabled={!usable(cohort)} name={`cohort-${level.level}`} checked={choices[level.level] === cohort.lot}
                  onChange={() => setChoices((old) => ({ ...old, [level.level]: cohort.lot }))} />
                Lô {cohort.lot || '—'}
              </label>
            </td>
            <td>
              {vnDate(cohort.start)}–{vnDate(cohort.end)}
              {cohort.excluded.resolved > 0 && <span className="hint-inline sg-cohort-excluded" title="Điểm thuộc lần chạy bị loại đã đóng hồ sơ NCE">Bỏ {cohort.excluded.resolved} điểm đã xử lý</span>}
            </td>
            <td className="num">{cohort.n}</td>
            <td className="num">{usable(cohort) ? `${cohort.cv.toFixed(2)}%` : '—'}</td>
            <td>
              <span className={`tag ${cohortStatusTone(cohort.status)}`}>{cohortStatusLabel(cohort.status)}</span>
              {cohort.issues.length ? <div className="sg-cohort-issue">{cohort.issues.join(' · ')}</div> : null}
            </td>
          </tr>
        ))];
      })}
    </tbody></table></div>
    <p role="status">{summary}</p>
  </Modal>;
}
