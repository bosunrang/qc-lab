import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { must } from './tram.mjs';

const summary=values=>{
  const ms=values.slice().sort((a,b)=>a-b);
  const percentile=p=>Math.round(ms[Math.ceil(ms.length*p)-1]);
  return {n:ms.length,p50:percentile(.5),p95:percentile(.95),max:percentile(1)};
};

export async function dongThoi({stations,users,today,main,call,seed,userDataDir,glucose}){
  const writers=stations.slice(0,5),viewer=stations[5];
  const {tests}=seed;
  assert.equal(users[5].role,'viewer');
  const latencies={},rounds=[],wins=[],saved=[];
  const timed=async(p,m,...args)=>{
    const start=performance.now();
    const response=await call(p,m,...args);
    (latencies[m]??=[]).push(performance.now()-start);
    return response;
  };
  const input=(t,l,r,i)=>({testId:t.testId,date:today,level:l,runId:String(r),
    val:+(t.levels[l-1].mean+(i-2)*t.levels[l-1].sd*.35).toFixed(2)});
  const db=new DatabaseSync(path.join(userDataDir,'qclab.sqlite'),{readOnly:true});
  const active=db.prepare('SELECT * FROM qc_points WHERE test_id=? AND date=? AND level=? AND run_id=? AND voided=0');
  function verify(row,d,i){
    const rows=active.all(d.testId,today,d.level,d.runId);
    assert.equal(rows.length,1);
    const {id,val,operator_id}=rows[0];
    assert.deepEqual([id,val,operator_id],[row.id,d.val,users[i].id]);
    saved.push({id, ...d, user:users[i].username});
  }
  try{
    await Promise.all(stations.map(p=>p.evaluate(()=>{
      window.qcEvents=[];
      window.stopQcListener=window.qcApi.onStoreChanged(event=>{
        if(event.tables?.includes('qc_points'))window.qcEvents.push(event.testIds);
      });
    })));
    const shared=tests.find(t=>t.testId==='test-1');
    // Cùng đích ghi, khác số đo, thay trạm phát lệnh đầu tiên qua mỗi lượt.
    const race=async(m,getData,refusal)=>{
      const k=rounds.length%5;
      const order=[0,1,2,3,4,5].map(j=>j===5?5:(j+k)%5);
      const started=performance.now();
      const responses=await Promise.all(order.map(i=>timed(stations[i],m,{data:getData(i)})));
      const winner=responses.findIndex(r=>r.ok);
      assert.equal(responses.filter(r=>r.ok).length,1,JSON.stringify(responses.map(r=>r.error)));
      for(const [j,r] of responses.entries())if(j!==winner)assert.equal(r.error.code,order[j]===5?'forbidden':refusal);
      const index=order[winner],row=responses[winner].data;
      if(m==='addPoint')verify(row,getData(index),index);
      wins.push(users[index].username);
      rounds.push(Math.round(performance.now()-started));
      return row;
    };
    const bad=await race('addPoint',i=>input(shared,1,1,i),'duplicate-run');
    await race('voidPoint',()=>({pointId:bad.id,kind:'data-entry',reason:'Mô phỏng nhập nhầm số, đối chiếu lại phiếu máy'}),'already-voided');
    assert.equal(db.prepare('SELECT voided FROM qc_points WHERE id=?').get(bad.id).voided,1);
    for(let r=1;r<=4;r++)for(let l=1;l<=2;l++)await race('addPoint',i=>input(shared,l,r,i),'duplicate-run');
    // Mỗi trạm ghi một ô khác. Người giám sát cùng đọc qua LAN khi các trạm đang ghi.
    const others=tests.filter(t=>t!==shared);
    const jobs=others.flatMap(t=>t.levels.map(l=>({t,level:l.level})));
    const readings=[
      ['queryIqcReport',{testId:glucose.testId,from:'2026-01-01',to:today,withNce:true}],
      ['getMachineQcDay',shared.instrumentId,today],
      ['analyzeLevel',shared.testId,1],
      ['getQcMonthlyReview','2026-11']
    ];
    for(let n=0;n<jobs.length;n+=5){
      const group=jobs.slice(n,n+5),req=readings[(n/5)%4];
      const start=performance.now();
      const result=await Promise.all([...group.map(async({t,level},i)=>{
        const data=input(t,level,1,i);
        const response=must(await timed(writers[i],'addPoint',{data}),t.name);
        verify(response,data,i);
      }),timed(viewer,...req)]);
      const observed=result.at(-1);
      if(req[0]==='getQcMonthlyReview')assert.equal(observed.totals.points,3300);
      if(req[0]==='getMachineQcDay')assert.ok(observed.length>=8);
      if(req[0]==='analyzeLevel')assert.equal(observed.points.filter(p=>p.date===today).length,4);
      if(req[0]==='queryIqcReport')assert.equal(observed.points.length,720);
      rounds.push(Math.round(performance.now()-start));
    }
    const events=await Promise.all(stations.map(async p=>{
      await p.waitForFunction(()=>new Set(window.qcEvents.flat()).size===24,undefined,{timeout:8000});
      return p.evaluate(()=>{window.stopQcListener();return window.qcEvents.length;});
    }));
    const valid=saved.filter(r=>r.id!==bad.id);
    const normalize=rows=>rows.map(x=>{
      const testId=x.test_id??x.testId;
      const {mean,sd}=tests.find(t=>t.testId===testId).levels[x.level-1];
      const z=x.test_id?x.z:(x.val-mean)/sd;
      assert.ok(Number.isFinite(z));
      return [testId,x.level,x.run_id??x.runId,Math.round(z*1e7)].join('/');
    }).sort();
    const rowsPerStation=await Promise.all(stations.map(async p=>{
      const rows=(await Promise.all([0,1,2].map(i=>timed(p,'getMachineQcDay','inst-'+i,today)))).flat();
      assert.deepEqual(normalize(rows),normalize(valid));
      return rows.length;
    }));
    const byUser=Object.fromEntries(users.slice(0,5).map(u=>[u.username,valid.filter(s=>s.user===u.username).length]));
    return {raceRounds:wins.length,raceWinners:wins,duplicateRun:36,alreadyVoided:4,viewerDenied:10,
      differentCells:jobs.length,mixedBatches:Math.ceil(jobs.length/5),distinctActive:valid.length,byUser,rowsPerStation,events,
      batches:summary(rounds),latency:Object.fromEntries(Object.entries(latencies).map(([m,x])=>[m,summary(x)]))};
  }finally{db.close();}
}
