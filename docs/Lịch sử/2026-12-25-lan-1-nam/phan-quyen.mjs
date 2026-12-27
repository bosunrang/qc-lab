import assert from 'node:assert/strict';
import { login } from '../../../app/e2e/helpers.mjs';
import { must } from './tram.mjs';

export async function phanQuyen({main,stations,users,call,glucose,today,http}){
  const {instrumentId:id,testId}=glucose;
  const [a,b,c,d,e,f]=stations;
  const instrument=async p=>(await call(p,'listInstruments')).find(r=>r.id===id);
  const initial=await instrument(main);
  const draft=(row,active)=>({id,expectedVersion:row.edit_version,data:{name:row.name,section:row.section,serial:row.serial,active}});
  const operations=['saveInstrument','saveLabProfile','listUsers','updateUser','lockPeriod','saveInstrument'];
  const blocked=await Promise.all(stations.map((p,i)=>call(p,operations[i],draft(initial,false))));
  assert.ok(blocked.every(r=>r?.error?.code==='unknown-operation'));
  const stopped=must(await call(main,'saveInstrument',draft(initial,false)));
  const add=(p,i)=>call(p,'addPoint',{data:{testId,level:1,date:today,runId:String(i+3),val:5.01}});
  try{
    const results=await Promise.all([...stations.slice(0,5).map(add),instrument(f),call(main,'saveInstrument',draft(initial,true))]);
    for(const r of results.slice(0,5))assert.equal(r.error?.code,'instrument-inactive');
    assert.equal(results[5].active,0);
    assert.equal(results[6].error?.code,'stale');
  }finally{must(await call(main,'saveInstrument',draft(stopped,true)));}
  const active=await Promise.all(stations.map(instrument));
  assert.ok(active.every(i=>i.active===1));
  // Khoá tài khoản trạm 5 trước khi gửi lệnh từ phiên vẫn đang mở.
  const account=async()=>must(await call(main,'listUsers')).find(u=>u.id===users[4].id);
  const change=async active=>must(await call(main,'updateUser',{id:users[4].id,expectedVersion:(await account()).edit_version,data:{active}}));
  const before=http.length;
  await change(false);
  let denial;
  try{
    const results=await Promise.all([
      call(a,'getMachineQcDay',id,today),call(b,'analyzeLevel',testId,1),call(c,'getInventory'),
      call(d,'listNceQueue'),add(e,5).then(()=>false,err=>/phiên|đăng nhập/i.test(err.message)),call(f,'getQcMonthlyReview','2026-11')
    ]);
    assert.equal(results[0].length,4);
    assert.equal(results[1].points.filter(p=>p.date===today).length,2);
    assert.equal(results[2].data.revision,136);
    assert.ok(results[3].length>0);
    assert.equal(results[4],true);
    assert.equal(results[5].totals.points,3300);
    await e.locator('#login-username').waitFor({timeout:8000});
    denial=http.slice(before).filter(r=>r.tram===5&&r.status===401).length;
    assert.ok(denial>0);
  }finally{
    await change(true);
    if(await e.locator('#login-username').isVisible())await login(e,users[4]);
  }
  const actors=await Promise.all(stations.map(p=>call(p,'currentUser')));
  assert.deepEqual(actors.map(u=>u?.id),users.map(u=>u.id));
  const after=await call(e,'getMachineQcDay',id,today);
  assert.equal(after.length,4);
  return {adminOnlyDenied:operations,stoppedBlocked:5,staleEditBlocked:true,reactivated:active.length,
    disabledUserDenied:true,http401DuringRevocation:denial,otherReadsPassed:5,loggedInAgain:true,pointsStillPresent:after.length};
}
