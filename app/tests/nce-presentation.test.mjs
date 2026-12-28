// Mô hình hiển thị trang Khắc phục sự cố (`main/domain/nce/presentation.ts`).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {
  filterNceRecords, nceFilterCounts, nceHistory, nceReviewTimeline, nceRerunOptions, nceRerunChoices, nceRiskText, nceRunLabel, nceSteps,
} = require('../../app-dist/main/domain/nce/presentation.js');

const rec = (over) => ({ id: over.id, status: 'open', owner_user_id: 'u-o', reported_by_user_id: 'u-r', overdue_days: 0, overdue_actions: 0, ...over });

test('lịch sử bước 7 theo ngày địa phương, mốc mới trước và không lặp lần QC', () => {
  const at = new Date(2026, 11, 28, 0, 5).toISOString();
  const runs = [{ date: '2026-12-28', run_id: 'M' }, { date: '2026-12-29', run_id: 'N' }];
  const timeline = [
    { at: '2026-12-28', dateOnly: true, run: { date: '2026-12-28', runId: 'M' } },
    { at, decisionId: 'd1' }, { at, decisionId: 'd2' },
  ];
  const rows = nceReviewTimeline({ timeline, runs });
  assert.deepEqual(rows.map(row => row.entry.decisionId || row.run.run_id), ['N', 'd2', 'd1', 'M']);
  assert.equal(rows[1].day, '2026-12-28');
  assert.equal(rows[0].entry.dateOnly, true);
  assert.equal(timeline[0].run.runId, 'M');
});

test('thẻ lọc danh sách hồ sơ', () => {
  const records = [
    rec({ id: 'a', status: 'open', owner_user_id: 'me' }),
    rec({ id: 'b', status: 'released', reported_by_user_id: 'me', overdue_actions: 1 }),
    rec({ id: 'c', status: 'pending_approval', overdue_days: 2 }),
    rec({ id: 'd', status: 'closed', owner_user_id: 'me' }),
    rec({ id: 'e', status: 'cancelled' }),
  ];
  const ids = (filter) => filterNceRecords(records, filter, 'me').map((r) => r.id);
  assert.deepEqual(ids('active'), ['a', 'b', 'c']);
  assert.deepEqual(ids('mine'), ['a', 'b'], 'hồ sơ đã đóng của tôi không còn là việc phải làm');
  assert.deepEqual(ids('approve'), ['c']);
  assert.deepEqual(ids('overdue'), ['b', 'c'], 'quá hạn gồm cả hồ sơ có hành động quá hạn');
  assert.deepEqual(ids('closed'), ['d', 'e']);
  assert.equal(ids('all').length, 5);
  assert.deepEqual(nceFilterCounts(records, 'me'), { active: 3, mine: 2, approve: 1, overdue: 2, closed: 2, all: 5 });
});

test('ứng viên lần rerun: sau lần hỏng muộn nhất, bỏ điểm đã huỷ, mới nhất trước', () => {
  const p = (date, run_id, level, voided = 0) => ({ date, run_id, level, voided });
  const points = [p('2026-09-02', 'r1', 1), p('2026-09-02', 'r2', 1), p('2026-09-02', 'r2', 2), p('2026-09-02', 'r10', 1), p('2026-09-03', 'r1', 2, 1), p('2026-09-01', 'r9', 1)];
  const options = nceRerunOptions(points, [{ date: '2026-09-02', runId: 'r1' }, { date: '2026-09-02', runId: 'r2' }], '2026-09-02');
  assert.deepEqual(options.map((o) => o.label), ['02/09/2026 · lần r10'], 'r10 sau r2 theo thứ tự tự nhiên; lần chỉ có điểm đã huỷ không vào');
  const verify = nceRerunOptions(points, [], '2026-09-02');
  assert.deepEqual(verify.map((o) => `${o.runId}:${o.levels.join('')}`), ['r10:1', 'r2:12', 'r1:1'], 'không có lần hỏng: từ ngày phát hiện');
});

