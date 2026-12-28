// Thứ tự điều hướng phải theo thanh bước, không theo thứ tự cổng nghiệp vụ.
import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let server;
let nextStage, nceStages, stageForMissing, stageProgress, missingTarget, gateLabel, nceSearchText;
before(async () => {
  server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)),
    logLevel: 'error', appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  ({ nextStage, nceStages, stageForMissing, stageProgress, missingTarget, gateLabel, nceSearchText } = await server.ssrLoadModule('/pages/actions/workflow.ts'));
});
after(async () => { await server?.close(); });

const missing = (...codes) => codes.map((code) => ({ code, message: code }));
const progress = (fields = {}, issues = [], decisions = []) => Object.fromEntries(stageProgress({
  record: { source: 'iqc', status: 'open', next_step: 'release', checklist_json: '{}', ...fields },
  missing: missing(...issues), decisions: decisions.map(type => ({ type })),
}).map(stage => [stage.id, stage]));

test('NCE: hồ sơ đang xử lý không báo đủ phân tầng nếu thiếu căn cứ hoặc lý do xử lý nhanh', () => {
  const low = { tier: 'low', risk_level: 'low', risk_severity: 1, risk_probability: 1, risk_basis: 'SOP 02', tier_reason: 'Đã loại trừ sai số' };
  for (const field of ['risk_severity', 'risk_probability', 'risk_level', 'risk_basis', 'tier_reason']) {
    const stage = progress({ ...low, [field]: field.startsWith('risk_') ? null : ' ' }).capa;
    assert.equal(stage.hint, 'Cần bổ sung', field);
    assert.equal(stage.done, false);
  }
  assert.equal(progress(low).capa.hint, 'Xử lý nhanh');
  assert.equal(progress(low, ['risk']).capa.hint, 'Cần bổ sung');
  assert.equal(progress({ ...low, tier: 'capa', tier_reason: '' }).capa.hint, 'Theo dõi CAPA');
});

test('NCE: dữ liệu kiểm tra nhanh lỗi hoặc sai nguồn không được tính là đã đánh giá', () => {
  for (const checklist_json of ['{', 'null', '[]', '{"qcMaterial":{"status":"root"},"other":{"status":"ok"}}']) {
    assert.equal(progress({ checklist_json }).check.hint, '0/7 mục đã đánh giá');
  }
});

test('NCE: số điều kiện luôn gắn với quyết định sắp tới', () => {
  assert.equal(gateLabel({ next_step: 'release' }, 11), 'Còn 11 điều kiện trước khi cho hoạt động trở lại');
  assert.equal(gateLabel({ next_step: 'submit' }, 2), 'Còn 2 điều kiện trước khi nộp duyệt');
  assert.equal(gateLabel({ next_step: 'approve' }, 1), 'Còn 1 điều kiện trước khi duyệt đóng hồ sơ');
});

test('NCE: trạng thái từng bước theo bằng chứng, không tô đạt khi chưa đến bước đó', () => {
  const initial = progress({}, ['containment', 'missing-rerun', 'patient-impact']);
  assert.deepEqual(Object.values(initial).map(s => s.hint), ['Cần bổ sung', '0/7 mục đã đánh giá', 'Chưa xác minh',
    'Chưa đánh giá', 'Chưa đủ điều kiện', 'Chưa phân tầng', 'Chưa nộp duyệt']);
  assert.equal(Object.values(initial).some(s => s.tone === 'confirmed'), false);
  const review = progress({ status: 'released', next_step: 'submit', tier: 'capa', open_actions: 2 },
    ['patient-impact-coverage', 'actions-open'], ['technical_assessment', 'patient_impact', 'release']);
  assert.equal(review.impact.hint, 'Cần rà soát lại');
  assert.equal(review.capa.hint, '2 hành động đang mở');
  assert.equal(review.technical.hint, 'Đã ghi đánh giá');
  assert.equal(review.release.hint, 'Đã có quyết định');
  assert.equal(progress({ status: 'cancelled', next_step: null }).review.hint, 'Đã huỷ');
  assert.equal(progress({ status: 'closed', next_step: null }).review.hint, 'Đã duyệt đóng');
});

test('NCE: chỉ đánh dấu từng bước có bằng chứng đã lưu và còn phù hợp', () => {
  const record = { description: 'QC mới bị loại', correction: 'Đã kiểm tra', owner_user_id: 'u1', due_date: '2026-12-25',
    hold_results: 1, containment_note: 'Đã giữ kết quả và báo người phụ trách.' };
  assert.equal(progress(record).identity.done, true);
  assert.equal(progress({ ...record, hold_results: 0 }).identity.done, false);
  assert.equal(progress({ ...record, containment_note: 'Giữ từ [cần ghi] và báo trưởng ca.' }).identity.done, false);
  assert.equal(progress({}, [], ['technical_assessment']).technical.done, true);
  assert.equal(progress({}, ['technical-assessment'], ['technical_assessment']).technical.done, false);
  assert.equal(progress({}, ['patient-impact-coverage'], ['patient_impact']).impact.done, false);
  assert.equal(progress({ status: 'cancelled' }, [], ['release']).release.done, false);
  assert.equal(progress({ status: 'released', tier: 'capa', next_step: 'submit' }, ['criteria']).capa.done, false);
  assert.equal(progress({ status: 'closed', next_step: null }).review.done, true);
});

