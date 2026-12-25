import assert from 'node:assert/strict';
import { erf, normalCdf, dpmoFromSigma, eqaRoundBias, formatImprovementLimit, sigmaImprovement, sigmaMetric, sigmaQualityDesign, uncertaintyBudget } from '../main/domain/sigma-metrics.ts';
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
near(erf(0), 0); near(erf(1), 0.84270079); near(normalCdf(0), .5); near(dpmoFromSigma(6), 3.40080322);
const sigma = sigmaMetric(15, 2, 3); near(sigma.sigma, 13 / 3); assert.equal(sigmaMetric(15, 2, 0), null);
const budget = uncertaintyBudget({ cv: 3, bias: 1.2, uCref: .3, uCal: .5 }); near(budget.uc, Math.sqrt(9 + 1.53 + .25)); assert.equal(budget.complete, true);
assert.equal(uncertaintyBudget({ cv: 3, bias: 1.2, uCal: .5 }).complete, false);
// S02: đúng ngưỡng theo dữ liệu thập phân, kể cả Bias âm. Không phân bậc theo số hiển thị.
assert.equal(eqaRoundBias(5.2, 5), 4);
assert.equal(eqaRoundBias(4.8, 5), -4);
for (const [edge, tier] of [[3, '3–4'], [4, '4–5'], [5, '5–6'], [6, '≥6']]) {
  const tea = 4 + edge * 2;
  for (const bias of [eqaRoundBias(5.2, 5), eqaRoundBias(4.8, 5)]) {
    const exact = sigmaMetric(tea, bias, 2).sigma;
    assert.equal(exact, edge);
    assert.equal(sigmaQualityDesign(exact, 2).tier, tier);
    const below = sigmaMetric(tea - 1e-12, bias, 2).sigma;
    const above = sigmaMetric(tea + 1e-12, bias, 2).sigma;
    assert.ok(below < edge && above > edge);
    assert.notEqual(sigmaQualityDesign(below, 2).tier, tier);
    assert.equal(sigmaQualityDesign(above, 2).tier, tier);
  }
}
// S08: thay lại ngay số ghi trên thẻ cho từng hướng cải thiện.
for (const [tea, bias, cv] of [[10, 4.01, 1.5], [10, -4.005, 1.501], [10, 4.0050005, 1.5010001]]) {
  const plan = sigmaImprovement(tea, bias, cv);
  const cvGoal = formatImprovementLimit(plan.cvTarget);
  const biasGoal = formatImprovementLimit(plan.biasTarget);
  if (bias === 4.01) assert.equal(cvGoal, '1.4975');
  if (cv === 1.501) assert.equal(biasGoal, '3.996');
  assert.ok(Number(cvGoal) < cv && sigmaMetric(tea, bias, cvGoal).sigma >= 4);
  assert.ok(Number(biasGoal) < Math.abs(bias) && sigmaMetric(tea, biasGoal, cv).sigma >= 4);
}
console.log('app sigma-metrics tests passed');


