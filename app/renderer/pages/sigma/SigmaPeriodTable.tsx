import { Fragment } from 'react';
import type { SigmaLevelResult, SigmaPeriodView } from '../../../shared/qc-api';
import { Pagination, pageBounds } from '../../components/Pagination';
import { CalcIcon, DownloadIcon } from '../../components/BtnIcons';
import { formatSigma } from '../../lib/sigma-scale';
import { levelAt, sigmaLevels } from '../../lib/sigma-workflow';
import { SigmaPercentInput } from './SigmaPercentInput';
import type { createSigmaEditQueue } from './sigma-edit-queue';
import { editablePercent, type CommitPercent } from './sigma-period-changes';
import { groupedNumber, missingSigmaInputs, sigmaZone, vnDate, vnPeriod } from './shared';

const PAGE_SIZE = 6;

interface TableProps {
  periods: SigmaPeriodView[];
  selected: SigmaPeriodView;
  unit: string;
  writable: boolean;
  onSelect: (id: string) => void;
  onCohorts: () => void;
  onBias: (level: number) => void;
  beginEdit: ReturnType<typeof createSigmaEditQueue>;
  onCommit: CommitPercent;
}

function LevelIdentity({ lv, period, unit }: { lv?: SigmaLevelResult; period: SigmaPeriodView; unit: string }) {
  if (!lv) return null;
  const conversion = lv.teaConversion;
  const mean = conversion ? conversion.targetMean : lv.targetMean;
  const meanText = mean != null ? `${groupedNumber(mean, 0, 6)} ${conversion?.unit || unit}`.trim() : 'Chưa lưu Mean';
  return <span className="sg-level-identity" title={`Số liệu kỳ ${vnPeriod(period.period)}`}>
    <span>{conversion ? 'TEa% quy đổi' : 'TEa%'}: {lv.tea != null ? `${lv.tea.toFixed(2)}%` : 'Chưa có'}</span>
    {(conversion || period.teaSource === 'clia') && <span>{conversion ? 'Mean quy đổi' : 'Mean mục tiêu'}: {meanText}</span>}
  </span>;
}

function CurrentLevel({ lv, table }: { lv: SigmaLevelResult; table: TableProps }) {
  const { selected: period, writable, onCohorts, onBias, beginEdit, onCommit } = table;
  const zone = sigmaZone(lv.sigma?.sigma);
  const month = vnPeriod(period.period);
  const biasSource = lv.eqaRounds.length
    ? `${lv.eqaRounds.length} ${lv.eqaRounds.some(r => r.eqaResultId) ? 'mẫu ngoại kiểm' : 'vòng EQA'} · TB có dấu`
    : 'Nhập tay';
  return <>
    <td className="sg-group-start">
      <SigmaPercentInput kind="cv" period={period} level={lv.level} value={lv.cv}
        disabled={!writable || lv.targetMean === 0} beginEdit={beginEdit} onCommit={onCommit}>
        {writable && <button type="button" className="sg-percent-action" aria-label="Nạp lô"
          title={`Chọn CV IQC theo lô cho Kỳ ${month}`} onClick={onCohorts}><DownloadIcon /></button>}
      </SigmaPercentInput>
      {lv.cvSource === 'iqc-cohort' ? <>
        <div className="sg-level-source" title={`${vnDate(lv.sourceStart)}–${vnDate(lv.sourceEnd)}`}>Lô {lv.sourceLot || '—'} · n={lv.cohortN ?? 0}</div>
        <div className="sg-level-source">{lv.cohortStale ? 'Dữ liệu nền đã đổi — cần nạp lại' : lv.cohortReviewed ? `Đã rà soát: ${lv.cohortReviewBy}` : 'Chưa xác nhận rà soát IQC'}</div>
      </> : <div className="sg-level-source">Nhập tay</div>}
    </td>
    <td>
      <SigmaPercentInput kind="bias" period={period} level={lv.level} value={lv.biasEqa}
        disabled={!writable} beginEdit={beginEdit} onCommit={onCommit}>
        {writable && <button type="button" className="sg-percent-action" aria-label="Chi tiết"
          title={`Nhập hoặc rà soát các vòng EQA/EQC cho mức ${lv.level}`} onClick={() => onBias(lv.level)}><CalcIcon /></button>}
      </SigmaPercentInput>
      <div className="sg-level-source">{biasSource}</div>
      {lv.eqaSourceIssue && <div className="sg-level-source" role="alert">{lv.eqaSourceIssue} Đang hiển thị Bias đã lưu.</div>}
    </td>
    <td className="sg-level-sigma">
      <b style={{ color: zone.c }}>{formatSigma(lv.sigma?.sigma)}</b>
      <span style={{ color: zone.c }}>{lv.sigma ? zone.label : lv.cvIssue ?? `Thiếu ${missingSigmaInputs(lv).join(', ')}`}</span>
    </td>
  </>;
}

