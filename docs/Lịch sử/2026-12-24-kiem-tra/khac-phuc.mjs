// Chẩn đoán hồ sơ NCE trên dữ liệu thử trong bộ nhớ. Chạy sau khi đã biên dịch app/main.
import { createRequire } from 'node:module';
import { makeOperationalQc } from '../../../app/tests/helpers/operational-fixture.mjs';
import { ensureUser, must, releaseWith, createIqcNce, validTechnicalAssessment } from '../../../app/tests/helpers/nce-flow.mjs';
import { confirmLock } from '../../../app/tests/helpers/confirm-lock.mjs';
const req = createRequire(import.meta.url);
const from = path => req('../../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const { createWestgardHandlers } = from('ipc/westgard-handlers');
const { createReportHandlers } = from('ipc/report-handlers');
const actor = { userId: 'a', username: 'a', name: 'Người lập', role: 'admin', clientId: 'test' };
const reviewer = { ...actor, userId: 'b', username: 'b', name: 'Người duyệt' };
const run = (day, runId = '1') => ({ date: typeof day === 'number' ? '2026-09-' + String(day).padStart(2, '0') : day, runId });
const ref = d => ({ id: d.record.id, expectedVersion: d.record.row_version });
const low = { tier: 'low', tierReason: 'Đã kiểm tra số liệu toàn bộ', riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Căn cứ SOP mẫu' };
function probe(label, scenario) {
  const db = openDatabase(':memory:');
  try {
    const c = createConfigHandlers(db), e = createEntryHandlers(db), n = createNceHandlers(db), w = createWestgardHandlers(db), report = createReportHandlers(db);
    ensureUser(db, actor); ensureUser(db, reviewer);
    const instrumentId = must(c.saveInstrument({ data: { name: 'Máy thử' } }, actor)).id;
    const testId = must(c.saveTest({ data: { name: 'Glucose', instrumentId } }, actor)).id;
    const op = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'A1' }, { level: 2, lotNo: 'A2' }] });
    for (const level of [1, 2]) must(c.saveTestLevel({ testId, data: { level, qcLotId: op.lotIds[level - 1], mean: 100, sd: 2 } }, actor));
    const put = (day, val, level = 1, lotNo, runId = '1') => must(e.addPoint({ data: { testId, level, ...run(day, runId), val, lotNo, retroReason: 'Đối chiếu nhật ký vận hành' } }, actor));
    const create = day => createIqcNce(n, actor, testId, run(day));
    const release = (d, day) => releaseWith(n, actor, d, run(day));
    const write = (key, d, data = {}, who = actor) => must(n[key]({ data: { ...ref(d), ...data } }, who), key);
    const patch = (d, changes) => write('updateNce', d, { patch: changes });
    const close = d => write('approveNce', write('submitNce', d), {}, reviewer);
    const grouped = () => must(w.saveRuleSetting('2of3-2s', true, actor));
    console.log(label, JSON.stringify(scenario({ db, c, e, n, w, testId, report, op, put, create, release, write, patch, close, grouped })));
  } catch (error) { console.error(label, error.message); process.exitCode = 1; }
  finally { db.close(); }
}
probe('N01', ({put, grouped, create, e, testId}) => {
  grouped(); put(1,100); put(2,105); put(3,100); put(4,105);
  for (let day = 1; day <= 4; day++) put(day,100,2);
  const d = create(4);
  return [e.queryPoints(testId,1).map(p => [p.date,p.verdict,p.rules]),d.suspect_window];
});
probe('N02', ({put, create, release, patch, close}) => {
  put(2,107); put(3,100);
  const d = release(create(2),3);
  const x = close(patch(d, { ...low, holdResults:false, containmentNote:'' }));
  return [x.record.status,x.record.hold_results,x.record.containment_note];
});
probe('N03', ({put, create, release, patch, close, n, testId}) => {
  put(2,107); put(4,100);
  const d = release(create(2),4);
  put(3,107);
  const x = close(patch(d,low));
  return [x.record.status,x.record.tier,n.listNceQueue().map(p => [p.date,!!p.record])];
});
probe('N04', ({put,create,release,patch,close,write}) => {
  put(2,107); put(3,100);
  let d=release(create(2),3);
  d=patch(d,{...low,tier:'capa',causeStatus:'identified',causeCategory:'other',causeText:'Thiết bị sai số ngẫu nhiên',effectivenessCriteria:'Không còn vi phạm sau khắc phục'});
  d=write('addNceAction',d,{action:{kind:'corrective',description:'Thực hiện hành động khắc phục',ownerUserId:actor.userId,dueDate:run(6).date}});
  d=write('completeNceAction',d,{actionId:d.actions[0].id,doneAt:run(5).date,evidence:'Đã xác nhận kết quả'});
  const review={result:'ineffective',reviewedAt:run(9).date,evidence:'Vẫn còn sai số, cần xử lý thêm',residualSeverity:1,residualProbability:1,residualLevel:'low',residualBasis:'Đã thực hiện khắc phục'};
  d=write('reviewNceEffectiveness',d,{review});
  d=write('reviewNceEffectiveness',d,{review:{...review,result:'effective',reviewedAt:run(7).date,evidence:'Dữ liệu ngày 7 đã ổn định'}});
  const x=close(d);
  return [x.record.status,x.actions.length,x.decisions.filter(a=>a.type==='effectiveness').map(a=>JSON.parse(a.payload_json).reviewedAt)];
});
probe('N05',({put,grouped,w,create,release,report,e,testId,n})=>{
  grouped(); must(w.saveRuleSetting('2-2s',false,actor));
  put(29,105);put(30,105); put('2026-10-01',100);
  const d=create(30), before=e.queryPoints(testId,1).map(p=>[p.date,p.verdict,p.rules]);
  must(confirmLock(report,{ym:'2026-09',note:'Khóa hồ sơ tháng 9'},actor));
  const x=release(d,'2026-10-01');
  return [before,x.record.status,e.queryPoints(testId,1).map(p=>[p.date,p.verdict,p.rules]),n.listNceQueue().map(p=>[p.date,p.rejected_levels])];
});
probe('N06', ({put, create, write})=>{
  put(1,107);
  const assessment={...validTechnicalAssessment,metricMode:'calculated',unit:'%',tea:10,teaSource:'TEa nội bộ',sd:2,sdSource:'Nguồn SD thử',observedDispersion:1,sampleCount:10,stableBias:0,incidentBias:6.69998};
  const x=write('recordNceTechnicalAssessment',create(1),{assessment});
  const {technicalSignal,seObs,deltaSeCrit}=JSON.parse(x.decisions.at(-1).payload_json);
  return [assessment.incidentBias/assessment.sd,assessment.tea/assessment.sd-1.65,technicalSignal,seObs,deltaSeCrit];
});
probe('N07',({put,create,release,n,testId,c,op})=>{
  const next=must(c.saveLot({data:{level:1,lotNo:'B1'}},actor));
  must(c.createLotTransition({data:{panelId:op.panelId,fromLotId:op.lotIds[0],toLotId:next.id,startDate:run(1).date,status:'active',criteria:[{testId,level:1,mean:100,sd:2}]}},actor));
  put(2,107);put(2,100,1,'B1');put(3,100);put(3,100,1,'B1');
  const d=create(2);
  const preview=must(n.previewNceRelease({data:{id:d.record.id,rerun:run(3)}},actor));
  return [JSON.parse(d.runs[0].snapshot_json).points.map(p=>[p.lot,p.verdict]),preview.points.map(p=>[p.lot,p.verdict]),preview.problems];
});

