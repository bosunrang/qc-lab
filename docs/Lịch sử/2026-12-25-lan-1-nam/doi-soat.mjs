import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { must } from './tram.mjs';

// Đối chiếu từng ID, giá trị và người nhập với dữ liệu thật trên máy chủ tạm.
export async function doiSoat({main,stations,call,seed,glucose,today,userDataDir,from,to}){
  const db=new DatabaseSync(path.join(userDataDir,'qclab.sqlite'),{readOnly:true});
  try{
    const one=sql=>db.prepare(sql).get().n;
    const totals=db.prepare('SELECT COUNT(*) total, SUM(voided) voided,SUM(1-voided) active, COUNT(DISTINCT date) days,COUNT(DISTINCT test_id) tests FROM qc_points').get();
    const duplicate=one('SELECT COUNT(*) n FROM (SELECT 1 FROM qc_points WHERE voided=0 GROUP BY test_id,date,level,run_id,lot HAVING COUNT(*)>1)');
    const byDate=db.prepare('SELECT date,SUM(1-voided) n FROM qc_points GROUP BY date ORDER BY date').all();
    assert.equal(duplicate,0);
    assert.equal(totals.days,366);
    assert.ok(byDate.slice(0,-1).every(({n})=>n===110));
    assert.equal(byDate.at(-1).n,64);
    assert.equal(totals.active,seed.active+64);
    assert.equal(totals.voided,seed.voided+1);
    const points=new Map(db.prepare('SELECT id,test_id,date,run_id,lot,level,val,voided,operator_name FROM qc_points').all().map(p=>[p.id,p]));
    const tests=[glucose,...seed.tests],months=[],stats=new Map(),rejectedRuns=new Set();
    let wgCount=0,matched=0,matchedVoided=0;
    const key=(ym,t,level,lot)=>[ym,t,level,lot].join('/');
    // Lấy cả hai đời lô từ các trạm, đối chiếu cả điểm huỷ và tách điểm bị loại.
    for(let b=0;b<tests.length;b+=6){
      await Promise.all(tests.slice(b,b+6).map(async(t,j)=>{
        const page=stations[j],testId=t.testId;
        const data=await call(page,'queryIqcReport',{testId,from,to:today,withNce:true});
        const levels=t.levels??[{level:1,lot:t.lot1},{level:2,lot:t.lot2}];
        for(const p of data.points){
          const source=points.get(p.id);
          assert.ok(source,'ID trùng hoặc không có trong SQLite '+p.id);
          for(const k of Object.keys(source))assert.equal(p[k],source[k],p.id+' '+k);
          points.delete(p.id);
          const id=key(p.date.slice(0,7),testId,p.level,p.lot);
          const s=stats.get(id)??{accepted:[],voided:0,rejected:0};
          if(p.voided){matchedVoided++;s.voided++;}
          else{matched++;if(p.accepted)s.accepted.push(p.val);else {s.rejected++;rejectedRuns.add([testId,p.date,p.run_id].join('/'));}}
          stats.set(id,s);
        }
        for(const {level,lot} of levels){
          const r=await call(page,'analyzeLevel',testId,level);
          const expected=new Map(data.points.filter(p=>!p.voided&&p.level===level&&p.lot===lot).map(p=>[p.id,p]));
          assert.equal(r.points.length,expected.size,t.name+' '+level);
          for(const p of r.points){
            const ref=expected.get(p.id);
            assert.ok(ref,p.id);
            assert.deepEqual([p.accepted,p.verdict,p.val],[ref.accepted,ref.verdict,ref.val],t.name+' '+p.id);
            wgCount++;
          }
        }
      }));
    }
    assert.equal(points.size,0);
    let checks=0,maxDifference=0;
    for(const [ym,n] of Object.entries(seed.months)){
      const review=await call(main,'getQcMonthlyReview',ym);
      const {points,accepted,rejected,voided}=review.totals;
      assert.equal(points,n+(ym===today.slice(0,7)?64:0));
      assert.equal(accepted+rejected,points);
      for(const r of review.rows){
        const id=key(ym,r.test_id,r.level,r.lot);
        const s=stats.get(id);
        assert.ok(s,id);
        const a=s.accepted;
        assert.deepEqual([r.n,r.accepted,r.rejected,r.voided],[a.length+s.rejected,a.length,s.rejected,s.voided],id);
        const mean=a.reduce((s,v)=>s+v,0)/a.length;
        const sd=Math.sqrt(a.reduce((s,v)=>s+(v-mean)**2,0)/(a.length-1));
        const diff=Math.max(Math.abs(mean-r.mean),Math.abs(sd-r.sd),Math.abs(100*sd/mean-r.cv));
        assert.ok(diff<1e-8,id+' Δ = '+diff);
        maxDifference=Math.max(maxDifference,diff);
        stats.delete(id);
        checks++;
      }
      months.push({ym,points,accepted,rejected,voided,series:review.rows.length});
    }
    assert.equal(stats.size,0);
    const queue=await call(stations[1],'listNceQueue');
    const pending=queue.filter(row=>!row.record).map(row=>[row.test_id,row.date,row.run_id].join('/'));
    rejectedRuns.delete([glucose.testId,today,'1'].join('/'));
    assert.deepEqual(pending.sort(),[...rejectedRuns].sort());
    const audit=must(await call(main,'verifyActivityChainNow'));
    assert.ok(audit.ok&&audit.unhashed===0);
    return {from,to,today,totals,duplicate,matched,matchedVoided,wgCount,checks,maxDifference,months,unreviewedRuns:pending.length,audit};
  }finally{db.close();}
}
