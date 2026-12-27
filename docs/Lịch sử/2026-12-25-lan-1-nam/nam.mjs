// Các đích, độ lệch và chỉ số ở đây chỉ nhằm thử phần mềm, không dùng ở phòng xét nghiệm.
import { seedCatalog, levelsOf } from '../../../app/tests/helpers/realistic-fixture.mjs';
import { dayOf } from './tram.mjs';
import assert from 'node:assert/strict';

const machines=['AU680-B','DxH-C','ABL-D'];
const profiles=[
  [['Urea','mmol/L',5.5,13,.15],['Creatinine','µmol/L',86,210,2],['AST','U/L',33,115,1.5],['ALT','U/L',40,125,1.5],['Cholesterol','mmol/L',4.3,7.4,.13],['Triglyceride','mmol/L',1.5,3.5,.06],['Albumin','g/L',32,48,.8],['Acid uric','µmol/L',310,550,6]],
  [['WBC','G/L',4,10,.15],['HGB','g/L',90,145,2],['PLT','G/L',100,300,4],['RBC','T/L',3.2,5,.08],['HCT','%',31,42,.7],['MCV','fL',75,91,1.2],['MCH','pg',25,31,.6],['MCHC','g/L',300,335,4]],
  [['Sodium','mmol/L',130,150,1.4],['Potassium','mmol/L',3.7,5.6,.1],['Chloride','mmol/L',90,110,1.5],['Calcium','mmol/L',1.17,1.5,.04],['pH','pH',7.2,7.5,.02],['pCO2','mmHg',35,55,1.1],['pO2','mmHg',65,112,2.4],['Lactate','mmol/L',1.4,3.5,.06]]
];
const round=x=>+x.toFixed(2);
export function seed(db,{users,from,today}){
  const writers=users.filter(u=>u.role==='technician');
  seedCatalog(db,{TESTS:24,DAYS:366,LOT_PERIODS:2});
  db.exec('BEGIN IMMEDIATE');
  const periods=db.prepare('SELECT * FROM perf_lot_period ORDER BY k,t,level').all();
  const insert=db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val,value_decimals,qc_mean,qc_sd,entry_seq,run_level_count,operator_id,operator_username,operator_name,voided,void_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const update=db.prepare('UPDATE test_levels SET mean=?,sd=?,mean_sd_history_json=? WHERE test_id=? AND level=?');
  const tests=[];
  const date0=db.prepare("SELECT date('now','localtime') d").get().d;
  for(const [i,name] of machines.entries()){
    db.prepare('UPDATE instruments SET name=? WHERE id=?').run(name,'inst-'+i);
    db.prepare('UPDATE qc_panels SET name=? WHERE id=?').run('Nội kiểm '+name,'panel-'+i);
    for(const k of [0,1]){
      const start=dayOf(k*183),grp='grp-'+i+(k?'':'-0');
      db.prepare('UPDATE qc_lots SET opened=? WHERE group_id=?').run(start,grp);
      if(!k)db.prepare('UPDATE lot_groups SET stopped_at=? WHERE id=?').run(dayOf(183),grp);
    }
  }
  db.prepare('UPDATE lot_transitions SET start_date=?,approved_at=?,approved_by=?').run(dayOf(183),dayOf(183)+'T08:00:00.000Z','quantri');
  db.prepare('UPDATE test_levels SET mean_sd_effective_from=? WHERE test_id LIKE ?').run(dayOf(183),'test-%');
  for(const p of periods){
    const {test_id:testId,t,level,k}=p;
    const [name,unit,m1,m2,sd]=profiles[t%3][Math.floor(t/3)];
    const base=[0,m1,m2,m2+(m2-m1)*.6][level];
    p.mean=round(base-(k?0:sd*.3));
    p.sd=round(sd*(level===1?1:1.25));
    if(!k)continue;
    if(level===1){
      db.prepare('UPDATE tests SET name=?,unit=? WHERE id=?').run(name,unit,testId);
      tests.push({testId,name,instrumentId:'inst-'+(t%3),levels:[]});
    }
    const prev=periods.find(a=>a.t===t&&a.level===level&&!a.k);
    const history=JSON.parse(db.prepare('SELECT mean_sd_history_json h FROM test_levels WHERE test_id=? AND level=?').get(testId,level).h);
    Object.assign(history[0],{mean:prev.mean,sd:prev.sd,effectiveFrom:from,effectiveTo:dayOf(183),savedAt:dayOf(183)+'T08:00:00.000Z'});
    update.run(p.mean,p.sd,JSON.stringify(history),testId,level);
    tests[t].levels.push({level,mean:p.mean,sd:p.sd,lot:p.lot});
  }
  let seq=730,voided=0,warnings=0,state=20261225;
  const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const months={};
  for(let d=0;d<365;d++){
    const date=dayOf(d),ym=date.slice(0,7);
    months[ym]=(months[ym]??0)+110;
    for(let r=1;r<=2;r++)for(const p of periods){
      if(p.k!==+(d>=183))continue;
      const {t,level,lot,mean,sd}=p;
      const user=writers[(d*2+r+t%3)%writers.length];
      const special=(d*2+r+37*t+level*7)%271===0;
      const value=special?2.25:Math.min(1.8,Math.max(-1.8,(rand()+rand()+rand()-1.5)*1.76));
      // Giữ các lô lưu trữ ổn định vì bản nạp tắt không lập hồ sơ NCE cho lô cũ.
      // Dùng cùng chuỗi số giả ngẫu nhiên cho lô mới, có cả điểm bị loại để kiểm tra hàng chờ.
      const z=p.k?value:[-.33,.76,-1.24,.31,.58,-.72,-.61,.94,.27,-.53,1.31,-.84][(2*d+r+level*4+t)%12]+value*.07;
      const add=(value,v)=>insert.run('nam-'+(++seq),p.test_id,level,date,String(r),lot,round(value),2,mean,sd,seq,levelsOf(t),user.id,user.username,user.name,v,v?'Nhập nhầm số, đã đối chiếu và nhập lại':'');
      if((d*2+r+39*t+level*11)%503===0){add(mean+sd*1.5,1);voided++;}
      if(p.k&&special)warnings++;
      add(mean+sd*z,0);
    }
  }
  db.exec('COMMIT');
  assert.equal(seq-voided,40150);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  console.log('Lịch sử',from,dayOf(364),seq,'điểm, đã huỷ',voided);
  return {tests,months,active:seq-voided,voided,warnings,clock:date0,reference:today};
}
