// Đánh giá kỹ thuật IQC theo SOP bổ sung ngày 2026-10-27: công thức chỉ
// tạo tín hiệu kỹ thuật; quyết định ảnh hưởng bệnh nhân vẫn là bước riêng.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { dossier, point, run } from './helpers/nce-fixture.mjs';

const require = createRequire(import.meta.url);
const { validateNceTechnicalAssessment, nceRequiresMeanResetReview, nceTechnicalAssessmentMissing } = require('../../app-dist/main/domain/nce/technical-assessment.js');
const { technicalCautions } = require('../../app-dist/main/domain/nce/technical-prefill.js');

const calculated = (over = {}) => ({
  errorNature: 'systematic', verificationMethod: 'Đối chiếu biểu đồ QC và nhật ký hiệu chuẩn',
  correctiveEvidence: 'Đã hiệu chuẩn lại và xác minh bằng tập dữ liệu độc lập',
  technicalConclusion: 'Sai số hệ thống đã được kiểm soát sau hiệu chuẩn',
  metricMode: 'calculated', metricReason: '', unit: '%', tea: 10, teaSource: 'CLIA 2024',
  stableBias: 1, incidentBias: 5, postCorrectionBias: 1, sd: 2, sdSource: '20 lần QC ổn định',
  observedDispersion: 2, sampleCount: 10,
  meanResetDecision: 'not_applicable', meanResetReason: '', meanResetEvidence: '',
  ...over,
});

test('tính đúng ΔSEcrit, ΔREcrit, SEobs và REobs', () => {
  const checked = validateNceTechnicalAssessment(calculated(), dossier());
  assert.equal(checked.ok, true, checked.message);
  assert.equal(checked.data.deltaSeCrit, 2.85);
  assert.equal(checked.data.deltaReCrit, 9 / (1.65 * 2));
  assert.equal(checked.data.seObs, 2);
  assert.equal(checked.data.reObs, 1);
  assert.equal(checked.data.technicalSignal, 'below_threshold');
});

test('N06: so sánh SE và RE ngay dưới, bằng và trên ngưỡng trước khi làm tròn', () => {
  for (const offset of [-0.00002, 0, 0.00002]) {
    const se = validateNceTechnicalAssessment(calculated({ stableBias: 0, incidentBias: 6.7 + offset }), dossier()).data;
    const re = validateNceTechnicalAssessment(calculated({ stableBias: 0, incidentBias: 0, observedDispersion: 10 / 1.65 + offset }), dossier()).data;
    assert.equal(se.seObs, (6.7 + offset) / 2);
    for (const result of [se, re]) assert.equal(result.technicalSignal, offset < 0 ? 'below_threshold' : 'exceeds_threshold');
  }
});

test('sai số hỗn hợp cộng độ lệch với độ phân tán tăng khi so TEa', () => {
  const signal = over => validateNceTechnicalAssessment(calculated({ errorNature: 'mixed', stableBias: 0, ...over }), dossier()).data.technicalSignal;
  // Riêng độ lệch (5 + 3,3) hay riêng độ phân tán (6,6) đều dưới TEa 10,
  // nhưng cùng xảy ra thì 5 + 1,65 × 4 = 11,6 vượt TEa.
  assert.equal(signal({ incidentBias: 5 }), 'below_threshold');
  assert.equal(signal({ incidentBias: 0, observedDispersion: 4 }), 'below_threshold');
  assert.equal(signal({ incidentBias: 5, observedDispersion: 4 }), 'exceeds_threshold');
  assert.equal(signal({ incidentBias: -5, observedDispersion: 4 }), 'exceeds_threshold');
  // Dịch chuyển ngược phía Bias nền vẫn khớp SEobs 3,5 ≥ ΔSEcrit 2,35.
  assert.equal(signal({ stableBias: 2, incidentBias: -5 }), 'exceeds_threshold');
});