test('nhãn lần chạy bỏ ngày lặp, giữ mã gốc và phân biệt mã nhập tay trùng số', () => {
  const date = '2026-12-23';
  const runId = '2026-12-23-1-chay-lai';
  assert.equal(nceRunLabel({ date, runId }), '23/12/2026 · lần 1 (chạy lại)');
  assert.equal(nceRunLabel({ date, runId: date + '-12' }), '23/12/2026 · lần 12');
  for (const id of ['2026-12-22-1', '2026-12-23-LIS-1', 'A-chay-lai']) {
    assert.equal(nceRunLabel({ date, runId: id }), '23/12/2026 · lần ' + id);
  }
  const points = [runId, '1', date + '-1'].map(run_id => ({ date, run_id, level: 1, voided: 0 }));
  const options = nceRerunOptions(points, [], date);
  assert.equal(new Set(options.map(o => o.label)).size, 3);
  assert.equal(options.find(o => o.label.includes('(chạy lại)')).runId, runId);
});

test('thanh bước theo trạng thái', () => {
  const states = (status) => nceSteps(status).map((s) => s.state).join(',');
  assert.equal(states('open'), 'done,current,todo,todo');
  assert.equal(states('released'), 'done,done,current,todo');
  assert.equal(states('pending_approval'), 'done,done,done,current');
  assert.equal(states('closed'), 'done,done,done,done');
  assert.equal(states('cancelled'), 'todo,todo,todo,todo');
});

test('giải thích lần QC bị lọc: trước ngày phát hiện, không sau lần hỏng cuối và toàn điểm đã huỷ', () => {
  const choices = nceRerunChoices([
    { date: '2026-09-01', run_id: '1', level: 1, voided: 0 },
    { date: '2026-09-01', run_id: '2', level: 1, voided: 0 },
    { date: '2026-10-14', run_id: '1', level: 1, voided: 1 },
    { date: '2026-10-14', run_id: '2', level: 1, voided: 1 },
    { date: '2026-10-14', run_id: '2', level: 2, voided: 0 },
  ], [{ date: '2026-09-01', runId: '1' }], '2026-10-14');
  assert.deepEqual(choices.map((r) => `${r.date}/${r.runId}`), ['2026-10-14/2', '2026-10-14/1', '2026-09-01/2', '2026-09-01/1']);
  assert.deepEqual(choices[0].exclusionReasons, []);
  assert.deepEqual(choices[0].levels, [2]);
  assert.match(choices[1].exclusionReasons.join(), /đã huỷ/);
  assert.match(choices[2].exclusionReasons.join(), /Trước ngày phát hiện 14\/10\/2026/);
  assert.equal(choices[3].exclusionReasons.length, 2);
});

test('lịch sử hồ sơ: quyết định và lần sửa, mới nhất trước, đọc ra nhãn', () => {
  const history = nceHistory({
    decisions: [
      { id: 'd1', type: 'release', payload_json: JSON.stringify({ reason: 'QC đạt', rerun: { date: '2026-09-03', runId: '1' } }), actor_name: 'Trưởng ca', decided_at: '2026-09-03T03:00:00Z' },
      { id: 'd2', type: 'patient_impact', payload_json: JSON.stringify({ outcome: 'not_reported' }), actor_name: 'KTV', decided_at: '2026-09-02T03:00:00Z' },
    ],
    revisions: [{ id: 'r1', changes_json: JSON.stringify({ riskSeverity: [0, 3], 'action:x': [null, {}] }), actor_name: 'KTV', at: '2026-09-04T01:00:00Z' }],
  });
  assert.deepEqual(history.map((h) => h.title), ['Cập nhật hồ sơ', 'Cho phép hoạt động trở lại', 'Đánh giá ảnh hưởng bệnh nhân']);
  assert.equal(history[0].detail, 'sửa mức độ nghiêm trọng, thêm hành động');
  assert.equal(history[1].detail, 'Chạy lại QC 03/09/2026 · lần 1 · QC đạt');
  assert.match(history[2].detail, /Chưa trả kết quả/);
});

test('nhãn lần chạy và điểm nguy cơ', () => {
  assert.equal(nceRunLabel({ date: '2026-10-12', runId: '3' }), '12/10/2026 · lần 3');
  assert.equal(nceRunLabel({ date: '2026-10-12', runId: '' }), '12/10/2026');
  assert.equal(nceRiskText(3, 2), '6');
  assert.equal(nceRiskText(0, 2), '—');
});

test('lịch sử đính chính bị thiếu dữ liệu trong backup không làm hỏng trang hồ sơ', () => {
  const history = nceHistory({ decisions: [], revisions: [{ changes_json: '{"detectedAt":[]}', actor_name: 'Tài khoản thử', at: '2026-10-15T01:00:00Z' }] });
  assert.equal(history.length, 1);
  assert.equal(typeof history[0].detail, 'string');
});
