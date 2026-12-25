// Kiểm tra biên bản, ký và phụ lục NCE. Mọi dữ liệu đều ở trong bộ nhớ.
import {createRequire} from 'node:module';
import {makeOperationalQc} from '../../../app/tests/helpers/operational-fixture.mjs';
import {ensureUser,createIqcNce} from '../../../app/tests/helpers/nce-flow.mjs';
const req=createRequire(import.meta.url), db=req('../../../app-dist/main/db/open-database.js').openDatabase(':memory:');
const ipc=name=>req('../../../app-dist/main/ipc/'+name+'-handlers.js');
const c=ipc('config').createConfigHandlers(db), e=ipc('entry').createEntryHandlers(db), rp=ipc('report').createReportHandlers(db);
const act={userId:'u1', username:'admin',name:'Kiểm tra',role:'admin',clientId:'tmp'};
const must=r=>{if(!r.ok) throw Error(JSON.stringify(r));return r.data};
const ins=must(c.saveInstrument({data:{name:'Máy thử'}},act));
const t=must(c.saveTest({data:{name:'Glucose',instrumentId:ins.id,unit:'mmol/L'}},act)), testId=t.id;
const op=makeOperationalQc(db,{testId,instrumentId:ins.id,assignments:[{level:1,lotNo:'L1'},{level:2,lotNo:'L2'}]});
const setRange=(mean=10,sd=1,extra={})=>c.saveTestLevel({testId,data:{level:1,qcLotId:op.lotIds[0],mean,sd,...extra}},act);
must(setRange(100,2));must(c.saveTestLevel({testId,data:{level:2,qcLotId:op.lotIds[1],mean:200,sd:2}},act));
const add=(date,val,runId='1',extra={})=>e.addPoint({data:{testId,level:1,date,val,runId,...extra}},act);
ensureUser(db,act);
const n=ipc('nce').createNceHandlers(db);
const date='2026-09-02',ym=date.slice(0,7);
const setup=()=>{
 const b=must(c.saveLot({data:{level:1,lotNo:'B1'}},act));
 must(c.createLotTransition({data:{panelId:op.panelId,fromLotId:op.lotIds[0],toLotId:b.id,startDate:'2026-09-01',status:'active',criteria:[{testId,level:1,mean:100,sd:2}]}},act));
};
const get=()=>rp.getQcMonthlyReview(ym);
const {reviewSnapshotKey}=req('../../../app-dist/main/domain/monthly-review.js');
const sign=(expectedReview)=>rp.signQcMonthlyReview({data:{ym,conclusion:'monitor',note:'Xem xét kết quả giả lập tháng 9',expectedReview}},act);
try {
  setup();
  must(add(date,107));
  const before=get();
  must(add(date,107,'1',{lotNo:'B1'}));
  const after=get();
  console.log('BC01',rp.queryReport({testId}).map(p=>[p.lot,p.verdict,p.accepted]),
    db.prepare('SELECT lot,run_context FROM qc_points WHERE test_id=?').all(testId),after.totals,after.machine_summaries[0].rejected_runs);
  console.log('BC03',sign(reviewSnapshotKey(before)).error?.code,sign().ok);
  const other='2026-09-03';
  must(add(other,107));must(add(other,100,'1',{lotNo:'B1'}));
  const d=createIqcNce(n,act,testId,{date:other,runId:'1'});
  console.log('BC02',JSON.parse(d.runs[0].snapshot_json).points.map(p=>[p.lot,p.verdict]));
  for(const g of rp.listIqcReportLotGroups(testId)){
    const r=rp.queryIqcReport({testId,from:other,to:other,lotGroupId:g.id,withNce:true});
    console.log(g.kind,r.points.map(p=>[p.lot,p.verdict]),r.nce.map(row=>row.nce_id));
  }
  const month='2026-10';
  must(add(month+'-01',94.63));
  const read=()=>rp.getQcMonthlyReview(month);
  const signed=must(rp.signQcMonthlyReview({data:{ym:month,conclusion:'monitor',note:'Kiểm tra số liệu thử',expectedReview:reviewSnapshotKey(read())}},act));
  must(rp.lockPeriod({data:{ym:month}},act));
  const units=data=>data.rows.map(x=>[x.mean,x.unit,x.decimal_places]);
  console.log('BC10 · khi ký',units(read()));
  must(c.saveTest({id:testId,data:{name:t.name,unit:'mg/dL',decimalPlaces:0,instrumentId:ins.id}},act));
  const now=read(), original=must(rp.getQcMonthlyReviewSignedCopy(month,signed.id));
  console.log('BC10 · sau đổi',units(now),now.signature_stale,rp.isPeriodLocked(month),units(original.data));
  const cur=ipc('westgard').createWestgardHandlers(db).listTestSummaries()[0];
  const last=cur.levels[0].latest;
  console.log('BC10 · định dạng tại Tổng quan',last.val.toFixed(cur.decimalPlaces),cur.unit,last.val);
} finally {db.close();}

