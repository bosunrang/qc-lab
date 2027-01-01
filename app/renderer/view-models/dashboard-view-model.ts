import type { AutoBackupStatus, EqaScheduleRow, NceSummaryRow, QcPanel, ShiftReminder, Test, TestSummary } from '../../shared/qc-api';
import { autoBackupDue } from '../../main/domain/auto-backup';
import { needsAction } from '../../main/domain/eqa/schedule';
import { compareIsoDate, compareRunId } from '../../main/domain/sort-order';
import { isoLocalDate, isoLocalDateAfter, validLocalDate } from '../../main/domain/local-date';

const RANK = { unevaluated: -1, ok: 0, warn: 1, rej: 2 } as const;

export type DashboardStatus = keyof typeof RANK;
type LevelSummary = TestSummary['levels'][number];

/** Cả danh sách máy và công việc trong ca đều định vị theo điểm của chính mức đã chọn. */
export function qcEntryState(testId: string, level: number | undefined, target: { date: string; id?: string }) {
  return { testId, level, sheetDate: target.date, pointId: target.id };
}

export interface DashboardTestItem extends TestSummary {
  status: DashboardStatus;
  totalPoints: number;
  todayCount: number;
  missingToday: boolean;
  alertLevel?: LevelSummary;
  missingTarget?: LevelSummary;
  entry: ReturnType<typeof qcEntryState>;
  latest: { date: string; runId: string; runContext?: string; val: number; level: number } | null;
}

type AlertPoint = { id?: string; date: string; runId: string; val?: number; valueDecimals?: number };

/** Một cảnh báo trong ca ứng với một mức QC của xét nghiệm. */
export interface DashboardAlertItem {
  key: string;
  test: DashboardTestItem;
  level: LevelSummary;
  /** Lần QC đã huỷ chỉ còn ngày và mã lần chạy, không còn giá trị để hiện. */
  point: AlertPoint;
  rules: string[];
}

export interface DashboardMissingTargetItem { key: string; test: DashboardTestItem; level: LevelSummary }

export interface DashboardExpiringLot { key: string; lotId: string | null; lot: string; level: number; days: number; count: number }

export interface DashboardOverdueInfo { overdue: boolean; days: number; label: string; owner: string }
export interface OverdueAction extends NceSummaryRow { testName: string; overdueDays: number; overdueLabel: string; owner: string }

export function operationalDashboardSummaries(summaries: TestSummary[], tests: Test[], panels: QcPanel[]): TestSummary[] {
  const activeTests = new Set(tests.filter(test => test.active !== 0).map(test => test.id));
  const order = new Map<string, number>();
  for (const panel of panels) {
    if (panel.active === 0) continue;
    for (const testId of panel.testIds) if (!order.has(testId)) order.set(testId, order.size);
  }
  return summaries
    .filter(summary => summary.instrumentActive !== false && activeTests.has(summary.testId) && order.has(summary.testId) && summary.levels.length > 0)
    .sort((a, b) => order.get(a.testId)! - order.get(b.testId)!);
}


/** Thông tin hiển thị cho hồ sơ quá hạn. Số ngày do main tính
 * (`NceSummaryRow.overdue_days`); ở đây chỉ dựng nhãn và người phụ trách. */
export function dashboardNceOverdue(record: Pick<NceSummaryRow, 'overdue_days' | 'owner_name' | 'overdue_action_days' | 'overdue_review_days' | 'review_due_today'> | null | undefined): DashboardOverdueInfo {
  const general = Number(record?.overdue_days) || 0;
  const action = record?.overdue_action_days ?? 0, review = record?.overdue_review_days ?? 0;
  const days = Math.max(general, action, review);
  const owner = String(record?.owner_name || '').trim();
  const labels = [general && `Quá hạn ${general} ngày`, action && `Hành động quá hạn ${action} ngày`,
    review && `Đánh giá hiệu lực quá hạn ${review} ngày`, record?.review_due_today && 'Đến hạn đánh giá hiệu lực hôm nay'];
  return { overdue: days > 0, days, label: labels.filter(Boolean).join(' · '), owner };
}

/** Thứ tự xét nghiệm trong thẻ thiết bị: loại bỏ → cảnh báo → chưa đủ QC hôm nay
 * → đạt → trạng thái khác. */
