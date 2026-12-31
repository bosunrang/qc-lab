import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTechnicalPrefill, incidentTotalError } from '../../app-dist/main/domain/nce/technical-prefill.js';
import { observedStats } from '../../app-dist/main/domain/observed-stats.js';
import { buildSigmaCohorts } from '../../app-dist/main/domain/sigma-cohort.js';
import { uncertaintyBudget } from '../../app-dist/main/domain/sigma-metrics.js';
import { summarizeReviewGroup } from '../../app-dist/main/domain/monthly-review.js';

test('F01 · nền hằng chuyển sang SD đích, không làm mất biến thiên nhỏ thật', () => {
  const point = val => ({ val, mean: 82, sd: 2 });
  const calc = (last, target = point(82)) => computeTechnicalPrefill({
    level: 1, lot: 'L1', target, tea: 10, teaSource: 'PXN',
    stable: Array.from({ length: 20 }, (_, i) => point(i === 19 ? last : 82.1)),
    incident: [point(88), point(88)],
  });
  const p = calc(82.1);
  assert.equal(p.sd, 2/82*100);
  assert.match(p.sdSource, /đích/);
  assert.ok(Math.abs(incidentTotalError(p) - 11.341463414634147) < 1e-10);
  assert.equal(calc(82.1, {}).sd, null);
  const varied = calc(82.100001);
  assert.ok(varied.sd > 0 && varied.sd < 0.001);
  assert.match(varied.sdSource, /quan sát/);
});

test('F05 · tất cả bộ ba có tổng thập phân bằng 0 đều không có CV', () => {
  const stat = values => observedStats(values.map(val => ({ val })));
  for (let i=-20; i<=20; i++) for (let j=-20; j<=20; j++) {
    if (Math.abs(i+j)>20 || !(i || j)) continue;
    const s = stat([i/10,j/10,-(i+j)/10]);
    assert.equal(s.mean, 0);
    assert.equal(s.cv, null);
  }
  assert.ok(stat([1e-15,2e-15]).cv > 0);
  assert.ok(stat([0.1,0.2,-0.30000000000000004]).cv > 0);
  assert.equal(stat([-98,-100,-102]).cv, 2);
  const rows = Array.from({length:30}, (_,i)=>({
    level:1, lot:'L1', date:'2026-10-'+String(i+1).padStart(2,'0'), val:[1.1,-0.8,-0.3][i%3],
    qc_mean:0.1, qc_sd:1, runStatus:'accepted', status:'accepted', qcMean:0.1, qcSd:1,
  }));
  const group = buildSigmaCohorts(rows,'2026-10',[1],'2026-11-01')[0];
  assert.equal(group.cv,null);
  assert.equal(group.status,'unstable');
  const month = summarizeReviewGroup(rows);
  assert.equal(month.cv,null);
  assert.ok(month.sd > 0);
});

test('F06 · U bằng TEa tại 249 bộ số và hai phía của biên', () => {
  let n=0;
  for (let a=1;a<=300;a++) for (let b=a;b<=300;b++) {
    const c=Math.sqrt(a*a+b*b);
    if (!Number.isInteger(c)) continue;
    n++;
    const calc = tea => uncertaintyBudget({cv:a/100,uCal:b/100,includeBias:false,tea});
    assert.equal(calc(2*c/100).withinTea,true);
    assert.equal(calc(2*c/100-0.0001).withinTea,false);
    assert.equal(calc(2*c/100+0.0001).withinTea,true);
  }
  assert.equal(n,249);
  assert.equal(uncertaintyBudget({cv:2, bias:1, uCal:1, tea:5}).withinTea,null);
});
