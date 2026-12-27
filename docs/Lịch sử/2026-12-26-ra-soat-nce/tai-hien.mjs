// Tái hiện hành vi bằng mã đã biên dịch, chỉ dùng SQLite trong bộ nhớ.
// Kết quả mô tả hành vi của bản được chạy. Không dùng làm tiêu chí đạt nghiệp vụ.
import { createRequire } from 'node:module';
import { makeOperationalQc } from '../../../app/tests/helpers/operational-fixture.mjs';
import { ensureUser, must, releaseWith, releaseByVerificationRun, createIqcNce, validTechnicalAssessment } from '../../../app/tests/helpers/nce-flow.mjs';
const require = createRequire(import.meta.url);
const from = path => require('../../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const { checklistKeys } = from('domain/nce/checklist');
const { computeTechnicalPrefill } = from('domain/nce/technical-prefill');
const { validateNceTechnicalAssessment } = from('domain/nce/technical-assessment');
const a = { userId:'a', username:'a', name:'Người lập', role:'admin', clientId:'test' };
const b = { ...a, userId:'b', username:'b', name:'Người duyệt' };
const day = n => '2026-09-' + String(n).padStart(2,'0');
const run = n => ({ date:day(n), runId:'1' });
const low = { tier:'low', tierReason:'Đã kiểm tra số liệu toàn bộ', riskSeverity:1, riskProbability:1, riskLevel:'low', riskBasis:'Căn cứ SOP mẫu' };
const tech = 'recordNceTechnicalAssessment', patient = 'recordNcePatientImpact';
const quant = { ...validTechnicalAssessment, errorNature:'systematic', metricMode:'calculated',metricReason:'',unit:'%',tea:8,teaSource:'SOP 01',sd:2,sdSource:'SD đích',stableBias:1,incidentBias:5,observedDispersion:0,sampleCount:2 };
const held = { outcome:'not_reported',description:'Đã giữ toàn bộ kết quả trong khoảng',resultCount:0 };
const checks = (s='iqc') => Object.fromEntries(checklistKeys(s,s==='eqa').map(k=>[k,{status:'ok',note:'Đã đối chiếu chứng từ'}]));
const show = (key, value) => console.log(key, JSON.stringify(value));
function audit(key, probe) {
  const db=openDatabase(':memory:');
  try {
    ensureUser(db,a); ensureUser(db,b);
    const c=createConfigHandlers(db), e=createEntryHandlers(db), n=createNceHandlers(db);
    const machine=must(c.saveInstrument({data:{name:'Máy A'}},a));
    const testId=must(c.saveTest({data:{name:'Glucose',instrumentId:machine.id}},a)).id;
    const op=makeOperationalQc(db,{testId,instrumentId:machine.id,assignments:[{level:1,lotNo:'A1'},{level:2,lotNo:'A2'}]});
    const setLevel=(level,qcLotId)=>must(c.saveTestLevel({testId,data:{level,qcLotId,mean:100,sd:2}},a));
    setLevel(1,op.lotIds[0]); setLevel(2,op.lotIds[1]);
    const put=(date,val,level=1)=>must(e.addPoint({data:{testId,level,...run(date),val,retroReason:'Đối chiếu nhật ký vận hành'}},a));
    const both=(date,val)=>{put(date,val);put(date,100,2)};
    const cancel=point=>must(e.voidPoint({data:{pointId:point.id,kind:'data-entry',reason:'Nhập nhầm điểm QC'}},a));
    const create=date=>createIqcNce(n,a,testId,run(date));
    const release=(d,date)=>releaseWith(n,a,d,run(date));
    const read=d=>n.getNce(d.record.id,a);
    const write=(method,d,fields={},actor=a)=>must(n[method]({data:{id:d.record.id,expectedVersion:d.record.row_version,...fields}},actor),method);
    const patch=(d,patch,who)=>write('updateNce',d,{patch},who);
    const prep=(d,note='Đã giữ kết quả và báo phụ trách ca')=>patch(d,{checklist:checks(),containmentNote:note});
    const finish=(d,when)=>write('releaseNce',write(patient,d,{impact:held}),{release:{rerun:run(when),reason:'Đã chạy lại và đối chiếu bằng chứng'}});
    const close=d=>write('approveNce',write('submitNce',d),{},b).record.status;
    const basic=()=>{put(2,107);put(3,100);return patch(release(create(2),3),low)};
    const capa=(result='effective',residualLevel='low',at=9)=>{
      let d=patch(basic(),{tier:'capa',causeStatus:'identified',causeCategory:'other',causeText:'Thiết bị sai số ngẫu nhiên',effectivenessCriteria:'Không còn vi phạm sau khắc phục'});
      d=write('addNceAction',d,{action:{kind:'corrective',description:'Khắc phục lỗi thiết bị',ownerUserId:a.userId,dueDate:day(10)}});
      d=write('completeNceAction',d,{actionId:d.actions[0].id,doneAt:day(5),evidence:'Đã xác nhận kết quả'});
      return write('reviewNceEffectiveness',d,{review:{result,reviewedAt:day(at),evidence:'Theo dõi kết quả kiểm tra sau xử lý',residualSeverity:1,residualProbability:1,residualLevel,residualBasis:'Theo ma trận SOP mẫu'}});
    };
    show(key,probe({db,c,n,testId,machine,op,setLevel,put,both,cancel,create,release,read,write,patch,prep,finish,close,basic,capa}));
  } catch (err) { console.error(key,err.message); process.exitCode=1; }
  finally { db.close(); }
}
audit('01',({put,create,prep,write,finish})=>{
  put(1,107);put(2,100);
  const d=create(1), note=d.containment_draft.replaceAll('[cần ghi]','');
  return {note,status:finish(write(tech,prep(d,note),{assessment:validTechnicalAssessment}),2).record.status};
});
audit('02',({put,create,patch})=>{
  put(1,107);
  const d=create(1), dueDate=d.record.due_date;
  const updated=patch(d,{tier:'capa'});
  return [dueDate,updated.record.due_date,patch(updated,{description:'Chỉ sửa nội dung mô tả',dueDate}).record.due_date];
});
audit('03',({c,put,create,op,read})=>{
  must(c.saveLot({id:op.lotIds[0],data:{lotNo:'A1',level:1,exp:day(10),groupId:op.groupId}},a));
  put(2,107);
  const d=create(2);
  must(c.saveLot({data:{level:2,lotNo:'A1',exp:'2028-03-01'}},a));
  return [d.checklist_hints.qcMaterial,read(d).checklist_hints.qcMaterial];
});
audit('04',({basic,patch,close})=>close(patch(basic(),{checklist:{...checks(),instrument:{status:'abnormal',note:'Kim hút lỗi, chưa xử lý.'}}},b)));
audit('05',({both,create})=>{
  both(1,100);both(2,93);both(3,107);
  const d=create(3);
  return {rules:d.suspect_window.onset_rules,n:d.technical_prefill.sampleCount,bias:d.technical_prefill.incidentBias,sd:d.technical_prefill.observedDispersion};
});
audit('06',({put,create,release,patch,close,n})=>{
  put(1,111);put(2,100);close(patch(release(create(1),2),low));put(1,107,2);
  const pending=n.listNceQueue()[0].rejected_levels.map(x=>x.level);
  const p=create(1).technical_prefill;
  return {pending,suggested:p.level,bias:p.incidentBias};
});
audit('07',({put,both,cancel,create,prep,write,read,patch,close})=>{
  const old=put(1,102);put(1,100,2);both(2,100);both(3,105);both(4,105);both(5,100);
  let d=prep(create(4));
  const initial=d.technical_prefill.stableBias;
  d=write(tech,d,{assessment:quant});d=write(patient,d,{impact:held});
  cancel(old);d=read(d);
  return {initial,current:d.technical_prefill.stableBias,status:close(patch(write('releaseNce',d,{release:{rerun:run(5),reason:'Đối chiếu kết quả chạy lại'}}),low))};
});
audit('07b',({put,both,cancel,create,prep,write,read,finish})=>{
  const old=put(1,101);put(1,100,2);both(2,105);both(3,105);both(4,100);
  let d=write(tech,prep(create(3)),{draft:true,assessment:quant});
  cancel(old);d=read(d);
  const p=d.technical_prefill, assessment={...d.technical_draft.assessment,sampleCount:p.sampleCount,observedDispersion:p.observedDispersion};
  return {draft:assessment.stableBias,current:p.stableBias,status:finish(write(tech,d,{assessment}),4).record.status};
});
audit('08',()=>{
  const point=val=>({mean:56,sd:1.37,val});
  const p=computeTechnicalPrefill({level:1,lot:'A',target:point(56),stable:[point(56),point(56)],incident:[point(58.78),point(58.78)],tea:9,teaSource:'SOP 01'});
  const v=validateNceTechnicalAssessment({...quant,...p},{source:'iqc',runs:[]},{prefill:p}).data;
  return {raw:(58.78-56+1.65*1.37)/56*100,rounded:p.incidentBias+1.65*p.sd,tea:p.tea,signal:v.technicalSignal};
});
audit('09',({both,create,write,prep,finish,patch,close})=>{
  both(1,100);both(2,105);both(3,105);both(4,100);
  const d=prep(create(3));
  const assessment={...validTechnicalAssessment,technicalConclusion:'Chưa kiểm soát được sự cố, chưa đề nghị hoạt động trở lại.'};
  return {suggestion:d.record.error_class,chosen:assessment.errorNature,mode:assessment.metricMode,status:close(patch(finish(write(tech,d,{assessment}),4),low))};
});
audit('10',({put,create,release,read,patch,close})=>{
  put(3,107);put(4,100);
  const d=release(create(3),4);put(2,100);
  const after=read(d);
  return {previous:d.suspect_window.runs,now:after.suspect_window.runs,status:close(patch(after,low))};
});
audit('11',({basic,write,close})=>{
  const d=write(patient,basic(),{impact:{outcome:'reported_corrected',resultCount:3,description:'Ba kết quả cần sửa báo cáo',reference:'BC-01',notified:'Trưởng ca lúc 9h qua điện thoại'}});
  const after=write(patient,d,{impact:held});
  return {previous:d.capa_triggers,now:after.capa_triggers,status:close(after)};
});
audit('12',({put,create,release,patch,close,n})=>{
  put(1,107);const d=create(1);put(1,109,2);put(2,100);
  const tracked=n.listNceQueue().filter(x=>x.record?.id===d.record.id).flatMap(x=>x.rejected_levels.map(p=>p.level));
  const preview=must(n.previewNceRelease({data:{id:d.record.id,rerun:run(2)}},a));
  const status=close(patch(release(d,2),low));
  return {tracked,problems:preview.problems,warnings:preview.warnings.map(w=>w.code),status,backInQueue:n.listNceQueue().flatMap(x=>x.rejected_levels.map(p=>p.level))};
});
audit('13',({put,create,release,cancel,read,patch,close})=>{
  put(1,107);put(2,100);const old=put(2,100,2);
  const d=release(create(1),2);cancel(old);
  const after=read(d);
  const saved=JSON.parse(after.runs.find(r=>r.role==='rerun').snapshot_json);
  return {voidedInSignedRun:saved.points.some(p=>p.pointId===old.id && p.inScope && !p.voided),status:close(patch(after,low))};
});
audit('14',({put,n,c,testId,op,setLevel,read})=>{
  put(2,100);put(2,100,2);
  const d=releaseByVerificationRun(n,a,testId,run(2));
  const m=must(c.saveLot({data:{level:3,lotNo:'A3',groupId:op.groupId}},a));
  setLevel(3,m.id);put(2,100,3);
  return read(d).missing.filter(x=>x.code.startsWith('recheck-'));
});
audit('15',({both,n,testId})=>{
  both(1,105);both(2,105);
  const before=n.listNceQueue();
  const d=releaseByVerificationRun(n,a,testId,run(2));
  const saved=JSON.parse(d.runs.find(r=>r.role==='rerun').snapshot_json);
  return {before:before.length,rules:before.flatMap(row=>row.rejected_levels.map(p=>p.rules)),newVerdict:saved.points.find(p=>p.level===1).verdict,after:n.listNceQueue().length};
});
audit('16',({capa,patch,close})=>close(patch(capa('extend'),low)));
audit('16b',({capa,patch,close})=>{
  const d=patch(capa(),{causeText:'Kết quả điều tra lại đổi nguyên nhân'});
  return {blocked:d.missing.map(m=>m.code),afterDowngrade:close(patch(d,low))};
});
audit('17',({capa,close})=>close(capa('effective','critical')));
audit('18',({db,machine,n,testId,both,patch,write,close})=>{
  const eq=from('ipc/eqa-handlers').createEqaHandlers(db);
  const input={round:{program:'VEQAS',provider:'Trung tâm',programCode:'BC',unitCode:'100',year:2026,round:'ĐỢT 01',reportDate:day(1)},
    rows:[{code:'GLUC',instrument:'Máy A',sample:'M1',unit:'mmol/L',result:8.5,assigned:5,sigmaP:1,zProvider:3.5,peer:{}}],
    source:'pdf',mappings:[{code:'GLUC',instrument:'Máy A',testId}]};
  const first=must(eq.importEqaRound({data:input},a));
  const resultId=first.results[0].id;
  let d=must(n.createNce({data:{source:'eqa',eqaResultId:resultId,expectedEqaFingerprint:eq.getEqaCorrectiveEvidence({resultId}).fingerprint,
    eqaRunDate:day(1),description:'Kết quả ngoại kiểm không đạt',correction:'Đã đối chiếu báo cáo và dữ liệu gốc',holdResults:false,detectedAt:day(1),ownerUserId:a.userId}},a));
  d=patch(d,{...low,tier:'capa',checklist:checks('eqa'),causeStatus:'identified',causeCategory:'eqa_administrative',
    causeText:'Đã xác định lỗi trong khâu gửi kết quả.',effectivenessCriteria:'Đợt kế tiếp đạt, nội kiểm cùng ngày đạt.'});
  d=write(patient,d,{impact:{outcome:'not_applicable',description:'Lỗi hành chính khi gửi ngoại kiểm',resultCount:null}});
  d=write('releaseNce',d,{release:{notApplicable:true,reason:'Lỗi hành chính khi gửi ngoại kiểm'}});
  d=write('addNceAction',d,{action:{kind:'corrective',description:'Đối chiếu hai người trước khi gửi',ownerUserId:a.userId,dueDate:day(2)}});
  d=write('completeNceAction',d,{actionId:d.actions[0].id,doneAt:day(2),evidence:'Đã thực hiện đối chiếu hai người'});
  const sourceFiles=[{fileName:'M1.pdf',sha256:'1'.repeat(64),creationDate:day(4),report:{reportCode:'BC-2',instrumentId:machine.id,samples:['M1'],reportDate:day(2),reportDateFromFile:false,assignedLevel:''}}];
  must(eq.importEqaRound({data:{...input,round:{...input.round,round:'ĐỢT 02',reportDate:day(2)},rows:[{...input.rows[0],result:5,zProvider:0}],sourceFiles}},a));
  must(eq.saveEqaSchedule({data:{programId:first.round.program_id,year:2026,round:'ĐỢT 02',runDate:day(3),dueDate:day(4),instrumentIds:[machine.id]}},a));
  both(3,100);
  d=write('reviewNceEffectiveness',d,{review:{result:'effective',reviewedAt:day(4),evidence:'Đối chiếu đợt ngoại kiểm tiếp theo',residualSeverity:1,residualProbability:1,residualLevel:'low',residualBasis:'Theo ma trận SOP mẫu'}});
  return {report:d.eqa_followup.sample_reports,run:d.eqa_followup.evidence.run_date,status:close(d)};
});
audit('19',({capa,patch,close})=>close(patch(capa(),{effectivenessReviewDue:'2026-08-01'})));
audit('20',({basic,patch,write})=>{
  let d=patch(basic(),{ownerUserId:b.userId});
  d=write('submitNce',d,{},b);d=write('returnNce',d,{note:'Rà soát lại hồ sơ trước khi duyệt'});
  d=patch(d,{ownerUserId:a.userId});d=write('submitNce',d);
  d=write('approveNce',d,{},b);
  return {status:d.record.status,approval:JSON.parse(d.decisions.at(-1).payload_json)};
});
audit('21',({put,create,write})=>{
  put(1,107);
  let d=write(tech,create(1),{draft:true,assessment:validTechnicalAssessment});
  d=write(tech,d,{assessment:validTechnicalAssessment});
  d=write(tech,d,{assessment:{...validTechnicalAssessment,technicalConclusion:'Kết luận lần hai sau rà soát'}});
  return from('domain/nce/presentation').nceHistory(d).map(x=>[x.title,x.detail]);
});
audit('S1',({capa,close})=>close(capa('effective','low',5)));
audit('S2',({basic,write})=>write('returnNce',write('submitNce',basic()),{note:'Người nộp tự trả lại hồ sơ'}).record.status);