test('NCE: phân biệt số mục đã đánh giá với bằng chứng còn thiếu, ngoại kiểm giữ đúng sáu bước', () => {
  const item = note => JSON.stringify({ qcMaterial: { status: 'abnormal', note } });
  assert.equal(progress({ checklist_json: item('') }).check.hint, '1/7 mục đã đánh giá · Thiếu bằng chứng 1');
  assert.equal(progress({ checklist_json: item('Đổi lọ QC') }).check.hint, '1/7 mục đã đánh giá');
  const eqa = progress({ source: 'eqa', eqa_result_id: 'round-1' });
  assert.equal(Object.keys(eqa).length, 6);
  assert.equal(eqa.technical, undefined);
});
test('NCE: sau xác minh kỹ thuật ưu tiên ảnh hưởng bệnh nhân trước QC chạy lại', () => {
  const record = { next_step: 'release' };
  assert.equal(nextStage(record, missing('technical-assessment', 'missing-rerun', 'patient-impact')), 'technical');
  assert.equal(nextStage(record, missing('missing-rerun', 'patient-impact')), 'impact');
  assert.equal(nextStage(record, missing('patient-impact', 'missing-rerun')), 'impact');
  assert.equal(nextStage(record, missing('missing-rerun')), 'release');
  assert.equal(nextStage(record, missing('missing-rerun', 'patient-impact-coverage')), 'impact');
});

test('NCE: ưu tiên các bước còn thiếu sớm hơn và giữ luồng duyệt', () => {
  assert.equal(nextStage({ next_step: 'release' }, missing('missing-rerun', 'patient-impact', 'check-instrument', 'containment')), 'identity');
  assert.equal(nextStage({ next_step: 'release' }, missing('missing-rerun', 'patient-impact', 'check-instrument')), 'check');
  assert.equal(nextStage({ next_step: 'release' }, []), 'release');
  assert.equal(nextStage({ next_step: 'submit' }, missing('risk', 'release', 'technical-assessment')), 'technical');
  assert.equal(nextStage({ next_step: 'submit' }, []), 'review');
  assert.equal(nextStage({ next_step: 'approve' }, missing('risk')), 'review');
  assert.equal(nextStage({ next_step: null }, []), 'review');
});

test('NCE ngoại kiểm: bỏ xác minh kỹ thuật IQC, phân loại nguyên nhân trước ảnh hưởng bệnh nhân (N-10..N-12)', () => {
  assert.deepEqual(nceStages(true).map((s) => s.id), ['identity', 'check', 'impact', 'release', 'capa', 'review']);
  assert.equal(nceStages(true)[1].label, 'Rà soát & phân loại nguyên nhân');
  assert.deepEqual(nceStages(false).map((s) => s.id), ['identity', 'check', 'technical', 'impact', 'release', 'capa', 'review'], 'hồ sơ nội kiểm giữ 7 bước');
  assert.equal(stageForMissing({ code: 'cause-eqa-category' }, true), 'check');
  assert.equal(stageForMissing({ code: 'cause-eqa-category' }, false), 'capa');
  const eqa = { next_step: 'release', eqa_result_id: 'r1' };
  assert.equal(nextStage(eqa, missing('patient-impact', 'cause-eqa-status')), 'check');
  assert.equal(nextStage({ next_step: 'submit', eqa_result_id: 'r1' }, missing('risk', 'cause')), 'check');
});

test('NCE: định vị đúng trường và nhóm bắt buộc cho hai quy trình', () => {
  const jump = (code, record = {}) => missingTarget({ code }, record);
  assert.equal(jump('containment-blank').field, 'idContainment');
  assert.equal(jump('check-note-qcMaterial').field, 'nce-note-qcMaterial');
  assert.equal(jump('technical-assessment').field, 'techNature');
  assert.equal(jump('patient-impact-start').field, 'impOutcome');
  assert.equal(jump('risk', { risk_severity: 3 }).field, 'riskP');
  assert.equal(jump('cause-eqa-category', { eqa_result_id: 'a' }).stage, 'check');
  assert.equal(jump('cause-eqa-category', { eqa_result_id: 'a' }).field, 'causeCat');
  assert.equal(jump('criteria').part, 'effectiveness');
  assert.equal(jump('actions-open').action, 'complete');
  assert.equal(jump('recheck-rerun-missing-level').stage, 'release');
});

test('NCE: đã chọn QC hợp lệ khác đã ra quyết định, huỷ thì không áp dụng', () => {
  const record = { source: 'iqc', status: 'open', next_step: 'release', checklist_json: '{}' };
  const view = { record, missing: missing('missing-rerun'), decisions: [] };
  const release = ready => stageProgress(view, ready).find(step => step.id === 'release');
  assert.equal(release(false).tone, 'warning');
  assert.equal(release(true).tone, 'info');
  assert.equal(release(true).hint, 'Đủ điều kiện, chờ xác nhận');
  assert.equal(progress({ status: 'cancelled', next_step: null }).release.hint, 'Không áp dụng');
});

test('tìm hồ sơ theo đợt ngoại kiểm không phụ thuộc cách ghi khoảng trắng và dấu tiếng Việt', () => {
  assert.equal(nceSearchText('  ĐỢT  11 / 2026  '), nceSearchText('dot 11/2026'));
  assert.equal(nceSearchText('NCE-20261221-01'), 'nce-20261221-01');
});
