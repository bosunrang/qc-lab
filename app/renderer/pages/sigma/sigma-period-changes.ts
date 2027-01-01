import type { IpcResult, SigmaCohortView, SigmaLevelResult, SigmaPeriodView } from '../../../shared/qc-api';
import type { SigmaLevelSaveInput } from '../../store/sigma-store';
import type { SigmaEditResult } from './sigma-edit-queue';

export type CohortChoices = Partial<Record<number, SigmaCohortView & { cv: number }>>;
export type CommitPercent = (kind: 'cv' | 'bias', period: SigmaPeriodView, level: number, value: string) => Promise<SigmaEditResult>;

/** Chỉ làm tròn khi hiển thị. Rời ô không được ghi đè số gốc bằng số đã làm tròn. */
export function editablePercent(value: number | null | undefined): string {
  return value != null ? value.toFixed(2) : '';
}

/** Khi sửa kỳ, giữ TEa đã chụp và các vòng gốc. TEa đang hiển thị có thể
 * thuộc nguồn vận hành khác với nguồn đã dùng lúc tạo kỳ. */
export function levelPayload(level: SigmaLevelResult): SigmaLevelSaveInput {
  return {
    level: level.level, tea: level.teaSnapshot ?? undefined, targetMean: level.targetMean ?? undefined,
    cv: level.cv ?? undefined, biasEqa: level.biasEqa ?? undefined,
    eqaRounds: level.eqaRounds.map(round => ({ ...round })),
    uCref: level.uCref ?? undefined, uCal: level.uCal ?? undefined,
    muBiasMode: level.muBiasMode ?? (level.mu?.includeBias === false ? 'exclude' : 'include'),
    cvSource: level.cvSource, cohortN: level.cohortN ?? undefined, cohortStatus: level.cohortStatus,
    sourceLot: level.sourceLot, sourceStart: level.sourceStart, sourceEnd: level.sourceEnd,
  };
}

export function levelsPayloadFrom(period: SigmaPeriodView, number: number, patch: Partial<SigmaLevelSaveInput>) {
  return period.levels.map(level => level.level === number ? { ...levelPayload(level), ...patch } : levelPayload(level));
}

export function levelsForCohorts(period: SigmaPeriodView, choices: CohortChoices, cohortReviewed: boolean): SigmaLevelSaveInput[] {
  return period.levels.map(level => {
    const base = levelPayload(level);
    const cohort = choices[level.level];
    if (!cohort) return base;
    return {
      ...base, refreshCohort: true, cohortReviewed, cohortFingerprint: cohort.fingerprint,
      targetMean: cohort.targetMean ?? undefined, cv: cohort.cv, cvSource: 'iqc-cohort',
      cohortN: cohort.n, sourceLot: cohort.lot, sourceStart: cohort.start, sourceEnd: cohort.end, cohortStatus: cohort.status,
    };
  });
}

export function createPercentCommit(
  save: (period: SigmaPeriodView, levels: SigmaLevelSaveInput[]) => Promise<IpcResult<SigmaPeriodView>>,
  confirm: (message: string, options: { title: string; confirmLabel: string }) => Promise<boolean>,
  reportError: (message: string) => Promise<unknown>,
): CommitPercent {
  return async (kind, period, number, value) => {
    const level = period.levels.find(item => item.level === number);
    if (!level) return false;
    const previous = kind === 'cv' ? level.cv : level.biasEqa;
    const next = value === '' ? undefined : Number(value);
    if (value === editablePercent(previous) || next === previous) return true;

    const prompt = kind === 'cv'
      ? level.cvSource === 'iqc-cohort' && 'Chuyển CV sang nhập tay? Nguồn lô và xác nhận rà soát IQC của mức này sẽ được gỡ.'
      : level.eqaRounds.length > 0 && 'Thay các vòng EQA bằng Bias nhập tay? Để giữ chi tiết từng vòng, hãy dùng nút Chi tiết.';
    if (prompt && !await confirm(prompt, { title: kind === 'cv' ? 'Đổi nguồn CV' : 'Đổi nguồn Bias', confirmLabel: 'Chuyển sang nhập tay' })) return false;

    const patch: Partial<SigmaLevelSaveInput> = kind === 'cv'
      ? { cv: next, cvSource: 'manual', cohortN: undefined, sourceLot: '', sourceStart: '', sourceEnd: '', cohortStatus: '' }
      : { biasEqa: next, eqaRounds: [], replaceEqaWithManual: level.eqaRounds.some(r => r.eqaResultId) };
    const result = await save(period, levelsPayloadFrom(period, number, patch));
    if (result.ok) return result.data;
    await reportError(result.error.message);
    return result.error.code === 'stale-sigma-period' ? 'conflict' : false;
  };
}
