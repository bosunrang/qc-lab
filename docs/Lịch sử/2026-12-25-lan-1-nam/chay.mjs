// Chạy từ gốc dự án sau npm run build. Chỉ ghi dữ liệu vào thư mục thử tự tạo.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { openPage } from '../../../app/e2e/helpers.mjs';
import { taoTram } from './tram.mjs';
import { seed } from './nam.mjs';

const start=performance.now();
const ctx=await taoTram({seed});
const report={from:ctx.from,to:ctx.to,shift:ctx.today,server:'Electron',stations:ctx.users.map(u=>u.role),
  seed:{...ctx.seed,tests:ctx.seed.tests.map(t=>t.name)},ms:{},failed:[]};
const elapsed=()=>Math.round(performance.now()-start);
const save=()=>writeFileSync(path.join(ctx.dir,'ket-qua.json'),JSON.stringify(report,null,2)+'\n');
async function run(file,method){
  const at=elapsed();
  console.log(at+' ms',method);
  try{
    report[method]=await (await import('./'+file+'.mjs'))[method](ctx);
    console.log('ĐẠT',method,elapsed()-at,'ms');
  }catch(e){
    report.failed.push({method,error:String(e.stack??e).slice(0,1600)});
    console.log('LỖI',method,String(e.stack??e).slice(0,1600));
  }
  report.ms[method]=elapsed()-at;
  save();
}
const navigate=label=>Promise.all(ctx.stations.map(p=>openPage(p,label)));
try{
  await navigate('Kho vật tư & hoá chất');
  await run('eqa','eqa');
  await navigate('Phân tích ngoại kiểm');
  await run('kho','kho');
  await navigate('Kho vật tư & hoá chất');
  await run('nce','nce');
  await run('dong-thoi','dongThoi');
  await run('phan-quyen','phanQuyen');
  await run('doi-soat','doiSoat');
  await run('chot-ky','chotKy');
  await run('giao-dien','giaoDien');
  await run('sao-luu','saoLuu');
  report.http=ctx.http;
  report.browserErrors=ctx.browserErrors;
  report.ms.total=elapsed();
  save();
  console.log('KẾT THÚC',report.failed.map(f=>f.method),report.ms,ctx.http.length,ctx.browserErrors.map(a=>a.length));
  if(report.failed.length)process.exitCode=1;
}finally{await ctx.app.close();}
