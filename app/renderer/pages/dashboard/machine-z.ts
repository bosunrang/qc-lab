import type { MachineQcPoint, TestSummary } from '../../../shared/qc-api';
import { compareRunId } from '../../../main/domain/sort-order';

export function machineRuns(points: MachineQcPoint[]) {
  return [...new Set(points.map(p => p.run_id))].sort((a, b) => compareRunId(b, a));
}

/** Số nhóm nguyên vừa vùng vẽ sau khi trừ trục SD. Mỗi mức luôn có chỗ riêng. */
export function machineZCapacity(width: number, count: number, levelCount: number, expanded = false) {
  if (!count) return 0;
  const [minWidth, maxCount] = count < 10 ? [112, count]
    : levelCount <= 2 ? [44, 20] : levelCount === 3 ? [54, 16]
    : levelCount === 4 ? [66, 12] : [levelCount === 5 ? 80 : 88, 10];
  return Math.max(1, Math.min(count, expanded ? count : maxCount, Math.floor(width / minWidth)));
}

// Đối chiếu toàn máy để cùng một xét nghiệm không đổi nhãn theo ngày hay lần chạy.
function axisLabels(tests: TestSummary[]) {
  const owners = new Map<string, Set<string>>();
  const key = (text: string) => text.trim().toLowerCase();
  for (const test of tests) {
    for (const text of [test.testName, test.testAbbreviation]) {
      if (!text) continue;
      const ids = owners.get(key(text)) ?? new Set<string>();
      ids.add(test.testId);
      owners.set(key(text), ids);
    }
  }
  return (test: TestSummary) => {
    const code = test.testAbbreviation?.trim();
    return code && owners.get(key(code))?.size === 1 ? code : test.testName;
  };
}

/** Khi chọn gần nhất, lấy đúng một lần chạy cho mỗi xét nghiệm, kể cả khi
 * lần đó thiếu mức. Mã rỗng trong dữ liệu cũ vẫn là một lần chạy riêng. */
export function machineZGroups(tests: TestSummary[], points: MachineQcPoint[], run: string | null) {
  const byTest = new Map<string, MachineQcPoint[]>();
  for (const point of points) {
    if (run !== null && point.run_id !== run) continue;
    const rows = byTest.get(point.test_id) ?? [];
    const last = rows[0]?.run_id;
    if (last !== undefined && last !== point.run_id) {
      if (compareRunId(point.run_id, last) <= 0) continue;
      rows.length = 0;
    }
    rows.push(point);
    byTest.set(point.test_id, rows);
  }
  const labelFor = axisLabels(tests);
  const groups = tests.flatMap(test => {
    const rows = byTest.get(test.testId);
    if (!rows?.length) return [];
    const levels = new Map(rows.map(point => [point.level, point]));
    return [{ test, label: labelFor(test), runId: rows[0].run_id, levels }];
  });
  const levels = [...new Set(groups.flatMap(group => group.test.levels.map(level => level.level)))].sort((a, b) => a - b);
  return { groups, levels };
}