function LevelCells({ level, table }: { level?: SigmaLevelResult; table?: TableProps }) {
  if (!level) return <td className="sg-group-start hint" colSpan={3}>Không có mức này</td>;
  if (table) return <CurrentLevel lv={level} table={table} />;
  const missing = missingSigmaInputs(level);
  const issue = level.cvIssue || (missing.length ? `Thiếu ${missing.join(', ')}` : 'Chưa đủ dữ liệu');
  if (level.cv == null && level.biasEqa == null) {
    return <td className="sg-group-start hint" colSpan={3} title={issue}>{level.cvIssue || 'Chưa đủ dữ liệu'}</td>;
  }
  const zone = sigmaZone(level.sigma?.sigma);
  return <>
    <td className="sg-group-start">{editablePercent(level.cv) || '—'}
      {level.cohortStale && <div className="hint">Cần nạp lại</div>}
    </td>
    <td>{editablePercent(level.biasEqa) || '—'}
      {level.eqaSourceIssue && <div className="hint" title={level.eqaSourceIssue}>Cần rà soát Bias</div>}
    </td>
    <td>{level.sigma
      ? <b style={{ color: zone.c }} title={zone.label}>{formatSigma(level.sigma.sigma)}</b>
      : <span className="hint">{issue}</span>}</td>
  </>;
}

export function SigmaPeriodTable(props: TableProps) {
  const { periods, selected, onSelect } = props;
  const levels = sigmaLevels(periods);
  const rows = [...periods].reverse();
  const page = Math.floor(rows.indexOf(selected) / PAGE_SIZE) + 1;
  const bounds = pageBounds(page, PAGE_SIZE, rows.length);
  return <>
    <div className="sg-period-workspace">
      <div className="sg-period-scroll">
        <table className="sg-period-table" data-levels={levels.length} aria-label="Số liệu Sigma theo kỳ">
          <thead>
            <tr>
              <th className="sg-month" scope="col" rowSpan={2}>Kỳ</th>
              {levels.map(level => <th key={level} className="sg-group-start" colSpan={3} scope="colgroup">
                <div className="sg-level-heading">
                  <span className="sg-level-name">Mức {level}</span>
                  <LevelIdentity lv={levelAt(selected, level)} period={selected} unit={props.unit} />
                </div>
              </th>)}
            </tr>
            <tr>{levels.map(level => <Fragment key={level}>
              <th className="sg-group-start" scope="col" title="CV IQC">CV%</th>
              <th scope="col" title="Bias EQA/EQC">Bias%</th>
              <th scope="col">Sigma</th>
            </Fragment>)}</tr>
          </thead>
          <tbody>{rows.slice(bounds.from - 1, bounds.to).map(p => {
            const active = selected.id === p.id;
            const month = vnPeriod(p.period);
            return <tr key={p.id} className={active ? 'is-selected' : undefined} onClick={active ? undefined : () => onSelect(p.id)}>
              <td className="sg-month">
                <button type="button" className="sg-pick-period" aria-pressed={active}
                  aria-label={`Chọn kỳ ${month}`}>{month}</button>
              </td>
              {levels.map(level => <LevelCells key={level} level={levelAt(p, level)} table={active ? props : undefined} />)}
            </tr>;
          })}</tbody>
        </table>
      </div>
    </div>
    {rows.length > PAGE_SIZE && <Pagination footer page={page} pageCount={Math.ceil(rows.length / PAGE_SIZE)}
      {...bounds} total={rows.length} unit="kỳ" label="Phân trang kỳ Sigma"
      onPageChange={next => onSelect(rows[(next - 1) * PAGE_SIZE].id)} />}
  </>;
}
