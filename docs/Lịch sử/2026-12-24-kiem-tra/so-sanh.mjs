// Chạy từ thư mục gốc sau khi đã build. Mọi dòng thử chỉ tồn tại trong bộ nhớ.
import {createRequire} from 'node:module'; import path from 'node:path';
const req=createRequire(path.join(process.cwd(),'package.json'));
const {calculateReagentComparison:calc}=req('./app-dist/main/domain/reagent-stats.js');
const db=req('./app-dist/main/db/open-database.js').openDatabase(':memory:');
const c=req('./app-dist/main/ipc/reagent-handlers.js').createReagentHandlers(db);
const act={userId:'review',username:'admin',name:'Kiểm tra',role:'admin',clientId:'test'};
const must=r=>{if(!r.ok) throw Error(JSON.stringify(r)); return r.data};
const meta=(row,data)=>must(c.saveMetadata({id:row.id,expectedVersion:row.edit_version,data},act));
const rows=(row,values)=>must(c.saveRows({id:row.id,expectedVersion:row.edit_version,rows:values.map(pair=>pair.map(String))},act));
const start=(values,props={})=>meta(rows(meta(must(c.createComparison({data:{name:'Kiểm tra'}},act)),{lotOld:'A',lotNew:'B',...props}),values),{coverageConfirmed:true});
const pairs=(fn,n=20)=>Array.from({length:n},(_,i)=>fn(i+1));
try {
  const show = (id,row) => {
    const {bias,mO,mN,passBias,passScreen,fit,pb,r,passR2,sdd}=row.result;
    console.log(id,{bias,mO,mN,passBias,passScreen,fit,pb,r,passR2,sdd});
  };
  const boundary=pairs(i=>[i+1,Number(((i+1)*1.06).toFixed(2))]);
  show('SS01 · đúng 6%, thứ tự tăng',start(boundary));
  show('SS01 · vẫn 6%, đảo thứ tự',start([...boundary].reverse()));
  show('SS02 · mẫu có Mean gốc bằng 0',start(pairs(()=>[0,0])));
  show('SS02 · cùng Mean 0 nhưng biên độ khác nhau',start(pairs(i=>[i>10?1:-1,i>10?50:-50])));
  show('SS03 · độ dốc -1',start(pairs(i=>[i,21-i])));
  show('SS03 · độ dốc -2',start(pairs(i=>[20+i,91-2*(20+i)])));
  show('SS04 · không có phương sai',start(pairs(()=>[3.7,3.7])));
  const sample=pairs(i=>[i,i]);
  const a=start(sample);
  const off=meta(a,{coverageConfirmed:false});
  const altered=meta(off,{coverageConfirmed:'false'});
  console.log('SS05 · cờ sai kiểu',altered.coverage_confirmed,altered.result.passScreen);
  const same=meta(alt(a),{lotOld:'A',lotNew:'A',date:'2026-02-31'});
  const reverified=meta(same,{coverageConfirmed:true});
  console.log('SS11 · ngày không tồn tại và hai số lô trùng',reverified.lot_old,reverified.lot_new,reverified.date,reverified.result.passScreen);
  const tiny=start(pairs(i=>[i,i*2],5),{alpha:1e-12});
  const stats=req('./app-dist/main/domain/reagent-stats.js');
  console.log('SS13 · biên α',tiny.result.tc2,tiny.result.alpha,stats.reagentTwoSidedPValue(tiny.result.tc2,4));
  function alt(row){return c.listComparisons().find(r=>r.id===row.id);}
  const empty=must(c.saveRows({id:reverified.id,expectedVersion:reverified.edit_version,rows:[]},act));
  console.log('SS06 · số cặp sau khi gửi []',empty.result?.N ?? 0,empty.rows);
  const b=rows(start(sample),pairs(i=>[i,i+20]));
  const newer=rows(b,pairs(i=>[i,i+30]));
  const deleted=c.removeComparison({id:b.id,expectedVersion:b.edit_version},act);
  console.log('SS07 · xoá bản mới hơn',newer.edit_version!==b.edit_version,deleted.ok,c.listComparisons().some(r=>r.id===b.id));
  const nonfinite=start(pairs(i=>[i,i+1]));
  console.log('SS08 · t trên máy chủ và khi tuần tự hoá JSON',nonfinite.result.tStat,JSON.parse(JSON.stringify(nonfinite)).result.tStat);
  const old=c.listQuickValues({type:'sampleType'}).data;
  if(old.length>=3){
    const remove=()=>c.removeQuickListValue({type:'sampleType',index:0},act);
    remove();remove(); console.log('SS09 · cùng xoá chỉ mục 0',old,c.listQuickValues({type:'sampleType'}).data);
  }
  show('Cần chốt SOP · bù trừ sai lệch giữa hai vùng',start(pairs(i=>[i+20,i+20+(i<=10?10:-10)])));
} finally {db.close();}
