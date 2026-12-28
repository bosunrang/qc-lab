// Hồi quy NCE 01–04, bản nháp hai bước và giao dịch SQLite trong bộ nhớ.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { dossierEditorPatch } from '../renderer/pages/actions/dossier-patch.ts';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { createIqcNce, ensureUser, must, recordTechnicalAssessment, releaseWith } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { checklistKeys } = require('../../app-dist/main/domain/nce/checklist.js');
const { containmentDraftIncomplete } = require('../../app-dist/main/domain/nce/containment-draft.js');
const { nceHistory } = require('../../app-dist/main/domain/nce/presentation.js');
const actor = { userId: 'a', username: 'a', name: 'Người lập', role: 'admin', clientId: 'test' };
const reviewer = { ...actor, userId: 'b', username: 'b', name: 'Người xác nhận' };
const independent = { ...actor, userId: 'c', username: 'c', name: 'Người duyệt độc lập' };
const technician = { ...actor, userId: 'd', username: 'd', role: 'technician', name: 'Người ghi' };
const run = day => ({ date: '2026-09-' + String(day).padStart(2, '0'), runId: '1' });

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const c = createConfigHandlers(db), e = createEntryHandlers(db), n = createNceHandlers(db);
  for (const user of [actor, reviewer, independent, technician]) ensureUser(db, user);
  const instrumentId = must(c.saveInstrument({ data: { name: 'Máy thử' } }, actor)).id;
  const testId = must(c.saveTest({ data: { name: 'Glucose', instrumentId } }, actor)).id;
  const op = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'A1' }, { level: 2, lotNo: 'A2' }] });
  for (const level of [1, 2]) must(c.saveTestLevel({ testId, data: { level, qcLotId: op.lotIds[level - 1], mean: 100, sd: 2 } }, actor));
  const put = (day, val, level = 1) => must(e.addPoint({ data: { testId, level, ...run(day), val, retroReason: 'Đối chiếu nhật ký vận hành' } }, actor));
  const create = day => createIqcNce(n, actor, testId, run(day));
  const attempt = (key, d, data = {}, who = actor) => n[key]({ data: { id: d.record.id, expectedVersion: d.record.row_version, ...data } }, who);
  const patch = (d, changes) => must(attempt('updateNce', d, { patch: changes }));
  return { db, c, e, n, op, put, create, attempt, patch };
}

test('01: xóa dấu giữ chỗ hoặc xóa hai dòng trả lời không làm mẫu trống hợp lệ', t => {
  const { n, put, create, patch, attempt } = setup(t);
  put(1, 107); put(2, 100);
  let d = create(1);
  const template = d.containment_draft;
  const empty = template.replaceAll('[cần ghi]', '');
  for (const incomplete of [empty, empty.split('\n').slice(0, 2).join('\n'), empty + 'Trưởng ca', template.replace('[cần ghi]', '08:15').replace('[cần ghi]', '...')]) {
    assert.equal(containmentDraftIncomplete(incomplete), true);
  }
  assert.equal(containmentDraftIncomplete('Đã giữ mẫu ca sáng, thông báo phụ trách ca theo SOP.'), false);
  assert.equal(containmentDraftIncomplete('Đã giữ kết quả từ: 08:15 và đã báo cho trưởng ca.'), false);
  assert.equal(containmentDraftIncomplete('Đã giữ kết quả từ: 08:15\nĐã báo cho:'), true);
  d = patch(d, { containmentNote: empty, checklist: Object.fromEntries(checklistKeys('iqc').map(key => [key, { status: 'ok', note: '' }])) });
  assert.ok(d.missing.some(item => item.code === 'containment-blank'));
  d = recordTechnicalAssessment(n, actor, d);
  d = must(attempt('recordNcePatientImpact', d, { impact: { outcome: 'not_reported', description: 'Đã giữ toàn bộ kết quả trong khoảng', resultCount: 0 } }));
  const release = { rerun: run(2), reason: 'Đã kiểm tra đầy đủ chứng từ', missingLevelReason: 'SOP thử cho phép xác minh riêng mức bị loại' };
  assert.equal(attempt('releaseNce', d, { release }).error.code, 'gate');
  d = patch(d, { containmentNote: template.replace('[cần ghi]', '08:15').replace('[cần ghi]', 'Trưởng ca') });
  assert.equal(must(attempt('releaseNce', d, { release })).record.status, 'released');
});

