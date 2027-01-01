import type { SigmaCohortView, SigmaLevelResult, SigmaPeriodView } from '../../shared/qc-api';

export function formatSigmaPeriod(period: string): string {
  return /^\d{4}-\d{2}$/.test(period) ? `${period.slice(5)}/${period.slice(0, 4)}` : period;
}

export function levelAt(period: SigmaPeriodView, number: number) {
  return period.levels.find(level => level.level === number);
}

export function sigmaOf(level: SigmaLevelResult | undefined): number | null {
  const value = level?.sigma?.sigma;
  return value != null && Number.isFinite(value) ? value : null;
}

/** Ghép theo số mức thực, kể cả khi một kỳ thiếu mức ở giữa. Bảng và báo
 * cáo giữ cả mức chưa đủ dữ liệu. Chú giải biểu đồ chỉ liệt kê mức có điểm. */
export function sigmaLevels(periods: readonly SigmaPeriodView[], mode: 'all' | 'chart' = 'all'): number[] {
  const levels = new Set<number>();
  for (const period of periods) {
    for (const level of period.levels) {
      if (mode === 'all' || sigmaOf(level) !== null) levels.add(level.level);
    }
  }
  return [...levels].sort((a, b) => a - b);
}

/** Hai biểu đồ dùng chung thứ tự kỳ, bỏ các kỳ chưa có kết quả.
 * Danh sách gốc vẫn giữ đủ kỳ để hiển thị trong bảng và xuất báo cáo. */
export function sigmaChartData(periods: readonly SigmaPeriodView[]) {
  const rows = periods.filter(period => period.levels.some(level => sigmaOf(level) !== null))
    .sort((a, b) => a.period.localeCompare(b.period));
  return { rows, levels: sigmaLevels(rows, 'chart') };
}

export function teaText(period: SigmaPeriodView): string | number {
  const available = period.levels.map(level => level.tea).filter((tea): tea is number => Number.isFinite(tea));
  if (available.length && available.length < period.levels.length) return 'Thiếu theo mức';
  const values = [...new Set(available)];
  return values.length === 1 ? values[0] : values.length > 1 ? 'Theo mức QC' : '—';
}

/** TEa đã lưu cùng kỳ, để đối chiếu bản in lại với bản đã ký. Hồ sơ đời cũ chỉ
 * lưu một TEa chung cho cả kỳ thì dùng số đó; kỳ chưa từng lưu TEa trả `null`. */
export function savedTea(period: SigmaPeriodView): { source: string; levels: Array<{ level: number; tea: number | null }> } {
  const saved = period.savedTea ?? { tea: period.tea, source: period.teaSource };
  const shared = period.levels.every(level => level.teaSnapshot == null) ? saved.tea : null;
  return { source: saved.source, levels: [...period.levels].sort((a, b) => a.level - b.level)
    .map(level => ({ level: level.level, tea: level.teaSnapshot ?? shared })) };
}

/** Mức có đủ điều kiện dùng cho thiết kế QC hay không — đọc kết quả của main,
 * không dò lại điều kiện. `listPeriods()` chỉ để `qualityDesign` khác `null`
 * khi CV lấy từ IQC theo lô, cohort `eligible`, đã rà soát, dữ liệu nền chưa
 * đổi và Sigma tính được (xem `docs/Nghiệp vụ/SIGMA-REVIEW-2026-09-22-lan2.md`). Trước
 * 2026-09-26 hàm này chép lại từng điều kiện đó ở renderer (kế hoạch F.4). */
export function sigmaDesignEligible(level: SigmaLevelResult): boolean {
  return level.qualityDesign != null;
}
export function cohortStatusLabel(status: SigmaCohortView['status'] | string): string {
  return status === 'eligible' ? 'Đủ số điểm — cần rà soát' : status === 'provisional' ? 'Tạm thời (20–29)' : status === 'insufficient' ? 'Chưa đủ (<20)'
    : status === 'out-of-control' ? 'Mất kiểm soát chưa xử lý' : 'Không ổn định';
}

