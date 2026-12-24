// Mô phỏng hai lượt trên màn hình, không bỏ qua bước đối chiếu việc tồn.
export function confirmLock(report, data, actor) {
  const first = report.lockPeriod({ data }, actor);
  if (first.ok || first.error.code !== 'period-open-items') return first;
  return report.lockPeriod({ data: { ...data, acknowledge: true, reviewKey: first.error.reviewKey } }, actor);
}
