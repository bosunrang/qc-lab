import { createRequire } from 'node:module';
const { reviewSnapshotKey } = createRequire(import.meta.url)('../../../app-dist/main/domain/monthly-review.js');

// Mô phỏng thao tác đọc bản hiện tại ngay trước khi bấm ký.
export function currentReviewKey(report, ym) {
  const data = report.getQcMonthlyReview(ym);
  return reviewSnapshotKey(data, data.signatures.at(-1)?.id);
}