/** Vì sao một mức đã có Sigma mà chưa được đưa gợi ý thiết kế QC — một nguồn
 * cho cả màn hình và bản in. Nhóm IQC đủ điều kiện, đã rà soát mà main vẫn
 * không đưa gợi ý thì xét nghiệm chỉ có một mức đang vận hành (Westgard chỉ
 * công bố bảng cho 2 và 3 mức). */
export function designBlockedReason(level: SigmaLevelResult): string {
  if (level.eqaSourceIssue) return level.eqaSourceIssue;
  if (level.cvSource !== 'iqc-cohort') return 'CV nhập tay';
  if (level.cohortStale) return 'Cần nạp và rà soát lại';
  if (!level.cohortReviewed) return 'Chưa xác nhận rà soát IQC';
  if (level.cohortStatus === 'eligible') return 'Cần tối thiểu 2 mức QC đang vận hành';
  return cohortStatusLabel(level.cohortStatus ?? '');
}

export function governingSigmaLevel(period: SigmaPeriodView | undefined, operationalLevels: readonly number[]): SigmaLevelResult | undefined {
  if (!period?.levels.length || !period.levels.every(sigmaDesignEligible)) return undefined;
  // Kỳ cũ có thể thiếu mức mới hoặc chứa mức đã dừng, kể cả khi tổng số mức bằng nhau.
  const recorded = new Set(period.levels.map(level => level.level));
  if (operationalLevels.length < 2 || recorded.size !== operationalLevels.length
    || !operationalLevels.every(level => recorded.has(level))) return undefined;
  if (period.levels.some(level => sigmaOf(level) === null)) return undefined;
  return period.levels.reduce((lowest, level) => level.sigma!.sigma < lowest.sigma!.sigma ? level : lowest);
}
/** Dòng nháp của hộp thoại Bias; dòng lấy từ ngoại kiểm giữ mã kết quả và nhãn (SB-7). */
export interface EqaDraftRow { lab: string; target: string; eqaResultId?: string; label?: string }

export function parseEqaDraft(rounds: EqaDraftRow[]) {
  const parsedRounds: { lab: number; target: number; eqaResultId?: string; label?: string }[] = [];
  let hasIncompleteRound = false;
  for (const row of rounds) {
    const lab = row.lab.trim(), target = row.target.trim();
    if (!lab && !target) continue;
    if (!lab || !target || !Number.isFinite(Number(lab)) || !Number.isFinite(Number(target)) || Number(target) === 0) {
      hasIncompleteRound = true; continue;
    }
    parsedRounds.push({ lab: Number(lab), target: Number(target), ...(row.eqaResultId ? { eqaResultId: row.eqaResultId, label: row.label ?? '' } : {}) });
  }
  return { parsedRounds, hasIncompleteRound };
}
export function mdcRatios(level: SigmaLevelResult) {
  const tea = level.sigma?.tea;
  if (tea == null || !Number.isFinite(tea) || tea <= 0 || level.cv == null || level.biasEqa == null || sigmaOf(level) === null) return null;
  const cvRatio = level.cv / tea * 100, biasRatio = Math.abs(level.biasEqa) / tea * 100;
  return Number.isFinite(cvRatio) && Number.isFinite(biasRatio) ? { cvRatio, biasRatio } : null;
}

/** Giữ số mức và chỉ số kỳ gốc khi một kỳ thiếu dữ liệu. Màn hình và bản
 * xuất dùng cùng tập điểm, chỉ khác kích thước vùng vẽ. */
export function mdcSeries(periods: readonly SigmaPeriodView[], levels: readonly number[]) {
  return levels.map(level => ({
    level,
    points: periods.flatMap((period, periodIndex) => {
      const levelData = levelAt(period, level);
      if (!levelData) return [];
      const ratios = mdcRatios(levelData);
      return ratios ? [{ ...ratios, level, periodIndex, period: period.period, levelData }] : [];
    }),
  }));
}