probe('N08',({db,n,testId,write})=>{
  const eqa=from('ipc/eqa-handlers').createEqaHandlers(db);
  const input={round:{program:'VEQAS',provider:'Trung tâm',programCode:'BC',unitCode:'100',year:2026,round:'ĐỢT 01',reportDate:run(4).date},
    rows:[{code:'GLUC',instrument:'Máy thử',sample:'M1',unit:'mmol/L',result:8.5,assigned:5,sigmaP:1,zProvider:3.5,peer:{}}],
    source:'pdf',mappings:[{code:'GLUC',instrument:'Máy thử',testId}]};
  const id=must(eqa.importEqaRound({data:input},actor)).results[0].id;
  const source={source:'eqa',eqaResultId:id,expectedEqaFingerprint:eqa.getEqaCorrectiveEvidence({resultId:id}).fingerprint,
    eqaRunDate:run(3).date,description:'Kết quả ngoại kiểm không đáp ứng tiêu chí.',correction:'Đã đối chiếu báo cáo và dữ liệu gốc.',holdResults:false,ownerUserId:actor.userId};
  const create=day=>n.createNce({data:{...source,detectedAt:run(day).date}},actor);
  const denied=create(2);
  const d=must(create(4));
  const x=write('updateNce',d,{detectedAtCorrection:{detectedAt:run(2).date,reason:'Đã kiểm tra nhật ký và xác nhận ngày mới'}});
  return [denied.error?.code,JSON.parse(d.record.eqa_snapshot_json).run_date,x.record.detected_at];
});
probe('N09', ({put,create,release,patch,close,write}) => {
  put(2,107); put(3,100);
  let d=release(create(2),3);
  d=patch(d,{...low,tier:'capa',causeStatus:'identified',causeCategory:'other',causeText:'Thiết bị sai số ngẫu nhiên',effectivenessCriteria:'Không còn vi phạm sau khắc phục'});
  d=write('addNceAction',d,{action:{kind:'corrective',description:'Thực hiện hành động khắc phục',ownerUserId:actor.userId,dueDate:run(6).date}});
  d=write('completeNceAction',d,{actionId:d.actions[0].id,doneAt:run(5).date,evidence:'Đã xác nhận kết quả'});
  const review={result:'ineffective',reviewedAt:run(9).date,evidence:'Vẫn còn sai số, cần xử lý thêm',residualSeverity:1,residualProbability:1,residualLevel:'low',residualBasis:'Đã thực hiện khắc phục'};
  d=write('reviewNceEffectiveness',d,{review});
  const x=close(patch(d,low));
  return [x.record.status,x.record.tier,x.decisions.filter(a=>a.type==='effectiveness').map(a=>JSON.parse(a.payload_json).result)];
});