test('lưu ý độ tin cậy: phương pháp không đạt TEa, Bias từ một điểm, độ phân tán ít điểm', () => {
  const count = (v, pattern) => technicalCautions(v).filter(text => pattern.test(text)).length;
  // 1,65 × 1,786 = 2,947 > TEa 2,857 dù chưa biết Bias ổn định.
  assert.equal(count({ tea: 2.857, sd: 1.786, stableBias: null }, /ΔSEcrit/), 1);
  assert.equal(count({ tea: 10, sd: 2, stableBias: 6.8 }, /ΔSEcrit/), 1);
  assert.equal(count({ tea: 3.3, sd: 2, stableBias: 0 }, /ΔSEcrit/), 1, 'đúng bằng ngưỡng');
  assert.equal(count({ tea: 10, sd: 2, stableBias: 1 }, /ΔSEcrit/), 0);
  assert.equal(count({ incidentBiasCount: 1 }, /1 điểm QC/), 1);
  assert.equal(count({ incidentBiasCount: 2 }, /1 điểm QC/), 0);
  assert.equal(count({ sampleCount: 2 }, /Độ phân tán/), 1);
  assert.equal(count({ sampleCount: 20 }, /Độ phân tán/), 0);
  assert.deepEqual(technicalCautions({ tea: null, sd: null, stableBias: null, sampleCount: null }), []);
});

test('SEobs đo dịch chuyển so với Bias ổn định; Bias sau khắc phục không chặn release', () => {
  // Khắc phục chưa đưa Bias về đúng mốc cũ (sau sửa = 3, ổn định = 1): SEobs
  // vẫn đo |5 − 1| / 2 = 2, cùng mốc với ΔSEcrit.
  assert.equal(validateNceTechnicalAssessment(calculated({ postCorrectionBias: 3 }), dossier()).data.seObs, 2);
  // Lúc sự cố |Bias| + 1,65·SD = 9 + 3,3 > TEa 10 ⇔ SEobs 4 ≥ ΔSEcrit 2,85.
  assert.equal(validateNceTechnicalAssessment(calculated({ incidentBias: 9 }), dossier()).data.technicalSignal, 'exceeds_threshold');
  const noPost = validateNceTechnicalAssessment(calculated({ postCorrectionBias: null }), dossier());
  assert.equal(noPost.ok, true, noPost.message);
  assert.equal(validateNceTechnicalAssessment(calculated({ stableBias: null }), dossier()).code, 'technical-bias');
});

test('sai số hệ thống không được bỏ qua đánh giá định lượng', () => {
  const checked = validateNceTechnicalAssessment({ ...calculated(), metricMode: 'not_applicable', metricReason: 'Không có đủ dữ liệu để tính trong ca trực' }, dossier());
  assert.equal(checked.code, 'technical-systematic-metrics');
});

test('luật dịch chuyển dài bắt buộc kết luận riêng về Mean/SD', () => {
  const shiftRun = run('2026-10-01', '1', [point(1, { verdict: 'rej', rules: ['8x'] })]);
  const shifted = dossier({ runs: [{ role: 'trigger', snapshot: shiftRun }] });
  assert.equal(nceRequiresMeanResetReview(shifted), true);
  assert.equal(validateNceTechnicalAssessment(calculated(), shifted).code, 'technical-mean-reset');
  assert.equal(validateNceTechnicalAssessment(calculated({ meanResetDecision: 'eligible', meanResetReason: 'Đổi lô thuốc thử đã được thẩm định', meanResetEvidence: '20 điểm độc lập sau đổi lô, hồ sơ LT-01' }), shifted).ok, true);
  assert.equal(validateNceTechnicalAssessment(calculated({ postCorrectionBias: null, meanResetDecision: 'eligible', meanResetReason: 'Đổi lô thuốc thử đã được thẩm định', meanResetEvidence: '20 điểm độc lập sau đổi lô, hồ sơ LT-01' }), shifted).code, 'technical-mean-reset-metrics', 'xét Mean/SD mới vẫn cần Bias sau khắc phục');
  assert.equal(validateNceTechnicalAssessment(calculated({ postCorrectionBias: 3, meanResetDecision: 'eligible', meanResetReason: 'Đổi lô thuốc thử đã được thẩm định', meanResetEvidence: '20 điểm độc lập sau đổi lô, hồ sơ LT-01' }), shifted).code, 'technical-mean-reset-bias');
});

test('cổng IQC yêu cầu đánh giá gần nhất hợp lệ; nguồn khác không yêu cầu', () => {
  assert.deepEqual(nceTechnicalAssessmentMissing(dossier({ technicalAssessments: [] })).map((item) => item.code), ['technical-assessment']);
  assert.deepEqual(nceTechnicalAssessmentMissing(dossier({ source: 'instrument', technicalAssessments: [] })), []);
});