test('02: lưu bản nháp mô tả sau khi đổi tầng không ghi đè hạn CAPA và báo xung đột khi sửa hạn', t => {
  const { put, create, patch } = setup(t);
  put(1, 107);
  const original = create(1);
  const opened = { dueDate: original.record.due_date, description: original.record.description };
  const updated = patch(original, { tier: 'capa' });
  const due = updated.record.due_date;
  assert.ok(due > opened.dueDate);
  const description = 'Chỉ sửa mô tả sau khi phân tầng';
  const draft = dossierEditorPatch(opened, { ...opened, description }, due);
  assert.deepEqual(draft, { dueConflict: false, patch: { description } });
  assert.equal(patch(updated, draft.patch).record.due_date, due);
  assert.equal(dossierEditorPatch(opened, { ...opened, dueDate: run(14).date }, due).dueConflict, true);
  assert.equal(dossierEditorPatch(opened, { ...opened, dueDate: due }, due).dueConflict, false);
});

test('02: đổi tầng sau khi lưu hạn thủ công giữ nguyên hạn đã chọn', t => {
  const { put, create, patch } = setup(t);
  put(1, 107);
  const original = create(1);
  const updated = patch(original, { dueDate: run(15).date });
  const draft = dossierEditorPatch({ tier: original.record.tier }, { tier: 'capa' }, updated.record.due_date);
  assert.equal(patch(updated, draft.patch).record.due_date, run(15).date);
});

test('03: cảnh báo đúng mức, bỏ qua điểm đã huỷ và yêu cầu đối chiếu nếu lô không duy nhất trong cùng mức', t => {
  const { db, c, e, n, op, put, create } = setup(t);
  must(c.saveLot({ id: op.lotIds[0], data: { groupId: op.groupId, level: 1, lotNo: 'A1', exp: run(10).date } }, actor));
  const wrong = put(1, 100);
  must(e.voidPoint({ data: { pointId: wrong.id, kind: 'data-entry', reason: 'Nhập nhầm điểm QC' } }, actor));
  put(2, 107);
  const d = create(2);
  assert.match(d.checklist_hints.qcMaterial, /còn 8 ngày/);
  assert.match(d.checklist_hints.lotChange, /02\/09\/2026/);
  must(c.saveLot({ data: { level: 2, lotNo: 'A1', exp: '2028-03-01' } }, actor));
  const read = () => n.getNce(d.record.id, actor).checklist_hints;
  assert.deepEqual(read(), d.checklist_hints);
  db.prepare("INSERT INTO qc_lots(id,lot_no,level,exp) VALUES ('cu','A1',1,'2028-04-01')").run();
  assert.match(read().qcMaterial, /Đối chiếu hạn dùng.*A1.*M1/);
  assert.match(read().lotChange, /Đối chiếu ngày bắt đầu/);
});

test('04: thay đổi bất thường sau khi cho hoạt động lại cần căn cứ, đúng quyền và người duyệt độc lập', t => {
  const { n, put, create, attempt, patch } = setup(t);
  put(1, 107); put(2, 100);
  let d = patch(releaseWith(n, actor, create(1), run(2)), {
    tier: 'low', tierReason: 'Đã kiểm tra số liệu toàn bộ', riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Căn cứ SOP mẫu',
  });
  const checklist = JSON.parse(d.record.checklist_json);
  checklist.reagent.note = 'Đã kiểm tra hạn dùng';
  d = must(attempt('updateNce', d, { patch: { checklist } }, technician));
  checklist.instrument = { status: 'abnormal', note: 'Kim hút bất thường, đã vệ sinh' };
  const change = { patch: { checklist } };
  const confirmChecklist = 'Đã đối chiếu nhật ký và kết quả QC sau vệ sinh, không cần thay đổi quyết định';
  assert.equal(attempt('updateNce', d, change, reviewer).error.code, 'confirm-checklist');
  assert.equal(attempt('updateNce', d, { ...change, confirmChecklist: 'Đạt' }, reviewer).error.code, 'confirm-checklist');
  assert.equal(attempt('updateNce', d, { ...change, confirmChecklist }, technician).error.code, 'forbidden-release');
  d = must(attempt('updateNce', d, { ...change, confirmChecklist }, reviewer));
  assert.deepEqual(JSON.parse(d.revisions.at(-1).changes_json).confirmChecklist, [null, confirmChecklist]);
  assert.ok(nceHistory(d).some(item => item.actor === reviewer.name && item.detail.includes(confirmChecklist)));
  checklist.instrument.note = 'Kim hút đã thay mới';
  assert.equal(attempt('updateNce', d, change, reviewer).error.code, 'confirm-checklist');
  checklist.instrument = { status: 'ok', note: '' };
  assert.equal(attempt('updateNce', d, change, reviewer).error.code, 'confirm-checklist');
  d = must(attempt('submitNce', d));
  const review = n.getNce(d.record.id, reviewer);
  assert.equal(review.can.approve, false);
  assert.match(review.approve_block, /người xác nhận lại kiểm tra nhanh/);
  assert.equal(n.getNce(d.record.id, independent).can.approve, true);
  assert.equal(attempt('approveNce', d, {}, reviewer).error.code, 'not-independent');
  assert.equal(must(attempt('approveNce', d, {}, independent)).record.status, 'closed');
});