export function dashboardTestRank(test: Pick<DashboardTestItem, 'status' | 'missingToday'>): number {
  if (test.status === 'rej') return 0;
  if (test.status === 'warn') return 1;
  if (test.missingToday) return 2;
  if (test.status === 'ok') return 3;
  return 4;
}


export function daysToExpiry(value: string, now: Date = new Date()): number | null {
  if (!validLocalDate(value)) return null;
  const time = new Date(value + 'T00:00:00').getTime();
  // So với 0 giờ hôm nay, không với giờ hiện tại: nếu không, đúng ngày hết
  // hạn mà quá 12 giờ trưa thì làm tròn thành "Hết hạn 1 ngày".
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Number.isFinite(time) ? Math.round((time - today) / 86400000) : null;
}


export function dashboardShiftStatus(input: {
  testCount: number; unevaluated: number; rejected: number; overdueActions: number; warnings: number; missingToday: number;
  hasPointsMissingTarget: boolean;
}): { mood: string; text: string } {
  if (!input.testCount) return { mood: 'Chưa cấu hình', text: 'Chưa có xét nghiệm đang vận hành để theo dõi QC.' };
  if (input.rejected) return { mood: 'Cần xử lý ngay', text: 'Có xét nghiệm đang bị loại, ưu tiên kiểm tra và ghi nhận khắc phục.' };
  if (input.overdueActions) return { mood: 'Có hồ sơ NCE quá hạn', text: `${input.overdueActions} hồ sơ khắc phục đã qua hạn xử lý mà chưa khép vòng.` };
  if (input.warnings) return { mood: 'Có cảnh báo cần theo dõi', text: 'Có tín hiệu cảnh báo, nên xem lại biểu đồ và xu hướng trước khi trả kết quả.' };
  if (input.hasPointsMissingTarget) return { mood: 'Chưa đánh giá', text: 'Có điểm QC chưa đánh giá được vì thiếu Mean/SD hợp lệ. Kiểm tra cấu hình Mean/SD của các mức liên quan.' };
  if (input.unevaluated === input.testCount) return { mood: 'Chưa đánh giá', text: 'Chưa có điểm QC cho các xét nghiệm đang vận hành. Nhập kết quả QC để đánh giá Westgard.' };
  if (input.missingToday) return { mood: 'Còn QC cần nhập', text: 'Một số xét nghiệm chưa đủ QC hôm nay, nên hoàn tất trước giờ chạy mẫu.' };
  return { mood: 'Đang trong kiểm soát', text: 'Không có cảnh báo trọng yếu trong dữ liệu hiện tại.' };
}

export function levelTargetOk(level: LevelSummary): boolean {
  return level.mean != null && level.sd != null && Number.isFinite(level.mean) && Number.isFinite(level.sd) && level.sd > 0;
}

/** Vị trí cần mở khi mức bị báo động: lần đã huỷ đang chờ chạy lại mới hơn
 * mọi điểm còn hiệu lực của mức. */
function alertPoint(level: LevelSummary): AlertPoint | null {
  return (level.latestRequiresRerun && level.rerunOf) || level.latest;
}

