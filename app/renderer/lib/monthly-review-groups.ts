import type { QcMonthlyReviewRow } from '../../shared/qc-api';

interface ReviewTest {
  id: string;
  name: string;
  levels: QcMonthlyReviewRow[];
  n: number;
  accepted: number;
  rejected: number;
  voided: number;
  unevaluated: number;
}

export interface ReviewMachine {
  id?: string;
  name: string;
  tests: ReviewTest[];
  rowCount: number;
  points: number;
  rejected: number;
}

/** Giữ thứ tự của kỳ được xem hoặc bản đã ký. Chỉ gộp các dòng liền nhau
 * cùng máy và định danh xét nghiệm. Khi thiếu tên máy, tách riêng từng xét nghiệm. */
export function groupReviewRows(rows: readonly QcMonthlyReviewRow[]): ReviewMachine[] {
  const machines: ReviewMachine[] = [];
  for (const row of rows) {
    let machine = machines.at(-1);
    if (!machine || machine.id !== row.instrument_id || machine.name !== row.instrument_name
      || (!machine.name && machine.tests.at(-1)?.id !== row.test_id)) {
      machine = { id: row.instrument_id, name: row.instrument_name, tests: [], rowCount: 0, points: 0, rejected: 0 };
      machines.push(machine);
    }
    let test = machine.tests.at(-1);
    if (!test || test.id !== row.test_id) {
      test = { id: row.test_id, name: row.test_name, levels: [], n: 0, accepted: 0, rejected: 0, voided: 0, unevaluated: 0 };
      machine.tests.push(test);
    }
    // Chỉ cộng số điểm. Mean, SD, CV và giá trị đích thuộc riêng từng mức/lô.
    test.levels.push(row);
    test.n += row.n;
    test.accepted += row.accepted;
    test.rejected += row.rejected;
    test.voided += row.voided;
    test.unevaluated += row.unevaluated;
    machine.rowCount++;
    machine.points += row.n;
    machine.rejected += row.rejected;
  }
  return machines;
}
