import assert from 'node:assert/strict';
import { nextSharedRunId, sharedRunIdFor } from '../renderer/lib/entry-run-id.ts';

assert.equal(nextSharedRunId('2026-09-01', [], ['2026-09-01-1']), '2026-09-01-1', 'mức chưa nhập phải lấp lần chạy 1 đang có ở mức khác');
assert.equal(nextSharedRunId('2026-09-01', ['2026-09-01-1'], ['2026-09-01-1', '2026-09-01-2']), '2026-09-01-2', 'mức đã có run 1 phải lấp run 2 đang thiếu');
assert.equal(nextSharedRunId('2026-09-01', ['2026-09-01-1', '2026-09-01-2'], ['2026-09-01-1', '2026-09-01-2']), '2026-09-01-3', 'chỉ khi mọi mức đã đủ mới mở run mới');
console.log('app shared run-id tests passed');

// Mã LIS không theo mẫu ngày-số vẫn là một lần chạy chung của các mức.
assert.equal(nextSharedRunId('2026-09-01', [], ['LIS-57']), 'LIS-57', 'mức còn thiếu ghép vào lần LIS mới nhất');
assert.equal(nextSharedRunId('2026-09-01', ['LIS-57'], ['LIS-57']), 'LIS-57~QC1', 'mức đã có thì sang lần mới');
assert.equal(nextSharedRunId('2026-09-01', [], ['LIS-57'], ['LIS-57']), 'LIS-57~QC1', 'lần LIS đã huỷ không tự lấp');
// Chuyển kết quả sang lô cũ: giữ lần đang chọn khi lô cũ có lần đó và mức còn thiếu.
assert.equal(sharedRunIdFor('2026-09-01', '2026-09-01-1', [], ['2026-09-01-1', '2026-09-01-2']), '2026-09-01-1');
assert.equal(sharedRunIdFor('2026-09-01', '2026-09-01-1', ['2026-09-01-1'], ['2026-09-01-1']), '2026-09-01-2');
assert.equal(sharedRunIdFor('2026-09-01', '2026-09-01-1', [], ['LIS-57']), 'LIS-57');
assert.equal(sharedRunIdFor('2026-09-01', '2026-09-01-1', [], ['2026-09-01-1'], ['2026-09-01-1']), '2026-09-01-2');