/** Thẻ máy và liên kết nhập QC cùng dùng mức cần chú ý nhất của xét nghiệm. */
function summarizeTest(test: TestSummary, today: string): DashboardTestItem {
  // Cờ riêng của điểm vẫn dùng cho biểu đồ. Khi mức gây loại đã chạy
  // lại, giữ cảnh báo cho mức đi kèm chưa có kết quả được chấp nhận.
  const levels = test.levels.map(level => {
    // Huỷ điểm do sự cố không phải là QC đạt. Cùng cách xét với cây Nhập QC.
    if (level.latestRequiresRerun) return { ...level, latestVerdict: 'rej' as const, latestRules: ['Đã huỷ điểm QC, cần chạy lại'] };
    const causes = level.latestRunRejectedBy;
    if (!causes?.length || level.latestVerdict === 'rej' || !level.latest) return level;
    const triggerVisible = test.levels.some(other => causes.includes(other.level)
      && (other.latestVerdict === 'rej' || other.latestRequiresRerun)
      && alertPoint(other)?.runId === level.latest?.runId && alertPoint(other)?.date === level.latest?.date);
    if (triggerVisible) return level;
    return { ...level, latestVerdict: 'rej' as const,
      latestRules: ['Cùng lần chạy bị loại ở ' + causes.map(n => 'M' + n).join(', '), ...level.latestRules] };
  });
  let status: DashboardStatus = 'unevaluated';
  let latest: DashboardTestItem['latest'] = null;
  let alertLevel: LevelSummary | undefined;
  let missingTarget: LevelSummary | undefined;
  let hasUnratedPoint = false;
  let todayCount = 0, totalPoints = 0;

  for (const level of levels) {
    totalPoints += level.pointCount;
    if (level.todayPointCount > 0) todayCount++;

    const point = level.latest;
    if (point && (!latest || (compareIsoDate(point.date, latest.date) || compareRunId(point.runId, latest.runId)) >= 0)) {
      latest = { ...point, level: level.level };
    }
    if (!levelTargetOk(level)) {
      missingTarget ??= level;
      if (point) hasUnratedPoint = true;
    }
    if (level.latestRequiresRerun) {
      if (status !== 'rej') alertLevel = level;
      status = 'rej';
    } else if (levelTargetOk(level) && point && RANK[level.latestVerdict] > RANK[status]) {
      status = level.latestVerdict;
      if (status !== 'ok') alertLevel = level;
    }
  }
  // Đủ mức khi mọi mức có kết quả hôm nay trong cùng lần chạy mới nhất. Hai mức
  // đạt ở hai lần khác nhau chưa thay được một lần QC đủ mức.
  const pending = levels.find(({ todayPointCount, latest: own }) => !todayPointCount || !own || !latest
    || own.date !== latest.date || own.runId !== latest.runId || own.runContext !== latest.runContext);
  // Điểm thiếu dải QC ngăn kết luận đạt, vẫn giữ cảnh báo và vi phạm của mức khác.
  if (status === 'ok' && hasUnratedPoint) status = 'unevaluated';
  const attention = alertLevel ?? missingTarget;
  const entryLevel = attention ?? pending ?? test.levels[0];
  // Cảnh báo giữ đúng ngày của điểm. Mức chờ nhập dẫn tới hôm nay dù đã có điểm cũ.
  const point = (!attention && pending) || !entryLevel ? null : alertPoint(entryLevel);
  return {
    ...test, levels, status, totalPoints, todayCount, latest, alertLevel, missingTarget,
    missingToday: Boolean(pending),
    entry: qcEntryState(test.testId, entryLevel?.level, point ?? { date: today }),
  };
}

/** Tách tiến độ trong ngày khỏi kết luận gần nhất, kể cả khi sang ngày mới. */
function deviceSummaries(tests: DashboardTestItem[]) {
  const groups = new Map<string, DashboardTestItem[]>();
  for (const test of tests) {
    // Không gộp các máy trùng tên. Máy chủ cũ chỉ gửi tên máy.
    const id = test.instrumentId ?? test.instrumentName;
    if (!id) continue;
    const members = groups.get(id) ?? [];
    members.push(test);
    groups.set(id, members);
  }
  return Array.from(groups, ([id, members]) => {
    const first = members[0];
    const started = members.some(test => test.todayCount > 0);
    // Chỉ tô phần đã nhập đủ mức hôm nay. Nhãn máy vẫn theo kết luận gần nhất.
    const progress = { ok: 0, warn: 0, rej: 0, unevaluated: 0 };
    for (const test of members) {
      if (!test.missingToday) progress[test.status]++;
    }
    const complete = progress.ok + progress.warn + progress.rej + progress.unevaluated;
    const rejected = members.filter(test => test.status === 'rej').length;
    const warnings = members.filter(test => test.status === 'warn').length;
    const missing = members.filter(test => test.missingTarget).length;
    const latest = members.reduce((date, test) => test.latest && test.latest.date > date ? test.latest.date : date, '');
    const state: 'rej' | 'warn' | 'target' | 'idle' | 'partial' | 'ok' = rejected ? 'rej' : warnings ? 'warn' : missing ? 'target' : !started ? 'idle'
      : complete < members.length ? 'partial' : 'ok';
    const priority = { rej: 0, warn: 1, target: 2, idle: 3, partial: 4, ok: 5 }[state];
    return {
      id, name: first.instrumentName, section: first.instrumentSection, latest, started, complete, progress, rejected, warnings, missing,
      state, priority, needsReview: Boolean(rejected || warnings || missing),
      // Giữ cột Z theo thứ tự Panel QC, chỉ xếp danh sách trong khung trượt theo mức ưu tiên.
      chartTests: members,
      tests: [...members].sort((a, b) => dashboardTestRank(a) - dashboardTestRank(b) || a.testName.localeCompare(b.testName, 'vi')),
    };
  }).sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name, 'vi', { numeric: true }));
}