probe('N10',({put,create,db,testId})=>{
  put(1,100);put(1,100,2);put(2,100);put(3,107);
  const d=create(3);
  const {nceRunOutcomes}=from('db/nce-evaluation');
  return [nceRunOutcomes(db,testId).map(r=>[r.date,r.complete]),d.suspect_window.last_accepted,d.technical_prefill.sampleCount];
});
probe('N11',({put,create,db,testId,op,c,n,write,report})=>{
  put(1,107);put(1,100,2);
  const instrumentId=db.prepare('SELECT instrument_id FROM tests WHERE id=?').get(testId).instrument_id;
  const off=()=>c.savePanel({id:op.panelId,data:{name:'Panel ngừng hoạt động',instrumentId,active:false,testIds:[testId]}},actor);
  const denied=off();
  const d=create(1);
  must(off());
  const before=n.listNceQueue().length;
  const x=write('cancelNce',d,{reason:'Lập nhầm loại hồ sơ, cần lập lại'});
  const after=n.listNceQueue().length;
  const month=report.getQcMonthlyReview('2026-09');
  return [denied.error?.code,before,x.record.status,after,month.pending_runs,month.open_items,db.prepare('SELECT val,voided FROM qc_points WHERE test_id=? AND level=1').get(testId)];
});
probe('N12',({put,create,release,write,patch,close})=>{
  put(2,107);put(3,100);
  const d=release(create(2),3);
  const x=close(patch(write('recordNcePatientImpact',d,{impact:{outcome:'reported_no_impact',resultCount:0,description:'Đã trả và rà soát kết quả'}}),low));
  const {outcome,resultCount}=JSON.parse(x.decisions.filter(a=>a.type==='patient_impact').at(-1).payload_json);
  return [x.record.status,outcome,resultCount];
});

probe('N13',({put,create,n,testId,db,release,close,patch})=>{
  put(2,107);put(2,108,1,undefined,'01');
  put(3,100);
  const d=create(2);
  const q=n.listNceQueue().map(t=>[t.run_id,t.record?.nce_id]);
  const x=close(patch(release(d,3),low));
  const {recordOfRun}=from('db/nce-repository');
  return [q,x.record.status,d.runs.map(r=>r.run_id),recordOfRun(db,testId,run(2).date,'01'),n.listNceQueue().map(t=>[t.run_id,t.record?.nce_id])];
});
probe('N14',({put,create,n,write})=>{
  put(2,107);
  let d=write('addNceAction',create(2),{action:{kind:'corrective',description:'Kiểm tra và hiệu chuẩn',ownerUserId:actor.userId,dueDate:run(5).date}});
  d=write('cancelNce',d,{reason:'Đã nhầm hồ sơ cần lập lại'});
  const {filterNceRecords}=from('domain/nce/presentation');
  return [d.record.status,d.record.open_actions,d.record.overdue_actions,filterNceRecords(n.listNce(),'overdue',actor.userId).length];
});

probe('N15',({put,create,release,close,patch,n,db,testId,e})=>{
  put(2,107);put(3,100);
  const d=close(patch(release(create(2),3),low));
  put(2,108,2);
  const m2=e.queryPoints(testId,2)[0];
  const resolved=from('db/nce-repository').nceResolvedPointIds(db,testId).includes(m2.id);
  const retry=n.createNce({data:{source:'iqc',testId,trigger:run(2),description:'Kết quả vào muộn, M2 không đạt',correction:'Dừng trả kết quả',holdResults:true,detectedAt:run(2).date,ownerUserId:actor.userId}},actor);
  return [d.record.status,m2.verdict,resolved,n.listNceQueue(),retry.error?.code];
});

const { queuePage } = await import('../../../app/renderer/pages/actions/queue-groups.ts');
probe('N16',({put,n})=>{
  for(let i=1; i<=10; i++) put(2,107,1,undefined,'2026-09-02-'+i);
  const rows=n.listNceQueue();
  return [rows[0].run_id,queuePage(rows,1).groups[0].rows.map(row=>row.run_id)];
});
