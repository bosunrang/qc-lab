// Nạp đúng hàm mà Tổng quan đang dùng. Chỉ thao tác với SQLite trong bộ nhớ.
import {createRequire} from 'node:module';
import {makeOperationalQc} from '../../../app/tests/helpers/operational-fixture.mjs';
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
import {createServer} from 'vite';import path from 'node:path';
const srv=await createServer({configFile:false,root:path.resolve('app/renderer'),logLevel:'error',appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]}});
const model=await srv.ssrLoadModule('/view-models/dashboard-view-model.ts');await srv.close();
const wg=ipc('westgard').createWestgardHandlers(db);
const today=req('../../../app-dist/main/domain/local-date.js').isoLocalDate();
const dash=()=>model.buildDashboardViewModel(model.operationalDashboardSummaries(wg.listTestSummaries(),c.listTests(),c.listPanels()),[]);
const stop=()=>c.saveInstrument({id:ins.id,expectedVersion:ins.edit_version,data:{name:ins.name,active:false}},act);
try {
  must(stop());
  console.log('TQ01 · máy đã ngừng',dash().devices.length,dash().kpi,add(today,100).error?.code);
  const stopped=c.listInstruments().find(item=>item.id===ins.id);
  must(c.saveInstrument({id:ins.id,expectedVersion:stopped.edit_version,data:{name:ins.name,active:true}},act));
  must(add(today,107));must(add(today,200,'1',{level:2}));must(add(today,100,'2'));
  const view=dash(), m2=e.queryPoints(testId,2)[0];
  console.log('TQ02 · đủ số ô nhưng mức 2 chưa được chấp nhận',{
    thietBi:view.devices[0]?.state,tienDo:view.kpi,canhBao:view.urgent.length,
    muc2:m2.accepted,biLoaiBoi:m2.runRejectedBy,tyLe:view.daily.at(-1),
    choHoSo:rp.getQcMonthlyReview(today.slice(0,7)).pending_runs.length,
  });
} finally {db.close();}