export type DashboardDevice = ReturnType<typeof deviceSummaries>[number];

/** Cộng trên điểm, không lấy trung bình các tỷ lệ của máy. Ngày trống là khoảng ngắt. */
function dailyPassRates(tests: DashboardTestItem[], now: Date) {
  const days = Array.from({ length: 30 }, (_, index) => ({
    date: isoLocalDateAfter(index - 29, now), passed: 0, evaluated: 0, rejected: 0 as number | null,
  }));
  const byDate = new Map(days.map(day => [day.date, day]));
  for (const test of tests) {
    for (const level of test.levels) {
      if (!levelTargetOk(level)) continue;
      for (const counts of level.daily ?? []) {
        const day = byDate.get(counts.date);
        if (!day) continue;
        day.passed += counts.passed;
        day.evaluated += counts.evaluated;
        // Máy chủ cũ chỉ gửi số đạt. Không suy đoán số cảnh báo khi thiếu phân loại.
        if (counts.rejected == null && counts.evaluated !== counts.passed) day.rejected = null;
        else if (day.rejected !== null) day.rejected += counts.rejected ?? 0;
      }
    }
  }
  return days.map(passSummary);
}

const percent = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** Chỉ hiện 0% hoặc 100% khi số điểm thực sự đạt đúng hai biên này. */
export function qcPassRateText(rate: number | null) {
  if (rate === null) return '—';
  const text = percent.format(rate);
  if (rate > 0 && text === '0') return '<0,1%';
  if (rate < 100 && text === '100') return '>99,9%';
  return text + '%';
}

function passSummary<T extends { passed: number; evaluated: number; rejected: number | null }>(counts: T) {
  const { passed, evaluated, rejected } = counts;
  return {
    ...counts, rate: evaluated ? 100 * passed / evaluated : null,
    warnings: rejected === null ? null : evaluated - passed - rejected,
  };
}

/** Đếm theo điểm trong kỳ. Riêng Hôm nay giữ đủ 7 ngày trên biểu đồ để đối chiếu. */
export function qcPassPeriod(daily: ReturnType<typeof dailyPassRates>, period: number) {
  const days = daily.slice(-period);
  const trendDays = period === 1 ? daily.slice(-7) : days;
  let passed = 0, evaluated = 0;
  let rejected: number | null = 0;
  for (const day of days) {
    passed += day.passed;
    evaluated += day.evaluated;
    rejected = rejected === null || day.rejected === null ? null : rejected + day.rejected;
  }
  return { days, trendDays, ...passSummary({ passed, evaluated, rejected }) };
}

export function buildDashboardViewModel(
  testSummaries: TestSummary[], overdueActions: OverdueAction[], now: Date = new Date(),
) {
  const today = isoLocalDate(now);
  const tests = testSummaries.map(test => summarizeTest(test, today));

  const totalPoints = tests.reduce((sum, test) => sum + test.totalPoints, 0);
  const todayPoints = tests.reduce((sum, test) => sum + test.todayCount, 0);
  const rejected = tests.filter(test => test.status === 'rej').length;
  const warnings = tests.filter(test => test.status === 'warn').length;
  const unevaluated = tests.filter(test => test.status === 'unevaluated').length;
  const missingToday = tests.filter(test => test.missingToday).length;
  const completeTests = Math.max(0, tests.length - missingToday);
  const completionPercent = tests.length ? Math.round(completeTests / tests.length * 100) : 0;

  // Báo động theo mức, mỗi mức 1 dòng, kèm đúng điểm cuối + luật của nó.
  const urgent: DashboardAlertItem[] = [];
  const watch: DashboardAlertItem[] = [];
  const noTarget: DashboardMissingTargetItem[] = [];
  for (const test of tests) {
    for (const level of test.levels) {
      const point = alertPoint(level);
      if (!levelTargetOk(level)) {
        noTarget.push({ key: `${test.testId}:${level.level}`, test, level });
        if (!level.latestRequiresRerun) continue;
      }
      if (level.latestVerdict === 'ok' || !point) continue;
      const item: DashboardAlertItem = { key: `${test.testId}:${level.level}`, test, level, point, rules: level.latestRules };
      (level.latestVerdict === 'rej' ? urgent : watch).push(item);
    }
  }

  // Chỉ đếm lô đang gắn vào mức QC, giữ hạn gần nhất khi nhiều xét nghiệm dùng chung.
  const grouped = new Map<string, DashboardExpiringLot>();
  for (const test of tests) {
    for (const level of test.levels) {
      const days = daysToExpiry(level.exp, now);
      if (days == null || days > 30) continue;
      const key = level.qcLotId || `${level.lot}|${level.level}`;
      const current = grouped.get(key);
      if (!current) grouped.set(key, { key, lotId: level.qcLotId, lot: level.lot, level: level.level, days, count: 1 });
      else if (days < current.days) grouped.set(key, { ...current, lot: level.lot, level: level.level, days, count: current.count + 1 });
      else current.count++;
    }
  }
  const expiringLots = [...grouped.values()].sort((a, b) => a.days - b.days);

  const shift = dashboardShiftStatus({
    testCount: tests.length, unevaluated, rejected, overdueActions: overdueActions.filter(item => item.overdueDays > 0).length, warnings, missingToday,
    hasPointsMissingTarget: noTarget.some(({ level }) => level.latest != null),
  });

  return {
    tests, devices: deviceSummaries(tests), daily: dailyPassRates(tests, now),
    kpi: { totalPoints, todayPoints, rejected, warnings, missingToday, completeTests, completionPercent },
    urgent, watch, noTarget, overdueActions, expiringLots,
    mood: shift.mood, moodText: shift.text,
  };
}

