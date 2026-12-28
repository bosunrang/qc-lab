import { Fragment } from 'react';
import type { NceMissingItem, NceReleasePreview, NceRunRow } from '../../../shared/qc-api';
import { nceRunMembers } from '../../../main/domain/nce/rerun';
import type { NceRunSnapshot } from '../../../main/domain/nce/types';
import { qcZText } from '../../lib/westgard-view';
import { useManageStore } from '../../store/manage-store';
import { nceStages, stageForMissing } from './workflow';

/** Dùng thứ tự bước của chính hồ sơ. Ngoại kiểm liên kết có sáu bước. */
export function ReleasePrerequisites({ items, eqa, onMissing }: {
  items: NceMissingItem[]; eqa: boolean; onMissing: (item: NceMissingItem) => void;
}) {
  const stages = nceStages(eqa);
  const links = stages.flatMap(({ id, label }, index) => {
    const issues = items.filter(item => stageForMissing(item, eqa) === id);
    return id !== 'release' && issues.length ? [{ id, label, number: index + 1, issues }] : [];
  });
  if (!links.length) return null;
  return <div className="nce-release-prerequisites">
    <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" /><path d="M12 7v6m0 3v.25" />
    </svg>
    <span>Cần hoàn tất</span>
    {links.map(({ id, number, label, issues }, i) => (
      <Fragment key={id}>
        {i > 0 && (i === links.length - 1 ? ' và ' : ', ')}
        <button type="button" aria-label={`Bước ${number} · ${label}`} title={issues.map(item => item.message).join(' ')}
          onClick={() => onMissing(issues[0])}>bước {number}</button>
      </Fragment>
    ))}
  </div>;
}

const verdictText = { ok: 'Đạt', warn: 'Cảnh báo', rej: 'Bị loại', none: 'Chưa đánh giá' };

/** Chỉ bổ sung hàng trống khi main báo thiếu mức. Không suy ra lô hoặc giá trị của lần chưa đo. */
function missingRows(preview: NceReleasePreview, trigger?: NceRunRow) {
  if (!trigger || !preview.problems.some(p => p.code === 'rerun-missing-level')) return [];
  try {
    const points = nceRunMembers(JSON.parse(trigger.snapshot_json) as NceRunSnapshot);
    const present = new Set(preview.points.map(p => p.level));
    return [...new Set(points.map(p => p.level))].filter(level => !present.has(level));
  } catch { return []; }
}

export function ReleasePreview({ preview, testId, trigger }: {
  preview: NceReleasePreview; testId: string | null; trigger?: NceRunRow;
}) {
  const test = useManageStore(state => state.tests.find(t => t.id === testId));
  const active = preview.points.filter(p => !p.voided);
  const rejected = active.filter(p => p.verdict === 'rej');
  const missing = missingRows(preview, trigger);
  const count = new Set(active.map(p => p.level)).size;
  const summary = rejected.length ? `Mức ${rejected.map(p => p.level).join(', ')} bị loại`
    : missing.length ? `Thiếu mức ${missing.join(', ')}`
    : preview.problems.some(p => p.code === 'rerun-missing-level') ? 'Thiếu mức QC'
    : !preview.ok ? 'Chưa đạt yêu cầu'
    : active.some(p => p.verdict === 'warn') ? 'Có cảnh báo'
    : preview.warnings.length ? 'Cần đối chiếu' : `${count}/${count} mức đạt`;
  const tone = rejected.length ? 'rej' : !preview.ok || preview.warnings.length || active.some(p => p.verdict === 'warn') ? 'warn' : 'ok';
  const rows = [...preview.points.map(point => ({ level: point.level, point })), ...missing.map(level => ({ level, point: null }))]
    .sort((a, b) => a.level - b.level);
  return <>
    <div className="nce-release-stage-heading">
      <h3>Kết quả QC xác minh</h3>
      <span role="status" className={`nce-release-result is-${tone}`}>{summary}</span>
    </div>
    <div className="nce-release-preview">
      {rows.length > 0 && <div className="nce-release-evidence-table">
        <table className="nce-table nce-snapshot-table" aria-label="Kết quả xác minh theo mức QC">
          <thead><tr>
            <th scope="col">Mức</th><th scope="col">Lô QC</th>
            <th scope="col">Giá trị{test?.unit && ` (${test.unit})`}</th>
            <th scope="col">z</th><th scope="col">Luật</th><th scope="col">Kết luận</th>
          </tr></thead>
          <tbody>{rows.map(({ level, point }, index) => {
            const kind = !point ? 'warn' : point.voided ? 'none' : point.verdict;
            const label = !point ? 'Thiếu' : point.voided ? 'Đã huỷ' : verdictText[point.verdict];
            // Chỉ thêm số 0 theo cấu hình nếu không làm tròn mất dữ liệu QC.
            const formatted = point && test ? point.val.toFixed(test.decimal_places) : null;
            return <tr key={index}>
              <td>Mức {level}</td><td>{point?.lot || '—'}</td>
              <td className="table-emphasis">{formatted && Number(formatted) === point?.val ? formatted : point?.val ?? '—'}</td>
              <td>{point ? qcZText(point.z) : '—'}</td><td>{point?.rules.join(', ') || '—'}</td>
              <td className={`nce-release-result is-${kind}`}>{label}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      {preview.warnings.length > 0 && <div className="alert warn"><ul className="nce-list">{preview.warnings.map(w => <li key={w.code}>{w.message}</li>)}</ul></div>}
      {!preview.ok && <div className="alert rej"><ul className="nce-list">{preview.problems.map(p => <li key={p.message}>{p.message}</li>)}</ul></div>}
      {preview.impact_problems.length > 0 && <div className="alert rej"><ul className="nce-list">{preview.impact_problems.map(p => <li key={p.code}>{p.message}</li>)}</ul></div>}
    </div>
  </>;
}