// Máy mới chưa chạy lần nào sẽ tự chạy bù sau khi khởi động.
export function backupReminder(backup: AutoBackupStatus, now: Date): ShiftReminder | undefined {
  if (backup.enabled && (backup.failure || (backup.lastAt && autoBackupDue(backup, backup.lastAt, now)))) {
    return {kind:'backup', failed:!!backup.failure, hour:backup.hour};
  }
}

type WorkItem = { key: string } & (
  | { kind: 'reminder'; item: ShiftReminder }
  | { kind: 'qc'; item: DashboardAlertItem }
  | { kind: 'target'; item: DashboardMissingTargetItem }
  | { kind: 'lot'; item: DashboardExpiringLot }
  | { kind: 'eqa'; item: EqaScheduleRow }
  | { kind: 'nce'; item: OverdueAction }
);

/** Một nguồn cho chuông, ba dòng đầu trang và toàn bộ khung trượt.
 * Không giới hạn từng nhóm trước khi xếp thứ tự. */
export function dashboardWork(model: ReturnType<typeof buildDashboardViewModel>, schedules: EqaScheduleRow[], reminders: ShiftReminder[] = []) {
  const urgent: WorkItem[] = model.urgent.map(item => ({ kind: 'qc', key: 'qc-' + item.key, item }));
  const watch: WorkItem[] = model.noTarget.map(item => ({ kind: 'target', key: 'target-' + item.key, item }));
  const deadlines: { days: number; row: WorkItem }[] = [];
  for (const item of model.overdueActions) {
    deadlines.push({ days: -item.overdueDays, row: { kind: 'nce', key: 'nce-' + item.id, item } });
  }
  for (const item of schedules.filter(needsAction)) {
    deadlines.push({ days: item.days_left, row: { kind: 'eqa', key: 'eqa-' + item.id, item } });
  }
  for (const item of model.expiringLots) {
    deadlines.push({ days: item.days, row: { kind: 'lot', key: 'lot-' + item.key, item } });
  }
  for (const item of reminders) {
    const key = item.kind + '-' + ('id' in item ? item.id : 'ym' in item ? item.ym : 'daily');
    const row: WorkItem = { kind:'reminder', key, item };
    if (item.kind === 'maintenance' || item.kind === 'expiry') deadlines.push({days:item.days, row});
    else if (item.kind === 'backup' || item.kind === 'minimum') urgent.push(row);
    else watch.push(row);
  }
  for (const item of model.watch) watch.push({ kind: 'qc', key: 'qc-' + item.key, item });
  for (const { days, row } of deadlines.sort((a, b) => a.days - b.days)) {
    (days < 0 ? urgent : watch).push(row);
  }
  const rows = [...urgent, ...watch];
  return { urgent, watch, count: rows.length, preview: rows.slice(0, 3) };
}
export type DashboardWork = ReturnType<typeof dashboardWork>;
export type DashboardWorkItem = WorkItem;


